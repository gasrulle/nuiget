import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { AZURE_PATHS, FOCUS_PATHS, formatLines, highestTag, isTestFile, pinOf, run, scope } from '../../../scripts/release-manual-scope.mjs';

/**
 * UX-P7.19a (rulings `docs/plans/handoff/P7.19-rulings.md` §2 DO 9 as amended by §5 and §7 (b)): `scripts/release-manual-scope.mjs`
 * says which of the release checklist's manual checks a release needs. This test holds its two path lists, the classification,
 * the two exact output forms of each line, the moved pin, and the exit codes.
 */
const root = path.resolve(__dirname, '../../..');
const packageJson = (pin: string): string => JSON.stringify({ scripts: { 'test:ui': `extest setup-and-run x --code_version ${pin} --storage /tmp/nuiget-ui` } });

/** A git that answers from a table: `diff` with `files`, `show <rev>:package.json` with the pins, `ls-remote` with `tags`. */
const fakeGit = (files: string[], pins: Record<string, string>, tags = '') => (args: string[]): string => {
    if (args[0] === 'ls-remote') {
        return tags;
    }
    if (args[0] === 'diff') {
        return files.join('\n') + '\n';
    }
    if (args[0] === 'show') {
        const rev = args[1].replace(/:package\.json$/, '');
        if (!(rev in pins)) {
            throw new Error(`fatal: invalid object name '${rev}'`);
        }
        return pins[rev];
    }
    throw new Error(`unexpected git ${args.join(' ')}`);
};

describe('release-manual-scope (UX-P7.19a)', () => {
    it('lists exactly the Azure paths and the eight focus paths, and every one exists in the tree', () => {
        expect(AZURE_PATHS).toEqual(['src/core/credentials/', 'src/core/sources/', 'src/core/http/', 'src/core/cli/DotnetRunner.ts']);
        expect(FOCUS_PATHS).toEqual([
            'src/webview/main/features/updates/useCentralChangeFocus.ts',
            'src/webview/shared/useRowMenuFocus.ts',
            'src/webview/main/useLeaveFocus.ts',
            'src/webview/shared/primitives/layers.ts',
            'src/host/centralChange.ts',
            'src/webview/main/features/updates/useCentralChange.ts',
            'src/webview/shared/primitives/focusHold.ts',
            'src/webview/sidebar/SidebarView.tsx',
        ]);
        for (const entry of [...AZURE_PATHS, ...FOCUS_PATHS]) {
            const stat = fs.statSync(path.join(root, entry), { throwIfNoEntry: false });
            expect(stat === undefined ? 'missing' : entry.endsWith('/') ? stat.isDirectory() : stat.isFile(), entry).toBe(true);
        }
    });

    it('classifies a sample list: a folder by its prefix, a file by its whole path, nothing else', () => {
        const files = [
            'src/core/credentials/provider.ts',
            'src/core/http/Transport.ts',
            'src/core/cli/DotnetRunner.ts',
            'src/core/cli/commands.ts',
            'src/core/sourcesExtra.ts',
            'src/host/centralChange.ts',
            'src/webview/sidebar/SidebarView.tsx',
            'src/webview/sidebar/SidebarHost.ts',
            'README.md',
        ];
        expect(scope(files)).toEqual({
            azure: ['src/core/credentials/provider.ts', 'src/core/http/Transport.ts', 'src/core/cli/DotnetRunner.ts'],
            focus: ['src/host/centralChange.ts', 'src/webview/sidebar/SidebarView.tsx'],
        });
        expect(scope([])).toEqual({ azure: [], focus: [] });
    });

    it('does not count a test file under a listed path', () => {
        const tests = [
            'src/core/credentials/provider.test.ts',
            'src/core/http/Transport.bench.ts',
            'src/core/sources/__fixtures__/nuget.config',
            'src/webview/shared/primitives/testSupport.ts',
            'src/webview/shared/primitives/layers.test.tsx',
        ];
        expect(tests.every(isTestFile)).toBe(true);
        expect(scope(tests)).toEqual({ azure: [], focus: [] });
        expect(isTestFile('src/webview/shared/primitives/layers.ts')).toBe(false);
    });

    it('prints each line in its two exact forms', () => {
        expect(formatLines({ since: 'v2.0.4', azure: [], focus: [], pinFrom: '1.140.0', pinTo: '1.140.0' })).toEqual([
            'azure: not touched since v2.0.4',
            'focus: not touched since v2.0.4 (pin 1.140.0)',
        ]);
        expect(formatLines({ since: 'v2.0.4', azure: ['src/core/http/Transport.ts', 'src/core/sources/x.ts'], focus: ['src/host/centralChange.ts'], pinFrom: '1.140.0', pinTo: '1.140.0' })).toEqual([
            'azure: needed (2 files: src/core/http/Transport.ts, src/core/sources/x.ts)',
            'focus: needed (1 files: src/host/centralChange.ts)',
        ]);
        expect(formatLines({ since: 'v2.0.4', azure: [], focus: ['src/host/centralChange.ts'], pinFrom: '1.140.0', pinTo: '1.150.0' })[1])
            .toBe('focus: needed (1 files: src/host/centralChange.ts; pin 1.140.0 → 1.150.0)');
    });

    it('reads a moved pin alone as focus: needed (pin …)', () => {
        const result = run(['--since', 'v2.0.4', '--to', 'HEAD'], { git: fakeGit(['README.md'], { 'v2.0.4': packageJson('1.140.0'), HEAD: packageJson('1.150.0') }) });
        expect(result).toEqual({ code: 0, out: ['azure: not touched since v2.0.4', 'focus: needed (pin 1.140.0 → 1.150.0)'], err: [] });
    });

    it('takes the highest v* tag from origin when --since is not given, and HEAD for --to', () => {
        const tags = ['a refs/tags/v2.0.10', 'b refs/tags/v2.0.9', 'c refs/tags/v2.0.10^{}', 'd refs/tags/labs/ux-P7-done', 'e refs/tags/v1.9.0'].join('\n');
        expect(highestTag(tags)).toBe('v2.0.10');
        expect(highestTag('')).toBeUndefined();
        const calls: string[][] = [];
        const git = fakeGit(['src/core/sources/feeds.ts'], { 'v2.0.10': packageJson('1.140.0'), HEAD: packageJson('1.140.0') }, tags);
        const result = run([], { git: (args: string[]) => { calls.push(args); return git(args); } });
        expect(result.out).toEqual(['azure: needed (1 files: src/core/sources/feeds.ts)', 'focus: not touched since v2.0.10 (pin 1.140.0)']);
        expect(calls[1]).toEqual(['diff', '--name-only', '--no-renames', 'v2.0.10', 'HEAD']);
    });

    it('reads the pin from test:ui and refuses a package.json without one', () => {
        expect(pinOf(packageJson('1.140.0'))).toBe('1.140.0');
        expect(() => pinOf('{}')).toThrow('no --code_version');
        expect(() => pinOf('{')).toThrow();
    });

    it('exits 1 on a git or JSON error, 2 on a wrong usage, and 0 whatever it finds', () => {
        const pins = { 'v2.0.4': packageJson('1.140.0'), HEAD: packageJson('1.140.0') };
        expect(run(['--since', 'v2.0.4'], { git: fakeGit(['src/host/centralChange.ts', 'src/core/http/a.ts'], pins) }).code).toBe(0);
        expect(run(['--since', 'v9.9.9'], { git: fakeGit([], pins) })).toMatchObject({ code: 1, out: [] });
        expect(run(['--since', 'v2.0.4'], { git: fakeGit([], { ...pins, HEAD: '{' }) })).toMatchObject({ code: 1, out: [] });
        expect(run([], { git: fakeGit([], pins, '') })).toMatchObject({ code: 1, err: ['release-manual-scope: no v* tag on origin'] });
        expect(run(['--from', 'x'], { git: fakeGit([], pins) }).code).toBe(2);
        expect(run(['--since'], { git: fakeGit([], pins) }).code).toBe(2);
    });

    it('exits 1 on a real git error, as the runner runs it', () => {
        let status = 0;
        let stderr = '';
        try {
            execFileSync(process.execPath, [path.join(root, 'scripts/release-manual-scope.mjs'), '--since', 'no-such-rev-ux-p7-19a'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
        } catch (error) {
            const failed = error as { status: number; stderr: string };
            status = failed.status;
            stderr = failed.stderr;
        }
        expect(status).toBe(1);
        expect(stderr).toMatch(/^release-manual-scope: /);
    }, 30_000);
});
