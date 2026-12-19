import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { decide, decideProductCode, gitIn, isDocsOnly, isProductCode } from '../../../scripts/ci-changes.mjs';

/**
 * `scripts/ci-changes.mjs` (UX-P7.16; the architecture-advisor's ruling of 2026-12-18, DO 1, and the design-advisor's
 * follow-up 1, DO 1, in `docs/plans/handoff/P7.16-rulings.md`): `docs_only` is true only for a non-empty list of paths all
 * under exactly `docs/plans/`, and every other case fails closed.
 */

/** A fake git that answers `merge-base` with `base` and `diff` with the given paths, and records its calls. */
function fakeGit(files: string[], base = 'abc123'): { git: (args: string[]) => string; calls: string[][] } {
    const calls: string[][] = [];
    const git = (args: string[]): string => {
        calls.push(args);
        return args[0] === 'merge-base' ? base : files.join('\n');
    };
    return { git, calls };
}

const branchPush = (files: string[]) => decide({ event: 'push', ref: 'refs/heads/labs/ux-p7-16', baseSha: '', git: fakeGit(files).git });

describe('ci-changes: the docs-only decision (UX-P7.16)', () => {
    it('an empty list is not docs-only', () => {
        expect(isDocsOnly([])).toBe(false);
        expect(branchPush([])).toMatchObject({ docsOnly: false, files: [] });
    });

    it('a change under docs/plans/ only is docs-only', () => {
        const result = branchPush(['docs/plans/STATUS-ux.md', 'docs/plans/handoff/P7.16.md']);
        expect(result).toEqual({
            docsOnly: true,
            reason: 'every changed file is under docs/plans/',
            files: ['docs/plans/STATUS-ux.md', 'docs/plans/handoff/P7.16.md'],
        });
    });

    it('docs/plans/ plus one other path is not docs-only', () => {
        expect(branchPush(['docs/plans/STATUS-ux.md', 'src/extension.ts']).docsOnly).toBe(false);
    });

    it('the prefix is exactly docs/plans/: no other docs folder, the pool or the goldens', () => {
        for (const other of ['docs/design/tokens.json', 'docs/plans', 'docs/plansX/a.md', 'docs/README.md', 'resources/readme/hero.gif', 'src/test/ui/v2/golden/index.json', 'Docs/plans/a.md']) {
            expect(isDocsOnly([other]), other).toBe(false);
            expect(isDocsOnly(['docs/plans/STATUS-ux.md', other]), other).toBe(false);
        }
    });

    it('diffs from the merge base with origin/main on a branch push, without renames', () => {
        const { git, calls } = fakeGit(['docs/plans/STATUS-ux.md'], 'feed');
        decide({ event: 'push', ref: 'refs/heads/labs/ux-p7-16', baseSha: '', git });
        expect(calls).toEqual([['merge-base', 'origin/main', 'HEAD'], ['diff', '--name-only', '--no-renames', 'feed', 'HEAD']]);
    });

    it('diffs from the merge base with the base SHA on a pull request; no base SHA runs everything', () => {
        const { git, calls } = fakeGit(['docs/plans/STATUS-ux.md'], 'feed');
        expect(decide({ event: 'pull_request', ref: 'refs/pull/7/merge', baseSha: '0123abcd', git }).docsOnly).toBe(true);
        expect(calls[0]).toEqual(['merge-base', '0123abcd', 'HEAD']);
        const none = fakeGit(['docs/plans/STATUS-ux.md']);
        expect(decide({ event: 'pull_request', ref: 'refs/pull/7/merge', baseSha: '', git: none.git })).toMatchObject({ docsOnly: false, reason: 'the pull request has no base SHA' });
        expect(none.calls).toEqual([]);
    });

    it('a git failure is not docs-only', () => {
        const git = (): string => {
            throw new Error('fatal: Not a valid object name origin/main\nmore');
        };
        expect(decide({ event: 'push', ref: 'refs/heads/labs/x', baseSha: '', git })).toEqual({
            docsOnly: false,
            reason: 'git failed: fatal: Not a valid object name origin/main',
            files: [],
        });
        // An empty merge base is a missing base.
        expect(decide({ event: 'push', ref: 'refs/heads/labs/x', baseSha: '', git: fakeGit(['docs/plans/a.md'], '').git }).docsOnly).toBe(false);
    });

    it('main, a dispatch and any other event run everything without asking git', () => {
        for (const [event, ref] of [['push', 'refs/heads/main'], ['workflow_dispatch', 'refs/heads/labs/x'], ['workflow_dispatch', 'refs/heads/main'], ['schedule', 'refs/heads/main'], ['', '']]) {
            const { git, calls } = fakeGit(['docs/plans/STATUS-ux.md']);
            expect(decide({ event, ref, baseSha: 'abc', git }).docsOnly, `${event} ${ref}`).toBe(false);
            expect(calls, `${event} ${ref}`).toEqual([]);
        }
    });
});

/**
 * UX-P7.13c S1 (the architecture-advisor's implementation ruling P4 (a)): `product_code` is true for a path under `src/`
 * outside `src/test/`, and for every case that cannot be diffed.
 */
describe('ci-changes: the product-code decision (UX-P7.13c)', () => {
    const at = (files: string[], event = 'push', ref = 'refs/heads/labs/ux-p7-13c', extra: { baseSha?: string; before?: string } = {}) => {
        const fake = fakeGit(files, 'feed');
        const git = (args: string[]): string => (args[0] === 'rev-parse' ? 'cafe' : fake.git(args));
        return { result: decideProductCode({ event, ref, baseSha: extra.baseSha ?? '', before: extra.before ?? '', git }), calls: fake.calls };
    };

    it('src/test/ alone, or no src/ file, is not product code; any other src/ file is', () => {
        expect(isProductCode(['src/test/ui/v2/capture/capture.ui.test.ts', 'scripts/ci-changes.mjs', 'docs/plans/STATUS-ux.md'])).toBe(false);
        expect(isProductCode(['README.md', '.github/workflows/ci.yml'])).toBe(false);
        expect(isProductCode(['src/test/lint/a.test.ts', 'src/webview/main/main.css'])).toBe(true);
        expect(isProductCode(['src/extension.ts'])).toBe(true);
        expect(isProductCode(['src/testing/a.ts', 'src/core/x.test.ts'])).toBe(true);
        expect(at(['src/test/lint/a.test.ts']).result).toMatchObject({ productCode: false });
        expect(at(['src/host/a.ts']).result).toMatchObject({ productCode: true });
    });

    it('a branch push diffs from the merge base with origin/main, without renames', () => {
        const { calls } = at(['src/test/a.ts']);
        expect(calls).toEqual([['merge-base', 'origin/main', 'HEAD'], ['diff', '--name-only', '--no-renames', 'feed', 'HEAD']]);
    });

    it('a pull request diffs from the merge base with its base SHA; no base SHA is product code', () => {
        const { result, calls } = at(['src/test/a.ts'], 'pull_request', 'refs/pull/7/merge', { baseSha: '0123abcd' });
        expect(result.productCode).toBe(false);
        expect(calls[0]).toEqual(['merge-base', '0123abcd', 'HEAD']);
        expect(at(['src/test/a.ts'], 'pull_request', 'refs/pull/7/merge').result).toMatchObject({ productCode: true, reason: 'the pull request has no base SHA' });
    });

    it('a push to main diffs from its before commit; an all-zero or missing one is product code', () => {
        const { result, calls } = at(['src/test/a.ts'], 'push', 'refs/heads/main', { before: 'beef' });
        expect(result.productCode).toBe(false);
        expect(calls).toEqual([['diff', '--name-only', '--no-renames', 'cafe', 'HEAD']]);
        expect(at(['src/test/a.ts'], 'push', 'refs/heads/main', { before: '0'.repeat(40) }).result.productCode).toBe(true);
        expect(at(['src/test/a.ts'], 'push', 'refs/heads/main').result.productCode).toBe(true);
    });

    it('a git error, an empty list, a dispatch or any other event is product code', () => {
        const fails = (): string => {
            throw new Error('fatal: bad object beef\nmore');
        };
        expect(decideProductCode({ event: 'push', ref: 'refs/heads/main', baseSha: '', before: 'beef', git: fails })).toEqual({ productCode: true, reason: 'git failed: fatal: bad object beef', files: [] });
        expect(decideProductCode({ event: 'push', ref: 'refs/heads/labs/x', baseSha: '', before: '', git: fails }).productCode).toBe(true);
        expect(at([]).result.productCode).toBe(true);
        for (const event of ['workflow_dispatch', 'schedule', '']) {
            const { result, calls } = at(['src/test/a.ts'], event);
            expect(result.productCode, event).toBe(true);
            expect(calls, event).toEqual([]);
        }
    });
});

describe('ci-changes on a real repository (UX-P7.16)', () => {
    let dir = '';

    afterEach(() => {
        if (dir !== '') {
            rmSync(dir, { recursive: true, force: true });
            dir = '';
        }
    });

    /** A repository whose `origin/main` is its first commit, then `change` applied and committed on a branch. */
    function repository(change: (root: string, git: (args: string[]) => string) => void): (args: string[]) => string {
        dir = mkdtempSync(path.join(os.tmpdir(), 'nuiget-ci-changes-'));
        const git = gitIn(dir);
        const commit = (message: string): void => {
            git(['add', '-A']);
            git(['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', message]);
        };
        git(['init', '-q']);
        mkdirSync(path.join(dir, 'src'));
        mkdirSync(path.join(dir, 'docs/plans'), { recursive: true });
        writeFileSync(path.join(dir, 'src/a.ts'), 'export const a = 1;\n'.repeat(20));
        writeFileSync(path.join(dir, 'docs/plans/STATUS-ux.md'), '# tracker\n');
        commit('base');
        git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
        change(dir, git);
        commit('change');
        return git;
    }

    it('a rename out of src/ into docs/plans/ lists the old path and is not docs-only', () => {
        const git = repository((_root, run) => run(['mv', 'src/a.ts', 'docs/plans/a.ts']));
        const result = decide({ event: 'push', ref: 'refs/heads/labs/x', baseSha: '', git });
        expect(result.files.sort()).toEqual(['docs/plans/a.ts', 'src/a.ts']);
        expect(result.docsOnly).toBe(false);
        // With rename detection git would have listed the new path alone.
        expect(git(['diff', '--name-only', '-M', 'origin/main', 'HEAD'])).toBe('docs/plans/a.ts');
    });

    it('a commit that edits the tracker alone is docs-only', () => {
        const git = repository(root => writeFileSync(path.join(root, 'docs/plans/STATUS-ux.md'), '# tracker\nrow\n'));
        expect(decide({ event: 'push', ref: 'refs/heads/labs/x', baseSha: '', git })).toMatchObject({ docsOnly: true, files: ['docs/plans/STATUS-ux.md'] });
    });

    it('as the changes job runs it: prints the files and both decisions, and writes docs_only and product_code to GITHUB_OUTPUT', () => {
        repository(root => writeFileSync(path.join(root, 'docs/plans/STATUS-ux.md'), '# tracker\nrow\n'));
        const output = path.join(dir, 'github-output.txt');
        const run = (event: string, ref: string): string =>
            execFileSync(process.execPath, [path.join(process.cwd(), 'scripts/ci-changes.mjs')], {
                cwd: dir,
                encoding: 'utf8',
                env: { ...process.env, GITHUB_EVENT_NAME: event, GITHUB_REF: ref, PR_BASE_SHA: '', GITHUB_EVENT_BEFORE: '', GITHUB_OUTPUT: output },
            });
        const stdout = run('push', 'refs/heads/labs/x');
        expect(stdout.replace(/\r\n/g, '\n')).toBe('changed files (1):\n  docs/plans/STATUS-ux.md\nreason: every changed file is under docs/plans/\ndocs_only=true\n'
            + 'product code reason: no changed file since the merge base with origin/main is under src/ outside src/test/\nproduct_code=false\n');
        expect(readFileSync(output, 'utf8')).toBe('docs_only=true\nproduct_code=false\n');
        // UX-P7.13c S1: a push to main with no before commit is product code, failing closed.
        expect(run('push', 'refs/heads/main')).toContain('docs_only=false');
        expect(readFileSync(output, 'utf8')).toBe('docs_only=true\nproduct_code=false\ndocs_only=false\nproduct_code=true\n');
    });

    it('a push to main whose before commit is unreachable is product code (UX-P7.13c)', () => {
        const git = repository(root => writeFileSync(path.join(root, 'docs/plans/STATUS-ux.md'), '# tracker\nrow\n'));
        const before = git(['rev-parse', 'HEAD~1']);
        expect(decideProductCode({ event: 'push', ref: 'refs/heads/main', baseSha: '', before, git })).toMatchObject({ productCode: false, files: ['docs/plans/STATUS-ux.md'] });
        expect(decideProductCode({ event: 'push', ref: 'refs/heads/main', baseSha: '', before: 'f'.repeat(40), git }).productCode).toBe(true);
    });

    it('a repository without origin/main is not docs-only', () => {
        const git = repository((root, run) => {
            writeFileSync(path.join(root, 'docs/plans/STATUS-ux.md'), '# tracker\nrow\n');
            run(['update-ref', '-d', 'refs/remotes/origin/main']);
        });
        expect(decide({ event: 'push', ref: 'refs/heads/labs/x', baseSha: '', git })).toMatchObject({ docsOnly: false, files: [] });
    });
});
