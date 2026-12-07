import { describe, expect, it, vi } from 'vitest';
import type { DotnetRunner, OutboundPolicy, TransportResult } from '../contracts';
import type { PackageMetadata } from '../../protocol/domain';
import { DefaultOutboundPolicy } from '../sources/DefaultOutboundPolicy';
import { DefaultFlatContainerClient } from './flatContainer';
import { DefaultMetadataResolver, searchResultToMetadata } from './metadataResolver';
import { DefaultRegistrationClient } from './registration';
import { DefaultSearchClient } from './search';
import { FakeTransport, fail, json, ok, silentLogger } from './testSupport';
import type { RegistrationClient, ResolvedSource } from './types';

const allowAll: OutboundPolicy = { allowedSourcesFor: (_id, candidates) => candidates };
const idleRunner: DotnetRunner = { run: vi.fn(), sdkVersion: vi.fn(), clearSdkCache: vi.fn() };

function source(name: string): ResolvedSource {
    const base = `https://${name}.example`;
    return {
        source: { name, url: `${base}/v3/index.json`, enabled: true },
        endpoints: { registrationsBaseUrl: `${base}/reg/`, packageBaseAddress: `${base}/flat/`, searchQueryService: `${base}/query` },
    };
}

const NUSPEC = '<package><metadata><id>Contoso.Lib</id><version>1.0.0</version><description>From the nuspec</description><authors>Nuspec Author</authors></metadata></package>';

function leaf(description: string): TransportResult {
    return json({ catalogEntry: { id: 'Contoso.Lib', version: '1.0.0', description, authors: 'Someone' } });
}

type OfflineFn = (packageId: string, version: string) => Promise<PackageMetadata | undefined>;
type ReadmeFn = (sources: ResolvedSource[], packageId: string, version: string, signal?: AbortSignal) => Promise<string | undefined>;

function resolver(transport: FakeTransport, policy: OutboundPolicy = allowAll, offline: OfflineFn = async () => undefined, readme: ReadmeFn = async () => undefined, registration?: RegistrationClient): DefaultMetadataResolver {
    const deps = { transport, policy, logger: silentLogger };
    const flat = new DefaultFlatContainerClient(deps);
    const search = new DefaultSearchClient({ ...deps, runner: idleRunner });
    return new DefaultMetadataResolver(deps, {
        registration: registration ?? new DefaultRegistrationClient(deps, search, flat),
        flat,
        search,
        readme: { extract: readme },
        offline: { metadata: offline },
    });
}

describe('DefaultMetadataResolver.metadata', () => {
    it('tries registration, then the flat-container nuspec, then the search service of one source before the next source', async () => {
        const answers: Record<string, () => TransportResult> = {
            'https://b.example/reg/contoso.lib/1.0.0.json': () => leaf('From B'),
        };
        const transport = new FakeTransport(request => (answers[request.url] ?? (() => (request.url.startsWith('https://a.example/query') ? json({ data: [] }) : fail('http-error', 404))))());

        const metadata = await resolver(transport).metadata([source('a'), source('b')], 'Contoso.Lib', '1.0.0').then(outcome => outcome.metadata);

        expect(metadata).toMatchObject({ description: 'From B', sourceUrl: 'https://b.example/v3/index.json' });
        expect(transport.requests.filter(request => request.method !== 'HEAD').map(request => request.url.replace(/\?.*$/, ''))).toEqual([
            'https://a.example/reg/contoso.lib/1.0.0.json',
            'https://a.example/reg/contoso.lib/index.json',
            'https://a.example/flat/contoso.lib/1.0.0/contoso.lib.nuspec',
            'https://a.example/query',
            'https://b.example/reg/contoso.lib/1.0.0.json',
        ]);
        // One size request per source with a flat container, started beside its registration call.
        expect(transport.requests.filter(request => request.method === 'HEAD').map(request => request.url)).toEqual([
            'https://a.example/flat/contoso.lib/1.0.0/contoso.lib.1.0.0.nupkg',
            'https://b.example/flat/contoso.lib/1.0.0/contoso.lib.1.0.0.nupkg',
        ]);

        const nuspecOnly = new FakeTransport(request => (request.url.endsWith('.nuspec') ? ok(NUSPEC) : fail('http-error', 404)));
        await expect(resolver(nuspecOnly).metadata([source('a')], 'Contoso.Lib', '1.0.0').then(outcome => outcome.metadata)).resolves.toMatchObject({ description: 'From the nuspec', authors: 'Nuspec Author', sourceUrl: 'https://a.example/v3/index.json' });

        const searchOnly = new FakeTransport(request => (request.url.startsWith('https://a.example/query')
            ? json({ data: [{ id: 'Contoso.Lib', version: '2.0.0', description: 'From search', authors: ['Ada'], totalDownloads: 7 }] })
            : fail('http-error', 404)));
        await expect(resolver(searchOnly).metadata([source('a')], 'Contoso.Lib', '1.0.0').then(outcome => outcome.metadata)).resolves.toEqual({
            id: 'Contoso.Lib', version: '1.0.0', description: 'From search', authors: 'Ada', totalDownloads: 7, dependencies: [], sourceUrl: 'https://a.example/v3/index.json',
        });
    });

    it('metadata for the same id and version from two sources never bleeds across sources (F6)', async () => {
        const transport = new FakeTransport(request => {
            if (request.url === 'https://a.example/reg/contoso.lib/1.0.0.json') {
                return leaf('From A');
            }
            if (request.url === 'https://b.example/reg/contoso.lib/1.0.0.json') {
                return leaf('From B');
            }
            return fail('http-error', 404);
        });
        const shared = resolver(transport);

        await expect(shared.metadata([source('a'), source('b')], 'Contoso.Lib', '1.0.0').then(outcome => outcome.metadata)).resolves.toMatchObject({ description: 'From A', sourceUrl: 'https://a.example/v3/index.json' });
        await expect(shared.metadata([source('b')], 'Contoso.Lib', '1.0.0').then(outcome => outcome.metadata)).resolves.toMatchObject({ description: 'From B', sourceUrl: 'https://b.example/v3/index.json' });

        const before = transport.urls().length;
        const mapped = resolver(transport, new DefaultOutboundPolicy(new Map([['b', ['Contoso.*']]])));
        await expect(mapped.metadata([source('a'), source('b')], 'Contoso.Lib', '1.0.0').then(outcome => outcome.metadata)).resolves.toMatchObject({ description: 'From B', sourceUrl: 'https://b.example/v3/index.json' });
        expect(transport.urls().slice(before).filter(url => url.startsWith('https://a.example'))).toEqual([]);
    });

    it('never sends the nuspec or size request to a source the policy refuses', async () => {
        const transport = new FakeTransport(request => (request.url.startsWith('https://b.example/flat/') ? ok(NUSPEC) : fail('http-error', 404)));
        const onlyB: OutboundPolicy = { allowedSourcesFor: (_id, candidates) => candidates.filter(candidate => candidate.name === 'b') };

        await expect(resolver(transport, onlyB).metadata([source('a'), source('b')], 'Contoso.Lib', '1.0.0').then(outcome => outcome.metadata)).resolves.toMatchObject({ sourceUrl: 'https://b.example/v3/index.json' });

        expect(transport.urls().filter(url => url.startsWith('https://a.example'))).toEqual([]);
        expect(transport.requests.filter(request => request.method === 'HEAD').map(request => request.url)).toEqual(['https://b.example/flat/contoso.lib/1.0.0/contoso.lib.1.0.0.nupkg']);
    });

    it('the details metadata keeps the catalog entry\'s deprecation beside the package size (UX-P5.2a)', async () => {
        const transport = new FakeTransport(request => {
            if (request.url === 'https://a.example/reg/contoso.lib/1.0.0.json') {
                return json({ catalogEntry: { id: 'Contoso.Lib', version: '1.0.0', deprecation: { reasons: ['CriticalBugs'], alternatePackage: { id: 'Contoso.Next' } } } });
            }
            return request.method === 'HEAD' ? ok('', { 'content-length': '2048' }) : fail('http-error', 404);
        });

        await expect(resolver(transport).metadata([source('a')], 'Contoso.Lib', '1.0.0').then(outcome => outcome.metadata)).resolves.toMatchObject({
            packageSize: 2048,
            deprecation: { reasons: ['CriticalBugs'], alternatePackage: { id: 'Contoso.Next' } },
        });
    });

    it('fills packageSize from the flat container of the source that answered', async () => {
        const transport = new FakeTransport(request => {
            if (request.url === 'https://b.example/reg/contoso.lib/1.0.0.json') {
                return leaf('From B');
            }
            if (request.method === 'HEAD' && request.url.startsWith('https://b.example/flat/')) {
                return ok('', { 'content-length': '2048' });
            }
            return fail('http-error', 404);
        });
        await expect(resolver(transport).metadata([source('a'), source('b')], 'Contoso.Lib', '1.0.0').then(outcome => outcome.metadata)).resolves.toMatchObject({ description: 'From B', packageSize: 2048 });

        const nuspecOnly = new FakeTransport(request => {
            if (request.method === 'HEAD') {
                return ok('', { 'content-length': '4096' });
            }
            return request.url.endsWith('.nuspec') ? ok(NUSPEC) : fail('http-error', 404);
        });
        await expect(resolver(nuspecOnly).metadata([source('a')], 'Contoso.Lib', '1.0.0').then(outcome => outcome.metadata)).resolves.toMatchObject({ description: 'From the nuspec', packageSize: 4096 });
    });

    it('leaves packageSize absent when the HEAD fails', async () => {
        const answer = (head: TransportResult) => new FakeTransport(request => {
            if (request.method === 'HEAD') {
                return head;
            }
            return request.url === 'https://a.example/reg/contoso.lib/1.0.0.json' ? leaf('From A') : fail('http-error', 404);
        });
        const failed = await resolver(answer(fail('network'))).metadata([source('a')], 'Contoso.Lib', '1.0.0').then(outcome => outcome.metadata);
        expect(failed).toMatchObject({ description: 'From A' });
        expect(failed?.packageSize).toBeUndefined();
        const empty = await resolver(answer(ok('', { 'content-length': '0' }))).metadata([source('a')], 'Contoso.Lib', '1.0.0').then(outcome => outcome.metadata);
        expect(empty).toMatchObject({ description: 'From A' });
        expect(empty?.packageSize).toBeUndefined();
    });

    it('marks the nuspec or search answer partial after a failed registration read, and complete after a definitive miss (UX-P5.fix-45, ADR-009 d.8)', async () => {
        const registrationDown = (request: { url: string }): boolean => request.url.startsWith('https://a.example/reg/');
        const nuspecAfterFailure = new FakeTransport(request => {
            if (registrationDown(request)) {
                return fail('network');
            }
            return request.url.endsWith('.nuspec') ? ok(NUSPEC) : fail('http-error', 404);
        });
        const partialNuspec = await resolver(nuspecAfterFailure).metadata([source('a')], 'Contoso.Lib', '1.0.0');
        expect(partialNuspec.partial).toBe(true);
        expect(partialNuspec.metadata).toMatchObject({ description: 'From the nuspec', authors: 'Nuspec Author', sourceUrl: 'https://a.example/v3/index.json' });
        expect(partialNuspec.metadata).not.toHaveProperty('offline');

        const nuspecAfterMiss = new FakeTransport(request => (request.url.endsWith('.nuspec') ? ok(NUSPEC) : fail('http-error', 404)));
        const completeNuspec = await resolver(nuspecAfterMiss).metadata([source('a')], 'Contoso.Lib', '1.0.0');
        expect(completeNuspec).toMatchObject({ partial: false, metadata: { description: 'From the nuspec' } });

        const searchAfterFailure = new FakeTransport(request => {
            if (registrationDown(request)) {
                return fail('timeout');
            }
            return request.url.startsWith('https://a.example/query')
                ? json({ data: [{ id: 'Contoso.Lib', version: '2.0.0', description: 'From search', authors: ['Ada'] }] })
                : fail('http-error', 404);
        });
        await expect(resolver(searchAfterFailure).metadata([source('a')], 'Contoso.Lib', '1.0.0')).resolves.toMatchObject({ partial: true, metadata: { description: 'From search', sourceUrl: 'https://a.example/v3/index.json' } });

        const registered = new FakeTransport(request => (request.url === 'https://a.example/reg/contoso.lib/1.0.0.json' ? leaf('From A') : fail('http-error', 404)));
        await expect(resolver(registered).metadata([source('a')], 'Contoso.Lib', '1.0.0')).resolves.toMatchObject({ partial: false, metadata: { description: 'From A' } });
    });

    it('falls back to the offline nuspec when no allowed source produced metadata, also when none is allowed, and marks it offline', async () => {
        const offlineAnswer = { id: 'Contoso.Lib', version: '1.0.0', description: 'Restored', authors: '', dependencies: [], offline: true };
        const offline = vi.fn(async () => offlineAnswer);
        const unknown = new FakeTransport(request => (request.url.startsWith('https://a.example/query') ? json({ data: [] }) : fail('http-error', 404)));

        await expect(resolver(unknown, allowAll, offline).metadata([source('a')], 'Contoso.Lib', '1.0.0').then(outcome => outcome.metadata)).resolves.toEqual(offlineAnswer);
        await expect(resolver(unknown, allowAll, offline).metadata([], 'Contoso.Lib', '1.0.0').then(outcome => outcome.metadata)).resolves.toEqual(offlineAnswer);
        const refuseAll: OutboundPolicy = { allowedSourcesFor: () => [] };
        const before = unknown.urls().length;
        await expect(resolver(unknown, refuseAll, offline).metadata([source('a')], 'Contoso.Lib', '1.0.0').then(outcome => outcome.metadata)).resolves.toEqual(offlineAnswer);
        expect(unknown.urls()).toHaveLength(before);
        expect(offline).toHaveBeenCalledTimes(3);
        expect(offline).toHaveBeenCalledWith('Contoso.Lib', '1.0.0');

        const down = new FakeTransport(() => fail('network'));
        await expect(resolver(down, allowAll, vi.fn(async () => undefined)).metadata([source('a')], 'Contoso.Lib', '1.0.0').then(outcome => outcome.metadata)).resolves.toBeUndefined();
    });

    it('maps a search row to metadata for the asked version', () => {
        expect(searchResultToMetadata({ id: 'X', version: '9.0.0', versions: [], description: 'd', authors: 'a' }, '1.0.0')).toEqual({ id: 'X', version: '1.0.0', description: 'd', authors: 'a', dependencies: [] });
    });

    it('the search fallback never carries the latest version\'s deprecation', () => {
        // The row's deprecation describes the latest version (ADR-009 d.1), not the asked one (UX-P5.2a).
        const row = { id: 'X', version: '9.0.0', versions: [], description: 'd', authors: 'a', deprecation: { reasons: ['Legacy'] } };

        expect(searchResultToMetadata(row, '1.0.0')).not.toHaveProperty('deprecation');
        expect(searchResultToMetadata(row, '9.0.0')).not.toHaveProperty('deprecation');
    });
});

describe('DefaultMetadataResolver.versions and readme', () => {
    it('versions unions the allowed sources, deduplicates by normalized version, sorts descending and flags an allowed source that failed', async () => {
        const answers: Record<string, string[] | undefined> = { a: ['2.0.0', '1.0'], b: ['3.0.0-beta', '1.0.0'], c: undefined };
        const registration: RegistrationClient = { versions: vi.fn(async (src: ResolvedSource) => answers[src.source.name]), metadata: vi.fn(), deprecation: vi.fn() };
        const options = { includePrerelease: true, listedOnly: true };
        const notC: OutboundPolicy = { allowedSourcesFor: (_id, candidates) => candidates.filter(candidate => candidate.name !== 'c') };
        const transport = new FakeTransport(() => fail('network'));

        await expect(resolver(transport, allowAll, undefined, undefined, registration).versions([source('a'), source('b'), source('c')], 'Lib', options))
            .resolves.toEqual({ versions: ['3.0.0-beta', '2.0.0', '1.0'], sourcesUnavailable: true });
        await expect(resolver(transport, notC, undefined, undefined, registration).versions([source('a'), source('b'), source('c')], 'Lib', options))
            .resolves.toEqual({ versions: ['3.0.0-beta', '2.0.0', '1.0'], sourcesUnavailable: false });
        await expect(resolver(transport, { allowedSourcesFor: () => [] }, undefined, undefined, registration).versions([source('a')], 'Lib', options))
            .resolves.toEqual({ versions: [], sourcesUnavailable: false });
        expect(registration.versions).toHaveBeenCalledWith(expect.anything(), 'Lib', options);
    });

    it('readme reads only the allowed sources', async () => {
        const readme = vi.fn(async () => '# Readme');
        const onlyB: OutboundPolicy = { allowedSourcesFor: (_id, candidates) => candidates.filter(candidate => candidate.name === 'b') };
        const signal = new AbortController().signal;

        await expect(resolver(new FakeTransport(() => fail('network')), onlyB, undefined, readme).readme([source('a'), source('b')], 'Contoso.Lib', '1.0.0', signal)).resolves.toBe('# Readme');

        expect(readme).toHaveBeenCalledWith([source('b')], 'Contoso.Lib', '1.0.0', signal);
    });
});
