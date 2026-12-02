// The README image pool (UX-P6.2, design-advisor opening ruling of 2026-12-02 and its follow-up 1).
//
//   node scripts/check-readme-images.mjs                         checks resources/readme against its manifest
//   node scripts/check-readme-images.mjs --adopt <folder>        adopts the marketing crops of one green CI run
//   node scripts/check-readme-images.mjs --await <screen> <item>  marks a stale screen group as awaiting an open item's re-adoption
//
// The capture suite writes `marketing/<name>.<theme>.<width>.png` with a sidecar `.json` into the ui job's `ui-screenshots`
// artifact. `--adopt` copies each crop, unchanged, to `resources/readme/<name>.<theme>.png` and writes
// `resources/readme/manifest.json`: the budget, one screen group per surface (the run, the commit and the sha256 of every
// screen file at that commit) and one entry per image. The check fails when an image is missing, changed or over its
// budget, when a PNG is not in the manifest, when a screen group's files changed since its commit (unless `awaiting` names an
// open tracker row), and when `.vscodeignore` does not exclude `resources/readme/**`. Never edit the manifest by hand: `--await` sets
// the mark (refusing a screen that is not stale and an item that is missing or done) and `--adopt` clears it (design-advisor follow-up 2).

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BUDGET = { maxWidth: 882, maxBytes: 262144 };

/** The source files each surface's images depend on (follow-up DO 8): its own webview and the shared code, tests aside. */
export const SCREENS = {
    main: { globs: ['src/webview/main/**', 'src/webview/shared/**'] },
    sidebar: { globs: ['src/webview/sidebar/**', 'src/webview/shared/**'] },
};

// A Markdown file under the globs is a handoff note: no bundle reads it (design-advisor follow-up 2).
const EXCLUDED = [/\.test\.tsx?$/, /(^|\/)testSupport\.ts$/, /\.bench\.ts$/, /(^|\/)__fixtures__\//, /\.md$/];

const README_DIR = 'resources/readme';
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
    for (const file of existsSync(path.join(root, README_DIR)) ? readdirSync(path.join(root, README_DIR)) : []) {
        if (file.endsWith('.png') && !named.has(file)) {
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
        const images = Object.entries(manifest.images ?? {}).filter(([, image]) => image.screen === screen).map(([name]) => name);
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
 * Adopts the marketing crops of `from` (a downloaded `ui-screenshots/marketing` folder): refuses a crop without its sidecar, a
 * local run, a DPR other than 1, a width other than the sidecar's or above the budget, sidecars of two runs or commits in one
 * surface, and a tree whose screen files differ from the sidecars' commit. Returns the manifest it wrote.
 */
export function adopt(root, from, git = (args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })) {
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
    const manifest = { budget: BUDGET, screens, images };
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
        if (!args[1] || !existsSync(args[1]) || !statSync(args[1]).isDirectory()) {
            console.error('usage: node scripts/check-readme-images.mjs [--adopt <captures/<run-id>/marketing>]');
            process.exit(2);
        }
        try {
            const manifest = adopt(root, path.resolve(args[1]));
            console.log(`check-readme-images: adopted ${Object.keys(manifest.images).length} images (${Object.entries(manifest.screens).map(([screen, group]) => `${screen} run ${group.run} at ${group.commit}`).join('; ')})`);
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
