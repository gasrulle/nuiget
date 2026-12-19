#!/usr/bin/env node
// Decides whether a CI run's change touches only `docs/plans/**` (UX-P7.16; the architecture-advisor's ruling of
// 2026-12-18, DO 1, and the design-advisor's follow-up 1, DO 1, in docs/plans/handoff/P7.16-rulings.md). The `changes`
// job of `.github/workflows/ci.yml` runs it, and the `e2e` and `ui` jobs skip their steps when it prints
// `docs_only=true`. It fails closed: a push to `main`, a `workflow_dispatch`, any other event, a missing base, an empty
// list or any git error gives `docs_only=false`, so every job runs.
//
// The list is `git diff --name-only --no-renames <merge base> HEAD`: without `--no-renames` a file moved from `src/` into
// `docs/plans/` would list only its new path. The merge base is taken with `origin/main`; only a branch push is diffed,
// since CI runs once per push and makes no pull request run (UX-P7.16b). The prefix is exactly `docs/plans/`:
// `docs/design/` is read by the capture suite, so never `docs/`.
//
// It also decides whether the change is product code (UX-P7.13c, the rulings' S1 in docs/plans/handoff/P7.13c-rulings.md
// and the architecture-advisor's implementation ruling P4): `product_code=true` when the list holds a path under `src/`
// outside `src/test/`. A UI job's summary labels a `[retry]` line of such a run ` on a product-code commit`, a stop-and-ask.
// It fails closed the other way: a push to `main` is diffed from its `before` commit (an all-zero, missing or unreachable
// one gives true), a branch push from the same merge base as `docs_only`, and a dispatch, any other event, a git error
// or an empty list give `product_code=true`.
//
// A commit that changes only `docs/plans/**` after a fully tested commit of its branch is docs-only too (UX-P7.16c; the
// architecture-advisor's ruling of 2026-12-19, DO 16 to 20, in docs/plans/handoff/faster-flow-rulings.md §2). When the
// merge-base rule reads false on a push to a branch other than `main`, the script walks at most WALK_LIMIT commits of
// `git rev-list --first-parent <merge base>..HEAD^`, newest first, and takes the first commit X whose own push run of
// ci.yml on this branch and repository is completed and green on its latest attempt, with every job and step of
// TESTED_JOBS concluded `success` (never `skipped`). When `git diff --name-only --no-renames X HEAD` is non-empty and
// wholly under `docs/plans/`, it prints `docs_only=true` with `tested_sha=X` and `tested_run=<id>`. The decision rests on
// the diff from a tree a run fully tested, so a cancelled run, a rerun or a merge commit can only lose the saving. It
// fails closed: no such commit, a missing token, a non-2xx answer, bad JSON, an API call over API_TIMEOUT_MS, a git error
// or the walk limit leave the merge-base result, and the script still exits 0 (a failed changes job turns E2E and UI
// red, which is not a full run). Nothing is cached across runs; only push runs of this branch are read.
//
// Usage: node scripts/ci-changes.mjs   (from the repository's root, CI's default working directory; reads
// GITHUB_EVENT_NAME, GITHUB_REF, GITHUB_REF_NAME, GITHUB_REPOSITORY, GITHUB_API_URL, GITHUB_EVENT_BEFORE and the
// changes job's GITHUB_TOKEN; writes `docs_only`, `tested_sha`, `tested_run` and `product_code` to GITHUB_OUTPUT when it
// is set; prints the changed files and the decisions; exits 0 whatever it decides)
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The one prefix a docs-only change may touch. */
export const DOCS_ONLY_PREFIX = 'docs/plans/';

/** True when the list is non-empty and every path starts with exactly `docs/plans/`. */
export function isDocsOnly(files) {
    return files.length > 0 && files.every(file => file.startsWith(DOCS_ONLY_PREFIX));
}

/** Runs git in `cwd` and returns its trimmed standard output; throws on a non-zero exit. */
export function gitIn(cwd) {
    return args => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/**
 * The decision for one run: `{ docsOnly, reason, files }`. `git(args)` returns git's output or throws.
 * Only a branch push is diffed; every other case is `docsOnly: false` without asking git.
 */
export function decide({ event, ref, git }) {
    if (event === 'push' && ref === 'refs/heads/main') {
        return { docsOnly: false, reason: 'a push to main runs everything', files: [] };
    }
    if (event !== 'push') {
        return { docsOnly: false, reason: `a ${event || 'run with no event'} runs everything`, files: [] };
    }
    const base = 'origin/main';
    let files;
    try {
        const mergeBase = git(['merge-base', base, 'HEAD']);
        if (!mergeBase) {
            return { docsOnly: false, reason: `no merge base with ${base}`, files: [] };
        }
        const output = git(['diff', '--name-only', '--no-renames', mergeBase, 'HEAD']);
        files = output === '' ? [] : output.split('\n').map(line => line.trim()).filter(line => line !== '');
    } catch (error) {
        const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
        return { docsOnly: false, reason: `git failed: ${message}`, files: [] };
    }
    if (files.length === 0) {
        return { docsOnly: false, reason: `no file changed since the merge base with ${base}`, files };
    }
    const docsOnly = isDocsOnly(files);
    return {
        docsOnly,
        reason: docsOnly ? `every changed file is under ${DOCS_ONLY_PREFIX}` : `a changed file is outside ${DOCS_ONLY_PREFIX}`,
        files,
    };
}

/** True when a path lies under `src/` outside `src/test/`: product code, for S1 of UX-P7.13c. */
export function isProductCode(files) {
    return files.some(file => file.startsWith('src/') && !file.startsWith('src/test/'));
}

/**
 * The product-code decision for one run (UX-P7.13c S1): `{ productCode, reason, files }`. `git(args)` returns git's output
 * or throws. Every case that cannot be diffed is `productCode: true`.
 */
export function decideProductCode({ event, ref, before, git }) {
    let start;
    let label;
    try {
        if (event === 'push' && ref === 'refs/heads/main') {
            if (!before || /^0+$/.test(before)) {
                return { productCode: true, reason: 'a push to main with no before commit', files: [] };
            }
            start = git(['rev-parse', '--verify', `${before}^{commit}`]);
            label = `the push's before commit ${before}`;
        } else if (event === 'push') {
            start = git(['merge-base', 'origin/main', 'HEAD']);
            label = 'the merge base with origin/main';
        } else {
            return { productCode: true, reason: `a ${event || 'run with no event'} has no push diff`, files: [] };
        }
        if (!start) {
            return { productCode: true, reason: 'no commit to diff from', files: [] };
        }
        const output = git(['diff', '--name-only', '--no-renames', start, 'HEAD']);
        const files = output === '' ? [] : output.split('\n').map(line => line.trim()).filter(line => line !== '');
        if (files.length === 0) {
            return { productCode: true, reason: `no file changed since ${label}`, files };
        }
        const productCode = isProductCode(files);
        return {
            productCode,
            reason: productCode ? `a changed file since ${label} is under src/ outside src/test/` : `no changed file since ${label} is under src/ outside src/test/`,
            files,
        };
    } catch (error) {
        const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
        return { productCode: true, reason: `git failed: ${message}`, files: [] };
    }
}

/** The workflow whose push runs prove a tree fully tested (UX-P7.16c). */
export const TESTED_WORKFLOW = '.github/workflows/ci.yml';

/**
 * The jobs a fully tested run must hold, by the name the jobs API reports, with the steps each must have concluded
 * `success` (never `skipped`): the steps a docs-only change skips. `ci-workflow.test.ts` holds that every name exists in
 * `ci.yml` and that these jobs are exactly the jobs that read `docs_only` (UX-P7.16c; the architecture-advisor's ruling of
 * 2026-12-19, DO 16 and 17, in `docs/plans/handoff/faster-flow-rulings.md` §2).
 */
export const TESTED_JOBS = Object.freeze({
    'E2E (1.90.0)': Object.freeze(['Run E2E tests']),
    'E2E (stable)': Object.freeze(['Run E2E tests']),
    'UI': Object.freeze(['Merge the shards']),
    'UI shard (A)': Object.freeze(['Capture the Modern shard']),
    'UI shard (B)': Object.freeze(['Capture the Modern shard']),
    'UI shard (C)': Object.freeze(['Run the v2 suites', 'Capture the classic look']),
});

/** At most this many commits before HEAD are read for a fully tested one. */
export const WALK_LIMIT = 20;

/** Each API call, its body included, ends within this many milliseconds or reads as unknown. */
export const API_TIMEOUT_MS = 10_000;

/** Pages read per list at most; a list longer than that reads as unknown. */
const PAGE_LIMIT = 10;
const PER_PAGE = 100;

/**
 * A GitHub REST reader: `api(route)` resolves to the parsed JSON of a 2xx answer and rejects on anything else (a non-2xx
 * status, bad JSON, the timeout, a network error). `fetchImpl` is injected by the tests, so none touches the network.
 *
 * @param {{ token: string, apiUrl?: string, timeoutMs?: number, fetchImpl?: (url: string, init: { headers: Record<string, string>, signal: AbortSignal }) => Promise<{ ok: boolean, status: number, text(): Promise<string> }> }} options
 * @returns {(route: string) => Promise<any>}
 */
export function githubApi({ token, apiUrl = 'https://api.github.com', timeoutMs = API_TIMEOUT_MS, fetchImpl = globalThis.fetch }) {
    return async route => {
        const signal = AbortSignal.timeout(timeoutMs);
        const response = await fetchImpl(`${apiUrl}${route}`, {
            headers: {
                Accept: 'application/vnd.github+json',
                Authorization: `Bearer ${token}`,
                'X-GitHub-Api-Version': '2022-11-28',
            },
            signal,
        });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status} for ${route}`);
        }
        const text = await response.text();
        try {
            return JSON.parse(text);
        } catch {
            throw new Error(`bad JSON for ${route}`);
        }
    };
}

/** Every item of a paged list, `key` naming the array; rejects on a shape it does not know or a list past PAGE_LIMIT. */
async function readAll(api, route, key) {
    const items = [];
    for (let page = 1; page <= PAGE_LIMIT; page++) {
        const body = await api(`${route}&per_page=${PER_PAGE}&page=${page}`);
        const list = body?.[key];
        if (!Array.isArray(list) || typeof body.total_count !== 'number') {
            throw new Error(`bad JSON for ${route}: no ${key} list`);
        }
        items.push(...list);
        if (list.length < PER_PAGE || items.length >= body.total_count) {
            return items;
        }
    }
    throw new Error(`${route} has more than ${PAGE_LIMIT} pages`);
}

/** True when a run is the CI workflow's own push run of `sha` on this branch and repository, green on its latest attempt. */
export function isGreenPushRun(run, { sha, refName, repository }) {
    return run?.event === 'push'
        && run.head_branch === refName
        && run.head_sha === sha
        && run.path === TESTED_WORKFLOW
        && run.head_repository?.full_name === repository
        && run.status === 'completed'
        && run.conclusion === 'success';
}

/** The first job or step of TESTED_JOBS a run's latest jobs do not show concluded `success`, or undefined when none. */
export function missingTestedStep(jobs) {
    for (const [name, steps] of Object.entries(TESTED_JOBS)) {
        const held = jobs.filter(job => job?.name === name);
        if (held.length !== 1) {
            return `${held.length} jobs named ${name}`;
        }
        const [job] = held;
        if (job.conclusion !== 'success') {
            return `the job ${name} concluded ${job.conclusion}`;
        }
        for (const step of steps) {
            const found = (job.steps ?? []).filter(item => item?.name === step);
            if (found.length !== 1 || found[0].conclusion !== 'success') {
                return `the step "${step}" of ${name} ${found.length === 1 ? `concluded ${found[0].conclusion}` : 'is missing'}`;
            }
        }
    }
    return undefined;
}

/**
 * The newest commit before HEAD on the branch's first-parent line since the merge base with `origin/main` whose own push
 * run of the CI workflow fully tested it: `{ sha, run, reason }`, `sha` empty when none is found or anything is unknown.
 * The first API failure ends the walk.
 */
export async function findTested({ refName, repository, git, api }) {
    let commits;
    try {
        const mergeBase = git(['merge-base', 'origin/main', 'HEAD']);
        if (!mergeBase) {
            return { sha: '', run: '', reason: 'no merge base with origin/main' };
        }
        const output = git(['rev-list', '--first-parent', `--max-count=${WALK_LIMIT + 1}`, `${mergeBase}..HEAD^`]);
        commits = output === '' ? [] : output.split('\n').map(line => line.trim()).filter(line => line !== '');
    } catch (error) {
        return { sha: '', run: '', reason: `git failed: ${firstLine(error)}` };
    }
    const walked = commits.slice(0, WALK_LIMIT);
    const branch = encodeURIComponent(refName);
    for (const sha of walked) {
        let runs;
        try {
            runs = await readAll(api, `/repos/${repository}/actions/runs?head_sha=${sha}&event=push&branch=${branch}`, 'workflow_runs');
        } catch (error) {
            return { sha: '', run: '', reason: `the API failed: ${firstLine(error)}` };
        }
        for (const run of runs.filter(item => isGreenPushRun(item, { sha, refName, repository }))) {
            let jobs;
            try {
                jobs = await readAll(api, `/repos/${repository}/actions/runs/${run.id}/jobs?filter=latest`, 'jobs');
            } catch (error) {
                return { sha: '', run: '', reason: `the API failed: ${firstLine(error)}` };
            }
            if (missingTestedStep(jobs) === undefined) {
                return { sha, run: String(run.id), reason: `${sha} was fully tested by run ${run.id}` };
            }
        }
    }
    if (commits.length > WALK_LIMIT) {
        return { sha: '', run: '', reason: `no fully tested commit within the walk limit of ${WALK_LIMIT}` };
    }
    return { sha: '', run: '', reason: `no fully tested commit among the ${walked.length} before HEAD since the merge base` };
}

const firstLine = error => (error instanceof Error ? error.message : String(error)).split('\n')[0];

/**
 * The docs-only decision with UX-P7.16c's tested-ancestor path: `{ docsOnly, reason, files, testedSha, testedRun,
 * testedReason }`. The merge-base rule of UX-P7.16 decides first and unchanged. When it reads false on a branch push, the
 * newest fully tested commit X before HEAD (`findTested`) decides instead when `git diff --name-only --no-renames X HEAD`
 * is non-empty and wholly under `docs/plans/`. Every other case keeps the merge-base result; `api` is undefined when no
 * token was given. It never throws.
 */
export async function decideWithTested({ event, ref, refName, repository, git, api }) {
    const base = decide({ event, ref, git });
    const keep = testedReason => ({ ...base, testedSha: '', testedRun: '', testedReason });
    if (base.docsOnly) {
        return keep('not read: the merge-base rule decided');
    }
    if (event !== 'push' || !ref.startsWith('refs/heads/') || ref === 'refs/heads/main') {
        return keep('not read: only a push to a branch other than main reads one');
    }
    if (!refName || !repository) {
        return keep('not read: no branch or repository name');
    }
    if (api === undefined) {
        return keep('not read: no token');
    }
    let tested;
    try {
        tested = await findTested({ refName, repository, git, api });
    } catch (error) {
        return keep(`not found: ${firstLine(error)}`);
    }
    if (tested.sha === '') {
        return keep(`not found: ${tested.reason}`);
    }
    let files;
    try {
        const output = git(['diff', '--name-only', '--no-renames', tested.sha, 'HEAD']);
        files = output === '' ? [] : output.split('\n').map(line => line.trim()).filter(line => line !== '');
    } catch (error) {
        return keep(`${tested.reason}, but git failed: ${firstLine(error)}`);
    }
    if (!isDocsOnly(files)) {
        const what = files.length === 0 ? 'no file changed' : `a file changed outside ${DOCS_ONLY_PREFIX}`;
        return keep(`${tested.reason}, but since it ${what}`);
    }
    return {
        docsOnly: true,
        reason: `every file changed since ${tested.sha}, fully tested by run ${tested.run}, is under ${DOCS_ONLY_PREFIX}`,
        files,
        testedSha: tested.sha,
        testedRun: tested.run,
        testedReason: tested.reason,
    };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const token = process.env.GITHUB_TOKEN ?? '';
    const result = await decideWithTested({
        event: process.env.GITHUB_EVENT_NAME ?? '',
        ref: process.env.GITHUB_REF ?? '',
        refName: process.env.GITHUB_REF_NAME ?? '',
        repository: process.env.GITHUB_REPOSITORY ?? '',
        git: gitIn(process.cwd()),
        api: token === '' ? undefined : githubApi({ token, apiUrl: process.env.GITHUB_API_URL || undefined }),
    });
    console.log(`changed files (${result.files.length}):`);
    for (const file of result.files) {
        console.log(`  ${file}`);
    }
    console.log(`reason: ${result.reason}`);
    console.log(`tested commit: ${result.testedReason}`);
    console.log(`docs_only=${result.docsOnly}`);
    console.log(`tested_sha=${result.testedSha}`);
    console.log(`tested_run=${result.testedRun}`);
    const product = decideProductCode({
        event: process.env.GITHUB_EVENT_NAME ?? '',
        ref: process.env.GITHUB_REF ?? '',
        before: process.env.GITHUB_EVENT_BEFORE ?? '',
        git: gitIn(process.cwd()),
    });
    console.log(`product code reason: ${product.reason}`);
    console.log(`product_code=${product.productCode}`);
    if (process.env.GITHUB_OUTPUT) {
        appendFileSync(process.env.GITHUB_OUTPUT, `docs_only=${result.docsOnly}\ntested_sha=${result.testedSha}\ntested_run=${result.testedRun}\nproduct_code=${product.productCode}\n`);
    }
}
