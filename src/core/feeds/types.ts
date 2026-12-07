/**
 * Interfaces for NuGet feed clients (`src/core/feeds`). Implementations depend only on
 * `Transport`, `CredentialProvider`, `OutboundPolicy`, `CachePolicy` and the version module.
 */

import type { DotnetRunner, Event, Logger, OutboundPolicy, Transport } from '../contracts';
import type {
    FailedSource,
    InstalledPackage,
    NuGetSource,
    PackageDeprecation,
    PackageMetadata,
    PackageMetadataLite,
    PackageSearchResult,
    PackageUpdate,
    PackageVulnerability,
    QuickSearchSourceResult,
} from '../../protocol/domain';

/** Resolved service endpoints from a NuGet V3 service index. */
export interface ServiceEndpoints {
    packageBaseAddress?: string;
    registrationsBaseUrl?: string;
    searchQueryService?: string;
    searchAutocompleteService?: string;
    vulnerabilityInfoUrl?: string;
    readmeUriTemplate?: string;
}

/** A source with everything needed to query it (endpoints + auth), resolved once per batch. */
export interface ResolvedSource {
    source: NuGetSource;
    endpoints: ServiceEndpoints;
    authHeader?: string;
}

export interface SourceHealth {
    /** Sources whose last check failed; a retry is due once the failure TTL has passed (`isHealthy`), and the entry leaves when a check succeeds or the tracker is reset. */
    failed(): FailedSource[];
    isHealthy(sourceUrl: string): boolean;
    markFailed(sourceUrl: string, error: string): void;
    markHealthy(sourceUrl: string): void;
    /** Clears failure state so the next access retries the network. */
    reset(): void;
}

export interface ServiceIndexClient {
    /** Discover endpoints for a V3 source; `{}` for local or unreachable sources. Cached; failures cached for 120 s. */
    endpoints(sourceUrl: string, signal?: AbortSignal): Promise<ServiceEndpoints>;
    /** Resolve endpoints + auth for every enabled, remote, healthy source among `sources`. */
    resolve(sources: NuGetSource[], signal?: AbortSignal): Promise<ResolvedSource[]>;
    readonly health: SourceHealth;
    /** Probe all sources now (used by the health monitor and manual refresh). */
    probe(sources: NuGetSource[], signal?: AbortSignal): Promise<void>;
    clearCaches(): void;
}

export interface SearchOptions {
    query: string;
    includePrerelease: boolean;
    take: number;
    exactMatch?: boolean;
    signal?: AbortSignal;
}

export interface SearchOutcome {
    results: PackageSearchResult[];
    /**
     * True when a source the client was handed did not answer: an API request failed (transport failure, non-2xx,
     * invalid JSON) or the CLI run failed, exited non-zero without a document, or reported any `problems[]` entry. False
     * means every source answered; an empty `results` is then a real empty result.
     */
    sourcesUnavailable: boolean;
}

export interface SearchClient extends SearchByIdClient {
    /** Multi-source search: V3 API for sources with a search service, CLI fallback (`dotnet package search --format json`) for the rest. */
    search(sources: ResolvedSource[], cliFallbackSources: NuGetSource[], options: SearchOptions, cwd: string): Promise<SearchOutcome>;
    quickSearch(sources: ResolvedSource[], query: string, includePrerelease: boolean, perSource: number, signal?: AbortSignal): Promise<QuickSearchSourceResult[]>;
    /**
     * `packageid:` lookup used for lite metadata (verified, authors, description). Best effort: undefined for missing,
     * failed and not allowed; use `searchById` when the distinction matters.
     */
    lookup(source: ResolvedSource, packageId: string, signal?: AbortSignal): Promise<PackageMetadataLite | undefined>;
}

export interface VersionListOptions {
    includePrerelease: boolean;
    /** Only versions the server lists (excludes unlisted). Required for update candidates. */
    listedOnly: boolean;
    signal?: AbortSignal;
}

export interface RegistrationClient {
    /** All versions for a package from one source (listed-only via search/registration, otherwise the flat-container index). Sorted descending. */
    versions(source: ResolvedSource, packageId: string, options: VersionListOptions): Promise<string[] | undefined>;
    /** The registration metadata of one version, read from its leaf, else from the index (UX-P5.fix-45: `failed` is told from `missing`). */
    metadata(source: ResolvedSource, packageId: string, version: string, signal?: AbortSignal): Promise<MetadataFetch>;
    /** The deprecation of one version from its registration leaf only (UX-P5.2a); never scans the registration index. */
    deprecation(source: ResolvedSource, packageId: string, version: string, signal?: AbortSignal): Promise<DeprecationFetch>;
}

/**
 * A registration read of one version's deprecation: `found` (with the deprecation when the version has one), `missing` (no
 * registration resource, not allowed, or the version is unknown there) or `failed` (the source could not answer).
 */
export type DeprecationFetch = { kind: 'found'; deprecation?: PackageDeprecation } | { kind: 'missing' } | { kind: 'failed' };

/**
 * A registration read of one version's metadata (UX-P5.fix-45): `found` with the metadata, `missing` when the source answered
 * definitively that it has none (no registration resource, not allowed, a 404, an index without the version, or an entry
 * without an id or version), `failed` when the leaf's catalog entry or the index could not be read.
 */
export type MetadataFetch = { kind: 'found'; metadata: PackageMetadata } | { kind: 'missing' } | { kind: 'failed' };

/**
 * The resolver's answer for one package version (UX-P5.fix-45): `partial` is true only when the metadata came from a
 * source's flat-container nuspec or search service while that source's registration answered `failed`; such an answer is
 * incomplete under ADR-009 d.8, delivered and never cached. The offline copy is never partial: its `offline` marks it.
 */
export interface MetadataOutcome {
    metadata: PackageMetadata | undefined;
    partial: boolean;
}

export interface FlatContainerClient {
    versionIndex(source: ResolvedSource, packageId: string, signal?: AbortSignal): Promise<string[] | undefined>;
    nuspec(source: ResolvedSource, packageId: string, version: string, signal?: AbortSignal): Promise<string | undefined>;
    packageSize(source: ResolvedSource, packageId: string, version: string, signal?: AbortSignal): Promise<number | undefined>;
    /** Download the .nupkg to a temp file; caller deletes it. */
    downloadPackage(source: ResolvedSource, packageId: string, version: string, signal?: AbortSignal): Promise<string | undefined>;
    /**
     * The flat-container icon of a package version. `missing` is the feed's definitive answer that there is no usable
     * icon (404/410, no flat container, an empty, oversized or non-image body); `failed` is a transient error (network,
     * timeout, 5xx, 429, cancellation) that must not be cached as "no icon" (plan item P4.4).
     */
    icon(source: ResolvedSource, packageId: string, version: string, signal?: AbortSignal): Promise<IconFetch>;
}

/**
 * `missing` alone: the feed has no icon for the version (404, 410) or no flat container at all. `missing` with `unusable`:
 * the feed answered with something that is no icon (too large, empty, not an image such as a login page); that is no
 * sign the feed lacks icons, so the resolver's breaker does not count it.
 */
export type IconFetch =
    | { kind: 'found'; contentType: string; body: Buffer }
    | { kind: 'missing'; unusable?: true }
    | { kind: 'failed'; reason: string };

export interface VulnerabilityOutcome {
    vulnerabilities: PackageVulnerability[];
    /**
     * True when the vulnerabilities are unknown: no source handed in offers vulnerability data (an empty list included;
     * ADR-009 d.1, UX-P5.1a), or a source with vulnerability data could not be read completely (its index or any page
     * failed). A caller then leaves `vulnerabilities` absent instead of `[]` (D38).
     */
    sourcesUnavailable: boolean;
}

export interface VulnerabilityClient {
    /** Known vulnerabilities for a package version across resolved sources (data kept per source for the policy's TTL). */
    forPackage(sources: ResolvedSource[], packageId: string, version: string, signal?: AbortSignal): Promise<VulnerabilityOutcome>;
    /**
     * The given versions an advisory covers, read synchronously from data already loaded (UX-P5.2a): `undefined` (unknown)
     * when no source handed in offers the resource or any of them has no loaded data; never starts a download.
     */
    vulnerableAmong(sources: ResolvedSource[], packageId: string, versions: readonly string[]): string[] | undefined;
    /** Fires after a source's complete data set was stored; never for a load read in part, never on `clear` (UX-P5.fix-13). */
    onDidLoad: Event<void>;
    clear(): void;
}

export interface UpdateChecker {
    /**
     * Find updates for installed packages. Skips `declaration: 'unresolved'` and floating/range specs
     * whose resolved version is unknown. Streams each found update through `onFound`. Exact pins and invalid specs are
     * never candidates (`isUpdateCandidate`); the installed version compared and reported is `effectiveInstalledVersion`;
     * implicit references are checked like any other. `sourcesUnavailable` is true when any allowed source of any
     * candidate answered `undefined`, or the check was cancelled.
     */
    check(
        sources: ResolvedSource[],
        installed: InstalledPackage[],
        includePrerelease: boolean,
        onFound?: (update: PackageUpdate) => void,
        signal?: AbortSignal,
    ): Promise<{ updates: PackageUpdate[]; sourcesUnavailable: boolean }>;
}

export interface MetadataEnricher {
    /**
     * Lite metadata (icon, verified, authors, vulnerabilities) for many packages, honouring `OutboundPolicy`. A package marked
     * `lookup: false` asks no search service; its caller already holds what the lookup fills (UX-P5.9a, X23).
     */
    enrich(sources: ResolvedSource[], packages: Array<{ id: string; version: string; lookup?: false }>, signal?: AbortSignal): Promise<PackageMetadataLite[]>;
}

export interface VersionsOutcome {
    versions: string[];
    /**
     * True when an allowed source could not answer; the list may be incomplete. False with `[]` means no allowed source
     * has the package, or none was allowed.
     */
    sourcesUnavailable: boolean;
}

export interface MetadataResolver {
    /**
     * Registration → flat-container nuspec → search → offline global-packages folder: first allowed source in order;
     * offline when no allowed source produced metadata, for any reason. `partial` when the winning source's registration
     * failed and its nuspec or search service answered (UX-P5.fix-45).
     */
    metadata(sources: ResolvedSource[], packageId: string, version: string, signal?: AbortSignal): Promise<MetadataOutcome>;
    versions(sources: ResolvedSource[], packageId: string, options: VersionListOptions): Promise<VersionsOutcome>;
    readme(sources: ResolvedSource[], packageId: string, version: string, signal?: AbortSignal): Promise<string | undefined>;
}

export interface IconResolver {
    /** `data:` URI for the package icon or undefined. Cached forever when found, 24 h when not. */
    icon(sources: ResolvedSource[], packageId: string, version: string, signal?: AbortSignal): Promise<string | undefined>;
}

export interface FeedsDeps {
    transport: Transport;
    runner: DotnetRunner;
    policy: OutboundPolicy;
    getAuthHeader: (sourceUrl: string) => Promise<string | undefined>;
    logger?: Logger;
}

/** Sources (subset of `sources`) that `policy` allows for `packageId`, preserving order. */
export function filterAllowedSources(policy: OutboundPolicy, packageId: string, sources: ResolvedSource[]): ResolvedSource[] {
    const allowed = new Set(policy.allowedSourcesFor(packageId, sources.map(s => s.source)).map(s => s.url));
    return sources.filter(s => allowed.has(s.source.url));
}

/** Search result for one exact package id, including its version list and download count. */
export interface SearchByIdClient {
    searchById(source: ResolvedSource, packageId: string, includePrerelease: boolean, signal?: AbortSignal): Promise<SearchByIdFetch>;
}

/**
 * `missing`: the source answered with no entry for the id, or the policy does not allow this source for the id and no
 * request was made. `failed`: a transport, HTTP or JSON failure; it says nothing about the package and is never cached.
 */
export type SearchByIdFetch =
    | { kind: 'found'; result: PackageSearchResult }
    | { kind: 'missing' }
    | { kind: 'failed'; reason: string };
