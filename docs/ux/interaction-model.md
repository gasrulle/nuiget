# nUIget interaction model

This document defines how the two surfaces (main panel, Activity Bar sidebar) behave, what every
visible state means, and which `data-testid` hooks UI tests may rely on. Feature code follows this
document; when behaviour changes, change this document in the same pull request.

**Version 2 (2026-10-23)**, the target of the UX overhaul, replaces version 1 (2.0.0) in place. Its rule is the
workbench's: the panel and the sidebar behave like built-in views (the Extensions view, the Settings editor, the
side-bar panes) that manage NuGet packages. The decisions behind it are ADR-010 (no layering), ADR-011 (the host's
look and VS Code's size tokens), ADR-012 (icons) and ADR-013 (keyboard and menus); the numbers live in the Design
System (docs/design/design-system.md), where each has the measurement that checks it. The owner's design rounds
decided the forks this file depends on: the Extensions row in the main panel (D-A) and 22 px compact rows in the
sidebar (D-B), one grouped list per view (D-C, composition A), sidebar Enter opening the main panel on the row (D-D)
and success shown in place (D-E, D50) in round 1; the Browse loading state (F3a) in round 2.
Until the item that implements a section lands, the tree behaves as version 1 of this file described; the UX
execution plan names the item for each difference.

## 1. Surfaces and their jobs

| Surface | Purpose | Density |
|---|---|---|
| **Main panel** (`nUIget` editor tab) | Full package management: browse/search with details and README, installed list with transitive dependencies, updates with bulk actions, source settings. | Comfortable rows, the Extensions row (round 1; the 78 px card of D15 is retired): 72 px high, a 36 px icon at the content inset and two lines, the name with its badges, then the version and the authors with the Verified mark; the row's actions sit inside its hover and selection band, and no line separates rows. What each list shows on the two lines (Browse's downloads and description included) is the row spec of the Design System. Every row of one scroll container starts its icon and its text at the same x (a row without a check mark keeps the column); hover, selection and focus cover the whole row, its actions included; at most three actions show, on hover and on focus; the name truncates last; below 250 px of list width the icon is 24 px and below 200 px it is hidden (the Extensions breakpoints); an update reads `old → new` with the new version marked; every row has the tooltip `id version`. A selected row takes the list's selection colours (the active ones while the list has focus, the inactive ones otherwise) and a focused row a 1 px outline; no accent bar. Split list/details layout. |
| **Sidebar** (Activity Bar view) | At-a-glance installed/updates for the active project with quick actions; browse via the search box. | Compact rows 22 px high, the workbench's tree row (round 1): no icons, no descriptions, name first; a long version shortens with an ellipsis before the name does; the tooltip `id version`; Installed and Updates rows sorted by id and indented to their section title. The sections are pane headers like the workbench's own: 22 px with an 11 px bold uppercase title in the classic look, 28 px with a 12 px semibold title in the host's casing and a hover tint under Modern UI; collapsible, with a draggable split; the count and the header's actions (Update all) keep the header's end inset. QuickPicks for choices (project, source, versions); the row actions menu is VS Code's own (§5). Update all in the Updates header, confirmed in-panel. |

Both surfaces follow the workbench's look (ADR-011): Modern UI, VS Code's default since 1.139, or the classic look
when the user turned it off. The host hands both webviews the look, the layout density and the header-casing setting;
the metrics that differ between the looks switch with it (section-header height and type, the header's hover tint, row
corners and inset, the tab strip's height, scrollbar thickness, the count badge, focus after a click), and nothing else
does. Rows, buttons, inputs, selects, check boxes and icons are the same in both looks.

Both surfaces show the **same active context** — project, source, prerelease, restore toggle —
owned by the host (`SessionStore`). Changing it in one surface changes it in the other within one
broadcast. The active project and source are always visible: in the main panel as the header's selectors; in the
sidebar the view title names the project, the header line under it names the source (`sidebar-source`; "All Sources"
when none is selected), and the title-bar actions show the restore and pre-release state and the project and source
pickers (four actions, DS-OVERFLOW-4); Refresh and Manage NuGet Packages are items of its `...` menu. A sidebar section
header shows its actions on the section's hover and focus, as the workbench's pane headers do (UX-P3.7b).

The main panel header shows the title "Manage NuGet Packages", the Restore After Operations and
Include Pre-Release check boxes, the project and source selectors (a source the host could not reach
is marked "(unreachable)", and a warning button beside the gear retries it) and a refresh button
that is disabled while it runs. Its controls have the workbench's sizes (buttons and selects 26 px with a 12 px label,
check boxes 18 px). When it does not fit, it wraps and every control line ends at the inset.

Layout rhythm, both surfaces: content starts at one inset (16 px in the main panel: the title, the search box, the
tab labels, the toolbars, the section chevrons and the row content); every header and toolbar has equal start and end
insets and equal top and bottom insets; gaps between sibling blocks come from the 4 px spacing ramp, 4 px inside a
group and 8 px between groups. No container of controls (tab strip, toolbar, header, details actions) scrolls
sideways: each has a minimum width and a stated way to give way below it (wrap, icon-only, hide by priority).

## 2. Modes (driven by the search box)

`parseSearchQuery(text)` yields one of:

| Mode | Trigger | Main panel shows | Sidebar shows |
|---|---|---|---|
| `default` | empty box | Tabs **Installed** / **Updates** (with count badges; the Installed tab also shows how many packages have known vulnerabilities once the metadata is known), and **Consolidate** under All Projects (§3) | Sections **Installed** / **Updates** (collapsible, draggable split) |
| `browse` | plain text + Enter (quick-search suggestions while typing, grouped per source, with a loading row; ArrowRight lists versions and Ctrl+Enter installs, §5) | Browse results list + details; tab bar hidden | Flat browse results (Enter or 300 ms debounce, min 2 chars); Enter on a row opens it in the main panel, Ctrl+Enter installs it, or, for a package that has a central entry in a CPM project, opens the actions menu (§5) |
| `installed` | `@installed <filter>` | Installed tab filtered client-side | Installed section filtered |
| `updates` | `@updates <filter>` | Updates tab filtered | Updates section filtered |
| `vulnerable` | `@vulnerable` | Installed tab, vulnerable packages only: the direct and the transitive rows known vulnerable, each badge naming its highest severity in a word and a glyph, with the count when there are several (UX-P5.1b); the Transitive group opens while one of its rows is known vulnerable, unless the user collapsed it under the filter, and shows as it was once the filter leaves; nothing is persisted (UX-P5.1a) | *(not offered)* |

Typing `@` opens a prefix dropdown (ArrowUp/Down, Enter/Tab select, Escape dismiss). Escape in a
non-empty box clears it (returns to `default`); Escape in an empty box blurs. Ctrl+DownArrow (Cmd+DownArrow on macOS)
moves focus from the box to the list it drives, and Ctrl+UpArrow (Cmd+UpArrow) in that list moves it back (§5); inside
an open dropdown the arrows keep moving through it. The box has a Clear button and a Filters button that puts `@` in
it (pointer helpers, not stops of the Tab order).

## 3. "All Projects"

Selecting **All Projects (N)** sets `selectedProject = ALL_PROJECTS`. It means *every supported
project discovered in the workspace* (all workspace folders), grouped by workspace folder when
there are several. Solution membership is not consulted in 2.0 (see ADR-000). Unsupported
projects appear with an Unsupported section (badge and sentence) explaining why (`packages.config`, non-SDK-style); a
project whose SDK is below 10 lists its packages read-only.

In this mode:
- Each view is one grouped list (D-C, round 1, composition A; §5): in the main panel's Installed and Updates tabs
  every project is a group row of the tab's one list, with its packages under it, and the transitive aggregate is
  the last group row; in the sidebar each pane (Installed, Updates) stays a pane and its list is one grouped list with
  a group row per project. One tab stop and one scroller per view; ArrowUp and ArrowDown cross groups; ArrowLeft and
  ArrowRight collapse and expand a group row as the workbench's trees do. The per-project lists of 2.0 are retired.
  Row actions, keys and the actions menu of a package row apply to its group's project.
- A project's group row shows the project name, its count and, while the project's list is provisional, the
  provisional badge, on both surfaces and at the row's end inset (X36).
- Install from browse opens a multi-select project picker (QuickPick in the sidebar, in-panel
  dialog in the main panel; in a single project of a workspace with several, the details pane also offers Install in
  Projects..., the same picker, for a search result not installed there, and the picker lists every project itself
  when All Projects is not selected) showing where the package is already installed. A bulk install shows no preview, so it
  leaves out every Central Package Management project where the package already has a central entry (N76): the main
  panel's picker asks `cpm/preview` per CPM project when it opens and lists such a project as "centrally managed"
  (or "preview failed") without a checkbox to tick; the sidebar asks the same after the QuickPick and names the
  projects it left out. Installing there is a single install from that project, which shows the preview. A project not
  yet listed, or whose list could not be read, cannot be picked. A project whose package source mapping leaves the
  package no enabled source is described as "No package source is mapped" and stays pickable (UX-P5.10b).
- Transitive dependencies aggregate into one group row. In the main panel they are asked once the projects' lists
  answered, without a click (the side bar asks them only when opened), and the group row shows the aggregate's row count
  once they answered; under `@vulnerable` every group row reads `k of N` once the view has first settled, whatever is unknown, and the projects' and the
  aggregate's vulnerability data follow the single-project rules of §2 and §4 with one banner above the whole tree and
  "Vulnerability data is not available for these projects yet." before the first settle (UX-P5.1a).
- The main panel adds a third tab, **Consolidate** (UX-P5.3b): one flat list of the packages that at least two projects
  reference at at least two versions, a row per package reading "N versions in M projects". References a consolidation
  leaves as they are (central, SDK, unresolved, a floating version or range, one conditioned on some target frameworks)
  still count their known versions. The tab's count is the number of such packages once the projects' lists answered,
  whatever could not be compared; a project not compared (failed, not read, unsupported) is one warning banner above the
  list, and an incomplete comparison with no drift says only that banner, never "All projects use the same package
  versions.". A Consolidate tab kept from an earlier visit shows Installed while one project is selected. The tab has no
  filter prefix; a typed filter moves to its own tab.
- With ≤ 1 project the mode is automatically downgraded to that project (host normalization).

## 4. State vocabulary (every list/detail area uses exactly these)

Every screen defines each state below that can occur on it, with a marker (§8) and a named capture.

| State | Visual | Rule |
|---|---|---|
| **Loading (first)** | A 2 px indeterminate progress bar along the top edge of the region that waits (a list, a section, the details pane, the README). Installed, Updates, Transitive and the details pane add three skeleton rows under the bar on a first load (DS-STATE-2, T-16); the live region says the bar's words once per key, never on a revalidation or for data already held (the main panel's Installed, Updates, details and README, UX-P4.6; the sidebar's Installed and Updates panes, UX-P4.fix-9; Browse says "Searching" whenever a search starts with no answer shown for its text, on both surfaces, UX-P5.9b; Browse from UX-P5.9). Browse results show their rows as soon as the search answers, under the same bar, and each row's icon and authors fill in as the metadata arrives (round 2, F3a; MB3, X23, X34); every other region shows no rows until its data is there | Only when there is no previous data for the key. The bar shows where the work is, never in a shared place, and stays until the last part of the region has arrived. A project's first update check lists its rows in arrival order while it streams, so a shown row never moves, and by id at its answer (X76). |
| **Revalidating** | Existing rows stay under the same 2 px bar; the list is `aria-busy`. In Browse a new text keeps the last answered text's rows, still labelled for that text, under the bar named "Searching" and `aria-busy` until its own first rows or answer; an emptied box, a clear or a failure drops them (UX-P5.9b). The first provisional list of a project stays under the first load's bar and is `aria-busy` until its answer; the badge says fidelity, not progress (X78) | When a displayed resource was invalidated and is being recomputed. Never blank the list; a provisional answer never replaces an evaluated list: its static changes are merged into the rows shown (X7). |
| **Provisional** | A "Provisional" badge on the group row or pane header it applies to (each All Projects project row, the main panel's Direct Packages row, the sidebar's Installed pane header), at the end inset, never over a border; its tooltip explains that the evaluation is pending | `fidelity: 'provisional'`. Actions remain enabled except for `unresolved` packages. The first provisional list stays under the 2 px bar and is `aria-busy` until its answer; the badge says fidelity, not progress (X78). |
| **Unresolved** | Version cell shows "unresolved" with tooltip; row actions disabled | `declaration: 'unresolved'`; excluded from update checks. |
| **Centrally managed** | "CPM" badge on the row; version cell shows central version | `declaration: 'central' \| 'central-override'`. An update of a `central` row shows the projects it affects first (the details button, Ctrl+Enter and the actions menu, on either surface: VS Code's modal, UX-P5.11b); a `central-override` row updates in its project alone without a preview (its badge says so) and joins Update all; an uninstall removes the project's reference only and keeps the central entry (ADR-004), without a CPM dialog. |
| **Pending op** | The row's actions give way to a spinner and the row is `aria-busy`; in the details pane the buttons are disabled and the running one reads "Installing", "Updating" or "Uninstalling"; the button that was pressed keeps the focus, disabled as `aria-disabled` until the focus leaves it, and only then natively (A6, UX-P5.fix-20); a row or button whose operation waits behind a running one reads "Queued", with the spinner, and on an idle queue never does (UX-P4.7). The status bar item names what runs ("Installing Serilog", "Updating packages", "Restoring projects") and how many wait (", 2 queued") | From the moment the action is taken (the `ops/*` call, or `ops/progress` with `queued` or `running` for an operation the host started) until the terminal outcome. |
| **Settling** | The row keeps its spinner and `aria-busy` and reads "Finishing"; in the details pane both buttons stay disabled and the one that ran reads "Finishing"; nothing new is announced | From the `ops/completed` of a successful edit until the list the row sits in has answered or failed after its invalidation; dropped at once when the invalidation does not name that list or the selection changes project. A failed, cancelled or rejected outcome never settles; no timer (X31, UX-P4.8c). |
| **Succeeded op** | In place: the row and the pane show the new state (the version, the button label, the row leaving or joining a list); the live region of the surface that asked announces it, by an operation request or its row menu (the other surface says nothing there; UX-P4.6, UX-P4.fix-11); a host-started success with no surface is said in the status bar for five seconds, no toast (UX-P4.7); the status bar item shows the operation while it runs | No toast for a single operation (D50, round 1). A bulk operation shows a progress notification (N of M) while it runs and a summary toast. |
| **Partial / failed op** | Warning toast (VS Code notification) with Show Output, the output channel revealed on failure, + row returns to its real state after invalidation; the live region of the surface that asked announces it, by an operation request or its row menu (UX-P4.6, UX-P4.fix-11) | Never leave optimistic state on failure. |
| **Stale selection** | Details header shows the project the selection belongs to; actions disabled until re-validated | When the active project changes while a package is selected, the details panel keeps its content but becomes read-only until the new installed data confirms the package (then it re-enables) or clears it (package not in new project). |
| **Empty** | Welcome-style, as the workbench's empty views: one sentence at the region's content inset, start-aligned, ending with a period, and at most one button under it; never centred | e.g. "No packages installed.", "No updates available.", "No results for "x"." |
| **Offline / sources unreachable** | Warning banner at the top of the affected list with "Retry"; under `@vulnerable`, one warning banner without an action, "Some packages could not be checked for vulnerabilities." (marker `installed-vulnerable-unavailable-banner`), once both the installed and the transitive metadata answered with any part unknown | `sourcesUnavailable: true` on updates/search; never render as "no updates". Vulnerability data that is unknown is never "No vulnerable packages." (UX-P5.1a). |
| **Unsupported project** | Banner "Unsupported project: <reason>." in place of the list; a project below SDK 10 keeps its read-only list under the banner; under All Projects the sentence is a message leaf under the project's group row, before its read-only rows | From `InstalledResult.unsupported`. |
| **Error** | Inline in the region: an error icon, one sentence and "Retry"; details also logged to the output channel | Any error response. Progress always clears. A rendering error in a view shows the error state ("Something went wrong in this view.") with Reload and is reported to the host as `ui/reportError`. |

Every disabled control and row action says why: its tooltip and its accessible description name the reason ("Select
packages to uninstall.", "An operation on this package is running.", "The central version is being checked.",
"Unsupported project: requires .NET SDK 10 or newer."). A button or check box disabled while it holds the focus keeps it
as `aria-disabled` until the focus leaves, so a press never drops the focus to the page (A6, UX-P5.fix-20). Motion is short (100 to 150 ms, ease-out) and stops entirely, progress bar and spinners included, when
VS Code's reduce-motion setting or the system's is on.

Copy: labels and menu items are Title Case ("Select All", "Uninstall Selected", "Copy Package ID"); messages are
sentences in sentence case that end with a period; a label–value pair has no colon; a command that opens more UI ends
in "..."; each surface writes counts one way.

## 5. Actions and confirmations

| Action | Where | Confirmation |
|---|---|---|
| Install / Update to version | Details panel button (the transitive details' Install too, in a single project, UX-P5.6); the row's hover/focus action (a main-panel Browse row since UX-P5.fix-43: Install <id> <version> on a package not installed in the selected project, Uninstall <id> on an installed one it can remove; under All Projects Install <id> <version>... or, installed in every project, Uninstall <id>..., each opening the row's actions menu, as the sidebar's; no action before the project's list answered or on an unsupported project); Ctrl+Enter on a Browse or Updates row; the actions menu; the Command Palette's `nUIget: Install Package...` (an exact ID, then the actions menu's version pick and central confirmation, UX-P5.7a) | None. Progress shows on the row and in the pane where it started; success shows in place (§4). |
| Uninstall (single) | Details button, row action, the Delete key on an Installed or Updates row and on an installed Browse row of one project on both surfaces (the sidebar since UX-P3.8, the main panel since UX-P5.fix-43), the actions menu | The Delete key asks first, as the Explorer's Delete does: "Uninstall <id> from <project>?" with Uninstall, Cancel and "Do not ask me again". The button, the row action and the menu item name the action and do not ask. |
| Bulk update / bulk uninstall | Updates/Installed toolbar; the sidebar's Updates header (Update All); the Command Palette's `nUIget: Update All Packages` (one project, UX-P5.7a) | In-panel **Dialog** listing the packages (and projects in All Projects) with Confirm/Cancel; then a progress notification (N of M) and a summary toast. The sidebar keeps the in-panel dialog, the same body as the main panel's (UX-P3.7d); a central change stays the host's modal (ADR-013). The palette's Update All confirms in a VS Code modal, "Update N packages in <project>?", listing at most 10 packages and then "and N more", central rows left out. |
| CPM central change | Any update of a `central` package, or an install of a package that already has a central entry in a CPM project | Main panel details button and Ctrl+Enter, and the actions menu on either surface: VS Code's modal (`cpm/confirm`, or the menu's own host command), shown only when a central entry exists, listing the projects the central version applies to; choice: *Update Central Version* / Cancel. A preview that cannot be taken: VS Code shows the warning "nUIget: The projects that use the central version of <id> could not be listed: <reason>." on either path, the main panel's live region also says "The projects this change reaches could not be listed: <reason>.", and nothing is sent; pressing again asks again (UX-P5.11b, UX-P6.fix-1). *Override in this project only* is not offered: no `dotnet` command writes a `VersionOverride` (ADR-003); an existing override updates in place from the Updates lists and the details pane. An uninstall of a central row needs no CPM confirmation (the central entry stays). |
| Remove source | Source settings | **ConfirmDialog** (`alertdialog`) over the sources dialog: 'Remove <name>?', "Removes <name> from <file>. This cannot be undone."; Remove / Cancel, focus on Cancel. |
| Add source (invalid URL) | Source settings | No dialog: the inline error under the URL field, the field marked `aria-invalid`, and the focus moves to the URL field (UX-P5.fix-9); a refusal from the host shows its error and moves no focus |
| Restore project(s) | The header's Restore Packages button (the selected project, or every project under All Projects; its glyph turns to the spinner while a restore of them is queued or running, and a press then starts nothing and says so; UX-P5.8); the transitive banner; the Command Palette's `nUIget: Restore Packages` (the same projects, UX-P5.7a) | None. |
| Collapse All / Expand All | Under All Projects, the Installed and Updates bulk toolbars: one button after Select All that collapses every project group row while any is expanded, else expands them all, and says which; the folder groups and the Transitive group keep their state (UX-P5.8). No key of its own: the toolbar's arrow keys reach it | None. |
| Open the Main Panel | The Command Palette's `nUIget: Manage NuGet Packages` (`nuiget.openManager`) and its chord Ctrl+Shift+Alt+P (Cmd+Shift+Alt+P on macOS); the Explorer's context menu and the editor title of a `.csproj`, `.fsproj` or `.vbproj`; a project's context menu in the Solution Explorer view; Manage NuGet Packages in the sidebar's `...` menu (`nuiget.sidebar.openFullView`, a different command) | None |

Terminology: UI says **Install / Update / Uninstall / Restore**. Protocol uses `remove`.

**The actions menu** is VS Code's own context menu for webviews, on both surfaces (ADR-013): right-click on a row,
Shift+F10 or the ContextMenu key opens it at the row. Its items follow the row: a Browse row offers Install Latest
Version and Install Version..., or, when the package is installed in the project, Uninstall and Change Version...; an
Installed row offers Change Version... and Uninstall; an Updates row offers Update to Latest Version (not for a
floating or range version), Update to Version... and Uninstall; every package row offers Copy Package ID and View Package
Details (from the sidebar it opens the main panel at the row; on a main-panel transitive or Consolidate row, which carry the
read-only transitive context, it searches Browse for the id). A version pick (Install Version..., Change Version..., Update to Version... and the Command Palette's Install Package...) lists the newest 50 versions and, in list order, the installed version beyond them, marked (installed); when versions are left out its last item, Show All, lists every version in the same pick. Items act on the row's project (under All Projects, the project of the row's
group). A command started from the menu marks its row busy on both surfaces from the moment it is queued.

Keyboard: every pointer action is reachable by keyboard, and each list names its keys in a visually hidden sentence
it is described by (`aria-describedby`). A flat list (Browse, the quick-search suggestions) is a `role="listbox"` whose rows are `role="option"`; a grouped list is a `role="tree"` whose rows, group rows and package rows alike, are `role="treeitem"` with `aria-level`, the group rows carrying `aria-expanded` (ADR-013 Decision 8); both have roving `tabIndex` (the active row has `tabIndex=0`). Until one of its rows has held focus, a list's tab stop is its first row (or, when it opens with one of its rows selected, that row), whatever arrives above it; after that the stop stays with its row, and a list that empties starts over at its first row. Each view is one grouped list (D-C, round 1): one tab stop and one
scroller per view (the main panel's visible tab or the Browse results; each sidebar pane), with group rows (the Direct
and Transitive groups, a target framework inside Transitive, a project under All Projects) and the package rows under
them. A group row names its group and its count, says whether it is expanded, and can be neither selected for a bulk
action nor written to. ArrowUp/ArrowDown move across group and package rows alike, Home/End jump to the first and last
row; moving changes the active row, not the selection.

| Key | Main panel | Sidebar |
|---|---|---|
| ArrowRight | On a collapsed group row: expands it; on an expanded one: moves to its first row; on a package row: nothing | The same |
| ArrowLeft | On an expanded group row: collapses it; on a package row or a collapsed group row: moves to its parent group row | The same |
| Enter | Package row: selects it and shows its details (Installed, Updates, Browse, transitive and Consolidate rows); group row: expands or collapses it | Package row: opens it in the main panel (round 1, §6), never a write; group row: expands or collapses it |
| Ctrl+Enter (Cmd+Enter on macOS) | Browse: installs the row's version (below); Updates: updates to the row's new version, or asks VS Code's confirmation (`cpm/confirm`) for a `central` row; Installed and transitive: nothing | Browse: installs the newest version; Updates: updates to the row's new version; on a `central` row it opens the actions menu instead; Installed: nothing |
| Delete (Cmd+Backspace on macOS) | Installed and Updates rows, and an installed Browse row of one project (UX-P5.fix-43): uninstall, after the confirmation above; under All Projects a Browse row says to use the actions menu (Shift+F10) | The same, and an installed Browse row of one project: uninstall (UX-P3.8) |
| Shift+F10, the ContextMenu key, right-click | The actions menu of the row | The same |
| Ctrl+DownArrow (Cmd+DownArrow) in the search box | Focus moves to the active row of the visible list (the tab's list, or the Browse results) | Focus moves to the active row of the first visible pane's list |
| Ctrl+UpArrow (Cmd+UpArrow) in a list | Focus returns to the search box | The same |
| PageUp, PageDown | The active row moves by a page of the list; the selection does not change | The same |
| A letter, digit or symbol (type-ahead) | The active row moves to the next row whose name starts with the typed text | The same |
| Space, Ctrl+click, Cmd+click, a click on the check mark | In a list with bulk actions: the package row joins or leaves the bulk set | *(no bulk set)* |

A click on a group row toggles it, as Enter does.

In the Consolidate list (All Projects) Ctrl+Enter, Delete and Space do nothing: the one write is Consolidate... in the
details pane, after its confirmation.

ArrowLeft and ArrowRight belong to the group rows: in a list they never switch the details pane's tabs, so the 1.x
binding that moved between Details and README with them (MB18) is not restored. A tab strip keeps its own arrow keys
while focus is in it.

Row action buttons are pointer-only: they sit next to the option in a container
hidden from assistive technology (`aria-hidden="true"`, `tabIndex={-1}`), become visible on
`:hover` and `:focus-within` of the row, and clicking one keeps focus on the row. Outcomes are announced
through the one `role="status"` region (`status-live`). A row with a pending operation is
`aria-busy="true"`, its status text is part of its description and a spinner replaces its actions.
A disabled row (`aria-disabled="true"`, e.g. unresolved) keeps focus, selection, Enter and the context
menu but ignores Ctrl+Enter and Delete. When the active row disappears, focus moves to the
row now at its index (or the last one); when the list empties, the empty-state container takes
focus: a group named as its list, with the focus ring (UX-P4.4). A list that offers bulk actions is `aria-multiselectable`: the rows selected for them are `aria-selected`, and
the row whose details are shown is `aria-current`. Select All selects every row the action applies to; the
confirmation dialog lists exactly those rows. A dialog returns focus to the element that opened it; when that element
is gone or disabled (a bulk action that emptied its list), focus goes, in this order, to a dialog still open underneath,
to the opener when it can take the focus, to the active row of the nearest list from the opener upward, to the first
enabled control of the opener's toolbar, and else to the first control of the page, never to the page itself (A6,
UX-P4.4). A dialog the host opens with nothing focused takes the control that opens it as its opener (the sources
dialog's gear). When the main panel narrows below 391 px while focus is inside the details pane, the pane is hidden and focus
moves to the active row of the visible list (the tab's list, or the Browse results), or, when that list has no row, to the
first control of the page, never to the page itself; the move happens only while the panel's document has the focus,
otherwise on its next focus gain (UX-P4.fix-6). When the transitive Restore banner leaves (its projects restored) with the
focus on its button, focus moves to the Transitive group row, or, when that row is not rendered, to the list's active row,
then by the dialogs' order, never to the page itself; only for focus that was in the banner, only while the document has the
focus, otherwise on its next focus gain, and not when the focus has moved elsewhere first (UX-P4.fix-16). When the details pane's Uninstall leaves with the focus on it (the list answered without
the package), focus moves by the dialogs' order from the details pane, the active row of the nearest list first, never to the
page itself, on the same two conditions (UX-P5.fix-34). When VS Code's confirmation of a central change closes, focus returns to the control that asked for it in the main panel (the details button, or the row, which keeps the list's tab stop), or, when that control can no longer take the focus, by the dialogs' order, never to the page itself; only once the ask has ended and the panel's document has the focus, and not when the focus has moved elsewhere or the pointer was pressed first (UX-P6.fix-7). The same holds after a row's actions menu on both surfaces: when the menu, and any picker or confirmation its item opened, has closed, focus returns to that row at the surface's next focused moment, unless the user pressed the pointer or a key there first (UX-P7.fix-1, UX-P7.fix-3). In the side bar this comes before the search box's claim: the box claims a focus gain only when no menu debt is owed, or when the order above focused nothing.

Main panel Ctrl+Enter (D16). In the Browse list Ctrl+Enter (Cmd+Enter on macOS) installs the row's version, the
newest the search found under the prerelease setting, into the selected project with the row's source, and makes the
row current; Enter only shows the details. In the search box, with a suggestion highlighted, Ctrl+Enter installs its
newest version, asked of the suggestion's source under the prerelease setting; ArrowRight lists its five newest
versions, ArrowUp and ArrowDown move through them, Enter shows the details at the highlighted version, Ctrl+Enter
installs it, ArrowLeft returns to the suggestions. Both take the Install button's route: an install into a Central
Package Management project asks VS Code's confirmation (`cpm/confirm`) first, which shows its modal when the package has
a central entry (N77, UX-P5.11b); the package is busy from the key press. Ctrl+Enter installs nothing, and the live region says why, under All
Projects or without a project, while the selected project's packages are not listed yet, when the package is installed
already, while an operation on it runs, or while another central change is being asked (one ask at a
time); under All Projects a Browse row's Ctrl+Enter makes it current so the pane
offers Install... with the project picker. A main-panel Browse row's Install action takes the same route, the central
confirmation included, and under All Projects opens the row's actions menu (UX-P5.fix-43). In the Updates list Ctrl+Enter updates the row to its new version under the
same rules; the Installed list has no Ctrl+Enter action.

## 6. Cross-surface behaviour

- An operation started in either surface shows progress in both (`ops/progress`), from the moment it is
  queued, and both re-query the affected resources after `resources/invalidated`.
- Manual refresh (header button / sidebar title-bar refresh) issues `refresh/all` once; both
  surfaces revalidate (no blanking).
- View Package Details on a sidebar row opens the main panel at that row: an Installed row opens the Installed tab of
  the row's project with the row selected and its details shown, an Updates row the Updates tab, and a Browse row
  runs an exact Browse search for the id and selects it (`ui/navigateToPackage`: the search box is filled with the
  id, browse mode runs, the package is selected and the Details tab shows). The key on the row and the actions menu take
  one route (UX-P4.2b): `ui/viewPackage` with the row's project and tab, which the host checks against the listed
  projects and answers with `ui/selectProject` (`initialTab` and the row's `packageId`); the tab's list makes the row
  current as a click does, opening its group first. Under All Projects the main panel stays on All Projects and the row
  is made current in its project's group; from another project the session moves to the row's. Manage NuGet Packages in
  the sidebar's `...` menu only reveals the panel.
- Source settings open in the main panel (`ui/openSourceSettings`) even when triggered from the
  sidebar.

## 7. Details panel

The pane is laid out like an editor: its content starts at a 20 px inset, the package title is 18 px semibold, and
the header stays in view while the Details and README content scrolls under it. The header holds the title, the
installed version with Uninstall, and the version selector with the primary button (a Browse selection that shows the newest version
follows the newest after a prerelease change; a chosen older version stays, UX-P5.9b); when it does not fit, it wraps,
labels with their values first and the buttons on their own line. The title stays on one line: a long package id
ellipsizes, with the full id in its tooltip. Below 250 px of the pane the header is one column: label, value and each
button on its own row. A disabled primary button says why: in the note under the buttons when one shows, in its tooltip
otherwise. The split keeps the list at least 170 px and the details pane at least 220 px wide. When the package source
mapping leaves the package no enabled source, the header says so in a note, in every state of the pane, in place of the
empty-versions note; an unknown or absent mapping shows nothing (UX-P5.10b).

Tabs (`role="tablist"`) sit in a 36 px strip whose labels start at the title's x: **Details** (the description, then a
property list: Version, Authors with the Verified mark, License, Downloads, Package size, Date published, Project URL,
when the workspace maps package sources and the mapping leaves the package at least one enabled source, Source mapping
(the sources' names and the winning pattern, as plain text; UX-P5.10b) and, for a nuget.org package, Report Abuse; labels in one column, values in a second, aligned column, no colons;
vulnerabilities with severity **text + icon**, each line's glyph in its severity's problems colour as the row badge maps it
(Critical and High error, Moderate warning, Low information); dependencies per target framework, collapsed with their counts),
**README** (rendered Markdown, sanitized, in the Markdown preview's type scale; images fetched host-side; code blocks
with a copy button that shows Copied for two seconds; "No README available." empty state; failure shows an inline
Retry). A deprecated version opens its facts with a warning notice (`details-deprecation`): "This version is deprecated" with
the source's reasons (legacy, critical bugs) and, when the source names one, "Use <id> instead." and **Find Alternative**, which
searches Browse for that id with an exact match and moves the focus to the search box; the source's own message follows as plain
text (`details-deprecation-message`), never a link. Version dropdown (`version-selector`) lists versions with "(installed)" marker,
and "(vulnerable)" (or "(installed, vulnerable)") on a version the host knows an advisory covers; while that knowledge is
missing it marks nothing. The list holds the newest 50 versions and, in list order, the installed, the chosen and (Consolidate)
each in-use version beyond them; when versions are left out its last option, Show All, lists every version for that
selection, keeps the chosen version and the focus, and the live region says "All versions are listed." (UX-P5.fix-42). The
primary button reads
**Install** / **Update** / **Downgrade** / **Uninstall** depending on the selection vs installed version. Loading of
versions/metadata/README is per selection and shows the 2 px bar at the top of the pane or the README; a response for
a different package/version is ignored.

In a single project of a workspace with several, a search result not installed there also offers **Install in
Projects...** (`multi-install-button`), the picker of §3.

The pane shows the selection of the active view: Installed (direct and transitive rows), Updates or Browse. Each tab
keeps its own selection and gets it back when it is shown again; Browse starts without one and shows the empty state
("Select a package to see its details.") until a row is current, and a new search whose results lack that row clears
it. The Consolidate tab keeps its own selection too; a round trip through another view shows its default target again.

A Consolidate row (All Projects) opens the package pane without the Installed row: the version selector lists the host's
versions with "(in use)" on each version a project references (held references included), and **Consolidate...**
(`consolidate-button`) in place of Install or Update. Until the projects have been read in full the selector shows a
version in use with "(loading versions...)"; then it moves once to the first listed version in use (else the newest),
and a later answer never moves it. The Details tab opens with the Projects section (`consolidate-projects`): each
project and its version, then "Not Changed" with each reference a consolidation leaves and why. Consolidate... is
disabled with its reason: an operation running, the projects being read, the versions not listed, no reference that can
change, or nothing to change at the chosen version; when the package no longer drifts the pane says "No longer referenced
at different versions." (`consolidate-details-empty`) and keeps the selection, also when it stopped drifting before the pane
offered a target: then the pane shows the details of the row's own version, the version selector enabled, and no progress bar once
they loaded (UX-P5.fix-15). When the projects could not be read, the pane shows the row's own version and Consolidate... says "The
projects could not be read." in its tooltip (Retry is the tab's banner). An entry whose every reference is held lists no Projects
rows, only "Not Changed" with the reasons. It opens the confirmation "Consolidate
<id> to <version>?" listing `<id> <old> → <new>` under "In <project>:" for each project it changes, and Consolidate
runs one `ops/bulkUpdateAllProjects`; centrally managed references are never written from here.

A transitive row opens its view: the id with a Transitive badge, Version, Authors with the Verified mark, and Required by, the
top-level ids, one block per target framework when the project has several and one block per project in All Projects; no
version selector and no README. In a single project the header holds one Install (`install-update-button`), which makes the
package a direct reference of the project at the row's own version, through the panel's one install path (VS Code's confirmation
of the central change first in a CPM project, `cpm/confirm`); disabled, it says why: the selected project is being checked, the project is unsupported, the
package is already a direct reference, an operation on it is running, or it is no longer listed as a transitive package.
After an install the view stays: the row leaves Transitive when the host's list says so, and the button reads why it is
disabled. Under All Projects the view is read-only (UX-P5.6, G6).

## 8. Stable `data-testid` hooks

| Test id | Element |
|---|---|
| `nuiget-app` | Main panel root |
| `nuiget-sidebar` | Sidebar root |
| `search-input` / `sidebar-search-input`, `search-suggestions` | Search boxes and the list of their prefixes, suggestions or versions |
| `project-selector`, `source-selector` | Header selectors (main) |
| `refresh-button` | The header's Refresh button (main): a workspace rescan |
| `restore-button` | The header's Restore Packages button (main), before Refresh: restores the selected project, or every project under All Projects (UX-P5.8) |
| `tab-bar`, `installed-tab`, `updates-tab`, `consolidate-tab` | Main tabs (`consolidate-tab` under All Projects only, UX-P5.3b) |
| `installed-list`, `updates-list`, `consolidate-list`, `browse-list`, `sidebar-installed-list`, `sidebar-updates-list`, `sidebar-browse-list` | Lists (a grouped list, such as the main panel's Installed list or a single project's Updates list, is a tree) |
| `package-row-<id>` | A row (id lower-cased): the wrapper around the option and its pointer actions; the option is the `role="option"`, or in a tree the `role="treeitem"`, inside it (read `aria-selected` there; in a multi-selectable list `aria-current` marks the current row) |
| `row-action-<name>` | A pointer action button inside a row (`install`, `update`, `uninstall`); hidden from assistive technology, mirrored by the keys of §5 |
| `section-header-<name>` | The toggle button of a collapsible section (`installed`, `updates`, the sidebar's two until their lists become trees); in a group row, the title inside the treeitem, with no button, named by the group's id |
| `section-header-transitive-<tfm>` | The title inside one target framework's group row under Transitive (a project with several) |
| `package-details-panel`, `details-tab-details`, `details-tab-readme`, `readme-content`, `readme-empty`, `transitive-details` | Details panel |
| `details-header`, `details-tab-bar` | The details pane's header (its 20 px inset is measured on it, in the package and the transitive views) and its 36 px tab strip |
| `details-empty` | The details pane's empty state, "Select a package to see its details." |
| `details-progress`, `readme-progress` | The 2 px bar over the details facts' skeleton while the selection's metadata loads, and over the README's while it loads (UX-P3.10) |
| `details-error`, `readme-error` | The inline error with Retry of the details facts and of the README (UX-P3.10) |
| `row-deprecation` | The Deprecated label badge of a row whose version is known deprecated (main panel: Installed, Transitive, Browse, UX-P5.2b; side bar: Installed and Browse, UX-P5.4) |
| `details-deprecation` | The deprecation notice of the chosen version, first in the details facts, with Find Alternative when the source names an alternate (UX-P5.2b) |
| `details-deprecation-message` | The source's own deprecation message under the notice, plain text (UX-P5.2b) |
| `details-readonly` | The read-only note: a stale selection's banner while another project is listed, and the note at the disabled controls of a selection in an unsupported project (UX-P3.10) |
| `version-selector`, `install-update-button`, `uninstall-button` | Details actions (the transitive details render `install-update-button` alone, UX-P5.6) |
| `select-all-button`, `update-all-button`, `uninstall-selected-button` | Bulk toolbar |
| `expand-collapse-button` | Bulk toolbar under All Projects (Installed and Updates): Collapse All or Expand All on the project group rows (UX-P5.8) |
| `transitive-restore-banner` | Transitive |
| `source-settings`, `source-settings-modal`, `add-source-panel`, `source-row-<name>`, `source-row-remove-<name>`, `source-health-indicator` | Sources (`<name>` = source name lower-cased; the row's Remove button; the indicator shows while a source is unreachable) |
| `add-source-button`, `add-source-url`, `add-source-credentials`, `add-source-password`, `add-source-submit`, `add-source-error`, `add-source-clear-text` | The sources dialog's Add Source... button, the add form's URL field, Credentials toggle, password field and submit button, its inline error under the URL field and the description of the disabled "Store the password encrypted" box (a `%VAR%` password, or not on Windows; UX-P3.6, UX-P5.fix-9) |
| `source-settings-list`, `source-settings-progress`, `source-settings-empty`, `source-settings-error` | The sources dialog's list (`aria-busy` while it refreshes), its progress bar over the top, its empty state and its inline error with Retry above the kept list (UX-P3.6) |
| `confirm-dialog`, `confirm-dialog-confirm`, `confirm-dialog-cancel`, `confirm-dialog-do-not-ask` | Dialog primitive; `confirm-dialog-do-not-ask` is the "Do not ask me again" check box of the Delete key's confirmation (UX-P4.2a) |
| `status-live` | `role="status"` live region |
| `sash` | Split sash |
| `main-header` | The main panel's header bar (title, check boxes, selectors, gear, refresh) and its search row: its insets, height and wrapping are measured on it |
| `installed-toolbar`, `updates-toolbar` | The bulk toolbars of the Installed and Updates tabs: their start and end edges are measured against the list's (V2) |
| `section-box-<name>` | The box of a section header (chevron, title, spinner, badges, actions, count), one per `section-header-<name>` with the same `<name>`, and the heading of each Required by block of the details pane (`required-by-<framework or project>`, which has no toggle); it carries `data-variant`: `pane` (sidebar sections), `group` (a project or framework group in a list) or `level` (a nested level such as a target framework). Its top and bottom gaps (V4) and its badges' end inset (V3) are measured on it |
| `section-box-<name>`, the pane and group forms | The pane-header form: 28 px with a 12 px semibold capitalised title and the count badge at the end; 22 px with an 11 px bold uppercase title under classic; the hover tint and corners of the pane variant at P3.7a |
| `installed-progress`, `installed-empty`, `installed-error`, `installed-unsupported`, `installed-provisional` | The Installed tab's 2 px progress bar (loading, the first provisional list and revalidating, above the tree), empty state, inline error, unsupported banner, and the provisional badge of the Direct packages group row |
| `installed-vulnerable-unavailable-banner` | The Installed tab's warning banner under `@vulnerable` when some packages' vulnerability data is unknown (UX-P5.1a) |
| `row-vulnerability` | A vulnerable row's badge: the highest severity's glyph and word, the count when several, the full statement for assistive technology (UX-P5.1b; the side bar's Installed and Updates rows too, UX-P5.4) |
| `installed-empty-<name>`, `installed-error-<name>`, `installed-unsupported-<name>`, `installed-provisional-<name>` | The same markers for one project under All Projects, `<name>` being its group row id after `project-` (`unsupported.csproj`): the empty and unsupported sentences are message leaves of its group, the error a banner above the tree, the badge on its group row. One tree has one bar: a project's progress is its group row's spinner (UX-P2.1d) |
| `updates-progress`, `updates-empty`, `updates-error` | The Updates tab's 2 px progress bar (loading and revalidating, above the tree), empty state ("No packages installed." for a project without a package, whatever its sources answer, since nothing was checked; otherwise "No updates available.", never when a source could not be checked, which `updates-unavailable-banner` says) and inline error with Retry (UX-P3.1b) |
| `updates-unsupported` | Banner of a single unsupported project above its read-only update rows on the Updates tab, the Installed tab's `installed-unsupported` form (UX-P3.10) |
| `updates-empty-<name>`, `updates-unsupported-<name>`, `updates-error-<name>` | The same markers for one project under All Projects, `<name>` being its group row id after `project-`: the empty and unsupported sentences are message leaves of its group, the error a banner with Retry above the tree. One tree has one bar: a project's progress is its group row's spinner (UX-P3.1b) |
| `consolidate-progress`, `consolidate-empty`, `consolidate-error`, `consolidate-incomplete-banner` | The Consolidate tab's 2 px progress bar (a first load with its three skeleton rows, and while the lists are asked again, the list `aria-busy`), empty state ("All projects use the same package versions.", only when every project was compared), inline error with Retry (alone when the lists failed, above the kept list after a failed refresh) and the warning banner naming the projects that were not compared, with no action (UX-P5.3b) |
| `consolidate-button`, `consolidate-projects`, `consolidate-details-empty` | The Consolidate pane: Consolidate... in place of Install or Update; the Projects section that leads the Details tab panel; the sentence "No longer referenced at different versions." when the selected package no longer drifts |
| `browse-progress`, `browse-empty`, `browse-error` | The Browse results' 2 px progress bar (over the list area's top edge: alone until the first rows arrive, over them until the answer, and over the rows while it asks again), empty state ("No results for "x"."; never when a source could not be searched, which `browse-unavailable-banner` says) and inline error with Retry (UX-P3.2) |
| `search-suggestions-loading`, `search-suggestions-error` | The quick-search popup's "Searching..." row while no suggestion has arrived, and its error row ("The suggestions could not be loaded. Press → to retry."; ArrowRight asks again) (UX-P3.2). With no suggestion the popup closes: no marker |
| `transitive-progress`, `transitive-empty`, `transitive-error` | The transitive group's 2 px progress bar (loading, revalidating and while a restore of the project is queued or running, above the tree; UX-P4.fix-10), empty state ("No transitive dependencies.") and inline error |

State markers (§4) and layer roots:

| Test id | Element |
|---|---|
| `sidebar-installed-empty`, `sidebar-updates-empty` | Empty state of a sidebar list |
| `sidebar-installed-error` | Error state of the sidebar's installed list |
| `sidebar-installed-progress`, `sidebar-browse-progress` | The 2 px progress bar of the sidebar's Installed pane (over its list's top edge on a first load, above the skeleton rows, and while it revalidates) and of its Browse results (alone until the first rows arrive, over them until the answer, over the last answered rows while a new text loads, and over the rows while it asks again) (UX-P3.8) |
| `sidebar-updates-progress` | The 2 px progress bar of the sidebar's Updates pane, over its list's top edge on a first load and while it revalidates (UX-P3.10) |
| `sidebar-updates-error` | The sidebar Updates pane's inline error with Retry; with nothing listed it is the one message (UX-P3.10) |
| `sidebar-updates-unsupported` | Banner of a single unsupported project above its read-only update rows, in `@updates` mode, where the view's `sidebar-unsupported` banner is hidden: one banner per view; with no package list and no update row the banner stands alone, and under the view's banner the pane shows `sidebar-updates-empty` instead (wording owned by P3.11) (UX-P3.10) |
| `sidebar-browse-empty`, `sidebar-browse-error` | The sidebar's Browse empty state ("No results for "x".") and inline error with Retry (UX-P3.8) |
| `updates-unavailable-banner`, `sidebar-updates-unavailable`, `browse-unavailable-banner`, `sidebar-browse-unavailable` | A source could not be read (updates, search) |
| `sidebar-unsupported` | Banner of a project the 2.0 surfaces cannot change |
| `sidebar-installed-provisional` | The "Provisional" badge of the sidebar's installed section |
| `sidebar-installed-provisional-<name>` | The same badge on one project's header under All Projects (UX-P3.7b; on the project's group row since UX-P3.7c) |
| `sidebar-source` | The sidebar header line that names the active source (UX-P3.7b) |
| `sidebar-settle` | The side bar's hidden settle marker: `data-pending` from the list's answer until its lite metadata first settled for that view (UX-P5.4) |
| `multi-install-dialog`, `multi-install-button` | The dialog root of an install into several projects and the details pane's *Install in Projects...* |

All Projects (§3; `<name>` = project name lower-cased):

| Test id | Element |
|---|---|
| `group-row-<id>` | The wrapper of a group row in a grouped list, one of three hooks on one row: this wrapper, `section-box-<id>` (its header box, measured) and `section-header-<id>` (its title); the state and the keys are on the `role="treeitem"` inside the wrapper; the id is the group's: direct, project-<name>, folder-<folder>, transitive, transitive-<tfm>, and in the sidebar's Updates tree updates-project-<name>, updates-folder-<folder> (prefixed: both sidebar trees share one document, UX-P3.7d) |
| `sidebar-updates-empty-<name>`, `sidebar-updates-unsupported-<name>`, `sidebar-updates-error-<name>` | One project's message leaf (empty, unsupported) or error banner in the sidebar's Updates tree under All Projects (UX-P3.7d) |
| `section-header-updates-project-<name>` | The title of a project's group row in the sidebar's Updates tree (UX-P3.7d) |
| `sidebar-installed-empty-<name>`, `sidebar-installed-unsupported-<name>`, `sidebar-installed-error-<name>` | One project's message leaf (empty, unsupported) or error banner in the sidebar's Installed tree under All Projects (UX-P3.7c) |
| `sidebar-update-all-button` | Update All in the sidebar's Updates header (its count only while the list is known, UX-P3.11) |
| `section-header-project-<name>` | The title of a project's group row in the Installed and Updates tabs (the Updates tab since UX-P3.1b) and in the sidebar's Installed tree (UX-P3.7c) |

Attributes of the document element of both webviews, which the host writes in `renderWebviewHtml` and each entry rewrites on `config/changed` (so no component renders them and they are no table row): `data-look` (`modern` or `classic`), `data-density` (`default` or `compact`), `data-uppercase-headers` (present when the host capitalises view headers) and `data-always-show-header-actions` (present when the host always shows a view pane header's actions, in either look) (ADR-011). The harness reads the look of a capture here. Every icon carries `data-codicon` with the name of its drawing (`src/webview/shared/primitives/icons.tsx`, generated).

Every package row's wrapper (`package-row-<id>`, `role="presentation"`) carries `data-vscode-context`, the context object of VS Code's `webview/context` menu on both surfaces: `webviewSection` (`installedRow`, `updateRow`, `browseRow` or `transitiveRow`), the row's package id, project path and versions, the facts the `when` clauses read, and `preventDefaultContextMenuItems`; the list's root carries that last key alone (ADR-013 Decision 4, UX-P2.9a). It is an attribute, not a test id, and no table row.

Removing or renaming a hook requires updating this table and the ExTester tests in the same change.

A hook enters a table when a test outside its component reads it (ExTester, e2e, harness), or when it marks a
documented state (§4) or the root of a layer; adding one needs no consultation. Names listed in parentheses after a
pattern hook are the ones the product renders. `src/test/lint/interaction-model-testids.test.ts` fails for a hook in
these tables that no 2.0 webview file renders, and for a listed name that is not rendered with its pattern's prefix.
The per-project list hooks above leave with the items that make their lists trees; the note under §8.1 says which.

### 8.1 Hooks added by the UX plan (not yet rendered)

<!--
Why this table has a different shape: interaction-model-testids.test.ts (hooksOf) reads every line of §8, up to the
next level-two heading, that starts with "| `" and fails for a hook that no 2.0 webview file renders. A level-three
heading does not end §8 for it. The rows below therefore start with the plan phase, not with a backticked hook, so the
lint skips them while nothing renders them. The item that renders a hook moves its row into the tables above, with
the hook in the first column, in the same change; from then on the lint holds it.
-->

These hooks are the ones the UX overhaul's harness and tests will read. Each row names the phase of the UX execution
plan whose item renders it; that item moves the row into the tables above, hook first, in the same change. `<name>`
is a project or section name lower-cased, as above.

No hook waits for its item: the last one, `confirm-dialog-do-not-ask`, moved into the table above with the dialog
primitive's hooks at UX-P4.2a.

**Hooks that change with the grouped list** (D-C, round 1). A grouped list has one id, the view's, and every group in it is a row with the three hooks of the `group-row-<id>` row above. The Installed tab has been one since UX-P2.1d and UX-P2.1e, the Updates tab of one project since UX-P3.1a (its Direct packages group row) and of All Projects since UX-P3.1b (a group row per project, `group-row-project-<name>`, under a group row per workspace folder when there are several): `installed-list-<name>`, `transitive-list`, `transitive-list-<tfm>`, `updates-list-<name>` and `section-header-updates-<name>` have left. UX-P2.1f reconciled the three hooks and moved the readers of a row to `.nuiget-row-option`, which holds in a listbox and in a tree. The sidebar's Installed pane under All Projects has been one tree since UX-P3.7c (`group-row-folder-<folder>`, `group-row-project-<name>`, `section-header-project-<name>`; `sidebar-installed-list-<name>` left at UX-P3.7c); its Updates pane since UX-P3.7d (`group-row-updates-folder-<folder>`, `group-row-updates-project-<name>`, `section-header-updates-project-<name>`; `sidebar-updates-list-<name>` left at UX-P3.7d), so no per-project list id remains.
