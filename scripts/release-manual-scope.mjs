// Which of the release checklist's manual checks a release needs (UX-P7.19a; rulings docs/plans/handoff/P7.19-rulings.md §2 DO 9
// as amended by §5 and §7 (b)):
//   node scripts/release-manual-scope.mjs [--since <tag>] [--to <rev>]
//
// It reads `git diff --name-only --no-renames <since> <to>` (`--since` defaults to the highest `v*` tag that
// `git ls-remote --tags origin` lists, `--to` to HEAD) and the UI tests' VS Code pin (the `--code_version` of
// `package.json`'s `test:ui`) at both revisions, and prints exactly two lines:
//   azure: needed (<n> files: …) | azure: not touched since <tag>
//   focus: needed (<n> files: …; pin <old> → <new>) | focus: not touched since <tag> (pin <version>)
// A test file (`*.test.*`, `*.bench.*`, `testSupport.ts` or anything under `__fixtures__/`) under a listed path does not
// count. The decision stays the owner's: the script exits 0 whatever it finds, and 1 only on a git or JSON error. It runs
// from the release checklist, never from a release workflow.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The files that decide whether the Azure Artifacts check (R532) is needed. A path ending in `/` is a folder. */
export const AZURE_PATHS = ['src/core/credentials/', 'src/core/sources/', 'src/core/http/', 'src/core/cli/DotnetRunner.ts'];

/** The files that decide where the focus lands after the native central modal and the native menus. */
export const FOCUS_PATHS = [
    'src/webview/main/features/updates/useCentralChangeFocus.ts',
    'src/webview/shared/useRowMenuFocus.ts',
    'src/webview/main/useLeaveFocus.ts',
    'src/webview/shared/primitives/layers.ts',
    'src/host/centralChange.ts',
    'src/webview/main/features/updates/useCentralChange.ts',
    'src/webview/shared/primitives/focusHold.ts',
    'src/webview/sidebar/SidebarView.tsx',
];

/** A test, a bench, a test helper or a fixture: none of them ships, so none of them needs a manual check. */
export const isTestFile = file => /\.(test|bench)\.[cm]?[jt]sx?$/.test(file) || path.posix.basename(file) === 'testSupport.ts' || file.split('/').includes('__fixtures__');

const listed = (file, paths) => paths.some(entry => (entry.endsWith('/') ? file.startsWith(entry) : file === entry));

/** The changed files that each check reads, in the order given. */
export function scope(files) {
    const shipped = files.filter(file => !isTestFile(file));
    return { azure: shipped.filter(file => listed(file, AZURE_PATHS)), focus: shipped.filter(file => listed(file, FOCUS_PATHS)) };
}

/** The UI tests' VS Code pin in a `package.json` text: the `--code_version` of `test:ui`. Throws on bad JSON or no pin. */
export function pinOf(packageJsonText) {
    const pin = /--code_version (\S+)/.exec(JSON.parse(packageJsonText).scripts?.['test:ui'] ?? '')?.[1];
    if (pin === undefined) {
        throw new Error('package.json: test:ui names no --code_version');
    }
    return pin;
}

/** The highest `v<major>.<minor>.<patch>` tag in `git ls-remote --tags` output, or undefined. */
export function highestTag(lsRemote) {
    const tags = [...new Set(lsRemote.split(/\r?\n/).map(line => /refs\/tags\/(v(\d+)\.(\d+)\.(\d+))(\^\{\})?$/.exec(line.trim())).filter(Boolean).map(match => match[1]))];
    const parts = tag => tag.slice(1).split('.').map(Number);
    tags.sort((a, b) => {
        const [x, y] = [parts(a), parts(b)];
        return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
    });
    return tags.at(-1);
}

/** The two lines the script prints. */
export function formatLines({ since, azure, focus, pinFrom, pinTo }) {
    const files = list => `${list.length} files: ${list.join(', ')}`;
    const azureLine = azure.length > 0 ? `azure: needed (${files(azure)})` : `azure: not touched since ${since}`;
    const parts = [...(focus.length > 0 ? [files(focus)] : []), ...(pinFrom !== pinTo ? [`pin ${pinFrom} → ${pinTo}`] : [])];
    const focusLine = parts.length > 0 ? `focus: needed (${parts.join('; ')})` : `focus: not touched since ${since} (pin ${pinTo})`;
    return [azureLine, focusLine];
}

const USAGE = 'usage: node scripts/release-manual-scope.mjs [--since <tag>] [--to <rev>]';

/**
 * Runs the script: `git(args)` returns git's stdout and throws on an error. Returns `{ code, out, err }`: 0 with the two
 * lines, 1 on a git or JSON error, 2 on a wrong usage.
 */
export function run(argv, { git }) {
    const values = {};
    for (let i = 0; i < argv.length; i += 2) {
        const [name, value] = [argv[i], argv[i + 1]];
        if ((name !== '--since' && name !== '--to') || value === undefined || value.startsWith('--') || name in values) {
            return { code: 2, out: [], err: [USAGE] };
        }
        values[name] = value;
    }
    try {
        const since = values['--since'] ?? highestTag(git(['ls-remote', '--tags', 'origin']));
        if (since === undefined) {
            throw new Error('no v* tag on origin');
        }
        const to = values['--to'] ?? 'HEAD';
        const changed = git(['diff', '--name-only', '--no-renames', since, to]).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        const { azure, focus } = scope(changed);
        const pinFrom = pinOf(git(['show', `${since}:package.json`]));
        const pinTo = pinOf(git(['show', `${to}:package.json`]));
        return { code: 0, out: formatLines({ since, azure, focus, pinFrom, pinTo }), err: [] };
    } catch (error) {
        return { code: 1, out: [], err: [`release-manual-scope: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`] };
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const git = args => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
    const result = run(process.argv.slice(2), { git });
    result.out.forEach(line => console.log(line));
    result.err.forEach(line => console.error(line));
    process.exit(result.code);
}
