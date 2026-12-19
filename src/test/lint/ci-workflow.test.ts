import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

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
/** The two informational jobs that may carry `continue-on-error` (plan D8, P7.2a), and nothing else. */
const INFORMATIONAL = ['benchmark', 'perf'];
/** The UI shard jobs' key (UX-P7.16a), which the aggregating job UI needs. */
const SHARD_JOB = 'ui-shard';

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
        if (stepIf(note ?? '') !== "needs.changes.outputs.docs_only == 'true'" || !note?.includes(`echo "${SUMMARY}" >> "$GITHUB_STEP_SUMMARY"`)) {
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
        expect(steps[1]).toContain('\n          PR_BASE_SHA: ${{ github.event.pull_request.base.sha }}\n');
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
            expect(workflowProblems(plant('  pull_request:\n    branches: [ main ]\n', '  pull_request:\n    branches: [ main ]\n    paths-ignore: [ "docs/plans/**" ]\n'))).toEqual(['on: has a paths or paths-ignore filter']);
            expect(workflowProblems(plant('  push:\n    branches: [ main, "labs/**" ]\n', '  push:\n    branches: [ main, "labs/**" ]\n    paths:\n      - src/**\n'))).toEqual(['on: has a paths or paths-ignore filter']);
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
            expect(workflowProblems(plant(`        run: |\n          echo "${SUMMARY}" >> "$GITHUB_STEP_SUMMARY"\n\n      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        if: ${GUARD}\n        with:\n          persist-credentials: false\n\n      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0\n        if: ${GUARD}\n        with:\n          node-version-file: .nvmrc\n          cache: npm\n\n      # SDK 10`, `        run: |\n          echo "skipped" >> "$GITHUB_STEP_SUMMARY"\n\n      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        if: ${GUARD}\n        with:\n          persist-credentials: false\n\n      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0\n        if: ${GUARD}\n        with:\n          node-version-file: .nvmrc\n          cache: npm\n\n      # SDK 10`))).toEqual(["ui-shard's second step does not write the docs-only line to the job summary"]);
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
