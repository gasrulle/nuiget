# Changelog

All notable changes to the nUIget extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.0.6] - 2026-12-24

### Changed

- **The Extension's Homepage Is Now gasrulle.dev/nuiget**

## [2.0.5] - 2026-12-24

### Fixed

- **The Images on the Extension's Page Load Again**

## [2.0.4] - 2026-12-20

### Fixed

- **The Status of a Package Being Changed Is No Longer Cut Off in a Narrow List**
- **A Package's Authors and Download Count Are No Longer Squeezed to a Dot in a Narrow List**

## [2.0.3] - 2026-12-19

### Added

- **Available on Open VSX** — nUIget can now be installed from the Open VSX Registry as well as the Visual Studio Marketplace

### Changed

- **A New Animation on the Extension's Page: a Search, an Install and Update All**

## [2.0.2] - 2026-12-18

### Changed

- **The Extension's Name and Description Are Shorter and Clearer**

## [2.0.1] - 2026-12-08

### Fixed

- **View Package Details From the Sidebar Shows the Package's Details on Another Tab**
- **The Focused Check Box in Install in Projects Shows Its Whole Focus Ring**

## [2.0.0] - 2026-12-07

### Breaking changes

- **nUIget 2.0 is rebuilt** — The main panel and the sidebar are new, and recent searches, details loaded ahead when you hover a package, and Left and Right between the Details and README tabs are not back. The `nuiget.recentSearchesLimit` setting is gone: remove it from your settings if you set it.
- **VS Code 1.90 or newer is required** — nUIget 2.0 needs Visual Studio Code 1.90 or newer. On VS Code 1.85 to 1.89, keep nUIget 1.18.9.
- **.NET SDK 10 or newer is required** — A project whose directory resolves an older SDK is shown read-only: its packages are listed but cannot be installed, updated or uninstalled. Install .NET SDK 10 or newer to change them.
- **Saved choices start over** — The selected project and source, the prerelease and Restore After Operations choices and the split positions are reset, and cached package data is read again; nUIget removes what 1.x saved the first time 2.0 starts. Choose them once more after the update.
- **`nuiget.noRestore` is no longer read** — The setting no longer carries over to Restore After Operations. If it was `true`, turn Restore After Operations off once in the main panel header or the sidebar's title bar.
- **Enter in the main panel's Updates list shows details** — Enter on an update row now shows the package's details. Press Ctrl+Enter (Cmd+Enter on macOS) to update it.
- **The Azure Artifacts Credential Provider needs its cross-platform plugin** — nUIget runs the cross-platform `CredentialProvider.Microsoft.dll` through `dotnet` and no longer uses the .NET Framework plugin. If you have only the .NET Framework plugin, install the cross-platform one (it is found through `NUGET_NETCORE_PLUGIN_PATHS` or under `~/.nuget/plugins/netcore`).
- **Enter on a sidebar package opens it in the main panel** — Enter or View Package Details opens the package on its project's Installed or Updates tab, with the package selected. Press Ctrl+Enter (Cmd+Enter on macOS) to install or update it from the sidebar.

### Added

- **Consolidate Tab** — With All Projects selected, the Consolidate tab lists the packages your projects reference at different versions and brings each to one version.
- **Central Package Management** — nUIget installs, updates and uninstalls centrally managed packages, which the lists mark: a central version change first lists every project it reaches and asks in VS Code's own dialog, and a project that overrides the central version updates alone. Uninstalling from one project keeps the central entry, and an edit is refused while the project file or `Directory.Packages.props` has unsaved changes.
- **Works with the .NET 11 SDK** — Installing and updating packages in a Central Package Management project works on the .NET 11 SDK as it does on SDK 10.
- **Deprecated Packages** — Deprecated packages are marked in the main panel and the sidebar, and the details of a deprecated version say why, show the author's message and offer the suggested alternative, which you can find with one click.
- **Vulnerabilities in Updates, the Version List and the Sidebar** — An update row shows when the installed version has a known vulnerability, the version list marks every vulnerable version, and the sidebar's rows mark a vulnerable version as the main panel does.
- **Transitive Vulnerabilities Counted and Listed** — The Installed tab's vulnerability count includes the packages your projects get through their references, for one project or All Projects, and `@vulnerable` lists them, opening the Transitive group while one is vulnerable.
- **Right-Click Menu on Every Package Row** — Right-click, Shift+F10 or the Menu key opens VS Code's own menu with the row's actions, in the main panel and the sidebar: update, pick a version (Show All reaches every version), uninstall or copy the ID.
- **Package Commands in the Command Palette** — Refresh Packages, Check for Package Updates, Update All Packages, Install Package... and Restore Packages run from the Command Palette on the selected project, or under All Projects on every project or the ones you pick.
- **Keyboard Shortcut for the Main Panel** — Ctrl+Shift+Alt+P (Cmd+Shift+Alt+P on macOS) opens Manage NuGet Packages from anywhere in VS Code.
- **Restore Packages in the Main Panel Header** — A button next to Refresh restores the selected project, or every project under All Projects.
- **Install and Uninstall from More Places** — A search result in the main panel has an Install button, and an installed search result in the main panel or the sidebar has an Uninstall button. Delete (Cmd+Backspace on macOS) uninstalls an installed search result or the package of an update row, after asking.
- **Install with Ctrl+Enter** — Ctrl+Enter (Cmd+Enter on macOS) installs a search result, the highlighted quick-search suggestion's newest version, or the version picked after the Right arrow, into the selected project.
- **Install in Projects... from a Single Project** — A search result that is not installed in the selected project offers Install in Projects... when the workspace has more than one project.
- **Install a Transitive Package Directly** — The details of a transitive package have an Install button that adds it to the project as a direct reference at the version it resolves to.
- **Collapse All and Expand All under All Projects** — One button on the Installed and Updates toolbars collapses every project, or expands them all again.
- **More Keys in the Package Lists** — Page Up and Page Down move a page at a time and typing the start of a name jumps to it. Ctrl+Down (Cmd+Down on macOS) in the search box moves to the package list, and Ctrl+Up (Cmd+Up) in a list returns to the box.
- **Package Source Mapping** — With a package source mapping in your `nuget.config`, a package's ID goes only to the sources it is mapped to, and the details show which sources a package may come from. Install in Projects... marks a project where no source is left.
- **Proxy Support** — Feed connections follow VS Code's proxy settings, including `http.proxy`, the environment and the system's proxy configuration, use the operating system's certificates, and pick up a change to an `http` setting at once.
- **Active Package Source in the Sidebar** — A line above the sidebar's search box shows the source the lists come from.
- **Update All Follows the Header Actions Setting** — With VS Code's `workbench.view.alwaysShowHeaderActions` setting on, the Update All button of the sidebar's Updates section is shown without hovering.

### Changed

- **Installed packages appear at once, marked Provisional until confirmed, and their icons and authors no longer wait for the confirmation**
- **A package source that cannot be reached is reported with Retry instead of an empty list, and checked again when it comes back**
- **Each project uses the sources, package source mapping and credentials of its own `nuget.config` files**
- **nUIget contacts nuget.org only when your configuration lists it, also for quick search**
- **Updates are checked on every source a package may come from, and an exact version pin is never offered an update**
- **Operations wait their turn, marked Queued, and the status bar names what runs**
- **A successful install, update or uninstall no longer raises a notification, and a failed one offers Show Output**
- **Update All lists each package and its versions before it starts, and shows a count only once the updates are known**
- **The Delete key asks before it uninstalls, with "Do not ask me again" and the `nuiget.confirmUninstall` setting**
- **The Installed and Updates tabs are trees of folders, projects and sections that Enter, Left and Right expand and collapse**
- **Transitive packages are in the Installed list per target framework, and their details show Required by**
- **Installed packages are listed alphabetically, and updates by package ID**
- **Each tab keeps its own selection, and the details follow the active tab**
- **The main panel reopens on the tab you chose last**
- **Updating or uninstalling across several projects says how many projects were changed**
- **An unsupported project says why in the list, and the Updates tab says why its updates cannot be applied**
- **Packages that cannot be uninstalled say why in the list**
- **A version nUIget cannot determine is marked unresolved and never changed, also by Update All**
- **Lists, details and the README show where they are loading, empty or failed, in place**
- **Search results stay on screen while a new search loads, appear before their icons and line up with the installed packages**
- **Search results from several sources are merged and ranked by how well the name matches**
- **Quick-search suggestions are grouped per source, and a failed quick search can be retried with the Right arrow**
- **The version list follows the prerelease setting and shows the newest 50 versions, with Show All for the rest**
- **Vulnerable packages show their highest severity**
- **Package details list their facts in aligned columns, count dependencies with badges and have easier links**
- **The details pane has the editor's margins, keeps its title on one line and gives way to the list in a narrow editor**
- **README headings, code, tables and links follow VS Code's styles, and code has a copy button**
- **README images load over HTTPS from public addresses only, and a private source's credentials go only to its own server**
- **The NuGet sources dialog shows which file declares each source, checks a new source's URL in place and asks before removing one**
- **Credentials are looked up in the environment, then `nuget.config`, then the Azure Artifacts Credential Provider, and never reach the log**
- **Package rows match VS Code's Extensions view, with a larger icon, authors, a Verified mark and badges**
- **Sidebar rows are as compact as VS Code's tree rows, and a long version gives way before the package name**
- **Buttons, check boxes, drop-downs, text boxes, tabs, toolbars, section headers, badges, icons and list shadows look like VS Code's own**
- **The views follow VS Code's Modern UI, density and view header casing, also when you change them**
- **Text sizes follow VS Code, and package and dialog titles are larger**
- **Colours follow every theme, high contrast themes outline buttons, tabs and row icons, and motion stops when VS Code or the system asks**
- **The main panel header lines up with VS Code's spacing and dividers, and Refresh shows when it is busy**
- **The list starts at 35 % of the panel, keeps the width you drag it to, and its divider is a thin line that highlights under the pointer**
- **Narrow lists keep their tabs, buttons, names and versions readable**
- **Dialogs dim the page behind them, keep the keyboard focus inside and close with Escape**
- **Screen readers hear when lists, details, the README and update checks start loading, and how each operation ended, once**
- **Labels use Title Case, menus and the sidebar's title bar drop the "nUIget:" prefix, and the wording is consistent**
- **The sidebar's title bar keeps four buttons, with Refresh and Manage NuGet Packages in its menu, which is VS Code's own**
- **Sidebar section headers line up with the names below, show their buttons when you point at or move into the section, and show no 0 for an empty list**
- **Under All Projects, the sidebar's Installed and Updates lists are trees of folders and projects that fold with the arrow keys**
- **Filtering the sidebar opens a collapsed section and counts the matches**
- **The sidebar's search box placeholder fits the box**
- **A view that stops working offers Reload and logs the error in the nUIget output channel**
- **New nUIget icon**
- **Packages without an icon show a neutral placeholder**

### Fixed

- **Packages whose vulnerability data could not be read are no longer shown as having none**
- **Long prerelease versions and package IDs stay intact when searching and installing through the dotnet CLI**
- **Installed packages no longer vanish and return after a save or an operation**
- **A package can no longer be acted on twice while its list refreshes after an install, update or uninstall**
- **Showing the sidebar no longer takes the focus from the editor, and its search box takes the focus when you move into the view**
- **Keyboard focus is no longer lost after an uninstall, a bulk update or a restore**
- **Keyboard focus stays on Refresh, Install, Uninstall or a source check box while it works**
- **A clicked button, section header or package and a link in the details show the focus ring**
- **Update rows no longer jump while the update check is still running**
- **Package icons no longer wait for a slow vulnerability feed or stay missing after a feed failed**
- **No second scrollbar on the Installed tab under All Projects or with transitive packages expanded**
- **A password with a %VAR% placeholder inside a longer value is stored in clear text so the variable is read**
- **The notification for a failed restore of one project names the project and the reason**
- **Download counts of a billion or more are shown in billions**
- **Package details keep their publish date after a package source failed to answer**
- **With a Windows high contrast theme a selected package's focus ring stays visible and unselected tabs show no box**
- **Package icons no longer stay missing after several packages without an icon**
- **Keyboard focus returns to a package's row after its actions menu closes**
- **Unselected tabs no longer show an underline in Windows contrast themes**

## [1.18.9] - 2026-10-10

### Fixed

- **Unlisted NuGet versions are no longer suggested as package updates**
- **Cross-platform UI test input replacement and panel state isolation**

## [1.18.8] - 2026-06-30

### Fixed

- **All-projects "Transitive packages" header no longer shows a misleading "(0)" before the list is lazily loaded**

### Changed

- **Skeleton loading rows replace the spinner when loading installed packages (no layout shift)**
- **Parallelized per-project dependency-map reads for faster bulk-operation startup**
- **Faster sidebar refresh after external `.csproj` changes (debounce 5s → 2s)**
- **Memoized the all-projects updates keyboard handler to avoid per-render allocations**
- **Non-blocking offline-metadata file checks (async `fileExists` instead of sync `fs.existsSync`)**

## [1.18.7] - 2026-06-30

### Changed

- **Parallelized vulnerability-page fetching — first-load enrichment ~11x faster on large indexes**
- **Optimistic package removal on the main panel — removed rows disappear immediately**
- **Removed empty-state flash after bulk remove in all-projects mode**
- **Parallelized sidebar first-paint data (projects + sources) and multi-root project discovery**
- **README fetch no longer waits for package metadata to load first**
- **De-duplicated concurrent cold-start source listing and service-index discovery**

## [1.18.6] - 2026-06-30

### Fixed

- **Transitive "Required by: unknown" resolved via reverse-BFS top-level root resolution**

### Changed

- **Required-by now groups by project in all-projects mode, with a per-row project count**
- **Dependency refresh — all runtime and dev dependencies updated to latest compatible versions**
- **Tooling and library majors — esbuild 0.28, marked 18, @types/node 26, @vscode/test-electron 3, @vscode/test-cli 0.0.15**

### Security

- **Resolved all npm audit advisories — 0 vulnerabilities remaining (previously 1 critical, 8 high, 5 moderate, 2 low)**

## [1.18.5] - 2026-05-02

### Added

- **Transitive packages in all-projects mode**— All-Projects view now shows a single aggregated **Transitive Packages** section. Each row deduplicates by `id@version` across projects and lists every framework that pulls the package in. Selecting a row opens the standard details panel with a project-grouped **Required by** breakdown so you can see exactly which projects (and which top-level packages within them) bring in each transitive dependency. Loads lazily on section expand, streams per project so partial data appears immediately, and exposes a **Restore N projects** button when `obj/project.assets.json` is missing for one or more projects.
- **"Restore after operations" toggle** — New per-workspace UI toggle replaces the legacy `nuiget.noRestore` setting. Sidebar shows a `$(verified-filled)` (on, default) / `$(verified)` (off) icon in the title bar; main panel shows a checkbox next to "Include prerelease". Both stay in sync. When off, install/update/remove operations skip the trailing `dotnet restore` phase, mirroring the previous setting's behavior with discoverable UI. Existing `nuiget.noRestore` values are migrated automatically on first activation (multi-root workspaces: any folder with `noRestore: true` migrates to `restoreEnabled: false`).
- **Performance instrumentation** — Optional `[perf]` timing logs in the nUIget output channel, gated by the new `nuiget.enablePerformanceLogging` setting (default: off). When enabled, hot paths (panel open, installed-package load, search, install/update/remove, sidebar resolve) emit total wall time and sub-phase deltas. Multi-root workspaces tag each line with the owning workspace folder name.
- **Hover prefetch** — Hovering a package row in the Browse, Installed, and Updates tabs prefetches its versions list and (when known) its metadata after a 150ms dwell. The details panel and version dropdown now usually appear instantly on click instead of showing a loading flash. Prefetches are deduplicated, capped to 4 concurrent backend lookups, and skipped when the data is already cached.
- **`nUIget: Clear SDK Version Cache` command** — New Command Palette entry to manually invalidate the persisted SDK-major-version map (rare; extension-version stamping and `global.json` watcher cover most cases automatically).
- **Workspace folder add/remove auto-refresh** — Adding or removing a workspace folder now triggers a debounced (300ms) refresh of the main panel and sidebar so any in-flight All-Projects enumeration aborts and restarts with the new folder list.
- **Persistent SDK version cache** — The `dotnet --version` probe (~250ms per project directory) now persists across VS Code sessions. The snapshot is keyed by extension version and invalidates automatically when `global.json` changes or the extension is upgraded. The persisted map is capped at 256 entries (FIFO/insertion-order eviction) to bound `globalState` growth across long-lived installs.

### Removed

- **`nuiget.noRestore` setting** — Replaced by the **Restore after operations** UI toggle (see Added). Existing values are migrated to per-workspace state on first activation.

### Changed

- **Version dropdown enabled for floating/range versions**
- **Optimistic install/update write-through** — Single-package install and update now apply to the visible row immediately (new row appears, version flips). Authoritative re-fetch still runs underneath as silent reconciliation, so failures or stale data correct themselves without flicker.
- **Refresh no longer blocks on disk HTTP cache clear** — Manual refresh now clears in-memory caches (sources, service index, metadata, search, versions, package data) synchronously and runs the on-disk `dotnet nuget locals http-cache --clear` in the background. Concurrent refreshes coalesce so only one disk-clear runs at a time. The Command Palette `nUIget: Clear NuGet HTTP Cache` still awaits completion.
- **Package metadata cache size increased** — In-memory LRU bumped from 200 → 500 entries. Cleared on Refresh (relies on Plan 05 widening) so users always get fresh data when they ask for it.
- **Quick-search autocomplete results cached for 5 minutes** — Up from 30 seconds. Newly published packages can take up to 5 min to appear in autocomplete; click Refresh to clear immediately.
- **Streaming all-projects installed (Stage A)**
- **Streaming all-projects installed (Stage B)**
- **All-projects view groups by workspace folder**
- **Removed legacy non-streamed all-projects installed path**

### Fixed

- **Cross-project filtering of `packageUpdates` in sidebar single-project view**
- **Cross-project filtering in `bulkRemoveResult`**
- **Stale `allProjectsUpdatesRef` entry not dropped on revalidate**
- **Loading skeleton flash on `packageChanged` install fallback and `bulkInstallResult`**
- **Sidebar flicker — duplicate reload after package operations**
- **Sidebar flicker — empty-state flash on external `.csproj` changes**
- **Sidebar — unnecessary "Checking for updates" spinner when results already shown**
- **Sidebar — unrelated package rows re-rendering on state changes**
- **Sidebar — install with empty version no longer inserts a blank row**
- **Sidebar — `allProjectsInstalled` revalidate no longer blanks rows during refresh**
- **Sidebar — `revalidate` clears stale per-project updates cache**
- **Sidebar — package update/remove no longer cross-project filters update list**
- **File watcher — mid-operation `.csproj` changes are now captured (debounce rearmed after op)**
- **Sidebar tests — assertions now use `.not.toBeNull()` for proper presence check**
- **All-projects installed list no longer hidden behind a spinner during streaming**
- **Bulk update in all-projects mode now refreshes installed rows**
- **Failed `dotnet --version` probes no longer survive across sessions**
- **SDK-cache persistence writes are now serialized**
- **Second package operation silently dropped while first was running**

## [1.18.4] - 2026-04-16

### Added

- **Generalized API search for all V3 NuGet sources** — Package search now uses the V3 SearchQueryService API for ANY NuGet source that supports it (not just nuget.org). Multiple sources are queried in parallel with results merged and deduplicated. Auth headers are passed for authenticated feeds. Handles both camelCase and PascalCase response fields (BaGet/ProGet compatibility). CLI is used only as fallback for V2 feeds and local sources.
- **Multi-project install from sidebar** — When "All Projects" is selected in the sidebar, installing a package (via "+" icon or right-click context menu) now shows a multi-select project picker. Users can select multiple projects at once; single selection uses the existing install path, multiple selections use bulk install with topological sort and deferred restore.
- **Partially-installed package UX in sidebar** — In all-projects mode, packages installed in some but not all projects now show a `+` icon (for installing in remaining projects) with an N/M badge indicating install count. Context menu shows both install and uninstall actions. Fully installed packages show the trash icon as before.

### Changed

- **Refresh buttons now clear NuGet HTTP cache**
- **ESLint 10**
- **Removed `.npmrc`**

### Fixed

- **API search description dropped**
- **Local/failed sources dropped from search**
- **Multi-source search result ordering**
- **Multi-source search result count exceeding limit**
- **Resolved `dompurify` moderate vulnerability (GHSA-39q2-94rc-95cp)**
- **Resolved `typescript-eslint` peer dependency warning for TypeScript 6.0**
- **Multi-source API search sorting drops custom source packages**
- **CI lockfile sync failures**
- **Sidebar keyboard shortcuts respect partially-installed state**
- **Sidebar context-menu install rechecks operation lock to reduce race window**
- **Sidebar `+` button passes pre-fetched installed info to avoid redundant query**
- **Sidebar `fullyInstalledSet` guards against flicker during refresh**

## [1.18.3] - 2026-04-15

### Changed

- **Two-phase installed packages delivery**
- **Two-phase CLI search results delivery**
- **Incremental streaming update results**
- **Quick search LRU cache**

### Removed

- **Dead `autocompletePackageId` code** — Removed the unused `autocompletePackageId()` method, its `autocompleteCache`, facade method, tests, and benchmark. `quickSearchGrouped()` is the sole autocomplete path.

## [1.18.2] - 2026-04-13

### Fixed

- **Redundant source resolution in multi-project update checks**
- **Redundant `checkAllProjectsUpdates` from `refreshScoped` in all-projects mode**
- **Sidebar `bulkUpdateAllProjectsResult` triggering fallback `checkPackageUpdates`**

## [1.18.1] - 2026-04-13

### Fixed

- **Installed packages not refreshing after operations in all-projects mode**
- **Sidebar installed section stale after main panel remove/install/update**
- **File watcher safety-net cancelled by main-panel-initiated operations**

## [1.18.0] - 2026-04-12

### Added

- **Integration test infrastructure** — Vitest `integration` project with 53 tests across 8 files covering NuGetPackageService, NuGetProjectService, NuGetSourceService, NuGetService, NuGetPanel, NuGetSidebarPanel, CrossPanelSync, and CacheInvalidation
- **Performance benchmark infrastructure** — 13 benchmark files using Vitest bench (tinybench) covering utils, csproj parsing, cache operations, search, metadata, project parsing, update checking, source health, markdown rendering, HTTP client, search query parsing, and React rendering
- **E2E test infrastructure** — 8 test files using @vscode/test-electron + Mocha for Extension Host testing (extension activation, commands, panel, sidebar, install/update flows, source management, file watcher, settings persistence)
- **UI test infrastructure** — 11 test files using vscode-extension-tester (ExTester) for Selenium-based UI testing (activation, panel open, search/install/update/remove flows, sidebar interaction, source settings, keyboard navigation, context menu, theme switching)
- **data-testid attributes** — Added to 9 React components (App, SidebarApp, PackageDetailsPanel, InstalledTab, UpdatesTab, SourceSettingsOverlay, DraggableSash, PackageRow, SectionHeader) for UI test targeting
- **VS Code tasks for test layers** — 7 new tasks: Run Integration Tests, Run E2E Tests, Run UI Tests, Run Benchmarks, Save Benchmark Baseline, Compare Benchmarks, Run All Tests (Unit + Integration)
- **npm scripts for test layers** — `test:integration`, `test:e2e`, `test:ui`, `bench`, `bench:save`, `bench:compare`
- **Benchmark baseline comparison in CI** — PR benchmark job compares against committed `benchmarks/baseline.json` and reports to GitHub Actions summary

### Fixed

- **Uninstall Selected button invisible in light themes**
- **Cache key race condition on source/prerelease switch**
- **Full main panel refresh after sidebar operations**
- **Redundant Installed tab re-fetch on tab switch**
- **Benchmark suite not working**
- **Resolved `diff` and `serialize-javascript` vulnerabilities**

### Changed

- **ESLint config**
- **Benchmark npm scripts**

## [1.17.4] - 2026-04-11

### Changed

- **Selective cache invalidation after operations** — Install/update/remove operations now invalidate only the affected package's version cache entries instead of clearing the entire cache. Saves 20-30 redundant HTTP requests per operation in workspaces with many packages.
- **Scoped background update checks** — Post-operation background re-checks now scope to the affected project instead of re-checking all projects. Multi-project workspaces see proportional speedup.
- **Removed redundant sidebar getInstalledPackages request** — The sidebar `packageChanged` handler no longer sends a separate `getInstalledPackages` request; the background update check already provides fresh installed data.
- **Bulk operations include packageIds for cross-panel sync** — All bulk operation notifications (bulkInstall, bulkUpdate, bulkRemove, bulkUpdateAllProjects, bulkRemoveAllProjects) now include the affected package IDs, enabling selective cache invalidation in the receiving panel.

## [1.17.3] - 2026-04-10

### Changed

- **Type-safe error handling** — Replaced `as ExecError` type assertion casts with `isExecError()` type guard across CLI and source services
- **Deduplicated `parseSearchQuery`** — Sidebar now imports the shared implementation from `utils/parseSearchQuery` instead of maintaining a local copy
- **`httpsUpgradeDomains` uses `Set`** — Converted from array to `Set` for O(1) lookups in markdown HTTP-to-HTTPS domain matching
- **Memoized SVG icon components** — All 26 icon components in `icons.tsx` wrapped with `React.memo` to prevent unnecessary re-renders

## [1.17.2] - 2026-04-10

### Changed

- **Update checking performance** — Pre-resolves all NuGet sources, service endpoints, and auth headers once before starting the batch version-check loop. Eliminates the "service index stampede" where 16 concurrent workers all made redundant HTTP calls to the same service index URLs, and removes per-package source/endpoint/auth resolution overhead.

### Removed

- **Activity Bar badge** — Removed the update count badge from the sidebar Activity Bar icon and the `nuiget.showActivityBarBadge` setting. The sidebar's Updates section already displays accurate update counts via its section header, making the badge redundant. This removal eliminates significant complexity (badge caching, 10-minute background timer, dual TreeView/WebviewView routing, stale-count edge cases) with no loss of functionality.

## [1.17.1] - 2026-04-10

### Fixed

- **Sidebar batch update causes mid-operation UI refresh spam**

## [1.17.0] - 2026-04-10

### Added

- **Unified "All Projects" toggle** — Replaced per-section toggle icons in Installed and Updates tabs (and sidebar sections) with a single "All Projects (N)" option in the project selector dropdown (full manager) and QuickPick dialog (sidebar). Selecting "All Projects" drives both Installed and Updates views simultaneously, persists across tab switches, and auto-downgrades to a single project when only one project remains in the workspace.
- **Package icons in all-projects mode** — All-projects views in the full manager now display package icons using progressive/lazy loading. Icons resolve in the background after the initial data loads, providing fast initial render with icons appearing shortly after.
- **Collapsible project groups in sidebar** — All-projects mode in the sidebar now renders project groups as collapsible tree-view items with chevron icons, matching VS Code's native explorer behavior. Project headers show a badge count and toggle their children on click or Enter/Space.

### Changed

- **VS Code-native sidebar styling** — Project group headers and package rows in the sidebar now match VS Code explorer typography: 22px row height, native font size, bold group headers, and proper tree-view indentation with hover/focus states.

### Fixed

- **Updates out of sync between sidebar and full manager**
- **Refresh in all-projects mode not re-fetching data**
- **All-projects Installed tab showing "No packages installed" instead of package list**
- **Packages not selectable in all-projects Installed and Updates tabs**
- **Project picker always highlighting "All Projects"** — Sidebar project picker now correctly highlights the currently selected project instead of always defaulting to the first item
- **Install not working when "All Projects" is selected** — Full manager disables the Install button with a tooltip directing users to Multi Install; sidebar shows a one-time project picker for install actions without changing the overall project selection
- **Stuck loading spinner when rapidly switching between All Projects and single project**
- **Sidebar context menu UX in all-projects browse mode** — Right-clicking a browse package with "All Projects" selected now shows the actions QuickPick first. Project-independent actions (Copy Package ID, View Package Details) execute immediately. Project-dependent actions (Install, Uninstall, Change Version) show a project picker after selection. Uninstall/Change Version picker is filtered to projects where the package is installed; Install picker shows all projects with installed markers.
- **Sidebar browse row icon not updating after install/remove in all-projects mode**
- **Sidebar context menu failing for installed packages in all-projects mode**
- **Install/Update button disabled in full manager when package is selected from all-projects Installed or Updates tab**
- **Sidebar browse showing "+" instead of trashcan for installed packages in all-projects mode** — Browse rows now correctly show the uninstall (trashcan) icon when a package is already installed in any project. Tooltip shows which project(s) the package will be removed from. Clicking the trashcan removes directly for single-project installs or shows a project picker for multi-project installs.
- **"All Projects" selection not carrying over when opening full manager from sidebar**
- **Install button not disabled for currently installed version in all-projects mode**
- **Sidebar showing empty installed/updates sections after switching to all-projects mode**
- **Quick search dropdown opening when navigating to package details from sidebar**
- **Sidebar trashcan icon doing nothing for installed packages in all-projects mode** — Clicking the trashcan now removes the package from the specific project it's listed under, instead of sending the sentinel value as the project path
- **Slow full manager refresh after uninstall/install/update with sidebar open** — Sidebar background update check no longer sends a redundant refresh command back to the main panel that initiated the operation, eliminating a second full reload cycle (installed packages + update check + icon resolution)

## [1.16.0] - 2026-04-01

### Added

- **Unified Search Bar** — Removed the Browse tab and InstalledTab filter bar; a single always-visible search bar drives browse, @installed, @updates, and @vulnerable modes with @-prefix dropdown, quick search suggestions, recent searches, and keyboard navigation — matching the sidebar's search UX
- **Unified search bar tests** — 19 new tests covering filter dropdown keyboard navigation (ArrowDown/Up/Enter/Tab/Escape), @-prefix auto-show, tab auto-activation on @-prefix, clear search restoring tabs, browse mode Enter/Escape, vulnerability badge, debounce suppression for @-prefix queries, and searchDebounceMode settings integration

### Fixed

- **Activity Bar badge not updating after sidebar operations**
- **Filter dropdown Escape key re-opening immediately**
- **Filter icon button not showing dropdown when search is empty**
- **@-prefix typing triggering search debounce instead of filter dropdown**

## [1.15.3] - 2026-03-30

### Added

- **Discriminated Union Message Types** — All 48 webview↔extension host message types defined as typed interfaces in `NuGetTypes.ts` with `PanelRequestMessage` and `SidebarRequestMessage` unions, eliminating `as` type casts from both panel message handlers
- **Shared Query Functions** — `queryAllProjectsUpdates()` and `queryAllProjectsInstalled()` extracted to `NuGetOperations.ts`, deduplicating identical loops from `NuGetPanel.ts` and `NuGetSidebarPanel.ts`
- **Centralized HTTP Redirect Handling** — `resolveRedirect()` and `isRedirectStatus()` helpers in `Http2Client.ts` replace inline redirect logic across 10 sites in Http2Client.ts and NuGetService.ts, consolidating status detection, URL resolution, SSRF validation, and same-origin auth forwarding
- **NuGetLogger and NuGetCliService Extraction** — Logging utilities and dotnet CLI operations extracted from `NuGetService` into `NuGetLogger.ts` and `NuGetCliService.ts`, reducing the god class by ~320 lines while preserving the public facade API
- **NuGetSourceService Extraction** — Source CRUD operations, config file management, and source name generation extracted from `NuGetService` into `NuGetSourceService.ts`, continuing the facade decomposition
- **NuGetProjectService Extraction** — Project discovery, .csproj parsing, installed packages, transitive dependency resolution, and `project.assets.json` caching extracted from `NuGetService` into `NuGetProjectService.ts` (~440 lines), further reducing the god class
- **NuGetPackageService Extraction** — Package search, metadata resolution, version queries, vulnerability data, icon URL resolution, autocomplete, update checking, README extraction, and size fetching extracted from `NuGetService` into `NuGetPackageService.ts` (~1250 lines), reducing the god class from ~3400 to ~1200 lines (64% reduction)
- **Sub-Service Unit Tests** — New test files for `NuGetLogger` (22 tests), `NuGetCliService` (27 tests), `NuGetSourceService` (32 tests), and `NuGetProjectService` (24 tests), covering credential sanitization, SDK detection, CLI operations, source CRUD/caching, project discovery, .csproj parsing, transitive dependency resolution, and assets.json caching
- **Credential Validation** — `isValidCredentialValue()` validator in `NuGetUtils.ts` prevents command injection via username/password fields in `addSource()`

### Fixed

- **Main panel stuck loading spinner on checkAllProjectsUpdates/checkAllProjectsInstalled errors**
- **Sidebar post-disposal messaging when dispose() called directly**
- **HTTP redirect URL parsing crash** — `resolveRedirect()` now catches malformed `Location` headers instead of throwing
- **Removed internal refactor script** — Deleted `_replace_methods.cjs` from repository root (was incorrectly shipped in VSIX)

## [1.15.2] - 2026-03-29

### Added

- **Discriminated Union Message Types** — All 48 webview↔extension host message types defined as typed interfaces in `NuGetTypes.ts` with `PanelRequestMessage` and `SidebarRequestMessage` unions, eliminating `as` type casts from both panel message handlers
- **Shared Query Functions** — `queryAllProjectsUpdates()` and `queryAllProjectsInstalled()` extracted to `NuGetOperations.ts`, deduplicating identical loops from `NuGetPanel.ts` and `NuGetSidebarPanel.ts`
- **Centralized HTTP Redirect Handling** — `resolveRedirect()` and `isRedirectStatus()` helpers in `Http2Client.ts` replace inline redirect logic across 10 sites in Http2Client.ts and NuGetService.ts, consolidating status detection, URL resolution, SSRF validation, and same-origin auth forwarding
- **NuGetLogger and NuGetCliService Extraction** — Logging utilities and dotnet CLI operations extracted from `NuGetService` into `NuGetLogger.ts` and `NuGetCliService.ts`, reducing the god class by ~320 lines while preserving the public facade API
- **NuGetSourceService Extraction** — Source CRUD operations, config file management, and source name generation extracted from `NuGetService` into `NuGetSourceService.ts`, continuing the facade decomposition
- **NuGetProjectService Extraction** — Project discovery, .csproj parsing, installed packages, transitive dependency resolution, and `project.assets.json` caching extracted from `NuGetService` into `NuGetProjectService.ts` (~440 lines), further reducing the god class
- **NuGetPackageService Extraction** — Package search, metadata resolution, version queries, vulnerability data, icon URL resolution, autocomplete, update checking, README extraction, and size fetching extracted from `NuGetService` into `NuGetPackageService.ts` (~1250 lines), reducing the god class from ~3400 to ~1200 lines (64% reduction)
- **Activity Bar Badge** — Shows the number of available NuGet package updates on the nUIget sidebar icon, with per-project update breakdown in the tooltip for multi-project workspaces. Configurable via `nuiget.showActivityBarBadge` (default: on). Uses runtime detection for compatibility with older VS Code versions.
- **Test Infrastructure** — Vitest (backend/frontend projects), React Testing Library, VS Code API mocks, test fixtures, coverage with V8 provider
- **CI/CD Pipeline** — GitHub Actions workflow with lint, test (with coverage upload), and build/package jobs. Concurrency control cancels stale PR runs. VSIX artifact uploaded on successful builds
- **Comprehensive Test Coverage** — 955 tests across 22 test files covering all services, panels, React components, and hooks. Coverage thresholds enforced: 65% lines/statements, 50% branches, 55% functions

### Fixed

- **Sidebar stuck loading spinner when project path becomes invalid**
- **Main panel stuck loading spinner on backend errors**
- **Resolved all npm audit vulnerabilities**
- **Eliminated all 848 ESLint warnings from build output**

## [1.15.0] - 2026-03-27

### Added

- **GitHub Pull Request Template** — Structured PR template optimized for autonomous coding agent review, with PR type selection, structured change manifest table, strict testing/verification and security review checklists, manual testing steps, and collapsible agent-routing hints with component-to-file mapping
- **GitHub Issue Templates** — Five structured YAML issue form templates (bug report, feature request, performance, UI/UX, documentation) optimized for autonomous agent resolution, with component-to-file mapping hints, required environment fields, severity/scope dropdowns, and blank issues blocked
- **Bundle analysis flag** — `node esbuild.mjs --analyze` prints per-bundle size breakdowns via esbuild metafile
- **EditorConfig** — `.editorconfig` for consistent cross-editor formatting (indent, line endings, trailing whitespace)
- **CSS module type declaration** — `src/global.d.ts` declares `*.css` modules for TypeScript 6.0 `noUncheckedSideEffectImports` compatibility

### Changed

- **TypeScript 6.0**
- **ESLint ecmaVersion 2020 → 2022**
- **All dependencies updated to latest**
- **Removed unused `@exodus/bytes` devDependency**
- **Resolved `fast-xml-parser` moderate vulnerability (GHSA-jp2q-39xq-3w4g)**
- **Fixed `no-useless-assignment` lint error in `App.tsx` keyboard navigation**

### Security

- **SSRF redirect validation** — All HTTP redirect handlers (Http2Client + NuGetService) now validate redirect targets via `isSafeRedirectTarget()`, blocking redirects to private/loopback IPs (10.x, 172.16-31.x, 192.168.x, 169.254.x, localhost, ::1) and HTTPS→HTTP downgrades
- **ZIP-SLIP path traversal prevention** — nupkg README extraction now rejects zip entries with `..`, leading `/`, or backslash path traversal patterns; nuspec-provided readme paths are also validated
- **DOMPurify hardening** — Explicit `ALLOWED_URI_REGEXP` (https/http/mailto only), `FORBID_TAGS` (style, form, input, textarea, select, button), and `FORBID_ATTR` (style) restrictions added to markdown sanitization

### Changed

- **TypeScript strictness** — Added `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noImplicitOverride` to tsconfig.json
- **ESLint strict enforcement** — Promoted all `warn` rules to `error` (`curly`, `eqeqeq`, `no-throw-literal`, `semi`, `prefer-const`, `@typescript-eslint/no-unused-vars`, `react-hooks/exhaustive-deps`); added `no-explicit-any` (warn), `no-non-null-assertion` (warn), `no-console` (warn, allows warn/error)
- **Eliminated all `any` types** — Replaced `fetchJson<any>` with typed NuGet API response interfaces (`NuGetSearchResponse`, `NuGetRegistrationEntry`, `NuGetRegistrationPage`); replaced `catch (error: any)` with `unknown`; replaced `handleMessage(message: any)` with `WebviewMessage` type
- **Resolved npm audit vulnerabilities** — Fixed `brace-expansion` and `picomatch` transitive vulnerabilities

## [1.15.1] - 2026-03-27

### Fixed

- **SSRF redirect handling for relative URLs** — `isSafeRedirectTarget()` now resolves relative `Location` headers against the original URL; all 11 redirect sites across Http2Client.ts and NuGetService.ts pass the resolved absolute URL to recursive calls
- **Update operation version guard** — `executeSingleOperation()` now throws early if version is missing for update operations instead of silently passing an empty string

## [1.14.1] - 2026-03-19

### Fixed

- **Sidebar browse install uses wildcard version** — The sidebar "+" button now explicitly passes `--version <latest>` to the `dotnet add package` CLI command, preventing wildcard or floating version references in the `.csproj` file

## [1.14.0] - 2026-03-18

### Added

- **Installed tab count badge** — The Installed tab in the main panel now shows a count badge with the number of installed packages, matching the existing Updates tab badge and the sidebar's Installed section header badge
- **Installed tab vulnerability badge** — The Installed tab shows a severity-colored vulnerability badge (with warning icon and count) when any installed packages have known vulnerabilities, colored by highest severity (Low/Moderate/High/Critical)
- **Installed tab @vulnerable filter** — Type `@vulnerable` in the Installed tab filter to show only packages with known security vulnerabilities, with `@`-prefix dropdown auto-complete matching the sidebar pattern
- **Filter funnel button** — Added a filter funnel icon button (matching VS Code's native Extensions sidebar) to both the sidebar search and Installed tab filter bar, providing one-click access to all available `@`-prefix filters

### Fixed

- **Sidebar wrong-project packages on startup** — Fixed multi-project workspaces showing packages for the wrong project when opening the sidebar, caused by a ref timing race between `state` and `projects` message handlers. Also added `projectPath` validation on `installedPackages`/`packageUpdatesMinimal` responses to discard stale out-of-order replies, and removed the same-project guard in `projectChanged` so re-selecting the current project triggers a refresh
- **Bulk install deferred restore** — `executeBulkInstall` now uses `--no-restore` per project and runs a single `dotnet restore` at the end of the batch, matching the existing bulk update/remove pattern and properly respecting the `noRestore` setting

## [1.13.0] - 2025-03-12

### Added

- **Source-targeted install and update operations** — Install and update CLI commands now pass `--source` to `dotnet add package` when the winning source is known, avoiding redundant probing of all configured NuGet sources and significantly speeding up single and bulk operations in multi-source environments
- **Clear NuGet HTTP Cache command** — New `nUIget: Clear NuGet HTTP Cache` command in the Command Palette for explicitly clearing the dotnet NuGet HTTP cache when needed

### Changed

- **Background source health monitor** — Source validation moved from blocking per-search pre-validation to a self-scheduling background monitor that validates all sources at startup and re-checks at TTL expiry (120s for failures, 5min when healthy), eliminating 3s search delays in multi-source environments
- **Pre-validation timeout reduced to 3 seconds** — Source health pre-validation timeout lowered from 5s to 3s for faster search startup when unreachable sources are present
- **Refresh no longer clears NuGet HTTP cache** — Refresh buttons in both the full manager and sidebar no longer run `dotnet nuget locals http-cache --clear` (0–15s process spawn), making refresh near-instant

## [1.12.0]

### Added

- **VS Code-style search progress indicator** — Sidebar now shows a native-style indeterminate linear progress bar (animated 2px dash sliding left-to-right) below the search input during browse searches, installed loading, and update checks

### Changed

- **Native sash styling** — Sidebar and main panel sashes now use the native VS Code pattern: transparent hit area with a `::before` pseudo-element for the accent line, plus a 300ms hover delay to prevent flash on cursor pass-through

### Fixed

- **Vulnerability data not loading** — Vulnerability base JSON (~15-20 MB) exceeded the 10 MB response size limit, silently returning no data. Vulnerability fetches now use gzip/deflate compression (~2-3 MB transfer), fixing missing shield badges on installed packages

## [1.11.0]

### Added

- **Vulnerability scanning for installed packages** — Fetches NuGet V3 VulnerabilityInfo index, enriches installed packages with vulnerability data (severity + advisory URL), displays color-coded shield badges on package rows and detailed advisory links in the details panel
- **Package size display** — Shows nupkg download size (via HEAD request to flat container) in the details panel, formatted as KB/MB
- **Offline metadata fallback** — When all NuGet sources are unreachable, reads `.nuspec` from the local global-packages cache (`~/.nuget/packages/`) to display basic metadata (description, authors, dependencies) with an "Offline" indicator
- **Optimistic UI updates after package operations** — Install, update, remove, and bulk operations now immediately update the updates list and badge counts without waiting for a full re-check, significantly improving perceived responsiveness
- **Per-package failure tracking in bulk operations** — Bulk update/remove result messages now include `failedPackageIds` (single-project) and `perProjectFailedIds` (all-projects), enabling accurate optimistic state when some packages fail
- **Operation-aware cross-panel sync** — Main panel now sends operation details (type, packageId, projectPath) to the sidebar instead of triggering a full refresh, enabling surgical sidebar state updates
- **Lightweight sidebar notification path** — New `notifySidebarOfChange()` method skips `clearNuGetHttpCache()` and source re-fetch after operations, eliminating a 0–15 second process spawn per operation

### Fixed

- **Sidebar installed packages now sorted alphabetically**
- **Sidebar updates now sorted alphabetically**
- **`getPackageSize` nupkg URL missing trailing slash normalization**
- **`headRequestContentLength` double-resolve on timeout**
- **Vulnerability badge pluralization typo ("vulnerabilityy")**
- **Offline nuspec dependency parsing ignoring ungrouped deps and attribute order**
- **`getPackageSize` blocking metadata flow sequentially instead of parallel**
- **`getVulnerabilities` missing `private` access modifier**
- **`isNewerVersion` incorrect comparison when SemVer build metadata present**
- **Extension activation unhandled promise rejection on project file discovery**
- **`findNuGetConfigs` single filesystem error aborting all config file discovery**
- **WorkspaceCache arbitrary eviction ordering for permanent (no-TTL) entries**
- **Sidebar package rows missing keyboard focus-visible indicator**
- **DraggableSash storing mutable state on function object via `as any`**
- **NuGetPanel message handler missing `default` case in switch**
- **`refreshDebounceRef` not cleared on App unmount**
- **CSP `img-src` redundant domain entries covered by wildcards**
- **Http2Client double-resolve in `fetchJsonHttp1WithDetails`**
- **CredentialService DPAPI command injection hardening**
- **Sidebar missing concurrent operation guard**
- **Sidebar CSP overly permissive for `img-src`**
- **Bulk operation early exits leaving UI in loading state**
- **`bulkInstall` missing topological sort for project dependencies**
- **Sidebar `bulkUpdatePackages` missing topological sort**
- **Sidebar `checkAllProjectsInstalled` not echoing `context` field**
- **`getTransitiveMetadata` missing error response on failure**
- **Sidebar `bulkUpdateAllProjects` early exit missing response message**
- **`assetsJsonCache` unbounded growth within TTL window**
- **HTTP/2 session pool stale entry cleanup before eviction**
- **File watcher debounce timeout not cleaned on extension disposal**
- **All 5 npm audit vulnerabilities resolved** — Updated dompurify (XSS), fast-xml-parser (stack overflow), ajv (ReDoS), minimatch (ReDoS), and underscore (DoS)
- **Sidebar sash position not persisted across VS Code sessions**
- **"Load all projects" toggle visible in Updates section with single project**
- **Failed operations no longer trigger optimistic sidebar updates**
- **Sidebar's own failed operations no longer clear update badges**
- **Sidebar `_notifyMainPanel()` no longer fires after failed operations** — install/update/remove from sidebar only refresh main panel when the operation succeeded
- **Bulk install no longer notifies sidebar when all installs failed**

### Changed

- **Panel operation logic extracted to `NuGetOperations.ts`** — Install, update, remove, and all bulk operation variants deduplicated into shared functions with `OperationContext` interface. `topologicalSortByDependency` moved to `NuGetUtils.ts`.
- **`detailsPanelContent` memoized with `useMemo`** — BrowseTab no longer re-renders when unrelated App state changes
- **`findNuGetConfigs` parallelized** — File existence checks now run concurrently via `Promise.all`
- **DraggableSash ARIA attributes** — Added `role="separator"`, `aria-orientation`, and `aria-label`
- **TypeScript target bumped from ES2020 to ES2022** — Enables `Array.at()`, `Object.hasOwn()`, Error `cause`, and RegExp `/d` flag
- **Dependencies updated** — `@tanstack/react-virtual` 3.13.18→3.13.21, `marked` 17.0.1→17.0.4, `esbuild` 0.27.2→0.27.3, `@types/vscode` 1.108.1→1.109.0, `typescript-eslint` 8.56.0→8.56.1
- **HTTP/2 stale session cleanup moved to periodic interval** — Removes per-request O(n) scan of all sessions; stale entries now pruned every 30 seconds
- **`installedPackages` setter uses content comparison** — Skips re-render when the same `id@version` set is received, preventing cascading downstream effects
- **Transitive prefetch delay reduced from 2 000 ms to 500 ms** — Transitive dependency data loads sooner after direct packages finish
- **Dependency group headers keyboard accessible** — Added `role="button"`, `tabIndex`, `aria-expanded`, and Enter/Space key handlers
- **Source settings and warning indicator accessibility** — Added `aria-label`, `role="button"`, `tabIndex`, and keyboard handlers
- **Sidebar no longer does full re-fetch after every operation** — Previously cleared all updates and re-requested `checkAllProjectsUpdates` + `checkAllProjectsInstalled` after every install/update/remove. Now surgically filters affected packages from update lists
- **Sidebar sections independently expandable** — Both Installed and Updates sections can be open simultaneously with a draggable divider between them (mimics native VS Code sidebar behavior). Default is 50/50 split; double-click sash to reset
- **Main panel refresh handler debounced** — Rapid refresh messages from sidebar operations are collapsed with a 300ms debounce to avoid redundant re-fetches
- **`checkPackageUpdates` effect skip on optimistic update** — After an operation where the update outcome is already known, the `installedPackages` change effect skips the redundant `checkPackageUpdates` request
- **`bulkUpdateAllProjectsResult` no longer triggers `checkAllProjectsUpdates`** — Optimistic state clearing replaces the expensive full re-check; background timer or manual refresh reconciles if needed

## [1.10.0] - 2026-03-02

### Added

- **Centralized refresh button** — Main panel header now has a refresh button (sync icon) to the right of the source settings gear, clearing all server and client caches and syncing the sidebar

### Changed

- **InstalledTab per-section refresh button removed** — Replaced by the centralized header-level refresh button

### Fixed

- **Load all projects toggle not reset on project change**
- **Sidebar section content scrolling prematurely with available space**
- **Floating version packages showing update actions in sidebar**
- **New package versions not found in updates sections**
- **Stale dotnet NuGet HTTP cache blocking version discovery**

## [1.9.2] - 2026-03-01

### Fixed

- **Multi-project bulk update/remove ordering** — Projects are now topologically sorted by `<ProjectReference>` dependency order before processing, and all `dotnet restore` calls are deferred to a final phase after all updates/removals complete. Prevents C# Dev Kit "unable to restore" errors during batch operations across interdependent projects.
- **Per-package topological sort in multi-project bulk update** — Packages within each project are now sorted by NuGet dependency order during multi-project bulk updates, consistent with single-project bulk update behavior.

## [1.9.1] - 2026-02-19

### Fixed

- **Security: fast-xml-parser DoS vulnerability (GHSA-jmr7-xgp7-cmfj)**

## [1.9.0] - 2026-02-19

### Added

- **"Manage NuGet Sources…" in sidebar source picker** — Source picker quick pick now includes a divider and a gear-icon action at the bottom that opens the main panel with the source settings overlay

### Changed

- **API-first search for single nuget.org source** — When only one nuget.org source is active, Browse tab search uses the NuGet V3 SearchQueryService API directly via HTTP/2 instead of spawning a CLI process + N enrichment API calls, reducing search latency from ~2-4s to ~100-300ms

### Fixed

- **API-first search skipping private source results**
- **API-first search visual mismatch with CLI results**

## [1.8.0] - 2026-02-18

### Fixed

- **Sidebar project toggle tooltips mismatch**
- **Installed tab collapse/expand all buttons hidden in single-project mode**

### Added

- **Multi Install** — Install a package to multiple projects at once from the Browse tab details panel with a project picker dropdown
- **All-Projects Installed View** — Load installed packages across all projects in both the Installed tab (full manager) and sidebar Installed section, with collapsible per-project sections, client-side filtering, and bulk uninstall across all projects
- **Toolbar icon buttons** — Replaced text-based "Select all/Deselect all" and "Load all projects" controls with compact codicon icon buttons (check-all, expand-all, collapse-all, single/all-projects toggle) in both Installed and Updates tab toolbars

### Changed

- **Multi Install hidden when package is installed** — Multi Install button only appears when the package is not installed in the currently selected project to avoid scope confusion with the single-project Uninstall button
- **Consistent project sorting across all multi-project views** — All multi-project sections (Installed tab, Updates tab, sidebar Installed/Updates, Multi Install dropdown) now sort projects alphabetically by name with the currently selected project always pinned first, matching the project selector dropdown order

### Fixed

- **Multi Install version-aware dropdown**

## [1.7.0] - 2026-02-18

### Added

- **Full manager search clear button** — Inline clear button in the Browse tab search box using the standard VS Code `clear-all` codicon
- **ClearAllIcon component** — New `ClearAllIcon` SVG icon component matching the VS Code `clear-all` codicon for consistent search clear buttons

### Fixed

- **Spinner stuck on full manager open** — Fixed "Searching..." spinner persisting indefinitely when opening the full manager with a cached search query; the `restoreSearchQuery` handler now correctly sets `searchQuery` state and uses proper sources/prerelease settings
- **Sidebar search focus on open** — Search input now auto-focuses when the sidebar panel is opened or re-shown, matching native VS Code sidebar behavior
- **Open full manager clears sidebar search** — Opening the full manager no longer clears the sidebar's active search results; cross-panel sync now guards against redundant source/project change messages
- **Remove source icon invisible on dark themes** — Replaced `opacity`-based visibility with `color` CSS variables (`--vscode-descriptionForeground` / `--vscode-errorForeground`) per project icon visibility conventions
- **Sidebar clear icon updated to clear-all codicon** — Replaced `CloseIcon` with `ClearAllIcon` for consistency with VS Code's standard search clear icon
- **VSIX package size bloat** — Excluded `docs/` directory (contains demo GIF) from VSIX packaging; README references the GIF via absolute GitHub URL so marketplace rendering is unaffected

### Changed

- **README overhaul**

## [1.6.0] - 2026-02-18

### Added

- **Native VS Code icon system** — Replaced all emoji/Unicode character icons (⚙️, ⚠️, ✓, ▶/▼, 🔄, 📏, ⬇, ⏳, 🗑️, ←/→, ✕, ℹ️) with inline SVG components matching VS Code's codicon system in new `icons.tsx` module

### Fixed

- **README audit fixes** — Fixed broken emoji characters, updated outdated sidebar description (removed Browse section/Activity Bar badge refs), added missing `nuiget.searchResultLimit` setting, aligned `noRestore` description with package.json, documented Cross-Project Updates/Installed Tab Filter/Cross-Panel Sync/Bulk Operations, added editor title bar tip
- **High-contrast theme support** — Added `body.vscode-high-contrast` and `body.vscode-high-contrast-light` CSS rules with `--vscode-contrastBorder` and `--vscode-contrastActiveBorder` for all interactive elements in both main panel and sidebar
- **Reduced-motion accessibility** — Added `@media (prefers-reduced-motion: reduce)` rules to disable spinner, icon, and tab transition animations in both main panel and sidebar
- **Icon CSS utilities** — Added `.inline-icon`, `.codicon-loading` spin animation, and icon-specific color rules for verified badges, warnings, and settings gear
- **Sidebar ARIA improvements** — Added `role="search"` wrapper, `role="searchbox"` and `aria-label` on search input, `role="listbox"`/`role="option"` on filter dropdown, `aria-label` on action buttons, `:focus-visible` outlines on section action buttons and search clear button

### Changed

- **Tab bar uses VS Code tab tokens** — Tabs now use `--vscode-tab-activeForeground`, `--vscode-tab-inactiveForeground`, `--vscode-tab-hoverBackground`, `--vscode-tab-activeBorderTop`, and `--vscode-editorGroupHeader-tabsBackground`
- **Modal overlay uses theme-aware backdrop** — Source settings overlay uses `color-mix()` with `--vscode-editor-background` and `backdrop-filter: blur(2px)` instead of hardcoded `rgba(0,0,0,0.5)`
- **Modal uses widget tokens** — Source settings modal uses `--vscode-editorWidget-background` and `--vscode-editorWidget-border`
- **Spinner uses progress bar token** — Loading spinner accent color uses `--vscode-progressBar-background` instead of `--vscode-focusBorder`
- **Deduplicated checkbox CSS** — Consolidated three near-identical checkbox styling blocks into a single shared selector group
- **Button border tokens** — Primary and secondary buttons now include `--vscode-button-border` for proper theme integration
- **List selection foreground** — Selected package items now set `--vscode-list-activeSelectionForeground` for correct text color
- **Removed all `!important` overrides** — Replaced 6 `!important` usages with higher-specificity selectors
- **Sidebar icons consolidated** — Removed inline SVG definitions from `PackageRow.tsx`, `SectionHeader.tsx`, and `SidebarApp.tsx`; all icons now import from shared `icons.tsx` module
- **Sidebar icon visibility uses color tokens** — Section action buttons and search clear button switched from `opacity` to `color: var(--vscode-descriptionForeground)` / `var(--vscode-foreground)` pattern
- **Sidebar filter dropdown shadow** — Uses `var(--vscode-widget-shadow)` instead of hardcoded `rgba(0, 0, 0, 0.3)`

### Fixed

- **Hardcoded highlight.js colors** — Replaced hardcoded `#6a9955`, `#608b4e`, `#008000` comment/doctag colors with `var(--vscode-editorLineNumber-activeForeground)` fallbacks
- **Settings gear icon barely visible**
- **Verified badge not vertically aligned with author text**
- **Update arrow misaligned in updates tab**
- **Close button double-opacity compounding**
- **CSP hardened for style-src** — Moved inline `<style>` blocks from NuGetPanel.ts and NuGetSidebarPanel.ts to external CSS files, removing `'unsafe-inline'` from `style-src` directive
- **CSP hardened for script-src** — Removed `'unsafe-inline'` from `script-src` directive; both panels only use external `<script src>` tags
- **`$(project)` literal text in sidebar** — Was displaying `$(project)` as literal text in welcome message (codicon syntax doesn't render in webviews)
- **Sidebar Unicode arrow `→`** — Replaced with `ArrowRightIcon` SVG component in package update version display

## [1.5.3] - 2026-02-16

### Changed

- **Sidebar updates section codicons** — Selected project now uses outlined collection icon; all projects uses filled collection icon without border
- **Sidebar title bar codicon order** — Reordered to: Include prerelease, Project, Sources, Refresh, Open Full Manager
- **Sidebar package row truncation** — Version truncates first (down to major.minor), then package name truncates

## [1.5.2] - 2026-02-16

### Added

- **eslint-plugin-react-hooks** — Added React Hooks linting rules (`rules-of-hooks` as error, `exhaustive-deps` as warning) to catch stale closure and hook order bugs at lint time
- **Shared `compareVersions` utility** — Unified version comparison logic in `types.ts`, replacing inline implementations in `PackageDetailsPanel`
- **Shared `topologicalSortByDependency` utility** — Extracted from duplicate Kahn's algorithm implementations in `NuGetPanel.ts` for bulk update and remove operations

### Changed

- **NuGetService module split** — Extracted types into `NuGetTypes.ts` (~120 lines) and utilities into `NuGetUtils.ts` (~300 lines), reducing `NuGetService.ts` from ~4280 to ~3400 lines
- **App.tsx component extraction** — Extracted `SourceSettingsOverlay`, `DraggableSash`, and `markdownSetup` into separate modules, reducing `App.tsx` from ~1800 to ~1230 lines
- **SourceSettingsOverlay self-contained state** — Source settings modal now owns its own form state (add source form, confirm remove dialog) via `forwardRef`/`useImperativeHandle`, reducing prop drilling and state declarations in `App.tsx`

### Fixed

- **HTTP timeout and redirect safety** — Added request timeouts to `fetchText` and `downloadFile`, max redirect depth limits to all HTTP methods across `NuGetService` and `Http2Client`, and download size limits to prevent resource exhaustion
- **InstalledTab virtualization** — Installed packages list now uses `@tanstack/react-virtual` virtual scrolling for improved performance in large projects
- **SemVer 2.0 prerelease comparison** — `isNewerVersion` now compares prerelease segments per SemVer 2.0 spec (numeric segments as integers, string segments lexicographically)
- **Update check concurrency** — `checkPackageUpdates` and `checkPackageUpdatesMinimal` now use `batchedPromiseAll` (concurrency: 16) instead of unbounded `Promise.all`
- **HTTP/2 request-level timeouts** — Individual HTTP/2 stream requests now have 10s timeouts, preventing hangs when servers accept connections but never respond
- **Response body size limits** — All HTTP fetch methods now abort responses exceeding 10 MB to prevent out-of-memory conditions
- **Sidebar type unification** — Sidebar types now imported from shared `types.ts` instead of local duplicates, fixing `InstalledPackage.versionType` drift (`string` vs `VersionType` union)
- **buildChain memoization** — Transitive dependency chain resolution now caches results per package, preventing exponential recursion on large dependency graphs
- **`fetchJsonHttp1` infinite redirect loop**
- **`NuGetSource` type missing `configFile` field**
- **`DraggableSash` `onDragEnd` stale closure**
- **Array mutation in `getPackageVersionsFromSource`**
- **`execWithTimeout` maxBuffer limit**
- **Consolidated `NuGetSource` interface definitions**
- **Concurrent operation guard for install/update/remove**
- **Stale installed packages visible during project switch**
- **Forced background update check dropped during in-flight check**
- **JSON.parse on truncated response in HTTP/1.1 fallback**
- **Sidebar refresh not clearing failed endpoint cache**
- **Main panel not refreshing on external .csproj changes**

## [1.5.1] - 2026-02-16

### Fixed

- **Deferred restore for bulk updates** — Bulk update operations now use `--no-restore` per package and run a single `dotnet restore` at the end of the batch, matching the existing bulk remove pattern

## [1.5.0] - 2026-02-16

### Fixed

- **Sidebar badge not showing until section expanded**
- **Refresh button not clearing stale update data**
- **"Update to Version" context menu installing directly instead of showing version picker**
- **Background update check blocked on refresh**
- **Sidebar updates not refreshing on external .csproj changes (e.g. git checkout)**
- **"Update All" button not updating packages on first click**
- **Garbled output channel header for "Update All" across multiple projects**
- **Notification spam during batch update**

### Changed

- **CLI commands use .NET 10 noun-first syntax on SDK 10+**

## [1.4.2] - 2026-02-16

### Changed

- **Native Sidebar Styling** — Search input now matches the Extensions view (wrapper with clear button), section chevrons use SVG with rotation animation, section headers match native VS Code padding and height
- **Activity Bar badge removed** — Section header badges now provide update counts; the Activity Bar icon badge has been removed
- **Extensions-style sidebar search** — Search box now works like VS Code Extensions view: plain text searches NuGet with 300ms debounce (min 2 chars), `@installed` filters installed packages, `@updates` filters updates. Typing `@` shows an auto-completing filter dropdown. Sections hidden during search; Installed + Updates sections shown by default.

### Removed

- **Recent searches**
- **Browse section header**

### Fixed

- **Activity Bar badge race condition**

## [1.4.1] - 2026-02-16

### Fixed

- **Conditional sidebar visibility** — Activity Bar icon and sidebar only appear when the workspace contains compatible project files (.csproj, .fsproj, .vbproj). Dynamically updates when project files are added or removed.

## [1.4.0] - 2026-02-15

### Added

- **Sidebar Panel** — Brand new Activity Bar panel with Browse, Installed, and Updates sections in a compact single-column layout. Always uses lite mode for maximum speed. Source/project/prerelease selection via title bar QuickPick commands. Package actions via hover buttons and right-click context menus. Update badge on the Activity Bar icon. Cross-view sync with the main panel.
- **Sidebar Keyboard Navigation** — Arrow Up/Down, Home/End, Enter, Ctrl+Enter (install/update), and Delete (uninstall) in sidebar package lists, matching the main panel's keyboard behavior
- **Sidebar Background Update Monitoring** — Updates are checked automatically in the background (5s after activation, on project file changes, and every 10 minutes). The Activity Bar badge shows the update count without needing to open the sidebar.
- **Cross-panel source & project sync** — Source and project selections are now shared bidirectionally between the main panel and sidebar. Changing either in one view updates the other in real time.
- **Sidebar default collapsed sections** — All sidebar sections start collapsed for a cleaner initial look. Searching auto-expands the Browse section.
- **Keyboard shortcut hints in tooltips** — Action buttons now show keyboard shortcuts in parentheses (e.g., Install (Enter), Uninstall (Del), Clear filter (Esc))

## [1.3.0] - 2026-02-14

### Added

- **Load All Projects Updates** — New "Load all projects" checkbox on the Updates tab that loads and displays package updates from all projects in the workspace simultaneously. Results are grouped by project with headers. Bulk "Update All" works across all projects with per-project output logging. Speeds up multi-project workspaces by skipping metadata (icons, authors, verified status) during load.

### Changed

- **Project dropdown sorting**

## [1.2.1] - 2026-02-11

### Fixed

- **Marketplace showing "Works with: Universal" instead of Desktop**

## [1.2.0] - 2026-02-11

### Fixed

- **Full Search Slow With Unreachable Sources**
- **Refresh Button Not Retrying Sources**
- **Package Details Missing Published Date**

### Changed

- **Failed Endpoint Cache TTL Increased to 120s**
- **Refresh Button Moved to Direct Packages Header**
- **Unified Metadata Fetching (2× Fewer HTTP Calls)**
- **Sliding-Window Concurrency**
- **Verified Badge in Package Details Panel**

## [1.1.2] - 2026-02-11

- **Batch Uninstall Only Removing One Package**
- **Notification Spam During Batch Uninstall**

## [1.1.1] - 2026-02-10

### Fixed

- **Slow Installed Tab with Unreachable Sources**
- **Redundant project.assets.json Parsing**
- **Transitive Prefetch Network Contention**

## [1.1.0] - 2026-02-10

### Added

- **Installed Tab Filter** - Compact client-side filter input on the Installed tab to quickly find packages by ID. Case-insensitive contains match, no HTTP calls. Clear button (×) and Escape key to reset. Header shows filtered count (e.g., "3 of 12"). Persists across tab switches, clears on panel close.

### Changed

- **Architecture: Component Decomposition**
- **Performance: List Virtualization**
- **Performance: Memoized README Parsing**
- **Performance: React.memo on DraggableSash**
- **Performance: Consolidated Message Handler**
- **Performance: Memoized Details Panel**

### Fixed

- **Transitive Metadata Circular Dependency**
- **Transitive Packages Not Loading**
- **Transitive Spinner Stuck on Project Change**
- **Transitive Stale After Bulk Remove**
- **Source Dropdown Not Resetting on Remove**
- **Missing `useMemo` Deps in InstalledTab**
- **Inline Callbacks Defeating React.memo**

## [1.0.0] - 2026-02-05

Initial release of nUIget - a Visual Studio-style NuGet Package Manager for VS Code.

### Features

- **Visual Studio-Style GUI** - Split-panel layout with Browse, Installed, and Updates tabs
- **Package Management** - Install, update, and remove NuGet packages via dotnet CLI
- **Multi-Project Support** - Manage packages across multiple .NET projects (.csproj, .fsproj, .vbproj)
- **Source Management** - Configure NuGet sources with settings cog (⚙️) to enable/disable/add/remove sources
- **Credential Support** - Reads credentials from nuget.config and Windows Credential Manager
- **Transitive Dependencies** - View transitive packages per target framework with "Required by" chains
- **Updates Tab** - Shows packages with available updates, badge count, and prerelease support
- **Bulk Operations** - Select multiple packages for batch uninstall with topological sort
- **README Display** - View package README files with syntax-highlighted code blocks and copy button
- **Keyboard Navigation** - Arrow keys to navigate, Ctrl+Enter to quick install, Delete to uninstall
- **Quick Search** - Real-time search suggestions with recent search history
- **Full Theme Support** - Adapts to VS Code light and dark themes via CSS variables
