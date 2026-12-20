import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { appliesTo, cellList, isSnappedLine, snappedLine, type ChromeReference, COLLECT_LAYOUT, ROW_LEFTS_REFERENCE, rowLeftsOf, elementGroups, formatLine, type Heights, type Layout, MEASURE_WIDGETS, measureLines, outerScrollVerdict, parseColour, pixelRuleLines, RAMP, rule, type RuleDefinition, RULES, type SashHit, type Scope, type SpecElement, type SpecLook, stateGroup, DIALOG_STATES, DIALOG_TEXT_STATES, thumbVerdict, TOLERANCES, WORKBENCH_WIDGETS, collapsedGlyphClause, COLLAPSED_GLYPH_STATUS, tabBadgesClause, TAB_BADGES_STATUS, DETAILS_BROWSE_STATES, NO_TOOLBAR_STATES, FLAT_LIST_STATES, NO_TEXT_BUTTON_STATES, toolbarFitClause, TOOLBAR_FIT_STATUS, rowLineClause, ROW_LINE_STATUS, separatedPartsClause, SEPARATED_PARTS_STATUS, compactVersionClause, COMPACT_VERSION_STATUS, compactBadgesClause, COMPACT_BADGES_STATUS, NAME_TO_BADGE_STATUS, nameToBadgeClause, NAME_OVERFLOW_STATUS, nameOverflowClause, nameIsCut, compactNarrowBadgesClause, type RowFacts, splitClause, SPLIT_STATUS, sashNotShown, detailsNotShown, MAIN_PLACEHOLDER_STATUS, ALIGN_2_STATUS, BADGE_GAP_STATUS, factsPitchClause, badgeGapClause, type FactBlock, SIDEBAR_SASH_STATUS, SASH_SECOND_Y_STATUS, sidebarSashNotShown, secondYText, EMPTY_BLOCK_STATUS, busyRowsVerdict, BUSY_EXPECTED, busyWordsVerdict, busyStatusClause, BANNER_MARK_STATES, tabLabelsClause, TAB_LABELS_STATUS, DIALOG_BODY_STATES, DIALOG_BODY_STATUS, BANNER_LIST_STATUS, downloadsClause, DOWNLOADS_FORMAT_STATUS, DOWNLOADS_WITNESS_STATES, droppedBadgesClause, severityDroppedClause, DROPPED_BADGES_STATUS, SEVERITY_FIRST_PANE, narrowNoBadgeClause } from '../ui/v2/measure';
import { STATES } from '../ui/v2/states';

/**
 * UX-P0.10 and UX-P0.11: the measurement registry of `src/test/ui/v2/measure.ts`. The rules run only in the UI job
 * (inside VS Code); this test holds their statuses, the line format and the verdicts on hand-built layouts on every push.
 */
const noHeights: Heights = {
    headers: [], compactRows: [], comfortableRows: [], comfortablePitches: [], tabStrip: undefined, detailsTabs: undefined, buttons: [], inputs: [],
    iconButtons: [], toggles: [], tabs: [], checkBoxes: [], checkSelect: { fill: '', border: '' }, badges: [], progress: [],
};

const layout = (overrides: Partial<Layout> = {}, heights: Partial<Heights> = {}): Layout => ({
    root: true, height: 803, examined: 0, offRamp: [], offRampCount: 0, blockGaps: [], sections: [], toolbars: [], mainHeader: undefined,
    sidebarHeader: undefined, mainLefts: {}, mainRegionLeft: undefined, details: undefined, sidebar: undefined,
    centring: [], rowBadges: [], detailsButtons: { uninstall: undefined, update: undefined }, width: 1200, rows: [], chrome: {}, firstRow: undefined,
    overflow: { containers: 0, collisions: [], outside: [], clipped: [], count: 0, badges: [] }, transitiveGap: undefined, primaryEdges: [],
    browsing: false, flatList: false, documentOverflow: undefined,
    endOfP0: {
        rows: [], listSelection: { active: 'rgb(4, 57, 94)', inactive: 'rgb(55, 55, 61)' }, focusCoincides: [], buttonSecondary: { hover: '', rest: '' }, iconColours: { icon: 'rgb(204, 204, 204)', active: 'rgb(255, 255, 255)', disabled: 'rgb(90, 90, 90)', warning: 'rgb(204, 167, 0)', hoverBg: 'rgba(90, 93, 94, 0.31)', tile: 'rgb(43, 43, 43)' }, tabColours: { active: 'rgb(231, 231, 231)', inactive: 'rgb(157, 157, 157)', indicator: 'rgb(0, 120, 212)' }, actionRadius: '4px', contrastBorder: '', uppercaseHeaders: false, titles: { panel: undefined, details: undefined, dialog: undefined }, headings: [], dividers: { key: '', header: undefined, tabStrips: [], groupLines: [] }, listPaneWidth: undefined, detailsHeader: undefined, sideways: [], controlsOut: [], minContent: { toolbar: undefined, header: undefined },
        factLefts: [], fonts: { root: '', others: [] }, textStyles: [], readmeHeadings: [], verifiedMarks: [], verifiedForeground: '', dataLook: undefined, lookTokens: {}, rootLineHeight: undefined, compactLineHeights: [], metaText: [], descriptionForeground: '', copyEnds: [], detailsLabels: [], detailsEmpty: undefined, split: undefined,
        focus: undefined, focusColours: { focusBorder: '', listFocusOutline: '', contrastActiveBorder: '' }, disabled: [], unselectable: [],
        stateCells: { testIds: [], rows: 0, disabledVersions: [], skeletonRows: 0, listBusy: false, progressTop: undefined, contentTop: undefined, empties: [], banners: [], roles: [] },
    },
    testIds: {},
    scrollbar: { rootColor: '', slider: '', scrollers: [] },
    ...overrides, heights: { ...noHeights, ...heights },
});

/** An icon button's facts as the collector reports them: 22 px, in `icon`, in no band. */
const iconButton = (overrides: Partial<Heights['iconButtons'][number]> = {}): Heights['iconButtons'][number] => ({
    inHeader: false, width: 22, height: 22, hit: { width: 24, height: 24 }, label: 'refresh-button', glyph: { w: 16, h: 16 }, colour: 'rgb(204, 204, 204)', background: 'rgba(0, 0, 0, 0)',
    radius: '4px', disabled: false, hovered: false, band: undefined, listFocused: false, multi: false, severity: false, ...overrides,
});

const lineOf = (state: string, built: Layout, name: string, look: 'modern' | 'classic' = 'modern', workbench = {}) =>
    measureLines(state, built, look, workbench).find(line => line.name === name);

const at16 = { title: 16, search: 16, tab: 16, toolbar: 16, section: 16, row: 16 };

const asGrid1 = { 'main-updates': 'hard', browse: 'hard', details: 'hard', dialogs: 'hard', sources: 'hard', sidebar: 'hard' };

/** Every named state and a loading state of each group no item names yet (DS-HEIGHT-11's later scopes). */
const CANDIDATES = [...STATES.map(state => state.name), 'main-sources-list', 'main-updates-loading', 'main-browse-loading', 'main-loading-details', 'sidebar-loading', 'main-updates-empty', 'main-browse-empty', 'main-empty-details', 'sidebar-empty', 'main-updates-error', 'main-browse-error', 'main-error-details', 'sidebar-error'];

describe('the measurement rules (UX-P0.10, UX-P0.11)', () => {
    it('writes D34\'s tolerances and the ramp once', () => {
        expect(TOLERANCES).toEqual({ coincide: 1, gapMembership: 0.5, proximity: 2, height: 1, centring: 1, parity: 1, containment: 0, chrome: 0.5, fontExact: 0.1 });
        expect(RAMP).toEqual([0, 2, 4, 6, 8, 10, 12, 16, 20, 24, 28, 32, 36, 40]);
    });

    it('keeps the PF rules and MS-8\'s chrome hard and every other rule pending on its Appendix B item', () => {
        expect(RULES.map(rule => rule.id)).toEqual([
            'PF-6', 'DS-GRID-1', 'DS-GRID-2a', 'DS-GRID-2b', 'DS-INSET-1', 'DS-INSET-2', 'PF-3b', 'DS-ROW-7', 'PF-5',
            ...Array.from({ length: 11 }, (_, i) => `DS-HEIGHT-${i + 1}`),
            'PF-2', 'PF-3a', 'PF-4', 'MS-8', 'DS-OVERFLOW-6', 'DS-INSET-3', 'DS-OVERFLOW-2', 'DS-OVERFLOW-7', 'DS-OVERFLOW-8', 'DS-ROW-5',
            'DS-INSET-4', 'DS-ROW-1', 'DS-ROW-2', 'DS-ROW-3', 'DS-RADIUS-1', 'DS-COLOR-6', 'DS-ICON-2', 'DS-COLOR-4', 'DS-TYPE-5', 'DS-COPY-5', 'DS-COPY-2', 'DS-TYPE-7', 'DS-TYPE-9', 'DS-DIVIDER-4', 'DS-TYPE-8', 'DS-HC-1', 'DS-COLOR-7', 'DS-COLOR-3', 'DS-COLOR-2', 'DS-DIVIDER-1', 'DS-RADIUS-2', 'DS-DIVIDER-2', 'DS-DIVIDER-6', 'DS-DIVIDER-5', 'DS-DIVIDER-3', 'DS-COLOR-5', 'DS-ROW-6', 'DS-ICON-3', 'DS-DENSITY-1', 'DS-OVERFLOW-4', 'DS-OVERFLOW-1', 'DS-OVERFLOW-3', 'DS-OVERFLOW-5', 'DS-ALIGN-1', 'DS-ALIGN-2',
            'DS-TYPE-1', 'DS-TYPE-4', 'DS-TYPE-6', 'DS-ROW-4', 'DS-COPY-3', 'SPEC',
            'DS-FOCUS-1', 'DS-FOCUS-2', 'DS-FOCUS-3', 'DS-FOCUS-4', 'DS-STATE-7', 'DS-STATE-1', 'DS-STATE-2', 'DS-STATE-3', 'DS-STATE-6', 'DS-STATE-4', 'DS-COLOR-1', 'DS-SCROLL-1', 'DS-SCROLL-2',
            'DS-TYPE-2', 'DS-TYPE-3', 'DS-ICON-4', 'DS-LOOK-1', 'DS-TYPE-10',
        ]);
        const scopes = (id: string): unknown => RULES.find(rule => rule.id === id)?.scopes;
        expect(scopes('PF-6')).toEqual({ 'main-installed': 'hard' });
        expect(scopes('DS-COLOR-5')).toEqual({ rows: 'hard', tabs: 'hard', sash: 'hard' });
        expect(scopes('DS-COLOR-4')).toEqual({ tabs: 'hard' });
        expect(scopes('DS-ICON-2')).toEqual({ 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', details: 'hard', sidebar: 'hard' });
        // UX-P2.2's flips hold only where their subject is, so a later edit cannot quietly shrink them.
        const definition = (id: string) => RULES.find(rule => rule.id === id);
        expect(definition('DS-ROW-1')?.widths).toEqual([800, 932, 1200, 1600]);
        for (const id of ['DS-HEIGHT-3', 'DS-ROW-1', 'DS-ROW-5', 'DS-ROW-6', 'DS-ICON-3', 'DS-DENSITY-1']) {
            expect(definition(id)?.exceptStates, id).toEqual(definition('DS-ROW-4')?.exceptStates);
        }
        // UX-P3.5: no dialog state; a pointer-opened dialog shows no ring under Modern UI (DS-FOCUS-3, design-advisor follow-up 2).
        // UX-P5.fix-2 supersedes that clause for the main panel: DS-FOCUS-3's `dialog-focus` reads a main-panel dialog's ring.
        // UX-P3.6: the add form's focused field joined after its reading run (run 42420897265: 1 solid focusBorder offset -1).
        expect(definition('DS-FOCUS-1')?.pendingStates).toBeUndefined();
        // UX-P5.fix-5 (design-advisor opening ruling DO 10): main-updates-vulnerable joins the focused-tab cells of its sibling main-updates.
        expect(definition('DS-FOCUS-1')?.scopeStates).toEqual({ controls: ['main-browse-results', 'main-details-readonly', 'main-installed-filter', 'main-installed-vulnerable', 'main-installed-vulnerable-unavailable', 'main-installed-all-vulnerable-unavailable', 'main-installed-filter-nomatch', 'main-installed-unfocused', 'main-quicksearch-open', 'main-quicksearch-versions', 'main-sources-add'], tabs: ['main-installed-error', 'main-installed-unresolved', 'main-installed-single', 'main-installed-all', 'main-installed-cpm', 'main-installed-hover', 'main-installed-toolbar-hover', 'main-installed-unsupported', 'main-updates', 'main-updates-unsupported', 'main-updates-vulnerable'], 'invalid-field': ['main-sources-add-invalid'] });
        // UX-P3.5: the dialog scopes only where they can measure (design-advisor ruling of 2026-11-07, DO 6).
        // UX-P5.3c (design-advisor opening ruling DO 10): the Consolidate confirmation joins the dialog states.
        const dialogStates = ['main-consolidate-dialog', 'main-installed-bulk-dialog', 'sidebar-update-all-dialog', 'main-browse-multi-install-dialog', 'main-sources-remove-dialog', 'main-installed-uninstall-dialog', 'sidebar-uninstall-dialog', 'main-updates-update-all-dialog'];
        expect(definition('DS-HEIGHT-9')?.scopeStates).toEqual({ dialogs: ['main-browse-multi-install-dialog', 'main-installed-uninstall-dialog', 'sidebar-uninstall-dialog'], sources: ['main-sources', 'main-sources-revalidating', 'main-sources-error', 'main-sources-add-invalid'] });
        expect(definition('DS-INSET-2')?.scopeStates).toEqual({ dialogs: dialogStates });
        expect(definition('DS-RADIUS-2')?.scopeStates).toMatchObject({ layers: dialogStates });
        expect(definition('DS-DIVIDER-2')?.states).toEqual(dialogStates);
        expect(definition('DS-DIVIDER-5')?.states).toEqual(dialogStates);
        expect(definition('DS-INSET-3')?.scopeStates).toEqual({ rows: ['main-installed-hover', 'main-installed-focus', 'main-installed-details', 'main-browse-hover', 'main-browse-details', 'main-browse-hover-install'] });
        expect(definition('DS-ROW-3')?.scopeStates).toEqual({ 'main-installed': ['main-installed-hover', 'main-installed-focus', 'main-installed-unfocused'], details: ['main-installed-details', 'main-details-readme', 'main-transitive-details', 'main-browse-details'], 'main-updates': ['main-updates-hover'], browse: ['main-browse-hover'], sidebar: ['sidebar-hover'] });
        expect(definition('DS-FOCUS-2')?.states).toEqual(['main-installed-focus', 'main-installed-details', 'main-transitive-details', 'main-browse-details', 'main-consolidate-details', 'main-transitive-expanded', 'main-details-readme']); // UX-P5.3c: the Consolidate pane (design-advisor opening ruling DO 10)
        expect(definition('DS-FOCUS-2')?.pendingStates).toBeUndefined();
        // UX-P5.fix-2 (design-advisor opening ruling of 2026-11-22, DO 2): the main-panel dialogs' focused control; the Consolidate confirmation since UX-P5.3c (opening ruling DO 10).
        expect(definition('DS-FOCUS-3')?.scopeStates).toEqual({ rows: ['main-installed-details'], tabs: ['main-updates'], 'dialog-focus': ['main-consolidate-dialog', 'main-installed-bulk-dialog', 'main-installed-uninstall-dialog', 'main-updates-update-all-dialog', 'main-sources-remove-dialog', 'main-browse-multi-install-dialog', 'main-sources'] });
        expect(definition('DS-FOCUS-4')?.states).toEqual(['main-installed-details', 'main-installed-focus']);
        expect(scopes('DS-GRID-1')).toEqual({ 'main-installed': 'hard', ...asGrid1 });
        // UX-P5.fix-40 (design-advisor opening ruling of 2026-11-30, DO 2, DO 6): the clause `dialog-body` on DS-GRID-2a alone, never in asGrid1.
        expect(scopes('DS-GRID-2a')).toEqual({ 'main-installed': 'hard', ...asGrid1, 'dialog-body': DIALOG_BODY_STATUS });
        expect(definition('DS-GRID-2a')?.scopeStates).toEqual({ 'dialog-body': ['main-sources-error'] });
        // UX-P3.2: no browse scope for DS-GRID-2b (a flat list and a popup have no group header; design-advisor ruling); UX-P3.5: nor dialogs.
        const grid2b = Object.fromEntries(Object.entries(asGrid1).filter(([scope]) => scope !== 'browse' && scope !== 'dialogs' && scope !== 'sources'));
        expect(scopes('DS-GRID-2b')).toEqual({ 'main-installed': 'hard', ...grid2b });
        // UX-P3.10 push A (DO 4) and push D: the skeleton clauses, hard since UX-P3.10 push E.
        // UX-P5.fix-9 (design-advisor opening ruling of 2026-11-27, DO 1): the add form's message, hard since UX-P5.fix-9 push 2.
        expect(scopes('DS-INSET-1')).toEqual({ 'main-installed': 'hard', details: 'hard', sidebar: 'hard', skeleton: 'hard', 'details-skeleton': 'hard', 'form-message': 'hard' });
        expect(scopes('DS-INSET-2')).toEqual({ toolbars: 'hard', headers: 'hard', 'main-header': 'hard', dialogs: 'hard', sidebar: 'hard' });
        // UX-P0.11: PF-3b and PF-5 hard where P9.fix-3 and P9.fix-5 measured; the heights pending on Appendix B's items.
        const mainHard = () => ({ 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', details: 'hard' });
        expect(scopes('PF-3b')).toEqual({ 'main-installed': 'hard', 'main-updates': 'hard' });
        expect(RULES.find(rule => rule.id === 'PF-3b')?.states).toEqual(['main-installed-single', 'main-updates']);
        expect(scopes('PF-5')).toEqual({ details: 'hard' });
        expect(RULES.find(rule => rule.id === 'PF-5')?.states).toEqual(['main-installed-details']);
        // The tracker's state group for DS-HEIGHT-1 and -2 is the sidebar.
        expect(scopes('DS-HEIGHT-1')).toEqual({ sidebar: 'hard' });
        expect(scopes('DS-HEIGHT-2')).toEqual({ sidebar: 'hard', popup: 'hard' });
        expect(scopes('DS-RADIUS-2')).toEqual({ rows: 'hard', popup: 'hard', layers: 'hard' });
        // UX-P3.5 (design-advisor ruling of 2026-11-07): the dialog layer's elevation and backdrop, hard in the three dialog states.
        expect(scopes('DS-DIVIDER-2')).toEqual({ layers: 'hard' });
        expect(scopes('DS-DIVIDER-5')).toEqual({ dialogs: 'hard' });
        expect(scopes('DS-DIVIDER-3')).toEqual({ browse: 'hard' });
        expect(scopes('DS-HEIGHT-3')).toEqual(mainHard());
        expect(scopes('DS-HEIGHT-4')).toEqual({ 'main-installed': 'hard', 'main-updates': 'hard', details: 'hard' });
        expect(scopes('DS-HEIGHT-5')).toEqual({ details: 'hard' });
        expect(scopes('DS-HEIGHT-6')).toEqual({ 'main-installed': 'hard', 'main-updates': 'hard', details: 'hard', dialogs: 'hard', sources: 'hard' });
        // UX-P3.6: no dialog state renders a field; the add form is a sources state.
        expect(scopes('DS-HEIGHT-7')).toEqual({ ...mainHard(), sidebar: 'hard', sources: 'hard' });
        expect(definition('DS-HEIGHT-7')?.scopeStates).toEqual({ sources: ['main-sources-add', 'main-sources-add-invalid'] });
        expect(scopes('DS-HEIGHT-8')).toEqual({ ...mainHard(), sidebar: 'hard', sources: 'hard' });
        expect(scopes('DS-HEIGHT-9')).toEqual({ ...mainHard(), dialogs: 'hard', sources: 'hard' });
        expect(scopes('DS-RADIUS-1')).toEqual({ 'main-installed': 'hard', 'main-updates': 'hard', details: 'hard', dialogs: 'hard', browse: 'hard', sidebar: 'hard', sources: 'hard' });
        // UX-P3.10 push A (DO 4): the disabled-label and icon-button scopes, hard since UX-P3.10 push E.
        // UX-P5.fix-9 (DO 1): a disabled dialog check box's label, hard since UX-P5.fix-9 push 2.
        expect(scopes('DS-COLOR-6')).toEqual({ 'text-buttons': 'hard', 'icon-buttons': 'hard', labels: 'hard', 'check-labels': 'hard' });
        expect(definition('DS-COLOR-6')?.scopeStates?.['icon-buttons']).toEqual(['sidebar-updates-nomatch']);
        expect(scopes('DS-HEIGHT-10')).toEqual({ ...mainHard(), sidebar: 'hard' });
        // A popup cell has no bar: its marker is DS-STATE-1's (UX-P3.2).
        expect(RULES.find(rule => rule.id === 'DS-HEIGHT-11')?.exceptStates).toEqual(['main-quicksearch-loading', 'main-quicksearch-error']);
        expect(scopes('DS-HEIGHT-11')).toEqual({ 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', details: 'hard', sidebar: 'hard' });
        // UX-P0.12: PF-2, PF-3a and PF-4 where P9.fix-2, -3 and -4 measured; MS-8 hard for chrome (Appendix B).
        expect(scopes('PF-2')).toEqual({ 'main-installed': 'hard' });
        expect(RULES.find(rule => rule.id === 'PF-2')?.states).toEqual(['main-transitive-expanded']);
        expect(scopes('PF-3a')).toEqual({ 'main-installed': 'hard' });
        expect(RULES.find(rule => rule.id === 'PF-3a')).toMatchObject({ states: ['main-installed-single'], widths: [1200] });
        expect(scopes('PF-4')).toEqual({ 'main-installed': 'hard', 'main-updates': 'hard' });
        // UX-P0.14 (design trigger 1): PF-4 holds at every width it was asserted at in any lane, not at P0.14's narrow ones (V50).
        const pf4 = RULES.find(rule => rule.id === 'PF-4');
        expect(pf4?.widths).toEqual([800, 932, 1200, 1600]);
        expect([800, 932, 1200, 1600, 220, 400, 600].map(width => appliesTo(pf4!, 'main-installed-single', width))).toEqual([true, true, true, true, false, false, false]);
        // UX-P2.fix-3: SPEC reads the artboard the `ui` lane renders; no other lane has a reference, so it measures there alone.
        const spec = RULES.find(rule => rule.id === 'SPEC');
        expect(spec?.lanes).toEqual(['ui']);
        expect((['ui', 'matrix', 'floor', 'macos'] as const).map(lane => appliesTo(spec!, 'main-installed-single', 932, 'dark-modern', lane))).toEqual([true, false, false, false]);
        expect(appliesTo(spec!, 'main-installed-single', 932, 'dark-modern')).toBe(true);
        expect(RULES.filter(rule => rule.lanes !== undefined).map(rule => rule.id)).toEqual(['SPEC', 'DS-TYPE-10']);
        // UX-P3.9 follow-ups 4-5: DS-TYPE-10 reads the bulk dialog's text too; hard on both dialogs since UX-P3.fix-6.
        expect(definition('DS-TYPE-10')?.scopes).toEqual({ sidebar: 'hard', dialogs: 'hard' });
        expect(definition('DS-TYPE-10')?.pendingStates).toBeUndefined();
        // UX-P3.9 follow-up 5: the scroll shadow moved to P3.fix-6 with its rule; hard since UX-P3.fix-6's proving push.
        expect(definition('DS-SCROLL-2')?.scopes).toEqual({ 'main-installed': 'hard', details: 'hard', sidebar: 'hard' });
        expect(definition('DS-TYPE-10')?.scopeStates).toEqual({ dialogs: ['main-installed-bulk-dialog', 'sidebar-update-all-dialog', 'sidebar-uninstall-dialog'] });
        const specLines = (lane: 'ui' | 'floor' | 'macos') => measureLines('main-installed-single', layout(), 'modern', {}, undefined, 932, undefined, 'dark-modern', undefined, lane).filter(line => line.name.startsWith('SPEC@'));
        expect(specLines('ui').length).toBeGreaterThan(0);
        expect([...specLines('floor'), ...specLines('macos')]).toEqual([]);
        expect(scopes('MS-8')).toEqual({ chrome: 'hard', 'first-row': 'hard' });
        // V72 closed at UX-P2.1a: the document never scrolls and the chrome holds still, hard in every state, the zoomed cell
        // included since UX-P4.fix-24 (its fractional-ratio reds were helper defects, read against the device's snap).
        expect(RULES.find(rule => rule.id === 'MS-8')?.pendingStates).toBeUndefined();
        expect(RULES.find(rule => rule.id === 'DS-COLOR-4')?.pendingStates).toBeUndefined();
        expect(RULES.find(rule => rule.id === 'DS-HC-1')?.pendingStates).toBeUndefined();
        expect(scopes('DS-OVERFLOW-6')).toEqual({ 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', details: 'hard', dialogs: 'hard', sources: 'hard', sidebar: 'hard' });
        expect(RULES.find(rule => rule.id === 'DS-OVERFLOW-6')?.pendingStates).toBeUndefined();
        // UX-P0.14's 220 px width closed at UX-P2.7a.
        expect(RULES.find(rule => rule.id === 'DS-OVERFLOW-6')?.pendingWidths).toBeUndefined();
        expect(scopes('DS-INSET-3')).toEqual({ rows: 'hard', toolbars: 'hard', headers: 'hard', 'main-header': 'hard', sidebar: 'hard' });
        // UX-P3.11 (design-advisor opening ruling DO 7): the side bar placeholder clause, hard since UX-P3.11 push B.
        expect(scopes('DS-OVERFLOW-2')).toEqual({ 'main-installed': 'hard', details: 'hard', sidebar: 'hard', placeholder: 'hard' });
        expect(scopes('DS-ROW-5')).toEqual({ ...mainHard(), sidebar: 'hard' });
        // UX-P0.13 (design-advisor ruling of 2026-10-24): every Appendix B rule of a P0 helper, and the five on P0.18.
        // UX-P3.3b: the empty state's top inset in the three main groups too, hard since its closing commit.
        // UX-P5.fix-3 (design-advisor opening ruling of 2026-11-22, DO 2-3): the clause `panel-top`, hard since the item's CSS.
        // UX-P5.fix-7 (design-advisor opening ruling of 2026-11-26, DO 5, DO 11): the clause `facts-banner`, hard since the item's CSS.
        // UX-P5.3c (design-advisor opening ruling of 2026-11-27, DO 10): the clause `lead`, hard since the item's closing (run 46016493577 read 20 and 20).
        expect(scopes('DS-INSET-4')).toEqual({ ...Object.fromEntries(['details', 'main-installed', 'main-updates', 'browse'].map(group => [group, 'hard'])), 'panel-top': 'hard', 'facts-banner': 'hard', lead: 'hard' });
        expect(definition('DS-INSET-4')?.scopeStates?.lead).toEqual(['main-consolidate-details']);
        expect(scopes('DS-ROW-1')).toEqual(mainHard());
        expect(scopes('DS-ROW-2')).toEqual({ 'main-installed': 'hard', details: 'hard', browse: 'hard' });
        expect(RULES.find(rule => rule.id === 'DS-ROW-2')?.pendingStates).toBeUndefined();
        expect(scopes('DS-ROW-3')).toEqual({ 'main-installed': 'hard', details: 'hard', 'main-updates': 'hard', browse: 'hard', sidebar: 'hard' });
        // UX-P5.4: the side bar's narrow compact rows keep their severity badge and hide their other label badges.
        expect(scopes('DS-ROW-6')).toEqual({ ...mainHard(), sidebar: 'hard' });
        // UX-P7.4d: the row fallback's tile and glyph, scope `fallback`, hard since its closing gate.
        expect(scopes('DS-ICON-3')).toEqual({ ...mainHard(), fallback: 'hard' });
        // UX-P1.4b: the states whose readiness holds a Verified mark; UX-P5.fix-19 the Consolidate pane's Authors.
        expect(scopes('DS-ICON-4')).toEqual({ details: 'hard' });
        expect(RULES.find(rule => rule.id === 'DS-ICON-4')?.states).toEqual(['main-installed-details', 'main-transitive-details', 'main-consolidate-details']);
        expect(scopes('DS-DENSITY-1')).toEqual({ ...mainHard(), sidebar: 'hard' });
        expect(scopes('DS-OVERFLOW-1')).toEqual({ 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', details: 'hard', sidebar: 'hard' });
        expect(scopes('DS-OVERFLOW-4')).toEqual({ sidebar: 'hard' });
        expect(scopes('DS-COPY-5')).toEqual({ ...mainHard(), sidebar: 'hard' });
        // UX-P3.7b: DS-OVERFLOW-4 reads the suite's count of the side bar's view-title actions.
        expect(lineOf('sidebar-sections', layout({ viewTitleActions: 4 }), 'DS-OVERFLOW-4@sidebar-sections')).toMatchObject({ pass: true, value: 'view-title actions 4 (target ≤ 4)' });
        expect(lineOf('sidebar-sections', layout({ viewTitleActions: 6 }), 'DS-OVERFLOW-4@sidebar-sections')).toMatchObject({ pass: false });
        expect(lineOf('sidebar-sections', layout(), 'DS-OVERFLOW-4@sidebar-sections')).toMatchObject({ pass: false, value: 'not measurable (the suite read no view title)' });
        // UX-P5.fix-23: the side bar placeholder at 170 and 200, hard since its closing commit.
        // UX-P5.fix-30: a main-list group header's label badges at the pane floor, hard since its closing.
        expect(scopes('DS-OVERFLOW-3')).toEqual({ toolbars: 'hard', tabs: 'hard', 'main-header': 'hard', details: 'hard', placeholder: 'hard', headers: 'hard' });
        expect(scopes('DS-OVERFLOW-5')).toEqual({ details: 'hard', split: 'hard' });
        // UX-P5.fix-19: the lists of one details section share a value column, hard since its closing commit (run 46178558286: spread 0).
        // UX-P5.fix-32: the lists of one Details tab panel (a lead and the facts) share one value column, hard since its closing.
        expect(scopes('DS-ALIGN-1')).toEqual({ details: 'hard', section: 'hard', pane: 'hard' });
        // UX-P3.12: the facts rows' pitch, on the details states that show facts.
        // UX-P5.fix-14: a source row's leading check box on its name's first line, hard since its push 2.
        // UX-P5.fix-29: a banner's glyph on its sentence's first line, hard since its push 2 on the cells that showed a banner in the
        // reading run; the facts clause keeps DS-ALIGN-1's exception as its own scope's, so the banner clause reads the details cells without facts.
        // UX-P5.fix-41 (design-advisor opening ruling of 2026-11-30, DO 5): `banner-list`, every state outside the banner list, hard since UX-P7.3.
        expect(scopes('DS-ALIGN-2')).toEqual({ details: ALIGN_2_STATUS, 'lead-mark': 'hard', 'banner-mark': 'hard', 'banner-list': 'hard' });
        expect(RULES.find(rule => rule.id === 'DS-ALIGN-2')?.scopeStates?.['banner-mark']).toEqual(BANNER_MARK_STATES);
        expect(BANNER_MARK_STATES).toHaveLength(24);
        expect(RULES.find(rule => rule.id === 'DS-ALIGN-2')?.exceptStates).toBeUndefined();
        expect(RULES.find(rule => rule.id === 'DS-ALIGN-2')?.scopeExceptStates).toEqual({ details: RULES.find(rule => rule.id === 'DS-ALIGN-1')?.exceptStates, 'banner-list': BANNER_MARK_STATES });
        // UX-P3.3a: the README tab shows no facts by design, the only state DS-ALIGN-1 has no subject in.
        // UX-P3.10 push C: the details cells with no facts block, by fact.
        expect(RULES.find(rule => rule.id === 'DS-ALIGN-1')?.exceptStates).toEqual(['main-details-readme', 'main-details-empty', 'main-details-loading', 'main-details-error', 'main-readme-loading', 'main-readme-error']);
        // UX-P4.fix-5: a dialog list's items, hard since the item's closing.
        expect(scopes('DS-COPY-2')).toEqual({ details: 'hard', 'dialog-list': 'hard' });
        // UX-P3.3a: the details pane's weights and headings, hard with the facts.
        expect(scopes('DS-TYPE-3')).toEqual(Object.fromEntries(['main-installed', 'main-updates', 'browse', 'details', 'dialogs', 'sources', 'sidebar'].map(group => [group, 'hard'])));
        expect((scopes('DS-TYPE-9') as Record<string, unknown>).details).toBe('hard');
        // UX-P0.18 (design-advisor ruling of 2026-10-24): hard where the unchanged tree read green in every capture of the
        // group; the red groups and the groups no state measures yet to the items that make them hold.
        const hard = (...groups: string[]) => Object.fromEntries(groups.map(group => [group, 'hard']));
        expect(scopes('DS-TYPE-1')).toEqual({ ...hard('main-installed', 'main-updates', 'browse', 'details', 'dialogs', 'sidebar'), sources: 'hard' });
        // UX-P3.10 push A (DO 4): the compact message leaf clause, hard since UX-P3.10 push E.
        // UX-P4.fix-3 (design-advisor opening ruling of 2026-11-17): the dialog text clause, hard since the Dialog's declaration.
        // UX-P5.fix-30: the comfortable message leaf's lines and block space, hard since its closing.
        expect(scopes('DS-TYPE-4')).toEqual({ ...hard('main-installed', 'main-updates', 'browse', 'details', 'dialogs'), sidebar: 'hard', sources: 'hard', 'message-leaf': 'hard', 'dialog-text': 'hard', 'message-leaf-main': 'hard' });
        expect(scopes('DS-TYPE-6')).toEqual(hard('main-installed', 'main-updates', 'details', 'sidebar', 'browse'));
        expect(scopes('DS-ROW-4')).toEqual(hard('main-installed', 'main-updates', 'browse', 'details', 'sidebar'));
        // UX-P3.10 push C: the details cells, hard since UX-P3.10 push E.
        // UX-P5.fix-9 (DO 1): a dialog check box's label and description, hard since UX-P5.fix-9 push 2.
        expect(scopes('DS-COPY-3')).toEqual({ 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', sidebar: 'hard', sources: 'hard', details: 'hard', 'check-labels': 'hard' });
        expect(RULES.find(rule => rule.id === 'DS-COPY-3')?.pendingStates).toBeUndefined();
        // The Browse list under the details pane is a details-group state; its description reads 13 since UX-P3.2 (run 42292613923).
        expect(RULES.find(rule => rule.id === 'DS-TYPE-6')?.pendingStates).toBeUndefined();
        // The states without a row by design (the Updates cells since UX-P3.1b): DS-TYPE-6 and DS-ROW-4 print nothing there, never a pass.
        const noRow = ['main-installed-filter-nomatch', 'main-installed-vulnerable-unavailable', 'main-installed-loading', 'main-details-readonly', 'main-installed-empty', 'main-installed-error', 'main-updates-loading', 'main-updates-error', 'main-updates-empty', 'main-updates-empty-uptodate', 'main-updates-unavailable', 'main-browse-loading', 'main-browse-empty', 'main-browse-error', 'main-quicksearch-open', 'main-quicksearch-versions', 'main-quicksearch-loading', 'main-quicksearch-error', 'main-quicksearch-grouped',
            // UX-P3.8 (design-advisor follow-up 2 of 2026-11-13): the sidebar cells with no row; UX-P3.10: the Updates pane filtered to none.
            'sidebar-browse-loading', 'sidebar-browse-empty', 'sidebar-browse-error', 'sidebar-installed-loading', 'sidebar-updates-nomatch', 'sidebar-updates-loading'];
        for (const id of ['DS-TYPE-6', 'DS-ROW-4']) {
            const definition = RULES.find(rule => rule.id === id)!;
            expect(definition.exceptStates, id).toEqual(noRow);
            expect(noRow.map(state => appliesTo(definition, state)), id).toEqual(noRow.map(() => false));
            expect(appliesTo(definition, 'main-installed-single'), id).toBe(true);
        }
        expect(scopes('SPEC')).toEqual({ header: 'hard', list: 'hard', details: 'hard', readme: 'hard' });
        // UX-P3.3b closing 1: main-details-readme's header and list are hard; its details scope waits with SPEC's own.
        expect(RULES.find(rule => rule.id === 'SPEC')?.pendingStates).toBeUndefined();
        // UX-P0.14 (design-advisor ruling of 2026-10-24): the six of the research's 27 a ready state renders.
        expect(scopes('DS-FOCUS-1')).toEqual({ controls: 'hard', tabs: 'hard', 'invalid-field': 'hard' });
        expect(scopes('DS-FOCUS-2')).toEqual({ rows: 'hard' });
        expect(scopes('DS-FOCUS-3')).toEqual({ rows: 'hard', tabs: 'hard', 'dialog-focus': 'hard' });
        expect(RULES.find(rule => rule.id === 'DS-FOCUS-3')?.states).toEqual(['main-installed-details', 'main-updates', 'main-consolidate-dialog', 'main-installed-bulk-dialog', 'main-installed-uninstall-dialog', 'main-updates-update-all-dialog', 'main-sources-remove-dialog', 'main-browse-multi-install-dialog', 'main-sources']);
        expect(scopes('DS-FOCUS-4')).toEqual({ rows: 'hard' });
        expect(RULES.find(rule => rule.id === 'DS-FOCUS-4')?.themes).toEqual(['dark-high-contrast', 'light-high-contrast']);
        expect(scopes('DS-STATE-7')).toEqual({ 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', details: 'hard' });
        // UX-P0.22 (V15): the token scrollbars in every group, hard since UX-P3.9 (Modern UI's 8 px is P1.1's look token).
        expect(scopes('DS-SCROLL-1')).toEqual(Object.fromEntries(['main-installed', 'main-updates', 'browse', 'details', 'dialogs', 'sources', 'sidebar'].map(group => [group, 'hard'])));
        expect(scopes('DS-DIVIDER-6')).toEqual({ sash: 'hard' });
        // Each rule's tolerance is one of D34's.
        expect(Object.fromEntries(RULES.map(rule => [rule.id, rule.tolerance]))).toEqual({
            'PF-6': 1, 'DS-GRID-1': 0.5, 'DS-GRID-2a': 0.5, 'DS-GRID-2b': 2, 'DS-INSET-1': 1, 'DS-INSET-2': 1, 'PF-3b': 1, 'DS-ROW-7': 1, 'PF-5': 1,
            ...Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`DS-HEIGHT-${i + 1}`, 1])),
            'PF-2': 1, 'PF-3a': 0, 'PF-4': 1, 'MS-8': 0.5, 'DS-OVERFLOW-6': 0, 'DS-INSET-3': 1, 'DS-OVERFLOW-7': 0, 'DS-OVERFLOW-8': 0, 'DS-OVERFLOW-2': 0, 'DS-ROW-5': 0,
            'DS-INSET-4': 1, 'DS-ROW-1': 1, 'DS-ROW-2': 1, 'DS-ROW-3': 0, 'DS-RADIUS-1': 0, 'DS-COLOR-6': 0, 'DS-ICON-2': 0, 'DS-COLOR-4': 0, 'DS-TYPE-5': 0.1, 'DS-COPY-5': 0, 'DS-COPY-2': 0, 'DS-TYPE-7': 0.1, 'DS-TYPE-9': 0, 'DS-DIVIDER-4': 0, 'DS-TYPE-8': 0.1, 'DS-HC-1': 0, 'DS-COLOR-7': 0, 'DS-COLOR-3': 0, 'DS-COLOR-2': 0, 'DS-DIVIDER-1': 0, 'DS-RADIUS-2': 0, 'DS-DIVIDER-2': 0, 'DS-DIVIDER-6': 0, 'DS-DIVIDER-5': 0, 'DS-DIVIDER-3': 0, 'DS-COLOR-5': 0, 'DS-ROW-6': 0, 'DS-ICON-3': 0, 'DS-DENSITY-1': 1, 'DS-OVERFLOW-4': 0, 'DS-OVERFLOW-1': 0, 'DS-OVERFLOW-3': 0,
            'DS-OVERFLOW-5': 0, 'DS-ALIGN-1': 0, 'DS-ALIGN-2': 0, 'DS-TYPE-1': 0, 'DS-TYPE-4': 0.5, 'DS-TYPE-6': 0.1, 'DS-ROW-4': 0, 'DS-COPY-3': 0, SPEC: 1,
            'DS-FOCUS-1': 0, 'DS-FOCUS-2': 0, 'DS-FOCUS-3': 0, 'DS-FOCUS-4': 0, 'DS-STATE-7': 0, 'DS-STATE-1': 0, 'DS-STATE-2': 0, 'DS-STATE-3': 1, 'DS-STATE-6': 1, 'DS-STATE-4': 0, 'DS-COLOR-1': 0, 'DS-SCROLL-1': 0, 'DS-SCROLL-2': 0, 'DS-TYPE-2': 0.1, 'DS-TYPE-3': 0, 'DS-ICON-4': 0, 'DS-LOOK-1': 0, 'DS-TYPE-10': 0,
        });
    });

    it('prints one format for hard and pending lines', () => {
        expect(formatLine({ name: 'PF-6@main-installed-single', value: 'spread 0', status: 'hard', pass: true })).toBe('[measure] PF-6@main-installed-single: spread 0 (hard)');
        expect(formatLine({ name: 'DS-INSET-2@main-installed-single/toolbars', value: '16/6 4/4', status: { pending: 'P2.5' }, pass: false }))
            .toBe('[measure] DS-INSET-2@main-installed-single/toolbars: 16/6 4/4 (pending P2.5)');
    });

    it('puts every named state into a state group', () => {
        const groups = Object.fromEntries(STATES.map(state => [state.name, stateGroup(state.name)]));
        expect(groups['main-installed-single']).toBe('main-installed');
        expect(groups['main-installed-zoom2-800px']).toBe('main-installed');
        expect(groups['main-transitive-expanded']).toBe('main-installed');
        expect(groups['main-updates']).toBe('main-updates');
        expect(groups['main-browse-results']).toBe('browse');
        expect(groups['main-quicksearch-open']).toBe('browse');
        expect(groups['main-installed-details']).toBe('details');
        expect(groups['main-details-readme']).toBe('details');
        expect(groups['main-installed-hover-current']).toBe('details');
        expect(groups['main-installed-bulk-dialog']).toBe('dialogs');
        expect(groups['sidebar-update-all-dialog']).toBe('dialogs');
        expect(groups['main-updates-update-all-dialog']).toBe('dialogs');
        // A dialog state is named `-dialog` (`stateGroup`, `scripts/check-rule-coverage.mjs`): every `DIALOG_STATES` entry is one (UX-P4.2a follow-up 2).
        expect(DIALOG_STATES.filter(state => stateGroup(state) !== 'dialogs')).toEqual([]);
        expect(groups['sidebar-sections']).toBe('sidebar');
        expect(groups['main-browse-details']).toBe('details');
        expect(stateGroup('main-sources-list')).toBe('sources');
    });

    it('never stays silent: every scope with a status prints not measurable on an empty layout, and so does a missing root', () => {
        for (const rule of RULES) {
            for (const scope of Object.keys(rule.scopes) as Scope[]) {
                // A state the rule applies to (at its first width, else at 1200, PF-3a's; in its first theme, DS-FOCUS-4's) whose
                // group or element groups hold the scope.
                const width = rule.widths?.[0] ?? 1200;
                const theme = rule.themes?.[0] ?? 'dark-modern';
                const state = CANDIDATES.find(candidate => appliesTo(rule, candidate, width, theme) && rule.scopeStates?.[scope]?.includes(candidate) !== false
                    // SPEC's scopes divide the artboard's ids, whatever the state's group (UX-P2.8a).
                    && (rule.helper === 8 || stateGroup(candidate) === scope || elementGroups(stateGroup(candidate), candidate).includes(scope as never))) as string;
                expect(state, `a state for ${rule.id}/${scope}`).toBeDefined();
                // A spec line keeps its scope in its name in every state group (UX-P2.fix-8).
                const name = rule.helper !== 8 && stateGroup(state) === scope ? `${rule.id}@${state}` : `${rule.id}@${state}/${scope}`;
                // A pixel rule prints after the shot, from what the suite read in the PNG; with nothing read it is not measurable (UX-P3.fix-4).
                const line = rule.pixels
                    ? pixelRuleLines(state, width, theme, 'ui', {}).find(candidate => candidate.name === name)
                    : measureLines(state, layout(), 'modern', {}, undefined, width, undefined, theme).find(candidate => candidate.name === name);
                expect(line, name).toMatchObject({ pass: false, value: expect.stringMatching(/^not measurable/) });
            }
        }
        const lines = measureLines('main-installed-single', layout({ root: false, mainLefts: at16, examined: 10 }), 'modern');
        expect(lines.length).toBeGreaterThan(0);
        expect(lines.every(line => !line.pass && line.value === 'not measurable (no root)')).toBe(true);
    });

    it('passes PF-6 when every left edge is within 1 px of the title\'s, as P9.fix-6 did, never passing an absent element', () => {
        const pf6 = (lefts: Record<string, number | undefined>) => measureLines('main-installed-single', layout({ mainLefts: lefts, mainRegionLeft: 0 }), 'modern').find(line => line.name === 'PF-6@main-installed-single');
        expect(pf6(at16)).toMatchObject({ pass: true, status: 'hard' });
        // A 2 px spread with every edge within 1 px of the title passed P9.fix-6, and passes here.
        expect(pf6({ ...at16, tab: 17, row: 15 })).toMatchObject({ pass: true, value: expect.stringMatching(/^spread 2 /) });
        expect(pf6({ ...at16, tab: 18 })).toMatchObject({ pass: false });
        expect(pf6({ ...at16, row: undefined })).toMatchObject({ pass: false, value: 'not measurable (row)' });
        // Only main-installed-single carries PF-6.
        expect(measureLines('main-installed-cpm', layout({ mainLefts: at16 }), 'modern').some(line => line.name.startsWith('PF-6'))).toBe(false);
    });

    it('reports content insets as start/end top/bottom and holds DS-INSET-2 to the values the rule sets (V2)', () => {
        const toolbar = (insets: { start: number; end: number; top: number; bottom: number }) => measureLines('main-installed-single', layout({ toolbars: [{ id: 'installed-toolbar', insets }] }), 'modern')
            .find(line => line.name === 'DS-INSET-2@main-installed-single/toolbars');
        expect(toolbar({ start: 16, end: 6, top: 4, bottom: 4 })).toMatchObject({ value: '16/6 4/4', pass: false, status: 'hard' });
        expect(toolbar({ start: 16, end: 16, top: 4, bottom: 4 })).toMatchObject({ value: '16/16 4/4', pass: true, status: 'hard' });
        expect(toolbar({ start: 16, end: 16, top: 4, bottom: 4 })).toMatchObject({ pass: true });
        // Symmetric is not enough: the toolbar's start and end are the main panel's 16.
        expect(toolbar({ start: 6, end: 6, top: 4, bottom: 4 })).toMatchObject({ pass: false });
        const sidebar = (look: 'modern' | 'classic') => measureLines('sidebar-sections', layout({ sidebarHeader: { start: 8, end: 8, top: 4, bottom: 4 } }), look)
            .find(line => line.name === 'DS-INSET-2@sidebar-sections');
        expect(sidebar('modern')).toMatchObject({ pass: true, status: 'hard' });
        expect(sidebar('classic')).toMatchObject({ pass: false });
        // UX-P3.7a: a pane box is judged top/bottom only, its end read at its trailing element (start DS-INSET-1, end DS-INSET-3 b).
        const pane = (top: number, bottom: number) => measureLines('sidebar-sections', layout({ sidebarHeader: { start: 8, end: 8, top: 4, bottom: 4 }, sections: [{ id: 'installed', variant: 'pane', insets: { start: 4, end: 20, top, bottom }, trailingEnd: 6, above: undefined, below: undefined }] }), 'modern')
            .find(line => line.name === 'DS-INSET-2@sidebar-sections');
        expect(pane(5.5, 5.5)).toMatchObject({ pass: true, value: 'sidebar-header 8/8 4/4; installed 4/6 5.5/5.5 (start DS-INSET-1, end DS-INSET-3 b)' });
        expect(pane(4, 8)).toMatchObject({ pass: false });
        // UX-P3.7c (design-advisor follow-up 2): a sidebar tree's group row is judged on top and bottom only, as a pane header.
        const treeRow = (top: number, bottom: number) => measureLines('sidebar-sections', layout({ sidebarHeader: { start: 8, end: 8, top: 4, bottom: 4 }, sections: [{ id: 'folder-app', variant: 'level', inList: true, insets: { start: 4, end: 244, top, bottom }, trailingEnd: undefined, paddingEnd: 6, above: undefined, below: undefined }] }), 'modern')
            .find(line => line.name === 'DS-INSET-2@sidebar-sections');
        expect(treeRow(3, 3)).toMatchObject({ pass: true });
        expect(treeRow(3, 5)).toMatchObject({ pass: false });
        // DS-INSET-3 (a): a tree's group row ends its count 6 inside the band.
        const groupEnd = (end: number) => lineOf('sidebar-sections', layout({ sections: [{ id: 'project-app', variant: 'level', inList: true, insets: undefined, trailingEnd: end, above: undefined, below: undefined }] }), 'DS-INSET-3@sidebar-sections');
        expect(groupEnd(6)).toMatchObject({ pass: true, value: 'group rows 6 (target 6)' });
        expect(groupEnd(10)).toMatchObject({ pass: false });
        // UX-P3.7a: the sidebar header is 4 above and below in both looks; 8 there is red.
        expect(measureLines('sidebar-sections', layout({ sidebarHeader: { start: 8, end: 8, top: 8, bottom: 8 } }), 'modern').find(line => line.name === 'DS-INSET-2@sidebar-sections')).toMatchObject({ pass: false });
    });

    it('checks block gaps against {4, 8}, spacing against the ramp and header proximity', () => {
        const lines = measureLines('main-installed-single', layout({
            examined: 40, blockGaps: [4, 8, 7], offRamp: ['.nuiget-tab-bar padding-left 7px'], offRampCount: 1,
            sections: [{ id: 'direct', variant: 'group', insets: undefined, above: 4, below: 12 }],
        }), 'modern');
        expect(lines.find(line => line.name === 'DS-GRID-2a@main-installed-single')).toMatchObject({ value: 'gaps 4, 7, 8 (1 off {4, 8})', pass: false });
        expect(lines.find(line => line.name === 'DS-GRID-1@main-installed-single')).toMatchObject({ value: '1 off-ramp (.nuiget-tab-bar padding-left 7px)', pass: false });
        expect(lines.find(line => line.name === 'DS-GRID-2b@main-installed-single')).toMatchObject({ value: 'direct 4/12', pass: false });
        const close = measureLines('main-installed-single', layout({ sections: [{ id: 'direct', variant: 'group', insets: undefined, above: 4, below: 6 }] }), 'modern');
        expect(close.find(line => line.name === 'DS-GRID-2b@main-installed-single')).toMatchObject({ pass: true });
    });

    it('reads WebDriver\'s null as absent: not measurable, never "null" and never a throw', () => {
        // executeScript returns the collector's undefined as null.
        const fromDriver = JSON.parse(JSON.stringify({
            ...layout({
                mainLefts: { ...at16, row: undefined }, mainRegionLeft: 0, toolbars: [{ id: 'installed-toolbar', insets: undefined }], sections: [{ id: 'transitive', variant: 'group', insets: undefined, above: 20, below: undefined }],
                centring: [{ name: 'Serilog', row: 10, check: undefined, icon: 10 }, { name: 'Moq', row: 90, check: 90, icon: 90 }], detailsButtons: { uninstall: undefined, update: { left: 1, height: 24 } },
            }),
        }, (_key, value: unknown) => (value === undefined ? null : value))) as Layout;
        expect(fromDriver.mainLefts.row).toBeNull();
        const lines = measureLines('main-installed-single', fromDriver, 'modern');
        expect(lines.find(line => line.name === 'PF-6@main-installed-single')).toMatchObject({ pass: false, value: 'not measurable (row)' });
        expect(lines.find(line => line.name === 'DS-GRID-2b@main-installed-single')).toMatchObject({ pass: false, value: 'not measurable' });
        expect(lines.find(line => line.name === 'DS-INSET-2@main-installed-single/toolbars')).toMatchObject({ value: 'not measurable' });
        expect(lines.find(line => line.name === 'PF-3b@main-installed-single')).toMatchObject({ pass: false, value: 'not measurable (no check box in Serilog)' });
        expect(lines.some(line => line.value.includes('null'))).toBe(false);
        expect(lineOf('main-installed-details', fromDriver, 'PF-5@main-installed-details')).toMatchObject({ pass: false, value: 'not measurable (uninstall-button)' });
    });

    it('measures the sidebar\'s insets against its look', () => {
        const sidebar = { rootLeft: 0, titles: [28], names: [28], search: 8 };
        const modern = measureLines('sidebar-sections', layout({ sidebar }), 'modern').find(line => line.name === 'DS-INSET-1@sidebar-sections');
        const classic = measureLines('sidebar-sections', layout({ sidebar }), 'classic').find(line => line.name === 'DS-INSET-1@sidebar-sections');
        expect(modern).toMatchObject({ pass: true, status: 'hard' });
        expect(classic).toMatchObject({ pass: false });
    });

    it('reads the search row alone in a sidebar Browse cell without titles or names (UX-P3.8)', () => {
        const alone = measureLines('sidebar-browse-empty', layout({ sidebar: { rootLeft: 0, titles: [], names: [], search: 8 } }), 'modern').find(line => line.name === 'DS-INSET-1@sidebar-browse-empty');
        expect(alone).toMatchObject({ pass: true, value: 'content none; search 8' });
        const none = measureLines('sidebar-browse-empty', layout({ sidebar: { rootLeft: 0, titles: [], names: [], search: undefined } }), 'modern').find(line => line.name === 'DS-INSET-1@sidebar-browse-empty');
        expect(none).toMatchObject({ pass: false, value: 'not measurable' });
        const sections = measureLines('sidebar-sections', layout({ sidebar: { rootLeft: 0, titles: [], names: [], search: 8 } }), 'modern').find(line => line.name === 'DS-INSET-1@sidebar-sections');
        expect(sections).toMatchObject({ pass: false, value: 'not measurable' });
    });

    it('PF-3b measures the check box alone where DS-ROW-6 hides the icon (UX-P2.2)', () => {
        const rows = layout({ centring: [{ name: 'Serilog', row: 100, check: 100, icon: undefined }, { name: 'Moq', row: 180, check: 180, icon: undefined }] });
        expect(lineOf('main-installed-single', rows, 'PF-3b@main-installed-single')).toMatchObject({ pass: true, status: 'hard' });
        expect(lineOf('main-installed-single', rows, 'PF-3b@main-installed-single')?.value).toContain('icon hidden');
    });

    it('holds PF-3b to P9.fix-3\'s centring of the check box and the icon within 1 px (helper 4)', () => {
        const rows = (offset: number, icon: number | null = 0) => layout({ centring: [{ name: 'Serilog', row: 100, check: 100.5, icon: icon === null ? undefined : 100 + icon }, { name: 'Moq', row: 180, check: 180 + offset, icon: 180 }] });
        expect(lineOf('main-installed-single', rows(0.5), 'PF-3b@main-installed-single')).toMatchObject({ pass: true, status: 'hard', value: 'check box 0.5 ×2; icon 0 ×2 (centre offsets, 2 rows; first Serilog: row 100, check 100.5, icon 100)' });
        expect(lineOf('main-updates', rows(1.5), 'PF-3b@main-updates')).toMatchObject({ pass: false, status: 'hard' });
        // A red line locates its defect too: the first row's absolute centres (UX-P0.17).
        expect(lineOf('main-updates', rows(1.5), 'PF-3b@main-updates')?.value).toContain('first Serilog: row 100, check 100.5, icon 100');
        // As P9.fix-3: two rows at least, each with its check box.
        expect(lineOf('main-installed-single', layout(), 'PF-3b@main-installed-single')).toMatchObject({ pass: false, value: 'not measurable (fewer than 2 rows)' });
        expect(lineOf('main-installed-single', layout({ centring: [{ name: 'Moq', row: 10, check: 10, icon: 10 }] }), 'PF-3b@main-installed-single')).toMatchObject({ pass: false, value: 'not measurable (fewer than 2 rows)' });
        expect(lineOf('main-installed-single', layout({ centring: [{ name: 'Serilog', row: 100, check: undefined, icon: 100 }, { name: 'Moq', row: 180, check: 180, icon: 180 }] }), 'PF-3b@main-installed-single')).toMatchObject({ pass: false, value: 'not measurable (no check box in Serilog)' });
        // Only the two states P9.fix-3's tests cover.
        expect(lineOf('main-installed-cpm', rows(0), 'PF-3b@main-installed-cpm')).toBeUndefined();
    });

    it('holds PF-5 to one left edge and one height for Uninstall and Update', () => {
        const buttons = (uninstall: { left: number; height: number } | undefined, update: { left: number; height: number }) => layout({ detailsButtons: { uninstall, update } });
        expect(lineOf('main-installed-details', buttons({ left: 619.5, height: 24 }, { left: 619.5, height: 24 }), 'PF-5@main-installed-details')).toMatchObject({ pass: true, status: 'hard', value: 'left 619.5/619.5, height 24/24' });
        expect(lineOf('main-installed-details', buttons({ left: 610, height: 24 }, { left: 619.5, height: 24 }), 'PF-5@main-installed-details')).toMatchObject({ pass: false });
        expect(lineOf('main-installed-details', buttons({ left: 619.5, height: 22 }, { left: 619.5, height: 24 }), 'PF-5@main-installed-details')).toMatchObject({ pass: false });
        expect(lineOf('main-installed-details', buttons(undefined, { left: 619.5, height: 24 }), 'PF-5@main-installed-details')).toMatchObject({ pass: false, value: 'not measurable (uninstall-button)' });
    });

    it('checks heights against the Design System and, for a parity rule, against the workbench of the same run (helper 3)', () => {
        const rows = layout({}, { comfortableRows: [78, 78, 78], comfortablePitches: [79, 79] });
        expect(lineOf('main-installed-single', rows, 'DS-HEIGHT-3@main-installed-single')).toMatchObject({ pass: false, status: 'hard', value: 'rows 78 ×3 (target 72); pitch 79 ×2 (target 72)' });
        expect(lineOf('main-installed-single', layout({}, { comfortableRows: [72, 72], comfortablePitches: [72] }), 'DS-HEIGHT-3@main-installed-single')).toMatchObject({ pass: true });
        // DS-HEIGHT-6: the height, the workbench's button and the computed styles.
        const button = { height: 26, fontSize: '12px', lineHeight: '16px', padding: '4px 8px 4px 8px', radius: '4px', disabled: false, opacity: '1', hovered: false, secondary: false, background: 'rgba(0, 0, 0, 0)' };
        const buttons = layout({}, { buttons: [button, { ...button, height: 24, fontSize: '13px' }] });
        expect(lineOf('main-installed-details', buttons, 'DS-HEIGHT-6@main-installed-details', 'modern', { settingsButton: 26 }))
            .toMatchObject({ pass: false, value: '24, 26 (target 26, workbench 26); fontSize 13px (target 12px)' });
        expect(lineOf('main-installed-details', layout({}, { buttons: [button] }), 'DS-HEIGHT-6@main-installed-details', 'modern', { settingsButton: 26 })).toMatchObject({ pass: true });
        // Without the workbench's value a parity rule cannot pass.
        expect(lineOf('main-installed-details', layout({}, { buttons: [button] }), 'DS-HEIGHT-6@main-installed-details')).toMatchObject({ pass: false, value: '26 (target 26, workbench absent)' });
        // UX-P2.fix-2: the parity reads the exemplar; a lane's own workbench (the 1.90.0 floor's 24) is printed, never judged.
        const laneLine = (lane: Record<string, number>, exemplar: Record<string, number> = { settingsButton: 26 }) =>
            measureLines('main-installed-details', layout({}, { buttons: [button] }), 'classic', exemplar, undefined, undefined, undefined, undefined, lane).find(line => line.name === 'DS-HEIGHT-6@main-installed-details');
        expect(laneLine({ settingsButton: 24 })).toMatchObject({ pass: true, value: '26 (target 26, workbench 26, lane 24)' });
        expect(laneLine({ settingsButton: 26 })).toMatchObject({ pass: true, value: '26 (target 26, workbench 26)' });
        expect(laneLine({ settingsButton: 26 }, { settingsButton: 24 })).toMatchObject({ pass: false, value: '26 (target 26, workbench 24, lane 26)' });
        // DS-HEIGHT-7 per kind of control.
        const inputs = layout({}, { inputs: [{ kind: 'search', id: 'search-input', height: 24, radius: '4px' }, { kind: 'select', id: 'project-selector', height: 26, radius: '4px' }, { kind: 'select', id: 'source-selector', height: 26, radius: '4px' }] });
        // A text field other than a search box is 25 px, the Settings editor's (UX-P2.4).
        const field = (height: number) => layout({}, { inputs: [{ kind: 'field', id: 'url', height, radius: '4px' }] });
        expect(lineOf('main-installed-single', field(25), 'DS-HEIGHT-7@main-installed-single', 'modern', { settingsInput: 25 })).toMatchObject({ pass: true });
        expect(lineOf('main-installed-single', field(27), 'DS-HEIGHT-7@main-installed-single', 'modern', { settingsInput: 25 })).toMatchObject({ pass: false });
        expect(lineOf('main-installed-single', inputs, 'DS-HEIGHT-7@main-installed-single', 'modern', { extensionsSearch: 26, settingsSelect: 26 }))
            .toMatchObject({ pass: false, value: 'search 24 (target 26, workbench 26); select 26 ×2 (target 26, workbench 26)' });
        // DS-HEIGHT-1 by look, on the sidebar's pane headers.
        const headers = layout({}, { headers: [{ id: 'installed', variant: 'pane', height: 22 }, { id: 'net8.0', variant: 'level', height: 18 }] });
        expect(lineOf('sidebar-sections', headers, 'DS-HEIGHT-1@sidebar-sections', 'classic')).toMatchObject({ pass: true, value: '22 (target 22)' });
        expect(lineOf('sidebar-sections', headers, 'DS-HEIGHT-1@sidebar-sections', 'modern')).toMatchObject({ pass: false, value: '22 (target 28)' });
        expect(lineOf('main-installed-single', headers, 'DS-HEIGHT-1@main-installed-single')).toBeUndefined();
        // DS-HEIGHT-2: compact rows.
        expect(lineOf('sidebar-sections', layout({}, { compactRows: [22, 22] }), 'DS-HEIGHT-2@sidebar-sections')).toMatchObject({ pass: true, value: '22 ×2 (target 22)' });
        expect(lineOf('sidebar-sections', layout({}, { compactRows: [22, 26] }), 'DS-HEIGHT-2@sidebar-sections')).toMatchObject({ pass: false });
        // DS-HEIGHT-4 and -5 take their parity from the extension editor's navbar.
        expect(lineOf('main-installed-details', layout({}, { tabStrip: 36, detailsTabs: 30 }), 'DS-HEIGHT-4@main-installed-details', 'modern', { extensionNavbar: 36 })).toMatchObject({ pass: true, value: '36 (target 36, workbench 36)' });
        expect(lineOf('main-installed-details', layout({}, { tabStrip: 36, detailsTabs: 30 }), 'DS-HEIGHT-5@main-installed-details', 'modern', { extensionNavbar: 36 })).toMatchObject({ pass: false, value: '30 (target 36, workbench 36)' });
        expect(lineOf('main-installed-details', layout({}, { tabStrip: 36 }), 'DS-HEIGHT-4@main-installed-details', 'modern', { extensionNavbar: 33 })).toMatchObject({ pass: false, value: '36 (target 36, workbench 33)' });
    });

    it('checks icon buttons, check boxes, badges and the progress bar', () => {
        const icons = layout({}, { iconButtons: [iconButton({ width: 24, height: 24 }), iconButton({ inHeader: true, width: 20, height: 20 })] });
        expect(lineOf('sidebar-sections', icons, 'DS-HEIGHT-8@sidebar-sections')).toMatchObject({ pass: false, value: 'painted 24×24 (target 22×22); section header 20×20 (target 20×20); hit 24 ×2 (at least 24)' });
        // The target is a minimum: 23 px fails, whatever the painted box.
        const target = (hit: number) => layout({}, { iconButtons: [iconButton({ hit: { width: hit, height: hit } })] });
        expect(lineOf('sidebar-sections', target(24), 'DS-HEIGHT-8@sidebar-sections')).toMatchObject({ pass: true });
        expect(lineOf('sidebar-sections', target(23), 'DS-HEIGHT-8@sidebar-sections')).toMatchObject({ pass: false });
        // UX-P2.6a: a section toggle's hit, the measurement behind its axe acceptance; measurable through toggles alone.
        const toggle = (hit: number) => ({ label: 'section-header-installed', height: 22, hit: { width: 200, height: hit } });
        expect(lineOf('sidebar-sections', { ...target(24), heights: { ...target(24).heights, toggles: [toggle(24)] } }, 'DS-HEIGHT-8@sidebar-sections')).toMatchObject({ pass: true, value: expect.stringContaining('section toggles hit 24 (at least 24)') });
        expect(lineOf('sidebar-sections', { ...target(24), heights: { ...target(24).heights, toggles: [toggle(22)] } }, 'DS-HEIGHT-8@sidebar-sections')).toMatchObject({ pass: false });
        expect(lineOf('sidebar-sections', layout({}, { toggles: [toggle(24)] }), 'DS-HEIGHT-8@sidebar-sections')).toMatchObject({ pass: true, value: 'section toggles hit 24 (at least 24)' });
        const boxes = layout({}, {
            checkBoxes: [{ width: 18, height: 18, radius: '3px', selected: { fill: 'rgb(0, 120, 212)', border: 'rgba(0, 120, 212, 0.5)' } }, { width: 13, height: 13, radius: '2px', selected: undefined }],
            checkSelect: { fill: '#0078d4', border: '#0078d480' },
        });
        expect(lineOf('main-installed-single', boxes, 'DS-HEIGHT-9@main-installed-single')).toMatchObject({ pass: false, value: '13×13, 18×18 (target 18×18); radius 2px (target 3px); selected in checkbox.selectBackground/selectBorder (#0078d4/#0078d480)' });
        const selected = (fill: string) => layout({}, { checkBoxes: [{ width: 18, height: 18, radius: '3px', selected: { fill, border: 'rgba(0, 120, 212, 0.5)' } }], checkSelect: { fill: '#0078d4', border: '#0078d480' } });
        expect(lineOf('main-installed-single', selected('rgb(0, 120, 212)'), 'DS-HEIGHT-9@main-installed-single')).toMatchObject({ pass: true });
        expect(lineOf('main-installed-single', selected('rgb(49, 49, 49)'), 'DS-HEIGHT-9@main-installed-single')).toMatchObject({ pass: false, value: expect.stringContaining('selected not in checkbox.selectBackground/selectBorder') });
        // A current off mark keeps its disabledForeground line and still counts for size and radius (UX-P2.3).
        const offMark = layout({}, { checkBoxes: [{ width: 18, height: 18, radius: '3px', selected: undefined, off: true }], checkSelect: { fill: '#0078d4', border: '#0078d480' } });
        expect(lineOf('main-installed-single', offMark, 'DS-HEIGHT-9@main-installed-single')).toMatchObject({ pass: true, value: expect.stringContaining('off 1 (line in disabledForeground, not read for checkbox.select*)') });
        const badges = layout({}, { badges: [{ count: true, width: 19, height: 19, fontSize: '10px', padding: '4px 6px 4px 6px', radius: '9999px' }, { count: false, width: 30, height: 18, fontSize: '11px', padding: '0px 4px 0px 4px', radius: '2px' }] });
        expect(lineOf('main-installed-single', badges, 'DS-HEIGHT-10@main-installed-single')).toMatchObject({ pass: false, value: expect.stringContaining('label fontSize 11px (target 10px)') });
        const modernBadges = layout({}, { badges: [{ count: true, width: 19, height: 19, fontSize: '10px', padding: '4px 6px 4px 6px', radius: '9999px' }, { count: false, width: 40, height: 18, fontSize: '10px', padding: '4px 6px 4px 6px', radius: '9999px' }] });
        expect(lineOf('main-installed-single', modernBadges, 'DS-HEIGHT-10@main-installed-single')).toMatchObject({ pass: true, value: 'count 19×19 (at least 19×19); label 1' });
        expect(lineOf('main-installed-single', badges, 'DS-HEIGHT-10@main-installed-single', 'classic')?.value).toContain('count fontSize 10px (target 11px)');
        // UX-P5.1b: a severity glyph is a square of the badge font and leaves the pill as tall as a glyph-less label badge.
        const label = { count: false, fontSize: '10px', padding: '4px 6px 4px 6px', radius: '9999px', borderWidth: 1 };
        const glyphed = (glyph: { width: number; height: number }, height = 20) => layout({}, { badges: [{ ...label, width: 40, height: 20 }, { ...label, width: 52, height, glyph }] });
        expect(lineOf('main-installed-single', glyphed({ width: 10, height: 10 }), 'DS-HEIGHT-10@main-installed-single')).toMatchObject({ pass: true, value: 'label 2; glyph 10×10 (target 10×10), height 20 (target 20)' });
        expect(lineOf('main-installed-single', glyphed({ width: 16, height: 16 }, 26), 'DS-HEIGHT-10@main-installed-single')).toMatchObject({ pass: false, value: 'label 2; glyph 16×16 (target 10×10), height 26 (target 20)' });
        // Without a glyph-less label badge the reference is the font plus the block padding and the border: 10 + 8 + 2.
        expect(lineOf('main-installed-single', layout({}, { badges: [{ ...label, width: 52, height: 20, glyph: { width: 10, height: 10 } }] }), 'DS-HEIGHT-10@main-installed-single')).toMatchObject({ pass: true, value: 'label 1; glyph 10×10 (target 10×10), height 20 (target 20)' });
        // The progress bar only in a loading state.
        expect(lineOf('main-installed-loading', layout({}, { progress: [2] }), 'DS-HEIGHT-11@main-installed-loading')).toMatchObject({ pass: true, status: 'hard' });
        expect(lineOf('main-installed-single', layout({}, { progress: [2] }), 'DS-HEIGHT-11@main-installed-single')).toBeUndefined();
    });

    it('holds PF-2 to P9.fix-2\'s one scroller and at most two block gaps under the last direct row', () => {
        const gap = (headerTop: number, sameScroller = true) => layout({ transitiveGap: { lastRowBottom: 308, headerTop, sameScroller } });
        expect(lineOf('main-transitive-expanded', gap(308), 'PF-2@main-transitive-expanded')).toMatchObject({ pass: true, status: 'hard', value: 'gap 0 (at most 16; last direct row 308, transitive header 308, one scroller)' });
        expect(lineOf('main-transitive-expanded', gap(324), 'PF-2@main-transitive-expanded')).toMatchObject({ pass: true });
        expect(lineOf('main-transitive-expanded', gap(325), 'PF-2@main-transitive-expanded')).toMatchObject({ pass: false });
        expect(lineOf('main-transitive-expanded', gap(306), 'PF-2@main-transitive-expanded')).toMatchObject({ pass: false });
        expect(lineOf('main-transitive-expanded', gap(308, false), 'PF-2@main-transitive-expanded')).toMatchObject({ pass: false });
        expect(lineOf('main-transitive-expanded', layout(), 'PF-2@main-transitive-expanded')).toMatchObject({ pass: false, value: 'not measurable (no direct row or transitive header)' });
    });

    it('holds PF-3a to authors that are not cut, at the 1200 px panel only', () => {
        const row = (name: string, authors: { width: number; need: number; room: number } | undefined, list = 'installed-list') => ({ list, compact: false, name, nameCut: false, nameEllipsis: true, authors, versionShown: true, versionCut: false, badgesShown: 0, badgesClipped: 0, actionsEnd: undefined });
        const fits = { width: 120, need: 120, room: 140 };
        const defect = { width: 100, need: 150, room: 140 };
        const rows = (cut: boolean, width = 1200, dapper = cut ? defect : fits) => layout({ width, rows: [row('Serilog', fits), row('Dapper', dapper), row('Moq', undefined), row('Polly', defect, 'updates-list')] });
        expect(lineOf('main-installed-single', rows(false), 'PF-3a@main-installed-single')).toMatchObject({ pass: true, status: 'hard', value: '2 authors, none cut' });
        expect(lineOf('main-installed-single', rows(true), 'PF-3a@main-installed-single')).toMatchObject({ pass: false, value: 'cut: Dapper (100 of 140) (of 2)' });
        // A span that fills the room its line leaves and still overflows is the Extensions ellipsis, not the defect (UX-P2.8a).
        expect(lineOf('main-installed-single', rows(true, 1200, { width: 140, need: 231, room: 140 }), 'PF-3a@main-installed-single'))
            .toMatchObject({ pass: true, value: '2 authors, none cut; 1 wider than its line, ellipsized (Dapper 231 > 140)' });
        // scrollWidth is an integer and the rect is not: 136 against 135.8 is not a clip.
        expect(lineOf('main-installed-single', rows(true, 1200, { width: 135.8, need: 136, room: 247.3 }), 'PF-3a@main-installed-single')).toMatchObject({ pass: true, value: '2 authors, none cut' });
        expect(lineOf('main-installed-single', rows(true, 1200, { width: 140, need: 231, room: 140.4 }), 'PF-3a@main-installed-single')).toMatchObject({ pass: true });
        expect(lineOf('main-installed-single', rows(true, 932), 'PF-3a@main-installed-single')).toBeUndefined();
        // The capture's own width decides, not the webview's.
        expect(measureLines('main-installed-single', rows(true, 1185), 'modern', {}, undefined, 1200).find(line => line.name === 'PF-3a@main-installed-single')).toMatchObject({ pass: false });
        expect(measureLines('main-installed-single', rows(true, 1200), 'modern', {}, undefined, 932).some(line => line.name.startsWith('PF-3a'))).toBe(false);
        expect(lineOf('main-installed-single', layout(), 'PF-3a@main-installed-single')).toMatchObject({ pass: false, value: 'not measurable (no authors)' });
    });

    it('holds PF-4 to the pane\'s inset line at MS-1\'s 1 px (UX-P2.5)', () => {
        // The list's edge is its scroll port's; the listbox's own edge is printed beside it (design-advisor ruling of 2026-10-24).
        const edges = (button: number) => layout({ primaryEdges: [{ list: 'installed-list', button, listRight: 420, listboxRight: 420 }] });
        expect(lineOf('main-installed-single', edges(404), 'PF-4@main-installed-single')).toMatchObject({ pass: true, status: 'hard', value: 'installed-list: button 404, inset line 404 (scroll port 420 − 16; listbox 420)' });
        expect(lineOf('main-updates', edges(414), 'PF-4@main-updates')).toMatchObject({ pass: false });
        expect(lineOf('main-updates', layout(), 'PF-4@main-updates')).toMatchObject({ pass: false, value: 'not measurable (no primary toolbar button)' });
    });

    it('holds MS-8 to chrome that does not move from the first state of its surface, theme, width and look', () => {
        const header = { left: 0, top: 0, width: 1200, height: 56 };
        const tabs = { left: 0, top: 90, width: 1200, height: 25 };
        const reference = { state: 'main-installed-single', chrome: { 'main-header': header, 'tab-bar': tabs, search: undefined }, firstRow: 160 };
        const now = (chrome: Record<string, typeof header | undefined>, firstRow?: number) => layout({ chrome, firstRow });
        expect(measureLines('main-installed-single', now({ 'main-header': header }), 'modern').find(line => line.name === 'MS-8@main-installed-single/chrome'))
            .toMatchObject({ pass: true, status: 'hard', value: 'reference (main-header 0,0 1200×56)' });
        expect(measureLines('main-installed-details', now({ 'main-header': { ...header, height: 56.4 }, 'tab-bar': tabs }), 'modern', {}, reference).find(line => line.name === 'MS-8@main-installed-details/chrome'))
            .toMatchObject({ pass: true, value: 'still (as main-installed-single)' });
        expect(measureLines('main-installed-details', now({ 'main-header': { ...header, height: 60 }, 'tab-bar': tabs }), 'modern', {}, reference).find(line => line.name === 'MS-8@main-installed-details/chrome'))
            .toMatchObject({ pass: false, value: 'moved against main-installed-single: main-header 0,0 1200×56 → 0,0 1200×60' });
        // Chrome that disappears fails, but the tab strip while the Browse view is shown (keyed on the DOM, not on names).
        expect(measureLines('main-installed-details', now({ 'main-header': header }), 'modern', {}, reference).find(line => line.name === 'MS-8@main-installed-details/chrome'))
            .toMatchObject({ pass: false, value: 'still (as main-installed-single); not shown: tab-bar' });
        const browsing = layout({ chrome: { 'main-header': header }, browsing: true });
        for (const state of ['main-browse-results', 'main-browse-details', 'main-quicksearch-open']) {
            expect(measureLines(state, browsing, 'modern', {}, reference).find(line => line.name === `MS-8@${state}/chrome`))
                .toMatchObject({ pass: true, value: 'still (as main-installed-single); not shown: tab-bar (browsing)' });
        }
        expect(measureLines('main-browse-results', now({ 'main-header': header }), 'modern', {}, reference).find(line => line.name === 'MS-8@main-browse-results/chrome'))
            .toMatchObject({ pass: false });
        // The reference state passes its own first row.
        expect(measureLines('main-installed-single', now({ 'main-header': header }, 160), 'modern').find(line => line.name === 'MS-8@main-installed-single/first-row'))
            .toMatchObject({ pass: true, value: 'reference 160' });
        // The Installed↔Updates first-row y is hard since UX-P3.1a (owner moved from P3.1b, design-advisor ruling of 2026-11-06), and is compared in those two states only.
        expect(measureLines('main-updates', now({ 'main-header': header }, 172), 'modern', {}, reference).find(line => line.name === 'MS-8@main-updates/first-row'))
            .toMatchObject({ pass: false, status: 'hard', value: '172 (main-installed-single 160)' });
        expect(measureLines('main-installed-details', now({ 'main-header': header }, 172), 'modern', {}, reference).some(line => line.name.endsWith('/first-row'))).toBe(false);
        // WebDriver's nulls in the reference read as absent.
        const fromDriver = JSON.parse(JSON.stringify(reference, (_key, value: unknown) => (value === undefined ? null : value)));
        expect(measureLines('main-installed-details', now({ 'main-header': header, search: header, 'tab-bar': tabs }), 'modern', {}, fromDriver).find(line => line.name === 'MS-8@main-installed-details/chrome'))
            .toMatchObject({ pass: true });
    });


    it('lets a chrome rect\'s width follow the host frame\'s own change of width, and only that (UX-P4.fix-24)', () => {
        const header = { left: 0, top: 0, width: 800, height: 103.2 };
        const reference = { state: 'main-installed-single', chrome: { 'main-header': header }, firstRow: undefined, documentWidth: 800 };
        const line = (rect: typeof header, documentWidth: number) => measureLines('main-installed-zoom2-800px', layout({ chrome: { 'main-header': rect }, documentWidth }), 'modern', {}, reference).find(entry => entry.name === 'MS-8@main-installed-zoom2-800px/chrome');
        // The zoomed frame snaps to device pixels: the document and the header narrow together (dispatch 44822955956).
        expect(line({ ...header, width: 799.3, height: 102.9 }, 799.3)).toMatchObject({ pass: true, value: 'still (as main-installed-single)' });
        // Equal documents behave as before: a rect narrower by 0.7 is red.
        expect(line({ ...header, width: 799.3 }, 800)).toMatchObject({ pass: false, value: 'moved against main-installed-single: main-header 0,0 800×103.2 → 0,0 799.3×103.2' });
        // A frame change explains the width only, never a move or a height.
        expect(line({ ...header, left: 0.7, width: 799.3 }, 799.3)).toMatchObject({ pass: false });
    });

    it('reads a 1 px line as the device snaps it: one device pixel at a fractional ratio (UX-P4.fix-24)', () => {
        expect(snappedLine(1, 1)).toBe(1);
        expect(snappedLine(1, 2)).toBe(1);
        expect(isSnappedLine(1, 1, 1)).toBe(true);
        expect(isSnappedLine(1, 1, 2)).toBe(true);
        expect(isSnappedLine(0.694444, 1, 1.440000057220459)).toBe(true);
        // A planted two-device-pixel line, and an unsnapped 1, are off at 1.44.
        expect(isSnappedLine(1.388889, 1, 1.440000057220459)).toBe(false);
        expect(isSnappedLine(1, 1, 1.440000057220459)).toBe(false);
    });
    it('holds MS-8\'s chrome and DS-OVERFLOW-6 hard in V72\'s four states too, and asserts the document never scrolls (UX-P2.1a)', () => {
        const scrolling = layout({ chrome: { 'main-header': { left: 0, top: 0, width: 1185, height: 36 } }, documentOverflow: { clientWidth: 1185, clientHeight: 803, scrollWidth: 1185, scrollHeight: 2410, outside: '.nuiget-installed-lists 0,135 420×2275' } });
        const reference = { state: 'main-installed-single', chrome: { 'main-header': { left: 0, top: 0, width: 1200, height: 36 } }, firstRow: undefined };
        const status = (state: string, name: string) => measureLines(state, scrolling, 'modern', {}, reference).find(line => line.name === `${name}@${state}${name === 'MS-8' ? '/chrome' : ''}`)?.status;
        expect(status('main-transitive-expanded', 'MS-8')).toBe('hard');
        expect(status('main-transitive-details', 'DS-OVERFLOW-6')).toBe('hard');
        expect(status('main-installed-all', 'MS-8')).toBe('hard');
        expect(status('main-installed-all', 'DS-OVERFLOW-6')).toBe('hard');
        expect(status('main-installed-cpm', 'DS-OVERFLOW-6')).toBe('hard');
        expect(status('main-installed-single', 'DS-OVERFLOW-6')).toBe('hard');
        expect(status('main-installed-details', 'MS-8')).toBe('hard');
        expect(lineOf('main-installed-all', scrolling, 'DS-OVERFLOW-6@main-installed-all'))
            .toMatchObject({ pass: false, value: 'document 1185×803, scroll 1185×2410 (+1607); outside: .nuiget-installed-lists 0,135 420×2275' });
        const fitting = layout({ documentOverflow: { clientWidth: 1200, clientHeight: 803, scrollWidth: 1200, scrollHeight: 803, outside: undefined } });
        expect(lineOf('sidebar-sections', fitting, 'DS-OVERFLOW-6@sidebar-sections')).toMatchObject({ pass: true, status: 'hard', value: 'document 1200×803 fits' });
        expect(lineOf('main-installed-single', layout(), 'DS-OVERFLOW-6@main-installed-single')).toMatchObject({ pass: false, value: 'not measurable' });
        const unseen = layout({ documentOverflow: { clientWidth: 1185, clientHeight: 803, scrollWidth: 1185, scrollHeight: 900, outside: undefined } });
        expect(lineOf('main-installed-all', unseen, 'DS-OVERFLOW-6@main-installed-all')?.value).toBe('document 1185×803, scroll 1185×900 (+97); outside: none past the viewport');
    });

    it('holds DS-OVERFLOW-6 at the main panel\'s 220 px width (V50) in every state that has that width (UX-P0.14, UX-P2.7a)', () => {
        const sideways = layout({ documentOverflow: { clientWidth: 205, clientHeight: 788, scrollWidth: 231, scrollHeight: 803, outside: '.nuiget-badge 198.3,224.5 24.1×17.5' } });
        const at = (state: string, width: number) => measureLines(state, sideways, 'modern', {}, undefined, width).find(line => line.name === `DS-OVERFLOW-6@${state}`);
        expect(at('main-installed-single', 220)).toMatchObject({ status: 'hard', pass: false, value: 'document 205×788, scroll 231×803 (+15); outside: .nuiget-badge 198.3,224.5 24.1×17.5' });
        expect(at('main-installed-single', 220.6)?.status).toBe('hard');
        expect(at('main-installed-single', 400)?.status).toBe('hard');
        expect(at('main-installed-single', 1200)?.status).toBe('hard');
        expect(at('main-installed-single', 1600)?.status).toBe('hard');
        expect(at('main-installed-all', 220)?.status).toBe('hard');
        // PF-6 holds there too since UX-P2.7b: the list pane's floor keeps the tab label's box.
        expect(measureLines('main-installed-single', sideways, 'modern', {}, undefined, 220).find(line => line.name === 'PF-6@main-installed-single')?.status).toBe('hard');
    });

    it('passes DS-GRID-2b and DS-INSET-3 headers with "no group header in the window" on a tree scrolled past its headers, and keeps not measurable at scrollTop 0 (UX-P3.fix-1)', () => {
        // The collapsed Transitive group row of a two-framework project has no trailing control and no block below it.
        const end = { id: 'transitive', variant: 'group', insets: undefined, above: 0, below: undefined, trailingEnd: undefined };
        const scrolled = layout({ sections: [end], listScrollTop: 480 });
        expect(lineOf('main-installed-details', scrolled, 'DS-GRID-2b@main-installed-details')).toMatchObject({ pass: true, status: 'hard', value: 'no group header in the window (scrollTop 480)' });
        expect(lineOf('main-installed-details', scrolled, 'DS-INSET-3@main-installed-details/headers')).toMatchObject({ pass: true, status: 'hard', value: 'no group header in the window (scrollTop 480)' });
        const top = layout({ sections: [end], listScrollTop: 0 });
        expect(lineOf('main-installed-details', top, 'DS-GRID-2b@main-installed-details')).toMatchObject({ pass: false, value: 'not measurable' });
        expect(lineOf('main-installed-details', top, 'DS-INSET-3@main-installed-details/headers')).toMatchObject({ pass: false, value: 'not measurable' });
        // A flat list keeps its own answer, never the scrolled one.
        expect(lineOf('main-updates', layout({ flatList: true, listScrollTop: 480 }), 'DS-INSET-3@main-updates/headers')).toMatchObject({ pass: true, value: 'no group header (flat list)' });
        // UX-P5.fix-50: an Updates tree scrolled past its header answers the same; at 0, or flat, DS-GRID-2b stays not measurable.
        const direct = { id: 'direct', variant: 'group', insets: undefined, above: undefined, below: undefined, trailingEnd: undefined };
        expect(lineOf('main-updates-vulnerable', layout({ sections: [direct], listScrollTop: 512 }), 'DS-GRID-2b@main-updates-vulnerable')).toMatchObject({ pass: true, status: 'hard', value: 'no group header in the window (scrollTop 512)' });
        expect(lineOf('main-updates-vulnerable', layout({ sections: [direct], listScrollTop: 0 }), 'DS-GRID-2b@main-updates-vulnerable')).toMatchObject({ pass: false, value: 'not measurable' });
        expect(lineOf('main-updates-vulnerable', layout({ sections: [direct], flatList: true, listScrollTop: 512 }), 'DS-GRID-2b@main-updates-vulnerable')).toMatchObject({ pass: false, value: 'not measurable' });
    });

    it('checks DS-INSET-3\'s trailing ends, DS-OVERFLOW-2\'s collisions and DS-ROW-5\'s truncation order', () => {
        const row = (name: string, overrides: Record<string, unknown> = {}) => ({ list: 'installed-list', compact: false, name, nameCut: false, nameEllipsis: true, authors: undefined, versionShown: true, versionCut: false, badgesShown: 0, badgesClipped: 0, actionsEnd: undefined, ...overrides });
        const built = layout({
            rows: [row('Serilog', { actionsEnd: 6 }), row('Moq', { actionsEnd: 2 }), row('Polly', { compact: true, actionsEnd: 6 })],
            sections: [{ id: 'direct', variant: 'group', insets: undefined, above: undefined, below: undefined, trailingEnd: 16 }, { id: 'installed', variant: 'pane', insets: undefined, above: undefined, below: undefined, trailingEnd: 2 }],
            toolbars: [{ id: 'installed-toolbar', insets: { start: 16, end: 6, top: 4, bottom: 4 } }],
        });
        expect(lineOf('main-installed-hover', built, 'DS-INSET-3@main-installed-hover/rows')).toMatchObject({ pass: false, status: 'hard', value: 'row actions 2, 6 (target 6)' });
        expect(lineOf('main-installed-single', built, 'DS-INSET-3@main-installed-single/headers')).toMatchObject({ pass: true, status: 'hard', value: 'group headers 16 (target 16)' });
        // A box inside a group row is a group header whatever its variant; a flat list has none to read.
        const nested = layout({ sections: [{ id: 'transitive-net8.0', variant: 'level', inList: true, insets: undefined, above: undefined, below: undefined, trailingEnd: 6 }] });
        expect(lineOf('main-transitive-expanded', nested, 'DS-INSET-3@main-transitive-expanded/headers')).toMatchObject({ pass: false, value: 'group headers 6 (target 16)' });
        expect(lineOf('main-updates', layout({ flatList: true, mainHeader: undefined }), 'DS-INSET-3@main-updates/headers')).toMatchObject({ pass: true, value: 'no group header (flat list)' });
        expect(lineOf('main-installed-single', built, 'DS-INSET-3@main-installed-single/toolbars')).toMatchObject({ pass: false, status: 'hard', value: 'toolbar end 6 (target 16)' });
        expect(lineOf('main-installed-single', layout({ toolbars: [{ id: 'installed-toolbar', insets: { start: 16, end: 16, top: 4, bottom: 4 } }] }), 'DS-INSET-3@main-installed-single/toolbars')).toMatchObject({ pass: true, value: 'toolbar end 16 (target 16)' });
        expect(lineOf('sidebar-sections', built, 'DS-INSET-3@sidebar-sections', 'classic')).toMatchObject({ pass: false, value: 'section headers 2 (target 12); row actions 6 (target 6)' });
        // DS-OVERFLOW-2 prints every section-header badge's rect, offending or not, and passes no empty page.
        const overflow = layout({ overflow: { containers: 9, collisions: [], outside: ['[section-box-project-unsupported.csproj] .nuiget-badge 1171–1195 outside 16–1184'], clipped: [], count: 1, badges: ['project-unsupported.csproj "Unsupported" 1171–1195 (box right 1200)'] } });
        expect(lineOf('main-installed-all', overflow, 'DS-OVERFLOW-2@main-installed-all')).toMatchObject({
            pass: false, status: 'hard',
            value: '1 offending in 9 containers (outside: [section-box-project-unsupported.csproj] .nuiget-badge 1171–1195 outside 16–1184); badges: project-unsupported.csproj "Unsupported" 1171–1195 (box right 1200)',
        });
        expect(lineOf('main-installed-all', layout(), 'DS-OVERFLOW-2@main-installed-all')).toMatchObject({ pass: false, value: 'not measurable' });
        // DS-ROW-5: on a compact row's one line a name cut beside an uncut version is cut too early; a comfortable name ellipsizes beside whole badges.
        const truncation = layout({ rows: [
            row('Microsoft.Extensions.Logging', { nameCut: true, badgesShown: 1 }), row('Microsoft.Extensions.Hosting', { nameCut: true }),
            row('Polly', { compact: true, nameCut: true, versionShown: false }), row('Serilog.Sinks.Console', { compact: true, nameCut: true, versionCut: true, versionWidth: 30, versionNeed: 15 }),
            row('Newtonsoft.Json', { compact: true, nameCut: true }),
        ] });
        expect(lineOf('main-installed-single', truncation, 'DS-ROW-5@main-installed-single')).toMatchObject({ pass: true, value: expect.stringMatching(/^2 rows, 2 names cut; badges clipped 0; version whole ×\d$/) });
        expect(lineOf('main-installed-single', layout({ rows: [row('Newtonsoft.Json', { badgesShown: 1, badgesClipped: 1 })] }), 'DS-ROW-5@main-installed-single')).toMatchObject({ pass: false, value: expect.stringMatching(/^1 rows, 0 names cut; badges clipped 1; version whole ×\d$/) });
        // The facts line yields the authors, never the version (judge main-installed-single#D7, UX-P2.8a).
        expect(lineOf('main-installed-single', layout({ rows: [row('Serilog', { versionShown: true, versionCut: false })] }), 'DS-ROW-5@main-installed-single')).toMatchObject({ pass: true, value: '1 rows, 0 names cut; badges clipped 0; version whole ×1' });
        expect(lineOf('main-installed-single', layout({ rows: [row('Serilog', { versionShown: true, versionCut: true })] }), 'DS-ROW-5@main-installed-single')).toMatchObject({ pass: false, value: '1 rows, 0 names cut; badges clipped 0; version whole ×0, 1 cut' });
        // UX-P5.fix-17: the side bar line ends with the compact-version clause (a cut with room for its first character and the ellipsis).
        const versionsSuffix = COMPACT_VERSION_STATUS === 'hard' ? '; versions cut 1, slivers 0' : '; versions cut 1, slivers 0 (Serilog.Sinks.Console 30/15) (pending ' + COMPACT_VERSION_STATUS.pending + ')';
        // UX-P5.4: then the compact-badge clause (no badge in this fixture).
        const badgesSuffix = '; badges 0, clipped 0' + (COMPACT_BADGES_STATUS === 'hard' ? '' : ' (pending ' + COMPACT_BADGES_STATUS.pending + ')');
        // UX-P5.fix-22: then the name-to-badge clause (no row of this fixture draws no version beside a badge slot).
        const nameToBadgeSuffix = '; name-to-badge 0 rows, wide 0' + (NAME_TO_BADGE_STATUS === 'hard' ? '' : ' (pending ' + NAME_TO_BADGE_STATUS.pending + ')');
        expect(lineOf('sidebar-sections', truncation, 'DS-ROW-5@sidebar-sections')).toMatchObject({ pass: false, status: 'hard', value: '3 rows, 3 names cut; cut before the version: Newtonsoft.Json' + versionsSuffix + badgesSuffix + nameToBadgeSuffix });
    });

    it('reads a collapsed glyph button in a list toolbar: the glyph alone below 250, the label above (DS-OVERFLOW-3, UX-P3.fix-12)', () => {
        const facts = (overrides: Record<string, unknown>) => layout({ endOfP0: { ...layout().endOfP0, fonts: { root: 'sans', others: [] }, ...overrides } as Layout['endOfP0'] });
        const value = (state: string, built: Layout, name: string) => lineOf(state, built, name);
        // Today's tree (c5102ad): the base rule hides the glyph after the query shows it, so the collapsed box is empty.
        const today = { pane: 170, glyph: undefined, labelShown: false, name: 'Select All' };
        expect(collapsedGlyphClause([today])).toEqual({ text: 'collapsed 1: no glyph, name "Select All"', pass: false });
        const fixed = { pane: 170, glyph: { w: 16, h: 16, inside: true, dx: 0, dy: 0 }, labelShown: false, name: 'Select All' };
        expect(collapsedGlyphClause([fixed])).toEqual({ text: 'collapsed 1: glyph 16×16, centre dx 0 dy 0, name "Select All"', pass: true });
        expect(collapsedGlyphClause([{ ...fixed, glyph: { ...fixed.glyph, dy: 1 } }]).pass).toBe(false);
        // UX-P5.fix-49: the centre as the device snaps it: exact at an integer ratio, under one device pixel at a fractional one.
        const at = (dy: number, dpr: number) => collapsedGlyphClause([{ ...fixed, glyph: { ...fixed.glyph, dy: Math.round(dy * 10) / 10, dyRaw: dy } }], dpr);
        expect(at(0.3, 1).pass).toBe(false);
        expect(at(0.3, 2).pass).toBe(false);
        expect(at(-0.3, 1.44)).toEqual({ text: 'collapsed 1: glyph 16×16, centre dx 0 dy -0.3 (bound under 0.694 at dpr 1.44), name "Select All"', pass: true });
        expect(at(0.7, 1.44).pass).toBe(false);
        expect(at(-0.312, 1.44).text).toContain('dy -0.312 (bound under 0.694 at dpr 1.44)');
        // At ratio 1 the line reads as before: no bound printed.
        expect(at(0, 1)).toEqual({ text: 'collapsed 1: glyph 16×16, centre dx 0 dy 0, name "Select All"', pass: true });
        expect(collapsedGlyphClause([{ ...fixed, glyph: { ...fixed.glyph, inside: false } }]).pass).toBe(false);
        expect(collapsedGlyphClause([{ ...fixed, name: '' }]).pass).toBe(false);
        // Above the breakpoint the label shows and the glyph does not.
        expect(collapsedGlyphClause([{ pane: 400, glyph: undefined, labelShown: true, name: 'Select All' }])).toEqual({ text: 'labelled 1: icon hidden, label shown', pass: true });
        expect(collapsedGlyphClause([{ pane: 400, glyph: fixed.glyph, labelShown: true, name: 'Select All' }]).pass).toBe(false);
        // UX-P5.8 (design-advisor follow-up 2): a secondary button (Select All) collapses at a pane of 300 or less, the primary at 250.
        const primaryLabelled = { pane: 280, glyph: undefined, labelShown: true, name: 'Uninstall Selected (0)' };
        expect(collapsedGlyphClause([{ ...fixed, pane: 280, secondary: true }, primaryLabelled]))
            .toEqual({ text: 'collapsed 1: glyph 16×16, centre dx 0 dy 0, name "Select All"; labelled 1: icon hidden, label shown', pass: true });
        expect(collapsedGlyphClause([{ pane: 280, glyph: undefined, labelShown: true, name: 'Select All', secondary: true }, primaryLabelled]).pass).toBe(false);
        expect(collapsedGlyphClause([{ pane: 320, glyph: undefined, labelShown: true, name: 'Select All', secondary: true }, { ...primaryLabelled, pane: 320 }]).pass).toBe(true);
        // The line keeps its reachability verdict and prints the clause with its status.
        const line = value('main-installed-single', facts({ controlsOut: [{ container: 'toolbars', label: '[installed-toolbar]', out: 0, hidden: 0, menu: false, total: 2, collapsible: [today] }] }), 'DS-OVERFLOW-3@main-installed-single/toolbars');
        const suffix = COLLAPSED_GLYPH_STATUS === 'hard' ? '' : ' (pending ' + COLLAPSED_GLYPH_STATUS.pending + ')';
        expect(line).toMatchObject({ value: '[installed-toolbar] 2/2 reachable; collapsed 1: no glyph, name "Select All"' + suffix, pass: COLLAPSED_GLYPH_STATUS !== 'hard' });
    });

    it('reads the tab strip\'s badges: clipped below 250, shown above, the cut labels printed (DS-OVERFLOW-3, UX-P3.fix-13)', () => {
        const facts = (overrides: Record<string, unknown>) => layout({ endOfP0: { ...layout().endOfP0, fonts: { root: 'sans', others: [] }, ...overrides } as Layout['endOfP0'] });
        const value = (state: string, built: Layout, name: string) => lineOf(state, built, name);
        // Today's tree (ff69c51): at a 170 px pane the query's display: none loses to the later base rule, so all three show.
        const today = { pane: 170, badges: [{ w: 18, h: 18 }, { w: 18, h: 18 }, { w: 18, h: 18 }], labelsCut: 2 };
        expect(tabBadgesClause(today)).toEqual({ text: 'badges hidden 0, shown 3, labels cut 2', pass: false });
        const fixed = { pane: 170, badges: [{ w: 1, h: 1 }, { w: 1, h: 1 }, { w: 1, h: 1 }], labelsCut: 0 };
        expect(tabBadgesClause(fixed)).toEqual({ text: 'badges hidden 3, labels cut 0', pass: true });
        expect(tabBadgesClause({ ...fixed, labelsCut: 2 }).pass).toBe(true);
        expect(tabBadgesClause({ pane: 400, badges: [{ w: 18, h: 18 }, { w: 18, h: 18 }], labelsCut: 0 })).toEqual({ text: 'badges shown 2', pass: true });
        expect(tabBadgesClause({ pane: 400, badges: [{ w: 1, h: 1 }], labelsCut: 0 })).toEqual({ text: 'badges shown 0, hidden 1', pass: false });
        const line = value('main-installed-single', facts({ controlsOut: [{ container: 'tabs', label: '[tab-bar]', out: 0, hidden: 0, menu: false, total: 2, tabBadges: today }] }), 'DS-OVERFLOW-3@main-installed-single/tabs');
        const suffix = TAB_BADGES_STATUS === 'hard' ? '' : ' (pending ' + TAB_BADGES_STATUS.pending + ')';
        // UX-P5.fix-31: the labels sub-clause follows, printed at every pane.
        const labelsSuffix = TAB_LABELS_STATUS === 'hard' ? '' : ' (pending UX-' + TAB_LABELS_STATUS.pending + ')';
        expect(line).toMatchObject({ value: '[tab-bar] 2/2 reachable; badges hidden 0, shown 3, labels cut 2' + suffix + '; pane 170; badges shown 3, hidden 0; labels cut 2; need ?' + labelsSuffix, pass: TAB_BADGES_STATUS !== 'hard' });
        // A strip without badges keeps the reachability line alone.
        expect(value('main-installed-single', facts({ controlsOut: [{ container: 'tabs', label: '[tab-bar]', out: 0, hidden: 0, menu: false, total: 2, tabBadges: { pane: 400, badges: [], labelsCut: 0 } }] }), 'DS-OVERFLOW-3@main-installed-single/tabs')).toMatchObject({ value: '[tab-bar] 2/2 reachable', pass: true });
    });

    it('fails a cut tab label while a tab badge is shown, at every pane (DS-OVERFLOW-3 tabs, UX-P5.fix-31)', () => {
        const four = (size: number) => [{ w: size, h: size }, { w: size, h: size }, { w: size, h: size }, { w: size, h: size }];
        // Today at the 280 pane with three tabs (main-installed-all and main-updates-all at 800): four badges shown, three labels cut.
        expect(tabLabelsClause({ pane: 280, badges: four(18), labelsCut: 3, tabs: 3, need: 378 })).toMatchObject({ pass: false, text: expect.stringMatching(/^pane 280; badges shown 4, hidden 0; labels cut 3; need 378/) });
        // At the floor the badges are clipped first: cut labels are §8's second step.
        expect(tabLabelsClause({ pane: 172, badges: four(1), labelsCut: 3, tabs: 3, need: 378 }).pass).toBe(true);
        // Wide enough: badges shown, no label cut.
        expect(tabLabelsClause({ pane: 420, badges: four(18), labelsCut: 0, tabs: 3, need: 378 }).pass).toBe(true);
        expect(TAB_LABELS_STATUS).toBe('hard');
        // A three-tab strip drops its badges at a pane of 410 or less (T, follow-up 1); a two-tab strip still at 250.
        expect(tabBadgesClause({ pane: 280, badges: four(1), labelsCut: 0, tabs: 3 })).toEqual({ text: 'badges hidden 4, labels cut 0', pass: true });
        expect(tabBadgesClause({ pane: 280, badges: four(18), labelsCut: 3, tabs: 3 }).pass).toBe(false);
        expect(tabBadgesClause({ pane: 420, badges: four(18), labelsCut: 0, tabs: 3 })).toEqual({ text: 'badges shown 4', pass: true });
        expect(tabBadgesClause({ pane: 280, badges: four(18), labelsCut: 0, tabs: 2 })).toEqual({ text: 'badges shown 4', pass: true });
    });

    it('measures the list toolbar beside a details pane, except where the pane opens from Browse (UX-P3.fix-13)', () => {
        expect(DETAILS_BROWSE_STATES).toEqual(['main-browse-details']);
        expect(elementGroups('details', 'main-browse-details')).not.toContain('toolbars');
        expect(elementGroups('details', 'main-installed-details')).toContain('toolbars');
        expect(elementGroups('details', 'main-transitive-details')).toContain('toolbars');
    });

    it('leaves out of the Consolidate cell what its flat list has not: a toolbar, a group header, a text button, a badge at 400 (UX-P5.3b)', () => {
        const ruleOf = (id: string): RuleDefinition => RULES.find(candidate => candidate.id === id) as RuleDefinition;
        // UX-P5.3c (design-advisor opening ruling DO 10): the Consolidate pane's details cell has no list toolbar either.
        expect([NO_TOOLBAR_STATES, FLAT_LIST_STATES, NO_TEXT_BUTTON_STATES]).toEqual([['main-consolidate', 'main-consolidate-details'], ['main-consolidate'], ['main-consolidate']]);
        expect(elementGroups('details', 'main-consolidate-details')).not.toContain('toolbars');
        expect(elementGroups('details', 'main-consolidate-details')).toContain('lead');
        expect(elementGroups('main-installed', 'main-consolidate')).not.toContain('toolbars');
        expect(elementGroups('main-installed', 'main-consolidate')).toContain('tabs');
        expect(elementGroups('main-installed', 'main-installed-all')).toContain('toolbars');
        for (const id of ['DS-GRID-2b', 'DS-OVERFLOW-2', 'DS-HEIGHT-6']) {
            expect(appliesTo(ruleOf(id), 'main-consolidate', 1200), id).toBe(false);
            expect(appliesTo(ruleOf(id), 'main-installed-all', 1200), id).toBe(true);
        }
        for (const id of ['DS-HEIGHT-10', 'DS-TYPE-8', 'DS-HC-1']) {
            expect(appliesTo(ruleOf(id), 'main-consolidate', 1200), id).toBe(true);
            expect(appliesTo(ruleOf(id), 'main-consolidate', 400), id).toBe(false);
            expect(appliesTo(ruleOf(id), 'main-installed-single', 400), id).toBe(true);
        }
    });

    it('reads a list toolbar\'s fit and a comfortable row\'s lines: nothing cut, one line below 250, no text sliced by its line (DS-OVERFLOW-3, DS-ROW-5, UX-P3.fix-14)', () => {
        // Today's tree (16002046): at a 170 px pane the primary's label is cut and the toolbar takes two lines.
        const today = { pane: 170, cut: ['uninstall-selected-button'], lines: 2 };
        expect(toolbarFitClause([today])).toEqual({ text: 'cut 1 (uninstall-selected-button); lines 2', pass: false });
        expect(toolbarFitClause([{ pane: 170, cut: [], lines: 1 }])).toEqual({ text: 'cut 0; lines 1', pass: true });
        expect(toolbarFitClause([{ pane: 170, cut: [], lines: 2 }]).pass).toBe(false);
        // UX-P5.8 (design-advisor follow-up 2): one line at every pane, not only at or below 250.
        expect(toolbarFitClause([{ pane: 400, cut: [], lines: 2 }]).pass).toBe(false);
        expect(toolbarFitClause([{ pane: 280, cut: [], lines: 2 }]).pass).toBe(false);
        expect(toolbarFitClause([{ pane: 400, cut: ['b'], lines: 1 }]).pass).toBe(false);
        // Both collapsed buttons keep their names: Select All and the primary with its count.
        const glyph = { w: 16, h: 16, inside: true, dx: 0, dy: 0 };
        expect(collapsedGlyphClause([{ pane: 170, glyph, labelShown: false, name: 'Select All' }, { pane: 170, glyph, labelShown: false, name: 'Uninstall Selected (0)' }]))
            .toEqual({ text: 'collapsed 2: glyph 16×16, centre dx 0 dy 0, name "Select All"; glyph 16×16, centre dx 0 dy 0, name "Uninstall Selected (0)"', pass: true });
        expect(collapsedGlyphClause([{ pane: 170, glyph, labelShown: false, name: '' }]).pass).toBe(false);
        // A version beyond its line, sliced with no ellipsis (the 9.5.0-preview row at 170).
        const row = (children: Array<{ name: string; sliced: boolean; plain: boolean }>) => ({ list: 'installed-list', compact: false, name: 'Microsoft.Extensions.AI.Abstractions', nameCut: true, nameEllipsis: true, authors: undefined, versionShown: true, versionCut: false, badgesShown: 0, badgesClipped: 0, actionsEnd: undefined, lineChildren: children }) as RowFacts;
        const sliced = row([{ name: 'nuiget-row-name', sliced: false, plain: false }, { name: 'nuiget-row-version', sliced: true, plain: false }]);
        expect(rowLineClause([sliced])).toEqual({ text: 'line children inside ×1, sliced 1 (Microsoft.Extensions.AI. nuiget-row-version)', pass: false });
        expect(rowLineClause([row([{ name: 'nuiget-row-version', sliced: false, plain: true }])]).pass).toBe(false);
        expect(rowLineClause([row([{ name: 'nuiget-row-name', sliced: false, plain: false }, { name: 'nuiget-row-version', sliced: false, plain: false }])])).toEqual({ text: 'line children inside ×2, sliced 0', pass: true });
        // The lines print their clause; an ellipsized version is whole-or-ellipsized only once the authors gave way.
        const facts = (overrides: Record<string, unknown>) => layout({ endOfP0: { ...layout().endOfP0, fonts: { root: 'sans', others: [] }, ...overrides } as Layout['endOfP0'] });
        const value = (state: string, built: Layout, name: string) => lineOf(state, built, name);
        const lineSuffix = ROW_LINE_STATUS === 'hard' ? '' : ' (pending ' + ROW_LINE_STATUS.pending + ')';
        expect(value('main-installed-single', layout({ rows: [sliced] }), 'DS-ROW-5@main-installed-single')).toMatchObject({ value: expect.stringContaining('sliced 1 (Microsoft.Extensions.AI. nuiget-row-version)' + lineSuffix), pass: ROW_LINE_STATUS !== 'hard' });
        const ellipsized = { ...row([]), versionCut: true, versionEllipsis: true, authors: { width: 0, need: 120, room: 0 } } as RowFacts;
        expect(value('main-installed-single', layout({ rows: [ellipsized] }), 'DS-ROW-5@main-installed-single')).toMatchObject({ value: expect.stringContaining('version whole ×0, ellipsized 1'), pass: true });
        const early = { ...ellipsized, authors: { width: 40, need: 120, room: 40 } } as RowFacts;
        expect(value('main-installed-single', layout({ rows: [early] }), 'DS-ROW-5@main-installed-single')).toMatchObject({ value: expect.stringContaining('version whole ×0, 1 cut'), pass: false });
        const fitSuffix = TOOLBAR_FIT_STATUS === 'hard' ? '' : ' (pending ' + TOOLBAR_FIT_STATUS.pending + ')';
        expect(value('main-installed-single', facts({ controlsOut: [{ container: 'toolbars', label: '[installed-toolbar]', out: 0, hidden: 0, menu: false, total: 2, toolbarFit: today }] }), 'DS-OVERFLOW-3@main-installed-single/toolbars'))
            .toMatchObject({ value: '[installed-toolbar] 2/2 reachable; cut 1 (uninstall-selected-button); lines 2' + fitSuffix, pass: TOOLBAR_FIT_STATUS !== 'hard' });
    });

    it('DS-ROW-5\'s compact-version clause: a cut version draws its first character and its ellipsis, a zero-wide one counts nothing (UX-P5.fix-17)', () => {
        const compact = (name: string, overrides: Record<string, unknown> = {}) => ({ list: 'sidebar-installed-list', compact: true, name, nameCut: false, nameEllipsis: true, authors: undefined, versionShown: true, versionCut: false, badgesShown: 0, badgesClipped: 0, actionsEnd: undefined, ...overrides }) as RowFacts;
        // The lone "9" of the classic side bar (judge sidebar-installed-busy#D1): 8 wide where "9…" needs 15.
        const sliver = compact('Microsoft.Extensions.AI.Abstractions', { versionCut: true, versionWidth: 8, versionNeed: 15 });
        expect(compactVersionClause([sliver], true)).toEqual({ text: 'versions cut 1, slivers 1 (Microsoft.Extensions.AI. 8/15)', pass: false });
        expect(compactVersionClause([sliver], false)).toEqual({ text: 'versions cut 1, slivers 1 (Microsoft.Extensions.AI. 8/15)', pass: false });
        // A cut with room for its first character and the ellipsis passes; once hard only slivers are listed.
        const room = compact('Serilog', { versionCut: true, versionWidth: 20, versionNeed: 15 });
        expect(compactVersionClause([room], true)).toEqual({ text: 'versions cut 1, slivers 0 (Serilog 20/15)', pass: true });
        expect(compactVersionClause([room], false)).toEqual({ text: 'versions cut 1, slivers 0', pass: true });
        // The threshold: 0.5 on the width side.
        expect(compactVersionClause([compact('A', { versionCut: true, versionWidth: 14.5, versionNeed: 15 })], false).pass).toBe(true);
        expect(compactVersionClause([compact('A', { versionCut: true, versionWidth: 14.4, versionNeed: 15 })], false).pass).toBe(false);
        // A two-character sliver ("6." beside a CPM badge) is a sliver too.
        expect(compactVersionClause([compact('Swashbuckle.AspNetCore', { versionCut: true, versionWidth: 11, versionNeed: 15 })], false)).toEqual({ text: 'versions cut 1, slivers 1 (Swashbuckle.AspNetCore 11/15)', pass: false });
        // A collapsed version is not shown: neither cut nor a sliver. A whole version is not cut.
        expect(compactVersionClause([compact('Polly', { versionShown: false }), compact('Moq')], true)).toEqual({ text: 'versions cut 0, slivers 0', pass: true });
        // A cut version without a reading is not measurable, never a pass.
        expect(compactVersionClause([compact('Dapper', { versionCut: true })], true)).toEqual({ text: 'versions cut 1, slivers 0, not measurable 1 (Dapper ?/?)', pass: false });
        // In the rule: side bar only, the sliver failing once hard; the main line does not change by a character.
        const suffix = COMPACT_VERSION_STATUS === 'hard' ? '' : ' (pending ' + COMPACT_VERSION_STATUS.pending + ')';
        expect(lineOf('sidebar-installed-busy', layout({ rows: [sliver] }), 'DS-ROW-5@sidebar-installed-busy')).toMatchObject({
            value: '1 rows, 0 names cut; versions cut 1, slivers 1 (Microsoft.Extensions.AI. 8/15)' + suffix + '; badges 0, clipped 0' + (COMPACT_BADGES_STATUS === 'hard' ? '' : ' (pending ' + COMPACT_BADGES_STATUS.pending + ')') + '; name-to-badge 0 rows, wide 0' + (NAME_TO_BADGE_STATUS === 'hard' ? '' : ' (pending ' + NAME_TO_BADGE_STATUS.pending + ')'), pass: COMPACT_VERSION_STATUS !== 'hard',
        });
        expect(lineOf('sidebar-installed-busy', layout({ rows: [room] }), 'DS-ROW-5@sidebar-installed-busy')).toMatchObject({ pass: true });
        const comfortable = { ...compact('Serilog'), compact: false, list: 'installed-list' } as RowFacts;
        expect(lineOf('main-installed-single', layout({ rows: [comfortable] }), 'DS-ROW-5@main-installed-single')).toMatchObject({ value: '1 rows, 0 names cut; badges clipped 0; version whole ×1', pass: true });
    });

    it('DS-ROW-5\'s compact-badge clause and DS-ROW-6\'s side bar clause: badges inside the option; at 250 and below only severity badges (UX-P5.4)', () => {
        const compact = (name: string, overrides: Record<string, unknown> = {}) => ({ list: 'sidebar-installed-list', compact: true, name, nameCut: false, nameEllipsis: true, authors: undefined, versionShown: true, versionCut: false, badgesShown: 0, badgesClipped: 0, actionsEnd: undefined, ...overrides }) as RowFacts;
        const high = { severity: true, shown: true, out: 0 };
        const deprecated = { severity: false, shown: true, out: 0 };
        // Inside the option: counted, none clipped; a badge 3 px past the option is clipped; a hidden one is not counted.
        expect(compactBadgesClause([compact('Newtonsoft.Json', { compactBadges: [high, deprecated] })], 0)).toEqual({ text: 'badges 2, clipped 0', pass: true });
        expect(compactBadgesClause([compact('Newtonsoft.Json', { compactBadges: [high, { ...deprecated, out: 3 }] })], 0)).toEqual({ text: 'badges 2, clipped 1 (Newtonsoft.Json 3)', pass: false });
        expect(compactBadgesClause([compact('Serilog', { compactBadges: [{ ...deprecated, shown: false, out: 0 }] })], 0)).toEqual({ text: 'badges 0, clipped 0', pass: true });
        // A comfortable row is not read.
        expect(compactBadgesClause([{ ...compact('Moq', { compactBadges: [{ ...high, out: 9 }] }), compact: false }], 0).pass).toBe(true);
        // DS-ROW-6 side bar: at 250 the severity badge stays and Deprecated is clipped with its words kept; a shown label badge, a hidden
        // severity badge or a hidden badge whose words left the description fails (follow-up 1, DO 6).
        const clipped = { ...deprecated, shown: false, described: true };
        expect(compactNarrowBadgesClause([compact('Newtonsoft.Json', { listWidth: 250, compactBadges: [high, clipped] }), compact('Serilog', { listWidth: 250, compactBadges: [clipped] })]))
            .toEqual({ text: 'list 250: label hidden 2, described 2, severity shown 1', pass: true });
        expect(compactNarrowBadgesClause([compact('Newtonsoft.Json', { listWidth: 250, compactBadges: [high, { ...clipped, described: false }] })]))
            .toEqual({ text: 'list 250: label hidden 1, described 0, severity shown 1', pass: false });
        expect(compactNarrowBadgesClause([compact('Serilog', { listWidth: 250, compactBadges: [deprecated] })])).toEqual({ text: 'list 250: label hidden 0, described 0, severity shown 0; label shown 1', pass: false });
        expect(compactNarrowBadgesClause([compact('Newtonsoft.Json', { listWidth: 200, compactBadges: [{ ...high, shown: false }] })])).toEqual({ text: 'list 200: label hidden 0, described 0, severity shown 0; severity hidden 1', pass: false });
        // A wider list is not judged; no compact row with a list is not measurable.
        expect(compactNarrowBadgesClause([compact('Serilog', { listWidth: 300, compactBadges: [deprecated] })])).toEqual({ text: 'list 300 > 250: not narrow', pass: true });
        expect(compactNarrowBadgesClause([compact('Serilog')]).pass).toBe(false);
        // In the rules: the side bar's DS-ROW-6 line is the clause; DS-ROW-5's side bar line ends with the badges.
        expect(lineOf('sidebar-installed-deprecated', layout({ rows: [compact('Newtonsoft.Json', { listWidth: 250, compactBadges: [high] })] }), 'DS-ROW-6@sidebar-installed-deprecated')).toMatchObject({ value: 'list 250: label hidden 0, described 0, severity shown 1' });
        expect(lineOf('sidebar-installed-deprecated', layout({ rows: [compact('Newtonsoft.Json', { compactBadges: [high, deprecated] })] }), 'DS-ROW-5@sidebar-installed-deprecated')).toMatchObject({
            value: '1 rows, 0 names cut; versions cut 0, slivers 0; badges 2, clipped 0' + (COMPACT_BADGES_STATUS === 'hard' ? '' : ' (pending ' + COMPACT_BADGES_STATUS.pending + ')') + '; name-to-badge 0 rows, wide 0' + (NAME_TO_BADGE_STATUS === 'hard' ? '' : ' (pending ' + NAME_TO_BADGE_STATUS.pending + ')'), pass: true,
        });
    });

    it('DS-ROW-5 name-to-badge clause: a compact row that draws no version keeps one line gap before its badge slot (UX-P5.fix-22)', () => {
        const compact = (name: string, overrides: Record<string, unknown> = {}) => ({ list: 'sidebar-installed-list', compact: true, name, nameCut: false, nameEllipsis: true, authors: undefined, versionShown: true, versionCut: false, badgesShown: 0, badgesClipped: 0, actionsEnd: undefined, ...overrides }) as RowFacts;
        const zero = (name: string, gap: number | undefined, overrides: Partial<RowFacts> = {}) => compact(name, { versionShown: false, nameCut: true, nameToBadge: gap === undefined ? undefined : { gap, facts: 0 }, ...overrides });
        // Today's two body gaps fail as wide; one gap passes, at the edge of the tolerance too.
        expect(nameToBadgeClause([zero('Newtonsoft.Json', 12)], false, 0.5)).toEqual({ text: 'name-to-badge 1 rows, wide 1 (Newtonsoft.Json 12/0)', pass: false });
        expect(nameToBadgeClause([zero('Newtonsoft.Json', 6), zero('Microsoft.AspNetCore.Mvc', 6.5)], false, 0.5)).toEqual({ text: 'name-to-badge 2 rows, wide 0', pass: true });
        expect(nameToBadgeClause([zero('Newtonsoft.Json', 6.6)], false, 0.5).pass).toBe(false);
        expect(nameToBadgeClause([zero('Newtonsoft.Json', 5.4)], false, 0.5)).toEqual({ text: 'name-to-badge 1 rows, wide 0, tight 1 (Newtonsoft.Json 5.4/0)', pass: false });
        // While pending every counted row is listed with its gap and facts width.
        expect(nameToBadgeClause([zero('Newtonsoft.Json', 6)], true, 0.5).text).toBe('name-to-badge 1 rows, wide 0 (Newtonsoft.Json 6/0)');
        // Not counted: a row without the collector's reading (a drawn version or no badge slot), a name not cut, a comfortable row.
        expect(nameToBadgeClause([zero('Polly', undefined), zero('Moq', 12, { nameCut: false }), { ...zero('Serilog', 12), compact: false }], true, 0.5)).toEqual({ text: 'name-to-badge 0 rows, wide 0', pass: true });
        // A counted row whose gap could not be read is not measurable, never a pass.
        expect(nameToBadgeClause([zero('Dapper', Number.NaN)], false, 0.5)).toEqual({ text: 'name-to-badge 1 rows, wide 0, not measurable 1', pass: false });
        // A witness state (step-2 ruling DO 5) must count a row; elsewhere no counted row passes, as the Browse cells' live rows may.
        expect(nameToBadgeClause([], false, 0.5, true)).toEqual({ text: 'name-to-badge 0 rows, wide 0, no counted row in a witness state', pass: false });
        expect(nameToBadgeClause([], false, 0.5)).toEqual({ text: 'name-to-badge 0 rows, wide 0', pass: true });
        expect(nameToBadgeClause([zero('Newtonsoft.Json', 6)], false, 0.5, true).pass).toBe(true);
        // In the rule: side bar only, failing once hard; the main line does not change by a character.
        expect(lineOf('sidebar-narrow-200px', layout({ rows: [zero('Newtonsoft.Json', 12)] }), 'DS-ROW-5@sidebar-narrow-200px')).toMatchObject({
            value: expect.stringContaining('; name-to-badge 1 rows, wide 1 (Newtonsoft.Json 12/0)' + (NAME_TO_BADGE_STATUS === 'hard' ? '' : ' (pending ' + NAME_TO_BADGE_STATUS.pending + ')')), pass: NAME_TO_BADGE_STATUS !== 'hard',
        });
    });

    it('DS-ROW-5 downloads clause: a Browse row\'s count truncated to three digits before K, M or B, pending then hard (UX-P5.fix-44)', () => {
        const row = (meta: string | null | undefined, compact = false) => ({ list: 'browse-list', compact, name: 'Pkg', nameCut: false, nameEllipsis: true, authors: undefined, versionShown: true, versionCut: false, badgesShown: 0, badgesClipped: 0, actionsEnd: undefined, meta }) as RowFacts;
        expect(DOWNLOADS_WITNESS_STATES).toEqual(['main-browse-results', 'main-browse-hover', 'main-browse-hover-install', 'main-browse-details', 'main-browse-revalidating']);
        // Today's texts (run 46697914645) are off-format.
        expect(downloadsClause([row('10023.1M downloads'), row('1499.2M downloads')], false)).toEqual({ text: 'downloads 2, billions 0, off-format 2 ("10023.1M downloads", "1499.2M downloads")', pass: false });
        for (const text of ['1000M downloads', '1000K downloads', '1 downloads', '1.0B downloads', '999.9K downloads']) {
            expect(downloadsClause([row(text)], false).pass, text).toBe(false);
        }
        const good = ['1 download', '999 downloads', '1K downloads', '999K downloads', '1M downloads', '999.9M downloads', '1B downloads', '1.4B downloads', '10B downloads'];
        expect(downloadsClause(good.map(text => row(text)), true)).toEqual({ text: 'downloads 9, billions 3, off-format 0', pass: true });
        // No meta (absent, null over WebDriver, empty) and a compact row are not counted.
        expect(downloadsClause([row(null), row(undefined), row(''), row('10023.1M downloads', true), row('10B downloads')], false)).toEqual({ text: 'downloads 1, billions 1, off-format 0', pass: true });
        // A witness state with no billions row fails.
        expect(downloadsClause([], true)).toEqual({ text: 'downloads 0, billions 0, off-format 0, no billions row in a witness state', pass: false });
        expect(downloadsClause([row('898.5M downloads')], true).pass).toBe(false);
        // On the DS-ROW-5 line: printed with its status, joined to the verdict only when hard.
        const suffix = DOWNLOADS_FORMAT_STATUS === 'hard' ? '' : ' (pending ' + DOWNLOADS_FORMAT_STATUS.pending + ')';
        const line = lineOf('main-browse-results', layout({ rows: [row('10023.1M downloads')] }), 'DS-ROW-5@main-browse-results');
        expect(line).toMatchObject({ value: expect.stringContaining('; downloads 1, billions 0, off-format 1 ("10023.1M downloads"), no billions row in a witness state' + suffix), pass: DOWNLOADS_FORMAT_STATUS !== 'hard' });
        expect(lineOf('main-installed-single', layout({ rows: [row(null)] }), 'DS-ROW-5@main-installed-single')?.value).not.toContain('downloads');
    });

    it('DS-ROW-5 badges dropped and DS-ROW-6 severity dropped: a comfortable slot drops whole badges, never under the name floor nor its severity first (UX-P5.fix-47)', () => {
        const row = (overrides: Partial<RowFacts> = {}) => ({ list: 'installed-list', compact: false, name: 'Pkg', nameCut: false, nameEllipsis: true, authors: undefined, versionShown: true, versionCut: false, badgesShown: 1, badgesClipped: 0, actionsEnd: undefined, badgesDropped: 0, severityDropped: 0, nameWidth: 120, nameFloor: 40, ...overrides }) as RowFacts;
        expect(SEVERITY_FIRST_PANE).toBe(380);
        // The stylesheet's step is the same pane, after the 250 query it must not narrow (gotcha "A container-query rule before the base rule").
        const css = fs.readFileSync(path.join(__dirname, '../../webview/shared/primitives/primitives.css'), 'utf8');
        const step = css.indexOf(`@container (max-width: ${SEVERITY_FIRST_PANE}px)`);
        expect(step).toBeGreaterThan(css.indexOf('@container (max-width: 250px)'));
        expect(css.indexOf('@container (max-width: 250px)')).toBeGreaterThan(-1);
        // A fitting row reads as today: no clause.
        expect(droppedBadgesClause([row(), row({ compact: true, badgesDropped: 2 })])).toBeUndefined();
        // A dropped badge beside a whole neighbour, the name cut at its floor or above: passes.
        expect(droppedBadgesClause([row({ badgesDropped: 1, nameCut: true, nameWidth: 40 })])).toEqual({ text: 'badges dropped 1, names under floor 0', pass: true });
        // A cut name under its floor while a badge was dropped: fails; a whole short name is no cut.
        expect(droppedBadgesClause([row({ badgesDropped: 2, nameCut: true, nameWidth: 31 })])).toEqual({ text: 'badges dropped 2, names under floor 1', pass: false });
        expect(droppedBadgesClause([row({ badgesDropped: 1, nameWidth: 25 })])?.pass).toBe(true);
        // Follow-up 3: a badge wider than the slot's maximum keeps its width; the cut name beside it under its floor passes by that fact, and only by it.
        expect(droppedBadgesClause([row({ badgesDropped: 1, nameCut: true, nameWidth: 12, wideBadge: true })])).toEqual({ text: 'badges dropped 1, names under floor 0, under floor by badge 1', pass: true });
        expect(droppedBadgesClause([row({ badgesDropped: 1, nameCut: true, nameWidth: 12, wideBadge: false })])).toEqual({ text: 'badges dropped 1, names under floor 1', pass: false });
        // A severity dropped beside a drawn label fails; none passes.
        expect(severityDroppedClause([row({ badgesDropped: 1, severityDropped: 1 })])).toEqual({ text: 'severity dropped 1', pass: false });
        expect(severityDroppedClause([row({ badgesDropped: 1 })])).toEqual({ text: 'severity dropped 0', pass: true });
        // A sliced badge stays DS-ROW-5's `badges clipped`, red whatever the new clause.
        expect(lineOf('main-installed-all', layout({ rows: [row({ badgesClipped: 1 })] }), 'DS-ROW-5@main-installed-all')?.pass).toBe(false);
        // On the DS-ROW-5 line: printed with its status, joined to the verdict only when hard.
        const suffix = DROPPED_BADGES_STATUS === 'hard' ? '' : ' (pending ' + DROPPED_BADGES_STATUS.pending + ')';
        const line = lineOf('main-installed-all', layout({ rows: [row({ badgesDropped: 2, nameCut: true, nameWidth: 31 })] }), 'DS-ROW-5@main-installed-all');
        expect(line).toMatchObject({ value: expect.stringContaining('; badges dropped 2, names under floor 1' + suffix), pass: DROPPED_BADGES_STATUS !== 'hard' });
        expect(lineOf('main-installed-all', layout({ rows: [row()] }), 'DS-ROW-5@main-installed-all')?.value).not.toContain('dropped');
    });

    it('the badge rules read a narrow side bar cell that draws no badge as a fact, never another empty cell (UX-P5.fix-48, DS-ROW-6)', () => {
        const compact = (listWidth: number, compactBadges: RowFacts['compactBadges']) => ({ list: 'sidebar-browse-list', compact: true, name: 'Serilog', nameCut: false, nameEllipsis: true, authors: undefined, versionShown: true, versionCut: false, badgesShown: 0, badgesClipped: 0, actionsEnd: undefined, listWidth, compactBadges }) as RowFacts;
        const hidden = { severity: false, shown: false, out: 0, described: true };
        const narrow = [compact(200, [hidden]), compact(200, [hidden, hidden]), compact(200, [])];
        const text = 'no badge drawn (list 200 ≤ 250: label hidden 3, described 3; DS-ROW-6)';
        // Narrow, all hidden and described: a fact, passing.
        expect(narrowNoBadgeClause(narrow)).toEqual({ text, pass: true });
        // A 300 list with no badge, a narrow cell with no hidden badge, a drawn badge: not this case.
        expect(narrowNoBadgeClause([compact(300, [hidden])])).toBeUndefined();
        expect(narrowNoBadgeClause([compact(200, [])])).toBeUndefined();
        expect(narrowNoBadgeClause([compact(200, [{ ...hidden, shown: true }])])).toBeUndefined();
        // Narrow with fewer described than hidden: fails.
        expect(narrowNoBadgeClause([compact(200, [hidden, { ...hidden, described: false }])])).toEqual({ text: 'no badge drawn (list 200 ≤ 250: label hidden 2, described 1; DS-ROW-6)', pass: false });
        // On the four lines: the fact at 200, `not measurable` at 300, and a witness state at 300 with no label badge still fails.
        for (const rule of ['DS-ROW-7', 'DS-HEIGHT-10', 'DS-TYPE-8', 'DS-HC-1']) {
            expect(lineOf('sidebar-browse-results', layout({ rows: narrow }), `${rule}@sidebar-browse-results`), rule).toMatchObject({ value: text, pass: true });
            const wide = lineOf('sidebar-browse-results', layout({ rows: [compact(300, [hidden])] }), `${rule}@sidebar-browse-results`);
            expect(wide?.pass, rule).toBe(false);
            expect(wide?.value, rule).toContain('not measurable');
        }
    });

    it('DS-ROW-5 name overflow clause: a name over its box by under a pixel is read, pending (UX-P5.fix-37)', () => {
        const row = (name: string, nameOverflow: number | undefined, overrides: Partial<RowFacts> = {}) => ({ list: 'sidebar-installed-list', compact: true, name, nameCut: false, nameEllipsis: true, authors: undefined, versionShown: true, versionCut: false, badgesShown: 0, badgesClipped: 0, actionsEnd: undefined, nameOverflow, ...overrides }) as RowFacts;
        // A subpixel overflow the integer cut misses, an integer cut that reads its overflow, and whole names with their range.
        const rows = [row('Newtonsoft.Json', 0.4, { versionShown: false, nameToBadge: { gap: 6, facts: 0 } }), row('Microsoft.Extensions.AI.Abstractions', 0.7, { versionShown: false }), row('Serilog', 12.5, { nameCut: true, versionShown: false }), row('Moq', -40.25), row('Polly', 0)];
        expect(nameOverflowClause(rows, true)).toEqual({ text: 'names over 3, subpixel 2, whole 2 (-40.25..0) (Microsoft.Extensions.AI. 0.7, Newtonsoft.Json 0.4 badge 6)', pass: true });
        expect(nameOverflowClause(rows, false)).toEqual({ text: 'names over 3, subpixel 2, whole 2 (-40.25..0)', pass: true });
        // An integer cut that reads no overflow (the Range saw the truncated text) and an unread row fail; a subpixel row before its version is flagged early.
        expect(nameOverflowClause([row('Serilog', 0, { nameCut: true }), row('Dapper', undefined), row('Polly', 0.2)], true))
            .toEqual({ text: 'names over 1, subpixel 1, whole 0, integer only 1, not measurable 1 (Polly 0.2 early, Serilog 0 early)', pass: false });
        expect(nameOverflowClause([row('Serilog', -1, { nameCut: true })], false)).toEqual({ text: 'names over 0, subpixel 0, whole 0, integer only 1 (Serilog -1 early)', pass: false });
        expect(nameOverflowClause([], true)).toEqual({ text: 'names over 0, subpixel 0, whole 0', pass: true });
        // In the rules: DS-ROW-5 ends with the clause, pending; rows without the field print none.
        const pending = NAME_OVERFLOW_STATUS === 'hard' ? '' : ' (pending ' + NAME_OVERFLOW_STATUS.pending + ')';
        expect(lineOf('main-installed-single', layout({ rows: [row('Moq', -10, { compact: false, list: 'installed-list' })] }), 'DS-ROW-5@main-installed-single')?.value).toMatch(new RegExp('; names over 0, subpixel 0, whole 1 \\(-10\\.\\.-10\\)' + pending.replace(/[()]/g, '\\$&') + '$'));
        expect(lineOf('main-installed-single', layout({ rows: [row('Moq', undefined, { compact: false, list: 'installed-list' })] }), 'DS-ROW-5@main-installed-single')?.value).not.toContain('names over');
    });

    it('DS-ROW-5 reads a cut name fractionally: overflow above 0, else the integer cut (UX-P5.fix-37 step 2)', () => {
        const row = (name: string, overrides: Partial<RowFacts> = {}) => ({ list: 'sidebar-installed-list', compact: true, name, nameCut: false, nameEllipsis: true, authors: undefined, versionShown: false, versionCut: false, badgesShown: 0, badgesClipped: 0, actionsEnd: undefined, ...overrides }) as RowFacts;
        const line = (rows: RowFacts[]) => lineOf('sidebar-installed-deprecated', layout({ rows }), 'DS-ROW-5@sidebar-installed-deprecated');
        // A subpixel overflow the integer cut misses is cut, and counts in names cut.
        expect(nameIsCut(row('Newtonsoft.Json', { nameOverflow: 0.031 }))).toBe(true);
        expect(line([row('Newtonsoft.Json', { nameOverflow: 0.031 })])?.value).toMatch(/^1 rows, 1 names cut;/);
        // The same row before its version is cut before the version, and fails.
        const early = line([row('Newtonsoft.Json', { nameOverflow: 0.031, versionShown: true })]);
        expect(early?.value).toContain('cut before the version: Newtonsoft.Json');
        expect(early?.pass).toBe(false);
        // The name-to-badge clause counts it.
        expect(nameToBadgeClause([row('Newtonsoft.Json', { nameOverflow: 0.031, nameToBadge: { gap: 6, facts: 0 } })], false, 0.5)).toEqual({ text: 'name-to-badge 1 rows, wide 0', pass: true });
        // An integer cut that reads no overflow is not cut by the helper, and the line fails through integer only.
        expect(nameIsCut(row('Serilog', { nameCut: true, nameOverflow: 0 }))).toBe(false);
        const integerOnly = line([row('Serilog', { nameCut: true, nameOverflow: 0 })]);
        expect(integerOnly?.value).toContain('integer only 1');
        expect(integerOnly?.pass).toBe(false);
        // A row without the reading falls back to the integer cut.
        expect(nameIsCut(row('Polly', { nameCut: true }))).toBe(true);
        expect(nameIsCut(row('Polly'))).toBe(false);
    });

    it('PF-3a: separated authors that fill their room are ellipsized, 4 px short of it are cut (UX-P3.fix-14)', () => {
        const authorsRow = (width: number) => ({ list: 'installed-list', compact: false, name: 'Dapper', nameCut: false, nameEllipsis: true, authors: { width, need: 266, room: 178 }, versionShown: true, versionCut: false, badgesShown: 0, badgesClipped: 0, actionsEnd: undefined }) as RowFacts;
        expect(lineOf('main-installed-single', layout({ rows: [authorsRow(178)] }), 'PF-3a@main-installed-single')).toMatchObject({ value: '1 authors, none cut; 1 wider than its line, ellipsized (Dapper 266 > 178)', pass: true });
        expect(lineOf('main-installed-single', layout({ rows: [authorsRow(174)] }), 'PF-3a@main-installed-single')).toMatchObject({ value: expect.stringContaining('cut: Dapper (174 of 178)'), pass: false });
    });

    it('reads the main split below and above the sum of both pane minimums, and the main placeholder from 400 (DS-OVERFLOW-5, DS-OVERFLOW-2, UX-P3.fix-15)', () => {
        const base = { listMin: 170, detailsMin: 220, line: 1 };
        // Today's tree (9bb2976): at a 220 px panel the list keeps 170 and the details pane is squeezed to 49 beside the sash.
        const today = { ...base, panel: 220, list: 170, details: 49, sash: true };
        expect(splitClause(today)).toEqual({ text: 'split: panel 220 < 391, list 170, details 49, sash shown', pass: false });
        expect(splitClause({ ...base, panel: 220, list: 220, details: undefined, sash: false })).toEqual({ text: 'split: details not shown (panel 220 < 391), list 220', pass: true });
        expect(splitClause({ ...base, panel: 400, list: 172, details: 227, sash: true })).toEqual({ text: 'split: list 172, details 227', pass: true });
        expect(splitClause({ ...base, panel: 400, list: 172, details: undefined, sash: false }).pass).toBe(false);
        // The sash rules pass only where the sash is hidden by design.
        expect(sashNotShown({ ...base, panel: 220, list: 220, details: undefined, sash: false })).toEqual({ value: 'sash not shown (panel below 391)', pass: true });
        expect(sashNotShown({ ...base, panel: 400, list: 400, details: undefined, sash: false })).toBeUndefined();
        expect(sashNotShown(undefined)).toBeUndefined();
        // DS-INSET-4's declared pass: only while the details pane is hidden below the floor (ruling on the DO 6 stop).
        expect(detailsNotShown({ ...base, panel: 220, list: 220, details: undefined, sash: false })).toEqual({ value: 'details not shown (panel below 391)', pass: true });
        expect(detailsNotShown(today)).toBeUndefined();
        expect(detailsNotShown({ ...base, panel: 400, list: 400, details: undefined, sash: false })).toBeUndefined();
        const facts = (overrides: Record<string, unknown>, width = 1200) => ({ ...layout({ endOfP0: { ...layout().endOfP0, fonts: { root: 'sans', others: [] }, ...overrides } as Layout['endOfP0'] }), width });
        const splitSuffix = SPLIT_STATUS === 'hard' ? '' : ' (pending ' + SPLIT_STATUS.pending + ')';
        expect(lineOf('main-installed-single', facts({ splitFit: today }, 220), 'DS-OVERFLOW-5@main-installed-single/split'))
            .toMatchObject({ value: 'split: panel 220 < 391, list 170, details 49, sash shown' + splitSuffix, pass: SPLIT_STATUS !== 'hard' });
        expect(lineOf('main-installed-single', facts({ splitFit: { ...today, list: 220, details: undefined, sash: false }, sashes: [] }, 220), 'DS-DIVIDER-6@main-installed-single/sash'))
            .toMatchObject({ value: 'sash not shown (panel below 391)', pass: true });
        const hidden = { ...today, list: 220, details: undefined, sash: false };
        expect(lineOf('main-installed-single', facts({ splitFit: hidden, detailsHeader: undefined, detailsEmpty: undefined }, 220), 'DS-INSET-4@main-installed-single'))
            .toMatchObject({ value: 'details not shown (panel below 391)', pass: true });
        expect(lineOf('main-installed-single', facts({ splitFit: { ...hidden, panel: 400, list: 400 }, detailsHeader: undefined, detailsEmpty: undefined }, 400), 'DS-INSET-4@main-installed-single')?.value)
            .toMatch(/^not measurable/);
        expect(lineOf('main-installed-single', facts({ splitFit: today, detailsHeader: undefined, detailsEmpty: undefined }, 220), 'DS-INSET-4@main-installed-single')?.value)
            .toMatch(/^not measurable/);
        // Today's main copy at 400 does not fit its box; a box holding text shows no placeholder.
        const cells = (fit: Record<string, unknown>) => ({ ...layout().endOfP0.stateCells, placeholderFit: fit });
        const placeholderSuffix = MAIN_PLACEHOLDER_STATUS === 'hard' ? '' : ' (pending ' + MAIN_PLACEHOLDER_STATUS.pending + ')';
        const long = { text: 'Search packages, or filter: @installed, @updates, @vulnerable', width: 372.4, room: 340, main: true, empty: true };
        expect(lineOf('main-installed-single', facts({ stateCells: cells(long) }, 400), 'DS-OVERFLOW-2@main-installed-single/placeholder'))
            .toMatchObject({ value: 'placeholder "Search packages, or filter: @installed, @updates, @vulnerable" 372.4 of 340 px' + placeholderSuffix, pass: MAIN_PLACEHOLDER_STATUS !== 'hard' });
        expect(lineOf('main-installed-single', facts({ stateCells: cells({ ...long, text: 'Search or @', width: 164 }) }, 220), 'DS-OVERFLOW-2@main-installed-single/placeholder'))
            .toMatchObject({ value: 'placeholder "Search or @" 164 of 340 px (printed at 220)' + placeholderSuffix, pass: true });
        expect(lineOf('main-installed-details', facts({ stateCells: cells({ ...long, empty: false }) }), 'DS-OVERFLOW-2@main-installed-details/placeholder')).toMatchObject({ value: 'placeholder not shown (the box holds text)', pass: true });
    });

    it('reads the facts rows\' pitch and a comfortable row\'s badge gaps (DS-ALIGN-2, DS-ROW-1, UX-P3.12)', () => {
        // Today's tree (2d75894): the facts rows 4 px apart, the Authors row 1 px shorter with its Verified mark 2 px high.
        const today: FactBlock = { heights: [18, 19.2, 18.2, 18.2], oneLine: [true, true, true, true], gaps: [4, 4, 4], pitches: [22, 23.2, 22.2], marks: [{ centre: 30, line: 32 }] };
        expect(factsPitchClause([today])).toEqual({ text: 'rows 4: one-line height 18, 18.2 ×2, 19.2, spread 1.2; gap 4 ×3; pitch 22, 22.2, 23.2; marks off by -2', pass: false });
        const fixed: FactBlock = { heights: [18.2, 18.2, 18.2, 36.4], oneLine: [true, true, true, false], gaps: [6, 6, 6], pitches: [24.2, 24.2, 24.2], marks: [{ centre: 33.1, line: 33.1 }] };
        expect(factsPitchClause([fixed])).toEqual({ text: 'rows 4: one-line height 18.2 ×3, spread 0; gap 6 ×3; pitch 24.2 ×3; marks 1 centred', pass: true });
        // Today's badges: 6 px from the name (the line's gap), 4 px between pills.
        expect(badgeGapClause([{ badgeGaps: { name: 6, pills: [4] } }, { badgeGaps: { name: 6, pills: [] } }, {}])).toEqual({ text: 'badges: name gap 6 ×2, pill gap 4', pass: false });
        expect(badgeGapClause([{ badgeGaps: { name: 8, pills: [4, 4] } }])).toEqual({ text: 'badges: name gap 8, pill gap 4 ×2', pass: true });
        expect(badgeGapClause([{}])).toBeUndefined();
        expect(ALIGN_2_STATUS === 'hard' || ALIGN_2_STATUS.pending === 'P3.12').toBe(true);
        expect(BADGE_GAP_STATUS === 'hard' || BADGE_GAP_STATUS.pending === 'P3.12').toBe(true);
    });

    it('reads the sidebar\'s sash (hard since P3.fix-9) with a declared pass for one pane, and the vertical sash\'s second height as its own part (DS-DIVIDER-6, DS-COLOR-5, UX-P3.fix-9)', () => {
        expect(sidebarSashNotShown(1)).toEqual({ value: 'sash not shown (one pane)', pass: true });
        expect(sidebarSashNotShown(2)).toBeUndefined();
        expect(sidebarSashNotShown(undefined)).toBeUndefined();
        const hit = (name: string, ok: boolean) => ({ name, hit: ok ? '.nuiget-sash' : '[section-header-updates]', ok });
        expect(secondYText([hit('line -1 @tabs', true), hit('line +1 @tabs', true), hit('line -1 @banner', true), hit('line +1 @banner', true)])).toEqual({ text: 'second y: @tabs 2/2, @banner 2/2', pass: true });
        expect(secondYText([hit('line -1 @tabs', true), hit('line +1 @tabs', false)])).toEqual({ text: 'second y: @tabs 1/2 (missed line +1 @tabs on [section-header-updates])', pass: false });
        expect(secondYText([])).toEqual({ text: '', pass: true });
        const sash = (hits: SashHit[], secondHits: Array<{ name: string; hit: string; ok: boolean }> = []) => ({ thickness: 1, background: 'rgb(43, 43, 43)', band: { width: 4, background: 'rgba(0, 0, 0, 0)', delay: '0s' }, gap: 1, focused: false, outlineFocus: false, hits, secondHits });
        const facts = (overrides: Record<string, unknown>) => layout({ endOfP0: { ...layout().endOfP0, ...overrides } as Layout['endOfP0'] });
        const sidebarSuffix = SIDEBAR_SASH_STATUS === 'hard' ? '' : ' (pending ' + SIDEBAR_SASH_STATUS.pending + ')';
        // A sidebar sash whose line +1 reads the Updates header fails (the assertions follow the status: while pending it printed and passed).
        const missed = lineOf('sidebar-sections', facts({ sashes: [sash([hit('line -1', true), { name: 'line +1', hit: '[section-header-updates]', ok: false }])], sidebarPanes: 2 }), 'DS-DIVIDER-6@sidebar-sections/sash');
        expect(missed?.value).toBe('sash 1 px in rgb(43, 43, 43); band 4 px in rgba(0, 0, 0, 0), delay 0s; gap 1; hits 1/2 (missed line +1 on [section-header-updates])' + sidebarSuffix);
        expect(missed?.pass).toBe(SIDEBAR_SASH_STATUS !== 'hard');
        // UX-P3.fix-19: a missed horizontal hit prints its point and the rectangles it read, and the line the last row's distance.
        const flush = { ...sash([
            { name: 'last row -3', hit: '.nuiget-sash', ok: false, at: { x: 150, y: 368 }, rowTop: 349, rowBottom: 371, listBottom: 370.5, lineTop: 370.5, lineBottom: 371.5 },
            { name: 'pane -3', hit: '.nuiget-sash', ok: false, at: { x: 150, y: 367.5 } },
        ]), lastRowGap: -0.5 };
        const flushLine = lineOf('sidebar-sections', facts({ sashes: [flush], sidebarPanes: 2 }), 'DS-DIVIDER-6@sidebar-sections/sash');
        expect(flushLine?.value).toBe('sash 1 px in rgb(43, 43, 43); band 4 px in rgba(0, 0, 0, 0), delay 0s; gap 1; hits 0/2 (missed last row -3 on .nuiget-sash at 150,368 (row 349–371, list bottom 370.5, line 370.5–371.5), pane -3 on .nuiget-sash at 150,367.5); last row -0.5 above the line' + sidebarSuffix);
        expect(flushLine?.pass).toBe(SIDEBAR_SASH_STATUS !== 'hard');
        expect(lineOf('sidebar-sections', facts({ sashes: [{ ...sash([hit('line -1', true), hit('pane -3', true)]), lastRowGap: 14 }], sidebarPanes: 2 }), 'DS-DIVIDER-6@sidebar-sections/sash')?.value)
            .toBe('sash 1 px in rgb(43, 43, 43); band 4 px in rgba(0, 0, 0, 0), delay 0s; gap 1; hits 2/2; last row 14 above the line' + sidebarSuffix);
        expect(lineOf('sidebar-sections', facts({ sashes: [], sidebarPanes: 1 }), 'DS-DIVIDER-6@sidebar-sections/sash')).toMatchObject({ value: 'sash not shown (one pane)', pass: true });
        expect(lineOf('sidebar-sections', facts({ sashes: [], sidebarPanes: 1 }), 'DS-COLOR-5@sidebar-sections/sash')).toMatchObject({ value: 'sash not shown (one pane)', pass: true });
        expect(lineOf('sidebar-sections', facts({ sashes: [], sidebarPanes: 2 }), 'DS-DIVIDER-6@sidebar-sections/sash')?.value).toMatch(/^not measurable/);
        // The main sash's second height prints after the existing part, and a miss there fails it (the assertions follow the status).
        const secondSuffix = SASH_SECOND_Y_STATUS === 'hard' ? '' : ' (pending ' + SASH_SECOND_Y_STATUS.pending + ')';
        const main = lineOf('main-installed-single', facts({ sashes: [sash([hit('line -1', true), hit('line +1', true)], [hit('line -1 @tabs', true), hit('line +1 @tabs', false)])] }), 'DS-DIVIDER-6@main-installed-single/sash');
        expect(main?.value).toBe('sash 1 px in rgb(43, 43, 43); band 4 px in rgba(0, 0, 0, 0), delay 0s; gap 1; hits 2/2; second y: @tabs 1/2 (missed line +1 @tabs on [section-header-updates])' + secondSuffix);
        expect(main?.pass).toBe(SASH_SECOND_Y_STATUS !== 'hard');
    });

    it('DS-ICON-3 fallback clause: one img or one package tile per slot, the tile filling it in the tile token, the glyph 5/9 and centred (UX-P7.4d)', () => {
        const band = { left: 0, top: 100, right: 400, bottom: 172 };
        const tile = (overrides: Record<string, unknown> = {}, glyph: Record<string, unknown> = {}) => ({
            kind: 'tile', emptySrc: false, size: { w: 36, h: 36 },
            tile: { w: 36, h: 36, left: 0, top: 0, radius: '2px', bg: 'rgb(43, 43, 43)', ...overrides },
            glyph: { codicon: 'package', count: 1, w: 20, h: 20, dx: 0, dy: 0, colour: 'rgb(204, 204, 204)', outline: 'none', ...glyph },
        });
        const img = { kind: 'img', emptySrc: false, size: { w: 36, h: 36 } };
        const row = (slot: unknown) => ({
            list: 'installed-list', compact: false, band, painted: undefined, state: 'rest', icon: { left: 46, right: 82, w: 36, h: 36, centre: 136, radius: '2px', slot },
            nameLeft: 98, textCentre: 136, lines: 2, actions: 1,
        });
        const facts = (slots: unknown[], overrides: Record<string, unknown> = {}) => layout({ endOfP0: { ...layout().endOfP0, rows: slots.map(row), ...overrides } as Layout['endOfP0'] });
        const fallback = (state: string, built: Layout) => lineOf(state, built, `DS-ICON-3@${state}/fallback`);
        expect(fallback('main-installed-single', facts([img, tile()]))).toMatchObject({
            pass: true, status: 'hard',
            value: 'fallback 1 of 2 slots; glyph package 1; tile 36x36 (target 36x36), radius 2px 1, bg icon-tile 1; glyph 20x20 (target 20), centred 1, colour icon 1; empty 0; both 0',
        });
        // The 250 pane: the tile follows its 24 px slot and the glyph its 5/9, 13.33.
        expect(fallback('main-installed-single', facts([{ ...tile({ w: 24, h: 24 }, { w: 13.3, h: 13.3 }), size: { w: 24, h: 24 } }]))).toMatchObject({ pass: true });
        // A state that must show a tile in every slot (follow-up 1: by its reach, not by feed data) and shows none is not
        // measurable, never a vacuous pass; one with a slot that is not a tile fails; another state passes on its imgs alone.
        expect(fallback('main-browse-provisional', facts([img, img]))).toMatchObject({ pass: false, value: 'not measurable (fallback 0 of 2 slots in a state that must show a tile)' });
        expect(fallback('main-browse-provisional', facts([tile(), img]))).toMatchObject({ pass: false, value: expect.stringContaining('fallback 1 of 2 slots') });
        expect(fallback('main-browse-provisional', facts([tile(), tile()]))).toMatchObject({ pass: true });
        expect(fallback('main-installed-single', facts([img, img]))).toMatchObject({ pass: true });
        expect(fallback('main-installed-filter', facts([img, img]))).toMatchObject({ pass: true });
        // Each part of the tile and its glyph is read.
        expect(fallback('main-installed-single', facts([tile({ bg: 'rgb(30, 30, 30)' })]))).toMatchObject({ pass: false });
        expect(fallback('main-installed-single', facts([tile({ radius: '4px' })]))).toMatchObject({ pass: false });
        expect(fallback('main-installed-single', facts([tile({ w: 35 })]))).toMatchObject({ pass: false });
        expect(fallback('main-installed-single', facts([tile({}, { w: 16, h: 16 })]))).toMatchObject({ pass: false });
        expect(fallback('main-installed-single', facts([tile({}, { dx: 1 })]))).toMatchObject({ pass: false });
        expect(fallback('main-installed-single', facts([tile({}, { codicon: 'archive' })]))).toMatchObject({ pass: false });
        expect(fallback('main-installed-single', facts([tile({}, { colour: 'rgb(255, 255, 255)' })]))).toMatchObject({ pass: false });
        expect(fallback('main-installed-single', facts([tile({}, { outline: 'solid' })]))).toMatchObject({ pass: false });
        // An empty slot, two children or an img with no src fail.
        expect(fallback('main-installed-single', facts([tile(), { kind: 'empty', emptySrc: false, size: { w: 36, h: 36 } }]))).toMatchObject({ pass: false });
        expect(fallback('main-installed-single', facts([tile(), { kind: 'both', emptySrc: false, size: { w: 36, h: 36 } }]))).toMatchObject({ pass: false });
        expect(fallback('main-installed-single', facts([tile(), { ...img, emptySrc: true }]))).toMatchObject({ pass: false, value: expect.stringContaining('; empty src 1') });
        // A pane of 200 or less hides the slot, as DS-ICON-3 reads it.
        expect(fallback('main-installed-single', layout({ endOfP0: { ...layout().endOfP0, rows: [{ ...row(img), icon: undefined }], listPaneWidth: 140 } as Layout['endOfP0'] }))).toMatchObject({ pass: true, value: 'hidden (pane <= 200)' });
    });

    it('checks the rules registered at the end of P0 (UX-P0.13)', () => {
        const band = { left: 0, top: 100, right: 400, bottom: 172 };
        const row = (overrides: Record<string, unknown> = {}) => ({
            list: 'installed-list', compact: false, band, painted: undefined, state: 'rest', icon: { left: 46, right: 82, w: 36, h: 36, centre: 136, radius: '2px', slot: { kind: 'img', emptySrc: false, size: { w: 36, h: 36 } } },
            nameLeft: 98, textCentre: 136, lines: 2, actions: 1, ...overrides,
        });
        const facts = (overrides: Record<string, unknown>) => layout({ endOfP0: { ...layout().endOfP0, fonts: { root: 'sans', others: [] }, ...overrides } as Layout['endOfP0'] });
        const value = (state: string, built: Layout, name: string) => lineOf(state, built, name);
        // DS-ROW-1: icon 36, name 16 after it, centred, two lines (three in Browse).
        expect(value('main-installed-single', facts({ rows: [row()] }), 'DS-ROW-1@main-installed-single')).toMatchObject({ pass: true, status: 'hard' });
        expect(value('main-browse-results', facts({ rows: [row({ list: 'browse-list' })] }), 'DS-ROW-1@main-browse-results')).toMatchObject({ pass: false });
        expect(value('main-installed-single', facts({ rows: [row({ nameLeft: 94 })] }), 'DS-ROW-1@main-installed-single')).toMatchObject({ pass: false });
        // DS-ROW-2: one icon and name column.
        expect(value('main-transitive-expanded', facts({ rows: [row(), row({ nameLeft: 100 })] }), 'DS-ROW-2@main-transitive-expanded')).toMatchObject({ pass: false, value: 'icon left spread 0, name left spread 2 (2 rows)' });
        expect(value('main-transitive-expanded', facts({ rows: [row(), row()] }), 'DS-ROW-2@main-transitive-expanded')).toMatchObject({ pass: true });
        // A pane under the row breakpoint measures the name clause alone (DS-ROW-6, UX-P2.8a).
        const noIcon = (nameLeft: number) => row({ icon: undefined, nameLeft });
        expect(value('main-installed-single', facts({ rows: [noIcon(30), noIcon(30)] }), 'DS-ROW-2@main-installed-single')).toMatchObject({ pass: true, value: 'icon column hidden (DS-ROW-6), name left spread 0 (2 rows)' });
        expect(value('main-installed-single', facts({ rows: [noIcon(0), noIcon(100)] }), 'DS-ROW-2@main-installed-single')).toMatchObject({ pass: false });
        // Across views (UX-P3.2): a Browse row against the first row of main-installed-single, read from the run's reference.
        expect(ROW_LEFTS_REFERENCE).toBe('main-installed-single');
        expect(rowLeftsOf('main-installed-single', facts({ rows: [row({ compact: true }), row()] }))).toEqual({ state: 'main-installed-single', icon: 46, name: 98 });
        expect(rowLeftsOf('main-installed-single', facts({ rows: [] }))).toBeUndefined();
        const across = (built: Layout, reference: ChromeReference | undefined) => measureLines('main-browse-results', built, 'modern', {}, reference).find(line => line.name === 'DS-ROW-2@main-browse-results');
        const reference = (name: number): ChromeReference => ({ state: 'main-installed-single', chrome: {}, firstRow: undefined, rowLefts: { state: 'main-installed-single', icon: 46, name } });
        const browse = facts({ rows: [row({ list: 'browse-list' }), row({ list: 'browse-list' })] });
        expect(across(browse, reference(98))).toMatchObject({ pass: true, value: 'icon left spread 0, name left spread 0 (2 rows); against main-installed-single: icon 0, name 0' });
        expect(across(browse, reference(128))).toMatchObject({ pass: false, value: 'icon left spread 0, name left spread 0 (2 rows); against main-installed-single: icon 0, name -30' });
        expect(across(browse, undefined)).toMatchObject({ pass: false, value: expect.stringContaining('against main-installed-single: not measurable (no reference row)') });
        // One comfortable row (UX-P5.1a, design-advisor follow-up 1): read against the reference row instead of a spread.
        const oneRow = (built: Layout, reference: ChromeReference | undefined, state = 'main-installed-vulnerable') => measureLines(state, built, 'modern', {}, reference).find(line => line.name === `DS-ROW-2@${state}`);
        const single = facts({ rows: [row()] });
        expect(oneRow(single, reference(98))).toMatchObject({ pass: true, value: '1 row; against main-installed-single: icon 0, name 0' });
        expect(oneRow(single, reference(128))).toMatchObject({ pass: false, value: '1 row; against main-installed-single: icon 0, name -30' });
        expect(oneRow(single, undefined)).toMatchObject({ pass: false, value: '1 row; against main-installed-single: not measurable (no reference row)' });
        expect(oneRow(single, reference(98), 'main-installed-single')).toMatchObject({ pass: false, value: 'not measurable (fewer than 2 comfortable rows)' });
        // DS-ROW-3: the painted box of a selected row is the band.
        expect(value('main-installed-details', facts({ rows: [row({ state: 'current', painted: { ...band, left: 4, right: 396 } })] }), 'DS-ROW-3@main-installed-details')).toMatchObject({ pass: false, value: 'current painted 4 from the band' });
        expect(value('main-installed-hover', facts({ rows: [row({ state: 'hover', painted: band })] }), 'DS-ROW-3@main-installed-hover')).toMatchObject({ pass: true });
        // DS-ROW-6 and DS-ICON-3.
        expect(value('main-installed-single', facts({ rows: [row()], listPaneWidth: 240 }), 'DS-ROW-6@main-installed-single')).toMatchObject({ pass: false, value: 'pane 240: icon 36 (target 24); badges hidden ×0' });
        expect(value('main-installed-single', facts({ rows: [row()], listPaneWidth: 400 }), 'DS-ROW-6@main-installed-single')).toMatchObject({ pass: true });
        expect(value('main-installed-single', facts({ rows: [row({ icon: { left: 46, right: 70, w: 24, h: 24, centre: 136, radius: '2px', slot: { kind: 'img', emptySrc: false, size: { w: 24, h: 24 } } } })], listPaneWidth: 250 }), 'DS-ROW-6@main-installed-single')).toMatchObject({ pass: true });
        expect(value('main-installed-single', facts({ rows: [row()] }), 'DS-ICON-3@main-installed-single')).toMatchObject({ pass: true, value: '36×36 (target 36×36)' });
        expect(value('main-installed-single', facts({ rows: [row({ icon: { left: 46, right: 78, w: 32, h: 32, centre: 136, radius: '4px', slot: { kind: 'img', emptySrc: false, size: { w: 32, h: 32 } } } })] }), 'DS-ICON-3@main-installed-single'))
            .toMatchObject({ pass: false, value: '32×32 (target 36×36); radius 4px (target 2px)' });
        // UX-P2.3. DS-RADIUS-1 and DS-COLOR-6 on the text buttons.
        const button = (overrides: Record<string, unknown> = {}) => ({ height: 26, fontSize: '12px', lineHeight: '16px', padding: '4px 8px 4px 8px', radius: '4px', disabled: false, opacity: '1', hovered: false, secondary: false, background: 'rgba(0, 0, 0, 0)', ...overrides });
        const withButtons = (buttons: unknown[]) => layout({}, { buttons } as never);
        expect(lineOf('main-installed-single', withButtons([button()]), 'DS-RADIUS-1@main-installed-single')).toMatchObject({ pass: true, status: 'hard', value: 'buttons 4px (target 4px)' });
        expect(lineOf('main-installed-single', withButtons([button({ radius: '2px' })]), 'DS-RADIUS-1@main-installed-single')).toMatchObject({ pass: false });
        expect(lineOf('main-installed-single', withButtons([button({ disabled: true, opacity: '0.4' })]), 'DS-COLOR-6@main-installed-single/text-buttons')).toMatchObject({ pass: true, value: 'disabled 1: opacity 0.4 (target 0.4)' });
        expect(lineOf('main-installed-single', withButtons([button({ disabled: true })]), 'DS-COLOR-6@main-installed-single/text-buttons')).toMatchObject({ pass: false });
        expect(lineOf('main-installed-single', withButtons([]), 'DS-RADIUS-1@main-installed-single')).toMatchObject({ pass: false, value: 'not measurable (no control)' });
        const onlyInputs = (radius: string) => layout({}, { buttons: [], inputs: [{ kind: 'search', id: 'search-input', height: 26, radius }, { kind: 'select', id: 'project-selector', height: 26, radius }, { kind: 'field', id: 'url', height: 25, radius }] } as never);
        expect(lineOf('sidebar-sections', onlyInputs('4px'), 'DS-RADIUS-1@sidebar-sections')).toMatchObject({ pass: true, status: 'hard', value: 'search 4px; select 4px; field 4px (target 4px)' });
        expect(lineOf('sidebar-sections', onlyInputs('2px'), 'DS-RADIUS-1@sidebar-sections')).toMatchObject({ pass: false });
        // UX-P3.6: a field inside a layer is read against the layer's input radius.
        const layered = (radius: string) => layout({}, { buttons: [button()], inputs: [{ kind: 'field', id: 'add-source-url', height: 25, radius, inLayer: true }], layerInputRadius: '4px' } as never);
        expect(lineOf('main-sources-add', layered('4px'), 'DS-RADIUS-1@main-sources-add')).toMatchObject({ pass: true, status: 'hard', value: 'buttons 4px (target 4px); field-in-layer 4px (target 4px)' });
        expect(lineOf('main-sources-add', layered('6px'), 'DS-RADIUS-1@main-sources-add')).toMatchObject({ pass: false });
        // UX-P3.10 push E (design-advisor ruling of 2026-11-14, point 1): the scope reads the states that show a disabled icon button.
        expect(lineOf('sidebar-updates-nomatch', withButtons([]), 'DS-COLOR-6@sidebar-updates-nomatch/icon-buttons')).toMatchObject({ pass: false, status: 'hard', value: 'not measurable (no disabled icon button)' });
        const gone = layout({}, { iconButtons: [iconButton({ disabled: true, colour: 'rgb(90, 90, 90)' })] });
        expect(lineOf('sidebar-updates-nomatch', gone, 'DS-COLOR-6@sidebar-updates-nomatch/icon-buttons')).toMatchObject({ pass: true, value: 'disabled 1: colour rgb(90, 90, 90) (target disabledForeground)' });
        expect(lineOf('sidebar-updates-nomatch', layout({}, { iconButtons: [iconButton({ disabled: true })] }), 'DS-COLOR-6@sidebar-updates-nomatch/icon-buttons')).toMatchObject({ pass: false });
        expect(lineOf('main-installed-single', gone, 'DS-COLOR-6@main-installed-single/icon-buttons')).toBeUndefined();
        expect(lineOf('main-installed-single', withButtons([]), 'DS-COLOR-6@main-installed-single/text-buttons')).toMatchObject({ pass: false, value: 'not measurable (no disabled text button)' });
        expect(lineOf('main-installed-unfocused', withButtons([]), 'DS-COLOR-6@main-installed-unfocused/text-buttons')).toBeUndefined();
        // UX-P2.3b. DS-COLOR-7: a hovered secondary button takes the hover fill, not its rest.
        const hoverLine = (built: Layout) => lineOf('main-installed-toolbar-hover', built, 'DS-COLOR-7@main-installed-toolbar-hover/text-buttons');
        const hoverFacts = (background: string, hovered = true) => ({ ...layout({}, { buttons: [button({ hovered, secondary: true, background })] } as never), endOfP0: { ...layout().endOfP0, buttonSecondary: { hover: 'rgb(43, 43, 43)', rest: 'rgba(0, 0, 0, 0)' } } as Layout['endOfP0'] });
        expect(hoverLine(hoverFacts('rgb(43, 43, 43)'))).toMatchObject({ pass: true, status: 'hard', value: 'hovered secondary rgb(43, 43, 43) (target rgb(43, 43, 43), rest rgba(0, 0, 0, 0))' });
        expect(hoverLine(hoverFacts('rgba(0, 0, 0, 0)'))).toMatchObject({ pass: false });
        expect(hoverLine(hoverFacts('rgb(43, 43, 43)', false))).toMatchObject({ pass: false, value: 'not measurable (no hovered secondary button)' });
        expect(lineOf('main-installed-single', hoverFacts('rgb(43, 43, 43)'), 'DS-COLOR-7@main-installed-single/text-buttons')).toBeUndefined();
        // DS-COLOR-2's check-mark clause and DS-RADIUS-2's check box.
        const withCheck = (check: unknown) => { const built = facts({ rows: [row({ state: 'current', background: 'rgb(4, 57, 94)', listFocused: true, multi: true, radius: '4px', lineWidth: 0, focusPainted: 0, check })] }); return { ...built, heights: { ...built.heights, checkSelect: { fill: '#202020', border: '#cccccc' } } }; };
        expect(value('main-installed-details', withCheck({ fill: 'rgb(32, 32, 32)', border: 'rgb(204, 204, 204)' }), 'DS-COLOR-2@main-installed-details/rows')).toMatchObject({ pass: true, value: expect.stringContaining('check in checkbox.select*') });
        expect(value('main-installed-details', withCheck({ fill: 'rgb(49, 49, 49)', border: 'rgb(204, 204, 204)' }), 'DS-COLOR-2@main-installed-details/rows')).toMatchObject({ pass: false });
        expect(value('main-installed-details', withCheck(undefined), 'DS-COLOR-2@main-installed-details/rows')).toMatchObject({ pass: true });
        const offRow = facts({ rows: [row({ state: 'current', background: 'rgb(4, 57, 94)', listFocused: true, multi: true, radius: '4px', lineWidth: 0, focusPainted: 0, check: undefined, checkOff: true })] });
        expect(value('main-installed-details', offRow, 'DS-COLOR-2@main-installed-details/rows')).toMatchObject({ pass: true, value: expect.stringContaining('check off, not read for checkbox.select*') });
        const radiusFacts = (radius: string) => { const built = facts({ rows: [row({ radius: '4px', lineWidth: 0, focusPainted: 0 })], lookTokens: { '--nuiget-radius-row': '4px' } }); return { ...built, heights: { ...built.heights, checkBoxes: [{ width: 18, height: 18, radius, selected: undefined }] } }; };
        expect(value('main-installed-single', radiusFacts('3px'), 'DS-RADIUS-2@main-installed-single/rows')).toMatchObject({ pass: true, value: expect.stringContaining('check 3px (target 3px)') });
        expect(value('main-installed-single', radiusFacts('2px'), 'DS-RADIUS-2@main-installed-single/rows')).toMatchObject({ pass: false });
        const withActions = (radius: string) => { const built = radiusFacts('3px'); return { ...built, heights: { ...built.heights, iconButtons: [iconButton(), iconButton({ radius })] } }; };
        expect(value('main-installed-single', withActions('4px'), 'DS-RADIUS-2@main-installed-single/rows')).toMatchObject({ pass: true, value: expect.stringContaining('icon-button 4px ×2 (target 4px)') });
        expect(value('main-installed-single', withActions('6px'), 'DS-RADIUS-2@main-installed-single/rows')).toMatchObject({ pass: false });
        // UX-P2.2b. DS-COLOR-2: selection follows the list's focus; a bulk row stays inactive.
        const select = (state: string, background: string, listFocused: boolean, multi = true) => row({ state, background, listFocused, multi, radius: '4px', lineWidth: 0, focusPainted: 0 });
        expect(value('main-installed-details', facts({ rows: [select('current', 'rgb(4, 57, 94)', true)] }), 'DS-COLOR-2@main-installed-details/rows')).toMatchObject({ pass: true, status: 'hard' });
        expect(value('main-details-readme', facts({ rows: [select('current', 'rgb(4, 57, 94)', false)] }), 'DS-COLOR-2@main-details-readme/rows')).toMatchObject({ pass: false });
        expect(value('main-installed-unfocused', facts({ rows: [select('selected', 'rgb(55, 55, 61)', true)] }), 'DS-COLOR-2@main-installed-unfocused/rows')).toMatchObject({ pass: true });
        expect(value('main-installed-details', facts({ rows: [select('selected', 'rgb(4, 57, 94)', true, false)] }), 'DS-COLOR-2@main-installed-details/rows')).toMatchObject({ pass: true });
        expect(value('main-installed-unfocused', facts({ rows: [] }), 'DS-COLOR-2@main-installed-unfocused/rows')).toMatchObject({ pass: false, value: 'not measurable (no selected or current row)' });
        // DS-DIVIDER-1, DS-RADIUS-2, DS-COLOR-5 on the rows.
        const rest = select('rest', 'rgba(0, 0, 0, 0)', false);
        const tokens = { lookTokens: { '--nuiget-radius-row': '4px' } };
        expect(value('main-installed-single', facts({ rows: [rest] }), 'DS-DIVIDER-1@main-installed-single/rows')).toMatchObject({ pass: true, value: '0 of 1 rows with a line' });
        expect(value('main-installed-single', facts({ rows: [{ ...rest, lineWidth: 1 }] }), 'DS-DIVIDER-1@main-installed-single/rows')).toMatchObject({ pass: false });
        // UX-P3.8: a sidebar Browse list has no pane header; its rows alone keep "no line between rows".
        expect(value('sidebar-browse-results', facts({ rows: [rest, rest] }), 'DS-DIVIDER-1@sidebar-browse-results')).toMatchObject({ pass: true, value: 'no pane header (browse); rows 2 unlined' });
        expect(value('sidebar-browse-results', facts({ rows: [rest, { ...rest, lineWidth: 1 }] }), 'DS-DIVIDER-1@sidebar-browse-results')).toMatchObject({ pass: false, value: 'no pane header (browse); rows 2 lined 1' });
        expect(value('sidebar-sections', facts({ rows: [] }), 'DS-DIVIDER-1@sidebar-sections')).toMatchObject({ pass: false, value: 'not measurable (no pane header)' });
        expect(value('main-installed-single', facts({ rows: [rest], ...tokens }), 'DS-RADIUS-2@main-installed-single/rows')).toMatchObject({ pass: true });
        expect(value('main-installed-single', facts({ rows: [{ ...rest, radius: '0px' }], ...tokens }), 'DS-RADIUS-2@main-installed-single/rows')).toMatchObject({ pass: false });
        expect(value('main-installed-single', facts({ rows: [{ ...rest, icon: { left: 46, right: 82, w: 36, h: 36, centre: 136, radius: '4px', slot: { kind: 'img', emptySrc: false, size: { w: 36, h: 36 } } } }], ...tokens }), 'DS-RADIUS-2@main-installed-single/rows')).toMatchObject({ pass: false });
        expect(value('main-installed-single', facts({ rows: [rest] }), 'DS-COLOR-5@main-installed-single/rows')).toMatchObject({ pass: true });
        expect(value('main-installed-single', facts({ rows: [{ ...rest, focusPainted: 1 }] }), 'DS-COLOR-5@main-installed-single/rows')).toMatchObject({ pass: false });
        // UX-P2.fix-1: the roles that share focusBorder's colour in the theme are printed, never counted.
        expect(value('main-installed-single', facts({ rows: [rest], focusCoincides: ['badge-bg', 'link'] }), 'DS-COLOR-5@main-installed-single/rows')).toMatchObject({ pass: true, value: '0 elements of an unfocused row in focusBorder; coincides: badge-bg, link' });
        // DS-ROW-6 hides the label badges at most 250; DS-ROW-5 fails a clipped one above (UX-P2.2).
        const small = { left: 46, right: 70, w: 24, h: 24, centre: 136, radius: '2px', slot: { kind: 'img', emptySrc: false, size: { w: 24, h: 24 } } };
        const clipFacts = (badgesShown: number, badgesClipped: number) => ({ list: 'installed-list', compact: false, name: 'Newtonsoft.Json', nameCut: false, nameEllipsis: true, authors: undefined, versionShown: true, versionCut: false, badgesShown, badgesClipped, actionsEnd: undefined });
        const narrowHidden = { ...facts({ rows: [row({ icon: small })], listPaneWidth: 210 }), rows: [clipFacts(0, 0)] };
        expect(value('main-installed-single', narrowHidden, 'DS-ROW-6@main-installed-single')).toMatchObject({ pass: true, value: 'pane 210: icon 24 (target 24); badges hidden ×1' });
        // UX-P5.fix-47: from 251 to 380 the main line reads the widest slot and badge and the severity dropped beside a drawn badge.
        const severityFirst = (severityDropped: number, pane: number) => ({ ...facts({ rows: [row()], listPaneWidth: pane }), rows: [{ ...clipFacts(1, 0), badgesDropped: 1, severityDropped, badgeSlot: 98, badgeMax: 48.3 }] });
        expect(value('main-installed-single', severityFirst(0, 280), 'DS-ROW-6@main-installed-single')).toMatchObject({ pass: true, value: 'pane 280: icon 36 (target 36); badges shown 1; slot max 98; badge max 48.3; severity dropped 0' });
        expect(value('main-installed-single', severityFirst(1, 280), 'DS-ROW-6@main-installed-single')).toMatchObject({ pass: false, value: 'pane 280: icon 36 (target 36); badges shown 1; slot max 98; badge max 48.3; severity dropped 1' });
        expect(value('main-installed-single', severityFirst(1, 400), 'DS-ROW-6@main-installed-single')).toMatchObject({ pass: true, value: 'pane 400: icon 36 (target 36); badges shown 1; slot max 98; badge max 48.3' });
        expect(value('main-installed-single', narrowHidden, 'DS-ROW-5@main-installed-single')).toMatchObject({ pass: true, value: expect.stringMatching(/^1 rows, 0 names cut; badges clipped 0; version whole ×\d$/) });
        const narrowShown = { ...narrowHidden, rows: [clipFacts(1, 0)] };
        expect(value('main-installed-single', narrowShown, 'DS-ROW-6@main-installed-single')).toMatchObject({ pass: false });
        const wideClipped = { ...facts({ rows: [row()], listPaneWidth: 420 }), rows: [clipFacts(1, 1)] };
        expect(value('main-installed-single', wideClipped, 'DS-ROW-5@main-installed-single')).toMatchObject({ pass: false });
        // DS-ICON-3 follows the list pane: 24 at most 250, hidden at most 200 (UX-P2.2).
        expect(value('main-installed-single', facts({ rows: [row({ icon: { left: 46, right: 70, w: 24, h: 24, centre: 136, radius: '2px', slot: { kind: 'img', emptySrc: false, size: { w: 24, h: 24 } } } })], listPaneWidth: 210 }), 'DS-ICON-3@main-installed-single')).toMatchObject({ pass: true, value: '24×24 (target 24×24)' });
        expect(value('main-installed-single', facts({ rows: [row({ icon: undefined })], listPaneWidth: 140 }), 'DS-ICON-3@main-installed-single')).toMatchObject({ pass: true, value: 'hidden (pane ≤ 200)' });
        expect(value('main-installed-single', facts({ rows: [row({ icon: undefined })], listPaneWidth: 400 }), 'DS-ICON-3@main-installed-single')).toMatchObject({ pass: false });
        expect(value('main-installed-single', facts({ rows: [row()], listPaneWidth: 140 }), 'DS-ICON-3@main-installed-single')).toMatchObject({ pass: false, value: '36×36 (target none, pane ≤ 200)' });
        // DS-ROW-1's lines follow each row's list: a Browse row in a details state has three.
        expect(value('main-browse-details', facts({ rows: [row({ list: 'browse-list', lines: 3 })] }), 'DS-ROW-1@main-browse-details')).toMatchObject({ pass: true });
        // A scope with a state list prints nothing in another state; a scope without one follows the rule (UX-P2.2).
        expect(value('main-installed-single', facts({ rows: [row()] }), 'DS-INSET-3@main-installed-single/rows')).toBeUndefined();
        expect(value('main-installed-single', facts({ rows: [row()] }), 'DS-INSET-3@main-installed-single/headers')).toBeDefined();
        // DS-DENSITY-1 per surface.
        expect(lineOf('sidebar-sections', layout({}, { compactRows: [24, 24] }), 'DS-DENSITY-1@sidebar-sections')).toMatchObject({ pass: false, value: 'compact 24 ×2 (target 22)' });
        expect(lineOf('sidebar-sections', layout({}, { compactRows: [22, 22] }), 'DS-DENSITY-1@sidebar-sections')).toMatchObject({ pass: true });
        // DS-OVERFLOW-1, -3, -5.
        expect(value('main-installed-single', facts({ sideways: ['document 1300>1200'] }), 'DS-OVERFLOW-1@main-installed-single')).toMatchObject({ pass: false });
        expect(value('main-installed-single', facts({}), 'DS-OVERFLOW-1@main-installed-single')).toMatchObject({ pass: true, value: 'no sideways scroll' });
        const controls = (out: number, hidden: number, menu: boolean) => [{ container: 'toolbars', label: '[installed-toolbar]', out, hidden, menu, total: 3 }];
        expect(value('main-installed-single', facts({ controlsOut: controls(1, 1, false) }), 'DS-OVERFLOW-3@main-installed-single/toolbars'))
            .toMatchObject({ pass: false, value: '[installed-toolbar] 2/3 reachable, 1 hidden and no menu' });
        // A control hidden behind an overflow menu is reachable.
        expect(value('main-installed-single', facts({ controlsOut: controls(0, 1, true) }), 'DS-OVERFLOW-3@main-installed-single/toolbars'))
            .toMatchObject({ pass: true, value: '[installed-toolbar] 3/3 reachable, 1 hidden behind a menu' });
        expect(value('main-installed-details', facts({ minContent: { toolbar: { scroll: 320, client: 300 }, header: { scroll: 500, client: 600 } } }), 'DS-OVERFLOW-5@main-installed-details'))
            .toMatchObject({ pass: false, value: 'toolbar min-content 320 in 300; header min-content 500 in 600' });
        expect(value('main-installed-details', facts({ minContent: { toolbar: { scroll: 301, client: 301 }, header: { scroll: 600, client: 600 } } }), 'DS-OVERFLOW-5@main-installed-details')).toMatchObject({ pass: true });
        // DS-INSET-4 and DS-ALIGN-1 in the details pane.
        expect(value('main-installed-details', facts({ detailsHeader: { insets: { start: 20, end: 20, top: 20, bottom: 20 }, titleLeft: 620, tabLabelLeft: 620 } }), 'DS-INSET-4@main-installed-details')).toMatchObject({ pass: true, status: 'hard' });
        expect(value('main-installed-details', facts({ detailsHeader: { insets: { start: 16, end: 20, top: 20, bottom: 20 }, titleLeft: 620, tabLabelLeft: 620 } }), 'DS-INSET-4@main-installed-details')).toMatchObject({ pass: false });
        expect(value('main-installed-details', facts({ detailsHeader: { insets: { start: 20, end: 20, top: 20, bottom: 20 }, titleLeft: 620, tabLabelLeft: 632 } }), 'DS-INSET-4@main-installed-details')).toMatchObject({ pass: false });
        // UX-P3.3b: the transitive view has no tabs by design; a pane without a package reads its empty state's top inset.
        expect(value('main-transitive-details', facts({ detailsHeader: { insets: { start: 20, end: 20, top: 20, bottom: 20 }, titleLeft: 444, tabLabelLeft: undefined } }), 'DS-INSET-4@main-transitive-details'))
            .toMatchObject({ pass: true, value: 'header 20/20 20/20 (target 20); title 444, tab label absent (no tabs)' });
        expect(value('main-updates', facts({ detailsEmpty: { top: 20 } }), 'DS-INSET-4@main-updates')).toMatchObject({ pass: true, value: 'empty top 20 (target 20)', status: 'hard' });
        expect(value('main-updates', facts({ detailsEmpty: { top: 8 } }), 'DS-INSET-4@main-updates')).toMatchObject({ pass: false, value: 'empty top 8 (target 20)' });
        expect(value('main-updates', facts({}), 'DS-INSET-4@main-updates')).toMatchObject({ pass: false, value: expect.stringContaining('not measurable (no details header or empty state)') });
        // UX-P3.3b: DS-OVERFLOW-5 reads the toolbar and the header apart, and the sash's bounds against the two px minimums.
        const split = (width: number, min: number, max: number) => ({ width, sash: 4, min, max, listMin: 170, detailsMin: 220 });
        expect(value('main-browse-details', facts({ minContent: { toolbar: undefined, header: { scroll: 776, client: 776 } }, split: split(1200, 15, 81) }), 'DS-OVERFLOW-5@main-browse-details'))
            .toMatchObject({ pass: true, value: 'toolbar absent; header min-content 776 in 776; bounds 15%..81% (list 180 ≥ 170, details 224 ≥ 220)' });
        expect(value('main-installed-details', facts({ minContent: { toolbar: undefined, header: { scroll: 226, client: 226 } }, split: split(1200, 25, 75) }), 'DS-OVERFLOW-5@main-installed-details'))
            .toMatchObject({ pass: true });
        expect(value('main-installed-details', facts({ minContent: { toolbar: undefined, header: { scroll: 226, client: 226 } }, split: split(1200, 10, 90) }), 'DS-OVERFLOW-5@main-installed-details'))
            .toMatchObject({ pass: false, value: expect.stringContaining('bounds 10%..90% (list 120 ≥ 170, details 116 ≥ 220)') });
        expect(value('main-installed-details', facts({ minContent: { toolbar: undefined, header: { scroll: 100, client: 100 } }, split: split(300, 57, 57) }), 'DS-OVERFLOW-5@main-installed-details'))
            .toMatchObject({ pass: true, value: expect.stringContaining('bounds 57%..57% crossed, list at 171 (≥ 170)') });
        expect(value('main-installed-details', facts({ factLefts: [[700, 700, 712]] }), 'DS-ALIGN-1@main-installed-details')).toMatchObject({ pass: false, status: 'hard' });
        expect(value('main-installed-details', facts({ factLefts: [[700, 700], [640, 640]] }), 'DS-ALIGN-1@main-installed-details')).toMatchObject({ pass: true });
        expect(value('main-details-readme', facts({}), 'DS-ALIGN-1@main-details-readme')).toBeUndefined();
        // DS-COPY-2 (UX-P3.3a): no details label ends in ':', and "Author(s)" is never one.
        expect(value('main-installed-details', facts({ detailsLabels: ['Installed', 'Version', 'Version', 'Authors'] }), 'DS-COPY-2@main-installed-details'))
            .toMatchObject({ pass: true, value: 'labels 4: ok', status: 'hard' });
        expect(value('main-installed-details', facts({ detailsLabels: ['Installed:', 'Version'] }), 'DS-COPY-2@main-installed-details'))
            .toMatchObject({ pass: false, value: 'labels 2; off: "Installed:"' });
        expect(value('main-installed-details', facts({ detailsLabels: ['Version', 'Author(s)'] }), 'DS-COPY-2@main-installed-details'))
            .toMatchObject({ pass: false, value: 'labels 2; off: "Author(s)"' });
        expect(value('main-installed-details', facts({}), 'DS-COPY-2@main-installed-details')).toMatchObject({ pass: false, value: expect.stringContaining('not measurable (no label)') });
        // UX-P1.1: the font ramp and the two weights, hard; UX-P1.3: the look's tokens, hard.
        const text = (fontSize: number, fontWeight: number, header = false) => ({ fontSize, fontWeight, header });
        expect(value('main-installed-single', facts({ textStyles: [text(13, 600), text(11, 400)] }), 'DS-TYPE-2@main-installed-single')).toMatchObject({ pass: true, status: 'hard' });
        expect(value('main-installed-single', facts({ textStyles: [text(14.95, 600)] }), 'DS-TYPE-2@main-installed-single')).toMatchObject({ pass: false, value: 'off the ramp: 14.95' });
        // UX-P3.4 (design-advisor ruling of 2026-11-07): README headings are on the ramp; the README body is not read.
        expect(value('main-details-readme', facts({ textStyles: [text(13, 600)], readmeHeadings: [18, 18, 13, 26] }), 'DS-TYPE-2@main-details-readme'))
            .toMatchObject({ pass: true, status: 'hard', value: expect.stringMatching(/; readme headings 4 on the ramp$/) });
        expect(value('main-details-readme', facts({ textStyles: [text(13, 600)], readmeHeadings: [18.2, 18] }), 'DS-TYPE-2@main-details-readme'))
            .toMatchObject({ pass: false, value: expect.stringMatching(/; readme headings off the ramp: 18\.2$/) });
        expect(value('main-installed-single', facts({}), 'DS-TYPE-2@main-installed-single')).toMatchObject({ pass: false, value: expect.stringContaining('not measurable') });
        expect(value('main-installed-single', facts({ textStyles: [text(11, 700, true)] }), 'DS-TYPE-3@main-installed-single')).toMatchObject({ pass: true, status: 'hard' });
        expect(value('main-installed-single', facts({ textStyles: [text(11, 700, true)], dataLook: 'modern' }), 'DS-TYPE-3@main-installed-single')).toMatchObject({ pass: false });
        expect(value('main-installed-single', facts({ textStyles: [text(13, 700)] }), 'DS-TYPE-3@main-installed-single')).toMatchObject({ pass: false });
        expect(value('main-installed-details', facts({ textStyles: [text(13, 700)] }), 'DS-TYPE-3@main-installed-details')).toMatchObject({ pass: false, status: 'hard' });
        expect(value('main-installed-single', facts({ lookTokens: { '--nuiget-scrollbar-size': '10px' } }), 'DS-LOOK-1@main-installed-single')).toMatchObject({ pass: false, status: 'hard' });
        // UX-P1.4b: the Verified mark, 12 px in its role's colour (the 16 px clause dropped at UX-P3.3b); never a pass without one.
        const mark = (overrides: Record<string, unknown> = {}) => ({ w: 12, h: 12, colour: 'rgb(77, 170, 252)', ...overrides });
        expect(value('main-installed-details', facts({ verifiedMarks: [mark(), mark()], verifiedForeground: '#4daafc' }), 'DS-ICON-4@main-installed-details')).toMatchObject({ pass: true, status: 'hard' });
        expect(value('main-installed-details', facts({ verifiedMarks: [mark({ w: 16, h: 16 })], verifiedForeground: '#4daafc' }), 'DS-ICON-4@main-installed-details')).toMatchObject({ pass: false });
        expect(value('main-installed-details', facts({ verifiedMarks: [mark({ w: 14, h: 14 })], verifiedForeground: '#4daafc' }), 'DS-ICON-4@main-installed-details')).toMatchObject({ pass: false });
        expect(value('main-installed-details', facts({ verifiedMarks: [mark({ colour: 'rgb(0, 0, 0)' })], verifiedForeground: '#4daafc' }), 'DS-ICON-4@main-installed-details')).toMatchObject({ pass: false });
        expect(value('main-installed-details', facts({}), 'DS-ICON-4@main-installed-details')).toMatchObject({ pass: false, value: expect.stringContaining('not measurable') });
        // The five UX-P0.18 flipped.
        expect(value('main-installed-single', facts({ fonts: { root: 'sans', others: ['monospace'] } }), 'DS-TYPE-1@main-installed-single')).toMatchObject({ pass: false, status: 'hard' });
        expect(value('main-installed-single', facts({ fonts: { root: 'sans', others: [] } }), 'DS-TYPE-1@main-installed-single')).toMatchObject({ pass: true, value: 'one family' });
        expect(value('main-installed-single', facts({ rootLineHeight: 18.2 }), 'DS-TYPE-4@main-installed-single')).toMatchObject({ pass: true });
        expect(value('main-installed-single', facts({ rootLineHeight: 19 }), 'DS-TYPE-4@main-installed-single')).toMatchObject({ pass: false });
        // Compact rows by their computed line-height, within the rule's 0.5.
        expect(value('sidebar-sections', facts({ rootLineHeight: 18.2, compactLineHeights: [22.4, 22] }), 'DS-TYPE-4@sidebar-sections')).toMatchObject({ pass: true });
        expect(value('sidebar-sections', facts({ rootLineHeight: 18.2, compactLineHeights: [18.2] }), 'DS-TYPE-4@sidebar-sections'))
            .toMatchObject({ pass: false, value: 'line height 18.2 (target 18.2); compact rows 18.2 (target 22)' });
        const meta = (fontSize: number, colour = 'rgb(157, 157, 157)') => [{ kind: 'meta', fontSize, colour, selected: false }];
        expect(value('main-installed-single', facts({ metaText: meta(11), descriptionForeground: '#9d9d9d' }), 'DS-TYPE-6@main-installed-single')).toMatchObject({ pass: true });
        expect(value('main-installed-single', facts({ metaText: meta(11.5), descriptionForeground: '#9d9d9d' }), 'DS-TYPE-6@main-installed-single')).toMatchObject({ pass: false });
        // The authors are the Extensions publisher's 11/600 (UX-P2.8a).
        const authors = (fontWeight: string) => [...meta(11), { kind: 'meta', fontSize: 11, colour: 'rgb(157, 157, 157)', selected: false, fontWeight, authors: true }];
        expect(value('main-installed-single', facts({ metaText: authors('600'), descriptionForeground: '#9d9d9d' }), 'DS-TYPE-6@main-installed-single'))
            .toMatchObject({ pass: true, value: 'meta 11 ×2 (target 11); 0 meta off descriptionForeground; hovered 0 in list.hoverForeground, 0 off; authors 600 (target 600)' });
        expect(value('main-installed-single', facts({ metaText: authors('400'), descriptionForeground: '#9d9d9d' }), 'DS-TYPE-6@main-installed-single')).toMatchObject({ pass: false });
        // The computed 11.05 of the run is within the rule's own 0.1.
        expect(value('main-installed-single', facts({ metaText: meta(11.05), descriptionForeground: '#9d9d9d' }), 'DS-TYPE-6@main-installed-single')).toMatchObject({ pass: true, status: 'hard' });
        expect(value('main-browse-details', facts({ metaText: [...meta(11), { kind: 'description', fontSize: 11.05, colour: 'rgb(157, 157, 157)', selected: false }], descriptionForeground: '#9d9d9d' }), 'DS-TYPE-6@main-browse-details'))
            .toMatchObject({ pass: false, status: 'hard' });
        expect(value('main-installed-unsupported', facts({ copyEnds: [{ kind: 'banner', text: 'Unsupported project: requires .NET SDK 10 or newer' }] }), 'DS-COPY-3@main-installed-unsupported'))
            .toMatchObject({ pass: false, status: 'hard' });
        // UX-P4.6 (design-advisor follow-up ruling of 2026-11-18): a hovered row's metadata is list.hoverForeground, asserted;
        // a hovered text in descriptionForeground fails; a hovered and selected one is not read for colour.
        const hoverText = (colour: string, selected = false) => ({ kind: 'meta' as const, fontSize: 11, colour, selected, hovered: true });
        expect(value('main-installed-hover', facts({ metaText: [...meta(11), hoverText('rgb(204, 204, 204)')], descriptionForeground: '#9d9d9d', listHoverForeground: 'rgb(204, 204, 204)' }), 'DS-TYPE-6@main-installed-hover'))
            .toMatchObject({ pass: true, value: expect.stringContaining('hovered 1 in list.hoverForeground, 0 off') });
        expect(value('main-installed-hover', facts({ metaText: [...meta(11), hoverText('rgb(157, 157, 157)')], descriptionForeground: '#9d9d9d', listHoverForeground: 'rgb(204, 204, 204)' }), 'DS-TYPE-6@main-installed-hover'))
            .toMatchObject({ pass: false, value: expect.stringContaining('hovered 1 in list.hoverForeground, 1 off') });
        expect(value('main-installed-hover', facts({ metaText: [...meta(11), hoverText('rgb(255, 255, 255)', true)], descriptionForeground: '#9d9d9d', listHoverForeground: 'rgb(204, 204, 204)' }), 'DS-TYPE-6@main-installed-hover'))
            .toMatchObject({ pass: true, value: expect.stringContaining('hovered 0 in list.hoverForeground, 0 off') });
        expect(value('main-installed-single', facts({ metaText: meta(11, 'rgb(204, 204, 204)'), descriptionForeground: '#9d9d9d' }), 'DS-TYPE-6@main-installed-single'))
            .toMatchObject({ pass: false, value: 'meta 11 (target 11); 1 meta off descriptionForeground; hovered 0 in list.hoverForeground, 0 off' });
        expect(value('main-installed-hover', facts({ rows: [row({ actions: 4 })] }), 'DS-ROW-4@main-installed-hover')).toMatchObject({ pass: false });
        expect(value('main-installed-hover', facts({ rows: [row({ actions: 3 })] }), 'DS-ROW-4@main-installed-hover')).toMatchObject({ pass: true });
        expect(value('main-installed-empty', facts({ copyEnds: [{ kind: 'empty', text: 'No packages installed' }] }), 'DS-COPY-3@main-installed-empty')).toMatchObject({ pass: false, value: 'no full stop: empty "No packages installed"' });
        expect(value('main-installed-empty', facts({ copyEnds: [{ kind: 'empty', text: 'No packages installed.' }] }), 'DS-COPY-3@main-installed-empty')).toMatchObject({ pass: true });
        expect(value('main-installed-single', facts({}), 'DS-COPY-3@main-installed-single')).toBeUndefined();
        // UX-P2.8b: a message leaf is read in All Projects, and "unresolved" has no subject.
        expect(value('main-installed-all', facts({ copyEnds: [{ kind: 'leaf', text: 'Unsupported project: requires .NET SDK 10 or newer.' }] }), 'DS-COPY-3@main-installed-all')).toMatchObject({ pass: true });
        expect(value('main-installed-unresolved', facts({}), 'DS-COPY-3@main-installed-unresolved')).toBeUndefined();
        // UX-P3.fix-21: the side bar's All Projects leaves are read in the pinned cells; the unpinned tree has no subject, and a pinned cell
        // without its leaves still fails loudly.
        expect(value('sidebar-all-projects', facts({}), 'DS-COPY-3@sidebar-all-projects')).toBeUndefined();
        const leaves = facts({ copyEnds: [{ kind: 'leaf', text: 'No packages installed.' }, { kind: 'leaf', text: 'Unsupported project: requires .NET SDK 10 or newer.' }] });
        expect(value('sidebar-all-projects-tools', leaves, 'DS-COPY-3@sidebar-all-projects-tools')).toMatchObject({ pass: true, value: '2 end with a full stop' });
        expect(value('sidebar-all-projects-updates', leaves, 'DS-COPY-3@sidebar-all-projects-updates')).toMatchObject({ pass: true, value: '2 end with a full stop' });
        expect(value('sidebar-all-projects-tools', facts({}), 'DS-COPY-3@sidebar-all-projects-tools')).toMatchObject({ pass: false, value: 'not measurable (no empty state or banner)' });
    });

    it('leaves the group header unread in the cells with no list (UX-P2.8b; the Updates cells without a row, UX-P3.1b)', () => {
        const updatesNoList = ['main-updates-loading', 'main-updates-error', 'main-updates-empty', 'main-updates-empty-uptodate', 'main-updates-unavailable', 'main-browse-loading', 'main-browse-empty', 'main-browse-error'];
        // UX-P3.8 (design-advisor follow-up 2 of 2026-11-13): the sidebar's Browse cells have no pane header, three of them and the Installed pane's first load no row.
        const sidebarBrowse = ['sidebar-browse-results', 'sidebar-browse-hover', 'sidebar-browse-revalidating', 'sidebar-browse-provisional', 'sidebar-browse-loading-kept', 'sidebar-browse-empty', 'sidebar-browse-loading', 'sidebar-browse-error', 'sidebar-browse-unavailable'];
        const sidebarNoRow = ['sidebar-browse-loading', 'sidebar-browse-empty', 'sidebar-browse-error', 'sidebar-installed-loading', 'sidebar-updates-nomatch', 'sidebar-updates-loading'];
        for (const id of ['DS-HEIGHT-10', 'DS-TYPE-8', 'DS-HC-1']) {
            const definition = RULES.find(rule => rule.id === id)!;
            expect(definition.exceptStates, id).toEqual(['main-quicksearch-open', 'main-quicksearch-versions', 'main-quicksearch-loading', 'main-quicksearch-error', 'main-quicksearch-grouped', 'main-installed-loading', 'main-details-readonly', 'main-installed-error', ...updatesNoList, 'sidebar-filter', ...sidebarNoRow]); // UX-P3.7b: NO_BADGE_STATES (design-advisor follow-up 3); UX-P3.8: the sidebar cells with no row and no badge
            expect(appliesTo(definition, 'main-installed-revalidating'), id).toBe(true);
        }
        const inset = RULES.find(rule => rule.id === 'DS-INSET-3')!;
        expect(inset.exceptStates).toBeUndefined();
        const cells = (stateCells: Record<string, unknown>) => layout({ endOfP0: { ...layout().endOfP0, fonts: { root: 'sans', others: [] }, stateCells: { ...layout().endOfP0.stateCells, ...stateCells } } as Layout['endOfP0'] });
        expect(lineOf('main-installed-loading', cells({ skeletonRows: 3 }), 'DS-INSET-3@main-installed-loading/headers')).toMatchObject({ pass: true, value: 'no group header (no list)' });
        expect(lineOf('main-installed-loading', cells({ skeletonRows: 3 }), 'DS-INSET-2@main-installed-loading/headers')).toMatchObject({ pass: true, value: 'no group header (no list)' });
        expect(lineOf('main-installed-error', cells({ banners: [{ severity: 'error', glyphs: ['error'], buttons: 1, text: 'It failed.' }] }), 'DS-TYPE-5@main-installed-error/headers')).toMatchObject({ pass: true, value: 'no group header (no list)' });
        // UX-P5.3b (design-advisor follow-up 3, DO 2 and DO 6): and the Consolidate list, a main list with no group header.
        expect(RULES.find(rule => rule.id === 'DS-OVERFLOW-2')?.exceptStates).toEqual(['main-installed-loading', 'main-details-readonly', 'main-installed-error', ...updatesNoList, ...sidebarBrowse, 'main-consolidate']);
        // UX-P3.3b: and the flat Browse list (the UX-P3.2 form) for DS-GRID-2b.
        // UX-P5.3c (design-advisor follow-up 2): the Consolidate list beside its pane, the main-browse-details form.
        expect(RULES.find(rule => rule.id === 'DS-GRID-2b')?.exceptStates).toEqual(['main-installed-loading', 'main-details-readonly', 'main-installed-error', ...updatesNoList, 'main-browse-details', 'main-consolidate-details', ...sidebarBrowse, 'main-consolidate']);
        // UX-P3.8 follow-up 2: the remaining ruled lists, pinned so none widens (never sidebar-installed-loading where it has headers).
        const except = (id: string) => RULES.find(rule => rule.id === id)?.exceptStates;
        for (const id of ['DS-COPY-5', 'DS-HEIGHT-1', 'DS-TYPE-9']) {
            expect(except(id), id).toEqual(sidebarBrowse);
        }
        expect(except('DS-TYPE-5')).toEqual(['sidebar-browse-loading', 'sidebar-browse-empty', 'sidebar-browse-error']);
        expect(except('DS-DIVIDER-1')?.slice(-3)).toEqual(['sidebar-browse-loading', 'sidebar-browse-empty', 'sidebar-browse-error']);
        expect(except('DS-DIVIDER-1')).not.toContain('sidebar-installed-loading');
        expect(except('DS-DENSITY-1')?.slice(-6)).toEqual(sidebarNoRow);
        expect(except('DS-ROW-5')?.slice(-6)).toEqual(sidebarNoRow);
        expect(RULES.find(rule => rule.id === 'DS-HEIGHT-2')?.scopeExceptStates).toEqual({ sidebar: sidebarNoRow });
        expect(inset.scopeExceptStates).toEqual({ sidebar: ['sidebar-browse-results', 'sidebar-browse-revalidating', 'sidebar-browse-provisional', 'sidebar-browse-loading-kept', 'sidebar-browse-unavailable', 'sidebar-browse-loading', 'sidebar-browse-empty', 'sidebar-browse-error', 'sidebar-installed-loading', 'sidebar-updates-loading'] });
        // A list with no row and only its empty sentence has no group header either (the Updates tab of one project, UX-P3.1b).
        const empties = [{ textAlign: 'start', paddingLeft: 20, paddingRight: 20, gap: 8, buttons: 0, buttonWidth: undefined, width: 400 }];
        expect(lineOf('main-updates-empty', cells({ empties }), 'DS-INSET-3@main-updates-empty/headers')).toMatchObject({ pass: true, value: 'no group header (no list)' });
        expect(lineOf('main-updates-empty', cells({ empties }), 'DS-TYPE-5@main-updates-empty/headers')).toMatchObject({ pass: true, value: 'no group header (no list)' });
        // Keyed to the Updates cells: an Installed cell with an empty state that lost its group row still fails.
        expect(lineOf('main-installed-empty', cells({ empties }), 'DS-INSET-3@main-installed-empty/headers')).toMatchObject({ pass: false });
        expect(lineOf('main-installed-error', cells({ banners: [{ severity: 'error', glyphs: ['error'], buttons: 1, text: 'It failed.' }] }), 'DS-INSET-3@main-installed-error/headers')).toMatchObject({ pass: true });
        expect(lineOf('main-installed-single', cells({}), 'DS-INSET-3@main-installed-single/headers')).toMatchObject({ pass: false });
        expect(lineOf('main-installed-all', cells({ testIds: ['installed-provisional-unsupported.csproj', 'installed-unsupported-unsupported.csproj'] }), 'DS-STATE-1@main-installed-all')).toMatchObject({ pass: false, value: expect.stringContaining('missing: installed-empty-empty.csproj') });
    });

    it('reads a state cell on its own list, keyed by the state group: the Updates cells on updates-*, the Browse cells on browse-*, every other on installed-* (UX-P3.1b, UX-P3.2)', () => {
        expect(cellList('main-browse-loading')).toBe('browse');
        expect(cellList('main-quicksearch-open')).toBe('browse');
        expect(cellList('main-updates-loading')).toBe('updates');
        expect(cellList('main-updates-all')).toBe('updates');
        // UX-P5.3b: the Consolidate tab's own bar and list.
        expect(cellList('main-consolidate')).toBe('consolidate');
        // UX-P3.10 push B: the side bar's Updates pane.
        expect(cellList('sidebar-updates-loading')).toBe('sidebar-updates');
        // UX-P3.10 push C: the details facts' and the README's own cells; a stale selection reads the Installed list.
        expect(cellList('main-details-loading')).toBe('details');
        expect(cellList('main-readme-error')).toBe('readme');
        expect(cellList('main-details-readonly')).toBe('installed');
        expect(cellList('main-installed-loading')).toBe('installed');
        expect(cellList('sidebar-browse-loading')).toBe('sidebar-browse');
        expect(cellList('sidebar-installed-loading')).toBe('sidebar-installed');
        expect(COLLECT_LAYOUT).toContain('[data-testid="\' + cellList + \'-progress"]');
        expect(COLLECT_LAYOUT).toContain('[data-testid="\' + cellList + \'-list"]');
        expect(COLLECT_LAYOUT).not.toContain('installed-progress');
    });

    it('reads the quick-search popup: its radii, its rows and its group separators and labels (UX-P3.2)', () => {
        const popup = (overrides: Record<string, unknown> = {}) => layout({ endOfP0: { ...layout().endOfP0, fonts: { root: 'sans', others: [] }, popup: {
            radius: '8px', layerTarget: '8px', optionRadii: ['4px', '4px'], rowTarget: '4px', rowHeightTarget: '24px', optionHeights: [22, 22],
            groups: [{ width: 0, style: 'none', colour: 'rgb(0, 0, 0)' }, { width: 1, style: 'solid', colour: 'rgb(60, 60, 60)' }],
            labels: [{ transform: 'none', size: 11, colour: 'rgb(157, 157, 157)' }, { transform: 'none', size: 11, colour: 'rgb(157, 157, 157)' }],
            pickerBorder: 'rgb(60, 60, 60)', description: 'rgb(157, 157, 157)', ...overrides,
        } } as Layout['endOfP0'] });
        expect(lineOf('main-quicksearch-open', popup(), 'DS-RADIUS-2@main-quicksearch-open/popup')).toMatchObject({ pass: true, status: 'hard', value: 'layer 8, rows 4 ×2 (target layer 8, rows 4)' });
        expect(lineOf('main-quicksearch-open', popup({ radius: '2px' }), 'DS-RADIUS-2@main-quicksearch-open/popup')).toMatchObject({ pass: false });
        // The rows scope does not apply in a popup state; the popup scope applies in no list state.
        expect(lineOf('main-quicksearch-open', popup(), 'DS-RADIUS-2@main-quicksearch-open/rows')).toBeUndefined();
        expect(lineOf('main-browse-results', popup(), 'DS-RADIUS-2@main-browse-results/popup')).toBeUndefined();
        expect(lineOf('main-quicksearch-open', popup(), 'DS-HEIGHT-2@main-quicksearch-open/popup')).toMatchObject({ pass: true, status: 'hard' });
        expect(lineOf('main-quicksearch-open', popup({ optionHeights: [24] }), 'DS-HEIGHT-2@main-quicksearch-open/popup')).toMatchObject({ pass: false });
        expect(lineOf('main-quicksearch-grouped', popup(), 'DS-DIVIDER-3@main-quicksearch-grouped')).toMatchObject({ pass: true, value: 'labels 2 (text-transform none, 11px descriptionForeground); separators 1/1 pickerGroup.border' });
        expect(lineOf('main-quicksearch-grouped', popup({ labels: [{ transform: 'uppercase', size: 11, colour: 'rgb(157, 157, 157)' }, { transform: 'none', size: 11, colour: 'rgb(157, 157, 157)' }] }), 'DS-DIVIDER-3@main-quicksearch-grouped')).toMatchObject({ pass: false });
        expect(lineOf('main-quicksearch-grouped', popup({ groups: [{ width: 0, style: 'none', colour: 'rgb(0, 0, 0)' }, { width: 0, style: 'none', colour: 'rgb(0, 0, 0)' }] }), 'DS-DIVIDER-3@main-quicksearch-grouped')).toMatchObject({ pass: false });
        expect(lineOf('main-quicksearch-grouped', layout(), 'DS-DIVIDER-3@main-quicksearch-grouped')).toMatchObject({ pass: false });
        expect(lineOf('main-quicksearch-open', popup(), 'DS-DIVIDER-3@main-quicksearch-open')).toBeUndefined();
    });

    it('reads the open dialog: its layer radius, its shadow alone on the page, the black scrim and its footer\'s symmetry (UX-P3.5)', () => {
        const layers = {
            radius: '8px', radiusTarget: '8px', boxShadow: 'rgba(0, 0, 0, 0.36) 0px 2px 8px 0px', shadowColour: 'rgba(0, 0, 0, 0.36)', shadowed: [],
            scrim: 'rgba(0, 0, 0, 0.5)', surface: 'rgb(31, 31, 31)', footer: { left: 0, right: 0, top: 0, bottom: 0 },
        };
        const dialog = (overrides: Record<string, unknown> = {}) => layout({ endOfP0: { ...layout().endOfP0, fonts: { root: 'sans', others: [] }, layers: { ...layers, ...overrides } } as Layout['endOfP0'] });
        const state = 'main-installed-bulk-dialog';
        expect(lineOf(state, dialog(), `DS-RADIUS-2@${state}/layers`)).toMatchObject({ pass: true, status: 'hard', value: 'layer 8 (target 8)' });
        expect(lineOf(state, dialog({ radius: '4px' }), `DS-RADIUS-2@${state}/layers`)).toMatchObject({ pass: false, value: 'layer 4 (target 8)' });
        expect(lineOf(state, dialog(), `DS-DIVIDER-2@${state}/layers`)).toMatchObject({ pass: true, value: 'layer 0px 2px 8px 0px rgba(0, 0, 0, 0.36); page 0 shadowed; scroll shadows 0' });
        // UX-P3.fix-6 (follow-up 2): a scrolled list's own DS-SCROLL-2 shadow is counted beside the offenders and passes.
        expect(lineOf(state, dialog({ scrollShadows: ['[installed-list]'] }), `DS-DIVIDER-2@${state}/layers`)).toMatchObject({ pass: true, value: 'layer 0px 2px 8px 0px rgba(0, 0, 0, 0.36); page 0 shadowed; scroll shadows 1: [installed-list]' });
        expect(lineOf(state, dialog({ boxShadow: 'rgba(0, 0, 0, 0.36) 0px 0px 8px 0px' }), `DS-DIVIDER-2@${state}/layers`)).toMatchObject({ pass: false });
        expect(lineOf(state, dialog({ shadowed: ['.nuiget-row'] }), `DS-DIVIDER-2@${state}/layers`)).toMatchObject({ pass: false, value: expect.stringContaining('page 1 shadowed: .nuiget-row') });
        expect(lineOf(state, dialog({ shadowed: ['.nuiget-row'], scrollShadows: ['[installed-list]'] }), `DS-DIVIDER-2@${state}/layers`)).toMatchObject({ pass: false, value: expect.stringContaining('page 1 shadowed: .nuiget-row; scroll shadows 1') });
        // High contrast: the shadow token is transparent.
        expect(lineOf(state, dialog({ boxShadow: 'rgba(0, 0, 0, 0) 0px 2px 8px 0px', shadowColour: 'rgba(0, 0, 0, 0)' }), `DS-DIVIDER-2@${state}/layers`)).toMatchObject({ pass: true });
        expect(lineOf(state, dialog(), `DS-DIVIDER-5@${state}`)).toMatchObject({ pass: true, status: 'hard', value: 'scrim rgba(0, 0, 0, 0.5) over #1f1f1f → #101010 (not lighter)' });
        // Black at 50 % over black is equal: not lighter (dark high contrast).
        expect(lineOf(state, dialog({ surface: 'rgb(0, 0, 0)' }), `DS-DIVIDER-5@${state}`)).toMatchObject({ pass: true });
        expect(lineOf(state, dialog({ scrim: 'rgba(31, 31, 31, 0.6)' }), `DS-DIVIDER-5@${state}`)).toMatchObject({ pass: false });
        expect(lineOf(state, dialog(), `DS-INSET-2@${state}`)).toMatchObject({ pass: true, value: 'footer 0/0 0/0' });
        expect(lineOf(state, dialog({ footer: { left: 0, right: 8, top: 0, bottom: 0 } }), `DS-INSET-2@${state}`)).toMatchObject({ pass: false });
        expect(lineOf(state, layout(), `DS-DIVIDER-5@${state}`)).toMatchObject({ pass: false, value: expect.stringContaining('no open dialog') });
        // Outside the dialog states the rules print nothing.
        expect(lineOf('main-installed-single', dialog(), 'DS-DIVIDER-2@main-installed-single/layers')).toBeUndefined();
    });

    it('reads the outer frame\'s offset: anything but 0,0 fails the state (UX-P2.8b)', () => {
        expect(outerScrollVerdict(0, 0)).toEqual({ text: 'outer scroll 0,0', pass: true });
        expect(outerScrollVerdict(0, 5)).toEqual({ text: 'outer scroll 0,5', pass: false });
    });

    it('holds the Installed and Updates cells hard, with their later owners (UX-P2.8b, UX-P3.1b)', () => {
        const scopesOf = (id: string) => RULES.find(rule => rule.id === id)?.scopes;
        // UX-P3.6: the sources dialog's cells read pending for its reading run.
        // UX-P3.7d: the sidebar's All Projects Updates tree reads its two leaves (design-advisor ruling of 2026-11-08, DO 6).
        // UX-P3.10 push C: the details cells (follow-up 1, B), hard since UX-P3.10 push E.
        expect(scopesOf('DS-STATE-1')).toEqual({ 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', sources: 'hard', sidebar: 'hard', details: 'hard' });
        // UX-P5.3b: the Consolidate cell's marker, flipped hard at the item's closing (GOLDEN CLASS ruling, DO 3).
        expect(RULES.find(rule => rule.id === 'DS-STATE-1')?.pendingStates).toBeUndefined();
        // UX-P3.10 push C (follow-up 3, DO 7): DS-STATE-4 reads the details error cells only; UX-P5.fix-7 (design-advisor DO 6) adds the offline cell's warning.
        // UX-P5.2b (design-advisor DO 9): the deprecated cell's notice, and the clause `advisories` on the loaded details cell.
        expect(RULES.find(rule => rule.id === 'DS-STATE-4')?.scopeStates).toEqual({ details: ['main-details-error', 'main-readme-error', 'main-details-offline', 'main-details-deprecated'], advisories: ['main-installed-details'] });
        expect(scopesOf('DS-STATE-4')).toEqual({ 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', details: 'hard', sidebar: 'hard', sources: 'hard', advisories: 'hard' });
        for (const id of ['DS-STATE-2', 'DS-STATE-3', 'DS-COLOR-1']) {
            expect(scopesOf(id), id).toEqual({ 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', details: 'hard', sidebar: 'hard', sources: 'hard' });
        }
    });

    it('reads the Installed cells: markers, the bar, the welcome layout, the inline message and the colour roles (UX-P2.8b)', () => {
        const facts = (cells: Record<string, unknown>) => layout({ endOfP0: { ...layout().endOfP0, fonts: { root: 'sans', others: [] }, stateCells: { ...layout().endOfP0.stateCells, ...cells } } as Layout['endOfP0'] });
        const line = (state: string, cells: Record<string, unknown>, name: string) => lineOf(state, facts(cells), name);
        expect(line('main-installed-empty', { testIds: ['installed-empty'] }, 'DS-STATE-1@main-installed-empty')).toMatchObject({ pass: true, status: 'hard' });
        expect(line('main-installed-empty', {}, 'DS-STATE-1@main-installed-empty')).toMatchObject({ pass: false, value: 'present: none; missing: installed-empty' });
        expect(line('main-installed-loading', { testIds: ['installed-progress'], skeletonRows: 3 }, 'DS-STATE-1@main-installed-loading')).toMatchObject({ pass: true });
        expect(line('main-installed-loading', { testIds: ['installed-progress'], rows: 2 }, 'DS-STATE-1@main-installed-loading')).toMatchObject({ pass: false });
        expect(line('main-installed-unresolved', { disabledVersions: ['unresolved'] }, 'DS-STATE-1@main-installed-unresolved')).toMatchObject({ pass: true });
        // UX-P3.2: a first Browse search is the bar alone, no skeleton, until its found chunk (its first rows are main-browse-provisional, UX-P5.9a).
        expect(line('main-browse-loading', { testIds: ['browse-progress'] }, 'DS-STATE-1@main-browse-loading')).toMatchObject({ pass: true, value: 'present: browse-progress; missing: none' });
        // A popup error is a row of its own: no banner is asked of it (UX-P3.2).
        expect(line('main-quicksearch-error', { testIds: ['search-suggestions-error'] }, 'DS-STATE-1@main-quicksearch-error')).toMatchObject({ pass: true, value: 'present: search-suggestions-error; missing: none' });
        expect(line('main-browse-loading', { testIds: ['browse-progress'], rows: 2 }, 'DS-STATE-1@main-browse-loading')).toMatchObject({ pass: false });
        expect(line('main-browse-loading', { progressTop: 150, contentTop: undefined }, 'DS-STATE-2@main-browse-loading')).toMatchObject({ pass: true, value: 'bar at list top; skeleton rows 0, rows 0; rows 0 before the found chunk' });
        expect(line('main-browse-loading', { progressTop: 150, skeletonRows: 3 }, 'DS-STATE-2@main-browse-loading')).toMatchObject({ pass: false });
        expect(line('main-browse-loading', { progressTop: 150, rows: 1, contentTop: 150 }, 'DS-STATE-2@main-browse-loading')).toMatchObject({ pass: false });
        expect(line('main-installed-unresolved', { disabledVersions: [''] }, 'DS-STATE-1@main-installed-unresolved')).toMatchObject({ pass: false });
        expect(line('main-installed-single', {}, 'DS-STATE-1@main-installed-single')).toBeUndefined();

        expect(line('main-installed-revalidating', { progressTop: 150, contentTop: 150, rows: 4, listBusy: true }, 'DS-STATE-2@main-installed-revalidating')).toMatchObject({ pass: true, value: 'bar at list top; rows 4; aria-busy' });
        expect(line('main-installed-revalidating', { progressTop: 200, contentTop: 150, rows: 4, listBusy: true }, 'DS-STATE-2@main-installed-revalidating')).toMatchObject({ pass: false });
        expect(line('main-installed-loading', { progressTop: 149, contentTop: 150, skeletonRows: 3 }, 'DS-STATE-2@main-installed-loading')).toMatchObject({ pass: true });
        expect(line('main-installed-loading', { progressTop: 0, contentTop: 150, skeletonRows: 3 }, 'DS-STATE-2@main-installed-loading')).toMatchObject({ pass: false });
        expect(line('main-installed-loading', { progressTop: 152, contentTop: 150, skeletonRows: 3 }, 'DS-STATE-2@main-installed-loading')).toMatchObject({ pass: false });
        expect(line('main-installed-loading', {}, 'DS-STATE-2@main-installed-loading')).toMatchObject({ pass: false });

        // The `block` clause's suffix while it is pending (UX-P4.fix-12); the base text and verdict are the rule's own.
        const blockSuffix = EMPTY_BLOCK_STATUS === 'hard' ? '' : ' (pending ' + EMPTY_BLOCK_STATUS.pending + ')';
        const empty = { textAlign: 'start', paddingLeft: 20, paddingRight: 20, paddingTop: 8, paddingBottom: 8, gap: 8, buttons: 1, buttonWidth: 260, width: 300 };
        expect(line('main-installed-empty', { empties: [empty] }, 'DS-STATE-3@main-installed-empty')).toMatchObject({ pass: true, value: 'start, 20/20, 1 buttons, gap 8 (1); block 8/8' + blockSuffix });
        expect(line('main-installed-empty', { empties: [{ ...empty, textAlign: 'center' }] }, 'DS-STATE-3@main-installed-empty')).toMatchObject({ pass: false, value: 'text-align center; block 8/8' + blockSuffix });
        expect(line('main-installed-empty', { empties: [{ ...empty, buttonWidth: 200 }] }, 'DS-STATE-3@main-installed-empty')).toMatchObject({ pass: false, value: 'button 200 (target 260); block 8/8' + blockSuffix });
        // UX-P3.6: inside a dialog the empty state's inline padding is 0 and the dialog's 16 px inset carries it.
        const inDialog = { textAlign: 'start', paddingLeft: 0, paddingRight: 0, paddingTop: 8, paddingBottom: 8, gap: 8, buttons: 0, buttonWidth: undefined, width: 418, dialogInset: 16 };
        expect(line('main-sources-empty', { empties: [inDialog] }, 'DS-STATE-3@main-sources-empty')).toMatchObject({ pass: true, value: 'start, 0/0 in a dialog inset 16, 0 buttons, gap 8 (1); block 8/8 in a dialog' + blockSuffix });
        expect(line('main-sources-empty', { empties: [{ ...inDialog, paddingLeft: 20, paddingRight: 20 }] }, 'DS-STATE-3@main-sources-empty')).toMatchObject({ pass: false, value: 'padding 20/20 in a dialog inset 16 (target 0/0 in 16); block 8/8 in a dialog' + blockSuffix });
        // The sources rows count as rows under the bar.
        expect(line('main-sources-revalidating', { progressTop: 150, contentTop: 150, rows: 1, listBusy: true }, 'DS-STATE-2@main-sources-revalidating')).toMatchObject({ pass: true, value: 'bar at list top; rows 1; aria-busy' });

        const banner = { severity: 'warning', glyphs: ['warning'], buttons: 0, text: 'Unsupported project: too old.' };
        expect(line('main-installed-unsupported', { banners: [banner] }, 'DS-STATE-4@main-installed-unsupported')).toMatchObject({ pass: true });
        expect(line('main-installed-error', { banners: [{ ...banner, severity: 'error' }] }, 'DS-STATE-4@main-installed-error')).toMatchObject({ pass: false, value: 'glyphs warning on error' });
        expect(line('main-installed-unsupported', { banners: [{ ...banner, buttons: 2, text: 'No stop' }] }, 'DS-STATE-4@main-installed-unsupported')).toMatchObject({ pass: false, value: '2 buttons; no full stop: No stop' });

        const role = { role: 'progress', key: '--vscode-progressBar-background', actual: 'rgb(1, 2, 3)', expected: 'rgb(1, 2, 3)' };
        expect(line('main-installed-loading', { roles: [role] }, 'DS-COLOR-1@main-installed-loading')).toMatchObject({ pass: true, value: 'progress = --vscode-progressBar-background' });
        expect(line('main-installed-loading', { roles: [{ ...role, actual: 'rgb(9, 9, 9)' }] }, 'DS-COLOR-1@main-installed-loading')).toMatchObject({ pass: false });
    });


    it('reads a busy row: aria-busy, a 16 px spinner in the action\'s place and colour role, no action left and its "-ing" word or Queued (DS-STATE-6, UX-P4.fix-13, UX-P4.fix-15)', () => {
        const colours = layout().endOfP0.iconColours;
        const icon = colours.icon;
        const busy: NonNullable<Layout['endOfP0']['stateCells']['busyRows']>[number] = { testId: 'package-row-fluentvalidation', ariaBusy: true, glyph: { w: 16, h: 16 }, colour: icon, slotEnd: 6, glyphEnd: 9, centreDy: 0, actions: 0, status: 'Uninstalling' };
        expect(busyRowsVerdict([busy], colours, 1)).toEqual({ value: 'busy rows 1: package-row-fluentvalidation aria-busy; spinner 16×16 in the action slot (end 6, centre Δy 0; glyph end 9), colour icon.foreground; actions 0; status "Uninstalling"', pass: true });
        expect(busyRowsVerdict([{ ...busy, status: 'Queued' }], colours, 1).pass).toBe(true);
        expect(busyRowsVerdict([{ ...busy, status: 'Finishing' }], colours, 1).pass).toBe(true);
        // One red case per clause; the glyph stands 3 inside the slot's end, where the action's glyph stood (UX-P4.fix-15).
        expect(busyRowsVerdict([{ ...busy, glyphEnd: 30 }], colours, 1)).toMatchObject({ pass: false, value: expect.stringContaining('; off: glyph inset 24 (target 3)') });
        expect(busyRowsVerdict([{ ...busy, glyphEnd: 10 }], colours, 1)).toMatchObject({ pass: false, value: expect.stringContaining('; off: glyph inset 4 (target 3)') });
        // Ends rounded to 0.1 subtract to exactly 3 (9.3 − 6.3).
        expect(busyRowsVerdict([{ ...busy, slotEnd: 6.3, glyphEnd: 9.3 }], colours, 1).pass).toBe(true);
        // The colour is the role of the action the spinner replaced: the selection's icon colour on the current row of a focused list.
        const current = { ...busy, band: 'current', listFocused: true } as const;
        expect(busyRowsVerdict([{ ...current, colour: colours.active }], colours, 1)).toMatchObject({ pass: true, value: expect.stringContaining('colour list.activeSelectionIconForeground; actions 0') });
        expect(busyRowsVerdict([current], colours, 1)).toMatchObject({ pass: false, value: expect.stringContaining(`; off: colour ${icon} (expected list.activeSelectionIconForeground)`) });
        expect(busyRowsVerdict([{ ...busy, band: 'current', listFocused: false }], colours, 1).pass).toBe(true);
        const off = (changes: Partial<typeof busy>) => busyRowsVerdict([{ ...busy, ...changes }], colours, 1);
        expect(off({ ariaBusy: false })).toMatchObject({ pass: false, value: expect.stringContaining('; off: no aria-busy') });
        expect(off({ glyph: { w: 14, h: 14 } })).toMatchObject({ pass: false, value: expect.stringContaining('; off: glyph 14×14') });
        expect(off({ glyph: undefined })).toMatchObject({ pass: false, value: expect.stringContaining('; off: no spinner glyph') });
        expect(off({ slotEnd: 8 })).toMatchObject({ pass: false, value: expect.stringContaining('; off: slot end 8 (target 6)') });
        // The slot's end within 1 of 6, the glyph still 3 inside it.
        expect(off({ slotEnd: 7, glyphEnd: 10 }).pass).toBe(true);
        expect(off({ centreDy: 2 })).toMatchObject({ pass: false, value: expect.stringContaining('; off: centre Δy 2') });
        expect(off({ colour: 'rgb(1, 2, 3)' })).toMatchObject({ pass: false, value: expect.stringContaining('; off: colour rgb(1, 2, 3) (expected icon.foreground)') });
        expect(off({ actions: 1 })).toMatchObject({ pass: false, value: expect.stringContaining('; off: 1 action beside the spinner') });
        expect(off({ status: 'In progress' })).toMatchObject({ pass: false, value: expect.stringContaining('; off: status "In progress"') });
        expect(busyRowsVerdict([], colours, 1)).toEqual({ value: 'not measurable (no busy row)', pass: false });
    });

    it('holds a busy row\'s status word whole or not drawn, never cut on either axis; a compact row\'s is read out only (DS-STATE-6, UX-P7.fix-12)', () => {
        const colours = layout().endOfP0.iconColours;
        const busy: NonNullable<Layout['endOfP0']['stateCells']['busyRows']>[number] = { testId: 'package-row-fluentvalidation', ariaBusy: true, glyph: { w: 16, h: 16 }, colour: colours.icon, slotEnd: 6, glyphEnd: 9, centreDy: 0, actions: 0, status: 'Uninstalling' };
        const queued = { ...busy, testId: 'package-row-humanizer.core', status: 'Queued' };
        const main = BUSY_EXPECTED['main-installed-busy'];
        // Whole passes, and each row names its reading.
        expect(busyRowsVerdict([{ ...busy, statusFit: 'whole' }, { ...queued, statusFit: 'whole' }], colours, 1, main)).toMatchObject({ pass: true, value: expect.stringMatching(/status "Uninstalling" whole \| .*status "Queued" whole; words Uninstalling, Queued \(target Uninstalling, Queued\); status whole 2, gone 0, cut 0$/) });
        // Gone (wrapped past the facts line's one clipped line) passes: the word is not drawn, and stays in the description.
        expect(busyRowsVerdict([{ ...busy, statusFit: 'gone' }, { ...queued, statusFit: 'whole' }], colours, 1, main)).toMatchObject({ pass: true, value: expect.stringContaining('; status whole 1, gone 1, cut 0') });
        // A compact row's word is read out only.
        expect(busyRowsVerdict([{ ...busy, statusFit: 'hidden' }], colours, 1, BUSY_EXPECTED['sidebar-installed-busy'])).toMatchObject({ pass: true, value: expect.stringContaining('; status whole 0, gone 0, cut 0, hidden 1') });
        // Cut on the inline axis ("Up…") or a sliver of a second line fails, and so does a busy row with no status element.
        expect(busyRowsVerdict([{ ...busy, statusFit: 'cut' }, { ...queued, statusFit: 'whole' }], colours, 1, main)).toMatchObject({ pass: false, value: expect.stringContaining('status "Uninstalling" cut; off: status cut') });
        expect(busyRowsVerdict([{ ...busy, statusFit: 'cut' }], colours, 1).value).toContain('; status whole 0, gone 0, cut 1');
        expect(busyRowsVerdict([{ ...busy, statusFit: 'none' }], colours, 1)).toMatchObject({ pass: false, value: expect.stringContaining('; off: status not found') });
        // The clause alone: none read prints nothing; cut and none both count as cut.
        expect(busyStatusClause([undefined, undefined])).toEqual({ text: '', pass: true });
        expect(busyStatusClause(['whole', 'gone', 'hidden'])).toEqual({ text: 'status whole 1, gone 1, cut 0, hidden 1', pass: true });
        expect(busyStatusClause(['whole', 'cut', 'none'])).toEqual({ text: 'status whole 1, gone 0, cut 2', pass: false });
    });

    it('sets a separated part wrapped past its parts span apart from DS-ROW-5\'s line children and prints how many (DS-ROW-5, UX-P7.fix-12, UX-P7.fix-13)', () => {
        const row = (children: Array<{ name: string; sliced: boolean; plain: boolean; past?: boolean }>) => ({ list: 'installed-list', compact: false, name: 'FluentValidation', nameCut: false, nameEllipsis: true, authors: undefined, versionShown: true, versionCut: false, badgesShown: 0, badgesClipped: 0, actionsEnd: undefined, lineChildren: children }) as RowFacts;
        const version = { name: 'nuiget-row-version', sliced: false, plain: false };
        // A word past the line is neither inside nor sliced, and is counted.
        expect(rowLineClause([row([version, { name: 'nuiget-row-status', sliced: false, plain: false, past: true }])])).toEqual({ text: 'line children inside ×1, sliced 0, past the line 1', pass: true });
        // A child the collector did not set apart (only partly past, or a direct child of a line) is still judged.
        expect(rowLineClause([row([version, { name: 'nuiget-row-status', sliced: true, plain: false }])])).toEqual({ text: 'line children inside ×1, sliced 1 (FluentValidation nuiget-row-status)', pass: false });
        // No count printed when nothing was set apart: the clause reads as before.
        expect(rowLineClause([row([version])]).text).toBe('line children inside ×1, sliced 0');
    });

    it('DS-ROW-5\'s separated-parts clause: a drawn part is whole or cut with its full separator and one ellipsis, and the parts leave by rank (UX-P7.fix-13)', () => {
        type Part = NonNullable<RowFacts['separatedParts']>[number];
        const part = (name: 'meta' | 'authors' | 'status', overrides: Partial<Part> = {}): Part => ({ part: name, rank: name === 'status' ? 2 : name === 'authors' ? 1 : 0, drawn: true, width: 80, need: 27.2, cut: false, sliver: false, ...overrides });
        const row = (name: string, parts: Part[]) => ({ list: 'installed-list', compact: false, name, nameCut: false, nameEllipsis: true, authors: undefined, versionShown: true, versionCut: false, badgesShown: 0, badgesClipped: 0, actionsEnd: undefined, separatedParts: parts }) as RowFacts;
        // A whole part narrower than its need (a one-letter author) shows its full separator: not squeezed.
        expect(separatedPartsClause([row('Tiny', [part('authors', { width: 18, cut: false })])])).toEqual({ text: 'separated parts 1, squeezed 0, out of order 0', pass: true });
        // Cut at its need, within 0.5, passes; cut below it is squeezed (D1: FluentValidation's dot against its ellipsis).
        expect(separatedPartsClause([row('Dapper', [part('authors', { width: 26.8, cut: true })])]).pass).toBe(true);
        expect(separatedPartsClause([row('FluentValidation', [part('authors', { width: 14.6, cut: true }), part('status', { width: 80.5 })])]))
            .toEqual({ text: 'separated parts 2, squeezed 1, out of order 0 (FluentValidation authors 14.6 < 27.2)', pass: false });
        // A part wrapped away is not counted; the parts that leave by rank (meta first) pass.
        expect(separatedPartsClause([row('Serilog', [part('meta', { drawn: false }), part('authors'), part('status')])])).toEqual({ text: 'separated parts 2, squeezed 0, out of order 0', pass: true });
        // A drawn part past its clip box on the block axis is a sliver.
        expect(separatedPartsClause([row('Polly', [part('status', { sliver: true })])])).toEqual({ text: 'separated parts 1, squeezed 1, out of order 0 (Polly status 80 < 27.2 sliver)', pass: false });
        // The authors drawn while the busy word is gone: the word left before the authors gave way.
        expect(separatedPartsClause([row('Humanizer.Core', [part('authors', { width: 40, cut: true }), part('status', { drawn: false })])]))
            .toEqual({ text: 'separated parts 1, squeezed 0, out of order 1 (Humanizer.Core authors drawn, status not)', pass: false });
        // A drawn part without a Range or canvas reading is not measurable and never passes.
        expect(separatedPartsClause([row('Moq', [part('authors', { cut: undefined })])])).toEqual({ text: 'separated parts 1, squeezed 0, out of order 0, not measurable 1', pass: false });
        // No separated part: nothing drawn, nothing to judge.
        expect(separatedPartsClause([row('Bare', [])])).toEqual({ text: 'separated parts 0, squeezed 0, out of order 0', pass: true });
        // In DS-ROW-5's main line, where a row carries the field; hard, so a squeeze fails the line.
        const suffix = SEPARATED_PARTS_STATUS === 'hard' ? '' : ' (pending ' + SEPARATED_PARTS_STATUS.pending + ')';
        expect(lineOf('main-installed-single', layout({ rows: [row('FluentValidation', [part('authors', { width: 14.6, cut: true })])] }), 'DS-ROW-5@main-installed-single'))
            .toMatchObject({ value: expect.stringContaining('; separated parts 1, squeezed 1, out of order 0 (FluentValidation authors 14.6 < 27.2)' + suffix), pass: SEPARATED_PARTS_STATUS !== 'hard' });
        expect(lineOf('main-installed-single', layout({ rows: [{ ...row('Serilog', []), separatedParts: undefined }] }), 'DS-ROW-5@main-installed-single')?.value).not.toContain('separated parts');
    });

    it('DS-ROW-5\'s separated-parts clause: an authors part that leads with the Verified mark is squeezed under its dot, the mark and one ellipsis (DS-ICON-4, UX-P7.fix-13)', () => {
        type Part = NonNullable<RowFacts['separatedParts']>[number];
        const authors = (width: number, need: number): Part => ({ part: 'authors', rank: 1, drawn: true, width, need, cut: true, sliver: false });
        const row = (name: string, parts: Part[]) => ({ list: 'installed-list', compact: false, name, nameCut: false, nameEllipsis: true, authors: undefined, versionShown: true, versionCut: false, badgesShown: 0, badgesClipped: 0, actionsEnd: undefined, separatedParts: parts }) as RowFacts;
        // Npgsql in the hero's Update All frame: 31 wide, its need the margins, the dot, the 12 px mark and the ellipsis.
        expect(separatedPartsClause([row('Npgsql', [authors(31, 38.6)])])).toEqual({ text: 'separated parts 1, squeezed 1, out of order 0 (Npgsql authors 31 < 38.6)', pass: false });
        // Polly's "· ✓…" at the new floor passes.
        expect(separatedPartsClause([row('Polly', [authors(41.7, 38.6)])])).toEqual({ text: 'separated parts 1, squeezed 0, out of order 0', pass: true });
        // An unverified part keeps its old need: the same 31 passes against the dot and the ellipsis alone.
        expect(separatedPartsClause([row('Humanizer.Core', [authors(31, 27.2)])])).toEqual({ text: 'separated parts 1, squeezed 0, out of order 0', pass: true });
    });

    it('reads authors wrapped past the parts span as given way: a version ellipsized after them is not cut, and PF-3a counts them cut only when they left while they fit (DS-ROW-5, PF-3a, UX-P7.fix-13)', () => {
        const row = (authors: { width: number; need: number; room: number; drawn?: boolean }, overrides: Record<string, unknown> = {}) => ({ list: 'installed-list', compact: false, name: 'Microsoft.Extensions.AI.Abstractions', nameCut: false, nameEllipsis: true, authors, versionShown: true, versionCut: false, badgesShown: 0, badgesClipped: 0, actionsEnd: undefined, ...overrides }) as RowFacts;
        // The authors keep their width past the span: their floor stops them shrinking to 0.
        const away = row({ width: 40, need: 120, room: 0, drawn: false }, { versionCut: true, versionEllipsis: true });
        expect(lineOf('main-installed-single', layout({ rows: [away] }), 'DS-ROW-5@main-installed-single')).toMatchObject({ value: expect.stringContaining('version whole ×0, ellipsized 1'), pass: true });
        // Drawn authors and a cut version stay a cut.
        expect(lineOf('main-installed-single', layout({ rows: [row({ width: 40, need: 120, room: 40, drawn: true }, { versionCut: true, versionEllipsis: true })] }), 'DS-ROW-5@main-installed-single'))
            .toMatchObject({ value: expect.stringContaining('version whole ×0, 1 cut'), pass: false });
        // PF-3a: gone with no room for them is given way; gone while they fit whole is the defect.
        expect(lineOf('main-installed-single', layout({ width: 1200, rows: [row({ width: 120, need: 120, room: 30, drawn: false })] }), 'PF-3a@main-installed-single')).toMatchObject({ pass: true, value: '1 authors, none cut' });
        expect(lineOf('main-installed-single', layout({ width: 1200, rows: [row({ width: 120, need: 120, room: 140, drawn: false })] }), 'PF-3a@main-installed-single')).toMatchObject({ pass: false, value: 'cut: Microsoft.Extensions.AI.Abstractions (120 of 140) (of 1)' });
    });

    it('holds each busy cell to its own words, in document order: Uninstalling and Queued in the main panel, one or two Uninstalling in the side bar (DS-STATE-6, UX-P5.fix-5)', () => {
        const colours = layout().endOfP0.iconColours;
        const busy: NonNullable<Layout['endOfP0']['stateCells']['busyRows']>[number] = { testId: 'package-row-fluentvalidation', ariaBusy: true, glyph: { w: 16, h: 16 }, colour: colours.icon, slotEnd: 6, glyphEnd: 9, centreDy: 0, actions: 0, status: 'Uninstalling' };
        const queued = { ...busy, testId: 'package-row-humanizer.core', status: 'Queued' };
        const main = BUSY_EXPECTED['main-installed-busy'];
        expect(busyRowsVerdict([busy, queued], colours, 1, main)).toMatchObject({ pass: true, value: expect.stringMatching(/^busy rows 2: .*; words Uninstalling, Queued \(target Uninstalling, Queued\)$/) });
        // Two Uninstalling rows were green before UX-P5.fix-5: the words now name each row.
        expect(busyRowsVerdict([busy, busy], colours, 1, main)).toMatchObject({ pass: false, value: expect.stringContaining('; words Uninstalling, Uninstalling (target Uninstalling, Queued)') });
        expect(busyRowsVerdict([queued, busy], colours, 1, main).pass).toBe(false);
        expect(busyRowsVerdict([busy], colours, 1, main).pass).toBe(false);
        const side = BUSY_EXPECTED['sidebar-installed-busy'];
        expect(busyRowsVerdict([busy], colours, 1, side)).toMatchObject({ pass: true, value: expect.stringContaining('; words Uninstalling (target Uninstalling ×1–2)') });
        expect(busyRowsVerdict([busy, busy], colours, 1, side).pass).toBe(true);
        expect(busyRowsVerdict([busy, busy, busy], colours, 1, side).pass).toBe(false);
        expect(busyRowsVerdict([queued], colours, 1, side).pass).toBe(false);
        // A cell without an entry holds no words.
        expect(busyWordsVerdict(['Queued'], undefined)).toEqual({ text: '', pass: true });
        expect(Object.keys(BUSY_EXPECTED)).toEqual(['main-installed-busy', 'sidebar-installed-busy']);
    });

    it('reads every empty state\'s block inset: 8/8 in a list, the sidebar and a dialog, 20/20 in the details pane (DS-STATE-3, UX-P4.fix-12)', () => {
        const facts = (cells: Record<string, unknown>) => layout({ endOfP0: { ...layout().endOfP0, fonts: { root: 'sans', others: [] }, stateCells: { ...layout().endOfP0.stateCells, ...cells } } as Layout['endOfP0'] });
        const line = (state: string, empties: unknown[]) => lineOf(state, facts({ empties }), `DS-STATE-3@${state}`);
        const suffix = EMPTY_BLOCK_STATUS === 'hard' ? '' : ' (pending ' + EMPTY_BLOCK_STATUS.pending + ')';
        const offPass = EMPTY_BLOCK_STATUS !== 'hard';
        const list = { textAlign: 'start', paddingLeft: 20, paddingRight: 20, paddingTop: 8, paddingBottom: 8, gap: 8, buttons: 0, buttonWidth: undefined, width: 400 };
        const details = { ...list, paddingTop: 20, paddingBottom: 20, inDetails: true };
        const dialog = { ...list, paddingLeft: 0, paddingRight: 0, dialogInset: 16 };
        // (a) one list empty state, on target.
        expect(line('main-installed-empty', [list])).toMatchObject({ pass: true, value: 'start, 20/20, 0 buttons, gap 8 (1); block 8/8' + suffix });
        // (b) a list's beside the details pane's, every one listed in document order.
        expect(line('main-installed-empty', [list, details])).toMatchObject({ pass: true, value: 'start, 20/20, 0 buttons, gap 8 (2); block 8/8, 20/20 in details' + suffix });
        // (c) 20/20 outside the details pane, (d) 8/8 inside it: off.
        expect(line('main-installed-empty', [{ ...list, paddingTop: 20, paddingBottom: 20 }])).toMatchObject({ pass: offPass, value: 'start, 20/20, 0 buttons, gap 8 (1); block 20/20 (target 8/8)' + suffix });
        expect(line('main-details-empty', [{ ...details, paddingTop: 8, paddingBottom: 8 }])).toMatchObject({ pass: offPass, value: 'start, 20/20, 0 buttons, gap 8 (1); block 8/8 in details (target 20/20)' + suffix });
        // (e) a dialog's reads 8/8, the carrier's default; 0/0 is off.
        expect(line('main-sources-empty', [dialog])).toMatchObject({ pass: true, value: 'start, 0/0 in a dialog inset 16, 0 buttons, gap 8 (1); block 8/8 in a dialog' + suffix });
        expect(line('main-sources-empty', [{ ...dialog, paddingTop: 0, paddingBottom: 0 }])).toMatchObject({ pass: offPass, value: 'start, 0/0 in a dialog inset 16, 0 buttons, gap 8 (1); block 0/0 in a dialog (target 8/8)' + suffix });
        // (f) each side read on its own.
        expect(line('sidebar-installed-empty', [{ ...list, paddingBottom: 20 }])).toMatchObject({ pass: offPass, value: 'start, 20/20, 0 buttons, gap 8 (1); block 8/20 (target 8/8)' + suffix });
        // (g) a base miss with the block on target still fails and prints both parts.
        expect(line('main-installed-empty', [{ ...list, gap: 4 }])).toMatchObject({ pass: false, value: 'gap 4; block 8/8' + suffix });
    });
    it('checks the rules registered with the theme dump: focus rings and disabled reasons (UX-P0.14)', () => {
        const colours = { focusBorder: '#0078d4', listFocusOutline: '#0078d4', contrastActiveBorder: '#f38518' };
        const ring = (width: number, style: string, colour: string, offset: number) => ({ width, style, colour, offset });
        const box = { left: 10, top: 100, right: 410, bottom: 172 };
        const focused = (kind: string, outline: ReturnType<typeof ring>, extra: Record<string, unknown> = {}) => ({ kind, label: '[x]', outline, variant: '', box, band: undefined, ...extra });
        const facts = (overrides: Record<string, unknown>) => layout({ endOfP0: { ...layout().endOfP0, fonts: { root: 'sans', others: [] }, focusColours: colours, ...overrides } as Layout['endOfP0'] });
        const at = (state: string, built: Layout, name: string, look: 'modern' | 'classic' = 'modern', theme = 'dark-modern') =>
            measureLines(state, built, look, {}, undefined, 1200, undefined, theme).find(line => line.name === name);
        const blue = 'rgb(0, 120, 212)';
        const orange = 'rgb(243, 133, 24)';
        // DS-FOCUS-1: 1 px solid focusBorder, offset -1 on inputs and tabs, +2 on text buttons; a focused row is not its subject.
        expect(at('main-installed-unfocused', facts({ focus: focused('input', ring(1, 'solid', blue, -1)) }), 'DS-FOCUS-1@main-installed-unfocused/controls')).toMatchObject({ pass: true, status: 'hard' });
        expect(at('main-installed-unfocused', facts({ focus: focused('button', ring(1, 'solid', blue, -1)) }), 'DS-FOCUS-1@main-installed-unfocused/controls'))
            .toMatchObject({ pass: false, value: 'button [x]: outline 1 solid rgb(0, 120, 212) offset -1 (target 1 solid #0078d4 offset 2)' });
        // UX-P4.4 (DO 13): a link and a list's empty slot ring at the inside offset in the controls scope.
        expect(at('main-installed-unfocused', facts({ focus: focused('link', ring(1, 'solid', blue, -1)) }), 'DS-FOCUS-1@main-installed-unfocused/controls')).toMatchObject({ pass: true });
        // A focused empty slot fills its list's box (GOLDEN ruling DO 2): the run 44169068801 facts (216 high in a 656 list) fail.
        const list = { left: 0, top: 147, right: 420, bottom: 803 };
        expect(at('main-details-readonly', facts({ focus: focused('empty', ring(1, 'solid', blue, -1), { box: list, band: list }) }), 'DS-FOCUS-1@main-details-readonly/controls'))
            .toMatchObject({ pass: true, status: 'hard', value: expect.stringContaining('slot 420×656 in list 420×656 (target equal)') });
        expect(at('main-details-readonly', facts({ focus: focused('empty', ring(1, 'solid', blue, -1), { box: { left: 0, top: 147, right: 420, bottom: 363 }, band: list }) }), 'DS-FOCUS-1@main-details-readonly/controls'))
            .toMatchObject({ pass: false, value: expect.stringContaining('slot 420×216 in list 420×656') });
        expect(at('main-details-readonly', facts({ focus: focused('empty', ring(1, 'solid', blue, -1)) }), 'DS-FOCUS-1@main-details-readonly/controls'))
            .toMatchObject({ pass: false, value: expect.stringContaining('no list box') });
        expect(at('main-installed-unfocused', facts({ focus: focused('link', ring(1, 'solid', blue, 2)) }), 'DS-FOCUS-1@main-installed-unfocused/controls')).toMatchObject({ pass: false });
        expect(at('main-updates', facts({ focus: focused('tab', ring(1, 'solid', blue, -1)) }), 'DS-FOCUS-1@main-updates/tabs')).toMatchObject({ pass: true, status: 'hard' });
        expect(at('main-installed-single', facts({ focus: focused('tab', ring(1, 'solid', blue, -1)) }), 'DS-FOCUS-1@main-installed-single/tabs')).toMatchObject({ status: 'hard' });
        expect(at('main-installed-details', facts({ focus: focused('tab', ring(1, 'solid', blue, -1)) }), 'DS-FOCUS-1@main-installed-details/tabs')).toBeUndefined();
        expect(at('main-updates', facts({ focus: focused('tab', ring(2, 'solid', blue, -1)) }), 'DS-FOCUS-1@main-updates/tabs')).toMatchObject({ pass: false });
        expect(at('main-installed-focus', facts({ focus: focused('option', ring(1, 'solid', blue, -1)) }), 'DS-FOCUS-1@main-installed-focus/controls')).toBeUndefined();
        expect(at('main-installed-filter', facts({ focus: focused('option', ring(1, 'solid', blue, -1)) }), 'DS-FOCUS-1@main-installed-filter/controls')).toMatchObject({ pass: false, value: 'not measurable (no focused control)' });
        expect(at('main-installed-filter', facts({ focus: focused('icon-button', ring(1, 'solid', blue, 2)) }), 'DS-FOCUS-1@main-installed-filter/controls'))
            .toMatchObject({ pass: false, value: 'not measurable (icon button [x]: DS-FOCUS-1 names no offset for it)' });
        // DS-FOCUS-2: list.focusOutline around the whole band.
        const band = { left: 10, top: 100, right: 410, bottom: 172 };
        expect(at('main-installed-focus', facts({ focus: focused('option', ring(1, 'solid', blue, -1), { band }) }), 'DS-FOCUS-2@main-installed-focus/rows'))
            .toMatchObject({ pass: true, value: '[x]: outline 1 solid rgb(0, 120, 212) offset -1 (target 1 solid #0078d4 offset -1); ring 0 from the band', status: 'hard' });
        expect(at('main-installed-focus', facts({ focus: focused('option', ring(1, 'solid', blue, -1), { band: { ...band, left: 6 } }) }), 'DS-FOCUS-2@main-installed-focus/rows')).toMatchObject({ pass: false });
        expect(at('main-installed-focus', facts({ focus: focused('option', ring(3, 'none', blue, 0), { band }) }), 'DS-FOCUS-2@main-installed-focus/rows')).toMatchObject({ pass: false });
        // DS-FOCUS-3: a ring after a click on a row or a tab, in the states whose setup clicked one.
        expect(at('main-installed-details', facts({ focus: focused('option', ring(1, 'solid', blue, -1)) }), 'DS-FOCUS-3@main-installed-details/rows')).toMatchObject({ pass: true });
        expect(at('main-installed-details', facts({ focus: focused('option', ring(3, 'none', blue, 0)) }), 'DS-FOCUS-3@main-installed-details/rows'))
            .toMatchObject({ pass: false, value: '[x] after a click: no ring (target a ring, main panel, modern)' });
        expect(at('main-installed-single', facts({ focus: focused('option', ring(1, 'solid', blue, -1)) }), 'DS-FOCUS-3@main-installed-single/rows')).toBeUndefined();
        // DS-FOCUS-3 dialog-focus (UX-P5.fix-2): a main-panel dialog's focused control rings on any focus, +2 for a button or check box.
        const inDialog = { inLayer: true };
        expect(at('main-installed-uninstall-dialog', facts({ focus: focused('button', ring(1, 'solid', blue, 2), inDialog) }), 'DS-FOCUS-3@main-installed-uninstall-dialog/dialog-focus'))
            .toMatchObject({ pass: true, status: 'hard', value: 'button [x] in the dialog: outline 1 solid rgb(0, 120, 212) offset 2 (target 1 solid #0078d4, offset 2, main panel, modern)' });
        expect(at('main-installed-bulk-dialog', facts({ focus: focused('button', ring(0, 'none', blue, 0), inDialog) }), 'DS-FOCUS-3@main-installed-bulk-dialog/dialog-focus'))
            .toMatchObject({ pass: false, value: 'button [x] in the dialog: none (target 1 solid #0078d4, offset 2, main panel, modern)' });
        expect(at('main-sources', facts({ focus: focused('button', ring(1, 'solid', blue, -1), inDialog) }), 'DS-FOCUS-3@main-sources/dialog-focus')?.pass).toBe(false);
        // An icon button's offset is not asserted.
        expect(at('main-sources', facts({ focus: focused('icon-button', ring(1, 'solid', blue, -1), inDialog) }), 'DS-FOCUS-3@main-sources/dialog-focus')?.pass).toBe(true);
        expect(at('main-browse-multi-install-dialog', facts({ focus: focused('button', ring(1, 'solid', blue, 2), { inLayer: false }) }), 'DS-FOCUS-3@main-browse-multi-install-dialog/dialog-focus'))
            .toMatchObject({ pass: false, value: 'not measurable (no focused element inside the dialog)' });
        // The side bar's dialogs are outside the clause.
        expect(at('sidebar-uninstall-dialog', facts({ focus: focused('button', ring(0, 'none', blue, 0), inDialog) }), 'DS-FOCUS-3@sidebar-uninstall-dialog/dialog-focus')).toBeUndefined();
        // DS-FOCUS-4: high contrast only; the selected row dotted, the focused row solid, in contrastActiveBorder.
        const row = (state: string, outline: ReturnType<typeof ring>, isFocused = false) => ({ list: 'installed-list', compact: false, band, painted: undefined, state, icon: undefined, nameLeft: undefined, textCentre: undefined, lines: 2, actions: 0, outline, focused: isFocused });
        const hc = facts({ rows: [row('current', ring(1, 'dotted', orange, -1)), row('focus', ring(1, 'solid', orange, -1), true)] });
        expect(at('main-installed-details', hc, 'DS-FOCUS-4@main-installed-details/rows', 'modern', 'dark-high-contrast')).toMatchObject({ pass: true, status: 'hard' });
        expect(at('main-installed-details', hc, 'DS-FOCUS-4@main-installed-details/rows')).toBeUndefined();
        expect(at('main-installed-details', facts({ rows: [row('current', ring(0, 'none', orange, 0))] }), 'DS-FOCUS-4@main-installed-details/rows', 'modern', 'dark-high-contrast'))
            .toMatchObject({ pass: false, value: 'selected 0 none rgb(243, 133, 24) (target 1 dotted #f38518); focused none (target 1 solid); hovered not measurable (no high-contrast hover state)' });
        // DS-STATE-7: every disabled affordance says why.
        expect(at('main-installed-single', facts({ disabled: [{ label: '[uninstall-selected-button]', reason: 'Select packages first.' }] }), 'DS-STATE-7@main-installed-single')).toMatchObject({ pass: true, status: 'hard' });
        expect(at('main-installed-single', facts({ disabled: [{ label: '[uninstall-selected-button]', reason: '' }, { label: '.nuiget-row-option', reason: 'Implicitly referenced by an SDK.' }] }), 'DS-STATE-7@main-installed-single'))
            .toMatchObject({ pass: false, value: '2 disabled, 0 unselectable (0 under Transitive), 1 without a reason: [uninstall-selected-button]' });
        // A page with nothing disabled is a pass of a universal rule (UX-P2.8a).
        expect(at('main-updates', facts({}), 'DS-STATE-7@main-updates')).toMatchObject({ pass: true, value: '0 disabled', status: 'hard' });
        expect(at('main-installed-details', facts({}), 'DS-STATE-7@main-installed-details')).toMatchObject({ pass: true, value: '0 disabled', status: 'hard' });
        // A muted check mark is a disabled affordance: the row says why in text, or its Transitive group does.
        const muted = (status: string, transitive = false) => ({ label: '.nuiget-row-option', status, transitive });
        expect(at('main-transitive-expanded', facts({ unselectable: [muted('Implicitly referenced by the SDK')] }), 'DS-STATE-7@main-transitive-expanded'))
            .toMatchObject({ pass: true, value: '0 disabled, 1 unselectable (0 under Transitive), 0 without a reason' });
        expect(at('main-transitive-expanded', facts({ unselectable: [muted('')] }), 'DS-STATE-7@main-transitive-expanded'))
            .toMatchObject({ pass: false, value: '0 disabled, 1 unselectable (0 under Transitive), 1 without a reason: .nuiget-row-option' });
        expect(at('main-transitive-expanded', facts({ unselectable: [muted('', true)] }), 'DS-STATE-7@main-transitive-expanded'))
            .toMatchObject({ pass: true, value: '0 disabled, 1 unselectable (1 under Transitive), 0 without a reason' });
        expect(at('main-installed-single', facts({ disabled: [{ label: '[uninstall-selected-button]', reason: 'Select packages to uninstall them together.' }] }), 'DS-STATE-7@main-installed-single'))
            .toMatchObject({ pass: true });
    });

    it('compares a state\'s elements with its artboard spec within 1 px at the spec\'s width, scope by scope (helper 8, UX-P0.13, UX-P2.8a)', () => {
        const element = (x: number, y: number, w: number, h: number, padding = '0px 0px 0px 0px'): SpecElement => ({ rect: { x, y, w, h }, inset: x, padding, gap: 'normal normal' });
        const spec: SpecLook = {
            'project-selector': { ...element(600, 8, 150, 26), tokens: ['--nuiget-inset'] },
            'installed-list': element(0, 147, 327, 656),
            'package-row-first': element(0, 175, 327, 72, '0px 6px 0px 16px'),
            'section-header-transitive': element(0, 1200, 327, 28),
            'uninstall-selected-button': element(164, 117, 147, 26),
            'row-action-uninstall': { ...element(299, 200, 22, 22), composed: 'main-details-readme' },
            'package-details-panel': element(328, 77, 604, 726),
            'uninstall-button': { ...element(560, 130, 80, 26), composed: 'main-details-readme' },
            'readme-content': { ...element(328, 242, 604, 561), composed: 'main-details-readme' },
        };
        const list = { 'installed-list': element(0, 147, 327, 656), 'package-row-first': element(0, 175, 327, 72), 'uninstall-selected-button': element(164, 117, 147, 26) };
        const at = (scope: string, testIds: Record<string, SpecElement>, given: SpecLook | undefined = spec, width = 932) =>
            measureLines('main-installed-single', layout({ testIds }), 'modern', {}, undefined, width, given).find(line => line.name === `SPEC@main-installed-single/${scope}`);
        // Within 1 px, tokens not compared.
        expect(at('header', { 'project-selector': element(600.5, 8, 150, 26) })).toMatchObject({ pass: true, status: 'hard', value: '1/1 within 1' });
        // A header id off by 2 is named, and missing is never a pass.
        expect(at('header', { 'project-selector': element(602, 8, 150, 26) })).toMatchObject({ pass: false, value: '0/1 within 1; off: project-selector Δx 2 Δinset 2' });
        expect(at('header', {})).toMatchObject({ pass: false, value: '0/1 within 1; missing: project-selector' });
        // A padding off is named on a control; a row's strings are not compared, its rect is.
        expect(at('header', { 'project-selector': element(600, 8, 150, 26, '2px 0px 0px 0px') })).toMatchObject({ pass: false, value: '1/1 within 1; style: project-selector padding 2px 0px 0px 0px (spec 0px 0px 0px 0px)' });
        // A composed id outside its state and a below-the-fold id are not required; the row's padding differs and passes.
        expect(at('list', list)).toMatchObject({ pass: true, status: 'hard', value: '3/3 within 1; composed (main-details-readme): row-action-uninstall; below the fold: section-header-transitive' });
        expect(at('list', { ...list, 'package-row-first': element(0, 247, 327, 72) })).toMatchObject({ pass: false, value: expect.stringContaining('off: package-row-first Δy 72') });
        // UX-P3.11 push B: the button's Title Case label reads within 1 on CI, so no item owns it any more; 1.4 px narrow is off.
        expect(at('list', { ...list, 'uninstall-selected-button': element(164, 117, 145.6, 26) })).toMatchObject({ pass: false, value: expect.stringContaining('off: uninstall-selected-button Δw -1.4') });
        // The later scopes print on their owners.
        // UX-P3.9 (follow-up 6, push B): the panel and every child are read absolutely; a panel 2.2 or 3 px right reads off.
        expect(at('details', { 'package-details-panel': element(330.2, 77, 601.8, 726) })).toMatchObject({ pass: false, status: 'hard', value: '0/1 within 1; composed (main-details-readme): uninstall-button; off: package-details-panel Δx 2.2 Δw -2.2 Δinset 2.2' });
        const withEmpty: SpecLook = { ...spec, 'details-empty': element(328, 77, 604, 60) };
        expect(at('details', { 'package-details-panel': element(331, 77, 601, 726), 'details-empty': element(331, 77, 601, 60) }, withEmpty))
            .toMatchObject({ pass: false, value: '0/2 within 1; composed (main-details-readme): uninstall-button; off: package-details-panel Δx 3 Δw -3 Δinset 3; details-empty Δx 3 Δw -3 Δinset 3' });
        expect(at('details', { 'package-details-panel': element(328, 77, 604, 726), 'details-empty': element(328, 85, 604, 60) }, withEmpty))
            .toMatchObject({ pass: false, value: expect.stringContaining('off: details-empty Δy 8') });
        // Within 1 absolutely (the 932 cell's 327.2 against 328 is Δx -0.8): a pass, with no relative clause.
        expect(at('details', { 'package-details-panel': element(328.6, 77, 603.4, 726), 'details-empty': element(328.6, 77, 603.4, 60) }, withEmpty))
            .toMatchObject({ pass: true, value: '2/2 within 1; composed (main-details-readme): uninstall-button' });
        // A header control lies across the panel's x range but above it: a header id, read in the header scope (UX-P3.3b fix-forward).
        const header = { ...withEmpty, 'project-selector': { ...element(862, 8, 157, 26), tokens: ['--nuiget-inset'] } };
        expect(at('header', { 'project-selector': element(862, 8, 157, 26), 'package-details-panel': element(331, 77, 601, 726) }, header))
            .toMatchObject({ pass: true, value: '1/1 within 1' });
        expect(at('readme', {})).toMatchObject({ status: 'hard', value: 'composed (main-details-readme): readme-content' });
        // A capture without a spec for its theme and width is never a pass; another width does not apply.
        expect(measureLines('main-installed-single', layout({ testIds: {} }), 'modern', {}, undefined, 932, undefined).find(line => line.name === 'SPEC@main-installed-single/header')).toMatchObject({ pass: false, value: "not measurable (no artboard spec for this capture's theme and width)" });
        expect(at('header', {}, spec, 800)).toBeUndefined();
        // UX-P2.fix-8: each state at its artboard's width. main-installed-single's 1200 cells print no SPEC line; a round-3
        // transitive state at 1200 prints its four scopes, header and list hard since the reading run; transitive-details is a
        // details id (no list entry, and the details scope names it).
        const specOf = (state: string, width: number, given: SpecLook | undefined = spec) =>
            measureLines(state, layout({ testIds: {} }), 'modern', {}, undefined, width, given).filter(line => line.name.startsWith(`SPEC@${state}/`));
        expect(specOf('main-installed-single', 1200)).toEqual([]);
        for (const state of ['main-transitive-expanded', 'main-transitive-details']) {
            expect(specOf(state, 1200).map(line => line.name)).toEqual(['header', 'list', 'details', 'readme'].map(scope => `SPEC@${state}/${scope}`));
            expect(specOf(state, 1200).filter(line => /\/(header|list)$/.test(line.name)).map(line => line.status)).toEqual(['hard', 'hard']);
            expect(specOf(state, 932)).toEqual([]);
        }
        // UX-P3.1a: main-updates at 1200 against its round-3 page, header and list hard since the item's closing commit.
        expect(specOf('main-updates', 1200).map(line => line.name)).toEqual(['header', 'list', 'details', 'readme'].map(scope => `SPEC@main-updates/${scope}`));
        expect(specOf('main-updates', 1200).filter(line => /\/(header|list)$/.test(line.name)).map(line => line.status)).toEqual(['hard', 'hard']);
        expect(specOf('main-updates', 932)).toEqual([]);
        const transitiveSpec: SpecLook = { 'transitive-details': element(420, 77, 780, 726) };
        const lines = measureLines('main-transitive-details', layout({ testIds: { 'transitive-details': element(420, 77, 780, 726) } }), 'modern', {}, undefined, 1200, transitiveSpec);
        expect(lines.find(line => line.name === 'SPEC@main-transitive-details/details')).toMatchObject({ value: '1/1 within 1' });
        expect(lines.find(line => line.name === 'SPEC@main-transitive-details/list')?.value).not.toContain('transitive-details');
    });

    it('reads a composed row action from the instance in the current row, the bare key elsewhere (UX-P3.fix-1)', () => {
        const element = (x: number, y: number, w: number, h: number): SpecElement => ({ rect: { x, y, w, h }, inset: x, padding: '0px 0px 0px 0px', gap: 'normal normal' });
        const spec: SpecLook = {
            'package-row-first': element(0, 175, 327, 72),
            'package-row-sixth': element(0, 535, 327, 72),
            'row-action-uninstall': { ...element(299, 560, 22, 22), composed: 'main-details-readme' },
        };
        const rows = { 'package-row-first': element(0, 175, 327, 72), 'package-row-sixth': { ...element(0, 535, 327, 72), current: true as const } };
        const listOf = (state: string, testIds: Record<string, SpecElement>) =>
            measureLines(state, layout({ testIds }), 'modern', {}, undefined, 932, spec).find(line => line.name === `SPEC@${state}/list`);
        // The collector keys the first row's action bare and flags the current row's instance; the spec draws the current row's.
        const flagged = { ...rows, 'row-action-uninstall': element(299, 200, 22, 22), 'row-action-uninstall#6': { ...element(299, 560, 22, 22), current: true as const } };
        expect(listOf('main-details-readme', flagged)).toMatchObject({ pass: true, value: '3/3 within 1' });
        // Without a flagged instance the bare key is read, as before.
        const unflagged = { ...rows, 'row-action-uninstall': element(299, 200, 22, 22), 'row-action-uninstall#6': element(299, 560, 22, 22) };
        expect(listOf('main-details-readme', unflagged)).toMatchObject({ pass: false, value: expect.stringContaining('off: row-action-uninstall Δy -360') });
        // Outside its composed state the id is not required.
        expect(listOf('main-installed-single', flagged)).toMatchObject({ pass: true, value: '2/2 within 1; composed (main-details-readme): row-action-uninstall' });
    });

    it('holds DS-SCROLL-1 to the look\'s bar thickness in every scrolling list and the root\'s scrollbar-color reset (UX-P0.22)', () => {
        const scroller = (label: string, size: number) => ({ label, left: 0, top: 0, width: 300, height: 200, right: 300, size, thumb: 50, backdrop: 'rgb(30, 30, 30)' });
        const bars = (rootColor: string, ...scrollers: Array<ReturnType<typeof scroller>>) => layout({ scrollbar: { rootColor, slider: '#79797966', scrollers } });
        const name = 'DS-SCROLL-1@main-installed-all';
        expect(lineOf('main-installed-all', bars('auto', scroller('[installed-list]', 10)), name, 'classic')).toMatchObject({
            value: '[installed-list] 10 (target 10); :root scrollbar-color auto; slider #79797966', status: 'hard', pass: true,
        });
        // Modern UI's 8 px is a look token (P1.1): 10 px reads red there until then.
        expect(lineOf('main-installed-all', bars('auto', scroller('[installed-list]', 10)), name, 'modern')).toMatchObject({ pass: false });
        // The host's colour pair switches the WebKit rules off (V15), whatever the thickness reads.
        expect(lineOf('main-installed-all', bars('rgba(121, 121, 121, 0.4) rgb(30, 30, 30)', scroller('[installed-list]', 10)), name, 'classic')).toMatchObject({ pass: false });
        expect(lineOf('main-installed-all', bars('auto', scroller('[installed-list]', 10), scroller('.nuiget-details', 15)), name, 'classic')).toMatchObject({ pass: false });
        // UX-P3.9 (design-advisor opening ruling, DO 1c): a cell where nothing scrolls is read on the root clause alone, except in
        // the states whose list scrolls in every cell; with no root reading it is not measurable.
        expect(lineOf('main-installed-all', bars('auto'), name, 'classic')).toMatchObject({ value: 'no scrolling list (one expected); :root scrollbar-color auto; slider #79797966', pass: false });
        expect(lineOf('main-browse-empty', bars('auto'), 'DS-SCROLL-1@main-browse-empty', 'classic')).toMatchObject({ value: 'no scrolling list; :root scrollbar-color auto; slider #79797966', pass: true });
        expect(lineOf('main-browse-empty', bars('rgba(121, 121, 121, 0.4) rgb(30, 30, 30)'), 'DS-SCROLL-1@main-browse-empty', 'classic')).toMatchObject({ pass: false });
        expect(lineOf('main-browse-empty', bars(''), 'DS-SCROLL-1@main-browse-empty', 'classic')).toMatchObject({ value: 'not measurable (no root scrollbar-color)', pass: false });
        // Follow-up 1 (DO 7): the scroller-required clause on the `ui` lane only; on another lane the root clause alone (a taller window).
        const onLane = (lane: 'ui' | 'matrix' | 'floor' | 'macos') => measureLines('main-installed-all', bars('auto'), 'classic', {}, undefined, 1200, undefined, 'dark-modern', undefined, lane).find(line => line.name === name);
        expect(onLane('ui')).toMatchObject({ pass: false, value: 'no scrolling list (one expected); :root scrollbar-color auto; slider #79797966' });
        expect(onLane('matrix')).toMatchObject({ pass: true, value: 'no scrolling list; :root scrollbar-color auto; slider #79797966' });
        // The `[probe] scrollbar` verdict: the slider's alpha over the backdrop, each channel within 2 of the thumb's pixel.
        expect(thumbVerdict('#79797966', 'rgb(30, 30, 30)', [66, 66, 66])).toEqual({ expected: 'rgb(66, 66, 66)', match: true });
        expect(thumbVerdict('rgba(121, 121, 121, 0.4)', 'rgb(30, 30, 30)', [68, 64, 66])).toEqual({ expected: 'rgb(66, 66, 66)', match: true });
        expect(thumbVerdict('rgba(121, 121, 121, 0.4)', 'rgb(30, 30, 30)', [70, 66, 66])).toMatchObject({ match: false });
        expect(thumbVerdict('rgb(10, 20, 30)', 'rgb(250, 250, 250)', [10, 20, 30])).toEqual({ expected: 'rgb(10, 20, 30)', match: true });
        expect(thumbVerdict('var(--vscode-scrollbarSlider-background)', 'rgb(30, 30, 30)', [66, 66, 66])).toEqual({ expected: undefined, match: false });
        expect(thumbVerdict('#79797966', '', [66, 66, 66])).toEqual({ expected: undefined, match: false });
    });

    it('reads theme colours in hex and computed colours alike', () => {
        expect(parseColour('#0078d4')).toEqual([0, 120, 212, 1]);
        expect(parseColour('#0078d480')).toEqual([0, 120, 212, 0.5]);
        expect(parseColour('#fff')).toEqual([255, 255, 255, 1]);
        expect(parseColour('rgba(0, 120, 212, 0.5)')).toEqual([0, 120, 212, 0.5]);
        expect(parseColour('rgb(0 120 212)')).toEqual([0, 120, 212, 1]);
        expect(parseColour('transparent')).toBeUndefined();
    });

    it('ships in-page scripts that parse as script bodies, and a selector for every workbench control', () => {
        expect(() => new Function(COLLECT_LAYOUT)).not.toThrow();
        expect(() => new Function(MEASURE_WIDGETS)).not.toThrow();
        expect(Object.keys(WORKBENCH_WIDGETS)).toEqual(['extensionsRow', 'extensionsSearch', 'paneHeader', 'extensionNavbar', 'settingsSelect', 'settingsInput', 'settingsButton', 'editorTabs', 'quickInputBox', 'quickInputRow']);
        expect(Object.values(WORKBENCH_WIDGETS).every(selectors => selectors.length > 0)).toBe(true);
    });

    it('holds the icon glyph, the tab roles and the strip to the workbench (UX-P2.5)', () => {
        const icons = (...buttons: Array<Partial<Heights['iconButtons'][number]>>) => layout({}, { iconButtons: buttons.map(iconButton) });
        const icon2 = (built: Layout) => lineOf('main-installed-details', built, 'DS-ICON-2@main-installed-details');
        expect(icon2(icons({}, {}))).toMatchObject({ pass: true, status: 'hard', value: 'glyph 16×16 ×2 (target 16×16); colour icon.foreground ×2' });
        const current = { band: 'current', listFocused: true } as const;
        expect(icon2(icons({}, { ...current, colour: 'rgb(255, 255, 255)' }))).toMatchObject({ pass: true, value: 'glyph 16×16 ×2 (target 16×16); colour icon.foreground, current row list.activeSelectionIconForeground' });
        expect(icon2(icons(current))).toMatchObject({ pass: false, value: expect.stringContaining('off: refresh-button rgb(204, 204, 204) (expected current row list.activeSelectionIconForeground)') });
        // Without list focus the band is quiet and a multi-selectable list's selected band keeps icon.foreground.
        expect(icon2(icons({ band: 'current' }, { band: 'selected', listFocused: true, multi: true }))).toMatchObject({ pass: true });
        expect(icon2(icons({ disabled: true, colour: 'rgb(90, 90, 90)' }))).toMatchObject({ pass: true });
        expect(icon2(icons({ glyph: { w: 14, h: 14 } }))).toMatchObject({ pass: false });
        expect(icon2(icons({ severity: true, colour: 'rgb(204, 167, 0)' }))).toMatchObject({ pass: true, value: expect.stringContaining('severity problemsWarningIcon.foreground') });
        expect(icon2(icons({ severity: true }))).toMatchObject({ pass: false });
        expect(icon2(layout())).toMatchObject({ pass: false, value: 'not measurable (no icon button)' });
        // A pane header's spinner glyph is a header glyph in icon.foreground (UX-P4.fix-15), read with or without icon buttons.
        const withSpinners = (colours: string[], ...buttons: Array<Partial<Heights['iconButtons'][number]>>) => layout({ endOfP0: { ...layout().endOfP0, stateCells: { ...layout().endOfP0.stateCells, headerSpinnerColours: colours } } as Layout['endOfP0'] }, { iconButtons: buttons.map(iconButton) });
        const iconColour = layout().endOfP0.iconColours.icon;
        expect(icon2(withSpinners([iconColour], {}))).toMatchObject({ pass: true, value: 'glyph 16×16 (target 16×16); colour icon.foreground; header spinner 1 icon.foreground' });
        expect(icon2(withSpinners([iconColour, 'rgb(191, 191, 191)'], {}))).toMatchObject({ pass: false, value: 'glyph 16×16 (target 16×16); colour icon.foreground; header spinner 2 icon.foreground; off: header spinner rgb(191, 191, 191) (expected icon.foreground)' });
        expect(icon2(withSpinners([iconColour]))).toMatchObject({ pass: true, value: 'header spinner 1 icon.foreground' });
        expect(icon2(withSpinners(['rgb(191, 191, 191)']))).toMatchObject({ pass: false, value: 'header spinner 1 icon.foreground; off: header spinner rgb(191, 191, 191) (expected icon.foreground)' });
        expect(icon2(withSpinners([]))).toMatchObject({ pass: false, value: 'not measurable (no icon button)' });
        // A section header's chevron is the header's twisty, in icon.foreground in every variant (UX-P4.fix-18), after the spinner part.
        const withHeaderGlyphs = (spinnerColours: string[], chevronColours: string[], ...buttons: Array<Partial<Heights['iconButtons'][number]>>) => layout({ endOfP0: { ...layout().endOfP0, stateCells: { ...layout().endOfP0.stateCells, headerSpinnerColours: spinnerColours, headerChevronColours: chevronColours } } as Layout['endOfP0'] }, { iconButtons: buttons.map(iconButton) });
        expect(icon2(withHeaderGlyphs([], [iconColour, iconColour], {}))).toMatchObject({ pass: true, value: 'glyph 16×16 (target 16×16); colour icon.foreground; header chevron 2 icon.foreground' });
        expect(icon2(withHeaderGlyphs([iconColour], [iconColour], {}))).toMatchObject({ pass: true, value: 'glyph 16×16 (target 16×16); colour icon.foreground; header spinner 1 icon.foreground; header chevron 1 icon.foreground' });
        expect(icon2(withHeaderGlyphs([], [iconColour, 'rgb(191, 191, 191)'], {}))).toMatchObject({ pass: false, value: 'glyph 16×16 (target 16×16); colour icon.foreground; header chevron 2 icon.foreground; off: header chevron rgb(191, 191, 191) (expected icon.foreground)' });
        // A state with chevrons alone is measured, not "not measurable".
        expect(icon2(withHeaderGlyphs([], [iconColour]))).toMatchObject({ pass: true, value: 'header chevron 1 icon.foreground' });
        expect(icon2(withHeaderGlyphs([], ['rgb(191, 191, 191)']))).toMatchObject({ pass: false, value: 'header chevron 1 icon.foreground; off: header chevron rgb(191, 191, 191) (expected icon.foreground)' });
        expect(icon2(withHeaderGlyphs(['rgb(191, 191, 191)'], ['rgb(191, 191, 191)']))).toMatchObject({ pass: false, value: 'header spinner 1 icon.foreground; header chevron 1 icon.foreground; off: header spinner rgb(191, 191, 191) (expected icon.foreground), header chevron rgb(191, 191, 191) (expected icon.foreground)' });

        const selected = { id: 'installed-tab', selected: true, colour: 'rgb(231, 231, 231)', lineWidth: 1, lineColour: 'rgb(0, 120, 212)' };
        const other = { id: 'updates-tab', selected: false, colour: 'rgb(157, 157, 157)', lineWidth: 1, lineColour: 'rgba(0, 0, 0, 0)' };
        const tabs = (...list: Array<typeof selected>) => layout({}, { tabs: list });
        const color4 = (built: Layout) => lineOf('main-installed-single', built, 'DS-COLOR-4@main-installed-single/tabs');
        expect(color4(tabs(selected, other))).toMatchObject({ pass: true, status: 'hard', value: 'selected [installed-tab]: panelTitle.activeForeground, line 1 panelTitle.activeBorder; 1 other: panelTitle.inactiveForeground, no line' });
        expect(color4(tabs({ ...selected, lineWidth: 2 }, other))).toMatchObject({ pass: false });
        expect(color4(tabs(selected, { ...other, colour: selected.colour }))).toMatchObject({ pass: false });
        // UX-P3.fix-18: a red line prints what it compared; a hovered tab is named on any line, and the pass condition is unchanged.
        expect(color4(tabs(selected, { ...other, colour: selected.colour }))?.value).toBe('selected [installed-tab]: panelTitle.activeForeground, line 1 panelTitle.activeBorder; 1 other: panelTitle.inactiveForeground, no line; off: [updates-tab] colour rgb(231, 231, 231) line 1 rgba(0, 0, 0, 0) (expected colour rgb(157, 157, 157), no line)');
        const dimSelected = color4(tabs({ ...selected, colour: 'rgb(157, 157, 157)' }, other));
        expect(dimSelected?.pass).toBe(false);
        expect(dimSelected?.value).toContain('off: [installed-tab] selected colour rgb(157, 157, 157) line 1 rgb(0, 120, 212) (expected colour rgb(231, 231, 231) line 1 rgb(0, 120, 212))');
        const hoveredOther = color4(tabs(selected, { ...other, hovered: true } as typeof selected));
        expect(hoveredOther?.pass).toBe(true);
        expect(hoveredOther?.value.endsWith('no line; under the pointer: [updates-tab]')).toBe(true);
        expect(color4(layout())).toMatchObject({ pass: false, value: 'not measurable (no tab)' });
        // At a fractional ratio the 1 px underline is one device pixel (UX-P4.fix-24): 0.694444 holds at 1.44, an unsnapped 1 does not.
        expect(color4({ ...tabs({ ...selected, lineWidth: 0.694444 }, other), dpr: 1.44 })).toMatchObject({ pass: true });
        expect(color4({ ...tabs(selected, other), dpr: 1.44 })).toMatchObject({ pass: false });
        const color5 = (built: Layout) => lineOf('main-installed-single', built, 'DS-COLOR-5@main-installed-single/tabs');
        expect(color5(tabs(selected, other))).toMatchObject({ pass: true, status: 'hard', value: 'tabs: selected line in panelTitle.activeBorder; 1 others unlined' });
        expect(color5(tabs(selected, { ...other, lineColour: selected.lineColour }))).toMatchObject({ pass: false });
        expect(color5(tabs({ ...selected, lineColour: 'rgb(1, 1, 1)' }, other))).toMatchObject({ pass: false });

        // UX-P2.5b. DS-COLOR-3: a hovered icon button takes the toolbar's hover fill, not its rest.
        const hover3 = (built: Layout) => lineOf('main-installed-refresh-hover', built, 'DS-COLOR-3@main-installed-refresh-hover/icon-buttons');
        expect(hover3(icons({ hovered: true, background: 'rgba(90, 93, 94, 0.31)' }))).toMatchObject({ pass: true, status: 'hard', value: 'hovered [refresh-button] rgba(90, 93, 94, 0.31) (target rgba(90, 93, 94, 0.31), rest rgba(0, 0, 0, 0))' });
        expect(hover3(icons({ hovered: true }))).toMatchObject({ pass: false });
        expect(hover3(icons({}))).toMatchObject({ pass: false, value: 'not measurable (no hovered icon button)' });
        expect(lineOf('main-installed-single', icons({ hovered: true }), 'DS-COLOR-3@main-installed-single/icon-buttons')).toBeUndefined();
        const strip = layout({}, { tabStrip: 36 });
        expect(lineOf('main-installed-single', strip, 'DS-HEIGHT-4@main-installed-single', 'modern', { extensionNavbar: 37 })).toMatchObject({ pass: true, status: 'hard', value: '36 (target 36, workbench 37)' });
        expect(lineOf('main-browse-results', strip, 'DS-HEIGHT-4@main-browse-results')).toBeUndefined();
        // The Browse view takes the strip's place in a details state; a strip gone without it is still red.
        for (const name of ['DS-HEIGHT-4@main-browse-details', 'DS-OVERFLOW-3@main-browse-details/tabs']) {
            expect(lineOf('main-browse-details', layout({ browsing: true }), name)).toMatchObject({ pass: true, status: 'hard', value: 'tab strip not shown (browsing)' });
            expect(lineOf('main-browse-details', layout(), name)).toMatchObject({ pass: false });
        }
        expect(measureLines('main-installed-single', layout(), 'modern', {}, undefined, 220).find(line => line.name === 'PF-6@main-installed-single')).toMatchObject({ status: 'hard' });
        expect(measureLines('main-installed-single', layout(), 'modern', {}, undefined, 400).find(line => line.name === 'PF-6@main-installed-single')).toMatchObject({ status: 'hard' });
        expect(measureLines('main-installed-single', layout(), 'modern', {}, undefined, 600).find(line => line.name === 'PF-6@main-installed-single')).toMatchObject({ status: 'hard' });
        const hits = layout({}, { iconButtons: [iconButton(), iconButton({ inHeader: true, width: 20, height: 20 })] });
        expect(lineOf('sidebar-sections', hits, 'DS-HEIGHT-8@sidebar-sections')).toMatchObject({ pass: true, status: 'hard', value: 'painted 22×22 (target 22×22); section header 20×20 (target 20×20); hit 24 ×2 (at least 24)' });
        expect(measureLines('main-installed-single', layout(), 'modern', {}, undefined, 400).find(line => line.name === 'DS-OVERFLOW-3@main-installed-single/toolbars')).toMatchObject({ status: 'hard' });
    });

    it('holds the headers and the badges to the workbench (UX-P2.6)', () => {
        const badge = (overrides: Partial<Heights['badges'][number]> = {}): Heights['badges'][number] => ({ count: true, width: 20, height: 20, fontSize: '10px', padding: '4px 6px 4px 6px', radius: '9999px', ...overrides });
        expect(lineOf('main-installed-single', layout({}, { badges: [badge()] }), 'DS-HEIGHT-10@main-installed-single')).toMatchObject({ pass: true, status: 'hard' });
        expect(lineOf('main-installed-single', layout({}, { badges: [badge({ width: 17, height: 17 })] }), 'DS-HEIGHT-10@main-installed-single')).toMatchObject({ pass: false });
        expect(lineOf('main-quicksearch-open', layout({}, { badges: [badge()] }), 'DS-HEIGHT-10@main-quicksearch-open')).toBeUndefined();
        // DS-RADIUS-2's badge clause, against the look's tokens.
        const banded = (radius: string) => {
            const built = layout({ endOfP0: { ...layout().endOfP0, fonts: { root: 'sans', others: [] }, lookTokens: { '--nuiget-radius-row': '4px', '--nuiget-radius-badge': '9999px', '--nuiget-radius-label-badge': '9999px' }, rows: [{ state: 'rest', compact: false, radius: '4px', lineWidth: 0, focusPainted: 0, background: '', listFocused: false, multi: false, check: undefined, checkOff: false } as never] } as Layout['endOfP0'] });
            return { ...built, heights: { ...built.heights, badges: [badge(), badge({ count: false, radius })] } };
        };
        expect(lineOf('main-installed-single', banded('9999px'), 'DS-RADIUS-2@main-installed-single/rows')).toMatchObject({ pass: true, value: expect.stringContaining('count badge 9999px (target 9999px); label badge 9999px (target 9999px)') });
        expect(lineOf('main-installed-single', banded('4px'), 'DS-RADIUS-2@main-installed-single/rows')).toMatchObject({ pass: false });
        const inset = { start: 16, end: 16, top: 4, bottom: 4 };
        const box = { above: undefined, below: undefined };
        const headers = (name: string, built: Layout) => lineOf(name, built, `DS-INSET-2@${name}/headers`);
        const direct = (insets: Partial<typeof inset>, trailingEnd: number | undefined, paddingEnd = 16) => layout({ sections: [{ id: 'direct', variant: 'group', insets: { ...inset, top: 6, bottom: 6, ...insets }, trailingEnd, paddingEnd, ...box }] });
        expect(headers('main-installed-single', direct({ end: 23 }, 16))).toMatchObject({ pass: true, status: 'hard', value: 'direct 16/16 6/6' });
        expect(headers('main-installed-single', direct({ end: 23 }, 10))).toMatchObject({ pass: false });
        expect(headers('main-installed-single', direct({ end: 258.3 }, undefined))).toMatchObject({ pass: true, value: 'direct 16/16 (pad 16) 6/6' });
        expect(headers('main-installed-single', direct({ end: 258.3 }, undefined, 20))).toMatchObject({ pass: false });
        // The 400 cell: a clipped title's range reaches past the box; the trailing element holds.
        expect(headers('main-installed-single', direct({ end: 0.4 }, 16))).toMatchObject({ pass: true });
        // A level box outside a list is no group header.
        expect(headers('main-installed-single', layout({ sections: [{ id: 'direct', variant: 'group', insets: inset, trailingEnd: 16, ...box }, { id: 'loose', variant: 'level', insets: { ...inset, start: 2 }, ...box }] }))).toMatchObject({ pass: true, value: 'direct 16/16 4/4' });
        const mainHeaderEnd = (end: number) => layout({ mainHeader: { start: 16, end, top: 8, bottom: 8 } });
        expect(lineOf('main-installed-single', mainHeaderEnd(16), 'DS-INSET-3@main-installed-single/main-header')).toMatchObject({ pass: true, status: 'hard', value: 'header end 16 (target 16)' });
        expect(lineOf('main-installed-single', mainHeaderEnd(35.5), 'DS-INSET-3@main-installed-single/main-header')).toMatchObject({ pass: false, value: 'header end 35.5 (target 16)' });
        expect(headers('main-updates', layout({ flatList: true }))).toMatchObject({ pass: true, value: 'no group header (flat list)' });
        expect(headers('main-updates', layout())).toMatchObject({ pass: false, value: 'not measurable' });

        // UX-P2.6b. DS-TYPE-5: the pane-header type on group headers, 13/600/none on a level; uppercase under the setting.
        const titled = (variant: string, fontSize: string, fontWeight: string, textTransform: string, uppercaseHeaders = false) => {
            const built = layout({ sections: [{ id: 'direct', variant, insets: undefined, above: undefined, below: undefined, hasTitle: true, title: { fontSize, fontWeight, textTransform } }] });
            return { ...built, endOfP0: { ...built.endOfP0, uppercaseHeaders } };
        };
        const type5 = (built: Layout) => lineOf('main-installed-single', built, 'DS-TYPE-5@main-installed-single/headers');
        expect(type5(titled('group', '12px', '600', 'capitalize'))).toMatchObject({ pass: true, status: 'hard', value: 'group ×1: 12px/600/capitalize (target 12px/600/capitalize)' });
        expect(type5(titled('group', '13px', '400', 'none'))).toMatchObject({ pass: false, value: expect.stringContaining('off: direct 13px/400/none') });
        expect(type5(titled('group', '12px', '600', 'uppercase', true))).toMatchObject({ pass: true });
        expect(type5(titled('level', '13px', '600', 'none'))).toMatchObject({ pass: true });
        // DS-COPY-5: one count style per surface.
        const copy5 = (built: Layout) => lineOf('main-installed-single', built, 'DS-COPY-5@main-installed-single');
        const counted = (titleText: string, tabText = 'Installed 15') => layout({ sections: [{ id: 'direct', variant: 'group', insets: undefined, above: undefined, below: undefined, titleText, countBadges: 1 }] }, { tabs: [{ id: 'installed-tab', selected: true, colour: '', lineWidth: 1, lineColour: '', text: tabText, countBadges: 1 }] });
        expect(copy5(counted('Direct packages'))).toMatchObject({ pass: true, status: 'hard', value: 'headers 1: count badges 1, "(N)" texts 0; tabs 1: count badges 1' });
        expect(copy5(counted('Direct packages (3)'))).toMatchObject({ pass: false });
        expect(copy5(counted('Direct packages', 'Installed (3)'))).toMatchObject({ pass: false });
        // UX-P3.3a: a details dependency group is a `level` box; its count is a badge, never "(N)" in its title.
        const level = (titleText: string, countBadges: number) => layout({ sections: [{ id: 'dependencies-.netstandard1.3', variant: 'level', insets: undefined, above: undefined, below: undefined, titleText, countBadges }] });
        expect(lineOf('main-installed-details', level('.NETStandard1.3 (6)', 0), 'DS-COPY-5@main-installed-details')).toMatchObject({ pass: false, value: 'headers 1: count badges 0, "(N)" texts 1' });
        expect(lineOf('main-installed-details', level('.NETStandard1.3', 1), 'DS-COPY-5@main-installed-details')).toMatchObject({ pass: true, status: 'hard', value: 'headers 1: count badges 1, "(N)" texts 0' });
        expect(lineOf('main-browse-results', layout({ browsing: true }), 'DS-COPY-5@main-browse-results')).toMatchObject({ pass: true, value: 'no header; tab strip not shown (browsing)' });
        // DS-DIVIDER-1 headers: the first level-1 group unlined, later ones lined, nested levels unlined.
        const divider = (first: boolean, second: boolean) => layout({ sections: [
            { id: 'direct', variant: 'group', insets: undefined, above: undefined, below: undefined, inList: true, level: 1, posInSet: 1, lineAbove: first },
            { id: 'transitive', variant: 'group', insets: undefined, above: undefined, below: undefined, inList: true, level: 1, posInSet: 2, lineAbove: second },
            { id: 'transitive-net8.0', variant: 'level', insets: undefined, above: undefined, below: undefined, inList: true, level: 2, posInSet: 1, lineAbove: false },
        ] });
        const divide = (built: Layout) => lineOf('main-transitive-expanded', built, 'DS-DIVIDER-1@main-transitive-expanded/headers');
        expect(divide(divider(false, true))).toMatchObject({ pass: true, status: 'hard', value: 'group rows 3: first unlined, 1 lined, 1 level row unlined' });
        expect(divide(divider(true, true))).toMatchObject({ pass: false });
        expect(divide(divider(false, false))).toMatchObject({ pass: false });
        expect(lineOf('main-updates', layout({ flatList: true }), 'DS-DIVIDER-1@main-updates/headers')).toMatchObject({ pass: true, value: 'no group header (flat list)' });
        // UX-P3.7a: the sidebar's panes, the first unlined and a later one lined once, by its own line or by the sash above it.
        // UX-P3.9 (design-advisor follow-up 1, DO 3): the sash that lines a pane is read, 1 px in the pane line's colour, inset as the pane.
        const sashLine = { height: 1, colour: 'rgb(43, 43, 43)', inset: 4, expectedColour: 'rgb(43, 43, 43)', expectedInset: 4 };
        const panes = (first: boolean, second: boolean, sash: boolean, line = sashLine) => layout({ sections: [
            { id: 'installed', variant: 'pane', insets: undefined, above: undefined, below: undefined, lineAbove: first, afterSash: false },
            { id: 'updates', variant: 'pane', insets: undefined, above: undefined, below: undefined, lineAbove: second, afterSash: sash, ...(sash ? { sashLine: line } : {}) },
        ] });
        const sidebarLine = (built: Layout) => lineOf('sidebar-sections', built, 'DS-DIVIDER-1@sidebar-sections');
        expect(sidebarLine(panes(false, false, true))).toMatchObject({ pass: true, value: 'panes 2: first unlined, 1 lined (by the sash); rows 0 unlined; sash 1 px in rgb(43, 43, 43), inset 4 (target rgb(43, 43, 43), 4)' });
        // Today's 4 px sash in the border colour does not line a pane.
        expect(sidebarLine(panes(false, false, true, { ...sashLine, height: 4, colour: 'rgb(49, 49, 49)', inset: 0 }))).toMatchObject({ pass: false });
        expect(sidebarLine(panes(false, true, false))).toMatchObject({ pass: true, value: 'panes 2: first unlined, 1 lined; rows 0 unlined' });
        expect(sidebarLine(panes(true, false, true))).toMatchObject({ pass: false });
        expect(sidebarLine(panes(false, true, true))).toMatchObject({ pass: false });
        expect(sidebarLine(panes(false, false, false))).toMatchObject({ pass: false });
        // DS-TYPE-8 and DS-HC-1 on the badges.
        expect(lineOf('sidebar-sections', layout({}, { badges: [badge()] }), 'DS-TYPE-8@sidebar-sections')).toMatchObject({ pass: true, status: 'hard', value: 'badges 1: 10px (target 10px)' });
        expect(lineOf('sidebar-sections', layout({}, { badges: [badge({ fontSize: '12px' })] }), 'DS-TYPE-8@sidebar-sections')).toMatchObject({ pass: false });
        const contrast = (overrides: Partial<Heights['badges'][number]>, line = 'rgb(111, 195, 223)') => {
            const built = layout({}, { badges: [badge(overrides)] });
            return { ...built, endOfP0: { ...built.endOfP0, contrastBorder: line } };
        };
        const hc = (built: Layout) => lineOf('main-installed-single', built, 'DS-HC-1@main-installed-single');
        expect(hc(contrast({}, ''))).toMatchObject({ pass: true, status: 'hard', value: 'not a high-contrast theme' });
        expect(hc(contrast({ borderWidth: 1, borderColor: 'rgb(111, 195, 223)' }))).toMatchObject({ pass: true, value: 'badges 1: 1 px contrastBorder ×1' });
        expect(hc(contrast({ borderWidth: 0, borderColor: 'rgb(111, 195, 223)' }))).toMatchObject({ pass: false });
        expect(hc(contrast({ borderWidth: 1, borderColor: 'rgb(1, 1, 1)', toned: true }))).toMatchObject({ pass: true, value: 'badges 1: 1 px contrastBorder ×0; toned 1 px ×1' });
        // At a fractional ratio the 1 px border is one device pixel (UX-P4.fix-24): 0.694444 holds at 1.44, an unsnapped 1 does not.
        expect(hc({ ...contrast({ borderWidth: 0.694444, borderColor: 'rgb(111, 195, 223)' }), dpr: 1.44 })).toMatchObject({ pass: true, value: 'badges 1: 1 px contrastBorder ×1' });
        expect(hc({ ...contrast({ borderWidth: 1, borderColor: 'rgb(111, 195, 223)' }), dpr: 1.44 })).toMatchObject({ pass: false });
        // DS-GRID-2b on border boxes.
        const grid = (above: number, below: number) => layout({ sections: [{ id: 'direct', variant: 'group', insets: undefined, above, below }] });
        expect(lineOf('main-installed-single', grid(0, 0), 'DS-GRID-2b@main-installed-single')).toMatchObject({ pass: true, status: 'hard', value: 'direct 0/0' });
        expect(lineOf('main-installed-single', grid(4, 8), 'DS-GRID-2b@main-installed-single')).toMatchObject({ pass: false });

        // UX-P2.7a. DS-GRID-1's slots and classic badges.
        const ramp = (slots: Layout['slots'], classicBadges = 0) => layout({ examined: 10, slots, classicBadges });
        const select = { label: '[project-selector]', value: 22, overlay: 16, rest: 6, onRamp: true, field: false };
        expect(lineOf('main-installed-single', ramp([select], 8), 'DS-GRID-1@main-installed-single')).toMatchObject({ pass: true, status: 'hard', value: '0 off-ramp; slots [project-selector] 22 (16 + 6); classic count badges 8 at 3/5' });
        expect(lineOf('main-installed-filter', ramp([{ label: '[search-input]', value: 48, overlay: 48, rest: 0, onRamp: true, field: true }]), 'DS-GRID-1@main-installed-filter')).toMatchObject({ pass: true, value: '0 off-ramp; slots [search-input] 48 (2 × 24 + 0)' });
        expect(lineOf('main-installed-single', ramp([{ ...select, value: 21, rest: 5, onRamp: false }]), 'DS-GRID-1@main-installed-single')).toMatchObject({ pass: false });
        // DS-INSET-2 main-header.
        const headerInsets = (top: number, bottom: number) => layout({ mainHeader: { start: 16, end: 16, top, bottom } });
        expect(lineOf('main-installed-single', headerInsets(8, 8), 'DS-INSET-2@main-installed-single/main-header')).toMatchObject({ pass: true, status: 'hard', value: '16/16 8/8' });
        expect(lineOf('main-installed-single', headerInsets(11, 8), 'DS-INSET-2@main-installed-single/main-header')).toMatchObject({ pass: false });
        // DS-TYPE-7, DS-TYPE-9 and DS-DIVIDER-4.
        const shell = (overrides: Partial<Layout['endOfP0']>) => { const built = layout(); return { ...built, endOfP0: { ...built.endOfP0, ...overrides } }; };
        const blank = { details: undefined, dialog: undefined };
        expect(lineOf('main-installed-single', shell({ titles: { panel: { fontSize: '13px', fontWeight: '600' }, ...blank } }), 'DS-TYPE-7@main-installed-single')).toMatchObject({ pass: true, status: 'hard', value: 'panel 13px/600 (target 13px/600)' });
        expect(lineOf('main-installed-single', shell({ titles: { panel: { fontSize: '13px', fontWeight: '700' }, ...blank } }), 'DS-TYPE-7@main-installed-single')).toMatchObject({ pass: false });
        expect(lineOf('main-installed-details', shell({ titles: { panel: { fontSize: '13px', fontWeight: '600' }, details: { fontSize: '18px', fontWeight: '700' }, dialog: undefined } }), 'DS-TYPE-7@main-installed-details')).toMatchObject({ pass: false, status: 'hard' });
        expect(lineOf('main-installed-single', shell({ headings: [{ tag: 'h1', weight: '600', sectionTitle: false }] }), 'DS-TYPE-9@main-installed-single')).toMatchObject({ pass: true, status: 'hard', value: 'headings 1: h1 600' });
        expect(lineOf('main-installed-single', shell({ headings: [{ tag: 'h2', weight: '700', sectionTitle: false }] }), 'DS-TYPE-9@main-installed-single')).toMatchObject({ pass: false, value: expect.stringContaining('off: h2 700') });
        const line = 'rgb(43, 43, 43)';
        expect(lineOf('main-installed-single', shell({ dividers: { key: line, header: line, tabStrips: [line], groupLines: [] } }), 'DS-DIVIDER-4@main-installed-single')).toMatchObject({ pass: true, status: 'hard', value: `header ${line}, tab strips ${line}, group lines none = settings.headerBorder ${line}` });
        expect(lineOf('main-installed-single', shell({ dividers: { key: line, header: 'rgb(49, 49, 49)', tabStrips: [line], groupLines: [] } }), 'DS-DIVIDER-4@main-installed-single')).toMatchObject({ pass: false });
    });
});

describe('DS-ROW-7: a compact row\'s badge centred in its band (UX-P3.fix-5)', () => {
    let bands = 0;
    const badge = (top: number, bottom: number, count = false, name = 'Serilog') => ({ name, band: (bands += 22), count, top, bottom });
    const read = (state: string, rowBadges: Layout['rowBadges'], compactRows = [22, 22]) =>
        measureLines(state, layout({ rowBadges }, { compactRows }), 'modern', {}, undefined, 300).find(line => line.name === `DS-ROW-7@${state}`);

    it('fails a badge 2 px under the band\'s top and flush with its bottom, and passes 1/1 and 2.5/2.5', () => {
        expect(read('sidebar-browse-hover', [badge(2, 0)])).toMatchObject({ pass: false, status: 'hard', value: 'label 2/0; count none (1 badges in 1 rows; first Serilog: top 2, bottom 0)' });
        expect(read('sidebar-browse-hover', [badge(1, 1), badge(1, 1, false, 'Serilog.Sinks.Console')])).toMatchObject({ pass: true, value: 'label 1/1 ×2; count none (2 badges in 2 rows; first Serilog: top 1, bottom 1)' });
        expect(read('sidebar-browse-hover', [badge(2.5, 2.5)])?.pass).toBe(true);
    });

    it('fails a badge that touches its band\'s edge, even when centred', () => {
        expect(read('sidebar-browse-hover', [badge(0.5, 0.5)])?.pass).toBe(false);
    });

    it('reads count badges with the label badges', () => {
        expect(read('sidebar-all-projects', [badge(1, 1), badge(3, 3, true, 'Gateway')])).toMatchObject({ pass: true, value: 'label 1/1; count 3/3 (2 badges in 2 rows; first Serilog: top 1, bottom 1)' });
    });

    it('is not measurable in a witness state without a label badge, and passes another sidebar cell whose rows carry none', () => {
        expect(read('sidebar-browse-results', [])).toMatchObject({ pass: false, value: 'not measurable (no label badge in a compact row)' });
        expect(read('sidebar-all-projects', [badge(1, 1, true)])).toMatchObject({ pass: false, value: 'not measurable (no label badge in a compact row)' });
        expect(read('sidebar-sections', [])).toMatchObject({ pass: true, value: '0 badges in compact rows (2 rows)' });
        expect(read('sidebar-sections', [], [])).toMatchObject({ pass: false, value: 'not measurable (no compact row)' });
    });

    it('measures the side bar only: no main state and no state without a badge or a row', () => {
        expect(measureLines('main-installed-single', layout({ rowBadges: [badge(2, 0)] }), 'modern').some(line => line.name.startsWith('DS-ROW-7'))).toBe(false);
        expect(read('sidebar-filter', [badge(2, 0)])).toBeUndefined();
        expect(read('sidebar-browse-empty', [badge(2, 0)])).toBeUndefined();
        expect(RULES.find(rule => rule.id === 'DS-ROW-7')).toMatchObject({ helper: 4, tolerance: 1, scopes: { sidebar: 'hard' } });
        expect(RULES.find(rule => rule.id === 'DS-ROW-7')?.lanes).toBeUndefined();
    });
});

describe('UX-P3.9 push 1: the sash and the scroll shadow, read at rest (design-advisor opening ruling of 2026-11-13, DO 1)', () => {
    type Sash = NonNullable<Layout['endOfP0']['sashes']>[number];
    const sash = (overrides: Partial<Sash> = {}): Sash => ({
        thickness: 1, background: 'rgb(43, 43, 43)', band: { width: 4, background: 'rgba(0, 0, 0, 0)', delay: '0s' }, gap: 1, focused: false, outlineFocus: false,
        hits: [{ name: 'line -1', hit: '.nuiget-sash', ok: true }, { name: 'list scrollbar', hit: '[installed-list]', ok: true }], ...overrides,
    });
    const withSashes = (sashes: Sash[]) => { const built = layout(); return { ...built, endOfP0: { ...built.endOfP0, sashes } }; };

    it('DS-DIVIDER-6 passes a 1 px line with a transparent band and fails a 4 px band, hard since UX-P3.9', () => {
        expect(lineOf('main-transitive-details', withSashes([sash()]), 'DS-DIVIDER-6@main-transitive-details/sash')).toMatchObject({
            pass: true, status: 'hard', value: 'sash 1 px in rgb(43, 43, 43); band 4 px in rgba(0, 0, 0, 0), delay 0s; gap 1; hits 2/2',
        });
        expect(lineOf('main-transitive-details', withSashes([sash({ thickness: 4, background: 'rgba(0, 0, 0, 0)', band: { width: 0, background: 'rgb(43, 43, 43)', delay: '0s' }, gap: 4 })]), 'DS-DIVIDER-6@main-transitive-details/sash')?.pass).toBe(false);
        // The hit clause (follow-up 1): the sash taking the list scrollbar's press fails, as do unread hits.
        expect(lineOf('main-transitive-details', withSashes([sash({ hits: [{ name: 'list scrollbar', hit: '.nuiget-sash', ok: false }] })]), 'DS-DIVIDER-6@main-transitive-details/sash')).toMatchObject({ pass: false, value: 'sash 1 px in rgb(43, 43, 43); band 4 px in rgba(0, 0, 0, 0), delay 0s; gap 1; hits 0/1 (missed list scrollbar on .nuiget-sash)' });
        expect(lineOf('main-transitive-details', withSashes([sash({ hits: [] })]), 'DS-DIVIDER-6@main-transitive-details/sash')?.pass).toBe(false);
        // A 1 px line with no band: the 4 px band is part of the rule.
        expect(lineOf('main-transitive-details', withSashes([sash({ band: { width: 0, background: 'rgba(0, 0, 0, 0)', delay: '0s' } })]), 'DS-DIVIDER-6@main-transitive-details/sash')?.pass).toBe(false);
        expect(lineOf('main-transitive-details', withSashes([]), 'DS-DIVIDER-6@main-transitive-details/sash')).toMatchObject({ pass: false, value: 'not measurable (no sash)' });
    });

    it('DS-COLOR-5 sash fails an unfocused sash in the focus role and ignores the focused one', () => {
        expect(lineOf('main-installed-single', withSashes([sash()]), 'DS-COLOR-5@main-installed-single/sash')).toMatchObject({ pass: true, status: 'hard', value: 'sash: 0 of 1 unfocused in focusBorder' });
        expect(lineOf('main-installed-single', withSashes([sash({ outlineFocus: true })]), 'DS-COLOR-5@main-installed-single/sash')?.pass).toBe(false);
        expect(lineOf('main-installed-single', withSashes([sash({ outlineFocus: true, focused: true })]), 'DS-COLOR-5@main-installed-single/sash')).toMatchObject({ pass: true, value: 'sash: 0 of 0 unfocused in focusBorder' });
    });

    it('DS-TYPE-6 reads the versions DS-ROW-5 collapsed in a side bar cell that draws no metadata, never a pass on zero elements (UX-P3.fix-17)', () => {
        const facts = (overrides: Record<string, unknown>) => layout({ endOfP0: { ...layout().endOfP0, fonts: { root: 'sans', others: [] }, descriptionForeground: '#9d9d9d', ...overrides } as Layout['endOfP0'] });
        const compactRows = (count: number, compact = true) => Array.from({ length: count }, () => ({ compact }));
        const collapsed = (count: number, fontSize = 11, colour = 'rgb(157, 157, 157)') => Array.from({ length: count }, () => ({ fontSize, colour, selected: false }));
        const name = 'DS-TYPE-6@sidebar-browse-revalidating';
        const read = (overrides: Record<string, unknown>, state = 'sidebar-browse-revalidating', line = name) => lineOf(state, facts(overrides), line);
        // (a) every compact row's version collapsed at 11 in descriptionForeground: the declared reading passes.
        expect(read({ rows: compactRows(20), metaText: [], collapsedVersions: collapsed(20) })).toMatchObject({
            pass: true, status: 'hard', value: 'no metadata shown: version collapsed in 20 of 20 compact rows (DS-ROW-5); computed 11 ×20 (target 11); 0 off descriptionForeground; hovered 0 in list.hoverForeground, 0 off',
        });
        // (b) a row whose version is not collapsed and draws no metadata either: red.
        const partial = read({ rows: compactRows(20), metaText: [], collapsedVersions: collapsed(19) });
        expect(partial?.pass).toBe(false);
        expect(partial?.value.startsWith('no metadata shown: version collapsed in 19 of 20')).toBe(true);
        // (c) a collapsed version at another size, (d) in another colour: red.
        expect(read({ rows: compactRows(20), metaText: [], collapsedVersions: collapsed(20, 12) })?.pass).toBe(false);
        const offColour = read({ rows: compactRows(2), metaText: [], collapsedVersions: [...collapsed(1), ...collapsed(1, 11, 'rgb(204, 204, 204)')] });
        expect(offColour?.pass).toBe(false);
        expect(offColour?.value.endsWith('1 off descriptionForeground; hovered 0 in list.hoverForeground, 0 off')).toBe(true);
        // A selected row's collapsed version takes the selection's colour and is exempt from the colour check, as metadata is.
        expect(read({ rows: compactRows(2), metaText: [], collapsedVersions: [...collapsed(1), { fontSize: 11, colour: 'rgb(255, 255, 255)', selected: true }] }))
            .toMatchObject({ pass: true, value: 'no metadata shown: version collapsed in 2 of 2 compact rows (DS-ROW-5); computed 11 ×2 (target 11); 0 off descriptionForeground; hovered 0 in list.hoverForeground, 0 off' });
        // (e) no collapsed version recorded (absent, null over WebDriver, empty): still not measurable, never a pass.
        for (const collapsedVersions of [undefined, null, []]) {
            expect(read({ rows: compactRows(20), metaText: [], collapsedVersions })).toMatchObject({ pass: false, value: 'not measurable (no row metadata)' });
        }
        // (f) a main-panel cell keeps today's reading.
        expect(read({ rows: compactRows(20, false), metaText: [], collapsedVersions: collapsed(20) }, 'main-installed-single', 'DS-TYPE-6@main-installed-single'))
            .toMatchObject({ pass: false, value: 'not measurable (no row metadata)' });
        // (g) a cell that draws metadata keeps its ordinary line, whatever collapsed beside it.
        expect(read({ rows: compactRows(20), metaText: [{ kind: 'meta', fontSize: 11, colour: 'rgb(157, 157, 157)', selected: false }], collapsedVersions: collapsed(19) }))
            .toMatchObject({ pass: true, value: 'meta 11 (target 11); 0 meta off descriptionForeground; hovered 0 in list.hoverForeground, 0 off' });
    });

    it('prints a hard scope as pending on the item a state names in pendingStates, for a layout rule and a pixel rule (UX-P3.fix-6 precommit-review)', () => {
        // No product rule uses pendingStates since UX-P4.fix-24 (DS-STATE-1's Consolidate cell, from UX-P5.3b's push 1 to its closing, aside); the mechanism stays, so a synthetic rule keeps its branch tested.
        const synthetic: RuleDefinition[] = [
            rule('X-PENDING-LAYOUT', { helper: 3, scopes: { 'main-installed': 'hard' }, tolerance: TOLERANCES.containment, pendingStates: { 'main-installed-single': 'P9.9' } }),
            rule('X-PENDING-PIXELS', { helper: 3, scopes: { 'main-installed': 'hard' }, tolerance: TOLERANCES.containment, pixels: true, pendingStates: { 'main-installed-single': 'P9.9' } }),
        ];
        const rules = RULES as RuleDefinition[];
        rules.push(...synthetic);
        try {
            const layoutLine = (state: string) => measureLines(state, layout(), 'modern').find(line => line.name === `X-PENDING-LAYOUT@${state}`);
            expect(layoutLine('main-installed-single')?.status).toEqual({ pending: 'P9.9' });
            expect(layoutLine('main-installed-empty')?.status).toBe('hard');
            const pixelLine = (state: string) => pixelRuleLines(state, 1200, 'dark-modern', 'ui', { 'X-PENDING-PIXELS': { value: 'read', pass: true } }).find(line => line.name === `X-PENDING-PIXELS@${state}`);
            expect(pixelLine('main-installed-single')).toEqual({ name: 'X-PENDING-PIXELS@main-installed-single', value: 'read', status: { pending: 'P9.9' }, pass: true });
            expect(pixelLine('main-installed-empty')?.status).toBe('hard');
        } finally {
            rules.splice(rules.length - synthetic.length, synthetic.length);
        }
    });

    it('prints a hard scope as pending on the item a theme names in pendingThemes, for a layout rule and a pixel rule (UX-P4.fix-13; synthetic since UX-P4.fix-15)', () => {
        // No product rule uses pendingThemes since UX-P4.fix-15; the mechanism stays, so synthetic rules keep both readers tested.
        const synthetic: RuleDefinition[] = [
            rule('X-PENDING-THEME-LAYOUT', { helper: 3, scopes: { 'main-installed': 'hard' }, tolerance: TOLERANCES.containment, pendingThemes: { 'dark-2026': 'P9.9' } }),
            rule('X-PENDING-THEME-PIXELS', { helper: 3, scopes: { 'main-installed': 'hard' }, tolerance: TOLERANCES.containment, pixels: true, pendingThemes: { 'dark-2026': 'P9.9' } }),
        ];
        expect(RULES.filter(entry => entry.pendingThemes !== undefined)).toEqual([]);
        const rules = RULES as RuleDefinition[];
        rules.push(...synthetic);
        try {
            const layoutLine = (theme?: string) => measureLines('main-installed-single', layout(), 'modern', {}, undefined, 1200, undefined, theme).find(entry => entry.name === 'X-PENDING-THEME-LAYOUT@main-installed-single');
            // The line is still evaluated under a pending theme: it prints its value and verdict (a synthetic id has no helper).
            expect(layoutLine('dark-2026')).toEqual({ name: 'X-PENDING-THEME-LAYOUT@main-installed-single', value: 'not measurable (no helper)', status: { pending: 'P9.9' }, pass: false });
            expect(layoutLine('light-2026')?.status).toBe('hard');
            expect(layoutLine()?.status).toBe('hard');
            const pixelLine = (theme: string) => pixelRuleLines('main-installed-single', 1200, theme, 'ui', { 'X-PENDING-THEME-PIXELS': { value: 'read', pass: false } }).find(entry => entry.name === 'X-PENDING-THEME-PIXELS@main-installed-single');
            expect(pixelLine('dark-2026')).toEqual({ name: 'X-PENDING-THEME-PIXELS@main-installed-single', value: 'read', status: { pending: 'P9.9' }, pass: false });
            expect(pixelLine('light-2026')?.status).toBe('hard');
        } finally {
            rules.splice(rules.length - synthetic.length, synthetic.length);
        }
        // DS-STATE-6 is hard in the two 2026 themes: an off colour fails there.
        const busy = { testId: 'package-row-fluentvalidation', ariaBusy: true, glyph: { w: 16, h: 16 }, colour: 'rgb(191, 191, 191)', slotEnd: 6, glyphEnd: 9, centreDy: 0, actions: 0, status: 'Uninstalling' };
        const off = layout({ endOfP0: { ...layout().endOfP0, stateCells: { ...layout().endOfP0.stateCells, busyRows: [busy] } } as Layout['endOfP0'] });
        for (const theme of ['dark-2026', 'light-2026']) {
            expect(measureLines('main-installed-busy', off, 'modern', {}, undefined, 1200, undefined, theme).find(entry => entry.name === 'DS-STATE-6@main-installed-busy')).toMatchObject({ status: 'hard', pass: false, value: expect.stringContaining('; off: colour rgb(191, 191, 191) (expected icon.foreground)') });
        }
    });

    it('DS-SCROLL-2 asks the token shadow of a list scrolled from its top and none at its top, in its three states only', () => {
        const scroller = (scrollTop: number, shadow: string) => ({ label: '[installed-list]', left: 0, top: 0, width: 300, height: 200, right: 300, size: 8, thumb: 50, backdrop: 'rgb(30, 30, 30)', scrollTop, shadow });
        const bars = (...scrollers: Array<ReturnType<typeof scroller>>) => layout({ scrollbar: { rootColor: 'auto', slider: '#79797966', scrollers, shadowColour: 'rgb(0, 0, 0)' } });
        const token = 'rgb(0, 0, 0) 0px 6px 6px -6px inset';
        expect(lineOf('main-transitive-expanded', bars(scroller(120, 'none')), 'DS-SCROLL-2@main-transitive-expanded')).toMatchObject({ pass: false, status: 'hard', value: `[installed-list] scrollTop 120, shadow none (token ${token})` });
        expect(lineOf('main-transitive-expanded', bars(scroller(120, token)), 'DS-SCROLL-2@main-transitive-expanded')?.pass).toBe(true);
        // Another colour or geometry is not the token's.
        expect(lineOf('main-transitive-expanded', bars(scroller(120, 'rgb(255, 0, 0) 0px 6px 6px -6px inset')), 'DS-SCROLL-2@main-transitive-expanded')?.pass).toBe(false);
        expect(lineOf('main-transitive-expanded', bars(scroller(120, 'rgb(0, 0, 0) 0px 3px 6px -6px inset')), 'DS-SCROLL-2@main-transitive-expanded')?.pass).toBe(false);
        // At its top a list draws none (a taller window), and a shadow there fails.
        expect(lineOf('main-transitive-expanded', bars(scroller(0, 'none')), 'DS-SCROLL-2@main-transitive-expanded')?.pass).toBe(true);
        expect(lineOf('main-transitive-expanded', bars(scroller(0, token)), 'DS-SCROLL-2@main-transitive-expanded')?.pass).toBe(false);
        expect(lineOf('main-transitive-expanded', layout({ scrollbar: { rootColor: 'auto', slider: '#79797966', scrollers: [] } }), 'DS-SCROLL-2@main-transitive-expanded')?.pass).toBe(false);
        expect(lineOf('main-installed-single', bars(scroller(120, 'none')), 'DS-SCROLL-2@main-installed-single')).toBeUndefined();
    });
});

describe('UX-P3.10: the state-cell clauses, hard since push E (design-advisor opening ruling of 2026-11-14, DO 4)', () => {
    const withCells = (cells: Record<string, unknown>, heights: Partial<Heights> = {}) => layout({ endOfP0: { ...layout().endOfP0, stateCells: { ...layout().endOfP0.stateCells, ...cells } } as Layout['endOfP0'] }, heights);

    it('reads disabled labels against disabledForeground at opacity 1, and the side bar\'s disabled icon buttons (DS-COLOR-6)', () => {
        const name = 'DS-COLOR-6@main-browse-multi-install-dialog/labels';
        expect(lineOf('main-browse-multi-install-dialog', withCells({ disabledLabels: [{ label: 'Unsupported.csproj', colour: 'rgb(90, 90, 90)', opacity: '1' }] }), name))
            .toMatchObject({ pass: true, status: 'hard', value: 'disabled labels 1: colour rgb(90, 90, 90), opacity 1 (target rgb(90, 90, 90), 1): Unsupported.csproj' });
        expect(lineOf('main-browse-multi-install-dialog', withCells({ disabledLabels: [{ label: 'Unsupported.csproj', colour: 'rgb(204, 204, 204)', opacity: '0.4' }] }), name)?.pass).toBe(false);
        expect(lineOf('main-browse-multi-install-dialog', withCells({ disabledLabels: [] }), name)).toMatchObject({ pass: false, value: 'not measurable (no disabled label)' });
        expect(lineOf('main-browse-multi-install-dialog', withCells({ clauseError: 'TypeError: x' }), name)).toMatchObject({ pass: false, value: 'not measurable (collector: TypeError: x)' });
        // The dialog only (follow-up 1, F2): the side bar's no-match cell has no disabled label, only the icon button.
        expect(lineOf('sidebar-updates-nomatch', withCells({ disabledLabels: [] }), 'DS-COLOR-6@sidebar-updates-nomatch/labels')).toBeUndefined();
        const button: Heights['iconButtons'][number] = { inHeader: true, width: 22, height: 22, hit: { width: 24, height: 24 }, label: 'Update all (0)', glyph: { w: 16, h: 16 }, colour: 'rgb(90, 90, 90)', background: 'rgba(0, 0, 0, 0)', radius: '5px', disabled: true, hovered: false, band: undefined, listFocused: false, multi: false, severity: false };
        expect(lineOf('sidebar-updates-nomatch', layout({}, { iconButtons: [button] }), 'DS-COLOR-6@sidebar-updates-nomatch/icon-buttons'))
            .toMatchObject({ pass: true, status: 'hard', value: 'disabled 1: colour rgb(90, 90, 90) (target disabledForeground)' });
    });

    it('reads a compact skeleton bar from the pane against the level-1 row name, per look (DS-INSET-1 skeleton)', () => {
        const name = 'DS-INSET-1@sidebar-installed-loading/skeleton';
        expect(lineOf('sidebar-installed-loading', withCells({ skeletonBars: [8, 8, 8] }), name))
            .toMatchObject({ pass: false, status: 'hard', value: 'skeleton bars at 8 ×3 from the pane (target 28, the level-1 row name)' });
        expect(lineOf('sidebar-installed-loading', withCells({ skeletonBars: [28, 28.5, 27.4] }), name)?.pass).toBe(true);
        expect(lineOf('sidebar-installed-loading', withCells({ skeletonBars: [20] }), name, 'classic')?.pass).toBe(true);
        expect(lineOf('sidebar-installed-loading', withCells({ skeletonBars: [] }), name)).toMatchObject({ pass: false, value: 'not measurable (no compact skeleton row)' });
    });

    it('reads the details skeleton\'s first mark from the details pane against its 20 px content inset, in both looks (DS-INSET-1 details-skeleton, UX-P3.10)', () => {
        const name = 'DS-INSET-1@main-details-loading/details-skeleton';
        expect(lineOf('main-details-loading', withCells({ detailsSkeletonMarks: [46, 46, 46] }), name))
            .toMatchObject({ pass: false, status: 'hard', value: 'skeleton marks at 46 ×3 from the pane (target 20, the details content inset)' });
        expect(lineOf('main-details-loading', withCells({ detailsSkeletonMarks: [20, 20.5, 19.4] }), name)?.pass).toBe(true);
        expect(lineOf('main-readme-loading', withCells({ detailsSkeletonMarks: [20, 20, 20] }), 'DS-INSET-1@main-readme-loading/details-skeleton', 'classic')?.pass).toBe(true);
        expect(lineOf('main-details-loading', withCells({ detailsSkeletonMarks: [] }), name)).toMatchObject({ pass: false, value: 'not measurable (no details skeleton row)' });
        // Only the two loading cells read it.
        expect(lineOf('main-details-error', withCells({ detailsSkeletonMarks: [46] }), 'DS-INSET-1@main-details-error/details-skeleton')).toBeUndefined();
    });

    it('reads a Consolidate pane\'s Projects section 20 below the tab panel\'s top and 20 above the next block (DS-INSET-4 lead, UX-P5.3c)', () => {
        const name = 'DS-INSET-4@main-consolidate-details/lead';
        expect(lineOf('main-consolidate-details', withCells({ detailsLead: { caption: 20, below: 20 } }), name))
            .toMatchObject({ pass: true, status: 'hard', value: 'caption 20 (target 20); next block 20 (target 20)' });
        expect(lineOf('main-consolidate-details', withCells({ detailsLead: { caption: 36, below: 20 } }), name)?.pass).toBe(false);
        expect(lineOf('main-consolidate-details', withCells({ detailsLead: { caption: 20, below: 4 } }), name)?.pass).toBe(false);
        expect(lineOf('main-consolidate-details', withCells({ detailsLead: { caption: 20, below: null } }), name)).toMatchObject({ pass: true, value: 'caption 20 (target 20); no next block' });
        expect(lineOf('main-consolidate-details', withCells({ detailsLead: { caption: null, below: 20 } }), name)).toMatchObject({ pass: false, value: 'not measurable (no Projects section)' });
        expect(lineOf('main-consolidate-details', withCells({ detailsLead: undefined }), name)).toMatchObject({ pass: false, value: 'not measurable (no Projects section)' });
        // Only the Consolidate pane reads it.
        expect(lineOf('main-installed-details', withCells({ detailsLead: { caption: 20, below: 20 } }), 'DS-INSET-4@main-installed-details/lead')).toBeUndefined();
    });

    it('reads the value lefts over every list of a details section with two lists, each value right of its term (DS-ALIGN-1 section, UX-P5.fix-19)', () => {
        const name = 'DS-ALIGN-1@main-consolidate-details/section';
        const two = (second: number, term = 441) => [{ lists: 2, values: [{ value: 569, term: 441 }, { value: 569, term: 441 }, { value: second, term }] }];
        expect(lineOf('main-consolidate-details', withCells({ detailsSections: two(569) }), name))
            .toMatchObject({ pass: true, status: 'hard', value: 'value left spread 0 (2 lists, 3 values)' });
        // Today's two columns: the Not Changed value 23 left of the Projects values.
        expect(lineOf('main-consolidate-details', withCells({ detailsSections: two(546) }), name)).toMatchObject({ pass: false, value: 'value left spread 23 (2 lists, 3 values)' });
        // A list collapsed to one column puts every value at its term's left: spread 0, still a failure.
        expect(lineOf('main-consolidate-details', withCells({ detailsSections: [{ lists: 2, values: [{ value: 441, term: 441 }, { value: 441, term: 441 }] }] }), name))
            .toMatchObject({ pass: false, value: 'value left spread 0 (2 lists, 2 values); 2 values not right of their term' });
        expect(lineOf('main-consolidate-details', withCells({ detailsSections: [] }), name)).toMatchObject({ pass: false, value: 'not measurable (no section with two lists)' });
        expect(lineOf('main-consolidate-details', withCells({ detailsSections: undefined }), name)).toMatchObject({ pass: false, value: 'not measurable (no section with two lists)' });
        // Only the Consolidate pane reads it.
        expect(lineOf('main-installed-details', withCells({ detailsSections: two(569) }), 'DS-ALIGN-1@main-installed-details/section')).toBeUndefined();
    });

    it('reads the details tab panel\'s first block at the 20 px content inset under the strip (DS-INSET-4 panel-top, UX-P5.fix-3)', () => {
        const name = 'DS-INSET-4@main-details-error/panel-top';
        expect(lineOf('main-details-error', withCells({ detailsPanelTop: { first: 4, underStrip: 0 } }), name))
            .toMatchObject({ pass: false, status: 'hard', value: 'first block 4 (target 20); panel under strip 0 (target 0)' });
        expect(lineOf('main-details-loading', withCells({ detailsPanelTop: { first: 20.5, underStrip: -0.5 } }), 'DS-INSET-4@main-details-loading/panel-top')?.pass).toBe(true);
        expect(lineOf('main-readme-error', withCells({ detailsPanelTop: { first: 20, underStrip: 2 } }), 'DS-INSET-4@main-readme-error/panel-top', 'classic')?.pass).toBe(false);
        expect(lineOf('main-installed-details', withCells({ detailsPanelTop: undefined }), 'DS-INSET-4@main-installed-details/panel-top'))
            .toMatchObject({ pass: false, value: 'not measurable (no details tab panel)' });
        // The transitive details have no tabs, and a list cell is outside the clause.
        expect(lineOf('main-transitive-details', withCells({ detailsPanelTop: { first: 20, underStrip: 0 } }), 'DS-INSET-4@main-transitive-details/panel-top')).toBeUndefined();
        expect(lineOf('main-installed-single', withCells({ detailsPanelTop: { first: 20, underStrip: 0 } }), 'DS-INSET-4@main-installed-single/panel-top')).toBeUndefined();
    });

    it('reads a banner of the details facts at the 20 px content inset with no inline padding (DS-INSET-4 facts-banner, UX-P5.fix-7)', () => {
        const name = 'DS-INSET-4@main-details-offline/facts-banner';
        expect(lineOf('main-details-offline', withCells({ detailsFactsBanner: [{ start: 40, padStart: 20, padEnd: 20, top: 0, padTop: 0, padBottom: 0, below: 12 }] }), name))
            .toMatchObject({ pass: false, status: 'hard', value: 'facts banner 1: glyph at 40 from the pane (target 20, the details content inset); inline padding 20/20 (target 0); top 0 (target 0), block padding 0/0 (target 0); next block 12 below (target 12)' });
        // UX-P5.fix-7 (GOLDEN ruling 1, DO 5): proving run 45906846647 (crop a2ccaf9e…, sidecar a14a308a…) read the banner's 4 px block
        // padding and the description touching it; the extension fails it and passes the ruled 0/0 and 12.
        expect(lineOf('main-details-offline', withCells({ detailsFactsBanner: [{ start: 20, padStart: 0, padEnd: 0, top: 0, padTop: 4, padBottom: 4, below: 0 }] }), name))
            .toMatchObject({ pass: false, value: 'facts banner 1: glyph at 20 from the pane (target 20, the details content inset); inline padding 0/0 (target 0); top 0 (target 0), block padding 4/4 (target 0); next block 0 below (target 12)' });
        expect(lineOf('main-details-offline', withCells({ detailsFactsBanner: [{ start: 20, padStart: 0, padEnd: 0, top: 0, padTop: 0, padBottom: 0, below: 12 }] }), name)?.pass).toBe(true);
        // UX-P5.2b (design-advisor follow-up 1): a notice with a message reads the gap inside it and the next block from its end; the
        // local 34.2 came from the collector's old origin (the banner's bottom, past the message).
        const deprecated = 'DS-INSET-4@main-details-deprecated/facts-banner';
        expect(lineOf('main-details-deprecated', withCells({ detailsFactsBanner: [{ start: 20, padStart: 0, padEnd: 0, top: 0, padTop: 0, padBottom: 0, below: 12, inner: [4] }] }), deprecated))
            .toMatchObject({ pass: true, value: 'facts banner 1: glyph at 20 from the pane (target 20, the details content inset); inline padding 0/0 (target 0); top 0 (target 0), block padding 0/0 (target 0); next block 12 below (target 12); in the notice 4 below the banner (target 4)' });
        expect(lineOf('main-details-deprecated', withCells({ detailsFactsBanner: [{ start: 20, padStart: 0, padEnd: 0, top: 0, padTop: 0, padBottom: 0, below: 12, inner: [0] }] }), deprecated)?.pass).toBe(false);
        expect(lineOf('main-details-deprecated', withCells({ detailsFactsBanner: [{ start: 20, padStart: 0, padEnd: 0, top: 0, padTop: 0, padBottom: 0, below: 34.2, inner: [4] }] }), deprecated)?.pass).toBe(false);
        expect(lineOf('main-details-offline', withCells({ detailsFactsBanner: [{ start: 20, padStart: 0, padEnd: 0, top: 0, padTop: 0, padBottom: 0, below: null }] }), name))
            .toMatchObject({ pass: true, value: expect.stringContaining('next block none below') });
        expect(lineOf('main-details-offline', withCells({ detailsFactsBanner: [] }), name))
            .toMatchObject({ pass: false, value: 'not measurable (no banner in the details facts)' });
        // Only the offline cell reads the clause; it also reads panel-top.
        expect(lineOf('main-details-error', withCells({ detailsFactsBanner: [{ start: 20, padStart: 0, padEnd: 0, top: 0, padTop: 0, padBottom: 0, below: 12 }] }), 'DS-INSET-4@main-details-error/facts-banner')).toBeUndefined();
        expect(lineOf('main-details-offline', withCells({ detailsPanelTop: { first: 20, underStrip: 0 } }), 'DS-INSET-4@main-details-offline/panel-top')?.pass).toBe(true);
    });

    it('reads every state outside the banner list for a banner: none passes, one fails, absent facts are not measurable (DS-ALIGN-2 banner-list, UX-P5.fix-41)', () => {
        const name = 'DS-ALIGN-2@main-installed-single/banner-list';
        expect(BANNER_LIST_STATUS).toBe('hard');
        expect(lineOf('main-installed-single', layout(), name)).toMatchObject({ pass: false, value: 'not measurable (no banner facts)' });
        expect(lineOf('main-installed-single', withCells({ bannerMarks: [] }), name))
            .toMatchObject({ pass: true, status: 'hard', value: '0 banners outside the banner list (target 0)' });
        const one = lineOf('main-installed-single', withCells({ bannerMarks: [{ delta: 0.6, lines: 1, action: null }] }), name);
        expect(one).toMatchObject({ pass: false, value: expect.stringMatching(/^1 banners outside the banner list \(target 0\): /) });
        expect(one?.value).toContain('1 banners (0 wrapped');
        // A listed state reads banner-mark, never banner-list.
        expect(lineOf('main-sources-error', withCells({ bannerMarks: [] }), 'DS-ALIGN-2@main-sources-error/banner-list')).toBeUndefined();
        // Every state group that lists banner-mark lists banner-list beside it.
        for (const [group, state] of [['main-installed', 'main-installed-single'], ['main-updates', 'main-updates'], ['browse', 'main-browse-results'], ['details', 'main-installed-details'], ['dialogs', 'main-installed-bulk-dialog'], ['sources', 'main-sources'], ['sidebar', 'sidebar-sections']] as const) {
            expect(elementGroups(group, state), group).toEqual(expect.arrayContaining(['banner-mark', 'banner-list']));
        }
    });

    it('reads a banner of the sources dialog\'s body on content boxes: no block padding, the body\'s gap 8 above and below (DS-GRID-2a dialog-body, UX-P5.fix-40)', () => {
        const name = 'DS-GRID-2a@main-sources-error/dialog-body';
        expect(DIALOG_BODY_STATES).toEqual(['main-sources-error']);
        // The tree before the CSS (the ruling's arithmetic): the banner's own 4/4 on the body's 8 gives 12 and 12 between content boxes.
        expect(lineOf('main-sources-error', withCells({ dialogBodyBanner: [{ padTop: 4, padBottom: 4, above: 12, below: 12 }] }), name))
            .toMatchObject({ pass: false, status: DIALOG_BODY_STATUS, value: 'dialog body banner 1: block padding 4/4 (target 0); above 12, below 12 (target 8, the body\'s gap)' });
        expect(lineOf('main-sources-error', withCells({ dialogBodyBanner: [{ padTop: 0, padBottom: 0, above: 8, below: 8 }] }), name))
            .toMatchObject({ pass: true, value: 'dialog body banner 1: block padding 0/0 (target 0); above 8, below 8 (target 8, the body\'s gap)' });
        // A banner that ends the body (an error with no kept list) has no gap below: printed, not asserted.
        expect(lineOf('main-sources-error', withCells({ dialogBodyBanner: [{ padTop: 0, padBottom: 0, above: 8, below: null }] }), name))
            .toMatchObject({ pass: true, value: 'dialog body banner 1: block padding 0/0 (target 0); above 8, below none (target 8, the body\'s gap)' });
        expect(lineOf('main-sources-error', withCells({ dialogBodyBanner: [{ padTop: 0, padBottom: 0, above: 12, below: 8 }] }), name)?.pass).toBe(false);
        expect(lineOf('main-sources-error', withCells({ dialogBodyBanner: [] }), name))
            .toMatchObject({ pass: false, value: 'not measurable (no banner in the dialog body)' });
        // The scope is the clause's own, never DS-GRID-2a's `gaps …` reading, and only its state reads it.
        expect(lineOf('main-sources-error', withCells({ dialogBodyBanner: [{ padTop: 0, padBottom: 0, above: 8, below: 8 }] }), name)?.value).not.toMatch(/^gaps /);
        expect(lineOf('main-sources', withCells({ dialogBodyBanner: [{ padTop: 0, padBottom: 0, above: 8, below: 8 }] }), 'DS-GRID-2a@main-sources/dialog-body')).toBeUndefined();
    });

    it('reads a dialog check box\'s label and description, a disabled one\'s colour, and the add form\'s message inset (UX-P5.fix-9)', () => {
        const today = { dialogCheckLabels: [{ label: 'Stored in clear text: a %VAR% placeholder is read from the environment when the source is used', described: [], disabled: true, colour: 'rgb(204, 204, 204)', opacity: '1' }], formMessages: [{ start: 16, pad: '4px 16px' }] };
        const ruled = { dialogCheckLabels: [{ label: 'Store the password encrypted', described: ['A %VAR% placeholder is read from the environment and stored in clear text.'], disabled: true, colour: 'rgba(204, 204, 204, 0.5)', opacity: '1' }], formMessages: [{ start: 0, pad: '0px' }] };
        const line = (cells: Record<string, unknown>, name: string) => lineOf('main-sources-add-invalid', withCells(cells), name);
        // The reading of the committed form (local run, UX-P5.fix-9 push 1).
        expect(line(today, 'DS-COPY-3@main-sources-add-invalid/check-labels')).toMatchObject({ pass: false, status: 'hard', value: 'check box labels 1: label "Stored in clear text: a %VAR% placeholder is read from the environment when the source is used"' });
        expect(line(today, 'DS-INSET-1@main-sources-add-invalid/form-message')).toMatchObject({ pass: false, value: 'form messages 1: glyph 16 from the field edge (target 0); padding 4px 16px (target 0px)' });
        expect(line(ruled, 'DS-COPY-3@main-sources-add-invalid/check-labels')).toMatchObject({ pass: true, value: 'check box labels 1: no period or colon; descriptions end with a full stop' });
        expect(line(ruled, 'DS-INSET-1@main-sources-add-invalid/form-message')?.pass).toBe(true);
        expect(line({ dialogCheckLabels: [{ ...ruled.dialogCheckLabels[0], described: ['No period'] }] }, 'DS-COPY-3@main-sources-add-invalid/check-labels')).toMatchObject({ pass: false, value: 'check box labels 1: description "No period"' });
        expect(line({ dialogCheckLabels: [] }, 'DS-COPY-3@main-sources-add-invalid/check-labels')).toMatchObject({ pass: false, value: 'not measurable (no check box in a dialog)' });
        expect(line({ dialogCheckLabels: [{ ...ruled.dialogCheckLabels[0], disabled: false }] }, 'DS-COLOR-6@main-sources-add-invalid/check-labels')).toMatchObject({ pass: false, value: 'not measurable (no disabled check box)' });
        // The disabled label against the layout's disabledForeground (rgb(90, 90, 90) in the test layout).
        expect(line(today, 'DS-COLOR-6@main-sources-add-invalid/check-labels')).toMatchObject({ pass: false, status: 'hard', value: 'disabled check box labels 1: colour rgb(204, 204, 204), opacity 1 (target rgb(90, 90, 90), 1)' });
        expect(line({ dialogCheckLabels: [{ ...ruled.dialogCheckLabels[0], colour: 'rgb(90, 90, 90)' }] }, 'DS-COLOR-6@main-sources-add-invalid/check-labels')?.pass).toBe(true);
        expect(line({ formMessages: [] }, 'DS-INSET-1@main-sources-add-invalid/form-message')).toMatchObject({ pass: false, value: 'not measurable (no form message)' });
        // Only the add form's invalid cell reads the clauses.
        expect(lineOf('main-sources', withCells(ruled), 'DS-COPY-3@main-sources/check-labels')).toBeUndefined();
    });

    it('reads each advisory line\'s glyph and colour against its severity\'s level (DS-STATE-4 advisories, UX-P5.2b)', () => {
        const name = 'DS-STATE-4@main-installed-details/advisories';
        const colours = { error: 'rgb(241, 76, 76)', warning: 'rgb(204, 167, 0)', info: 'rgb(55, 148, 255)' };
        // Today's form before the item: a warning glyph in the warning colour on a High line.
        expect(lineOf('main-installed-details', withCells({ detailsAdvisories: { lines: [{ word: 'High', codicon: 'warning', colour: colours.warning }], colours } }), name))
            .toMatchObject({ pass: false, status: 'hard', value: 'advisory lines 1: High warning; off High warning rgb(204, 167, 0) (Critical and High error, Moderate warning, Low info)' });
        expect(lineOf('main-installed-details', withCells({ detailsAdvisories: { lines: [{ word: 'High', codicon: 'error', colour: colours.error }, { word: 'Moderate', codicon: 'warning', colour: colours.warning }, { word: 'Low', codicon: 'info', colour: colours.info }], colours } }), name))
            .toMatchObject({ pass: true, value: 'advisory lines 3: High error, Low info, Moderate warning; glyph colours on their level (Critical and High error, Moderate warning, Low info)' });
        expect(lineOf('main-installed-details', withCells({ detailsAdvisories: { lines: [], colours } }), name)).toMatchObject({ pass: false, value: 'not measurable (no advisory line)' });
        // The deprecated cell reads the notice's banner, not the clause.
        expect(lineOf('main-details-deprecated', withCells({ detailsAdvisories: { lines: [], colours } }), 'DS-STATE-4@main-details-deprecated/advisories')).toBeUndefined();
    });

    it('reads a wrapped compact message leaf as body text, a one-line leaf at the row\'s 22 px (DS-TYPE-4 message-leaf)', () => {
        const name = 'DS-TYPE-4@sidebar-all-projects-updates/message-leaf';
        expect(lineOf('sidebar-all-projects-updates', withCells({ messageLeaves: [{ lineHeight: 22, height: 22, lines: 1 }, { lineHeight: 22, height: 44, lines: 2 }] }), name))
            .toMatchObject({ pass: false, status: 'hard', value: '1 line: height 22, line 22 (target 22); 2 lines: height 44, line 22 (target 40.2, line 18.2)' });
        expect(lineOf('sidebar-all-projects-updates', withCells({ messageLeaves: [{ lineHeight: 18.2, height: 22, lines: 1 }, { lineHeight: 18.2, height: 40.2, lines: 2 }] }), name)?.pass).toBe(true);
        expect(lineOf('sidebar-all-projects-tools', withCells({ messageLeaves: [] }), 'DS-TYPE-4@sidebar-all-projects-tools/message-leaf')).toMatchObject({ pass: false, value: 'not measurable (no compact message leaf)' });
    });

    it('reads the details pane\'s version select: at most 50 unpinned options, one Show All, last (DS-OVERFLOW-8 version-options, UX-P5.fix-42)', () => {
        const name = 'DS-OVERFLOW-8@main-details-readme/version-options';
        const read = (versionOptions: { options: number; unpinned: number; showAll: number; showAllLast: boolean } | null) => lineOf('main-details-readme', withCells({ versionOptions }), name);
        expect(RULES.find(rule => rule.id === 'DS-OVERFLOW-8')?.scopes).toEqual({ 'version-options': 'hard' });
        expect(read({ options: 52, unpinned: 50, showAll: 1, showAllLast: true })).toMatchObject({ pass: true, value: 'options 52, unpinned 50, show-all 1' });
        expect(read({ options: 30, unpinned: 29, showAll: 0, showAllLast: true })).toMatchObject({ pass: true, value: 'options 30, unpinned 29, show-all 0' });
        expect(read({ options: 53, unpinned: 51, showAll: 1, showAllLast: true })).toMatchObject({ pass: false });
        expect(read({ options: 52, unpinned: 50, showAll: 1, showAllLast: false })).toMatchObject({ pass: false, value: 'options 52, unpinned 50, show-all 1 (not last)' });
        expect(read({ options: 53, unpinned: 50, showAll: 2, showAllLast: true })).toMatchObject({ pass: false });
        expect(read(null)?.value).toContain('not measurable');
    });

    it('reads a dialog list item\'s wrapping: an id segment, a version and "→ <new>" each on one line unless wider than the item (DS-OVERFLOW-7 dialog-list, UX-P4.fix-14)', () => {
        const name = 'DS-OVERFLOW-7@sidebar-update-all-dialog/dialog-list';
        const piece = (text: string, lines = 1, width = 40) => ({ text, lines, width });
        const item = (text: string, lines: number, pieces: Array<ReturnType<typeof piece>>, arrows: Array<{ sameLine: boolean; width: number }>, width = 220) => ({ text, width, lines, pieces, arrows });
        const whole = item('Microsoft.Extensions.AI.Abstractions 9.0.0 → 9.1.0', 2, [piece('Microsoft.'), piece('Extensions.'), piece('AI.'), piece('Abstractions'), piece('9.0.0'), piece('→', 1, 15), piece('9.1.0')], [{ sameLine: true, width: 55 }]);
        const short = item('Dapper 2.1.35 → 2.1.89', 1, [piece('Dapper'), piece('2.1.35'), piece('→', 1, 15), piece('2.1.89')], [{ sameLine: true, width: 55 }]);
        const line = (items: unknown[], state = 'sidebar-update-all-dialog', rule = name) => lineOf(state, withCells({ dialogListLines: items }), rule);
        expect(line([whole, short])).toMatchObject({ pass: true, status: 'hard', value: 'list items 2, wrapped 1: ok' });
        // An id segment on two lines, narrower than the item: off.
        const split = item('Microsoft.Extensions.AI.Abstractions 9.0.0 → 9.1.0', 2, [piece('Microsoft.'), piece('Extensions.'), piece('AI.'), piece('Abstractions', 2, 90), piece('9.0.0'), piece('→', 1, 15), piece('9.1.0')], [{ sameLine: true, width: 55 }]);
        expect(line([short, split])).toMatchObject({ pass: false, value: 'list items 2, wrapped 1; off 1: "Microsoft.Extensions.AI.Abstractions 9.0.0 → 9.1.0"' });
        // The arrow ending a line, apart from its version: off.
        const parted = item('Polly 8.4.2 → 8.9.1', 2, [piece('Polly'), piece('8.4.2'), piece('→', 1, 15), piece('8.9.1')], [{ sameLine: false, width: 55 }]);
        expect(line([parted])).toMatchObject({ pass: false, value: 'list items 1, wrapped 1; off 1: "Polly 8.4.2 → 8.9.1"' });
        // A part wider than the item breaks inside itself: forced, not off.
        const wide = item('Very.Long.Package 1.0.0-preview.20261119.123456789 → 2.0.0', 3, [piece('Very.'), piece('Long.'), piece('Package'), piece('1.0.0-preview.20261119.123456789', 2, 300), piece('→', 1, 15), piece('2.0.0')], [{ sameLine: true, width: 55 }]);
        expect(line([wide])).toMatchObject({ pass: true, value: 'list items 1, wrapped 1: ok; forced 1' });
        expect(line([item('A 1 → 2', 2, [piece('A'), piece('1'), piece('→', 1, 15), piece('2')], [{ sameLine: false, width: 300 }])])).toMatchObject({ pass: true, value: 'list items 1, wrapped 1: ok; forced 1' });
        expect(line([])).toMatchObject({ pass: false, value: 'not measurable (no dialog list item)' });
        expect(lineOf('main-installed-bulk-dialog', withCells({ dialogListLines: [item('Serilog', 1, [piece('Serilog')], [])] }), 'DS-OVERFLOW-7@main-installed-bulk-dialog/dialog-list')).toMatchObject({ pass: true, value: 'list items 1, wrapped 0: ok' });
        // Only the dialog list states: a dialog without a list prints no line.
        expect(lineOf('sidebar-uninstall-dialog', withCells({ dialogListLines: [parted] }), 'DS-OVERFLOW-7@sidebar-uninstall-dialog/dialog-list')).toBeUndefined();
    });

    it('reads a dialog list\'s items: a package and its versions without a colon, as a row writes them (DS-COPY-2 dialog-list, UX-P4.fix-5)', () => {
        const name = 'DS-COPY-2@sidebar-update-all-dialog/dialog-list';
        expect(lineOf('sidebar-update-all-dialog', withCells({ dialogListItems: ['Dapper 2.1.35 → 2.1.89', 'Polly 8.4.2 → 8.9.1'] }), name)).toMatchObject({ pass: true, value: 'list items 2: ok' });
        expect(lineOf('main-installed-bulk-dialog', withCells({ dialogListItems: ['Serilog'] }), 'DS-COPY-2@main-installed-bulk-dialog/dialog-list')).toMatchObject({ pass: true, value: 'list items 1: ok' });
        expect(lineOf('sidebar-update-all-dialog', withCells({ dialogListItems: ['Dapper: 2.1.35 → 2.1.89', 'Polly: 8.4.2 → 8.9.1', 'xunit 2.9.0 → 2.9.3'] }), name))
            .toMatchObject({ pass: false, value: 'list items 3; off 2: "Dapper: 2.1.35 → 2.1.89"' });
        expect(lineOf('sidebar-update-all-dialog', withCells({ dialogListItems: [] }), name)).toMatchObject({ pass: false, value: 'not measurable (no dialog list item)' });
        // Only the two cells that render a dialog list.
        expect(lineOf('sidebar-uninstall-dialog', withCells({ dialogListItems: ['Dapper: 2.1.35 → 2.1.89'] }), 'DS-COPY-2@sidebar-uninstall-dialog/dialog-list')).toBeUndefined();
        expect(elementGroups('dialogs')).toContain('dialog-list');
        expect(elementGroups('sources')).not.toContain('dialog-list');
    });

    it('reads a dialog\'s title at 25.2 and its text containers at 18.2, a normal line height red (DS-TYPE-4 dialog-text, UX-P4.fix-3)', () => {
        const name = 'DS-TYPE-4@sidebar-uninstall-dialog/dialog-text';
        const normal = [{ part: 'title', lineHeight: 'normal' }, { part: 'description', lineHeight: 'normal' }, { part: 'body', lineHeight: 'normal' }, { part: 'option', lineHeight: 'normal' }];
        expect(lineOf('sidebar-uninstall-dialog', withCells({ dialogText: normal }), name))
            .toMatchObject({ pass: false, status: 'hard', value: 'title normal (target 25.2); description normal, body normal, option normal (target 18.2)' });
        expect(lineOf('main-installed-bulk-dialog', withCells({ dialogText: [{ part: 'title', lineHeight: '22.5px' }, { part: 'description', lineHeight: '16px' }] }), 'DS-TYPE-4@main-installed-bulk-dialog/dialog-text'))
            .toMatchObject({ pass: false, value: 'title 22.5 (target 25.2); description 16 (target 18.2)' });
        expect(lineOf('sidebar-uninstall-dialog', withCells({ dialogText: [{ part: 'title', lineHeight: '25.2px' }, { part: 'description', lineHeight: '18.2px' }, { part: 'option', lineHeight: '18.6px' }] }), name)?.pass).toBe(true);
        // One part off is red, whatever the others read.
        expect(lineOf('sidebar-uninstall-dialog', withCells({ dialogText: [{ part: 'title', lineHeight: '25.2px' }, { part: 'description', lineHeight: '18.2px' }, { part: 'option', lineHeight: 'normal' }] }), name)?.pass).toBe(false);
        // The sources dialog's cells read it in the sources group.
        expect(lineOf('main-sources-add', withCells({ dialogText: [{ part: 'title', lineHeight: '25.2px' }, { part: 'body', lineHeight: '18.2px' }] }), 'DS-TYPE-4@main-sources-add/dialog-text'))
            .toMatchObject({ pass: true, status: 'hard', value: 'title 25.2 (target 25.2); body 18.2 (target 18.2)' });
        expect(lineOf('sidebar-uninstall-dialog', withCells({}), name)).toMatchObject({ pass: false, value: 'not measurable (no dialog)' });
        expect(lineOf('sidebar-uninstall-dialog', withCells({ dialogText: [{ part: 'title', lineHeight: '25.2px' }] }), name)).toMatchObject({ pass: false, value: 'not measurable (no dialog text)' });
        expect(lineOf('sidebar-uninstall-dialog', withCells({ dialogText: [{ part: 'body', lineHeight: '18.2px' }] }), name)).toMatchObject({ pass: false, value: 'not measurable (no dialog text)' });
        // Only the fourteen cells with a dialog open read it (the main Update All confirmation since UX-P4.fix-19, the Consolidate one since UX-P5.3c).
        expect(lineOf('main-installed-single', withCells({ dialogText: normal }), 'DS-TYPE-4@main-installed-single/dialog-text')).toBeUndefined();
        expect(DIALOG_TEXT_STATES).toHaveLength(14);
        expect(elementGroups('dialogs')).toContain('dialog-text');
        expect(elementGroups('sources')).toContain('dialog-text');
    });

    it('reads the side bar placeholder against the search box\'s text room, asserted at 300 and printed narrower (DS-OVERFLOW-2 placeholder, UX-P3.11)', () => {
        const page = (cells: Record<string, unknown>, width = 300) => layout({ width, endOfP0: { ...layout().endOfP0, fonts: { root: 'sans', others: [] }, stateCells: { ...layout().endOfP0.stateCells, ...cells } } as Layout['endOfP0'] });
        const name = 'DS-OVERFLOW-2@sidebar-sections/placeholder';
        expect(lineOf('sidebar-sections', page({ placeholderFit: { text: 'Search or @', width: 160, room: 236 } }), name))
            .toMatchObject({ pass: true, status: 'hard', value: 'placeholder "Search or @" 160 of 236 px' });
        expect(lineOf('sidebar-sections', page({ placeholderFit: { text: 'Search, or filter: @installed, @updates', width: 250, room: 236 } }), name)?.pass).toBe(false);
        expect(lineOf('sidebar-sections', page({ placeholderFit: { text: 'Search or @', width: 160, room: 106 } }, 170), name))
            .toMatchObject({ pass: true, value: 'placeholder "Search or @" 160 of 106 px (printed at 170)' });
        expect(lineOf('sidebar-sections', page({}), name)).toMatchObject({ pass: false, value: 'not measurable (no search box placeholder)' });
    });

    it('reads the border and ring of a focused invalid field against the error colour, and the check box of a source row against its name line (DS-FOCUS-1 invalid-field, DS-ALIGN-2 lead-mark, UX-P5.fix-14)', () => {
        const error = 'rgb(190, 17, 0)';
        const field = { kind: 'input', label: '[add-source-url]', box: { left: 0, top: 0, right: 100, bottom: 26 }, band: undefined, variant: '', inLayer: true, invalid: true };
        const withFocus = (focus: Record<string, unknown> | undefined) => layout({ endOfP0: { ...layout().endOfP0, focus, focusColours: { focusBorder: '#0078d4', listFocusOutline: '', contrastActiveBorder: '', inputErrorBorder: error } } as Layout['endOfP0'] });
        const name = 'DS-FOCUS-1@main-sources-add-invalid/invalid-field';
        // Today: the focus ring paints over the error border.
        expect(lineOf('main-sources-add-invalid', withFocus({ ...field, borderColour: error, outline: { width: 1, style: 'solid', colour: 'rgb(0, 120, 212)', offset: -1 } }), name))
            .toMatchObject({ pass: false, status: 'hard', value: '[add-source-url] invalid and focused: border rgb(190, 17, 0), outline 1 solid rgb(0, 120, 212) offset -1 (target border and ring rgb(190, 17, 0), ring 1 solid at -1)' });
        expect(lineOf('main-sources-add-invalid', withFocus({ ...field, borderColour: error, outline: { width: 1, style: 'solid', colour: error, offset: -1 } }), name)?.pass).toBe(true);
        // A border alone in the error colour, the ring missing or at another offset, is not the fix.
        expect(lineOf('main-sources-add-invalid', withFocus({ ...field, borderColour: error, outline: { width: 1, style: 'solid', colour: error, offset: 1 } }), name)?.pass).toBe(false);
        expect(lineOf('main-sources-add-invalid', withFocus({ ...field, invalid: false, borderColour: error, outline: { width: 1, style: 'solid', colour: error, offset: -1 } }), name))
            .toMatchObject({ pass: false, value: 'not measurable (no focused invalid text field in a layer)' });
        const rows = (sourceRows: unknown) => layout({ endOfP0: { ...layout().endOfP0, stateCells: { ...layout().endOfP0.stateCells, sourceRows } } as Layout['endOfP0'] });
        const mark = 'DS-ALIGN-2@main-sources/lead-mark';
        expect(lineOf('main-sources', rows([{ name: 'nuget.org', delta: 22 }, { name: 'Contoso', delta: 0 }]), mark))
            .toMatchObject({ pass: false, status: 'hard', value: '2 rows, check box centre − name line centre max 22 (target ≤ 1)' });
        expect(lineOf('main-sources', rows([{ name: 'nuget.org', delta: -0.1 }]), mark)?.pass).toBe(true);
        expect(lineOf('main-sources', rows([]), mark)).toMatchObject({ pass: false, value: 'not measurable (no source row)' });
    });

    it('reads the value column over every list of the Details tab panel, a lead and the facts (DS-ALIGN-1 pane, UX-P5.fix-32)', () => {
        const page = (detailsPaneLists: unknown) => layout({ endOfP0: { ...layout().endOfP0, stateCells: { ...layout().endOfP0.stateCells, detailsPaneLists } } as Layout['endOfP0'] });
        const name = 'DS-ALIGN-1@main-consolidate-details/pane';
        // Today: the lead's values at 569, the facts' at 551 (judge main-consolidate-details#D1).
        expect(lineOf('main-consolidate-details', page({ lists: 3, values: [{ value: 569, term: 461 }, { value: 569, term: 461 }, { value: 551, term: 461 }] }), name))
            .toMatchObject({ pass: false, status: 'hard', value: 'value left spread 18 (3 lists, 3 values)' });
        expect(lineOf('main-consolidate-details', page({ lists: 3, values: [{ value: 569, term: 461 }, { value: 569, term: 461 }] }), name)?.pass).toBe(true);
        // A value at or left of its term, or a term not read, fails; one list has no column to share.
        expect(lineOf('main-consolidate-details', page({ lists: 2, values: [{ value: 569, term: 569 }, { value: 569, term: 461 }] }), name))
            .toMatchObject({ pass: false, value: 'value left spread 0 (2 lists, 2 values); 1 values not right of their term' });
        expect(lineOf('main-consolidate-details', page({ lists: 1, values: [{ value: 551, term: 461 }] }), name)).toMatchObject({ pass: false, value: 'not measurable (fewer than two lists in the Details tab panel)' });
        // Lists with no value read are no evidence of one column.
        expect(lineOf('main-consolidate-details', page({ lists: 2, values: [] }), name)).toMatchObject({ pass: false, value: 'not measurable (fewer than two values read in the Details tab panel)' });
        // Only the Consolidate pane has a lead: the other details cells are not read.
        expect(lineOf('main-installed-details', page({ lists: 1, values: [] }), 'DS-ALIGN-1@main-installed-details/pane')).toBeUndefined();
    });

    it('reads a main-list group header\'s label badges against the pane floor and a comfortable leaf\'s block space (DS-OVERFLOW-3 headers, DS-TYPE-4 message-leaf-main, UX-P5.fix-30)', () => {
        const page = (cells: Record<string, unknown>) => layout({ endOfP0: { ...layout().endOfP0, stateCells: { ...layout().endOfP0.stateCells, ...cells } } as Layout['endOfP0'] });
        const headers = 'DS-OVERFLOW-3@main-installed-all/headers';
        // Today's form at the floor: both pills drawn; the fix clips them; above the floor none is clipped.
        expect(lineOf('main-installed-all', page({ groupHeaders: { pane: 170, headers: 4, shown: 2, clipped: 0, cut: 0, zeroWide: 0 } }), headers))
            .toMatchObject({ pass: false, status: 'hard', value: 'pane 170; group headers 4; label badges shown 2, clipped 0, cut 0; titles zero-wide 0' });
        expect(lineOf('main-installed-all', page({ groupHeaders: { pane: 170, headers: 4, shown: 0, clipped: 2, cut: 0, zeroWide: 0 } }), headers)?.pass).toBe(true);
        expect(lineOf('main-installed-all', page({ groupHeaders: { pane: 550, headers: 6, shown: 2, clipped: 0, cut: 0, zeroWide: 0 } }), headers)?.pass).toBe(true);
        expect(lineOf('main-installed-all', page({ groupHeaders: { pane: 550, headers: 6, shown: 1, clipped: 1, cut: 0, zeroWide: 0 } }), headers)?.pass).toBe(false);
        expect(lineOf('main-installed-all', page({ groupHeaders: { pane: 550, headers: 6, shown: 2, clipped: 0, cut: 1, zeroWide: 0 } }), headers)?.pass).toBe(false);
        expect(lineOf('main-installed-all', page({ groupHeaders: { pane: 550, headers: 6, shown: 2, clipped: 0, cut: 0, zeroWide: 1 } }), headers)?.pass).toBe(false);
        expect(lineOf('main-installed-all', page({ groupHeaders: { pane: 170, headers: 0, shown: 0, clipped: 0, cut: 0, zeroWide: 0 } }), headers)).toMatchObject({ pass: true, value: 'no group header in the window' });
        expect(lineOf('main-installed-all', page({}), headers)).toMatchObject({ pass: false, value: 'not measurable (no group-header facts)' });
        const leaf = 'DS-TYPE-4@main-installed-all/message-leaf-main';
        // A wrapped leaf with no block space today; the target is 2 × 18.2 + 2 × 4 under Modern UI, 2 × 18.2 + 2 × 1.9 in classic.
        expect(lineOf('main-installed-all', page({ mainLeaves: [{ lines: 2, height: 36.4, lineHeight: 18.2, minHeight: 28, above: 0, below: 0 }] }), leaf))
            .toMatchObject({ pass: false, status: 'hard', value: '2 lines: height 36.4, line 18.2, above 0, below 0 (target 44.4, line 18.2)' });
        expect(lineOf('main-installed-all', page({ mainLeaves: [{ lines: 2, height: 44.4, lineHeight: 18.2, minHeight: 28, above: 4, below: 4 }] }), leaf)?.pass).toBe(true);
        expect(lineOf('main-installed-all', page({ mainLeaves: [{ lines: 2, height: 40.2, lineHeight: 18.2, minHeight: 22, above: 1.9, below: 1.9 }] }), leaf)?.pass).toBe(true);
        expect(lineOf('main-installed-all', page({ mainLeaves: [{ lines: 1, height: 28, lineHeight: 18.2, minHeight: 28, above: 5, below: 5 }] }), leaf)?.pass).toBe(true);
        expect(lineOf('main-installed-all', page({ mainLeaves: [] }), leaf)).toMatchObject({ pass: false, value: 'not measurable (no comfortable message leaf)' });
        // Only the two cells whose tree shows the Unsupported leaf are read.
        expect(lineOf('main-installed-single', page({ mainLeaves: [] }), 'DS-TYPE-4@main-installed-single/message-leaf-main')).toBeUndefined();
    });

    it('reads a banner\'s glyph against its sentence\'s first line and its action against the block, in every banner cell (DS-ALIGN-2 banner-mark, UX-P5.fix-29)', () => {
        const page = (bannerMarks: unknown) => layout({ endOfP0: { ...layout().endOfP0, stateCells: { ...layout().endOfP0.stateCells, bannerMarks } } as Layout['endOfP0'] });
        const name = (state: string) => `DS-ALIGN-2@${state}/banner-mark`;
        // Today's wrapped sentence: the glyph centred on two lines sits about 9 below the first line (golden main-sources-error).
        expect(lineOf('main-sources-error', page([{ delta: 9.1, lines: 2, action: 0 }]), name('main-sources-error')))
            .toMatchObject({ pass: false, status: 'hard', value: '1 banners (1 wrapped, max 2 lines), glyph centre − first line centre max 9.1 (target ≤ 1), action centre − block centre max 0 (target ≤ 1)' });
        // One line with Retry, and the fixed wrapped form.
        expect(lineOf('main-installed-error', page([{ delta: 0, lines: 1, action: 0 }]), name('main-installed-error'))?.pass).toBe(true);
        expect(lineOf('main-sources-error', page([{ delta: -0.4, lines: 2, action: 0.5 }]), name('main-sources-error'))?.pass).toBe(true);
        // No button: the action part says none; a glyph above the target or an action off the block's centre fails.
        expect(lineOf('main-installed-unsupported', page([{ delta: 0.2, lines: 1, action: null }]), name('main-installed-unsupported')))
            .toMatchObject({ pass: true, value: '1 banners (0 wrapped, max 1 lines), glyph centre − first line centre max 0.2 (target ≤ 1), action centre − block centre max none (target ≤ 1)' });
        expect(lineOf('main-installed-unsupported', page([{ delta: 1.1, lines: 1, action: null }]), name('main-installed-unsupported'))?.pass).toBe(false);
        expect(lineOf('main-installed-error', page([{ delta: 0, lines: 1, action: 3.9 }]), name('main-installed-error'))?.pass).toBe(false);
        expect(lineOf('main-installed-error', page([{ delta: Number.NaN, lines: 0, action: null }]), name('main-installed-error'))?.pass).toBe(false);
        expect(lineOf('main-installed-error', page([{ delta: null, lines: 0, action: null }]), name('main-installed-error'))).toMatchObject({ pass: false, value: '1 banners (0 wrapped, max 0 lines), glyph centre − first line centre max not measurable (target ≤ 1), action centre − block centre max none (target ≤ 1)' });
        // The details cells without facts and the side bar are read too; a cell without a banner is not measurable.
        expect(lineOf('main-details-error', page([{ delta: 0, lines: 1, action: 0 }]), name('main-details-error'))?.pass).toBe(true);
        expect(lineOf('sidebar-browse-error', page([{ delta: 0, lines: 1, action: 0 }]), name('sidebar-browse-error'))?.pass).toBe(true);
        expect(lineOf('main-installed-error', page([]), name('main-installed-error'))).toMatchObject({ pass: false, value: 'not measurable (no banner)' });
    });

    it('reads the side bar placeholder at 200 px and below against its room, wider cells left to DS-OVERFLOW-2 (DS-OVERFLOW-3 placeholder, UX-P5.fix-23)', () => {
        const page = (cells: Record<string, unknown>, width: number) => layout({ width, endOfP0: { ...layout().endOfP0, fonts: { root: 'sans', others: [] }, stateCells: { ...layout().endOfP0.stateCells, ...cells } } as Layout['endOfP0'] });
        const name = (state: string) => `DS-OVERFLOW-3@${state}/placeholder`;
        // A copy wider than its room at 170 (the old hint's 164 of 122 px, run 46208026685) fails the hard clause.
        expect(lineOf('sidebar-sections', page({ placeholderFit: { text: 'Search or type @ to filter', width: 164, room: 122 } }, 170), name('sidebar-sections')))
            .toMatchObject({ pass: false, status: 'hard', value: 'placeholder "Search or type @ to filter" 164 of 122 px at 170' });
        // The shipped copy fits (run 46217087367: 79.2 of 98 px in the classic look).
        expect(lineOf('sidebar-sections', page({ placeholderFit: { text: 'Search or @', width: 79.2, room: 98 } }, 170), name('sidebar-sections')))
            .toMatchObject({ pass: true, status: 'hard', value: 'placeholder "Search or @" 79.2 of 98 px at 170' });
        expect(lineOf('sidebar-narrow-200px', page({ placeholderFit: { text: 'Search or type @', width: 98, room: 152 } }, 200), name('sidebar-narrow-200px')))
            .toMatchObject({ pass: true, value: 'placeholder "Search or type @" 98 of 152 px at 200' });
        // A wider cell is DS-OVERFLOW-2's; a cell without a placeholder is not measurable.
        expect(lineOf('sidebar-sections', page({ placeholderFit: { text: 'Search or @', width: 164, room: 252 } }, 300), name('sidebar-sections')))
            .toMatchObject({ pass: true, value: 'placeholder judged by DS-OVERFLOW-2 at 300' });
        expect(lineOf('sidebar-sections', page({}, 170), name('sidebar-sections'))).toMatchObject({ pass: false, value: 'not measurable (no search box placeholder)' });
    });

    it('reads the side bar pane headers\' spinners in DS-STATE-2: printed in every side bar cell, 0 asserted where it revalidates (UX-P3.10 push E)', () => {
        const track = { progressBox: { left: 0, width: 300 }, paneBox: { left: 0, width: 300 } };
        // A page was read (the root font), so the bar's verdict is the one under test.
        const page = (cells: Record<string, unknown>) => layout({ endOfP0: { ...layout().endOfP0, fonts: { root: 'sans', others: [] }, stateCells: { ...layout().endOfP0.stateCells, ...cells } } as Layout['endOfP0'] });
        const revalidating = (headerSpinners: number) => page({ ...track, progressTop: 60, contentTop: 60, rows: 15, listBusy: true, headerSpinners });
        expect(lineOf('sidebar-installed-revalidating', revalidating(0), 'DS-STATE-2@sidebar-installed-revalidating'))
            .toMatchObject({ pass: true, status: 'hard', value: 'bar at list top; rows 15; aria-busy; header spinner 0; track Δleft 0 Δwidth 0 (target 0 0)' });
        expect(lineOf('sidebar-installed-revalidating', revalidating(1), 'DS-STATE-2@sidebar-installed-revalidating')).toMatchObject({ pass: false, value: expect.stringContaining('header spinner 1') });
        // A first load keeps its spinner: printed, not asserted.
        const loading = page({ ...track, progressTop: 60, contentTop: 60, skeletonRows: 3, rows: 0, headerSpinners: 1 });
        expect(lineOf('sidebar-installed-loading', loading, 'DS-STATE-2@sidebar-installed-loading')).toMatchObject({ pass: true, value: expect.stringContaining('header spinner 1') });
        // A revalidating cell whose collector read no spinner count is not measurable, so it fails.
        expect(lineOf('sidebar-installed-revalidating', page({ ...track, progressTop: 60, contentTop: 60, rows: 15, listBusy: true }), 'DS-STATE-2@sidebar-installed-revalidating'))
            .toMatchObject({ pass: false, value: expect.stringContaining('header spinner not measurable') });
        // The main panel prints no such clause.
        expect(lineOf('main-installed-revalidating', page({ progressTop: 60, contentTop: 60, rows: 3, listBusy: true, headerSpinners: 1 }), 'DS-STATE-2@main-installed-revalidating')).toMatchObject({ pass: true, value: 'bar at list top; rows 3; aria-busy' });
        // UX-P5.9a (design-advisor ruling DO 6): a provisional pane with a header keeps its first load's spinner (1); the side bar's Browse
        // results have no pane header, so a first search's rows read 0.
        const provisional = (headerSpinners: number) => page({ ...track, progressTop: 60, contentTop: 60, rows: 4, listBusy: true, skeletonRows: 0, headerSpinners });
        expect(lineOf('sidebar-installed-provisional', provisional(1), 'DS-STATE-2@sidebar-installed-provisional')).toMatchObject({ pass: true, value: expect.stringContaining('header spinner 1') });
        expect(lineOf('sidebar-installed-provisional', provisional(0), 'DS-STATE-2@sidebar-installed-provisional')?.pass).toBe(false);
        expect(lineOf('sidebar-browse-provisional', provisional(0), 'DS-STATE-2@sidebar-browse-provisional'))
            .toMatchObject({ pass: true, status: 'hard', value: 'bar at list top; rows 4; aria-busy; skeleton 0; header spinner 0; track Δleft 0 Δwidth 0 (target 0 0)' });
        expect(lineOf('sidebar-browse-provisional', provisional(1), 'DS-STATE-2@sidebar-browse-provisional')?.pass).toBe(false);
        expect(lineOf('main-browse-provisional', page({ progressTop: 60, contentTop: 60, rows: 4, listBusy: true, skeletonRows: 0 }), 'DS-STATE-2@main-browse-provisional'))
            .toMatchObject({ pass: true, status: 'hard', value: 'bar at list top; rows 4; aria-busy; skeleton 0' });
    });

    it('adds the side bar\'s track to DS-HEIGHT-11 and DS-STATE-2, and leaves the main panel\'s lines as they are', () => {
        const track = { progressBox: { left: 0, width: 300 }, paneBox: { left: 0, width: 300 } };
        const bar = withCells({ ...track, progressTop: 60, contentTop: 60, rows: 3, listBusy: true }, { progress: [2] });
        expect(lineOf('sidebar-installed-revalidating', bar, 'DS-HEIGHT-11@sidebar-installed-revalidating')).toMatchObject({ status: 'hard', value: expect.stringContaining('; track Δleft 0 Δwidth 0 (target 0 0)') });
        expect(lineOf('sidebar-installed-revalidating', withCells({ progressBox: { left: 8, width: 280 }, paneBox: { left: 0, width: 300 } }, { progress: [2] }), 'DS-HEIGHT-11@sidebar-installed-revalidating')?.pass).toBe(false);
        expect(lineOf('sidebar-installed-revalidating', bar, 'DS-STATE-2@sidebar-installed-revalidating')?.value).toContain('track Δleft 0');
        expect(lineOf('main-installed-revalidating', withCells(track, { progress: [2] }), 'DS-HEIGHT-11@main-installed-revalidating')?.value).not.toContain('track');
        // UX-P3.10 push C (follow-up 4, C): the details cells' track spans the tab panel.
        expect(lineOf('main-details-loading', withCells({ progressBox: { left: 500, width: 600 }, paneBox: { left: 500, width: 600 }, progressTop: 200, contentTop: 200, skeletonRows: 3, rows: 0 }, { progress: [2] }), 'DS-HEIGHT-11@main-details-loading')?.value).toContain('track Δleft 0 Δwidth 0');
    });
});
