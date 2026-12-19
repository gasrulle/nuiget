import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkRelease, checkRun, main, POLL_INTERVAL_MS, readStores } from '../../../scripts/release-readback.mjs';

/**
 * `scripts/release-readback.mjs` (UX-P7.17; the architecture-advisor's ruling of 2026-12-19, DO 2 to DO 4, and its
 * follow-up 1, in `docs/plans/handoff/P7.17.md`): the checks `github-release.yml` makes before and after it creates a
 * release. The run and jobs fixtures are hand-written in the REST shape, modelled on the fields this session read from the
 * real publishing run 50525337204 on 2026-12-19; they are not captured responses. P7.17b(c) is their live proof inside a
 * workflow, with that workflow's own token. The stores are read through an injected `fetch`, clock and sleep.
 */

const SHA = '99fa996275d9c5d875c29c9a06bc743237d53124';
const VSIX = Buffer.from('a VSIX file');
const VSIX_SHA = createHash('sha256').update(VSIX).digest('hex');
const OTHER_SHA = createHash('sha256').update('another file').digest('hex');

/** A green real run of publish.yml on its first attempt, on the tag v2.0.3. */
const run = (changes: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: 50525337204,
    name: 'Publish',
    path: '.github/workflows/publish.yml',
    event: 'workflow_dispatch',
    status: 'completed',
    conclusion: 'success',
    run_attempt: 1,
    head_branch: 'v2.0.3',
    head_sha: SHA,
    ...changes,
});

/** The one job of that run with its full step list, both publish steps with the conclusions given. */
const jobs = (publish = 'success', openVsx = 'success', count = 1): Record<string, unknown> => {
    const job = {
        name: 'Publish to the Marketplace',
        conclusion: 'success',
        steps: [
            'Set up job',
            'Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
            'Check the tag',
            'Run actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce',
            'Run npm ci --no-audit --no-fund',
            'Type check',
            'Build extension',
            'Check VSIX contents',
            'Package VSIX',
            'Record the VSIX checksum',
            'Upload VSIX',
            'Publish',
            'Publish to Open VSX',
            'Post Run actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce',
            'Post Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
            'Complete job',
        ].map(name => ({ name, conclusion: name === 'Publish' ? publish : name === 'Publish to Open VSX' ? openVsx : 'success' })),
    };
    return { total_count: count, jobs: Array.from({ length: count }, () => job) };
};

describe('checkRun (UX-P7.17)', () => {
    it('accepts a green real run and returns its tag, version, commit and id', () => {
        expect(checkRun(run(), jobs())).toEqual({ tag: 'v2.0.3', version: '2.0.3', runSha: SHA, runId: '50525337204' });
    });

    it.each([
        ['another workflow file', run({ path: '.github/workflows/ci.yml' }), jobs(), "not .github/workflows/publish.yml"],
        ['another event', run({ event: 'push' }), jobs(), 'not workflow_dispatch'],
        ['a second attempt', run({ run_attempt: 2 }), jobs(), 'attempt 2, not its first'],
        ['a run still in progress', run({ status: 'in_progress', conclusion: null }), jobs(), 'not completed'],
        ['a failed run', run({ conclusion: 'failure' }), jobs(), "'failure', not success"],
        ['a dry run, Publish skipped', run(), jobs('skipped', 'skipped'), "'Publish' is 'skipped'"],
        ['Publish to Open VSX failed', run(), jobs('success', 'failure'), "'Publish to Open VSX' is 'failure'"],
        ['Publish to Open VSX skipped', run(), jobs('success', 'skipped'), "'Publish to Open VSX' is 'skipped'"],
        ['a run on a branch', run({ head_branch: 'main' }), jobs(), "on 'main', not a release tag"],
        ['a tag that is not semver', run({ head_branch: 'v2.0' }), jobs(), "on 'v2.0', not a release tag"],
        ['two jobs', run(), jobs('success', 'success', 2), '2 jobs, not one'],
        ['a short commit', run({ head_sha: '99fa9962' }), jobs(), 'is not a full SHA'],
    ])('refuses %s', (_name, candidate, candidateJobs, reason) => {
        expect(() => checkRun(candidate, candidateJobs)).toThrow(reason);
    });

    it('finds the publish steps by name, not by position', () => {
        const reordered = jobs();
        const [job] = reordered.jobs as { steps: unknown[] }[];
        job.steps.reverse();
        expect(checkRun(run(), reordered).tag).toBe('v2.0.3');
        job.steps = job.steps.filter(step => (step as { name: string }).name !== 'Publish to Open VSX');
        expect(() => checkRun(run(), reordered)).toThrow("'Publish to Open VSX' is missing");
    });
});

/** What a store answers in one poll, mutable between polls. */
interface Stores {
    listed: string[];
    marketplaceFile: Buffer;
    marketplaceStatus: number;
    openVsx: Record<string, unknown> | undefined;
    openVsxFile: Buffer;
    /** The gallery query's status and how many extensions it answers (200 and one when absent). */
    queryStatus?: number;
    extensionCount?: number;
}

const GALLERY = 'https://marketplace.visualstudio.com/_apis/public/gallery';
const OPEN_VSX = 'https://open-vsx.org/api/Gasrulle/nuiget';

const green = (): Stores => ({
    listed: ['2.0.4', '2.0.3'],
    marketplaceFile: VSIX,
    marketplaceStatus: 200,
    openVsx: { version: '2.0.4', verified: true, publishedWithTrustedPublishing: true, files: { download: `${OPEN_VSX}/2.0.4/file/Gasrulle.nuiget-2.0.4.vsix` } },
    openVsxFile: VSIX,
});

const response = (status: number, body: Buffer | string | object): Response =>
    new Response(Buffer.isBuffer(body) ? new Uint8Array(body) : typeof body === 'string' ? body : JSON.stringify(body), { status });

/** A fake `fetch` over `stores`, recording every request with the time of the fake clock. */
function fakeStores(stores: Stores, clock: { t: number }) {
    const requests: { url: string; method: string; at: number; body?: string }[] = [];
    const fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
        requests.push({ url, method: init.method ?? 'GET', at: clock.t, body: typeof init.body === 'string' ? init.body : undefined });
        if (url === `${GALLERY}/extensionquery`) {
            const extension = { extensionName: 'nuiget', versions: stores.listed.map(version => ({ version })) };
            const extensions = Array.from({ length: stores.extensionCount ?? 1 }, () => extension);
            return response(stores.queryStatus ?? 200, { results: [{ extensions }] });
        }
        if (url === `${GALLERY}/publishers/Gasrulle/vsextensions/nuiget/2.0.4/vspackage`) {
            return response(stores.marketplaceStatus, stores.marketplaceFile);
        }
        if (url === `${OPEN_VSX}/2.0.4`) {
            return stores.openVsx === undefined ? response(404, { error: 'not found' }) : response(200, stores.openVsx);
        }
        if (url === `${OPEN_VSX}/2.0.4/file/Gasrulle.nuiget-2.0.4.vsix`) {
            return response(200, stores.openVsxFile);
        }
        return response(500, `unexpected ${url}`);
    };
    return { fetch, requests };
}

/** Reads the stores for 2.0.4 with a fake clock that the sleep moves. */
async function read(stores: Stores, timeoutS = 1200, only?: string[]) {
    const clock = { t: 1_000_000 };
    const fake = fakeStores(stores, clock);
    const sleeps: number[] = [];
    const result = await readStores({
        version: '2.0.4',
        sha256: VSIX_SHA,
        fetch: fake.fetch,
        now: () => clock.t,
        sleep: async (ms: number) => {
            sleeps.push(ms);
            clock.t += ms;
        },
        timeoutS,
        ...(only === undefined ? {} : { stores: only }),
    });
    return { ...result, requests: fake.requests, sleeps, clock };
}

describe('readStores (UX-P7.17)', () => {
    it('is green on the first poll when both stores serve the version with the sha256', async () => {
        const result = await read(green());
        expect(result.ok).toBe(true);
        expect(result.lines).toEqual([`marketplace: 2.0.4 served with sha256 ${VSIX_SHA}`, `open-vsx: 2.0.4 served with sha256 ${VSIX_SHA}`]);
        expect(result.sleeps).toEqual([]);
        expect(result.requests.map(request => `${request.method} ${request.url}`)).toEqual([
            `POST ${GALLERY}/extensionquery`,
            `GET ${GALLERY}/publishers/Gasrulle/vsextensions/nuiget/2.0.4/vspackage`,
            `GET ${OPEN_VSX}/2.0.4`,
            `GET ${OPEN_VSX}/2.0.4/file/Gasrulle.nuiget-2.0.4.vsix`,
        ]);
        expect(JSON.parse(result.requests[0].body ?? '{}')).toEqual({
            filters: [{ criteria: [{ filterType: 7, value: 'Gasrulle.nuiget' }], pageNumber: 1, pageSize: 1 }],
            flags: 3,
        });
    });

    it('polls the Marketplace until it lists the version, and does not read a green store again', async () => {
        const stores = green();
        stores.listed = ['2.0.3'];
        const clock = { t: 0 };
        const fake = fakeStores(stores, clock);
        let polls = 0;
        const result = await readStores({
            version: '2.0.4',
            sha256: VSIX_SHA,
            fetch: fake.fetch,
            now: () => clock.t,
            sleep: async (ms: number) => {
                clock.t += ms;
                polls += 1;
                if (polls === 2) {
                    stores.listed = ['2.0.4', '2.0.3'];
                }
            },
            timeoutS: 1200,
        });
        expect(result.ok).toBe(true);
        expect(clock.t).toBe(2 * POLL_INTERVAL_MS);
        expect(fake.requests.filter(request => request.url.startsWith(OPEN_VSX)).map(request => request.at)).toEqual([0, 0]);
        expect(fake.requests.filter(request => request.url.endsWith('/vspackage')).map(request => request.at)).toEqual([2 * POLL_INTERVAL_MS]);
    });

    it('refuses a sha mismatch at the Marketplace', async () => {
        const result = await read({ ...green(), marketplaceFile: Buffer.from('another file') }, 60);
        expect(result.ok).toBe(false);
        expect(result.lines[0]).toBe(`marketplace: refused after 60 s: the VSIX of 2.0.4 has sha256 ${OTHER_SHA}, not ${VSIX_SHA}`);
        expect(result.lines[1]).toBe(`open-vsx: 2.0.4 served with sha256 ${VSIX_SHA}`);
    });

    it('refuses a sha mismatch at Open VSX', async () => {
        const result = await read({ ...green(), openVsxFile: Buffer.from('another file') }, 60);
        expect(result.ok).toBe(false);
        expect(result.lines[1]).toBe(`open-vsx: refused after 60 s: the VSIX of 2.0.4 has sha256 ${OTHER_SHA}, not ${VSIX_SHA}`);
    });

    it('refuses an Open VSX version that is not verified', async () => {
        const stores = green();
        stores.openVsx = { ...stores.openVsx, verified: false };
        expect((await read(stores, 60)).lines[1]).toBe('open-vsx: refused after 60 s: 2.0.4 is not verified');
    });

    it('refuses an Open VSX version not published with trusted publishing', async () => {
        const stores = green();
        stores.openVsx = { ...stores.openVsx, publishedWithTrustedPublishing: false };
        expect((await read(stores, 60)).lines[1]).toBe('open-vsx: refused after 60 s: 2.0.4 was not published with trusted publishing');
    });

    it('refuses an Open VSX download link outside the registry, and reads nothing from it', async () => {
        const stores = green();
        stores.openVsx = { ...stores.openVsx, files: { download: 'https://example.com/nuiget.vsix' } };
        const result = await read(stores, 0);
        expect(result.lines[1]).toBe("open-vsx: refused after 0 s: the download link 'https://example.com/nuiget.vsix' is not the registry's");
        expect(result.requests.some(request => request.url.startsWith('https://example.com'))).toBe(false);
    });

    it('stops at the bound with no fetch after it', async () => {
        const stores = green();
        stores.openVsx = undefined;
        const result = await read(stores, 70);
        expect(result.ok).toBe(false);
        expect(result.lines[1]).toBe('open-vsx: refused after 70 s: the version 2.0.4 answered 404');
        expect(result.sleeps).toEqual([30_000, 30_000, 10_000]);
        const deadline = 1_000_000 + 70_000;
        expect(result.requests.every(request => request.at < deadline)).toBe(true);
        expect(result.requests.filter(request => request.url === `${OPEN_VSX}/2.0.4`)).toHaveLength(3);
    });

    it('reads a vspackage 200 as not listed when the gallery does not list the version', async () => {
        const result = await read({ ...green(), listed: ['2.0.3'] }, 0, ['marketplace']);
        expect(result.lines).toEqual(['marketplace: refused after 0 s: the gallery does not list 2.0.4']);
        expect(result.requests.some(request => request.url.endsWith('/vspackage'))).toBe(false);
    });

    it('refuses a gallery query that does not answer 200', async () => {
        const result = await read({ ...green(), queryStatus: 503 }, 0, ['marketplace']);
        expect(result.lines).toEqual(['marketplace: refused after 0 s: the gallery query answered 503']);
    });

    it('refuses a gallery answer with no extension, or with more than one', async () => {
        expect((await read({ ...green(), extensionCount: 0 }, 0, ['marketplace'])).lines).toEqual([
            'marketplace: refused after 0 s: the gallery answered 0 extensions for Gasrulle.nuiget, not one',
        ]);
        expect((await read({ ...green(), extensionCount: 2 }, 0, ['marketplace'])).lines).toEqual([
            'marketplace: refused after 0 s: the gallery answered 2 extensions for Gasrulle.nuiget, not one',
        ]);
    });

    it('refuses an Open VSX answer for another version', async () => {
        const stores = green();
        stores.openVsx = { ...stores.openVsx, version: '2.0.3' };
        expect((await read(stores, 0, ['open-vsx'])).lines).toEqual(["open-vsx: refused after 0 s: the registry answered version '2.0.3', not 2.0.4"]);
    });

    it('reads a failed request as not yet and keeps polling', async () => {
        const clock = { t: 0 };
        let calls = 0;
        const result = await readStores({
            version: '2.0.4',
            sha256: VSIX_SHA,
            fetch: async (url: string, init?: RequestInit) => {
                calls += 1;
                if (calls === 1) {
                    throw new Error('ECONNRESET');
                }
                return fakeStores(green(), clock).fetch(url, init);
            },
            now: () => clock.t,
            sleep: async (ms: number) => {
                clock.t += ms;
            },
            timeoutS: 1200,
            stores: ['marketplace'],
        });
        expect(result).toEqual({ ok: true, lines: [`marketplace: 2.0.4 served with sha256 ${VSIX_SHA}`] });
        expect(clock.t).toBe(POLL_INTERVAL_MS);
    });
});

/** The release GitHub stores for v2.0.4 with the notes and the VSIX. */
const release = (changes: Record<string, unknown> = {}): Record<string, unknown> => ({
    name: 'nUIget 2.0.4',
    draft: false,
    prerelease: false,
    tag_name: 'v2.0.4',
    html_url: 'https://github.com/gasrulle/nuiget/releases/tag/v2.0.4',
    body: '### Fixed\n\n- **A Fix**',
    assets: [{ name: 'nuiget-v2.0.4.vsix', digest: `sha256:${VSIX_SHA}` }],
    ...changes,
});
const NOTES = '### Fixed\n\n- **A Fix**\n';
const expected = { version: '2.0.4', sha256: VSIX_SHA, notes: NOTES };

describe('checkRelease (UX-P7.17)', () => {
    it('accepts the release and returns its URL', () => {
        expect(checkRelease(release(), expected)).toBe('https://github.com/gasrulle/nuiget/releases/tag/v2.0.4');
    });

    it.each([
        ['another name', { name: 'nuiget 2.0.4' }, "named 'nuiget 2.0.4'"],
        ['a draft', { draft: true }, 'is a draft'],
        ['a pre-release', { prerelease: true }, 'is a pre-release'],
        ['another tag', { tag_name: 'v2.0.3' }, "on 'v2.0.3', not v2.0.4"],
        ['no asset', { assets: [] }, '0 assets, not one'],
        ['two assets', { assets: [{ name: 'nuiget-v2.0.4.vsix', digest: `sha256:${VSIX_SHA}` }, { name: 'x.zip', digest: 'sha256:0' }] }, '2 assets, not one'],
        ['another asset name', { assets: [{ name: 'nuiget.vsix', digest: `sha256:${VSIX_SHA}` }] }, "asset is 'nuiget.vsix'"],
        ['another digest', { assets: [{ name: 'nuiget-v2.0.4.vsix', digest: `sha256:${OTHER_SHA}` }] }, "digest is 'sha256:"],
        ['another body', { body: '### Fixed\n\n- **Another Fix**' }, 'body differs from the notes'],
    ])('refuses %s', (_name, changes, reason) => {
        expect(() => checkRelease(release(changes), expected)).toThrow(reason);
    });
});

describe('the command line (UX-P7.17)', () => {
    let dir: string | undefined;
    afterEach(() => {
        if (dir !== undefined) {
            rmSync(dir, { recursive: true, force: true });
            dir = undefined;
        }
    });

    /** Runs the CLI with a fetch that records its calls; returns the exit code, the output and the calls. */
    async function cli(argv: string[], stores = green()) {
        const out: string[] = [];
        const err: string[] = [];
        const clock = { t: 0 };
        const fake = fakeStores(stores, clock);
        const code = await main(argv, {
            fetch: fake.fetch,
            now: () => clock.t,
            sleep: async (ms: number) => {
                clock.t += ms;
            },
            out: (line: string) => out.push(line),
            err: (line: string) => err.push(line),
        });
        return { code, out, err, requests: fake.requests };
    }

    const stores = (...extra: string[]): string[] => ['stores', '--version', '2.0.4', '--sha256', VSIX_SHA, '--timeout-s', '60', ...extra];

    it('prints the run lines for GITHUB_ENV and exits 1 on a refused run', async () => {
        dir = mkdtempSync(path.join(tmpdir(), 'nuiget-release-readback-'));
        const runFile = path.join(dir, 'run.json');
        const jobsFile = path.join(dir, 'jobs.json');
        writeFileSync(runFile, JSON.stringify(run()));
        writeFileSync(jobsFile, JSON.stringify(jobs()));
        const green = await cli(['run', '--run', runFile, '--jobs', jobsFile]);
        expect(green).toMatchObject({ code: 0, out: ['TAG=v2.0.3', 'VERSION=2.0.3', `RUN_SHA=${SHA}`, 'RUN_ID=50525337204'], err: [] });
        writeFileSync(jobsFile, JSON.stringify(jobs('skipped', 'skipped')));
        const dry = await cli(['run', '--run', runFile, '--jobs', jobsFile]);
        expect(dry.code).toBe(1);
        expect(dry.out).toEqual([]);
        expect(dry.err[0]).toMatch(/^release-readback: the step 'Publish' is 'skipped'/);
    });

    it('reads both stores without --store, one with it, and exits 1 when one is refused', async () => {
        const both = await cli(stores());
        expect(both.code).toBe(0);
        expect(both.out).toHaveLength(2);
        const marketplace = await cli(stores('--store', 'marketplace'));
        expect(marketplace.out).toEqual([`marketplace: 2.0.4 served with sha256 ${VSIX_SHA}`]);
        expect(marketplace.requests.some(request => request.url.startsWith(OPEN_VSX))).toBe(false);
        const openVsx = await cli(stores('--store', 'open-vsx'));
        expect(openVsx.out).toEqual([`open-vsx: 2.0.4 served with sha256 ${VSIX_SHA}`]);
        expect(openVsx.requests.some(request => request.url.startsWith(GALLERY))).toBe(false);
        const refused = await cli(stores(), { ...green(), marketplaceStatus: 503 });
        expect(refused.code).toBe(1);
        expect(refused.err).toContain('marketplace: refused after 60 s: the VSIX of 2.0.4 answered 503');
    });

    it.each([
        ['another store', stores('--store', 'bogus')],
        ['--store given twice', stores('--store', 'marketplace', '--store', 'open-vsx')],
        ['a short sha256', ['stores', '--version', '2.0.4', '--sha256', 'x', '--timeout-s', '60']],
        ['no bound', ['stores', '--version', '2.0.4', '--sha256', VSIX_SHA]],
        ['a version that is not x.y.z', ['stores', '--version', 'v2.0.4', '--sha256', VSIX_SHA, '--timeout-s', '60']],
        ['an unknown command', ['tag', '--version', '2.0.4']],
        ['an unknown option', ['run', '--run', 'r.json', '--jobs', 'j.json', '--extra', 'x']],
    ])('exits 2 for %s, before any request', async (_name, argv) => {
        const result = await cli(argv);
        expect(result.code).toBe(2);
        expect(result.requests).toEqual([]);
        expect(result.out).toEqual([]);
    });

    it('prints the release URL and exits 1 when the release differs', async () => {
        dir = mkdtempSync(path.join(tmpdir(), 'nuiget-release-readback-'));
        const releaseFile = path.join(dir, 'release.json');
        const notesFile = path.join(dir, 'notes.md');
        writeFileSync(releaseFile, JSON.stringify(release()));
        writeFileSync(notesFile, NOTES);
        const argv = ['release', '--release', releaseFile, '--version', '2.0.4', '--sha256', VSIX_SHA, '--notes', notesFile];
        expect(await cli(argv)).toMatchObject({ code: 0, out: ['release: https://github.com/gasrulle/nuiget/releases/tag/v2.0.4'] });
        writeFileSync(releaseFile, JSON.stringify(release({ draft: true })));
        const refused = await cli(argv);
        expect(refused.code).toBe(1);
        expect(refused.err).toEqual(['release-readback: the release is a draft']);
    });
});
