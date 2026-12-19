#!/usr/bin/env node
// Merges the `ui` lane's shards into the one `ui-screenshots` folder the aggregating job `UI` uploads (UX-P7.16a; the rulings
// of docs/plans/handoff/P7.16-rulings.md: the design-advisor's DO 3 to DO 6, the architecture-advisor's follow-up 1 DO 3 to DO 6).
//
//   node scripts/merge-ui-shards.mjs pick --artifacts <artifacts.json> --jobs <jobs.json> --out <picks.json>
//     Takes each shard's newest attempt: its job `UI shard (<S>)` of the highest `run_attempt` (a job a rerun of other jobs carried
//     into a later attempt is a copy with the start, end and runner of the attempt that ran it, which is the attempt recorded),
//     and its `ui-screenshots-<S>` and
//     `ui-log-<S>` artifacts of the newest `created_at` (then the highest id), never an artifact by name alone. The two inputs
//     are the run's `actions/runs/<id>/artifacts` and `actions/runs/<id>/jobs?filter=all` answers. Writes the picks and prints
//     `ids=<id>,<id>,…` (also to GITHUB_OUTPUT), the artifact ids `actions/download-artifact` downloads.
//
//   node scripts/merge-ui-shards.mjs merge --picks <picks.json> --from <dir> --out <screenshots dir> --logs <dir>
//     `--from` holds one folder per artifact, named as the artifact (`actions/download-artifact` with several ids). Copies every
//     shard's files into `--out` under the exactly-one owner rule: a relative path written by two shards is red whatever its
//     bytes, a path a shard owns (OWNERS) written by another is red, and nothing is ever overwritten; the one exception is a
//     non-owner's `workbench.<look>.json`, which every pass writes in its `before`: it stays in that shard's own artifact. Fails
//     when a shard's `[capture] lane` header is missing or names another shard, when the shards' bundle hashes differ, and when a
//     crop's sidecar names another shard or attempt than its job's. Writes `provenance.json` at the merged root, copies the
//     shards' logs into `--logs` as `ui-output.<shard>.txt` (C's classic pass as `ui-classic-output.txt`), and prints each
//     shard's pending list, their union and each shard's `[fringe] host` line. Exits 1 on any problem, after the copy.
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The shards, as `UI_SHARDS` in `src/test/ui/v2/states.ts` (named-states.test.ts holds them equal). */
export const SHARDS = ['A', 'B', 'C'];
/** A shard job's name in `ci.yml` (`UI shard (${{ matrix.shard }})`). */
export const shardJobName = shard => `UI shard (${shard})`;
export const screenshotsArtifact = shard => `ui-screenshots-${shard}`;
export const logArtifact = shard => `ui-log-${shard}`;

/**
 * The owner of a whole-run file (design-advisor ruling DO 3 and follow-up 1 CORRECT 2), or undefined for a file only its own pass
 * writes: the workbench of each look with its exemplar (A, C), the Modern theme dump, the artboards and the marketing pool with the
 * hero (B), the classic theme dump and the classic brand PNGs (C), the Modern brand PNGs (B).
 */
export function ownerOf(relative) {
    if (relative === 'workbench.modern.json') {
        return 'A';
    }
    if (relative === 'workbench.classic.json') {
        return 'C';
    }
    if (relative.startsWith('themes/')) {
        return /\.modern\.(?:tokens\.)?css$/.test(relative) ? 'B' : 'C';
    }
    if (relative.startsWith('artboards/') || relative.startsWith('marketing/')) {
        return 'B';
    }
    if (relative.startsWith('brand/')) {
        return /-classic\.[a-z]+$/.test(relative) ? 'C' : 'B';
    }
    return undefined;
}

/** The workbench files every pass writes in its `before`: a non-owner's copy stays in its own artifact (DO 3). */
const KEPT_BY_NON_OWNERS = new Set(['workbench.modern.json', 'workbench.classic.json']);
/** The files an owner must write: each look's workbench (its heights and, from the head shard, its exemplar). */
export const REQUIRED_OWNED = ['workbench.modern.json', 'workbench.classic.json'];

/** The newest of a list: the highest key, then the highest id. */
const newest = (items, key) => [...items].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a.id - b.id)).at(-1);

/**
 * Each shard's newest attempt from the run's artifacts and jobs (architecture-advisor follow-up 1 DO 4): `{ picks, problems }`.
 * A shard without its job or either artifact is a problem; so is a list the API cut (`total_count` above the entries given).
 */
export function pick(artifacts, jobs) {
    const problems = [];
    if ((artifacts.total_count ?? 0) > (artifacts.artifacts ?? []).length) {
        problems.push(`the run lists ${artifacts.total_count} artifacts and the answer holds ${artifacts.artifacts.length}`);
    }
    if ((jobs.total_count ?? 0) > (jobs.jobs ?? []).length) {
        problems.push(`the run lists ${jobs.total_count} jobs and the answer holds ${jobs.jobs.length}`);
    }
    /** @type {Record<string, { job: any, screenshots: object | undefined, log: object | undefined }>} */
    const picks = {};
    for (const shard of SHARDS) {
        const named = (jobs.jobs ?? []).filter(entry => entry.name === shardJobName(shard));
        const job = newest(named, entry => entry.run_attempt);
        // A rerun of other jobs carries this one into the new attempt as a copy with a new id and the same start, end and
        // runner: the attempt that ran it is the earliest with those values, and its artifacts carry that attempt.
        const ran = job === undefined ? undefined : newest(named.filter(entry => entry.started_at === job.started_at && entry.completed_at === job.completed_at
            && entry.runner_id === job.runner_id), entry => -entry.run_attempt);
        const artifactOf = name => {
            const found = newest((artifacts.artifacts ?? []).filter(entry => entry.name === name && !entry.expired), entry => entry.created_at);
            return found === undefined ? undefined : { id: found.id, name: found.name, digest: found.digest ?? null, createdAt: found.created_at, bytes: found.size_in_bytes };
        };
        const screenshots = artifactOf(screenshotsArtifact(shard));
        const log = artifactOf(logArtifact(shard));
        if (job === undefined) {
            problems.push(`no job ${shardJobName(shard)}`);
        } else if (job.conclusion !== 'success') {
            problems.push(`${shardJobName(shard)} attempt ${job.run_attempt} ended ${job.conclusion ?? job.status}`);
        }
        if (screenshots === undefined) {
            problems.push(`no artifact ${screenshotsArtifact(shard)}`);
        }
        if (log === undefined) {
            problems.push(`no artifact ${logArtifact(shard)}`);
        }
        picks[shard] = {
            job: job === undefined || ran === undefined ? undefined : {
                id: ran.id, attempt: ran.run_attempt, ...(job.id === ran.id ? {} : { carriedAs: { id: job.id, attempt: job.run_attempt } }),
                runner: ran.runner_name ?? null, startedAt: ran.started_at, completedAt: ran.completed_at,
            },
            screenshots, log,
        };
    }
    return { picks, problems };
}

/** The ids `actions/download-artifact` takes, comma-separated, in shard order. */
export const pickedIds = picks => SHARDS.flatMap(shard => [picks[shard]?.screenshots?.id, picks[shard]?.log?.id]).filter(id => id !== undefined).join(',');

/** Every file under `dir` as a relative path with `/` separators, in name order. */
export function filesUnder(dir) {
    const out = [];
    const walk = relative => {
        for (const entry of readdirSync(path.join(dir, relative), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
            const next = relative === '' ? entry.name : `${relative}/${entry.name}`;
            if (entry.isDirectory()) {
                walk(next);
            } else {
                out.push(next);
            }
        }
    };
    if (existsSync(dir)) {
        walk('');
    }
    return out;
}

/**
 * The merge plan of the shards' file lists (`{ [shard]: string[] }`): `{ copies: [{ shard, file }], kept: [{ shard, file, owner }],
 * problems }`. Pure: the exactly-one owner rule (architecture-advisor follow-up 1 DO 5), with no exception for equal bytes.
 */
export function mergePlan(lists) {
    const writers = new Map();
    for (const shard of SHARDS) {
        for (const file of lists[shard] ?? []) {
            writers.set(file, [...(writers.get(file) ?? []), shard]);
        }
    }
    const copies = [];
    const kept = [];
    const problems = [];
    for (const [file, shards] of [...writers].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const owner = ownerOf(file);
        if (owner === undefined) {
            if (shards.length > 1) {
                problems.push(`${file} is written by shards ${shards.join(' and ')}: exactly one shard may write a path`);
            } else {
                copies.push({ shard: shards[0], file });
            }
            continue;
        }
        for (const shard of shards.filter(writer => writer !== owner)) {
            if (KEPT_BY_NON_OWNERS.has(file)) {
                kept.push({ shard, file, owner });
            } else {
                problems.push(`${file} is shard ${owner}'s and shard ${shard} wrote it`);
            }
        }
        if (shards.includes(owner)) {
            copies.push({ shard: owner, file });
        }
    }
    for (const file of REQUIRED_OWNED) {
        if (!(writers.get(file) ?? []).includes(ownerOf(file))) {
            problems.push(`shard ${ownerOf(file)} wrote no ${file}`);
        }
    }
    return { copies, kept, problems };
}

/** A `[capture] lane` header (`capture.ui.test.ts`), with the shard and the bundle hash a shard prints. */
const HEADER = /\[capture\] lane (\S+)(?: part \S+)? vscode (\S+) chromium (\S+) (\S+) dpr (\S+) look (\S+) window (\S+) png (\S+)(?: shard (\S+) bundle (\S+))?/;

/** Every header of a log. */
export function headersOf(log) {
    return log.split(/\r?\n/).flatMap(line => {
        const match = HEADER.exec(line);
        return match === null ? [] : [{ lane: match[1], vscode: match[2], chromium: match[3], platform: match[4], dpr: match[5], look: match[6], window: match[7], png: match[8], shard: match[9], bundle: match[10] }];
    });
}

/** The pending list of each pass in a log: the lines after `[measure] pending list: <n> lines`. */
export function pendingListsOf(log) {
    const lines = log.split(/\r?\n/);
    const lists = [];
    lines.forEach((line, index) => {
        const match = /\[measure\] pending list: (\d+) lines/.exec(line);
        if (match !== null) {
            const count = Number(match[1]);
            lists.push(lines.slice(index + 1, index + 1 + count).map(entry => entry.trim()));
        }
    });
    return lists;
}

/** The `[fringe] host` lines of a log. */
export const fringeHostLinesOf = log => log.split(/\r?\n/).filter(line => line.includes('[fringe] host')).map(line => line.trim());

/**
 * What the shards' headers say against each other (design-advisor ruling DO 4, architecture-advisor follow-up 1 DO 3): every shard
 * prints at least one header naming itself, with a bundle hash; the hashes are one value across the shards. `headers` is
 * `{ [shard]: header[] }`. Returns `{ bundle, problems }`.
 */
export function bundleProblems(headers) {
    const problems = [];
    const hashes = new Set();
    for (const shard of SHARDS) {
        const own = (headers[shard] ?? []).filter(header => header.shard !== undefined);
        if (own.length === 0) {
            problems.push(`shard ${shard} printed no [capture] lane header with its shard and bundle`);
        }
        for (const header of own) {
            if (header.shard !== shard) {
                problems.push(`shard ${shard}'s header names shard ${header.shard}`);
            }
            if (!/^[0-9a-f]{64}$/.test(header.bundle)) {
                problems.push(`shard ${shard}'s bundle is ${header.bundle}`);
            }
            hashes.add(header.bundle);
        }
    }
    if (hashes.size > 1) {
        problems.push(`the shards installed different bundles: ${[...hashes].join(', ')}`);
    }
    return { bundle: hashes.size === 1 ? [...hashes][0] : undefined, problems };
}

/** A crop sidecar (one with a fingerprint) that names another shard or attempt than its job's. */
export function sidecarProblems(shard, attempt, sidecars) {
    return Object.entries(sidecars).flatMap(([file, sidecar]) => {
        if (sidecar?.fingerprint === undefined) {
            return [];
        }
        const problems = [];
        if (sidecar.shard !== shard) {
            problems.push(`${file} names shard ${sidecar.shard}, shard ${shard}'s artifact holds it`);
        }
        if (sidecar.attempt !== attempt) {
            problems.push(`${file} names attempt ${sidecar.attempt}, the job's attempt is ${attempt}`);
        }
        return problems;
    });
}

const sha256 = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const readText = file => (existsSync(file) ? readFileSync(file, 'utf8') : '');

/** The merge itself: copies, provenance and logs. Returns the problems and the lines it printed. */
export function merge({ picks, from, out, logs, run = {} }) {
    const lines = [];
    const problems = [];
    const lists = {};
    const shardLogs = {};
    for (const shard of SHARDS) {
        const dir = path.join(from, screenshotsArtifact(shard));
        if (!existsSync(dir)) {
            problems.push(`no folder ${screenshotsArtifact(shard)} under ${from}`);
        }
        lists[shard] = filesUnder(dir);
        const logDir = path.join(from, logArtifact(shard));
        shardLogs[shard] = { capture: readText(path.join(logDir, 'ui-output.txt')), classic: readText(path.join(logDir, 'ui-classic-output.txt')), meta: readText(path.join(logDir, 'shard.json')) };
        if (!existsSync(logDir)) {
            problems.push(`no folder ${logArtifact(shard)} under ${from}`);
        }
    }
    const planned = mergePlan(lists);
    problems.push(...planned.problems);
    mkdirSync(out, { recursive: true });
    for (const { shard, file } of planned.copies) {
        const target = path.join(out, ...file.split('/'));
        if (existsSync(target)) {
            problems.push(`${file} is already in ${out}: nothing is overwritten`);
            continue;
        }
        mkdirSync(path.dirname(target), { recursive: true });
        copyFileSync(path.join(from, screenshotsArtifact(shard), ...file.split('/')), target);
    }
    for (const { shard, file, owner } of planned.kept) {
        lines.push(`[merge] ${file}: shard ${shard}'s copy stays in ${screenshotsArtifact(shard)} (shard ${owner}'s is merged)`);
    }
    const headers = {};
    for (const shard of SHARDS) {
        headers[shard] = headersOf(`${shardLogs[shard].capture}\n${shardLogs[shard].classic}`);
    }
    const bundles = bundleProblems(headers);
    problems.push(...bundles.problems);
    const provenance = { run: run.id ?? null, attempt: run.attempt ?? null, sha: run.sha ?? null, bundle: bundles.bundle ?? null, shards: {} };
    const pendingUnion = new Set();
    for (const shard of SHARDS) {
        const pickOf = picks[shard] ?? {};
        let meta = {};
        try {
            meta = shardLogs[shard].meta === '' ? {} : JSON.parse(shardLogs[shard].meta);
        } catch {
            problems.push(`shard ${shard}'s shard.json does not parse`);
        }
        const attempt = pickOf.job?.attempt;
        if (meta.shard !== shard) {
            problems.push(`shard ${shard}'s shard.json names shard ${meta.shard}`);
        }
        if (meta.attempt !== attempt) {
            problems.push(`shard ${shard}'s artifacts are of attempt ${meta.attempt}, the attempt that ran its newest job is ${attempt}`);
        }
        const sidecars = {};
        for (const file of lists[shard].filter(name => !name.includes('/') && name.endsWith('.json'))) {
            try {
                sidecars[file] = JSON.parse(readFileSync(path.join(from, screenshotsArtifact(shard), file), 'utf8'));
            } catch {
                problems.push(`shard ${shard}'s ${file} does not parse`);
            }
        }
        problems.push(...sidecarProblems(shard, attempt, sidecars));
        const header = headers[shard].find(entry => entry.shard !== undefined) ?? headers[shard][0];
        provenance.shards[shard] = {
            job: pickOf.job?.id ?? null, attempt: attempt ?? null, carriedAs: pickOf.job?.carriedAs ?? null, runner: pickOf.job?.runner ?? null, image: meta.image ?? null,
            artifacts: { screenshots: pickOf.screenshots ?? null, log: pickOf.log ?? null },
            vscode: header?.vscode ?? null, chromium: header?.chromium ?? null, platform: header?.platform ?? null, dpr: header?.dpr ?? null,
            window: header?.window ?? null, png: header?.png ?? null, bundle: header?.bundle ?? null,
            headers: headers[shard].length,
            files: Object.fromEntries(lists[shard].map(file => [file, sha256(path.join(from, screenshotsArtifact(shard), ...file.split('/')))])),
        };
        const pendingLists = pendingListsOf(`${shardLogs[shard].capture}\n${shardLogs[shard].classic}`);
        lines.push(`[merge] shard ${shard}: attempt ${attempt}, job ${pickOf.job?.id}, ${lists[shard].length} files, ${headers[shard].length} headers, bundle ${header?.bundle ?? 'none'}`);
        pendingLists.forEach((list, pass) => {
            lines.push(`[merge] shard ${shard} pending list (pass ${pass + 1}): ${list.length} lines`);
            for (const entry of list) {
                lines.push(entry);
                pendingUnion.add(entry);
            }
        });
        for (const host of fringeHostLinesOf(`${shardLogs[shard].capture}\n${shardLogs[shard].classic}`)) {
            lines.push(`[merge] shard ${shard}: ${host}`);
        }
    }
    lines.push(`[merge] pending list, union of the shards: ${pendingUnion.size} lines`);
    for (const entry of pendingUnion) {
        lines.push(entry);
    }
    provenance.problems = problems;
    if (existsSync(path.join(out, 'provenance.json'))) {
        problems.push(`provenance.json is already in ${out}: a shard wrote it`);
    } else {
        writeFileSync(path.join(out, 'provenance.json'), JSON.stringify(provenance, null, 2) + '\n');
    }
    mkdirSync(logs, { recursive: true });
    for (const shard of SHARDS) {
        const logDir = path.join(from, logArtifact(shard));
        if (existsSync(path.join(logDir, 'ui-output.txt'))) {
            copyFileSync(path.join(logDir, 'ui-output.txt'), path.join(logs, `ui-output.${shard}.txt`));
        }
        if (existsSync(path.join(logDir, 'ui-classic-output.txt'))) {
            copyFileSync(path.join(logDir, 'ui-classic-output.txt'), path.join(logs, 'ui-classic-output.txt'));
        }
    }
    lines.push(`[merge] ${planned.copies.length} files merged into ${out}, ${planned.kept.length} kept in their shard's artifact, ${problems.length} problems`);
    for (const problem of problems) {
        lines.push(`[merge] problem: ${problem}`);
    }
    return { problems, lines, provenance };
}

/** The option `--name`'s value. */
const option = (args, name) => {
    const at = args.indexOf(name);
    return at < 0 ? undefined : args[at + 1];
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [command, ...args] = process.argv.slice(2);
    const usage = 'usage: node scripts/merge-ui-shards.mjs pick --artifacts <file> --jobs <file> --out <file> | merge --picks <file> --from <dir> --out <dir> --logs <dir>';
    if (command === 'pick') {
        const [artifacts, jobs, out] = ['--artifacts', '--jobs', '--out'].map(name => option(args, name));
        if (artifacts === undefined || jobs === undefined || out === undefined) {
            console.error(usage);
            process.exit(2);
        }
        const { picks, problems } = pick(JSON.parse(readFileSync(artifacts, 'utf8')), JSON.parse(readFileSync(jobs, 'utf8')));
        writeFileSync(out, JSON.stringify(picks, null, 2) + '\n');
        for (const shard of SHARDS) {
            const entry = picks[shard];
            const carried = entry.job?.carriedAs === undefined ? '' : ` (carried into attempt ${entry.job.carriedAs.attempt} as job ${entry.job.carriedAs.id})`;
            console.log(`[pick] shard ${shard}: job ${entry.job?.id} attempt ${entry.job?.attempt}${carried}, ${entry.screenshots?.name} ${entry.screenshots?.id} (${entry.screenshots?.digest}), ${entry.log?.name} ${entry.log?.id} (${entry.log?.digest})`);
        }
        const ids = pickedIds(picks);
        console.log(`ids=${ids}`);
        if (process.env.GITHUB_OUTPUT) {
            appendFileSync(process.env.GITHUB_OUTPUT, `ids=${ids}\n`);
        }
        for (const problem of problems) {
            console.log(`::error::${problem}`);
        }
        process.exit(problems.length === 0 ? 0 : 1);
    }
    if (command === 'merge') {
        const [picksFile, from, out, logs] = ['--picks', '--from', '--out', '--logs'].map(name => option(args, name));
        if (picksFile === undefined || from === undefined || out === undefined || logs === undefined || !statSync(from, { throwIfNoEntry: false })?.isDirectory()) {
            console.error(usage);
            process.exit(2);
        }
        const run = { id: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT === undefined ? undefined : Number(process.env.GITHUB_RUN_ATTEMPT), sha: process.env.GITHUB_SHA };
        const { problems, lines } = merge({ picks: JSON.parse(readFileSync(picksFile, 'utf8')), from, out, logs, run });
        for (const line of lines) {
            console.log(line);
        }
        for (const problem of problems) {
            console.log(`::error::${problem}`);
        }
        process.exit(problems.length === 0 ? 0 : 1);
    }
    console.error(usage);
    process.exit(2);
}
