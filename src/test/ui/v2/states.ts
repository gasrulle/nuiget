/**
 * The one list of named states (UX-P0.8; plan D33, H20, H77, X41). A Tier A name denotes the dense workspace
 * (`src/test/ui/fixtures/dense-workspace/dense.code-workspace`) and the `setup` written here; the capture suite
 * (`capture/capture.ui.test.ts`) reaches each `ready` state, waits for its readiness predicate and writes the webview
 * crop as `<state>.<theme>.<width>.png` (theme part `<theme>-classic` for the classic look) at the root of the
 * screenshots folder, the `ui-screenshots` artifact. A state whose markers no item renders yet is `{ pending: '<item>' }`:
 * it is printed `[capture] <state>: not captured (pending <item>)` and never captured; only that item makes it `ready`
 * (plan §2.7). The v2 suites still save window PNGs of the 2.0 set on the e2e workspace in ExTester's timestamp
 * folder (`LEGACY_STATES`); they never write a file at the root.
 *
 * Plain data on purpose: `src/test/lint/named-states.test.ts` imports it without ExTester.
 */

import { DIALOG_FRINGE_STATES } from './measure';

export type Theme = 'dark-modern' | 'light-modern' | 'dark-high-contrast' | 'light-high-contrast' | 'dark-2026' | 'light-2026';

/**
 * The built-in themes the captures use, by the labels of the Color Theme picker (newest VS Code first, as
 * `theme.ui.test.ts` lists them), the body class VS Code gives the webviews, and the order a run visits them in.
 * The body's `data-vscode-theme-name` is one of the labels: the 2026 themes share their body class with Modern.
 */
export const THEMES: Readonly<Record<Theme, { labels: readonly string[]; bodyClass: string }>> = {
    'dark-modern': { labels: ['Dark Modern', 'Default Dark Modern'], bodyClass: 'vscode-dark' },
    'light-modern': { labels: ['Light Modern', 'Default Light Modern'], bodyClass: 'vscode-light' },
    'dark-high-contrast': { labels: ['Dark High Contrast', 'Default High Contrast'], bodyClass: 'vscode-high-contrast' },
    'light-high-contrast': { labels: ['Light High Contrast', 'Default High Contrast Light'], bodyClass: 'vscode-high-contrast-light' },
    'dark-2026': { labels: ['Dark 2026'], bodyClass: 'vscode-dark' },
    'light-2026': { labels: ['Light 2026'], bodyClass: 'vscode-light' },
};

/** The six themes of the Tier B matrix (`ui-matrix` in `ci.yml`), two jobs each (`MATRIX_PARTS`, UX-P4.fix-25). */
export const MATRIX_THEMES: readonly Theme[] = ['dark-modern', 'light-modern', 'dark-high-contrast', 'light-high-contrast', 'dark-2026', 'light-2026'];

/**
 * The lanes of the capture suite (`NUIGET_UI_LANE`): the per-push `ui` job (unset), the Tier B matrix, the VS Code
 * 1.90.0 floor and macOS, the last three on `workflow_dispatch` only (UX-P0.9).
 */
export type Lane = 'ui' | 'matrix' | 'floor' | 'macos';
export type Look = 'modern' | 'classic';
export type Surface = 'main' | 'sidebar';
export type Tier = 'A' | 'B' | 'marketing' | 'hero';
export type StateStatus = 'ready' | { pending: string };

/** One PNG of a state: the theme, the look and the width of its surface (the main panel or the side bar), in CSS px. */
export interface Capture {
    theme: Theme;
    look: Look;
    width: number;
}

/** A live region that a pixel diff (UX-P0.15) leaves out, by selector inside the webview. */
export interface Mask {
    selector: string;
    reason: string;
    /**
     * A live result list: its ARIA snapshot keeps the first option and every option with a state or a test id, and collapses the rest
     * into `option × # (live)` lines (UX-P3.fix-8, design-advisor rulings of 2026-11-14). Never written into a sidecar.
     */
    liveList?: true;
    /**
     * The selector of one opaque layer painted above the mask: the capture cuts that layer's box out of the mask's rectangles
     * and keeps its rounded corners masked, so the layer's own pixels are compared (UX-P5.fix-33, `CAPTURE_FACTS`).
     */
    occludedBy?: string;
}

/** The dialog layer a mask under it is cut by (UX-P5.fix-33). */
const DIALOG_LAYER = '.nuiget-dialog';
/** A mask under the dialog: its rectangles leave out the dialog's box (UX-P5.fix-33). */
const under = (mask: Mask): Mask => ({ ...mask, occludedBy: DIALOG_LAYER });

export interface NamedState {
    name: string;
    surface: Surface;
    tier: Tier;
    captures: readonly Capture[];
    /** How the capture suite reaches the state and the predicate it waits for before the screenshot. */
    setup: string;
    masks: readonly Mask[];
    status: StateStatus;
    /**
     * The share of a crop's pixels the pixel diff may find different from its golden, in percent (UX-P0.15):
     * `DIFF_TOLERANCE_START` to start, 0 once the state's live regions are masked.
     */
    diffTolerance: number;
    /**
     * The `window.zoomLevel` the state is captured at (UX-P4.10): written by the capture suite's last nested describe and
     * restored in its own `afterEach`; such a state is Tier B only, in the `dark-high-contrast` matrix shard.
     */
    zoomLevel?: number;
}

/** A state's pixel-diff tolerance until its live regions are masked, in percent of the crop (plan P0.15). */
export const DIFF_TOLERANCE_START = 0.5;

/** The surface widths of a Tier A capture unless a state names others (plan P0.8). */
export const PANEL_WIDTH = 1200;
export const SIDEBAR_WIDTH = 300;

/** The widths of a Tier B capture, per surface (plan P0.9). */
export const PANEL_WIDTHS: readonly number[] = [800, 1200, 1600];
export const SIDEBAR_WIDTHS: readonly number[] = [200, 300, 400];

const primary = (surface: Surface): Capture => ({ theme: 'dark-modern', look: 'modern', width: surface === 'main' ? PANEL_WIDTH : SIDEBAR_WIDTH });

/** The theme-sensitive subset (selection, focus, badges, section headers, details): Light Modern, Dark High Contrast and one classic pass. */
const themeSensitive = (surface: Surface): Capture[] => {
    const base = primary(surface);
    return [base, { ...base, theme: 'light-modern' }, { ...base, theme: 'dark-high-contrast' }, { ...base, look: 'classic' }];
};

const ready = (name: string, surface: Surface, captures: Capture[], setup: string, masks: Mask[] = []): NamedState =>
    ({ name, surface, tier: 'A', captures, setup, masks, status: 'ready', diffTolerance: DIFF_TOLERANCE_START });

/** A state no item renders yet; exported for the lint test's probe of the pending-crop checks (UX-P3.10 push D, architecture ruling). */
export const pending = (name: string, surface: Surface, item: string, setup: string): NamedState =>
    ({ name, surface, tier: 'A', captures: [primary(surface)], setup, masks: [], status: { pending: item }, diffTolerance: DIFF_TOLERANCE_START });

/** Live nuget.org content (download counts, newest versions, descriptions) that differs between runs. */
const LIVE_RESULTS: Mask = { selector: '[data-testid="browse-list"]', reason: 'nuget.org search results change between runs', liveList: true };
const LIVE_DETAILS: Mask = { selector: '[data-testid="package-details-panel"]', reason: 'nuget.org metadata (downloads, versions) changes between runs' };
/** The details header: the version select and the installed row follow nuget.org versions (UX-P5.fix-7; used by the four loading and error cells since UX-P5.fix-8). */
const LIVE_DETAILS_HEADER: Mask = { selector: '[data-testid="package-details-panel"] [data-testid="details-header"]', reason: 'the version select and the installed row follow nuget.org versions' };
/** The facts under a banner of the details facts: package content read per run (UX-P5.fix-7); the banner's wrapper stays unmasked. */
const LIVE_DETAILS_FACTS: Mask = { selector: '[data-testid="package-details-panel"] .nuiget-details-info > :not(.nuiget-details-notice)', reason: 'the facts under the banner are package content read per run' };
/** The Consolidate pane's facts once its lead sits inside the info box (UX-P5.fix-32, design-advisor DO 7): the facts masked, the lead read. */
const LIVE_LED_FACTS: Mask = { selector: '[data-testid="package-details-panel"] .nuiget-details-info > :not(.nuiget-details-notice, .nuiget-details-lead)', reason: 'the facts under the lead are package content read per run' };
const LIVE_SUGGESTIONS: Mask = { selector: '[data-testid="search-suggestions"]', reason: 'nuget.org suggestions change between runs' };
/** The search box of a state whose setup leaves the focus in it (UX-P0.15, design-advisor ruling). */
const LIVE_CARET: Mask = { selector: '[data-testid="search-input"]', reason: 'the caret blinks and the selection differs between runs (H27)' };
/** The stripe and the breathing rows are CSS animations, mid-phase in any shot until UX-P4.5 honours reduced motion; the transition wait does not read them. */
/** The package icon of every comfortable row (UX-P0.15, design-advisor ruling of CI run 40097664968). */
const LIVE_ICONS: Mask = { selector: '.nuiget-row-icon', reason: 'nuget.org icons are resolved by the host per run: the breaker race (X2, V31; P7.1) and any failed fetch leave the default icon, so which rows show one differs between runs' };
/**
 * The side bar's Updates list shows the newest versions on nuget.org, as `main-updates`' list does: masked whole, since a
 * version of another length moves the name's ellipsis point (UX-P0.fix-2, P0 phase review). The Update-all dialog lists
 * them too, and its surface's height and top follow the list's wrapping: the surface is masked, not the list (UX-P3.fix-2).
 */
const LIVE_SIDEBAR_UPDATES: Mask = { selector: '[data-testid="sidebar-updates-list"]', reason: 'the newest versions on nuget.org change' };
const LIVE_SIDEBAR_CARET: Mask = { selector: '[data-testid="sidebar-search-input"]', reason: 'the caret blinks in the sidebar search box (UX-P3.7b)' };
/** The side bar's Browse results: nuget.org search results change between runs (UX-P3.8). */
const LIVE_SIDEBAR_RESULTS: Mask = { selector: '[data-testid="sidebar-browse-list"]', reason: 'nuget.org search results change between runs', liveList: true };
/** The main Updates list: the newest versions on nuget.org change between runs. */
const LIVE_UPDATES: Mask = { selector: '[data-testid="updates-list"]', reason: 'the newest versions on nuget.org change' };
const LIVE_FIELD_CARET: Mask = { selector: '.nuiget-text-field:focus', reason: 'the caret blinks (H27)' };
const LIVE_DIALOG_TITLE: Mask = { selector: '.nuiget-dialog-title', reason: 'the title names the newest version on nuget.org' };
const LIVE_BULK_LIST: Mask = { selector: '.nuiget-dialog', reason: 'the dialog surface\'s height and top follow the wrapping of its list of the newest versions on nuget.org' };

/**
 * A state at 0 px on a run and its rerun of one SHA compares with a zero `diffTolerance` (UX-P0.15, CI run 40097664968 and its
 * UI rerun; `main-installed-all` from UX-P2.1a, run 41140772255 and its UI rerun).
 */
export const STATES: readonly NamedState[] = [
    { ...ready('main-installed-single', 'main', [
        ...themeSensitive('main'),
        { theme: 'dark-modern', look: 'modern', width: 932 },
        { theme: 'dark-modern', look: 'classic', width: 932 },
        { theme: 'dark-modern', look: 'modern', width: 800 },
        // The narrow widths of DS-ROW-6, DS-OVERFLOW-1 and DS-OVERFLOW-3, down to the editor's 220 px minimum (UX-P0.14).
        { theme: 'dark-modern', look: 'modern', width: 600 },
        { theme: 'dark-modern', look: 'modern', width: 400 },
        { theme: 'dark-modern', look: 'modern', width: 220 },
    ], 'Gateway selected; the Installed list shows its direct rows (package-row-newtonsoft.json present).', [LIVE_ICONS]), diffTolerance: 0 },
    // UX-P5.8 (design-advisor opening ruling of 2026-11-28, DO 6; follow-up 1, DO 3): the toolbar's fit with Collapse All at an 800 px
    // panel. UX-P5.fix-30 (design-advisor opening ruling of 2026-11-29, DO 3): the 400 cell back, its list pane at the 170 px floor.
    { ...ready('main-installed-all', 'main', [...themeSensitive('main'), { theme: 'dark-modern', look: 'modern', width: 800 }, { theme: 'dark-modern', look: 'modern', width: 400 }],
        'Scrolled to the Tools folder, whose Unsupported project shows its badges (at a list pane of 250 px or less they are in the row\'s name, not drawn) and its message leaf; the Unresolved project is unrestored by design (NU1015). All Projects selected; six project sections, the Transitive group\'s restore-needed message for the unrestored Unresolved project, the Unsupported section header shows "Unsupported" and "provisional". The provisional badge is the Unsupported project\'s permanent one (an SDK-8 project is never evaluated), not the SDK-10 provisional window.', [LIVE_ICONS]), diffTolerance: 0 },
    { ...ready('main-installed-unsupported', 'main', [primary('main')],
        'Unsupported selected; the Unsupported banner, the read-only list and both header badges; the transitive header shows its count and framework badge (the prefetch settled).', [LIVE_ICONS]), diffTolerance: 0 },
    { ...ready('main-installed-cpm', 'main', [primary('main')],
        'Catalog selected (Central Package Management); its rows are listed (package-row-mapster present); the transitive header shows its count and framework badge (the prefetch settled).', [LIVE_ICONS]), diffTolerance: 0 },
    // DS-OVERFLOW-5's split at 400 px: at the editor's 220 px minimum the setup cannot select a row in the 77 px list pane
    // (V50; UX-P0.14 design-advisor ruling).
    { ...ready('main-installed-details', 'main', [...themeSensitive('main'), { theme: 'dark-modern', look: 'modern', width: 400 }],
        'Gateway selected, the list scrolled to its end, Newtonsoft.Json 12.0.1 (the eleventh row in id order; an update exists) made current; the details panel shows "Dependencies".', [LIVE_DETAILS, LIVE_ICONS]), diffTolerance: 0 },
    { ...ready('main-installed-filter', 'main', [primary('main')],
        'Gateway selected, "@installed Microsoft.Extensions" in the search box; every listed option is a Microsoft.Extensions id.', [LIVE_CARET, LIVE_ICONS]), diffTolerance: 0 },
    { ...ready('main-installed-filter-nomatch', 'main', [primary('main')],
        'Gateway selected, "@installed zz-no-such-package" in the search box; the list has no option and says "No installed package matches".', [LIVE_CARET]), diffTolerance: 0 },
    // UX-P5.1a (design-advisor ruling of 2026-11-21, DO 9): `@vulnerable` with an unknown part, and with every row known.
    { ...ready('main-installed-vulnerable-unavailable', 'main', [primary('main')],
        'The Unresolved project, "@vulnerable" in the search box: its Serilog row has no version to ask about and its transitive packages are not known (unrestored), so one warning banner says some packages could not be checked (marker installed-vulnerable-unavailable-banner); no "not available yet" sentence; the Installed tab settled (no data-pending).', [LIVE_CARET]), diffTolerance: 0 },
    { ...ready('main-installed-vulnerable', 'main', [primary('main')],
        'Gateway selected, "@vulnerable" in the search box: one or more options, each with a Vulnerable badge; no banner; the Installed tab settled (no data-pending).', [LIVE_CARET, LIVE_ICONS]), diffTolerance: 0 },
    // UX-P5.1a push 3b (design-advisor ruling for push 3b, DO 8): All Projects under `@vulnerable`, always with an unknown part.
    { ...ready('main-installed-all-vulnerable-unavailable', 'main', [primary('main')],
        'All Projects, "@vulnerable" in the search box, the list at its top: the one warning banner above the tree (marker installed-vulnerable-unavailable-banner; Unresolved is unrestored), one or more vulnerable rows each with its Vulnerable badge, the aggregate group row with its count; no "not available yet" sentence; the Installed tab settled (no data-pending).', [LIVE_CARET, LIVE_ICONS]), diffTolerance: 0 },
    { ...ready('main-installed-hover', 'main', [primary('main')],
        'Gateway selected, the list scrolled to the Serilog row (the thirteenth in id order), the pointer on it; the row matches :hover.', [LIVE_ICONS]), diffTolerance: 0 },
    { ...ready('main-installed-hover-current', 'main', [primary('main')],
        'Gateway selected, the list scrolled to its end, Newtonsoft.Json made current (the details show "Dependencies"), then the pointer on its row; the current row under :hover keeps the selection colour (DS-COLOR-2) (a details state: the pane shows Newtonsoft.Json).', [LIVE_DETAILS, LIVE_ICONS]), diffTolerance: 0 },
    { ...ready('main-installed-busy', 'main', [primary('main')],
        'Gateway selected, the list at its top, no row current; one running Uninstall reported for the FluentValidation row and one queued behind it for the Humanizer.Core row (progress events posted in the frame, no request sent): both rows are busy, a still 16 px spinner stands in each action slot, FluentValidation\'s status reads "Uninstalling" and Humanizer.Core\'s "Queued"; both reports are ended with cancelled ones after the capture (DS-STATE-6, UX-P4.fix-13, UX-P5.fix-5).', [LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-installed-toolbar-hover', 'main', [primary('main')],
        'Gateway selected, the Select all button under the pointer (DS-COLOR-7).', [LIVE_ICONS]), diffTolerance: 0 },
    { ...ready('main-installed-refresh-hover', 'main', [primary('main')],
        'Gateway selected, the header\'s Refresh button under the pointer (DS-COLOR-3).', [LIVE_ICONS]), diffTolerance: 0 },
    { ...ready('main-installed-focus', 'main', themeSensitive('main'),
        'Gateway selected, the list reached from the keyboard; the active option matches :focus-visible.', [LIVE_ICONS]), diffTolerance: 0 },
    { ...ready('main-installed-unfocused', 'main', [primary('main')],
        'Gateway selected, the list scrolled to the Serilog row and that row selected, then the focus in the search box; document.activeElement is outside the list and a row is aria-selected.', [LIVE_CARET, LIVE_ICONS]), diffTolerance: 0 },
    { ...ready('main-installed-bulk-dialog', 'main', [primary('main')],
        'Gateway selected, the list scrolled to the Serilog row and that row in the bulk selection, Uninstall selected pressed; the confirm dialog is open and is cancelled after the capture, never confirmed.', [LIVE_ICONS]), diffTolerance: 0 },
    { ...ready('main-installed-uninstall-dialog', 'main', [primary('main')],
        'Gateway selected, the Serilog row focused and Delete pressed; the confirmation "Uninstall Serilog from Gateway.csproj?" with "Do not ask me again" unchecked is open and is cancelled after the capture, never confirmed (UX-P4.2a).', [LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-transitive-expanded', 'main', [primary('main')],
        'Gateway selected, the Transitive group row expanded; its rows are rendered below the crop\'s edge, PF-2\'s picture.', [LIVE_ICONS]), diffTolerance: 0 },
    { ...ready('main-transitive-details', 'main', [primary('main')],
        'Gateway selected, a transitive row made current; the details panel shows its id.', [LIVE_DETAILS, LIVE_ICONS]), diffTolerance: 0 },
    { ...ready('main-updates', 'main', [primary('main')],
        'Gateway selected, the Updates tab; its list has rows.', [LIVE_UPDATES]), diffTolerance: 0 },
    // UX-P5.fix-5 (design-advisor opening ruling, DO 8): the installed-version badge of an update row (UX-P5.2b).
    { ...ready('main-updates-vulnerable', 'main', [primary('main')],
        'Gateway selected, the Updates tab, the list moved by its own scroll to the Newtonsoft.Json row (installed 12.0.1, a known-vulnerable version), no row current, the pointer parked: the row carries its installed version\'s vulnerability label badge, labelled with the highest severity and titled "Installed 12.0.1: …" (UX-P5.1b, UX-P5.2b, UX-P5.fix-5).', [LIVE_UPDATES]), diffTolerance: 0 },
    { ...ready('main-updates-hover', 'main', [primary('main')],
        'Gateway selected, the Updates tab, the pointer on its first update row; the row matches :hover (the band of DS-ROW-3, UX-P3.1b).', [LIVE_UPDATES]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-updates-update-all-dialog', 'main', [primary('main')],
        'Gateway selected, the Updates tab, no row in the bulk selection, Update All pressed in the toolbar; the confirmation "Update N packages?" lists every update as its row writes it and is cancelled after the capture, never confirmed (UX-P4.fix-19).', [LIVE_UPDATES, LIVE_BULK_LIST]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-updates-all', 'main', [primary('main'), { theme: 'dark-modern', look: 'modern', width: 800 }],
        'All Projects selected, the Updates tab: one tree with a group row per project under its workspace folder; scrolled to the Tools folder, whose Unsupported project says why it is read-only and whose Empty project says nothing is installed, as message leaves (UX-P3.1b).', [LIVE_UPDATES]), diffTolerance: DIFF_TOLERANCE_START },
    // UX-P5.3b (design-advisor opening ruling of 2026-11-27, DO 10; follow-up 1, DO 8): the Consolidate tab's Partial cell.
    { ...ready('main-consolidate', 'main', [primary('main'), { theme: 'dark-modern', look: 'modern', width: 400 }],
        'All Projects selected, the Consolidate tab: the flat list of the packages referenced at different versions at its top (package-row-newtonsoft.json present: Gateway 12.0.1, Utility 13.0.2), no row current, the details pane empty; the Unsupported project was not compared, so one warning banner names it (marker consolidate-incomplete-banner); the tab shows its count (UX-P5.3b).', [LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    // UX-P5.3c (design-advisor opening ruling of 2026-11-27, DO 9): the Consolidate pane and its confirmation.
    // UX-P5.fix-19 (design-advisor opening ruling DO 6): only the header and the facts masked, the lead read, tolerance 0; the dialog's
    // lower part stays under the facts rectangle (a mask has no z-order; a planning row).
    { ...ready('main-consolidate-details', 'main', [primary('main')],
        'All Projects, the Consolidate tab, the Newtonsoft.Json row pressed and selected: the pane shows Consolidate... enabled, the version selector at the default target marked "(in use)", the Projects section leading the Details tab and the facts of that version (UX-P5.3c).', [LIVE_DETAILS_HEADER, LIVE_LED_FACTS, LIVE_ICONS]), diffTolerance: 0 },
    { ...ready('main-consolidate-dialog', 'main', [primary('main')],
        'The Consolidate pane of Newtonsoft.Json, Consolidate... pressed: the confirmation "Consolidate Newtonsoft.Json to <version>?" lists each project it changes as "Newtonsoft.Json <old> → <new>", the focus on Cancel; cancelled after the capture, never confirmed (UX-P5.3c).', [under(LIVE_DETAILS_HEADER), under(LIVE_LED_FACTS), under(LIVE_ICONS)]), diffTolerance: 0 },
    { ...ready('main-browse-results', 'main', [primary('main')],
        '"Newtonsoft.Json" searched with Enter; the Browse list shows package-row-newtonsoft.json.', [LIVE_RESULTS, LIVE_CARET]), diffTolerance: 0 },
    { ...ready('main-browse-hover', 'main', [primary('main')],
        '"Newtonsoft.Json" searched with Enter, the pointer on its row; the row matches :hover (the band of DS-ROW-3, UX-P3.2).', [LIVE_RESULTS, LIVE_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-browse-hover-install', 'main', [primary('main')],
        '"Newtonsoft.Json" searched with Enter, the pointer on the Newtonsoft.Json.Bson row (installed in no project of Gateway): the row matches :hover and shows its Install action in the end slot (UX-P5.fix-43, DS-ROW-4, DS-INSET-3).', [LIVE_RESULTS, LIVE_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-browse-empty', 'main', [primary('main')],
        '"zz-no-such-package-nuiget" searched with Enter: the welcome-style "No results for" sentence (marker browse-empty, UX-P3.2).', [LIVE_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-browse-details', 'main', [primary('main')],
        'The Newtonsoft.Json Browse row made current; the details panel shows "Dependencies".', [LIVE_RESULTS, LIVE_DETAILS]), diffTolerance: 0 },
    // UX-P3.6 (design-advisor ruling of 2026-11-07, DO 6): the sources dialog over Gateway, its confirm and its cells.
    { ...ready('main-sources', 'main', [primary('main')],
        'Gateway selected, the gear pressed; the NuGet sources dialog lists nuget.org with its config file label; closed with Escape after the capture (UX-P3.6).', [LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-sources-add', 'main', [primary('main')],
        'Add source pressed; the form with the config file select, the URL field focused, Name and the Credentials toggle; closed with Escape after the capture (UX-P3.6).', [LIVE_ICONS, LIVE_FIELD_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-sources-add-invalid', 'main', [primary('main')],
        'Credentials expanded, %NUGET_TOKEN% typed as the password, Add source pressed with the URL empty: the inline error at the URL field\'s edge, aria-invalid and the focus on the URL field, the disabled "Store the password encrypted" box with its clear-text description; nothing is sent (UX-P3.6, UX-P5.fix-9).', [LIVE_ICONS, LIVE_FIELD_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-sources-remove-dialog', 'main', [primary('main')],
        'Remove nuget.org pressed; the confirmation is open over the sources dialog and is cancelled after the capture, never confirmed (UX-P3.6).', [LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-sources-revalidating', 'main', [primary('main')],
        'sources/list held and Refresh pressed, then the gear: the rows stay under the 2 px bar and the list is aria-busy; released after the capture (UX-P3.6).', [LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-sources-empty', 'main', [primary('main')],
        'sources/list held, Refresh pressed and the answer rewritten to no source, then the gear: the welcome-style "No package sources." (marker source-settings-empty); ended after the capture (UX-P3.6).', [LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-sources-error', 'main', [primary('main')],
        'sources/list held, Refresh pressed and the answer released as a failure, one fixed sentence, then the gear: the inline error with Retry above the kept list (marker source-settings-error); ended after the capture (UX-P3.6).', [LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-browse-multi-install-dialog', 'main', [primary('main')],
        '"Newtonsoft.Json" searched with Enter, the Newtonsoft.Json.Bson row made current (installed in no project), Install in projects… pressed; the Multi Install dialog is open with its previews answered and is cancelled after the capture, never confirmed (UX-P3.5).', [under(LIVE_RESULTS), under(LIVE_DETAILS), LIVE_DIALOG_TITLE]), diffTolerance: 0 },
    { ...ready('main-quicksearch-open', 'main', [primary('main')],
        '"Serilog" typed in the search box; the suggestions have an enabled option.', [LIVE_SUGGESTIONS, LIVE_CARET]), diffTolerance: 0 },
    { ...ready('main-quicksearch-versions', 'main', [primary('main')],
        'The first suggestion opened with ArrowRight; the versions level is listed.', [LIVE_SUGGESTIONS, LIVE_CARET]), diffTolerance: 0 },
    { ...ready('main-quicksearch-loading', 'main', [primary('main')],
        '"Serilog" typed with its suggestions held in the webview document: the "Searching…" row (marker search-suggestions-loading); released after the capture (UX-P3.2).', [LIVE_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-quicksearch-error', 'main', [primary('main')],
        '"Serilog" typed with its suggestions failed, one fixed sentence: the error row "Press → to retry" (marker search-suggestions-error, UX-P3.2).', [LIVE_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-quicksearch-grouped', 'main', [primary('main')],
        '"Serilog" typed with its one live nuget.org answer split in two groups, the second under an unreachable source by design: the quick-pick separator and the two labels (UX-P3.2).', [LIVE_SUGGESTIONS, LIVE_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-details-readme', 'main', [primary('main'), { theme: 'dark-modern', look: 'modern', width: 932 }, { theme: 'dark-modern', look: 'classic', width: 932 }],
        'Gateway selected, the Microsoft.Extensions.DependencyInjection.Abstractions row (the sixth in id order) made current, the README tab; the README or its empty state is shown (artboard A\'s scene, UX-P3.3b).', [LIVE_DETAILS, LIVE_ICONS]), diffTolerance: 0 },
    { ...ready('sidebar-sections', 'sidebar', [
        ...themeSensitive('sidebar'),
        { theme: 'dark-modern', look: 'modern', width: 250 },
        { theme: 'dark-modern', look: 'modern', width: 170 },
        // UX-P5.fix-23 (design-advisor opening ruling DO 2): the classic look at 170, for the placeholder clause.
        { theme: 'dark-modern', look: 'classic', width: 170 },
    ], 'The nUIget side bar view with Gateway selected; the Installed section lists package-row-serilog and the Updates section has a row.', [LIVE_SIDEBAR_UPDATES]), diffTolerance: 0 },
    { ...ready('sidebar-hover', 'sidebar', [primary('sidebar'), { ...primary('sidebar'), look: 'classic' }],
        'Gateway selected; the pointer rests on package-row-serilog in the Installed section: the hovered band and its action (DS-ROW-3, DS-INSET-3 a; UX-P3.7a).', [LIVE_SIDEBAR_UPDATES]), diffTolerance: 0 },
    // UX-P5.fix-5 (design-advisor opening ruling, DO 6; architecture-advisor opening ruling, DO 4 and 5): a compact busy row in both looks.
    { ...ready('sidebar-installed-busy', 'sidebar', [primary('sidebar'), { ...primary('sidebar'), look: 'classic' }],
        'Gateway selected; one running Uninstall reported for the FluentValidation row (a progress event posted in the side bar frame, no request sent): its Installed row, and its Updates row when shown, is busy, a still 16 px spinner in its action slot, the word "Uninstalling" read out only; the report is ended with a cancelled one after the capture, and again by the describe\'s afterEach (DS-STATE-6, DS-INSET-3 a, UX-P5.fix-5).', [LIVE_SIDEBAR_UPDATES]), diffTolerance: DIFF_TOLERANCE_START },
    // UX-P5.4 (design-advisor opening ruling of 2026-11-28, DO 9): the side bar's marks, a severity badge and a Deprecated badge, and at 250 the severity alone.
    { ...ready('sidebar-installed-deprecated', 'sidebar', [primary('sidebar'), { ...primary('sidebar'), look: 'classic' }, { theme: 'dark-modern', look: 'modern', width: 250 }],
        'Gateway chosen from Utility with the side bar\'s lite metadata held and rewritten so Serilog\'s and Newtonsoft.Json\'s installed versions are deprecated: the Installed pane shows Serilog with the Deprecated label badge and Newtonsoft.Json with its severity badge then Deprecated; at 250 Serilog\'s slot is gone and Newtonsoft.Json keeps its severity badge with Deprecated clipped, its words kept (DS-ROW-6); ended with the hold (UX-P5.4).', [LIVE_SIDEBAR_UPDATES]), diffTolerance: 0 },
    { ...ready('sidebar-filter', 'sidebar', [primary('sidebar')],
        '"@installed Seri" typed in the sidebar search box: the Installed section alone, open, its header reading "k of N" in the badge\'s place (DS-COPY-5), the Serilog rows; the box is cleared after the capture (UX-P3.7b).', [LIVE_SIDEBAR_CARET]), diffTolerance: 0 },
    { ...ready('sidebar-all-projects', 'sidebar', [primary('sidebar'), { ...primary('sidebar'), look: 'classic' }],
        'All Projects selected in the main panel and "@installed" typed in the sidebar box: the Installed pane alone with its tree, the two folder rows, the project rows, and their rows from the top of the tree (the message leaves are read in sidebar-all-projects-tools); the box is cleared and Gateway chosen again after the capture (UX-P3.7c).', [LIVE_SIDEBAR_CARET]), diffTolerance: 0 },
    { ...ready('sidebar-all-projects-updates', 'sidebar', [primary('sidebar'), { ...primary('sidebar'), look: 'classic' }],
        'All Projects selected in the main panel and "@updates" typed in the sidebar box: the Updates pane alone with its tree, scrolled to the Tools folder, whose Empty project says nothing is installed and whose Unsupported project says why it is read-only, as message leaves, above its read-only rows; the box is cleared and Gateway chosen again after the capture (UX-P3.7d).', [LIVE_SIDEBAR_UPDATES, LIVE_SIDEBAR_CARET]), diffTolerance: 0 },
    { ...ready('sidebar-narrow-200px', 'sidebar', [{ theme: 'dark-modern', look: 'modern', width: 200 }, { theme: 'dark-modern', look: 'classic', width: 200 }],
        'The side bar at 200 px with Gateway selected; both sections keep their rows.', [LIVE_SIDEBAR_UPDATES]), diffTolerance: 0 },
    { ...ready('sidebar-update-all-dialog', 'sidebar', [primary('sidebar')],
        'Gateway selected, Update all pressed in the Updates section header; the confirmation is open and is cancelled after the capture, never confirmed.', [LIVE_SIDEBAR_UPDATES, LIVE_BULK_LIST]), diffTolerance: 0 },
    { ...ready('sidebar-uninstall-dialog', 'sidebar', [primary('sidebar')],
        'Gateway selected, the Serilog row of the Installed pane focused and Delete pressed; the confirmation "Uninstall Serilog from Gateway.csproj?" with "Do not ask me again" unchecked is open and is cancelled after the capture, never confirmed (UX-P4.2b).', [LIVE_SIDEBAR_UPDATES]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-installed-loading', 'main', [primary('main')],
        'Gateway committed, its answers then held in the webview document and Utility chosen: the first list loading under the 2 px bar with three skeleton rows (marker installed-progress); released after the capture.', []), diffTolerance: 0 },
    { ...ready('main-installed-revalidating', 'main', [primary('main')],
        'Gateway listed, its answers then held and Refresh pressed: the rows stay under the 2 px bar and the list is aria-busy; released after the capture.', [LIVE_ICONS]), diffTolerance: 0 },
    // UX-P4.fix-23 (architecture-advisor and design-advisor rulings of 2026-11-20): the first provisional list of each surface.
    { ...ready('main-installed-provisional', 'main', [primary('main')],
        'Gateway refreshed and settled, then Utility chosen with its answer held and its provisional chunk let through: the first list from the project files under the 2 px bar, aria-busy, with the Provisional badge (markers installed-progress, installed-provisional); its one pattern-version row shows no authors until the answer (ADR-009 d.1); released after the capture.', [LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-installed-empty', 'main', [primary('main')],
        'The Empty project: the welcome-style "No packages installed." (marker installed-empty).'), diffTolerance: 0 },
    { ...ready('main-installed-error', 'main', [primary('main')],
        'Utility chosen with its held answer released as a failure, one fixed sentence: the inline error with Retry (marker installed-error).'), diffTolerance: 0 },
    { ...ready('main-installed-unresolved', 'main', [primary('main')],
        'The Unresolved project: its Serilog reference has no version it can tell, and the row says so: its version reads unresolved, its status why. It is unrestored by design (NU1015), so the Transitive group shows its restore-needed message.', [LIVE_ICONS]), diffTolerance: 0 },
    { ...ready('main-updates-loading', 'main', [primary('main')],
        'Gateway on the Updates tab, its answers then held in the webview document and Utility chosen: the first list loading under the 2 px bar with three skeleton rows (marker updates-progress); released after the capture.', []), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-updates-revalidating', 'main', [primary('main')],
        'Gateway on the Updates tab, its answers then held and Refresh pressed: the rows stay under the 2 px bar and the list is aria-busy; released after the capture.', [LIVE_UPDATES]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-updates-empty', 'main', [primary('main')],
        'The Empty project on the Updates tab: the welcome-style "No packages installed." (marker updates-empty), never "up to date" (MU10).'), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-updates-error', 'main', [primary('main')],
        'Utility chosen on the Updates tab with its held answer released as a failure, one fixed sentence: the inline error with Retry (marker updates-error).'), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-updates-empty-uptodate', 'main', [primary('main')],
        'Utility chosen on the Updates tab with its held answer rewritten to the "no update" answer the host itself gives: the welcome-style "No updates available." (marker updates-empty); ended after the capture.'), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-updates-unavailable', 'main', [primary('main')],
        'Utility chosen on the Updates tab with its held answer rewritten to the "no source answered" answer the host itself gives: the unavailable banner with Retry, the one message of the cell (no list, never "no updates"); ended after the capture.'), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-browse-loading', 'main', [primary('main')],
        '"Newtonsoft.Json" searched with Enter, its answer held in the webview document: the 2 px bar alone over the list area (marker browse-progress; its first rows under it are main-browse-provisional, D56); released after the capture (UX-P3.2).', [LIVE_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    // UX-P5.9a (design-advisor ruling DO 4): a first search's rows under its bar, the answer held by the answer-only form.
    { ...ready('main-browse-provisional', 'main', [primary('main')],
        'Gateway chosen in a fresh panel, "Newtonsoft.Json" searched with Enter, its answer held and its found chunk let through: the first rows under the 2 px "Searching" bar, aria-busy, no current row; released after the capture (UX-P5.9a, D56).', [LIVE_RESULTS, LIVE_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    // UX-P5.9b (design-advisor opening ruling DO 7): a new text over the last answered rows.
    { ...ready('main-browse-loading-kept', 'main', [primary('main')],
        '"Serilog" answered, then "Newtonsoft.Json" typed over it with Enter and its answer held: the Serilog rows stay under the 2 px "Searching" bar, aria-busy, the list still labelled for Serilog; released after the capture (UX-P5.9b, X74).', [LIVE_RESULTS, LIVE_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-browse-revalidating', 'main', [primary('main')],
        '"Newtonsoft.Json" listed, its next answer held and Enter pressed again: the rows stay under the 2 px bar and the list is aria-busy; released after the capture (UX-P3.2).', [LIVE_RESULTS, LIVE_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-browse-error', 'main', [primary('main')],
        '"Newtonsoft.Json" searched with its held answer released as a failure, one fixed sentence: the inline error with Retry (marker browse-error, UX-P3.2).', [LIVE_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-browse-unavailable', 'main', [primary('main')],
        '"Newtonsoft.Json" searched with its held answer rewritten to the form the host gives when a source could not be checked: the banner over the rows of the ones that answered (UX-P3.2, moved from P3.10).', [LIVE_RESULTS, LIVE_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    // UX-P3.8 (design-advisor ruling of 2026-11-13, DO 9): the side bar's Browse cells and the Installed pane's first load.
    { ...ready('sidebar-browse-results', 'sidebar', [primary('sidebar')],
        'Gateway selected, "Serilog" searched with Enter in the sidebar box: the Browse results replace the sections; package-row-serilog carries the Installed badge and another row its install action (SB9).', [LIVE_SIDEBAR_RESULTS, LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-browse-hover', 'sidebar', [primary('sidebar'), { ...primary('sidebar'), look: 'classic' }],
        '"Serilog" searched in the sidebar box, the pointer on package-row-serilog: the hovered band and its Uninstall action (SB9, DS-ROW-3).', [LIVE_SIDEBAR_RESULTS, LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-browse-loading', 'sidebar', [primary('sidebar')],
        '"Newtonsoft.Json" searched with Enter in the sidebar box, its answer held in the sidebar document: the 2 px bar alone (marker sidebar-browse-progress; its first rows under it are sidebar-browse-provisional, D56); released after the capture.', [LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-browse-provisional', 'sidebar', [primary('sidebar')],
        '"Dapper" (a text no other side bar cell or walk asks) searched with Enter in the sidebar box, its answer held and its found chunk let through: the first rows under the 2 px "Searching" bar, aria-busy; released after the capture (UX-P5.9a, D56).', [LIVE_SIDEBAR_RESULTS, LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-browse-loading-kept', 'sidebar', [primary('sidebar')],
        '"Serilog" answered in the sidebar box, then "Newtonsoft.Json" typed over it with Enter and its answer held: the Serilog rows stay under the 2 px "Searching" bar, aria-busy, the list still labelled for Serilog; released after the capture (UX-P5.9b, X74).', [LIVE_SIDEBAR_RESULTS, LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-browse-revalidating', 'sidebar', [primary('sidebar')],
        '"Newtonsoft.Json" listed in the sidebar, its next answer held and Enter pressed again: the rows stay under the 2 px bar and the list is aria-busy; released after the capture.', [LIVE_SIDEBAR_RESULTS, LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-browse-empty', 'sidebar', [primary('sidebar')],
        '"zz-no-such-package-nuiget" searched with Enter in the sidebar box: the welcome-style "No results for" sentence (marker sidebar-browse-empty).', [LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-browse-error', 'sidebar', [primary('sidebar')],
        '"Newtonsoft.Json" searched in the sidebar box with its held answer released as a failure, one fixed sentence: the inline error with Retry (marker sidebar-browse-error).', [LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-installed-loading', 'sidebar', [primary('sidebar')],
        '"@installed" typed in the sidebar box, the sidebar\'s Installed answers then held and Utility chosen in the main panel: the pane loading under its 2 px bar with its skeleton rows and the header spinner, no count beside it (marker sidebar-installed-progress, SB13); released after the capture.', [LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    // UX-P3.10 push A (design-advisor opening ruling of 2026-11-14, DO 2-3): the sidebar cells today's markers show, and the
    // cells that wait for their markers (pushes B to D).
    { ...ready('sidebar-updates-unavailable', 'sidebar', [primary('sidebar')],
        'Gateway listed, Utility chosen in the main panel with the sidebar\'s update check held and rewritten to the host\'s "no source answered" answer: the Updates banner with Retry and no update row; ended with the hold.', [LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-updates-empty', 'sidebar', [primary('sidebar')],
        'Utility chosen with the sidebar\'s update check held and rewritten to the host\'s "no update" answer: the welcome-style "No updates available." sentence (marker sidebar-updates-empty).', [LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-updates-nomatch', 'sidebar', [primary('sidebar')],
        '"@updates zz-no-match" typed with Gateway selected: "No updates match" in the Updates pane and Update all disabled (DS-COLOR-6 icon-buttons and labels).', [LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-browse-unavailable', 'sidebar', [primary('sidebar')],
        '"Newtonsoft.Json" searched in the sidebar box with its held answer rewritten to the form the host gives when a source could not be checked: the banner over the rows of the ones that answered.', [LIVE_SIDEBAR_RESULTS, LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-installed-revalidating', 'sidebar', [primary('sidebar')],
        '"@installed" typed, Gateway listed, then its next answer held while the main panel\'s Refresh asks again: the rows under the pane\'s 2 px bar, the list aria-busy; released after the capture.', [LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-installed-provisional', 'sidebar', [primary('sidebar')],
        '"@installed" typed, Gateway refreshed from the main panel and settled, then Utility chosen with the sidebar\'s answer held and its provisional chunk let through: the pane\'s first list from the project files under its 2 px bar, aria-busy, the header spinner, its count and the Provisional badge (markers sidebar-installed-progress, sidebar-installed-provisional); released after the capture.', [LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-all-projects-tools', 'sidebar', [primary('sidebar')],
        'All Projects with "@installed" typed, the tree pinned at the Tools folder: the Empty and Unsupported message leaves rendered (a new cell beside sidebar-all-projects, whose golden stays).', [LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-updates-loading', 'sidebar', [primary('sidebar')],
        '"@updates" typed, the sidebar\'s update check then held and Utility chosen in the main panel: the Updates pane loading under its 2 px bar with its skeleton rows, no row; released after the capture (marker sidebar-updates-progress).', [LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-updates-revalidating', 'sidebar', [primary('sidebar')],
        '"@updates" typed, Gateway\'s updates listed, then its next check held while the main panel\'s Refresh asks again: the rows under the pane\'s 2 px bar, the list aria-busy; released after the capture.', [LIVE_SIDEBAR_UPDATES, LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-updates-error', 'sidebar', [primary('sidebar')],
        'Utility chosen with the sidebar\'s update check held and released as a failure, one fixed sentence: the Updates pane\'s inline error with Retry, its one message (marker sidebar-updates-error).', [LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('sidebar-updates-unsupported', 'sidebar', [primary('sidebar')],
        'Unsupported.csproj chosen and "@updates" typed: the banner "Unsupported project: …" above its read-only update rows, no Update all (marker sidebar-updates-unsupported).', [LIVE_SIDEBAR_UPDATES, LIVE_SIDEBAR_CARET]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-updates-unsupported', 'main', [primary('main')],
        'Unsupported.csproj chosen on the Updates tab: the banner "Unsupported project: …" above its read-only update rows, Update all and Select all disabled (marker updates-unsupported; UX-P3.10 push D).', [LIVE_UPDATES]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-details-empty', 'main', [primary('main')],
        "Gateway listed, no row current: the details pane's welcome-style \"Select a package to see its details.\" (marker details-empty; follow-up 1, B).", [LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-details-loading', 'main', [primary('main')],
        "Gateway listed, Serilog made current with its metadata held and its versions listed: the 2 px bar over the skeleton facts (marker details-progress); released after the capture.", [LIVE_DETAILS_HEADER, LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-details-error', 'main', [primary('main')],
        "Serilog made current with its metadata released as a failure, one fixed sentence: the inline error with Retry (marker details-error).", [LIVE_DETAILS_HEADER, LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-details-offline', 'main', [primary('main')],
        "Serilog made current with its metadata held and rewritten to the host's package-cache answer (offline, the nuspec's fields alone): the warning banner \"Offline: no package source knows this version. …\" first in the facts, at the details content inset; ended with the hold.", [LIVE_DETAILS_HEADER, LIVE_DETAILS_FACTS, LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-details-deprecated', 'main', [primary('main')],
        "Serilog made current with its metadata held and rewritten to a deprecated version's answer (Legacy and CriticalBugs, a message, the alternate Fixture.Alternative): the warning notice \"This version is deprecated: …\" with Find Alternative and the message first in the facts; ended with the hold (UX-P5.2b).", [LIVE_DETAILS_HEADER, LIVE_DETAILS_FACTS, LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-details-mapped', 'main', [primary('main')],
        "Serilog made current with its source mapping held and rewritten to a mapped answer (pattern Serilog*, nuget.org): the fact \"Source mapping\" after Project URL; ended with the hold (UX-P5.10b).", [LIVE_DETAILS, LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-installed-deprecated', 'main', [primary('main')],
        "Gateway chosen from Utility with its lite metadata held and rewritten so Serilog's installed version is deprecated: the Serilog row shows the Deprecated label badge (warning tone, no glyph), no other row; ended with the hold (UX-P5.2b).", [LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-details-readonly', 'main', [primary('main')],
        "Serilog current on Gateway, then Utility chosen with its list held: the selection kept read-only under the stale note (marker details-readonly); released after the capture.", [LIVE_DETAILS, LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-details-unsupported', 'main', [primary('main')],
        "Unsupported.csproj chosen, Polly made current: Update/Install disabled and described by the note \"Unsupported project: <reason>.\" (marker details-readonly; follow-up 3).", [LIVE_DETAILS, LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-readme-loading', 'main', [primary('main')],
        "Serilog current with its versions listed, its README held and the README tab chosen: the 2 px bar over the README skeleton (marker readme-progress); released after the capture.", [LIVE_DETAILS_HEADER, LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    { ...ready('main-readme-error', 'main', [primary('main')],
        "Serilog current, its README released as a failure, one fixed sentence: the inline error with Retry (marker readme-error).", [LIVE_DETAILS_HEADER, LIVE_ICONS]), diffTolerance: DIFF_TOLERANCE_START },
    // UX-P4.10 (design-advisor ruling of 2026-11-20, DO 5): the one cell at a fractional device pixel ratio, Tier B only, in the
    // dark-high-contrast shard, where every boundary is a 1 px line; its readings land pending on UX-P4.10 until its closing commit.
    { name: 'main-installed-zoom2-800px', surface: 'main', tier: 'B', captures: [], zoomLevel: 2, status: 'ready', diffTolerance: DIFF_TOLERANCE_START,
        setup: 'The main-installed-single reach (Gateway selected, its direct rows) at window.zoomLevel 2, written through the Settings editor by the capture suite\'s last nested describe and restored to 0 in its own afterEach; panel 800 px.',
        masks: [LIVE_ICONS] },
];

/**
 * The 2.0 set that the v2 suites save as window PNGs on the e2e workspace (`screenshot()` in `sidebarWebview.ts`),
 * under ExTester's timestamp folder; CI requires every one of them so none is dropped.
 */
export const LEGACY_STATES = [
    'main-installed-single',
    'main-installed-single-light',
    'main-installed-single-hc',
    'main-installed-all',
    'main-transitive-expanded',
    'main-transitive-details',
    'main-updates',
    'main-browse-results',
    'main-browse-details',
    'main-quicksearch-open',
    'main-quicksearch-versions',
    'main-details-readme',
    'sidebar-sections',
    'sidebar-update-all-dialog',
    'sidebar-narrow-200px',
] as const;

export type LegacyState = (typeof LEGACY_STATES)[number];

/** The file name of one capture: `<state>.<theme>.<width>.png`, `<theme>-classic` for the classic look. */
export function captureFile(state: string, capture: Capture): string {
    return `${state}.${capture.theme}${capture.look === 'classic' ? '-classic' : ''}.${capture.width}.png`;
}

export const isReady = (state: NamedState): boolean => state.status === 'ready';

/** Every PNG the capture runs of `look` must write, in state order. */
export function expectedFiles(look?: Look): string[] {
    return STATES.filter(isReady).flatMap(state => state.captures
        .filter(capture => look === undefined || capture.look === look)
        .map(capture => captureFile(state.name, capture)));
}

/**
 * What CI's step "Check the named screenshots" fails for, given the PNG names at the root of the screenshots folder
 * (`root`) and in its timestamp folders (`nested`): a missing crop of a ready state, a crop of a pending state, and a
 * state of the 2.0 set without its window PNG. `states` exists for the lint test, which proves the pending-crop check with a
 * probe state while no state is pending (UX-P3.10 push D, architecture ruling); CI passes two arguments.
 */
export function screenshotProblems(root: Iterable<string>, nested: Iterable<string>, states: readonly NamedState[] = STATES): string[] {
    const crops = new Set(root);
    const windows = new Set(nested);
    const problems = expectedFiles().filter(file => !crops.has(file)).map(file => `no capture ${file}`);
    for (const state of states.filter(entry => !isReady(entry))) {
        for (const file of crops) {
            if (file.startsWith(`${state.name}.`)) {
                problems.push(`a capture of the pending state ${state.name}: ${file}`);
            }
        }
    }
    for (const state of LEGACY_STATES) {
        if (!windows.has(`${state}.png`)) {
            problems.push(`no window PNG of the 2.0 state ${state}`);
        }
    }
    return problems;
}

/** The width a state's name fixes (`sidebar-narrow-200px`), or undefined. */
const namedWidth = (state: NamedState): number | undefined => {
    const match = /-(\d+)px$/.exec(state.name);
    return match ? Number(match[1]) : undefined;
};

/**
 * The two jobs of a Tier B theme (UX-P4.fix-25, architecture-advisor ruling of 2026-11-21): split by (surface, width), so every
 * (surface, width) stays in one job, as MS-8's reference and DS-ROW-2's reference row need.
 */
export const MATRIX_PARTS = ['1', '2'] as const;
export type MatrixPart = (typeof MATRIX_PARTS)[number];

/** A matrix capture's part: 1 is the main panel below its widest width, 2 the main panel at its widest width and the side bar. */
export function matrixPart(state: NamedState, capture: Capture): MatrixPart {
    return state.surface === 'main' && capture.width < Math.max(...PANEL_WIDTHS) ? '1' : '2';
}

/**
 * One Tier B shard: every ready state of tier A or B at each width of its surface (a state whose name fixes a width at
 * that width only), in `theme`, Modern UI; with `part`, that part's captures only, in the same order.
 */
export function matrixCaptures(theme: Theme, part?: MatrixPart): Array<{ state: NamedState; capture: Capture }> {
    // A secondary button's hover equals its rest in high contrast and an icon button's hover fill is transparent there (UX-P3.9
    // drew the dashed hover line on tabs only): the two hover states have no subject there (DS-COLOR-7, DS-COLOR-3). No hovered current row is captured there (UX-P2.8a).
    const shown = (state: NamedState) => !((state.name === 'main-installed-toolbar-hover' || state.name === 'main-installed-refresh-hover' || state.name === 'main-installed-hover-current') && theme.includes('high-contrast'));
    // A zoomed state is captured in the dark-high-contrast shard only (UX-P4.10, design-advisor ruling DO 5).
    const zoomed = (state: NamedState) => state.zoomLevel === undefined || theme === 'dark-high-contrast';
    return STATES.filter(state => isReady(state) && (state.tier === 'A' || state.tier === 'B') && shown(state) && zoomed(state)).flatMap(state => {
        const fixed = namedWidth(state);
        const widths = fixed !== undefined ? [fixed] : state.surface === 'main' ? PANEL_WIDTHS : SIDEBAR_WIDTHS;
        return widths.map(width => ({ state, capture: { theme, look: 'modern' as const, width } }));
    }).filter(job => part === undefined || matrixPart(job.state, job.capture) === part);
}

/** The floor lane (VS Code 1.90.0, which has no Modern UI): every Tier A (theme, width) of a ready state, classic. */
export function floorCaptures(): Array<{ state: NamedState; capture: Capture }> {
    return STATES.filter(state => isReady(state) && state.tier === 'A').flatMap(state => {
        const seen = new Set<string>();
        return state.captures.flatMap(capture => {
            const key = `${capture.theme}.${capture.width}`;
            if (seen.has(key)) {
                return [];
            }
            seen.add(key);
            return [{ state, capture: { ...capture, look: 'classic' as const } }];
        });
    });
}

/**
 * The crops a lane must write: `theme` names the matrix shard, `part` one of its two jobs (UX-P4.fix-25), `look` one of the macOS lane's two
 * jobs (UX-P5.fix-51): given, only the captures of that look, for every lane alike.
 */
export function laneFiles(lane: Lane, theme?: Theme, part?: MatrixPart, look?: Look, shard?: UiShard): string[] {
    const jobs = lane === 'matrix'
        ? matrixCaptures(theme ?? 'dark-modern', part)
        : lane === 'floor'
            ? floorCaptures()
            : STATES.filter(isReady).flatMap(state => state.captures.map(capture => ({ state, capture })));
    return jobs
        .filter(({ capture }) => look === undefined || capture.look === look)
        .filter(({ state, capture }) => shard === undefined || (lane === 'ui' && uiShard(state, capture) === shard))
        .map(({ state, capture }) => captureFile(state.name, capture));
}

/**
 * What a lane's check step fails for: a missing crop, an extra crop and a crop of a pending state. `states` exists for the lint
 * test's probe of the pending-crop check (UX-P3.10 push D, architecture ruling); the matrix check passes `part` as the fifth
 * (UX-P4.fix-25), the macOS check passes its look as the last (UX-P5.fix-51), the other lanes three arguments.
 */
export function laneProblems(root: Iterable<string>, lane: Lane, theme?: Theme, states: readonly NamedState[] = STATES, part?: MatrixPart, look?: Look, shard?: UiShard): string[] {
    const expected = new Set(laneFiles(lane, theme, part, look, shard));
    const crops = [...root];
    const problems = [...expected].filter(file => !crops.includes(file)).map(file => `no capture ${file}`);
    for (const file of crops) {
        if (!expected.has(file)) {
            const pendingState = states.find(state => !isReady(state) && file.startsWith(`${state.name}.`));
            problems.push(pendingState ? `a capture of the pending state ${pendingState.name}: ${file}` : `an unexpected capture ${file}`);
        }
    }
    if (shard !== undefined) {
        problems.push(...shardHostProblems(shard, [...expected], states));
    }
    return problems;
}

/**
 * UX-P7.16a (rulings file `docs/plans/handoff/P7.16-rulings.md` §2, §3 and §4; the owner's word of 2026-12-18): the per-push `ui` lane
 * runs as three shard jobs (`ui-shard` in `ci.yml`, named by `NUIGET_UI_SHARD`) and the aggregating job `UI`. Each block of cells of one
 * (surface, theme, width, look) stays whole and in the pass's order: A is the workbench exemplar, then the Dark Modern cells at the
 * default width of their surface (main 1200, side bar 300), the head of the Modern pass; B every later Modern cell, then the whole tail
 * of the Modern pass; C the v2 suites, then the classic pass. Unset or empty runs the whole pass.
 */
export const UI_SHARDS = ['A', 'B', 'C'] as const;
export type UiShard = (typeof UI_SHARDS)[number];

/** A `ui`-lane capture's shard: every classic capture is C's, a Dark Modern capture at its surface's default width A's, the rest B's. */
export function uiShard(state: NamedState, capture: Capture): UiShard {
    if (capture.look === 'classic') {
        return 'C';
    }
    const defaultWidth = capture.width === (state.surface === 'main' ? PANEL_WIDTH : SIDEBAR_WIDTH);
    return capture.theme === 'dark-modern' && defaultWidth ? 'A' : 'B';
}

/** `NUIGET_UI_SHARD`: unset or empty is the whole pass; any other value than a shard throws, never a silent default. */
export function parseUiShard(value: string | undefined): UiShard | undefined {
    if (value === undefined || value === '') {
        return undefined;
    }
    const shard = UI_SHARDS.find(candidate => candidate === value);
    if (shard === undefined) {
        throw new Error(`NUIGET_UI_SHARD is ${JSON.stringify(value)}, not one of ${UI_SHARDS.join(', ')}`);
    }
    return shard;
}

/** The shard that runs a look's head (the `before`'s run-wide lines and the workbench exemplar): A for Modern UI, C for classic. */
export const headShard = (look: Look): UiShard => (look === 'modern' ? 'A' : 'C');
/** The shard that runs a look's tail (the walks, probes, dumps and exports after the cells): B for Modern UI, C for classic. */
export const tailShard = (look: Look): UiShard => (look === 'modern' ? 'B' : 'C');

/**
 * A shard that would judge a DS-TYPE-10 dialog cell without a host reading (design-advisor ruling DO 2): the `[fringe] host` reading
 * is taken at the pass's first side bar cell, and a dialog cell of `DIALOG_FRINGE_STATES` waits for it; a shard with such a cell and no
 * side bar cell would read it `not read` in its `after`. `files` are the shard's crops.
 */
export function shardHostProblems(shard: UiShard, files: readonly string[], states: readonly NamedState[] = STATES): string[] {
    const named = files.map(file => states.find(state => state.name === file.slice(0, file.indexOf('.'))));
    const dialogs = named.filter(state => state !== undefined && DIALOG_FRINGE_STATES.includes(state.name)).map(state => state?.name);
    if (dialogs.length === 0 || named.some(state => state?.surface === 'sidebar')) {
        return [];
    }
    return [`shard ${shard} holds the DS-TYPE-10 dialog cells of ${[...new Set(dialogs)].join(', ')} and no side bar cell: its [fringe] host reading would be not read`];
}

/**
 * UX-P6.2 (design-advisor opening ruling of 2026-12-02): the README image pool, kept apart from `STATES` so it joins no lane set, golden,
 * measurement or audit. Each subject reuses the reach of a ready Tier A state (`from`), in Dark Modern and Light Modern; the main panel
 * is captured natively at the README body's drawn width (842: the Details tab's 882 cap less its `padding: 10px 20px`), the side bar at
 * 300. `then` names an extra step after the reach. The capture suite writes `marketing/<name>.<theme>.<width>.png` beside the crops.
 */
export const MARKETING_PANEL_WIDTH = 842;

export interface MarketingState {
    name: string;
    surface: Surface;
    tier: 'marketing';
    from: string;
    then?: 'first-update-current';
    themes: readonly Theme[];
    width: number;
    setup: string;
}

const MARKETING_THEMES: readonly Theme[] = ['dark-modern', 'light-modern'];

export const MARKETING_STATES: readonly MarketingState[] = [
    { name: 'main-marketing-browse', surface: 'main', tier: 'marketing', from: 'main-browse-details', themes: MARKETING_THEMES, width: MARKETING_PANEL_WIDTH, setup: 'Browse results with the details of Newtonsoft.Json' },
    { name: 'main-marketing-installed', surface: 'main', tier: 'marketing', from: 'main-installed-details', themes: MARKETING_THEMES, width: MARKETING_PANEL_WIDTH, setup: 'Gateway\'s Installed list with the details of Newtonsoft.Json' },
    { name: 'main-marketing-readme', surface: 'main', tier: 'marketing', from: 'main-details-readme', themes: MARKETING_THEMES, width: MARKETING_PANEL_WIDTH, setup: 'The details pane on its README tab' },
    { name: 'main-marketing-updates', surface: 'main', tier: 'marketing', from: 'main-updates', then: 'first-update-current', themes: MARKETING_THEMES, width: MARKETING_PANEL_WIDTH, setup: 'Gateway\'s Updates list with its first row current and its details' },
    { name: 'main-marketing-consolidate', surface: 'main', tier: 'marketing', from: 'main-consolidate-details', themes: MARKETING_THEMES, width: MARKETING_PANEL_WIDTH, setup: 'The Consolidate list under All Projects with a drifting package\'s details' },
    { name: 'sidebar-marketing-sections', surface: 'sidebar', tier: 'marketing', from: 'sidebar-sections', themes: MARKETING_THEMES, width: SIDEBAR_WIDTH, setup: 'The side bar\'s Installed and Updates sections' },
];

/** The README image of a marketing subject in a theme: `<name>.<theme>.png` in `resources/readme/` (UX-P6.2). */
export const marketingFile = (name: string, theme: Theme): string => `${name}.${theme}.png`;

/** The crop the capture suite writes for a marketing subject, under `marketing/` beside the run's crops (UX-P6.2). */
export const marketingCaptureFile = (state: MarketingState, theme: Theme): string => `${state.name}.${theme}.${state.width}.png`;

/**
 * UX-P6.3 (architecture-advisor follow-up 1 and design-advisor opening ruling of 2026-12-03): the hero GIF's frames, one continuous
 * walk in one main panel on Gateway, kept apart from `STATES` and `MARKETING_STATES`. Each frame is a settled still of the main panel at
 * the README body's drawn width in Dark Modern; `delayMs` is how long the GIF holds it (`scripts/render-hero.mjs` refuses one off a
 * multiple of 10 or outside 1500 to 3000). `focus` is where the focus rests when the frame is shot. No frame runs an operation: the
 * install frame is a page-scripted busy row, cleared right after its shot. The row's "sources" step has no frame: the dialog names the
 * fixture workspace's config path (design-advisor opening ruling DO 6).
 */
export type HeroStep = 'open' | 'search' | 'install' | 'update all';

export interface HeroFrame {
    name: string;
    tier: 'hero';
    step: HeroStep;
    delayMs: number;
    focus: 'none' | 'search' | 'dialog';
    setup: string;
}

/** The one package the walk searches for and shows as installing: Gateway references no package of this id. */
export const HERO_PACKAGE = 'Bogus';

export const HERO_THEME: Theme = 'dark-modern';

export const HERO_SEQUENCE: readonly HeroFrame[] = [
    { name: 'hero-01-installed', tier: 'hero', step: 'open', delayMs: 2500, focus: 'none', setup: 'Gateway\'s Installed list with one row current and its details' },
    { name: 'hero-02-search', tier: 'hero', step: 'search', delayMs: 2000, focus: 'search', setup: 'The package\'s id typed, the suggestions open' },
    { name: 'hero-03-browse', tier: 'hero', step: 'search', delayMs: 2500, focus: 'none', setup: 'Browse results with the package current and its details offering Install' },
    { name: 'hero-04-installing', tier: 'hero', step: 'install', delayMs: 2000, focus: 'none', setup: 'The package\'s Browse row and the details\' button reading Installing' },
    { name: 'hero-05-updates', tier: 'hero', step: 'update all', delayMs: 2000, focus: 'none', setup: 'Gateway\'s Updates list with its first row current and its details' },
    { name: 'hero-06-update-all', tier: 'hero', step: 'update all', delayMs: 2500, focus: 'dialog', setup: 'The Update All confirmation over the Updates list' },
];

/** The frame the capture suite writes for a hero step, under `hero/` beside the run's crops (UX-P6.3). */
export const heroCaptureFile = (frame: HeroFrame): string => `${frame.name}.${HERO_THEME}.${MARKETING_PANEL_WIDTH}.png`;


/**
 * UX-P6.5 (design-advisor opening ruling of 2026-12-04): the README preview, nUIget's own Details tab in the Extensions view (VS Code's
 * renderer of the Marketplace page), cut into screens of the README webview's height in Dark Modern and Light Modern. Kept apart from
 * `STATES`, the pool and the hero: no golden, diff, axe or ARIA; the capture suite writes `listing/readme.<theme>.<nn>.png`.
 */
export const LISTING_THEMES: readonly Theme[] = ['dark-modern', 'light-modern'];

/** A screen of the preview, numbered from 01 (UX-P6.5). */
export const listingCaptureFile = (theme: Theme, screen: number): string => `readme.${theme}.${String(screen).padStart(2, '0')}.png`;

/** The judge's state name of a screen, which says how many screens the page has (UX-P6.5, DO 12). */
export const listingStateName = (theme: Theme, screen: number, total: number): string => `listing-readme-${theme}-${String(screen).padStart(2, '0')}-of-${String(total).padStart(2, '0')}`;
