/**
 * Package details across sources: for each source the policy allows for the id, in order, the registration, then the
 * flat-container nuspec, then the search service; the first source with an answer wins and names itself in `sourceUrl`.
 * The registration tells a source that failed from one that does not have the version: a nuspec or search answer after a
 * failed registration read is `partial`, incomplete under ADR-009 d.8 (UX-P5.fix-45); after a definitive miss it is complete.
 * When no allowed source produced metadata, for any reason, the global-packages folder answers (`offline: true`): the
 * nuspec and search clients do not tell a source that failed from one that does not know the package. Nothing is cached
 * here, so the same id and version from two sources never share an answer (F6); the coordinator caches under keys that
 * carry the source.
 * The size of the package is the flat container's HEAD of the same source, absent when it does not answer.
 */

import type { PackageMetadata, PackageSearchResult } from '../../protocol/domain';
import { normalize, sortDescending } from '../versioning';
import { nuspecToMetadata, parseNuspec } from './nuspec';
import type { OfflineMetadataReader } from './offline';
import type { ReadmeExtractor } from './readme';
import {
    filterAllowedSources,
    type FeedsDeps,
    type FlatContainerClient,
    type MetadataOutcome,
    type MetadataResolver,
    type RegistrationClient,
    type ResolvedSource,
    type SearchByIdClient,
    type VersionListOptions,
    type VersionsOutcome,
} from './types';

export interface MetadataResolverClients {
    registration: RegistrationClient;
    flat: FlatContainerClient;
    search: SearchByIdClient;
    readme: Pick<ReadmeExtractor, 'extract'>;
    offline: Pick<OfflineMetadataReader, 'metadata'>;
}

/** Package metadata from a search row, for a source that has neither a registration nor a flat container. */
export function searchResultToMetadata(row: PackageSearchResult, version: string): PackageMetadata {
    const metadata: PackageMetadata = { id: row.id, version, description: row.description, authors: row.authors, dependencies: [] };
    if (row.totalDownloads !== undefined) {
        metadata.totalDownloads = row.totalDownloads;
    }
    if (row.sourceUrl !== undefined) {
        metadata.sourceUrl = row.sourceUrl;
    }
    return metadata;
}

export class DefaultMetadataResolver implements MetadataResolver {
    private readonly deps: Pick<FeedsDeps, 'policy'>;

    constructor(deps: Pick<FeedsDeps, 'policy' | 'logger'>, private readonly clients: MetadataResolverClients) {
        this.deps = deps;
    }

    async metadata(sources: ResolvedSource[], packageId: string, version: string, signal?: AbortSignal): Promise<MetadataOutcome> {
        for (const source of filterAllowedSources(this.deps.policy, packageId, sources)) {
            const outcome = await this.fromSource(source, packageId, version, signal);
            if (outcome.metadata) {
                return outcome;
            }
        }
        return { metadata: await this.clients.offline.metadata(packageId, version), partial: false };
    }

    async versions(sources: ResolvedSource[], packageId: string, options: VersionListOptions): Promise<VersionsOutcome> {
        const allowed = filterAllowedSources(this.deps.policy, packageId, sources);
        const answers = await Promise.all(allowed.map(source => this.clients.registration.versions(source, packageId, options)));
        const seen = new Set<string>();
        const versions: string[] = [];
        for (const version of answers.flatMap(answer => answer ?? [])) {
            const key = (normalize(version) ?? version).toLowerCase();
            if (!seen.has(key)) {
                seen.add(key);
                versions.push(version);
            }
        }
        return { versions: sortDescending(versions), sourcesUnavailable: answers.some(answer => answer === undefined) };
    }

    readme(sources: ResolvedSource[], packageId: string, version: string, signal?: AbortSignal): Promise<string | undefined> {
        return this.clients.readme.extract(filterAllowedSources(this.deps.policy, packageId, sources), packageId, version, signal);
    }

    /**
     * Registration, then the flat-container nuspec, then the search service of one allowed source; the package size is
     * asked of the same source's flat container beside them and added to the answer when its HEAD gives one.
     */
    private async fromSource(source: ResolvedSource, packageId: string, version: string, signal?: AbortSignal): Promise<MetadataOutcome> {
        // Never an unhandled rejection: a size that cannot be read is an absent field, not a failed answer.
        const sizeTask = source.endpoints.packageBaseAddress ? this.clients.flat.packageSize(source, packageId, version, signal).catch(() => undefined) : undefined;
        const outcome = await this.metadataOf(source, packageId, version, signal);
        if (outcome.metadata !== undefined && sizeTask !== undefined) {
            const size = await sizeTask;
            if (size !== undefined && size > 0) {
                outcome.metadata.packageSize = size;
            }
        }
        return outcome;
    }

    /** The registration, then the nuspec, then the search service; `partial` when a fallback answered after the registration failed. */
    private async metadataOf(source: ResolvedSource, packageId: string, version: string, signal?: AbortSignal): Promise<MetadataOutcome> {
        const registered = await this.clients.registration.metadata(source, packageId, version, signal);
        if (registered.kind === 'found') {
            return { metadata: registered.metadata, partial: false };
        }
        const partial = registered.kind === 'failed';
        if (source.endpoints.packageBaseAddress) {
            const text = await this.clients.flat.nuspec(source, packageId, version, signal);
            const nuspec = text === undefined ? undefined : parseNuspec(text);
            if (nuspec) {
                return { metadata: nuspecToMetadata(nuspec, { sourceUrl: source.source.url }), partial };
            }
        }
        if (source.endpoints.searchQueryService) {
            const fetched = await this.clients.search.searchById(source, packageId, true, signal);
            if (fetched.kind === 'found') {
                return { metadata: searchResultToMetadata({ ...fetched.result, sourceUrl: source.source.url }, version), partial };
            }
        }
        return { metadata: undefined, partial: false };
    }
}
