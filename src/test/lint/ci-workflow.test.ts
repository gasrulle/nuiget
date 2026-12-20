import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TESTED_JOBS, TESTED_WORKFLOW } from '../../../scripts/ci-changes.mjs';

/**
 * UX-P7.16 (the architecture-advisor's ruling of 2026-12-18, UX-P7.16 DO 1 to 5, in `docs/plans/handoff/P7.16-rulings.md`
 * §1, and its follow-up of 2026-12-19 on `continue-on-error`, in `docs/plans/handoff/P7.16.md`): the CI workflow skips the
 * E2E and UI work of a change that touches only `docs/plans/**`, and fails closed. A required check keeps its name, is
 * never skipped by a job-level `if:` (whether a skipped matrix job reports under its expanded name is not verified, H1),
 * and a job that reads the `changes` job's output fails unless that job succeeded. Each rule is a function of the
 * workflow's text, so the negative cases plant a defect and expect the rule to report it.
 */
// Windows runners check text files out with CRLF line endings.
const CI = readFileSync(path.join(process.cwd(), '.github/workflows/ci.yml'), 'utf8').replace(/\r\n/g, '\n');

/** The shell the runners run `bash` steps in; on Windows Git's, never the WSL launcher that `bash` may resolve to. */
const BASH = process.platform === 'win32' && existsSync(path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe'))
    ? path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe')
    : 'bash';

/** The required checks of the `main` ruleset, as job names, and the matrix values that expand them. */
const REQUIRED = ['Lint', 'Build & Package', 'Test (${{ matrix.os }})', 'E2E (${{ matrix.vscode }})', 'UI'];
const GUARD = "needs.changes.outputs.docs_only != 'true'";
const SUMMARY = 'not run: the change touches only docs/plans/**';
/** The docs-only line as each guarded job writes it: the SUMMARY prefix, then " since <sha> (run <id>)" under UX-P7.16c. */
const SUMMARY_LINE = 'echo "' + SUMMARY + '${TESTED_SHA:+ since $TESTED_SHA (run $TESTED_RUN)}" >> "$GITHUB_STEP_SUMMARY"';
const NOTE_ENV = '        env:\n          TESTED_SHA: ${{ needs.changes.outputs.tested_sha }}\n          TESTED_RUN: ${{ needs.changes.outputs.tested_run }}\n';
/** The two informational jobs that may carry `continue-on-error` (plan D8, P7.2a), and nothing else. */
const INFORMATIONAL = ['benchmark', 'perf'];
/** The UI shard jobs' key (UX-P7.16a), which the aggregating job UI needs. */
const SHARD_JOB = 'ui-shard';
/** The triggers of ci.yml since UX-P7.16b: one run per push on every branch, and the dispatch. */
const TRIGGERS = ['push', 'workflow_dispatch'];
const PUSH_TRIGGER = '  push:\n    branches: [ "**" ]\n';
/** No run on main is cancelled (UX-P7.16b; `docs/plans/handoff/faster-flow-rulings.md` §2 DO 3). */
const CANCEL_IN_PROGRESS = "${{ github.ref != 'refs/heads/main' }}";
/** The one workflow that may name a pull request event (it enables auto-merge on Dependabot's pull requests). */
const PULL_REQUEST_WORKFLOW = 'dependabot-auto-merge.yml';

/** Every job of a workflow by key, each from its key line to the next job's. */
function jobsOf(workflow: string): Map<string, string> {
    const body = workflow.slice(workflow.indexOf('\njobs:\n') + '\njobs:\n'.length);
    const jobs = new Map<string, string>();
    const keys = [...body.matchAll(/^ {2}([a-z][\w-]*):$/gm)];
    keys.forEach((match, i) => jobs.set(match[1], body.slice(match.index, keys[i + 1]?.index ?? body.length)));
    return jobs;
}

/** The value of a job-level key (four spaces in), or undefined. */
const jobKey = (job: string, key: string): string | undefined => new RegExp(`^ {4}${key}: (.*)$`, 'm').exec(job)?.[1];

/** A job's steps, each from its `- ` line to the next step's; comment lines between steps go with the step before. */
function stepsOf(job: string): string[] {
    const start = job.indexOf('\n    steps:\n');
    if (start === -1) {
        return [];
    }
    const steps = job.slice(start + '\n    steps:\n'.length);
    const heads = [...steps.matchAll(/^ {6}- /gm)];
    return heads.map((match, i) => steps.slice(match.index, heads[i + 1]?.index ?? steps.length));
}

/** A step's `if:` (eight spaces in), or undefined. */
const stepIf = (step: string): string | undefined => /^ {8}if: (.*)$/m.exec(step)?.[1];
/** A step's label for a finding: its name, or its first line. */
const stepLabel = (step: string): string => /^ {6}- (?:name: )?(.*)$/m.exec(step)?.[1] ?? step;
/** The keys a job needs. */
const needsOf = (job: string): string[] => (jobKey(job, 'needs') ?? '').replace(/[[\]]/g, '').split(',').map(key => key.trim()).filter(key => key !== '');

/** Every rule of the row, as findings on the workflow's text: an empty list is a pass. */
function workflowProblems(workflow: string): string[] {
    const problems: string[] = [];
    const jobs = jobsOf(workflow);

    const on = /^on:\n((?:[ #].*\n|\n)*)/m.exec(workflow)?.[1] ?? '';
    if (/^\s*paths(?:-ignore)?:/m.test(on)) {
        problems.push('on: has a paths or paths-ignore filter');
    }
    // UX-P7.16b: exactly a push on every branch (a branch filter leaves tags out) and the dispatch, no pull request run.
    const triggers = [...on.matchAll(/^ {2}([a-z_]+):/gm)].map(match => match[1]);
    if (triggers.join(',') !== TRIGGERS.join(',')) {
        problems.push(`on: has the triggers [${triggers.join(', ')}], not [${TRIGGERS.join(', ')}]`);
    }
    const push = /^ {2}push:\n(?: {4}.*\n|\n)*/m.exec(on)?.[0].replace(/\n+$/, '\n');
    if (push !== PUSH_TRIGGER) {
        problems.push('on.push is not exactly branches: [ "**" ]');
    }
    const cancel = /^concurrency:\n(?:[ #].*\n)*? {2}cancel-in-progress: (.*)$/m.exec(workflow)?.[1];
    if (cancel !== CANCEL_IN_PROGRESS) {
        problems.push(`concurrency.cancel-in-progress is ${cancel ?? 'missing'}, not ${CANCEL_IN_PROGRESS}`);
    }

    for (const name of REQUIRED) {
        const holders = [...jobs].filter(([, job]) => jobKey(job, 'name') === name).map(([key]) => key);
        if (holders.length !== 1) {
            problems.push(`the required name "${name}" is held by ${holders.length} jobs`);
            continue;
        }
        const condition = jobKey(jobs.get(holders[0]) ?? '', 'if');
        if (condition !== undefined && condition !== '${{ !cancelled() }}') {
            problems.push(`the required job ${holders[0]} has the job-level if: ${condition}`);
        }
    }

    for (const name of ['E2E (${{ matrix.vscode }})', 'UI']) {
        for (const [key, job] of jobs) {
            if (jobKey(job, 'name') === name && !needsOf(job).includes('changes')) {
                problems.push(`${key} (${name}) does not need changes`);
            }
        }
    }

    // UX-P7.16a: the required check UI aggregates the shard jobs and fails unless every one of them succeeded, whatever
    // docs_only says (architecture-advisor follow-up 1 DO 4): its first step checks the shards' result beside the changes job's.
    for (const [key, job] of jobs) {
        if (jobKey(job, 'name') !== 'UI') {
            continue;
        }
        if (!needsOf(job).includes(SHARD_JOB)) {
            problems.push(`${key} (UI) does not need ${SHARD_JOB}`);
        }
        const check = stepsOf(job)[0] ?? '';
        if (!check.includes(`SHARDS_RESULT: \${{ needs.${SHARD_JOB}.result }}`) || !check.includes('if [ "$SHARDS_RESULT" != "success" ]; then')) {
            problems.push(`${key}'s first step does not fail unless the shard jobs succeeded`);
        }
    }

    for (const [key, job] of jobs) {
        if (!needsOf(job).includes('changes')) {
            continue;
        }
        if (jobKey(job, 'if') !== '${{ !cancelled() }}') {
            problems.push(`${key} needs changes without the job-level if: \${{ !cancelled() }}`);
        }
        const [check, note, ...rest] = stepsOf(job);
        if (!check?.includes('CHANGES_RESULT: ${{ needs.changes.result }}') || !check.includes('if [ "$CHANGES_RESULT" != "success" ]; then') || !check.includes('exit 1') || stepIf(check) !== undefined) {
            problems.push(`${key}'s first step does not fail unless the changes job succeeded`);
        }
        if (stepIf(note ?? '') !== "needs.changes.outputs.docs_only == 'true'" || !note?.includes(`\n${NOTE_ENV}        run: |\n          ${SUMMARY_LINE}\n`)) {
            problems.push(`${key}'s second step does not write the docs-only line to the job summary`);
        }
        for (const step of rest) {
            const condition = stepIf(step);
            if (condition !== GUARD && !(condition?.endsWith(` && ${GUARD}`) ?? false)) {
                problems.push(`${key}'s step "${stepLabel(step)}" is not guarded by ${GUARD}`);
            }
        }
    }

    const coe: string[] = [];
    for (const [key, job] of jobs) {
        const value = jobKey(job, 'continue-on-error');
        if (value !== undefined) {
            coe.push(key);
            if (value !== 'true') {
                problems.push(`${key} has continue-on-error: ${value}`);
            }
        }
        for (const step of stepsOf(job)) {
            if (/^ {8}continue-on-error:/m.test(step)) {
                problems.push(`${key}'s step "${stepLabel(step)}" has continue-on-error`);
            }
        }
        for (const informational of INFORMATIONAL) {
            if (needsOf(job).includes(informational)) {
                problems.push(`${key} needs the informational job ${informational}`);
            }
        }
    }
    if (coe.join(',') !== INFORMATIONAL.join(',')) {
        problems.push(`the jobs with continue-on-error are [${coe.join(', ')}], not [${INFORMATIONAL.join(', ')}]`);
    }
    return problems;
}

/** The workflow with the text of one job or step replaced; fails when `from` is not in the workflow exactly once. */
function plant(from: string, to: string): string {
    expect(CI.split(from).length, from).toBe(2);
    return CI.replace(from, to);
}

describe('the CI workflow ci.yml (UX-P7.16)', () => {
    const jobs = jobsOf(CI);

    it('meets every rule of the row', () => {
        expect(workflowProblems(CI)).toEqual([]);
    });

    it('keeps the required names, each once, with the matrix values that expand them', () => {
        for (const name of REQUIRED) {
            expect(CI.split(`\n    name: ${name}\n`).length, name).toBe(2);
        }
        expect(jobKey(jobs.get('lint') ?? '', 'name')).toBe('Lint');
        expect(jobKey(jobs.get('build') ?? '', 'name')).toBe('Build & Package');
        expect(jobKey(jobs.get('ui') ?? '', 'name')).toBe('UI');
        expect(jobs.get('test')).toContain('\n        os: [ ubuntu-latest, windows-latest ]\n');
        expect(jobs.get('e2e')).toContain("\n        vscode: [ '1.90.0', 'stable' ]\n");
    });

    it('runs E2E and the UI shards after changes alone, UI after them, and Build & Package after E2E as before', () => {
        expect(needsOf(jobs.get('e2e') ?? '')).toEqual(['changes']);
        expect(needsOf(jobs.get('ui') ?? '')).toEqual(['changes', 'ui-shard']);
        expect(needsOf(jobs.get('ui-shard') ?? '')).toEqual(['changes']);
        expect(needsOf(jobs.get('build') ?? '')).toEqual(['lint', 'test', 'e2e']);
        expect([...jobs].filter(([, job]) => needsOf(job).includes('changes')).map(([key]) => key)).toEqual(['e2e', 'ui', 'ui-shard']);
    });

    it('fails UI unless changes and every shard succeeded, and passes a docs-only change only with its shards green (UX-P7.16a)', () => {
        // The aggregate's first step, run as the runner runs it, for each result the two needs can end with.
        const check = stepsOf(jobs.get('ui') ?? '')[0] ?? '';
        const script = /^ {8}run: \|\n((?: {10}.*\n?)+)/m.exec(check)?.[1].replace(/^ {10}/gm, '');
        expect(script, 'the first step\'s script').toBeDefined();
        const exitOf = (changes: string, shards: string): number | null => spawnSync(BASH, ['-c', script ?? ''], {
            env: { ...process.env, CHANGES_RESULT: changes, SHARDS_RESULT: shards }, encoding: 'utf8',
        }).status;
        expect(exitOf('success', 'success')).toBe(0);
        for (const shards of ['skipped', 'failure', 'cancelled', '']) {
            expect(exitOf('success', shards), `shards ${shards}`).toBe(1);
        }
        for (const changes of ['skipped', 'failure', 'cancelled']) {
            expect(exitOf(changes, 'success'), `changes ${changes}`).toBe(1);
        }
        expect(jobKey(jobs.get('ui') ?? '', 'timeout-minutes')).toBe('15');
        expect(jobs.get('ui')).toContain('\n    permissions:\n      contents: read\n      actions: read\n');
    });

    it('has a changes job that runs the script on the full history, without credentials or a third-party action', () => {
        const changes = jobs.get('changes') ?? '';
        expect(jobKey(changes, 'runs-on')).toBe('ubuntu-latest');
        expect(jobKey(changes, 'timeout-minutes')).toBe('5');
        expect(jobKey(changes, 'if')).toBeUndefined();
        expect(needsOf(changes)).toEqual([]);
        expect(changes).toContain('\n      docs_only: ${{ steps.changes.outputs.docs_only }}\n');
        const steps = stepsOf(changes);
        expect(steps).toHaveLength(2);
        expect(steps[0]).toMatch(/^ {6}- uses: actions\/checkout@[0-9a-f]{40} # v[\d.]+\n/);
        expect(steps[0]).toContain('\n          fetch-depth: 0\n');
        expect(steps[0]).toContain('\n          persist-credentials: false\n');
        expect(steps[1]).toContain('\n        id: changes\n');
        // UX-P7.16b: no pull request run, so no pull request base.
        expect(steps[1]).not.toContain('PR_BASE_SHA');
        expect(steps[1]).toContain('\n        run: node scripts/ci-changes.mjs\n');
        // The checkout is ci.yml's own pin; no action outside actions/ anywhere in the workflow.
        const checkout = /uses: (actions\/checkout@[0-9a-f]{40})/.exec(jobs.get('lint') ?? '')?.[1];
        expect(steps[0]).toContain(`uses: ${checkout} `);
        expect([...CI.matchAll(/uses: ([^@\s]+)@/g)].map(match => match[1]).filter(action => !action.startsWith('actions/'))).toEqual([]);
    });

    it('keeps continue-on-error to the two informational jobs (D8, P7.2a) and off every required job and step', () => {
        const coe = [...jobs].filter(([, job]) => jobKey(job, 'continue-on-error') !== undefined).map(([key]) => key);
        expect(coe).toEqual(INFORMATIONAL);
        for (const key of INFORMATIONAL) {
            expect(jobKey(jobs.get(key) ?? '', 'continue-on-error'), key).toBe('true');
        }
        expect(CI.match(/^\s*continue-on-error:/gm)).toHaveLength(2);
    });

    describe('reports each planted defect', () => {
        it('a paths or paths-ignore filter on a trigger', () => {
            expect(workflowProblems(plant(PUSH_TRIGGER, `${PUSH_TRIGGER}    paths-ignore: [ "docs/plans/**" ]\n`))).toEqual(['on: has a paths or paths-ignore filter', 'on.push is not exactly branches: [ "**" ]']);
            expect(workflowProblems(plant(PUSH_TRIGGER, `${PUSH_TRIGGER}    paths:\n      - src/**\n`))).toEqual(['on: has a paths or paths-ignore filter', 'on.push is not exactly branches: [ "**" ]']);
        });

        it('a pull request trigger, another trigger, or a push that is not on every branch alone (UX-P7.16b)', () => {
            expect(workflowProblems(plant(PUSH_TRIGGER, `${PUSH_TRIGGER}  pull_request:\n    branches: [ main ]\n`))).toEqual(['on: has the triggers [push, pull_request, workflow_dispatch], not [push, workflow_dispatch]']);
            expect(workflowProblems(plant(PUSH_TRIGGER, `${PUSH_TRIGGER}  pull_request_target:\n`))).toEqual(['on: has the triggers [push, pull_request_target, workflow_dispatch], not [push, workflow_dispatch]']);
            expect(workflowProblems(plant(PUSH_TRIGGER, `${PUSH_TRIGGER}  schedule:\n    - cron: '0 3 * * *'\n`))).toEqual(['on: has the triggers [push, schedule, workflow_dispatch], not [push, workflow_dispatch]']);
            expect(workflowProblems(plant(PUSH_TRIGGER, '  push:\n    branches: [ main, "labs/**" ]\n'))).toEqual(['on.push is not exactly branches: [ "**" ]']);
            // A tags filter would let a release tag trigger CI.
            expect(workflowProblems(plant(PUSH_TRIGGER, `${PUSH_TRIGGER}    tags: [ "v*" ]\n`))).toEqual(['on.push is not exactly branches: [ "**" ]']);
            expect(workflowProblems(plant(PUSH_TRIGGER, '  push:\n'))).toEqual(['on.push is not exactly branches: [ "**" ]']);
        });

        it('a run on main that a later push may cancel (UX-P7.16b)', () => {
            expect(workflowProblems(plant(`  cancel-in-progress: ${CANCEL_IN_PROGRESS}\n`, '  cancel-in-progress: true\n'))).toEqual([`concurrency.cancel-in-progress is true, not ${CANCEL_IN_PROGRESS}`]);
            expect(workflowProblems(plant(`  cancel-in-progress: ${CANCEL_IN_PROGRESS}\n`, "  cancel-in-progress: ${{ github.ref != 'refs/heads/labs/x' }}\n"))).toEqual([
                `concurrency.cancel-in-progress is \${{ github.ref != 'refs/heads/labs/x' }}, not ${CANCEL_IN_PROGRESS}`,
            ]);
        });

        it('a job-level if on a required job', () => {
            expect(workflowProblems(plant('    name: UI\n    needs: [ changes, ui-shard ]\n    if: ${{ !cancelled() }}\n', "    name: UI\n    needs: [ changes, ui-shard ]\n    if: needs.changes.outputs.docs_only != 'true'\n"))).toEqual([
                "the required job ui has the job-level if: needs.changes.outputs.docs_only != 'true'",
                'ui needs changes without the job-level if: ${{ !cancelled() }}',
            ]);
            expect(workflowProblems(plant('    name: Build & Package\n', "    name: Build & Package\n    if: github.event_name == 'push'\n"))).toEqual([
                "the required job build has the job-level if: github.event_name == 'push'",
            ]);
        });

        it('a renamed or duplicated required name', () => {
            expect(workflowProblems(plant('    name: E2E (${{ matrix.vscode }})\n', '    name: E2E tests (${{ matrix.vscode }})\n'))).toEqual(['the required name "E2E (${{ matrix.vscode }})" is held by 0 jobs']);
            expect(workflowProblems(plant('    name: Changes\n', '    name: UI\n'))).toEqual([
                'the required name "UI" is held by 2 jobs', 'changes (UI) does not need changes',
                'changes (UI) does not need ui-shard', "changes's first step does not fail unless the shard jobs succeeded",
            ]);
        });

        it('a job that needs changes without the result check, or with an unguarded step', () => {
            const e2e = jobs.get('e2e') ?? '';
            const check = stepsOf(e2e)[0];
            expect(workflowProblems(CI.replace(e2e, e2e.replace(check, '')))).toContain("e2e's first step does not fail unless the changes job succeeded");
            const ui = jobs.get('ui') ?? '';
            const vsix = stepsOf(ui).find(step => step.includes('- name: Check VSIX contents\n')) ?? '';
            expect(workflowProblems(CI.replace(ui, ui.replace(vsix, vsix.replace(`        if: ${GUARD}\n`, ''))))).toEqual([`ui's step "Check VSIX contents" is not guarded by ${GUARD}`]);
            const upload = stepsOf(ui).find(step => step.includes('- name: Upload UI log\n')) ?? '';
            expect(workflowProblems(CI.replace(ui, ui.replace(upload, upload.replace(`if: always() && ${GUARD}`, 'if: always()'))))).toEqual([`ui's step "Upload UI log" is not guarded by ${GUARD}`]);
            expect(workflowProblems(plant(`        run: |\n          ${SUMMARY_LINE}\n\n      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        if: ${GUARD}\n        with:\n          persist-credentials: false\n\n      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0\n        if: ${GUARD}\n        with:\n          node-version-file: .nvmrc\n          cache: npm\n\n      # SDK 10`, `        run: |\n          echo "skipped" >> "$GITHUB_STEP_SUMMARY"\n\n      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        if: ${GUARD}\n        with:\n          persist-credentials: false\n\n      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0\n        if: ${GUARD}\n        with:\n          node-version-file: .nvmrc\n          cache: npm\n\n      # SDK 10`))).toEqual(["ui-shard's second step does not write the docs-only line to the job summary"]);
        });

        it('E2E or UI not reading the changes job', () => {
            expect(workflowProblems(plant('    name: UI\n    needs: [ changes, ui-shard ]\n', '    name: UI\n    needs: [ lint, test ]\n'))).toEqual(['ui (UI) does not need changes', 'ui (UI) does not need ui-shard']);
        });

        it('UI without the shards\' result check (UX-P7.16a)', () => {
            expect(workflowProblems(plant('    name: UI\n    needs: [ changes, ui-shard ]\n', '    name: UI\n    needs: [ changes ]\n'))).toEqual(['ui (UI) does not need ui-shard']);
            expect(workflowProblems(plant('          if [ "$SHARDS_RESULT" != "success" ]; then\n', '          if [ "$SHARDS_RESULT" = "failure" ]; then\n'))).toEqual(["ui's first step does not fail unless the shard jobs succeeded"]);
        });

        it('a job that needs changes but runs when it was skipped or failed without the job-level if', () => {
            expect(workflowProblems(plant('    name: E2E (${{ matrix.vscode }})\n    needs: [ changes ]\n    if: ${{ !cancelled() }}\n', '    name: E2E (${{ matrix.vscode }})\n    needs: [ changes ]\n'))).toEqual(['e2e needs changes without the job-level if: ${{ !cancelled() }}']);
            expect(workflowProblems(plant('    name: UI shard (${{ matrix.shard }})\n    needs: [ changes ]\n    if: ${{ !cancelled() }}\n', "    name: UI shard (${{ matrix.shard }})\n    needs: [ changes ]\n    if: needs.changes.outputs.docs_only != 'true'\n"))).toEqual(['ui-shard needs changes without the job-level if: ${{ !cancelled() }}']);
        });

        it('continue-on-error on a required job, on a step, or an informational job in a needs', () => {
            expect(workflowProblems(plant('    name: UI\n', '    name: UI\n    continue-on-error: true\n'))).toEqual(['the jobs with continue-on-error are [ui, benchmark, perf], not [benchmark, perf]']);
            expect(workflowProblems(plant('        id: changes\n', '        id: changes\n        continue-on-error: true\n'))).toEqual(['changes\'s step "List the changed files" has continue-on-error']);
            expect(workflowProblems(plant('    needs: [ lint, test, e2e ]\n', '    needs: [ lint, test, e2e, benchmark ]\n'))).toEqual(['build needs the informational job benchmark']);
            expect(workflowProblems(plant('    name: Perf baseline (informational)\n    runs-on: ubuntu-latest\n    continue-on-error: true\n', '    name: Perf baseline (informational)\n    runs-on: ubuntu-latest\n    continue-on-error: false\n'))).toEqual(['perf has continue-on-error: false']);
        });
    });
});

/**
 * UX-P7.16b (`docs/plans/handoff/P7.16-rulings.md` §1 "UX-P7.16b" DO 1 and 2, §3 DO 7, and
 * `docs/plans/handoff/faster-flow-rulings.md` §2 DO 3): CI runs once per push. ci.yml has exactly a push on every branch
 * and the dispatch, a run on `main` is never cancelled, and no workflow but the Dependabot auto-merge names a pull request
 * event, comments included, so no pull request run comes back by another file.
 */
describe('one CI run per push (UX-P7.16b)', () => {
    const DIR = path.join(process.cwd(), '.github/workflows');
    /** The workflows that name `pull_request` or `pull_request_target`, by file name, from their texts. */
    const namingPullRequest = (texts: Map<string, string>): string[] =>
        [...texts].filter(([, text]) => /pull_request/.test(text)).map(([file]) => file).sort();
    const workflows = new Map(readdirSync(DIR).filter(file => /\.ya?ml$/.test(file)).map(file => [file, readFileSync(path.join(DIR, file), 'utf8')]));

    it('has ci.yml triggered by a push on every branch and the dispatch alone, and never cancels a run on main', () => {
        expect(CI).toContain(`\non:\n`);
        expect(CI.split('\non:\n')[1].split(/\n(?=\S)/)[0]).toMatch(/^(?:\s*#.*\n)* {2}push:\n {4}branches: \[ "\*\*" \]\n {2}workflow_dispatch:\n/);
        expect(CI.match(/^ {2}cancel-in-progress: .*$/gm)).toEqual([`  cancel-in-progress: ${CANCEL_IN_PROGRESS}`]);
        expect(CI).not.toMatch(/pull_request/);
    });

    it('lets no workflow but the Dependabot auto-merge name a pull request event', () => {
        expect(workflows.has('ci.yml')).toBe(true);
        expect(workflows.has(PULL_REQUEST_WORKFLOW)).toBe(true);
        expect(namingPullRequest(workflows)).toEqual([PULL_REQUEST_WORKFLOW]);
    });

    it('reports a pull request event planted in another workflow, in a comment too', () => {
        for (const [file, planted] of [['ci.yml', '  pull_request:\n'], ['publish.yml', '# runs on pull_request_target too\n'], ['release-tag.yml', '#pull_request\n']]) {
            const texts = new Map(workflows);
            texts.set(file, `${texts.get(file) ?? ''}${planted}`);
            expect(namingPullRequest(texts), file).toEqual([PULL_REQUEST_WORKFLOW, file].sort());
        }
    });
});

/**
 * UX-P7.13c (the rulings' R12 and S1 in `docs/plans/handoff/P7.13c-rulings.md`; the architecture-advisor's implementation
 * ruling P4 and P5): every job that runs the capture suite writes its `[retry]` lines into its job summary, labelled
 * ` on a product-code commit` unless the changes job decided `product_code=false`, with the probe's lines apart; the step
 * exits 0 without a log and carries no `continue-on-error`; only the negative control turns the recovery off.
 */
describe('the [retry] lines in the job summaries (UX-P7.13c)', () => {
    const jobs = jobsOf(CI);
    const STEP = '      - name: Add the [retry] lines to the summary\n';
    const CAPTURE_JOBS = ['ui', 'ui-shard', 'ui-matrix', 'ui-floor', 'ui-macos'];
    const stepOf = (key: string): string => stepsOf(jobs.get(key) ?? '').find(step => step.startsWith(STEP)) ?? '';
    const scriptOf = (step: string): string => /^ {8}run: \|\n((?: {10}.*\n?|\n)+)/m.exec(step)?.[1].replace(/^ {10}/gm, '') ?? '';

    it('has the changes job decide product_code from the push\'s before commit too', () => {
        const changes = jobs.get('changes') ?? '';
        expect(changes).toContain('\n      product_code: ${{ steps.changes.outputs.product_code }}\n');
        expect(stepsOf(changes)[1]).toContain('\n          GITHUB_EVENT_BEFORE: ${{ github.event.before }}\n');
    });

    it('adds the step, with one script, to every job that runs the capture suite and to no other', () => {
        expect([...jobs].filter(([, job]) => job.includes(STEP)).map(([key]) => key).sort()).toEqual([...CAPTURE_JOBS].sort());
        const scripts = new Set(CAPTURE_JOBS.map(key => scriptOf(stepOf(key))));
        expect(scripts.size).toBe(1);
        for (const key of ['ui', 'ui-shard']) {
            expect(stepIf(stepOf(key)), key).toBe(`always() && ${GUARD}`);
            expect(stepOf(key), key).toContain('\n          PRODUCT_CODE: ${{ needs.changes.outputs.product_code }}\n');
        }
        // The Tier B lanes run on a dispatch, which has no diff: they never need changes and label every line (fail closed).
        for (const key of ['ui-matrix', 'ui-floor', 'ui-macos']) {
            expect(stepIf(stepOf(key)), key).toBe('always()');
            expect(stepOf(key), key).not.toContain('\n          PRODUCT_CODE: ');
            expect(needsOf(jobs.get(key) ?? ''), key).toEqual([]);
        }
        expect(stepOf('ui')).toContain('\n          RETRY_LOGS: ${{ runner.temp }}/ui-logs/ui-output.*.txt ${{ runner.temp }}/ui-logs/ui-classic-output.txt\n');
        expect(stepOf('ui-shard')).toContain('\n          RETRY_LOGS: ${{ runner.temp }}/ui-output.txt ${{ runner.temp }}/ui-classic-output.txt\n');
        for (const key of CAPTURE_JOBS) {
            expect(stepOf(key), key).not.toMatch(/continue-on-error/);
        }
    });

    it('labels, counts and sets the probe apart, as the runner runs it', () => {
        const dir = mkdtempSync(path.join(os.tmpdir(), 'nuiget-retry-summary-'));
        try {
            const script = scriptOf(stepOf('ui'));
            const summary = path.join(dir, 'summary.md');
            const run = (logs: string, product: string | undefined): { status: number | null; text: string } => {
                writeFileSync(summary, '');
                // Git's bash on Windows reads C:/ paths; a backslash in an unquoted glob would escape the next character.
                const posix = (file: string): string => file.replace(/\\/g, '/');
                const env: Record<string, string | undefined> = { ...process.env, RETRY_LOGS: posix(logs), GITHUB_STEP_SUMMARY: posix(summary), PRODUCT_CODE: product };
                if (product === undefined) {
                    delete env.PRODUCT_CODE;
                }
                const status = spawnSync(BASH, ['-eo', 'pipefail', '-c', script], { env, encoding: 'utf8' }).status;
                return { status, text: readFileSync(summary, 'utf8') };
            };
            const a = path.join(dir, 'ui-output.A.txt');
            const b = path.join(dir, 'ui-output.B.txt');
            const recovered = '[retry] main-details-readme.dark-modern.1200.png: the version list timed out at 60012; seen "The versions could not be listed: No package source could be reached for this package." in details-header; health none; fresh panel; attempt 2 reached in 9000';
            writeFileSync(a, `  ✔ cell\n${recovered}\n`);
            writeFileSync(b, '[retry] probe-lost-versions: the version list timed out at 20001; seen "x" in details-header; health none; fresh panel; attempt 2 reached in 4000\n'
                + '[probe] probe-lost-versions: recovery attempt 2 reached in 4000; a new webview ask yes (hard)\n[retry] main-browse-results.dark-modern.932.png: not attempted, source in failed() (Source health)\n');
            const glob = path.join(dir, 'ui-output.*.txt');
            const product = run(glob, 'true');
            expect(product.status).toBe(0);
            expect(product.text).toContain(`- ${recovered} on a product-code commit\n`);
            expect(product.text).toContain('- [retry] main-browse-results.dark-modern.932.png: not attempted, source in failed() (Source health) on a product-code commit\n');
            expect(product.text).toContain('Recoveries: 1\n');
            expect(product.text).not.toContain('A second recovery');
            expect(product.text).toContain('Probe lines:\n- [retry] probe-lost-versions:');
            expect(product.text).toContain('\n- [probe] probe-lost-versions: recovery attempt 2 reached in 4000; a new webview ask yes (hard)\n');
            expect(product.text).not.toContain('probe-lost-versions: the version list timed out at 20001; seen "x" in details-header; health none; fresh panel; attempt 2 reached in 4000 on a');
            const tests = run(glob, 'false');
            expect(tests.text).toContain(`- ${recovered}\n`);
            expect(tests.text).not.toContain('on a product-code commit');
            expect(run(glob, undefined).text).toContain(`- ${recovered} on a product-code commit\n`);
            writeFileSync(path.join(dir, 'ui-output.C.txt'), `${recovered.replace('main-details-readme', 'main-details-loading')}\n`);
            const twice = run(glob, 'false');
            expect(twice.text).toContain('Recoveries: 2\n');
            expect(twice.text).toContain('A second recovery in one run: stop-and-ask (UX-P7.13c).\n');
            const none = run(path.join(dir, 'missing.txt'), 'false');
            expect(none).toEqual({ status: 0, text: '### Recoveries from a lost answer (UX-P7.13c)\nNo UI log to read.\n' });
            writeFileSync(a, '  ✔ cell\n');
            rmSync(b);
            rmSync(path.join(dir, 'ui-output.C.txt'));
            expect(run(glob, 'false')).toEqual({ status: 0, text: '### Recoveries from a lost answer (UX-P7.13c)\nNo [retry] line.\n\nRecoveries: 0\n' });
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    }, 30_000);

    it('turns the recovery off in the negative control alone', () => {
        expect([...jobs].filter(([, job]) => job.includes('NUIGET_UI_RECOVERY')).map(([key]) => key)).toEqual(['negative-control']);
        expect(CI.split('NUIGET_UI_RECOVERY').length - 1).toBe(1);
        const measure = stepsOf(jobs.get('negative-control') ?? '').find(step => step.includes("- name: Measure the commit with HEAD's harness\n")) ?? '';
        expect(measure).toContain("\n          NUIGET_UI_RECOVERY: 'off'\n");
    });
});

/**
 * UX-P7.16c (the architecture-advisor's ruling of 2026-12-19, DO 16 to 19, in `docs/plans/handoff/faster-flow-rulings.md`
 * §2): `scripts/ci-changes.mjs` reads a commit as fully tested only when the jobs and steps it names concluded `success`.
 * Those names must exist in ci.yml, and its jobs must be exactly the jobs that read `docs_only`: a renamed step would make
 * the rule false (harmless), a new skippable job would make it unsafe. The changes job alone gains `actions: read`, and
 * the token is in the env of its script step alone.
 */
describe('the tested-commit path (UX-P7.16c)', () => {
    const WORKFLOW_PERMISSIONS = '\npermissions:\n  contents: read\n\n';
    const READ_ACTIONS = '\n    permissions:\n      contents: read\n      actions: read\n';

    /** The values of a job's matrix key, from its `key: [ … ]` line. */
    const matrixValues = (job: string, key: string): string[] =>
        (new RegExp(`^ {8}${key}: \\[(.*)\\]$`, 'm').exec(job)?.[1] ?? '').split(',').map(value => value.trim().replace(/^'|'$/g, '')).filter(value => value !== '');

    /** Every expanded job name of the jobs that read docs_only, with its job key and matrix value. */
    function guardedJobs(workflow: string): Map<string, { key: string; value?: string }> {
        const named = new Map<string, { key: string; value?: string }>();
        for (const [key, job] of jobsOf(workflow)) {
            if (!job.includes("needs.changes.outputs.docs_only")) {
                continue;
            }
            const name = jobKey(job, 'name') ?? key;
            const variable = /\$\{\{ matrix\.(\w+) \}\}/.exec(name)?.[1];
            if (variable === undefined) {
                named.set(name, { key });
                continue;
            }
            for (const value of matrixValues(job, variable)) {
                named.set(name.replace(`\${{ matrix.${variable} }}`, value), { key, value });
            }
        }
        return named;
    }

    /** Every rule of this describe, as findings on the workflow's text. */
    function testedProblems(workflow: string): string[] {
        const problems: string[] = [];
        const jobs = jobsOf(workflow);
        const guarded = guardedJobs(workflow);
        const checked = Object.keys(TESTED_JOBS).sort();
        if ([...guarded.keys()].sort().join(',') !== checked.join(',')) {
            problems.push(`the jobs that read docs_only are [${[...guarded.keys()].sort().join(', ')}], not [${checked.join(', ')}]`);
        }
        for (const [name, steps] of Object.entries(TESTED_JOBS)) {
            const holder = guarded.get(name);
            if (holder === undefined) {
                continue;
            }
            for (const label of steps) {
                const found = stepsOf(jobs.get(holder.key) ?? '').filter(step => step.startsWith(`      - name: ${label}\n`));
                if (found.length !== 1) {
                    problems.push(`${name} has ${found.length} steps named "${label}"`);
                    continue;
                }
                // A shard's step runs in that shard: its condition on matrix.shard must hold for the shard's value.
                const condition = stepIf(found[0]) ?? '';
                const equal = /matrix\.shard == '(\w+)'/.exec(condition)?.[1];
                const unequal = /matrix\.shard != '(\w+)'/.exec(condition)?.[1];
                if ((equal !== undefined && equal !== holder.value) || (unequal !== undefined && unequal === holder.value)) {
                    problems.push(`${name}'s step "${label}" does not run in that job (${condition})`);
                }
            }
        }
        if (!workflow.includes(WORKFLOW_PERMISSIONS)) {
            problems.push('the workflow permissions are not contents: read alone');
        }
        for (const [key, job] of jobs) {
            const block = /\n {4}permissions:\n(?: {6}.*\n)*/.exec(job)?.[0];
            const allowed = key === 'changes' || key === 'ui';
            if (allowed ? block !== READ_ACTIONS : block !== undefined) {
                problems.push(`${key} has the job permissions ${JSON.stringify(block ?? 'none')}`);
            }
        }
        const changes = jobs.get('changes') ?? '';
        const [checkout, script] = stepsOf(changes);
        if (changes.split('${{ github.token }}').length !== 2 || !script?.includes('\n          GITHUB_TOKEN: ${{ github.token }}\n') || /token/i.test(checkout ?? '')) {
            problems.push('the token is not in the env of the changes job\'s script step alone');
        }
        if (!checkout?.includes('\n          persist-credentials: false\n')) {
            problems.push('the changes job\'s checkout keeps its credentials');
        }
        for (const output of ['docs_only', 'tested_sha', 'tested_run', 'product_code']) {
            if (!changes.includes(`\n      ${output}: \${{ steps.changes.outputs.${output} }}\n`)) {
                problems.push(`the changes job does not output ${output}`);
            }
        }
        return problems;
    }

    it('names jobs and steps that exist, and exactly the jobs that read docs_only', () => {
        expect(TESTED_WORKFLOW).toBe('.github/workflows/ci.yml');
        expect([...guardedJobs(CI).keys()].sort()).toEqual(['E2E (1.90.0)', 'E2E (stable)', 'UI', 'UI shard (A)', 'UI shard (B)', 'UI shard (C)']);
        expect(testedProblems(CI)).toEqual([]);
    });

    it('writes the docs-only line with the tested commit, as the runner runs it', () => {
        const notes = [...jobsOf(CI)].map(([, job]) => stepsOf(job)[1] ?? '').filter(step => step.includes('- name: Note a docs-only change\n'));
        expect(notes).toHaveLength(3);
        const dir = mkdtempSync(path.join(os.tmpdir(), 'nuiget-docs-only-note-'));
        try {
            const summary = path.join(dir, 'summary.md');
            for (const note of notes) {
                expect(note).toContain(NOTE_ENV);
                const script = /^ {8}run: \|\n((?: {10}.*\n?)+)/m.exec(note)?.[1].replace(/^ {10}/gm, '') ?? '';
                const run = (sha: string, id: string): string => {
                    writeFileSync(summary, '');
                    spawnSync(BASH, ['-eo', 'pipefail', '-c', script], { env: { ...process.env, GITHUB_STEP_SUMMARY: summary.replace(/\\/g, '/'), TESTED_SHA: sha, TESTED_RUN: id }, encoding: 'utf8' });
                    return readFileSync(summary, 'utf8');
                };
                expect(run('', '')).toBe(`${SUMMARY}\n`);
                expect(run('f00d', '123')).toBe(`${SUMMARY} since f00d (run 123)\n`);
            }
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    describe('reports each planted defect', () => {
        it('a renamed step, a job no longer guarded, or a new skippable job', () => {
            expect(testedProblems(plant('      - name: Merge the shards\n', '      - name: Merge the shard artifacts\n'))).toEqual(['UI has 0 steps named "Merge the shards"']);
            expect(testedProblems(plant("        vscode: [ '1.90.0', 'stable' ]\n", "        vscode: [ '1.90.0', '1.95.0', 'stable' ]\n"))).toEqual([
                'the jobs that read docs_only are [E2E (1.90.0), E2E (1.95.0), E2E (stable), UI, UI shard (A), UI shard (B), UI shard (C)], not [E2E (1.90.0), E2E (stable), UI, UI shard (A), UI shard (B), UI shard (C)]',
            ]);
            expect(testedProblems(plant("        if: matrix.shard == 'C' && needs.changes.outputs.docs_only != 'true'\n        run: xvfb-run -a -s \"-screen 0 1920x1080x24\" npm run test:ui:classic", "        if: matrix.shard == 'B' && needs.changes.outputs.docs_only != 'true'\n        run: xvfb-run -a -s \"-screen 0 1920x1080x24\" npm run test:ui:classic"))).toEqual([
                "UI shard (C)'s step \"Capture the classic look\" does not run in that job (matrix.shard == 'B' && needs.changes.outputs.docs_only != 'true')",
            ]);
            expect(testedProblems(`${CI}  extra:\n    name: Extra\n    needs: [ changes ]\n    steps:\n      - run: true\n        if: needs.changes.outputs.docs_only != 'true'\n`)).toEqual([
                'the jobs that read docs_only are [E2E (1.90.0), E2E (stable), Extra, UI, UI shard (A), UI shard (B), UI shard (C)], not [E2E (1.90.0), E2E (stable), UI, UI shard (A), UI shard (B), UI shard (C)]',
            ]);
        });

        it('wider permissions, the token outside the script step, credentials kept or an output missing', () => {
            expect(testedProblems(plant('    timeout-minutes: 5\n    permissions:\n      contents: read\n      actions: read\n', '    timeout-minutes: 5\n    permissions:\n      contents: read\n      actions: write\n'))).toEqual([
                'changes has the job permissions "\\n    permissions:\\n      contents: read\\n      actions: write\\n"',
            ]);
            expect(testedProblems(plant('\npermissions:\n  contents: read\n\n', '\npermissions:\n  contents: read\n  actions: read\n\n'))).toEqual(['the workflow permissions are not contents: read alone']);
            expect(testedProblems(plant('    name: Lint\n', '    name: Lint\n    permissions:\n      contents: read\n      actions: read\n'))).toEqual([
                'lint has the job permissions "\\n    permissions:\\n      contents: read\\n      actions: read\\n"',
            ]);
            expect(testedProblems(plant('          GITHUB_TOKEN: ${{ github.token }}\n        run: node scripts/ci-changes.mjs\n', '        run: node scripts/ci-changes.mjs\n'))).toEqual(["the token is not in the env of the changes job's script step alone"]);
            expect(testedProblems(plant('          fetch-depth: 0\n          persist-credentials: false\n', '          fetch-depth: 0\n          token: ${{ github.token }}\n'))).toEqual([
                "the token is not in the env of the changes job's script step alone", "the changes job's checkout keeps its credentials",
            ]);
            expect(testedProblems(plant('      tested_run: ${{ steps.changes.outputs.tested_run }}\n', ''))).toEqual(['the changes job does not output tested_run']);
        });
    });
});
