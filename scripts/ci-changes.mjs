#!/usr/bin/env node
// Decides whether a CI run's change touches only `docs/plans/**` (UX-P7.16; the architecture-advisor's ruling of
// 2026-12-18, DO 1, and the design-advisor's follow-up 1, DO 1, in docs/plans/handoff/P7.16-rulings.md). The `changes`
// job of `.github/workflows/ci.yml` runs it, and the `e2e` and `ui` jobs skip their steps when it prints
// `docs_only=true`. It fails closed: a push to `main`, a `workflow_dispatch`, any other event, a missing base, an empty
// list or any git error gives `docs_only=false`, so every job runs.
//
// The list is `git diff --name-only --no-renames <merge base> HEAD`: without `--no-renames` a file moved from `src/` into
// `docs/plans/` would list only its new path. The merge base is taken with `origin/main` on a branch push, and with the
// pull request's base SHA (`PR_BASE_SHA`) on a `pull_request` run (until UX-P7.16b). The prefix is exactly `docs/plans/`:
// `docs/design/` is read by the capture suite, so never `docs/`.
//
// It also decides whether the change is product code (UX-P7.13c, the rulings' S1 in docs/plans/handoff/P7.13c-rulings.md
// and the architecture-advisor's implementation ruling P4): `product_code=true` when the list holds a path under `src/`
// outside `src/test/`. A UI job's summary labels a `[retry]` line of such a run ` on a product-code commit`, a stop-and-ask.
// It fails closed the other way: a push to `main` is diffed from its `before` commit (an all-zero, missing or unreachable
// one gives true), a branch push and a pull request from the same merge base as `docs_only`, and a dispatch, any other
// event, a git error or an empty list give `product_code=true`.
//
// Usage: node scripts/ci-changes.mjs   (from the repository's root, CI's default working directory; reads
// GITHUB_EVENT_NAME, GITHUB_REF, PR_BASE_SHA and GITHUB_EVENT_BEFORE; writes `docs_only=<value>` and
// `product_code=<value>` to GITHUB_OUTPUT when it is set; prints the changed files and both decisions; exits 0 whatever
// it decides)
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
 * Only a branch push and a pull request are diffed; every other case is `docsOnly: false` without asking git.
 */
export function decide({ event, ref, baseSha, git }) {
    if (event === 'push' && ref === 'refs/heads/main') {
        return { docsOnly: false, reason: 'a push to main runs everything', files: [] };
    }
    let base;
    if (event === 'push') {
        base = 'origin/main';
    } else if (event === 'pull_request') {
        if (!baseSha) {
            return { docsOnly: false, reason: 'the pull request has no base SHA', files: [] };
        }
        base = baseSha;
    } else {
        return { docsOnly: false, reason: `a ${event || 'run with no event'} runs everything`, files: [] };
    }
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
export function decideProductCode({ event, ref, baseSha, before, git }) {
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
        } else if (event === 'pull_request') {
            if (!baseSha) {
                return { productCode: true, reason: 'the pull request has no base SHA', files: [] };
            }
            start = git(['merge-base', baseSha, 'HEAD']);
            label = `the merge base with ${baseSha}`;
        } else {
            return { productCode: true, reason: `a ${event || 'run with no event'} has no push or pull request diff`, files: [] };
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const result = decide({
        event: process.env.GITHUB_EVENT_NAME ?? '',
        ref: process.env.GITHUB_REF ?? '',
        baseSha: process.env.PR_BASE_SHA ?? '',
        git: gitIn(process.cwd()),
    });
    console.log(`changed files (${result.files.length}):`);
    for (const file of result.files) {
        console.log(`  ${file}`);
    }
    console.log(`reason: ${result.reason}`);
    console.log(`docs_only=${result.docsOnly}`);
    const product = decideProductCode({
        event: process.env.GITHUB_EVENT_NAME ?? '',
        ref: process.env.GITHUB_REF ?? '',
        baseSha: process.env.PR_BASE_SHA ?? '',
        before: process.env.GITHUB_EVENT_BEFORE ?? '',
        git: gitIn(process.cwd()),
    });
    console.log(`product code reason: ${product.reason}`);
    console.log(`product_code=${product.productCode}`);
    if (process.env.GITHUB_OUTPUT) {
        appendFileSync(process.env.GITHUB_OUTPUT, `docs_only=${result.docsOnly}\nproduct_code=${product.productCode}\n`);
    }
}
