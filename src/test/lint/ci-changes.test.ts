import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    API_TIMEOUT_MS, TESTED_JOBS, TESTED_WORKFLOW, WALK_LIMIT, decide, decideProductCode, decideWithTested, findTested, githubApi, gitIn, isDocsOnly,
    isProductCode, missingTestedStep,
} from '../../../scripts/ci-changes.mjs';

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

const branchPush = (files: string[]) => decide({ event: 'push', ref: 'refs/heads/labs/ux-p7-16', git: fakeGit(files).git });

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
        decide({ event: 'push', ref: 'refs/heads/labs/ux-p7-16', git });
        expect(calls).toEqual([['merge-base', 'origin/main', 'HEAD'], ['diff', '--name-only', '--no-renames', 'feed', 'HEAD']]);
    });

    it('a pull request event runs everything without asking git: CI makes no pull request run (UX-P7.16b)', () => {
        for (const event of ['pull_request', 'pull_request_target']) {
            const { git, calls } = fakeGit(['docs/plans/STATUS-ux.md'], 'feed');
            expect(decide({ event, ref: 'refs/pull/7/merge', git }), event).toEqual({ docsOnly: false, reason: `a ${event} runs everything`, files: [] });
            expect(calls, event).toEqual([]);
        }
    });

    it('a git failure is not docs-only', () => {
        const git = (): string => {
            throw new Error('fatal: Not a valid object name origin/main\nmore');
        };
        expect(decide({ event: 'push', ref: 'refs/heads/labs/x', git })).toEqual({
            docsOnly: false,
            reason: 'git failed: fatal: Not a valid object name origin/main',
            files: [],
        });
        // An empty merge base is a missing base.
        expect(decide({ event: 'push', ref: 'refs/heads/labs/x', git: fakeGit(['docs/plans/a.md'], '').git }).docsOnly).toBe(false);
    });

    it('main, a dispatch and any other event run everything without asking git', () => {
        for (const [event, ref] of [['push', 'refs/heads/main'], ['workflow_dispatch', 'refs/heads/labs/x'], ['workflow_dispatch', 'refs/heads/main'], ['schedule', 'refs/heads/main'], ['', '']]) {
            const { git, calls } = fakeGit(['docs/plans/STATUS-ux.md']);
            expect(decide({ event, ref, git }).docsOnly, `${event} ${ref}`).toBe(false);
            expect(calls, `${event} ${ref}`).toEqual([]);
        }
    });
});

/**
 * UX-P7.13c S1 (the architecture-advisor's implementation ruling P4 (a)): `product_code` is true for a path under `src/`
 * outside `src/test/`, and for every case that cannot be diffed.
 */
describe('ci-changes: the product-code decision (UX-P7.13c)', () => {
    const at = (files: string[], event = 'push', ref = 'refs/heads/labs/ux-p7-13c', extra: { before?: string } = {}) => {
        const fake = fakeGit(files, 'feed');
        const git = (args: string[]): string => (args[0] === 'rev-parse' ? 'cafe' : fake.git(args));
        return { result: decideProductCode({ event, ref, before: extra.before ?? '', git }), calls: fake.calls };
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

    it('a pull request event is product code without asking git: CI makes no pull request run (UX-P7.16b)', () => {
        for (const event of ['pull_request', 'pull_request_target']) {
            const { result, calls } = at(['src/test/a.ts'], event, 'refs/pull/7/merge');
            expect(result, event).toEqual({ productCode: true, reason: `a ${event} has no push diff`, files: [] });
            expect(calls, event).toEqual([]);
        }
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
        expect(decideProductCode({ event: 'push', ref: 'refs/heads/main', before: 'beef', git: fails })).toEqual({ productCode: true, reason: 'git failed: fatal: bad object beef', files: [] });
        expect(decideProductCode({ event: 'push', ref: 'refs/heads/labs/x', before: '', git: fails }).productCode).toBe(true);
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
        const result = decide({ event: 'push', ref: 'refs/heads/labs/x', git });
        expect(result.files.sort()).toEqual(['docs/plans/a.ts', 'src/a.ts']);
        expect(result.docsOnly).toBe(false);
        // With rename detection git would have listed the new path alone.
        expect(git(['diff', '--name-only', '-M', 'origin/main', 'HEAD'])).toBe('docs/plans/a.ts');
    }, 30_000);

    it('a commit that edits the tracker alone is docs-only', () => {
        const git = repository(root => writeFileSync(path.join(root, 'docs/plans/STATUS-ux.md'), '# tracker\nrow\n'));
        expect(decide({ event: 'push', ref: 'refs/heads/labs/x', git })).toMatchObject({ docsOnly: true, files: ['docs/plans/STATUS-ux.md'] });
    }, 30_000);

    it('as the changes job runs it: prints the files and both decisions, and writes docs_only and product_code to GITHUB_OUTPUT', () => {
        repository(root => writeFileSync(path.join(root, 'docs/plans/STATUS-ux.md'), '# tracker\nrow\n'));
        const output = path.join(dir, 'github-output.txt');
        const run = (event: string, ref: string): string =>
            execFileSync(process.execPath, [path.join(process.cwd(), 'scripts/ci-changes.mjs')], {
                cwd: dir,
                encoding: 'utf8',
                env: { ...process.env, GITHUB_EVENT_NAME: event, GITHUB_REF: ref, GITHUB_REF_NAME: ref.replace(/^refs\/heads\//, ''), GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: '', GITHUB_EVENT_BEFORE: '', GITHUB_OUTPUT: output },
            });
        const stdout = run('push', 'refs/heads/labs/x');
        expect(stdout.replace(/\r\n/g, '\n')).toBe('changed files (1):\n  docs/plans/STATUS-ux.md\nreason: every changed file is under docs/plans/\n'
            + 'tested commit: not read: the merge-base rule decided\ndocs_only=true\ntested_sha=\ntested_run=\n'
            + 'product code reason: no changed file since the merge base with origin/main is under src/ outside src/test/\nproduct_code=false\n');
        expect(readFileSync(output, 'utf8')).toBe('docs_only=true\ntested_sha=\ntested_run=\nproduct_code=false\n');
        // UX-P7.13c S1: a push to main with no before commit is product code, failing closed.
        expect(run('push', 'refs/heads/main')).toContain('docs_only=false');
        expect(readFileSync(output, 'utf8')).toBe('docs_only=true\ntested_sha=\ntested_run=\nproduct_code=false\ndocs_only=false\ntested_sha=\ntested_run=\nproduct_code=true\n');
    }, 30_000);

    it('a push to main whose before commit is unreachable is product code (UX-P7.13c)', () => {
        const git = repository(root => writeFileSync(path.join(root, 'docs/plans/STATUS-ux.md'), '# tracker\nrow\n'));
        const before = git(['rev-parse', 'HEAD~1']);
        expect(decideProductCode({ event: 'push', ref: 'refs/heads/main', before, git })).toMatchObject({ productCode: false, files: ['docs/plans/STATUS-ux.md'] });
        expect(decideProductCode({ event: 'push', ref: 'refs/heads/main', before: 'f'.repeat(40), git }).productCode).toBe(true);
    }, 30_000);

    it('a repository without origin/main is not docs-only', () => {
        const git = repository((root, run) => {
            writeFileSync(path.join(root, 'docs/plans/STATUS-ux.md'), '# tracker\nrow\n');
            run(['update-ref', '-d', 'refs/remotes/origin/main']);
        });
        expect(decide({ event: 'push', ref: 'refs/heads/labs/x', git })).toMatchObject({ docsOnly: false, files: [] });
    }, 30_000);
});

/**
 * UX-P7.16c (the architecture-advisor's ruling of 2026-12-19, DO 16 to 20, in `docs/plans/handoff/faster-flow-rulings.md`
 * §2): a commit that changes only `docs/plans/**` after a fully tested commit of its branch is docs-only. The tested commit
 * is read from the CI workflow's own push runs of this branch and repository, green on their latest attempt, with every job
 * and step of TESTED_JOBS concluded `success`; every unknown keeps the merge-base result. No test touches the network: the
 * API is a fake, and `githubApi` is given a fake `fetch`.
 */
const REPOSITORY = 'gasrulle/nuiget';
const BRANCH = 'labs/ux-p7-16c';
const REF = `refs/heads/${BRANCH}`;

type Step = { name: string; conclusion: string | null };
type Job = { name: string; conclusion: string | null; steps: Step[] };
type Run = Record<string, unknown>;

/** A push run of ci.yml on the branch, green on its latest attempt, unless `extra` says otherwise. */
const greenRun = (sha: string, id: number, extra: Run = {}): Run => ({
    id, event: 'push', head_branch: BRANCH, head_sha: sha, path: TESTED_WORKFLOW, head_repository: { full_name: REPOSITORY },
    status: 'completed', conclusion: 'success', run_attempt: 1, ...extra,
});

/** The latest jobs of a run that ran everything: the tested jobs with their steps green, beside two other jobs. */
function fullJobs(): Job[] {
    return [
        { name: 'Changes', conclusion: 'success', steps: [{ name: 'List the changed files', conclusion: 'success' }] },
        ...Object.entries(TESTED_JOBS).map(([name, steps]) => ({
            name,
            conclusion: 'success',
            steps: [{ name: 'Check the changes job', conclusion: 'success' }, { name: 'Note a docs-only change', conclusion: 'skipped' }, ...steps.map(step => ({ name: step, conclusion: 'success' }))],
        })),
        { name: 'Build & Package', conclusion: 'success', steps: [] },
    ];
}

/** The same jobs with one change made to the job named `name`. */
function jobsWith(name: string, change: (job: Job) => Job | undefined): Job[] {
    return fullJobs().flatMap(job => {
        if (job.name !== name) {
            return [job];
        }
        const changed = change(job);
        return changed === undefined ? [] : [changed];
    });
}

/**
 * A fake of the GitHub REST API: the runs list by head SHA and the jobs list by run id, paged by the route's `per_page` and
 * `page`. It records every route; `fail(route)` may reject one.
 */
function fakeApi(runs: Record<string, Run[]>, jobs: Record<string, Job[]>, fail?: (route: string) => Error | undefined) {
    const routes: string[] = [];
    const api = async (route: string): Promise<unknown> => {
        routes.push(route);
        const error = fail?.(route);
        if (error !== undefined) {
            throw error;
        }
        const query = new URLSearchParams(route.slice(route.indexOf('?') + 1));
        const perPage = Number(query.get('per_page'));
        const page = Number(query.get('page'));
        const slice = <T>(list: T[]): T[] => list.slice((page - 1) * perPage, page * perPage);
        const jobsOf = /\/actions\/runs\/(\d+)\/jobs\?/.exec(route);
        if (jobsOf !== null) {
            const list = jobs[jobsOf[1]] ?? [];
            return { total_count: list.length, jobs: slice(list) };
        }
        const list = runs[query.get('head_sha') ?? ''] ?? [];
        return { total_count: list.length, workflow_runs: slice(list) };
    };
    return { api, routes };
}

/**
 * A fake git for a branch whose merge base is `mb` and whose commits before HEAD are `commits`, newest first. `diffs` maps
 * a start commit to the paths changed since it (`mb` for the merge-base rule).
 */
function walkGit(commits: string[], diffs: Record<string, string[]>) {
    const calls: string[][] = [];
    const git = (args: string[]): string => {
        calls.push(args);
        if (args[0] === 'merge-base') {
            return 'mb';
        }
        if (args[0] === 'rev-list') {
            const max = Number(/^--max-count=(\d+)$/.exec(args[2])?.[1]);
            return commits.slice(0, max).join('\n');
        }
        return (diffs[args[3]] ?? []).join('\n');
    };
    return { git, calls };
}

const X = 'a'.repeat(40);
const Y = 'b'.repeat(40);
const NOTE = ['docs/plans/handoff/P7.16c.md'];
const CODE = ['scripts/ci-changes.mjs', 'docs/plans/handoff/P7.16c.md'];

/** The decision of a branch push whose parent is X, fully tested by run 7 unless `runs` or `jobs` say otherwise. */
async function onBranch(options: { runs?: Record<string, Run[]>; jobs?: Record<string, Job[]>; commits?: string[]; diffs?: Record<string, string[]>; fail?: (route: string) => Error | undefined } = {}) {
    const { git, calls } = walkGit(options.commits ?? [X], { mb: CODE, [X]: NOTE, ...options.diffs });
    const { api, routes } = fakeApi(options.runs ?? { [X]: [greenRun(X, 7)] }, options.jobs ?? { 7: fullJobs() }, options.fail);
    const result = await decideWithTested({ event: 'push', ref: REF, refName: BRANCH, repository: REPOSITORY, git, api });
    return { result, calls, routes };
}

describe('ci-changes: the tested-commit path (UX-P7.16c)', () => {
    it('a note after a fully tested parent is docs-only, naming the commit and its run', async () => {
        const { result, calls, routes } = await onBranch();
        expect(result).toEqual({
            docsOnly: true,
            reason: `every file changed since ${X}, fully tested by run 7, is under docs/plans/`,
            files: NOTE,
            testedSha: X,
            testedRun: '7',
            testedReason: `${X} was fully tested by run 7`,
        });
        expect(calls).toEqual([
            ['merge-base', 'origin/main', 'HEAD'], ['diff', '--name-only', '--no-renames', 'mb', 'HEAD'],
            ['merge-base', 'origin/main', 'HEAD'], ['rev-list', '--first-parent', `--max-count=${WALK_LIMIT + 1}`, 'mb..HEAD^'],
            ['diff', '--name-only', '--no-renames', X, 'HEAD'],
        ]);
        expect(routes).toEqual([
            `/repos/${REPOSITORY}/actions/runs?head_sha=${X}&event=push&branch=labs%2Fux-p7-16c&per_page=100&page=1`,
            `/repos/${REPOSITORY}/actions/runs/7/jobs?filter=latest&per_page=100&page=1`,
        ]);
    });

    it('a tested ancestor two commits back: the walk passes a commit whose run was cancelled', async () => {
        const { result } = await onBranch({
            commits: [Y, X],
            runs: { [Y]: [greenRun(Y, 8, { conclusion: 'cancelled' })], [X]: [greenRun(X, 7)] },
            diffs: { [X]: ['docs/plans/STATUS-ux.md', ...NOTE] },
        });
        expect(result).toMatchObject({ docsOnly: true, testedSha: X, testedRun: '7', files: ['docs/plans/STATUS-ux.md', ...NOTE] });
    });

    it('reads only the CI workflow\'s own push run of that SHA on this branch and repository', async () => {
        for (const [label, extra] of [
            ['another branch', { head_branch: 'labs/other' }],
            ['a dispatch on the same SHA', { event: 'workflow_dispatch' }],
            ['a pull request run', { event: 'pull_request' }],
            ['another workflow', { path: '.github/workflows/publish.yml' }],
            ['another repository', { head_repository: { full_name: 'someone/nuiget' } }],
            ['another SHA', { head_sha: Y }],
            ['an attempt in progress over a green first attempt', { status: 'in_progress', conclusion: null, run_attempt: 2 }],
            ['a red latest attempt over a green first one', { conclusion: 'failure', run_attempt: 2 }],
            // The status is read on its own, whatever the conclusion field holds.
            ['a run whose status is not completed', { status: 'queued' }],
        ] as const) {
            const { result, routes } = await onBranch({ runs: { [X]: [greenRun(X, 7, extra)] } });
            expect(result, label).toMatchObject({ docsOnly: false, reason: 'a changed file is outside docs/plans/', files: CODE, testedSha: '', testedRun: '' });
            expect(result.testedReason, label).toBe('not found: no fully tested commit among the 1 before HEAD since the merge base');
            expect(routes.some(route => route.includes('/jobs?')), label).toBe(false);
        }
    });

    it('a run whose UI or E2E steps were skipped, or a job or step that is missing, is not fully tested', async () => {
        const cases: [string, Job[]][] = [
            ['the UI merge skipped', jobsWith('UI', job => ({ ...job, steps: job.steps.map(step => (step.name === 'Merge the shards' ? { ...step, conclusion: 'skipped' } : step)) }))],
            ['an E2E test step skipped', jobsWith('E2E (stable)', job => ({ ...job, steps: job.steps.map(step => (step.name === 'Run E2E tests' ? { ...step, conclusion: 'skipped' } : step)) }))],
            ['the classic pass skipped', jobsWith('UI shard (C)', job => ({ ...job, steps: job.steps.map(step => (step.name === 'Capture the classic look' ? { ...step, conclusion: 'skipped' } : step)) }))],
            ['a shard\'s capture step missing', jobsWith('UI shard (A)', job => ({ ...job, steps: job.steps.filter(step => step.name !== 'Capture the Modern shard') }))],
            ['a job missing', jobsWith('E2E (1.90.0)', () => undefined)],
            ['a job skipped', jobsWith('UI shard (B)', job => ({ ...job, conclusion: 'skipped' }))],
            ['a job twice', [...fullJobs(), { name: 'UI', conclusion: 'success', steps: [{ name: 'Merge the shards', conclusion: 'success' }] }]],
        ];
        for (const [label, jobs] of cases) {
            expect(missingTestedStep(jobs), label).toBeDefined();
            const { result } = await onBranch({ jobs: { 7: jobs } });
            expect(result.docsOnly, label).toBe(false);
        }
        expect(missingTestedStep(fullJobs())).toBeUndefined();
    });

    it('reads the jobs over every page: the UI job on page 2', async () => {
        const filler = Array.from({ length: 100 }, (_, i) => ({ name: `Other ${i}`, conclusion: 'success', steps: [] }));
        const { result, routes } = await onBranch({ jobs: { 7: [...filler, ...fullJobs()] } });
        expect(result).toMatchObject({ docsOnly: true, testedSha: X, testedRun: '7' });
        expect(routes.filter(route => route.includes('/jobs?'))).toEqual([
            `/repos/${REPOSITORY}/actions/runs/7/jobs?filter=latest&per_page=100&page=1`,
            `/repos/${REPOSITORY}/actions/runs/7/jobs?filter=latest&per_page=100&page=2`,
        ]);
    });

    it('an API failure, a timeout, a 4xx answer, bad JSON or a missing token keeps the merge-base result', async () => {
        for (const [label, fail] of [
            ['the runs list fails', (route: string) => (route.includes('runs?head_sha') ? new Error('HTTP 403 for /repos') : undefined)],
            ['the jobs list times out', (route: string) => (route.includes('/jobs?') ? new Error('The operation was aborted due to timeout') : undefined)],
        ] as const) {
            const { result } = await onBranch({ fail });
            expect(result, label).toMatchObject({ docsOnly: false, reason: 'a changed file is outside docs/plans/', testedSha: '', testedRun: '' });
            expect(result.testedReason, label).toMatch(/^not found: the API failed: /);
        }
        // The first failure ends the walk: an older tested commit is not read after it.
        const { routes } = await onBranch({ commits: [Y, X], fail: route => (route.includes(`head_sha=${Y}`) ? new Error('HTTP 500') : undefined) });
        expect(routes).toHaveLength(1);
        // Answers of a shape the script does not know.
        for (const body of [{}, { total_count: 1 }, { workflow_runs: [] }, null]) {
            const { git } = walkGit([X], { mb: CODE, [X]: NOTE });
            const result = await decideWithTested({ event: 'push', ref: REF, refName: BRANCH, repository: REPOSITORY, git, api: async () => body });
            expect(result.docsOnly, JSON.stringify(body)).toBe(false);
        }
        const { git, calls } = walkGit([X], { mb: CODE, [X]: NOTE });
        expect(await decideWithTested({ event: 'push', ref: REF, refName: BRANCH, repository: REPOSITORY, git, api: undefined })).toMatchObject({ docsOnly: false, testedReason: 'not read: no token' });
        expect(calls).toHaveLength(2);
    });

    it('a list past the page limit, no merge base, or a git error on the tested diff keeps the merge-base result', async () => {
        // The runs list claims more runs than ten pages hold.
        const endless = async (route: string): Promise<unknown> => (route.includes('runs?head_sha')
            ? { total_count: 5000, workflow_runs: Array.from({ length: 100 }, () => greenRun(Y, 9)) }
            : { total_count: 0, jobs: [] });
        const { git } = walkGit([X], { mb: CODE, [X]: NOTE });
        const result = await decideWithTested({ event: 'push', ref: REF, refName: BRANCH, repository: REPOSITORY, git, api: endless });
        expect(result).toMatchObject({ docsOnly: false, testedSha: '' });
        expect(result.testedReason).toMatch(/^not found: the API failed: .* has more than 10 pages$/);
        // No merge base: decide() reads it as a missing base, and so does the walk.
        const { api } = fakeApi({ [X]: [greenRun(X, 7)] }, { 7: fullJobs() });
        const noBase = (args: string[]): string => (args[0] === 'merge-base' ? '' : NOTE.join('\n'));
        expect(await findTested({ refName: BRANCH, repository: REPOSITORY, git: noBase, api })).toEqual({ sha: '', run: '', reason: 'no merge base with origin/main' });
        expect(await decideWithTested({ event: 'push', ref: REF, refName: BRANCH, repository: REPOSITORY, git: noBase, api })).toMatchObject({
            docsOnly: false, reason: 'no merge base with origin/main', testedReason: 'not found: no merge base with origin/main',
        });
        // The diff from the tested commit fails.
        const { git: walk } = walkGit([X], { mb: CODE });
        const diffFails = (args: string[]): string => {
            if (args[0] === 'diff' && args[3] === X) {
                throw new Error(`fatal: bad object ${X}\nmore`);
            }
            return walk(args);
        };
        expect(await decideWithTested({ event: 'push', ref: REF, refName: BRANCH, repository: REPOSITORY, git: diffFails, api })).toMatchObject({
            docsOnly: false, testedSha: '', testedReason: `${X} was fully tested by run 7, but git failed: fatal: bad object ${X}`,
        });
    });

    it('the walk stops at its limit', async () => {
        const commits = Array.from({ length: WALK_LIMIT + 5 }, (_, i) => i.toString(16).padStart(40, '0'));
        const { result, routes } = await onBranch({ commits, runs: { [commits[WALK_LIMIT]]: [greenRun(commits[WALK_LIMIT], 7)] }, diffs: { [commits[WALK_LIMIT]]: NOTE } });
        expect(result).toMatchObject({ docsOnly: false, testedReason: `not found: no fully tested commit within the walk limit of ${WALK_LIMIT}` });
        expect(routes).toHaveLength(WALK_LIMIT);
        expect(new Set(routes).size).toBe(WALK_LIMIT);
    });

    it('a change outside docs/plans/ since the tested commit, an empty diff or a git error keeps the merge-base result', async () => {
        expect((await onBranch({ diffs: { [X]: ['docs/plans/a.md', 'docs/design/tokens.json'] } })).result).toMatchObject({
            docsOnly: false, testedReason: `${X} was fully tested by run 7, but since it a file changed outside docs/plans/`,
        });
        expect((await onBranch({ diffs: { [X]: [] } })).result).toMatchObject({ docsOnly: false, testedReason: `${X} was fully tested by run 7, but since it no file changed` });
        const { api } = fakeApi({ [X]: [greenRun(X, 7)] }, { 7: fullJobs() });
        const failing = (args: string[]): string => {
            if (args[0] === 'rev-list') {
                throw new Error('fatal: ambiguous argument \'mb..HEAD^\'\nmore');
            }
            return args[0] === 'merge-base' ? 'mb' : CODE.join('\n');
        };
        expect(await decideWithTested({ event: 'push', ref: REF, refName: BRANCH, repository: REPOSITORY, git: failing, api })).toMatchObject({
            docsOnly: false, testedReason: 'not found: git failed: fatal: ambiguous argument \'mb..HEAD^\'',
        });
    });

    it('main, a dispatch, any other event or a missing branch or repository name reads no run', async () => {
        for (const [event, ref, refName, repository] of [
            ['push', 'refs/heads/main', 'main', REPOSITORY], ['workflow_dispatch', REF, BRANCH, REPOSITORY], ['pull_request', 'refs/pull/7/merge', '7/merge', REPOSITORY],
            ['push', 'refs/tags/v2.0.4', 'v2.0.4', REPOSITORY], ['push', REF, '', REPOSITORY], ['push', REF, BRANCH, ''],
        ]) {
            const { api, routes } = fakeApi({ [X]: [greenRun(X, 7)] }, { 7: fullJobs() });
            const result = await decideWithTested({ event, ref, refName, repository, git: walkGit([X], { mb: CODE, [X]: NOTE }).git, api });
            expect(result.docsOnly, `${event} ${ref}`).toBe(false);
            expect(routes, `${event} ${ref}`).toEqual([]);
        }
    });

    it('a change docs-only since the merge base reads no run', async () => {
        const { result, routes } = await onBranch({ diffs: { mb: NOTE } });
        expect(result).toEqual({ docsOnly: true, reason: 'every changed file is under docs/plans/', files: NOTE, testedSha: '', testedRun: '', testedReason: 'not read: the merge-base rule decided' });
        expect(routes).toEqual([]);
    });
});

describe('ci-changes: the API reader (UX-P7.16c)', () => {
    type Init = { headers: Record<string, string>; signal: AbortSignal };
    const answer = (status: number, text: string) => ({ ok: status >= 200 && status < 300, status, text: async () => text });

    it('asks with the token and the API version, and parses a 2xx answer', async () => {
        const seen: [string, Init][] = [];
        const api = githubApi({ token: 't0ken', apiUrl: 'https://api.example.invalid', fetchImpl: async (url: string, init: Init) => {
            seen.push([url, init]);
            return answer(200, '{"total_count":0,"jobs":[]}');
        } });
        expect(await api('/repos/o/r/actions/runs/1/jobs?filter=latest')).toEqual({ total_count: 0, jobs: [] });
        expect(seen[0][0]).toBe('https://api.example.invalid/repos/o/r/actions/runs/1/jobs?filter=latest');
        expect(seen[0][1].headers).toEqual({ Accept: 'application/vnd.github+json', Authorization: 'Bearer t0ken', 'X-GitHub-Api-Version': '2022-11-28' });
        expect(seen[0][1].signal).toBeInstanceOf(AbortSignal);
        expect(API_TIMEOUT_MS).toBe(10_000);
    });

    it('rejects a non-2xx answer, bad JSON and an answer past its timeout', async () => {
        await expect(githubApi({ token: 't', fetchImpl: async () => answer(404, '{"message":"Not Found"}') })('/x')).rejects.toThrow('HTTP 404 for /x');
        await expect(githubApi({ token: 't', fetchImpl: async () => answer(200, '<html>') })('/x')).rejects.toThrow('bad JSON for /x');
        const hangs = (_url: string, init: Init) => new Promise<ReturnType<typeof answer>>((_resolve, reject) => {
            init.signal.addEventListener('abort', () => reject(init.signal.reason));
        });
        await expect(githubApi({ token: 't', timeoutMs: 20, fetchImpl: hangs })('/x')).rejects.toThrow();
        // Through the decision: the timeout reads as unknown.
        const { git } = walkGit([X], { mb: CODE, [X]: NOTE });
        const result = await decideWithTested({ event: 'push', ref: REF, refName: BRANCH, repository: REPOSITORY, git, api: githubApi({ token: 't', timeoutMs: 20, fetchImpl: hangs }) });
        expect(result).toMatchObject({ docsOnly: false, testedSha: '' });
        expect(result.testedReason).toMatch(/^not found: the API failed: /);
    });
});

describe('ci-changes: the tested-commit path on a real repository (UX-P7.16c)', () => {
    let dir = '';

    afterEach(() => {
        if (dir !== '') {
            rmSync(dir, { recursive: true, force: true });
            dir = '';
        }
    });

    /** A repository whose `origin/main` is its first commit; `commit` writes files and commits them, returning the SHA. */
    function repository() {
        dir = mkdtempSync(path.join(os.tmpdir(), 'nuiget-ci-tested-'));
        const git = gitIn(dir);
        const commit = (message: string, files: Record<string, string> = {}): string => {
            for (const [file, text] of Object.entries(files)) {
                mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
                writeFileSync(path.join(dir, file), text);
            }
            git(['add', '-A']);
            git(['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', message]);
            return git(['rev-parse', 'HEAD']);
        };
        git(['init', '-q', '-b', 'work']);
        const base = commit('base', { 'src/a.ts': 'export const a = 1;\n', 'docs/plans/STATUS-ux.md': '# tracker\n', 'docs/plans/a.md': '# a\n'.repeat(20) });
        git(['update-ref', 'refs/remotes/origin/main', base]);
        return { git, commit, base };
    }

    const decideAt = (git: (args: string[]) => string, tested: Record<string, number>) => {
        const runs = Object.fromEntries(Object.entries(tested).map(([sha, id]) => [sha, [greenRun(sha, id)]]));
        const jobs = Object.fromEntries(Object.values(tested).map(id => [String(id), fullJobs()]));
        return decideWithTested({ event: 'push', ref: REF, refName: BRANCH, repository: REPOSITORY, git, api: fakeApi(runs, jobs).api });
    };

    it('as the changes job runs it on a code change: no token, or an API that cannot be reached, exits 0 and writes false', () => {
        const { commit } = repository();
        commit('work', { 'src/b.ts': 'export const b = 2;\n' });
        commit('more work', { 'src/b.ts': 'export const b = 3;\n' });
        const output = path.join(dir, 'github-output.txt');
        const run = (token: string): string => {
            const env: Record<string, string | undefined> = {
                ...process.env, GITHUB_EVENT_NAME: 'push', GITHUB_REF: REF, GITHUB_REF_NAME: BRANCH, GITHUB_REPOSITORY: REPOSITORY,
                GITHUB_TOKEN: token, GITHUB_API_URL: 'http://127.0.0.1:1', GITHUB_EVENT_BEFORE: '', GITHUB_OUTPUT: output,
            };
            // A local port: never through a proxy.
            for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy', 'NODE_USE_ENV_PROXY']) {
                delete env[key];
            }
            writeFileSync(output, '');
            const stdout = execFileSync(process.execPath, [path.join(process.cwd(), 'scripts/ci-changes.mjs')], { cwd: dir, encoding: 'utf8', env });
            return stdout.replace(/\r\n/g, '\n');
        };
        const none = run('');
        expect(none).toContain('reason: a changed file is outside docs/plans/\ntested commit: not read: no token\ndocs_only=false\ntested_sha=\ntested_run=\n');
        expect(readFileSync(output, 'utf8')).toBe('docs_only=false\ntested_sha=\ntested_run=\nproduct_code=true\n');
        const unreachable = run('t0ken');
        expect(unreachable).toMatch(/\ntested commit: not found: the API failed: [^\n]+\ndocs_only=false\ntested_sha=\ntested_run=\n/);
        expect(readFileSync(output, 'utf8')).toBe('docs_only=false\ntested_sha=\ntested_run=\nproduct_code=true\n');
    }, 30_000);

    it('a tested ancestor two commits back', async () => {
        const { git, commit } = repository();
        const work = commit('work', { 'src/b.ts': 'export const b = 2;\n' });
        commit('note 1', { 'docs/plans/handoff/P7.16c.md': '# note\n' });
        commit('note 2', { 'docs/plans/STATUS-ux.md': '# tracker\nrow\n' });
        expect(await decideAt(git, { [work]: 11 })).toMatchObject({ docsOnly: true, testedSha: work, testedRun: '11', files: ['docs/plans/STATUS-ux.md', 'docs/plans/handoff/P7.16c.md'] });
        expect((await decideAt(git, {})).docsOnly).toBe(false);
    }, 30_000);

    it('a rename out of docs/plans/ after the tested commit lists both paths and is not docs-only', async () => {
        const { git, commit } = repository();
        const work = commit('work', { 'src/b.ts': 'export const b = 2;\n' });
        git(['mv', 'docs/plans/a.md', 'src/a.md']);
        commit('move');
        const result = await decideAt(git, { [work]: 11 });
        expect(result.docsOnly).toBe(false);
        expect(result.testedReason).toBe(`${work} was fully tested by run 11, but since it a file changed outside docs/plans/`);
    }, 30_000);

    it('a fully tested update-merge commit followed by a note is docs-only; a note after an untested merge is not', async () => {
        const { git, commit, base } = repository();
        const work = commit('work', { 'src/b.ts': 'export const b = 2;\n' });
        git(['checkout', '-q', '-b', 'main', base]);
        const advanced = commit('main moves', { 'src/c.ts': 'export const c = 3;\n' });
        git(['update-ref', 'refs/remotes/origin/main', advanced]);
        git(['checkout', '-q', 'work']);
        git(['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'merge', '-q', '--no-edit', 'origin/main']);
        const merge = git(['rev-parse', 'HEAD']);
        commit('note', { 'docs/plans/handoff/P7.16c.md': '# note\n' });
        expect(git(['rev-list', '--first-parent', `${advanced}..HEAD^`]).split('\n')).toEqual([merge, work]);
        expect(await decideAt(git, { [merge]: 12, [work]: 11 })).toMatchObject({ docsOnly: true, testedSha: merge, testedRun: '12', files: ['docs/plans/handoff/P7.16c.md'] });
        // The merge untested: the walk reaches the work commit, and the diff from it holds main's change.
        const untested = await decideAt(git, { [work]: 11 });
        expect(untested).toMatchObject({ docsOnly: false, testedSha: '', reason: 'a changed file is outside docs/plans/' });
        expect(untested.testedReason).toBe(`${work} was fully tested by run 11, but since it a file changed outside docs/plans/`);
    }, 30_000);

    it('the walk follows the first parent: a tested commit merged in from main is not read', async () => {
        const { git, commit, base } = repository();
        commit('work', { 'src/b.ts': 'export const b = 2;\n' });
        git(['checkout', '-q', '-b', 'main', base]);
        const advanced = commit('main moves', { 'docs/plans/m.md': '# m\n' });
        git(['checkout', '-q', 'work']);
        git(['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'merge', '-q', '--no-edit', 'main']);
        commit('note', { 'docs/plans/handoff/P7.16c.md': '# note\n' });
        const { api, routes } = fakeApi({ [advanced]: [greenRun(advanced, 13)] }, { 13: fullJobs() });
        const result = await decideWithTested({ event: 'push', ref: REF, refName: BRANCH, repository: REPOSITORY, git, api });
        expect(result.docsOnly).toBe(false);
        expect(routes.some(route => route.includes(advanced))).toBe(false);
    }, 30_000);
});
