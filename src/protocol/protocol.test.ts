import { describe, expect, it } from 'vitest';
import { resourceKeys, type ExtensionConfig, type InstalledResult, type PackageDeprecation, type PackageMetadataLite, type PackageSearchResult } from './domain';
import {
    makeCancel,
    makeError,
    makeEvent,
    makeOk,
    makeRequest,
    makeStream,
    nextRequestId,
    ProtocolRequestError,
} from './envelope';
import {
    EVENT_TYPES,
    isCancelEnvelope,
    isEventEnvelope,
    isEventType,
    isRequestEnvelope,
    isRequestType,
    isResponseEnvelope,
    isStreamEnvelope,
    parseInbound,
    parseOutbound,
    REQUEST_TYPES,
} from './guards';
import type { RequestChunk, RequestResult } from './messages';

describe('envelope factories', () => {
    it('produces unique request ids', () => {
        const ids = new Set(Array.from({ length: 1000 }, () => nextRequestId()));
        expect(ids.size).toBe(1000);
        expect(nextRequestId('x').startsWith('x')).toBe(true);
    });

    it('builds the four outbound shapes and the two inbound shapes', () => {
        const request = makeRequest('installed/get', { projectPath: '/p/a.csproj' }, 'r1');
        expect(request).toEqual({ kind: 'request', id: 'r1', type: 'installed/get', payload: { projectPath: '/p/a.csproj' } });
        expect(makeCancel('r1')).toEqual({ kind: 'cancel', id: 'r1' });
        expect(makeStream('r1', 'installed/get', { kind: 'provisional', result: { projectPath: '/p/a.csproj', packages: [], fidelity: 'provisional', isCpm: false } })).toMatchObject({ kind: 'stream', id: 'r1' });
        expect(makeOk('r1', 'package/readme', { readme: null })).toMatchObject({ kind: 'response', ok: true, result: { readme: null } });
        expect(makeError('r1', 'package/readme', { code: 'failed', message: 'x' })).toMatchObject({ kind: 'response', ok: false, error: { code: 'failed' } });
        expect(makeEvent('ui/focusSearch', {})).toEqual({ kind: 'event', type: 'ui/focusSearch', payload: {} });
    });

    it('makeOk carries a generation only when one is given', () => {
        const installed: InstalledResult = { projectPath: '/w/App/App.csproj', packages: [], fidelity: 'provisional', isCpm: false };
        const withGeneration = makeOk('a', 'installed/get', installed, 3);
        expect(withGeneration).toStrictEqual({ kind: 'response', id: 'a', type: 'installed/get', ok: true, result: installed, generation: 3 });
        expect(isResponseEnvelope(withGeneration)).toBe(true);

        // The key is absent, not `undefined`: `postMessage` and strict equality both tell the two apart.
        expect('generation' in makeOk('a', 'projects/list', { projects: [] })).toBe(false);
        expect('generation' in makeOk('a', 'projects/list', { projects: [] }, 0)).toBe(true);
    });

    it('ProtocolRequestError carries the code', () => {
        const error = new ProtocolRequestError('queue-full', 'busy', { waiting: 5 });
        expect(error.code).toBe('queue-full');
        expect(error.message).toBe('busy');
        expect(error.details).toEqual({ waiting: 5 });
        expect(error.name).toBe('ProtocolRequestError');
    });
});

describe('resource keys', () => {
    it('keys the sources of a project directory by that directory', () => {
        expect(resourceKeys.sources('/w/App')).toBe('sources:/w/App');
        expect(resourceKeys.sources('/w/Lib')).not.toBe(resourceKeys.sources('/w/App'));
    });

    it('keys versions and metadata by lower-cased id and source URL', () => {
        expect(resourceKeys.versions('Pkg', undefined, false)).toBe('versions:pkg|all|stable');
        expect(resourceKeys.versions('Pkg', 'https://feed.example.test/v3/index.json', true))
            .toBe('versions:pkg|https://feed.example.test/v3/index.json|pre');
        expect(resourceKeys.metadata('Pkg', '1.0.0-RC1', undefined)).toBe('metadata:pkg@1.0.0-rc1|all');
    });
});

describe('guards', () => {
    it('accepts the readme/image request', () => {
        expect(REQUEST_TYPES).toContain('readme/image');
        expect(isRequestEnvelope(makeRequest('readme/image', { url: 'https://example.test/a.png' }))).toBe(true);
        expect(isResponseEnvelope(makeOk('r1', 'readme/image', { url: 'https://example.test/a.png', dataUri: null }))).toBe(true);
    });

    it('accepts the ui/reportError request', () => {
        expect(REQUEST_TYPES).toContain('ui/reportError');
        expect(isRequestEnvelope(makeRequest('ui/reportError', { message: 'boom', stack: 'Error: boom' }))).toBe(true);
        expect(isResponseEnvelope(makeOk('r1', 'ui/reportError', {}))).toBe(true);
    });

    it('recognizes every declared request and event type and nothing else', () => {
        for (const type of REQUEST_TYPES) {
            expect(isRequestType(type)).toBe(true);
        }
        for (const type of EVENT_TYPES) {
            expect(isEventType(type)).toBe(true);
        }
        expect(isRequestType('getInstalledPackages')).toBe(false);
        expect(isEventType('refresh')).toBe(false);
        expect(isRequestType(42)).toBe(false);
    });

    it('validates request envelopes strictly', () => {
        expect(isRequestEnvelope(makeRequest('projects/list', {}))).toBe(true);
        expect(isRequestEnvelope({ kind: 'request', id: '', type: 'projects/list', payload: {} })).toBe(false);
        expect(isRequestEnvelope({ kind: 'request', id: 'a', type: 'nope', payload: {} })).toBe(false);
        expect(isRequestEnvelope({ kind: 'request', id: 'a', type: 'projects/list', payload: 'x' })).toBe(false);
        expect(isRequestEnvelope({ type: 'projects/list' })).toBe(false);
        expect(isRequestEnvelope(null)).toBe(false);
    });

    it('validates cancel, stream, response and event envelopes', () => {
        expect(isCancelEnvelope(makeCancel('a'))).toBe(true);
        expect(isCancelEnvelope({ kind: 'cancel' })).toBe(false);
        expect(isStreamEnvelope(makeStream('a', 'updates/get', { kind: 'found', update: { id: 'x', installedVersion: '1', latestVersion: '2' } }))).toBe(true);
        expect(isStreamEnvelope({ kind: 'stream', id: 'a', type: 'updates/get' })).toBe(false);
        expect(isResponseEnvelope(makeOk('a', 'projects/list', { projects: [] }))).toBe(true);
        expect(isResponseEnvelope(makeError('a', 'projects/list', { code: 'failed', message: 'm' }))).toBe(true);
        expect(isResponseEnvelope({ kind: 'response', id: 'a', type: 'projects/list', ok: false, error: {} })).toBe(false);
        expect(isResponseEnvelope({ kind: 'response', id: 'a', type: 'projects/list', ok: true })).toBe(false);
        expect(isEventEnvelope(makeEvent('ui/focusSearch', {}))).toBe(true);
        expect(isEventEnvelope({ kind: 'event', type: 'nope', payload: {} })).toBe(false);
    });

    it('parseInbound / parseOutbound reject foreign shapes', () => {
        expect(parseInbound(makeRequest('projects/list', {}))).toBeDefined();
        expect(parseInbound(makeCancel('a'))).toBeDefined();
        expect(parseInbound(makeOk('a', 'projects/list', { projects: [] }))).toBeUndefined();
        expect(parseInbound({ type: 'getProjects' })).toBeUndefined();
        expect(parseOutbound(makeOk('a', 'projects/list', { projects: [] }))).toBeDefined();
        expect(parseOutbound(makeEvent('ui/focusSearch', {}))).toBeDefined();
        expect(parseOutbound(makeRequest('projects/list', {}))).toBeUndefined();
        expect(parseOutbound('string')).toBeUndefined();
    });
});

describe('shapes changed by plan item P2.9', () => {
    it('resources/invalidated carries per-key generations', () => {
        const event = makeEvent('resources/invalidated', { scope: { kind: 'workspace' }, reason: 'manual-refresh', generation: 3, keys: [{ key: resourceKeys.projects(), generation: 2 }] });
        expect(parseOutbound(event)).toBeDefined();
        expect(isEventEnvelope(event)).toBe(true);
        expect(event.payload.keys[0].generation).toBe(2);
        expect(event.payload.keys[0].key).toBe('projects');
        // The event's own generation numbers the events; it is not the generation of a key.
        expect(event.payload.generation).toBe(3);
    });

    it('ExtensionConfig has enablePerformanceLogging and no recentSearchesLimit', () => {
        const config = { searchDebounceMode: 'quicksearch', quickSearchResultsPerSource: 5, searchResultLimit: 20, enablePerformanceLogging: false, confirmUninstall: true, treeIndent: 16, look: 'modern', density: 'default', uppercaseViewHeaders: false, alwaysShowHeaderActions: false, isWindows: false } satisfies ExtensionConfig;
        expect(Object.keys(config).sort()).toEqual(['alwaysShowHeaderActions', 'confirmUninstall', 'density', 'enablePerformanceLogging', 'isWindows', 'look', 'quickSearchResultsPerSource', 'searchDebounceMode', 'searchResultLimit', 'treeIndent', 'uppercaseViewHeaders']);
        expect('recentSearchesLimit' in config).toBe(false);
    });
});

describe('shapes changed by plan item UX-P5.0', () => {
    const row: PackageSearchResult = { id: 'Serilog', version: '4.1.0', description: 'Structured logging.', authors: 'Serilog Contributors', versions: ['4.1.0', '4.0.0'] };

    it('search/query streams a found chunk of bare rows beside the metadata chunk', () => {
        const lite: PackageMetadataLite = { id: 'Serilog', version: '4.1.0' };
        const chunks: Array<RequestChunk<'search/query'>> = [{ kind: 'found', results: [row] }, { kind: 'metadata', packages: [lite] }];
        // A consumer narrows on kind: the found chunk carries rows, the metadata chunk lite metadata (ADR-009 d.2).
        const rows = chunks.flatMap(chunk => (chunk.kind === 'found' ? chunk.results : []));
        const packages = chunks.flatMap(chunk => (chunk.kind === 'metadata' ? chunk.packages : []));
        expect(rows).toEqual([row]);
        expect(packages).toEqual([lite]);
    });

    it('package/versions carries vulnerableVersions absent, empty or listed', () => {
        const unknown: RequestResult<'package/versions'> = { packageId: 'Serilog', versions: ['4.1.0', '4.0.0'] };
        const none: RequestResult<'package/versions'> = { ...unknown, vulnerableVersions: [] };
        const listed: RequestResult<'package/versions'> = { ...unknown, vulnerableVersions: ['4.0.0'] };
        // Absent is unknown, never an empty list (D38): the three states stay apart.
        expect('vulnerableVersions' in unknown).toBe(false);
        expect(none.vulnerableVersions).toEqual([]);
        expect(listed.vulnerableVersions).toEqual(['4.0.0']);
    });

    it('a deprecation names its reasons and, when the source says so, a message and an alternate package', () => {
        const bare: PackageDeprecation = { reasons: ['Legacy'] };
        const full: PackageDeprecation = { reasons: ['Legacy', 'CriticalBugs'], message: 'Use the new package.', alternatePackage: { id: 'Serilog.Core', range: '*' } };
        const withRow: PackageSearchResult = { ...row, deprecation: full };
        const lite: PackageMetadataLite = { id: 'Serilog', version: '4.1.0', deprecation: bare };
        expect(Object.keys(bare)).toEqual(['reasons']);
        expect(withRow.deprecation?.alternatePackage).toEqual({ id: 'Serilog.Core', range: '*' });
        expect(lite.deprecation?.reasons).toEqual(['Legacy']);
        // Absent means not deprecated or not known.
        expect('deprecation' in row).toBe(false);
    });
});

describe('shapes changed by plan item UX-P5.10a', () => {
    it('package/sourceMapping answers not mapped, mapped and sent nowhere', () => {
        const feed = { name: 'nuget.org', url: 'https://api.nuget.org/v3/index.json' };
        const notMapped: RequestResult<'package/sourceMapping'> = { mapping: { mapped: false, sources: [feed] } };
        const mapped: RequestResult<'package/sourceMapping'> = { mapping: { mapped: true, pattern: 'Contoso.*', sources: [feed] } };
        const nowhere: RequestResult<'package/sourceMapping'> = { mapping: { mapped: true, sources: [] } };
        expect('pattern' in notMapped.mapping).toBe(false);
        expect(mapped.mapping.pattern).toBe('Contoso.*');
        // A configured mapping that leaves no source is its own state, never "not mapped".
        expect(nowhere.mapping.mapped).toBe(true);
        expect(nowhere.mapping.sources).toEqual([]);
        expect(isRequestType('package/sourceMapping')).toBe(true);
        expect(isRequestEnvelope(makeRequest('package/sourceMapping', { packageId: 'Contoso.Lib' }))).toBe(true);
        expect(isRequestEnvelope(makeRequest('package/sourceMapping', { packageId: 'Contoso.Lib', projectPath: '/w/A/A.csproj' }))).toBe(true);
    });
});

describe('shapes changed by plan item UX-P5.11a', () => {
    it('cpm/confirm answers whether the central change may be sent', () => {
        const confirmed: RequestResult<'cpm/confirm'> = { confirmed: true };
        const declined: RequestResult<'cpm/confirm'> = { confirmed: false };
        expect(confirmed.confirmed).toBe(true);
        expect(declined.confirmed).toBe(false);
        expect(isRequestType('cpm/confirm')).toBe(true);
        expect(isRequestEnvelope(makeRequest('cpm/confirm', { projectPath: '/w/A/A.csproj', packageId: 'Serilog', version: '4.0.0' }))).toBe(true);
    });
});
