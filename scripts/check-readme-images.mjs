// The README image pool (UX-P6.2, design-advisor opening ruling of 2026-12-02 and its follow-up 1).
//
//   node scripts/check-readme-images.mjs                         checks resources/readme against its manifest
//   node scripts/check-readme-images.mjs --adopt <folder> --hero <folder>  adopts the marketing crops and the hero of one green CI run
//   node scripts/check-readme-images.mjs --await <screen> <item>  marks a stale screen group as awaiting an open item's re-adoption
//
// The capture suite writes `marketing/<name>.<theme>.<width>.png` with a sidecar `.json` into the ui job's `ui-screenshots`
// artifact. `--adopt` copies each crop, unchanged, to `resources/readme/<name>.<theme>.png` and writes
// `resources/readme/manifest.json`: the budget, one screen group per surface (the run, the commit and the sha256 of every
// screen file at that commit) and one entry per image. The check fails when an image is missing, changed or over its
// budget, when a PNG is not in the manifest, when a screen group's files changed since its commit (unless `awaiting` names an
// open tracker row), and when `.vscodeignore` does not exclude `resources/readme/**`. Never edit the manifest by hand: `--await` sets
// the mark (refusing a screen that is not stale and an item that is missing or done) and `--adopt` clears it (design-advisor follow-up 2).
//
// The hero GIF (UX-P7.14c; the architecture-advisor's opening ruling DO 29 and 30 of 2026-12-18 in docs/plans/handoff/P7.14-rulings.md,
// as its follow-ups and the design-advisor's amend them) is part of the pool: the dispatch-only `Hero` job renders it with
// `scripts/render-hero.mjs --recording` into its artifact `hero` (`hero.gif` with its `hero.json`), and
// `--adopt <marketing folder> --hero <hero folder>` copies it unchanged to `resources/readme/hero.gif` under the manifest's `hero` key,
// with the crops of the same run (without `--hero` the marketing folder is read for it). The hero shows the whole window, so it
// depends on both screen groups: its run and commit must equal theirs, and a stale `main` or `sidebar` group lists it with its PNGs.
// The check reads its size (exactly 1280 x 800), frames, duration and bytes back from the committed file against `HERO_BUDGET`.

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { budgetReasons, gifInfo, HERO_BUDGET } from './render-hero.mjs';

export const BUDGET = { maxWidth: 882, maxBytes: 262144 };

/** The source files each surface's images depend on (follow-up DO 8): its own webview and the shared code, tests aside. */
export const SCREENS = {
    main: { globs: ['src/webview/main/**', 'src/webview/shared/**'] },
    sidebar: { globs: ['src/webview/sidebar/**', 'src/webview/shared/**'] },
};

// A Markdown file under the globs is a handoff note: no bundle reads it (design-advisor follow-up 2).
const EXCLUDED = [/\.test\.tsx?$/, /(^|\/)testSupport\.ts$/, /\.bench\.ts$/, /(^|\/)__fixtures__\//, /\.md$/];

const README_DIR = 'resources/readme';
const HERO = 'hero.gif';

/** The screen groups the hero shows: the whole window holds the side bar and the main panel. */
export const HERO_SCREENS = ['main', 'sidebar'];
const MANIFEST = `${README_DIR}/manifest.json`;

const sha256 = buffer => createHash('sha256').update(buffer).digest('hex');

/** A text file's digest with CRLF read as LF, so a Windows checkout hashes alike. */
const textDigest = file => sha256(Buffer.from(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), 'utf8'));

/** The IHDR width and height of a PNG. */
export function pngSize(buffer) {
    if (buffer.length < 24 || buffer.toString('ascii', 12, 16) !== 'IHDR') {
        throw new Error('not a PNG');
    }
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

const walk = (root, dir) => {
    const full = path.join(root, dir);
    if (!existsSync(full)) {
        return [];
    }
    return readdirSync(full, { withFileTypes: true }).flatMap(entry => {
        const relative = `${dir}/${entry.name}`;
        return entry.isDirectory() ? walk(root, relative) : [relative];
    });
};

/** The screen files of a group in the tree at `root`, as repository paths, sorted. */
export function screenFiles(root, globs) {
    const files = new Set();
    for (const glob of globs) {
        for (const file of walk(root, glob.replace(/\/\*\*$/, ''))) {
            if (!EXCLUDED.some(pattern => pattern.test(file))) {
                files.add(file);
            }
        }
    }
    return [...files].sort();
}

/** Every screen file of a group with its digest. */
export function screenDigests(root, globs) {
    return Object.fromEntries(screenFiles(root, globs).map(file => [file, textDigest(path.join(root, file))]));
}

/** The status of a tracker row (`docs/plans/STATUS-ux.md`), or undefined when there is no such row. */
function rowStatus(root, item) {
    const tracker = path.join(root, 'docs/plans/STATUS-ux.md');
    if (!existsSync(tracker)) {
        return undefined;
    }
    const id = item.replace(/^UX-/, '');
    const row = readFileSync(tracker, 'utf8').split(/\r?\n/).find(line => line.startsWith(`| ${id} |`));
    return row === undefined ? undefined : row.split('|')[4]?.trim();
}

/** The screen files of a group that changed since its commit: added, removed or with another digest. */
export function changedScreenFiles(root, group) {
    const current = screenDigests(root, group.globs);
    return [
        ...Object.keys(current).filter(file => group.files[file] === undefined).map(file => `${file} (added)`),
        ...Object.keys(group.files).filter(file => current[file] === undefined).map(file => `${file} (removed)`),
        ...Object.keys(current).filter(file => group.files[file] !== undefined && group.files[file] !== current[file]),
    ];
}

/**
 * Marks a stale screen group as awaiting `item`'s re-adoption (design-advisor follow-up 2): writes only `screens.<screen>.awaiting`, and
 * refuses an unknown screen, a screen whose files did not change since its commit, and an item that is no tracker row or is done.
 */
export function setAwaiting(root, screen, item) {
    const manifestPath = path.join(root, MANIFEST);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const group = manifest.screens?.[screen];
    if (group === undefined) {
        throw new Error(`no screen group ${screen}`);
    }
    if (changedScreenFiles(root, group).length === 0) {
        throw new Error(`screen ${screen}: no screen file changed since ${group.commit}, nothing awaits a re-adoption`);
    }
    const status = rowStatus(root, item);
    if (status === undefined) {
        throw new Error(`${item} is no row of docs/plans/STATUS-ux.md`);
    }
    if (status === 'done') {
        throw new Error(`${item} is done`);
    }
    group.awaiting = item;
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    return manifest;
}

/** The hero's budget line of a problem or a refusal: its facts and the budget it is held to. */
const outsideBudget = info => `${info.width}x${info.height}, ${info.durationMs} ms, ${info.bytes} bytes, outside the budget (${HERO_BUDGET.width}x${HERO_BUDGET.height}, ${HERO_BUDGET.minMs} to ${HERO_BUDGET.maxMs} ms, at most ${HERO_BUDGET.maxBytes} bytes)`;

/** The hero's problems: its entry and file against the manifest and `HERO_BUDGET`, read back from the committed GIF (UX-P7.14c). */
function heroProblems(root, manifest) {
    const hero = manifest.hero;
    if (hero === undefined) {
        return [`${MANIFEST}: no hero entry`];
    }
    const name = `${README_DIR}/${hero.file}`;
    const file = path.join(root, README_DIR, hero.file);
    if (!existsSync(file)) {
        return [`${name}: missing`];
    }
    const problems = [];
    const buffer = readFileSync(file);
    let info;
    try {
        info = gifInfo(buffer);
    } catch (error) {
        return [`${name}: ${error instanceof Error ? error.message : String(error)}`];
    }
    if (sha256(buffer) !== hero.sha256) {
        problems.push(`${name}: sha256 differs from the manifest`);
    }
    if (info.width !== hero.width || info.height !== hero.height || info.frames !== hero.frames || info.durationMs !== hero.durationMs || info.bytes !== hero.bytes) {
        problems.push(`${name}: ${info.width}x${info.height}, ${info.frames} frames, ${info.durationMs} ms, ${info.bytes} bytes, the manifest says ${hero.width}x${hero.height}, ${hero.frames} frames, ${hero.durationMs} ms, ${hero.bytes} bytes`);
    }
    if (budgetReasons(info).length > 0) {
        problems.push(`${name}: ${outsideBudget(info)}`);
    }
    if (JSON.stringify(hero.budget) !== JSON.stringify(HERO_BUDGET)) {
        problems.push(`${name}: the manifest's budget differs from render-hero.mjs's`);
    }
    if (JSON.stringify(hero.screens) !== JSON.stringify(HERO_SCREENS)) {
        problems.push(`${name}: screens ${JSON.stringify(hero.screens)}, the hero shows ${HERO_SCREENS.join(' and ')}`);
    }
    for (const screen of HERO_SCREENS) {
        const group = manifest.screens?.[screen];
        if (group === undefined) {
            problems.push(`${name}: no screen group ${screen}`);
        } else if (group.run !== hero.run || group.commit !== hero.commit) {
            problems.push(`${name}: run ${hero.run} at ${hero.commit}, the ${screen} images are of run ${group.run} at ${group.commit}`);
        }
    }
    return problems;
}

/** What the check fails for, one sentence per problem, each naming the image or the path. */
export function readmeImageProblems(root) {
    const problems = [];
    const manifestPath = path.join(root, MANIFEST);
    if (!existsSync(manifestPath)) {
        return [`${MANIFEST}: missing`];
    }
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const budget = manifest.budget ?? BUDGET;
    const named = new Set(Object.keys(manifest.images ?? {}));
    for (const [name, image] of Object.entries(manifest.images ?? {})) {
        const file = path.join(root, README_DIR, name);
        if (!existsSync(file)) {
            problems.push(`${README_DIR}/${name}: missing`);
            continue;
        }
        const buffer = readFileSync(file);
        const { width, height } = pngSize(buffer);
        if (sha256(buffer) !== image.sha256) {
            problems.push(`${README_DIR}/${name}: sha256 differs from the manifest`);
        }
        if (width !== image.width || height !== image.height || buffer.length !== image.bytes) {
            problems.push(`${README_DIR}/${name}: ${width}x${height}, ${buffer.length} bytes, the manifest says ${image.width}x${image.height}, ${image.bytes} bytes`);
        }
        if (width > budget.maxWidth) {
            problems.push(`${README_DIR}/${name}: ${width} px wide, above the budget of ${budget.maxWidth}`);
        }
        if (buffer.length > budget.maxBytes) {
            problems.push(`${README_DIR}/${name}: ${buffer.length} bytes, above the budget of ${budget.maxBytes}`);
        }
        if (manifest.screens?.[image.screen] === undefined) {
            problems.push(`${README_DIR}/${name}: no screen group ${image.screen}`);
        }
    }
    problems.push(...heroProblems(root, manifest));
    for (const file of existsSync(path.join(root, README_DIR)) ? readdirSync(path.join(root, README_DIR)) : []) {
        if ((file.endsWith('.png') && !named.has(file)) || (file.endsWith('.gif') && file !== manifest.hero?.file)) {
            problems.push(`${README_DIR}/${file}: not in the manifest`);
        }
    }
    for (const [screen, group] of Object.entries(manifest.screens ?? {})) {
        const changed = changedScreenFiles(root, group);
        if (group.awaiting !== undefined) {
            const status = rowStatus(root, group.awaiting);
            if (status === undefined) {
                problems.push(`screen ${screen}: awaiting ${group.awaiting}, which is no row of docs/plans/STATUS-ux.md`);
            } else if (status === 'done') {
                problems.push(`screen ${screen}: awaiting ${group.awaiting}, which is done: re-adopt its images`);
            } else if (changed.length === 0) {
                problems.push(`screen ${screen}: awaiting ${group.awaiting}, but no screen file changed since ${group.commit}`);
            }
            continue;
        }
        const images = [...Object.entries(manifest.images ?? {}).filter(([, image]) => image.screen === screen).map(([name]) => name), ...(Array.isArray(manifest.hero?.screens) && manifest.hero.screens.includes(screen) ? [manifest.hero.file] : [])];
        for (const file of changed) {
            problems.push(`screen ${screen}: ${file} changed after ${group.commit}; stale: ${images.join(', ')}`);
        }
    }
    const ignore = path.join(root, '.vscodeignore');
    if (!existsSync(ignore) || !readFileSync(ignore, 'utf8').split(/\r?\n/).includes('resources/readme/**')) {
        problems.push('.vscodeignore: no line resources/readme/**');
    }
    return problems;
}

/**
 * The hero GIF of `from` (the `Hero` job's artifact `hero`) and its manifest entry (UX-P7.14c): refuses a folder without `hero.gif` or
 * `hero.json`, a local run, a DPR other than 1, a run or commit other than both surfaces' crops', a GIF whose own size, frames, duration,
 * bytes or sha256 differ from `hero.json`, one that is not 1280 x 800 and one outside `HERO_BUDGET`.
 */
function adoptableHero(from, screens) {
    const gifPath = path.join(from, HERO);
    const sidecarPath = path.join(from, 'hero.json');
    if (!existsSync(gifPath) || !existsSync(sidecarPath)) {
        throw new Error(`${from}: no hero.gif with its hero.json`);
    }
    const sidecar = JSON.parse(readFileSync(sidecarPath, 'utf8'));
    if (sidecar.run === 'local' || sidecar.commit === 'local') {
        throw new Error(`${HERO}: a local run, never adopted`);
    }
    if (sidecar.dpr !== 1) {
        throw new Error(`${HERO}: DPR ${sidecar.dpr}, not 1`);
    }
    for (const screen of HERO_SCREENS) {
        const group = screens[screen];
        if (group === undefined || String(sidecar.run) !== group.run || sidecar.commit !== group.commit) {
            throw new Error(`${HERO}: run ${sidecar.run} at ${sidecar.commit}, the ${screen} crops are of ${group === undefined ? 'no run' : `run ${group.run} at ${group.commit}`}`);
        }
    }
    const buffer = readFileSync(gifPath);
    const info = gifInfo(buffer);
    if (info.width !== sidecar.width || info.height !== sidecar.height || info.frames !== sidecar.frames || info.durationMs !== sidecar.durationMs || info.bytes !== sidecar.bytes || sha256(buffer) !== sidecar.sha256) {
        throw new Error(`${HERO}: ${info.width}x${info.height}, ${info.frames} frames, ${info.durationMs} ms, ${info.bytes} bytes, hero.json says ${sidecar.width}x${sidecar.height}, ${sidecar.frames} frames, ${sidecar.durationMs} ms, ${sidecar.bytes} bytes`);
    }
    if (budgetReasons(info).length > 0) {
        throw new Error(`${HERO}: ${outsideBudget(info)}`);
    }
    return {
        file: HERO, screens: HERO_SCREENS, run: String(sidecar.run), commit: sidecar.commit, theme: sidecar.theme, budget: HERO_BUDGET,
        width: info.width, height: info.height, segments: sidecar.segments, shots: sidecar.shots, framesSha256: sidecar.framesSha256,
        frames: info.frames, durationMs: info.durationMs, bytes: info.bytes, sha256: sidecar.sha256,
    };
}

/**
 * Adopts the marketing crops of `from` (a downloaded `ui-screenshots/marketing` folder): refuses a crop without its sidecar, a
 * local run, a DPR other than 1, a cell reached after a recovery (`retry`, UX-P7.13c), a width other than the sidecar's or above the budget, sidecars of two runs or commits in one
 * surface, and a tree whose screen files differ from the sidecars' commit; the hero comes from `heroFrom` (the `hero` artifact's folder),
 * by default `from`. Returns the manifest it wrote.
 */
export function adopt(root, from, git = (args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' }), heroFrom = from) {
    const crops = readdirSync(from).filter(file => file.endsWith('.png')).sort();
    if (crops.length === 0) {
        throw new Error(`${from}: no marketing crop`);
    }
    const images = {};
    const screens = {};
    const pending = [];
    for (const crop of crops) {
        const sidecarPath = path.join(from, crop.replace(/\.png$/, '.json'));
        if (!existsSync(sidecarPath)) {
            throw new Error(`${crop}: no sidecar`);
        }
        const sidecar = JSON.parse(readFileSync(sidecarPath, 'utf8'));
        if (sidecar.run === 'local' || sidecar.commit === 'local') {
            throw new Error(`${crop}: a local run, never adopted`);
        }
        if (sidecar.dpr !== 1) {
            throw new Error(`${crop}: DPR ${sidecar.dpr}, not 1`);
        }
        // UX-P7.13c (R3): a README image comes only from a cell nobody helped; a recovered cell's sidecar carries `retry`.
        if (sidecar.retry !== undefined) {
            throw new Error(`${crop}: reached after a recovery from a lost answer ("${sidecar.retry.sentence}"), never adopted`);
        }
        const buffer = readFileSync(path.join(from, crop));
        const { width, height } = pngSize(buffer);
        if (width !== sidecar.width) {
            throw new Error(`${crop}: ${width} px wide, its sidecar says ${sidecar.width}`);
        }
        if (width > BUDGET.maxWidth) {
            throw new Error(`${crop}: ${width} px wide, above the budget of ${BUDGET.maxWidth}`);
        }
        const screen = sidecar.surface === 'sidebar' ? 'sidebar' : 'main';
        if (screens[screen] === undefined) {
            screens[screen] = { run: String(sidecar.run), commit: sidecar.commit };
        } else if (screens[screen].run !== String(sidecar.run) || screens[screen].commit !== sidecar.commit) {
            throw new Error(`${crop}: run ${sidecar.run} at ${sidecar.commit}, the other ${screen} crops are of run ${screens[screen].run} at ${screens[screen].commit}`);
        }
        const name = `${sidecar.state}.${sidecar.theme}.png`;
        images[name] = {
            state: sidecar.state, from: sidecar.from, theme: sidecar.theme, screen, width, height, bytes: buffer.length, sha256: sha256(buffer),
            defaultIcons: sidecar.defaultIcons, namesCut: sidecar.namesCut, headerRows: sidecar.headerRows,
        };
        pending.push([path.join(from, crop), name]);
    }
    const hero = adoptableHero(heroFrom, screens);
    for (const [screen, group] of Object.entries(screens)) {
        const pathspec = [...SCREENS[screen].globs.map(glob => `:(glob)${glob}`), ...['**/*.test.ts', '**/*.test.tsx', '**/testSupport.ts', '**/*.bench.ts', '**/__fixtures__/**', '**/*.md'].map(glob => `:(glob,exclude)${glob}`)];
        try {
            git(['diff', '--quiet', group.commit, '--', ...pathspec]);
        } catch {
            throw new Error(`screen ${screen}: the tree's screen files differ from ${group.commit}, the commit of run ${group.run}`);
        }
        screens[screen] = { ...group, globs: SCREENS[screen].globs, files: screenDigests(root, SCREENS[screen].globs) };
    }
    mkdirSync(path.join(root, README_DIR), { recursive: true });
    for (const [source, name] of pending) {
        copyFileSync(source, path.join(root, README_DIR, name));
    }
    copyFileSync(path.join(heroFrom, HERO), path.join(root, README_DIR, HERO));
    const manifest = { budget: BUDGET, screens, images, hero };
    writeFileSync(path.join(root, MANIFEST), JSON.stringify(manifest, null, 2) + '\n');
    return manifest;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const args = process.argv.slice(2);
    if (args[0] === '--await') {
        if (!args[1] || !args[2]) {
            console.error('usage: node scripts/check-readme-images.mjs --await <screen> <item>');
            process.exit(2);
        }
        try {
            setAwaiting(root, args[1], args[2]);
            console.log(`check-readme-images: screen ${args[1]} awaits ${args[2]}`);
        } catch (error) {
            console.error(`check-readme-images: ${error instanceof Error ? error.message : String(error)}`);
            process.exit(1);
        }
    } else if (args[0] === '--adopt') {
        const isFolder = folder => folder !== undefined && existsSync(folder) && statSync(folder).isDirectory();
        const hero = args[2] === '--hero' ? args[3] : undefined;
        if (!isFolder(args[1]) || (args.length !== 2 && !(args.length === 4 && isFolder(hero)))) {
            console.error('usage: node scripts/check-readme-images.mjs --adopt <captures/<run-id>/<ui-screenshots>/marketing> --hero <captures/<run-id>/<hero>>');
            process.exit(2);
        }
        try {
            const manifest = adopt(root, path.resolve(args[1]), undefined, path.resolve(hero ?? args[1]));
            console.log(`check-readme-images: adopted ${Object.keys(manifest.images).length} images and ${manifest.hero.file} (${Object.entries(manifest.screens).map(([screen, group]) => `${screen} run ${group.run} at ${group.commit}`).join('; ')})`);
        } catch (error) {
            console.error(`check-readme-images: ${error instanceof Error ? error.message : String(error)}`);
            process.exit(1);
        }
    } else {
        const problems = readmeImageProblems(root);
        for (const problem of problems) {
            console.log(`  ${problem}`);
        }
        console.log(`check-readme-images: ${problems.length} finding(s)`);
        process.exit(problems.length === 0 ? 0 : 1);
    }
}
