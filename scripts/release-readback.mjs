#!/usr/bin/env node
// The checks of `.github/workflows/github-release.yml` (UX-P7.17; ADR-000 D9; the architecture-advisor's ruling of
// 2026-12-19, DO 2 and DO 3, `docs/plans/handoff/P7.17-rulings.md`, and its follow-up 1 in `docs/plans/handoff/P7.17.md`):
// the publishing run the release carries, the version as both stores serve it, and the release as GitHub stores it. Each
// check writes nothing; the workflow creates the release only after the first two passed. Node built-ins and the global
// `fetch` only.
//
// Usage:
//   node scripts/release-readback.mjs run --run <run.json> --jobs <jobs.json>
//       the run of `publish.yml` (REST `actions/runs/<id>` and `…/jobs`); prints TAG=, VERSION=, RUN_SHA= and RUN_ID= lines
//   node scripts/release-readback.mjs stores --version <x.y.z> --sha256 <hex> --timeout-s <s> [--store marketplace|open-vsx]
//       polls every 30 s until each store serves the version with that sha256 (Open VSX: verified and published with
//       trusted publishing), or the bound passes; prints one line per store
//   node scripts/release-readback.mjs release --release <release.json> --version <x.y.z> --sha256 <hex> --notes <file>
//       the release (REST `releases/tags/<tag>`): its name, flags, tag, one asset with that digest and the notes as body
// Exit 0 when the check holds, 1 when it is refused (the reasons on stderr), 2 for a usage error.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The extension as both stores name it: the Marketplace publisher and the Open VSX namespace, in their exact case. */
export const PUBLISHER = 'Gasrulle';
export const EXTENSION = 'nuiget';

/** The workflow file whose run a release carries, and the two steps that publish. */
export const PUBLISH_WORKFLOW = '.github/workflows/publish.yml';
export const PUBLISH_STEPS = ['Publish', 'Publish to Open VSX'];

/** The stores, in the order they are read and printed. */
export const STORES = ['marketplace', 'open-vsx'];

/** The pause between two polls of the stores. */
export const POLL_INTERVAL_MS = 30_000;

/** The bound of one request, so a store that never answers cannot hold a poll. */
const REQUEST_TIMEOUT_MS = 60_000;

const GALLERY = 'https://marketplace.visualstudio.com/_apis/public/gallery';
const OPEN_VSX = 'https://open-vsx.org/api';

const VERSION = /^\d+\.\d+\.\d+$/;
const SHA256 = /^[0-9a-f]{64}$/;

/**
 * Checks the run of `publish.yml` a release carries: that workflow file, dispatched by hand, completed green on its first
 * attempt, on a release tag, with exactly one job whose two publish steps are green (a dry run skips them). Returns the tag,
 * the version, the run's commit and id; throws with every clause that failed.
 */
export function checkRun(run, jobs) {
    const reasons = [];
    if (run?.path !== PUBLISH_WORKFLOW) {
        reasons.push(`the run is of '${run?.path}', not ${PUBLISH_WORKFLOW}`);
    }
    if (run?.event !== 'workflow_dispatch') {
        reasons.push(`the run's event is '${run?.event}', not workflow_dispatch`);
    }
    if (run?.status !== 'completed') {
        reasons.push(`the run's status is '${run?.status}', not completed`);
    }
    if (run?.conclusion !== 'success') {
        reasons.push(`the run's conclusion is '${run?.conclusion}', not success`);
    }
    if (run?.run_attempt !== 1) {
        reasons.push(`the run is attempt ${run?.run_attempt}, not its first`);
    }
    const tag = typeof run?.head_branch === 'string' ? run.head_branch : '';
    if (!/^v\d+\.\d+\.\d+$/.test(tag)) {
        reasons.push(`the run is on '${run?.head_branch}', not a release tag v<x.y.z>`);
    }
    if (typeof run?.head_sha !== 'string' || !/^[0-9a-f]{40}$/.test(run.head_sha)) {
        reasons.push(`the run's commit '${run?.head_sha}' is not a full SHA`);
    }
    if (!Number.isSafeInteger(run?.id) || run.id <= 0) {
        reasons.push(`the run's id '${run?.id}' is not a run id`);
    }
    const list = Array.isArray(jobs?.jobs) ? jobs.jobs : [];
    if (list.length !== 1) {
        reasons.push(`the run has ${list.length} jobs, not one`);
    } else {
        const steps = Array.isArray(list[0].steps) ? list[0].steps : [];
        for (const name of PUBLISH_STEPS) {
            const step = steps.find(candidate => candidate.name === name);
            if (step?.conclusion !== 'success') {
                reasons.push(`the step '${name}' is ${step === undefined ? 'missing' : `'${step.conclusion}'`}, not success`);
            }
        }
    }
    if (reasons.length > 0) {
        throw new Error(reasons.join('; '));
    }
    return { tag, version: tag.slice(1), runSha: run.head_sha, runId: String(run.id) };
}

/** The sha256 of a response's body, as lower-case hex. */
async function hashOf(response) {
    return createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
}

/** One read of the Marketplace: the gallery lists the version and its VSIX hashes to `sha256`. Returns null when green. */
async function readMarketplace(fetchImpl, version, sha256) {
    const query = await fetchImpl(`${GALLERY}/extensionquery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json;api-version=7.2-preview.1' },
        // filterType 7 is the extension's full name; flags 3 asks for its versions and their files.
        body: JSON.stringify({ filters: [{ criteria: [{ filterType: 7, value: `${PUBLISHER}.${EXTENSION}` }], pageNumber: 1, pageSize: 1 }], flags: 3 }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!query.ok) {
        return `the gallery query answered ${query.status}`;
    }
    const answer = await query.json();
    const extensions = answer?.results?.[0]?.extensions ?? [];
    if (extensions.length !== 1) {
        return `the gallery answered ${extensions.length} extensions for ${PUBLISHER}.${EXTENSION}, not one`;
    }
    const versions = Array.isArray(extensions[0]?.versions) ? extensions[0].versions : [];
    if (!versions.some(entry => entry?.version === version)) {
        return `the gallery does not list ${version}`;
    }
    const file = await fetchImpl(`${GALLERY}/publishers/${PUBLISHER}/vsextensions/${EXTENSION}/${version}/vspackage`, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!file.ok) {
        return `the VSIX of ${version} answered ${file.status}`;
    }
    const actual = await hashOf(file);
    return actual === sha256 ? null : `the VSIX of ${version} has sha256 ${actual}, not ${sha256}`;
}

/** One read of Open VSX: the version is verified, published with trusted publishing, and its file hashes to `sha256`. */
async function readOpenVsx(fetchImpl, version, sha256) {
    const metadata = await fetchImpl(`${OPEN_VSX}/${PUBLISHER}/${EXTENSION}/${version}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!metadata.ok) {
        return `the version ${version} answered ${metadata.status}`;
    }
    const extension = await metadata.json();
    if (extension?.version !== version) {
        return `the registry answered version '${extension?.version}', not ${version}`;
    }
    if (extension.verified !== true) {
        return `${version} is not verified`;
    }
    if (extension.publishedWithTrustedPublishing !== true) {
        return `${version} was not published with trusted publishing`;
    }
    const download = extension.files?.download;
    if (typeof download !== 'string' || !download.startsWith(`${OPEN_VSX}/`)) {
        return `the download link '${download}' is not the registry's`;
    }
    const file = await fetchImpl(download, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!file.ok) {
        return `the VSIX of ${version} answered ${file.status}`;
    }
    const actual = await hashOf(file);
    return actual === sha256 ? null : `the VSIX of ${version} has sha256 ${actual}, not ${sha256}`;
}

const READERS = { marketplace: readMarketplace, 'open-vsx': readOpenVsx };

/**
 * Reads the stores back until each serves `version` with `sha256`, polling every `interval` ms, or until `timeoutS` seconds
 * have passed since the first read; a store once green is not read again, and nothing is fetched after the bound. Returns
 * `{ ok, lines }`, one line per store.
 */
export async function readStores({ version, sha256, fetch: fetchImpl, now, sleep, timeoutS, stores = STORES, interval = POLL_INTERVAL_MS }) {
    const deadline = now() + timeoutS * 1000;
    const state = new Map(stores.map(store => [store, 'not read']));
    const pending = () => stores.filter(store => state.get(store) !== null);
    const poll = async () => {
        for (const store of pending()) {
            try {
                state.set(store, await READERS[store](fetchImpl, version, sha256));
            } catch (error) {
                state.set(store, `the read failed: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
    };
    await poll();
    while (pending().length > 0 && now() < deadline) {
        await sleep(Math.min(interval, deadline - now()));
        if (now() >= deadline) {
            break;
        }
        await poll();
    }
    const lines = stores.map(store => {
        const reason = state.get(store);
        return reason === null ? `${store}: ${version} served with sha256 ${sha256}` : `${store}: refused after ${timeoutS} s: ${reason}`;
    });
    return { ok: pending().length === 0, lines };
}

/**
 * Checks the release as GitHub stores it: named `nUIget <version>`, neither a draft nor a pre-release, on `v<version>`, with
 * one asset `nuiget-v<version>.vsix` whose digest is `sha256`, and the notes as its body (trailing white space aside).
 * Returns its URL; throws with every clause that failed.
 */
export function checkRelease(release, { version, sha256, notes }) {
    const reasons = [];
    if (release?.name !== `nUIget ${version}`) {
        reasons.push(`the release is named '${release?.name}', not 'nUIget ${version}'`);
    }
    if (release?.draft !== false) {
        reasons.push('the release is a draft');
    }
    if (release?.prerelease !== false) {
        reasons.push('the release is a pre-release');
    }
    if (release?.tag_name !== `v${version}`) {
        reasons.push(`the release is on '${release?.tag_name}', not v${version}`);
    }
    const assets = Array.isArray(release?.assets) ? release.assets : [];
    if (assets.length !== 1) {
        reasons.push(`the release has ${assets.length} assets, not one`);
    } else {
        if (assets[0].name !== `nuiget-v${version}.vsix`) {
            reasons.push(`the asset is '${assets[0].name}', not nuiget-v${version}.vsix`);
        }
        if (assets[0].digest !== `sha256:${sha256}`) {
            reasons.push(`the asset's digest is '${assets[0].digest}', not sha256:${sha256}`);
        }
    }
    if (typeof release?.body !== 'string' || release.body.trimEnd() !== notes.trimEnd()) {
        reasons.push('the release body differs from the notes');
    }
    if (reasons.length > 0) {
        throw new Error(reasons.join('; '));
    }
    return release.html_url;
}

/** Parses `--name value` pairs after the command; every flag needs a value. */
function flags(argv) {
    const options = {};
    for (let index = 0; index < argv.length; index += 2) {
        const flag = argv[index];
        const value = argv[index + 1];
        if (!flag.startsWith('--') || value === undefined || value.startsWith('--')) {
            throw new Error(`'${flag}' needs a value.`);
        }
        if (Object.hasOwn(options, flag.slice(2))) {
            throw new Error(`'${flag}' is given twice.`);
        }
        options[flag.slice(2)] = value;
    }
    return options;
}

/** Throws a usage error unless `options` holds exactly the `names` given (and any of `optional`). */
function only(options, names, optional = []) {
    for (const name of Object.keys(options)) {
        if (!names.includes(name) && !optional.includes(name)) {
            throw new Error(`Unknown option '--${name}'.`);
        }
    }
    for (const name of names) {
        if (options[name] === undefined) {
            throw new Error(`'--${name}' is required.`);
        }
    }
}

/** Throws a usage error for a version or sha256 not in their form. */
function checkForms(options) {
    if (!VERSION.test(options.version)) {
        throw new Error(`'${options.version}' is not a version x.y.z.`);
    }
    if (!SHA256.test(options.sha256)) {
        throw new Error(`'${options.sha256}' is not a lower-case sha256.`);
    }
}

const readJson = file => JSON.parse(readFileSync(file, 'utf8'));

/** Runs the CLI; returns its exit code. `io` carries `fetch`, `now`, `sleep`, `out` and `err` so a test can drive it. */
export async function main(argv, io = {}) {
    const out = io.out ?? (line => console.log(line));
    const err = io.err ?? (line => console.error(line));
    const [command, ...rest] = argv;
    let options;
    try {
        options = flags(rest);
        if (command === 'run') {
            only(options, ['run', 'jobs']);
        } else if (command === 'stores') {
            only(options, ['version', 'sha256', 'timeout-s'], ['store']);
            checkForms(options);
            if (!/^\d+$/.test(options['timeout-s'])) {
                throw new Error(`'${options['timeout-s']}' is not a number of seconds.`);
            }
            if (options.store !== undefined && !STORES.includes(options.store)) {
                throw new Error(`'--store' is one of ${STORES.join(', ')}.`);
            }
        } else if (command === 'release') {
            only(options, ['release', 'version', 'sha256', 'notes']);
            checkForms(options);
        } else {
            throw new Error('Usage: node scripts/release-readback.mjs (run | stores | release) …');
        }
    } catch (error) {
        err(error.message);
        return 2;
    }
    try {
        if (command === 'run') {
            const { tag, version, runSha, runId } = checkRun(readJson(options.run), readJson(options.jobs));
            out(`TAG=${tag}`);
            out(`VERSION=${version}`);
            out(`RUN_SHA=${runSha}`);
            out(`RUN_ID=${runId}`);
            return 0;
        }
        if (command === 'stores') {
            const { ok, lines } = await readStores({
                version: options.version,
                sha256: options.sha256,
                timeoutS: Number(options['timeout-s']),
                stores: options.store === undefined ? STORES : [options.store],
                fetch: io.fetch ?? globalThis.fetch,
                now: io.now ?? Date.now,
                sleep: io.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms))),
            });
            for (const line of lines) {
                (ok ? out : err)(line);
            }
            return ok ? 0 : 1;
        }
        const url = checkRelease(readJson(options.release), {
            version: options.version,
            sha256: options.sha256,
            notes: readFileSync(options.notes, 'utf8'),
        });
        out(`release: ${url}`);
        return 0;
    } catch (error) {
        err(`release-readback: ${error instanceof Error ? error.message : String(error)}`);
        return 1;
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = await main(process.argv.slice(2));
}
