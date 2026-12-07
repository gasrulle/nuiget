/**
 * Catalog — the use cases both hosts call (ADR-009). Each read is one coordinator query over the
 * project model, so main panel and sidebar share one computation per resource and generation.
 *
 * Streams are `emit` callbacks, so that a host can forward chunks as protocol `stream` envelopes
 * while the coordinator caches the final value. A feed-dependent read resolves its sources, outbound policy and
 * credentials from one feed context per `nuget.config` chain (ADR-009 d.5): through `ProjectContextProvider.get` for a
 * project-scoped read, through the directory the host names for a read without a project. An incomplete feed answer is
 * delivered but never cached (`IncompleteResultError`, ADR-009 d.8), metadata a source gave while its registration could
 * not be read included (UX-P5.fix-45).
 */

import type { Logger, ProjectEvaluator, ProjectInspector, QueryContext, QueryCoordinator, QueryHandle, SourceProvider } from '../contracts';
import { StaleQueryError } from '../contracts';
import type {
    FailedSource,
    InstalledResult,
    InvalidationReason,
    InvalidationScope,
    NuGetSource,
    PackageMetadata,
    PackageMetadataLite,
    PackageSearchResult,
    PackageSourceMapping,
    PackageUpdate,
    Project,
    QuickSearchSourceResult,
    ResourceKey,
    TransitiveErrorKind,
    TransitiveResult,
} from '../../protocol/domain';
import { resourceKeys } from '../../protocol/domain';
import { filterAllowedSources, type ResolvedSource } from '../feeds';
import { withConfigFiles } from '../sources';
import { winningPattern } from '../sources/mapping';
import type { RequestChunk } from '../../protocol/messages';
import { redact } from '../logging';
import { getProjectDependencyMap, type AssetsReader, type ProjectContextProvider } from '../project';
import { batchedPromiseAll } from '../util/concurrency';
import { normalize, parseVersion, sortDescending } from '../versioning';
import type { FeedClients } from './feedClients';
import type { FeedContext, FeedContexts } from './feedContexts';

export interface CatalogDeps {
    coordinator: QueryCoordinator;
    inspector: ProjectInspector;
    /** Absent until the MSBuild evaluator exists (P6.2); `installed` then answers with the provisional result alone. */
    evaluator?: ProjectEvaluator;
    contexts: Pick<ProjectContextProvider, 'get' | 'sdkFor'>;
    sources: SourceProvider;
    assets: Pick<AssetsReader, 'getPackageDependencies' | 'getTransitivePackages'>;
    /** Project discovery for the whole workspace (host adapter over `workspace.findFiles`). */
    discoverProjects: () => Promise<Project[]>;
    /** The shared feed clients (transport, service index and health, credentials, caches). */
    feeds: FeedClients;
    /** One feed context per `nuget.config` chain: sources, mapping, policy and the policy-bound clients. */
    feedContexts: FeedContexts;
    logger?: Logger;
}

/** A read that is a resource of the query coordinator, with the generation it was computed for (ADR-002). */
export interface CatalogValue<T> {
    value: T;
    /** What the host puts on the ok response; a webview compares it with the generation an invalidation lists for the key. */
    generation: number;
}

export interface InstalledQueryResult {
    result: InstalledResult;
    /** The generation of the computation that `result` (and `upgrade`) belongs to. */
    generation: number;
    /**
     * Present whenever the caller received the provisional chunk, live or replayed to a joiner of the running computation
     * (ADR-009 d.3). Resolves with the computation's value: the authoritative result, or a provisional one when the context
     * could not be built, the evaluation failed or the generation was superseded; never rejects.
     */
    upgrade?: Promise<InstalledResult>;
}

export interface UpdatesQueryResult {
    projectPath: string;
    updates: PackageUpdate[];
    sourcesUnavailable: boolean;
    generation: number;
}

export interface SearchQueryOptions {
    query: string;
    sourceUrls?: string[];
    includePrerelease: boolean;
    take?: number;
    exactMatch?: boolean;
}

export interface SearchQueryResult {
    results: PackageSearchResult[];
    /** An unreachable source is not an empty result. */
    sourcesUnavailable?: boolean;
}

/** A row of a lite-metadata ask: the id in lower case and the version asked. */
const rowKey = (id: string, version: string): string => `${id.toLowerCase()}@${version}`;

/**
 * A feed-dependent computation that ends with an incomplete answer (`sourcesUnavailable`, offline or no metadata) throws
 * this carrier, so the coordinator stores nothing (it caches successes only); `queryWithRetry` is the one place that
 * catches it and answers its value with the handle's generation (ADR-009 d.8).
 */
export class IncompleteResultError<T> extends Error {
    readonly code = 'incomplete-result';

    constructor(readonly value: T) {
        super('incomplete feed answer');
        this.name = 'IncompleteResultError';
    }
}

const ALL_PROJECTS_CONCURRENCY = 4;
/** The ids a versions answer left waiting for vulnerability data, at most (UX-P5.fix-13). */
const MAX_WAITING_FOR_VULNERABILITIES = 256;
/** Results of a search that names no `take`: the contributed default of `nuiget.searchResultLimit`; the host always passes one (`handlers.ts:295`). */
const DEFAULT_SEARCH_TAKE = 20;
const STALE_ATTEMPTS = 3;

export class Catalog {
    /** The provisional chunk of each running `installed` computation, stamped with its generation (ADR-009 d.3, UX-P5.0a). */
    private readonly runningProvisional = new Map<ResourceKey, { generation: number; chunk: RequestChunk<'installed/get'> }>();

    /** Lower-cased ids whose `versions` answer had no `vulnerableVersions` while a source offers the data (UX-P5.fix-13). */
    private readonly waitingForVulnerabilities = new Set<string>();
    private flushPending = false;

    constructor(private readonly deps: CatalogDeps) {
        // A versions answer composed before the data set loaded is asked again once it has: the ids that waited are
        // invalidated one macrotask later, so the answers waiting on that load go out first (positive knowledge only).
        deps.feeds.vulnerabilities.onDidLoad(() => {
            if (this.waitingForVulnerabilities.size === 0 || this.flushPending) {
                return;
            }
            this.flushPending = true;
            setTimeout(() => {
                this.flushPending = false;
                const packageIds = [...this.waitingForVulnerabilities];
                this.waitingForVulnerabilities.clear();
                if (packageIds.length > 0) {
                    this.invalidate({ kind: 'metadata', packageIds }, 'source-changed');
                }
            }, 0);
        });
    }

    // ─── projects & sources ─────────────────────────────────────────────────

    projects(signal?: AbortSignal): Promise<CatalogValue<Project[]>> {
        return queryWithRetry(() => this.deps.coordinator.query<Project[]>(resourceKeys.projects(), () => this.deps.discoverProjects()), signal);
    }

    /** Sources effective for a directory. The caller names the directory; none is guessed here. */
    /**
     * The sources of a directory. With `configFiles` each source names the nearest config file that declares it, from
     * the directory's chain (`forDirectory`, which walks it only when no computation has registered it); the cached
     * value stays the plain listing, so a reader that does not ask (activation, reconcile) never walks the chain.
     */
    async sources(projectDir: string, signal?: AbortSignal, options: { configFiles?: boolean } = {}): Promise<CatalogValue<NuGetSource[]>> {
        const listed = await queryWithRetry(() => this.deps.coordinator.query<NuGetSource[]>(resourceKeys.sources(projectDir), () => this.deps.sources.listSources(projectDir)), signal);
        if (!options.configFiles) {
            return listed;
        }
        const context = await this.deps.feedContexts.forDirectory(projectDir).catch((error: unknown) => {
            this.deps.logger?.warn(redact(`Config chain of ${projectDir} could not be read, sources unattributed: ${describe(error)}`));
            return undefined;
        });
        // The compute's own listing, never `context.sources`: contexts are shared by every directory with the same chain.
        return { value: context ? withConfigFiles(listed.value, context.merged) : listed.value, generation: listed.generation };
    }

    // ─── single project ─────────────────────────────────────────────────────

    /**
     * Installed packages of a project. Resolves as soon as the provisional (static) result exists, which may be before the
     * walk of the config chain ends (ADR-009 d.3); `upgrade` then delivers the computation's value, the authoritative result
     * when the evaluation succeeds, which is also what the coordinator caches for later readers.
     */
    async installed(projectPath: string, emit?: (chunk: RequestChunk<'installed/get'>) => void, signal?: AbortSignal): Promise<InstalledQueryResult> {
        const key = resourceKeys.installed(projectPath);
        for (let attempt = 1; ; attempt++) {
            let provisionalArrived!: (result: InstalledResult) => void;
            const provisional = new Promise<InstalledResult>(resolve => { provisionalArrived = resolve; });
            const handle = this.deps.coordinator.query<InstalledResult, RequestChunk<'installed/get'>>(
                key,
                (ctx, emitChunk) => this.computeInstalled(projectPath, ctx, emitChunk),
                chunk => {
                    if (chunk.kind === 'provisional') {
                        provisionalArrived(chunk.result);
                    }
                    emit?.(chunk);
                },
            );
            // A joiner of the running computation gets the chunk it already streamed (ADR-009 d.2, d.3): a starter finds
            // nothing kept (the compute emits only after an await) and a cache hit finds it dropped (the compute's finally
            // runs before the coordinator settles).
            const kept = this.runningProvisional.get(key);
            if (kept !== undefined && kept.generation === handle.generation) {
                provisionalArrived(kept.chunk.result);
                emit?.(kept.chunk);
            }
            releaseWhenDone(handle, signal);
            try {
                const first = await Promise.race([
                    provisional.then(result => ({ result, final: false })),
                    handle.value.then(result => ({ result, final: true })),
                ]);
                // A cache hit sees no chunk: the value it gets is the final one. A caller that got the chunk, live or kept, gets `upgrade`.
                return first.final
                    ? { result: first.result, generation: handle.generation }
                    : { result: first.result, generation: handle.generation, upgrade: handle.value.catch(() => first.result) };
            } catch (error) {
                if (!(error instanceof StaleQueryError)) {
                    throw error;
                }
                handle.release();
                if (attempt >= STALE_ATTEMPTS) {
                    throw error;
                }
            }
        }
    }

    private async computeInstalled(projectPath: string, ctx: QueryContext, emit: (chunk: RequestChunk<'installed/get'>) => void): Promise<InstalledResult> {
        const key = resourceKeys.installed(projectPath);
        // One synchronous stretch: the SDK answer shares the walk's probe (the runner answers from its cache or its
        // in-flight entry), so the chunk's "supported" never disagrees with the context's `unsupported`.
        const inspection = this.deps.inspector.inspect(projectPath);
        const sdkAnswer = this.deps.contexts.sdkFor(projectPath);
        const walk = this.deps.contexts.get(projectPath);
        // The computation's own walk of the config chain is registered while it runs: a directory read meanwhile joins
        // it instead of walking a second time. The chain comes from the walk itself, never from the caught promise
        // below, so a failed walk registers nothing.
        void this.deps.feedContexts.register(projectPath, walk.then(result => result.context.configFiles)).catch((error: unknown) => {
            this.deps.logger?.debug(redact(`Feed context of ${projectPath} could not be registered: ${describe(error)}`));
        });
        // A source listing that fails must not hide the package list. The handler is attached here: the walk is awaited
        // only after the inspection and the SDK answer.
        const context = walk.catch((error: unknown) => {
            this.deps.logger?.warn(redact(`Execution context of ${projectPath} could not be built: ${describe(error)}`));
            return undefined;
        });
        let entry: { generation: number; chunk: RequestChunk<'installed/get'> } | undefined;
        const drop = (): void => {
            if (entry !== undefined && this.runningProvisional.get(key) === entry) {
                this.runningProvisional.delete(key);
            }
        };
        // An abandoned computation (its last reader released) keeps the generation: its chunk must not reach a new starter.
        ctx.signal.addEventListener('abort', drop, { once: true });
        const emitOnce = (result: InstalledResult): void => {
            if (entry !== undefined || ctx.signal.aborted) {
                return;
            }
            entry = { generation: ctx.generation, chunk: { kind: 'provisional', result } };
            this.runningProvisional.set(key, entry);
            emit(entry.chunk);
        };
        try {
            const evaluator = this.deps.evaluator;
            const [inspected, sdk] = await Promise.all([inspection, sdkAnswer]);
            // X32 (ADR-009 d.3): the chunk before the walk only for a project the inspection and a supported SDK clear.
            if (evaluator !== undefined && !inspected.unsupported && sdk?.supported === true) {
                emitOnce(inspected);
            }
            const built = await context;
            // What the inspector calls unsupported stays as it is; an SDK below 10 keeps the packages (D13).
            const provisional: InstalledResult = !inspected.unsupported && built?.unsupported ? { ...inspected, unsupported: built.unsupported } : inspected;
            if (evaluator === undefined || provisional.unsupported || built === undefined) {
                return provisional;
            }
            emitOnce(provisional);
            try {
                const evaluated = await evaluator.evaluate(built.context, ctx.signal);
                // The evaluated row is complete; the inspection contributes the restore's resolved version only.
                const byId = new Map(provisional.packages.map(pkg => [pkg.id.toLowerCase(), pkg]));
                return {
                    ...evaluated,
                    packages: evaluated.packages.map(pkg => {
                        const prior = byId.get(pkg.id.toLowerCase());
                        const resolvedVersion = pkg.resolvedVersion ?? prior?.resolvedVersion;
                        return resolvedVersion === undefined ? pkg : { ...pkg, resolvedVersion };
                    }),
                };
            } catch {
                return provisional;
            }
        } finally {
            drop();
        }
    }

    /**
     * Updates of a project's installed packages. Found rows stream bare through `emitFound`; the answer carries their
     * icon, verification and authors. An answer with `sourcesUnavailable` is delivered and not cached.
     */
    async updates(projectPath: string, includePrerelease: boolean, emitFound?: (update: PackageUpdate) => void, signal?: AbortSignal): Promise<UpdatesQueryResult> {
        const { value, generation } = await queryWithRetry(() => this.deps.coordinator.query<Omit<UpdatesQueryResult, 'generation'>, PackageUpdate>(
            resourceKeys.updates(projectPath, includePrerelease),
            (ctx, emit) => this.computeUpdates(projectPath, includePrerelease, emit, ctx.signal),
            emitFound,
        ), signal);
        return { ...value, generation };
    }

    private async computeUpdates(projectPath: string, includePrerelease: boolean, emit: (update: PackageUpdate) => void, signal: AbortSignal): Promise<Omit<UpdatesQueryResult, 'generation'>> {
        // `installed` first: its computation registers the chain, so the feed context below walks nothing.
        const { result, upgrade } = await this.installed(projectPath, undefined, signal);
        const final = upgrade ? await upgrade : result;
        // A project known to have no package has nothing to check: its answer is empty, never "could not be checked" (UX-P3.fix-23).
        if (final.fidelity === 'authoritative' && final.unsupported === undefined && final.packages.length === 0) {
            return { projectPath, updates: [], sourcesUnavailable: false };
        }
        const context = await this.deps.feedContexts.forProject(projectPath).catch((error: unknown) => {
            this.deps.logger?.warn(redact(`Feed context of ${projectPath} could not be built: ${describe(error)}`));
            return undefined;
        });
        if (context === undefined) {
            // A context that cannot be built says nothing about the updates: unknown, not empty.
            throw new IncompleteResultError({ projectPath, updates: [], sourcesUnavailable: true });
        }
        const { resolved, excluded } = await this.deps.feedContexts.resolve(context, undefined, signal);
        const checked = await context.clients.updates.check(resolved, final.packages, includePrerelease, emit, signal);
        const lite = await context.clients.searchEnricher.enrich(resolved, checked.updates.map(update => ({ id: update.id, version: update.latestVersion })), signal);
        const byId = new Map(lite.map(entry => [entry.id.toLowerCase(), entry]));
        const updates = checked.updates.map(update => {
            const entry = byId.get(update.id.toLowerCase());
            const enriched: PackageUpdate = { ...update };
            if (entry?.iconUrl !== undefined) {
                enriched.iconUrl = entry.iconUrl;
            }
            if (entry?.verified !== undefined) {
                enriched.verified = entry.verified;
            }
            if (entry?.authors !== undefined) {
                enriched.authors = entry.authors;
            }
            return enriched;
        });
        const value = { projectPath, updates, sourcesUnavailable: checked.sourcesUnavailable || excluded.length > 0 };
        if (value.sourcesUnavailable) {
            throw new IncompleteResultError(value);
        }
        return value;
    }

    transitive(projectPath: string, signal?: AbortSignal): Promise<CatalogValue<TransitiveResult>> {
        return queryWithRetry(() => this.deps.coordinator.query<TransitiveResult>(resourceKeys.transitive(projectPath), () => this.deps.assets.getTransitivePackages(projectPath)), signal);
    }

    /**
     * Lite metadata, with live vulnerabilities, for any list of package versions, under the chain of `directory`. Not a
     * resource. Under `ALL_PROJECTS` the host names the first workspace folder, so that folder's chain applies.
     */
    async transitiveMetadata(directory: string, packages: Array<{ id: string; version: string }>, signal?: AbortSignal): Promise<PackageMetadataLite[]> {
        const context = await this.deps.feedContexts.forDirectory(directory);
        const { resolved } = await this.deps.feedContexts.resolve(context, undefined, signal);
        return context.clients.enricher.enrich(resolved, packages, signal);
    }

    /** Package → dependency ids of a project, for the order of bulk edits (`PackageWorkflows`). */
    packageDependencies(projectPath: string): Promise<Map<string, string[]>> {
        return this.deps.assets.getPackageDependencies(projectPath);
    }

    /** Project → referenced projects among `projectPaths`, for the order of multi-project work. */
    projectDependencies(projectPaths: string[]): Promise<Map<string, string[]>> {
        return getProjectDependencyMap(projectPaths);
    }

    // ─── all projects (fan-outs over the per-project resources; their payload is the chunks) ───

    async allProjectsInstalled(
        emit: (chunk: RequestChunk<'allProjects/installed'>) => void,
        signal: AbortSignal,
    ): Promise<{ projectPaths: string[]; errored: Array<{ projectPath: string; error: string }> }> {
        // A fan-out is not a resource (ADR-009): it reports no generation of its own.
        const { value: projects } = await this.projects(signal);
        emit({ kind: 'start', projects });
        const errored: Array<{ projectPath: string; error: string }> = [];
        await batchedPromiseAll(projects, async project => {
            if (signal.aborted) {
                return;
            }
            const origin = { projectPath: project.path, projectName: project.name, workspaceFolder: project.workspaceFolder };
            try {
                const { result, upgrade } = await this.installed(project.path, undefined, signal);
                if (!signal.aborted) {
                    emit({ kind: 'project', chunk: { ...origin, result } });
                }
                if (upgrade === undefined) {
                    if (!signal.aborted) {
                        await this.emitInstalledMetadata(project.path, result, emit, signal);
                    }
                    return;
                }
                // X43 (UX-P4.9): the provisional rows' lite metadata starts with them and is never awaited before the
                // authoritative chunk (ADR-009 d.1); the rows the evaluation adds or re-versions follow in a second chunk.
                const first = signal.aborted ? Promise.resolve(undefined) : this.emitInstalledMetadata(project.path, result, emit, signal);
                let authoritative: InstalledResult | undefined;
                let delivered: ReadonlySet<string> | undefined;
                try {
                    authoritative = await upgrade;
                    // An evaluation that failed resolves with the provisional result again; nothing new to say then.
                    if (authoritative !== undefined && authoritative !== result && !signal.aborted) {
                        emit({ kind: 'project', chunk: { ...origin, result: authoritative } });
                    }
                } finally {
                    // Every chunk precedes the answer: the first enrichment is awaited whatever the evaluation did.
                    delivered = await first;
                }
                if (!signal.aborted) {
                    await this.emitInstalledMetadata(project.path, authoritative ?? result, emit, signal, delivered);
                }
            } catch (error) {
                const message = redact(describe(error));
                errored.push({ projectPath: project.path, error: message });
                if (!signal.aborted) {
                    emit({ kind: 'project', chunk: { ...origin, error: message } });
                }
            }
        }, ALL_PROJECTS_CONCURRENCY);
        return { projectPaths: projects.map(project => project.path), errored };
    }

    /**
     * Lite metadata of a project's rows as a `metadata` chunk, leaving out the rows of `skip` (`id@version`, the id in lower
     * case); answers the rows it delivered, or `undefined` when the enrichment failed, which is logged: the list is already
     * shown.
     */
    private async emitInstalledMetadata(projectPath: string, result: InstalledResult, emit: (chunk: RequestChunk<'allProjects/installed'>) => void, signal: AbortSignal, skip?: ReadonlySet<string>): Promise<ReadonlySet<string> | undefined> {
        const rows = result.packages.flatMap(pkg => {
            const version = pkg.resolvedVersion ?? pkg.version;
            return parseVersion(version) && !skip?.has(rowKey(pkg.id, version)) ? [{ id: pkg.id, version }] : [];
        });
        if (rows.length === 0) {
            return new Set();
        }
        try {
            const context = await this.deps.feedContexts.forProject(projectPath);
            const { resolved } = await this.deps.feedContexts.resolve(context, undefined, signal);
            const packages = await context.clients.enricher.enrich(resolved, rows, signal);
            if (!signal.aborted) {
                emit({ kind: 'metadata', projectPath, packages });
            }
            return new Set(rows.map(row => rowKey(row.id, row.version)));
        } catch (error) {
            this.deps.logger?.warn(redact(`Lite metadata of ${projectPath} could not be read: ${describe(error)}`));
            return undefined;
        }
    }

    async allProjectsUpdates(
        includePrerelease: boolean,
        emit: (chunk: RequestChunk<'allProjects/updates'>) => void,
        signal: AbortSignal,
    ): Promise<{ projectPaths: string[]; sourcesUnavailable?: boolean }> {
        // A fan-out is not a resource (ADR-009): it reports no generation of its own.
        const { value: projects } = await this.projects(signal);
        emit({ kind: 'start', projects });
        let sourcesUnavailable = false;
        await batchedPromiseAll(projects, async project => {
            if (signal.aborted) {
                return;
            }
            const origin = { projectPath: project.path, projectName: project.name, workspaceFolder: project.workspaceFolder };
            try {
                const result = await this.updates(project.path, includePrerelease, undefined, signal);
                sourcesUnavailable ||= result.sourcesUnavailable;
                if (signal.aborted) {
                    return;
                }
                emit({ kind: 'project', chunk: { ...origin, updates: result.updates } });
                const icons: Record<string, string> = {};
                for (const update of result.updates) {
                    if (update.iconUrl !== undefined) {
                        icons[update.id.toLowerCase()] = update.iconUrl;
                    }
                }
                if (Object.keys(icons).length > 0) {
                    emit({ kind: 'icons', icons });
                }
            } catch (error) {
                if (!signal.aborted) {
                    emit({ kind: 'project', chunk: { ...origin, updates: [], error: redact(describe(error)) } });
                }
            }
        }, ALL_PROJECTS_CONCURRENCY);
        return sourcesUnavailable ? { projectPaths: projects.map(project => project.path), sourcesUnavailable } : { projectPaths: projects.map(project => project.path) };
    }

    async allProjectsTransitive(
        emit: (chunk: RequestChunk<'allProjects/transitive'>) => void,
        signal: AbortSignal,
    ): Promise<{ projectPaths: string[]; errored: Array<{ projectPath: string; errorKind: TransitiveErrorKind }> }> {
        // A fan-out is not a resource (ADR-009): it reports no generation of its own.
        const { value: projects } = await this.projects(signal);
        emit({ kind: 'start', projects });
        const errored: Array<{ projectPath: string; errorKind: TransitiveErrorKind }> = [];
        await batchedPromiseAll(projects, async project => {
            if (signal.aborted) {
                return;
            }
            const { value: result } = await this.transitive(project.path, signal);
            if (result.errorKind) {
                errored.push({ projectPath: project.path, errorKind: result.errorKind });
            }
            if (!signal.aborted) {
                emit({
                    kind: 'project',
                    chunk: { projectPath: project.path, projectName: project.name, workspaceFolder: project.workspaceFolder, frameworks: result.frameworks, dataSourceAvailable: result.dataSourceAvailable, errorKind: result.errorKind },
                });
            }
        }, ALL_PROJECTS_CONCURRENCY);
        return { projectPaths: projects.map(project => project.path), errored };
    }

    // ─── search & package details (not coordinator resources: keyed by user input) ───

    /**
     * Search the directory's sources: API sources through their search service, the rest (local included) through the CLI. The
     * rows go out once as a `found` chunk before enrichment starts, then the lite metadata as one `metadata` chunk, then the
     * answer with the same rows (ADR-009 d.2, UX-P5.9a). A row whose search answer already carries `verified`, authors and a
     * description is enriched without a lookup (X23): the lookup would fill nothing it lacks.
     */
    async search(directory: string, options: SearchQueryOptions, emit: (chunk: RequestChunk<'search/query'>) => void, signal: AbortSignal): Promise<SearchQueryResult> {
        const context = await this.deps.feedContexts.forDirectory(directory);
        const { selected, resolved, excluded } = await this.deps.feedContexts.resolve(context, options.sourceUrls, signal);
        const apiSources = resolved.filter(source => source.endpoints.searchQueryService);
        const apiUrls = new Set(apiSources.map(source => source.source.url));
        const excludedUrls = new Set(excluded.map(source => source.url));
        const cliFallback = selected.filter(source => !apiUrls.has(source.url) && !excludedUrls.has(source.url));
        const outcome = await context.clients.search.search(apiSources, cliFallback, {
            query: options.query,
            includePrerelease: options.includePrerelease,
            take: options.take ?? DEFAULT_SEARCH_TAKE,
            exactMatch: options.exactMatch,
            signal,
        }, directory);
        if (outcome.results.length > 0 && !signal.aborted) {
            emit({ kind: 'found', results: outcome.results });
        }
        const described = (result: PackageSearchResult): boolean => result.sourceUrl !== undefined && result.verified !== undefined && result.authors.length > 0 && result.description.length > 0;
        const lite = await context.clients.searchEnricher.enrich(resolved, outcome.results.map(result => (described(result) ? { id: result.id, version: result.version, lookup: false as const } : { id: result.id, version: result.version })), signal);
        if (lite.length > 0) {
            emit({ kind: 'metadata', packages: lite });
        }
        const sourcesUnavailable = outcome.sourcesUnavailable || excluded.length > 0;
        return sourcesUnavailable ? { results: outcome.results, sourcesUnavailable } : { results: outcome.results };
    }

    async quickSearch(directory: string, sourceUrls: string[], query: string, includePrerelease: boolean, perSource: number, signal: AbortSignal): Promise<QuickSearchSourceResult[]> {
        const context = await this.deps.feedContexts.forDirectory(directory);
        const { resolved } = await this.deps.feedContexts.resolve(context, sourceUrls, signal);
        return resolved.length === 0 ? [] : context.clients.search.quickSearch(resolved, query, includePrerelease, perSource, signal);
    }

    /**
     * Every version of a package (unlisted included) on the allowed sources of the directory, or on the one named. One
     * resource per source (`resourceKeys.versions(id, source.url, …)`); the `'all'` key is never written (N70). The answer
     * names the versions an advisory covers (`vulnerableVersions`) from the vulnerability data, already loaded, of the sources
     * that resolved: the data set is downloaded whole and no id is sent for it, so the mapping does not narrow it, as for the
     * details and the lite metadata (UX-P5.10a). Composed after the merge and outside the per-source resources; absent while
     * that data is unknown, never waited for (UX-P5.2a, ADR-009 d.1, D38).
     */
    async versions(directory: string, packageId: string, sourceUrl: string | undefined, includePrerelease: boolean, signal: AbortSignal): Promise<{ versions: string[]; sourcesUnavailable: boolean; vulnerableVersions?: string[] }> {
        const { context, resolved, allowed, excluded } = await this.allowedSources(directory, packageId, sourceUrl, signal);
        const answers = await Promise.all(allowed.map(source => queryWithRetry(() => this.deps.coordinator.query<{ versions: string[]; sourcesUnavailable: boolean }>(
            resourceKeys.versions(packageId, source.source.url, includePrerelease),
            async ctx => {
                const outcome = await context.clients.resolver.versions([source], packageId, { includePrerelease, listedOnly: false, signal: ctx.signal });
                if (outcome.sourcesUnavailable) {
                    throw new IncompleteResultError(outcome);
                }
                return outcome;
            },
        ), signal)));
        const seen = new Set<string>();
        const versions: string[] = [];
        for (const version of answers.flatMap(answer => answer.value.versions)) {
            const key = (normalize(version) ?? version).toLowerCase();
            if (!seen.has(key)) {
                seen.add(key);
                versions.push(version);
            }
        }
        const sorted = sortDescending(versions);
        const answer: { versions: string[]; sourcesUnavailable: boolean; vulnerableVersions?: string[] } = { versions: sorted, sourcesUnavailable: answers.some(answer => answer.value.sourcesUnavailable) || excluded.length > 0 };
        const vulnerableVersions = this.deps.feeds.vulnerabilities.vulnerableAmong(resolved, packageId, sorted);
        if (vulnerableVersions !== undefined) {
            answer.vulnerableVersions = vulnerableVersions;
        } else if (resolved.some(source => source.endpoints.vulnerabilityInfoUrl)) {
            this.rememberWaiting(packageId);
        }
        return answer;
    }

    /**
     * Details of one package version: the first allowed source in order whose answer is not offline, each source one
     * resource (`resourceKeys.metadata(id, version, source.url)`); when none answered, the offline copy, outside the
     * coordinator. A source's partial answer (its nuspec or search service after its registration failed) is delivered
     * and not cached, and ends the search like any other answer (ADR-009 d.8, UX-P5.fix-45). Vulnerabilities are present
     * when known and absent when unknown.
     */
    async metadata(directory: string, packageId: string, version: string, sourceUrl: string | undefined, signal: AbortSignal): Promise<PackageMetadata | undefined> {
        const { context, resolved, allowed } = await this.allowedSources(directory, packageId, sourceUrl, signal);
        let found: PackageMetadata | undefined;
        for (const source of allowed) {
            const { value } = await queryWithRetry(() => this.deps.coordinator.query<PackageMetadata | undefined>(
                resourceKeys.metadata(packageId, version, source.source.url),
                async ctx => {
                    const outcome = await context.clients.resolver.metadata([source], packageId, version, ctx.signal);
                    // Only a complete answer this source gave may be cached: the coordinator has no lifetime for an offline copy.
                    if (outcome.metadata === undefined || outcome.metadata.offline === true) {
                        throw new IncompleteResultError<PackageMetadata | undefined>(undefined);
                    }
                    // A nuspec or search answer after a failed registration read is delivered, never cached (ADR-009 d.8, UX-P5.fix-45).
                    if (outcome.partial) {
                        throw new IncompleteResultError<PackageMetadata | undefined>(outcome.metadata);
                    }
                    return outcome.metadata;
                },
            ), signal);
            if (value !== undefined) {
                found = value;
                break;
            }
        }
        found ??= (await context.clients.resolver.metadata([], packageId, version)).metadata;
        if (found === undefined) {
            return undefined;
        }
        const known = await this.deps.feeds.vulnerabilities.forPackage(resolved, packageId, version, signal);
        return known.sourcesUnavailable ? found : { ...found, vulnerabilities: known.vulnerabilities };
    }

    async readme(directory: string, packageId: string, version: string, sourceUrl: string | undefined, signal: AbortSignal): Promise<string | undefined> {
        const context = await this.deps.feedContexts.forDirectory(directory);
        const { resolved } = await this.deps.feedContexts.resolve(context, sourceUrl ? [sourceUrl] : undefined, signal);
        return context.clients.resolver.readme(resolved, packageId, version, signal);
    }

    /** A README image as a `data:` URI, or `null` when it is refused, unreachable or not an image (ADR-006). */
    readmeImage(url: string, sourceUrl: string | undefined, signal?: AbortSignal): Promise<string | null> {
        return this.deps.feeds.readmeImages.fetch(url, sourceUrl, signal);
    }

    /** Warm the credentials and service indexes of the directory's sources; resolves once the chain is registered. */
    async prewarm(directory: string, sourceUrl?: string): Promise<void> {
        const context = await this.deps.feedContexts.forDirectory(directory);
        const urls = context.sources
            .filter(source => source.enabled && !source.isLocal && (sourceUrl === undefined || source.url === sourceUrl))
            .map(source => source.url);
        this.deps.feeds.credentials.prewarm(urls);
        for (const url of urls) {
            void this.deps.feeds.serviceIndex.endpoints(url).catch(() => undefined);
        }
    }

    /** Sources currently considered unreachable. */
    sourceHealth(): FailedSource[] {
        return this.deps.feeds.serviceIndex.health.failed();
    }

    /**
     * Which sources a package id may come from under the directory's package source mapping (`package/sourceMapping`,
     * UX-P5.10a, ADR-009 d.5): the policy every feed read is filtered by, over the context's sources, from configuration
     * alone. No source is resolved or contacted and no query opens; a context that cannot be built rejects.
     */
    async sourceMapping(directory: string, packageId: string): Promise<PackageSourceMapping> {
        const context = await this.deps.feedContexts.forDirectory(directory);
        const sources = context.policy.allowedSourcesFor(packageId, context.sources).map(source => ({ name: source.name, url: source.url }));
        const mapping = context.merged.mapping;
        if (mapping === undefined) {
            return { mapped: false, sources };
        }
        const pattern = winningPattern(mapping, packageId)?.pattern;
        return pattern === undefined ? { mapped: true, sources } : { mapped: true, pattern, sources };
    }

    private async allowedSources(directory: string, packageId: string, sourceUrl: string | undefined, signal: AbortSignal): Promise<{ context: FeedContext; resolved: ResolvedSource[]; allowed: ResolvedSource[]; excluded: NuGetSource[] }> {
        const context = await this.deps.feedContexts.forDirectory(directory);
        const { resolved, excluded } = await this.deps.feedContexts.resolve(context, sourceUrl ? [sourceUrl] : undefined, signal);
        return { context, resolved, allowed: filterAllowedSources(context.policy, packageId, resolved), excluded };
    }

    // ─── invalidation ───────────────────────────────────────────────────────

    /** Remember an id whose versions answer waits for vulnerability data; the oldest leaves past 256. */
    private rememberWaiting(packageId: string): void {
        const id = packageId.toLowerCase();
        this.waitingForVulnerabilities.delete(id);
        this.waitingForVulnerabilities.add(id);
        if (this.waitingForVulnerabilities.size > MAX_WAITING_FOR_VULNERABILITIES) {
            const oldest = this.waitingForVulnerabilities.values().next().value;
            if (oldest !== undefined) {
                this.waitingForVulnerabilities.delete(oldest);
            }
        }
    }

    /** The single entry for invalidation (ADR-009). */
    invalidate(scope: InvalidationScope, reason: InvalidationReason): void {
        if (scope.kind === 'sources' || scope.kind === 'workspace') {
            this.waitingForVulnerabilities.clear();
            this.deps.sources.invalidate();
            this.deps.feedContexts.clear();
            this.deps.feeds.reset();
        }
        this.deps.coordinator.invalidate(scope, reason);
    }
}

/**
 * Ask a query and, when its generation is superseded while it runs, release the handle and ask
 * again: at most three times, the third `StaleQueryError` is thrown. The generation reported is the one
 * of the attempt that resolved.
 */
async function queryWithRetry<T>(open: () => QueryHandle<T>, signal?: AbortSignal): Promise<CatalogValue<T>> {
    for (let attempt = 1; ; attempt++) {
        const handle = open();
        releaseWhenDone(handle, signal);
        try {
            return { value: await handle.value, generation: handle.generation };
        } catch (error) {
            if (error instanceof IncompleteResultError) {
                return { value: error.value as T, generation: handle.generation };
            }
            if (!(error instanceof StaleQueryError)) {
                throw error;
            }
            handle.release();
            if (attempt >= STALE_ATTEMPTS) {
                throw error;
            }
        }
    }
}

/** With a signal the handle lives until the caller aborts; without one, until the value settles. */
function releaseWhenDone<T>(handle: QueryHandle<T>, signal: AbortSignal | undefined): void {
    const release = (): void => handle.release();
    if (signal === undefined) {
        handle.value.then(release, release);
    } else {
        signal.addEventListener('abort', release, { once: true });
    }
}

function describe(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
