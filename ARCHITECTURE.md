# Architecture

This document describes the technical architecture of the nUIget VS Code extension.

## 2.0 Architecture

nUIget 2.0 is a re-architecture on audited contracts: a platform-agnostic core (`src/core`: the CLI runner, the
project model with its static inspection, MSBuild evaluation and edit gate, package sources and credentials, the
feed clients over one HTTP transport, the query coordinator and the Catalog of reads, the operation queue and
workflows), a typed protocol between host and webviews (`src/protocol`), a host layer that adapts VS Code to the
core (`src/host`), a composition root (`src/extension.ts`), and one shared webview code base for the main
panel and the sidebar (`src/webview/{shared,main,sidebar}`). It was built next to 1.x under a build flag,
replaced it in one step at the flip (plan item P8.1), and the 1.x sources were deleted at P8.2. The sections below
describe the tree, and the module map names the item that brought each part.

### Decisions and plans

| Document | Subject |
| --- | --- |
| [Execution plan](docs/plans/2026-10-11-nuiget-2.0-execution-plan.md) | Decisions D1–D13, work items, gates |
| [Item tracker](docs/plans/STATUS.md) | State of every work item |
| [ADR-000](docs/adr/000-release-and-compatibility-policy.md) | Release and compatibility policy: clean break, .NET SDK 10 floor, VS Code 1.90 / Node 20.9 baseline (amended 2026-10-23; 2026-12-05: the regular 2.0.0 release through Trusted Publishing) |
| [ADR-001](docs/adr/001-session-store.md) | Host-owned session state (`SessionStore`) |
| [ADR-002](docs/adr/002-query-coordinator.md) | Resource queries, generations and invalidation (`QueryCoordinator`) |
| [ADR-003](docs/adr/003-operation-queue-and-dotnet-runner.md) | Operation queue outcomes and shell-free CLI execution |
| [ADR-004](docs/adr/004-project-model.md) | Three-tier project model and Central Package Management; [SDK probes](docs/adr/004-sdk-probes.md) |
| [ADR-005](docs/adr/005-execution-context-and-outbound-policy.md) | Project execution context and outbound request policy |
| [ADR-006](docs/adr/006-icons-and-csp.md) | Host-side icon resolution and webview CSP |
| [ADR-007](docs/adr/007-protocol.md) | Typed envelope protocol for webview ↔ host |
| [ADR-008](docs/adr/008-webview-architecture.md) | Webview architecture: shared slices, primitives, two entry points |
| [UX interaction model](docs/ux/interaction-model.md) | Keyboard, focus and state behaviour of the 2.0 UI |

### Protocol and contracts

`src/protocol/**` is the single contract between the host and both webviews (ADR-007). Nothing else crosses
`postMessage`.

| File | Content |
| --- | --- |
| `domain.ts` | Data types both sides share: projects, packages, sources, session, resource keys, operation outcomes |
| `messages.ts` | `RequestMap` (47 requests, each with `payload`, `result` and an optional stream `chunk`) and `EventMap` (11 events) |
| `envelope.ts` | The shapes on the wire (`request`, `cancel`, `stream`, `response`, `event`), their factories and `ProtocolRequestError` |
| `guards.ts` | Runtime validation in both directions: `parseInbound` for the host, `parseOutbound` for a webview |

A webview sends a request with an `id`. The host answers that `id` with exactly one response, which is either
a result or an error, and may send stream chunks before it. A result that was read from a cached resource
carries the `generation` of that resource on the response envelope, so a webview can discard a result that an
invalidation has overtaken (ADR-002, ADR-008). Events go from the host to the webviews without an `id`. The
two parse functions return `undefined` for anything that is not a valid envelope, so neither side switches on
an unchecked `type`.

The type names exist only at compile time, so `guards.ts` lists them again for the runtime check. Each list is
a record checked with `satisfies Record<RequestType, true>` (or `EventType`): the compiler rejects a list that
lacks a type of the map or names one the map does not have.

`src/core/contracts.ts` holds the interfaces the core modules implement or consume, grouped by decision record:
platform adapters (`KeyValueStore`, `Logger`, `Event`), `SessionStore` (ADR-001), `QueryCoordinator` (ADR-002),
`OperationQueue` and `DotnetRunner` (ADR-003), the project model with `ProjectMutator` (ADR-004), and
`Transport`, credentials, sources and the outbound policy (ADR-005). It imports types from
`src/protocol/domain.ts` only.
`KeyValueStore.update` returns `PromiseLike` instead of `Thenable`, a global that only the VS Code declarations
provide, so the file does not depend on them.

The reference [`docs/protocol.md`](docs/protocol.md) is generated from `messages.ts` by
`npm run docs:protocol` (`scripts/gen-protocol-docs.mjs`, which reads the two maps through the TypeScript
compiler API). `npm run docs:protocol:check` regenerates it in memory and fails when the committed file
differs; the Lint job of CI runs it.

These files are frozen (plan decision D6): they change only in a plan item that names them.

### Module map


| Path | Role | Since |
| --- | --- | --- |
| `src/protocol/**` | Message and domain types shared by host and webviews | P1.1a, P1.1b |
| `src/core/contracts.ts` | Interfaces of the core modules | P1.1a, P1.1b |
| `src/core/util/**` | Leaf helpers of the core: `Emitter` and `toDisposable` (`events.ts`), `batchedPromiseAll` and `raceFirst` (`concurrency.ts`), `fileExists`, `readTextIfExists` and `findUp` (`fs.ts`), `normalizeProjectPath`, `isPathInside` and `fromMsBuildPath` (`paths.ts`), `topologicalSortByDependency` (`topo.ts`) | P1.2 |
| `src/core/versioning/**` | NuGet versions and version specifications as separate types: `parseVersion`, `compare`, `normalize`, `selectLatest` (`NuGetVersion.ts`); `parseVersionSpec`, `satisfies`, `resolveFloating`, `isUpdateCandidate`, `effectiveInstalledVersion`, `toDomainSpec` (`VersionRange.ts`). Parsing never coerces: text that is not a version is `undefined`, never `0.0.0`. An exact pin such as `[1.0.0]` is not an update candidate. `CONFORMANCE.md` is the conformance table against NuGet's package-versioning rules (normalization, precedence, what is not a version); `conformance.test.ts` runs every row of it and checks the laws (idempotent `normalize`, a total order, equality as normalized text ignoring case, metadata ignored, sorted output) on versions from a seeded generator | P1.3, P6.5 |
| `src/core/cache/**` | Cache for data fetched from feeds. `CachePolicy.ts` is the one table of lifetimes, key builders (`cacheKeys`) and clear scopes; `invalidationToCacheScopes` maps an invalidation of query resources (ADR-002) to the scopes and packages to drop. `TieredCache` puts an LRU memory tier in front of an optional persistent store, which is limited to 500 entries and 8 MiB of serialized entries; over the limit it evicts expired entries, then the soonest to expire, then the oldest permanent ones, and an entry larger than the whole budget stays in memory only. `clearPackages` drops the version lists and metadata of named packages; icons and READMEs are keyed by exact version and are never dropped by an invalidation `orphanedStoreKeys(store)` lists the keys under the cache's prefix that its index does not name, so the host can remove what 1.x's `WorkspaceCache` left under the same prefix (P7.1). | P1.4 |
| `src/core/logging/**` | Credential redaction for everything that reaches a log. `redact(text)` removes URL userinfo (a password pair or a lone token), secret query parameters, `Authorization`, `Proxy-Authorization`, `Cookie` and API key headers, `--password` and `--api-key` values (quoted values whole), `nuget.config` credentials, JSON Web Tokens and GitHub and nuget.org tokens. `redactArgv(argv)` replaces the value after a secret option by position, so a secret with spaces cannot leak. Both prefer redacting too much. They are functions, not a logger: a module that logs calls them itself | P1.5 |
| `src/core/cli/**` | The only module that starts processes (ADR-003). `DefaultDotnetRunner` spawns `dotnet` with an argv array and no shell, with a fixed environment that a caller cannot override (`DOTNET_CLI_UI_LANGUAGE=en`, `DOTNET_NOLOGO`, `NO_COLOR`, `TERM=dumb` and others), output caps, a timeout that escalates from SIGTERM to SIGKILL, and cancellation; success is exit code 0. `sdkVersion(cwd)` probes the SDK a directory resolves and caches a definitive answer (a version, or a non-zero exit) but never a transient one (not started, timed out, cancelled, unreadable output). `sdk.ts` maps a version to `SdkInfo`: `supported` from major 10 on, and the Central Package Management capability as `verified` only for a major that has a tracked probe fixture. The fixtures (`__fixtures__/sdk-probes/<sdk>.json`) are written by `scripts/probe-sdk.mjs`, which runs the `package add`/`remove`/`restore` rows on the CPM input in `__fixtures__/sdk-probes/cpm` (each in a fresh copy, diffs against the pristine files), the properties run and one `-getItem:PackageReference;PackageVersion` run per target framework on that input and on `src/core/project/__fixtures__/multitfm`, and derives the verdict from the rows; the CI jobs `SDK probe (10.0.x)` and `SDK probe (11.0.x)` re-run it on the newest SDK 10 and the newest SDK 11 with `--check` and fail when exit codes, diffs, evaluations or verdict differ from that major's tracked fixture (`10.0.401.json`, `11.0.100.json`), then run the gated real-SDK tests of this module, `src/core/project` and the CPM workflow on that SDK. `commands.ts` builds argv for the noun-first `dotnet package add/remove`, `restore`, `package search`, `msbuild -getItem/-getProperty` and `nuget … source`; `addPackageArgs` refuses `--no-restore` for a Central Package Management project. `validate.ts` rejects what the CLI would misread; `powershell.ts` runs a script through `-EncodedCommand` on Windows | P1.6 |
| `src/core/http/ssrf.ts` | Pure helpers for following redirects safely (ADR-005); no I/O. `classifyAddress` puts an IP literal into `public`, `private`, `loopback`, `link-local`, `unspecified`, `multicast` or `reserved`, and looks at the IPv4 address inside IPv4-mapped, NAT64 and 6to4 IPv6 addresses. `isSafeRedirectTarget` refuses a downgrade from HTTPS, every scheme but http and https, `localhost` names and every IP literal that is not public, except when the target is the host already being talked to (a private feed may redirect to itself). `resolveRedirect` turns a status and a `Location` into the next request: 301, 302, 303, 307 and 308 are followed, a 303 is re-issued as GET, and the `Authorization` value goes to the same origin only. `redactUrl` removes credentials from a URL for logs. `index.ts` exports these and nothing else | P1.9 |
| `src/core/http/Transport.ts` | `NodeTransport`, the only module of the 2.0 core that opens sockets (ADR-005, `docs/adr/005-proxy-matrix.md`): HTTP/1.1 through `http`/`https` request functions with no agent of its own, so that the extension host's proxy patch applies; HTTP/2 for allow-listed origins while the injected proxy predicate is false, with a connection-level failure downgrading the origin for the instance's life and `reset()` to start over; five redirects re-validated with `ssrf.ts` and by resolved address under the request's deadline; size cap, gzip/deflate, and redirect, error and HEAD bodies never read | P4.2 |
| `src/core/feeds/**` | The NuGet V3 feed clients (ADR-005): `serviceIndex.ts` (endpoints per source, 10 min success cache, one shared discovery per source that a cancelling caller does not cut short, failures into `SourceHealth` for 120 s), `health.ts` (the tracker and the re-probing monitor), `flatContainer.ts` (version index, nuspec, size, download, and an icon result of `found`, `missing` or `failed`), `relevance.ts` (search ranking across feeds), `wire.ts` (wire shapes and helpers), `icons.ts` (`DefaultIconResolver`: one shared resolution per package version that runs until its last caller gives up, a miss cached for 24 h only when a feed answered, never after a failure; a source skipped after five consecutive 404/410 answers for 10 minutes (`ICON_SOURCE_SUPPRESS_MS`) or until a `sources` or `workspace` invalidation, and never once it delivered an icon, a cached one included, where failures and answers that are no usable icon never count and any other answer clears the count; `TieredCacheIconCache` puts icons into the persistent tier's byte budget; `toImageDataUri` checks size and image type), `readme.ts` (README through the feed's template or the package archive, entries bounded by their declared size), `readmeImage.ts` (`ReadmeImageFetcher`: README images as `data:` URIs, https and public hosts only on the first hop, the source credential only to the source's own origin, found images in a 64-entry LRU), `nuspec.ts` (`parseNuspec`: a DOCTYPE is refused, empty dependency groups kept, the license only from an expression; `nuspecToMetadata`), `offline.ts` (`OfflineMetadataReader`: metadata from the global-packages folder, whose resolver the composition root injects, marked `offline` and never cached), `search.ts` (`DefaultSearchClient`: the V3 search service of each source and `dotnet package search --format json` for the rest, merged by id with the first-listed source winning, ranked by relevance only when two or more origins answered, `sourcesUnavailable` when a source did not answer; a free-text query goes to every source handed in, a query that names a package id only where the outbound policy allows it; quick search through the autocomplete service where a source has one; no default source and no remote `iconUrl`), `registration.ts` (`DefaultRegistrationClient`: listed-only versions from the search service or the registration index without unlisted entries, every version from the flat-container index, metadata from the registration leaf or index; `[]` for an unknown package, `undefined` for a source that could not answer; the policy asked first; one version's deprecation from its leaf and catalog entry only, `found`, `missing` or `failed`, UX-P5.2a), `vulnerability.ts` (`DefaultVulnerabilityClient`: each source's `VulnerabilityInfo` data downloaded once, compressed and under a 64 MiB cap, shared by concurrent callers and kept for the policy's TTL only when the index and every page loaded; `sourcesUnavailable` otherwise, and when no source handed in offers the resource, UX-P5.1a; `vulnerableAmong` answers the covered versions from loaded data only, never downloading, UX-P5.2a), `updates.ts` (`DefaultUpdateChecker`: candidates by `isUpdateCandidate`, compared against the effective installed version, every allowed source awaited and the newest version across them taken, bare rows, `sourcesUnavailable` when an allowed source could not answer), `enricher.ts` (`DefaultMetadataEnricher`: verification, authors and description from the first allowed source that knows the id, none asked for a package marked `lookup: false` (UX-P5.9a), the icon as a data URI, vulnerabilities from every source's data and absent when unknown), `metadataResolver.ts` (`DefaultMetadataResolver`: registration, nuspec, then search per allowed source, the package size from the same source's flat container when its HEAD answers, offline from the global-packages folder when none answered; versions as a union with `sourcesUnavailable`; no cache, so no metadata bleeds between sources) | P4.3–P4.8 |
| `src/core/ops/PackageWorkflows.ts` | Orchestration of install, update, remove and restore over the CLI runner (ADR-003); no VS Code API and no messaging. Every reference edit first passes one admission gate: `contextFor(projectPath)` (the host's chain-less execution context, memoized per project for one operation) and `mutator.canMutate(context, request)` (D7, D13). A context that cannot be built, a mutator that throws and a refusal end the edit with that message; nothing is spawned for a refused request. The command is built from the decision's `isCpm` alone (N51): a non-CPM add runs with `--no-restore`, a Central Package Management add without it (its implicit restore runs whatever the restore toggle says). For an admitted CPM `install` or `update` the workflow takes `previewCpmImpact` before the edit (a failing preview refuses it); the other projects that share the central entry are `affectedProjects` of the outcome and are restored once after the edited project (bulk: after all edited projects, each once), under the same toggle and abort rules; a single edit reports the restores as one step, the edited project's failure first and each failure prefixed with its project's file name. Restores are never gated. The edit (`dotnet package add` or `dotnet package remove`) and the restore are separate steps with separate results: a failed restore after a successful edit is `partial`, and an abort between the two yields `cancelled` with the edit reported as done and the restore as skipped when a restore was wanted; with the restore switched off the operation is `completed`, because nothing remained to cancel. Bulk workflows order projects and packages by dependency, continue past a refused or failed request, restore each changed project once after all edits, and end `cancelled`, `completed`, `failed` or `partial`. Every progress report names the kind, the projects and the packages. Command lines, output and error texts are redacted before they reach `onCommand`, an outcome or the log | P1.10, P6.3b |
| `src/core/ops/OperationQueue.ts` | `DefaultOperationQueue` (ADR-003). One top-level workflow runs at a time, in submission order; five may wait behind it. `submit(label, run, rejected)` decides admission synchronously and returns a ticket with an `opId`, `admitted`, `cancel()` and a `completion` that resolves exactly once and never rejects: with the workflow's outcome, with `rejected(reason, opId)` when the queue is full or disposed, with `failed` when `run` threw, or with `cancelled` when the ticket was cancelled before the workflow started. The queue builds the last two from the caller's `rejected` outcome and replaces `status` and `message`. A workflow submitted to an idle queue starts on a microtask, so a progress listener attached right after `submit` sees the first report; `onProgress` carries every report with its `opId`, and none after the outcome. The ticket is settled and the slot freed in the same turn, so whoever awaits `completion` sees the queue without that workflow. `cancel()` on the running workflow only aborts its signal. `index.ts` exports the queue and the workflows | P2.1 |
| `src/core/project/{xml,discovery,assets,central,references}.ts` | The file-reading part of the project model (ADR-004 tier 1), without the inspector. `xml.ts` parses MSBuild XML after validating it (`XmlParseError` with file and line), reads attributes whatever their case, and takes the last definition of a property. `discovery.ts` finds project files with one search, attributes each to its deepest workspace folder, and classifies a project from its text as `sdk-style`, `legacy`, `packages-config` or `unknown`. `assets.ts` reads `obj/project.assets.json` and `packages.lock.json` through `AssetsReader` (parsed once while the file is unchanged, for 30 s, five documents at most): resolved versions for the project and per target framework, package dependencies, and transitive packages with their top-level roots, found by a search that is safe on cyclic graphs; a missing or unreadable file is reported as a category, never as an error text. `central.ts` finds the nearest `Directory.Packages.props` below a stop directory and reads its `PackageVersion` entries; conditions are not evaluated, an entry that depends on one is marked `conditioned`. `references.ts` lists the projects a project references (`ProjectReference`, with backslash paths converted on every platform) and builds the map project → referenced projects, with normalized paths, that orders multi-project operations. Fixtures, including a tracked `obj/`, are under `__fixtures__/` | P2.2, P2.3 |
| `src/core/project/inspector.ts` | `StaticProjectInspector` (ADR-004 tier 1): what a project references, read without MSBuild from the project file, the nearest `Directory.Build.props` and the nearest `Directory.Packages.props`. Every row says where its version comes from: `project`, `props`, `central`, `central-override`, or `unresolved` with an empty version when deciding would need evaluation (a `$(Property)`, a condition other than `'$(TargetFramework)' == 'x'`, a conditioned or missing central entry, a guarded `Update` that covers a reference only partly). A plain framework condition limits a row to that framework; rows that differ only in framework are merged, and a row that covers every declared framework has no limit. `resolvedVersion` comes from the restore output for the row's framework. The answer is always `provisional` and `inspect` never rejects: a `packages.config` project, a project that is not SDK-style, a missing file, and a project or props file that cannot be read or parsed are reported as `unsupported` with a reason, the last one so that a broken `Directory.Packages.props` cannot make a CPM project look like an ordinary one. `index.ts` exports the six modules by name | P2.4 |
| `src/core/project/{context,revision}.ts` | `ProjectContextProvider` builds the `ProjectExecutionContext` of a project (ADR-005): the SDK that applies in its directory, the `nuget.config` chain as `dotnet nuget config paths` reports it (nearest first), the URLs of the sources enabled for that directory, and a revision. A project whose SDK is below 10 comes back with `unsupported: 'sdk-too-old'` and a complete context, because it stays readable (D13). The revision is a short hash over path, modification time and size of the project, the nearest `Directory.Build.props`, `Directory.Build.targets` and `Directory.Packages.props`, the nearest `global.json` and the config files; it changes when one of them changes, appears or disappears, and it keys the evaluator cache (ADR-004). `get(projectPath, workspaceFolder, { configChain: false })` builds the context of a mutation decision: no `dotnet nuget config paths`, `configFiles` empty, a revision over the project's own files; such a context never reaches `FeedContexts.register` or the evaluator. `sdkFor(projectPath)` answers the SDK of the project's directory, or `undefined` when the probe fails, and never rejects; `get` calls it, and the Catalog calls it in the same synchronous stretch as `get`, so both share one probe (UX-P5.0a) | P2.5 |
| `src/core/project/{evaluator,rows}.ts` | `MsBuildProjectEvaluator` (ADR-004 tier 2): one combined run of the four properties (`TargetFramework`, `TargetFrameworks`, `ManagePackageVersionsCentrally`, `CentralPackageVersionOverrideEnabled`, always the four: `-getProperty` with one name prints a bare value) and the `PackageReference` and `PackageVersion` items with no global property; when `TargetFrameworks` is empty its items are the result (a single-framework project costs one run, P7.2c), and when it is set they are the outer build's, lacking the conditional and SDK-implicit references, so one `-getItem:PackageReference,PackageVersion -p:TargetFramework=<tfm>` run per target framework follows; all through `DotnetRunner.run` with `msbuildGetArgs` in the project directory; the JSON is read from the first line that starts with `{`. Each item becomes a row in the inspector's order of decisions: a property in a version is `unresolved`; under CPM `VersionOverride` is `central-override` while overrides are enabled (`""` counts as enabled), else `unresolved`; a `Version` is `project`, or `props` with `definedIn` when `DefiningProjectFullPath` is not the project (an SDK-injected reference is `props`, `isImplicit`, with the SDK's file); otherwise the `PackageVersion` item of the same id is `central`, else `unresolved`. Rows are merged across frameworks by id, version, declaration and implicitness, and `targetFrameworks` is set only where a row is missing from some framework; `centralPropsPath` comes from the `PackageVersion` items, else the nearest `Directory.Packages.props`. Successes are cached per project (normalized path) and revision, one shared promise per revision; the runs are bound to no caller's signal, because the coordinator aborts a stale computation and the next computation of the same revision joins the promise in flight instead of restarting the runs (each run is bounded by its timeout; a caller already cancelled starts nothing, N79); a failure (non-zero exit, timeout, cancellation, no JSON: `EvaluationError`, logged redacted) is never cached. No `resolvedVersion`: the Catalog keeps the inspection's. `rows.ts` holds `resolvedRow` and `unresolvedRow`, used by both tiers. The tests replay the `evaluations` of the SDK probe fixture (P6.1); a gated test evaluates the multi-target fixture with the real SDK `cachedFidelity(projectPath)` is declared in `src/core/contracts.ts:323` and implemented, but nothing consumes it; P8.2 may delete it behind the sentinel. | P6.2a |
| `src/core/project/mutator.ts` | `DefaultProjectMutator` (ADR-004 tier 3; deps: the inspector, `isDirty(file)`, `discoverProjects()`). `canMutate(context, request)` decides in this order: no SDK in the context, an SDK below 10, unsaved changes of the project file, a project the inspection reports unsupported; a `remove` is then admitted (whatever the provenance and the props file's state); an `install` or `update` of an `unresolved` row, or of an id that overrides the central version in some target frameworks only, is refused, while an id whose every row overrides is admitted as a CPM edit and `previewCpmImpact` answers `undefined` for it (the add rewrites the override and leaves the props file, probe row `add-override`, N74); a non-CPM edit is admitted; a CPM edit needs a verified CPM-aware SDK (`cpmAwareAddProvenance === 'verified'`, read only here), a version, the props file and no unsaved changes in it. `ok: true` carries `isCpm`. `previewCpmImpact` reads the central entry and lists every discovered project that imports the same props file (paths compared normalized) and references the package through it, the requesting one included. The mutator writes no file and caches nothing | P6.3a |
| `src/core/sources/**` | Package sources and the outbound rule (ADR-005). Two things are true about sources and they come from different places. Name, address and enabled state of the sources of a project directory come from the dotnet CLI (`DotnetSourceProvider`: `dotnet nuget list source` with that directory as working directory), which applies the config chain, `<clear />` and disabled sources itself; a listing is kept per directory until it is invalidated or a source is added, removed, enabled or disabled, and a failed listing is an error, not an empty list. What the CLI does not print comes from the files: `NuGetConfigReader` parses one `nuget.config` in document order (credentials with `%VAR%` and DPAPI on Windows, with the entropy `NuGet` that NuGet uses, package source mapping, the place of each `<clear />`), and `mergeConfigChain` merges a chain from the farthest file to the nearest, where an entry replaces an earlier one of the same key whole and `<clear />` discards everything before it. `DefaultOutboundPolicy` decides which sources may be asked about a package id: enabled ones only, and with a mapping only those that declare the winning pattern (an exact id over any prefix, a longer prefix over a shorter one, `*` last); when those are disabled or absent the id is sent nowhere. No source is recognized by its address | P2.6 |
| `src/core/credentials/**` | `DefaultCredentialProvider` answers the `Authorization` header for a source URL (ADR-005) from three places, in this order: the environment (the external feed endpoints variable, then the access token for Azure Artifacts), the `nuget.config` chain (clear text, or DPAPI on Windows; when decryption fails the next step runs, and a decryption that times out is transient like a plugin timeout; the encrypted text is never sent), and the Azure Artifacts Credential Provider, run as the cross-platform plugin through the dotnet runner with the URL as one argument. `nuget.config` credentials are keyed by source name, so a URL is joined to its source first (`credentialForUrl`). A header is kept for 30 minutes and "none" for 5; what could not be found out (a timeout, a failed start) is not kept. Hosts are recognized by host name. Nothing secret is logged, and the output of the plugin is never logged at all | P2.7 |
| `src/core/catalog/**` | `Catalog`, the use cases both hosts call for reads ([ADR-009](docs/adr/009-catalog.md)). Every cacheable read is one `QueryCoordinator.query` under the `resourceKeys` key of its request, so the main panel and the sidebar share one computation. `installed(projectPath)` resolves with `{ result, upgrade? }`: the provisional result of the static inspection at once, and, whenever the caller got the provisional chunk, the computation's value through `upgrade`: the authoritative result, which is also what the coordinator caches for later readers, or the provisional one when the walk or the evaluation failed. The computation streams the provisional result as the chunk `{ kind: 'provisional', result }` of `installed/get` (the request's only chunk; it goes out before the config walk when the inspection and a supported SDK answer allow it; a cache hit gets none, and a request that joins the running computation gets the kept chunk replayed, ADR-009 d.3, UX-P5.0a) and evaluates every supported project whose context could be built (`MsBuildProjectEvaluator`, cached by revision); the evaluated row is complete and wins, and only `resolvedVersion` is kept from the inspection. A failed evaluation answers the provisional result, which the coordinator keeps until the next invalidation of the key. Lite metadata stays outside `installed/get`: the views ask `transitive/metadata` for the rows they show. A project whose SDK is below 10 keeps its packages and is marked `unsupported`; a context that cannot be built is logged and does not hide the package list. The all-projects reads are fan-outs over the per-project resources that emit the protocol's chunk types. A handle whose generation is superseded is released and the query asked again, three times at most. `invalidate(scope, reason)` is the single entry for invalidation. No directory is taken from `process.cwd()`. The feed reads (`updates`, `allProjectsUpdates`, `transitiveMetadata`, `search`, `quickSearch`, `versions`, `metadata`, `readme`, `readmeImage`, `prewarm`, `sourceHealth`; `search` emits one `found` chunk with the answer's rows before enrichment, then one `metadata` chunk, and enriches a row that already carries verified, authors and a description without a lookup, UX-P5.9a) resolve their sources, policy and credentials from `FeedContexts`, one feed context per effective `nuget.config` chain (sources, merged config, `DefaultOutboundPolicy`, policy-bound clients from `createFeedClients().forPolicy`), reached through `ProjectContextProvider.get` for a project and through the directory the host names otherwise; the `installed` computation hands the chain of its own walk to `FeedContexts.register`, so a feed read of that directory walks nothing, and a directory's chain is kept until `invalidate`. `allProjectsInstalled` follows each project's chunk with a `metadata` chunk of its rows' lite metadata (live vulnerabilities); `sourceHealth()` lists the failed sources. `versions` and `metadata` are fan-outs over one coordinator resource per allowed source (`resourceKeys.versions(id, source.url, …)`, `resourceKeys.metadata(id, version, source.url)`; the `'all'` keys are never written, N70). An incomplete answer (`sourcesUnavailable`, offline or no metadata) is delivered but not cached: its compute throws `IncompleteResultError(value)`, which `queryWithRetry` unwraps with the handle's generation. `updates` streams bare rows and answers them enriched without vulnerability data (`searchEnricher`); `transitiveMetadata` enriches with live vulnerabilities; `invalidate` of sources or workspace also clears the feed contexts and resets the shared feed clients A search that names no `take` returns 20, the contributed default of `nuiget.searchResultLimit` (P7.5a; the host always passes one). | P2.8 |
| `src/core/session/**` | `DefaultSessionStore`, the only writer of the shared session state (selected project, selected source, prerelease and restore switches; ADR-001). An intent is normalized against the project and source lists of the last `reconcile`, committed in memory at once with a higher `rev`, broadcast, and then persisted in revision order; a failed write is logged and does not undo the change. The host calls `reconcile` whenever the project list or the source list changes, which includes a change of the selected project, because sources resolve per project directory | P1.7 |
| `src/core/queries/QueryCoordinator.ts` | `DefaultQueryCoordinator` (ADR-002). A resource key has a generation that every invalidation raises. `query(key, compute)` joins the computation that is running for the current generation, answers from the cache when the cached value is of that generation, and otherwise starts one; streamed chunks reach every subscriber that has not released its handle. An invalidation during a computation aborts its signal and rejects its handles with `StaleQueryError`, and the late result is never cached. If a subscriber is still there, the recompute for the new generation starts at once, so a consumer that asks again joins it; the old handles keep it alive only until a consumer joins, it settles, or the next invalidation. Invalidations of one tick are merged into one `onDidInvalidate` event that lists every affected key with its new generation; the event's own `generation` only numbers the events. Values are kept for the 200 most recently used keys | P1.8 |
| `src/core/queries/scopes.ts` | The two tables of ADR-002 as pure functions: `scopeMatchesKey` says whether an invalidation scope reaches a resource key, `mergeScopes` combines two pending scopes into one that reaches at least what both reach. Project paths are compared after `normalizeProjectPath`, so spelling differences on Windows do not hide a match; package ids compare case-insensitively | P1.7 |
| `src/host/**` | Adapts VS Code to the core (ADR-007); no business logic. `feedback.ts` turns operation progress and outcomes into VS Code's progress notification, toasts and status bar lines (the queue's item included, `registerQueueStatus`, UX-P4.7); `handlers.ts` logs a webview's `ui/reportError`. `centralChange.ts` holds the one central-change modal that `cpm/confirm` and the row menu share (UX-P5.11a). `WebviewHost` is the base of both surfaces: it decodes an inbound envelope with the protocol guards, calls the handler registered for its type and posts exactly one terminal response per request id, an error envelope included (`unsupported` for a type nobody registered, `failed` for a thrown error, the code of a `HostRequestError`). A handler whose result is a coordinator resource sets `ctx.generation`, and the base puts it on the ok envelope (ADR-007); an error response and a chunk never carry one. A request's `AbortSignal` is aborted with a reason: `cancelled` when the webview sent a cancel envelope, `disposed` when the surface went away, and nothing is posted to a disposed surface. An error whose `code` is `not-yet-available` (a Catalog read that waits for the feeds, ADR-009) is answered as `unsupported`. `handlers.ts` registers the handlers both surfaces share (`registerSharedHandlers`): reads call one Catalog method and forward its chunks unchanged; `operations` has one typed submit function per `ops/*` request, which validates the payload (a real project, a non-empty batch), takes the restore switch as it is at submission and hands the workflow to the `OperationQueue`; `awaitTicket` ties the ticket to the request (opening chunk `queued` or `rejected` with the ticket's `opId`, progress of that operation as chunks, a webview cancel cancels the ticket, a disposed surface does not), and `settleOperation` announces the outcome to every surface and invalidates what it changed. A forced restore of `transitive/get` is such a ticket too. `sourceDirectory` decides where sources are resolved: the directory of the selected project, else the first workspace folder, else a `not-found` error. `services.ts` holds `HostServices` (what the composition root hands to both hosts), `readExtensionConfig` (the one reader of the `nuiget` settings), `renderWebviewHtml` (the Content Security Policy of ADR-006 with a script nonce of 16 random bytes per render) and `createWorkflowDeps` (the dependencies of `PackageWorkflows`, with the answer to "is this a Central Package Management project" kept per project while an operation runs). `MainPanelHost` and `SidebarHost` attach the webviews and forward session, configuration, operation and invalidation events; `rowMenu.ts` turns a row menu command into a typed operation; before a single install or update that names a version it asks `mutator.previewCpmImpact` over `contextFor`, and when the package has a central entry it confirms the central change in a VS Code modal that lists the projects it reaches (nothing is submitted on Cancel or after a failed preview, which `confirmCentralChange` logs and says in one warning, UX-P6.fix-1). `handlers.ts` answers `cpm/preview` (P6.4a) with that preview, or `null`, for the main panel's dialog. `HostServices.contextFor(projectPath)` is the chain-less execution context of a preview outside an operation; `pickers.ts` has the quick picks; `paletteCommands.ts` registers the Command Palette's Check for Package Updates (an invalidation and the main panel on Updates), Update All Packages (one project, the candidates of `src/webview/shared/installed/updateRule.ts`, a modal, one `submitFromHost` bulk update), Install Package... (an exact id, then `runRowAction`'s install flow) and Restore Packages (UX-P5.7a); `src/webview/shared/installed/updateRule.ts` is the one update-candidate rule (`updateCandidates`, `whyNotUpdatable`, `isCentral`), protocol types only so the host reads it too, and `rules.ts` re-exports it; `legacyState.ts` sweeps the 1.x storage at activation (P7.1) Install from the sidebar's browse under All Projects leaves out the picked projects where the package has a central entry or whose preview fails, and names them (N76, P7.5a). Both 2.0 shells (`MainShell`, `SidebarView`) send `perf/mark` `webviewReady` once at mount and `firstUsefulRender` once when the first installed list is shown; the host writes them at Info when `nuiget.enablePerformanceLogging` is on (N81, P7.fix-2). | P2.9 |
| `src/extension.ts` | 2.0 composition root: it assembles and holds no business logic; it creates the queue's status bar item and hands it to `registerQueueStatus`, and registers the operation feedback. `activate` calls `activateWith(context, overrides)`, whose overrides (`spawn`, `resolveExecutable`, `transport`) exist for tests and which returns `{ services, ready }`. Composition order: the output channel and one `redactingLogger` over it, which is the only `Logger` the core and both surfaces get (every message, string argument and error passes `redact`); `sweepLegacyState` (`src/host/legacyState.ts`), which removes the eight 1.x `nuget.*` keys, `nuiget.sdkVersionCache` and the `nuiget.cache.*` entries the `TieredCache` index does not list, migrating nothing (ADR-000, P7.1); `DefaultDotnetRunner` with its SDK cache hydrated from `globalState` under `nuiget.sdkVersionCache.v2`; a `TieredCache` over `workspaceState`; `DotnetSourceProvider`; `AssetsReader`, `StaticProjectInspector` and `ProjectContextProvider` sharing one `stopDirs` array that a workspace-folder change refills in place; `DefaultQueryCoordinator`; `DefaultSessionStore`; `DefaultOperationQueue`; the feeds: a `NodeTransport` (unless overridden) whose proxy predicate is `proxyConfigured()` (`http.proxySupport` not `off` and `http.proxy` or a proxy environment variable set, read on every call; an `http` setting change calls `transport.reset()`), a `NuGetConfigReader`, one shared `DefaultCredentialProvider` whose `nuget.config` credentials come from the registered feed contexts, one shared `DefaultServiceIndexClient`, `createFeedClients` and `FeedContexts`; one `SourceHealthTracker` shared by the service index and a health monitor (`startHealthMonitor`) that runs no `dotnet`: it probes the sources of the chains reads registered (`FeedContexts.registered()`), is restarted by `onDidRegister` and by a sources or workspace invalidation, and its changes reach both surfaces as `sources/health` without invalidating anything; the `Catalog`; `PackageWorkflows` over `createWorkflowDeps`; `HostServices` (`onOperationProgress` is `queue.onProgress`; `workspaceFolderFor` answers the deepest workspace folder that contains a path); the `SidebarHost` view provider. Every coordinator invalidation is forwarded unchanged to the sidebar and to the open main panel. `refreshProjectsAndSession` discovers the projects, sets `nuiget.hasProjectFiles`, lists the enabled sources of the project the store will keep or pick, skips the reconcile when the selection moved during the listing (the coalesced rerun does it), otherwise calls `session.reconcile` and only then announces `projects/changed` (N86: a surface is told of a project only once the store knows it); it runs at activation, after an invalidation of scope `workspace`, `project` or `sources`, and when the selected project differs from the one last reconciled for (ADR-001: another project is another source list). Runs never overlap: requests during a run cause one more run. A source listing that fails is not an empty list: the last list of that directory, or else only the selected source, is passed on, so the selection survives. Six file watchers, debounced, invalidate after the queue is idle: project files and `packages.lock.json` (scope `project`), `Directory.{Build,Packages}.{props,targets}` and `global.json` (scope `workspace`; `global.json` also clears the SDK cache), `nuget.config` (scope `sources`), `obj/project.assets.json` (scope `project`, reason `restore`). One status bar item shows the queue. It registers exactly the 12 contributed commands. `MsBuildProjectEvaluator` (P6.2b) is composed with the runner, the shared `stopDirs` and the logger and handed to the `Catalog`. `DefaultProjectMutator` (P6.3b) is composed with the inspector, an `isDirty` adapter over `vscode.workspace.textDocuments` (file documents with unsaved changes, paths compared normalized) and `catalog.projects()` as its project list; it is `HostServices.mutator` and reaches the workflows through `createWorkflowDeps` with the context provider and `workspaceFolderFor`. | P2.10 |
| `src/webview/shared/**` | The code both webviews share (ADR-008): `tokens.css` (the only colour literals, aliases of `--vscode-*`), `selection/useBulkSelection.ts` (the one owner of a bulk set), `useRowMenuFocus.ts` (the one owner of a row's actions-menu focus debt and its listeners, which the main panel's central ask shares, both surfaces, UX-P7.fix-3), `primitives/` (`Listbox`, `Row`, `Dialog`, `ConfirmDialog`, `DialogGroups`, `Tabs`, `Toolbar`, `SectionHeader`, `Sash` and the smaller ones, the icons, the layer stack `layers.ts` and `primitives.css`), `bus/` (the message bus over the protocol, stale answers dropped by id and generation), `store/` (the slices `session`, `projects`, `installed`, `transitive`, `updates`, `allProjects`, `search`, `details`, `sources`, `config`, `ops` and `useResource`), `installed/rules.ts`, `firstLoad.ts` (the first-load words and `useFirstLoadAnnouncement`, said once per key by both surfaces), `search/SearchBox.tsx`, `allProjects/folderGroups.tsx`, `packageIcon.ts` (a row's own image: the host's `data:` URI, or `undefined`) and `PackageRowIcon.tsx` (a comfortable row's icon slot: that image, or the `package` codicon on the neutral tile `--nuiget-color-icon-tile` when a package has none, UX-P7.4d; the one place a row's icon is chosen) | P3.1–P3.3, P5.1, P5.2 |
| `src/webview/sidebar/**` | The 2.0 sidebar: the search box with `@installed`/`@updates` and browse, the Installed and Updates sections with the split sash kept in the view's state, VS Code's `webview/context` menu on every row, Enter to the main panel on the row's own tab (UX-P4.2b), and All Projects sections; "Sidebar slice" below | P3.4, P5.5–P5.10 |
| `src/webview/main/**` | The 2.0 main panel: `MainShell` (header, unified search, tab bar, split layout) and the features under `features/`: `installed`, `updates`, `search`, `details` and `sources`; All Projects is a mode of the Installed and Updates tabs and adds the Consolidate tab (`features/updates/ConsolidateTab.tsx`, UX-P5.3b) | P5.3–P5.9 |

Import rules between these layers are in
[`.github/instructions/core-boundaries.instructions.md`](.github/instructions/core-boundaries.instructions.md).
`eslint.config.mjs` enforces them with one fence per layer, and `src/test/lint/import-boundaries.test.ts` checks
each fence through the ESLint API.

### Operation outcomes

Every operation ends in exactly one outcome ([ADR-003](docs/adr/003-operation-queue-and-dotnet-runner.md)):
the ticket's `completion` resolves once and never rejects, and the host answers the request with it and
announces it to both surfaces as `ops/completed`; an operation the host submitted from a row's menu carries `origin`, the
surface whose menu ran it (read from the `webview` key VS Code adds to the command's argument; UX-P4.fix-11). The statuses (`OperationStatus`, `src/protocol/domain.ts`):

| Status | Produced by | Meaning |
| --- | --- | --- |
| `queued`, `running`, `restoring` | progress only (`ops/progress`, the opening chunk) | Never the status of an outcome |
| `completed` | `PackageWorkflows` | The edit succeeded; the restore succeeded or was switched off |
| `partial` | `PackageWorkflows` | The edit succeeded and the restore failed; for a bulk operation, some edits or restores failed |
| `failed` | `PackageWorkflows`, or the queue when the workflow threw | The edit failed, was refused (SDK below 10, a Central Package Management add or update) or threw; for a bulk operation, no edit completed |
| `cancelled` | `PackageWorkflows`, or the queue for a ticket cancelled before it started | Cancelled; an edit that already ran is reported as done |
| `rejected` | the queue | Not admitted: one operation runs and five wait, or the queue is disposed |

An `OperationOutcome` reports edit and restore as separate `StepOutcome`s (`ok`, `skipped`, `error`); a
restore the user switched off is `{ ok: true, skipped: true }`. A `BulkOutcome` has one outcome per edit in
`results` and one restore per project in `restores`. Every outcome, a refusal included, has the ticket's `opId`.

**Feedback** (P9.9; D50, UX-P4.7). `src/host/feedback.ts` (`registerOperationFeedback`, subscribed in `extension.ts`) listens to the
queue's progress, to the announced outcomes and to what the host announces of the operations it submits itself
(`events.operationProgress`, fired by `submitFromHost` only). `settleOperation` announces each ticket once, whichever surface
started it. A single success raises no toast: the surface that asked shows it in place and says it in its live region (UX-P4.6);
one started from a row's menu is said by the surface its `origin` names, and one the host started with no surface to name
is said in the status bar for five seconds (`setStatusBarMessage`; UX-P4.7, UX-P4.fix-11). A warning with a
*Show Output* button follows `partial`, `failed` and `rejected`, nothing follows `cancelled`; a `failed` outcome also reveals
the output channel. `registerQueueStatus` keeps the queue's status bar item: what runs, from the running operation's last report
("Installing Serilog", "Updating packages", "Restoring projects"), and how many wait (", 2 queued"); a row or button whose
operation waits behind a running one reads "Queued" (`busyText`). A bulk operation, the one whose progress reports carry `total`, opens one progress notification at its
first such report (`N of M: <detail>`, `Restoring N of M: …`) that closes with its outcome; a single operation and a
rejected ticket open none. A one-project `ops/restore` (the transitive banner's Restore, UX-P4.fix-10) reports `total: 1`, so it
opens a "Restoring projects" notification and ends with `Restored 1 project.`

### Reading through the Catalog

Hosts read through `Catalog` and nowhere else ([ADR-009](docs/adr/009-catalog.md)). Four reads are resources
of the query coordinator, computed once per generation for both surfaces: the project list (`projects`), the
sources of a directory (`sources:<dir>`), the installed packages of a project (`installed:<path>`) and its
transitive packages (`transitive:<path>`). Each of the four resolves with the generation it was computed for
(`{ value, generation }`; `installed()` has `generation` beside `result`), and the ten handlers whose result
is such a resource put it on the ok response (`projects/list`, `installed/get`, `updates/get`, `transitive/get`,
`sources/list`, `sources/refresh` and the four source mutations), so a webview can compare it with the
generation an invalidation lists for the key. The all-projects reads are fan-outs over those resources and
stream one chunk per project; they are not resources themselves and report no generation. `installed()` resolves with `{ result, upgrade? }`:
the result of the static inspection at once (also streamed as the `provisional` chunk of `installed/get`, before the walk of the
config chain when the inspection and a supported SDK answer allow it, and replayed to a caller that joins the running computation,
ADR-009 d.3, UX-P5.0a), and the computation's value through `upgrade`, which the host sends as the response (P6.2b). `Catalog.invalidate(scope, reason)` is the single entry for invalidation: it clears the source
listings for the scopes `sources` and `workspace` and then raises the generation of every key the scope reaches.

The feed reads are `updates`, `allProjectsUpdates`, `transitiveMetadata`, `search`, `quickSearch`, `versions`,
`metadata`, `readme`, `readmeImage`, `prewarm` and `sourceHealth` ("Package feeds" below). `updates:<path>|…` is
a resource like the four above and its response carries a generation; `versions` and `metadata` are fan-outs over
one resource per allowed source and carry none; the others run directly.

### Package feeds: transport, policy, caching and health

Everything the 2.0 core asks of a package feed goes through four layers ([ADR-005](docs/adr/005-execution-context-and-outbound-policy.md),
[ADR-006](docs/adr/006-icons-and-csp.md), [ADR-009](docs/adr/009-catalog.md)).

- **Transport** (`src/core/http`). `NodeTransport` is the only HTTP client. It passes no `agent` to
  `http(s).request`, so the extension host's proxy patch applies in every `http.proxySupport` mode
  (`docs/adr/005-proxy-matrix.md`); HTTP/2 is used only for allow-listed origins while the injected proxy predicate
  (`proxyConfigured()` in the root: `http.proxySupport` not `off` and `http.proxy` or a proxy environment variable
  set) is false, and a connection-level HTTP/2 failure downgrades the origin for the instance's lifetime (`reset()`
  on an `http` setting change). Redirects are capped at five and re-validated against private and unresolvable
  targets; bodies have a size cap, gzip is decoded on request, and the credential follows a redirect only to the same
  origin.
- **Feed contexts** (`src/core/catalog/feedContexts.ts`). One context per effective `nuget.config` chain: the sources
  listed for its directory, the merged configuration, a `DefaultOutboundPolicy` built from its package source mapping,
  and the policy-bound clients (`createFeedClients().forPolicy`). A project reaches its chain through the `installed`
  computation's own walk (`FeedContexts.register`); a read without a project names a directory (the host's
  `sourceDirectory`). The service index (with the source health), the credential provider, the flat container, the
  vulnerability data, README extraction, README images and the icon cache are shared by every context.
- **Policy.** A request that carries a package id (`exactMatch` search, `searchById`, `lookup`, versions, metadata,
  nuspec, icons, readme) goes only to the sources the context's policy allows for that id; a free-text query goes to
  every source handed in, and every source's vulnerability data applies to every id (no id is sent). No source is
  special by its address and nothing defaults to nuget.org (`src/core/feeds/policy.test.ts`).
- **Feed clients** (`src/core/feeds`). The service index (endpoints per source, one discovery per source shared by
  concurrent callers, failures into the health tracker for 120 s), the flat container, search (the V3 search service,
  or `dotnet package search --format json` in the read's directory for local feeds and feeds without one; the JSON is
  read after any `info :`/`warn :` lines), registration, vulnerabilities, icons, README and README images, nuspec and
  offline metadata, the update checker (every allowed source awaited, the newest version wins), the enricher and the
  metadata resolver (registration → nuspec → search per allowed source, then the global-packages folder; the
  registration answers `found`, `missing` or `failed`, and a nuspec or search answer after `failed` is `partial`,
  UX-P5.fix-45). The lite
  enricher bounds its vulnerability leg once per `enrich` call (`VULNERABILITY_WAIT_MS`, 5 s; X33, UX-P4.9): past the
  deadline a package keeps its icon and authors with `vulnerabilities` absent, never `[]`, nothing is cached for the
  bound, and the shared data set keeps loading for the next ask; `package/metadata` (the details pane) is not bounded.
  The installed views' enricher (not the Browse one) also reads the deprecation of each row's own version, from the
  registration leaf and the catalog entry it names on the first allowed source that knows the version, never the
  registration index, under the same deadline (UX-P5.2a); a read that fails or ends past the deadline leaves
  `deprecation` absent. A read the deadline left behind keeps running and fills the cache for the next ask: one call holds at
  most its own concurrency of registration reads at once, and a version the cache already knows (`deprecationLookup`'s
  `cached`) is answered without a slot (UX-P5.fix-13).

**Empty is not unknown.** A source that could not answer is reported, never read as "no result": `search` and
`updates` carry `sourcesUnavailable` (also when a selected source is excluded as unhealthy; a project whose authoritative installed
list has no package answers an empty list without resolving a source, UX-P3.fix-23), `searchById` answers
`failed` apart from `missing`, vulnerability data read in part, or offered by no source handed in, is unknown (`vulnerabilities` stays absent; UX-P5.1a), and
`package/versions` with no versions from an unreachable source is a `failed` response. Since the feature contract bundle
(UX-P5.0, ADR-009 d.1) `package/versions` may answer `vulnerableVersions` (absent = unknown, `[]` = none known) and a
search row, lite metadata and the details metadata may carry `deprecation` (absent = not deprecated or not known). Since
UX-P5.2a core fills them: a search row carries what the search service reports for the row's version (the latest
under the request's prerelease flag), the details metadata the catalog entry's, lite metadata the installed version's
(never the search lookup's, which describes the latest version); the reason words are kept as sent and a deprecation
without a usable one reads `Other`. `vulnerableVersions` is composed by `Catalog.versions` after the merge from the
vulnerability data, already loaded, of the sources that resolved (`vulnerableAmong`, synchronous; the data set is downloaded
whole and no id is sent for it, so the mapping does not narrow it, as for the details and the lite metadata, UX-P5.10a): absent while that data is not
loaded or not fresh, never waited for and never downloaded by this read; the per-source `versions` resources keep
the plain lists. The Catalog remembers an id whose answer lacked it while a resolved source offers the data (at most 256)
and, one macrotask after the vulnerability client's `onDidLoad` (a source's complete data set stored), invalidates
`{ kind: 'metadata', packageIds }` with the reason `source-changed`, so a view asks again and gets the covered versions;
a `sources` or `workspace` invalidation forgets the ids (UX-P5.fix-13).
`package/sourceMapping` (UX-P5.10a, ADR-009 d.5) answers which sources a package id may come from under package source
mapping, for the chain of `projectPath` or, without it, of the session's source directory: `Catalog.sourceMapping` reads the
feed context's merged mapping and `OutboundPolicy.allowedSourcesFor` over the context's sources (the policy every feed read
is filtered by, so what a surface shows is what is enforced), with the winning pattern from `winningPattern`
(`src/core/sources/mapping.ts`, the one matcher `matchMapping` uses too). It contacts no source and opens no query; `mapped`
with no source means the id is sent nowhere, and a chain that cannot be read rejects, never "not mapped".
The one webview caller is `useSourceMapping` (`src/webview/main/features/details/useSourceMapping.ts`, main panel only,
UX-P5.10b): the details pane asks it for the shown package without a project, the Install in Projects picker once per pickable
project with its path; it asks again when the committed project changes and on the sources slice's invalidation rule, keeps
an answer until the next one arrives, and keeps no entry for a rejected ask. The pane renders a mapping with sources as the
"Source mapping" fact and a mapping with none as a header note; the picker describes such a project and never blocks it.

**Caching.** Results the coordinator caches are only complete ones: a compute that ends with `sourcesUnavailable`,
offline metadata, no metadata, or a `partial` metadata answer (a source's nuspec or search service after its
registration could not be read; ADR-009 d.8, UX-P5.fix-45) throws `IncompleteResultError(value)`, and `queryWithRetry` hands the value back with
the handle's generation while the coordinator stores nothing. Versions and metadata are cached per source
(`versions:<id>|<sourceUrl>|…`, `metadata:<id>@<version>|<sourceUrl>`); the `'all'` keys are never written. In the
`TieredCache` (lifetimes in `CachePolicy.ts`, persisted within the 8 MB byte budget): found icons (kept),
known icon misses (24 h, only when a feed answered) and lite lookups (5 min, including "this source does not know
the id"; a source that could not answer is not stored and is asked again). In memory only: an installed version's
deprecation per source (the `metadata` kind, 10 min, `found` and `missing` answers only, UX-P5.2a); service-index endpoints (10 min), source failures (120 s), vulnerability data (1 h, only
when every page loaded), READMEs (an LRU per package version and source), README images (an LRU of 64 found
images), credentials (30 min, failures 5 min).
`Catalog.invalidate` of a `sources` or `workspace` scope clears the feed contexts and resets every shared feed
client; the metadata resolver, the update checker and search keep no cache of their own.

**Health.** One `SourceHealthTracker` records the failures of every read and of the monitor, and its changes reach
both surfaces as `sources/health`; `sources/list` carries the current failures. A failed source stays listed until a
probe or a read answers from it; the failure TTL only allows the retry (N71). The monitor runs no `dotnet`: it
probes the sources of the chains that reads have registered, re-probes every 120 s while something is down and every
300 s otherwise, and restarts when a chain is registered or the sources are invalidated. A recovered source
invalidates nothing; the webviews ask again for what they showed as unavailable.

### Project execution context

Sources, SDK and configuration belong to a project, not to the workspace
([ADR-005](docs/adr/005-execution-context-and-outbound-policy.md)). `ProjectContextProvider.get(projectPath)`
(`src/core/project/context.ts`) assembles the `ProjectExecutionContext` of a project: the .NET SDK that
applies in its directory (through the runner, so `global.json` is honoured), its `nuget.config` chain as
`dotnet nuget config paths` reports it (nearest first), the URLs of the sources enabled for it, and a
`revision` hash over the project file, the nearest props and targets files, `global.json` and the config files,
which changes when any of them does. An SDK that cannot be detected leaves `sdk` unset and a config chain that
cannot be listed leaves it empty; a source listing that fails rejects, because no sources and unknown sources
are different facts. When the SDK is below 10 the provider answers with the complete context and
`unsupported: { reason: 'sdk-too-old' }`: the project stays readable and its packages are listed, and the
workflows refuse to edit it (plan decision D13).

### Webview tokens and the colour gate

`src/webview/shared/tokens.css` is the one place where the 2.0 webviews define what a size, a duration or a
colour is ([ADR-008](docs/adr/008-webview-architecture.md)). It holds custom properties with the prefix
`--nuiget-` and nothing else: spacing, insets, radius, heights, icon sizes, the smallest pointer target, a
z-index scale, the durations and easings, and typography in px. A size with a workbench counterpart aliases the token
VS Code exports, with the same value as a literal fallback for hosts that export none (`--nuiget-space-6:
var(--vscode-spacing-size160, 16px)`, `--nuiget-line-width: var(--vscode-strokeThickness, 1px)`, ADR-011); row and header
heights stay literal. Every colour token is an alias of a `--vscode-*` variable, which VS Code sets on a webview for the active
theme, so light and dark themes need no rule of their own. Further blocks cover the rest: the two
high-contrast body classes (borders from `--vscode-contrastBorder`, no shadow), `@media (forced-colors:
active)` with system colour keywords, `@media (prefers-reduced-motion: reduce)` and `body.vscode-reduce-motion`, which
each set the four durations to zero, so that anything timed with the tokens stops moving under either signal, and three
blocks under `:root[data-look="modern"]` (itself, `[data-density="compact"]`, `[data-uppercase-headers]`) that re-value
only the metrics and keywords that differ between the host's two looks (ADR-011); the host writes those attributes on `<html>` in
`renderWebviewHtml`, so the first paint is right and a portalled dialog inherits them. A fourth attribute, `data-always-show-header-actions`, mirrors `workbench.view.alwaysShowHeaderActions` in either look; it switches no token: one rule of `sidebar.css` sets the carrier `--nuiget-header-actions-rest` from it, so a sidebar pane header's actions rest visible. A focus ring after a pointer click follows the surface through one carrier, `--nuiget-focus-after-click`, set on `body`: `main.css` sets `solid` (an editor surface rings after a click in both looks) and `sidebar.css` maps the look token `--nuiget-focus-pointer-style` onto it (`solid` classic, the guaranteed-invalid `initial` under Modern UI); the controls' `:focus` rules read the carrier, and a compact row reads it through the focus layer `--nuiget-row-ring`, which falls back to the row's state carriers where the carrier is invalid (DS-FOCUS-3, UX-P5.fix-10). `ExtensionConfig` carries the four values (`look`, `density`, `uppercaseViewHeaders`, `alwaysShowHeaderActions`), `readExtensionConfig` and the page read them through one function, the composition root announces a change to any of the four keys as `config/changed`, and each entry rewrites the attributes from it with `applyLook` (`src/webview/shared/look.ts`; UX-P4.1). A control's high-contrast line is a `:root`
token on a VS Code key that is unset outside the high-contrast themes, with a `transparent` fallback
(`--nuiget-color-button-border` on `button.border`, `--nuiget-color-contrast-border` on `contrastBorder`, P9.11), so
the high-contrast block stays three keys; check boxes and drop-downs take `--vscode-checkbox-*` and
`--vscode-dropdown-*`, and the scrim is the one literal colour, `rgba(0, 0, 0, 0.5)` in every theme (DS-DIVIDER-5,
UX-P3.5); every other colour is an alias. Spacing is the scale `--nuiget-space-1..7` (2 to 20 px) plus
`--nuiget-space-hairline` (1 px); `--nuiget-inset` is the common left inset of the main panel, at which the title, the
search box, the tab labels, the toolbar, the section chevrons and the row content start (P9.fix-6). Every padding,
margin and gap of a 2.0 stylesheet is one of these (`webview-stylesheets.test.ts`, `pxSpacing`).

Two lint tests in `src/test/lint` keep that true: `webview-tokens.test.ts` checks the shape of the file
(only `--nuiget-*` declarations, `var()` only of `--vscode-*` or `--nuiget-*`, one block per mode, the alias form of
the size tokens against the theme dumps, and `:root` declaring exactly the names of `docs/design/tokens.json`), and `webview-colours.test.ts` fails for a hex colour or a colour function in
any other file under `src/webview`, tests included.

The CSS audit gate (UX-P0.20, ADR-010) holds the four stylesheets beside `tokens.css` to the audit of their debt:
`css-audit.test.ts` runs the rules of `src/test/lint/cssAudit.ts` (`pxLength`, a px/em/rem length outside the spacing
properties; `duplicateSelector`, a prelude declared twice in a bundle or in two stylesheets, `body` and `:root` exempt;
`specificity` above (0,2,0); `override`, a feature stylesheet's declaration that wins over a primitive's on a shared
longhand) over the two bundles in cascade order, and since UX-P0.21 `deadRule` (a class that no non-test source under
`src/webview` renders, literally or through a template or quoted prefix), `disableComment` (a `stylelint-disable` or
`eslint-disable` comment in a stylesheet; directives in TypeScript are ESLint's) and `inlineStyle` (a `style` prop in a
`.tsx` with a branch that is neither `undefined` nor a `cssVars` call of `--nuiget-*` properties), and compares the
hits with `__fixtures__/css-audit-baseline.json`, whose entries each name the plan item that removes them. The
baseline only shrinks: a new hit fails, so does an entry whose hit is gone until the change that removed the hit
removes the entry, and so does an entry whose item the tracker lists as `done`. `scripts/check-css-baseline.mjs
--item <ID>` lists the entries an item still owns and exits 0 only at none.

The theme pass (P5.11) adds what the tokens alone did not settle. VS Code leaves a webview's `body` transparent and
paints the surface behind the iframe; the two roots now paint it themselves, `.nuiget-main` with
`--nuiget-color-bg` (`--vscode-editor-background`) and `.nuiget-sidebar` with `--nuiget-color-bg-sidebar`
(`--vscode-sideBar-background`), both `Canvas` under forced colours, so the document says what its text stands
on. The scrollbars of every scrolling element are `::-webkit-scrollbar` rules in `primitives.css`, 10 px thick like
VS Code's webview defaults and coloured with the `--nuiget-color-scrollbar*` tokens, so that forced colours reach
them. Chromium 122 has `scrollbar-color`, and a value other than `auto` switches the `::-webkit-scrollbar` rules
off; VS Code's default webview stylesheet sets one on `html` (V15), so UX-P0.22 declares `:root { scrollbar-color:
auto }` beside the WebKit rules as the reset, inherited by every scroller (ADR-011 Decision 6). The capture suite
prints one `[probe] scrollbar` line per run: the bar's thickness in the first list that scrolls, the root's
`scrollbar-color` and the thumb's pixel against the slider token over the track's backdrop. A badge's tone colours its border and leaves its text in
the badge foreground, since the info, warning and error colours fall below 4.5:1 on the badge background; for the
same reason the secondary text of a selected or current row (version, description, status) takes the row's
foreground instead of the muted colour. Every
rule that gives the pointer cursor sets `min-height: var(--nuiget-target-min)` (24 px, WCAG 2.5.8), and the sash, a 1 px
line with a 4 px band (`::before`) that shows the sash hover colour after the workbench's delay, takes the pointer over an
`::after`: 24 px wide on the vertical sash, from the band's list-side edge into the details pane, so the list keeps its
scrollbar (`webview-stylesheets.test.ts`, DS-DIVIDER-6).
`webview-css-baseline.test.ts` fails for a CSS feature that Chromium 122, the browser of VS Code 1.90, lacks: a
denylist of 10 features, each with its key in MDN browser-compat-data and the Chromium version that key gives
(finding N64: no CI job renders Chromium 122 until the floor lane of UX-P0.9); JavaScript APIs are held by the ES2022 `lib` of `tsconfig.json`. Contrast and target size are
measured where the colours exist: `src/test/ui/v2/theme.ui.test.ts` injects axe-core into the main panel and the
sidebar in VS Code under six built-in themes (Dark and Light Modern, both high-contrast themes, Dark and Light 2026),
with a row selected in each, and requires no `color-contrast` or `target-size` violation, with the contrast rule
having checked text. Since UX-P0.25 it also measures five moments in every theme: a hovered row that is not selected in
each surface, the open bulk-uninstall `ConfirmDialog`, the search popup with the texts it covers, and a README with code.
What axe leaves undecided there goes to the resolve pass of `src/test/ui/v2/a11y.ts`: each scroll container is stepped
through and restored, and what stays undecided is measured as a colour pair over its composited backgrounds (a layer's
own background for its text). The capture suite's audit runs the same pass on each state's undecided contrast, and
`src/test/lint/theme-contrast.test.ts` measures a curated table of token pairs (`src/test/ui/v2/contrast.ts`) offline in
the twelve token records of the theme dump.

`src/webview/shared/primitives/icons.tsx` is the icon set (codicon paths as inline SVG). The list
`docs/design/icons.json` names its drawings in the exact-pinned `@vscode/codicons`, and a glyph enters the list in the
change that renders it (ADR-012). `scripts/sync-codicons.mjs --write` generates the module (20 icons, each with `data-codicon` naming its drawing), and
`--check` and `webview-icons-codicons.test.ts` hold the list and the module against the release. An icon takes
`size`, `className` and `title` and renders no `style` attribute, which the Content Security Policy would
refuse (ADR-006); without a title it is hidden from assistive technology, with one it is an image with that
name. Every icon is a `/* @__PURE__ */ React.memo(…)` call, so a bundle keeps only the icons it uses
(`src/test/lint/webview-icons-pure.test.ts`; finding N63). The frontend test setup
(`src/test/setup-frontend.ts`) registers the `toHaveNoViolations` matcher of
`jest-axe`, so a component test can end with `expect(await axe(container)).toHaveNoViolations()`. It also records the
rule ids of every axe run per test file; the frontend project's global setup (`src/test/axeCoverage.ts`) aggregates them
after the run and fails it when a rule of `src/test/lint/__fixtures__/axe-rule-coverage.json` passed in no file, so a
property a test pinned cannot vanish while every assertion still passes (UX-P0.25). A run that did not reach every
frontend test file is skipped and says so.

### Primitives and the listbox contract

`src/webview/shared/primitives/index.ts` exports the building blocks both 2.0 webviews are made of
([ADR-008](docs/adr/008-webview-architecture.md)): `Listbox`, `Row`, `SectionHeader`, `IconButton`, `Badge`,
`LiveStatus`, `EmptyState`, `Skeleton`, `Spinner`, `ProgressBar`, `Banner`, `Sash`, `Dialog`, `ConfirmDialog`,
`DialogGroups`, `Tabs`, `Toolbar`, `Button`, `Checkbox`, `Select`, `TextField`, `PropertyList`, `GroupCaption`, `ErrorBoundary`, the icons and `cssVars`. Each has a test with React Testing Library
that ends in an axe run. `PropertyList` lays label–value pairs out as a two-column definition list, every value in one column; a context whose lists share one value column sets the carrier `--nuiget-property-list-columns` to `subgrid` (the Consolidate lead, UX-P5.fix-19, and the loaded info box it leads, `nuiget-details-info--led`, UX-P5.fix-32); `GroupCaption` is the heading of a group that does not collapse, which sets no spacing of its own (UX-P3.3a). `Button` and `Checkbox` keep the focus when they are disabled while they hold it: `useFocusHold` (`src/webview/shared/primitives/focusHold.ts`) makes them `aria-disabled` and inert until the focus leaves, then natively `disabled` (A6, UX-P5.fix-20). `Toolbar` owns its insets and places a bulk toolbar's primary in its `end` slot; `IconButton` takes its size, colour and fill from the `--nuiget-icon-button-*` carriers, which a section header and a row's actions set for it (UX-P2.5). `SectionHeader` has one anatomy on both surfaces (chevron, title, spinner, badges, actions, count at the end inset), and `Badge`'s `kind` tells a count from a label (UX-P2.6), and its `severity` draws the problems glyph before the label and the problems colour on the border, overriding `tone` (UX-P5.1b). Both shells take their live region, marks, search focus and outcome announcements from `useShellChrome` (`src/webview/shared/shellChrome.ts`); `MainTabs` and the shared leaf `FirstUsefulRenderMark` (`src/webview/shared/shellChrome.ts`, rendered once by each shell) hold the list subscriptions, so neither shell re-renders with each list; under All Projects the mark is the first project list (`firstListShown`, N81a) (UX-P2.7; UX-P3.10; UX-P4.8b). `ErrorBoundary` (P9.9) is the one class component: each entry wraps its store provider (`StoreProvider`, the sidebar's `SidebarStoreProvider`) in it,
so a rendering error shows the empty state "Something went wrong in this view." with Reload, which remounts the store
and the view, and the entry reports the error to the host as `ui/reportError`, which the host writes to the output
channel (each field capped at 4000 characters, redacted by the logger).

**A list is a listbox or a tree, and its row buttons are not in it.** The interaction model asks for
`role="listbox"` with `role="option"` rows (a tree for a grouped list, below) and for action buttons on a row. A button inside an option is
nested interactive content: axe refuses it (`nested-interactive`, also at `tabIndex={-1}`) and a screen
reader cannot reach it. So a row is three elements:

```text
div.nuiget-row[role="presentation"][data-index][data-testid="package-row-<id>"]     ← measured, placed
├─ div.nuiget-row-option[role="option" | role="treeitem" with aria-level][tabIndex 0 | -1][aria-selected][aria-posinset][aria-setsize]
│  │  [aria-labelledby → name, version][aria-describedby → badges, meta, authors, description, status]
│  │  [aria-busy][aria-disabled]                                                    ← text only
│  ├─ span.nuiget-row-check[aria-hidden]      (multi-selectable lists; empty and borderless, --reserved, in a list that keeps the column, Browse)
│  ├─ span.nuiget-row-icon[aria-hidden]       (comfortable rows, with or without an icon)
│  └─ span.nuiget-row-body[title="<id> <version>"]                                  ← the tooltip
│     ├─ span.nuiget-row-line   name, badges
│     ├─ span.nuiget-row-description   (Browse)
│     └─ span.nuiget-row-line   version (`old → new` for an update), meta (Browse: downloads), authors with the Verified mark, status
└─ div.nuiget-row-actions[aria-hidden="true"]                                       ← pointer only
      IconButton[tabIndex -1][data-testid="row-action-<name>"] … or a Spinner while the row is busy
```

A comfortable row is the Extensions row (D46): a fixed 72 px (`--nuiget-row-height-comfortable`), no line under it, a
36 px icon (24 px and hidden at list-pane widths of 250 and 200 px, through a container query on `.nuiget-listbox-root`; label badges keep their width beside an ellipsized name and are hidden from 250 px)
and two lines (name and badges; version, meta, authors and status), or three in Browse, with the description between
them. The option is the band that hover, selection and focus paint; a row's one action overlays its reserved end slot.
A row's state reaches its text through `--nuiget-row-*` custom properties, set by the state's own rule and read by each
child, so no selector carries a state into a child; the row's check mark, decoration by the listbox's rules, takes `checkbox.select*` through `--nuiget-row-check-*` on a current or selected row. The list estimates a group row at the compact height and a package
row at its density's, which is what a comfortable row measures, so the sizer does not depend on what has been rendered.
A compact row shows the same spans on one line (`display: contents` on the lines), name first: the version shrinks
with an ellipsis before the name does, and authors, description and status are read out, not shown. The arrow of
an update stays the text `→`, so the name reads `3.0.0 → 3.1.0`. The tooltip sits on the body: on the option a
`title` would become its description whenever no `aria-describedby` exists.

The wrapper carries nothing but classes, data attributes and the measuring ref; an `aria-*` attribute on it
would make it an owned child of the listbox that is no option (`aria-required-children`). The actions are
visible on `:hover` and `:focus-within` of the row and hidden with `visibility`, so the row does not move
when the pointer arrives. A click on an action leaves focus on the option. Everything a button does, a key
of the list does too:

| Key | Effect |
|---|---|
| ArrowUp, ArrowDown, Home, End | Move the active row (the one tab stop, roving `tabIndex`); the selection does not change |
| Enter | `onActivate`: the main panel selects the row and shows its details, the sidebar opens the row in the main panel (UX-P4.2b); a disabled row keeps it; on a group row it toggles the row |
| ArrowRight (tree) | Expands a collapsed group row, moves from an expanded one to its first row |
| ArrowLeft (tree) | Collapses an expanded group row, moves from a package row or a collapsed group row to its parent |
| Ctrl+Enter, Cmd+Enter | `onSecondaryActivate` |
| Delete, Cmd+Backspace | `onDelete` (uninstall where it applies) |
| Shift+F10, ContextMenu key, right-click | VS Code's `webview/context` menu: `Listbox` never prevents a `contextmenu`'s default, and the keys dispatch one on the row's wrapper (`openRowMenu`) |
| Space, Ctrl+click, Cmd+click, a click on the check mark | Only in a multi-selectable list (`selectedIds` given): `onToggleSelected`, the row joins or leaves the bulk set |
| PageUp, PageDown | Move the active row by a page: the last row whose end lies within one client height of the scroller from the active row's start, at least one row, clamped (UX-P4.3) |
| A printable character (type-ahead) | With `typeaheadLabel`: the active row moves to the next row whose label starts with the typed text (a first character searches from the next row, wrapping; rows without a label are skipped); the buffer clears `TYPEAHEAD_RESET_MS` (800 ms, the workbench's interval) after the last key; Space keeps its bulk meaning (UX-P4.3) |
| Ctrl+ArrowUp, Cmd+ArrowUp | `onExitUp`: the owner returns focus to the search box that drives the list; neither Ctrl/Cmd+ArrowUp nor Ctrl/Cmd+ArrowDown moves a row (UX-P4.3) |

A list names its keys in a visually hidden sentence it is described by (`hint`). A disabled option
(`aria-disabled`, for example an unresolved package) keeps focus and the menu and ignores Enter, Ctrl+Enter
and Delete. A list that offers bulk actions passes `selectedIds` (since P5.4): it is then `aria-multiselectable`,
the rows of the set are `aria-selected` and show a check mark (an `aria-hidden` span inside the option, so
nothing in the option can take focus), and `selectedId` becomes the current row, `aria-current`, the one whose
details are shown. Without `selectedIds` nothing of this exists and Space is not handled; a list without bulk actions
may keep the check column's space (`checkColumn="reserved"`: an empty, borderless, `aria-hidden` mark that takes no click),
so its icons and names line up with the panel's multi-selectable lists (Browse, UX-P3.2). Shift ranges and Ctrl+A are not
handled. `focusList(testId)` (exported with the primitive) focuses a list's active row from outside, with
`scrollIntoView({ block: 'nearest' })`, and answers `false` when no such list or row is in the document (UX-P4.3).

`Listbox` reads from the DOM only the `[data-index]` wrapper and the focusable element inside it; every row fact crosses as
`RowPlacement` (`disabled` from `isDisabled`, `onToggle` for the check mark). With `groups` a list is a `role="tree"` (one grouped list per view, D48, ADR-013 Decision 8): every row is a `treeitem` with
`aria-level` and with `aria-posinset` and `aria-setsize` among its siblings. The role is the consumer's, never the data's. A group row:

```text
div.nuiget-row[role="presentation"][data-index][data-row-kind="group"][data-level][data-testid="group-row-<id>"]
└─ div.nuiget-row-group[role="treeitem"][tabIndex 0 | -1][aria-level][aria-expanded][aria-posinset][aria-setsize]   ← text only
```

A message leaf (`ListboxGroups.isMessage`, UX-P2.8b) has `data-row-kind="message"` and a `div.nuiget-row-message[role="treeitem"]` without `aria-expanded` or a focusable child: the arrows reach it, ArrowLeft goes to its group, and Enter, Space, Delete and the context menu do nothing.

A click toggles a group row, as Enter does; Ctrl+Enter, Delete, the actions menu and the bulk set are package rows' alone. `useBulkSelection`
(`src/webview/shared/selection/`) is the one owner of a bulk set, always a subset of the rows a bulk action may take.
`Listbox` is always virtualized (`@tanstack/react-virtual`): only the rows in view and an overscan are in the
document, every row says its place (`aria-posinset`, `aria-setsize`: among all in a listbox, among its siblings in a tree), and the active row stays
mounted when it is scrolled out of view, so focus never falls out of the list. Until one of its rows has held focus
(or a selection named one of its rows at mount) the list is untouched and its active row is its first row, whatever
streams in above it; a list without items is untouched again (UX-P3.fix-10). Once touched, the active row is remembered
by item id. When its item disappears, the row now at its index takes over; when the list empties, the
container around the empty state takes focus. The list never takes focus it did not have. Scrolled away from its start,
the list's root carries `data-scrolled="true"`, which sets `--nuiget-listbox-shadow` to the token scroll shadow; the scroller
paints it as its own inset `box-shadow` (DS-SCROLL-2). No box sits over the list: an overlay or a sticky box cost text painted
after it its subpixel rendering (H27, UX-P3.fix-6).

**Numbers reach the DOM as custom properties.** The Content Security Policy allows no `style` attribute in
markup (ADR-006), and a virtualized row, a progress bar and a split need a number per element. `cssVars()`
is the one way: it hands React's `style` prop (which sets properties through the CSSOM) nothing but
`--nuiget-*` custom properties, and the stylesheet owns the property that uses them
(`transform: translateY(var(--nuiget-virtual-offset))`, `width: var(--nuiget-progress-value)`). `Sash`
renders no style at all: it reports percentages, and its owner puts them on the layout container.

**One stylesheet, one live region.** `primitives/primitives.css` holds the rules of all primitives; every
class starts with `nuiget-`, and every size, colour and duration is a token.
`src/test/lint/webview-stylesheets.test.ts` fails for `!important`, a `px` font size, a duration that is not
a duration token, a reduced-motion rule and an unprefixed class in any 2.0 stylesheet other than
`tokens.css`.
`LiveStatus` is the one `role="status"` region of a surface with the test id `status-live`: outcomes are
announced there, and the same message twice is announced twice. A `Banner` announces itself when it appears
(`role="alert"` for an error) and says its severity in words; a `Skeleton` is decoration and says nothing.

**Layers: dialogs.** `Dialog` is modal (`role="dialog"` or `alertdialog`, `aria-modal`, named by
its heading): focus moves into it, Tab and Shift+Tab wrap inside it, focus that lands outside is taken back,
Escape closes it, and focus returns to the element that had it; when that element is gone or disabled, `restoreFocus` (`layers.ts`) gives it, after the closing update's DOM changes, to a layer still open, else the nearest list's active row from the opener upward, else the first enabled control of the opener's toolbar, else the first control of the page, never `<body>` (UX-P4.4, A6). A list's empty slot is a `group` named as the list. `ConfirmDialog` is the `alertdialog` of
interaction model §5 (bulk update, bulk uninstall, remove source) with the test ids `confirm-dialog`,
`confirm-dialog-confirm` and `confirm-dialog-cancel`; it opens on Cancel, and renders its lists through
`DialogGroups` (`groups`: a lead and its items; an item is text, such as a project name, or a package item, `DialogPackageItem`: an id with, for a change, the versions it goes from and to, which `DialogGroups` writes `<id> <old> → <new>`, wrapping after the id's dots and keeping each version part whole, DS-OVERFLOW-7, UX-P4.fix-14). Dialogs are portalled
to the body, so no `overflow: hidden` parent clips them (finding U9), and register on one stack
(`primitives/layers.ts`): only the topmost layer answers Escape, traps focus or closes on an outside press,
and an Escape it handles does not reach the page. A confirmation opened from a dialog (Remove source over
Source Settings) therefore closes first and alone. The layer dims the page with `--nuiget-color-scrim` (black at
50 % in every theme, UX-P3.5) and takes the pointer, and the dialog's surface uses
`--nuiget-color-widget-bg` and `-fg` (aliases of `--vscode-editorWidget-*`) with a border, the layer radius and the
native hover's shadow; its parts stand 8 apart (UX-P3.5).

**Tabs and toolbars have one tab stop.** `Tabs` renders `tablist`, `tab` and one `tabpanel` (the selected
one, which the selected tab controls and names); ArrowLeft, ArrowRight (wrapping), Home and End select and
focus, because a panel shows without delay; a count is part of the tab's name ("Updates 3"). `Toolbar`
(`role="toolbar"`) keeps the tab stop on its enabled controls itself (roving `tabindex` written to the DOM
and kept by a `MutationObserver`), so its children are ordinary buttons; a control that mounts later is no
second stop, and a disabled tab stop hands it to the first control. In a text field Home, End and the arrows
move the caret; an arrow leaves the field at the edge of its text.

jsdom lays nothing out, so a test that renders a `Listbox` installs a layout first
(`installFakeLayout()` in `primitives/testSupport.ts`); without it the real virtualizer has no row in view,
and axe skips its `aria-hidden-focus` rule instead of failing it. `axeRuleOutcome()` lets a test assert that
a rule ran and passed. The virtualizer itself is never mocked. A dialog is not inside the
container that `render()` returns: its tests run `axe(document.body)`. A feature test that opens a dialog calls
`expectFocusAfterClose('<case>')` (same file) after each close: focus on `<body>` fails, unless
`FOCUS_AFTER_CLOSE_PENDING` names the case and the item that fixes it (UX-P0.24; A6, P4.4).

### Message bus and store slices

`src/webview/shared/bus` and `src/webview/shared/store` are the webview's side of the protocol
([ADR-007](docs/adr/007-protocol.md), [ADR-008](docs/adr/008-webview-architecture.md)). They import
`src/protocol` and nothing of the core.

**Bus.** `createMessageBus(port, source)` (`bus/MessageBus.ts`) takes the way to the host (the object
`acquireVsCodeApi()` returns) and the place where messages arrive (`window`). `request(type, payload,
{ signal, onChunk })` posts a request envelope and resolves with `{ result, generation }` of the ok response,
or rejects with a `ProtocolRequestError` that carries the code of the error response. A request has one
outcome: a response, a chunk or anything else for an id that is not waiting (answered, cancelled, never sent
here) is dropped, as is whatever `parseOutbound` does not accept. Aborting the signal posts a `cancel`
envelope, rejects with `cancelled` at once and forgets the id, so the terminal response the host still sends
finds nobody. `onEvent(type, handler)` returns the function that removes the handler. The bus also remembers,
per resource key, the generation the latest `resources/invalidated` event listed for it
(`listedGeneration(key)`); the event's own `generation` is a sequence number and is not kept.
`useMessageBus()` gives a component the bus of the surface; the entry point creates it.

**`useResource(key, requester)`** (`store/useResource.ts`) keeps one resource of the host current and is the
one place for three rules:

| Rule | Behaviour |
|---|---|
| Ask again when invalidated | A `resources/invalidated` event that names the key in `keys` starts a new request. What is shown stays until the answer (`revalidating`); a list is never blanked. |
| The latest request wins | A new request cancels the one before it, and an answer or failure of an earlier request is not applied. A key change cancels too, and no render shows the data of the previous key. |
| No result behind an invalidation | An ok answer whose `generation` is below the one listed for the same key is not applied. Equal, higher, absent, or a key no event has named: applied. With nothing newer on its way the hook asks once more; a second out-of-date answer for the same listing ends as an error, so loading always ends. |

**Slices.** Each is a reducer with a context of its own (`useSession`, `useProjects`, `useInstalled`,
`useTransitive`, `useAllProjects`, `useUpdates`, `useConfig`, `useSources`, `useSearch`, `useDetails`, `useOps`), so a component
renders for the slice it reads; the functions that change something (`useSessionActions`, `useDetailsActions`,
`useOpsActions`) are in separate contexts and never change. `StoreProvider` mounts all eleven; `SidebarStoreProvider` mounts ten,
without `details`, which only the main panel's details pane reads, so the sidebar bundle leaves the slice out (UX-P4.8c). Mounting
either is what makes a surface ask `session/get` and `projects/list` when it starts; the other slices ask when they have something to ask for.

- `session` (ADR-001): `committed` is the last snapshot of the host that was applied, and a snapshot is
  applied only when its `rev` is above that one. `set(intent)` shows the change at once as *pending* and sends
  `session/set`; the intent leaves when its own request is answered, with the committed snapshot under it, or
  is taken back when the request fails. Several intents lie over the committed state oldest first, so the
  answer to an earlier one never shows through a later one.
- `projects`: the answer to `projects/list` (subject to the generation rule for the key `projects`) and every
  `projects/changed` event, which replaces the list as it is. The slice does not ask again on an
  invalidation; the host follows one with the event.
- `installed`: `useResource` for `installed:<path>` of the project the host has **committed** as selected,
  never a pending one; nothing is asked without a project or in all-projects mode. The key is built from the
  path exactly as the snapshot has it, which is how the host names it. Lite metadata is kept by
  lower-cased package id for the project it was asked for. While a request is unanswered, the latest `provisional`
  chunk received since the answer on screen is used; a request that starts with no list on screen drops the chunk
  before it, and a chunk of another project or of an aborted request that arrives late is never used. With no list, or
  over a provisional one, it is shown as `result`. Over an evaluated list it is merged
  per package id against the provisional list that came with that answer: a reference gone from the files leaves, a new
  or re-versioned one is taken from the chunk, and every other evaluated row, the `fidelity` included, stays. Without
  that earlier provisional list (the answer came from the cache; a surface that joins the running computation gets its
  provisional chunk replayed, UX-P5.0a) the evaluated list stays as it is. The response replaces it (X7, UX-P4.8a). The slice asks
  `transitive/metadata` with the concrete versions of the rows it shows (two-phase, ADR-009 d.1): for the list it shows
  at once and for the response only when its rows differ, and writes the
  answer into the map; another project or other rows cancel the ask, and an error is no metadata (P5.10, P6.2b).
  `metadataSettled` (UX-P5.1a) is true once the metadata ask for the rows on screen answered or failed, at once when no
  row is askable, never by a cancelled ask; a re-ask keeps the answered metadata until its answer.
- `transitive` (P5.4, P9.5): `useResource` for `transitive:<path>` of the committed project, asked 500 ms after
  the project's installed list is ready (`TRANSITIVE_PREFETCH_MS`, never in All Projects; never in the sidebar, whose
  entry passes `prefetch={false}` to `SidebarStoreProvider`, P9.fix-1, N87) or at once when the section is opened
  first (`enable()`); another project starts again. The protocol has no forced restore (removed at UX-P4.fix-11): the banner's Restore is the feature's `ops/restore` through the ops slice, and the host's invalidation of
  `transitive:<path>` after it lists again (UX-P4.fix-10). The rows' metadata comes from `transitive/metadata` by `id@version`; when the host cannot
  answer it (`unsupported` until the feeds of P4 exist) the rows show from `transitive/get` alone. The answered metadata
  is kept per project and merged by key, so a new list keeps it until its own answer; another project starts empty.
  `settled` (UX-P5.1a) is true once the list failed with no result, is unusable (not restored, `errorKind`) or empty,
  or once the metadata ask for this result answered or failed; a cancelled ask settles nothing, and a revalidation keeps
  the old result's settle until the new result arrives.
- `allProjects` (P5.4): the stream of `allProjects/installed` while All Projects is committed, one chunk per
  project kept by its path. It is not a `useResource`: the fan-out has no generation and its key is never in
  `resources/invalidated` (ADR-009). The slice asks again when an invalidation names `projects` or any
  `installed:` key, keeps what it shows until the new answer, and applies the chunks and the answer of its
  latest request only. The host sends a project's lite metadata in two phases (X43, UX-P4.9): a `metadata` chunk for
  the provisional rows starts with them and is never awaited before the authoritative `project` chunk, and a second
  one carries only the rows the evaluation added or re-versioned (every row when the first enrichment failed); every
  chunk precedes the answer, and the reducer merges both by lower-cased id.
  Its `transitive` part asks `transitive/metadata` once for the unique packages of the aggregate
  after each answer of `allProjects/transitive` (P9.5) and exposes it while it belongs to that answer.
  Leaving All Projects resets it and cancels the stream, so a chunk that arrives late for it is
  never shown (harness gate `late allProjects chunk after switching is discarded`, P5.9). Since P5.9 it also streams
  `allProjects/transitive` once `enableTransitive()` was called, sticky while All Projects stays committed (unlike
  `transitive.enable()`, which resets per project); it asks again on an invalidation that names `projects`, an
  `installed:` or a `transitive:` key, with the same latest-request rule. A third stream, `allProjects/updates`, runs
  while All Projects is committed, under the committed prerelease flag; it asks again on a flag change and on an
  invalidation naming `projects` or an `updates:` key (never `installed:`), applies the chunks, icons and answer of its
  latest request only (N11), and asks once more when a source recovers while the answer said `sourcesUnavailable`.
  `metadataSettled` (UX-P5.1a) is true once the latest fan-out answered (its metadata chunks precede the answer) or a
  re-ask over a ready list failed; the transitive stream's `settled` is true once it failed with no answer, its answer
  lists no package, or the metadata ask for that answer ended (never by a cancelled ask), and its metadata is kept and
  merged by key across newer answers until All Projects is left. With `prefetchTransitive` (opt-in; the main panel's
  provider passes it from UX-P5.1a push 3b) the slice enables the stream itself once the fan-out answered.
  The Consolidate model (F3, UX-P5.3a) is two pure functions of the slice's state, `versionDrift` and
  `consolidationUpdates`: the packages that at least two projects reference at at least two versions (compared by the
  resolved version, without case or build metadata), each version with its projects; a `central` row, an SDK reference,
  a row `whyNotUpdatable` refuses, a floating version or range and a reference conditioned on some target frameworks are
  held with their reason (UX-P5.3b), a `central-override` row joins (N74); a held row's known version counts towards the
  drift, and a version that is not known (unresolved, or a pattern without a resolved version) is none; each entry carries
  `versionCount` and `projectCount`, the Consolidate row's text, and `inUse`, the known versions in use (one per version, held ones
  included; UX-P5.3c), compared by the exported `sameVersion`; a project that
  failed, is unsupported or was not read makes the reading incomplete, never "no drift". The payload of
  `ops/bulkUpdateAllProjects` carries the chosen version for every project at another one, a lower version included.
- `updates` (P5.5): `useResource` for `updates:<path>|<prerelease>` of the committed project under the committed
  prerelease flag; another flag is another resource, so a toggle asks again. Nothing is asked without a single
  project. Before the answer the rows are the bare `found` chunks of the latest request; the answer replaces them
  with the enriched rows (icon, authors, verification). `sourcesUnavailable` is kept as a flag, never as an empty
  list. When a `sources/health` event no longer lists a source that the previous one listed and the shown answer
  was unavailable, the slice asks again once after `RECOVERY_DELAY_MS` (300 ms), unless a request went out in the
  meantime: a manual refresh announces `failed: []` and then invalidates, and that invalidation is the one request.
- `config` (P5.6): the extension's settings from every `config/changed` event and, once a consumer calls
  `enable()`, one `config/get` unless an event said them already. Not in ADR-008's enumeration of slices; added with
  its first consumer, the main panel's quick-search. `searchDebounceMode` carries the contributed values
  `quicksearch`, `full` and `off` as they are (N57, closed at P5.13); `src/test/lint/extension-config-settings.test.ts`
  holds `ExtensionConfig` to the contributed settings and that enum. `confirmUninstall` (`nuiget.confirmUninstall`, default
  on) is the Delete key's confirmation (ADR-013 Decision 3); `config/doNotConfirmUninstall` writes it to false in the user
  settings and the new value follows as `config/changed` (UX-P4.1).
- `sources` (read part P5.6, mutations P5.8): lazy like `transitive`, but `enable()` is sticky for the surface. Once
  enabled and with a committed session it asks `sources/list` for the committed project's directory; again when the
  committed project changes, on `refresh()`, and when an invalidation has the scope `sources` or names a `sources:`
  key. It is no `useResource`: the key is the project's directory, which the webview does not compute. The latest
  request wins and the shown list stays until the answer; `failed` follows the answer, its `health` chunk and
  `sources/health`. `add`, `remove` (with the declaring `configFile` when known) and `setEnabled` mark the source
  `pending`, show the list each answers with at once and reject with the host's message; the invalidation the host
  sends after a mutation asks the list again. `loadConfigFiles` asks `sources/configFiles` once per call.
- `search` (P5.6): one browse search per surface over the committed source (`sourceUrls` absent for `all`) and
  prerelease flag. A search is keyed by what the user typed, so it is not a coordinator resource: no generation, and
  a new text cancels the request before it. The `metadata` chunk precedes the answer and is merged onto its results
  by `id@version` (`withMetadata`); a `found` chunk (the answer's bare rows before enrichment) shows its rows as first
  rows (`provisional`) for a text with none shown, until the answer, and goes with its request (a newer one, a failure or an
  abort drops it); both Browse renderers keep the "Searching" bar over them and say the count once, at the answer (UX-P5.9a). A new text keeps the
  last answered rows (`resultsQuery` names the text they answer) until its own first rows or answer; an emptied box, a clear or a
  failure drops them, and both renderers say "Searching" through `useSearchingAnnouncement` when a search starts with no answer shown
  (UX-P5.9b). A committed source or prerelease change asks the shown text again without
  blanking the list; `sourcesUnavailable` is a flag over the results. The slice also owns quick-search:
  `suggest(text)` sends `search/autocomplete` with the enabled sources (every one under `all`, else the selected
  one) and sends nothing while the list is unknown or names none; the latest suggestion wins. A new `suggest` keeps
  the groups it shows while it asks (`suggesting`), so the list does not blink between keys (P9.6). A failed ask keeps its
  error (`suggestError`) with no suggestion beside it until the next ask or `clearSuggestions`; the box shows it as an
  error row whose ArrowRight asks the text again (UX-P3.2).
- `details` (P5.7): the package selected in a main-panel list (`select()`: id, version to show first, source, origin
  `installed`/`updates`/`browse`/`transitive`, owning project; a `transitive` selection asks none of the three
  requests below), the chosen version, and its `package/versions`,
  `package/metadata` and, once the README tab was shown, `package/readme`. Each request follows the selection: the one
  before is cancelled, and an answer whose package or version differs from what was asked is not shown. These answers
  carry no generation (N70); the slice asks again when an invalidation names a `versions:<id>|` or `metadata:<id>@`
  key of the package. Stale selection (interaction model §4): when the committed project changes under an installed or
  update selection, it stays read-only until the new installed list answers, then stays (with the new project) or goes;
  All Projects or no project clears it. A browse selection is never stale. Each view of the main panel (`installed`
  with its transitive rows, `updates`, `browse`) keeps its own selection: `select()` stores it under the view of its
  origin and shows that view, `showView(view)` (called by `MainShell` when the tab or Browse changes; a stable
  callback) shows the view's own selection, asking its versions and details again, and Browse always starts empty.
  Both write the views through one ref that is updated at the write, not at the next render: a reveal that switches the
  tab and selects its row in one commit (the list's effect runs before the shell's) keeps the selection.
- `ops`: operations in progress, by operation id, from `ops/progress` (the queue's `running`, `restoring`, and `submitFromHost`'s `queued` for an operation the host submits itself)
  and, on the surface that asked, from the call: `run(type, payload)` records the operation
  at once under an id of the surface, with its kind and the projects and packages read from the payload
  (`touchedBy`), moves it under the host's `opId` with the first chunk of the request (the `queued` chunk of an
  operation that waits) and removes both when the request settles (N61). The last outcome comes from
  `ops/completed` with a sequence number for the live region. `isPackageBusy(project, id)` is true on both
  surfaces, whoever started the operation. `run` resolves with the outcome; the surface that asked receives it
  as response and as event, and it counts once (by `opId`). `own`, what the live region says, is set from that response, or
  from an `ops/completed` event whose `origin` is the surface its store provider (`StoreProvider` or `SidebarStoreProvider`) was given (its row menu ran it; UX-P4.fix-11).
  After a successful edit the package stays busy while its list catches up (`settling`, X31, UX-P4.8b, UX-P4.8c). An
  `ops/completed` event arms one entry per ok edit; the `resources/invalidated` event that follows it in the same host turn
  keeps the entry for each list of this surface whose current key it names (`installed:<p>`, `updates:<p>|flag`; under All
  Projects, `projects`) and drops it otherwise; the entry ends when that list's request settles, answer or error, and a
  change of selection drops every entry. `isPackageBusy` follows the installed list, and with its third argument the
  updates list. A settling entry is no operation: `active`, `isBusy`, `restoringProjects` and the Queued rule never see
  it, and `busyText` reads "Finishing" for it unless an operation is active on the same package. An outcome first
  recorded from the response arms nothing.

Tests use `createFakeHost()` (`bus/testSupport.ts`): the real bus over an `EventTarget`, with a record of
what was posted and helpers to make the host answer, fail, stream, broadcast and invalidate.

### Sidebar slice

Sidebar parity (P5.10): a `Sash` between the open Installed and Updates sections shares the height in a ratio kept in
the webview's own state (`getState`/`setState`, written when a change ends, never per pointer step); the session slice
asks `session/get` again when the hidden view is shown (`visibilitychange`). On every list of both surfaces Shift+F10, the
ContextMenu key and a right-click open VS Code's `webview/context` menu from the row wrapper's `data-vscode-context`: the
eight hidden row commands run through `src/host/rowMenu.ts`, which guards the context object (`isRowMenuContext`)
and reaches the operations route; it is the one route of a row's actions since the sidebar's QuickPick menu was retired (UX-P4.1).
A central change confirms in the host's one modal, `confirmCentralChange` in `src/host/centralChange.ts`: it takes the mutator's
preview and lists the projects the central version reaches. A preview that fails is logged, said in one warning (unless the
request was aborted) and rejects with its redacted reason, so nothing is written on either path (UX-P6.fix-1). The row menu calls it
before it submits and submits nothing after a failed preview, and `cpm/confirm` (UX-P5.11a, ADR-013 Decision 4) lets a webview ask
the same modal before it sends `ops/install` or `ops/update` itself: it answers `confirmed`, true without a modal when there is no
preview, an error when the preview fails, and writes nothing.
Enter sends `ui/viewPackage` with the row's project and tab (Installed and Updates rows; a Browse row sends neither; UX-P4.2b). The host's `MainPanelHost.showPackage` matches the project against the listing (`normalizeProjectPath`), leaves the session under All Projects or on that project and moves it otherwise, then sends the main panel `ui/selectProject` with `initialTab` and `packageId`; the shell switches the tab and sets the details slice's `reveal`, which the tab's list consumes once its data has answered (it opens the row's group and makes the row current from its own data, as a click does). An unknown project or tab opens Browse (`ui/navigateToPackage`) as before. The row menu's View Package Details takes the same route, its tab from `webviewSection` (UX-P4.2b push A). Ctrl+Enter (Cmd+Enter) runs the row's write: a Browse row installs, an Updates row updates, the Installed rows have none; on a centrally managed update row Ctrl+Enter and the row button open that menu so the host previews and confirms the central change (P6.4). Delete asks first through the view's one `UninstallConfirmDialog` (`useUninstallConfirm` in `SidebarView.tsx`, its `ask` threaded to `usePackageRows` and `useUpdateRows`), as in the main panel; the row buttons uninstall at once (UX-P4.2b). A browse row in a CPM project asks `cpm/preview` before it installs; a package with a central entry (or an ask that fails) opens the row's menu (`openRowMenu`) instead, and a second Enter while the ask runs sends nothing (N77). In All Projects both sections
show the projects over the `allProjects` slice: the Installed section as one compact tree (`AllProjectsTree`: a folder row per
workspace folder when there are several, a project row of the `level` variant, the packages, message leaves for an empty or
unsupported project, an error banner above the tree; UX-P3.7c), the Updates section as its twin (`AllProjectsUpdatesTree`, group ids
prefixed `updates-` since both trees share one document, the main panel's leaf texts; UX-P3.7d); each row acts on its own project. A search result under All
Projects carries `projectPath: ALL_PROJECTS` and `installedProjects` in its context, so the host's
project picker installs it. The host's version picker says "No package source could be reached for this package"
when no source answered, instead of an empty list.

`src/webview/sidebar` is the 2.0 sidebar as far as it goes: one vertical slice from the entry to an
uninstall. `node esbuild.mjs` builds it into `dist/sidebar.js` and, because the entry imports
stylesheets, `dist/sidebar.css` (the tokens, the primitives' rules and `sidebar.css`), which `SidebarHost`
links.

- `index.tsx` acquires the VS Code API (once, and only when its root element is on the page), creates the
  message bus and mounts `SidebarStoreProvider` (the store without the details slice, UX-P4.8c) around `SidebarView`.
- `SidebarView.tsx` is the shell (`nuiget-sidebar`): a search box (`sidebar-search-input`) that for now
  filters the installed packages by id, a progress bar while the list is revalidated, a banner for an
  unsupported project and one with "Retry" for an error, the Installed section and the one live region
  (`status-live`). It announces, through `describeOutcome` (`outcomes.ts`), how an
  operation it asked for ended: announced by the surface that asked (the ops slice's `own`, set from the response;
  UX-P4.6), or by the surface whose row menu ran it (the event's `origin`, UX-P4.fix-11), never from an `ops/completed`
  event of another surface's or without an origin, which both surfaces still receive. The search box claims the focus when the sidebar's
  document has the focus and nothing in it holds it, at mount and on every later `focus` of the document (SB14, UX-P3.8;
  every gain since UX-P4.fix-4, the document being retained for the session), except a gain that follows a `pointerdown`
  in the document, so a press on a blank spot leaves the box alone, or one while a row's actions-menu debt is owed, which gives the
  row back instead (`useRowMenuFocus`, UX-P7.fix-3); a mount never takes the focus from an editor. The
  host sends nothing when the view is shown again: like the Extensions view, showing the side bar leaves the focus where
  it was (UX-P4.fix-4).
- `InstalledSection.tsx` is the Installed section (`section-header-installed`, `sidebar-installed-list`):
  `SectionHeader`, then the committed project's flat `Listbox` (`ProjectPackages`), or under All Projects one compact tree
  (`AllProjectsTree`, `Listbox` with `groups`); both render their rows through `usePackageRows` (`packageRows.tsx`).
- `UpdatesSection.tsx` is the Updates section (`section-header-updates`, `sidebar-updates-list`): the committed project's flat `Listbox`
  (`ProjectUpdates`), or under All Projects one compact tree (`AllProjectsUpdatesTree`); both render their rows through `useUpdateRows`
  (`updateRows.tsx`), and Update All opens the shared `UpdateAllDialog` (UX-P3.7d).
- Each of the two panes says its own first load in the view's live region through `useFirstLoadAnnouncement`
  (`src/webview/shared/firstLoad.ts`, shared with the main panel), once per key and with its bar's words, collapsed too,
  never on a revalidation; a pane that a filter mode hides is not mounted and says nothing (UX-P4.fix-9).

| State (interaction model §4) | What the section shows |
|---|---|
| Loading (first) | The 2 px bar over the top of the list area and three skeleton rows in the row's anatomy, in the `Listbox`'s `empty` slot, with no group row; "Loading installed packages" in the live region |
| Revalidating | The rows stay; the list is `aria-busy`; the 2 px bar over the top of the list area, which moves no row (the header's bar stays for Updates) |
| Provisional | A "Provisional" badge beside the section title, with a tooltip |
| Unresolved | Version "unresolved" with a tooltip (`Row.versionTitle`, `UNRESOLVED_HINT`), status "Its reference could not be resolved.", the row disabled and without action |
| Centrally managed | A "CPM" badge read as "Centrally managed"; uninstalls from this project (the central entry stays); an update goes through the host's actions menu and its modal preview (P6.4) |
| Unsupported project | A warning banner "Unsupported project: <reason>"; the rows are listed without actions |
| Pending operation | A spinner in place of the row's button, status "Uninstalling", from the click to the outcome |
| Empty, error | An `EmptyState` sentence; an error banner with "Retry", over the rows if there are any |

Uninstall is the row's button at once, or Delete on the active row after the confirmation (UX-P4.2b): `ops/remove` through
`useOpsActions().run`. The row is busy at once (the ops slice records the operation from the call, also while
it waits in the queue), stays busy while the slice reports the operation, and leaves the list when the host's
new list no longer has it: nothing is
removed by guessing, so a failed or refused uninstall leaves the row as it was and is announced with its
reason. A package that cannot be uninstalled here (implicit, declared in a props file, central, unresolved,
or in an unsupported project) has no button, and Delete on it says why.

The harness scenario `sidebar: uninstall then watcher invalidation converges` shows the host's side of the
same story on the client model: the operation's invalidation and the file watcher's, in either order, leave
both surfaces with the same list of the generation the last event listed.

### Main panel shell

`src/webview/main` is the frame of the 2.0 main panel (ADR-008: the shell is under 300 lines). `node esbuild.mjs`
builds it into `dist/webview.js` and, because the entry imports `../shared/tokens.css` and `main.css`,
`dist/webview.css`, which `MainPanelHost` links; `check:vsix` therefore passes on a 2.0 build too.

- `index.tsx` does what the sidebar's entry does (API acquired once, inside the root check; bus; `StoreProvider`)
  around `MainShell`.
- `MainShell.tsx` (`nuiget-app`, a `main` landmark): the header with the shared context (interaction model §1),
  the unified search box (`search-input`), the tabs Installed and Updates (`tab-bar`, `installed-tab`,
  `updates-tab`) and the split between the list and the details (`sash`, `package-details-panel`), with the one
  live region (`status-live`). The lists and the details are props (`installed`, `updates`, `details`), so a
  feature is added in `index.tsx` and the shell does not grow. The shell owns the panel's one central change
  (`features/updates/useCentralChange.ts`: `asking`, `ask`, `cancel`) and its one install action
  (`useInstallAction`), and hands them down in the views: `ListView.central` and the details view's `central` carry
  `ask`, `BrowseView.install`, the details view's `install` and `useSearchTyping`'s `install` carry the install action;
  the details view's `find` (UX-P5.2b) runs `useSearchTyping`'s `find` (the `goTo` of `ui/navigateToPackage`: an exact Browse
  search for an id, no suggestions) and then moves the focus to the search box, since the pane's button unmounts.
  The owner asks `cpm/confirm` (UX-P5.11b): the host shows its modal, the one the actions menu shows, and no dialog is
  mounted in the webview; `confirmed: true` runs `ops/install` or `ops/update` by the request's `kind` through the ops
  slice, `false` sends nothing, a rejection is the live-region sentence "The projects this change reaches could not be
  listed: …" and sends nothing; one ask at a time, and a change of the committed project aborts it (X53, N77). The shell also owns the Delete key's confirmation (`src/webview/shared/installed/uninstallConfirm.tsx`:
  `useUninstallConfirm` and the one `UninstallConfirmDialog`, a `ConfirmDialog` with its `doNotAsk` check box;
  ADR-013 Decision 3, UX-P4.2a; the sidebar mounts its own one in `SidebarView.tsx`, UX-P4.2b, and has no central-change dialog): `ListView.uninstall` and `BrowseView.uninstall` (UX-P5.fix-43) carry `ask`, which the Installed, Updates and Browse lists call from
  their Delete key only (the row button, the details button and the menu uninstall at once); it uninstalls at once
  when `ExtensionConfig.confirmUninstall` is false, else opens the dialog, whose Uninstall sends
  `config/doNotConfirmUninstall` first when the box is checked, then `ops/remove`. Enter on a main-panel row shows its
  details, Ctrl+Enter (Cmd+Enter) runs its write, and a disabled row keeps Enter (`Listbox`).

| Part | Behaviour |
|---|---|
| Title | `h1` "Manage NuGet Packages"; it takes the free space, so the controls sit at the end of the header |
| Restore After Operations | A checkbox bound to the session (`session/set { restoreEnabled }`); the sidebar's shield shows the same value |
| Project selector (`project-selector`) | The projects slice; "All Projects (N)" with two or more; disabled until the session has arrived. A choice is a `session/set` intent, shown at once |
| Source selector (`source-selector`) | The session's source; `SourcesControl` lists the enabled sources and marks one in `useSources().failed` "(unreachable)" with its error as the tooltip; while any is failed, `source-health-indicator` beside the gear sends `sources/refresh`, which resets the health tracker, and the slice follows through `sources/health` |
| Include Pre-Release | A checkbox bound to the session (`session/set { includePrerelease }`) |
| Refresh | `refresh/all` once; while it runs it shows the loading icon and ignores a second press, stays enabled and keeps the focus (UX-P5.fix-11); "Refreshed" or "Refresh failed" in the live region. A `ProgressBar` lies over the bottom of the search area while the refresh runs or the shown tab's list revalidates (Browse draws its own) |
| Search box | `parseSearchQuery` (`src/webview/shared/search`): `@installed` and `@vulnerable` select Installed, `@updates` selects Updates, and the text after the prefix is the list's filter; a plain text is a browse search, which changes nothing here until the search feature runs it. Escape clears a box with text and leaves an empty one. Clear (with text) and Filters (`@`, or back to empty) are buttons inside the box with `tabIndex={-1}` that keep the focus in it, on both surfaces. Choosing the other tab ends a filter mode |
| Tabs | `Tabs`; `ui/selectProject` with `initialTab` selects it (the host applied the project already); the shell answers `ui/focusSearch` by focusing the box, an event no host sends since UX-P4.fix-4. The chosen tab is kept in the webview state (`viewState`, `src/webview/shared/viewState.ts`) and restored when the panel reopens. Installed carries the count and, once the lite metadata is known, a vulnerability badge (`TabItem.badge`, tone `error`) |
| Split | `Sash` (start 35 %) reports a share that the shell puts on the split as `--nuiget-split`; `main.css` sizes the list with it, clamped in px between `--nuiget-list-pane-min` (170) and the width that leaves `--nuiget-details-pane-min` (220) to the details. `useSplitBounds` (`src/webview/main/useSplitBounds.ts`) turns the two minimums into the sash's percent bounds whenever the split resizes (a `ResizeObserver`; 25–75 % until it is laid out), and below 391 px of split (`--nuiget-list-pane-min` + `--nuiget-details-pane-min` + `--nuiget-line-width`) a size query on the split (the container `nuiget-split`) hides the details pane and the sash and gives the list the whole split; the pane stays mounted, so its tab and scroll survive, and with the sash hidden no drag or key can end in `layout/set` (UX-P3.fix-15). The list pane is painted in the side-bar colour (`--nuiget-color-bg-sidebar`) and a line under the search row separates the header from the lists (P9.11); an All Projects project header in the main panel is in normal case at the body size, as in the sidebar. The position is read from `layout/get` at mount (once, ignored after the user moved the sash) and written with `layout/set` when a drag or key ends (`onChangeEnd`) When the split hides the details pane with the focus inside (a shown-to-hidden transition), `useHiddenDetailsFocus` (`src/webview/main/useHiddenDetailsFocus.ts`) moves it to the visible list's active row through `focusList`, else by `restoreFocus`, only while the document has the focus, otherwise on its next focus gain (UX-P4.fix-6). |

### Installed feature (main)

`src/webview/main/features/installed` is the Installed tab (P5.4); `index.tsx` hands it to the shell as
`installed={view => <InstalledTab {...view} />}`, so the shell did not grow.

- **One tree.** Each view is one `Listbox` with `groups` (`installed-list`, `role="tree"`, D48, UX-P2.1d): for a
  single project the `direct` group row (`Direct Packages`, its count badge at the end inset; the text `k of N` while a filter is on; under `@vulnerable` the total until
  the view's vulnerability data first settled, `k of N` after it whatever is unknown, through `groupCount` of `shared/installed/rules.ts`) over its packages; in All Projects a `project-<name>` group row per
  project from the `allProjects` slice, under a `folder-<folder>` group row with two or more workspace folders. Enter,
  Left and Right expand and collapse a group row, and the list's hint says so. A project's status (count, spinner,
  `Unsupported` and `Provisional` badges) is decoration on its group row, through `SectionHeader`'s `content`
  presentation; its error with Retry is a `Banner` above the tree, because a tree owns treeitems only; an action-less
  sentence (empty, unsupported) is a text-only message leaf of its group under All Projects. The Transitive group comes last. The tree is the tab's scroller, with real virtualization
  (UX-P2.1e); a group row past the rendered window is not in the document until the list scrolls to it. A list as high as its rows
  (All Projects Updates) cannot scroll itself, so `Listbox` scrolls the active row into view with
  `scrollIntoView({ block: 'nearest' })` (N88).
- **Rows (P9.3).** Sorted by id (`visibleRows`, `localeCompare`, as the sidebar's; UX-P3.fix-1), transitive rows in the host's order. A comfortable `Row` per package: the icon from the lite map (`PackageRowIcon`: the `data:` URI,
  or the `package` codicon on the neutral tile), authors and the Verified mark from the same map, no description (D14); the version
  cell of `versionCell` (`10.* (10.2.0)`, `(run restore)`, `* (always latest: …)`); badges `SDK`, `props`, `CPM`,
  `floating` or `range`, `Vulnerable`. A row `whyNotRemovable` refuses keeps a muted, empty check mark
  (`selectable={false}`) and no uninstall action; Enter still shows its details. The Installed tab counts the
  listed packages (no number while loading or at zero; All Projects once every project answered).
- **Two selections.** The current row is the tab's own state (click or Enter, `aria-current`); the details pane
  of P5.7 will read it. The bulk set is `useBulkSelection` over composite row ids of project path and package id (Space, Ctrl/Cmd+click or the
  check mark, `aria-selected`); a row that cannot be uninstalled (central, implicit, props, unresolved,
  unsupported) is not added, and the reason is announced.
- **Bulk flow.** The `Toolbar` holds `select-all-button` (every removable row the filter shows; pressed again it
  clears) at the left and `uninstall-selected-button` with the count at the list's right edge (`nuiget-toolbar-end`,
  P9.fix-4; the Updates toolbars place `update-all-button` the same way). The `ConfirmDialog` lists exactly the packages, under
  their project's name; Confirm sends `ops/bulkRemove` for one project or `ops/bulkRemoveAllProjects` with the
  project names, closes the dialog and empties the sent part of the set. The rows are busy from the request on
  (ops slice, N61), and leave only with the host's next list: nothing is removed by guessing, so a failed package
  of a `partial` batch stays where it is. The shell announces an outcome once, on the surface that asked for it (UX-P4.6) or whose row menu ran it
  (UX-P4.fix-11); a single success the host started with no surface to name is said in the status bar (UX-P4.7). The transitive banner's Restore is an `ops/restore` the main panel
  asked for (UX-P4.fix-10): it says the outcome in the words of a single operation ("Restored App", "Restored 2 projects"),
  and while `restoringProjects` (the ops slice) holds the project the Transitive group shows its bar and spinner; the
  summary toast stays.
- **Filter modes.** `@installed <text>` filters by id; `@vulnerable` keeps the direct and transitive rows known
  vulnerable (`vulnerabilityOf`, `src/webview/shared/installed/rules.ts`), says that the data is not there yet until both
  slices' metadata first settled, then shows one warning banner when any part is unknown (never "No vulnerable
  packages."), opens the Transitive group while a vulnerable transitive row is known (a toggle under the filter is local),
  and the Installed tab's vulnerability badge counts the same rows; the tab carries `data-pending` until the first settle
  (UX-P5.1a).
- **Transitive.** A collapsed level-1 `transitive` group row after every other group; the list is prefetched after the
  installed list, so the row reads `Transitive packages` with the target framework as a badge and the count badge at its end, or, for several
  frameworks, holds a level-2 `transitive-<tfm>` group row per framework. `TransitiveSection.tsx` and
  `AllProjectsTransitiveSection.tsx` build these rows and their messages for `InstalledTab`; the aggregation is in
  `transitiveAggregate.ts`. Comfortable rows with the icon, authors and Verified mark of the lite metadata, no description
  and a muted check mark (a transitive row is current, never selected); a row opens `TransitiveDetails`. A Restore banner
  (`transitive-restore-banner`) above the tree when the assets file is missing, in one element shape with the bar beside it so a
  focused Restore keeps the focus while the restore runs; when the banner leaves with the focus on it, `useRestoreBannerFocus`
  hands the focus to the Transitive group row (`focusListRow`, UX-P4.fix-16). Both leaves, that banner and the details pane's
  Uninstall (`useUninstallFocus`, by `restoreFocus` from the pane, UX-P5.fix-34), run through `useLeaveFocus`
  (`src/webview/main/useLeaveFocus.ts`). A central change loses no element: the webview's focused element goes to `<body>` when VS Code's modal takes the
  focus, so `useCentralChangeFocus` (`src/webview/main/features/updates/`, called once in `MainShell.tsx` with `useCentralChange`'s
  `asking`) keeps the control active when the ask opens and, once the ask has ended and the document has the focus, gives it back through
  `restoreFocus` (the control, else the nearest list's active row), never through `useLeaveFocus` (UX-P6.fix-7). A row's actions menu, where
  the webview asks nothing, is owned by `useRowMenuFocus` (`src/webview/shared/useRowMenuFocus.ts`), which holds the listeners for both: a
  `contextmenu` (document, capture) whose target lies inside a row's `.nuiget-row[data-vscode-context]` keeps that target, and every window
  `focus` that finds the focus nowhere and the document focused gives the row back through `restoreFocus`, whatever the menu's item opened; the
  debt ends on the next pointer or key press in the document or when the focus is found on another element (UX-P7.fix-1). `useCentralChangeFocus`
  runs its settle after each window `focus` through it, and the side bar's `SidebarView` mounts it too, its search box claim (SB14) yielding
  while a debt is owed (the predicate `useRowMenuFocus` returns, `menuOwed` in `SidebarView`), so the row comes first whichever listener
  runs first (UX-P7.fix-3). The banner's Restore and the header's Restore Packages
  (`RestoreButton`) start a restore through one hook, `useRestore`, which leaves out a project whose restore is queued or running (UX-P5.8); the group's 2 px progress bar, empty state
  and inline error stand there too (`transitive-progress`, `transitive-empty`, `transitive-error`). The tab's own cells follow the same order: one bar for both loads (`installed-progress`), banners and the empty state above the tree; under All Projects a project's action-less sentence is a message leaf of its group (`ListboxGroups.isMessage`) and its error a banner above the tree. In All Projects the main panel asks the
  aggregate once the projects' lists answered, without a click (the side bar only when the group is opened); the group row
  shows its row count once the stream answers (`k of N` under `@vulnerable` once the view has first settled), and its rows carry an `N projects` badge whose title names each project's roots.

### Updates feature (main and sidebar)

The Consolidate tab (`features/updates/ConsolidateTab.tsx`, F3, UX-P5.3b) is the shell's third tab, appended by
`MainTabs` while the session shows All Projects (a kept `consolidate` tab reads as Installed elsewhere, derived in the
shell, never written). It is one flat `Listbox` (`consolidate-list`) over `versionDrift` of the `allProjects` slice, a
comfortable row per drifting package with "N versions in M projects"; the tab's count is the number of entries once the
fan-out is ready, whatever was not compared. Its states are the bar `consolidate-progress`, the error
`consolidate-error`, the warning `consolidate-incomplete-banner` for the projects not compared and the empty state
`consolidate-empty` only for a complete comparison. A press or Enter selects a row (origin `consolidate`, `projectPath` `null`,
never stale; `known.verified` true when any referencing project's lite entry in the `allProjects` slice says so, fixed at the
press, UX-P5.fix-19) and the details pane shows it (`features/details/ConsolidateDetails.tsx`, UX-P5.3c): `useConsolidation` finds the
live drift entry and, once the fan-out is ready and the versions are listed, offers the default target (the first listed
version `inUse` by `sameVersion`, else the newest) through the slice's `offerVersion`, which keeps the first offer for the
selection object, so `package/metadata` is asked once, for it; on a versions failure or an empty list the slice shows the
selection's version, and so it does when the pane offers `null` because no default will come (the projects read with the package
no longer drifting, or their load failed): a later default still replaces that `null` once (UX-P5.fix-15).
`DetailsPane` keeps one header, one version selector and one tab strip, and swaps in Consolidate... with
its reasons, the "(in use)" marks and the Projects lead block of `DetailsInfo` (in the loaded state the lead is the info box's first child and shares the facts' value column, DS-ALIGN-1 pane, UX-P5.fix-32); the confirmation's lines and the
`ops/bulkUpdateAllProjects` payload are one `consolidationUpdates` value, held references never in it. A row's menu is the
transitive row's (Copy Package ID, View Package Details).

`src/webview/main/features/updates` is the Updates tab (P5.5), handed to the shell as
`updates={view => <UpdatesTab {...view} />}`; the shell shows the count on the tab only when the answer is
complete (not while loading, not with `sourcesUnavailable`, never `0`).

- **List.** The single project is one grouped, multi-selectable tree (`updates-list`, D48, UX-P3.1a): the `direct`
  group row (`group-row-direct`, "Direct packages") with its count (`k of N` under a filter), collapsible, over the
  `updates` slice's rows, keyed `rowId(projectPath, id)` as the Installed tab's and sorted by id; the bulk set is
  `useBulkSelection`'s, a subset of the shown, non-central, non-busy updates that resets on a project change. A row
  shows its icon, authors and the Verified mark from the answer (P9.4; in All Projects the `icons` chunk when a row carries no icon),
  `installed → latest` with the new version marked (`nextVersion`), the `CPM` badge, and `row-action-update` per
  row. A project with no packages says "No packages installed.", not "No updates available.". Every row of a bulk
  update stays busy until it ends: the ops slice keeps the union of the projects and packages an operation
  reported, so a per-step report does not drop the others. Ctrl+Enter (Cmd+Enter) or the button sends
  `ops/update` with the row's `sourceUrl`; the row is busy from the request on and leaves with the host's next
  list. `@updates <text>` filters by id.
- **Bulk flow.** `select-all-button` and `update-all-button` ("Update All (n)" or "Update Selected (n)"; "Update All" without a count while the list is not known, its title saying why, by the one rule of `src/webview/shared/updates/updateAll.ts` that the tab badge, both main toolbars and the sidebar's Update All read, UX-P3.11) take the rows
  that `updateCandidates` (`src/webview/shared/installed/rules.ts`, both surfaces' one rule, UX-P3.7d) admits: installed and
  resolvable, not `central`, not busy, not an unsupported project's; `UpdateAllDialog` (`src/webview/shared/updates/`, the sidebar's body too) lists `id: from → to` and Confirm sends `ops/bulkUpdate`.
- **Centrally managed packages.** Enter or the button on a package whose version `Directory.Packages.props` sets
  calls `central.ask({ kind: 'update', … })` (both the single project and All Projects): VS Code's modal, through
  `cpm/confirm`, lists the projects the central version applies to, and a confirmation sends `ops/update`; Space announces that the package cannot join a bulk update (N76).
- **Unknown is not empty.** `sourcesUnavailable` is a warning banner with Retry over the list
  (`updates-unavailable-banner`); when no row came back the banner is the cell's one message (no list, no sentence:
  `sourcesUnavailable` cannot tell a partial answer from none; UX-P3.1b), and only the All Projects leaf of a project says
  "The updates could not be checked."; "No updates available." only follows a complete answer. In All Projects the tab is `AllProjectsUpdates` (P5.9, UX-P3.1b): one
  tree over the `allProjects/updates` stream, a group row per project (`group-row-project-<name>`, ids from
  `shared/allProjects/folderGroups.tsx`'s `projectGroupIds`, as the Installed tab's) under a group row per workspace
  folder when there are two or more; a project's action-less sentence (no updates, nothing installed, unknown, an
  unsupported project before its read-only rows) is a message leaf of its group, a failed check a banner with Retry
  above the tree (`updates-error-<name>`); the bulk set is `useBulkSelection`'s with row ids; one banner over the tree
  when a source could not be checked, and Update all as one `ops/bulkUpdateAllProjects` listing the packages under
  their project; the tab count is the sum once every listed project has answered.
- **State cells (UX-P3.1b).** The tab draws its own 2 px bar over the list area's top edge while the list loads or asks
  again (`updates-progress`; under Browse the Refresh button's busy state is the cue, UX-P3.10), three skeleton rows on a first load, the
  empty state `updates-empty` ("No packages installed." or "No updates available.") and the inline error
  `updates-error` with Retry; a host's reason ends as one sentence (`sentence`, `src/webview/shared/updates/sentence.ts`, UX-P3.7d), and every read that failed says so in one form, `failure(what, verb, reason?)` beside it: "The <what> could not be <verb>: <reason>." with the host's reason as written, or without it when there is none (UX-P3.11).

The sidebar's `UpdatesSection` (`src/webview/sidebar`) reads the same slice: compact rows in
`sidebar-updates-list` under `section-header-updates`, the count only when known, Ctrl+Enter and the row button
update (Enter opens the row in the main panel, Delete asks before it uninstalls; UX-P4.2b), a centrally managed package is announced and has no row button, the banner is
`sidebar-updates-unavailable` and the empty state `sidebar-updates-empty`. The sidebar's search box filters the
Installed section only; its search modes are P5.6's.

### Search feature (main and sidebar)

Both surfaces use one combobox, `shared/search/SearchBox.tsx`: typing `@` lists the filter prefixes the surface
offers, and quick-search suggestions use the same list. ArrowUp/ArrowDown move through the options with focus kept in
the box (`aria-activedescendant`), Enter or Tab takes the active option, Escape closes the list, then clears the box,
then leaves it. The list belongs to the box and is no layer of `primitives/layers.ts`: focus never moves into it, which
is why it is not a dialog. With no list open under the box Ctrl+ArrowDown (Cmd+ArrowDown) calls `onFocusList`: the
main shell runs `focusList` on `browse-list` while browsing, else on the visible tab's `updates-list` or
`installed-list`; the sidebar on `sidebar-browse-list`, else `sidebar-installed-list` and then `sidebar-updates-list`.
The way back is each list's `onExitUp`, which calls the shell's `focusSearch` (`ListView`, `BrowseView` and the sidebar
lists' prop). The box's `hint` names these hidden keys in a visually hidden span the input names with
`aria-describedby` (A18, UX-P4.3).

- **Main panel.** Plain text is a browse search: `BrowseList` (`browse-list`) takes the place of the tab bar and
  lists the results as the 1.x card (P9.6): the icon (`PackageRowIcon`, the `package` tile when no `data:` URI),
  the version with the downloads (`Row.meta`), authors with the Verified mark, the description line and the
  Installed badge. Ctrl+Enter on a row installs its version through the shell's `useInstallAction` (`BrowseView.install`); a new text whose results lack
  the current row clears the pane. Since UX-P5.fix-43 the row carries one end-slot action, the side bar's forms: Install through the same install
  action, Uninstall at once on an installed removable row, the actions menu (`openRowMenu`) under All Projects; Delete on an installed row asks
  through the shell's one confirmation (`BrowseView.uninstall`). The details of a Browse selection read the search slice's row by id and source
  first and the selection's `known` facts as the fallback (`DetailsInfo`), so a row made current on first rows shows the Verified mark and the
  downloads the answer adds, without a new selection. `useSearchTyping` owns the timers by `searchDebounceMode`: `quicksearch` asks for suggestions
  150 ms after the last key from two characters on while the box has focus, `full` searches 300 ms after the last
  key, and `off` runs nothing while typing; Enter always searches at once. The sidebar ignores the setting: it
  searches 300 ms after the last key in every mode, as 1.x did. The main panel's search feature enables `config` and `sources` on mount,
  so the main panel's start requests are `session/get`, `projects/list`, `config/get`, `layout/get` (the kept split, P9.7) and one `perf/mark`
  (`webviewReady`, N81), with `sources/list` after the first snapshot; the sidebar's set is `session/get`,
  `projects/list`, `config/get` (once, for `workbench.tree.indent`) and the same mark.
  Picking a suggestion and `ui/navigateToPackage` fill the box with the id and search for it exactly; the package
  found becomes the current row. A navigation that names a version (View details of a sidebar row) carries it in
  the search slice (`version`), and the details select that version rather than the latest found (P7.5a). Leaving browse clears the search and cancels its request.
  The suggestions are grouped per source in the order the answer names them, under a header when two or more
  sources answered (`role="group"`); while the first answer is on its way a disabled `Searching...` row shows, and later
  answers replace the list in place (P9.6). ArrowRight on a suggestion asks `package/versions` of the suggestion's
  source under the committed prerelease flag and shows its five newest versions under a `‹ <id>` header; ArrowLeft
  goes back, Enter on a version shows the details at that version. Ctrl+Enter installs the highlighted suggestion's
  newest version (one `package/versions` ask) or the highlighted version through the shell's `useInstallAction` (`SearchTypingInput.install`), which refuses
  first, and says why, without a single listed project or for an installed package.
- **Sidebar.** `@installed <text>` and `@updates <text>` show that section alone, filtered; any other text (also
  `@vulnerable`) is a browse search, 300 ms after the last key from two characters on, or at once on Enter.
  `BrowseResults` (`sidebar-browse-list`) lists compact rows; Ctrl+Enter or the row's button installs the version found
  into the committed project with the row's `sourceUrl`. An installed package and a surface without a single project
  install nothing and say why; an installed package of the committed project has an Uninstall button, which uninstalls it through `usePackageRows().uninstall`, and
  Delete asks first through `askUninstall` (`whyNotRemovable` first in both; UX-P4.2b); under All Projects a package installed
  in every project has "Uninstall..." and the others "Install...", both opening the actions menu, and Delete writes nothing
  (UX-P3.8). Each list shows its 2 px bar in the pane that loads: `sidebar-browse-progress` alone on a first search and over
  the kept rows while it asks again, `sidebar-installed-progress` over the Installed pane and `sidebar-updates-progress` over the
  Updates pane on a first load and a revalidation; a pane header's spinner shows on a first load only, a revalidation being the
  pane's bar alone with the rows kept and the list `aria-busy` (UX-P3.10). The Updates pane's failed check is
  `sidebar-updates-error`, and an unsupported project's `sidebar-updates-unsupported` banner shows in `@updates` mode, above the
  read-only rows or alone when the project lists no package; under the view's banner such a pane says "Updates cannot be checked for this project."
  (UX-P3.10). `sidebar-browse-empty` and `sidebar-browse-error` mark the other Browse cells. The sidebar asks no suggestions; it enables the sources slice (`sources/list`, then `sources/health` and the sources invalidations) to name the active source on its `sidebar-source` header line, and asks `config/get` once, for `workbench.tree.indent` (UX-P3.7b). Its pane headers show no count badge at 0 and `k of N` while a filter is on (`directCount`, `src/webview/shared/counts.ts`); an All Projects project header carries the provisional badge (`sidebar-installed-provisional-<name>`); a filter mode opens its section without writing the kept layout.
  Installed and Updates rows are sorted by id, as the main panel's (P9.10), and an update row passes `nextVersion`.
  Update All in the Updates header (`sidebar-update-all-button`, an arrow `IconButton` beside the count) opens a
  `UpdateAllDialog`, the main panel's body, that lists the updates (per project under All Projects) and sends `ops/bulkUpdate`, or one
  `ops/bulkUpdateAllProjects`; it takes the rows of `updateCandidates`, the main panel's rule (installed and
  resolvable, not `central` (N76), not busy, not an unsupported project's; UX-P3.7d). The project rows of both All Projects trees carry no tooltip (UX-P3.7c, UX-P3.7d).
  The Installed and Updates headers take VS Code's side-bar section colours (`--nuiget-color-section-header-*`), rows
  start where the section title does, and an All Projects project is a tree level in normal case: `SidebarView`
  writes `ExtensionConfig.treeIndent` (`workbench.tree.indent`) as `--nuiget-tree-indent` on its root; in both
  trees a compact row's wrapper `data-level` sets `--nuiget-row-indent` (the primitive's compact modifiers; the Installed tree since
  UX-P3.7c, the Updates tree since UX-P3.7d).

### Details feature (main)

`features/details/DetailsPane.tsx` renders the selection of the `details` slice (a `transitive` selection as
`TransitiveDetails`: the id with a Transitive badge, Version, Authors with the Verified mark, Required by per framework or
per project, nothing asked of the feeds; in a single project one Install at the row's own version through the pane's install
path, `useInstallAction`, the CPM preview first and the pane's own ask cancelled with the selection; read-only under All
Projects, UX-P5.6); the Installed, Updates and browse
lists call `select()` when the user makes a row current (and the browse list after a navigation), never when a list
resets its own row, so the stale-selection rule can keep the pane; the one exception is Browse, whose selection is never
stale: a new text whose results lack the current row clears it. The header shows the installed version with
Uninstall (`whyNotRemovable` decides) and the version selector (`version-selector`, newest first, `(installed)`, and since
UX-P5.2b `(vulnerable)` on a version `package/versions` names in `vulnerableVersions`, which the details slice exposes as
`DetailsState.vulnerableVersions`; absent marks nothing, `versionOption` in `DetailsPane.tsx`
marked; since UX-P5.fix-42 it renders the newest `VERSION_BOUND` (50) versions plus, in list order, the pinned installed, chosen
and in-use versions beyond them (`boundedVersions`), and ends with a Show All option (value `""`) that the pane handles
itself, widening the list for the shown selection, and never passes to the store; every rule, Install, Update, Downgrade and
Consolidate, reads the full `package/versions` list) with one primary button (`install-update-button`), both rows one grid (`nuiget-details-actions`: label, value,
action, so Uninstall and Update share their left edge; P9.fix-5): Install when the package is not installed in the target
project, otherwise Update or Downgrade by the order of the host's list (no comparator in the webview; a version missing
from the list says Update). The target is the committed project for a browse row and the row's own project otherwise;
without a single project, while stale, for a floating or ranged reference or an unresolved one, the button is
disabled with the reason. Every install of the main panel goes through the shell's one `useInstallAction` (P9.6), and every `ops/install` of the main panel names its version: `useInstallAction` sends it, or `useCentralChange` once `cpm/confirm` confirmed a request `useInstallAction` asked. It refuses without a single project, while the project's list has not answered (CPM unknown), for an installed package or a busy one, and while another central change is asked (one ask at a time, X53); into a CPM project it hands the install to the shell's owner with `kind: 'install'` (every install control waits): `cpm/confirm` answers true without a modal when there is no central entry, else VS Code's modal asks, and a confirmation runs `ops/install`; an error installs nothing (N77, UX-P5.11b). `install()` returns the cancel of its own ask: the pane keeps the one it started and cancels it when the selection changes or the pane goes away, never a Browse row's or the search box's ask. A centrally managed package asks the shell's owner (`central.ask`), which asks `cpm/confirm`: VS Code's modal lists the projects the central version applies to and a confirmation runs `ops/update` (UX-P5.11b); a row with a `VersionOverride` updates in its project alone (no preview, N74); a central row uninstalls directly and the pane says that the central entry stays. Busy follows
`isPackageBusy`.

The Details tab (P9.8) opens, for a deprecated version, with the deprecation notice (`details-deprecation`, UX-P5.2b): the
warning banner of `deprecationSentence` (`shared/installed/rules.ts`, the one mapping of the notice and the rows' Deprecated
badge) with Find Alternative (the details view's `find`) when the source names an alternate, and the source's message as
plain text; advisory lines draw their severity's glyph and problems colour (`severityLevel`, as the row badge). It then shows
the description, then Version, Author(s) with the Verified mark, License, Downloads,
Package size (the resolver's HEAD of the answering source's flat container), Date published, Project URL and Report
abuse (a nuget.org source only); the Verified mark and Downloads come from the row through `DetailsSelection.known`
when the registration does not say them. Vulnerabilities show their severity in words with an icon; dependencies are
one `SectionHeader` (level 4) per target framework named with its count, all collapsed at first (the pane keys
`DetailsInfo` by package and version). The header of the pane is fixed and the tab panel scrolls. In a single project of
a workspace with several, a browse row not installed there offers Install in projects… (`multi-install-button`): the
`MultiInstallDialog` then streams `allProjects/installed` itself with the slice's reducer (the slice stays idle outside
All Projects) and keeps the N76 per-project `cpm/preview`. Details from the local package cache are marked
offline, saying whether a source is down (`sources/health`) or no source knows the version. An empty version list of a
local source says that it cannot be listed. The README tab renders with `features/details/markdown.ts` (main panel
only: its module-level imports would otherwise reach the sidebar bundle): marked with highlight.js (token classes
prefixed `nuiget-hljs-`, coloured by the `--nuiget-color-syntax-*` tokens), then DOMPurify without `<style>`, `style`,
form elements or `<button>`. Copy buttons are added to the sanitized DOM afterwards, a list item whose only content is a
link is marked (`markLinkItems`) so its link stands on a 24 px line, and every image is fetched by the
host (`readme/image`, `http:` URLs of known hosts upgraded first, four at a time, cancelled with the selection); an
image the host cannot fetch is replaced by its alt text, because the CSP's `img-src` allows `data:` only.
The README's typography (headings on the type ramp, underlined links, inline code, tables, block quotes, lists, rules) is
`main.css` on tokens (`--nuiget-color-table-*`, `--nuiget-color-blockquote-*`); the README block is the tab's scroller. A copy button holds a copy and a check icon (built with
`createElementNS`, no React) and the language label; a click writes the code with `navigator.clipboard`, else asks the
host (`ui/copyToClipboard`), then the button shows the check and "Copied" for `COPIED_MS` and the live region says so
(P9.8).

The main
panel's Installed, Transitive and Browse rows carry `DeprecationBadge` (`src/webview/shared/installed/DeprecationBadge.tsx`) from their lite
entry or search row, and an Updates row (single project and All Projects) carries `VulnerabilityBadge`
(`src/webview/shared/installed/VulnerabilityBadge.tsx`) for its installed version from the slices' lite metadata, only when the
entry's version equals the row's `installedVersion` (`liteOfInstalled`); no Updates file asks a request for it. Since UX-P5.4 the
side bar's compact rows carry the same two components in the same mapping (`useRowLite` in `src/webview/sidebar/packageRows.tsx`:
the selected project's map, or under All Projects the row's project's): an Installed row CPM, the severity, Deprecated; an Updates row
the installed version's severity; a Browse row Deprecated from its search row. In a list of at most 250 px a compact row keeps its
severity badge and hides its other label badges (`primitives.css`). `SettleMark` (`src/webview/sidebar/SettleMark.tsx`) is the side
bar's settle truth for the capture harness, the Installed tab's `data-pending` form: pending from the list's answer until its lite
metadata first settled for that view, latched per view.

### Sources feature (main)

`features/sources/SourcesControl.tsx` is the source part of the header: the selector (`source-selector`, All Sources
and every enabled source by name, the session's URL kept as an option when it is not listed, disabled until the list
is known; a choice is `session/set { selectedSource }`) and the gear (`source-settings`) that opens
`SourceSettingsDialog` (`source-settings-modal`), which `ui/openSourceSettings` opens too. The dialog lists every
source (`source-row-<name>`) with an enable checkbox named by the source and described by its URL and the config file
that declares it (by its label), and Remove (`source-row-remove-<name>`), which asks in one `ConfirmDialog` stacked over
the dialog (interaction model §5). The list's cells are a progress bar over the top while it loads or refreshes (the rows
kept, the list `aria-busy`), "No package sources." and an inline error with Retry above the kept list (UX-P3.6). Add Source... switches the dialog to a form (`add-source-panel`): the
config file (`sources/configFiles`, nearest first), URL, name, and credentials (password encryption on Windows only);
an `http:` URL needs the insecure option, which SDK 10 requires. Focus moves to the URL field when the form opens and
back to Add Source... when it closes.

The host answers `sources/list`, `sources/refresh` and the four mutations with each source's `configFile`:
`Catalog.sources(dir, signal, { configFiles: true })` attributes the cached listing at read time with `withConfigFiles`
over the directory's `FeedContext` (`forDirectory`, which walks the config chain only when no computation has
registered it). The cached `sources:<dir>` value stays the plain listing, so activation and the session's reconcile,
which ask without the flag, never walk the chain. `computeInstalled` registers its own pending walk with `FeedContexts`
before awaiting it, so a directory read meanwhile joins that walk; `sources/list` before `installed/get` for the same
directory still walks twice (N72, P6.2). Without a chain the listing comes back unattributed and the remove
confirmation says the source goes from the nearest config file.

### All Projects (main)

With All Projects committed, the Installed and Updates tabs show one tree each, a group row per project
(`projectGroupIds` of `shared/allProjects/folderGroups.tsx`) under a group row per workspace folder when there are two or
more (`groupByFolder`; UX-P2.1d, UX-P3.1b). An unsupported project keeps its group row in its folder, with an `Unsupported` badge and its reason as a
message leaf ("Unsupported project: <message>."), its rows read-only; a project whose SDK is below 10 lists its packages read-only (D13), the other reasons
have no packages and show no list. The Installed tab's Transitive group row aggregates `allProjects/transitive`, asked
once the projects' lists answered (UX-P5.1a): one row per lower-cased id and version, with each project's top-level roots ("no traceable top-level package"
for none) and Restore for the projects not restored. In the details pane an installed or update row changes its own
project; a search result offers Install…, whose dialog (`MultiInstallDialog`) shows where the package is installed and
sends `ops/bulkInstall` for the projects picked. A bulk install shows no preview, so the dialog asks `cpm/preview` for
each Central Package Management project when it opens (one after the other, aborted on close) and a project whose
answer is a preview or an error cannot be picked ("centrally managed: install it from the project to see the
preview", "preview failed"); Install waits for the answers (N76, P7.5a). The row menu's install (`runRowAction` in `src/host/rowMenu.ts`) does the same
after its project pick and names the projects it left out. The Updates tab is `AllProjectsUpdates` (see "Updates feature").
`touchedBy` keeps the flat cross product of projects and packages for the all-projects bulk requests, as the host's
`ops/progress` does.

### Two-surface harness

`src/test/harness` tests what the two surfaces do together, on the 2.0 protocol
(`npx vitest run --project integration src/test/harness`; part of `npm test`).

- **Composition.** `createHarness` (`harness.ts`) runs the real composition root through `activateWith` over
  the `vscode` mock, with a scratch workspace of real project files. The surfaces are the real `SidebarHost`
  and `MainPanelHost`; nothing builds `HostServices` by hand. The main panel gets a panel that reports its
  disposal once.
- **Fake dotnet.** `fakeDotnet.ts` is the injected `spawn`: no process starts. It answers `--version`,
  `nuget list source` (per working directory) and `nuget config paths`, and it makes `package add` and
  `package remove` real by editing the project file on disk, so the inspector reads back what an operation
  did; on a Central Package Management project `package add --version` writes the central version into the governing
  `Directory.Packages.props` and leaves a versionless reference in the project, and `package add` without a version
  changes nothing (the probe rows of `src/core/cli/__fixtures__/sdk-probes/10.0.401.json`). `msbuild` answers from the
  project files (properties and `PackageReference`/`PackageVersion` items in the probe's JSON shapes) only under
  `createHarness({ evaluate: true })`; otherwise it prints nothing, every evaluation fails and the lists stay
  provisional (P6.4b). A scenario can hold the calls that match a predicate and release them later. A computation of
  `installed/get` can be held at `nuget config paths` only: the SDK probe is cached per directory after its
  first answer, and a result that the coordinator has cached is answered without any call. Such a hold holds the answer: the
  provisional chunk is already out (ADR-009 d.3, UX-P5.0a).
- **Fake feed.** `fakeFeed.ts` is the injected `transport` (a `FakeTransport` over a scripted handler): the service
  index, search, registration and flat container of `SHARED_FEED` and `PRIVATE_FEED`, answered from what a scenario
  `publish`es; `down` fails every request. No request reaches the network, and the real health monitor runs over it.
- **Fake webview.** `FakeWebview.ts` records every envelope and keeps a small client model. Its eight rules
  are the ones the message bus and store of the webviews implement (ADR-001, ADR-002, ADR-008; "Message bus
  and store slices" above):
  1. On start it asks `session/get` and `projects/list`. A snapshot (from a `session/get` or `session/set`
     response or a `session/changed` event) is applied only when its `rev` is above the last applied one.
  2. `projects/changed` and the `projects/list` response replace the project list.
  3. When the applied snapshot selects another real project, it asks `installed/get` for it, and asks again
     when `resources/invalidated` names that project's key in `keys`. In all-projects mode it asks
     `allProjects/installed` instead, again when the event names `projects` or any `installed:` key, and
     keeps the `project` chunks by project path. The mode is entered by `showAllProjects()` or by an applied
     snapshot that selects All Projects; a mode a snapshot entered is left by a snapshot that selects anything else,
     which cancels the stream and drops its chunks, as the slice's reset does (P5.9).
  4. The latest request wins per slot (`session`, `projects`, `installed`, `allProjects`): a response or
     chunk of an earlier request of that slot is recorded and not applied.
  5. Progress, chunks, `ops/completed` and terminal responses are recorded; a request without a terminal
     response is pending.
  6. Every envelope is kept verbatim; other events are recorded only.
  7. An ok response of the `projects`, `installed` or `updates` slot carries `generation`; it is applied only when
     that generation is not below the one the latest `resources/invalidated` event listed for its key (`projects`,
     `installed:<path>`, `updates:<path>|…`); a lower one is recorded and not applied. Rule 4 is unchanged; chunks
     are never compared with a generation.
  8. `checkUpdates` asks `updates/get` for the selected project; once asked, the model asks again when
     `resources/invalidated` names that `updates:` key and when an applied snapshot of the same project carries
     another `includePrerelease`. Every `sources/health` payload is kept.

  The webview slices go beyond this model in named places (P5.2, from the P3 phase review): `useResource` asks once
  more after an ok answer that rule 7 would discard, and a second out-of-date answer for the same listing ends as an
  error (`store/useResource.ts`), where the model only records it; the `search`, `details`, `sources` and `config`
  slices and the `transitive` and `updates` streams of `allProjects` are not modelled at all. Those rules are tested in
  the slices' own tests under `src/webview/shared/store`; the harness proves the host side and the rules above.
- **Driver.** `resolve`, `dispose`, `selectProject`, `toggle`, `operate`, `refresh`, `request`, `cancel`,
  `showAllProjects`, `command`, the `files` verbs (an edit on disk plus the file watcher's event), `advance`
  and `settle`. `expectState` waits until every visible surface equals the host and the host equals the
  expected literals, then checks that every request has exactly one terminal response and that no surface
  was answered for a request it did not send (ADR-007).
- **Timers.** `setTimeout` and `clearTimeout` are fake once the root is ready, for the watcher debounces;
  microtasks, `setImmediate` and file I/O are real. A scenario advances the clock or waits for a condition;
  it does not sleep.
- **Scenarios** (`scenarios.test.ts`): `A→B→A ordering`, `full/scoped/watcher invalidation both orders` (six
  orderings), `queue saturation + exception after admission`, `project deletion mid-request`, `shared query
  with one subscriber cancelling`, `surface disposed with pending ops`, `central version change affecting
  several projects`, `generation on responses`, since P3.4 `sidebar: uninstall then watcher invalidation
  converges`, and since P5.4 `bulk remove partial failure reconciles` (a bulk uninstall of three where one
  removal fails: the batch is `partial`, the failed package stays in the file and on both surfaces, nothing is
  removed by guessing, the credential in the error output does not reach the outcome, the project is restored
  once, and the operation's invalidation names only the packages that went), since P4.9b `updates converge across
  surfaces` (one computation for both surfaces, both ask again after an update) and `sources unreachable shows
  banner not empty`, and since P5.5 `prerelease toggle re-checks updates` (a toggle on either surface makes both
  ask under the new flag, and back). The UX plan added: a queued menu operation marking its row busy and a
  row-menu outcome naming its surface (UX-P2.9b, UX-P4.fix-11), sidebar Enter opening the row's own tab (UX-P4.2b), N86,
  X7, N73, a surface that joins a running computation getting its provisional rows (UX-P5.0a), a central update reaching
  both projects authoritative, `consolidate to the lower version in use` (UX-P5.fix-18), a late All Projects chunk
  discarded, enrichment and the Browse rows before it (UX-P5.9a), the vulnerability load's deadline and re-ask
  (UX-P5.fix-13), the empty project's update list (UX-P3.fix-23), `package/sourceMapping` through the real host
  (UX-P6.fix-3) and rule 7; `scenarios.test.ts` is the list.

### Coexistence of 1.x and 2.0

There is one entry set since the flip (P8.1), and the 1.x code was deleted at P8.2b: `node esbuild.mjs` builds
`src/extension.ts` into `dist/extension.js`, `src/webview/main/index.tsx` into `dist/webview.js` and
`src/webview/sidebar/index.tsx` into `dist/sidebar.js`; `npm run watch` and the launch configuration "Run
Extension" use the same entries.

### Shared tooling

These parts are the current truth for the build, test and release pipeline.

- **Type-checking.** `npm run check-types` runs three programs: `tsconfig.json` (the extension and webviews,
  against Node 20 declarations through the `@types-host/node` alias, see ADR-000), `tsconfig.test.json` (Mocha
  end-to-end and ExTester UI suites) and `tsconfig.vitest.json` (every Vitest test and benchmark and the shared
  test helpers under `src/test`, against Node 24 declarations).
- **Linting.** `npm run lint` covers `src`, `scripts`, `esbuild.mjs` and the root configuration files.
- **Unit tests.** Vitest projects `backend` (`src/core`, `src/protocol`, `src/host`, `src/extension.test.ts`, `src/extension.credentials.test.ts`,
  `src/test/lint`), `frontend` (`src/webview`) and `integration` (the two-surface harness in `src/test/harness`,
  described below). Coverage has global thresholds, a separate
  floor for `src/webview/**` and a floor of 85 % of the lines for `src/core/**`. `node --test scripts/hooks` tests the guard hook.
- **Benchmarks.** Every `src/**/*.bench.ts`: the 2.0 benchmarks sit next to the modules they measure (plan decision
  D8, P8.2a; the list is in `benchmarks/README.md`), with the runner helper `src/test/benchmarks/benchmark.ts`. `npm run bench` runs them, `npm run
  bench:save` rewrites `benchmarks/baseline.json` and `npm run bench:compare` compares a run with it. The CI
  job `Benchmark (informational)` compares on its own hardware and never fails the pipeline.
- **Bundle size.** `node esbuild.mjs --production --analyze` fails when a bundle exceeds its ceiling. Metafiles go
  to `out/esbuild/`. Each ceiling is a measured size (`node20`/`chrome122`) plus 8,192 B, rounded up to 1,024 B: the extension's
  measured at UX-P7.3, the webview's and the sidebar's at UX-P7.fix-20 with the versions of a dependency group (Dependabot pull
  request 1 at 5ada0454). They are checked only under `--production --analyze`, which CI runs in the `E2E` build step (sizes in the job summary) and
  the `Build & Package` job.
- **Dotnet timings.** `npm run perf:baseline` (`scripts/perf-baseline.mjs`) times the `dotnet` commands the 2.0
  extension runs: SDK probe, `nuget config paths`, cold and warm restores, and the evaluator's msbuild runs on the
  e2e project and a multi-targeted copy of it. The CI job `Perf baseline (informational)` runs it on every push;
  `docs/perf-baseline.md` holds the baseline and the tolerances P7.6 checks.
- **Documentation.** `npm run docs:check` runs `scripts/check-docs-drift.mjs`, then `npm run docs:protocol:check`
  (`docs/protocol.md` is generated from `src/protocol/messages.ts`, with a Surface column from the members' trailing
  `// main`, `// sidebar` and `// sidebar → main` markers). The drift check reads this section, the interaction
  model, the 2.0 gotchas of `.github/copilot-instructions.md` and the README: every message name of a protocol group
  must be a request or event, the request and event counts must match the maps, every `nuiget.*` name must be a
  contributed setting, command, view or context key, the README's settings and commands tables must follow the
  manifest, every module map path must exist with a row for each 2.0 module, and every path under `src/`,
  `scripts/`, `docs/` or `.github/` must exist. It reads no sizes or line counts; `src/test/lint/docs-drift.test.ts`
  holds its negative controls.
- **Regression matrix.** `docs/plans/regression-matrix.md` (P10.0a) lists every feature, state, keyboard path, command,
  menu placement and setting with the test that asserts it (`covered`), the test to write (`gap`) or the manual check a
  credentialed feed needs (`manual-credentials`). `npm run check:matrix` (`scripts/check-regression-matrix.mjs`) fails
  for a missing status, an unknown kind, a duplicate id, a cited file that does not exist or a cited title the file does
  not declare; `src/test/lint/regression-matrix.test.ts` holds its negative controls. The credential rows are covered by
  a real-SDK test against a local feed that demands Basic auth (`src/extension.credentials.test.ts`, UX-P7.19), and
  `manual-credentials` now names only an Azure Artifacts feed with a real sign-in.
- **Packaging.** `npm run package:vsix` runs `npm ci` → `check-types` → tests → lint and production build →
  `vsce package`. `npm run check:vsix` fails when the VSIX would contain anything other than `dist/*.js`,
  `dist/*.css`, `resources/`, `package.json`, `README.md`, `CHANGELOG.md` and `LICENSE`, or would lack a required
  file.
- **Continuous integration.** `.github/workflows/ci.yml` runs once per push, on every branch (a pull request's
  checks are its head's push run, and no run is made for the pull request itself; tags run nothing; UX-P7.16b), and on
  `workflow_dispatch`, whose `tier=B` adds the three lane jobs below (`negative_sha` is
  reserved for the negative control, and `hero=true` adds the Hero job); a dispatch and a push of one ref do not cancel each other, and a newer push cancels an older run of its branch but never a run on `main`. Every job installs
  with `npm ci`; actions are pinned by commit SHA.

  | Job | Needs | What it does |
  | --- | --- | --- |
  | Lint | — | `npm run lint`, the guard hook tests, then `npm run docs:check`, `npm run check:matrix`, `node scripts/check-design-tokens.mjs` and `node scripts/check-readme-images.mjs` (UX-P6.2) |
  | Test (ubuntu, windows) | — | Unit tests with .NET SDK 10 installed; coverage on ubuntu |
  | Changes | — | `node scripts/ci-changes.mjs` on the full history: `docs_only=true` only when every file changed since the merge base with `origin/main` (`git diff --no-renames`) is under `docs/plans/`; a push to `main`, a dispatch, a git error or an empty list give `false` (UX-P7.16); on a branch push it is also `true` when every file changed since the newest commit of the branch's first-parent line (at most 20 back) that its own push run of `ci.yml` fully tested is under `docs/plans/`, read through the Actions API with the job's `actions: read` (the jobs and steps of `TESTED_JOBS` concluded `success`), and then outputs `tested_sha` and `tested_run`; any unknown keeps the merge-base result (UX-P7.16c); `product_code=true` when a file under `src/` outside `src/test/` changed (a push to `main` diffed from its `before` commit), and for every case it cannot diff, which labels the UI jobs' summary of `[retry]` lines (UX-P7.13c). Not a required check: E2E and UI fail at their first step unless it succeeded |
  | E2E (VS Code 1.90.0, stable) | Changes | On a change that touches only `docs/plans/**` every step after the result check is skipped and the job reports green with "not run: the change touches only docs/plans/**" in its summary (UX-P7.16), with " since <sha> (run <id>)" when a tested commit decided it (UX-P7.16c); otherwise the production build with the ceiling check (sizes in the job summary), then the `v2-*` extension-host suite under Xvfb; log artifact per version |
  | UI shard (A, B, C) | Changes | The `ui` lane in three parallel jobs (UX-P7.16a), each with the setup below and `NUIGET_UI_SHARD`: A and B package their own VSIX (`npm run test:ui:shard`) and capture their part of the Modern UI pass, C runs the v2 suites and the central-modal suite (`npm run test:ui:v2`, UX-P7.19a) and then the classic pass; the cells are split by `uiShard` in `src/test/ui/v2/states.ts` (A the workbench exemplar and the Dark Modern cells at the default widths, B every other Modern cell and the whole tail, C the classic cells), each (surface, theme, width, look) whole; each shard prints the sha256 of its installed bundle in its `[capture] lane` header, checks its own crops and uploads `ui-screenshots-<shard>` and `ui-log-<shard>` (with `shard.json`: shard, attempt, image, runner) |
  | UI | Changes, UI shard | Fails unless `changes` succeeded and, on a change that is not docs-only, every shard job succeeded. On a change that touches only `docs/plans/**` every step after the result check is skipped, the job reports green with "not run: the change touches only docs/plans/**" in its summary (with " since <sha> (run <id>)" under UX-P7.16c) and is evidence for nothing visual (UX-P7.16); otherwise it takes each shard's newest attempt by artifact id and merges the shard artifacts with `node scripts/merge-ui-shards.mjs` under the exactly-one owner rule, writing `provenance.json` (UX-P7.16a). What the shards together do: it restores the dense workspace (SDK 10 and 8.0.425), then ExTester packages a VSIX and runs `src/test/ui/v2` under Xvfb (1920x1080), the capture suite of the named states and its classic pass, the pixel diff of every crop against its golden (`node scripts/compare-goldens.mjs`, informational: one `[diff]` line per crop in `ui-diff.txt`, the diff images under `diff/`), then `check:vsix` on that build; log artifact (`ui-output.<shard>.txt`, `ui-classic-output.txt`, `ui-merge.txt`, `ui-diff.txt`), and `ui-screenshots` on every run: the webview crops `<state>.<theme>.<width>.png` of the ready states of `src/test/ui/v2/states.ts` with their sidecars `<state>.<theme>.<width>.json` (the masks as rectangles, the tolerance, the text-metrics fingerprint; `src/test/ui/v2/golden.ts`), the window PNGs of the v2 suites, the screenshots of failed tests, `workbench.<look>.json` per pass, the theme dump in `themes/` (per pass and theme the theme file `<theme>.css` or `<theme>.modern.css` and the token record `<theme>.tokens.css` or `<theme>.modern.tokens.css`) and, from the Modern UI pass, `artboards/` (artboard A's two renders and `main-installed-single.spec.json`) and `marketing/` (the README image pool of `MARKETING_STATES`, `<name>.<theme>.<width>.png` with a sidecar, adopted into `resources/readme/` by `node scripts/check-readme-images.mjs --adopt`; the Lint job checks those images against `resources/readme/manifest.json`, UX-P6.2), and, until UX-P7.14b took the walk out of the capture suite, the UX-P6.3 hero GIF of six stills of one main panel (no push run writes `marketing/hero.gif` since). The README hero is now the Hero job's recording (UX-P7.14c): `node scripts/render-hero.mjs --recording <dir> <out.gif>` turns a whole-window recording of 1280 x 800 frames and their `frames.json` into one GIF against the storyboard: it assigns every step's delay, plays each wait's real shots over one factor, refuses a recording that breaks the timing or probe rules, and writes one full frame and delta frames over one global palette whose first entries keep the colours of the four probed surfaces of frame 1 exact, every pixel mapped to its exact nearest entry (UX-P7.14); `HERO_BUDGET` is exact (1280 x 800, 16,000 to 23,000 ms, at most 5,000,000 B), `--info <file.gif>` reads a written GIF back to the render's last line, and `node scripts/check-readme-images.mjs --adopt <marketing folder> --hero <hero folder>` adopts the hero with the pool of the same dispatch into `resources/readme/hero.gif` under the manifest's `hero` key, which names both screens (UX-P7.14c); a missing crop, a crop of a pending state, a missing state of the 2.0 set or a red `hard` measurement fails the job, and the log ends with the list of `pending` measurements; each shard's summary and the aggregate's list the `[retry]` lines (labelled ` on a product-code commit` unless `changes` decided `product_code=false`), the count of recoveries and the probe's lines apart, as do the Tier B lanes' summaries, every line labelled (UX-P7.13c) |
  | UI matrix (two per theme) | — | `workflow_dispatch` with `tier=B` only: one part of the Tier B shard of one of six themes (every ready state at its surface's three widths, Modern UI), split by (surface, width) so every (surface, width) stays in one job: part 1 the main panel below its widest width, part 2 the main panel at its widest width and the side bar (`NUIGET_UI_PART`); VS Code maximized under a window manager (fluxbox inside `xvfb-run`); `ui-screenshots-<theme>-<part>`, `ui-log-<theme>-<part>` |
  | UI floor (1.90.0) | — | `workflow_dispatch` with `tier=B` only: every Tier A theme and width on VS Code 1.90.0 (Chromium 122) in the classic look; `ui-screenshots-floor`, `ui-log-floor` |
  | UI macOS (modern), UI macOS (classic) | — | `workflow_dispatch` with `tier=B` only: the Tier A capture suite on the free Intel runner `macos-26-intel`, its display set to 1440x900 first, one job per look since UX-P5.fix-51 (`test:ui:macos`, `test:ui:macos:classic`, each packaging its own VSIX and checking its look's captures); `ui-screenshots-macos-<look>`, `ui-log-macos-<look>`; never goldens |
  | Negative control | — | `workflow_dispatch` with `negative_sha` only: `node scripts/ui-harness.mjs --build-sha <sha> --tier A` builds that commit's VSIX in a worktree beside the checkout and runs HEAD's capture suite on it in the `ui` job's window; the harness's exit code goes to the job summary and the job fails only when the harness did not measure (a tree from before a fix fails its hard rules by design); it runs with `NUIGET_UI_RECOVERY=off`, so no cell is recovered and the recovery's probe is not registered (UX-P7.13c); `negative-log`, `negative-screenshots` |
  | SDK probe (10.0.x, 11.0.x) | — | One lane per probed SDK major: checks that `dotnet` resolves the lane's major, `node scripts/probe-sdk.mjs --check` against that major's fixture (`sdk-probe-<sdk>` artifact), then the gated real-SDK tests of `src/core/cli`, `src/core/project` and the CPM workflow on that SDK |
  | Build & Package | Lint, Test, E2E | Type check, production build, `check:vsix`, VSIX uploaded as artifact `vsix` |
  | Benchmark (informational) | — | Compares against `benchmarks/baseline.json`; never fails the run |
  | Hero | — | `workflow_dispatch` with `hero=true` only, never on a push (UX-P7.14a): `npm run test:ui:hero` under `xvfb-run` records the README animation in a whole VS Code window at 1280x800 and renders it; the checkout must be unchanged after it; `hero-log`, `hero` (the frames, `frames.json`, `hero.gif` and `hero.json`); 20-minute limit |

  The end-to-end run on VS Code 1.90.0 is what proves the extension works on the minimum supported host.
- **Publishing.** `.github/workflows/publish.yml` (UX-P7.4c and UX-P7.13; ADR-000 D9 as amended 2026-12-05, 2026-12-19 (UX-P7.13a) and 2026-12-19 (UX-P7.17a)) is dispatched by hand on
  the release tag only, with the one input `dry_run` (default true). Its permissions are `contents: read` and
  `id-token: write`; a guard step refuses any ref that is not a tag naming `package.json`'s version on `main`'s
  history; then the type check, the production build with the bundle ceilings, `check:vsix`, `vsce package`, the
  VSIX's sha256 in the job summary and the artifact `vsix`. A dry run stops there; otherwise `vsce publish --oidc
  --packagePath` publishes that same file under the Marketplace's Trusted Publishing policy for this repository
  and workflow file, with no publishing token, and then, only when that step is green, the step `Publish to Open VSX`
  (UX-P7.13) sends the same file to Open VSX with `npx ovsx publish "nuiget-v${VERSION}.vsix" --trusted-publishing`
  through Open VSX's trusted publisher for this repository and workflow file (namespace `Gasrulle`, the exact case of
  `package.json`'s `publisher`), again with no token. `ovsx` comes from the lockfile, 1.4.0 or newer, and a bump is
  read for its trusted-publishing changes before the next release, as for `@vscode/vsce`. The workflow never puts
  Open VSX first, adds a second job, `continue-on-error`, an `OVSX_PAT` or another ovsx flag, and a run whose
  `Publish` was green is never rerun; a red Open VSX step leaves the Marketplace release standing and the owner
  uploads that run's VSIX at open-vsx.org. The step is proven only by a real run's read-back showing
  `publishedWithTrustedPublishing: true`, the first at the release after 2.0.2.
  `src/test/lint/publish-workflow.test.ts` holds the shape;
  `docs/release-checklist.md` holds the release steps around it. Since UX-P7.17 two more workflows, each dispatched by
  hand on `main` with `contents: write` and `actions: read` and no OIDC token or package, carry the steps around it:
  `.github/workflows/release-tag.yml` creates the lightweight tag `v<version>` on `main`'s tip once the dated CHANGELOG
  section, the green `CI` run and a new, higher version are checked, and `.github/workflows/github-release.yml`, given
  the real publishing run's id, checks that run, reads both stores back (`scripts/release-readback.mjs`) and only then
  creates the GitHub release with that run's VSIX and the notes of `scripts/release-notes.mjs`. `publish.yml` is
  unchanged and still dispatched on the tag; `src/test/lint/release-workflows.test.ts` holds the two new shapes.
- **The suites under test.** `npm run test:e2e` runs the extension-host suite: `.vscode-test.mjs` selects
  `out/test/e2e/v2-*.e2e.test.js` against what
  was last built into `dist/`. `npm run test:ui` runs `src/test/ui/v2` through ExTester, which packages its VSIX
  through `vscode:prepublish`, the production build, and then the capture suite (`src/test/ui/v2/capture`,
  `npm run test:ui:capture`) on the installed VSIX through `scripts/ui-harness.mjs`, the one entry that installs a VSIX
  into the UI tests' VS Code with ExTester's split commands and runs HEAD's compiled capture suites on it (the working
  tree packaged once, a given VSIX, the installed one, or another commit's built in `/tmp/nuiget-<sha>`; Tier A, Tier B or
  named states; either look): it opens the dense workspace, reaches each ready state of
  `src/test/ui/v2/states.ts`, measures it with the rules of `src/test/ui/v2/measure.ts` (one `[measure]` line per
  rule and scope that applies; MS-8 compares the persistent chrome with the first state measured at the same surface,
  theme, width and look) and writes its webview crop with `scripts/crop-png.mjs` and the crop's sidecar for the pixel
  diff (UX-P0.15; the goldens are `src/test/ui/v2/golden/`, adopted from a green run's artifact with their sidecars and
  recorded in its `index.json` as `baseline` or `approved`); a main-panel named-state or marketing reach whose wait on a
  live nuget.org ask ran out while the panel shows that ask's own sentence is reached once more from a fresh main panel,
  at most once per job, with a `[retry]` line, `retries/<file>.attempt1.png` and a `retry` field in the sidecar that
  every adoption refuses (`reachWithRecovery`, UX-P7.13c); a red `hard` rule fails the
  state after its crop is written, a `pending` rule names the item that flips it and is only printed, and the run ends
  with the pending list. In the `ui` lane each state is also audited once per run, at its first capture, after the crop
  and before its setup closes a layer (UX-P0.23, `src/test/ui/v2/a11y.ts`): the full axe ruleset over the page, with
  `target-size` and `label-content-name-mismatch` turned on (`[axe]` lines; a violation, or an `incomplete` result the
  resolve pass did not decide, the details pane included since UX-P3.4, fails the state, since the rule `a11y-full-axe-real-page` is `hard`, unless
  `AXE_PENDING` names the item that removes it or `AXE_ACCEPTED` the decision that declares it on one selector or one
  surface), and in
  the Modern UI pass a snapshot of the accessible tree read with axe's own role and name functions, digits masked,
  a run of equal version options under a native select kept as one line (UX-P3.fix-2), written to `aria/<state>.json` beside the crops and compared with `src/test/ui/v2/aria/<state>.json` (`[aria]` lines;
  a snapshot is adopted from a green run's artifact, like a golden). After the captures, in that pass, the suite walks
  the keyboard paths of interaction model §5 on five screens (main Installed, Updates and Browse, the sidebar, and since UX-P5.fix-18 the Consolidate list with its confirmation, left with Escape), each from
  scratch: Tab from the search box (each stop recorded as a line of the screen's ARIA snapshot, with whether it shows a
  ring), the row keys that write nothing and the bulk dialog's trap, Escape and focus restore (`[keys]` lines against
  `KEYS_EXPECTED`, recorded from run 40146274455; a walk starts once the snapshot's settle predicate holds); and it
  reads once what moves while the panel's first list loads under VS Code's reduce-motion signal (`[motion]`; UX-P0.24).
  Then it times, in the webview's own clock, a reopen of the panel to its first row, evaluated list and icons, a Refresh, a
  project change, a row's details and a search, new and repeated (`[perf]` lines, informational; a recorder armed
  through `executeScript` stamps each mark with `performance.now()` from a `MutationObserver`,
  `src/test/ui/v2/perf.ts`, UX-P0.26; the numbers are kept in `docs/perf-baseline.md`). Before the first state the run measures the workbench's own controls in its look (the
  Extensions view and an extension's editor, the Settings editor, the command palette; `src/test/ui/v2/workbench.ts`),
  prints one `[workbench]` line per control and writes `workbench.<look>.json` next to the crops: the height rules
  compare a control with the workbench's of the same run, and the `ui` job's files are kept as
  `docs/design/workbench/<look>.json`. In the `ui` lane its first test then measures the exemplar in the states and widths
  the planning probe lacked (an Extensions row at rest, hovered, selected, keyboard-focused and in an unfocused list; the
  Extensions view at side bar 250/200/170; the extension editor's header and navbar labels and the editor at 800/600/400/220;
  the quick input as the layer; `[exemplar]` lines) and adds them to that file under `exemplar`, and its last test dumps,
  under each of the six themes, the `--vscode-*` properties of the main panel's root into `themes/<theme>.css` (classic) or
  `themes/<theme>.modern.css` and the computed `--nuiget-*` tokens into the token record beside it (`[theme]` lines); the
  `ui` job's files are kept in `docs/design/themes/`. After the capture suite, in the `ui` lane's Modern UI pass only, the artboard export
  (`src/test/ui/v2/capture/zz-artboards.ui.test.ts`) starts `scripts/serve-artboards.mjs` on `docs/design`, opens each
  artboard of the manifest `src/test/ui/v2/artboards.ts` (artboard A at 932, the round-3 pages at 1200, UX-P2.fix-8, and the round-4 and round-4b icon concept pages at 1200 in Dark and Light Modern, UX-P7.4a, UX-P7.4e) in VS Code's integrated browser
  (`docs/design/export-method.md`) and writes its panel per width, theme and look under the capture names, and its spec,
  into `artboards/`; every render reads back one saturated pixel the page computes and fails on a colour-profile mismatch
  (`[artboard]` lines, UX-P0.27); the copies kept are in `docs/design/artboards/`. `scripts/render-artboards.mjs` runs the
  export suite alone, narrowed by state, theme and look, with the extensions directory under the storage directory. The
  hero suite (`src/test/ui/v2/hero/hero.ui.test.ts`, UX-P7.14a) lies outside both globs and runs only through
  `npm run test:ui:hero` (`scripts/ui-harness.mjs --hero`): the harness packages and installs the working tree, deletes and
  re-copies the hero workspace (`src/test/ui/fixtures/hero-workspace/Storefront`, three projects, nuget.org only) to
  `<storage>/hero-workspace/Storefront` with the marker `.scratch` beside it, restores each project of the copy, runs the
  suite on it with `src/test/ui/settings.hero.json` (the capture suites' look keys, motion on, the window's extra chrome
  hidden) and renders the recording with `scripts/render-hero.mjs --recording`. The suite sets the window to 1280x800
  (`VSBrowser.instance.setSize`), walks a pre-roll that is not recorded, then drives real input in the order of
  `src/test/ui/v2/hero/storyboard.json` (a vulnerable package's details, a search typed key by key, an install, Update
  All and its confirmation, the Installed tab), shooting the whole window after each pointer step, key and poll; it draws
  one element into the top document, a pointer at the real mouse position, and writes frames and raw facts
  (`frames.json`: each frame's time and pointer, each wait's input and outcome times) and never a delay: the renderer
  derives every delay from the storyboard and refuses a recording that breaks its rules. Every beat is reached by a
  page predicate, printed as a `[hero]` line, and a lost one fails the run as `not reachable`. It is the one suite
  that runs operations and confirms a dialog, only on the scratch copy. The central-modal suite
  (`src/test/ui/v2/central/central.ui.test.ts`, UX-P7.19a) lies outside both globs as well and runs only through
  `npm run test:ui:central` (`scripts/ui-harness.mjs --central --installed`), chained after the v2 suites in `test:ui:v2`: the
  harness re-copies the central fixture (`src/test/ui/fixtures/central-workspace/Ledger`, one project under Central Package
  Management with a referenced and an unreferenced central entry) to `<storage>/central-workspace/Ledger` beside its `.scratch`
  marker and restores it, and the suite presses six keyboard openers of a central change, declines each modal with Escape and
  compares the copy's files with the fixture after each. It and the capture suite's central-modal probe share one focus recorder,
  frame hop and files guard (`src/test/ui/v2/centralProbe.ts`) and one pure clause (`src/test/ui/v2/focusClause.ts`, unit-tested
  by `src/test/lint/focus-clause.test.ts`, which also judges the version pick's Show All case in
  `src/test/ui/v2/main-installed.ui.test.ts`). `scripts/release-manual-scope.mjs` reads the files changed since the last release
  tag and the UI tests' VS Code pin, and prints whether the release checklist's two manual checks are needed. A pending state names the item that renders its markers and
  is never captured. The two suites divide the work by what each can see. The
  extension-host suite (`src/test/e2e/v2-*.e2e.test.ts`, one file per legacy e2e file since P5.12a, shared steps in `v2Support.ts`; `v2-row-menu.e2e.test.ts` runs the command a row menu item runs, ExTester's `[menu]` probe opens the menu itself)
  shows that the extension activates,
  that every contributed command answers, that the main panel is one tab that closes and opens again, and that
  noun-first `dotnet package add` and `remove` on the project file under both surfaces (an install, an update from
  3.13.3 to 3.14.0 by name, an edit and its write-back) do no harm; every wait is a bounded poll on the workbench or
  the file, and it runs on VS Code 1.90.0 too, the only Node 20.9 host that executes 2.0 code. The ExTester suite (`src/test/ui/v2/sidebar.ui.test.ts`) is the one that sees the
  webview: the sidebar lists the fixture's packages, a row is as high as its token says and the second row lies
  under the first (stylesheet, tokens and the virtual offsets work under the Content Security Policy), the row
  action shows with focus, and Delete uninstalls a package, announced in the live region and gone from the
  project file. `UI` runs `check:vsix` on the build ExTester packaged (N62, closed at P5.3); `E2E` builds
  with `node esbuild.mjs --production --analyze`, packages nothing and runs no `check:vsix`. Which 2.0 test replaces each
  legacy test file, and what P8.1 and P8.2 do with the legacy set, is `docs/plans/test-retirement-map.md` (P5.12b).
  `src/test/lint/interaction-model-testids.test.ts` holds the `data-testid` tables of `docs/ux/interaction-model.md`
  §8 to the ids the 2.0 webviews render.

## Repository Assistance Resources

Copilot resources are versioned under `.github/`: `copilot-instructions.md`
contains repository workflow rules, `instructions/` contains path-scoped guidance,
`agents/` contains specialist profiles, `skills/` contains on-demand workflows and
their bundled references, and `prompts/` contains the version-bump workflow.
React and TypeScript guidance is tailored to the client-only webviews and the
extension's existing build formats. CI efficiency and hardening skills and a
Technical Writer profile complement the application-focused resources.

Claude Code reads the same resources through `CLAUDE.md` and `.claude/` (rule pointers, skill links,
agent pointers). Three parts exist for the plan-driven work only: the `architecture-advisor` and `design-advisor`
agents, read-only reviewers that implementing sessions consult, and the guard hook `scripts/hooks/guard.mjs`,
registered in `.claude/settings.json`. The guard blocks edits to frozen contract files unless the contract sentinel
`.claude/.contract-change` exists; edits of the owner's configuration (`.claude/settings.json`,
`.claude/settings.local.json`, `.claude/launch.json`, `.mcp.json`), which no sentinel unlocks, together with shell
writes to those files and a `git apply` or `patch` that touches them; focused or skipped tests; deleting or renaming a
test file that the sentinel `.claude/.test-retire` does not list; any commit while either sentinel exists; unverified
commits; forced pushes; `gh api` requests other than GET; and, while the owner's applied settings change is not yet
committed, the git commands that would discard it.

These files affect development assistance, not extension runtime behavior.
Upstream-derived additions record their pinned Awesome Copilot source; local
adaptations are maintained alongside repository-specific rules.
