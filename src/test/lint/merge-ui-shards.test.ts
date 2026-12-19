import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundleProblems, headersOf, merge, mergePlan, ownerOf, pendingListsOf, pick, pickedIds, sidecarProblems } from '../../../scripts/merge-ui-shards.mjs';

/**
 * `scripts/merge-ui-shards.mjs` (UX-P7.16a; the rulings of `docs/plans/handoff/P7.16-rulings.md`): each shard's newest attempt,
 * picked by job attempt and artifact id, never by name alone; the exactly-one owner rule; the bundle hash and the headers; the
 * provenance the aggregating job `UI` writes beside the merged crops.
 */

const HASH = 'c'.repeat(64);
const headerLine = (shard: string, look = 'modern', bundle = HASH): string =>
    `[capture] lane ui vscode 1.140.0 chromium 150.0.7000.0 linux dpr 1 look ${look} window 1440x900 png 1920x1080 shard ${shard} bundle ${bundle}`;

type Job = { id: number; name: string; run_attempt: number; conclusion: string | null; status: string; started_at: string; completed_at: string; runner_id: number };
type Artifact = { id: number; name: string; created_at: string; expired: boolean; digest: string; size_in_bytes: number };

const job = (id: number, shard: string, attempt: number, conclusion = 'success'): Job => ({
    id, name: `UI shard (${shard})`, run_attempt: attempt, conclusion, status: 'completed',
    started_at: `2026-12-19T04:${String(id).padStart(2, '0')}:00Z`, completed_at: `2026-12-19T05:${String(id).padStart(2, '0')}:00Z`, runner_id: 1000 + id,
});
/** The copy a rerun of other jobs puts into a later attempt: a new id, the start, end and runner of the attempt that ran. */
const carried = (of: Job, id: number, attempt: number): Job => ({ ...of, id, run_attempt: attempt });
const artifact = (id: number, name: string, createdAt: string, expired = false): Artifact => ({ id, name, created_at: createdAt, expired, digest: `sha256:${id}`, size_in_bytes: id });

describe('scripts/merge-ui-shards.mjs (UX-P7.16a)', () => {
    it('picks each shard\'s newest attempt: its job by run_attempt, its artifacts by created_at, never by name alone', () => {
        const jobs = { total_count: 5, jobs: [job(1, 'A', 1, 'failure'), job(2, 'B', 1), job(3, 'C', 1), job(4, 'A', 2), { ...job(9, 'A', 1), name: 'UI' }] };
        const artifacts = {
            total_count: 8,
            artifacts: [
                artifact(10, 'ui-screenshots-A', '2026-12-19T10:00:00Z'), artifact(11, 'ui-log-A', '2026-12-19T10:00:00Z'),
                artifact(20, 'ui-screenshots-B', '2026-12-19T10:00:00Z'), artifact(21, 'ui-log-B', '2026-12-19T10:00:00Z'),
                artifact(30, 'ui-screenshots-C', '2026-12-19T10:00:00Z'), artifact(31, 'ui-log-C', '2026-12-19T10:00:00Z'),
                artifact(40, 'ui-screenshots-A', '2026-12-19T11:00:00Z'), artifact(41, 'ui-log-A', '2026-12-19T11:00:00Z'),
            ],
        };
        const { picks, problems } = pick(artifacts, jobs);
        expect(problems).toEqual([]);
        expect(picks.A.job).toMatchObject({ id: 4, attempt: 2 });
        expect(picks.A.screenshots).toMatchObject({ id: 40, digest: 'sha256:40' });
        expect(picks.B.job).toMatchObject({ id: 2, attempt: 1 });
        expect(pickedIds(picks)).toBe('40,41,20,21,30,31');
    });

    it('records the attempt that ran a job a rerun of another shard carried into the new attempt (the rerun probe, run 50442609862)', () => {
        const a = job(1, 'A', 1);
        const b = job(2, 'B', 1);
        const jobs = { total_count: 6, jobs: [a, b, job(3, 'C', 1), carried(a, 11, 2), carried(b, 12, 2), job(13, 'C', 2)] };
        const artifacts = {
            total_count: 8,
            artifacts: [
                artifact(20, 'ui-screenshots-A', '2026-12-19T10:00:00Z'), artifact(21, 'ui-log-A', '2026-12-19T10:00:00Z'),
                artifact(22, 'ui-screenshots-B', '2026-12-19T10:00:00Z'), artifact(23, 'ui-log-B', '2026-12-19T10:00:00Z'),
                artifact(24, 'ui-screenshots-C', '2026-12-19T10:00:00Z'), artifact(25, 'ui-log-C', '2026-12-19T10:00:00Z'),
                artifact(34, 'ui-screenshots-C', '2026-12-19T11:00:00Z'), artifact(35, 'ui-log-C', '2026-12-19T11:00:00Z'),
            ],
        };
        const { picks, problems } = pick(artifacts, jobs);
        expect(problems).toEqual([]);
        expect(picks.A.job).toMatchObject({ id: 1, attempt: 1, carriedAs: { id: 11, attempt: 2 } });
        expect(picks.B.job).toMatchObject({ id: 2, attempt: 1, carriedAs: { id: 12, attempt: 2 } });
        expect(picks.C.job).toMatchObject({ id: 13, attempt: 2 });
        expect(picks.C.job.carriedAs).toBeUndefined();
        expect(pickedIds(picks)).toBe('20,21,22,23,34,35');
        // A carried copy of a red job is still red.
        const red = job(4, 'A', 1, 'failure');
        expect(pick(artifacts, { total_count: 4, jobs: [red, carried(red, 14, 2), b, job(13, 'C', 2)] }).problems).toEqual(['UI shard (A) attempt 2 ended failure']);
    });

    it('fails a pick for a shard whose newest job is red, a missing or expired artifact, and a list the API cut', () => {
        const jobs = { total_count: 4, jobs: [job(1, 'A', 1), job(2, 'B', 1, 'cancelled'), job(3, 'C', 1)] };
        const artifacts = {
            total_count: 7,
            artifacts: [
                artifact(10, 'ui-screenshots-A', '2026-12-19T10:00:00Z'), artifact(11, 'ui-log-A', '2026-12-19T10:00:00Z'),
                artifact(20, 'ui-screenshots-B', '2026-12-19T10:00:00Z'), artifact(21, 'ui-log-B', '2026-12-19T10:00:00Z'),
                artifact(30, 'ui-screenshots-C', '2026-12-19T10:00:00Z', true),
            ],
        };
        expect(pick(artifacts, jobs).problems).toEqual([
            'the run lists 7 artifacts and the answer holds 5',
            'the run lists 4 jobs and the answer holds 3',
            'UI shard (B) attempt 1 ended cancelled',
            'no artifact ui-screenshots-C',
            'no artifact ui-log-C',
        ]);
    });

    it('names an owner for each whole-run file and none for a crop', () => {
        expect(ownerOf('workbench.modern.json')).toBe('A');
        expect(ownerOf('workbench.classic.json')).toBe('C');
        expect(ownerOf('themes/dark-modern.modern.css')).toBe('B');
        expect(ownerOf('themes/dark-modern.modern.tokens.css')).toBe('B');
        expect(ownerOf('themes/dark-modern.css')).toBe('C');
        expect(ownerOf('themes/dark-modern.tokens.css')).toBe('C');
        expect(ownerOf('artboards/x.dark-modern.1200.png')).toBe('B');
        expect(ownerOf('marketing/hero.gif')).toBe('B');
        expect(ownerOf('brand/workbench.dark-modern.png')).toBe('B');
        expect(ownerOf('brand/workbench.dark-modern-classic.png')).toBe('C');
        expect(ownerOf('main-installed-single.dark-modern.1200.png')).toBeUndefined();
    });

    it('keeps a non-owner\'s workbench file in its own artifact and fails any other owned path a non-owner wrote', () => {
        const plan = mergePlan({
            A: ['workbench.modern.json', 'a.dark-modern.1200.png'],
            B: ['workbench.modern.json', 'marketing/hero.gif'],
            C: ['workbench.classic.json', 'workbench.modern.json', 'marketing/hero.gif'],
        });
        expect(plan.kept).toEqual([{ shard: 'B', file: 'workbench.modern.json', owner: 'A' }, { shard: 'C', file: 'workbench.modern.json', owner: 'A' }]);
        expect(plan.problems).toEqual(['marketing/hero.gif is shard B\'s and shard C wrote it']);
        expect(plan.copies).toEqual([
            { shard: 'A', file: 'a.dark-modern.1200.png' },
            { shard: 'B', file: 'marketing/hero.gif' },
            { shard: 'C', file: 'workbench.classic.json' },
            { shard: 'A', file: 'workbench.modern.json' },
        ]);
        expect(mergePlan({ A: [], B: ['workbench.modern.json'], C: [] }).problems).toEqual(['shard A wrote no workbench.modern.json', 'shard C wrote no workbench.classic.json']);
    });

    it('reads the headers, the pending lists and the bundle hashes', () => {
        const log = ['x', `  ${headerLine('A')}`, '[measure] pending list: 2 lines', '  [measure] one (pending UX-P9)', '  [measure] two (pending UX-P9)', 'after'].join('\r\n');
        expect(headersOf(log)).toEqual([{ lane: 'ui', vscode: '1.140.0', chromium: '150.0.7000.0', platform: 'linux', dpr: '1', look: 'modern', window: '1440x900', png: '1920x1080', shard: 'A', bundle: HASH }]);
        expect(headersOf('[capture] lane ui vscode 1.140.0 chromium 150 linux dpr 1 look modern window 1440x900 png 1440x900')[0].shard).toBeUndefined();
        expect(pendingListsOf(log)).toEqual([['[measure] one (pending UX-P9)', '[measure] two (pending UX-P9)']]);
        const of = (shard: string, bundle = HASH) => headersOf(headerLine(shard, 'modern', bundle));
        expect(bundleProblems({ A: of('A'), B: of('B'), C: of('C') })).toEqual({ bundle: HASH, problems: [] });
        expect(bundleProblems({ A: of('A'), B: of('A'), C: [] }).problems).toEqual(['shard B\'s header names shard A', 'shard C printed no [capture] lane header with its shard and bundle']);
        expect(bundleProblems({ A: of('A', 'none'), B: of('B'), C: of('C') }).problems).toEqual(['shard A\'s bundle is none', `the shards installed different bundles: none, ${HASH}`]);
    });

    it('fails a crop sidecar that names another shard or attempt, and reads no sidecar without a fingerprint', () => {
        expect(sidecarProblems('A', 2, {
            'a.json': { fingerprint: {}, shard: 'A', attempt: 2 },
            'b.json': { fingerprint: {}, shard: 'B', attempt: 1 },
            'workbench.modern.json': { heights: {} },
        })).toEqual(['b.json names shard B, shard A\'s artifact holds it', 'b.json names attempt 1, the job\'s attempt is 2']);
    });

    it('runs pick from the command line as the aggregate runs it: the picks file, ids= in GITHUB_OUTPUT, exit 1 on a problem, 2 without an option', () => {
        const dir = mkdtempSync(path.join(os.tmpdir(), 'nuiget-pick-'));
        try {
            const script = path.resolve(__dirname, '../../../scripts/merge-ui-shards.mjs');
            const jobs = { total_count: 3, jobs: [job(1, 'A', 1), job(2, 'B', 1), job(3, 'C', 1)] };
            const artifacts = {
                total_count: 6,
                artifacts: ['A', 'B', 'C'].flatMap((shard, index) => [
                    artifact(10 + index * 2, `ui-screenshots-${shard}`, '2026-12-19T10:00:00Z'), artifact(11 + index * 2, `ui-log-${shard}`, '2026-12-19T10:00:00Z'),
                ]),
            };
            writeFileSync(path.join(dir, 'jobs.json'), JSON.stringify(jobs));
            writeFileSync(path.join(dir, 'artifacts.json'), JSON.stringify(artifacts));
            const output = path.join(dir, 'github-output');
            writeFileSync(output, 'earlier=1\n');
            const args = ['pick', '--artifacts', path.join(dir, 'artifacts.json'), '--jobs', path.join(dir, 'jobs.json'), '--out', path.join(dir, 'picks.json')];
            const run = (extra: string[]) => spawnSync(process.execPath, [script, ...extra], { encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: output } });
            const green = run(args);
            expect(green.status).toBe(0);
            expect(green.stdout).toContain('ids=10,11,12,13,14,15');
            expect(readFileSync(output, 'utf8')).toBe('earlier=1\nids=10,11,12,13,14,15\n');
            expect(JSON.parse(readFileSync(path.join(dir, 'picks.json'), 'utf8')).C.log).toMatchObject({ id: 15, name: 'ui-log-C' });
            writeFileSync(path.join(dir, 'jobs.json'), JSON.stringify({ total_count: 3, jobs: [job(1, 'A', 1), job(2, 'B', 1, 'failure'), job(3, 'C', 1)] }));
            const red = run(args);
            expect(red.status).toBe(1);
            expect(red.stdout).toContain('::error::UI shard (B) attempt 1 ended failure');
            expect(run(['pick', '--artifacts', path.join(dir, 'artifacts.json')]).status).toBe(2);
            expect(run(['merge', '--picks', path.join(dir, 'picks.json')]).status).toBe(2);
            expect(run(['other']).status).toBe(2);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    describe('merge', () => {
        let dir: string;
        const from = () => path.join(dir, 'shards');
        const write = (relative: string, text: string) => {
            const file = path.join(from(), ...relative.split('/'));
            mkdirSync(path.dirname(file), { recursive: true });
            writeFileSync(file, text);
        };
        const picks = (attempts: Record<string, number> = {}) => Object.fromEntries(['A', 'B', 'C'].map((shard, index) => [shard, {
            job: { id: 100 + index, attempt: attempts[shard] ?? 1, runner: `runner ${shard}` },
            screenshots: { id: 200 + index, name: `ui-screenshots-${shard}`, digest: `sha256:${index}` },
            log: { id: 300 + index, name: `ui-log-${shard}`, digest: `sha256:${index}` },
        }]));
        const shard = (name: string, files: Record<string, string>, attempt = 1, look = name === 'C' ? 'classic' : 'modern') => {
            for (const [file, text] of Object.entries(files)) {
                write(`ui-screenshots-${name}/${file}`, text);
            }
            write(`ui-log-${name}/ui-output.txt`, `${headerLine(name, look === 'classic' ? 'modern' : look)}\n[fringe] host: lcd\n[measure] pending list: 1 lines\n  [measure] p${name}\n`);
            if (name === 'C') {
                write(`ui-log-${name}/ui-classic-output.txt`, `${headerLine(name, 'classic')}\n`);
            }
            write(`ui-log-${name}/shard.json`, JSON.stringify({ shard: name, attempt, image: 'ubuntu24 20261201', runner: `runner ${name}` }));
        };
        const crop = (name: string, attempt = 1) => JSON.stringify({ fingerprint: { dpr: 1 }, run: '7', shard: name, attempt });

        beforeEach(() => {
            dir = mkdtempSync(path.join(os.tmpdir(), 'nuiget-merge-'));
        });

        afterEach(() => {
            rmSync(dir, { recursive: true, force: true });
        });

        it('copies each shard\'s files once, writes provenance.json and the logs, and prints the pending lists and host lines', () => {
            shard('A', { 'workbench.modern.json': '{"a":1}', 'a.dark-modern.1200.png': 'A', 'a.dark-modern.1200.json': crop('A') });
            shard('B', { 'workbench.modern.json': '{"b":1}', 'b.light-modern.1200.png': 'B', 'b.light-modern.1200.json': crop('B', 2), 'marketing/hero.gif': 'G' }, 2);
            shard('C', { 'workbench.classic.json': '{}', 'c.dark-modern.1200.png': 'C', 'c.dark-modern.1200.json': crop('C') });
            const out = path.join(dir, 'out');
            const logs = path.join(dir, 'logs');
            const result = merge({ picks: picks({ B: 2 }), from: from(), out, logs, run: { id: '7', attempt: 2, sha: 'abc' } });
            expect(result.problems).toEqual([]);
            expect(readFileSync(path.join(out, 'workbench.modern.json'), 'utf8')).toBe('{"a":1}');
            expect(readFileSync(path.join(out, 'marketing', 'hero.gif'), 'utf8')).toBe('G');
            const provenance = JSON.parse(readFileSync(path.join(out, 'provenance.json'), 'utf8'));
            expect(provenance).toMatchObject({ run: '7', attempt: 2, sha: 'abc', bundle: HASH, problems: [] });
            expect(Object.keys(provenance.shards)).toEqual(['A', 'B', 'C']);
            expect(provenance.shards.B).toMatchObject({ job: 101, attempt: 2, runner: 'runner B', image: 'ubuntu24 20261201', vscode: '1.140.0', window: '1440x900', png: '1920x1080', bundle: HASH });
            expect(provenance.shards.A.attempt).toBe(1);
            expect(provenance.shards.A.carriedAs).toBeNull();
            expect(provenance.shards.A.files['a.dark-modern.1200.png']).toMatch(/^[0-9a-f]{64}$/);
            expect(readFileSync(path.join(logs, 'ui-output.A.txt'), 'utf8')).toContain('shard A');
            expect(readFileSync(path.join(logs, 'ui-classic-output.txt'), 'utf8')).toContain('look classic');
            expect(result.lines).toContain('[merge] workbench.modern.json: shard B\'s copy stays in ui-screenshots-B (shard A\'s is merged)');
            expect(result.lines).toContain('[merge] shard C: [fringe] host: lcd');
            expect(result.lines).toContain('[merge] pending list, union of the shards: 3 lines');
        });

        it('fails a path two shards wrote with equal bytes, an artifact of another attempt, and overwrites nothing', () => {
            shard('A', { 'workbench.modern.json': '{}', 'same.dark-modern.1200.png': 'X' });
            shard('B', { 'same.dark-modern.1200.png': 'X', 'b.light-modern.1200.json': crop('B', 1) }, 1);
            shard('C', { 'workbench.classic.json': '{}', 'provenance.json': '{}' });
            const out = path.join(dir, 'out');
            const result = merge({ picks: picks({ B: 2 }), from: from(), out, logs: path.join(dir, 'logs') });
            expect(result.problems).toEqual([
                'same.dark-modern.1200.png is written by shards A and B: exactly one shard may write a path',
                'shard B\'s artifacts are of attempt 1, the attempt that ran its newest job is 2',
                'b.light-modern.1200.json names attempt 1, the job\'s attempt is 2',
                `provenance.json is already in ${out}: a shard wrote it`,
            ]);
            expect(readFileSync(path.join(out, 'provenance.json'), 'utf8')).toBe('{}');
        });
    });
});
