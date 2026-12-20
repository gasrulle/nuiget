/**
 * The measurement rules of the named states (UX-P0.10; plan §2.7, D34, Appendix B; MS-1, MS-4, MS-5). The capture
 * suite measures every state it reaches before its screenshot: each rule that applies to the state prints one line,
 * `[measure] <rule>@<state>[/<element group>]: <value> (hard)` or `… (pending <item>)`. Only a `hard` rule is
 * asserted; a `pending` rule is the item it names to flip (§2.7: only that item flips it, in the commit that makes it
 * green). A rule whose elements are absent prints `not measurable`, which fails a `hard` rule and never passes one.
 *
 * Insets are content insets: from the box's padding box (minus a visible scrollbar) to the union of its visible leaf
 * content (text ranges, images, SVGs, controls), never to children that fill the box. A control is a form field or a
 * button that paints its own box (a background or a border on all four sides); a transparent button, such as a
 * section toggle or an icon button, is a container and its content is measured. Helper 1 is gap membership
 * (DS-GRID-1, DS-GRID-2a, DS-GRID-2b), helper 2 shared insets (DS-INSET-1, DS-INSET-2, PF-6), helper 3 heights against
 * the Design System and the workbench measured in the same run (DS-HEIGHT-1..11, PF-5; UX-P0.11), helper 4 box centring
 * (PF-3b, DS-ROW-7), helper 5 truncation of named text (PF-3a, DS-ROW-5; UX-P0.12), helper 6 overlap, containment, clipping and
 * still chrome (PF-2, PF-4, MS-8, DS-INSET-3, DS-OVERFLOW-2); helper 7, the 24 px target, is DS-HEIGHT-8's hit check.
 *
 * Plain data and string scripts: the module needs no DOM types (tsconfig.test.json has none) and no ExTester import, so
 * `src/test/lint` can import its registry.
 */

import { composite, luminance, parseCssColor } from './contrast';
import type { Lane } from './states';

export type RuleStatus = 'hard' | { pending: string };

/**
 * A text button with a glyph (`Button`'s `icon`) in a list toolbar: the width of the list pane's container (`.nuiget-tabs`
 * content box), the glyph's box and its centre against the button's when shown, whether the label shows, and the name.
 */
export interface CollapsibleButton {
    pane: number | undefined;
    /** `dxRaw`, `dyRaw` (UX-P5.fix-49): the centre's deltas to a thousandth, read where a fractional device ratio snaps them. */
    glyph: { w: number; h: number; inside: boolean; dx: number; dy: number; dxRaw?: number; dyRaw?: number } | undefined;
    labelShown: boolean;
    name: string;
    /** A secondary button (`nuiget-button--secondary`, Select All) collapses at a wider pane than the primary (UX-P5.8). */
    secondary?: boolean;
}

/**
 * DS-OVERFLOW-3's collapsed-button clause in the `toolbars` scope (§8: Select All gives way to its glyph below a 250 px
 * pane and keeps its name; UX-P3.fix-12, design-advisor opening ruling of 2026-11-15). Hard since that item's closing commit
 * (GOLDEN ruling of 2026-11-15, run 43739104739: `collapsed 1: glyph 16×16, centre dx 0 dy 0` at panes 210, 172 and 170).
 */
export const COLLAPSED_GLYPH_STATUS: RuleStatus = 'hard';

/** The tab strip's count and vulnerable badges and its labels, against the list pane's container (UX-P3.fix-13). */
export interface TabBadges {
    pane: number | undefined;
    badges: Array<{ w: number; h: number }>;
    labelsCut: number;
    /** UX-P5.fix-31: the strip's tabs, the width it needs for no label to be cut, and each tab's label and badge widths. */
    tabs?: number;
    need?: number;
    perTab?: Array<{ label: number; badges: number[] }>;
}

/**
 * DS-OVERFLOW-3's tab-label sub-clause (UX-P5.fix-31, design-advisor opening ruling of 2026-11-29, DO 2): no label is cut while any
 * tab badge is shown, at every pane (§8: the badges leave first, then the labels ellipsize). Pending for the reading push; that item
 * flips it with the fix. Hard since its push 2 (run 46295693361 read `labels cut 3` with four badges shown at the two 280 panes).
 */
export const TAB_LABELS_STATUS: RuleStatus = 'hard';

/** The tab-label sub-clause's print and verdict for one strip: the pane, the badges shown and hidden, the labels cut and the width needed. */
export function tabLabelsClause(tabs: TabBadges): { text: string; pass: boolean } {
    const hidden = tabs.badges.filter(badge => badge.w <= 1 && badge.h <= 1).length;
    const shown = tabs.badges.length - hidden;
    const widths = TAB_LABELS_STATUS === 'hard' || tabs.perTab === undefined ? '' : ` (${tabs.perTab.map(tab => [tab.label, ...tab.badges].join('+')).join('; ')})`;
    return {
        text: `pane ${tabs.pane ?? '?'}; badges shown ${shown}, hidden ${hidden}; labels cut ${tabs.labelsCut}; need ${tabs.need ?? '?'}${widths}`,
        pass: !(shown > 0 && tabs.labelsCut > 0),
    };
}

/**
 * DS-OVERFLOW-3's tab-badge clause in the `tabs` scope (§8: the strip's badges hide below a 250 px pane first, then the
 * labels ellipsize; they leave the pixels by the primitive's clip form and stay in the tab's name; UX-P3.fix-13,
 * design-advisor opening ruling of 2026-11-15). Hard since that item's closing commit (GOLDEN ruling, run 43746892037:
 * `badges hidden 3, labels cut 0` at panes 170, 172, 172 and 210).
 */
export const TAB_BADGES_STATUS: RuleStatus = 'hard';

/** A list toolbar's fit (UX-P3.fix-14): its pane, the buttons whose own box overflows (a cut label), and its rows of controls. */
export interface ToolbarFit {
    pane: number | undefined;
    cut: string[];
    lines: number;
}

/**
 * DS-OVERFLOW-3's toolbar-fit clause in the `toolbars` scope (§8: the bulk toolbar's labels are never cut; below a 250 px
 * pane Select All and the primary collapse to their glyphs on one line; UX-P3.fix-14, design-advisor opening ruling of
 * 2026-11-15). Hard since that item's closing commit (GOLDEN ruling 2, run 43766722039: `cut 0; lines 1` everywhere).
 */
export const TOOLBAR_FIT_STATUS: RuleStatus = 'hard';

/**
 * DS-ROW-5's line clause for comfortable rows (a text of a row's line is never sliced by the line: it fits, or it
 * ellipsizes in its own box; UX-P3.fix-14). Hard since that item's closing commit (GOLDEN ruling 2, run 43766722039: `sliced 0`).
 */
export const ROW_LINE_STATUS: RuleStatus = 'hard';

/**
 * DS-ROW-5's separated-parts clause for comfortable rows (a separated part is drawn whole, cut with its dot, the line gap on both sides
 * and one ellipsis, or not at all, and the parts leave by rank: meta, authors, status; UX-P7.fix-13, design-advisor opening ruling of
 * 2026-12-20, DO 4). Hard from the start.
 */
export const SEPARATED_PARTS_STATUS: RuleStatus = 'hard';

/**
 * DS-ROW-5's compact-version clause in the side bar (a shown compact version is whole, zero-wide, or cut with at least its
 * first character and its ellipsis drawn; UX-P5.fix-17, design-advisor opening ruling of 2026-11-27). Hard since that item's
 * closing commit (GOLDEN ruling of 2026-11-27, proving run 46075759480: `slivers 0` in every side bar line of both looks).
 */
export const COMPACT_VERSION_STATUS: RuleStatus = 'hard';

/**
 * DS-ROW-5's compact-badge clause in the side bar (a compact row's badges keep their width and are never clipped by the option;
 * UX-P5.4, design-advisor opening ruling of 2026-11-28, DO 10 a). Hard since that item's closing commit (GOLDEN ruling of 2026-11-28, run
 * 46086090162: `clipped 0` in every side bar line of both looks).
 */
export const COMPACT_BADGES_STATUS: RuleStatus = 'hard';

/**
 * DS-ROW-5's name-to-badge clause in the side bar (a compact row that draws no version puts one line gap between its name's box
 * and its badge slot; UX-P5.fix-22, design-advisor opening ruling of 2026-11-29). Hard since that item's closing commit (GOLDEN ruling of
 * 2026-11-29, proving run 46208026685: every counted row `6/0`, `wide 0` in every side bar line of both looks).
 */
export const NAME_TO_BADGE_STATUS: RuleStatus = 'hard';
/**
 * DS-ROW-5's name overflow reading (UX-P5.fix-37, design-advisor opening ruling of 2026-11-30): a name's text width against its
 * content box, fractional, beside the integer `nameCut`. Hard since that item's closing commit (step-2 ruling of 2026-11-30, reading
 * run 46389343578: `integer only` 0 and `not measurable` 0 in every line of both looks).
 */
export const NAME_OVERFLOW_STATUS: RuleStatus = 'hard';

/** The collapse breakpoint of §8 (`@container (max-width: 250px)` in primitives.css). */
const COLLAPSE_PANE = 250;

/** A strip of three tabs or more drops its badges at a pane of 410 or less (§8 Tab strip, UX-P5.fix-31 follow-up 1: T = 410). */
const MANY_TABS_PANE = 410;
/** §8's staged collapse: a secondary button gives way to its glyph at a pane of at most 300 px (UX-P5.8, design-advisor follow-up 2). */
const SECONDARY_COLLAPSE_PANE = 300;

/** The main split's panes against the panel (UX-P3.fix-15): the panel's and each shown pane's widths, the sash, the minimums. */
export interface SplitFit {
    panel: number;
    list: number | undefined;
    details: number | undefined;
    sash: boolean;
    listMin: number;
    detailsMin: number;
    line: number;
}

/**
 * DS-OVERFLOW-5's `split` clause (§8's main split: below the list minimum + the details minimum + the line, the details pane and
 * the sash are not shown and the list takes the panel; UX-P3.fix-15, design-advisor opening ruling of 2026-11-16). Hard since
 * that item's closing (proving run 43776489839).
 */
export const SPLIT_STATUS: RuleStatus = 'hard';

/**
 * DS-STATE-3's `block` clause: every shown empty state's computed padding-top and padding-bottom, 8, or 20 in the details pane
 * (DECISIONS 2026-11-18 "A list's empty state keeps the 8 px block inset"; UX-P4.fix-12).
 */
export const EMPTY_BLOCK_STATUS: RuleStatus = 'hard';

/** DS-OVERFLOW-2's `placeholder` clause on the main search box (the sidebar's copy fits from 400; UX-P3.fix-15). Hard since that item's closing (proving run 43776489839). */
export const MAIN_PLACEHOLDER_STATUS: RuleStatus = 'hard';

/** The main webview width from which the main search box's placeholder is judged; narrower cells print it (UX-P3.fix-15). */
export const MAIN_PLACEHOLDER_WIDTH = 400;

/** Below the sum of both minimums and the line, the details pane and the sash are not shown and the list takes the panel; else both panes keep their minimums. */
export function splitClause(fit: SplitFit): { text: string; pass: boolean } {
    const floor = fit.listMin + fit.detailsMin + fit.line;
    if (fit.panel < floor) {
        const hidden = fit.details === undefined && !fit.sash;
        const text = hidden
            ? `split: details not shown (panel ${fit.panel} < ${floor}), list ${fit.list ?? 'absent'}`
            : `split: panel ${fit.panel} < ${floor}, list ${fit.list ?? 'absent'}, details ${fit.details ?? 'absent'}${fit.sash ? ', sash shown' : ''}`;
        return { text, pass: hidden && fit.list !== undefined && Math.abs(fit.list - fit.panel) <= 0.5 };
    }
    return {
        text: `split: list ${fit.list ?? 'absent'}, details ${fit.details ?? 'absent'}`,
        pass: fit.list !== undefined && fit.details !== undefined && fit.list >= fit.listMin - 0.5 && fit.details >= fit.detailsMin - 0.5,
    };
}

/**
 * The sash rules' declared pass (UX-P3.fix-15, opening ruling DO 4): below the sum of both pane minimums the sash is not shown
 * by design; an absent sash at any other width stays `not measurable`.
 */
export function sashNotShown(fit: SplitFit | undefined): { value: string; pass: boolean } | undefined {
    if (fit === undefined || fit.sash || fit.panel >= fit.listMin + fit.detailsMin + fit.line) {
        return undefined;
    }
    return { value: `sash not shown (panel below ${fit.listMin + fit.detailsMin + fit.line})`, pass: true };
}

/**
 * DS-INSET-4's declared pass (UX-P3.fix-15, design-advisor ruling on the DO 6 stop): below the sum of both pane minimums the
 * details pane is not shown by design; a missing header at any other width stays `not measurable`.
 */
export function detailsNotShown(fit: SplitFit | undefined): { value: string; pass: boolean } | undefined {
    if (fit === undefined || fit.details !== undefined || fit.panel >= fit.listMin + fit.detailsMin + fit.line) {
        return undefined;
    }
    return { value: `details not shown (panel below ${fit.listMin + fit.detailsMin + fit.line})`, pass: true };
}

/** One facts block (UX-P3.12): each row's height and whether its value is one line, the gaps and pitches between consecutive rows, its marks. */
export interface FactBlock {
    heights: number[];
    oneLine: boolean[];
    gaps: number[];
    pitches: number[];
    marks: Array<{ centre: number; line: number }>;
}

/** A comfortable row's shown label badges (UX-P3.12): the first badge's left minus the name's right, and each next pill's gap. */
export interface BadgeGaps {
    name: number;
    pills: number[];
}

/** DS-ALIGN-2, the facts rows' pitch (UX-P3.12, design-advisor opening ruling of 2026-11-16). Hard since that item's closing (proving run 43790398405). */
export const ALIGN_2_STATUS: RuleStatus = 'hard';

/**
 * DS-ALIGN-2 `banner-mark` (UX-P5.fix-29, design-advisor opening ruling of 2026-11-29, DO 3): a banner's severity glyph on its
 * sentence's first line and its action centred on the block. Hard since its push 2; the reading run 46269754012 (de3664ec) read 9.7
 * on a two-line sentence and 18.8 on a three-line one, 0.6 on every one-line banner, every action 0.
 */
export const BANNER_MARK_STATUS: RuleStatus = 'hard';

/**
 * DS-ALIGN-2 `banner-list` (UX-P5.fix-41, design-advisor opening ruling of 2026-11-30): every cell of a state outside
 * `BANNER_MARK_STATES` prints how many banners it shows (target 0), on every lane and in both looks. Hard since UX-P7.3, dispatch
 * 47505663418 (with the P5 gate's 46784018641 and the P6 gate's 47440490023): every `banner-list` line of the 49 lane logs read 0,
 * none `not measurable` (both advisors' opening rulings of 2026-12-05). A non-zero line is a stop-and-ask, never a rerun.
 */
export const BANNER_LIST_STATUS: RuleStatus = 'hard';

/**
 * DS-GRID-2a `dialog-body` (UX-P5.fix-40, design-advisor opening ruling of 2026-11-30, DO 1): a banner that is a block of the
 * sources dialog's body adds no block padding of its own, so the space between content boxes above and below it is the body's gap.
 * Hard since its push 2 (the CSS); the reading push read block padding 4/4, above 12, below 12, as ruled.
 */
export const DIALOG_BODY_STATUS: RuleStatus = 'hard';

/**
 * DS-ALIGN-1 `pane` (UX-P5.fix-32, design-advisor opening ruling of 2026-11-29, DO 4): the lists of one Details tab panel (a lead and the
 * facts) share one value column. Hard since that item's closing (run 46310155744 read 17.6 on the product before the change; run
 * 46313160510: 0 (3 lists, 11 values)).
 */
export const PANE_COLUMN_STATUS: RuleStatus = 'hard';

/**
 * DS-OVERFLOW-3 `headers` (UX-P5.fix-30, design-advisor opening ruling of 2026-11-29, DO 5): a main-list group header's label badges
 * leave the pixels at a pane of 250 or less and are whole above it. Hard since that item's closing (run 46282783462: the 400 cell
 * `pane 172; … shown 0, clipped 2`; the negative control on b2db97bf, run 46285142924: `shown 2 … titles zero-wide 1`).
 */
export const GROUP_HEADERS_STATUS: RuleStatus = 'hard';

/**
 * DS-TYPE-4 `message-leaf-main` (UX-P5.fix-30, DO 6): a comfortable message leaf's lines and block space. Hard since that item's closing
 * (run 46285790790: one line 28 / 4.9 and 22 / 1.9, wrapped 44.4 and 80.8 with 4 above and below; before, n × 18.2 with none).
 */
export const MAIN_LEAF_STATUS: RuleStatus = 'hard';

/** UX-P5.fix-30 (DO 6): the cells whose tree shows a comfortable message leaf (the Unsupported project's). */
export const MAIN_LEAF_STATES: readonly string[] = ['main-installed-all', 'main-updates-all'];

/** UX-P5.fix-29 (design-advisor opening ruling DO 4, DO 7): every state that showed a banner in the reading run 46269754012. */
export const BANNER_MARK_STATES: readonly string[] = [
    'main-browse-error', 'main-browse-unavailable', 'main-consolidate', 'main-consolidate-details', 'main-details-deprecated', 'main-details-error',
    'main-details-offline', 'main-details-readonly', 'main-details-unsupported', 'main-installed-all-vulnerable-unavailable', 'main-installed-error',
    'main-installed-unsupported', 'main-installed-vulnerable-unavailable', 'main-readme-error', 'main-sources-add-invalid', 'main-sources-error',
    'main-updates-error', 'main-updates-unavailable', 'main-updates-unsupported', 'sidebar-browse-error', 'sidebar-browse-unavailable',
    'sidebar-updates-error', 'sidebar-updates-unavailable', 'sidebar-updates-unsupported',
];

/** DS-ROW-1's badge clause: 8 px from the name to the first badge, pills 4 apart (UX-P3.12). Hard since that item's closing (proving run 43790398405). */
export const BADGE_GAP_STATUS: RuleStatus = 'hard';

const FACTS_GAP = 6;
const FACTS_PITCH = 24;
const BADGE_NAME_GAP = 8;
const BADGE_PILL_GAP = 4;

/** Per block: the one-line rows' heights spread at most 0.5, the rows 6 apart, the pitch at least 24, each mark within 1 of its line's centre. */
export function factsPitchClause(blocks: readonly FactBlock[]): { text: string; pass: boolean } {
    const heights = blocks.flatMap(block => block.heights.filter((_, index) => block.oneLine[index]));
    const spreads = blocks.map(block => {
        const one = block.heights.filter((_, index) => block.oneLine[index]);
        return one.length === 0 ? 0 : tenth(Math.max(...one) - Math.min(...one));
    });
    const gaps = blocks.flatMap(block => block.gaps.map(tenth));
    const pitches = blocks.flatMap(block => block.pitches.map(tenth));
    const marks = blocks.flatMap(block => block.marks.map(mark => tenth(mark.centre - mark.line)));
    const off = marks.filter(offset => Math.abs(offset) > 1);
    return {
        text: `rows ${heights.length + blocks.reduce((sum, block) => sum + block.oneLine.filter(one => !one).length, 0)}: one-line height ${tally(heights.map(tenth))}, spread ${Math.max(0, ...spreads)}; gap ${tally(gaps)}; pitch ${tally(pitches)}; marks ${marks.length === 0 ? 0 : off.length === 0 ? `${marks.length} centred` : `off by ${off.join(', ')}`}`,
        pass: spreads.every(spread => spread <= 0.5) && gaps.every(gap => Math.abs(gap - FACTS_GAP) <= 0.5) && pitches.every(pitch => pitch >= FACTS_PITCH - 0.5) && off.length === 0,
    };
}

/** A comfortable row's first label badge 8 from the name (within 1), consecutive pills 4 apart (within 1); undefined without shown badges. */
export function badgeGapClause(rows: ReadonlyArray<{ badgeGaps?: BadgeGaps }>): { text: string; pass: boolean } | undefined {
    const shown = rows.flatMap(row => (row.badgeGaps === undefined ? [] : [row.badgeGaps]));
    if (shown.length === 0) {
        return undefined;
    }
    const names = shown.map(gaps => tenth(gaps.name));
    const pills = shown.flatMap(gaps => gaps.pills.map(tenth));
    return {
        text: `badges: name gap ${tally(names)}${pills.length > 0 ? `, pill gap ${tally(pills)}` : ''}`,
        pass: names.every(gap => Math.abs(gap - BADGE_NAME_GAP) <= 1) && pills.every(gap => Math.abs(gap - BADGE_PILL_GAP) <= 1),
    };
}

/** DS-DIVIDER-6 and DS-COLOR-5's sash scope on the sidebar (UX-P3.fix-9, design-advisor opening ruling of 2026-11-16). Hard since that item's closing (proving run 43807397727). */
export const SIDEBAR_SASH_STATUS: RuleStatus = 'hard';

/** DS-DIVIDER-6's hits at a second height on the vertical sash: the tab strip's and a shown banner's mid height (UX-P3.fix-9). Hard since that item's closing (proving run 43807397727). */
export const SASH_SECOND_Y_STATUS: RuleStatus = 'hard';

/** The sidebar's declared pass (UX-P3.fix-9): with fewer than two sections shown it has no sash; two panes and no sash stay `not measurable`. */
export function sidebarSashNotShown(panes: number | undefined): { value: string; pass: boolean } | undefined {
    return panes !== undefined && panes < 2 ? { value: 'sash not shown (one pane)', pass: true } : undefined;
}

/** The second-height hits of the vertical sash as their own value part, by height (`@tabs 2/2, @banner 2/2`); empty without any. */
export function secondYText(hits: ReadonlyArray<{ name: string; hit: string; ok: boolean }>): { text: string; pass: boolean } {
    if (hits.length === 0) {
        return { text: '', pass: true };
    }
    const heights = [...new Set(hits.map(hit => hit.name.replace(/^.* (@\w+)$/, '$1')))];
    const parts = heights.map(height => {
        const at = hits.filter(hit => hit.name.endsWith(height));
        const missed = at.filter(hit => !hit.ok);
        return `${height} ${at.length - missed.length}/${at.length}${missed.length === 0 ? '' : ` (missed ${missed.map(hit => `${hit.name} on ${hit.hit}`).join(', ')})`}`;
    });
    return { text: `second y: ${parts.join(', ')}`, pass: hits.every(hit => hit.ok) };
}

/** No toolbar button is cut, and the toolbar's controls share one line at every pane (UX-P5.8: the staged collapse keeps it so above 250). */
export function toolbarFitClause(fits: readonly ToolbarFit[]): { text: string; pass: boolean } {
    const cut = fits.flatMap(fit => fit.cut);
    const lines = Math.max(0, ...fits.map(fit => fit.lines));
    // UX-P5.8 (design-advisor follow-up 2): one line at every pane, the staged collapse keeping it so above 250.
    return {
        text: `cut ${cut.length}${cut.length > 0 ? ` (${cut.join(', ')})` : ''}; lines ${lines}`,
        pass: cut.length === 0 && fits.every(fit => fit.lines <= 1),
    };
}

/** Every shown child of a comfortable row's lines (badges aside) lies inside its line, and one that overflows ellipsizes. */
export function rowLineClause(rows: readonly RowFacts[]): { text: string; pass: boolean } {
    const all = rows.flatMap(row => (row.lineChildren ?? []).map(child => ({ ...child, row: row.name })));
    // UX-P7.fix-12 (architecture-advisor, DO 2), widened by UX-P7.fix-13 (DO 3): a separated part wrapped wholly past its parts span's
    // one clipped line is not drawn, neither inside nor sliced; the collector marks only such a child, and the clause prints how many.
    const past = all.filter(child => child.past === true);
    const children = all.filter(child => child.past !== true);
    const bad = children.filter(child => child.sliced || child.plain);
    return {
        text: `line children inside ×${children.length - bad.length}, sliced ${bad.length}${bad.length > 0 ? ` (${bad.slice(0, 3).map(child => `${child.row.slice(0, 24)} ${child.name}`).join('; ')})` : ''}${past.length > 0 ? `, past the line ${past.length}` : ''}`,
        pass: bad.length === 0,
    };
}

/**
 * DS-ROW-5's separated-parts clause (UX-P7.fix-13, design-advisor opening ruling DO 4): over the drawn separated parts of comfortable
 * rows, `squeezed` counts a part cut while narrower than its separator plus a Verified mark it holds plus one ellipsis by more than 0.5
 * (the design-advisor's ruling on the mark, DO 3), or passing its clip box on the block axis; a whole part narrower than its need shows
 * its full separator and is not squeezed. `out of order` counts a drawn part while
 * a part of its own row ranked above it (status over authors over meta) is present and not drawn. A drawn part without a Range or canvas
 * reading is not measurable and never passes. Printed `separated parts <n>, squeezed <m>, out of order <k>`, passing at m = 0 and k = 0.
 */
export function separatedPartsClause(rows: readonly RowFacts[]): { text: string; pass: boolean } {
    const all = rows.flatMap(row => (row.separatedParts ?? []).map(part => ({ ...part, row: row.name, others: row.separatedParts ?? [] })));
    const drawn = all.filter(part => part.drawn);
    const unread = drawn.filter(part => part.cut === undefined || part.need === undefined);
    const squeezed = drawn.filter(part => part.sliver || (part.cut === true && part.need !== undefined && part.width + 0.5 < part.need));
    const outOfOrder = drawn.filter(part => part.others.some(other => other.rank > part.rank && !other.drawn));
    const examples = [
        ...squeezed.map(part => `${part.row.slice(0, 24)} ${part.part} ${part.width} < ${part.need ?? '?'}${part.sliver ? ' sliver' : ''}`),
        ...outOfOrder.map(part => `${part.row.slice(0, 24)} ${part.part} drawn, ${part.others.filter(other => other.rank > part.rank && !other.drawn).map(other => other.part).join(', ')} not`),
    ].slice(0, 3);
    return {
        text: `separated parts ${drawn.length}, squeezed ${squeezed.length}, out of order ${outOfOrder.length}${unread.length > 0 ? `, not measurable ${unread.length}` : ''}${examples.length > 0 ? ` (${examples.join('; ')})` : ''}`,
        pass: squeezed.length === 0 && outOfOrder.length === 0 && unread.length === 0,
    };
}

/** DS-ROW-5's compact-badge clause (UX-P5.4, DO 10 a): every shown badge of a compact row lies inside its option within `tolerance`. */
export function compactBadgesClause(rows: readonly RowFacts[], tolerance: number): { text: string; pass: boolean } {
    const badges = rows.flatMap(row => (row.compact ? (row.compactBadges ?? []).filter(badge => badge.shown).map(badge => ({ ...badge, row: row.name })) : []));
    const clipped = badges.filter(badge => badge.out > tolerance);
    return {
        text: `badges ${badges.length}, clipped ${clipped.length}${clipped.length > 0 ? ` (${clipped.slice(0, 3).map(badge => `${badge.row.slice(0, 24)} ${badge.out}`).join('; ')})` : ''}`,
        pass: clipped.length === 0,
    };
}

/**
 * DS-ROW-6's side bar clause (UX-P5.4, DO 10 b): in a list of at most 250 px a compact row shows its severity badges and no other
 * label badge, and every hidden one keeps its words in the description (follow-up 1, DO 6); a wider list is not judged. Printed per
 * narrow list as `label hidden <n>, described <n>, severity shown <m>`.
 */
export function compactNarrowBadgesClause(rows: readonly RowFacts[]): { text: string; pass: boolean } {
    const compact = rows.filter(row => row.compact && row.listWidth !== undefined);
    if (compact.length === 0) {
        return { text: NOT_MEASURABLE, pass: false };
    }
    const narrow = compact.filter(row => (row.listWidth ?? Infinity) <= COLLAPSE_PANE);
    if (narrow.length === 0) {
        return { text: `list ${Math.max(...compact.map(row => row.listWidth ?? 0))} > ${COLLAPSE_PANE}: not narrow`, pass: true };
    }
    const badges = narrow.flatMap(row => row.compactBadges ?? []);
    const labelShown = badges.filter(badge => !badge.severity && badge.shown).length;
    const hidden = badges.filter(badge => !badge.severity && !badge.shown);
    const labelHidden = hidden.length;
    const described = hidden.filter(badge => badge.described === true).length;
    const severity = badges.filter(badge => badge.severity);
    const severityShown = severity.filter(badge => badge.shown).length;
    return {
        text: `list ${Math.max(...narrow.map(row => row.listWidth ?? 0))}: label hidden ${labelHidden}, described ${described}, severity shown ${severityShown}${labelShown > 0 ? `; label shown ${labelShown}` : ''}${severityShown < severity.length ? `; severity hidden ${severity.length - severityShown}` : ''}`,
        pass: labelShown === 0 && severityShown === severity.length && described === labelHidden,
    };
}

/**
 * UX-P5.fix-48 (design-advisor P5 phase-gate ruling of 2026-12-01): a side bar cell whose compact rows all sit in a list of at most 250 draws no
 * badge because DS-ROW-6 hides its label badges there. The badge rules (DS-ROW-7, DS-HEIGHT-10, DS-TYPE-8, DS-HC-1) read that as a fact: undefined
 * unless every compact row's list is at most 250, no badge of theirs is drawn and at least one label badge is hidden; passing only when every
 * hidden one is described. Any other empty cell stays `not measurable` at the caller.
 */
export function narrowNoBadgeClause(rows: readonly RowFacts[]): { text: string; pass: boolean } | undefined {
    const compact = rows.filter(row => row.compact && row.listWidth !== undefined);
    if (compact.length === 0 || compact.some(row => (row.listWidth ?? Infinity) > COLLAPSE_PANE)) {
        return undefined;
    }
    const badges = compact.flatMap(row => row.compactBadges ?? []);
    const hidden = badges.filter(badge => !badge.severity && !badge.shown);
    if (badges.some(badge => badge.shown) || hidden.length === 0) {
        return undefined;
    }
    const described = hidden.filter(badge => badge.described === true).length;
    return {
        text: `no badge drawn (list ${Math.max(...compact.map(row => row.listWidth ?? 0))} ≤ ${COLLAPSE_PANE}: label hidden ${hidden.length}, described ${described}; DS-ROW-6)`,
        pass: described === hidden.length,
    };
}

/**
 * DS-ROW-5's compact-version clause (UX-P5.fix-17): a compact version cut by its box (`versionCut`) is a sliver when its box is
 * narrower than its first character plus the ellipsis by more than 0.5. A zero-wide version is not shown, so neither cut nor a
 * sliver; a cut version without a reading is not measurable and never passes. `listAll` prints every cut version's
 * width/need pair (the pending reading), otherwise the first three slivers.
 */
export function compactVersionClause(rows: readonly RowFacts[], listAll: boolean): { text: string; pass: boolean } {
    const cut = rows.filter(row => row.compact && row.versionShown && row.versionCut);
    const unread = cut.filter(row => row.versionWidth === undefined || row.versionNeed === undefined);
    const slivers = cut.filter(row => row.versionWidth !== undefined && row.versionNeed !== undefined && row.versionWidth + 0.5 < row.versionNeed);
    const listed = listAll ? cut : slivers.slice(0, 3);
    const pair = (row: RowFacts) => `${row.name.slice(0, 24)} ${row.versionWidth ?? '?'}/${row.versionNeed ?? '?'}`;
    return {
        text: `versions cut ${cut.length}, slivers ${slivers.length}${unread.length > 0 ? `, not measurable ${unread.length}` : ''}${listed.length > 0 ? ` (${listed.map(pair).join('; ')})` : ''}`,
        pass: slivers.length === 0 && unread.length === 0,
    };
}

/** The states where DS-ROW-5's name-to-badge clause must count at least one row (UX-P5.fix-22, step-2 ruling DO 5). */
export const NAME_TO_BADGE_WITNESS_STATES: readonly string[] = ['sidebar-narrow-200px', 'sidebar-all-projects'];

/**
 * Whether a row's name is cut (UX-P5.fix-37, step-2 ruling of 2026-11-30, reading run 46389343578): its text is wider than its content
 * box, read fractionally, where the collector read it; else the integer `nameCut`. Fitting names read exactly 0 and the smallest miss read
 * 0.031, so no tolerance is written.
 */
export const nameIsCut = (row: RowFacts): boolean => (row.nameOverflow !== undefined ? row.nameOverflow > 0 : row.nameCut);

/** DS-ROW-5 `downloads` (UX-P5.fix-44, design-advisor opening ruling of 2026-12-01, DO 4): pending in the proving push, hard at the closing. */
export const DOWNLOADS_FORMAT_STATUS: RuleStatus = 'hard';
/** The settled Newtonsoft.Json cells: a count above a billion shows, and a download count never falls. */
export const DOWNLOADS_WITNESS_STATES: readonly string[] = ['main-browse-results', 'main-browse-hover', 'main-browse-hover-install', 'main-browse-details', 'main-browse-revalidating'];
const DOWNLOADS_FORMAT = /^(?:0 downloads|1 download|(?:[2-9]|[1-9]\d{1,2}) downloads|[1-9]\d{0,2}K downloads|[1-9]\d{0,2}(?:\.[1-9])?[MB] downloads)$/;

/**
 * DS-ROW-5 `downloads` (UX-P5.fix-44): each comfortable row's meta text is a download count truncated to at most three digits
 * before its unit (K, M, B), one decimal only for M and B; in a witness state at least one row reads billions.
 */
export function downloadsClause(rows: readonly RowFacts[], witness: boolean): { text: string; pass: boolean } {
    const texts = rows.filter(row => !row.compact && typeof row.meta === 'string' && row.meta !== '').map(row => row.meta as string);
    const off = texts.filter(text => !DOWNLOADS_FORMAT.test(text));
    const billions = texts.filter(text => text.endsWith('B downloads')).length;
    const missing = witness && (texts.length === 0 || billions === 0);
    return {
        text: `downloads ${texts.length}, billions ${billions}, off-format ${off.length}${off.length > 0 ? ` (${off.map(text => `"${text}"`).join(', ')})` : ''}${missing ? ', no billions row in a witness state' : ''}`,
        pass: off.length === 0 && !missing,
    };
}

/** DS-ROW-5 `badges dropped` and DS-ROW-6 `severity dropped` (UX-P5.fix-47, design-advisor follow-ups 2 and 3 of 2026-12-01): hard since the item's closing (proving run 46757486872). */
export const DROPPED_BADGES_STATUS: RuleStatus = 'hard';
/** The list pane at or below which a comfortable row's severity badge leads its slot (`primitives.css`, UX-P5.fix-47). */
export const SEVERITY_FIRST_PANE = 380;

/**
 * DS-ROW-5 `badges dropped` (UX-P5.fix-47): the badges comfortable rows' slots wrapped away, whole, and the cut names whose box is
 * under their floor while a badge of theirs was dropped (`names under floor`, 0 passes). Undefined when no row drops a badge.
 */
export function droppedBadgesClause(rows: readonly RowFacts[]): { text: string; pass: boolean } | undefined {
    const comfortable = rows.filter(row => !row.compact);
    const dropped = comfortable.reduce((sum, row) => sum + (row.badgesDropped ?? 0), 0);
    if (dropped === 0) {
        return undefined;
    }
    const under = comfortable.filter(row => (row.badgesDropped ?? 0) > 0 && nameIsCut(row) && typeof row.nameWidth === 'number' && typeof row.nameFloor === 'number' && row.nameWidth < row.nameFloor - 0.5);
    // Follow-up 3: a badge wider than the slot's maximum keeps its width; the name beside it may go under its floor, by fact.
    const byBadge = under.filter(row => row.wideBadge === true).length;
    const failing = under.length - byBadge;
    return { text: `badges dropped ${dropped}, names under floor ${failing}${byBadge > 0 ? `, under floor by badge ${byBadge}` : ''}`, pass: failing === 0 };
}

/** DS-ROW-6 `severity dropped` (UX-P5.fix-47): at a pane of `SEVERITY_FIRST_PANE` or less no row drops its severity badge while it draws another. */
export function severityDroppedClause(rows: readonly RowFacts[]): { text: string; pass: boolean } {
    const severity = rows.filter(row => !row.compact).reduce((sum, row) => sum + (row.severityDropped ?? 0), 0);
    return { text: `severity dropped ${severity}`, pass: severity === 0 };
}

/**
 * DS-ROW-5's name overflow clause (UX-P5.fix-37): over the rows that read `nameOverflow`, `names over` counts those whose text is wider
 * than the name's content box, `subpixel` those of them the integer `nameCut` misses, `whole` the rest with their range, and
 * `integer only` the integer cuts that read no overflow (the calibration: a Range that saw the truncated text). `listAll` lists every
 * subpixel row, largest first, then every integer-only row; otherwise the first three integer-only rows. It passes when no row is
 * integer only and every row was read.
 */
export function nameOverflowClause(rows: readonly RowFacts[], listAll: boolean): { text: string; pass: boolean } {
    const read = rows.filter(row => row.nameOverflow !== undefined);
    const unread = rows.filter(row => row.nameOverflow === undefined);
    const over = read.filter(row => (row.nameOverflow ?? 0) > 0);
    const subpixel = over.filter(row => !row.nameCut).sort((a, b) => (b.nameOverflow ?? 0) - (a.nameOverflow ?? 0));
    const integerOnly = read.filter(row => row.nameCut && (row.nameOverflow ?? 0) <= 0);
    const whole = read.filter(row => !row.nameCut && (row.nameOverflow ?? 0) <= 0).map(row => row.nameOverflow ?? 0);
    const range = whole.length > 0 ? ` (${Math.min(...whole)}..${Math.max(...whole)})` : '';
    const entry = (row: RowFacts) => `${row.name.slice(0, 24)} ${row.nameOverflow}${row.compact && row.versionShown && !row.versionCut ? ' early' : ''}${row.nameToBadge !== undefined ? ` badge ${row.nameToBadge.gap}` : ''}`;
    const listed = listAll ? [...subpixel, ...integerOnly] : integerOnly.slice(0, 3);
    return {
        text: `names over ${over.length}, subpixel ${subpixel.length}, whole ${whole.length}${range}${integerOnly.length > 0 ? `, integer only ${integerOnly.length}` : ''}${unread.length > 0 ? `, not measurable ${unread.length}` : ''}${listed.length > 0 ? ` (${listed.map(entry).join(', ')})` : ''}`,
        pass: integerOnly.length === 0 && unread.length === 0,
    };
}

/** DS-ROW-5's name-to-badge target: one line gap, `--nuiget-space-3` (UX-P5.fix-22). */
const NAME_TO_BADGE_GAP = 6;

/**
 * DS-ROW-5's name-to-badge clause (UX-P5.fix-22): over every compact row that draws no version, shows its badge slot and has a cut
 * name, the badge slot's start less the name's box end is one line gap within `tolerance`. `wide` and `tight` count the rows
 * outside it; a counted row without a reading is not measurable and never passes. `listAll` prints every counted row as
 * `<name> <gap>/<facts width>` (the pending reading), otherwise the first three wide or tight. In a `witness` state (step-2 ruling DO 5)
 * no counted row fails. The Browse cells count live search rows: n there differs per run, and only `wide` and `tight` are judged.
 */
export function nameToBadgeClause(rows: readonly RowFacts[], listAll: boolean, tolerance: number, witness = false): { text: string; pass: boolean } {
    const counted = rows.filter(row => row.compact && nameIsCut(row) && row.nameToBadge !== undefined);
    const unread = counted.filter(row => !Number.isFinite(row.nameToBadge?.gap));
    const read = counted.filter(row => Number.isFinite(row.nameToBadge?.gap));
    const wide = read.filter(row => (row.nameToBadge?.gap ?? 0) > NAME_TO_BADGE_GAP + tolerance);
    const tight = read.filter(row => (row.nameToBadge?.gap ?? 0) < NAME_TO_BADGE_GAP - tolerance);
    const listed = listAll ? counted : [...wide, ...tight].slice(0, 3);
    const pair = (row: RowFacts) => `${row.name.slice(0, 24)} ${row.nameToBadge?.gap ?? '?'}/${row.nameToBadge?.facts ?? '?'}`;
    return {
        text: `name-to-badge ${counted.length} rows, wide ${wide.length}${tight.length > 0 ? `, tight ${tight.length}` : ''}${unread.length > 0 ? `, not measurable ${unread.length}` : ''}${witness && counted.length === 0 ? ', no counted row in a witness state' : ''}${listed.length > 0 ? ` (${listed.map(pair).join('; ')})` : ''}`,
        pass: wide.length === 0 && tight.length === 0 && unread.length === 0 && !(witness && counted.length === 0),
    };
}

/**
 * At a pane of at most 250 px, or at most 410 px for a strip of three tabs or more (`MANY_TABS_PANE`, UX-P5.fix-31), every tab badge's
 * box is at most 1×1 (clipped, still named); above it every present badge has a box. The labels cut (`scrollWidth > clientWidth`) are printed, not judged: §8 allows the ellipsis second.
 */
export function tabBadgesClause(tabs: TabBadges): { text: string; pass: boolean } {
    const narrow = tabs.pane !== undefined && tabs.pane <= ((tabs.tabs ?? 0) >= 3 ? MANY_TABS_PANE : COLLAPSE_PANE);
    const hidden = tabs.badges.filter(badge => badge.w <= 1 && badge.h <= 1).length;
    const shown = tabs.badges.length - hidden;
    const text = narrow
        ? `badges hidden ${hidden}${shown > 0 ? `, shown ${shown}` : ''}, labels cut ${tabs.labelsCut}`
        : `badges shown ${shown}${hidden > 0 ? `, hidden ${hidden}` : ''}`;
    return { text, pass: narrow ? shown === 0 : hidden === 0 };
}

/**
 * DS-OVERFLOW-3's collapsed-button clause: at a pane of at most 250 px the glyph shows alone, 16×16, inside the button and
 * centred on it within the containment tolerance, the label hidden and the name kept: read from the rendered label, so a
 * literal belonged to one button; the names stay pinned by the ARIA snapshots and the feature tests (UX-P3.fix-14,
 * follow-up 1); above it the label
 * shows and the glyph does not (UX-P3.fix-12).
 */
export function collapsedGlyphClause(buttons: readonly CollapsibleButton[], dpr = 1): { text: string; pass: boolean } {
    const collapses = (button: CollapsibleButton) => button.pane !== undefined && button.pane <= (button.secondary === true ? SECONDARY_COLLAPSE_PANE : COLLAPSE_PANE);
    const narrow = buttons.filter(collapses);
    const wide = buttons.filter(button => !collapses(button));
    // UX-P5.fix-49 (design-advisor P5 phase-gate ruling of 2026-12-01): the centre as the device snaps it, exactly the containment tolerance at an
    // integer ratio, under one device pixel at a fractional one (DECISIONS 2026-11-21 "Zoom readings are helper forms").
    const fractional = Math.abs(dpr - Math.round(dpr)) > 0.001;
    const bound = 1 / dpr;
    const centred = (delta: number) => (fractional ? Math.abs(delta) < bound : Math.abs(delta) <= TOLERANCES.containment);
    const deltas = (glyph: NonNullable<CollapsibleButton['glyph']>) => (fractional ? { dx: glyph.dxRaw ?? glyph.dx, dy: glyph.dyRaw ?? glyph.dy } : { dx: glyph.dx, dy: glyph.dy });
    const collapsedOk = (button: CollapsibleButton) => button.glyph !== undefined && button.glyph.w === 16 && button.glyph.h === 16 && button.glyph.inside
        && centred(deltas(button.glyph).dx) && centred(deltas(button.glyph).dy) && !button.labelShown && button.name !== '';
    const parts: string[] = [];
    if (narrow.length > 0) {
        parts.push(`collapsed ${narrow.length}: ${narrow.map(button => button.glyph === undefined
            ? `no glyph, name "${button.name}"`
            : `glyph ${button.glyph.w}×${button.glyph.h}${button.glyph.inside ? '' : ' outside'}, centre dx ${deltas(button.glyph).dx} dy ${deltas(button.glyph).dy}${fractional ? ` (bound under ${Math.round(bound * 1000) / 1000} at dpr ${dpr})` : ''}${button.labelShown ? ', label shown' : ''}, name "${button.name}"`).join('; ')}`);
    }
    if (wide.length > 0) {
        parts.push(`labelled ${wide.length}: ${wide.map(button => `${button.glyph === undefined ? 'icon hidden' : 'glyph shown'}, ${button.labelShown ? 'label shown' : 'label hidden'}`).join('; ')}`);
    }
    return { text: parts.join('; '), pass: narrow.every(collapsedOk) && wide.every(button => button.glyph === undefined && button.labelShown) };
}

/** The state groups of Appendix B ("main" is the main panel's Installed states). */
export type StateGroup = 'main-installed' | 'main-updates' | 'browse' | 'details' | 'dialogs' | 'sources' | 'sidebar';

/** The element groups Appendix B names for DS-INSET-2 (the sidebar is a state group there). */
export type ElementGroup = 'fallback' | 'toolbars' | 'headers' | 'main-header' | 'rows' | 'chrome' | 'first-row' | 'tabs' | 'controls' | 'sash' | 'text-buttons' | 'icon-buttons' | 'header' | 'list' | 'readme' | 'popup' | 'layers' | 'labels' | 'skeleton' | 'message-leaf' | 'details-skeleton' | 'placeholder' | 'split' | 'dialog-text' | 'dialog-list' | 'panel-top' | 'dialog-focus' | 'facts-banner' | 'advisories' | 'check-labels' | 'form-message' | 'lead' | 'section' | 'invalid-field' | 'lead-mark' | 'banner-mark' | 'message-leaf-main' | 'pane' | 'dialog-body' | 'banner-list' | 'version-options';

export type Scope = StateGroup | ElementGroup;

/**
 * The used width of an authored line as the device snaps it: whole device pixels, at least one (CSS's border-width snap). At
 * ratio 1 and 2 a 1 px line stays 1; at 1.44 it reads 1/1.44 (UX-P4.fix-24, design-advisor opening ruling DO 11).
 */
export const snappedLine = (px: number, dpr: number): number => Math.max(1, Math.floor(px * dpr)) / dpr;

/** Whether a computed line width is the authored `px` as the device snaps it, to the printed precision of a computed style. */
export const isSnappedLine = (reading: number, px: number, dpr: number): boolean => Math.abs(reading - snappedLine(px, dpr)) < 0.001;

/** D34's tolerances, written once: never changed to make a rule green (design trigger 1). */
export const TOLERANCES = {
    /** Edges meant to coincide (shared insets, symmetric insets). */
    coincide: 1,
    /** Gap membership: a gap or a spacing value is a scale value within this. */
    gapMembership: 0.5,
    /** A section header's gap below may exceed its gap above by this (DS-GRID-2b). */
    proximity: 2,
    /** A height against its Design System value (plan row UX-P0.11: ± 1 px of the token). */
    height: 1,
    /** A control's box centre against its row's (D34). */
    centring: 1,
    /** A height against the workbench's own control, measured in the same run (D34). */
    parity: 1,
    /** Clearance for containment: a child inside its parent's content box, no two siblings intersecting (D34). */
    containment: 0,
    /** Persistent chrome: the same rectangle in every state of a surface, theme, width and look (D34). */
    chrome: 0.5,
    /** A computed font size against its ramp step: the Design System's own 0.1 (DS-TYPE-2/6/7/8, DS-HEIGHT-10's font). */
    fontExact: 0.1,
} as const;

/** The spacing ramp of DS-GRID-1, in px. */
export const RAMP: readonly number[] = [0, 2, 4, 6, 8, 10, 12, 16, 20, 24, 28, 32, 36, 40];

/** The block gaps of DS-GRID-2a: 4 inside a group, 8 between groups (premise P-1). */
export const BLOCK_GAPS: readonly number[] = [4, 8];

/** The main panel's shared start inset (DS-INSET-1) and the details pane's (DS-INSET-4's 20). */
export const MAIN_INSET = 16;
export const DETAILS_INSET = 20;

/** The heights of `docs/design/design-system.md` DS-HEIGHT-1..11, in px, per look where they differ. */
export const HEIGHTS = {
    paneHeader: { modern: 28, classic: 22 },
    compactRow: 22,
    comfortableRow: 72,
    tabStrip: 36,
    button: 26,
    searchBox: 26,
    select: 26,
    textField: 25,
    iconButton: 22,
    iconButtonInHeader: 20,
    target: 24,
    checkBox: 18,
    countBadge: { modern: 19, classic: 18 },
    progress: 2,
    /** DS-SCROLL-1's scrollbar thickness. */
    scrollbar: { modern: 8, classic: 10 },
} as const;

/** DS-INSET-3's trailing ends: a row's last action, a sidebar section header's trailing count or action, a surface. */
export const TRAILING = { rowAction: 6, sidebarHeader: { modern: 6, classic: 12 }, surface: 16 } as const;

/** DS-HEIGHT-6's text button, DS-HEIGHT-9's check box and DS-HEIGHT-10's badges: computed styles per look. */
export const CONTROL_STYLES = {
    button: { fontSize: '12px', lineHeight: '16px', padding: '4px 8px 4px 8px', radius: '4px' },
    checkBoxRadius: '3px',
    countBadge: { modern: { fontSize: '10px', padding: '4px 6px 4px 6px' }, classic: { fontSize: '11px', padding: '3px 5px 3px 5px', radius: '11px' } },
    labelBadge: { modern: { fontSize: '10px', padding: '4px 6px 4px 6px' }, classic: { fontSize: '11px', padding: '2px 4px 2px 4px', radius: '2px' } },
} as const;

/** A rule of the registry: its helper, a status per scope (Appendix B) and its tolerance. */
export interface RuleDefinition {
    id: string;
    helper: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
    scopes: Partial<Record<Scope, RuleStatus>>;
    tolerance: number;
    /** States the rule is limited to (PF-6), or undefined for every state of its scopes. */
    states?: readonly string[];
    /** A pattern the state's name must match (DS-HEIGHT-11's loading states), or undefined. */
    statePattern?: RegExp;
    /** Webview widths the rule is limited to (PF-3a at 1200), or undefined for every width. */
    widths?: readonly number[];
    /**
     * Per state, the widths the rule is limited to, consulted before `widths` for a state it names: SPEC reads each state's
     * artboard at the width it is drawn at (932 for artboard A, 1200 for the round-3 pages; UX-P2.fix-8).
     */
    stateWidths?: Readonly<Record<string, readonly number[]>>;
    /** Themes the rule is limited to (DS-FOCUS-4 in the two high-contrast themes), or undefined for every theme. */
    themes?: readonly string[];
    /**
     * Lanes the rule is limited to, or undefined for every lane: SPEC reads the artboard the `ui` lane renders, at that
     * lane's window and fonts, and has no reference on another lane's host (UX-P2.fix-3).
     */
    lanes?: readonly Lane[];
    /**
     * States a `hard` scope does not hold in yet, with the item that makes them hold (plan §2.7: a rule today's tree does
     * not satisfy lands as pending with that item; design-advisor ruling of 2026-10-24, V72).
     */
    pendingStates?: Readonly<Record<string, string>>;
    /**
     * Capture widths a `hard` scope does not hold at yet, with the item that makes it hold: the width axis of
     * `pendingStates` (design-advisor ruling of 2026-10-24, UX-P0.14, V50). A width matches within 1 px.
     */
    pendingWidths?: Readonly<Record<number, string>>;
    /**
     * Themes a `hard` scope does not hold in yet, with the item that makes it hold: the theme axis of `pendingStates`
     * (design-advisor follow-up 1 of 2026-11-18, UX-P4.fix-13: DS-STATE-6's spinner colour in the two 2026 themes).
     */
    pendingThemes?: Readonly<Record<string, string>>;
    /** SPEC: the ids a later item owns, printed and left out of the verdict (UX-P2.8a). */
    pendingIds?: Readonly<Record<string, string>>;
    /**
     * Read from the capture's pixels after the shot (`pixelRuleLines`, the capture suite), not from the collected layout:
     * `measureLines` leaves it out (DS-TYPE-10, UX-P3.fix-4).
     */
    pixels?: true;
    /**
     * States the rule has no subject in by design (an empty list, a popup over the list), so it prints nothing there
     * instead of `not measurable`; never a state the rule fails in (design-advisor ruling of 2026-10-24, UX-P0.18).
     */
    exceptStates?: readonly string[];
    /** The states a scope is measured in, for a rule with several owners; a scope not listed follows `states` (UX-P2.2). */
    scopeStates?: Partial<Record<Scope, readonly string[]>>;
    /** States a scope does not apply in, the rule's other scopes unchanged (DS-RADIUS-2's rows in the popup states, UX-P3.2). */
    scopeExceptStates?: Partial<Record<Scope, readonly string[]>>;
}

/**
 * Whether a rule measures a state (at a webview width, in a theme, on a lane) at all; its scopes then say for which state
 * group. The lane defaults to the per-push `ui` job's.
 */
export const appliesTo = (definition: RuleDefinition, state: string, width?: number, theme?: string, lane: Lane = 'ui'): boolean =>
    (definition.states === undefined || definition.states.includes(state)) && (definition.statePattern === undefined || definition.statePattern.test(state))
    && ((definition.stateWidths?.[state] ?? definition.widths) === undefined
        || (width !== undefined && (definition.stateWidths?.[state] ?? definition.widths ?? []).some(candidate => Math.abs(candidate - width) <= 1)))
    && (definition.themes === undefined || (theme !== undefined && definition.themes.includes(theme)))
    && (definition.lanes === undefined || definition.lanes.includes(lane))
    && !(definition.exceptStates ?? []).includes(state);

export function rule(id: string, options: Omit<RuleDefinition, 'id'>): RuleDefinition {
    return { id, ...options };
}

const asGrid1 = { 'main-updates': 'hard', browse: 'hard', details: 'hard', dialogs: 'hard', sources: 'hard', sidebar: 'hard' } as const;
/** DS-GRID-2b's scopes: as DS-GRID-1's but no browse, whose flat list and popup have no group header (UX-P3.2), no dialogs (UX-P3.5) and no sources dialog (UX-P3.6). */
const { browse: _noGroupHeader, dialogs: _noDialogHeader, sources: _noSourcesHeader, ...grid2b } = asGrid1;

/**
 * The details states whose pane opens from Browse (`main-browse-results`' reach in the capture suite): Browse has no bulk
 * toolbar, so their `details` group has no `toolbars` element group (UX-P3.fix-13, design-advisor follow-up 1 of
 * 2026-11-15). Filled from the reaches, never from which states went red.
 */
export const DETAILS_BROWSE_STATES: readonly string[] = ['main-browse-details'];
/** The main-list states with no bulk toolbar: the Consolidate list (UX-P5.3b, opening ruling DO 3; design-advisor follow-up 3, DO 1). */
export const NO_TOOLBAR_STATES: readonly string[] = ['main-consolidate', 'main-consolidate-details'];
/** The main lists with no group header, so no gap under one and no header badge (UX-P5.3b, opening ruling DO 3; follow-up 3, DO 2). */
export const FLAT_LIST_STATES: readonly string[] = ['main-consolidate'];
/** The main-list states with no text button in view (UX-P5.3b, opening ruling DO 3: no toolbar; follow-up 3, DO 3). */
export const NO_TEXT_BUTTON_STATES: readonly string[] = ['main-consolidate'];
/**
 * The widths at which the Consolidate cell shows a badge: the tab badges at 1200; at 400 they leave the strip and a Consolidate
 * row has none (UX-P5.3b, opening ruling DO 3; follow-up 3, DO 4).
 */
const CONSOLIDATE_BADGE_WIDTHS: Readonly<Record<string, readonly number[]>> = { 'main-consolidate': [1200] };
/**
 * DS-FOCUS-3 `dialog-focus` (UX-P5.fix-2, design-advisor opening ruling of 2026-11-22, DO 2c): the main-panel dialog states, opened
 * by a pointer click or a key; the side-bar dialogs keep the side bar's branch.
 */
export const MAIN_DIALOG_FOCUS_STATES: readonly string[] = ['main-consolidate-dialog', 'main-installed-bulk-dialog', 'main-installed-uninstall-dialog', 'main-updates-update-all-dialog', 'main-sources-remove-dialog', 'main-browse-multi-install-dialog', 'main-sources'];
/**
 * DS-INSET-4 `panel-top` (UX-P5.fix-3, design-advisor opening ruling of 2026-11-22, DO 2): the states whose details pane shows the
 * Details or README tab panel, loaded, loading or error; `main-transitive-details` has no tabs.
 */
export const PANEL_TOP_STATES: readonly string[] = ['main-consolidate-details', 'main-installed-details', 'main-details-readme', 'main-browse-details', 'main-details-readonly', 'main-details-unsupported', 'main-details-loading', 'main-details-error', 'main-readme-loading', 'main-readme-error', 'main-details-offline', 'main-details-deprecated', 'main-details-mapped'];
/**
 * DS-INSET-4 `facts-banner` (UX-P5.fix-7, design-advisor opening ruling of 2026-11-26, DO 5): the states that show a banner inside
 * the details facts (the offline warning).
 */
export const FACTS_BANNER_STATES: readonly string[] = ['main-details-offline', 'main-details-deprecated'];
/** DS-GRID-2a `dialog-body` (UX-P5.fix-40, design-advisor opening ruling of 2026-11-30, DO 1): the states that show a banner in the sources dialog's body. */
export const DIALOG_BODY_STATES: readonly string[] = ['main-sources-error'];
/** DS-INSET-4 `lead` (UX-P5.3c, design-advisor opening ruling DO 10): a Consolidate pane, whose Projects section leads the Details tab panel. */
export const LEAD_STATES: readonly string[] = ['main-consolidate-details'];
/**
 * DS-STATE-4 `advisories` (UX-P5.2b, design-advisor opening ruling of 2026-11-27, DO 9): the states whose details pane lists
 * advisories; an advisory line's glyph and colour role follow the row badge's severity mapping.
 */
export const ADVISORY_STATES: readonly string[] = ['main-installed-details'];
/** DS-COPY-3, DS-COLOR-6 `check-labels` and DS-INSET-1 `form-message` (UX-P5.fix-9): the add-source form after an invalid submit. */
export const SOURCE_FORM_STATES: readonly string[] = ['main-sources-add-invalid'];

/** UX-P5.fix-14: the sources dialog cells that list source rows (DS-ALIGN-2 `lead-mark`). */
export const SOURCE_ROW_STATES: readonly string[] = ['main-sources', 'main-sources-revalidating', 'main-sources-error'];

/**
 * The main states whose search box is empty, where DS-OVERFLOW-2's `placeholder` scope reads the main box (UX-P3.fix-15); the
 * Browse and filter states hold text in it.
 */
export const MAIN_PLACEHOLDER_STATES: readonly string[] = [
    'main-details-deprecated', 'main-details-empty', 'main-details-error', 'main-details-loading', 'main-details-mapped', 'main-details-offline', 'main-details-readme', 'main-details-readonly', 'main-details-unsupported',
    'main-installed-all', 'main-installed-cpm', 'main-installed-deprecated', 'main-installed-details', 'main-installed-empty', 'main-installed-error', 'main-installed-focus',
    'main-installed-hover', 'main-installed-hover-current', 'main-installed-loading', 'main-installed-provisional', 'main-installed-refresh-hover', 'main-installed-revalidating',
    'main-installed-single', 'main-installed-toolbar-hover', 'main-installed-unfocused', 'main-installed-unresolved', 'main-installed-unsupported',
    'main-readme-error', 'main-readme-loading', 'main-transitive-details', 'main-transitive-expanded', 'main-updates', 'main-updates-all',
    'main-updates-empty', 'main-updates-empty-uptodate', 'main-updates-error', 'main-updates-hover', 'main-updates-loading', 'main-updates-revalidating',
    'main-updates-unavailable', 'main-updates-unsupported', 'main-updates-vulnerable',
];

/** The dialog states (UX-P3.5): a confirmation over each surface and the Multi Install dialog with its check boxes. */
export const DIALOG_STATES: readonly string[] = ['main-consolidate-dialog', 'main-installed-bulk-dialog', 'sidebar-update-all-dialog', 'main-browse-multi-install-dialog', 'main-sources-remove-dialog', 'main-installed-uninstall-dialog', 'sidebar-uninstall-dialog', 'main-updates-update-all-dialog'];
/** The dialog cells that render a list (`.nuiget-dialog-list`), whose items DS-COPY-2 `dialog-list` reads (UX-P4.fix-5). */
export const DIALOG_LIST_STATES: readonly string[] = ['main-consolidate-dialog', 'main-installed-bulk-dialog', 'sidebar-update-all-dialog', 'main-updates-update-all-dialog'];
/** DS-OVERFLOW-8 `version-options` (UX-P5.fix-42, design-advisor opening ruling of 2026-12-01, DO 7): the states that render the details pane's version select. */
export const VERSION_SELECT_STATES: readonly string[] = [
    'main-browse-details', 'main-browse-multi-install-dialog', 'main-consolidate-details', 'main-consolidate-dialog', 'main-details-deprecated', 'main-details-error',
    'main-details-loading', 'main-details-mapped', 'main-details-offline', 'main-details-readme', 'main-details-readonly', 'main-details-unsupported',
    'main-installed-details', 'main-installed-hover-current', 'main-readme-error', 'main-readme-loading',
];
/** DS-OVERFLOW-8: the newest versions the select lists before Show All (`VERSION_BOUND` of DetailsPane.tsx). */
const VERSION_OPTIONS_BOUND = 50;
/** The cells with a dialog open whose text line heights DS-TYPE-4 `dialog-text` reads: the dialog states and the sources dialog's cells (UX-P4.fix-3). */
export const DIALOG_TEXT_STATES: readonly string[] = [...DIALOG_STATES, 'main-sources', 'main-sources-add', 'main-sources-add-invalid', 'main-sources-revalidating', 'main-sources-empty', 'main-sources-error'];
/** The dialogs whose title and body DS-TYPE-10 reads in the crop (UX-P3.9 design-advisor follow-up 4; the sidebar's since UX-P3.fix-6). */
export const DIALOG_FRINGE_STATES: readonly string[] = ['main-installed-bulk-dialog', 'sidebar-update-all-dialog', 'sidebar-uninstall-dialog'];

/** One pending item for the state groups where a rule's elements are rendered. */
const on = (item: string, ...groups: StateGroup[]): Partial<Record<Scope, RuleStatus>> => Object.fromEntries(groups.map(group => [group, { pending: item }]));

const MAIN: StateGroup[] = ['main-installed', 'main-updates', 'browse', 'details'];

const ALL: StateGroup[] = [...MAIN, 'dialogs', 'sources', 'sidebar'];

/** One status for the state groups where a rule's elements are rendered. */
const inGroups = (status: RuleStatus, ...groups: StateGroup[]): Partial<Record<Scope, RuleStatus>> => Object.fromEntries(groups.map(group => [group, status]));

/**
 * The cells with no list yet: no group row, so no count badge and no gap under a header (design ruling DO 4, follow-up 3,
 * UX-P2.8b); the Updates tab of one project lists no group row without an update to list (UX-P3.1a), so its empty and
 * unavailable cells join its loading and error cells (UX-P3.1b).
 */
const UPDATES_NO_LIST_STATES: readonly string[] = ['main-updates-loading', 'main-updates-error', 'main-updates-empty', 'main-updates-empty-uptodate', 'main-updates-unavailable'];
/** The Browse cells with no list: the bar alone, the empty sentence, the inline error (UX-P3.2). */
const BROWSE_NO_LIST_STATES: readonly string[] = ['main-browse-loading', 'main-browse-empty', 'main-browse-error'];
/** The states that show the quick-search popup: its own rows, no list row (UX-P3.2). */
const POPUP_STATES: readonly string[] = ['main-quicksearch-open', 'main-quicksearch-versions', 'main-quicksearch-loading', 'main-quicksearch-error', 'main-quicksearch-grouped'];
/** The popup's state cells: their markers are DS-STATE-1's; the list-cell rules (a bar, a banner, a welcome sentence) do not read a popup row. */
const POPUP_CELL_STATES: readonly string[] = ['main-quicksearch-loading', 'main-quicksearch-error'];
// UX-P3.10 push C: main-details-readonly keeps a selection while the next project's list loads, as main-installed-loading shows it.
const NO_LIST_STATES: readonly string[] = ['main-installed-loading', 'main-details-readonly', 'main-installed-error', ...UPDATES_NO_LIST_STATES, ...BROWSE_NO_LIST_STATES];
/** UX-P3.7b (design-advisor ruling, trigger 1): the filtered sidebar shows `k of N` text in the badge's place (DS-COPY-5) and no row badge; the badge rules have nothing to read. */
const NO_BADGE_STATES: readonly string[] = ['sidebar-filter'];
/**
 * The states without a list row by design. The quick-search popup states stay here: a popup option is no list row, and the
 * `popup` scope of DS-RADIUS-2 and DS-HEIGHT-2 reads it (design-advisor ruling of 2026-11-06, UX-P3.2).
 */
const NO_ROW_STATES: readonly string[] = ['main-installed-filter-nomatch', 'main-installed-vulnerable-unavailable', 'main-installed-loading', 'main-details-readonly', 'main-installed-empty', 'main-installed-error', ...UPDATES_NO_LIST_STATES, ...BROWSE_NO_LIST_STATES, ...POPUP_STATES];
// UX-P3.8 (design-advisor follow-up 2 of 2026-11-13): what a sidebar Browse or loading cell does not show, by fact.
/** Browse results replace the sections: no pane header in any sidebar Browse cell (interaction model §2). */
// UX-P3.10 push A (red run 43603128771): sidebar-browse-unavailable is a Browse cell too, by the same fact.
const SIDEBAR_BROWSE_STATES: readonly string[] = ['sidebar-browse-results', 'sidebar-browse-hover', 'sidebar-browse-revalidating', 'sidebar-browse-provisional', 'sidebar-browse-loading-kept', 'sidebar-browse-empty', 'sidebar-browse-loading', 'sidebar-browse-error', 'sidebar-browse-unavailable'];
/** The sidebar Browse cells without a list: the bar alone, the empty state, the inline error. */
const SIDEBAR_BROWSE_NO_LIST_STATES: readonly string[] = ['sidebar-browse-loading', 'sidebar-browse-empty', 'sidebar-browse-error'];
/**
 * The sidebar cells with no row and no badge: the three above, the Installed pane's first load (SB13: no count) and the
 * Updates pane filtered to no row ('@updates' hides Installed; UX-P3.10 push A, red run 43603128771).
 */
const SIDEBAR_NO_ROW_STATES: readonly string[] = [...SIDEBAR_BROWSE_NO_LIST_STATES, 'sidebar-installed-loading', 'sidebar-updates-nomatch', 'sidebar-updates-loading'];
/** The sidebar cells with nothing trailing visible at rest: no header end, no hovered row action, no group count. */
const SIDEBAR_NO_TRAILER_STATES: readonly string[] = ['sidebar-browse-results', 'sidebar-browse-revalidating', 'sidebar-browse-provisional', 'sidebar-browse-loading-kept', 'sidebar-browse-unavailable', ...SIDEBAR_BROWSE_NO_LIST_STATES, 'sidebar-installed-loading', 'sidebar-updates-loading'];
/**
 * UX-P3.10 push C, by fact: the details cells with no facts block (the README tab, the empty pane, the facts loading or failed)
 * and with no details header (the empty pane); never a cell whose pane shows them.
 */
const DETAILS_NO_FACTS_STATES: readonly string[] = ['main-details-readme', 'main-details-empty', 'main-details-loading', 'main-details-error', 'main-readme-loading', 'main-readme-error'];
const DETAILS_NO_HEADER_STATES: readonly string[] = ['main-details-empty'];
/** DS-STATE-1: the markers each Installed (UX-P2.8b) and Updates (UX-P3.1b) cell renders (design-system.md §9). */
const STATE_MARKERS: Readonly<Record<string, readonly string[]>> = {
    // UX-P3.6: the sources dialog's cells (design-advisor ruling of 2026-11-07, DO 8).
    'main-sources-revalidating': ['source-settings-progress'],
    'main-sources-empty': ['source-settings-empty'],
    'main-sources-error': ['source-settings-error'],
    'main-installed-loading': ['installed-progress'],
    'main-installed-revalidating': ['installed-progress'],
    // UX-P4.fix-23 (design-advisor ruling DO 6b): the first provisional list, its bar and its badge.
    'main-installed-provisional': ['installed-progress', 'installed-provisional'],
    'main-installed-empty': ['installed-empty'],
    // UX-P5.1a (design-advisor ruling DO 10): `@vulnerable` with an unknown part says it once, in a warning banner.
    'main-installed-vulnerable-unavailable': ['installed-vulnerable-unavailable-banner'],
    'main-installed-all-vulnerable-unavailable': ['installed-vulnerable-unavailable-banner'],
    'main-installed-error': ['installed-error'],
    // UX-P5.3b (design-advisor follow-up 1, DO 8): the Consolidate tab's Partial cell, the project not compared.
    'main-consolidate': ['consolidate-incomplete-banner'],
    'main-installed-unsupported': ['installed-unsupported', 'installed-provisional'],
    'main-installed-unresolved': [],
    'main-installed-all': ['installed-provisional-unsupported.csproj', 'installed-unsupported-unsupported.csproj', 'installed-empty-empty.csproj'],
    'main-updates-loading': ['updates-progress'],
    'main-updates-revalidating': ['updates-progress'],
    'main-updates-empty': ['updates-empty'],
    'main-updates-empty-uptodate': ['updates-empty'],
    'main-updates-error': ['updates-error'],
    'main-updates-unavailable': ['updates-unavailable-banner'],
    // UX-P3.10 push D (design-advisor opening ruling of 2026-11-14, DO 15).
    'main-updates-unsupported': ['updates-unsupported'],
    'main-updates-all': ['updates-unsupported-unsupported.csproj', 'updates-empty-empty.csproj'],
    // UX-P3.7d: the sidebar's All Projects Updates tree reads its two leaves (design-advisor ruling of 2026-11-08, DO 6).
    'sidebar-all-projects-updates': ['sidebar-updates-unsupported-unsupported.csproj', 'sidebar-updates-empty-empty.csproj'],
    'main-browse-loading': ['browse-progress'],
    'main-browse-revalidating': ['browse-progress'],
    // UX-P5.9a (design-advisor ruling DO 6): a first search's rows under its bar, no marker of their own.
    'main-browse-provisional': ['browse-progress'],
    // UX-P5.9b (design-advisor ruling DO 7): a new text's bar over the last answered rows.
    'main-browse-loading-kept': ['browse-progress'],
    'main-browse-empty': ['browse-empty'],
    'main-browse-error': ['browse-error'],
    'main-browse-unavailable': ['browse-unavailable-banner'],
    // UX-P3.8: the sidebar's Browse cells and the Installed pane's first load (design-advisor ruling of 2026-11-13, DO 10).
    'sidebar-browse-loading': ['sidebar-browse-progress'],
    'sidebar-browse-revalidating': ['sidebar-browse-progress'],
    'sidebar-browse-provisional': ['sidebar-browse-progress'],
    'sidebar-browse-loading-kept': ['sidebar-browse-progress'],
    'sidebar-browse-empty': ['sidebar-browse-empty'],
    'sidebar-browse-error': ['sidebar-browse-error'],
    'sidebar-installed-loading': ['sidebar-installed-progress'],
    // UX-P3.10 push A (design-advisor opening ruling of 2026-11-14, DO 2).
    'sidebar-updates-unavailable': ['sidebar-updates-unavailable'],
    'sidebar-updates-empty': ['sidebar-updates-empty'],
    'sidebar-updates-nomatch': ['sidebar-updates-empty'],
    'sidebar-browse-unavailable': ['sidebar-browse-unavailable'],
    'sidebar-installed-revalidating': ['sidebar-installed-progress'],
    'sidebar-installed-provisional': ['sidebar-installed-progress', 'sidebar-installed-provisional'],
    'sidebar-all-projects-tools': ['sidebar-installed-empty-empty.csproj', 'sidebar-installed-unsupported-unsupported.csproj'],
    // UX-P3.10 push B (opening ruling DO 6-7, 10).
    'sidebar-updates-loading': ['sidebar-updates-progress'],
    'sidebar-updates-revalidating': ['sidebar-updates-progress'],
    'sidebar-updates-error': ['sidebar-updates-error'],
    'sidebar-updates-unsupported': ['sidebar-updates-unsupported'],
    // UX-P3.10 push C (opening ruling DO 11-13; follow-up 1, B; follow-up 3).
    'main-details-empty': ['details-empty'],
    'main-details-loading': ['details-progress'],
    'main-details-error': ['details-error'],
    'main-details-readonly': ['details-readonly'],
    'main-details-unsupported': ['details-readonly'],
    'main-readme-loading': ['readme-progress'],
    'main-readme-error': ['readme-error'],
    'main-quicksearch-loading': ['search-suggestions-loading'],
    'main-quicksearch-error': ['search-suggestions-error'],
};
/** DS-COLOR-1, the roles these cells paint; the rest join per screen with their P3 items (UX-P2.8b). */
const ROLE_ELEMENTS: ReadonlyArray<{ role: string; selector: string; pseudo?: string; property: 'color' | 'backgroundColor'; key: string }> = [
    { role: 'progress', selector: '.nuiget-progress-bar', property: 'backgroundColor', key: '--vscode-progressBar-background' },
    { role: 'severity glyph', selector: '.nuiget-banner--info .nuiget-banner-icon', property: 'color', key: '--vscode-problemsInfoIcon-foreground' },
    { role: 'severity glyph', selector: '.nuiget-banner--warning .nuiget-banner-icon', property: 'color', key: '--vscode-problemsWarningIcon-foreground' },
    { role: 'severity glyph', selector: '.nuiget-banner--error .nuiget-banner-icon', property: 'color', key: '--vscode-problemsErrorIcon-foreground' },
    { role: 'secondary text', selector: '.nuiget-empty-text, .nuiget-row-message', property: 'color', key: '--vscode-descriptionForeground' },
    { role: 'skeleton', selector: '.nuiget-skeleton-row--comfortable', pseudo: '::before', property: 'backgroundColor', key: '--vscode-list-hoverBackground' },
    { role: 'skeleton', selector: '.nuiget-skeleton-row--compact', pseudo: '::after', property: 'backgroundColor', key: '--vscode-list-hoverBackground' },
];
/** The states whose setup leaves focus on the clicked tab (run 41211547868's `tabs` lines, UX-P2.5); `main-details-readme` returns it to the current row (UX-P3.9 follow-up 3), and the theme pass reads the details tab's ring. */
const FOCUSED_TAB_STATES: readonly string[] = ['main-installed-error', 'main-installed-unresolved', 'main-installed-single', 'main-installed-all', 'main-installed-cpm', 'main-installed-hover', 'main-installed-toolbar-hover', 'main-installed-unsupported', 'main-updates', 'main-updates-unsupported', 'main-updates-vulnerable'];
/** The states that focus a control: today the search box (run 41207195990's DS-FOCUS-1 lines, UX-P2.4). */
// UX-P4.4 (GOLDEN ruling DO 2): `main-details-readonly`, whose focus sits on the Installed list's empty slot at a first load.
const FOCUSED_CONTROL_STATES: readonly string[] = ['main-browse-results', 'main-details-readonly', 'main-installed-filter', 'main-installed-vulnerable', 'main-installed-vulnerable-unavailable', 'main-installed-all-vulnerable-unavailable', 'main-installed-filter-nomatch', 'main-installed-unfocused', 'main-quicksearch-open', 'main-quicksearch-versions', 'main-sources-add'];
/** The states that show a disabled text button (the run's DS-STATE-7 lines, UX-P2.3). */
const DISABLED_BUTTON_STATES: readonly string[] = ['main-installed-single', 'main-installed-all', 'main-installed-unsupported', 'main-installed-cpm', 'main-installed-details', 'main-installed-filter', 'main-installed-vulnerable', 'main-installed-vulnerable-unavailable', 'main-installed-all-vulnerable-unavailable', 'main-installed-filter-nomatch', 'main-installed-hover', 'main-installed-focus', 'main-transitive-expanded', 'main-transitive-details', 'main-details-readme', 'main-updates-unsupported'];

/**
 * The states that show a disabled icon button (UX-P3.10 push E, design-advisor ruling of 2026-11-14, point 1): DS-COLOR-6
 * `icon-buttons` reads these only. An item that adds a state showing one adds it here with its pasted `disabled n` line.
 */
const DISABLED_ICON_BUTTON_STATES: readonly string[] = ['sidebar-updates-nomatch'];

/**
 * DS-ICON-3 `fallback` (UX-P7.4d, design-advisor opening ruling DO 8 and DO 9, follow-up 1 on run 47682745064): the package
 * codicon on the neutral tile in a slot without the package's own icon. The listed states show a tile in every slot by their
 * reach, not by feed data (enrichment held; sources unreachable), so the clause is never vacuous; a listed cell with a slot
 * that is not a tile fails. Every other comfortable-row cell is read whenever a tile appears (the rows without an icon follow
 * live feed answers) and passes on the exclusivity reading (each slot one img or one tile); Gateway's cells show none by
 * their data.
 */
const FALLBACK_TILE_STATES: readonly string[] = ['main-browse-provisional', 'main-browse-unavailable'];
export const FALLBACK_TILE_STATUS: RuleStatus = 'hard';

export const RULES: readonly RuleDefinition[] = [
    rule('PF-6', { helper: 2, scopes: { 'main-installed': 'hard' }, tolerance: TOLERANCES.coincide, states: ['main-installed-single'] }),
    rule('DS-GRID-1', { helper: 1, scopes: { 'main-installed': 'hard', ...asGrid1 }, tolerance: TOLERANCES.gapMembership }),
    // UX-P5.fix-40 (design-advisor opening ruling of 2026-11-30, DO 2): clause `dialog-body`, a banner of the sources dialog's body on
    // content boxes, its own block padding 0 and the body's gap 8 above and below it; never in asGrid1 (DS-GRID-1 and DS-GRID-2b spread it).
    rule('DS-GRID-2a', { helper: 1, scopes: { 'main-installed': 'hard', ...asGrid1, 'dialog-body': DIALOG_BODY_STATUS }, tolerance: TOLERANCES.gapMembership, scopeStates: { 'dialog-body': DIALOG_BODY_STATES } }),
    // UX-P3.2 (design-advisor ruling): a flat Browse list or the popup has no group header, so DS-GRID-2b is registered apart
    // from asGrid1 with no browse scope (an excepted scope with no state is a silent one), never a `not measurable` pass.
    rule('DS-GRID-2b', { helper: 1, scopes: { 'main-installed': 'hard', ...grid2b }, tolerance: TOLERANCES.proximity, exceptStates: [...NO_LIST_STATES, 'main-browse-details', 'main-consolidate-details', ...SIDEBAR_BROWSE_STATES, ...FLAT_LIST_STATES] }),
    // UX-P3.10 push A (DO 4): `skeleton`, a compact skeleton bar starts at the level-1 row name; push D (fix ruling of 2026-11-14,
    // DEFECTS 1): `details-skeleton`, the details and README skeleton's first painted mark starts at the pane's content inset.
    // UX-P5.fix-9 (design-advisor opening ruling of 2026-11-27, DO 1): clause `form-message`, the add form's message at the field's edge.
    rule('DS-INSET-1', { helper: 2, scopes: { 'main-installed': 'hard', details: 'hard', sidebar: 'hard', skeleton: 'hard', 'details-skeleton': 'hard', 'form-message': 'hard' }, tolerance: TOLERANCES.coincide, scopeStates: { skeleton: ['sidebar-installed-loading', 'sidebar-updates-loading'], 'details-skeleton': ['main-details-loading', 'main-readme-loading'], 'form-message': SOURCE_FORM_STATES } }),
    // UX-P3.5: a dialog's footer by its own padding's symmetry, never by its right-aligned content (design-advisor ruling).
    rule('DS-INSET-2', { helper: 2, scopes: { toolbars: 'hard', headers: 'hard', 'main-header': 'hard', dialogs: 'hard', sidebar: 'hard' }, tolerance: TOLERANCES.coincide, scopeStates: { dialogs: DIALOG_STATES } }),
    // UX-P0.11: P9.fix-3's centring and P9.fix-5's shared column, in the states their tests cover.
    rule('PF-3b', { helper: 4, scopes: { 'main-installed': 'hard', 'main-updates': 'hard' }, tolerance: TOLERANCES.centring, states: ['main-installed-single', 'main-updates'] }),
    // UX-P3.fix-5 (design-advisor opening ruling of 2026-11-13): a compact row's badge centred in its band, both looks, every lane;
    // hard for the sidebar since that row's closing (DO 8).
    rule('DS-ROW-7', { helper: 4, scopes: { sidebar: 'hard' }, tolerance: TOLERANCES.centring, exceptStates: [...NO_BADGE_STATES, ...SIDEBAR_NO_ROW_STATES] }),
    rule('PF-5', { helper: 3, scopes: { details: 'hard' }, tolerance: TOLERANCES.height, states: ['main-installed-details'] }),
    // The tracker's state group for DS-HEIGHT-1 and -2 is the sidebar (P3.7a's files: the sidebar and the compact Row).
    rule('DS-HEIGHT-1', { helper: 3, scopes: { sidebar: 'hard' }, tolerance: TOLERANCES.height, exceptStates: SIDEBAR_BROWSE_STATES }),
    // UX-P3.2 (design-advisor ruling): the popup's rows are the compact row, as the quick pick's (22, `quickInputRow`); read at P3.7a.
    rule('DS-HEIGHT-2', { helper: 3, scopes: { sidebar: 'hard', popup: 'hard' }, tolerance: TOLERANCES.height, scopeStates: { popup: POPUP_STATES }, scopeExceptStates: { sidebar: SIDEBAR_NO_ROW_STATES } }),
    rule('DS-HEIGHT-3', { helper: 3, scopes: inGroups('hard', ...MAIN), tolerance: TOLERANCES.height, exceptStates: [...NO_ROW_STATES, ...SIDEBAR_NO_ROW_STATES] }),
    // The strip is hidden while browsing (MS-8's exemption).
    rule('DS-HEIGHT-4', { helper: 3, scopes: { 'main-installed': 'hard', 'main-updates': 'hard', details: 'hard' }, tolerance: TOLERANCES.height }),
    rule('DS-HEIGHT-5', { helper: 3, scopes: { details: 'hard' }, tolerance: TOLERANCES.height, exceptStates: ['main-transitive-details', ...DETAILS_NO_HEADER_STATES] }),
    rule('DS-HEIGHT-6', { helper: 3, scopes: { 'main-installed': 'hard', 'main-updates': 'hard', details: 'hard', dialogs: 'hard', sources: 'hard' }, tolerance: TOLERANCES.height, exceptStates: NO_TEXT_BUTTON_STATES }),
    rule('DS-HEIGHT-7', { helper: 3, scopes: { ...inGroups('hard', ...MAIN, 'sidebar'), sources: 'hard' }, tolerance: TOLERANCES.height, scopeStates: { sources: ['main-sources-add', 'main-sources-add-invalid'] } }),
    rule('DS-HEIGHT-8', { helper: 3, scopes: { ...inGroups('hard', ...MAIN, 'sidebar'), sources: 'hard' }, tolerance: TOLERANCES.height }),
    rule('DS-HEIGHT-9', { helper: 3, scopes: { ...inGroups('hard', ...MAIN), dialogs: 'hard', sources: 'hard' }, tolerance: TOLERANCES.height, scopeStates: { dialogs: ['main-browse-multi-install-dialog', 'main-installed-uninstall-dialog', 'sidebar-uninstall-dialog'], sources: ['main-sources', 'main-sources-revalidating', 'main-sources-error', 'main-sources-add-invalid'] } }),
    // The popup covers the strip and the list: no badge is shown.
    rule('DS-HEIGHT-10', { helper: 3, scopes: inGroups('hard', ...MAIN, 'sidebar'), tolerance: TOLERANCES.height, exceptStates: [...POPUP_STATES, ...NO_LIST_STATES, ...NO_BADGE_STATES, ...SIDEBAR_NO_ROW_STATES], stateWidths: CONSOLIDATE_BADGE_WIDTHS }),
    rule('DS-HEIGHT-11', { helper: 3, scopes: { 'main-installed': 'hard', ...inGroups('hard', 'main-updates', 'browse', 'details', 'sidebar') }, tolerance: TOLERANCES.height, statePattern: /loading|revalidating|provisional/, exceptStates: POPUP_CELL_STATES }),
    // UX-P0.12: P9.fix-2, -3 (authors) and -4 at their own measures, in the states their tests cover; MS-8 for every state.
    rule('PF-2', { helper: 6, scopes: { 'main-installed': 'hard' }, tolerance: TOLERANCES.coincide, states: ['main-transitive-expanded'] }),
    rule('PF-3a', { helper: 5, scopes: { 'main-installed': 'hard' }, tolerance: TOLERANCES.containment, states: ['main-installed-single'], widths: [1200] }),
    // The `ui` lane's 800/932/1200 and the matrix lane's 800/1200/1600, the widths P0.12 asserted it at; narrower widths are
    // V50's and DS-OVERFLOW-1/3/5's (UX-P0.14 rulings, design trigger 1).
    rule('PF-4', { helper: 6, scopes: { 'main-installed': 'hard', 'main-updates': 'hard' }, tolerance: TOLERANCES.coincide, states: ['main-installed-single', 'main-updates'], widths: [800, 932, 1200, 1600] }),
    rule('MS-8', { helper: 6, scopes: { chrome: 'hard', 'first-row': 'hard' }, tolerance: TOLERANCES.chrome }),
    // The document never scrolls (V72, design-advisor ruling of 2026-10-24).
    rule('DS-OVERFLOW-6', { helper: 6, scopes: { 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', details: 'hard', dialogs: 'hard', sources: 'hard', sidebar: 'hard' }, tolerance: TOLERANCES.containment }),
    rule('DS-INSET-3', { helper: 6, scopes: { rows: 'hard', toolbars: 'hard', headers: 'hard', 'main-header': 'hard', sidebar: 'hard' }, tolerance: TOLERANCES.coincide, scopeStates: { rows: ['main-installed-hover', 'main-installed-focus', 'main-installed-details', 'main-browse-hover', 'main-browse-details', 'main-browse-hover-install'] }, scopeExceptStates: { sidebar: SIDEBAR_NO_TRAILER_STATES } }),
    // DS-OVERFLOW-2 over the section headers, the tracker's `headers` and P2.6's files (SectionHeader, Badge).
    // UX-P3.11 (design-advisor opening ruling DO 7): `placeholder`, the side bar search box's placeholder fits its text room at
    // 300 in both looks (Chromium draws no ellipsis on `::placeholder`); printed, not asserted, at 250 and 170; hard since UX-P3.11 push B.
    rule('DS-OVERFLOW-2', { helper: 6, scopes: { ...inGroups('hard', 'main-installed', 'details', 'sidebar'), placeholder: 'hard' }, tolerance: TOLERANCES.containment, exceptStates: [...NO_LIST_STATES, ...SIDEBAR_BROWSE_STATES, ...FLAT_LIST_STATES], scopeStates: { placeholder: ['sidebar-sections', ...MAIN_PLACEHOLDER_STATES] } }),
    // A dialog list item wraps at spaces and after its id's dots (UX-P4.fix-14, design-advisor opening ruling of 2026-11-19, DO 2a).
    rule('DS-OVERFLOW-7', { helper: 6, scopes: { 'dialog-list': 'hard' }, tolerance: TOLERANCES.containment, scopeStates: { 'dialog-list': DIALOG_LIST_STATES } }),
    rule('DS-OVERFLOW-8', { helper: 6, scopes: { 'version-options': 'hard' }, tolerance: TOLERANCES.containment, scopeStates: { 'version-options': VERSION_SELECT_STATES } }),
    rule('DS-ROW-5', { helper: 5, scopes: { ...inGroups('hard', ...MAIN), sidebar: 'hard' }, tolerance: TOLERANCES.containment, exceptStates: [...NO_ROW_STATES, ...SIDEBAR_NO_ROW_STATES] }),
    // UX-P0.13 (design-advisor ruling of 2026-10-24, design trigger 6): every Appendix B rule of a P0 helper, pending on its
    // item per state group, and the five Appendix B calls hard at P0 ("pass on the probe"), pending on P0.18.
    // UX-P3.3b: the header's computed padding, or the empty state's top inset where the pane shows no package.
    // UX-P5.fix-3 (design-advisor opening ruling of 2026-11-22, DO 2-3): clause `panel-top`, the details tab panel's first block at
    // the details content inset below the strip's line, hard since the item's CSS (reading run 45028134618: loaded 20, error 4,
    // loading 2); the transitive details have no tabs.
    // UX-P5.fix-7 (design-advisor opening ruling of 2026-11-26, DO 5): clause `facts-banner`, a banner inside the details facts at the
    // details content inset with no inline padding of its own; hard since the item's CSS (push 2).
    // UX-P5.3c (design-advisor opening ruling DO 10): clause `lead`, the Consolidate pane's Projects section, hard since the item's closing.
    rule('DS-INSET-4', { helper: 2, scopes: { ...inGroups('hard', 'details', 'main-installed', 'main-updates', 'browse'), 'panel-top': 'hard', 'facts-banner': 'hard', lead: 'hard' }, tolerance: TOLERANCES.coincide, scopeStates: { 'panel-top': PANEL_TOP_STATES, 'facts-banner': FACTS_BANNER_STATES, lead: LEAD_STATES } }),
    rule('DS-ROW-1', { helper: 2, scopes: inGroups('hard', ...MAIN), tolerance: TOLERANCES.coincide, widths: [800, 932, 1200, 1600], exceptStates: [...NO_ROW_STATES, ...SIDEBAR_NO_ROW_STATES] }),
    rule('DS-ROW-2', { helper: 2, scopes: { 'main-installed': 'hard', details: 'hard', browse: 'hard' }, tolerance: TOLERANCES.coincide, exceptStates: NO_ROW_STATES }),
    rule('DS-ROW-3', { helper: 6, scopes: { 'main-installed': 'hard', details: 'hard', 'main-updates': 'hard', browse: 'hard', sidebar: 'hard' }, tolerance: TOLERANCES.containment, scopeStates: { 'main-installed': ['main-installed-hover', 'main-installed-focus', 'main-installed-unfocused'], details: ['main-installed-details', 'main-details-readme', 'main-transitive-details', 'main-browse-details'], 'main-updates': ['main-updates-hover'], browse: ['main-browse-hover'], sidebar: ['sidebar-hover'] } }),
    // UX-P2.3 and UX-P2.4 (design trigger 6): DS-RADIUS-1 reads the buttons and the inputs.
    rule('DS-RADIUS-1', { helper: 3, scopes: { 'main-installed': 'hard', 'main-updates': 'hard', details: 'hard', dialogs: 'hard', browse: 'hard', sidebar: 'hard', sources: 'hard' }, tolerance: TOLERANCES.containment }),
    // UX-P3.10 push A (DO 4): `icon-buttons` read in the side bar too, and `labels`, the disabled-label clause (design trigger 6).
    // UX-P5.fix-9 (design-advisor opening ruling of 2026-11-27, DO 1): clause `check-labels`, a disabled dialog check box's label.
    rule('DS-COLOR-6', { helper: 3, scopes: { 'text-buttons': 'hard', 'icon-buttons': 'hard', labels: 'hard', 'check-labels': 'hard' }, tolerance: TOLERANCES.containment, scopeStates: { 'text-buttons': DISABLED_BUTTON_STATES, 'icon-buttons': DISABLED_ICON_BUTTON_STATES, labels: ['main-browse-multi-install-dialog'], 'check-labels': SOURCE_FORM_STATES } }),
    // UX-P2.5 (design trigger 6). No named state disables an icon button until P3.10's sidebar Updates empty cell.
    rule('DS-ICON-2', { helper: 3, scopes: inGroups('hard', ...MAIN, 'sidebar'), tolerance: TOLERANCES.containment }),
    rule('DS-COLOR-4', { helper: 6, scopes: { tabs: 'hard' }, tolerance: TOLERANCES.containment }),
    // UX-P2.6b (design trigger 6).
    rule('DS-TYPE-5', { helper: 3, scopes: { headers: 'hard', sidebar: 'hard' }, tolerance: TOLERANCES.fontExact, exceptStates: SIDEBAR_BROWSE_NO_LIST_STATES }),
    rule('DS-COPY-5', { helper: 6, scopes: { ...inGroups('hard', ...MAIN), sidebar: 'hard' }, tolerance: TOLERANCES.containment, exceptStates: SIDEBAR_BROWSE_STATES }),
    // UX-P3.3a (design trigger 6): a details label carries no colon and is one noun.
    // UX-P4.fix-5 (design-advisor opening ruling of 2026-11-18, DO 1d, DO 5): `dialog-list`, no list item of an open dialog writes
    // a package and its versions as a label and a value (`Id: old → new`); hard since the item's closing (run 44278515805).
    rule('DS-COPY-2', { helper: 6, scopes: { details: 'hard', 'dialog-list': 'hard' }, tolerance: TOLERANCES.containment, exceptStates: DETAILS_NO_HEADER_STATES, scopeStates: { 'dialog-list': DIALOG_LIST_STATES } }),
    // UX-P2.7 (design trigger 6).
    rule('DS-TYPE-7', { helper: 3, scopes: { 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', details: 'hard', dialogs: 'hard' }, tolerance: TOLERANCES.fontExact }),
    rule('DS-TYPE-9', { helper: 3, scopes: { 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', details: 'hard', dialogs: 'hard', sidebar: 'hard' }, tolerance: TOLERANCES.containment, exceptStates: SIDEBAR_BROWSE_STATES }),
    rule('DS-DIVIDER-4', { helper: 6, scopes: inGroups('hard', ...MAIN), tolerance: TOLERANCES.containment }),
    rule('DS-TYPE-8', { helper: 3, scopes: inGroups('hard', ...MAIN, 'sidebar'), exceptStates: [...POPUP_STATES, ...NO_LIST_STATES, ...NO_BADGE_STATES, ...SIDEBAR_NO_ROW_STATES], tolerance: TOLERANCES.fontExact, stateWidths: CONSOLIDATE_BADGE_WIDTHS }),
    // The tab's high-contrast lines (UX-P3.9) are asserted by the theme pass (`expectTabLines`, both HC themes).
    rule('DS-HC-1', { helper: 6, scopes: inGroups('hard', ...MAIN, 'sidebar'), exceptStates: [...POPUP_STATES, ...NO_LIST_STATES, ...NO_BADGE_STATES, ...SIDEBAR_NO_ROW_STATES], tolerance: TOLERANCES.containment, stateWidths: CONSOLIDATE_BADGE_WIDTHS }),
    rule('DS-COLOR-7', { helper: 3, scopes: { 'text-buttons': 'hard' }, tolerance: TOLERANCES.containment, states: ['main-installed-toolbar-hover'] }),
    rule('DS-COLOR-3', { helper: 3, scopes: { 'icon-buttons': 'hard' }, tolerance: TOLERANCES.containment, states: ['main-installed-refresh-hover'] }),
    // UX-P2.2b (design trigger 6): the row parts of the four rules no helper asserted.
    rule('DS-COLOR-2', { helper: 6, scopes: { rows: 'hard' }, tolerance: TOLERANCES.containment, states: ['main-installed-details', 'main-details-readme', 'main-installed-unfocused', 'main-installed-hover-current'] }),
    rule('DS-DIVIDER-1', { helper: 6, scopes: { rows: 'hard', headers: 'hard', sidebar: 'hard' }, tolerance: TOLERANCES.containment, exceptStates: [...NO_ROW_STATES, ...SIDEBAR_BROWSE_NO_LIST_STATES] }),
    // UX-P3.2: the popup layer at the layer radius and its rows at the popup row radius, read in the popup states only.
    rule('DS-RADIUS-2', { helper: 6, scopes: { rows: 'hard', popup: 'hard', layers: 'hard' }, tolerance: TOLERANCES.containment, exceptStates: NO_ROW_STATES.filter(state => !POPUP_STATES.includes(state)), scopeStates: { popup: POPUP_STATES, layers: DIALOG_STATES }, scopeExceptStates: { rows: POPUP_STATES } }),
    // UX-P3.5 (design-advisor ruling of 2026-11-07): only layers are elevated, and the modal backdrop is black at 50 %.
    rule('DS-DIVIDER-2', { helper: 6, scopes: { layers: 'hard' }, tolerance: TOLERANCES.containment, states: DIALOG_STATES }),
    // UX-P3.9 (design-advisor opening ruling of 2026-11-13, DO 1a): the sash is a 1 px line with a transparent 4 px band; read at rest; hard since UX-P3.9.
    rule('DS-DIVIDER-6', { helper: 6, scopes: { sash: 'hard' }, tolerance: TOLERANCES.containment, exceptStates: NO_ROW_STATES }),
    rule('DS-DIVIDER-5', { helper: 6, scopes: { dialogs: 'hard' }, tolerance: TOLERANCES.containment, states: DIALOG_STATES }),
    // UX-P3.2: the quick-pick separator above every group but the first and the group's label in normal case (V62).
    rule('DS-DIVIDER-3', { helper: 6, scopes: { browse: 'hard' }, tolerance: TOLERANCES.containment, states: ['main-quicksearch-grouped'] }),
    rule('DS-COLOR-5', { helper: 6, scopes: { rows: 'hard', tabs: 'hard', sash: 'hard' }, tolerance: TOLERANCES.containment, exceptStates: NO_ROW_STATES }),
    rule('DS-ROW-6', { helper: 3, scopes: { ...inGroups('hard', ...MAIN), sidebar: 'hard' }, tolerance: TOLERANCES.containment, exceptStates: [...NO_ROW_STATES, ...SIDEBAR_NO_ROW_STATES] }),
    // UX-P7.4d (design-advisor opening ruling DO 8): the row fallback's tile and glyph, scope `fallback`.
    rule('DS-ICON-3', { helper: 3, scopes: { ...inGroups('hard', ...MAIN), fallback: FALLBACK_TILE_STATUS }, tolerance: TOLERANCES.containment, exceptStates: [...NO_ROW_STATES, ...SIDEBAR_NO_ROW_STATES] }),
    rule('DS-DENSITY-1', { helper: 3, scopes: { ...inGroups('hard', ...MAIN), sidebar: 'hard' }, tolerance: TOLERANCES.height, exceptStates: [...NO_ROW_STATES, ...SIDEBAR_NO_ROW_STATES] }),
    // UX-P3.7b (design trigger 6, design-advisor ruling): the sidebar's view-title actions, read by the capture suite in the top document.
    rule('DS-OVERFLOW-4', { helper: 6, scopes: { sidebar: 'hard' }, tolerance: TOLERANCES.containment }),
    rule('DS-OVERFLOW-1', { helper: 6, scopes: { ...inGroups('hard', 'main-installed', 'main-updates', 'browse', 'details'), sidebar: 'hard' }, tolerance: TOLERANCES.containment }),
    // UX-P5.fix-23 (design-advisor opening ruling DO 3): the side bar placeholder at 170 and 200, hard since its closing (run 46217087367).
    rule('DS-OVERFLOW-3', { helper: 6, scopes: { toolbars: 'hard', tabs: 'hard', 'main-header': 'hard', details: 'hard', placeholder: 'hard', headers: GROUP_HEADERS_STATUS }, tolerance: TOLERANCES.containment, scopeExceptStates: { details: DETAILS_NO_HEADER_STATES }, scopeStates: { placeholder: ['sidebar-sections', 'sidebar-narrow-200px'] } }),
    // UX-P3.fix-15: `split`, the main split below and above the sum of both pane minimums (SPLIT_STATUS).
    rule('DS-OVERFLOW-5', { helper: 6, scopes: { details: 'hard', split: 'hard' }, tolerance: TOLERANCES.containment }),
    // UX-P5.fix-19 (design-advisor opening ruling DO 1, architecture-advisor follow-up 1): the lists of one details section share a value column.
    rule('DS-ALIGN-1', { helper: 2, scopes: { details: 'hard', section: 'hard', pane: PANE_COLUMN_STATUS }, tolerance: TOLERANCES.containment, exceptStates: DETAILS_NO_FACTS_STATES, scopeStates: { section: LEAD_STATES, pane: LEAD_STATES } }),
    // UX-P3.12: the facts rows' pitch (ALIGN_2_STATUS).
    // UX-P5.fix-14 (design-advisor opening ruling DO 2, 6): a source row's leading check box on its name's first line, hard since push 2.
    // UX-P5.fix-29: the facts clause's exception is its own scope's, so the banner clause reads the details cells that show no facts.
    rule('DS-ALIGN-2', { helper: 2, scopes: { details: ALIGN_2_STATUS, 'lead-mark': 'hard', 'banner-mark': BANNER_MARK_STATUS, 'banner-list': BANNER_LIST_STATUS }, tolerance: TOLERANCES.containment, scopeExceptStates: { details: DETAILS_NO_FACTS_STATES, 'banner-list': BANNER_MARK_STATES }, scopeStates: { 'lead-mark': SOURCE_ROW_STATES, 'banner-mark': BANNER_MARK_STATES } }),
    // UX-P0.18 (negative control (b), design-advisor ruling of 2026-10-24): hard where run 40111706433 and the UX-P0.15 rerun
    // pair read green in every capture of the group; the red groups to the items that make them hold.
    rule('DS-TYPE-1', { helper: 3, scopes: { ...inGroups('hard', ...MAIN, 'dialogs', 'sidebar'), sources: 'hard' }, tolerance: TOLERANCES.containment }),
    // UX-P3.10 push A (DO 4): `message-leaf`, a compact message leaf that wraps sets body text, not the row's line box.
    // UX-P4.fix-3 (design-advisor opening ruling of 2026-11-17, DO 1): `dialog-text`, a dialog's title and text containers at 1.4;
    // hard since its declaration (DO 5; the reading run 44111085167 printed every part `normal`).
    rule('DS-TYPE-4', { helper: 3, scopes: { ...inGroups('hard', ...MAIN, 'dialogs'), sidebar: 'hard', sources: 'hard', 'message-leaf': 'hard', 'dialog-text': 'hard', 'message-leaf-main': MAIN_LEAF_STATUS }, tolerance: TOLERANCES.gapMembership, scopeStates: { 'message-leaf': ['sidebar-all-projects-updates', 'sidebar-all-projects-tools'], 'dialog-text': DIALOG_TEXT_STATES, 'message-leaf-main': MAIN_LEAF_STATES } }),
    rule('DS-TYPE-6', {
        helper: 3, scopes: inGroups('hard', 'main-installed', 'main-updates', 'details', 'sidebar', 'browse'), tolerance: TOLERANCES.fontExact, exceptStates: [...NO_ROW_STATES, ...SIDEBAR_NO_ROW_STATES],
    }),
    rule('DS-ROW-4', { helper: 6, scopes: inGroups('hard', ...MAIN, 'sidebar'), tolerance: TOLERANCES.containment, exceptStates: [...NO_ROW_STATES, ...SIDEBAR_NO_ROW_STATES] }),
    // An empty state or a banner is rendered in these states only.
    rule('DS-COPY-3', {
        // UX-P5.fix-9 (design-advisor opening ruling of 2026-11-27, DO 1): clause `check-labels`, a dialog check box's label and description.
        helper: 5, scopes: { 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', sidebar: 'hard', sources: 'hard', details: 'hard', 'check-labels': 'hard' },
        scopeStates: { 'check-labels': SOURCE_FORM_STATES },
        // UX-P3.10 (follow-up 1, F3): the side bar's All Projects trees read their message leaves, in their pinned cells only: the unpinned
        // sidebar-all-projects shows 0 to 2 leaves by window height and has no subject (UX-P3.fix-21).
        tolerance: TOLERANCES.containment, statePattern: /empty|error|unavailable|unsupported|offline|^main-details-deprecated$|^main-sources-add-invalid$|nomatch|-all$|^sidebar-all-projects-(updates|tools)$/, exceptStates: POPUP_CELL_STATES,
    }),
    // Helper 8 (UX-P0.13): the states with an artboard spec (`docs/design/artboards/<state>.spec.json`), at the spec's width;
    // pending on the screen item that builds the state (P2.8a: `main-installed-single`, UX-P0.27a's artboard A).
    rule('SPEC', { helper: 8, scopes: { header: 'hard', list: 'hard', details: 'hard', readme: 'hard' }, tolerance: TOLERANCES.coincide, states: ['main-installed-single', 'main-transitive-expanded', 'main-transitive-details', 'main-updates', 'main-details-readme'], stateWidths: { 'main-installed-single': [932], 'main-transitive-expanded': [1200], 'main-transitive-details': [1200], 'main-updates': [1200], 'main-details-readme': [932] }, lanes: ['ui'] }),
    // UX-P0.14 (design-advisor rulings of 2026-10-24): the rules of the research's 27 not measurable on the probe whose
    // condition a ready state renders, pending on their Appendix B items. DS-FOCUS-1's `controls` is hard where a state focuses
    // a control (the search box); a select and the sidebar box are proved by the stylesheet lint and two UI tests (UX-P2.4).
    // UX-P5.fix-2 (design-advisor opening ruling of 2026-11-22): a main-panel dialog's focused control rings on any focus, however
    // the dialog was opened (DS-FOCUS-3 `dialog-focus`); it supersedes UX-P3.5 follow-up 2's pointer-open clause for the main
    // panel (run 42402701440 read outline none on a click-opened Cancel). A side-bar dialog keeps the side bar's branch.
    // UX-P5.fix-14 (design-advisor opening ruling DO 2, 6): a focused invalid text field rings in the error colour, hard since push 2.
    rule('DS-FOCUS-1', { helper: 6, scopes: { controls: 'hard', tabs: 'hard', 'invalid-field': 'hard' }, tolerance: TOLERANCES.containment, scopeStates: { controls: FOCUSED_CONTROL_STATES, tabs: FOCUSED_TAB_STATES, 'invalid-field': SOURCE_FORM_STATES } }),
    rule('DS-FOCUS-2', { helper: 6, scopes: { rows: 'hard' }, tolerance: TOLERANCES.containment, states: ['main-installed-focus', 'main-installed-details', 'main-transitive-details', 'main-browse-details', 'main-consolidate-details', 'main-transitive-expanded', 'main-details-readme'] }),
    // The main-panel branch of the premise P-3: the states whose setup clicked a row or a tab.
    // UX-P5.fix-2 (DO 2-3): clause `dialog-focus`, the focused control of a main-panel dialog, hard since the item's CSS (reading run
    // 45039657035: uninstall-dialog ringed, the other five none).
    // UX-P5.fix-10: clause `controls` and the side bar branch are read by the capture suite's probe `DS-FOCUS-3 after a click`
    // (`FOCUS_CLICK_STATUS` in a11y.ts), not here: no reach ends on a clicked control that keeps the focus.
    rule('DS-FOCUS-3', { helper: 6, scopes: { rows: 'hard', tabs: 'hard', 'dialog-focus': 'hard' }, tolerance: TOLERANCES.containment, scopeStates: { rows: ['main-installed-details'], tabs: ['main-updates'], 'dialog-focus': MAIN_DIALOG_FOCUS_STATES }, states: ['main-installed-details', 'main-updates', ...MAIN_DIALOG_FOCUS_STATES] }),
    rule('DS-FOCUS-4', { helper: 6, scopes: { rows: 'hard' }, tolerance: TOLERANCES.containment, states: ['main-installed-details', 'main-installed-focus'], themes: ['dark-high-contrast', 'light-high-contrast'] }),
    rule('DS-STATE-7', { helper: 5, scopes: inGroups('hard', 'main-installed', 'main-updates', 'browse', 'details'), tolerance: TOLERANCES.containment }),
    // UX-P2.8b: the Installed cells' markers, bar, welcome layout, inline messages and colour roles; UX-P3.1b the Updates cells; the other screens with their items.
    // UX-P5.3b: the Consolidate cell's marker, hard since the item's closing (GOLDEN CLASS ruling, DO 3).
    rule('DS-STATE-1', { helper: 6, scopes: { 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', sources: 'hard', sidebar: 'hard', details: 'hard' }, tolerance: TOLERANCES.containment, states: Object.keys(STATE_MARKERS) }),
    rule('DS-STATE-2', { helper: 3, scopes: { 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', details: 'hard', sidebar: 'hard', sources: 'hard' }, tolerance: TOLERANCES.containment, statePattern: /loading|revalidating|provisional/, exceptStates: POPUP_CELL_STATES }),
    rule('DS-STATE-3', { helper: 2, scopes: { 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', details: 'hard', sidebar: 'hard', sources: 'hard' }, tolerance: TOLERANCES.height, statePattern: /empty|nomatch/ }),
    // UX-P4.fix-13 (design-advisor opening ruling of 2026-11-18): a busy row's spinner in its action slot, one held cell.
    rule('DS-STATE-6', { helper: 3, scopes: { 'main-installed': 'hard', sidebar: 'hard' }, tolerance: TOLERANCES.coincide, states: ['main-installed-busy', 'sidebar-installed-busy'] }),
    // UX-P5.2b (design-advisor opening ruling of 2026-11-27, DO 9): the deprecated cell's notice, and the clause `advisories` on the
    // loaded details cell (an advisory line's glyph and colour follow the row badge's severity mapping), hard since the item's code.
    rule('DS-STATE-4', { helper: 5, scopes: { 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', details: 'hard', sidebar: 'hard', sources: 'hard', advisories: 'hard' }, tolerance: TOLERANCES.containment, statePattern: /error|unsupported|offline|^main-details-deprecated$|^main-installed-details$/, exceptStates: POPUP_CELL_STATES, scopeStates: { details: ['main-details-error', 'main-readme-error', 'main-details-offline', 'main-details-deprecated'], advisories: ADVISORY_STATES } }),
    rule('DS-COLOR-1', { helper: 3, scopes: { 'main-installed': 'hard', 'main-updates': 'hard', browse: 'hard', details: 'hard', sidebar: 'hard', sources: 'hard' }, tolerance: TOLERANCES.containment, statePattern: /loading|revalidating|provisional|empty|error|unsupported|nomatch|-all$/, exceptStates: POPUP_CELL_STATES }),
    // UX-P0.22 (V15): the token scrollbars, 10 px from P0.22; Modern UI's 8 px is P1.1's look token, the radius P3.9's; hard since UX-P3.9.
    rule('DS-SCROLL-1', { helper: 3, scopes: inGroups('hard', ...ALL), tolerance: TOLERANCES.containment }),
    // UX-P3.9 (DO 1d): a scroll shadow under the header over a scrolled list, in the states that scroll one.
    rule('DS-SCROLL-2', { helper: 3, scopes: { 'main-installed': 'hard', details: 'hard', sidebar: 'hard' }, tolerance: TOLERANCES.containment, states: ['main-transitive-expanded', 'main-transitive-details', 'sidebar-all-projects-updates'] }),
    // UX-P1.1 (design-advisor ruling of 2026-10-30): the font ramp and the two weights, read off the visible text outside the
    // README; the details pane's headings set their weight since UX-P3.3a; the look's tokens hard since UX-P1.3 writes the attributes.
    rule('DS-TYPE-2', { helper: 3, scopes: inGroups('hard', ...ALL), tolerance: TOLERANCES.fontExact }),
    rule('DS-TYPE-3', { helper: 3, scopes: inGroups('hard', 'main-installed', 'main-updates', 'browse', 'details', 'dialogs', 'sources', 'sidebar'), tolerance: TOLERANCES.containment }),
    // UX-P1.4b: the Verified mark in the states whose readiness holds it; a row list of another state may still be provisional.
    rule('DS-ICON-4', { helper: 3, scopes: { details: 'hard' }, tolerance: TOLERANCES.containment, states: ['main-installed-details', 'main-transitive-details', 'main-consolidate-details'] }),
    rule('DS-LOOK-1', { helper: 3, scopes: inGroups('hard', ...ALL), tolerance: TOLERANCES.containment }),
    // UX-P3.fix-4 (H27; design-advisor opening ruling of 2026-11-13, DO 10): the side bar's text keeps its subpixel rendering,
    // read per DOM text line from the crop (`fringe.ts`) after the shot; the `ui` lane's host is the one whose LCD it reads.
    // Hard for the sidebar group in both looks since UX-P3.fix-4's closing (follow-up 1, DO 5).
    // UX-P3.9 follow-ups 4-5: the text of a dialog, judged as the sidebar's (H27). Hard for the dialogs scope since UX-P3.fix-6's
    // first push (opening ruling, DO 1-2); the dialog over the side bar since its proving push (26 lines, 0 greyscale on two runs).
    // UX-P4.2b: the sidebar's Delete confirmation joined the dialogs scope; hard since its closing commit (5 lines, 0 greyscale).
    rule('DS-TYPE-10', { helper: 3, scopes: { sidebar: 'hard', dialogs: 'hard' }, tolerance: TOLERANCES.containment, lanes: ['ui'], pixels: true, scopeStates: { dialogs: DIALOG_FRINGE_STATES } }),
];

/** The state group of a named state, by its name. */
export function stateGroup(state: string): StateGroup {
    if (state.endsWith('-dialog')) {
        return 'dialogs';
    }
    if (state.startsWith('sidebar-')) {
        return 'sidebar';
    }
    if (state.startsWith('main-sources')) {
        return 'sources';
    }
    // The current row's details are shown: the pane's rules are the details group's (UX-P2.8a).
    // UX-P3.10 push C: the details and README cells are the details group's too.
    if (state.endsWith('-details') || state === 'main-details-readme' || state === 'main-installed-hover-current' || state.startsWith('main-details-') || state.startsWith('main-readme-')) {
        return 'details';
    }
    if (state.startsWith('main-browse-') || state.startsWith('main-quicksearch-')) {
        return 'browse';
    }
    if (state.startsWith('main-updates')) {
        return 'main-updates';
    }
    return 'main-installed';
}

/**
 * The list whose state cell the collector reads in a state (its `<list>-progress` bar and `<list>-list`): keyed by the state's
 * group, so a later screen adds its own prefix here (UX-P3.1b, architecture-advisor ruling of 2026-11-06).
 */
export function cellList(state: string): 'installed' | 'updates' | 'consolidate' | 'browse' | 'source-settings' | 'sidebar-browse' | 'sidebar-installed' | 'sidebar-updates' | 'details' | 'readme' {
    // UX-P5.3b (design-advisor follow-up 2, DO 2): the Consolidate tab's bar and list (`consolidate-progress`, `consolidate-list`).
    if (state.startsWith('main-consolidate')) {
        return 'consolidate';
    }
    // The sidebar's Browse results and Installed pane carry their own hooks (UX-P3.8).
    if (state.startsWith('sidebar-browse-')) {
        return 'sidebar-browse';
    }
    if (state.startsWith('sidebar-installed-')) {
        return 'sidebar-installed';
    }
    // UX-P3.10 push C: the details pane's and the README's bars (`details-progress`, `readme-progress`).
    if (state.startsWith('main-readme-')) {
        return 'readme';
    }
    // Only the cells whose facts load or fail there; a stale or unsupported selection's list state is the Installed list's.
    if (state === 'main-details-loading' || state === 'main-details-error') {
        return 'details';
    }
    // UX-P3.10 push B: the Updates pane's bar and list (`sidebar-updates-progress`, `sidebar-updates-list`).
    if (state.startsWith('sidebar-updates-')) {
        return 'sidebar-updates';
    }
    const group = stateGroup(state);
    if (group === 'sources') {
        return 'source-settings';
    }
    return group === 'main-updates' ? 'updates' : group === 'browse' ? 'browse' : 'installed';
}

/** The states whose first row MS-8 compares (Installed and Updates; hard since UX-P3.1a). */
const FIRST_ROW_STATES: readonly string[] = ['main-installed-single', 'main-updates'];

/** The element groups measured in a state group (DS-INSET-2, DS-INSET-3, MS-8), and MS-8's first row in its two states. */
export function elementGroups(group: StateGroup, state?: string): ElementGroup[] {
    const firstRow: ElementGroup[] = state !== undefined && FIRST_ROW_STATES.includes(state) ? ['first-row'] : [];
    // UX-P3.fix-13 (follow-up 1): a details pane opened from Browse has no list toolbar beside it.
    const detailsToolbars: ElementGroup[] = state !== undefined && (DETAILS_BROWSE_STATES.includes(state) || NO_TOOLBAR_STATES.includes(state)) ? [] : ['toolbars'];
    switch (group) {
        case 'main-installed':
        case 'main-updates':
            // UX-P5.3b (follow-up 3, DO 1): the Consolidate list has no bulk toolbar.
            return [...(state !== undefined && NO_TOOLBAR_STATES.includes(state) ? [] : ['toolbars' as const]), 'fallback', 'headers', 'main-header', 'rows', 'chrome', 'tabs', 'controls', 'sash', 'text-buttons', 'icon-buttons', 'placeholder', 'split', 'banner-mark', 'banner-list', 'message-leaf-main', ...firstRow];
        case 'browse':
            return ['main-header', 'rows', 'fallback', 'chrome', 'controls', 'text-buttons', 'icon-buttons', 'popup', 'banner-mark', 'banner-list'];
        case 'details':
            // UX-P3.10 push D (design-advisor fix ruling of 2026-11-14, DEFECTS 1): the details and README skeleton's first mark.
            // UX-P3.fix-13 (GOLDEN ruling of UX-P3.fix-12, DO 3): the list toolbar beside the details pane is measured too.
            // UX-P5.fix-3 (design-advisor opening ruling of 2026-11-22, DO 2): the first block of the details tab panel (DS-INSET-4 `panel-top`).
            // UX-P5.fix-7 (design-advisor opening ruling of 2026-11-26, DO 5): a banner inside the details facts (DS-INSET-4 `facts-banner`).
            return [...detailsToolbars, 'headers', 'main-header', 'rows', 'fallback', 'chrome', 'tabs', 'controls', 'sash', 'text-buttons', 'icon-buttons', 'details-skeleton', 'placeholder', 'split', 'panel-top', 'facts-banner', 'advisories', 'lead', 'section', 'invalid-field', 'lead-mark', 'banner-mark', 'banner-list', 'pane', 'version-options'];
        case 'dialogs':
            // UX-P4.fix-3 (design-advisor opening ruling of 2026-11-17, DO 1): a dialog's text line heights, in the sources dialog too.
            // UX-P4.fix-5 (design-advisor opening ruling of 2026-11-18, DO 1b): a dialog list's items, DS-COPY-2.
            // UX-P5.fix-2 (design-advisor opening ruling of 2026-11-22, DO 2b): the focused control of a main-panel dialog.
            return ['chrome', 'layers', 'labels', 'dialog-text', 'dialog-list', 'dialog-focus', 'banner-mark', 'banner-list', 'version-options'];
        case 'sources':
            // UX-P5.fix-9 (design-advisor opening ruling of 2026-11-27, DO 1): a dialog's check box labels and the add form's messages.
            // UX-P5.fix-14 (design-advisor opening ruling DO 2): the focused invalid field and a source row's leading check box.
            return ['chrome', 'controls', 'text-buttons', 'icon-buttons', 'dialog-text', 'dialog-focus', 'check-labels', 'form-message', 'invalid-field', 'lead-mark', 'banner-mark', 'banner-list', 'dialog-body'];
        // UX-P3.10 push A (design-advisor opening ruling of 2026-11-14, DO 4): the side bar's icon buttons, disabled labels, compact
        // skeleton bars and compact message leaves.
        case 'sidebar':
            // UX-P3.11 (design-advisor opening ruling DO 7): the search box's placeholder fits its text room.
            // UX-P3.fix-9: the sidebar's sash (DS-DIVIDER-6, DS-COLOR-5), hard since that item's closing (SIDEBAR_SASH_STATUS).
            return ['chrome', 'icon-buttons', 'labels', 'skeleton', 'message-leaf', 'placeholder', 'sash', 'banner-mark', 'banner-list'];
        default:
            return ['chrome'];
    }
}

export interface MeasureLine {
    name: string;
    value: string;
    status: RuleStatus;
    pass: boolean;
}

/** The one line format of plan §2.7. */
export function formatLine(line: MeasureLine): string {
    const status = line.status === 'hard' ? 'hard' : `pending ${line.status.pending}`;
    return `[measure] ${line.name}: ${line.value} (${status})`;
}

// ---- the in-page collector ------------------------------------------------------------------------------------------

/** A rectangle by its edges, in px. */
export interface Box {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** The content insets of a box: start, end, top and bottom, in px; undefined when it shows no content. */
export interface Insets {
    start: number;
    end: number;
    top: number;
    bottom: number;
}

export interface SectionBox {
    id: string;
    variant: string;
    insets: Insets | undefined;
    /** DS-INSET-3: the box's right minus its trailing count, badge or action's right; undefined without one. */
    trailingEnd?: number;
    /** UX-P2.6: the box is the content of a group row; its title's facts and what a header check reads. */
    /** The box's own end padding: the end inset of a header with nothing trailing. */
    paddingEnd?: number;
    inList?: boolean;
    hasTitle?: boolean;
    countBadges?: number;
    titleText?: string;
    title?: { fontSize: string; fontWeight: string; textTransform: string } | undefined;
    lineAbove?: boolean;
    afterSash?: boolean;
    /** UX-P3.9: the sash above a pane that follows one: its thickness, colour and inset, against the pane line's colour and inset. */
    sashLine?: { height: number; colour: string; inset: number; expectedColour: string; expectedInset: number };
    level?: number | undefined;
    posInSet?: number | undefined;
    /** DS-GRID-2b on border boxes: the previous block's bottom to the box's top, and the box's bottom to the first block it labels. */
    above: number | undefined;
    below: number | undefined;
}

/** Helper 3's heights (and the computed styles DS-HEIGHT-6, -9 and -10 name) of the state's scope. */
export interface Heights {
    headers: Array<{ id: string; variant: string; height: number }>;
    compactRows: number[];
    comfortableRows: number[];
    /** The distances between consecutive comfortable row tops, per list. */
    comfortablePitches: number[];
    tabStrip: number | undefined;
    detailsTabs: number | undefined;
    buttons: Array<{ height: number; fontSize: string; lineHeight: string; padding: string; radius: string; disabled: boolean; opacity: string; hovered: boolean; secondary: boolean; background: string }>;
    /** `inLayer`: inside a dialog, where a field takes the layer's input radius (DS-RADIUS-2, UX-P3.6). */
    inputs: Array<{ kind: 'search' | 'select' | 'field'; id: string; height: number; radius: string; inLayer?: boolean }>;
    /** `--nuiget-radius-layer-input` as computed on the root (UX-P3.6). */
    layerInputRadius?: string;
    iconButtons: Array<{ inHeader: boolean; width: number; height: number; hit: { width: number; height: number }; label: string; glyph: { w: number; h: number } | undefined; colour: string; background: string; radius: string; disabled: boolean; hovered: boolean; band: 'current' | 'selected' | undefined; listFocused: boolean; multi: boolean; severity: boolean }>;
    toggles: Array<{ label: string; height: number; hit: { width: number; height: number } }>;
    /** `hovered`: the tab matches `:hover` when read (UX-P3.fix-18), optional for older layouts. */
    tabs: Array<{ id: string; selected: boolean; colour: string; lineWidth: number; lineColour: string; text?: string; countBadges?: number; hovered?: boolean }>;
    checkBoxes: Array<{ width: number; height: number; radius: string; selected: { fill: string; border: string } | undefined; /** A mark that cannot join a bulk action, on a banded row: its line stays disabledForeground. */ off?: boolean }>;
    /** The theme's `checkbox.selectBackground` and `checkbox.selectBorder` as VS Code put them on the root (hex, or empty). */
    checkSelect: { fill: string; border: string };
    badges: Array<{ count: boolean; width: number; height: number; fontSize: string; padding: string; radius: string; borderWidth?: number; borderColor?: string; toned?: boolean; glyph?: { width: number; height: number } }>;
    progress: number[];
}

/** Helpers 5 and 6 for one row (UX-P0.12). */
export interface RowFacts {
    /** The `data-testid` of the row's list. */
    list: string;
    compact: boolean;
    name: string;
    /** The integer fact `scrollWidth > clientWidth`; a clause reads a cut through `nameIsCut` (UX-P5.fix-37). */
    nameCut: boolean;
    nameEllipsis: boolean;
    /**
     * UX-P5.fix-37: the name's text width (a Range rect) less its content box, 3 decimals; undefined when the name is not visible or
     * the Range has no rect.
     */
    nameOverflow?: number;
    /** A comfortable row's `.nuiget-row-meta` text (a Browse row's download count, UX-P5.fix-44); absent, or `null` over WebDriver, without one. */
    meta?: string | null;
    /** Undefined when the row shows no authors. */
    /** Undefined when the row shows no authors: the span's width, the width its text needs, and the room its line leaves it (the line's content width less its other children and the gaps). */
    authors: { width: number; need: number; room: number; drawn?: boolean } | undefined;
    versionShown: boolean;
    /** The version ellipsized itself (it collapses before the name, DS-ROW-5). */
    versionCut: boolean;
    /** The version's own `text-overflow` is an ellipsis (UX-P3.fix-14). */
    versionEllipsis?: boolean;
    /** UX-P5.4: a compact row's badges in its badge slot, hidden ones included: a severity badge or not, shown (a box), and how far its box passes the option's (px, 0 inside). */
    compactBadges?: Array<{ severity: boolean; shown: boolean; out: number; described?: boolean }>;
    /** UX-P5.4: a compact row's list width (its `.nuiget-listbox-root`, the container DS-ROW-6's 250 query reads). */
    listWidth?: number;
    /**
     * UX-P5.fix-22: a compact row that draws no version (none, not displayed, or zero-wide) and shows its badge slot: the slot's start
     * less the name's box end (`gap`), and its facts line's width (0 when absent or not displayed). Undefined otherwise.
     */
    nameToBadge?: { gap: number; facts: number };
    /** UX-P5.fix-17: a cut compact version's box width; undefined otherwise. */
    versionWidth?: number;
    /** UX-P5.fix-17: the width of a cut compact version's first character plus the ellipsis in its computed font; undefined otherwise or without a canvas. */
    versionNeed?: number;
    /**
     * UX-P3.fix-14: the shown children of the row's lines other than badges, each sliced past its line or overflowing without an ellipsis.
     * UX-P7.fix-13: a comfortable row's `.nuiget-row-parts` is read as its children, each judged against the span's box; `past` marks such a
     * child wrapped wholly past the span's one clipped line (not drawn), which the clause counts apart. A direct child of a line is never past.
     */
    lineChildren?: Array<{ name: string; sliced: boolean; plain: boolean; past?: boolean }>;
    /**
     * UX-P7.fix-13: a comfortable row's separated parts (`.nuiget-row-sep` in its facts line, read out only aside): its class, rank (meta 0,
     * authors 1, status 2), whether it is drawn in its clip box (`.nuiget-row-parts`, else the line), its box width, the width its separator
     * and one ellipsis need in its computed font, whether its text is cut (a Range rect past its content box) and whether it passes its clip
     * box on the block axis. `cut` and `need` are absent without a Range rect or a 2D canvas.
     */
    separatedParts?: Array<{ part: string; rank: number; drawn: boolean; width: number; need?: number; cut?: boolean; sliver: boolean }>;
    badgesShown: number;
    /** Comfortable rows: badges that overrun the content of their line (DS-ROW-5: a badge is never clipped). */
    badgesClipped: number;
    /** UX-P5.fix-47: a comfortable row's badges its slot wrapped past its one line (whole, not drawn); absent on a compact row. */
    badgesDropped?: number;
    /** UX-P5.fix-47: of those, severity badges, counted only while the row still draws another badge. */
    severityDropped?: number;
    /** UX-P5.fix-47: a comfortable row's name box width and the `--nuiget-row-name-floor` it reads (px); null when absent. */
    nameWidth?: number | null;
    nameFloor?: number | null;
    /** UX-P5.fix-47 reading: the widest badge the slot draws (px), for the floor's arithmetic; null when none is drawn. */
    badgeMax?: number | null;
    /** UX-P5.fix-47 follow-up 3: a drawn badge is wider than the slot's maximum, so it keeps its width and the name may go under its floor. */
    wideBadge?: boolean;
    /** UX-P5.fix-47: a comfortable row's shown badge slot, its box width (the slot is `flex: none`, so its badges' natural width); null or undefined otherwise. */
    badgeSlot?: number | null;
    /** The row band's right minus its last visible action's right; undefined without a visible action. */
    actionsEnd: number | undefined;
}

export interface ChromeRect {
    left: number;
    top: number;
    width: number;
    height: number;
}

/** MS-8's persistent chrome of a surface, by name; undefined where the state does not show it. */
export type Chrome = Record<string, ChromeRect | undefined>;

/** The chrome (and first row) of the first state measured at a surface, theme, width and look: MS-8's reference. */
export interface ChromeReference {
    state: string;
    chrome: Chrome;
    firstRow: number | undefined;
    /** The reference's unrounded document width: MS-8 lets a rect follow a host frame of another width (UX-P4.fix-24). */
    documentWidth?: number;
    /** The first comfortable row's icon and name left of `main-installed-single`, DS-ROW-2's reference across views (UX-P3.2). */
    rowLefts?: RowLefts;
}

/** A comfortable row's icon and name left, read in one state and compared in another (DS-ROW-2 across views). */
export interface RowLefts {
    state: string;
    icon: number | undefined;
    name: number;
}

/** The state whose rows DS-ROW-2 compares the Browse rows with (UX-P3.2). */
export const ROW_LEFTS_REFERENCE = 'main-installed-single';

/** The first comfortable row's icon and name left of a layout, or `undefined` without one. */
export function rowLeftsOf(state: string, layout: Layout): RowLefts | undefined {
    const row = layout.endOfP0.rows.find(candidate => !candidate.compact && candidate.nameLeft !== undefined);
    return row === undefined ? undefined : { state, icon: row.icon?.left, name: row.nameLeft as number };
}

export interface Layout {
    /** Whether the webview root was found; every rule is `not measurable` without it. */
    root: boolean;
    /** DS-OVERFLOW-4 (UX-P3.7b): the side bar's visible view-title actions, `...` left out; read by the suite in the top document. */
    viewTitleActions?: number;
    /** The visible elements DS-GRID-1 read. */
    examined: number;
    /** Spacing values off the ramp: `selector prop value`, at most 12, and their count. */
    offRamp: string[];
    offRampCount: number;
    /** Gaps between consecutive visible children of the block containers. */
    blockGaps: number[];
    /** DS-GRID-1: end paddings under an overlaid glyph or button, judged by their rest; classic count badges read as the workbench's. */
    slots?: Array<{ label: string; value: number; overlay: number; rest: number; onRamp: boolean; field: boolean }>;
    classicBadges?: number;
    sections: SectionBox[];
    toolbars: Array<{ id: string; insets: Insets | undefined }>;
    mainHeader: Insets | undefined;
    sidebarHeader: Insets | undefined;
    /** The left edges of PF-6's and DS-INSET-1's elements in the main panel, absent when not rendered. */
    mainLefts: Record<string, number | undefined>;
    /** The main list column's content-box left. */
    mainRegionLeft: number | undefined;
    /** The details pane: its padding-box left and the left of its content union. */
    details: { regionLeft: number; contentLeft: number } | undefined;
    /** The sidebar: its root left, the section-title and row-name lefts, the search box left. */
    sidebar: { rootLeft: number; titles: number[]; names: number[]; search: number | undefined } | undefined;
    heights: Heights;
    /** Helper 4: the vertical centres of each Installed or Updates row wrapper and of its check box and icon. */
    centring: Array<{ name: string; row: number; check: number | undefined; icon: number | undefined }>;
    /**
     * Helper 4, DS-ROW-7 (UX-P3.fix-5): each visible badge of a compact row, its distances from the top and the bottom of
     * its band (the closest option or group row), in rows wholly inside their list.
     */
    rowBadges: Array<{ name: string; band: number; count: boolean; top: number; bottom: number }>;
    /** PF-5: the details pane's Uninstall and Update buttons. */
    detailsButtons: { uninstall: { left: number; height: number } | undefined; update: { left: number; height: number } | undefined };
    /** The webview's width (PF-3a's 1200). */
    width: number;
    /** The webview document's device pixel ratio and unrounded width: a zoomed cell reads lines and the chrome against them (UX-P4.fix-24). */
    dpr?: number;
    documentWidth?: number;
    /** The root's height: a spec element at or below it is below the fold (SPEC, UX-P2.8a). */
    height: number;
    rows: RowFacts[];
    chrome: Chrome;
    /** The top of the first Installed or Updates row (MS-8's first-row y). */
    firstRow: number | undefined;
    /** DS-OVERFLOW-2 over the section-header boxes: offenders (at most 8 of each kind, their total in `count`) and every badge's rect. */
    overflow: { containers: number; collisions: string[]; outside: string[]; clipped: string[]; count: number; badges: string[] };
    /** PF-2: the last direct row's bottom, the transitive header's top, and whether one element scrolls both. */
    transitiveGap: { lastRowBottom: number; headerTop: number; sameScroller: boolean } | undefined;
    /** PF-4: the primary toolbar button's right and its list's right. */
    primaryEdges: Array<{ list: string; button: number; listRight: number; listboxRight: number }>;
    /** MS-8: the Browse view is shown instead of the tab strip (`.nuiget-browse`). */
    browsing: boolean;
    /** UX-P2.6: the list of this state is a flat listbox, no tree: it has no group header to read. */
    flatList: boolean;
    /** The Installed tree's scrollTop (0 without one): a tree scrolled past its group headers has none to read (UX-P3.fix-1). */
    listScrollTop?: number;
    /** DS-OVERFLOW-6: the document's client and scroll sizes, and the deepest element outside the viewport no scroller holds. */
    documentOverflow: { clientWidth: number; clientHeight: number; scrollWidth: number; scrollHeight: number; outside: string | undefined } | undefined;
    endOfP0: EndOfP0;
    /** Every element under the root with a test id, read as the artboard export reads its panel (helper 8). */
    testIds: Record<string, SpecElement>;
    /** DS-SCROLL-1 (UX-P0.22): the root's computed `scrollbar-color`, the slider token, and every list that scrolls. */
    scrollbar: Scrollbars;
}

/** A visible element with a vertical scrollbar: its border box, its track's right edge, the bar's thickness, the thumb's length at rest. */
export interface Scroller {
    label: string;
    left: number;
    top: number;
    width: number;
    height: number;
    /** The padding box's right edge, where the track ends. */
    right: number;
    /** `offsetWidth − clientWidth` less the side borders. */
    size: number;
    /** The thumb's length at `scrollTop` 0: the client height scaled by the visible fraction. */
    thumb: number;
    /** The first painted background from the scroller up: what a transparent track shows. */
    backdrop: string;
    /** UX-P3.9 (DS-SCROLL-2): how far it is scrolled, and the computed shadows of the scroller and its `::before`. */
    scrollTop?: number;
    shadow?: string;
}

export interface Scrollbars {
    rootColor: string;
    slider: string;
    scrollers: Scroller[];
    /** UX-P3.9 (DS-SCROLL-2): `--nuiget-color-scroll-shadow` as computed (transparent in high contrast). */
    shadowColour?: string;
}

/** One element of an artboard spec, or of a capture: rect and content inset relative to the root, padding, gap. */
export interface SpecElement {
    rect: { x: number; y: number; w: number; h: number };
    inset: number;
    padding: string;
    gap: string;
    /** The artboard's `--nuiget-*` names; not compared (UX-P0.27a's ruling, DO 10). */
    tokens?: string[];
    /** The state this element is compared in, when the artboard composes it beyond the state it specifies (UX-P2.8a). */
    composed?: string;
    /** The product's instance inside the row made current (`aria-current="true"` on its option); written by the collector, never by the export (UX-P3.fix-1). */
    current?: true;
}

/** The elements of one look of an artboard spec, by test id (a repeated id as `id#2`). */
export type SpecLook = Readonly<Record<string, SpecElement>>;

/** `docs/design/artboards/<state>.spec.json`, written by the artboard export (UX-P0.27a). */
export interface ArtboardSpec {
    state: string;
    theme: string;
    width: number;
    /** What the artboard draws beyond the state's rest (UX-P2.8a). */
    composition?: string;
    looks: Partial<Record<'modern' | 'classic', SpecLook>>;
}

/** A sash hit point (DS-DIVIDER-6): a horizontal sash's hits carry their point, its last-row hit the rectangles it reads (UX-P3.fix-19). */
export interface SashHit {
    name: string;
    hit: string;
    ok: boolean;
    at?: { x: number; y: number };
    rowTop?: number;
    rowBottom?: number;
    listBottom?: number;
    lineTop?: number;
    lineBottom?: number;
}

/**
 * What a comfortable row's icon slot holds (DS-ICON-3 `fallback`, UX-P7.4d): `img` the package's own icon, `tile` the package
 * codicon on the neutral tile, `empty` nothing, `both` more than one child or an element of neither form. A tile's facts are
 * relative to its slot; a glyph's centre offset is from the tile's centre.
 */
export interface IconSlot {
    kind: 'img' | 'tile' | 'empty' | 'both';
    emptySrc: boolean;
    size: { w: number; h: number };
    tile?: { w: number; h: number; left: number; top: number; radius: string; bg: string };
    glyph?: { codicon: string; count: number; w: number; h: number; dx: number; dy: number; colour: string; outline: string };
}

/** UX-P0.13: the facts the rules registered at the end of P0 read (design-advisor ruling of 2026-10-24). */
export interface EndOfP0 {
    rows: Array<{
        list: string; compact: boolean; band: Box; painted: Box | undefined; state: 'current' | 'selected' | 'focus' | 'hover' | 'rest';
        icon: { left: number; right: number; w: number; h: number; centre: number; radius: string; slot: IconSlot } | undefined;
        nameLeft: number | undefined; textCentre: number | undefined; lines: number; actions: number;
        /** UX-P0.14: the option's outline and whether it holds the focus (DS-FOCUS-4). */
        outline: Outline; focused: boolean;
        /** UX-P2.2b: the facts of DS-COLOR-2, DS-DIVIDER-1, DS-RADIUS-2 and DS-COLOR-5 on this row. */
        background: string; radius: string; lineWidth: number; multi: boolean; listFocused: boolean; focusPainted: number;
        /** UX-P2.3b: the row's check mark, undefined without one or for a mark that cannot join a bulk action. */
        check: { fill: string; border: string } | undefined;
        /** The mark cannot join a bulk action: its line stays disabledForeground (DS-HEIGHT-9). */
        checkOff: boolean;
        /** UX-P3.12: a comfortable row's shown label badges, from the name's right (DS-ROW-1's badge clause). */
        badgeGaps?: BadgeGaps;
    }>;
    /** UX-P2.2b: the theme's selection colours, as computed colours. */
    listSelection: { active: string; inactive: string };
    /** UX-P2.fix-1: the role tokens whose colour is focusBorder's in this theme (DS-COLOR-5 prints them). */
    focusCoincides: string[];
    /** UX-P2.3b: the secondary button's hover and rest fills, as computed colours. */
    buttonSecondary: { hover: string; rest: string };
    /** UX-P2.5: the icon and tab roles, as computed colours. */
    iconColours: { icon: string; active: string; disabled: string; warning: string; hoverBg: string; tile: string };
    tabColours: { active: string; inactive: string; indicator: string };
    actionRadius: string;
    /** UX-P2.6: DS-HC-1's line, and DS-TYPE-5's uppercase headers. */
    contrastBorder: string;
    uppercaseHeaders: boolean;
    /** UX-P2.7: DS-TYPE-7, DS-TYPE-9 and DS-DIVIDER-4. */
    titles: { panel: TitleFacts | undefined; details: TitleFacts | undefined; dialog: TitleFacts | undefined };
    headings: Array<{ tag: string; weight: string; sectionTitle: boolean }>;
    dividers: { key: string; header: string | undefined; tabStrips: string[]; groupLines: string[] };
    listPaneWidth: number | undefined;
    detailsHeader: { insets: Insets | undefined; titleLeft: number | undefined; tabLabelLeft: number | undefined } | undefined;
    /** The root and the scroll containers outside a list that scroll sideways: `label scrollWidth>clientWidth`. */
    sideways: string[];
    /**
     * Per container, its controls: `out` counts a visible one outside its rect and, when no visible control opens a menu
     * (`aria-haspopup`), a hidden one; `hidden` counts the hidden ones.
     */
    controlsOut: Array<{ container: 'toolbars' | 'tabs' | 'details' | 'main-header'; label: string; out: number; hidden: number; menu: boolean; total: number; collapsible?: CollapsibleButton[]; tabBadges?: TabBadges; toolbarFit?: ToolbarFit }>;
    /** The list toolbar's and the details header's `scrollWidth` (min-content when it overflows) and `clientWidth`. */
    minContent: { toolbar: { scroll: number; client: number } | undefined; header: { scroll: number; client: number } | undefined };
    /** UX-P3.3b: the details pane's empty state's computed top padding (DS-INSET-4's empty clause). */
    detailsEmpty: { top: number } | undefined;
    /** UX-P3.3b: the split's width, its sash's percent bounds and width, and the two pane minimums (DS-OVERFLOW-5's bounds). */
    split: { width: number; sash: number; min: number; max: number; listMin: number; detailsMin: number } | undefined;
    /** UX-P3.fix-15: the main split's panes against the panel (DS-OVERFLOW-5 `split`, the sash rules' declared pass). */
    splitFit?: SplitFit;
    /**
     * UX-P3.9 (DS-DIVIDER-6, DS-COLOR-5 `sash`): every visible sash: its thickness across the split, its background, its band's
     * (`::before`) width, background and transition delay, the gap between the panes either side, and whether it draws the
     * focus role's solid `focusBorder` outline (DO 1b reads the outline only, never a colour string).
     */
    sashes?: Array<{ thickness: number; background: string; band: { width: number; background: string; delay: string }; gap: number | undefined; focused: boolean; outlineFocus: boolean; hits?: Array<SashHit>; secondHits?: Array<{ name: string; hit: string; ok: boolean }>; /** UX-P3.fix-19: a horizontal sash's line top less the last fully shown row's bottom above it. */ lastRowGap?: number }>;
    /** UX-P3.fix-9: the sidebar's shown sections, so a sidebar with one pane reads its sash as not shown by design. */
    sidebarPanes?: number;
    /** Per facts block of the details pane, the lefts of its values. */
    factLefts: number[][];
    /** UX-P3.12: per facts block of the details pane, its rows' heights and gaps and its marks (DS-ALIGN-2). */
    factRows?: FactBlock[];
    fonts: { root: string; others: string[] };
    /** UX-P1.1: per visible text outside the README, its computed size and weight, and whether it is a section title or group header (DS-TYPE-2, DS-TYPE-3). */
    textStyles: Array<{ fontSize: number; fontWeight: number; header: boolean }>;
    /** UX-P3.4: the computed font size of each rendered README heading, h1 to h6 (DS-TYPE-2: README headings on the ramp). */
    readmeHeadings: number[];
    /** UX-P1.4b: each Verified mark's box and colour, and the colour it stands for (DS-ICON-4). */
    verifiedMarks: Array<{ w: number; h: number; colour: string }>;
    verifiedForeground: string;
    /** UX-P1.1: `data-look` of the document element, and the look table's tokens as computed there (DS-TYPE-3, DS-LOOK-1). */
    dataLook: string | undefined;
    lookTokens: Record<string, string>;
    rootLineHeight: number | undefined;
    /** The computed line-height of each compact row. */
    compactLineHeights: number[];
    /** `hovered`: the text's row is under the pointer (UX-P4.6: its secondary text is list.hoverForeground). */
    metaText: Array<{ kind: 'meta' | 'description'; fontSize: number; colour: string; selected: boolean; hovered?: boolean; fontWeight?: string; authors?: boolean }>;
    /**
     * The versions of shown compact rows that DS-ROW-5's yield order collapsed to zero width (present, displayed, zero wide,
     * nonzero high): DS-TYPE-6 reads them by computed style when a cell draws no metadata (UX-P3.fix-17). Optional: older layouts.
     */
    collapsedVersions?: Array<{ fontSize: number; colour: string; selected: boolean; hovered?: boolean }>;
    /** DS-STATE-7: the rows whose check mark is muted, and what says why. */
    unselectable: Array<{ label: string; status: string; transitive: boolean }>;
    descriptionForeground: string;
    /** `list.hoverForeground` as the workbench resolves it (unset: the inherited foreground), the colour of a hovered row's text (UX-P4.6). */
    listHoverForeground?: string;
    copyEnds: Array<{ kind: 'empty' | 'banner' | 'leaf'; text: string }>;
    /** DS-COPY-2: the trimmed text of every visible label of the details pane (property terms and the header's labels), UX-P3.3a. */
    detailsLabels: string[];
    /** The Installed cells: DS-STATE-1, -2, -3, -4 and DS-COLOR-1 (UX-P2.8b). */
    stateCells: StateCells;
    /** The quick-search popup when it is open (UX-P3.2): its radii, rows, group separators and labels. */
    popup?: PopupFacts;
    /** The open dialog's layer (UX-P3.5): DS-RADIUS-2 layers, DS-DIVIDER-2, DS-DIVIDER-5 and DS-INSET-2's footer. */
    layers?: LayerFacts;
    /** UX-P0.14: the focused element (`document.activeElement`, the body excepted) and its outline (DS-FOCUS-1..3). */
    focus: FocusFacts | undefined;
    /** The theme's focus colours as VS Code put them on the root (hex, or empty when the theme leaves the key unset). */
    focusColours: { focusBorder: string; listFocusOutline: string; contrastActiveBorder: string; inputErrorBorder?: string };
    /** Every visible disabled affordance (`aria-disabled` or a disabled button) and its reason in text (DS-STATE-7). */
    disabled: Array<{ label: string; reason: string }>;
}

/** UX-P3.5: the open dialog, its backdrop and what else casts a shadow. */
export interface LayerFacts {
    radius: string;
    radiusTarget: string;
    boxShadow: string;
    /** `--nuiget-color-shadow` as computed (transparent in high contrast). */
    shadowColour: string;
    /** Every other visible element with a box-shadow, the quick-search popup and the scroll shadows below excepted. */
    shadowed: string[];
    /**
     * The lists scrolled from their start that paint exactly the DS-SCROLL-2 shadow: counted and printed, never page elevation
     * (UX-P3.fix-6, design-advisor follow-up 2). Optional: a layout recorded before UX-P3.fix-6 has none.
     */
    scrollShadows?: string[];
    scrim: string;
    /** The surface the scrim covers: `--nuiget-color-bg` in the main panel, `--nuiget-color-bg-sidebar` in the sidebar. */
    surface: string;
    footer: { left: number; right: number; top: number; bottom: number } | undefined;
}

/** The quick-search popup's facts (DS-RADIUS-2 popup, DS-HEIGHT-2 popup, DS-DIVIDER-3; UX-P3.2). */
export interface PopupFacts {
    radius: string;
    layerTarget: string;
    optionRadii: string[];
    rowTarget: string;
    rowHeightTarget: string;
    optionHeights: number[];
    groups: Array<{ width: number; style: string; colour: string }>;
    labels: Array<{ transform: string; size: number; colour: string }>;
    pickerBorder: string;
    description: string;
}

/** What a list's state cell renders (UX-P2.8b). */
export interface StateCells {
    testIds: string[];
    rows: number;
    disabledVersions: string[];
    skeletonRows: number;
    listBusy: boolean;
    progressTop: number | undefined;
    contentTop: number | undefined;
    /** `dialogInset`: the padding-left of the dialog an empty state sits in, whose inset carries it there (UX-P3.6). */
    empties: Array<{ textAlign: string; paddingLeft: number; paddingRight: number; paddingTop?: number; paddingBottom?: number; inDetails?: boolean; gap: number; buttons: number; buttonWidth: number | undefined; width: number; dialogInset?: number }>;
    banners: Array<{ severity: string; glyphs: string[]; buttons: number; text: string }>;
    roles: Array<{ role: string; key: string; actual: string; expected: string }>;
    // UX-P3.10 push A (design-advisor opening ruling of 2026-11-14, DO 4): what the new clauses read; absent on a collector error.
    /** The list's progress bar and the pane it sits in (the side bar's track spans the pane). */
    progressBox?: { left: number; width: number };
    paneBox?: { left: number; width: number };
    /** Each compact skeleton row's bar start, from its pane's left edge. */
    skeletonBars?: number[];
    /** The spinners in the pane headers (`section-header-*`): a first load's cue, never a revalidation's (UX-P3.10 push E). */
    headerSpinners?: number;
    /** The computed colour of each pane-header spinner glyph (DS-ICON-2's header clause, UX-P4.fix-15). */
    headerSpinnerColours?: string[];
    /** The computed colour of each section header's chevron, every variant, expanded or collapsed (DS-ICON-2's header clause, UX-P4.fix-18). */
    headerChevronColours?: string[];
    /** The search box's placeholder: its text, its width in the box's computed font, and the box's text room (UX-P3.11); the main box too since UX-P3.fix-15 (`main`), and whether the box is empty. */
    placeholderFit?: { text: string; width: number; room: number; main?: boolean; empty?: boolean };
    /** Each skeleton row's first painted mark in the details pane's tab panel (a comfortable row's tile, a compact row's bar), from the pane's left edge. */
    detailsSkeletonMarks?: number[];
    /**
     * The details tab panel's first block (DS-INSET-4 `panel-top`, UX-P5.fix-3): the content-box top of the panel's first visible
     * in-flow child that is not a `.nuiget-progress`, from the panel's top; and the panel's top from the tab strip's border-box bottom.
     * Boxes only, never a painted mark; absent where the details pane shows no tab panel.
     */
    detailsPanelTop?: { first: number; underStrip: number };
    /**
     * A Consolidate pane's Projects section (DS-INSET-4 `lead`, UX-P5.3c): its first caption's top from the tab panel's top, and
     * the content-box top of the next in-flow block after the lead from the section's bottom (`null` without one).
     */
    detailsLead?: { caption: number | null; below: number | null };
    /** UX-P5.fix-19: per details section with two or more lists, each value's left and its term's left (DS-ALIGN-1 `section`). */
    detailsSections?: Array<{ lists: number; values: Array<{ value: number; term: number | null }> }>;
    /** UX-P5.fix-32: every visible list inside the Details tab panel (a lead's and the facts), each visible value's left and its term's. */
    detailsPaneLists?: { lists: number; values: Array<{ value: number; term: number | null }> };
    /**
     * Each shown banner inside the details facts (DS-INSET-4 `facts-banner`, UX-P5.fix-7): its severity glyph's left from the
     * details pane's left, the banner's computed inline padding; its top from the facts' content-box top, its computed block
     * padding, and the next block's top below its bottom (the next visible element sibling of its wrapper). No next block is `null`
     * from the page and an absent field once a layout is cloned (the rule tests' `layout()` drops null keys): both read as none.
     * Boxes only.
     */
    /**
     * The details pane's advisory lines (DS-STATE-4 `advisories`, UX-P5.2b): each line's severity word, its glyph's codicon and
     * computed colour; and the computed colours of the three problems levels.
     */
    /**
     * The details pane's version select (DS-OVERFLOW-8 `version-options`, UX-P5.fix-42): its options, those neither selected nor marked
     * installed or in use, its Show All options (value ""), and whether such an option is the last; null without the select.
     */
    versionOptions?: { options: number; unpinned: number; showAll: number; showAllLast: boolean } | null;
    /** Each visible check box of an open dialog outside a list row (UX-P5.fix-9): its label's text, its descriptions, whether it is disabled, the label's colour and opacity. */
    dialogCheckLabels?: Array<{ label: string; described: string[]; disabled: boolean; colour: string; opacity: string }>;
    /** Each visible banner of the add-source form (UX-P5.fix-9): its glyph's left from the URL field's left, and its computed padding. */
    formMessages?: Array<{ start: number; pad: string }>;
    /** UX-P5.fix-14: per source row, its check box's vertical centre less its name's first line's centre (DS-ALIGN-2 `lead-mark`). */
    sourceRows?: Array<{ name: string; delta: number }>;
    /**
     * UX-P5.fix-29: per shown banner, its glyph's vertical centre less its sentence's first line's centre (read by a range, the text
     * being a flex item), the sentence's lines, and its button's centre less the banner's content-box centre (`null` without one).
     */
    bannerMarks?: Array<{ delta: number; lines: number; action: number | null }>;
    detailsAdvisories?: { lines: Array<{ word: string; codicon: string | null; colour: string }>; colours: { error: string; warning: string; info: string } };
    detailsFactsBanner?: Array<{ start: number; padStart: number; padEnd: number; top: number; padTop: number; padBottom: number; below?: number | null; inner?: number[] }>;
    /** UX-P5.fix-40: each banner that is a child of `.nuiget-sources` in the topmost dialog, its block padding and the content-box gaps around it. */
    dialogBodyBanner?: Array<{ padTop: number; padBottom: number; above: number | null; below: number | null }>;
    /** Each compact message leaf: its computed line height, its row's height and its rendered lines. */
    messageLeaves?: Array<{ lineHeight: number; height: number; lines: number }>;
    /** UX-P5.fix-30: each comfortable message leaf: its lines, row height, line height, the row's minimum height, and the block space above its first line and below its last. */
    mainLeaves?: Array<{ lines: number; height: number; lineHeight: number; minHeight: number; above: number; below: number }>;
    /** UX-P5.fix-30: the comfortable group rows in the window: the list pane's content width, the rows, their label badges shown, clipped and cut, and titles with text drawn zero-wide. */
    groupHeaders?: { pane: number; headers: number; shown: number; clipped: number; cut: number; zeroWide: number };
    /** The topmost dialog's title and text containers, each with its computed line height as the page gives it (`normal` kept; UX-P4.fix-3). */
    dialogText?: Array<{ part: 'title' | 'description' | 'body' | 'option'; lineHeight: string }>;
    /** The trimmed text of each visible list item of the topmost dialog, never its lead (UX-P4.fix-5). */
    dialogListItems?: string[];
    /** Each visible list item of the topmost dialog, read by text range (UX-P4.fix-14, DS-OVERFLOW-7): its text, its content width, its lines, its pieces (lines and width) and its arrows (on the next word's line, and the pair's width). */
    dialogListLines?: Array<{ text: string; width: number; lines: number; pieces: Array<{ text: string; lines: number; width: number }>; arrows: Array<{ sameLine: boolean; width: number }> }>;
    /** Each visible disabled or aria-disabled element that is not a text or icon button: its computed colour and opacity. */
    disabledLabels?: Array<{ label: string; colour: string; opacity: string }>;
    /**
     * Each shown busy row (`.nuiget-row--busy`, UX-P4.fix-13, DS-STATE-6): its option's `aria-busy`, the spinner glyph's box and
     * computed colour, the action slot's end and the glyph's end from the band's right edge (the option's box), the glyph's
     * centre against the band's (UX-P5.fix-5), the buttons left in the slot and the status text; the slot's band and list state, read as `iconButtons`
     * reads them, for the colour role of the action the spinner replaced (UX-P4.fix-15); the status word against its facts line
     * (UX-P7.fix-12, `BusyStatusFit`).
     */
    busyRows?: Array<{ testId: string; ariaBusy: boolean; glyph?: { w: number; h: number }; colour?: string; slotEnd?: number; glyphEnd?: number; centreDy?: number; actions: number; status: string; statusFit?: BusyStatusFit; band?: 'current' | 'selected'; listFocused?: boolean; multi?: boolean }>;
    clauseError?: string;
}

/** An outline as computed: width and offset in px. */
export interface Outline {
    width: number;
    style: string;
    colour: string;
    offset: number;
}

export interface FocusFacts {
    kind: 'option' | 'tab' | 'checkbox' | 'input' | 'select' | 'header' | 'icon-button' | 'button' | 'link' | 'empty' | 'other';
    label: string;
    outline: Outline;
    /** The section header's `data-variant` (`pane`, `group`, `level`) of a focused header toggle, else empty. */
    variant: string;
    box: Box;
    /** The row band (`.nuiget-row`) around a focused option; for a focused empty slot, its list's box (`.nuiget-listbox-root`, UX-P4.4). */
    band: Box | undefined;
    /** The focused element is inside a layer (`LAYER_SELECTOR` of `a11y.ts`): DS-FOCUS-3 `dialog-focus` (UX-P5.fix-2). */
    inLayer: boolean;
    /** UX-P5.fix-14: the focused element carries `aria-invalid="true"`, and its top border colour (DS-FOCUS-1 `invalid-field`). */
    invalid?: boolean;
    borderColour?: string;
}

/** DS-LOOK-1: the look table's tokens as they compute under each look (design-system.md §6). */
const LOOK_TABLE: Record<string, { modern: string; classic: string }> = {
    '--nuiget-pane-header-height': { modern: '28px', classic: '22px' },
    '--nuiget-scrollbar-size': { modern: '8px', classic: '10px' },
    '--nuiget-font-size-section-title': { modern: '12px', classic: '11px' },
    '--nuiget-font-weight-section-title': { modern: '600', classic: '700' },
    '--nuiget-text-transform-section-title': { modern: 'capitalize', classic: 'uppercase' },
    '--nuiget-radius-row': { modern: '4px', classic: '0px' },
    '--nuiget-badge-size': { modern: '19px', classic: '18px' },
    '--nuiget-font-size-badge': { modern: '10px', classic: '11px' },
    '--nuiget-radius-badge': { modern: '9999px', classic: '11px' },
    '--nuiget-radius-label-badge': { modern: '9999px', classic: '2px' },
    '--nuiget-radius-section-header': { modern: '4px', classic: '0px' },
    '--nuiget-pane-header-padding-end': { modern: '6px', classic: '12px' },
    '--nuiget-badge-padding-block': { modern: '4px', classic: '3px' },
    '--nuiget-badge-padding-inline': { modern: '6px', classic: '5px' },
    '--nuiget-label-badge-padding-block': { modern: '4px', classic: '2px' },
    '--nuiget-label-badge-padding-inline': { modern: '6px', classic: '4px' },
    // UX-P5.fix-10 (design-advisor follow-up 2 and 3 of 2026-11-27): the side bar's ring after a pointer press; `initial`
    // under Modern UI computes to the empty string (a guaranteed-invalid custom property).
    '--nuiget-focus-pointer-style': { modern: '', classic: 'solid' },
};
const LOOK_TOKENS = Object.keys(LOOK_TABLE);
/** DS-TYPE-2's font ramp, in px. */
const FONT_RAMP: readonly number[] = [10, 11, 12, 13, 18, 26];

/**
 * Runs in the webview: `arguments[0]` is the root's test id, `arguments[1]` the ramp, `arguments[2]` the gap
 * tolerance, `arguments[3]` the containment tolerance (DS-OVERFLOW-2). Returns `Layout`. The script is a template string: a
 * backtick in it, comments included, ends it (the registry test's parse check fails on that).
 */
export const COLLECT_LAYOUT = `
const [rootTestId, ramp, tolerance, containment = 0, cellList = 'installed'] = arguments;
const root = document.querySelector('[data-testid="' + rootTestId + '"]');
if (!root) return { root: false, scrollbar: { rootColor: '', slider: '', scrollers: [] }, examined: 0, offRamp: [], offRampCount: 0, blockGaps: [], sections: [], toolbars: [], mainHeader: undefined, sidebarHeader: undefined, mainLefts: {}, mainRegionLeft: undefined, details: undefined, sidebar: undefined, heights: { headers: [], compactRows: [], comfortableRows: [], comfortablePitches: [], tabStrip: undefined, detailsTabs: undefined, buttons: [], inputs: [], iconButtons: [], checkBoxes: [], checkSelect: { fill: '', border: '' }, badges: [], progress: [] }, centring: [], rowBadges: [], detailsButtons: { uninstall: undefined, update: undefined }, width: 0, rows: [], chrome: {}, firstRow: undefined, overflow: { containers: 0, collisions: [], outside: [], clipped: [], count: 0, badges: [] }, transitiveGap: undefined, primaryEdges: [], browsing: false, documentOverflow: undefined, endOfP0: { rows: [], listPaneWidth: undefined, detailsHeader: undefined, sideways: [], controlsOut: [], minContent: { toolbar: undefined, header: undefined }, detailsEmpty: undefined, split: undefined, factLefts: [], fonts: { root: '', others: [] }, textStyles: [], verifiedMarks: [], verifiedForeground: '', dataLook: undefined, lookTokens: {}, rootLineHeight: undefined, compactLineHeights: [], metaText: [], descriptionForeground: '', copyEnds: [], detailsLabels: [], focus: undefined, focusColours: { focusBorder: '', listFocusOutline: '', contrastActiveBorder: '' }, disabled: [] }, testIds: {} };
const visible = el => {
    if (!el || !el.isConnected) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
};
// UX-P3.6: the topmost open dialog (a confirmation stacks over the sources dialog and opens after it).
const dialog = [...document.querySelectorAll('.nuiget-dialog')].filter(visible).at(-1) ?? null;
/** Not clipped away: the element's box meets the box of every clipping ancestor up to top (a collapsed wrapper hides a badge). */
const unclipped = (el, top) => {
    const rect = el.getBoundingClientRect();
    for (let a = el.parentElement; a && a !== top.parentElement; a = a.parentElement) {
        const style = getComputedStyle(a);
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
        const clip = a.getBoundingClientRect();
        if (style.overflowX !== 'visible' && (clip.width <= 0 || rect.right <= clip.left + 0.5 || rect.left >= clip.right - 0.5)) return false;
        // UX-P5.fix-47: a comfortable row's slot clips the badges it wraps below its one line.
        if (style.overflowY !== 'visible' && (rect.bottom <= clip.top + 0.5 || rect.top >= clip.bottom - 0.5)) return false;
    }
    return true;
};
const px = value => Number.parseFloat(value) || 0;
const round = n => Math.round(n * 10) / 10;
const paintsBox = el => {
    const style = getComputedStyle(el);
    const transparent = style.backgroundColor === 'transparent' || /^rgba\\(.*,\\s*0\\)$/.test(style.backgroundColor);
    const bordered = ['Top', 'Right', 'Bottom', 'Left'].every(side => px(style['border' + side + 'Width']) > 0 && style['border' + side + 'Style'] !== 'none');
    return !transparent || bordered;
};
const isControl = el => ['IMG', 'INPUT', 'SELECT', 'TEXTAREA', 'CANVAS'].includes(el.tagName) || el.tagName.toLowerCase() === 'svg' || (el.tagName === 'BUTTON' && paintsBox(el));
const leafRects = box => {
    const rects = [];
    const walk = parent => {
        for (const node of parent.childNodes) {
            if (node.nodeType === Node.TEXT_NODE) {
                if (!node.textContent.trim() || !visible(node.parentElement)) continue;
                const range = document.createRange();
                range.selectNodeContents(node);
                for (const rect of range.getClientRects()) if (rect.width > 0 && rect.height > 0) rects.push(rect);
            } else if (node.nodeType === Node.ELEMENT_NODE) {
                if (node.classList.contains('nuiget-visually-hidden') || getComputedStyle(node).display === 'none') continue;
                if (isControl(node)) {
                    if (visible(node)) rects.push(node.getBoundingClientRect());
                } else {
                    walk(node);
                }
            }
        }
    };
    walk(box);
    return rects;
};
const union = rects => rects.length === 0 ? undefined : { left: Math.min(...rects.map(r => r.left)), right: Math.max(...rects.map(r => r.right)), top: Math.min(...rects.map(r => r.top)), bottom: Math.max(...rects.map(r => r.bottom)) };
const contentInsets = box => {
    if (!visible(box)) return undefined;
    const content = union(leafRects(box));
    if (!content) return undefined;
    const outer = box.getBoundingClientRect();
    const style = getComputedStyle(box);
    const scrollbar = Math.max(0, box.offsetWidth - box.clientWidth - px(style.borderLeftWidth) - px(style.borderRightWidth));
    const pad = { left: outer.left + px(style.borderLeftWidth), right: outer.right - px(style.borderRightWidth) - scrollbar, top: outer.top + px(style.borderTopWidth), bottom: outer.bottom - px(style.borderBottomWidth) };
    return { start: round(content.left - pad.left), end: round(pad.right - content.right), top: round(content.top - pad.top), bottom: round(pad.bottom - content.bottom) };
};
const label = el => (el.dataset.testid ? '[' + el.dataset.testid + ']' : el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/)[0] : el.tagName.toLowerCase());
const scope = dialog ?? root;
// Helper 1, DS-GRID-1: every padding, margin and gap on the ramp.
const offRamp = [];
let offRampCount = 0;
const slots = [];
let classicBadges = 0;
let examined = 0;
const props = ['padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'row-gap', 'column-gap'];
for (const el of [scope, ...scope.querySelectorAll('*')]) {
    if (!visible(el) || el.closest('.nuiget-visually-hidden, code, [data-testid="readme-content"]')) continue;
    examined++;
    const style = getComputedStyle(el);
    // getComputedStyle resolves an auto margin to its used px; the typed computed value keeps the keyword.
    const typed = el.computedStyleMap ? el.computedStyleMap() : null;
    // The classic count badge's 3/5 is the workbench's monaco-count-badge (DS-HEIGHT-10), not a step of the 4-based ramp.
    const classicBadge = document.documentElement.dataset.look !== 'modern' && el.classList.contains('nuiget-badge--count');
    if (classicBadge) {
        classicBadges++;
        const padding = [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].join(' ');
        if (padding !== ${JSON.stringify(CONTROL_STYLES.countBadge.classic.padding)}) {
            offRampCount++;
            if (offRamp.length < 12) offRamp.push(label(el) + ' padding ' + padding);
        }
    }
    for (const prop of props) {
        if (classicBadge && prop.startsWith('padding')) continue;
        const raw = style.getPropertyValue(prop);
        if (raw === 'normal' || raw === 'auto' || raw === '') continue;
        if (typed && String(typed.get(prop)) === 'auto') continue;
        const value = Math.abs(px(raw));
        // A slot under an overlaid glyph or button is not spacing: its rest is judged (DS-GRID-1).
        if (prop === 'padding-right' || prop === 'padding-inline-end') {
            const rootStyle = getComputedStyle(document.documentElement);
            const select = el.classList.contains('nuiget-select-input');
            const field = el.classList.contains('nuiget-text-field');
            const unit = field ? px(rootStyle.getPropertyValue('--nuiget-target-min')) : 0;
            const overlay = select ? px(rootStyle.getPropertyValue('--nuiget-icon-size-md')) : field && unit > 0 ? value - (value % unit) : 0;
            if (overlay > 0) {
                const rest = round(value - overlay);
                if (!slots.some(slot => slot.label === label(el) && slot.value === value)) slots.push({ label: label(el), value, overlay, rest, onRamp: ramp.some(step => Math.abs(rest - step) <= tolerance), field });
                continue;
            }
        }
        if (prop.startsWith('margin') && value > 40) continue;
        // A tree row's or message leaf's start padding is a slot: its inset, the 16 px twistie column, a ramp step and
        // (level - 1) indents of workbench.tree.indent; the rest is judged (DS-GRID-1, UX-P3.7c design-advisor follow-up 2).
        if ((prop === 'padding-left' || prop === 'padding-inline-start') && (el.classList.contains('nuiget-row-option--compact') || el.classList.contains('nuiget-row-message'))) {
            // The row's own indent, (level - 1) x workbench.tree.indent where a compact tree sets it, 0 elsewhere (the main panel).
            const indent = px(getComputedStyle(el).getPropertyValue('--nuiget-row-indent'));
            const rest = round(value - 16 - indent);
            if (!ramp.some(step => Math.abs(rest - step) <= tolerance)) {
                offRampCount++;
                if (offRamp.length < 12) offRamp.push(label(el) + ' ' + prop + ' ' + round(value) + ' = ' + rest + ' + 16 + ' + round(indent) + ' (slot)');
            }
            continue;
        }
        if (!ramp.some(step => Math.abs(value - step) <= tolerance)) {
            offRampCount++;
            if (offRamp.length < 12) offRamp.push(label(el) + ' ' + prop + ' ' + raw);
        }
    }
}
// Helper 1, DS-GRID-2a: the gaps between consecutive visible children's content boxes.
const blockGaps = [];
const containers = dialog ? [dialog] : rootTestId === 'nuiget-app' ? [...document.querySelectorAll('.nuiget-main, .nuiget-main-list, .nuiget-installed')] : [root];
for (const container of containers) {
    // A sash (role=separator) sits on the boundary of two blocks and is no block of the column, and the space it fills
    // between two panes is no gap: across a sash the gap is read only when the panes do not abut it (gap − the sash's
    // thickness > 0.5), and then whole (DS-GRID-2 a, UX-P3.7a, UX-P3.9 design-advisor follow-up 2).
    const flow = [...container.children].filter(visible).filter(el => getComputedStyle(el).position !== 'absolute' && getComputedStyle(el).position !== 'fixed');
    const isSeparator = el => el.getAttribute('role') === 'separator';
    const children = flow.filter(el => !isSeparator(el));
    for (let i = 1; i < children.length; i++) {
        // The space between content boxes, the facing borders not counted: a padded stack's rhythm (DS-GRID-2 a, UX-P2.7).
        const gap = children[i].getBoundingClientRect().top + px(getComputedStyle(children[i]).paddingTop) - children[i - 1].getBoundingClientRect().bottom + px(getComputedStyle(children[i - 1]).paddingBottom);
        const between = flow.slice(flow.indexOf(children[i - 1]) + 1, flow.indexOf(children[i])).filter(isSeparator);
        const sashes = between.reduce((sum, el) => sum + el.getBoundingClientRect().height, 0);
        if (sashes > 0 && Math.abs(gap - sashes) <= 0.5) continue;
        if (gap >= -0.5) blockGaps.push(round(gap));
    }
}
// Section boxes: content insets, and DS-GRID-2b on border boxes.
// DS-GRID-2b on border boxes: the previous block's bottom, and the first block the header labels. A rendered header is
// measured whatever its scroller's clip, in the scroller's content coordinates when the edge lies outside the scroller
// (the macOS lane's reach scrolls the list by 137; UX-P2.fix-5).
const isBlock = el => visible(el) && !el.classList.contains('nuiget-visually-hidden');
const sectionScroller = el => {
    for (let a = el.parentElement; a; a = a.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(a).overflowY)) return a;
    }
    return null;
};
// A virtual row's index, or undefined outside a virtualized list. Its rendered neighbour is its layout neighbour only when
// their indices are adjacent; past an unrendered row there is no measurable block (UX-P2.fix-5).
const rowIndex = el => (el !== null && el.hasAttribute('data-index') ? Number(el.getAttribute('data-index')) : undefined);
const blockAbove = box => {
    const wrapper = box.closest('[data-row-kind="group"]');
    const index = rowIndex(wrapper);
    for (let el = wrapper ?? box; el && el !== scope; el = el.parentElement) {
        for (let prev = el.previousElementSibling; prev; prev = prev.previousElementSibling) {
            if (!isBlock(prev)) continue;
            if (el === wrapper && index !== undefined && rowIndex(prev) !== index - 1) return undefined;
            return { el: prev, edge: prev.getBoundingClientRect().bottom };
        }
        // A first rendered wrapper past index 0: its neighbour is a row the virtualizer has not rendered.
        if (el === wrapper && index !== undefined && index !== 0) return undefined;
    }
    return undefined;
};
const blockBelow = box => {
    const toggle = box.querySelector('[aria-controls]');
    if (toggle) {
        const content = document.getElementById(toggle.getAttribute('aria-controls'));
        return content && visible(content) ? { el: content, edge: content.getBoundingClientRect().top } : undefined;
    }
    const wrapper = box.closest('[data-row-kind="group"]');
    const index = rowIndex(wrapper);
    for (let next = (wrapper ?? box).nextElementSibling; next; next = next.nextElementSibling) {
        if (!isBlock(next)) continue;
        if (index !== undefined && rowIndex(next) !== index + 1) return undefined;
        return { el: next, edge: next.getBoundingClientRect().top };
    }
    return undefined;
};
const contentOffset = (scroller, block) => (scroller !== null && !scroller.contains(block.el) ? scroller.scrollTop : 0);
const headerFacts = box => {
    const titleEl = box.querySelector('.nuiget-section-title') ?? (box.classList.contains('nuiget-group-caption') ? box : null);
    const titleStyle = titleEl ? getComputedStyle(titleEl) : undefined;
    const row = box.closest('[data-row-kind="group"]');
    const group = row ? row.querySelector('.nuiget-row-group') : null;
    const before = group ? getComputedStyle(group, '::before') : undefined;
    // A border counts as a line only in a colour (a transparent carrier draws none, UX-P3.7a).
    const boxStyle = getComputedStyle(box);
    // UX-P3.9: a pane header's line is its own ::before, 1 px high in the carrier's colour (it takes no layout).
    const own = getComputedStyle(box, '::before');
    const ownLine = own.content !== 'none' && parseFloat(own.height) >= 1 && own.backgroundColor !== 'rgba(0, 0, 0, 0)' && own.backgroundColor !== 'transparent';
    const lineAbove = (parseFloat(boxStyle.borderTopWidth) > 0 && boxStyle.borderTopColor !== 'rgba(0, 0, 0, 0)' && boxStyle.borderTopColor !== 'transparent') || ownLine || (before !== undefined && before.content !== 'none' && parseFloat(before.borderTopWidth) === 1 && before.borderTopColor !== 'rgba(0, 0, 0, 0)');
    const sashAbove = box.closest('.nuiget-sidebar-section')?.previousElementSibling;
    const sashLine = sashAbove && sashAbove.getAttribute('role') === 'separator' ? (() => {
        const sashStyle = getComputedStyle(sashAbove);
        const probe = document.createElement('span');
        probe.style.color = 'var(--nuiget-color-section-header-border)';
        box.appendChild(probe);
        const expectedColour = getComputedStyle(probe).color;
        probe.remove();
        return { height: round(sashAbove.getBoundingClientRect().height), colour: sashStyle.backgroundColor, inset: round(px(sashStyle.marginLeft)), expectedColour, expectedInset: round(px(boxStyle.marginLeft)) };
    })() : undefined;
    return {
        paddingEnd: round(px(getComputedStyle(box).paddingInlineEnd || getComputedStyle(box).paddingRight)),
        inList: row !== null,
        hasTitle: titleEl !== null,
        countBadges: box.querySelectorAll('.nuiget-badge--count').length,
        titleText: titleEl ? titleEl.textContent ?? '' : '',
        title: titleStyle ? { fontSize: titleStyle.fontSize, fontWeight: titleStyle.fontWeight, textTransform: titleStyle.textTransform } : undefined,
        lineAbove,
        // A sidebar pane right below a sash: the sash is its line (DS-DIVIDER-1, UX-P3.7a), read since UX-P3.9.
        afterSash: box.closest('.nuiget-sidebar-section')?.previousElementSibling?.getAttribute('role') === 'separator',
        sashLine,
        level: group ? Number(group.getAttribute('aria-level')) : undefined,
        posInSet: group ? Number(group.getAttribute('aria-posinset')) : undefined,
    };
};
const sections = [...scope.querySelectorAll('[data-testid^="section-box-"]')].filter(visible).map(box => {
    const rect = box.getBoundingClientRect();
    const scroller = sectionScroller(box);
    const edge = blockAbove(box);
    const next = blockBelow(box);
    return {
        id: box.dataset.testid.replace(/^section-box-/, ''),
        variant: box.dataset.variant ?? '',
        insets: contentInsets(box),
        trailingEnd: (() => {
            const trailing = [...box.querySelectorAll('.nuiget-badge, .nuiget-section-actions > *, .nuiget-section-count > *')].filter(visible);
            return trailing.length > 0 ? round(box.getBoundingClientRect().right - Math.max(...trailing.map(el => el.getBoundingClientRect().right))) : undefined;
        })(),
        above: edge === undefined ? undefined : round(rect.top + contentOffset(scroller, edge) - edge.edge),
        below: next === undefined ? undefined : round(next.edge - rect.bottom - contentOffset(scroller, next)),
        ...headerFacts(box),
    };
});
// DS-INSET-2: a header's top and bottom against its row boxes (the main header since UX-P2.7, the sidebar header since
// UX-P3.7b: the source line's 16 px line box holds an 11 px text whose glyph box starts 1.5 below it); start and end as the
// leaf union reads them.
const rowInsets = box => {
    const insets = contentInsets(box);
    if (!insets) return insets;
    const rows = [...box.children].filter(visible).filter(el => !/absolute|fixed/.test(getComputedStyle(el).position));
    if (rows.length === 0) return insets;
    const outer = box.getBoundingClientRect();
    const style = getComputedStyle(box);
    return { ...insets, top: round(rows[0].getBoundingClientRect().top - outer.top - px(style.borderTopWidth)), bottom: round(outer.bottom - px(style.borderBottomWidth) - rows[rows.length - 1].getBoundingClientRect().bottom) };
};
const mainHeaderInsets = () => rowInsets(header);
const toolbars = [...scope.querySelectorAll('[data-testid="installed-toolbar"], [data-testid="updates-toolbar"]')].filter(visible).map(box => ({ id: box.dataset.testid, insets: contentInsets(box) }));
const header = scope.querySelector('[data-testid="main-header"]');
const sidebarHeader = rootTestId === 'nuiget-sidebar' ? root.querySelector('.nuiget-sidebar-header') : null;
const left = selector => { const el = scope.querySelector(selector); return visible(el) ? el.getBoundingClientRect().left : undefined; };
const firstOption = scope.querySelector('[data-testid="installed-list"] .nuiget-row-option');
const mainLefts = rootTestId !== 'nuiget-app' ? {} : {
    title: left('.nuiget-main-title'),
    search: left('[data-testid="search-input"]'),
    tab: left('[data-testid="installed-tab"] .nuiget-tab-label'),
    toolbar: left('[data-testid="select-all-button"]'),
    section: left('[data-testid="section-header-direct"] .nuiget-section-chevron'),
    row: firstOption && firstOption.firstElementChild && visible(firstOption.firstElementChild) ? firstOption.firstElementChild.getBoundingClientRect().left : undefined,
};
const list = scope.querySelector('.nuiget-main-list');
const mainRegionLeft = visible(list) ? list.getBoundingClientRect().left + px(getComputedStyle(list).borderLeftWidth) + px(getComputedStyle(list).paddingLeft) : undefined;
const panel = scope.querySelector('[data-testid="package-details-panel"]');
let details;
if (visible(panel)) {
    const content = union(leafRects(panel));
    if (content) details = { regionLeft: panel.getBoundingClientRect().left + px(getComputedStyle(panel).borderLeftWidth), contentLeft: content.left };
}
let sidebar;
if (rootTestId === 'nuiget-sidebar' && visible(root)) {
    const search = root.querySelector('[data-testid="sidebar-search-input"]');
    // A tree row's x less (level - 1) indents of workbench.tree.indent: every level reads against the one title x (DS-INSET-1, UX-P3.7c).
    const treeIndent = px(getComputedStyle(root).getPropertyValue('--nuiget-tree-indent'));
    const levelOf = el => Number(el.closest('[data-level]')?.getAttribute('data-level') ?? 1) || 1;
    const levelled = selector => [...root.querySelectorAll(selector)].filter(visible).map(el => round(el.getBoundingClientRect().left - (levelOf(el) - 1) * treeIndent));
    sidebar = { rootLeft: root.getBoundingClientRect().left, titles: levelled('.nuiget-section-title'), names: levelled('.nuiget-row-name'), search: visible(search) ? search.getBoundingClientRect().left : undefined };
}
// Helper 3: heights, and the computed styles the height rules name.
const rectOf = el => el.getBoundingClientRect();
const shown = selector => [...scope.querySelectorAll(selector)].filter(visible);
const heightOf = el => round(rectOf(el).height);
const paddingOf = style => [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].join(' ');
const visibleHeight = selector => { const el = scope.querySelector(selector); return visible(el) ? heightOf(el) : undefined; };
const inputKinds = [['search', '[data-testid="search-input"], [data-testid="sidebar-search-input"]'], ['select', '.nuiget-select-input'], ['field', '.nuiget-text-field:not([type="search"])']];
const rootVars = document.documentElement.style;
// A badge's visible label: its own text, or its aria-hidden child's when it has a title in a visually hidden one.
const badgeLabel = el => {
    const own = [...el.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join('').trim();
    const shownLabel = el.querySelector('[aria-hidden="true"]');
    return own || (shownLabel ? shownLabel.textContent.trim() : '');
};
// A pointer target widened by an absolutely placed ::after (DS-HEIGHT-8).
const hitOf = el => {
    const rect = rectOf(el);
    const after = getComputedStyle(el, '::after');
    const widened = after.content && after.content !== 'none' && after.position === 'absolute';
    return widened ? { width: round(rect.width - px(after.left) - px(after.right)), height: round(rect.height - px(after.top) - px(after.bottom)) } : { width: round(rect.width), height: round(rect.height) };
};
// UX-P5.4 (follow-up 1, DO 4): a badge clipped to at most the line width in both axes, with a clip-path, is not visible (DS-ROW-6's
// narrow form); size alone never says so.
/** UX-P5.fix-47: a badge a comfortable row's slot cuts on either axis: it crosses the slot's box without lying wholly inside or outside it. */
const crossesSlot = badge => {
    const slot = badge.closest('.nuiget-row--comfortable .nuiget-row-badges');
    if (!slot) return false;
    const r = rectOf(badge);
    const s = rectOf(slot);
    const inside = r.left >= s.left - 0.5 && r.right <= s.right + 0.5 && r.top >= s.top - 0.5 && r.bottom <= s.bottom + 0.5;
    const outside = r.top >= s.bottom - 0.5 || r.bottom <= s.top + 0.5 || r.left >= s.right - 0.5 || r.right <= s.left + 0.5;
    return !inside && !outside;
};
const clippedAway = badge => {
    const r = rectOf(badge);
    if (r.width <= 1 && r.height <= 1 && getComputedStyle(badge).clipPath !== 'none') return true;
    // UX-P5.fix-47: a badge a comfortable row's slot wrapped past its one clipped line is not drawn.
    const slot = badge.closest('.nuiget-row--comfortable .nuiget-row-badges');
    if (!slot) return false;
    const s = rectOf(slot);
    return r.top >= s.bottom - 0.5 || r.left >= s.right - 0.5 || r.right <= s.left + 0.5;
};
const heights = {
    headers: shown('[data-testid^="section-box-"]').map(el => ({ id: el.dataset.testid.replace(/^section-box-/, ''), variant: el.dataset.variant ?? '', height: heightOf(el) })),
    // A compact tree's group rows are compact rows too (UX-P3.7c); message leaves wrap and stay out.
    compactRows: shown('.nuiget-row--compact:not([data-row-kind="message"])').map(heightOf),
    comfortableRows: shown('.nuiget-row--comfortable:not([data-row-kind="group"]):not([data-row-kind="message"])').map(heightOf),
    comfortablePitches: [...scope.querySelectorAll('.nuiget-listbox')].flatMap(list => {
        // Pitches between consecutive package rows: a group row restarts the count.
        const rows = [...list.querySelectorAll('.nuiget-row--comfortable')].filter(visible).sort((a, b) => rectOf(a).top - rectOf(b).top);
        return rows.flatMap((row, i) => (i > 0 && !row.matches('[data-row-kind="group"], [data-row-kind="message"]') && !rows[i - 1].matches('[data-row-kind="group"], [data-row-kind="message"]') ? [round(rectOf(row).top - rectOf(rows[i - 1]).top)] : []));
    }),
    tabStrip: visibleHeight('[data-testid="tab-bar"]'),
    detailsTabs: visibleHeight('[data-testid="package-details-panel"] [role="tablist"]'),
    buttons: shown('.nuiget-button').map(el => { const style = getComputedStyle(el); return { height: heightOf(el), disabled: el.matches(':disabled, [aria-disabled="true"]'), opacity: style.opacity, hovered: el.matches(':hover'), secondary: el.classList.contains('nuiget-button--secondary'), background: style.backgroundColor, fontSize: style.fontSize, lineHeight: style.lineHeight, padding: paddingOf(style), radius: style.borderTopLeftRadius }; }),
    inputs: inputKinds.flatMap(([kind, selector]) => shown(selector).map(el => ({ kind, id: el.dataset.testid ?? label(el), height: heightOf(el), radius: getComputedStyle(el).borderTopLeftRadius, inLayer: Boolean(el.closest('.nuiget-dialog')) }))),
    layerInputRadius: getComputedStyle(document.documentElement).getPropertyValue('--nuiget-radius-layer-input').trim(),
    iconButtons: shown('.nuiget-icon-button').map(el => {
        const rect = rectOf(el);
        const hit = hitOf(el);
        const style = getComputedStyle(el);
        const svg = el.querySelector('svg');
        const glyph = svg ? rectOf(svg) : undefined;
        return {
            inHeader: Boolean(el.closest('[data-variant="pane"]')), width: round(rect.width), height: round(rect.height), hit,
            label: el.dataset.testid ?? el.getAttribute('aria-label') ?? '',
            glyph: glyph ? { w: round(glyph.width), h: round(glyph.height) } : undefined,
            colour: style.color, background: style.backgroundColor, radius: style.borderTopLeftRadius,
            disabled: el.matches(':disabled'), hovered: el.matches(':hover'),
            band: el.closest('.nuiget-row-actions--current') ? 'current' : el.closest('.nuiget-row-actions--selected') ? 'selected' : undefined,
            listFocused: Boolean(el.closest('.nuiget-listbox:focus-within')),
            multi: Boolean(el.closest('.nuiget-listbox[aria-multiselectable="true"]')),
            severity: Boolean(el.closest('.nuiget-source-health')),
        };
    }),
    // Section mode's buttons: a group row's toggle is a span, whose target is its treeitem.
    toggles: shown('button.nuiget-section-toggle').map(el => ({ label: el.dataset.testid ?? '', height: round(rectOf(el).height), hit: hitOf(el) })),
    tabs: shown('[role="tab"]').map(el => {
        const style = getComputedStyle(el);
        return { id: el.dataset.testid ?? label(el), selected: el.getAttribute('aria-selected') === 'true', hovered: el.matches(':hover'), colour: style.color, lineWidth: px(style.borderBottomWidth), lineColour: style.borderBottomColor, text: el.textContent ?? '', countBadges: el.querySelectorAll('.nuiget-badge--count').length };
    }),
    // A reserved check column (a list without bulk actions, UX-P3.2) holds no check box: its space only.
    checkBoxes: shown('input[type="checkbox"], .nuiget-row-check:not(.nuiget-row-check--reserved)').map(el => {
        const style = getComputedStyle(el);
        const rect = rectOf(el);
        const banded = el.matches('.nuiget-row-check') && el.closest('[aria-selected="true"], [aria-current="true"]');
        const off = Boolean(banded) && el.classList.contains('nuiget-row-check--off');
        const selected = banded && !off;
        return { width: round(rect.width), height: round(rect.height), radius: style.borderTopLeftRadius, selected: selected ? { fill: style.backgroundColor, border: style.borderTopColor } : undefined, off };
    }),
    checkSelect: { fill: rootVars.getPropertyValue('--vscode-checkbox-selectBackground').trim(), border: rootVars.getPropertyValue('--vscode-checkbox-selectBorder').trim() },
    // UX-P3.fix-13 (GOLDEN ruling): a badge inside a tab span the 250 query clips to 1 px is not shown (the tabs clause's predicate).
    // UX-P5.4 (follow-up 2): DS-HEIGHT-10 and DS-TYPE-8 read drawn badges only, a row badge clipped away at 250 left out.
    badges: shown('.nuiget-badge').filter(el => !clippedAway(el)).filter(el => { const span = el.closest('.nuiget-tab-count, .nuiget-tab-badge'); if (!span) return true; const r = rectOf(span); return !(r.width <= 1 && r.height <= 1); }).map(el => {
        const style = getComputedStyle(el);
        const rect = rectOf(el);
        const text = badgeLabel(el);
        return {
            count: el.classList.contains('nuiget-badge--count') || (!el.classList.contains('nuiget-badge--label') && /^[0-9]+$/.test(text)),
            width: round(rect.width), height: round(rect.height), fontSize: style.fontSize, padding: paddingOf(style), radius: style.borderTopLeftRadius,
            borderWidth: px(style.borderTopWidth), borderColor: style.borderTopColor, toned: /nuiget-badge--(?:severity-)?(?:info|warning|error)/.test(el.className),
            // UX-P5.1b: a severity badge's glyph, read as DS-HEIGHT-10's glyph clause.
            glyph: (() => { const svg = el.querySelector('svg'); if (!svg) return undefined; const box = rectOf(svg); return { width: round(box.width), height: round(box.height) }; })(),
        };
    }),
    progress: shown('.nuiget-progress').map(heightOf),
};
// Helper 4: box centres of the rows of the Installed and Updates lists.
const centreOf = el => { const rect = rectOf(el); return round(rect.top + rect.height / 2); };
const centring = shown('[data-testid="installed-list"] .nuiget-row-option, [data-testid="updates-list"] .nuiget-row-option').map(option => {
    const row = option.closest('.nuiget-row') ?? option;
    const check = option.querySelector('.nuiget-row-check');
    const icon = option.querySelector('.nuiget-row-icon');
    const name = option.querySelector('.nuiget-row-name');
    return { name: name ? name.textContent : '', row: centreOf(row), check: visible(check) ? centreOf(check) : undefined, icon: visible(icon) ? centreOf(icon) : undefined };
});
// Helper 4, DS-ROW-7 (UX-P3.fix-5): each visible badge of a compact row against its band, the option or the group row; a band cut
// by its list's scroller edge is not read.
const rowBadges = shown('.nuiget-row--compact .nuiget-badge').filter(badge => !clippedAway(badge)).flatMap(badge => {
    const band = badge.closest('.nuiget-row-option, .nuiget-row-group');
    if (!band) return [];
    const bandBox = rectOf(band);
    const list = band.closest('[role="listbox"], [role="tree"]');
    if (list) {
        const top = rectOf(list).top + list.clientTop;
        if (bandBox.top < top - 0.5 || bandBox.bottom > top + list.clientHeight + 0.5) return [];
    }
    const badgeBox = rectOf(badge);
    const named = band.querySelector('.nuiget-row-name, .nuiget-section-title') ?? band;
    return [{ name: (named.textContent || '').trim().slice(0, 40), band: round(bandBox.top), count: badge.classList.contains('nuiget-badge--count'), top: round(badgeBox.top - bandBox.top), bottom: round(bandBox.bottom - badgeBox.bottom) }];
});
const buttonBox = id => { const el = scope.querySelector('[data-testid="' + id + '"]'); if (!visible(el)) return undefined; const rect = rectOf(el); return { left: round(rect.left), height: round(rect.height) }; };
const detailsButtons = { uninstall: buttonBox('uninstall-button'), update: buttonBox('install-update-button') };
// Helpers 5 and 6 (UX-P0.12): named text, rows' trailing actions, still chrome, collisions and containment.
const width = round(document.documentElement.clientWidth);
// UX-P5.fix-17 (DS-ROW-5): the width a cut compact version needs to draw its first character and its ellipsis, in its own computed
// font (an update row's version box is regular weight; its bold new version is never read). Undefined without a 2D canvas.
let versionCanvas;
const versionNeedOf = version => {
    if (versionCanvas === undefined) {
        const canvas = document.createElement('canvas');
        versionCanvas = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    }
    if (!versionCanvas) return undefined;
    const style = getComputedStyle(version);
    versionCanvas.font = style.fontStyle + ' ' + style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
    const first = Array.from((version.textContent || '').trim())[0] || '';
    return round(versionCanvas.measureText(first + '\\u2026').width);
};
const rows = shown('.nuiget-row:not([data-row-kind="group"]):not([data-row-kind="message"])').map(row => {
    const option = row.querySelector('.nuiget-row-option') ?? row;
    const name = option.querySelector('.nuiget-row-name');
    const authors = option.querySelector('.nuiget-row-authors');
    const version = option.querySelector('.nuiget-row-version');
    const actions = [...row.querySelectorAll('.nuiget-row-actions > *')].filter(visible);
    const list = row.closest('.nuiget-listbox');
    // UX-P7.fix-13 (architecture-advisor DO 4): one formula for both markups. The separated parts of a comfortable row sit in
    // the span .nuiget-row-parts, whose parent is the line; otherwise the authors' parent is the line, as before.
    const parts = authors && authors.parentElement && authors.parentElement.classList.contains('nuiget-row-parts') ? authors.parentElement : null;
    const line = parts ? parts.parentElement : authors ? authors.parentElement : null;
    const authorsFacts = visible(authors) && line ? (() => {
        const lineStyle = getComputedStyle(line);
        // The line's other children each pay their width, start margin and one gap, the span its start margin (it cancels the
        // gap after the version), and the span's drawn members other than the authors their width and start margin.
        const clip = parts || line;
        const drawn = rectOf(authors).top < rectOf(clip).bottom - 0.5;
        const others = [...line.children].filter(el => el !== authors && el !== parts && visible(el));
        const members = parts ? [...parts.children].filter(el => el !== authors && visible(el) && rectOf(el).top < rectOf(parts).bottom - 0.5) : [];
        const gap = px(lineStyle.columnGap);
        const room = rectOf(line).width - px(lineStyle.paddingLeft) - px(lineStyle.paddingRight) - px(lineStyle.borderLeftWidth) - px(lineStyle.borderRightWidth) - others.reduce((sum, el) => sum + rectOf(el).width + px(getComputedStyle(el).marginLeft), 0) - gap * others.length - (parts ? px(getComputedStyle(parts).marginLeft) : 0) - members.reduce((sum, el) => sum + rectOf(el).width + px(getComputedStyle(el).marginLeft), 0) - px(getComputedStyle(authors).marginLeft);
        // UX-P3.fix-14 (follow-up 2): a separated part cancels the gap before it by a negative start margin and carries the spacing in its own box.
        return { width: round(rectOf(authors).width), need: round(authors.scrollWidth), room: round(room), drawn };
    })() : undefined;
    return {
        list: list && list.dataset.testid ? list.dataset.testid : '',
        compact: row.classList.contains('nuiget-row--compact'),
        name: name ? name.textContent : '',
        nameCut: visible(name) && name.scrollWidth > name.clientWidth,
        nameEllipsis: Boolean(name) && getComputedStyle(name).textOverflow === 'ellipsis',
        // UX-P5.fix-44 (design-advisor opening ruling DO 3): the meta's text, never its box (DS-ROW-5 lets it ellipsize).
        meta: row.classList.contains('nuiget-row--compact') || !row.querySelector('.nuiget-row-meta') ? null : row.querySelector('.nuiget-row-meta').textContent,
        // UX-P5.fix-37: the text's width against the content box, fractional; integer scrollWidth misses an overflow under a pixel.
        nameOverflow: (() => {
            if (!visible(name)) return undefined;
            const range = document.createRange();
            range.selectNodeContents(name);
            if (typeof range.getBoundingClientRect !== 'function') return undefined;
            const text = range.getBoundingClientRect().width;
            if (!(text > 0)) return undefined;
            const style = getComputedStyle(name);
            const content = rectOf(name).width - px(style.paddingLeft) - px(style.paddingRight) - px(style.borderLeftWidth) - px(style.borderRightWidth);
            return Math.round((text - content) * 1000) / 1000;
        })(),
        authors: authorsFacts,
        versionShown: visible(version),
        // 0.5 is the rounding between a rect and the integer scrollWidth (as PF-3a): a fractional box one integer short is not cut (UX-P3.fix-14).
        versionCut: visible(version) && version.scrollWidth - rectOf(version).width > 0.5,
        versionEllipsis: visible(version) && getComputedStyle(version).textOverflow === 'ellipsis',
        // UX-P5.4: a compact row's badges against its option, and its list's width (DS-ROW-5 compact badges, DS-ROW-6 side bar).
        ...(row.classList.contains('nuiget-row--compact') ? (() => {
            const box = rectOf(option);
            const root = row.closest('.nuiget-listbox-root');
            return {
                compactBadges: [...option.querySelectorAll('.nuiget-row-badges .nuiget-badge')].map(badge => {
                    const r = rectOf(badge);
                    const shownBadge = visible(badge) && !clippedAway(badge);
                    // DS-ROW-6 (follow-up 1, DO 6): a hidden badge's words are in the description when its title is rendered and the
                    // option's aria-describedby names the slot.
                    const slot = badge.closest('.nuiget-row-badges');
                    const titleSpan = badge.querySelector('.nuiget-visually-hidden');
                    const described = Boolean(slot && slot.id && titleSpan && getComputedStyle(titleSpan).display !== 'none' && (titleSpan.textContent || '').trim() !== '' && (option.getAttribute('aria-describedby') || '').split(/\\s+/).includes(slot.id));
                    // A hidden badge has no box to pass the option with.
                    return { severity: /nuiget-badge--severity-/.test(badge.className), shown: shownBadge, described, out: shownBadge ? round(Math.max(0, box.left - r.left, r.right - box.right, box.top - r.top, r.bottom - box.bottom)) : 0 };
                }),
                listWidth: root ? round(rectOf(root).width) : undefined,
                // UX-P5.fix-22: a row that draws no version, with its badge slot shown: the slot's start less the name's box end.
                nameToBadge: (() => {
                    const slot = option.querySelector('.nuiget-row-badges');
                    const drawsVersion = Boolean(version) && getComputedStyle(version).display !== 'none' && rectOf(version).width > 0;
                    if (drawsVersion || !slot || !name || getComputedStyle(slot).display === 'none' || rectOf(slot).width <= 0) {
                        return undefined;
                    }
                    const facts = option.querySelector('.nuiget-row-facts');
                    return { gap: round(rectOf(slot).left - rectOf(name).right), facts: facts && getComputedStyle(facts).display !== 'none' ? round(rectOf(facts).width) : 0 };
                })(),
            };
        })() : {}),
        // UX-P5.fix-17: read only where DS-ROW-5's compact-version clause judges, a compact version cut by its box.
        ...(row.classList.contains('nuiget-row--compact') && visible(version) && version.scrollWidth - rectOf(version).width > 0.5
            ? { versionWidth: round(rectOf(version).width), versionNeed: versionNeedOf(version) }
            : {}),
        // UX-P3.fix-14: each shown child of the row's lines, badges aside, against its line's content right.
        lineChildren: [...option.querySelectorAll('.nuiget-row-line')].filter(visible).flatMap(line => {
            const lineStyle = getComputedStyle(line);
            const right = rectOf(line).right - px(lineStyle.paddingRight) - px(lineStyle.borderRightWidth);
            const nameOf = el => (typeof el.className === 'string' && el.className.trim() !== '' ? el.className.trim().split(' ')[0] : el.tagName.toLowerCase());
            const plainOf = el => el.scrollWidth - rectOf(el).width > 0.5 && getComputedStyle(el).textOverflow !== 'ellipsis';
            return [...line.children].filter(el => visible(el) && !el.matches('.nuiget-row-badges, .nuiget-badge')).flatMap(el => {
                if (!el.classList.contains('nuiget-row-parts')) {
                    return [{ name: nameOf(el), sliced: rectOf(el).right > right + 0.5, plain: plainOf(el) }];
                }
                // UX-P7.fix-13 (architecture-advisor DO 3): the span's own children, judged against its box; one wrapped wholly past
                // its one clipped line is not drawn and is set apart, on any comfortable row.
                const span = rectOf(el);
                return [...el.children].filter(visible).map(child => ({
                    name: nameOf(child),
                    sliced: rectOf(child).right > span.right + 0.5 || rectOf(child).left < span.left - 0.5,
                    plain: plainOf(child),
                    ...(rectOf(child).top >= span.bottom - 0.5 ? { past: true } : {}),
                }));
            });
        }),
        // UX-P7.fix-13 (design-advisor opening ruling DO 4): each separated part of a comfortable row's facts line, read in either markup.
        ...(row.classList.contains('nuiget-row--compact') ? {} : {
            separatedParts: [...option.querySelectorAll('.nuiget-row-facts .nuiget-row-sep')].filter(el => !el.classList.contains('nuiget-visually-hidden')).map(el => {
                const clip = el.closest('.nuiget-row-parts, .nuiget-row-line') || el.parentElement;
                const r = rectOf(el);
                const c = rectOf(clip);
                const drawn = r.width > 0.5 && r.top < c.bottom - 0.5;
                const part = el.classList.contains('nuiget-row-status') ? 'status' : el.classList.contains('nuiget-row-authors') ? 'authors' : el.classList.contains('nuiget-row-meta') ? 'meta' : String(el.className).trim().split(' ')[0];
                const rank = part === 'status' ? 2 : part === 'authors' ? 1 : 0;
                const style = getComputedStyle(el);
                const before = getComputedStyle(el, '::before');
                const need = (() => {
                    if (versionCanvas === undefined) {
                        const canvas = document.createElement('canvas');
                        versionCanvas = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
                    }
                    if (!versionCanvas) return undefined;
                    versionCanvas.font = style.fontStyle + ' ' + style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
                    // A Verified mark the part leads with counts whole, whether or not the ellipsis hid it (design-advisor ruling on the mark, DO 3).
                    const mark = [...el.children].find(child => child.classList.contains('nuiget-verified'));
                    const markStyleWidth = mark ? getComputedStyle(mark).width : '';
                    const markWidth = mark ? (markStyleWidth.endsWith('px') ? px(markStyleWidth) : rectOf(mark).width) : 0;
                    return round(px(before.marginInlineStart) + px(before.marginInlineEnd) + versionCanvas.measureText('\u00b7').width + markWidth + versionCanvas.measureText('\u2026').width);
                })();
                const cut = (() => {
                    const range = document.createRange();
                    range.selectNodeContents(el);
                    if (typeof range.getBoundingClientRect !== 'function') return undefined;
                    const contentRight = r.right - px(style.paddingRight) - px(style.borderRightWidth);
                    return Math.round((range.getBoundingClientRect().right - contentRight) * 1000) / 1000 > 0;
                })();
                return { part, rank, drawn, width: round(r.width), need, cut, sliver: drawn && (r.bottom > c.bottom + 0.5 || r.top < c.top - 0.5) };
            }),
        }),
        badgesShown: [...option.querySelectorAll('.nuiget-badge')].filter(badge => visible(badge) && unclipped(badge, option)).length,
        // UX-P5.fix-47: a comfortable row's badges its slot wrapped away, a severity among them while another badge is drawn, and
        // the name's box against its floor (DS-ROW-5 badges dropped, names under floor; DS-ROW-6 severity dropped).
        ...(row.classList.contains('nuiget-row--compact') ? {} : (() => {
            const slotBadges = [...option.querySelectorAll('.nuiget-row-badges .nuiget-badge')].filter(visible);
            const dropped = slotBadges.filter(badge => clippedAway(badge));
            const drawn = slotBadges.length - dropped.length;
            return {
                badgesDropped: dropped.length,
                severityDropped: drawn > 0 ? dropped.filter(badge => /nuiget-badge--severity-/.test(badge.className)).length : 0,
                nameWidth: visible(name) ? round(rectOf(name).width) : null,
                nameFloor: px(getComputedStyle(option).getPropertyValue('--nuiget-row-name-floor')) || null,
                badgeMax: drawn > 0 ? round(Math.max(...slotBadges.filter(badge => !clippedAway(badge)).map(badge => rectOf(badge).width))) : null,
                // Follow-up 3: the slot is wider than its maximum (the line less the floor and the 8 before the slot) because a badge of
                // its, drawn or wrapped, is wider than that maximum (min-content); the name beside it may go under its floor.
                wideBadge: (() => {
                    const line = option.querySelector('.nuiget-row-line');
                    const slot = option.querySelector('.nuiget-row-badges');
                    const floor = px(getComputedStyle(option).getPropertyValue('--nuiget-row-name-floor'));
                    if (!line || !slot || !(floor > 0)) return false;
                    return rectOf(slot).width > rectOf(line).width - floor - 8 + 0.5;
                })(),
            };
        })()),
        badgeSlot: (() => {
            const slot = row.classList.contains('nuiget-row--compact') ? null : option.querySelector('.nuiget-row-badges');
            return slot && visible(slot) ? round(rectOf(slot).width) : null;
        })(),
        badgesClipped: [...option.querySelectorAll('.nuiget-row-line .nuiget-badge')].filter(badge => visible(badge) && !clippedAway(badge) && (crossesSlot(badge) || badge.getBoundingClientRect().right > badge.closest('.nuiget-row-line').getBoundingClientRect().right + 0.5)).length,
        // A compact row's band is the wrapper inset by the option's margin (DS-ROW-3, UX-P3.7a); a comfortable row's is the wrapper.
        actionsEnd: actions.length > 0 ? round((row.classList.contains('nuiget-row--compact') ? rectOf(option).right : rectOf(row).right) - Math.max(...actions.map(action => rectOf(action).right))) : undefined,
    };
});
const boxOf = el => { const r = rectOf(el); return { left: round(r.left), top: round(r.top), width: round(r.width), height: round(r.height) }; };
const chromeOf = selector => { const el = root.querySelector(selector); return visible(el) ? boxOf(el) : undefined; };
const chrome = rootTestId === 'nuiget-app'
    ? { 'main-header': chromeOf('[data-testid="main-header"]'), search: chromeOf('[data-testid="search-input"]'), 'tab-bar': chromeOf('[data-testid="tab-bar"]') }
    : { 'sidebar-header': chromeOf('.nuiget-sidebar-header') };
const firstListed = root.querySelector('[data-testid="installed-list"] .nuiget-row-option, [data-testid="updates-list"] .nuiget-row-option');
const firstRow = visible(firstListed) ? round(rectOf(firstListed.closest('.nuiget-row') ?? firstListed).top) : undefined;
// DS-OVERFLOW-2 over the section-header boxes of the Design System's overflow table (section 8), on rects in tenths.
const overflow = { containers: 0, collisions: [], outside: [], clipped: [], count: 0, badges: [] };
const note = (list, text) => { overflow.count++; if (list.length < 8) list.push(text); };
const extent = r => round(r.left) + '–' + round(r.right);
const overflowContainers = '[data-testid^="section-box-"]';
for (const container of shown(overflowContainers)) {
    overflow.containers++;
    const style = getComputedStyle(container);
    const r = rectOf(container);
    const left = r.left + px(style.borderLeftWidth) + px(style.paddingLeft);
    const right = r.right - px(style.borderRightWidth) - px(style.paddingRight);
    const children = [...container.children].filter(visible).filter(child => !['absolute', 'fixed'].includes(getComputedStyle(child).position));
    for (let i = 0; i < children.length; i++) {
        const a = rectOf(children[i]);
        for (let j = i + 1; j < children.length; j++) {
            const b = rectOf(children[j]);
            const area = Math.max(0, Math.min(round(a.right), round(b.right)) - Math.max(round(a.left), round(b.left))) * Math.max(0, Math.min(round(a.bottom), round(b.bottom)) - Math.max(round(a.top), round(b.top)));
            if (area > containment) note(overflow.collisions, label(container) + ' ' + label(children[i]) + ' × ' + label(children[j]));
        }
    }
    // UX-P5.fix-30 (design-advisor opening ruling DO 4): a badge clipped away by the pane floor's query is in the name, not the pixels.
    for (const child of new Set([...children, ...[...container.querySelectorAll('.nuiget-badge')].filter(visible).filter(badge => !clippedAway(badge))])) {
        const c = rectOf(child);
        if (round(c.left) < round(left) - containment || round(c.right) > round(right) + containment) note(overflow.outside, label(container) + ' ' + label(child) + ' ' + extent(c) + ' outside ' + round(left) + '–' + round(right));
    }
    if (/hidden|clip/.test(style.overflowX + ' ' + style.overflowY) && (container.scrollWidth > container.clientWidth || container.scrollHeight > container.clientHeight)) note(overflow.clipped, label(container));
}
overflow.badges = shown('[data-testid^="section-box-"] .nuiget-badge').filter(badge => !clippedAway(badge)).map(badge => {
    const box = badge.closest('[data-testid^="section-box-"]');
    return box.dataset.testid.replace(/^section-box-/, '') + ' "' + badgeLabel(badge) + '" ' + extent(rectOf(badge)) + ' (box right ' + round(rectOf(box).right) + ')';
});
// PF-2: the first transitive header after the last direct row, in one scroller.
const scrollerOf = el => { for (let a = el ? el.parentElement : null; a; a = a.parentElement) if (/auto|scroll/.test(getComputedStyle(a).overflowY)) return a; return null; };
const transitiveRow = root.querySelector('[data-testid="group-row-transitive"]');
const directRows = [...root.querySelectorAll('[data-testid="installed-list"] .nuiget-row:not([data-row-kind="group"]):not([data-row-kind="message"])')].filter(visible)
    .filter(row => !transitiveRow || (row.compareDocumentPosition(transitiveRow) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
// The P0.10 hook, else P9.fix-2's own selector: the same header box, which a tree from before the hook (the negative
// control's 80940aa) renders without the hook (UX-P0.17, D36).
const transitiveToggle = root.querySelector('[data-testid="section-header-transitive"]');
const transitiveBox = root.querySelector('[data-testid="section-box-transitive"]') ?? (transitiveToggle ? transitiveToggle.closest('.nuiget-section-header') : null);
const transitiveGap = directRows.length > 0 && visible(transitiveBox)
    ? { lastRowBottom: round(Math.max(...directRows.map(row => rectOf(row).bottom))), headerTop: round(rectOf(transitiveBox).top), sameScroller: scrollerOf(transitiveBox) === scrollerOf(directRows[directRows.length - 1]) }
    : undefined;
// PF-4: the primary toolbar button against its list's right edge.
// The list's right edge is its scroll port's: the listbox when it scrolls itself, else its scroller, else the listbox.
const edgePair = (button, list) => {
    const b = root.querySelector('[data-testid="' + button + '"]');
    const l = root.querySelector('[data-testid="' + list + '"]');
    if (!visible(b) || !visible(l)) return [];
    const port = /auto|scroll/.test(getComputedStyle(l).overflowY) ? l : scrollerOf(l) ?? l;
    return [{ list, button: round(rectOf(b).right), listRight: round(rectOf(port).right), listboxRight: round(rectOf(l).right) }];
};
const primaryEdges = [...edgePair('uninstall-selected-button', 'installed-list'), ...edgePair('update-all-button', 'updates-list')];
// MS-8: MainShell renders the Browse view in place of the Tabs root inside the list pane (MainShell.tsx:284), its idle
// status included (an empty state, no .nuiget-browse); if the tabs vanish and nothing takes their place, this is false.
const pane = rootTestId === 'nuiget-app' ? root.querySelector('.nuiget-main-list') : null;
const paneChildren = pane ? [...pane.children].filter(visible) : [];
const browsing = paneChildren.length > 0 && paneChildren.every(child => !child.classList.contains('nuiget-tabs'));
// DS-OVERFLOW-6: the document's sizes and the deepest element past the viewport that no scroller holds.
const doc = document.documentElement;
const depth = el => { let n = 0; for (let a = el; a; a = a.parentElement) n++; return n; };
// What clips an element below the document: an ancestor that does not let overflow show, on its containing-block chain
// (an absolutely placed element starts at its nearest positioned or transformed ancestor; with none, nothing holds it).
const belowDocument = a => a && a !== document.body && a !== document.documentElement;
const containingBlockOf = el => {
    for (let a = el.parentElement; belowDocument(a); a = a.parentElement) {
        const style = getComputedStyle(a);
        if (style.position !== 'static' || (style.transform && style.transform !== 'none')) return a;
    }
    return null;
};
const heldBelowDocument = el => {
    const position = getComputedStyle(el).position;
    if (position === 'fixed') return true;
    for (let a = position === 'absolute' ? containingBlockOf(el) : el.parentElement; belowDocument(a); a = a.parentElement) {
        const style = getComputedStyle(a);
        if (style.overflowY !== 'visible' || style.overflowX !== 'visible') return true;
    }
    return false;
};
let outside;
let past = 0;
if (doc.scrollHeight > doc.clientHeight || doc.scrollWidth > doc.clientWidth) {
    // The cheap rect test first; the computed-style walks only for the elements past the viewport.
    for (const el of document.body.querySelectorAll('*')) {
        const r = rectOf(el);
        if (r.width === 0 || r.height === 0 || (r.bottom <= doc.clientHeight + 0.5 && r.right <= doc.clientWidth + 0.5)) continue;
        if (heldBelowDocument(el)) continue;
        past++;
        if (visible(el) && (!outside || depth(el) > depth(outside))) outside = el;
    }
}
const documentOverflow = {
    clientWidth: doc.clientWidth, clientHeight: doc.clientHeight, scrollWidth: doc.scrollWidth, scrollHeight: doc.scrollHeight,
    outside: outside ? label(outside) + ' ' + round(rectOf(outside).left) + ',' + round(rectOf(outside).top) + ' ' + round(rectOf(outside).width) + '×' + round(rectOf(outside).height)
        : past > 0 ? 'none visible (' + past + ' past the viewport)' : undefined,
};
// UX-P0.13: the facts of the rules registered at the end of P0 (design-advisor ruling of 2026-10-24).
const opaque = colour => colour !== 'transparent' && !/^rgba\\(.*,\\s*0\\)$/.test(colour);
const edgesOf = el => { const r = rectOf(el); return { left: round(r.left), top: round(r.top), right: round(r.right), bottom: round(r.bottom) }; };
const titleFacts = (selector, inDocument = false) => {
    const el = (inDocument ? (dialog ?? document) : root).querySelector(selector);
    if (!visible(el)) return undefined;
    const style = getComputedStyle(el);
    return { fontSize: style.fontSize, fontWeight: style.fontWeight };
};
// The computed form of a --vscode-* colour; a probe element, removed at once.
const computedColour = name => {
    const probe = document.createElement('span');
    probe.style.color = 'var(' + name + ', transparent)';
    root.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
};
const focusBorder = computedColour('--vscode-focusBorder');
// DS-COLOR-5 speaks of the focus role, the colour compares strings: a role that resolves to focusBorder's colour in a
// theme (Light 2026's badge, button, link and verified; contrastActiveBorder in high contrast) is not focus paint. The
// focus ring is a solid outline; DS-FOCUS-4's hover and selection outlines are dashed and dotted (UX-P2.fix-1).
const FILLED_BY_ROLE = '.nuiget-badge, .nuiget-button, .nuiget-icon-button, a';
const LINED_BY_ROLE = '.nuiget-badge, .nuiget-row-check';
const paintsFocus = el => {
    const style = getComputedStyle(el);
    return (style.outlineStyle === 'solid' && px(style.outlineWidth) > 0 && style.outlineColor === focusBorder)
        || style.boxShadow.includes(focusBorder) || (style.backgroundColor === focusBorder && !el.matches(FILLED_BY_ROLE))
        || (!el.matches(LINED_BY_ROLE) && ['Top', 'Right', 'Bottom', 'Left'].some(side => px(style['border' + side + 'Width']) > 0 && style['border' + side + 'Color'] === focusBorder));
};
const FOCUS_COINCIDENT_ROLES = [['badge-bg', '--nuiget-color-badge-bg'], ['button-bg', '--nuiget-color-button-bg'], ['link', '--nuiget-color-link'], ['verified', '--nuiget-color-verified'], ['contrast-active-border', '--vscode-contrastActiveBorder']];
const focusCoincides = FOCUS_COINCIDENT_ROLES.filter(([, name]) => computedColour(name) === focusBorder).map(([label]) => label);
const checkOf = option => {
    const mark = option.querySelector('.nuiget-row-check');
    if (!visible(mark) || mark.classList.contains('nuiget-row-check--off') || mark.classList.contains('nuiget-row-check--reserved')) return undefined;
    const style = getComputedStyle(mark);
    return { fill: style.backgroundColor, border: style.borderTopColor };
};
// DS-ICON-3 fallback scope (UX-P7.4d): one img, or one tile holding one package glyph; the radius is the img's or the tile's.
const slotOf = (icon, slotRect) => {
    const children = [...icon.children];
    const tag = children.length === 1 ? children[0].tagName.toLowerCase() : '';
    const kind = children.length === 0 ? 'empty' : tag === 'img' ? 'img' : tag !== '' && children[0].classList.contains('nuiget-row-icon-tile') ? 'tile' : 'both';
    const img = kind === 'img' ? children[0] : null;
    const size = { w: round(slotRect.width), h: round(slotRect.height) };
    if (kind !== 'tile') return { kind, emptySrc: img !== null && (img.getAttribute('src') || '') === '', size };
    const tile = children[0];
    const tileRect = rectOf(tile);
    const tileStyle = getComputedStyle(tile);
    const glyphs = [...tile.children];
    const svg = glyphs.length === 1 && glyphs[0].tagName.toLowerCase() === 'svg' ? glyphs[0] : null;
    const glyphRect = svg ? rectOf(svg) : null;
    const glyphStyle = svg ? getComputedStyle(svg) : null;
    return {
        kind, emptySrc: false, size,
        tile: { w: round(tileRect.width), h: round(tileRect.height), left: round(tileRect.left - slotRect.left), top: round(tileRect.top - slotRect.top), radius: tileStyle.borderTopLeftRadius, bg: tileStyle.backgroundColor },
        glyph: svg ? { codicon: svg.getAttribute('data-codicon') || '', count: glyphs.length, w: round(glyphRect.width), h: round(glyphRect.height), dx: round(glyphRect.left + glyphRect.width / 2 - (tileRect.left + tileRect.width / 2)), dy: round(glyphRect.top + glyphRect.height / 2 - (tileRect.top + tileRect.height / 2)), colour: glyphStyle.color, outline: glyphStyle.outlineStyle } : undefined,
    };
};
const endRows = shown('.nuiget-row:not([data-row-kind="group"]):not([data-row-kind="message"])').map(row => {
    const option = row.querySelector('.nuiget-row-option') ?? row;
    const icon = option.querySelector('.nuiget-row-icon');
    const glyph = icon ? icon.querySelector('img, .nuiget-row-icon-tile') : null;
    const name = option.querySelector('.nuiget-row-name');
    const body = option.querySelector('.nuiget-row-body');
    const style = getComputedStyle(option);
    const list = row.closest('.nuiget-listbox');
    const focused = option === document.activeElement || option.contains(document.activeElement);
    const iconRect = visible(icon) ? rectOf(icon) : null;
    return {
        list: list && list.dataset.testid ? list.dataset.testid : '',
        compact: row.classList.contains('nuiget-row--compact'),
        // A compact row's band is the wrapper inset by the option's computed margin-inline (UX-P3.7a).
        band: row.classList.contains('nuiget-row--compact') ? (() => { const edges = edgesOf(row); return { ...edges, left: round(edges.left + px(style.marginLeft)), right: round(edges.right - px(style.marginRight)) }; })() : edgesOf(row),
        painted: opaque(style.backgroundColor) || (style.outlineStyle !== 'none' && px(style.outlineWidth) > 0) ? edgesOf(option) : undefined,
        state: option.getAttribute('aria-current') === 'true' ? 'current' : option.getAttribute('aria-selected') === 'true' ? 'selected' : focused ? 'focus' : row.matches(':hover') ? 'hover' : 'rest',
        icon: iconRect ? { left: round(iconRect.left), right: round(iconRect.right), w: round(iconRect.width), h: round(iconRect.height), centre: round(iconRect.top + iconRect.height / 2), radius: glyph ? getComputedStyle(glyph).borderTopLeftRadius : '', slot: slotOf(icon, iconRect) } : undefined,
        nameLeft: visible(name) ? round(rectOf(name).left) : undefined,
        textCentre: visible(body) ? round(rectOf(body).top + rectOf(body).height / 2) : undefined,
        lines: body ? [...body.children].filter(child => visible(child)).length : 0,
        actions: [...row.querySelectorAll('.nuiget-row-actions > *')].filter(visible).length,
        outline: { width: px(style.outlineWidth), style: style.outlineStyle, colour: style.outlineColor, offset: px(style.outlineOffset) },
        focused,
        background: style.backgroundColor,
        radius: style.borderRadius,
        lineWidth: Math.max(...[row, option].flatMap(el => { const own = getComputedStyle(el); return [px(own.borderTopWidth), px(own.borderBottomWidth)]; })),
        multi: Boolean(list) && list.getAttribute('aria-multiselectable') === 'true',
        listFocused: Boolean(list) && list.contains(document.activeElement),
        focusPainted: focused ? 0 : [row, ...row.querySelectorAll('*')].filter(el => visible(el) && paintsFocus(el)).length,
        check: checkOf(option),
        checkOff: visible(option.querySelector('.nuiget-row-check--off')),
        // UX-P3.12: a comfortable row's shown label badges against the name (DS-ROW-1's badge clause).
        badgeGaps: (() => {
            if (row.classList.contains('nuiget-row--compact') || !visible(name)) return undefined;
            // UX-P5.fix-47: drawn badges only, in the order they are drawn (a narrow pane puts the severity first).
            const pills = [...option.querySelectorAll('.nuiget-row-badges > *')].filter(visible).filter(el => !clippedAway(el)).map(rectOf).sort((a, b) => a.left - b.left);
            if (pills.length === 0) return undefined;
            return { name: round(pills[0].left - rectOf(name).right), pills: pills.slice(1).map((pill, index) => round(pill.left - pills[index].right)) };
        })(),
    };
});
const detailsHeaderEl = scope.querySelector('.nuiget-details-header');
const detailsTitleEl = scope.querySelector('.nuiget-details-title');
const detailsTab = scope.querySelector('[data-testid="package-details-panel"] [role="tab"]');
const detailsTabLabel = detailsTab ? union(leafRects(detailsTab)) : undefined;
const detailsTitleText = visible(detailsTitleEl) ? union(leafRects(detailsTitleEl)) : undefined;
// UX-P3.3b: DS-INSET-4 reads the header's computed padding, as its measurement column says (a leaf union carries the
// title's half-leading and the free space after it).
const paddingInsets = box => { const style = getComputedStyle(box); return { start: round(px(style.paddingLeft)), end: round(px(style.paddingRight)), top: round(px(style.paddingTop)), bottom: round(px(style.paddingBottom)) }; };
const detailsEmptyEl = scope.querySelector('[data-testid="package-details-panel"] [data-testid="details-empty"]');
const splitEl = scope.querySelector('.nuiget-main-split');
const sashEl = splitEl ? splitEl.querySelector(':scope > [role="separator"]') : null;
// UX-P3.9 (DS-DIVIDER-6, DS-COLOR-5 sash): every visible sash, read at rest; nothing is hovered or focused here.
// UX-P3.fix-9: the sidebar's shown sections (one pane has no sash).
const sidebarPanes = document.querySelector('[data-testid="nuiget-sidebar"]') ? [...document.querySelectorAll('.nuiget-sidebar-section')].filter(visible).length : undefined;
const sashes = [...scope.querySelectorAll('.nuiget-sash')].filter(visible).map(sash => {
    const box = rectOf(sash);
    const vertical = box.height >= box.width;
    const band = getComputedStyle(sash, '::before');
    const before = sash.previousElementSibling, after = sash.nextElementSibling;
    const gap = before && after && visible(before) && visible(after) ? round(vertical ? rectOf(after).left - rectOf(before).right : rectOf(after).top - rectOf(before).bottom) : undefined;
    // The hit clause (UX-P3.9, follow-up 1 DO 2): what the page shows at the points the rule names.
    const at = (x, y) => (typeof document.elementFromPoint === 'function' ? document.elementFromPoint(x, y) : null);
    const hits = [];
    const secondHits = [];
    const read = (name, x, y, ok) => { const el = at(x, y); hits.push({ name, hit: el ? label(el) : 'nothing', ok: Boolean(el) && ok(el) }); };
    const onSash = el => el.closest('.nuiget-sash') === sash;
    let lastRowGap;
    if (vertical) {
        const mid = box.top + box.height / 2;
        read('line -1', box.left - 1, mid, onSash);
        read('line +1', box.right + 1, mid, onSash);
        if (after && visible(after)) read('details content +3', rectOf(after).left + 20 + 3, mid, el => !onSash(el));
        const scroller = before ? [before, ...before.querySelectorAll('*')].find(el => visible(el) && /auto|scroll/.test(getComputedStyle(el).overflowY) && el.offsetWidth - el.clientWidth > 0) : undefined;
        if (scroller) { const r = rectOf(scroller); const bar = scroller.offsetWidth - scroller.clientWidth; read('list scrollbar', r.right - bar / 2, r.top + r.height / 2, el => el === scroller || (scroller.contains(el) && !onSash(el))); }
        // UX-P3.fix-9: 1 px either side of the line at the tab strip's and at a shown banner's mid height.
        const readSecond = (name, x, y) => { const el = at(x, y); secondHits.push({ name, hit: el ? label(el) : 'nothing', ok: Boolean(el) && onSash(el) }); };
        const heightOf = el => { const r = rectOf(el); const y = r.top + r.height / 2; return y > box.top && y < box.bottom ? y : undefined; };
        const tabBar = scope.querySelector('[data-testid="tab-bar"]');
        const tabY = tabBar && visible(tabBar) ? heightOf(tabBar) : undefined;
        if (tabY !== undefined) { readSecond('line -1 @tabs', box.left - 1, tabY); readSecond('line +1 @tabs', box.right + 1, tabY); }
        const banner = [...scope.querySelectorAll('.nuiget-banner')].find(el => visible(el) && heightOf(el) !== undefined);
        if (banner) { const y = heightOf(banner); readSecond('line -1 @banner', box.left - 1, y); readSecond('line +1 @banner', box.right + 1, y); }
    } else {
        const centre = box.left + box.width / 2;
        const readAt = (name, x, y, ok) => { read(name, x, y, ok); hits[hits.length - 1].at = { x: round(x), y: round(y) }; };
        readAt('line -1', centre, box.top - 1, onSash);
        readAt('line +1', centre, box.bottom + 1, onSash);
        const header = after ? after.querySelector('.nuiget-section-header') : null;
        if (header && visible(header)) readAt('header +3', centre, rectOf(header).top + 3, el => header.contains(el));
        const list = before ? before.querySelector('[role="listbox"], [role="tree"]') : null;
        const listBox = list ? rectOf(list) : null;
        const rows = before ? [...before.querySelectorAll('.nuiget-row-option')].filter(el => visible(el) && (!listBox || rectOf(el).bottom <= listBox.bottom + 0.5)) : [];
        const last = rows[rows.length - 1];
        // UX-P3.fix-19: each horizontal hit carries its point; the row's hit its rectangles; 3 px above the line is never the sash.
        if (last) {
            const r = rectOf(last);
            readAt('last row -3', centre, r.bottom - 3, el => last.contains(el) || el === last);
            Object.assign(hits[hits.length - 1], { rowTop: round(r.top), rowBottom: round(r.bottom), listBottom: listBox ? round(listBox.bottom) : undefined, lineTop: round(box.top), lineBottom: round(box.bottom) });
            lastRowGap = round(box.top - r.bottom);
        }
        readAt('pane -3', centre, box.top - 3, el => !onSash(el));
    }
    return { thickness: round(vertical ? box.width : box.height), background: getComputedStyle(sash).backgroundColor, hits, secondHits, lastRowGap, band: { width: round(px(vertical ? band.width : band.height)), background: band.backgroundColor, delay: band.transitionDelay }, gap, focused: document.activeElement === sash, outlineFocus: (() => { const own = getComputedStyle(sash); return own.outlineStyle === 'solid' && px(own.outlineWidth) > 0 && own.outlineColor === focusBorder; })() };
});
// UX-P3.fix-15: the main split's panes against the panel; a hidden pane or sash reads as absent.
const splitFit = splitEl && visible(splitEl) ? (() => {
    const style = getComputedStyle(splitEl);
    const listPane = splitEl.querySelector(':scope > .nuiget-main-list');
    const detailsPane = splitEl.querySelector(':scope > .nuiget-main-details');
    return { panel: round(splitEl.clientWidth), list: visible(listPane) ? round(rectOf(listPane).width) : undefined, details: visible(detailsPane) ? round(rectOf(detailsPane).width) : undefined, sash: visible(sashEl), listMin: px(style.getPropertyValue('--nuiget-list-pane-min')), detailsMin: px(style.getPropertyValue('--nuiget-details-pane-min')), line: px(style.getPropertyValue('--nuiget-line-width')) };
})() : undefined;
const splitFacts = splitEl && sashEl && visible(splitEl) ? (() => { const style = getComputedStyle(splitEl); return { width: round(splitEl.clientWidth), sash: round(sashEl.getBoundingClientRect().width), min: Number(sashEl.getAttribute('aria-valuemin')), max: Number(sashEl.getAttribute('aria-valuemax')), listMin: px(style.getPropertyValue('--nuiget-list-pane-min')), detailsMin: px(style.getPropertyValue('--nuiget-details-pane-min')) }; })() : undefined;
// The root and every scroll container outside a list, scrolled sideways (DS-OVERFLOW-1).
const sideways = [document.documentElement, ...scope.querySelectorAll('*')]
    .filter(el => el === document.documentElement || (/auto|scroll/.test(getComputedStyle(el).overflowX) && !el.closest('.nuiget-listbox')))
    .filter(el => el.scrollWidth > el.clientWidth + 0.5)
    .map(el => (el === document.documentElement ? 'document' : label(el)) + ' ' + el.scrollWidth + '>' + el.clientWidth);
// Every control of a toolbar, tab strip or details header reachable: visible and inside it, or hidden behind a visible
// control that opens a menu (DS-OVERFLOW-3).
const controlsIn = (kind, container) => {
    const r = edgesOf(container);
    const controls = [...container.querySelectorAll('button, select, input')];
    const menu = controls.some(control => visible(control) && control.hasAttribute('aria-haspopup'));
    const hidden = controls.filter(control => !visible(control)).length;
    const outside = controls.filter(control => {
        if (!visible(control)) return false;
        const c = edgesOf(control);
        return c.left < r.left || c.right > r.right || c.top < r.top || c.bottom > r.bottom;
    }).length;
    // UX-P3.fix-12: a glyph button's collapse, read against the container its query reads (the content box of .nuiget-tabs).
    const holderWidth = el => { const holder = el.closest('.nuiget-tabs'); if (!holder) return undefined; const s = getComputedStyle(holder); return round(holder.clientWidth - px(s.paddingLeft) - px(s.paddingRight)); };
    const collapsible = [...container.querySelectorAll('.nuiget-button')].filter(button => visible(button) && button.querySelector(':scope > .nuiget-button-icon')).map(button => {
        const icon = button.querySelector(':scope > .nuiget-button-icon');
        const text = button.querySelector(':scope > .nuiget-button-label');
        const svg = icon.querySelector('svg');
        const pane = holderWidth(button);
        const b = rectOf(button);
        const g = svg && visible(icon) && visible(svg) ? rectOf(svg) : undefined;
        // The collapse clips the label to a 1 px box; a label hidden outright would take the name with it (the glyph is aria-hidden).
        const labelRendered = !!text && visible(text);
        const labelShown = labelRendered && rectOf(text).width > 1 && rectOf(text).height > 1;
        return {
            pane,
            glyph: g ? { w: round(g.width), h: round(g.height), inside: g.left >= b.left && g.right <= b.right && g.top >= b.top && g.bottom <= b.bottom, dx: round((g.left + g.right) / 2 - (b.left + b.right) / 2), dy: round((g.top + g.bottom) / 2 - (b.top + b.bottom) / 2), dxRaw: Math.round(((g.left + g.right) / 2 - (b.left + b.right) / 2) * 1000) / 1000, dyRaw: Math.round(((g.top + g.bottom) / 2 - (b.top + b.bottom) / 2) * 1000) / 1000 } : undefined,
            labelShown,
            secondary: button.classList.contains('nuiget-button--secondary'),
            name: (labelRendered ? text.textContent : '').trim(),
        };
    });
    // UX-P3.fix-13: the tab strip's badges (a clipped badge keeps a 1 px box) and the labels an ellipsis cuts.
    const tabBadges = kind === 'tabs' ? {
        pane: holderWidth(container),
        badges: [...container.querySelectorAll('.nuiget-tab-count, .nuiget-tab-badge')].map(el => { const r = rectOf(el); return { w: round(r.width), h: round(r.height) }; }),
        labelsCut: [...container.querySelectorAll('.nuiget-tab-label')].filter(el => el.scrollWidth > el.clientWidth).length,
        // UX-P5.fix-31 (design-advisor opening ruling DO 1): the tabs, the width the strip needs for no label to be cut (its inline
        // padding plus each tab's width and its label's cut), and each tab's label and badge widths.
        tabs: container.querySelectorAll('.nuiget-tab').length,
        need: round(px(getComputedStyle(container).paddingLeft) + px(getComputedStyle(container).paddingRight) + [...container.querySelectorAll('.nuiget-tab')].reduce((sum, tab) => {
            const label = tab.querySelector('.nuiget-tab-label');
            return sum + rectOf(tab).width + (label ? Math.max(0, label.scrollWidth - label.clientWidth) : 0);
        }, 0)),
        perTab: [...container.querySelectorAll('.nuiget-tab')].map(tab => {
            const label = tab.querySelector('.nuiget-tab-label');
            return { label: label ? round(label.scrollWidth) : 0, badges: [...tab.querySelectorAll('.nuiget-tab-count, .nuiget-tab-badge')].map(el => round(rectOf(el).width)) };
        }),
    } : undefined;
    // UX-P3.fix-14: a button whose own box overflows has a cut label (a collapsed one keeps its glyph and a clipped label); the control rows.
    const toolbarFit = kind === 'toolbars' ? (() => {
        // UX-P5.8 (design-advisor follow-up 1): a control joins a line when its vertical centre is within 1 px of that line's, so a
        // 22 px icon button centred among 26 px buttons is on their line (DS-HEIGHT-8).
        const centres = [];
        for (const control of controls.filter(visible)) {
            const box = rectOf(control);
            const centre = (box.top + box.bottom) / 2;
            if (!centres.some(seen => Math.abs(seen - centre) <= 1)) centres.push(centre);
        }
        const cut = [...container.querySelectorAll('.nuiget-button')].filter(button => visible(button) && button.scrollWidth > button.clientWidth).map(button => button.dataset.testid || 'button');
        return { pane: holderWidth(container), cut, lines: centres.length };
    })() : undefined;
    return { container: kind, label: label(container), out: outside + (menu ? 0 : hidden), hidden, menu, total: controls.length, collapsible, tabBadges, toolbarFit };
};
const controlsOut = [
    ...shown('[data-testid="main-header"]').map(el => controlsIn('main-header', el)),
    ...shown('[data-testid="installed-toolbar"], [data-testid="updates-toolbar"]').map(el => controlsIn('toolbars', el)),
    ...shown('[data-testid="tab-bar"]').map(el => controlsIn('tabs', el)),
    ...shown('.nuiget-details-actions').map(el => controlsIn('details', el)),
];
const toolbarEl = scope.querySelector('[data-testid="installed-toolbar"], [data-testid="updates-toolbar"]');
const factLefts = shown('.nuiget-property-list')
    .map(block => [...block.querySelectorAll(':scope > .nuiget-property-value')].filter(visible).map(el => round(rectOf(el).left)))
    .filter(lefts => lefts.length > 1);
// UX-P3.12: per facts block, each term-value row's height, whether its value is one line, the gaps and pitches, the marks (DS-ALIGN-2).
const factRows = shown('.nuiget-property-list').map(block => {
    const children = [...block.children].filter(visible);
    const rows = [];
    for (let index = 0; index + 1 < children.length; index += 2) {
        const term = rectOf(children[index]);
        const value = children[index + 1];
        const box = rectOf(value);
        const lineHeight = px(getComputedStyle(value).lineHeight);
        const top = Math.min(term.top, box.top);
        rows.push({ top, bottom: Math.max(term.bottom, box.bottom), oneLine: box.height < lineHeight * 1.5, value: box, lineHeight, marks: [...value.querySelectorAll('svg')].filter(visible).map(rectOf) });
    }
    return {
        heights: rows.map(row => round(row.bottom - row.top)),
        oneLine: rows.map(row => row.oneLine),
        gaps: rows.slice(1).map((row, index) => round(row.top - rows[index].bottom)),
        pitches: rows.slice(1).map((row, index) => round(row.top - rows[index].top)),
        marks: rows.flatMap(row => row.marks.map(mark => ({ centre: round(mark.top + mark.height / 2), line: round(row.value.top + row.lineHeight / 2) }))),
    };
}).filter(block => block.heights.length > 0);
// The font families of the visible text other than the root's, code and README excepted (DS-TYPE-1).
const rootFont = getComputedStyle(scope).fontFamily;
const otherFonts = new Set();
const fontWalker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
for (let node = fontWalker.nextNode(); node; node = fontWalker.nextNode()) {
    const parent = node.parentElement;
    if (!node.textContent.trim() || !parent || !visible(parent) || parent.closest('code, pre, [data-testid="readme-content"], .nuiget-visually-hidden')) continue;
    const family = getComputedStyle(parent).fontFamily;
    if (family !== rootFont) otherFonts.add(family);
}
// UX-P1.1: the size and weight of the visible text outside the README (DS-TYPE-2, DS-TYPE-3).
const textStyles = [];
const styleWalker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
for (let node = styleWalker.nextNode(); node; node = styleWalker.nextNode()) {
    const parent = node.parentElement;
    if (!node.textContent.trim() || !parent || !visible(parent) || parent.closest('[data-testid="readme-content"], .nuiget-readme, .nuiget-visually-hidden')) continue;
    const style = getComputedStyle(parent);
    textStyles.push({ fontSize: px(style.fontSize), fontWeight: Number(style.fontWeight), header: Boolean(parent.closest('.nuiget-section-title')) });
}
const lookStyle = getComputedStyle(document.documentElement);
// A calc() token reads through a probe: its custom property comes back as text.
const lookValue = name => {
    const value = lookStyle.getPropertyValue(name).trim();
    if (!value.startsWith('calc(')) return value;
    const probe = document.createElement('span');
    probe.style.paddingLeft = 'var(' + name + ')';
    document.documentElement.appendChild(probe);
    const resolved = getComputedStyle(probe).paddingLeft;
    probe.remove();
    return resolved;
};
const lookTokens = Object.fromEntries(${JSON.stringify(LOOK_TOKENS)}.map(name => [name, lookValue(name)]));
const rootLine = px(getComputedStyle(root).lineHeight);
const metaText = shown('.nuiget-row-version, .nuiget-row-authors, .nuiget-row-meta, .nuiget-row-description').map(el => {
    const style = getComputedStyle(el);
    return { kind: el.classList.contains('nuiget-row-description') ? 'description' : 'meta', fontSize: px(style.fontSize), colour: style.color, fontWeight: style.fontWeight, authors: el.classList.contains('nuiget-row-authors'), selected: Boolean(el.closest('[aria-selected="true"], [aria-current="true"]')), hovered: Boolean(el.closest('.nuiget-row') && el.closest('.nuiget-row').matches(':hover')) };
});
// UX-P3.fix-17: a compact row's version collapsed behind the name (DS-ROW-5) is in the DOM at zero width; visible() drops it.
const collapsedVersions = shown('.nuiget-row--compact:not([data-row-kind="group"]):not([data-row-kind="message"])').flatMap(row => {
    const el = row.querySelector('.nuiget-row-version');
    if (!el || !el.isConnected) return [];
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0 || rect.width !== 0 || !(rect.height > 0)) return [];
    return [{ fontSize: px(style.fontSize), colour: style.color, selected: Boolean(el.closest('[aria-selected="true"], [aria-current="true"]')), hovered: row.matches(':hover') }];
});
const copyEnds = [
    ...shown('.nuiget-empty-text').map(el => ({ kind: 'empty', text: el.textContent.trim() })),
    ...shown('.nuiget-banner-text').map(el => ({ kind: 'banner', text: el.textContent.trim() })),
    ...shown('.nuiget-row-message').map(el => ({ kind: 'leaf', text: el.textContent.trim() })),
];
// DS-COPY-2 (UX-P3.3a): the labels of the details pane, the property terms and the header's labels.
const detailsPanel = document.querySelector('[data-testid="package-details-panel"]');
const detailsLabels = detailsPanel === null ? [] : [...detailsPanel.querySelectorAll('.nuiget-property-term, .nuiget-details-label')].filter(visible).map(el => el.textContent.trim());
// UX-P2.8b: the Installed cells. A role's colour is compared with its --vscode-* key as this document resolves it.
const resolveKey = (key, property) => {
    const probe = document.createElement('span');
    probe.style.setProperty(property === 'color' ? 'color' : 'background-color', 'var(' + key + ')');
    document.body.appendChild(probe);
    const resolved = getComputedStyle(probe)[property];
    probe.remove();
    return resolved;
};
const progressEl = shown('[data-testid="' + cellList + '-progress"]')[0];
// UX-P3.10 push C (design-advisor follow-up 4, C): a details or README cell loads in the details pane's tab panel; its skeleton,
// rows, content top and track are read there, never from the package list beside it.
const cellArea = cellList === 'details' || cellList === 'readme' ? document.querySelector('[data-testid="package-details-panel"] [role="tabpanel"]') : null;
const inCell = selector => (cellArea ? [...cellArea.querySelectorAll(selector)].filter(visible) : shown(selector));
const contentEl = inCell('.nuiget-skeleton-row, .nuiget-row, .nuiget-source-row')[0];
const stateCells = {
    testIds: [...new Set(shown('[data-testid]').map(el => el.dataset.testid))],
    // The sources dialog's rows are list items of their own (UX-P3.6).
    rows: inCell('.nuiget-row-option, .nuiget-source-row').length,
    disabledVersions: shown('.nuiget-row-option[aria-disabled="true"]').map(el => (el.querySelector('.nuiget-row-version')?.textContent || '').trim()),
    skeletonRows: inCell('.nuiget-skeleton-row').length,
    listBusy: scope.querySelector('[data-testid="' + cellList + '-list"]')?.getAttribute('aria-busy') === 'true',
    progressTop: progressEl ? rectOf(progressEl).top : undefined,
    contentTop: cellArea ? rectOf(cellArea).top : contentEl ? rectOf(contentEl).top : undefined,
    empties: shown('.nuiget-empty').map(el => {
        const style = getComputedStyle(el);
        const buttons = [...el.querySelectorAll('button')];
        return { textAlign: style.textAlign, paddingLeft: px(style.paddingLeft), paddingRight: px(style.paddingRight), paddingTop: px(style.paddingTop), paddingBottom: px(style.paddingBottom), inDetails: el.closest('.nuiget-main-details') ? true : undefined, gap: px(style.rowGap), buttons: buttons.length, buttonWidth: buttons[0] ? rectOf(buttons[0]).width : undefined, width: rectOf(el).width, dialogInset: el.closest('.nuiget-dialog') ? px(getComputedStyle(el.closest('.nuiget-dialog')).paddingLeft) : undefined };
    }),
    banners: shown('.nuiget-banner').map(el => ({
        severity: (el.className.match(/nuiget-banner--(\\w+)/) || [])[1] || '',
        glyphs: [...el.querySelectorAll('[data-codicon]')].map(glyph => glyph.dataset.codicon),
        buttons: el.querySelectorAll('button').length,
        text: (el.querySelector('.nuiget-banner-text')?.textContent || '').trim(),
    })),
    roles: ${JSON.stringify(ROLE_ELEMENTS)}.flatMap(entry => shown(entry.selector).map(el => ({ role: entry.role, key: entry.key, actual: getComputedStyle(el, entry.pseudo || null)[entry.property], expected: resolveKey(entry.key, entry.property) }))),
    // UX-P3.10 push A (DO 4): the facts of the new clauses; an error here is printed by them, never fatal to the collector.
    ...(() => {
        try {
            const boxOf = el => { const rect = rectOf(el); return { left: round(rect.left), width: round(rect.width) }; };
            const paneOf = el => el.closest('[data-testid^="section-box-"]') || root;
            return {
                progressBox: progressEl ? boxOf(progressEl) : undefined,
                paneBox: progressEl ? boxOf(cellArea || paneOf(progressEl)) : undefined,
                skeletonBars: shown('.nuiget-skeleton-row--compact').map(el => round(rectOf(el).left + px(getComputedStyle(el, '::after').left) - rectOf(paneOf(el)).left)),
                headerSpinners: shown('[data-testid^="section-header-"] .nuiget-spinner').length,
                headerSpinnerColours: shown('[data-testid^="section-header-"] .nuiget-spinner svg').map(svg => getComputedStyle(svg).color),
                headerChevronColours: shown('[data-testid^="section-header-"] .nuiget-section-chevron').map(el => getComputedStyle(el).color),
                busyRows: shown('.nuiget-row--busy').map(row => {
                    // The band is the option's box, not the wrapper's: a compact row's band is inset in the wrapper (UX-P5.fix-5).
                    const rowRect = rectOf(row.querySelector('.nuiget-row-option') || row);
                    const slot = row.querySelector('.nuiget-row-actions');
                    const glyph = row.querySelector('.nuiget-row-actions .nuiget-spinner svg');
                    const glyphRect = glyph ? rectOf(glyph) : undefined;
                    return {
                        testId: row.getAttribute('data-testid') || '',
                        ariaBusy: row.querySelector('.nuiget-row-option')?.getAttribute('aria-busy') === 'true',
                        glyph: glyphRect ? { w: round(glyphRect.width), h: round(glyphRect.height) } : undefined,
                        colour: glyph ? getComputedStyle(glyph).color : undefined,
                        slotEnd: slot ? round(rowRect.right - rectOf(slot).right) : undefined,
                        glyphEnd: glyphRect ? round(rowRect.right - glyphRect.right) : undefined,
                        centreDy: glyphRect ? round((glyphRect.top + glyphRect.height / 2) - (rowRect.top + rowRect.height / 2)) : undefined,
                        actions: slot ? slot.querySelectorAll('button').length : 0,
                        status: (row.querySelector('.nuiget-row-status')?.textContent || '').trim(),
                        // UX-P7.fix-12 (design-advisor opening ruling DO 3): read out only (a compact row), not drawn (wrapped past
                        // the facts line's one clipped line), whole (inside the line within 0.5 and its text no wider than its
                        // content box, read fractionally), else cut; no status element is none.
                        statusFit: (() => {
                            const status = row.querySelector('.nuiget-row-status');
                            if (!status) return 'none';
                            if (status.classList.contains('nuiget-visually-hidden')) return 'hidden';
                            // UX-P7.fix-13: the clip box is the parts span of a comfortable row, else the line (both markups).
                            const line = status.closest('.nuiget-row-parts, .nuiget-row-line') || status.parentElement;
                            const s = rectOf(status);
                            const l = rectOf(line);
                            if (s.top >= l.bottom - 0.5 || s.width <= 0.5) return 'gone';
                            const inside = s.left >= l.left - 0.5 && s.right <= l.right + 0.5 && s.top >= l.top - 0.5 && s.bottom <= l.bottom + 0.5;
                            const range = document.createRange();
                            range.selectNodeContents(status);
                            // Without a Range rect (jsdom has none) the reading is absent, as nameOverflow's is.
                            if (typeof range.getBoundingClientRect !== 'function') return undefined;
                            const style = getComputedStyle(status);
                            const contentRight = s.right - px(style.paddingRight) - px(style.borderRightWidth);
                            const over = Math.round((range.getBoundingClientRect().right - contentRight) * 1000) / 1000;
                            return inside && over <= 0 ? 'whole' : 'cut';
                        })(),
                        band: slot && slot.closest('.nuiget-row-actions--current') ? 'current' : slot && slot.closest('.nuiget-row-actions--selected') ? 'selected' : undefined,
                        listFocused: Boolean(slot && slot.closest('.nuiget-listbox:focus-within')),
                        multi: Boolean(slot && slot.closest('.nuiget-listbox[aria-multiselectable="true"]')),
                    };
                }),
                placeholderFit: (() => {
                    const input = document.querySelector('[data-testid="sidebar-search-input"], [data-testid="search-input"]');
                    if (input === null || !input.placeholder) return undefined;
                    const style = getComputedStyle(input);
                    const context = document.createElement('canvas').getContext('2d');
                    context.font = style.fontStyle + ' ' + style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
                    return { text: input.placeholder, width: round(context.measureText(input.placeholder).width), room: round(input.clientWidth - px(style.paddingLeft) - px(style.paddingRight)), main: input.dataset.testid === 'search-input', empty: input.value === '' };
                })(),
                // The first painted mark of every skeleton row in the details pane's tab panel, whatever its density: a comfortable
                // row's tile (::before), a compact row's bar (::after); from the pane's left (push D ruling, D 11).
                detailsSkeletonMarks: (() => {
                    const pane = document.querySelector('[data-testid="package-details-panel"]');
                    return cellArea && pane ? inCell('.nuiget-skeleton-row').map(el => round(rectOf(el).left + px(getComputedStyle(el, el.classList.contains('nuiget-skeleton-row--compact') ? '::after' : '::before').left) - rectOf(pane).left)) : [];
                })(),
                // UX-P5.fix-3 (design-advisor opening ruling of 2026-11-22, DO 2): the details tab panel's first block, on boxes.
                detailsPanelTop: (() => {
                    const panel = document.querySelector('[data-testid="package-details-panel"] [role="tabpanel"]');
                    const strip = document.querySelector('[data-testid="package-details-panel"] [role="tablist"]');
                    if (!panel || !strip || !visible(panel)) return undefined;
                    const first = [...panel.children].find(el => visible(el) && getComputedStyle(el).position !== 'absolute' && !el.classList.contains('nuiget-progress'));
                    if (!first) return undefined;
                    const style = getComputedStyle(first);
                    const panelTop = rectOf(panel).top;
                    return { first: round(rectOf(first).top + px(style.borderTopWidth) + px(style.paddingTop) - panelTop), underStrip: round(panelTop - rectOf(strip).bottom) };
                })(),
                // UX-P5.3c (design-advisor opening ruling DO 10): the Consolidate pane's Projects section, on boxes.
                detailsLead: (() => {
                    const section = document.querySelector('[data-testid="consolidate-projects"]');
                    const panel = section ? section.closest('[role="tabpanel"]') : null;
                    if (!section || !panel || !visible(section)) return undefined;
                    const caption = section.querySelector('h1, h2, h3, h4, h5, h6, [role="heading"]');
                    let next = (section.closest('.nuiget-details-lead') || section).nextElementSibling;
                    while (next && (!visible(next) || getComputedStyle(next).position === 'absolute' || next.classList.contains('nuiget-progress'))) next = next.nextElementSibling;
                    const nextStyle = next ? getComputedStyle(next) : null;
                    return {
                        caption: caption ? round(rectOf(caption).top - rectOf(panel).top) : null,
                        below: next && nextStyle ? round(rectOf(next).top + px(nextStyle.borderTopWidth) + px(nextStyle.paddingTop) - rectOf(section).bottom) : null,
                    };
                })(),
                // UX-P5.fix-19 (design-advisor opening ruling DO 1, architecture-advisor follow-up 1 DO 4): a details section's lists, each
                // visible value's left and its term's, one-row lists included.
                detailsSections: [...document.querySelectorAll('.nuiget-details-section')].filter(visible).map(section => {
                    const lists = [...section.querySelectorAll('.nuiget-property-list')].filter(visible);
                    const values = lists.flatMap(list => [...list.querySelectorAll('.nuiget-property-value')].filter(visible).map(dd => {
                        const dt = dd.previousElementSibling;
                        return { value: round(rectOf(dd).left), term: dt && visible(dt) ? round(rectOf(dt).left) : null };
                    }));
                    return { lists: lists.length, values };
                }).filter(entry => entry.lists >= 2),
                // UX-P5.fix-32 (design-advisor opening ruling DO 3): every visible list of the Details tab panel, the header's list left out.
                detailsPaneLists: (() => {
                    const panel = document.querySelector('[data-testid="package-details-panel"] [role="tabpanel"]');
                    const lists = panel ? [...panel.querySelectorAll('.nuiget-property-list')].filter(visible) : [];
                    const values = lists.flatMap(list => [...list.querySelectorAll('.nuiget-property-value')].filter(visible).map(dd => {
                        const dt = dd.previousElementSibling;
                        return { value: round(rectOf(dd).left), term: dt && visible(dt) ? round(rectOf(dt).left) : null };
                    }));
                    return { lists: lists.length, values };
                })(),
                // UX-P5.fix-42 (design-advisor opening ruling of 2026-12-01, DO 7): the details pane's version select.
                versionOptions: (() => {
                    const select = document.querySelector('[data-testid="version-selector"]');
                    if (!select) {
                        return null;
                    }
                    const options = [...select.options];
                    const showAll = options.filter(option => option.value === '');
                    return {
                        options: options.length,
                        unpinned: options.filter(option => option.value !== '' && !option.selected && !/\\((installed|in use)/.test(option.textContent)).length,
                        showAll: showAll.length,
                        showAllLast: showAll.length === 0 || options[options.length - 1].value === '',
                    };
                })(),
                // UX-P5.fix-9 (design-advisor opening ruling of 2026-11-27, DO 1): a dialog's check boxes and the add form's messages.
                dialogCheckLabels: [...document.querySelectorAll('.nuiget-dialog input[type="checkbox"]')].filter(box => visible(box) && !box.closest('.nuiget-source-row, .nuiget-multi-install')).map(box => {
                    const wrap = box.closest('label');
                    const label = wrap || (box.id ? document.querySelector('label[for="' + CSS.escape(box.id) + '"]') : null);
                    const described = (box.getAttribute('aria-describedby') || '').split(' ').filter(Boolean).map(id => document.getElementById(id)).filter(el => el !== null).map(el => el.textContent.trim());
                    const style = label ? getComputedStyle(label) : null;
                    return { label: label ? label.textContent.trim() : '', described, disabled: box.disabled || box.getAttribute('aria-disabled') === 'true', colour: style ? style.color : '', opacity: style ? style.opacity : '' };
                }),
                // UX-P5.fix-14 (design-advisor opening ruling DO 2): a source row's check box against its name's first line.
                sourceRows: shown('.nuiget-source-row').map(row => {
                    const box = row.querySelector('.nuiget-checkbox-input');
                    const name = row.querySelector('.nuiget-source-name');
                    if (!box || !name) return { name: '', delta: Number.NaN };
                    const lines = name.getClientRects();
                    const line = lines.length > 0 ? lines[0] : rectOf(name);
                    const b = rectOf(box);
                    return { name: name.textContent.trim(), delta: round((b.top + b.height / 2) - (line.top + line.height / 2)) };
                }),
                // UX-P5.fix-29 (design-advisor opening ruling DO 2): a banner's glyph against its sentence's first line, by a text range.
                bannerMarks: shown('.nuiget-banner').map(banner => {
                    const glyph = banner.querySelector('svg.nuiget-banner-icon');
                    const text = banner.querySelector('.nuiget-banner-text');
                    if (!glyph || !text) return { delta: Number.NaN, lines: 0, action: null };
                    const range = document.createRange();
                    range.selectNodeContents(text);
                    const rects = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
                    if (rects.length === 0) return { delta: Number.NaN, lines: 0, action: null };
                    const first = rects[0];
                    const g = rectOf(glyph);
                    const button = [...banner.querySelectorAll('button')].find(candidate => !text.contains(candidate));
                    const style = getComputedStyle(banner);
                    const box = rectOf(banner);
                    const contentCentre = (box.top + parseFloat(style.paddingTop) + box.top + box.height - parseFloat(style.paddingBottom)) / 2;
                    const action = button ? round((rectOf(button).top + rectOf(button).height / 2) - contentCentre) : null;
                    return { delta: round((g.top + g.height / 2) - (first.top + first.height / 2)), lines: new Set(rects.map(rect => Math.round(rect.top))).size, action };
                }),
                formMessages: (() => {
                    const panel = document.querySelector('[data-testid="add-source-panel"]');
                    const field = document.querySelector('[data-testid="add-source-url"]');
                    if (!panel || !field) return [];
                    return [...panel.querySelectorAll('.nuiget-banner')].filter(visible).map(banner => ({ start: round(rectOf(banner.querySelector('.nuiget-banner-icon') || banner).left - rectOf(field).left), pad: getComputedStyle(banner).padding }));
                })(),
                // UX-P5.2b (design-advisor opening ruling of 2026-11-27, DO 9): the details pane's advisory lines.
                detailsAdvisories: (() => {
                    const pane = document.querySelector('[data-testid="package-details-panel"]');
                    const lines = pane ? [...pane.querySelectorAll('.nuiget-details-vulnerability')].filter(visible).map(line => {
                        const glyph = line.querySelector('svg');
                        return { word: (line.textContent || '').trim().split(' ')[0], codicon: glyph ? glyph.getAttribute('data-codicon') : null, colour: glyph ? getComputedStyle(glyph).color : '' };
                    }) : [];
                    return { lines, colours: { error: computedColour('--nuiget-color-icon-error'), warning: computedColour('--nuiget-color-icon-warning'), info: computedColour('--nuiget-color-icon-info') } };
                })(),
                // UX-P5.fix-7 (design-advisor opening ruling of 2026-11-26, DO 5): each banner of the details facts, on boxes.
                detailsFactsBanner: (() => {
                    const pane = document.querySelector('[data-testid="package-details-panel"]');
                    if (!pane) return [];
                    return [...pane.querySelectorAll('.nuiget-details-info .nuiget-banner')].filter(visible).map(banner => {
                        const glyph = banner.querySelector('.nuiget-banner-icon');
                        const style = getComputedStyle(banner);
                        const info = banner.closest('.nuiget-details-info');
                        const infoStyle = getComputedStyle(info);
                        const contentTop = rectOf(info).top + px(infoStyle.borderTopWidth) + px(infoStyle.paddingTop);
                        // UX-P5.fix-7 (GOLDEN ruling 1, DO 4): the next block after the banner's wrapper (the banner itself when it has none).
                        // UX-P5.2b (design-advisor follow-up 1): the notice is one block, read from its last visible child, and the gaps
                        // inside it after the banner are inner.
                        const wrapper = banner.parentElement && banner.parentElement !== info ? banner.parentElement : banner;
                        let next = wrapper.nextElementSibling;
                        while (next && !visible(next)) next = next.nextElementSibling;
                        const parts = wrapper === banner ? [banner] : [...wrapper.children].filter(visible);
                        const from = parts.indexOf(banner);
                        const inner = parts.slice(from + 1).map((part, index) => round(rectOf(part).top - rectOf(parts[from + index]).bottom));
                        const last = parts[parts.length - 1] ?? banner;
                        return {
                            start: round(rectOf(glyph ?? banner).left - rectOf(pane).left), padStart: px(style.paddingLeft), padEnd: px(style.paddingRight),
                            top: round(rectOf(banner).top - contentTop), padTop: px(style.paddingTop), padBottom: px(style.paddingBottom),
                            below: next ? round(rectOf(next).top - rectOf(last).bottom) : null, inner,
                        };
                    });
                })(),
                // UX-P5.fix-40 (design-advisor opening ruling of 2026-11-30, DO 4): each banner that is a block of the sources dialog's body, on
                // content boxes: above from the previous in-flow block of the body (else the dialog's block before the body), below to the next.
                dialogBodyBanner: dialog ? [...dialog.querySelectorAll('.nuiget-sources > .nuiget-banner')].filter(el => el.closest('.nuiget-dialog') === dialog && visible(el)).map(banner => {
                    const inFlow = el => visible(el) && getComputedStyle(el).position !== 'absolute' && getComputedStyle(el).position !== 'fixed';
                    const contentTop = el => rectOf(el).top + px(getComputedStyle(el).borderTopWidth) + px(getComputedStyle(el).paddingTop);
                    const contentBottom = el => rectOf(el).bottom - px(getComputedStyle(el).borderBottomWidth) - px(getComputedStyle(el).paddingBottom);
                    const before = el => { let sibling = el ? el.previousElementSibling : null; while (sibling && !inFlow(sibling)) sibling = sibling.previousElementSibling; return sibling; };
                    let next = banner.nextElementSibling;
                    while (next && !inFlow(next)) next = next.nextElementSibling;
                    const previous = before(banner) ?? before(banner.closest('.nuiget-dialog-body'));
                    const style = getComputedStyle(banner);
                    return {
                        padTop: px(style.paddingTop), padBottom: px(style.paddingBottom),
                        above: previous ? round(contentTop(banner) - contentBottom(previous)) : null, below: next ? round(contentTop(next) - contentBottom(banner)) : null,
                    };
                }) : undefined,
                // UX-P4.fix-3 (DO 2a): the topmost dialog's title and text containers, the raw computed line height (px() reads normal as 0).
                dialogText: dialog ? [['title', '.nuiget-dialog-title'], ['description', '.nuiget-dialog-description'], ['body', '.nuiget-dialog-body'], ['option', '.nuiget-dialog-option']].flatMap(([part, selector]) => [...dialog.querySelectorAll(selector)].filter(el => el.closest('.nuiget-dialog') === dialog && visible(el)).map(el => ({ part, lineHeight: getComputedStyle(el).lineHeight }))) : undefined,
                // UX-P4.fix-5 (DO 1e): the topmost dialog's list items, never a lead or a covered dialog's.
                dialogListItems: dialog ? [...dialog.querySelectorAll('.nuiget-dialog-list > li')].filter(el => el.closest('.nuiget-dialog') === dialog && visible(el)).map(el => el.textContent.trim()) : undefined,
                // UX-P4.fix-14 (DO 2b): each list item's pieces by text range, whatever its markup: the words at whitespace, the first
                // word split after each dot; per piece its lines (distinct rounded tops) and summed width; per arrow whether it shares
                // the next word's line; the item's content-box width.
                dialogListLines: dialog ? [...dialog.querySelectorAll('.nuiget-dialog-list > li')].filter(el => el.closest('.nuiget-dialog') === dialog && visible(el)).map(el => {
                    const nodes = [];
                    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
                    let total = 0;
                    for (let node = walker.nextNode(); node; node = walker.nextNode()) { nodes.push({ node, start: total }); total += node.data.length; }
                    const text = nodes.map(entry => entry.node.data).join('');
                    const at = offset => { const found = nodes.filter(entry => entry.start <= offset).pop() || nodes[0]; return [found.node, Math.min(offset - found.start, found.node.data.length)]; };
                    const measure = (start, end) => {
                        const range = document.createRange();
                        range.setStart(...at(start));
                        range.setEnd(...at(end));
                        const rects = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
                        return { tops: [...new Set(rects.map(rect => Math.round(rect.top)))], width: round(rects.reduce((sum, rect) => sum + rect.width, 0)) };
                    };
                    const words = [...text.matchAll(/\\S+/g)].map(match => ({ word: match[0], start: match.index, end: match.index + match[0].length }));
                    const pieces = words.flatMap((word, index) => {
                        if (index > 0) return [{ text: word.word, start: word.start, end: word.end }];
                        const parts = word.word.match(/[^.]*\\.|[^.]+$/g) || [word.word];
                        let start = word.start;
                        return parts.map(part => { const piece = { text: part, start, end: start + part.length }; start += part.length; return piece; });
                    }).map(piece => { const read = measure(piece.start, piece.end); return { text: piece.text, lines: read.tops.length, width: read.width, tops: read.tops }; });
                    const arrows = words.flatMap((word, index) => {
                        const next = words[index + 1];
                        if (word.word !== '→' || next === undefined) return [];
                        const own = measure(word.start, word.end);
                        const after = measure(next.start, next.end);
                        return [{ sameLine: own.tops.length > 0 && after.tops.length > 0 && own.tops[own.tops.length - 1] === after.tops[0], width: round(own.width + after.width) }];
                    });
                    const style = getComputedStyle(el);
                    // The item's lines are its pieces' lines: a range over the whole item would also return the boxes of the
                    // elements it contains (an inline-block part's line box sits half a leading above its text).
                    const lines = new Set(pieces.flatMap(piece => piece.tops)).size;
                    return { text: text.trim(), width: round(rectOf(el).width - px(style.paddingLeft) - px(style.paddingRight)), lines, pieces: pieces.map(({ tops, ...piece }) => piece), arrows };
                }) : undefined,
                // UX-P5.fix-30 (design-advisor opening ruling DO 6, follow-up 1): a comfortable leaf's lines (its text's height over its line height) and its block space.
                mainLeaves: shown('.nuiget-row-message--comfortable').map(el => {
                    const range = document.createRange();
                    range.selectNodeContents(el);
                    const rects = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
                    const row = el.closest('.nuiget-row') || el;
                    const box = rectOf(row);
                    // The text's own height over its line height, as the compact collector counts: an inline box on another top is no line of
                    // its own (UX-P5.fix-30 follow-up 1; run 46282783462 read one line too many by distinct tops).
                    const lineHeight = px(getComputedStyle(el).lineHeight);
                    const lines = rects.length === 0 ? 0 : lineHeight > 0 ? Math.max(1, Math.round(range.getBoundingClientRect().height / lineHeight)) : 1;
                    const above = rects.length === 0 ? Number.NaN : round(Math.min(...rects.map(rect => rect.top)) - box.top);
                    const below = rects.length === 0 ? Number.NaN : round(box.bottom - Math.max(...rects.map(rect => rect.bottom)));
                    return { lines, height: round(box.height), lineHeight, minHeight: px(getComputedStyle(row).minBlockSize), above, below };
                }),
                // UX-P5.fix-30 (design-advisor opening ruling DO 5): the comfortable group rows' label badges against the pane floor.
                groupHeaders: (() => {
                    const rows = shown('.nuiget-row-group--comfortable');
                    const pane = rows.length > 0 ? rows[0].closest('.nuiget-listbox-root') : null;
                    let shownBadges = 0, clipped = 0, cut = 0, zeroWide = 0;
                    for (const row of rows) {
                        for (const badge of row.querySelectorAll('.nuiget-badge--label')) {
                            if (!visible(badge)) continue;
                            if (clippedAway(badge)) { clipped++; continue; }
                            shownBadges++;
                            if (badge.scrollWidth > badge.clientWidth) cut++;
                        }
                        const title = row.querySelector('.nuiget-section-title');
                        if (title && title.textContent.trim() !== '' && rectOf(title).width < 1) zeroWide++;
                    }
                    const paneWidth = pane ? round(rectOf(pane).width - px(getComputedStyle(pane).paddingLeft) - px(getComputedStyle(pane).paddingRight)) : 0;
                    return { pane: paneWidth, headers: rows.length, shown: shownBadges, clipped, cut, zeroWide };
                })(),
                messageLeaves: shown('.nuiget-row-message--compact').map(el => {
                    const range = document.createRange();
                    range.selectNodeContents(el);
                    // The text's own height over its line height: inline boxes on other baselines would count as lines of their own.
                    const lineHeight = px(getComputedStyle(el).lineHeight);
                    const lines = lineHeight > 0 ? Math.max(1, Math.round(range.getBoundingClientRect().height / lineHeight)) : 1;
                    return { lineHeight, height: round(rectOf(el.closest('.nuiget-row') || el).height), lines };
                }),
                // The text that names a disabled thing (design-advisor follow-up 1, F2): a check box or radio paints no text of its own,
                // so its label[for] or aria-labelledby element; any other disabled element with text, itself. Buttons stay out.
                disabledLabels: [...new Set(shown('[aria-disabled="true"], :disabled').filter(el => !el.closest('.nuiget-button, .nuiget-icon-button')).flatMap(el => {
                    const textless = el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio');
                    if (!textless) {
                        return el.textContent.trim() === '' ? [] : [el];
                    }
                    const named = [...(el.id ? document.querySelectorAll('label[for="' + CSS.escape(el.id) + '"]') : []), ...(el.getAttribute('aria-labelledby') || '').split(/\\s+/).filter(Boolean).map(id => document.getElementById(id))];
                    return named.filter(label => label !== null && visible(label));
                }))].map(el => {
                    const style = getComputedStyle(el);
                    return { label: el.textContent.trim().slice(0, 40), colour: style.color, opacity: style.opacity };
                }),
            };
        } catch (error) {
            return { clauseError: String(error) };
        }
    })(),
};
// UX-P3.2: the quick-search popup, when open.
const popupEl = shown('.nuiget-search-popup')[0];
const popup = popupEl ? {
    radius: getComputedStyle(popupEl).borderTopLeftRadius,
    layerTarget: lookValue('--nuiget-radius-layer'),
    optionRadii: [...popupEl.querySelectorAll('.nuiget-search-option:not(.nuiget-search-option--disabled)')].filter(visible).map(el => getComputedStyle(el).borderTopLeftRadius),
    rowTarget: lookValue('--nuiget-radius-popup-row'),
    rowHeightTarget: lookValue('--nuiget-row-height-compact'),
    optionHeights: [...popupEl.querySelectorAll('.nuiget-search-option')].filter(visible).map(el => round(rectOf(el).height)),
    groups: [...popupEl.querySelectorAll('[role="group"]')].map(group => { const style = getComputedStyle(group); return { width: px(style.borderTopWidth), style: style.borderTopStyle, colour: style.borderTopColor }; }),
    labels: [...popupEl.querySelectorAll('.nuiget-search-group-header')].filter(visible).map(el => { const style = getComputedStyle(el); return { transform: style.textTransform, size: px(style.fontSize), colour: style.color }; }),
    pickerBorder: resolveKey('--vscode-pickerGroup-border', 'color'),
    description: resolveKey('--vscode-descriptionForeground', 'color'),
} : undefined;
// UX-P3.5: the open dialog's layer, its backdrop and the elements that cast a shadow (DS-DIVIDER-2, DS-DIVIDER-5).
const layerEl = dialog && visible(dialog) ? dialog.closest('.nuiget-dialog-layer') : null;
const layers = layerEl ? (() => {
    const style = getComputedStyle(dialog);
    const footerEl = dialog.querySelector('.nuiget-dialog-footer');
    const footerStyle = footerEl ? getComputedStyle(footerEl) : null;
    const isLayer = el => el.classList.contains('nuiget-dialog') || el.classList.contains('nuiget-search-popup');
    // UX-P3.fix-6 (follow-up 2): exactly the DS-SCROLL-2 shadow on a list scrolled from its start; any other value stays an offender.
    const scrollShadow = computedColour('--nuiget-color-scroll-shadow') + ' 0px 6px 6px -6px inset';
    const isScrollShadow = el => el.classList.contains('nuiget-listbox') && el.scrollTop > 0 && getComputedStyle(el).boxShadow === scrollShadow;
    const cast = [...document.body.querySelectorAll('*')].filter(el => !isLayer(el) && getComputedStyle(el).boxShadow !== 'none' && visible(el));
    return {
        radius: style.borderTopLeftRadius,
        radiusTarget: lookValue('--nuiget-radius-layer'),
        boxShadow: style.boxShadow,
        shadowColour: computedColour('--nuiget-color-shadow'),
        shadowed: cast.filter(el => !isScrollShadow(el)).map(label),
        scrollShadows: cast.filter(isScrollShadow).map(label),
        scrim: getComputedStyle(layerEl).backgroundColor,
        surface: computedColour(root.dataset.testid === 'nuiget-sidebar' ? '--nuiget-color-bg-sidebar' : '--nuiget-color-bg'),
        footer: footerStyle ? { left: px(footerStyle.paddingLeft), right: px(footerStyle.paddingRight), top: px(footerStyle.paddingTop), bottom: px(footerStyle.paddingBottom) } : undefined,
    };
})() : undefined;
// UX-P0.14: the facts of the six rules registered with the theme dump (design-advisor ruling of 2026-10-24).
const activeEl = document.activeElement && document.activeElement !== document.body && document.activeElement !== document.documentElement ? document.activeElement : null;
const focusKind = el => {
    const role = el.getAttribute('role');
    if (role === 'option' || role === 'treeitem') return 'option';
    if (role === 'tab') return 'tab';
    if (role === 'checkbox' || (el.tagName === 'INPUT' && el.type === 'checkbox')) return 'checkbox';
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return 'input';
    if (el.tagName === 'SELECT') return 'select';
    // UX-P5.fix-20 (design-advisor DO 11): the header's own toggle, not an action icon button inside the header.
    if (el.tagName === 'BUTTON' && el.classList.contains('nuiget-section-toggle')) return 'header';
    if (el.tagName === 'BUTTON' && el.classList.contains('nuiget-icon-button')) return 'icon-button';
    if (el.tagName === 'BUTTON') return 'button';
    // UX-P4.4 (design-advisor ruling of 2026-11-17, DO 13): a link and a list's empty slot ring at the inside offset.
    if (el.tagName === 'A' && el.hasAttribute('href')) return 'link';
    if (el.classList.contains('nuiget-listbox-empty')) return 'empty';
    return 'other';
};
let focus;
if (activeEl) {
    const style = getComputedStyle(activeEl);
    const headerBox = activeEl.closest('[data-variant]');
    // A focused empty slot's band is its list's box, which the slot must fill (UX-P4.4, GOLDEN ruling DO 2).
    const bandEl = activeEl.closest('.nuiget-row') || (activeEl.classList.contains('nuiget-listbox-empty') ? activeEl.closest('.nuiget-listbox-root') : null);
    focus = {
        kind: focusKind(activeEl), label: label(activeEl),
        outline: { width: px(style.outlineWidth), style: style.outlineStyle, colour: style.outlineColor, offset: px(style.outlineOffset) },
        variant: headerBox ? headerBox.dataset.variant || '' : '', box: edgesOf(activeEl), band: bandEl ? edgesOf(bandEl) : undefined,
        // A layer's roots as LAYER_SELECTOR (a11y.ts) names them; a page script cannot import it.
        inLayer: activeEl.closest('.nuiget-dialog, [role="dialog"], [role="alertdialog"]') !== null,
        invalid: activeEl.getAttribute('aria-invalid') === 'true',
        borderColour: style.borderTopColor,
    };
}
const disabled = [...new Set([...scope.querySelectorAll('[aria-disabled="true"]'), ...scope.querySelectorAll('button:disabled')])].filter(visible).map(el => {
    const ids = (el.getAttribute('aria-describedby') || '').split(/\\s+/).filter(Boolean);
    const described = ids.map(id => { const target = document.getElementById(id); return target ? target.textContent.trim() : ''; }).join(' ').trim();
    return { label: label(el), reason: described || (el.getAttribute('title') || '').trim() };
});
const unselectable = shown('.nuiget-row-check--off').map(check => {
    const option = check.closest('.nuiget-row-option');
    const row = option.closest('.nuiget-row');
    let group = row.previousElementSibling;
    while (group && group.getAttribute('data-row-kind') !== 'group') group = group.previousElementSibling;
    const transitive = /^group-row-transitive/.test(group?.dataset.testid || '');
    return { label: label(option), status: (option.querySelector('.nuiget-row-status')?.textContent || '').trim(), transitive };
});
const endOfP0 = {
    rows: endRows,
    listSelection: { active: computedColour('--vscode-list-activeSelectionBackground'), inactive: computedColour('--vscode-list-inactiveSelectionBackground') },
    focusCoincides,
    buttonSecondary: { hover: computedColour('--nuiget-color-button-secondary-hover-bg'), rest: computedColour('--nuiget-color-button-secondary-bg') },
    iconColours: { icon: computedColour('--nuiget-color-icon'), active: computedColour('--nuiget-color-list-active-icon'), disabled: computedColour('--nuiget-color-fg-disabled'), warning: computedColour('--nuiget-color-icon-warning'), hoverBg: computedColour('--nuiget-color-toolbar-hover-bg'), tile: computedColour('--nuiget-color-icon-tile') },
    tabColours: { active: computedColour('--nuiget-color-tab-active-fg'), inactive: computedColour('--nuiget-color-tab-inactive-fg'), indicator: computedColour('--nuiget-color-tab-indicator') },
    actionRadius: getComputedStyle(root).getPropertyValue('--nuiget-radius-action').trim(),
    contrastBorder: computedColour('--vscode-contrastBorder'),
    uppercaseHeaders: document.documentElement.hasAttribute('data-uppercase-headers'),
    titles: { panel: titleFacts('.nuiget-main-title'), details: titleFacts('.nuiget-details-title'), dialog: titleFacts('.nuiget-dialog-title', true) },
    headings: shown('h1, h2, h3, h4').filter(el => !el.closest('[data-testid="readme-content"]')).map(el => ({ tag: el.tagName.toLowerCase(), weight: getComputedStyle(el).fontWeight, sectionTitle: el.classList.contains('nuiget-section-heading') })),
    dividers: {
        key: computedColour('--vscode-settings-headerBorder'),
        header: visible(header) ? getComputedStyle(header).borderBottomColor : undefined,
        tabStrips: shown('.nuiget-tablist').map(el => getComputedStyle(el).borderBottomColor),
        groupLines: shown('.nuiget-row-group--divided').map(el => getComputedStyle(el, '::before').borderTopColor),
    },
    listPaneWidth: pane && visible(pane) ? round(rectOf(pane).width) : undefined,
    detailsHeader: visible(detailsHeaderEl) ? { insets: paddingInsets(detailsHeaderEl), titleLeft: detailsTitleText ? round(detailsTitleText.left) : undefined, tabLabelLeft: detailsTabLabel ? round(detailsTabLabel.left) : undefined } : undefined,
    sideways,
    controlsOut,
    // Both integers, so a fractional pane width cannot read as an overflow (DS-OVERFLOW-5).
    minContent: { toolbar: visible(toolbarEl) ? { scroll: toolbarEl.scrollWidth, client: toolbarEl.clientWidth } : undefined, header: visible(detailsHeaderEl) ? { scroll: detailsHeaderEl.scrollWidth, client: detailsHeaderEl.clientWidth } : undefined },
    detailsEmpty: visible(detailsEmptyEl) ? { top: round(px(getComputedStyle(detailsEmptyEl).paddingTop)) } : undefined,
    split: splitFacts,
    splitFit,
    sashes,
    sidebarPanes,
    factLefts,
    factRows,
    fonts: { root: rootFont, others: [...otherFonts] },
    textStyles,
    // UX-P4.6: a README heading is marked with its source level; its tag follows the pane's outline.
    readmeHeadings: shown('.nuiget-readme [data-level]').map(el => px(getComputedStyle(el).fontSize)),
    verifiedMarks: shown('[data-codicon="verified-filled"]').map(el => { const box = rectOf(el); return { w: round(box.width), h: round(box.height), colour: getComputedStyle(el).color }; }),
    verifiedForeground: rootVars.getPropertyValue('--vscode-extensionIcon-verifiedForeground').trim(),
    dataLook: document.documentElement.dataset.look,
    lookTokens,
    rootLineHeight: rootLine > 0 ? round(rootLine) : undefined,
    compactLineHeights: shown('.nuiget-row--compact').map(el => round(px(getComputedStyle(el).lineHeight))),
    metaText,
    collapsedVersions,
    descriptionForeground: rootVars.getPropertyValue('--vscode-descriptionForeground').trim(),
    listHoverForeground: resolveKey('--vscode-list-hoverForeground', 'color'),
    copyEnds,
    detailsLabels,
    stateCells,
    popup,
    layers,
    focus,
    focusColours: {
        focusBorder: rootVars.getPropertyValue('--vscode-focusBorder').trim(),
        listFocusOutline: rootVars.getPropertyValue('--vscode-list-focusOutline').trim(),
        contrastActiveBorder: rootVars.getPropertyValue('--vscode-contrastActiveBorder').trim(),
        // UX-P5.fix-14: the resolved inputValidation.errorBorder a focused invalid field's border and ring read (DS-FOCUS-1 invalid-field).
        inputErrorBorder: computedColour('--nuiget-color-input-error-border'),
    },
    disabled,
    unselectable,
};
// UX-P0.13 helper 8: every element under the root with a test id, read as the artboard export reads its panel
// (zz-artboards.ui.test.ts, SPEC): document order, a repeated id numbered #2, #3, rects relative to the root. The instance in
// the current row is flagged, never re-keyed (UX-P3.fix-1); read without a visibility filter: a row action is hidden by DS-ROW-4.
const rootBox = root.getBoundingClientRect();
const testIds = {};
for (const el of root.querySelectorAll('[data-testid]')) {
    // A row's wrapper is presentational: the option is the band the spec draws (UX-P2.2, UX-P2.8a).
    const box = /^package-row-/.test(el.dataset.testid) ? el.querySelector('.nuiget-row-option') || el : el;
    const r = box.getBoundingClientRect();
    const s = getComputedStyle(box);
    let key = el.dataset.testid;
    for (let n = 2; key in testIds; n++) key = el.dataset.testid + '#' + n;
    testIds[key] = {
        rect: { x: round(r.left - rootBox.left), y: round(r.top - rootBox.top), w: round(r.width), h: round(r.height) },
        inset: round(r.left - rootBox.left + px(s.borderLeftWidth) + px(s.paddingLeft)),
        padding: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].join(' '),
        gap: [s.rowGap, s.columnGap].join(' '),
        ...(el.closest('[data-testid^="package-row-"]')?.querySelector('.nuiget-row-option')?.getAttribute('aria-current') === 'true' ? { current: true } : {}),
    };
}
// UX-P0.22 (DS-SCROLL-1): every visible element with a vertical scrollbar, the root's scrollbar-color and the slider token.
// The whole body: a Dialog is portaled out of the root and scrolls itself.
const backdrop = el => { for (let at = el; at; at = at.parentElement) { const colour = getComputedStyle(at).backgroundColor; if (opaque(colour)) return colour; } return ''; };
const scrollers = [];
for (const el of document.body.querySelectorAll('*')) {
    const s = getComputedStyle(el);
    if (!visible(el) || !/auto|scroll/.test(s.overflowY) || el.scrollHeight <= el.clientHeight + 1 || el.clientHeight === 0) continue;
    const r = rectOf(el);
    scrollers.push({
        label: label(el), left: round(r.left), top: round(r.top), width: round(r.width), height: round(r.height), right: round(r.right - px(s.borderRightWidth)),
        size: round(el.offsetWidth - el.clientWidth - px(s.borderLeftWidth) - px(s.borderRightWidth)), thumb: round(el.clientHeight * el.clientHeight / el.scrollHeight), backdrop: backdrop(el),
        // UX-P3.9 (DS-SCROLL-2): the scroll position and the shadow the scroller paints (UX-P3.fix-6). The root's ::after is still read
        // as a guard: an overlay that came back would print in DS-SCROLL-2's line and fail it (follow-up 2, non-blocking 2).
        scrollTop: round(el.scrollTop), shadow: [s.boxShadow, el.parentElement && el.parentElement.classList.contains('nuiget-listbox-root') ? getComputedStyle(el.parentElement, '::after').boxShadow : ''].filter(shadow => shadow && shadow !== 'none').join(' / ') || 'none',
    });
}
const rootStyle = getComputedStyle(document.documentElement);
const scrollbar = { rootColor: rootStyle.scrollbarColor || '', slider: rootStyle.getPropertyValue('--nuiget-color-scrollbar').trim(), scrollers, shadowColour: computedColour('--nuiget-color-scroll-shadow') };
// UX-P5.fix-50 (design-advisor follow-up 1 of the P5 phase gate): the scrollTop of the list the cell shows, the Updates tree as the Installed
// one; with both mounted, the one that is shown.
const shownListScrollTop = () => {
    const lists = ['installed-list', 'updates-list'].map(id => scope.querySelector('[data-testid="' + id + '"]')).filter(Boolean);
    const shown = lists.find(list => visible(list)) ?? lists[0];
    return shown ? shown.scrollTop : 0;
};
return { root: true, height: round(rootBox.height), slots, classicBadges, flatList: Boolean(scope.querySelector('[role="listbox"]')) && !scope.querySelector('[role="tree"]'), listScrollTop: round(shownListScrollTop()), examined, offRamp, offRampCount, blockGaps, sections, toolbars, mainHeader: mainHeaderInsets(), sidebarHeader: sidebarHeader ? rowInsets(sidebarHeader) : undefined, mainLefts, mainRegionLeft, details, sidebar, heights, centring, rowBadges, detailsButtons, width, dpr: window.devicePixelRatio, documentWidth: document.documentElement.getBoundingClientRect().width, rows, chrome, firstRow, overflow, transitiveGap, primaryEdges, browsing, documentOverflow, endOfP0, testIds, scrollbar };
`;

// ---- the workbench of the same run (helper 3's parity) --------------------------------------------------------------

/** The workbench controls the Design System's heights stand for (plan row UX-P0.11), with the selectors to try in order. */
export const WORKBENCH_WIDGETS = {
    extensionsRow: ['.extensions-viewlet .monaco-list-row'],
    extensionsSearch: ['.extensions-viewlet .suggest-input-container', '.extensions-viewlet .monaco-inputbox'],
    paneHeader: ['.part.sidebar .pane-header'],
    extensionNavbar: ['.extension-editor .navbar'],
    settingsSelect: ['.settings-editor .setting-item-control .monaco-select-box'],
    settingsInput: ['.settings-editor .setting-item-control .monaco-inputbox'],
    settingsButton: ['.settings-editor .setting-list-addButton', '.settings-editor .setting-item-control .monaco-button', '.settings-editor .monaco-text-button'],
    editorTabs: ['.part.editor .title.tabs', '.part.editor .tabs-and-actions-container'],
    quickInputBox: ['.quick-input-widget .quick-input-box .monaco-inputbox'],
    quickInputRow: ['.quick-input-widget .quick-input-list .monaco-list-row'],
} as const;

export type WorkbenchWidget = keyof typeof WORKBENCH_WIDGETS;

/** One workbench control as `MEASURE_WIDGETS` returns it; `null` when no selector matched a visible element. */
export interface WidgetMeasure {
    selector: string;
    height: number;
    width: number;
    fontSize: string;
    lineHeight: string;
    padding: string;
    radius: string;
}

/** The heights of the workbench controls, by name; absent when not measured. */
export type WorkbenchHeights = Partial<Record<WorkbenchWidget, number>>;

/**
 * Runs in the workbench (top) document: `arguments[0]` is a list of `[name, selectors]`. Returns, per name, the first
 * visible element's `WidgetMeasure`, or `null`.
 */
export const MEASURE_WIDGETS = `
const [specs] = arguments;
const round = n => Math.round(n * 10) / 10;
const visible = el => {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
};
const out = {};
for (const [name, selectors] of specs) {
    out[name] = null;
    for (const selector of selectors) {
        const el = [...document.querySelectorAll(selector)].find(visible);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        out[name] = { selector, height: round(rect.height), width: round(rect.width), fontSize: style.fontSize, lineHeight: style.lineHeight, padding: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].join(' '), radius: style.borderTopLeftRadius };
        break;
    }
}
return out;
`;

/** A workbench element's box and paint as `MEASURE_LOOK` returns it (the exemplar's states and widths, UX-P0.14). */
export interface LookMeasure {
    selector: string;
    classes: string;
    rect: { x: number; y: number; w: number; h: number };
    background: string;
    color: string;
    outline: string;
    outlineOffset: string;
    boxShadow: string;
    border: string;
    radius: string;
    opacity: string;
    /** `scrollWidth > clientWidth`: the element's content overflows it sideways. */
    overflowsX: boolean;
    fontSize: string;
    fontWeight: string;
    textTransform: string;
    lineHeight: string;
    padding: string;
    /** `width style colour` of the bottom border (a tab's indicator). */
    borderBottom: string;
    /** The `::before` and `::after` boxes when they render (`content` other than none): an indicator drawn by a pseudo-element. */
    pseudo: Partial<Record<'before' | 'after', { height: string; width: string; background: string; borderBottom: string; bottom: string }>>;
}

/**
 * Runs in the workbench (top) document: `arguments[0]` is a list of `[name, selectors]`, `arguments[1]` an optional
 * index into the visible matches (default 0). Returns, per name, the visible element's `LookMeasure`, or `null`.
 */
export const MEASURE_LOOK = `
const [specs, index] = arguments;
const round = n => Math.round(n * 10) / 10;
const visible = el => {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
};
const out = {};
for (const [name, selectors] of specs) {
    out[name] = null;
    for (const selector of selectors) {
        const el = [...document.querySelectorAll(selector)].filter(visible)[index || 0];
        if (!el) continue;
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        out[name] = {
            selector,
            classes: typeof el.className === 'string' ? el.className : '',
            rect: { x: round(r.left), y: round(r.top), w: round(r.width), h: round(r.height) },
            background: s.backgroundColor, color: s.color,
            outline: [s.outlineWidth, s.outlineStyle, s.outlineColor].join(' '), outlineOffset: s.outlineOffset,
            boxShadow: s.boxShadow,
            border: [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].join(' ') + ' ' + s.borderTopStyle + ' ' + s.borderTopColor,
            radius: s.borderTopLeftRadius, opacity: s.opacity,
            overflowsX: el.scrollWidth > el.clientWidth,
            fontSize: s.fontSize, fontWeight: s.fontWeight, textTransform: s.textTransform, lineHeight: s.lineHeight,
            padding: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].join(' '),
            borderBottom: [s.borderBottomWidth, s.borderBottomStyle, s.borderBottomColor].join(' '),
            pseudo: {},
        };
        for (const which of ['before', 'after']) {
            const p = getComputedStyle(el, '::' + which);
            if (p && p.content && p.content !== 'none' && p.content !== 'normal') {
                out[name].pseudo[which] = { height: p.height, width: p.width, background: p.backgroundColor, borderBottom: [p.borderBottomWidth, p.borderBottomStyle, p.borderBottomColor].join(' '), bottom: p.bottom };
            }
        }
        break;
    }
}
return out;
`;

// ---- the rules over a collected layout ------------------------------------------------------------------------------

const near = (a: number, b: number, tolerance: number): boolean => Math.abs(a - b) <= tolerance;
const tenth = (n: number): number => Math.round(n * 10) / 10;
const insetText = (insets: Insets): string => `${insets.start}/${insets.end} ${insets.top}/${insets.bottom}`;
const NOT_MEASURABLE = 'not measurable';

/** The sidebar's start insets per look (DS-INSET-1): section titles and row names, and the header row. */
const SIDEBAR_INSETS = { modern: { content: 28, header: 8 }, classic: { content: 20, header: 20 } } as const;

/** DS-INSET-2's values where the rule sets them (main panel 16/16, toolbar 4 above and below, sidebar header per look); elsewhere symmetry alone. */
interface InsetTarget {
    startEnd?: number;
    topBottom?: number;
    /** A sidebar pane header: equal top and bottom only; its start is DS-INSET-1's and its end DS-INSET-3 (b)'s (UX-P3.7a). */
    verticalOnly?: boolean;
}

function insetTarget(scope: Scope, box: string, variant: string, look: 'modern' | 'classic'): InsetTarget {
    if (scope === 'toolbars') {
        return { startEnd: MAIN_INSET, topBottom: 4 };
    }
    if (scope === 'main-header' || (scope === 'headers' && variant === 'group')) {
        return { startEnd: MAIN_INSET };
    }
    if (scope === 'sidebar' && box === 'sidebar-header') {
        return { startEnd: SIDEBAR_INSETS[look].header, topBottom: 4 };
    }
    if (scope === 'sidebar' && variant === 'pane') {
        return { verticalOnly: true };
    }
    return {};
}

function meetsInset(insets: Insets, target: InsetTarget, tolerance: number): boolean {
    const symmetric = (target.verticalOnly === true || near(insets.start, insets.end, tolerance)) && near(insets.top, insets.bottom, tolerance);
    const startEnd = target.startEnd === undefined || (near(insets.start, target.startEnd, tolerance) && near(insets.end, target.startEnd, tolerance));
    const topBottom = target.topBottom === undefined || (near(insets.top, target.topBottom, tolerance) && near(insets.bottom, target.topBottom, tolerance));
    return symmetric && startEnd && topBottom;
}

/** `22 ×4, 23`: each distinct value once, with its count when it repeats, numbers in ascending order. */
function tally(values: ReadonlyArray<number | string>): string {
    const counts = new Map<number | string, number>();
    for (const value of [...values].sort((a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b))))) {
        counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return [...counts].map(([value, count]) => (count > 1 ? `${value} ×${count}` : `${value}`)).join(', ');
}

/**
 * A set of heights against a Design System value and, for a parity rule, the workbench's own control: the exemplar's
 * (`docs/design/workbench/<look>.json`, the `ui` lane on VS Code 1.140.0) in every lane; a lane's own workbench that
 * differs is printed beside it as information, never a pass condition (UX-P2.fix-2: the 1.90.0 floor's button is 24).
 */
function heightCheck(label: string, values: readonly number[], target: number, tolerance: number, parity?: { widget: WorkbenchWidget; workbench: WorkbenchHeights; lane?: WorkbenchHeights }): { text: string; pass: boolean } {
    const workbench = parity === undefined ? undefined : parity.workbench[parity.widget];
    const lane = parity?.lane?.[parity.widget];
    const laneNote = lane === undefined || lane === workbench ? '' : `, lane ${lane}`;
    const against = parity === undefined ? `target ${target}` : `target ${target}, workbench ${workbench ?? 'absent'}${laneNote}`;
    const onTarget = values.every(value => near(value, target, tolerance));
    const onWorkbench = parity === undefined || (workbench !== undefined && values.every(value => near(value, workbench, TOLERANCES.parity)));
    return { text: `${label}${label ? ' ' : ''}${tally(values)} (${against})`, pass: onTarget && onWorkbench };
}

/** Computed styles that differ from the ones a rule sets: `font 13px ×2; padding 0px 12px 0px 12px ×2`. */
function offStyles<T extends object>(items: readonly T[], expected: Readonly<Partial<Record<keyof T & string, string>>>): string[] {
    return (Object.entries(expected) as Array<[keyof T & string, string]>).flatMap(([key, value]) => {
        const off = items.map(item => String(item[key])).filter(actual => actual !== value);
        return off.length === 0 ? [] : [`${key} ${tally(off)} (target ${value})`];
    });
}

/** A colour as `[r, g, b, a]` from `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()` or `rgba()`; undefined otherwise. */
export function parseColour(text: string): [number, number, number, number] | undefined {
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(text.trim());
    if (hex) {
        const digits = hex[1].length === 3 ? [...hex[1]].map(digit => digit + digit).join('') : hex[1];
        const [r, g, b, a = 255] = (digits.match(/../g) ?? []).map(pair => Number.parseInt(pair, 16));
        return [r, g, b, Math.round((a / 255) * 100) / 100];
    }
    const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/.exec(text.trim());
    return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Math.round(Number(rgb[4]) * 100) / 100] : undefined;
}

/**
 * UX-P0.22's `[probe] scrollbar` verdict: the slider token's alpha over the track's opaque backdrop (the track is
 * transparent), as the compositor blends it, against the thumb's pixel, each channel within 2.
 */
export function thumbVerdict(slider: string, backdrop: string, pixel: readonly number[]): { expected: string | undefined; match: boolean } {
    const [fill, under] = [parseColour(slider), parseColour(backdrop)];
    if (fill === undefined || under === undefined) {
        return { expected: undefined, match: false };
    }
    const expected = [0, 1, 2].map(channel => Math.round(fill[channel] * fill[3] + under[channel] * (1 - fill[3])));
    return { expected: `rgb(${expected.join(', ')})`, match: expected.every((channel, index) => Math.abs(channel - (pixel[index] ?? Number.NaN)) <= 2) };
}

const sameColour = (a: string, b: string): boolean => {
    const [x, y] = [parseColour(a), parseColour(b)];
    return x !== undefined && y !== undefined && x.every((channel, i) => Math.abs(channel - y[i]) <= (i === 3 ? 0.01 : 0));
};

/** A radius that makes a pill or a circle of its box. */
const isRound = (radius: string, width: number, height: number): boolean => radius.endsWith('%') ? Number.parseFloat(radius) >= 50 : Number.parseFloat(radius) >= Math.min(width, height) / 2 - 0.5;

/** The states where DS-ROW-7 must read at least one label badge of a compact row (UX-P3.fix-5, the ruling's witnesses). */
export const ROW_BADGE_WITNESS_STATES: readonly string[] = ['sidebar-browse-results', 'sidebar-browse-hover', 'sidebar-browse-revalidating', 'sidebar-all-projects'];

/**
 * Helper 4, DS-ROW-7 (UX-P3.fix-5): every badge of a compact row centred in its band, `|top − bottom| ≤ 1` and both at least 1;
 * undefined for another rule.
 */
function evaluateRowBadges(definition: RuleDefinition, state: string, layout: Layout): { value: string; pass: boolean } | undefined {
    if (definition.id !== 'DS-ROW-7') {
        return undefined;
    }
    const badges = layout.rowBadges ?? [];
    const labels = badges.filter(badge => !badge.count);
    if (ROW_BADGE_WITNESS_STATES.includes(state) && labels.length === 0) {
        const narrow = badges.length === 0 ? narrowNoBadgeClause(layout.rows) : undefined;
        return narrow === undefined ? { value: `${NOT_MEASURABLE} (no label badge in a compact row)`, pass: false } : { value: narrow.text, pass: narrow.pass };
    }
    if (badges.length === 0) {
        return layout.heights.compactRows.length === 0
            ? { value: `${NOT_MEASURABLE} (no compact row)`, pass: false }
            : { value: `0 badges in compact rows (${layout.heights.compactRows.length} rows)`, pass: true };
    }
    const centred = (badge: { top: number; bottom: number }): boolean => Math.abs(badge.top - badge.bottom) <= definition.tolerance && badge.top >= 1 && badge.bottom >= 1;
    const offsets = (list: typeof badges): string => (list.length === 0 ? 'none' : tally(list.map(badge => `${tenth(badge.top)}/${tenth(badge.bottom)}`)));
    const first = badges.find(badge => !centred(badge)) ?? badges[0];
    return {
        value: `label ${offsets(labels)}; count ${offsets(badges.filter(badge => badge.count))} (${badges.length} badges in ${new Set(badges.map(badge => badge.band)).size} rows; first ${first.name}: top ${tenth(first.top)}, bottom ${tenth(first.bottom)})`,
        pass: badges.every(centred),
    };
}

/** UX-P3.9 (DO 1c): the states whose list scrolls in every cell of the `ui` lane: there, on that lane, a missing scroller is a failure. */
export const SCROLLING_STATES: readonly string[] = ['main-installed-single', 'main-installed-all', 'main-installed-details', 'main-installed-focus', 'sidebar-all-projects'];

/** Helpers 3 and 4 (UX-P0.11): the value and the verdict of a height or centring rule, or undefined for another rule. */
function evaluateHeights(definition: RuleDefinition, layout: Layout, look: 'modern' | 'classic', workbench: WorkbenchHeights, lane: WorkbenchHeights | undefined, state = '', captureLane: Lane = 'ui'): { value: string; pass: boolean } | undefined {
    const tolerance = definition.tolerance;
    const heights = layout.heights;
    switch (definition.id) {
        case 'DS-SCROLL-1': {
            // The bar's thickness in every list that scrolls, and the root's reset that keeps the WebKit rules on (V15).
            const { rootColor, slider, scrollers } = layout.scrollbar;
            if (rootColor === '') {
                return { value: `${NOT_MEASURABLE} (no root scrollbar-color)`, pass: false };
            }
            // A cell where nothing scrolls is read on the root clause alone, except where a list must scroll (UX-P3.9, DO 1c), and
            // that on the `ui` lane only: whether a list scrolls follows the window (follow-up 1, DO 7).
            if (scrollers.length === 0) {
                return SCROLLING_STATES.includes(state) && captureLane === 'ui'
                    ? { value: `no scrolling list (one expected); :root scrollbar-color ${rootColor}; slider ${slider || 'unset'}`, pass: false }
                    : { value: `no scrolling list; :root scrollbar-color ${rootColor}; slider ${slider || 'unset'}`, pass: rootColor === 'auto' && slider !== '' };
            }
            const target = HEIGHTS.scrollbar[look];
            return {
                value: `${scrollers.map(scroller => `${scroller.label} ${scroller.size}`).join(', ')} (target ${target}); :root scrollbar-color ${rootColor || 'unset'}; slider ${slider || 'unset'}`,
                pass: rootColor === 'auto' && scrollers.every(scroller => near(scroller.size, target, tolerance)),
            };
        }
        case 'DS-SCROLL-2': {
            // UX-P3.9 (DO 1d, follow-up 3 DO 6): a list scrolled away from its top draws the token shadow at its top edge, and a
            // list at its top draws none; a taller window that leaves a list at 0 reads that clause, so no lane key is needed.
            const scrollers = layout.scrollbar.scrollers;
            if (scrollers.length === 0) {
                return { value: `${NOT_MEASURABLE} (no scrolling list)`, pass: false };
            }
            const token = layout.scrollbar.shadowColour ? `${layout.scrollbar.shadowColour} 0px 6px 6px -6px inset` : undefined;
            const holds = (scroller: Scroller): boolean => ((scroller.scrollTop ?? 0) > 0 ? token !== undefined && scroller.shadow === token : scroller.shadow === 'none');
            return {
                value: `${scrollers.map(scroller => `${scroller.label} scrollTop ${scroller.scrollTop ?? 'unread'}, shadow ${scroller.shadow ?? 'unread'}`).join('; ')} (token ${token ?? 'unread'})`,
                pass: scrollers.every(holds),
            };
        }
        case 'PF-3b': {
            // As P9.fix-3: at least two rows, and a check box (and here an icon) in every one.
            const rows = layout.centring;
            // A row with a check box alone is measurable: DS-ROW-6 hides the icon in a narrow pane (UX-P2.2).
            const missing = rows.filter(row => row.check === undefined).map(row => row.name);
            if (rows.length < 2 || missing.length > 0) {
                return { value: `${NOT_MEASURABLE} (${rows.length < 2 ? `fewer than 2 rows` : `no check box in ${missing.join(', ')}`})`, pass: false };
            }
            const offsets = (part: 'check' | 'icon') => rows.flatMap(row => (row[part] === undefined ? [] : [tenth((row[part] as number) - row.row)]));
            const [check, icon] = [offsets('check'), offsets('icon')];
            // The first row's absolute centres locate the defect (the negative control's coordinates, UX-P0.17).
            return { value: `check box ${tally(check)}; icon ${icon.length === 0 ? 'hidden' : tally(icon)} (centre offsets, ${rows.length} rows; first ${rows[0].name}: row ${rows[0].row}, check ${rows[0].check}, icon ${rows[0].icon})`, pass: [...check, ...icon].every(offset => Math.abs(offset) <= tolerance) };
        }
        case 'PF-5': {
            const { uninstall, update } = layout.detailsButtons;
            if (uninstall === undefined || update === undefined) {
                return { value: `${NOT_MEASURABLE} (${uninstall === undefined ? 'uninstall-button' : 'install-update-button'})`, pass: false };
            }
            return {
                value: `left ${uninstall.left}/${update.left}, height ${uninstall.height}/${update.height}`,
                pass: near(uninstall.left, update.left, TOLERANCES.coincide) && near(uninstall.height, update.height, tolerance),
            };
        }
        case 'DS-HEIGHT-1': {
            const boxes = heights.headers.filter(header => header.variant === 'pane' || header.variant === 'group');
            if (boxes.length === 0) {
                return { value: NOT_MEASURABLE, pass: false };
            }
            const check = heightCheck('', boxes.map(header => header.height), HEIGHTS.paneHeader[look], tolerance);
            return { value: check.text, pass: check.pass };
        }
        case 'DS-HEIGHT-2': {
            if (heights.compactRows.length === 0) {
                return { value: NOT_MEASURABLE, pass: false };
            }
            const check = heightCheck('', heights.compactRows, HEIGHTS.compactRow, tolerance);
            return { value: check.text, pass: check.pass };
        }
        case 'DS-HEIGHT-3': {
            if (heights.comfortableRows.length === 0) {
                return { value: NOT_MEASURABLE, pass: false };
            }
            const rows = heightCheck('rows', heights.comfortableRows, HEIGHTS.comfortableRow, tolerance);
            const pitch = heightCheck('pitch', heights.comfortablePitches, HEIGHTS.comfortableRow, tolerance);
            return { value: heights.comfortablePitches.length === 0 ? rows.text : `${rows.text}; ${pitch.text}`, pass: rows.pass && pitch.pass };
        }
        case 'DS-HEIGHT-4':
        case 'DS-HEIGHT-5': {
            const strip = definition.id === 'DS-HEIGHT-4' ? heights.tabStrip : heights.detailsTabs;
            if (strip === undefined) {
                // The Browse view takes the Tabs root's place, MS-8's exemption.
                if (definition.id === 'DS-HEIGHT-4' && layout.browsing) {
                    return { value: 'tab strip not shown (browsing)', pass: true };
                }
                return { value: NOT_MEASURABLE, pass: false };
            }
            const check = heightCheck('', [strip], HEIGHTS.tabStrip, tolerance, { widget: 'extensionNavbar', workbench, lane });
            return { value: check.text, pass: check.pass };
        }
        case 'DS-HEIGHT-6': {
            if (heights.buttons.length === 0) {
                return { value: NOT_MEASURABLE, pass: false };
            }
            const check = heightCheck('', heights.buttons.map(button => button.height), HEIGHTS.button, tolerance, { widget: 'settingsButton', workbench, lane });
            const off = offStyles(heights.buttons, CONTROL_STYLES.button);
            return { value: [check.text, ...off].join('; '), pass: check.pass && off.length === 0 };
        }
        case 'DS-HEIGHT-7': {
            if (heights.inputs.length === 0) {
                return { value: NOT_MEASURABLE, pass: false };
            }
            const kinds = [['search', HEIGHTS.searchBox, 'extensionsSearch'], ['select', HEIGHTS.select, 'settingsSelect'], ['field', HEIGHTS.textField, 'settingsInput']] as const;
            const checks = kinds.filter(([kind]) => heights.inputs.some(input => input.kind === kind))
                .map(([kind, target, widget]) => heightCheck(kind, heights.inputs.filter(input => input.kind === kind).map(input => input.height), target, tolerance, { widget, workbench, lane }));
            return { value: checks.map(check => check.text).join('; '), pass: checks.every(check => check.pass) };
        }
        case 'DS-HEIGHT-8': {
            const toggles = heights.toggles.map(toggle => Math.min(toggle.hit.width, toggle.hit.height));
            const toggleText = toggles.length === 0 ? [] : [`section toggles hit ${tally(toggles)} (at least ${HEIGHTS.target})`];
            const togglesPass = toggles.every(hit => hit >= HEIGHTS.target);
            if (heights.iconButtons.length === 0) {
                return toggles.length === 0 ? { value: NOT_MEASURABLE, pass: false } : { value: toggleText.join('; '), pass: togglesPass };
            }
            const painted = (inHeader: boolean, target: number) => {
                const buttons = heights.iconButtons.filter(button => button.inHeader === inHeader);
                return buttons.length === 0 ? undefined : {
                    text: `${inHeader ? 'section header' : 'painted'} ${tally(buttons.map(button => `${button.width}×${button.height}`))} (target ${target}×${target})`,
                    pass: buttons.every(button => near(button.width, target, tolerance) && near(button.height, target, tolerance)),
                };
            };
            const parts = [painted(false, HEIGHTS.iconButton), painted(true, HEIGHTS.iconButtonInHeader)].filter(part => part !== undefined);
            const hits = heights.iconButtons.map(button => Math.min(button.hit.width, button.hit.height));
            // A minimum: the ± 1 px of the painted box does not apply to the pointer target.
            const hitPass = hits.every(hit => hit >= HEIGHTS.target);
            return { value: [...parts.map(part => part.text), `hit ${tally(hits)} (at least ${HEIGHTS.target})`, ...toggleText].join('; '), pass: parts.every(part => part.pass) && hitPass && togglesPass };
        }
        case 'DS-HEIGHT-9': {
            if (heights.checkBoxes.length === 0) {
                return { value: NOT_MEASURABLE, pass: false };
            }
            const target = HEIGHTS.checkBox;
            const sizes = heights.checkBoxes.map(box => `${box.width}×${box.height}`);
            const sizePass = heights.checkBoxes.every(box => near(box.width, target, tolerance) && near(box.height, target, tolerance));
            const radii = heights.checkBoxes.map(box => box.radius).filter(radius => radius !== CONTROL_STYLES.checkBoxRadius);
            const selected = heights.checkBoxes.flatMap(box => (box.selected === undefined ? [] : [box.selected]));
            const { fill, border } = heights.checkSelect;
            const offColour = selected.filter(box => !sameColour(box.fill, fill) || !sameColour(box.border, border));
            const parts = [`${tally(sizes)} (target ${target}×${target})`];
            if (radii.length > 0) {
                parts.push(`radius ${tally(radii)} (target ${CONTROL_STYLES.checkBoxRadius})`);
            }
            if (selected.length > 0) {
                parts.push(`selected ${offColour.length === 0 ? 'in' : 'not in'} checkbox.selectBackground/selectBorder (${fill || 'unset'}/${border || 'unset'})`);
            }
            const off = heights.checkBoxes.filter(box => box.off === true).length;
            if (off > 0) {
                parts.push(`off ${off} (line in disabledForeground, not read for checkbox.select*)`);
            }
            return { value: parts.join('; '), pass: sizePass && radii.length === 0 && offColour.length === 0 };
        }
        case 'DS-HEIGHT-10': {
            if (heights.badges.length === 0) {
                const narrow = narrowNoBadgeClause(layout.rows);
                return narrow === undefined ? { value: NOT_MEASURABLE, pass: false } : { value: narrow.text, pass: narrow.pass };
            }
            const min = HEIGHTS.countBadge[look];
            const counts = heights.badges.filter(badge => badge.count);
            const labels = heights.badges.filter(badge => !badge.count);
            const parts: string[] = [];
            let pass = true;
            if (counts.length > 0) {
                const style = CONTROL_STYLES.countBadge[look];
                const small = counts.filter(badge => badge.width < min - tolerance || badge.height < min - tolerance);
                const off = offStyles(counts, { fontSize: style.fontSize, padding: style.padding, ...('radius' in style ? { radius: style.radius } : {}) });
                const unround = 'radius' in style ? [] : counts.filter(badge => !isRound(badge.radius, badge.width, badge.height));
                parts.push(`count ${tally(counts.map(badge => `${badge.width}×${badge.height}`))} (at least ${min}×${min})`, ...off.map(text => `count ${text}`));
                if (unround.length > 0) {
                    parts.push(`count radius ${tally(unround.map(badge => badge.radius))} (target round)`);
                }
                pass = pass && small.length === 0 && off.length === 0 && unround.length === 0;
            }
            if (labels.length > 0) {
                const style = CONTROL_STYLES.labelBadge[look];
                const off = offStyles(labels, { fontSize: style.fontSize, padding: style.padding, ...('radius' in style ? { radius: style.radius } : {}) });
                const unround = 'radius' in style ? [] : labels.filter(badge => !isRound(badge.radius, badge.width, badge.height));
                parts.push(`label ${labels.length}`, ...off.map(text => `label ${text}`));
                if (unround.length > 0) {
                    parts.push(`label radius ${tally(unround.map(badge => badge.radius))} (target pill)`);
                }
                pass = pass && off.length === 0 && unround.length === 0;
                // UX-P5.1b: a severity glyph is a square of the badge's font size and leaves the pill as tall as a glyph-less one.
                const glyphed = labels.filter(badge => badge.glyph !== undefined);
                if (glyphed.length > 0) {
                    const size = parseFloat(style.fontSize);
                    const plain = labels.filter(badge => badge.glyph === undefined);
                    const [top, , bottom] = style.padding.split(' ').map(parseFloat);
                    const reference = plain.length > 0 ? Math.max(...plain.map(badge => badge.height)) : Math.round((size + top + bottom + 2 * (glyphed[0].borderWidth ?? 1)) * 10) / 10;
                    const offGlyph = glyphed.filter(badge => Math.abs((badge.glyph?.width ?? 0) - size) > TOLERANCES.fontExact || Math.abs((badge.glyph?.height ?? 0) - size) > TOLERANCES.fontExact);
                    const offHeight = glyphed.filter(badge => Math.abs(badge.height - reference) > tolerance);
                    parts.push(`glyph ${tally(glyphed.map(badge => `${badge.glyph?.width}×${badge.glyph?.height}`))} (target ${size}×${size}), height ${tally(glyphed.map(badge => String(badge.height)))} (target ${reference})`);
                    pass = pass && offGlyph.length === 0 && offHeight.length === 0;
                }
            }
            return { value: parts.join('; '), pass };
        }
        case 'DS-HEIGHT-11': {
            if (heights.progress.length === 0) {
                return { value: NOT_MEASURABLE, pass: false };
            }
            const check = heightCheck('', heights.progress, HEIGHTS.progress, tolerance);
            return { value: check.text, pass: check.pass };
        }
        default:
            return undefined;
    }
}

/** Helpers 5 and 6 (UX-P0.12): the value and the verdict of a truncation, overlap or chrome rule, or undefined for another. */
function evaluateOverflow(definition: RuleDefinition, scope: Scope, state: string, layout: Layout, look: 'modern' | 'classic', reference: ChromeReference | undefined): { value: string; pass: boolean } | undefined {
    const tolerance = definition.tolerance;
    switch (definition.id) {
        case 'PF-2': {
            const gap = layout.transitiveGap;
            if (gap === undefined) {
                return { value: `${NOT_MEASURABLE} (no direct row or transitive header)`, pass: false };
            }
            // At most two block gaps below the last direct row; P9.fix-2's subpixel slack above it.
            const below = tenth(gap.headerTop - gap.lastRowBottom);
            const most = 2 * Math.max(...BLOCK_GAPS);
            return {
                value: `gap ${below} (at most ${most}; last direct row ${gap.lastRowBottom}, transitive header ${gap.headerTop}, ${gap.sameScroller ? 'one scroller' : 'two scrollers'})`,
                pass: gap.sameScroller && below >= -tolerance && below <= most,
            };
        }
        case 'PF-3a': {
            type Row = Layout['rows'][number];
            const rows = layout.rows.filter((row): row is Row & { authors: NonNullable<Row['authors']> } => row.list === 'installed-list' && row.authors !== undefined);
            if (rows.length === 0) {
                return { value: `${NOT_MEASURABLE} (no authors)`, pass: false };
            }
            // 0.5 is the rounding between a rect and the integer scrollWidth, and between two rects. Clipped with room left is the defect (P9.fix-3); a span that fills its room is the Extensions ellipsis.
            // UX-P7.fix-13 (architecture-advisor DO 5): authors not drawn (wrapped past the parts span) are cut only when they left
            // while they fit whole; otherwise they gave way.
            const gone = rows.filter(row => row.authors.drawn === false);
            const clipped = rows.filter(row => row.authors.drawn !== false && row.authors.need - row.authors.width > 0.5);
            const cut = [...clipped.filter(row => row.authors.room - row.authors.width > 0.5), ...gone.filter(row => row.authors.room >= row.authors.need - 0.5)];
            const ellipsized = clipped.filter(row => !cut.includes(row));
            const tail = ellipsized.length === 0 ? '' : `; ${ellipsized.length} wider than its line, ellipsized (${ellipsized.map(row => `${row.name} ${row.authors.need} > ${row.authors.room}`).join(', ')})`;
            return { value: cut.length === 0 ? `${rows.length} authors, none cut${tail}` : `cut: ${cut.map(row => `${row.name} (${row.authors.width} of ${row.authors.room})`).join(', ')} (of ${rows.length})${tail}`, pass: cut.length === 0 };
        }
        case 'PF-4': {
            if (layout.primaryEdges.length === 0) {
                return { value: `${NOT_MEASURABLE} (no primary toolbar button)`, pass: false };
            }
            return {
                value: layout.primaryEdges.map(pair => `${pair.list}: button ${pair.button}, inset line ${tenth(pair.listRight - MAIN_INSET)} (scroll port ${pair.listRight} − ${MAIN_INSET}; listbox ${pair.listboxRight})`).join('; '),
                pass: layout.primaryEdges.every(pair => Math.abs(pair.listRight - MAIN_INSET - pair.button) <= tolerance),
            };
        }
        case 'MS-8': {
            if (scope === 'first-row') {
                if (layout.firstRow === undefined) {
                    return { value: `${NOT_MEASURABLE} (no first row)`, pass: false };
                }
                // The first state of its surface, theme, width and look is the reference.
                if (reference === undefined || reference.firstRow === undefined) {
                    return { value: `reference ${layout.firstRow}`, pass: true };
                }
                return { value: `${layout.firstRow} (${reference.state} ${reference.firstRow})`, pass: near(layout.firstRow, reference.firstRow, tolerance) };
            }
            const rectText = (rect: ChromeRect): string => `${rect.left},${rect.top} ${rect.width}×${rect.height}`;
            const present = Object.entries(layout.chrome).filter((entry): entry is [string, ChromeRect] => entry[1] !== undefined);
            if (present.length === 0) {
                return { value: NOT_MEASURABLE, pass: false };
            }
            if (reference === undefined) {
                return { value: `reference (${present.map(([name, rect]) => `${name} ${rectText(rect)}`).join('; ')})`, pass: true };
            }
            // An element the reference lacks is new here: the capture suite adds it to the reference.
            // A rect's width also holds when it follows the host frame: the document width's own change (a zoomed frame snaps to device pixels, UX-P4.fix-24).
            const docDelta = layout.documentWidth !== undefined && reference.documentWidth !== undefined ? layout.documentWidth - reference.documentWidth : 0;
            const moved = present.flatMap(([name, rect]) => {
                const before = reference.chrome[name];
                if (before === undefined) {
                    return [];
                }
                const widthDelta = rect.width - before.width;
                const widthHolds = Math.abs(widthDelta) <= tolerance || Math.abs(widthDelta - docDelta) <= tolerance;
                const delta = Math.max(Math.abs(rect.left - before.left), Math.abs(rect.top - before.top), Math.abs(rect.height - before.height));
                return delta > tolerance || !widthHolds ? [`${name} ${rectText(before)} → ${rectText(rect)}`] : [];
            });
            // Chrome that disappears fails too, but for the tab strip while the Browse view is shown (`layout.browsing`).
            const absent = Object.keys(reference.chrome).filter(name => reference.chrome[name] !== undefined && layout.chrome[name] === undefined);
            const exempt = (name: string): boolean => name === 'tab-bar' && layout.browsing;
            const missing = absent.filter(name => !exempt(name));
            const gone = absent.length > 0 ? `; not shown: ${absent.map(name => (exempt(name) ? `${name} (browsing)` : name)).join(', ')}` : '';
            return { value: moved.length === 0 ? `still (as ${reference.state})${gone}` : `moved against ${reference.state}: ${moved.join('; ')}${gone}`, pass: moved.length === 0 && missing.length === 0 };
        }
        case 'DS-INSET-3': {
            const check = (label: string, ends: readonly number[], target: number) => ({ text: `${label} ${tally(ends)} (target ${target})`, pass: ends.every(end => near(end, target, tolerance)) });
            const parts: Array<{ text: string; pass: boolean }> = [];
            const actions = (compact: boolean) => layout.rows.filter(row => row.compact === compact && row.actionsEnd !== undefined).map(row => row.actionsEnd as number);
            if (scope === 'rows' && actions(false).length > 0) {
                parts.push(check('row actions', actions(false), TRAILING.rowAction));
            }
            if (scope === 'toolbars') {
                const ends = layout.toolbars.flatMap(toolbar => (toolbar.insets === undefined ? [] : [toolbar.insets.end]));
                if (ends.length > 0) {
                    parts.push(check('toolbar end', ends, TRAILING.surface));
                }
            }
            if (scope === 'main-header' && layout.mainHeader !== undefined) {
                parts.push(check('header end', [layout.mainHeader.end], TRAILING.surface));
            }
            if (scope === 'headers') {
                const groups = layout.sections.filter(section => isGroupHeader(section) && section.trailingEnd !== undefined).map(section => section.trailingEnd as number);
                if (groups.length > 0) {
                    parts.push(check('group headers', groups, TRAILING.surface));
                }
            }
            if (scope === 'sidebar') {
                const panes = layout.sections.filter(section => section.variant === 'pane' && section.trailingEnd !== undefined).map(section => section.trailingEnd as number);
                if (panes.length > 0) {
                    parts.push(check('section headers', panes, TRAILING.sidebarHeader[look]));
                }
                if (actions(true).length > 0) {
                    parts.push(check('row actions', actions(true), TRAILING.rowAction));
                }
                // A compact tree's group rows end their count 6 inside the band, as a row's action (UX-P3.7c).
                const groupRows = layout.sections.filter(section => section.inList === true && section.trailingEnd !== undefined).map(section => section.trailingEnd as number);
                if (groupRows.length > 0) {
                    parts.push(check('group rows', groupRows, TRAILING.rowAction));
                }
            }
            if (parts.length === 0) {
                if (scope === 'headers' && layout.flatList) {
                    return { value: 'no group header (flat list)', pass: true };
                }
                if (scope === 'headers' && noListCell(layout, state)) {
                    return { value: 'no group header (no list)', pass: true };
                }
                if (scope === 'headers') {
                    return scrolledPastHeaders(layout) ?? { value: NOT_MEASURABLE, pass: false };
                }
                return { value: NOT_MEASURABLE, pass: false };
            }
            return { value: parts.map(part => part.text).join('; '), pass: parts.every(part => part.pass) };
        }
        case 'DS-OVERFLOW-2': {
            const overflow = layout.overflow;
            if (overflow.containers === 0) {
                return { value: NOT_MEASURABLE, pass: false };
            }
            const found = [
                ...(overflow.collisions.length > 0 ? [`collisions: ${overflow.collisions.join('; ')}`] : []),
                ...(overflow.outside.length > 0 ? [`outside: ${overflow.outside.join('; ')}`] : []),
                ...(overflow.clipped.length > 0 ? [`clipped: ${overflow.clipped.join(', ')}`] : []),
            ];
            const badges = overflow.badges.length > 0 ? `; badges: ${overflow.badges.join('; ')}` : '';
            return { value: `${overflow.count} offending in ${overflow.containers} containers${found.length > 0 ? ` (${found.join('; ')})` : ''}${badges}`, pass: overflow.count === 0 };
        }
        case 'DS-OVERFLOW-6': {
            const page = layout.documentOverflow;
            if (page === undefined) {
                return { value: NOT_MEASURABLE, pass: false };
            }
            const fits = page.scrollHeight <= page.clientHeight + tolerance && page.scrollWidth <= page.clientWidth + tolerance;
            const size = `document ${page.clientWidth}×${page.clientHeight}`;
            return {
                value: fits ? `${size} fits` : `${size}, scroll ${page.scrollWidth}×${page.scrollHeight} (+${page.scrollHeight - page.clientHeight}); outside: ${page.outside ?? 'none past the viewport'}`,
                pass: fits,
            };
        }
        case 'DS-ROW-5': {
            const rows = layout.rows.filter(row => row.compact === (scope === 'sidebar'));
            if (rows.length === 0) {
                return { value: NOT_MEASURABLE, pass: false };
            }
            // A compact row's name truncates after its version. A comfortable row's name ellipsizes beside its whole badges:
            // a badge is never clipped (UX-P2.2, the rule corrected to its exemplar).
            const early = rows.filter(row => nameIsCut(row) && row.compact && row.versionShown && !row.versionCut).map(row => row.name);
            const clipped = rows.reduce((sum, row) => sum + (row.compact ? 0 : row.badgesClipped), 0);
            const plain = rows.filter(row => !row.nameEllipsis).length;
            const cut = rows.filter(row => nameIsCut(row)).length;
            // The facts line yields the authors, never the version (judge main-installed-single#D7, UX-P2.8a).
            const comfortableVersions = rows.filter(row => !row.compact && row.versionShown);
            // UX-P3.fix-14: a comfortable version may ellipsize only once its row's authors have given way (absent or 0 wide).
            // UX-P7.fix-13 (architecture-advisor DO 5): authors wrapped past the parts span keep their width and have given way too.
            const yielded = (row: RowFacts) => (row.authors === undefined || row.authors.width === 0 || row.authors.drawn === false) && row.versionEllipsis === true;
            const ellipsized = comfortableVersions.filter(row => row.versionCut && yielded(row)).length;
            const versionCut = comfortableVersions.filter(row => row.versionCut && !yielded(row)).length;
            // Printed where a row has line children (every capture; a fact without them, as an old fixture, prints none).
            const line = scope === 'sidebar' || rows.every(row => (row.lineChildren ?? []).length === 0) ? undefined : rowLineClause(rows);
            const lineText = line === undefined ? '' : `; ${line.text}${ROW_LINE_STATUS === 'hard' ? '' : ` (pending ${ROW_LINE_STATUS.pending})`}`;
            // UX-P5.fix-17: the side bar's compact versions are whole, zero-wide, or cut with their first character and ellipsis drawn.
            const versions = scope === 'sidebar' ? compactVersionClause(rows, COMPACT_VERSION_STATUS !== 'hard') : undefined;
            const versionsText = versions === undefined ? '' : `; ${versions.text}${COMPACT_VERSION_STATUS === 'hard' ? '' : ` (pending ${COMPACT_VERSION_STATUS.pending})`}`;
            // UX-P5.4: the side bar's compact badges keep their width inside the option.
            const compactBadges = scope === 'sidebar' ? compactBadgesClause(rows, tolerance) : undefined;
            const compactBadgesText = compactBadges === undefined ? '' : `; ${compactBadges.text}${COMPACT_BADGES_STATUS === 'hard' ? '' : ` (pending ${COMPACT_BADGES_STATUS.pending})`}`;
            // UX-P5.fix-22: a side bar compact row that draws no version keeps one line gap before its badge slot.
            const nameToBadge = scope === 'sidebar' ? nameToBadgeClause(rows, NAME_TO_BADGE_STATUS !== 'hard', TOLERANCES.gapMembership, NAME_TO_BADGE_WITNESS_STATES.includes(state)) : undefined;
            const nameToBadgeText = nameToBadge === undefined ? '' : `; ${nameToBadge.text}${NAME_TO_BADGE_STATUS === 'hard' ? '' : ` (pending ${NAME_TO_BADGE_STATUS.pending})`}`;
            // UX-P5.fix-37: the names' fractional overflow beside the integer cut, both scopes; a fixture without the field prints none.
            const names = rows.some(row => row.nameOverflow !== undefined) ? nameOverflowClause(rows, NAME_OVERFLOW_STATUS !== 'hard') : undefined;
            const namesText = names === undefined ? '' : `; ${names.text}${NAME_OVERFLOW_STATUS === 'hard' ? '' : ` (pending ${NAME_OVERFLOW_STATUS.pending})`}`;
            // UX-P5.fix-44: a main row's download count in its format; printed where a row carries a meta or in a witness state.
            const witness = DOWNLOADS_WITNESS_STATES.includes(state);
            const downloads = scope === 'sidebar' || !(witness || rows.some(row => typeof row.meta === 'string' && row.meta !== '')) ? undefined : downloadsClause(rows, witness);
            const downloadsText = downloads === undefined ? '' : `; ${downloads.text}${DOWNLOADS_FORMAT_STATUS === 'hard' ? '' : ` (pending ${DOWNLOADS_FORMAT_STATUS.pending})`}`;
            // UX-P7.fix-13: a comfortable row's separated parts whole, cut with their full separator, or gone, leaving by rank.
            const separated = scope === 'sidebar' || !rows.some(row => row.separatedParts !== undefined) ? undefined : separatedPartsClause(rows);
            const separatedText = separated === undefined ? '' : `; ${separated.text}${SEPARATED_PARTS_STATUS === 'hard' ? '' : ` (pending ${SEPARATED_PARTS_STATUS.pending})`}`;
            const droppedBadges = scope === 'sidebar' ? undefined : droppedBadgesClause(rows);
            const droppedText = droppedBadges === undefined ? '' : `; ${droppedBadges.text}${DROPPED_BADGES_STATUS === 'hard' ? '' : ` (pending ${DROPPED_BADGES_STATUS.pending})`}`;
            return {
                value: `${rows.length} rows, ${cut} names cut${early.length > 0 ? `; cut before the version: ${early.join(', ')}` : ''}${plain > 0 ? `; no ellipsis ${plain}` : ''}${scope === 'sidebar' ? '' : `; badges clipped ${clipped}; version whole ×${comfortableVersions.length - versionCut - ellipsized}${ellipsized > 0 ? `, ellipsized ${ellipsized}` : ''}${versionCut > 0 ? `, ${versionCut} cut` : ''}`}${lineText}${versionsText}${compactBadgesText}${nameToBadgeText}${namesText}${downloadsText}${droppedText}${separatedText}`,
                pass: early.length === 0 && plain === 0 && clipped === 0 && versionCut === 0 && (line === undefined || ROW_LINE_STATUS !== 'hard' || line.pass)
                    && (versions === undefined || COMPACT_VERSION_STATUS !== 'hard' || versions.pass)
                    && (compactBadges === undefined || COMPACT_BADGES_STATUS !== 'hard' || compactBadges.pass)
                    && (nameToBadge === undefined || NAME_TO_BADGE_STATUS !== 'hard' || nameToBadge.pass)
                    && (names === undefined || NAME_OVERFLOW_STATUS !== 'hard' || names.pass)
                    && (downloads === undefined || DOWNLOADS_FORMAT_STATUS !== 'hard' || downloads.pass)
                    && (droppedBadges === undefined || DROPPED_BADGES_STATUS !== 'hard' || droppedBadges.pass)
                    && (separated === undefined || SEPARATED_PARTS_STATUS !== 'hard' || separated.pass),
            };
        }
        default:
            return undefined;
    }
}

/** The Design System's numbers the rules registered at the end of P0 hold (UX-P0.13). */
const END_OF_P0 = {
    icon: 36, iconSmall: 24, iconRadius: '2px', nameAfterIcon: 16, linesInstalled: 2, linesBrowse: 3,
    iconSmallBelow: 250, iconHiddenBelow: 200, lineHeight: 18.2, compactRow: 22, metaFont: 11, descriptionFont: 13,
    actionsAtMost: 3,
} as const;

/**
 * DS-ICON-3 `fallback` (UX-P7.4d): every slot holds one img or one tile; each tile fills its slot with radius 2 in the tile
 * token, its one glyph is the package codicon, 5/9 of the slot within 0.5, centred within 0.5, in icon.foreground, unoutlined;
 * in a listed state every slot is a tile.
 */
function evaluateFallbackTile(state: string, comfortable: EndOfP0['rows'], facts: EndOfP0, notMeasurable: (why?: string) => { value: string; pass: boolean }): { value: string; pass: boolean } {
    const pane = facts.listPaneWidth;
    const slots = comfortable.flatMap(row => (row.icon === undefined ? [] : [row.icon.slot]));
    if (pane !== undefined && pane <= END_OF_P0.iconHiddenBelow && comfortable.length > 0 && slots.length === 0) {
        return { value: `hidden (pane <= ${END_OF_P0.iconHiddenBelow})`, pass: true };
    }
    if (slots.length === 0) {
        return notMeasurable('no row icon');
    }
    const tiles = slots.flatMap(slot => (slot.kind === 'tile' && slot.tile !== undefined ? [{ slot, tile: slot.tile, glyph: slot.glyph }] : []));
    const listed = FALLBACK_TILE_STATES.includes(state);
    if (tiles.length === 0 && listed) {
        return notMeasurable(`fallback 0 of ${slots.length} slots in a state that must show a tile`);
    }
    const share = (size: number): number => Math.round((size * 5 / 9) * 100) / 100;
    const glyphTol = 0.5;
    const packageGlyphs = tiles.filter(({ glyph }) => glyph !== undefined && glyph.codicon === 'package' && glyph.count === 1).length;
    const fits = tiles.filter(({ slot, tile }) => near(tile.w, slot.size.w, 0) && near(tile.h, slot.size.h, 0) && near(tile.left, 0, 0) && near(tile.top, 0, 0)).length;
    const radii = tiles.filter(({ tile }) => tile.radius === END_OF_P0.iconRadius).length;
    const backgrounds = tiles.filter(({ tile }) => tile.bg === facts.iconColours.tile).length;
    const sized = tiles.filter(({ slot, glyph }) => glyph !== undefined && near(glyph.w, share(slot.size.w), glyphTol) && near(glyph.h, share(slot.size.h), glyphTol)).length;
    const centred = tiles.filter(({ glyph }) => glyph !== undefined && Math.abs(glyph.dx) <= glyphTol && Math.abs(glyph.dy) <= glyphTol).length;
    const coloured = tiles.filter(({ glyph }) => glyph !== undefined && glyph.colour === facts.iconColours.icon && glyph.outline === 'none').length;
    const empty = slots.filter(slot => slot.kind === 'empty').length;
    const both = slots.filter(slot => slot.kind === 'both').length;
    const emptySrc = slots.filter(slot => slot.emptySrc).length;
    const n = tiles.length;
    const tileSizes = tiles.length === 0 ? 'none' : tally(tiles.map(({ tile }) => `${tile.w}x${tile.h}`));
    const tileTargets = tiles.length === 0 ? 'none' : tally(tiles.map(({ slot }) => `${slot.size.w}x${slot.size.h}`));
    const glyphSizes = tiles.length === 0 ? 'none' : tally(tiles.map(({ glyph }) => (glyph === undefined ? 'none' : `${glyph.w}x${glyph.h}`)));
    const glyphTargets = tiles.length === 0 ? 'none' : tally(tiles.map(({ slot }) => String(share(slot.size.w))));
    return {
        value: `fallback ${n} of ${slots.length} slots; glyph package ${packageGlyphs}; tile ${tileSizes} (target ${tileTargets}), radius ${END_OF_P0.iconRadius} ${radii}, bg icon-tile ${backgrounds}; glyph ${glyphSizes} (target ${glyphTargets}), centred ${centred}, colour icon ${coloured}; empty ${empty}; both ${both}${emptySrc > 0 ? `; empty src ${emptySrc}` : ''}`,
        pass: [packageGlyphs, fits, radii, backgrounds, sized, centred, coloured].every(count => count === n) && empty === 0 && both === 0 && emptySrc === 0 && (!listed || n === slots.length),
    };
}

/** The rules registered at the end of P0 (design-advisor ruling of 2026-10-24): value and verdict, or undefined for another. */
function evaluateEndOfP0(definition: RuleDefinition, scope: Scope, state: string, layout: Layout, reference?: ChromeReference): { value: string; pass: boolean } | undefined {
    const tolerance = definition.tolerance;
    const facts = layout.endOfP0;
    const comfortable = facts.rows.filter(row => !row.compact);
    const notMeasurable = (why?: string) => ({ value: why === undefined ? NOT_MEASURABLE : `${NOT_MEASURABLE} (${why})`, pass: false });
    switch (definition.id) {
        case 'DS-INSET-4': {
            const header = facts.detailsHeader;
            if (header === undefined || header.insets === undefined) {
                // UX-P3.3b: a pane without a package shows the empty state at the same top inset.
                if (facts.detailsEmpty !== undefined) {
                    return { value: `empty top ${facts.detailsEmpty.top} (target ${DETAILS_INSET})`, pass: near(facts.detailsEmpty.top, DETAILS_INSET, tolerance) };
                }
                return detailsNotShown(facts.splitFit) ?? notMeasurable('no details header or empty state');
            }
            const { start, end, top, bottom } = header.insets;
            // The transitive view has no tabs by design (interaction model §7): the title alone sets the x.
            const noTabs = header.tabLabelLeft === undefined;
            const aligned = header.titleLeft !== undefined && (noTabs || near(header.titleLeft, header.tabLabelLeft as number, tolerance));
            return {
                value: `header ${start}/${end} ${top}/${bottom} (target ${DETAILS_INSET}); title ${header.titleLeft ?? 'absent'}, tab label ${noTabs ? 'absent (no tabs)' : header.tabLabelLeft}`,
                pass: [start, end, top, bottom].every(inset => near(inset, DETAILS_INSET, tolerance)) && aligned,
            };
        }
        case 'DS-ROW-1': {
            const rows = comfortable.filter(row => row.icon !== undefined);
            if (rows.length === 0) {
                return notMeasurable('no comfortable row with an icon');
            }
            const linesOf = (row: (typeof rows)[number]) => (row.list === 'browse-list' ? END_OF_P0.linesBrowse : END_OF_P0.linesInstalled);
            const lines = linesOf(rows[0]);
            const icons = rows.map(row => `${row.icon?.w}×${row.icon?.h}`);
            const gaps = rows.flatMap(row => (row.nameLeft === undefined ? [] : [tenth(row.nameLeft - (row.icon?.right ?? 0))]));
            const centres = rows.flatMap(row => {
                const band = (row.band.top + row.band.bottom) / 2;
                return [tenth((row.icon?.centre ?? band) - band), ...(row.textCentre === undefined ? [] : [tenth(row.textCentre - band)])];
            });
            const lineCounts = rows.map(row => row.lines);
            // UX-P3.12: 8 px from the name to the first label badge, pills 4 apart (BADGE_GAP_STATUS).
            const badges = badgeGapClause(rows);
            const badgeText = badges === undefined ? '' : `; ${badges.text}${BADGE_GAP_STATUS === 'hard' ? '' : ` (pending ${BADGE_GAP_STATUS.pending})`}`;
            return {
                value: `icon ${tally(icons)} (target ${END_OF_P0.icon}×${END_OF_P0.icon}); name after icon ${tally(gaps)} (target ${END_OF_P0.nameAfterIcon}); centre offsets ${tally(centres)}; lines ${tally(lineCounts)} (target ${lines})${badgeText}`,
                pass: rows.every(row => row.icon?.w === END_OF_P0.icon && row.icon?.h === END_OF_P0.icon)
                    && gaps.every(gap => near(gap, END_OF_P0.nameAfterIcon, tolerance)) && centres.every(offset => Math.abs(offset) <= tolerance)
                    && rows.every(row => row.lines === linesOf(row))
                    && (badges === undefined || BADGE_GAP_STATUS !== 'hard' || badges.pass),
            };
        }
        case 'DS-ROW-2': {
            const named = comfortable.filter(row => row.nameLeft !== undefined);
            const iconed = comfortable.filter(row => row.icon !== undefined);
            // A row's icon and name left against the reference row of `main-installed-single` (UX-P3.2's Browse form, UX-P5.1a).
            const againstReference = (lefts: RowLefts, against: RowLefts) => {
                const iconDelta = lefts.icon === undefined || against.icon === undefined ? undefined : tenth(lefts.icon - against.icon);
                const nameDelta = tenth(lefts.name - against.name);
                return { iconDelta, nameDelta, across: Math.abs(nameDelta) <= tolerance && (iconDelta === undefined || Math.abs(iconDelta) <= tolerance) };
            };
            // One comfortable row has no spread: it is read against the reference row instead (design-advisor follow-up 1 of
            // 2026-11-21, UX-P5.1a); an icon hidden on one side only is red.
            if (named.length === 1 && state !== ROW_LEFTS_REFERENCE) {
                const lefts = rowLeftsOf(state, layout);
                const against = reference?.rowLefts;
                if (lefts === undefined || against === undefined) {
                    return { value: `1 row; against ${ROW_LEFTS_REFERENCE}: ${NOT_MEASURABLE} (no reference row)`, pass: false };
                }
                const { iconDelta, nameDelta, across } = againstReference(lefts, against);
                const iconsAgree = (lefts.icon === undefined) === (against.icon === undefined);
                return { value: `1 row; against ${against.state}: icon ${iconDelta ?? 'hidden'}, name ${nameDelta}`, pass: across && iconsAgree };
            }
            if (named.length < 2) {
                return notMeasurable('fewer than 2 comfortable rows');
            }
            const spread = (values: number[]) => tenth(Math.max(...values) - Math.min(...values));
            const name = spread(named.map(row => row.nameLeft ?? 0));
            const iconSpread = iconed.length < 2 ? undefined : spread(iconed.map(row => row.icon?.left ?? 0));
            const iconPart = iconSpread === undefined ? 'icon column hidden (DS-ROW-6)' : `icon left spread ${iconSpread}`;
            const within = name <= tolerance && (iconSpread === undefined || iconSpread <= tolerance);
            // Across views (UX-P3.2): a Browse row against the Installed rows of the same pane, MS-8's first-row form.
            if (state.startsWith('main-browse-')) {
                const lefts = rowLeftsOf(state, layout);
                const against = reference?.rowLefts;
                if (lefts === undefined || against === undefined) {
                    return { value: `${iconPart}, name left spread ${name} (${named.length} rows); against ${ROW_LEFTS_REFERENCE}: ${NOT_MEASURABLE} (no reference row)`, pass: false };
                }
                const { iconDelta, nameDelta, across } = againstReference(lefts, against);
                return { value: `${iconPart}, name left spread ${name} (${named.length} rows); against ${against.state}: icon ${iconDelta ?? 'hidden'}, name ${nameDelta}`, pass: within && across };
            }
            return { value: `${iconPart}, name left spread ${name} (${named.length} rows)`, pass: within };
        }
        case 'DS-ROW-3': {
            const rows = facts.rows.filter(row => row.state !== 'rest' && row.painted !== undefined && row.compact === (scope === 'sidebar'));
            if (rows.length === 0) {
                return notMeasurable('no hovered, selected or focused row');
            }
            const deltas = rows.map(row => {
                const painted = row.painted as Box;
                const delta = Math.max(Math.abs(painted.left - row.band.left), Math.abs(painted.right - row.band.right), Math.abs(painted.top - row.band.top), Math.abs(painted.bottom - row.band.bottom));
                return { state: row.state, delta: tenth(delta) };
            });
            return { value: deltas.map(entry => `${entry.state} painted ${entry.delta} from the band`).join('; '), pass: deltas.every(entry => entry.delta <= tolerance) };
        }
        case 'DS-ICON-2': {
            const buttons = layout.heights.iconButtons;
            // A pane header's spinner glyph is a header glyph in icon.foreground (UX-P4.fix-15).
            const spinners = facts.stateCells.headerSpinnerColours ?? [];
            const spinnerOff = spinners.filter(colour => colour !== facts.iconColours.icon);
            const spinnerText = spinners.length === 0 ? '' : `header spinner ${spinners.length} icon.foreground`;
            const spinnerOffText = spinnerOff.map(colour => `header spinner ${colour} (expected icon.foreground)`);
            // A section header's chevron is the header's twisty, in icon.foreground in every variant (UX-P4.fix-18).
            const chevrons = facts.stateCells.headerChevronColours ?? [];
            const chevronOff = chevrons.filter(colour => colour !== facts.iconColours.icon);
            const chevronText = chevrons.length === 0 ? '' : `header chevron ${chevrons.length} icon.foreground`;
            const headerText = [spinnerText, chevronText].filter(text => text !== '').join('; ');
            const headerOffText = [...spinnerOffText, ...chevronOff.map(colour => `header chevron ${colour} (expected icon.foreground)`)];
            const headerPass = spinnerOff.length === 0 && chevronOff.length === 0;
            if (buttons.length === 0) {
                if (headerText === '') {
                    return notMeasurable('no icon button');
                }
                return { value: `${headerText}${headerOffText.length === 0 ? '' : `; off: ${headerOffText.join(', ')}`}`, pass: headerPass };
            }
            // The severity role: no named state shows the sources health button until P3.10's error cells.
            const roleOf = (button: (typeof buttons)[number]) => actionIconRole(button, facts.iconColours);
            const glyphs = buttons.flatMap(button => (button.glyph === undefined ? [] : [`${button.glyph.w}×${button.glyph.h}`]));
            const off = buttons.filter(button => button.colour !== roleOf(button).colour);
            const glyphsPass = buttons.every(button => button.glyph !== undefined && near(button.glyph.w, 16, tolerance) && near(button.glyph.h, 16, tolerance));
            const offText = [...off.map(button => `${button.label} ${button.colour} (expected ${roleOf(button).label})`), ...headerOffText];
            return {
                value: `glyph ${tally(glyphs)} (target 16×16); ${tally(buttons.map(button => roleOf(button).label))}${headerText === '' ? '' : `; ${headerText}`}${offText.length === 0 ? '' : `; off: ${offText.join(', ')}`}`,
                pass: glyphsPass && off.length === 0 && headerPass,
            };
        }
        case 'DS-COLOR-4': {
            const tabs = layout.heights.tabs;
            const selected = tabs.filter(tab => tab.selected);
            if (selected.length === 0) {
                return notMeasurable('no tab');
            }
            const others = tabs.filter(tab => !tab.selected);
            const { active, inactive, indicator } = facts.tabColours;
            // One predicate per tab, used by pass and by the red line's off: suffix (UX-P3.fix-18): a red line prints what it compared.
            const selectedHolds = (tab: (typeof tabs)[number]) => tab.colour === active && isSnappedLine(tab.lineWidth, 1, layout.dpr ?? 1) && tab.lineColour === indicator;
            const otherHolds = (tab: (typeof tabs)[number]) => tab.colour === inactive && (tab.lineWidth === 0 || tab.lineColour === 'rgba(0, 0, 0, 0)');
            const off = [
                ...selected.filter(tab => !selectedHolds(tab)).map(tab => `[${tab.id}] selected colour ${tab.colour} line ${tab.lineWidth} ${tab.lineColour} (expected colour ${active} line 1 ${indicator})`),
                ...others.filter(tab => !otherHolds(tab)).map(tab => `[${tab.id}] colour ${tab.colour} line ${tab.lineWidth} ${tab.lineColour} (expected colour ${inactive}, no line)`),
            ];
            const hovered = tabs.filter(tab => tab.hovered === true).map(tab => `[${tab.id}]`);
            return {
                value: `selected ${selected.map(tab => `[${tab.id}]`).join(', ')}: panelTitle.activeForeground, line ${tally(selected.map(tab => tab.lineWidth))} panelTitle.activeBorder; ${others.length} other: panelTitle.inactiveForeground, no line`
                    + (off.length === 0 ? '' : `; off: ${off.join('; ')}`) + (hovered.length === 0 ? '' : `; under the pointer: ${hovered.join(', ')}`),
                pass: selected.every(selectedHolds)
                    && others.every(otherHolds),
            };
        }
        case 'DS-RADIUS-1': {
            const { buttons, inputs } = layout.heights;
            if (buttons.length === 0 && inputs.length === 0) {
                return notMeasurable('no control');
            }
            const target = CONTROL_STYLES.button.radius;
            // UX-P3.6: a text field inside a layer takes the layer's input radius (DS-RADIUS-2), read apart.
            const inLayerFields = inputs.filter(input => input.kind === 'field' && input.inLayer === true).map(input => input.radius);
            const layerTarget = layout.heights.layerInputRadius ?? target;
            const groups: Array<[string, string[]]> = [['buttons', buttons.map(button => button.radius)], ...(['search', 'select', 'field'] as const).map((kind): [string, string[]] => [kind, inputs.filter(input => input.kind === kind && !(kind === 'field' && input.inLayer === true)).map(input => input.radius)])];
            const shownGroups = groups.filter(([, radii]) => radii.length > 0);
            const layerText = inLayerFields.length === 0 ? '' : `; field-in-layer ${tally(inLayerFields)} (target ${layerTarget})`;
            return {
                value: `${shownGroups.map(([name, radii]) => `${name} ${tally(radii)}`).join('; ')} (target ${target})${layerText}`,
                pass: shownGroups.every(([, radii]) => radii.every(radius => radius === target)) && inLayerFields.every(radius => radius === layerTarget),
            };
        }
        case 'DS-COLOR-6': {
            if (scope === 'icon-buttons') {
                const off = layout.heights.iconButtons.filter(button => button.disabled);
                if (off.length === 0) {
                    return notMeasurable('no disabled icon button');
                }
                return { value: `disabled ${off.length}: colour ${tally(off.map(button => button.colour))} (target disabledForeground)`, pass: off.every(button => button.colour === facts.iconColours.disabled) };
            }
            const disabled = layout.heights.buttons.filter(button => button.disabled);
            if (disabled.length === 0) {
                return notMeasurable('no disabled text button');
            }
            return { value: `disabled ${disabled.length}: opacity ${tally(disabled.map(button => button.opacity))} (target 0.4)`, pass: disabled.every(button => button.opacity === '0.4') };
        }
        case 'DS-COLOR-3': {
            const hovered = layout.heights.iconButtons.find(button => button.hovered);
            if (hovered === undefined) {
                return notMeasurable('no hovered icon button');
            }
            const target = facts.iconColours.hoverBg;
            return { value: `hovered [${hovered.label}] ${hovered.background} (target ${target}, rest rgba(0, 0, 0, 0))`, pass: hovered.background === target && hovered.background !== 'rgba(0, 0, 0, 0)' };
        }
        case 'DS-COLOR-7': {
            const hovered = layout.heights.buttons.find(button => button.hovered && button.secondary);
            if (hovered === undefined) {
                return notMeasurable('no hovered secondary button');
            }
            const { hover, rest } = facts.buttonSecondary;
            return { value: `hovered secondary ${hovered.background} (target ${hover}, rest ${rest})`, pass: hovered.background === hover && hovered.background !== rest };
        }
        case 'DS-COLOR-2': {
            // Hovered-selected: not measurable until P2.8a's state.
            const rows = comfortable.filter(row => row.state === 'current' || row.state === 'selected');
            if (rows.length === 0) {
                return notMeasurable('no selected or current row');
            }
            const targetOf = (row: (typeof rows)[number]) => (row.state === 'selected' && row.multi ? facts.listSelection.inactive : row.listFocused ? facts.listSelection.active : facts.listSelection.inactive);
            const { fill, border } = layout.heights.checkSelect;
            const inSelect = (row: (typeof rows)[number]) => row.check === undefined || (sameColour(row.check.fill, fill) && sameColour(row.check.border, border));
            const checkText = (row: (typeof rows)[number]) => (row.checkOff ? '; check off, not read for checkbox.select*' : row.check === undefined ? '' : inSelect(row) ? '; check in checkbox.select*' : `; check not in checkbox.select* (${row.check.fill}/${row.check.border})`);
            return {
                value: rows.map(row => `${row.state} ${row.background} (target ${targetOf(row)}, list ${row.listFocused ? 'focused' : 'not focused'})${checkText(row)}`).join('; '),
                pass: rows.every(row => row.background === targetOf(row) && inSelect(row)),
            };
        }
        case 'DS-DIVIDER-1': {
            if (scope === 'sidebar') {
                // The first pane is unlined; every later one has exactly one line, its own or the sash above it; no row has one (UX-P3.7a).
                const panes = layout.sections.filter(section => section.variant === 'pane');
                if (panes.length === 0) {
                    // Browse results replace the sections: the rows alone keep the rule's "no line between rows" (UX-P3.8).
                    if (facts.rows.length > 0) {
                        const lined = facts.rows.filter(row => row.lineWidth > 0).length;
                        return { value: `no pane header (browse); rows ${facts.rows.length} ${lined === 0 ? 'unlined' : `lined ${lined}`}`, pass: lined === 0 };
                    }
                    return notMeasurable('no pane header');
                }
                const [first, ...later] = panes;
                const linedBySash = later.filter(pane => pane.afterSash === true && pane.lineAbove !== true).length;
                const rowsLined = facts.rows.filter(row => row.lineWidth > 0).length;
                // UX-P3.9 (follow-up 1 of the design-advisor, DO 3): the sash that lines a pane is 1 px in the pane line's colour, inset as the pane.
                const sashLines = later.filter(pane => pane.afterSash === true).map(pane => pane.sashLine);
                const sashOk = (line: (typeof sashLines)[number]): boolean => line !== undefined && near(line.height, 1, 0.5) && line.colour === line.expectedColour && near(line.inset, line.expectedInset, TOLERANCES.coincide);
                const sashText = sashLines.length === 0 ? '' : `; sash ${sashLines.map(line => (line === undefined ? 'unread' : `${line.height} px in ${line.colour}, inset ${line.inset} (target ${line.expectedColour}, ${line.expectedInset})`)).join(', ')}`;
                return {
                    value: `panes ${panes.length}: first ${first.lineAbove === true ? 'lined' : 'unlined'}, ${later.filter(pane => pane.lineAbove === true || pane.afterSash === true).length} lined${linedBySash > 0 ? ' (by the sash)' : ''}; rows ${facts.rows.length} ${rowsLined === 0 ? 'unlined' : `${rowsLined} lined`}${sashText}`,
                    pass: first.lineAbove !== true && later.every(pane => (pane.lineAbove === true) !== (pane.afterSash === true)) && rowsLined === 0 && sashLines.every(sashOk),
                };
            }
            if (scope === 'headers') {
                const rows = layout.sections.filter(section => section.inList === true);
                if (rows.length === 0) {
                    return layout.flatList ? { value: 'no group header (flat list)', pass: true } : notMeasurable('no group row');
                }
                const firsts = rows.filter(row => row.level === 1 && row.posInSet === 1);
                const later = rows.filter(row => row.level === 1 && row.posInSet !== 1);
                const levels = rows.filter(row => row.level !== 1);
                return {
                    value: `group rows ${rows.length}: ${firsts.length === 0 ? 'first not rendered' : 'first unlined'}, ${later.filter(row => row.lineAbove).length} lined, ${levels.length} level row${levels.length === 1 ? '' : 's'} unlined`,
                    pass: firsts.every(row => !row.lineAbove) && later.every(row => row.lineAbove) && levels.every(row => !row.lineAbove),
                };
            }
            if (facts.rows.length === 0) {
                return notMeasurable('no row');
            }
            const lined = facts.rows.filter(row => row.lineWidth > 0).length;
            return { value: `${lined} of ${facts.rows.length} rows with a line`, pass: lined === 0 };
        }
        case 'DS-RADIUS-2': {
            if (comfortable.length === 0) {
                return notMeasurable('no comfortable row');
            }
            const target = facts.lookTokens['--nuiget-radius-row'];
            const bands = comfortable.map(row => row.radius);
            const icons = comfortable.flatMap(row => (row.icon === undefined ? [] : [row.icon.radius]));
            const checks = layout.heights.checkBoxes.map(box => box.radius);
            const actions = layout.heights.iconButtons.map(button => button.radius);
            const countRadius = facts.lookTokens['--nuiget-radius-badge'];
            const labelRadius = facts.lookTokens['--nuiget-radius-label-badge'];
            const counts = layout.heights.badges.filter(badge => badge.count).map(badge => badge.radius);
            const labels = layout.heights.badges.filter(badge => !badge.count).map(badge => badge.radius);
            const badgeClause = `${counts.length === 0 ? '' : `; count badge ${tally(counts)} (target ${countRadius})`}${labels.length === 0 ? '' : `; label badge ${tally(labels)} (target ${labelRadius})`}`;
            return {
                value: `band ${tally(bands)} (target ${target}); icon ${icons.length === 0 ? 'hidden' : tally(icons)} (target ${END_OF_P0.iconRadius})${checks.length === 0 ? '' : `; check ${tally(checks)} (target ${CONTROL_STYLES.checkBoxRadius})`}${actions.length === 0 ? '' : `; icon-button ${tally(actions)} (target ${facts.actionRadius})`}${badgeClause}`,
                pass: bands.every(radius => radius === target) && icons.every(radius => radius === END_OF_P0.iconRadius) && checks.every(radius => radius === CONTROL_STYLES.checkBoxRadius) && actions.every(radius => radius === facts.actionRadius) && counts.every(radius => radius === countRadius) && labels.every(radius => radius === labelRadius),
            };
        }
        case 'DS-COLOR-5': {
            if (scope === 'sash') {
                // UX-P3.9 (DO 1b): an unfocused sash draws no focus ring (a solid focusBorder outline; the outline only, as P2.fix-1).
                const sashes = facts.sashes ?? [];
                const sidebar = state.startsWith('sidebar-');
                const sidebarSuffix = !sidebar || SIDEBAR_SASH_STATUS === 'hard' ? '' : ` (pending ${SIDEBAR_SASH_STATUS.pending})`;
                if (sashes.length === 0) {
                    return (sidebar ? sidebarSashNotShown(facts.sidebarPanes) : sashNotShown(facts.splitFit)) ?? notMeasurable('no sash');
                }
                const painted = sashes.filter(sash => !sash.focused && sash.outlineFocus).length;
                return { value: `sash: ${painted} of ${sashes.filter(sash => !sash.focused).length} unfocused in focusBorder${sidebarSuffix}`, pass: painted === 0 || sidebarSuffix !== '' };
            }
            if (scope === 'tabs') {
                const tabs = layout.heights.tabs;
                const selected = tabs.filter(tab => tab.selected);
                if (selected.length === 0) {
                    return notMeasurable('no selected tab');
                }
                const others = tabs.filter(tab => !tab.selected);
                return {
                    value: `tabs: selected line in panelTitle.activeBorder; ${others.length} others unlined`,
                    pass: selected.every(tab => tab.lineColour === facts.tabColours.indicator) && others.every(tab => tab.lineWidth === 0 || tab.lineColour === 'rgba(0, 0, 0, 0)'),
                };
            }
            if (facts.rows.length === 0) {
                return notMeasurable('no row');
            }
            const painted = facts.rows.reduce((sum, row) => sum + row.focusPainted, 0);
            const coincides = facts.focusCoincides.length === 0 ? '' : `; coincides: ${facts.focusCoincides.join(', ')}`;
            return { value: `${painted} elements of an unfocused row in focusBorder${coincides}`, pass: painted === 0 };
        }
        case 'DS-DIVIDER-6': {
            /** DS-DIVIDER-6's transparent band across the 1 px line: `--nuiget-sash-size`. */
            const SASH_BAND = 4;
            // UX-P3.9 (DO 1a): the sash a 1 px line, its 4 px band transparent at rest, the panes 1 px apart; read at rest.
            const sashes = facts.sashes ?? [];
            const sidebar = state.startsWith('sidebar-');
            const sidebarSuffix = !sidebar || SIDEBAR_SASH_STATUS === 'hard' ? '' : ` (pending ${SIDEBAR_SASH_STATUS.pending})`;
            if (sashes.length === 0) {
                return (sidebar ? sidebarSashNotShown(facts.sidebarPanes) : sashNotShown(facts.splitFit)) ?? notMeasurable('no sash');
            }
            const clear = (colour: string) => colour === 'transparent' || colour === 'rgba(0, 0, 0, 0)';
            // The hit clause (follow-up 1, DO 2): every point the rule names reads as it says.
            const hitText = (sash: (typeof sashes)[number]): string => {
                const hits = sash.hits ?? [];
                const missed = hits.filter(hit => !hit.ok);
                // UX-P3.fix-19: a missed hit prints its point and, for the last row, the rectangles it read; a sidebar line its row's distance.
                const where = (hit: SashHit): string => (hit.at === undefined ? '' : ` at ${hit.at.x},${hit.at.y}`)
                    + (hit.rowBottom === undefined ? '' : ` (row ${hit.rowTop}–${hit.rowBottom}, list bottom ${hit.listBottom ?? 'unread'}, line ${hit.lineTop}–${hit.lineBottom})`);
                const gap = sash.lastRowGap === undefined ? '' : `; last row ${sash.lastRowGap} above the line`;
                return hits.length === 0 ? '; hits unread' : `; hits ${hits.length - missed.length}/${hits.length}${missed.length === 0 ? '' : ` (missed ${missed.map(hit => `${hit.name} on ${hit.hit}${where(hit)}`).join(', ')})`}${gap}`;
            };
            // UX-P3.fix-9: the vertical sash's second height as its own part, so the existing part stays as it was until the flip.
            const secondText = (sash: (typeof sashes)[number]): string => {
                const second = secondYText(sash.secondHits ?? []);
                return second.text === '' ? '' : `; ${second.text}${SASH_SECOND_Y_STATUS === 'hard' ? '' : ` (pending ${SASH_SECOND_Y_STATUS.pending})`}`;
            };
            const own = sashes.every(sash => near(sash.thickness, 1, 0.5) && !clear(sash.background) && near(sash.band.width, SASH_BAND, 0.5) && clear(sash.band.background) && (sash.gap === undefined || near(sash.gap, sash.thickness, 0.5)) && (sash.hits ?? []).length > 0 && (sash.hits ?? []).every(hit => hit.ok));
            const secondPass = SASH_SECOND_Y_STATUS !== 'hard' || sashes.every(sash => secondYText(sash.secondHits ?? []).pass);
            return {
                value: sashes.map(sash => `sash ${sash.thickness} px in ${sash.background}; band ${sash.band.width} px in ${sash.band.background}, delay ${sash.band.delay || 'none'}; gap ${sash.gap ?? 'unread'}${hitText(sash)}${secondText(sash)}`).join('; ') + sidebarSuffix,
                pass: (own || sidebarSuffix !== '') && secondPass,
            };
        }
        case 'DS-ROW-6': {
            // UX-P5.4: the side bar's compact rows keep their severity badge and hide their other label badges at 250 and below.
            if (scope === 'sidebar') {
                const narrow = compactNarrowBadgesClause(layout.rows);
                return { value: narrow.text, pass: narrow.pass };
            }
            const width = facts.listPaneWidth;
            const rows = comfortable;
            if (width === undefined || rows.length === 0) {
                return notMeasurable(width === undefined ? 'no list pane' : 'no comfortable row');
            }
            const target = width <= END_OF_P0.iconHiddenBelow ? 0 : width <= END_OF_P0.iconSmallBelow ? END_OF_P0.iconSmall : END_OF_P0.icon;
            const sizes = rows.map(row => row.icon?.w ?? 0);
            const narrow = width <= END_OF_P0.iconSmallBelow;
            const badgesShown = layout.rows.reduce((sum, row) => sum + (row.compact ? 0 : row.badgesShown), 0);
            const badges = badgesShown === 0 ? `badges hidden ×${layout.rows.filter(row => !row.compact).length}` : `badges shown ${badgesShown}`;
            // UX-P5.fix-47 reading (design-advisor phase-gate ruling of 2026-12-01, DO 4a): the widest shown comfortable badge slot, informational.
            const slots = layout.rows.filter(row => !row.compact).map(row => row.badgeSlot).filter((slot): slot is number => typeof slot === 'number');
            const slotMax = slots.length > 0 ? `; slot max ${Math.max(...slots)}` : '';
            const maxes = layout.rows.filter(row => !row.compact).map(row => row.badgeMax).filter((max): max is number => typeof max === 'number');
            const badgeMax = maxes.length > 0 ? `; badge max ${Math.max(...maxes)}` : '';
            const severityFirst = !narrow && width <= SEVERITY_FIRST_PANE ? severityDroppedClause(layout.rows) : undefined;
            const severityText = severityFirst === undefined ? '' : `; ${severityFirst.text}${DROPPED_BADGES_STATUS === 'hard' ? '' : ` (pending ${DROPPED_BADGES_STATUS.pending})`}`;
            return {
                value: `pane ${width}: icon ${tally(sizes)} (target ${target === 0 ? 'none' : target}); ${badges}${slotMax}${badgeMax}${severityText}`,
                pass: sizes.every(size => near(size, target, tolerance)) && (!narrow || badgesShown === 0) && (severityFirst === undefined || DROPPED_BADGES_STATUS !== 'hard' || severityFirst.pass),
            };
        }
        case 'DS-ICON-3': {
            if (scope === 'fallback') {
                return evaluateFallbackTile(state, comfortable, facts, notMeasurable);
            }
            const pane = facts.listPaneWidth;
            const icons = comfortable.flatMap(row => (row.icon === undefined ? [] : [row.icon]));
            if (pane !== undefined && pane <= END_OF_P0.iconHiddenBelow && comfortable.length > 0 && icons.length === 0) {
                return { value: `hidden (pane ≤ ${END_OF_P0.iconHiddenBelow})`, pass: true };
            }
            if (icons.length === 0) {
                return notMeasurable('no row icon');
            }
            if (pane !== undefined && pane <= END_OF_P0.iconHiddenBelow) {
                return { value: `${tally(icons.map(icon => `${icon.w}×${icon.h}`))} (target none, pane ≤ ${END_OF_P0.iconHiddenBelow})`, pass: false };
            }
            const target = pane !== undefined && pane <= END_OF_P0.iconSmallBelow ? END_OF_P0.iconSmall : END_OF_P0.icon;
            const radii = icons.map(icon => icon.radius).filter(radius => radius !== END_OF_P0.iconRadius);
            return {
                value: `${tally(icons.map(icon => `${icon.w}×${icon.h}`))} (target ${target}×${target})${radii.length > 0 ? `; radius ${tally(radii)} (target ${END_OF_P0.iconRadius})` : ''}`,
                pass: icons.every(icon => near(icon.w, target, tolerance) && near(icon.h, target, tolerance)) && radii.length === 0,
            };
        }
        case 'DS-DENSITY-1': {
            const sidebar = scope === 'sidebar';
            const heights = sidebar ? layout.heights.compactRows : layout.heights.comfortableRows;
            if (heights.length === 0) {
                return notMeasurable(sidebar ? 'no compact row' : 'no comfortable row');
            }
            const target = sidebar ? HEIGHTS.compactRow : HEIGHTS.comfortableRow;
            return { value: `${sidebar ? 'compact' : 'comfortable'} ${tally(heights)} (target ${target})`, pass: heights.every(height => near(height, target, tolerance)) };
        }
        case 'DS-OVERFLOW-1':
            // An empty font family means the collector read no page.
            if (facts.fonts.root === '') {
                return notMeasurable();
            }
            return { value: facts.sideways.length === 0 ? 'no sideways scroll' : `sideways: ${facts.sideways.join('; ')}`, pass: facts.sideways.length === 0 };
        case 'DS-OVERFLOW-4':
            if (layout.viewTitleActions === undefined) {
                return notMeasurable('the suite read no view title');
            }
            return { value: `view-title actions ${layout.viewTitleActions} (target ≤ 4)`, pass: layout.viewTitleActions <= 4 };
        case 'DS-OVERFLOW-3': {
            // UX-P5.fix-23 (opening ruling DO 3): at 200 px and below the side bar placeholder fits its box; wider cells are DS-OVERFLOW-2's.
            if (scope === 'placeholder') {
                const fit = facts.stateCells.placeholderFit;
                if (fit === undefined) {
                    return notMeasurable('no search box placeholder');
                }
                if (layout.width > 200) {
                    return { value: `placeholder judged by DS-OVERFLOW-2 at ${layout.width}`, pass: true };
                }
                return { value: `placeholder "${fit.text}" ${fit.width} of ${fit.room} px at ${layout.width}`, pass: fit.width <= fit.room + tolerance };
            }
            // UX-P5.fix-30 (design-advisor opening ruling DO 5): a scope of its own, never the toolbars' fall-through.
            if (scope === 'headers') {
                return groupHeadersClause(facts.stateCells.groupHeaders);
            }
            const kind = scope === 'details' ? 'details' : scope === 'tabs' ? 'tabs' : scope === 'main-header' ? 'main-header' : 'toolbars';
            const containers = facts.controlsOut.filter(entry => entry.container === kind);
            if (containers.length === 0) {
                if (kind === 'tabs' && layout.browsing) {
                    return { value: 'tab strip not shown (browsing)', pass: true };
                }
                return notMeasurable(`no ${kind}`);
            }
            const reach = containers.map(entry => `${entry.label} ${entry.total - entry.out}/${entry.total} reachable${entry.hidden > 0 ? `, ${entry.hidden} hidden${entry.menu ? ' behind a menu' : ' and no menu'}` : ''}`).join('; ');
            const reachable = containers.every(entry => entry.out === 0);
            const strips = kind === 'tabs' ? containers.map(entry => entry.tabBadges).filter((entry): entry is TabBadges => entry !== undefined && entry.badges.length > 0) : [];
            if (strips.length > 0) {
                const verdicts = strips.map(tabBadgesClause);
                const clause = verdicts.map(verdict => verdict.text).join('; ') + (TAB_BADGES_STATUS === 'hard' ? '' : ` (pending ${TAB_BADGES_STATUS.pending})`);
                // UX-P5.fix-31 (DO 2): the labels sub-clause, printed at every pane; asserted once it is hard.
                const labels = strips.map(tabLabelsClause);
                const labelsText = '; ' + labels.map(verdict => verdict.text).join('; ') + (TAB_LABELS_STATUS === 'hard' ? '' : ` (pending UX-${TAB_LABELS_STATUS.pending})`);
                return { value: `${reach}; ${clause}${labelsText}`, pass: reachable && (TAB_BADGES_STATUS !== 'hard' || verdicts.every(verdict => verdict.pass)) && (TAB_LABELS_STATUS !== 'hard' || labels.every(verdict => verdict.pass)) };
            }
            const collapsible = kind === 'toolbars' ? containers.flatMap(entry => entry.collapsible ?? []) : [];
            const fits = kind === 'toolbars' ? containers.map(entry => entry.toolbarFit).filter((entry): entry is ToolbarFit => entry !== undefined) : [];
            const parts = [reach];
            let pass = reachable;
            if (collapsible.length > 0) {
                const collapsed = collapsedGlyphClause(collapsible, layout.dpr ?? 1);
                parts.push(collapsed.text + (COLLAPSED_GLYPH_STATUS === 'hard' ? '' : ` (pending ${COLLAPSED_GLYPH_STATUS.pending})`));
                pass = pass && (COLLAPSED_GLYPH_STATUS !== 'hard' || collapsed.pass);
            }
            if (fits.length > 0) {
                const fit = toolbarFitClause(fits);
                parts.push(fit.text + (TOOLBAR_FIT_STATUS === 'hard' ? '' : ` (pending ${TOOLBAR_FIT_STATUS.pending})`));
                pass = pass && (TOOLBAR_FIT_STATUS !== 'hard' || fit.pass);
            }
            return { value: parts.join('; '), pass };
        }
        case 'DS-OVERFLOW-5': {
            // UX-P3.fix-15: the main split below and above the sum of both pane minimums.
            if (scope === 'split') {
                if (facts.splitFit === undefined) {
                    return notMeasurable('no split');
                }
                const verdict = splitClause(facts.splitFit);
                return { value: verdict.text + (SPLIT_STATUS === 'hard' ? '' : ` (pending ${SPLIT_STATUS.pending})`), pass: SPLIT_STATUS !== 'hard' || verdict.pass };
            }
            const { toolbar, header } = facts.minContent;
            const split = facts.split;
            if (toolbar === undefined && header === undefined) {
                return notMeasurable('no list toolbar or details header');
            }
            const fits = (part: { scroll: number; client: number } | undefined) => part === undefined || part.scroll <= part.client + tolerance;
            const parts = [
                toolbar === undefined ? 'toolbar absent' : `toolbar min-content ${toolbar.scroll} in ${toolbar.client}`,
                header === undefined ? 'header absent' : `header min-content ${header.scroll} in ${header.client}`,
            ];
            // UX-P3.3b: the sash's percent bounds keep the panes at their px minimums (the list's wins when both cannot fit).
            let boundsHold = true;
            if (split !== undefined && split.width > 0) {
                const listAtMin = tenth(split.min / 100 * split.width);
                const detailsAtMax = tenth(split.width - split.sash - split.max / 100 * split.width);
                const crossed = split.width < split.listMin + split.sash + split.detailsMin;
                boundsHold = crossed ? listAtMin >= split.listMin - TOLERANCES.coincide : listAtMin >= split.listMin - TOLERANCES.coincide && detailsAtMax >= split.detailsMin - TOLERANCES.coincide;
                parts.push(crossed
                    ? `bounds ${split.min}%..${split.max}% crossed, list at ${listAtMin} (≥ ${split.listMin})`
                    : `bounds ${split.min}%..${split.max}% (list ${listAtMin} ≥ ${split.listMin}, details ${detailsAtMax} ≥ ${split.detailsMin})`);
            }
            return { value: parts.join('; '), pass: fits(toolbar) && fits(header) && boundsHold };
        }
        case 'DS-ALIGN-2': {
            // UX-P5.fix-14 (design-advisor opening ruling DO 2): a leading check box sits on its name's first line, within 1.
            // UX-P5.fix-29 (design-advisor opening ruling DO 3): a banner's glyph on its sentence's first line, its action centred on the block.
            // UX-P5.fix-41 (design-advisor opening ruling of 2026-11-30, DO 3): a state outside the banner list shows none; absent facts are
            // not zero.
            if (scope === 'banner-list') {
                const banners = facts.stateCells.bannerMarks;
                if (banners === undefined) {
                    return notMeasurable('no banner facts');
                }
                if (banners.length === 0) {
                    return { value: '0 banners outside the banner list (target 0)', pass: true };
                }
                return { value: `${banners.length} banners outside the banner list (target 0): ${bannerMarkClause(banners).value}`, pass: false };
            }
            if (scope === 'banner-mark') {
                const banners = facts.stateCells.bannerMarks ?? [];
                if (banners.length === 0) {
                    return notMeasurable('no banner');
                }
                return bannerMarkClause(banners);
            }
            if (scope === 'lead-mark') {
                const rows = facts.stateCells.sourceRows ?? [];
                if (rows.length === 0) {
                    return notMeasurable('no source row');
                }
                const deltas = rows.map(row => Math.abs(row.delta));
                const max = deltas.some(delta => !Number.isFinite(delta)) ? Number.NaN : Math.max(...deltas);
                return { value: `${rows.length} rows, check box centre − name line centre max ${Number.isFinite(max) ? tenth(max) : 'not measurable'} (target ≤ 1)`, pass: Number.isFinite(max) && max <= 1 };
            }
            const blocks = facts.factRows ?? [];
            if (blocks.length === 0) {
                return notMeasurable('no facts block');
            }
            const clause = factsPitchClause(blocks);
            return { value: clause.text, pass: clause.pass };
        }
        case 'DS-ALIGN-1': {
            if (facts.factLefts.length === 0) {
                return notMeasurable('no facts block');
            }
            const spreads = facts.factLefts.map(lefts => tenth(Math.max(...lefts) - Math.min(...lefts)));
            return { value: `value left spread ${tally(spreads)} (${facts.factLefts.length} blocks)`, pass: spreads.every(spread => spread <= tolerance) };
        }
        case 'DS-TYPE-1':
            if (facts.fonts.root === '') {
                return notMeasurable();
            }
            return { value: facts.fonts.others.length === 0 ? 'one family' : `other families: ${facts.fonts.others.join(' | ')}`, pass: facts.fonts.others.length === 0 };
        case 'DS-TYPE-4': {
            if (facts.rootLineHeight === undefined) {
                return notMeasurable('no line height');
            }
            const compact = facts.compactLineHeights;
            const value = `line height ${facts.rootLineHeight} (target ${END_OF_P0.lineHeight})${compact.length > 0 ? `; compact rows ${tally(compact)} (target ${END_OF_P0.compactRow})` : ''}`;
            return { value, pass: near(facts.rootLineHeight, END_OF_P0.lineHeight, tolerance) && compact.every(height => near(height, END_OF_P0.compactRow, tolerance)) };
        }
        case 'DS-TYPE-6': {
            if (facts.metaText.length === 0) {
                // UX-P3.fix-17: a side bar cell whose every compact row has its version collapsed behind the name (DS-ROW-5's yield
                // order) draws no metadata; the collapsed versions are read by computed style instead. Never a pass on zero elements.
                const collapsed = facts.collapsedVersions ? facts.collapsedVersions : [];
                if (scope !== 'sidebar' || collapsed.length === 0) {
                    return notMeasurable('no row metadata');
                }
                const compactRows = facts.rows.filter(row => row.compact).length;
                const colours = metaColours(collapsed, facts, 'off');
                return {
                    value: `no metadata shown: version collapsed in ${collapsed.length} of ${compactRows} compact rows (DS-ROW-5); computed ${tally(collapsed.map(text => text.fontSize))} (target ${END_OF_P0.metaFont}); ${colours.text}`,
                    pass: collapsed.length === compactRows && collapsed.every(text => Math.abs(text.fontSize - END_OF_P0.metaFont) <= tolerance) && colours.pass,
                };
            }
            const meta = facts.metaText.filter(text => text.kind === 'meta');
            const description = facts.metaText.filter(text => text.kind === 'description');
            const colours = metaColours(meta, facts);
            const sizes = (texts: typeof meta) => tally(texts.map(text => text.fontSize));
            const authors = meta.filter(text => text.authors === true);
            const authorsClause = authors.length === 0 ? '' : `; authors ${tally(authors.map(text => text.fontWeight ?? ''))} (target 600)`;
            return {
                value: `meta ${sizes(meta)} (target ${END_OF_P0.metaFont})${description.length > 0 ? `; description ${sizes(description)} (target ${END_OF_P0.descriptionFont})` : ''}; ${colours.text}${authorsClause}`,
                pass: meta.every(text => Math.abs(text.fontSize - END_OF_P0.metaFont) <= tolerance) && description.every(text => Math.abs(text.fontSize - END_OF_P0.descriptionFont) <= tolerance) && colours.pass && authors.every(text => text.fontWeight === '600'),
            };
        }
        case 'DS-ROW-4': {
            if (facts.rows.length === 0) {
                return notMeasurable('no row');
            }
            const counts = facts.rows.map(row => row.actions);
            return { value: `visible actions per row ${tally(counts)} (at most ${END_OF_P0.actionsAtMost})`, pass: counts.every(count => count <= END_OF_P0.actionsAtMost) };
        }
        case 'DS-COPY-2': {
            if (facts.detailsLabels.length === 0) {
                return notMeasurable('no label');
            }
            const off = facts.detailsLabels.filter(text => text.endsWith(':') || text === 'Author(s)');
            return { value: off.length === 0 ? `labels ${facts.detailsLabels.length}: ok` : `labels ${facts.detailsLabels.length}; off: ${off.map(text => `"${text}"`).join(', ')}`, pass: off.length === 0 };
        }
        case 'DS-COPY-3': {
            if (facts.copyEnds.length === 0) {
                return notMeasurable('no empty state or banner');
            }
            const open = facts.copyEnds.filter(entry => !entry.text.endsWith('.'));
            return { value: open.length === 0 ? `${facts.copyEnds.length} end with a full stop` : `no full stop: ${open.map(entry => `${entry.kind} "${entry.text}"`).join('; ')}`, pass: open.length === 0 };
        }
        default:
            return undefined;
    }
}

/**
 * DS-TYPE-6's colour clause (UX-P4.6, design-advisor follow-up ruling of 2026-11-18): a selected text is not read for colour,
 * a hovered one must be list.hoverForeground, every other one descriptionForeground.
 */
function metaColours(texts: ReadonlyArray<{ colour: string; selected: boolean; hovered?: boolean }>, facts: EndOfP0, noun = 'meta off'): { text: string; pass: boolean } {
    const resting = texts.filter(text => !text.selected && text.hovered !== true);
    const hovered = texts.filter(text => !text.selected && text.hovered === true);
    const off = resting.filter(text => !sameColour(text.colour, facts.descriptionForeground)).length;
    const hoverOff = hovered.filter(text => !sameColour(text.colour, facts.listHoverForeground ?? '')).length;
    return { text: `${off} ${noun} descriptionForeground; hovered ${hovered.length} in list.hoverForeground, ${hoverOff} off`, pass: off === 0 && hoverOff === 0 };
}

/** UX-P1.1: the font ramp, the two weights and the look table. */
function evaluateType(definition: RuleDefinition, layout: Layout, look: 'modern' | 'classic'): { value: string; pass: boolean } | undefined {
    const facts = layout.endOfP0;
    const notMeasurable = (why: string) => ({ value: `${NOT_MEASURABLE} (${why})`, pass: false });
    switch (definition.id) {
        case 'DS-TYPE-2': {
            if (facts.textStyles.length === 0) {
                return notMeasurable('no text');
            }
            const offRamp = (sizes: number[]) => sizes.filter(size => !FONT_RAMP.some(step => Math.abs(step - size) <= definition.tolerance));
            const off = offRamp(facts.textStyles.map(text => text.fontSize));
            // UX-P3.4 (design-advisor ruling of 2026-11-07): README headings are on the ramp; the README body stays exempt.
            const headings = facts.readmeHeadings ?? [];
            const headingsOff = offRamp(headings);
            const readme = headings.length === 0 ? '' : headingsOff.length === 0 ? `; readme headings ${headings.length} on the ramp` : `; readme headings off the ramp: ${tally(headingsOff)}`;
            return { value: `${off.length === 0 ? `${tally(facts.textStyles.map(text => text.fontSize))} on the ramp` : `off the ramp: ${tally(off)}`}${readme}`, pass: off.length === 0 && headingsOff.length === 0 };
        }
        case 'DS-TYPE-3': {
            if (facts.textStyles.length === 0) {
                return notMeasurable('no text');
            }
            const off = facts.textStyles.filter(text => ![400, 600].includes(text.fontWeight) && !(text.fontWeight === 700 && text.header && facts.dataLook !== 'modern'));
            return { value: off.length === 0 ? `weights ${tally(facts.textStyles.map(text => text.fontWeight))}` : `off: ${tally(off.map(text => text.fontWeight))}`, pass: off.length === 0 };
        }
        case 'DS-ICON-4': {
            if (facts.verifiedMarks.length === 0) {
                return notMeasurable('no Verified mark');
            }
            const offSize = facts.verifiedMarks.filter(mark => mark.w !== mark.h || mark.w !== 12);
            const offColour = facts.verifiedMarks.filter(mark => !sameColour(mark.colour, facts.verifiedForeground));
            return { value: `${facts.verifiedMarks.length} marks, ${tally(facts.verifiedMarks.map(mark => `${mark.w}×${mark.h}`))}; ${offColour.length} off ${facts.verifiedForeground}`, pass: offSize.length === 0 && offColour.length === 0 };
        }
        case 'DS-LOOK-1': {
            if (Object.keys(facts.lookTokens).length === 0) {
                return notMeasurable('no root');
            }
            const off = LOOK_TOKENS.filter(name => facts.lookTokens[name] !== LOOK_TABLE[name][look]);
            return { value: off.length === 0 ? `${LOOK_TOKENS.length} tokens as ${look}` : `${look}: ${off.map(name => `${name} ${facts.lookTokens[name] ?? ''} (target ${LOOK_TABLE[name][look]})`).join('; ')}`, pass: off.length === 0 };
        }
        default:
            return undefined;
    }
}

/** DS-FOCUS-1's ring offset per control kind (design-system.md). */
const FOCUS = { inside: -1, sidebarHeaderModern: -2, outside: 2, width: 1 } as const;

const outlineText = (outline: Outline): string => `outline ${outline.width} ${outline.style} ${outline.colour} offset ${outline.offset}`;
const isRing = (outline: Outline, style: string, colour: string, tolerance: number): boolean =>
    near(outline.width, FOCUS.width, tolerance) && outline.style === style && sameColour(outline.colour, colour);

/**
 * The rules registered with the theme dump (UX-P0.14, design-advisor rulings of 2026-10-24): value and verdict, or
 * undefined for another rule.
 */
function evaluateFocusAndState(definition: RuleDefinition, scope: Scope, state: string, layout: Layout, look: 'modern' | 'classic'): { value: string; pass: boolean } | undefined {
    const tolerance = definition.tolerance;
    const facts = layout.endOfP0;
    const notMeasurable = (why: string) => ({ value: `${NOT_MEASURABLE} (${why})`, pass: false });
    const { focus, focusColours } = facts;
    switch (definition.id) {
        case 'DS-TYPE-7': {
            const parts = [['panel', facts.titles.panel, 13], ['details', facts.titles.details, 18], ['dialog', facts.titles.dialog, 18]] as const;
            const shownTitles = parts.filter(([, title]) => title !== undefined);
            if (shownTitles.length === 0) {
                return notMeasurable('no title');
            }
            const meets = ([, title, size]: (typeof parts)[number]) => title !== undefined && near(Number.parseFloat(title.fontSize), size, tolerance) && title.fontWeight === '600';
            return { value: shownTitles.map(([name, title, size]) => `${name} ${title?.fontSize}/${title?.fontWeight} (target ${size}px/600)`).join('; '), pass: shownTitles.every(meets) };
        }
        case 'DS-TYPE-9': {
            if (facts.headings.length === 0) {
                return notMeasurable('no heading');
            }
            const off = facts.headings.filter(heading => !(heading.weight === '400' || heading.weight === '600' || (heading.weight === '700' && heading.sectionTitle && look === 'classic')));
            return { value: `headings ${facts.headings.length}: ${tally(facts.headings.map(heading => `${heading.tag} ${heading.weight}`))}${off.length === 0 ? '' : `; off: ${off.map(heading => `${heading.tag} ${heading.weight}`).join(', ')}`}`, pass: off.length === 0 };
        }
        case 'DS-DIVIDER-4': {
            const { key, header, tabStrips, groupLines } = facts.dividers;
            if (header === undefined) {
                return notMeasurable('no header');
            }
            const all = [header, ...tabStrips, ...groupLines];
            return { value: `header ${header}, tab strips ${tabStrips.length === 0 ? 'none' : tally(tabStrips)}, group lines ${groupLines.length === 0 ? 'none' : tally(groupLines)} = settings.headerBorder ${key}`, pass: all.every(colour => colour === key) };
        }
        case 'DS-TYPE-5': {
            const titled = layout.sections.filter(section => section.hasTitle === true && section.title !== undefined && (scope === 'sidebar' || section.variant !== 'pane'));
            if (titled.length === 0) {
                if (scope === 'headers' && noListCell(layout, state)) {
                    return { value: 'no group header (no list)', pass: true };
                }
                return layout.flatList ? { value: 'no group header (flat list)', pass: true } : notMeasurable('no header');
            }
            const pane = look === 'classic' ? { size: 11, weight: '700', transform: 'uppercase' } : { size: 12, weight: '600', transform: facts.uppercaseHeaders ? 'uppercase' : 'capitalize' };
            const target = (section: SectionBox) => (section.variant === 'level' ? { size: 13, weight: '600', transform: 'none' } : pane);
            const describe = (title: { fontSize: string; fontWeight: string; textTransform: string }) => `${title.fontSize}/${title.fontWeight}/${title.textTransform}`;
            const named = (spec: { size: number; weight: string; transform: string }) => `${spec.size}px/${spec.weight}/${spec.transform}`;
            const off = titled.filter(section => {
                const spec = target(section);
                const title = section.title as NonNullable<SectionBox['title']>;
                return !near(Number.parseFloat(title.fontSize), spec.size, tolerance) || title.fontWeight !== spec.weight || title.textTransform !== spec.transform;
            });
            const groups = ['group', 'pane', 'level'].flatMap(variant => {
                const list = titled.filter(section => section.variant === variant);
                return list.length === 0 ? [] : [`${variant} ×${list.length}: ${tally(list.map(section => describe(section.title as NonNullable<SectionBox['title']>)))} (target ${named(target(list[0]))})`];
            });
            return { value: `${groups.join('; ')}${off.length === 0 ? '' : `; off: ${off.map(section => `${section.id} ${describe(section.title as NonNullable<SectionBox['title']>)} (target ${named(target(section))})`).join(', ')}`}`, pass: off.length === 0 };
        }
        case 'DS-COPY-5': {
            const headers = layout.sections.filter(section => section.variant === 'pane' || section.variant === 'group' || section.variant === 'level' || section.inList === true);
            const tabs = layout.heights.tabs;
            if (headers.length === 0 && tabs.length === 0) {
                return layout.browsing ? { value: 'no header; tab strip not shown (browsing)', pass: true } : notMeasurable('no header');
            }
            const textCount = /\(\d+( of \d+)?\)/;
            const texts = headers.filter(section => textCount.test(section.titleText ?? ''));
            const tabTexts = tabs.filter(tab => /\(\d+\)/.test(tab.text ?? ''));
            const badges = headers.reduce((sum, section) => sum + (section.countBadges ?? 0), 0);
            const tabBadges = tabs.reduce((sum, tab) => sum + (tab.countBadges ?? 0), 0);
            return {
                value: `headers ${headers.length}: count badges ${badges}, "(N)" texts ${texts.length}${tabs.length === 0 ? '' : `; tabs ${tabs.length}: count badges ${tabBadges}${tabTexts.length === 0 ? '' : `, "(N)" texts ${tabTexts.length}`}`}`,
                pass: texts.length === 0 && tabTexts.length === 0,
            };
        }
        case 'DS-TYPE-8': {
            const badges = layout.heights.badges;
            if (badges.length === 0) {
                const narrow = narrowNoBadgeClause(layout.rows);
                return narrow === undefined ? notMeasurable('no badge') : { value: narrow.text, pass: narrow.pass };
            }
            const target = CONTROL_STYLES.countBadge[look].fontSize;
            return { value: `badges ${badges.length}: ${tally(badges.map(badge => badge.fontSize))} (target ${target})`, pass: badges.every(badge => near(Number.parseFloat(badge.fontSize), Number.parseFloat(target), tolerance)) };
        }
        case 'DS-HC-1': {
            const badges = layout.heights.badges;
            if (badges.length === 0) {
                const narrow = narrowNoBadgeClause(layout.rows);
                return narrow === undefined ? notMeasurable('no badge') : { value: narrow.text, pass: narrow.pass };
            }
            const line = facts.contrastBorder;
            if (line === '' || line === 'rgba(0, 0, 0, 0)' || line === 'transparent') {
                return { value: 'not a high-contrast theme', pass: true };
            }
            const untoned = badges.filter(badge => badge.toned !== true);
            const toned = badges.filter(badge => badge.toned === true);
            // 1 px as the device snaps it: one device pixel at a fractional ratio (UX-P4.fix-24).
            const onePx = (width: number | undefined): boolean => width !== undefined && isSnappedLine(width, 1, layout.dpr ?? 1);
            return {
                value: `badges ${badges.length}: 1 px contrastBorder ×${untoned.filter(badge => onePx(badge.borderWidth) && badge.borderColor === line).length}${toned.length === 0 ? '' : `; toned 1 px ×${toned.filter(badge => onePx(badge.borderWidth)).length}`}`,
                pass: untoned.every(badge => onePx(badge.borderWidth) && badge.borderColor === line) && toned.every(badge => onePx(badge.borderWidth)),
            };
        }
        case 'DS-FOCUS-1': {
            // UX-P5.fix-14 (design-advisor opening ruling DO 2): a focused invalid field's border and ring both take the error colour.
            if (scope === 'invalid-field') {
                if (focus === undefined || focus.kind !== 'input' || focus.invalid !== true || !focus.inLayer) {
                    return notMeasurable('no focused invalid text field in a layer');
                }
                const error = focusColours.inputErrorBorder ?? '';
                const border = focus.borderColour ?? '';
                const ring = isRing(focus.outline, 'solid', error, tolerance) && near(focus.outline.offset, -1, tolerance);
                return {
                    value: `${focus.label} invalid and focused: border ${border}, ${outlineText(focus.outline)} (target border and ring ${error || 'unset'}, ring 1 solid at -1)`,
                    pass: sameColour(border, error) && ring,
                };
            }
            const kinds: ReadonlyArray<FocusFacts['kind']> = scope === 'tabs' ? ['tab'] : ['input', 'select', 'button', 'checkbox', 'header', 'link', 'empty'];
            // The rule names the offsets of inputs, selects, tabs, headers, check boxes and text buttons, not icon buttons.
            if (scope !== 'tabs' && focus?.kind === 'icon-button') {
                return notMeasurable(`icon button ${focus.label}: DS-FOCUS-1 names no offset for it`);
            }
            if (focus === undefined || !kinds.includes(focus.kind)) {
                return notMeasurable(scope === 'tabs' ? 'no focused tab' : 'no focused control');
            }
            const offset = focus.kind === 'checkbox' || focus.kind === 'button' ? FOCUS.outside
                : focus.kind === 'header' && focus.variant === 'pane' && look === 'modern' ? FOCUS.sidebarHeaderModern : FOCUS.inside;
            const colour = focusColours.focusBorder;
            const ring = isRing(focus.outline, 'solid', colour, tolerance) && near(focus.outline.offset, offset, tolerance);
            // UX-P4.4 (GOLDEN ruling DO 2): a focused empty slot fills its list's box, so its ring rings the whole list view.
            if (focus.kind === 'empty') {
                const band = focus.band;
                const fills = band !== undefined && (['left', 'top', 'right', 'bottom'] as const).every(edge => near(focus.box[edge], band[edge], tolerance));
                const extent = band === undefined ? 'no list box' : `slot ${tenth(focus.box.right - focus.box.left)}×${tenth(focus.box.bottom - focus.box.top)} in list ${tenth(band.right - band.left)}×${tenth(band.bottom - band.top)}`;
                return {
                    value: `${focus.kind} ${focus.label}: ${outlineText(focus.outline)} (target 1 solid ${colour || 'unset'} offset ${offset}); ${extent} (target equal)`,
                    pass: ring && fills,
                };
            }
            return {
                value: `${focus.kind} ${focus.label}: ${outlineText(focus.outline)} (target 1 solid ${colour || 'unset'} offset ${offset})`,
                pass: ring,
            };
        }
        case 'DS-FOCUS-2': {
            if (focus === undefined || focus.kind !== 'option' || focus.band === undefined) {
                return notMeasurable('no focused row');
            }
            // The ring's outer edge lies offset + width outside the option's border box.
            const grow = focus.outline.offset + focus.outline.width;
            const band = focus.band;
            const delta = tenth(Math.max(Math.abs(focus.box.left - grow - band.left), Math.abs(focus.box.right + grow - band.right), Math.abs(focus.box.top - grow - band.top), Math.abs(focus.box.bottom + grow - band.bottom)));
            const colour = focusColours.listFocusOutline;
            return {
                value: `${focus.label}: ${outlineText(focus.outline)} (target 1 solid ${colour || 'unset'} offset ${FOCUS.inside}); ring ${delta} from the band`,
                pass: isRing(focus.outline, 'solid', colour, tolerance) && near(focus.outline.offset, FOCUS.inside, tolerance) && delta <= tolerance,
            };
        }
        case 'DS-FOCUS-3': {
            if (scope === 'dialog-focus') {
                if (focus === undefined || !focus.inLayer) {
                    return notMeasurable('no focused element inside the dialog');
                }
                const colour = focusColours.focusBorder;
                const outside = focus.kind === 'button' || focus.kind === 'checkbox';
                const ring = isRing(focus.outline, 'solid', colour, tolerance) && (!outside || near(focus.outline.offset, FOCUS.outside, tolerance));
                const drawn = focus.outline.style !== 'none' && focus.outline.width > 0;
                return {
                    value: `${focus.kind} ${focus.label} in the dialog: ${drawn ? outlineText(focus.outline) : 'none'} (target 1 solid ${colour || 'unset'}${outside ? `, offset ${FOCUS.outside}` : ''}, main panel, ${look})`,
                    pass: ring,
                };
            }
            const kind = scope === 'tabs' ? 'tab' : 'option';
            if (focus === undefined || focus.kind !== kind) {
                return notMeasurable(`no focused ${scope === 'tabs' ? 'tab' : 'row'} after the click`);
            }
            const drawn = focus.outline.style !== 'none' && focus.outline.width > 0;
            return { value: `${focus.label} after a click: ${drawn ? outlineText(focus.outline) : 'no ring'} (target a ring, main panel, ${look})`, pass: drawn };
        }
        case 'DS-FOCUS-4': {
            const colour = focusColours.contrastActiveBorder;
            const marked = facts.rows.filter(row => !row.focused && (row.state === 'current' || row.state === 'selected'));
            const focused = facts.rows.filter(row => row.focused);
            if (marked.length === 0 && focused.length === 0) {
                return notMeasurable('no selected or focused row');
            }
            const rings = (rows: typeof focused) => (rows.length === 0 ? 'none' : tally(rows.map(row => `${row.outline.width} ${row.outline.style} ${row.outline.colour}`)));
            return {
                value: `selected ${rings(marked)} (target 1 dotted ${colour || 'unset'}); focused ${rings(focused)} (target 1 solid); hovered not measurable (no high-contrast hover state)`,
                pass: marked.every(row => isRing(row.outline, 'dotted', colour, tolerance)) && focused.every(row => isRing(row.outline, 'solid', colour, tolerance)),
            };
        }
        case 'DS-STATE-1':
        case 'DS-STATE-2':
        case 'DS-STATE-3':
        case 'DS-STATE-4':
        case 'DS-COLOR-1':
            return evaluateStateCell(definition, state, facts);
        case 'DS-STATE-6':
            return busyRowsVerdict(facts.stateCells.busyRows ?? [], facts.iconColours, definition.tolerance, BUSY_EXPECTED[state]);
        case 'DS-STATE-7': {
            if (facts.fonts.root === '') {
                return notMeasurable('no page');
            }
            const { unselectable } = facts;
            if (facts.disabled.length === 0 && unselectable.length === 0) {
                return { value: '0 disabled', pass: true };
            }
            const silent = [...facts.disabled.filter(entry => entry.reason === ''), ...unselectable.filter(row => !row.transitive && row.status === '')];
            return {
                value: `${facts.disabled.length} disabled, ${unselectable.length} unselectable (${unselectable.filter(row => row.transitive).length} under Transitive), ${silent.length} without a reason${silent.length > 0 ? `: ${tally(silent.map(entry => entry.label))}` : ''}`,
                pass: silent.length === 0,
            };
        }
        default:
            return undefined;
    }
}

/**
 * A first load or a failed read of a single project: the tree has no group row yet (follow-up 3, UX-P2.8b); or, in an
 * Updates cell of one project without an update to list, a list with no row (UX-P3.1a, UX-P3.1b). The second clause is
 * keyed to those states so a hard Installed cell that lost its group row still fails.
 */
function noListCell(layout: Layout, state: string): boolean {
    const cells = layout.endOfP0.stateCells;
    return cells.skeletonRows > 0 || cells.banners.some(banner => banner.severity === 'error') || (UPDATES_NO_LIST_STATES.includes(state) && cells.rows === 0);
}

/** The Installed cells (design-system.md §9, UX-P2.8b). */
/**
 * A tree scrolled past every group header has none to read: DS-GRID-2b and DS-INSET-3's headers answer so and pass, never at
 * scrollTop 0 and never on a flat list (design-advisor ruling of 2026-11-08, UX-P3.fix-1 follow-up 1).
 */
function scrolledPastHeaders(layout: Layout): { value: string; pass: boolean } | undefined {
    const top = layout.listScrollTop ?? 0;
    return !layout.flatList && top > 0 ? { value: `no group header in the window (scrollTop ${top})`, pass: true } : undefined;
}

/**
 * The status of the zoomed cell's readings (UX-P4.10, design-advisor ruling of 2026-11-20, DO 9 and 12, follow-up 2): hard, so
 * a hard red of the cell fails the zoom describe. The three rules the reading dispatch read red at a fractional ratio (MS-8,
 * DS-COLOR-4, DS-HC-1) were helper defects, read since UX-P4.fix-24 against the device's snap (`snappedLine`) and the host
 * frame's width (MS-8's `docDelta`).
 */
export const ZOOM_STATUS: RuleStatus = 'hard';

/**
 * DS-ALIGN-2 `banner-mark` (UX-P5.fix-29, design-advisor opening ruling of 2026-11-29, DO 3): every banner's glyph centre within 1 of
 * its sentence's first line's centre, and every banner button's centre within 1 of the banner's content-box centre.
 */
export function bannerMarkClause(banners: ReadonlyArray<{ delta: number; lines: number; action: number | null }>): { value: string; pass: boolean } {
    // A missing value (NaN in the page, `null` over WebDriver) is not measurable, never 0.
    const measured = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
    const glyphs = banners.map(banner => (measured(banner.delta) ? Math.abs(banner.delta) : Number.NaN));
    // A banner without a button reads `null`, `undefined` once the layout's nulls are dropped.
    const actions = banners.flatMap(banner => (typeof banner.action === 'number' ? [Math.abs(banner.action)] : []));
    const finite = [...glyphs, ...actions].every(value => Number.isFinite(value));
    const glyphMax = Math.max(...glyphs);
    const actionMax = actions.length === 0 ? undefined : Math.max(...actions);
    const wrapped = banners.filter(banner => banner.lines > 1).length;
    const maxLines = Math.max(...banners.map(banner => banner.lines));
    const show = (value: number): string => (Number.isFinite(value) ? `${tenth(value)}` : 'not measurable');
    const value = `${banners.length} banners (${wrapped} wrapped, max ${maxLines} lines), glyph centre − first line centre max ${show(glyphMax)} (target ≤ 1), action centre − block centre max ${actionMax === undefined ? 'none' : show(actionMax)} (target ≤ 1)`;
    return { value, pass: finite && glyphMax <= 1 && (actionMax === undefined || actionMax <= 1) };
}

/**
 * DS-OVERFLOW-3 `headers` (UX-P5.fix-30, design-advisor opening ruling of 2026-11-29, DO 5): at a pane of 250 or less a main-list group
 * header shows no label badge (they leave the pixels and stay in the row's name), above it none is clipped; never a cut badge or a title
 * drawn zero-wide. A window with no group header has no subject (the UX-P3.fix-1 answer).
 */
export function groupHeadersClause(headers: StateCells['groupHeaders']): { value: string; pass: boolean } {
    if (headers === undefined) {
        return { value: `${NOT_MEASURABLE} (no group-header facts)`, pass: false };
    }
    if (headers.headers === 0) {
        return { value: 'no group header in the window', pass: true };
    }
    const floor = headers.pane <= 250;
    const value = `pane ${headers.pane}; group headers ${headers.headers}; label badges shown ${headers.shown}, clipped ${headers.clipped}, cut ${headers.cut}; titles zero-wide ${headers.zeroWide}`;
    return { value, pass: (floor ? headers.shown === 0 : headers.clipped === 0) && headers.cut === 0 && headers.zeroWide === 0 };
}

/** The body line of a wrapped leaf (13 px at 1.4) and the most block space a wrapped comfortable leaf keeps on each side. */
const MAIN_LEAF_LINE = 18.2;
const MAIN_LEAF_SPACE = 4;

/**
 * DS-TYPE-4 `message-leaf-main` (UX-P5.fix-30, DO 6): one line is the group row's height; n lines are n × 18.2 plus twice the block space
 * min(4, (row − 18.2) / 2), so M 44.4 and C 40.2 for two lines.
 */
export function mainLeafClause(leaves: NonNullable<StateCells['mainLeaves']>, tolerance: number): { value: string; pass: boolean } {
    if (leaves.length === 0) {
        return { value: `${NOT_MEASURABLE} (no comfortable message leaf)`, pass: false };
    }
    const targetOf = (leaf: { lines: number; minHeight: number }): number => (leaf.lines <= 1 ? leaf.minHeight : tenth(leaf.lines * MAIN_LEAF_LINE + 2 * Math.min(MAIN_LEAF_SPACE, (leaf.minHeight - MAIN_LEAF_LINE) / 2)));
    const holds = (leaf: NonNullable<StateCells['mainLeaves']>[number]): boolean => leaf.lines >= 1 && Number.isFinite(leaf.above) && Number.isFinite(leaf.below)
        && Math.abs(leaf.height - targetOf(leaf)) <= tolerance && (leaf.lines === 1 || Math.abs(leaf.lineHeight - MAIN_LEAF_LINE) <= tolerance);
    return {
        value: leaves.map(leaf => `${leaf.lines} line${leaf.lines === 1 ? '' : 's'}: height ${leaf.height}, line ${leaf.lineHeight}, above ${leaf.above}, below ${leaf.below} (target ${targetOf(leaf)}${leaf.lines > 1 ? `, line ${MAIN_LEAF_LINE}` : ''})`).join('; '),
        pass: leaves.every(holds),
    };
}

/**
 * How a busy row's status word is drawn (DS-STATE-6, UX-P7.fix-12): `whole`, `gone` (wrapped past its facts line's one clipped line),
 * `hidden` (a compact row's, read out only), `cut` (anything else, a vertical sliver included) or `none` (no status element).
 */
export type BusyStatusFit = 'whole' | 'gone' | 'hidden' | 'cut' | 'none';

/**
 * DS-STATE-6's status clause (UX-P7.fix-12, design-advisor opening ruling DO 3): a busy comfortable row's word is drawn whole or not
 * at all, never cut on either axis; `none` counts as cut. Empty when no row carries a reading.
 */
export function busyStatusClause(fits: ReadonlyArray<BusyStatusFit | undefined>): { text: string; pass: boolean } {
    const read = fits.filter((fit): fit is BusyStatusFit => fit !== undefined);
    if (read.length === 0) {
        return { text: '', pass: true };
    }
    const count = (kind: BusyStatusFit) => read.filter(fit => fit === kind).length;
    const cut = count('cut') + count('none');
    const hidden = count('hidden');
    return { text: `status whole ${count('whole')}, gone ${count('gone')}, cut ${cut}${hidden > 0 ? `, hidden ${hidden}` : ''}`, pass: cut === 0 };
}

/** The words a busy row's status may read (DS-STATE-6, UX-P4.7; Finishing while a successful edit waits for its list, X31, UX-P4.8c). */
const BUSY_WORDS = ['Installing', 'Updating', 'Uninstalling', 'Restoring', 'Queued', 'Finishing'];

/**
 * The words each busy cell's rows read, in document order (UX-P5.fix-5, design-advisor opening ruling DO 4): a cell that reads any
 * other word, or another number of rows, is red. The side bar cell's FluentValidation is busy in its Installed pane and, when the
 * pane is shown, in its Updates pane (`isPackageBusy(…, true)`): one or two rows, each Uninstalling.
 */
export const BUSY_EXPECTED: Readonly<Record<string, { words: readonly string[]; upTo?: number }>> = {
    'main-installed-busy': { words: ['Uninstalling', 'Queued'] },
    'sidebar-installed-busy': { words: ['Uninstalling'], upTo: 2 },
};

/** Whether a cell's busy rows read the words it holds (`BUSY_EXPECTED`); a cell without an entry holds none. */
export function busyWordsVerdict(statuses: readonly string[], expected: { words: readonly string[]; upTo?: number } | undefined): { text: string; pass: boolean } {
    if (expected === undefined) {
        return { text: '', pass: true };
    }
    const { words, upTo } = expected;
    const pass = upTo === undefined
        ? statuses.length === words.length && statuses.every((word, index) => word === words[index])
        : statuses.length >= 1 && statuses.length <= upTo && statuses.every(word => word === words[0]);
    const wanted = upTo === undefined ? words.join(', ') : `${words[0]} ×1–${upTo}`;
    return { text: `words ${statuses.join(', ')} (target ${wanted})`, pass };
}

/**
 * The colour role of an action glyph (DS-ICON-2): disabled, the severity button, the current row of a focused list (or its
 * one selected row), else `icon.foreground`. `label` is DS-ICON-2's printed text, `role` the bare key. One function for the
 * icon buttons and for the spinner that stands in for one (DS-STATE-6, UX-P4.fix-15).
 */
export function actionIconRole(entry: { disabled?: boolean; severity?: boolean; band?: 'current' | 'selected'; listFocused?: boolean; multi?: boolean }, colours: { icon: string; active: string; disabled: string; warning: string }): { label: string; role: string; colour: string } {
    if (entry.disabled) {
        return { label: 'disabled disabledForeground', role: 'disabledForeground', colour: colours.disabled };
    }
    if (entry.severity) {
        return { label: 'severity problemsWarningIcon.foreground', role: 'problemsWarningIcon.foreground', colour: colours.warning };
    }
    if (entry.listFocused && (entry.band === 'current' || (entry.band === 'selected' && !entry.multi))) {
        return { label: 'current row list.activeSelectionIconForeground', role: 'list.activeSelectionIconForeground', colour: colours.active };
    }
    return { label: 'colour icon.foreground', role: 'icon.foreground', colour: colours.icon };
}

/**
 * DS-STATE-6 (UX-P4.fix-13, UX-P4.fix-15): every busy row has `aria-busy` on its option, a 16 × 16 spinner glyph in its action
 * slot whose end stands 6 inside the band (DS-INSET-3 a), whose glyph stands 3 inside the slot's end where the action's glyph
 * stood, and whose centre is the band's; the glyph in the colour role of the action it replaced (DS-ICON-2); no button left in
 * the slot, and its "-ing" word or Queued.
 */
export function busyRowsVerdict(rows: NonNullable<StateCells['busyRows']>, colours: { icon: string; active: string; disabled: string; warning: string }, tolerance: number, expected?: { words: readonly string[]; upTo?: number }): { value: string; pass: boolean } {
    if (rows.length === 0) {
        return { value: `${NOT_MEASURABLE} (no busy row)`, pass: false };
    }
    const parts = rows.map(row => {
        const off: string[] = [];
        if (!row.ariaBusy) {
            off.push('no aria-busy');
        }
        if (row.glyph === undefined) {
            off.push('no spinner glyph');
        } else if (row.glyph.w !== 16 || row.glyph.h !== 16) {
            off.push(`glyph ${row.glyph.w}×${row.glyph.h}`);
        }
        if (row.slotEnd === undefined || Math.abs(row.slotEnd - 6) > tolerance) {
            off.push(`slot end ${row.slotEnd ?? 'none'} (target 6)`);
        }
        if (row.centreDy !== undefined && Math.abs(row.centreDy) > tolerance) {
            off.push(`centre Δy ${row.centreDy}`);
        }
        if (row.slotEnd !== undefined && row.glyphEnd !== undefined) {
            // Both ends are rounded to 0.1; their difference is rounded again so 9.3 − 6.3 reads 3 (no tolerance).
            const inset = Math.round((row.glyphEnd - row.slotEnd) * 10) / 10;
            if (inset !== 3) {
                off.push(`glyph inset ${inset} (target 3)`);
            }
        }
        const role = actionIconRole(row, colours);
        if (row.colour !== undefined && row.colour !== role.colour) {
            off.push(`colour ${row.colour} (expected ${role.role})`);
        }
        if (row.actions > 0) {
            off.push(`${row.actions} action${row.actions === 1 ? '' : 's'} beside the spinner`);
        }
        if (!BUSY_WORDS.includes(row.status)) {
            off.push(`status "${row.status}"`);
        }
        if (row.statusFit === 'cut' || row.statusFit === 'none') {
            off.push(`status ${row.statusFit === 'cut' ? 'cut' : 'not found'}`);
        }
        const glyph = row.glyph === undefined ? 'no spinner' : `spinner ${row.glyph.w}×${row.glyph.h}`;
        const text = `${row.testId}${row.ariaBusy ? ' aria-busy' : ''}; ${glyph} in the action slot (end ${row.slotEnd ?? 'none'}, centre Δy ${row.centreDy ?? 'none'}; glyph end ${row.glyphEnd ?? 'none'}), colour ${row.colour === role.colour ? role.role : (row.colour ?? 'none')}; actions ${row.actions}; status "${row.status}"${row.statusFit === undefined ? '' : ` ${row.statusFit}`}`;
        return { text: off.length === 0 ? text : `${text}; off: ${off.join(', ')}`, pass: off.length === 0 };
    });
    const words = busyWordsVerdict(rows.map(row => row.status), expected);
    const fit = busyStatusClause(rows.map(row => row.statusFit));
    return {
        value: `busy rows ${rows.length}: ${parts.map(part => part.text).join(' | ')}${words.text === '' ? '' : `; ${words.text}`}${fit.text === '' ? '' : `; ${fit.text}`}`,
        pass: parts.every(part => part.pass) && words.pass && fit.pass,
    };
}

function evaluateStateCell(definition: RuleDefinition, state: string, facts: EndOfP0): { value: string; pass: boolean } {
    const cells = facts.stateCells;
    const notMeasurable = (why: string) => ({ value: `${NOT_MEASURABLE} (${why})`, pass: false });
    if (facts.fonts.root === '') {
        return notMeasurable('no page');
    }
    // A `-kept` cell is a new text over the last answered rows (UX-P5.9b): read as a first provisional list, never as the bar alone.
    const kept = state.endsWith('-kept');
    const loading = state.includes('loading') && !kept;
    // A first Browse search shows the bar alone until its found chunk; its first rows under the bar are the `-provisional` cells
    // (D56, UX-P3.2, UX-P5.9a).
    const barAlone = stateGroup(state) === 'browse' || state.startsWith('sidebar-browse-');
    switch (definition.id) {
        case 'DS-STATE-1': {
            const wanted = STATE_MARKERS[state] ?? [];
            const missing = wanted.filter(id => !cells.testIds.includes(id));
            const clauses: string[] = [];
            if (loading && ((cells.skeletonRows === 0 && !barAlone) || cells.rows > 0)) {
                clauses.push(`skeleton ${cells.skeletonRows}, rows ${cells.rows}`);
            }
            if (state.endsWith('-revalidating') && (cells.rows === 0 || !cells.listBusy)) {
                clauses.push(`rows ${cells.rows}, aria-busy ${cells.listBusy}`);
            }
            // A popup error is a row of its own, no banner (UX-P3.2).
            if (state.endsWith('-error') && !POPUP_CELL_STATES.includes(state) && cells.banners.filter(banner => banner.buttons === 1).length !== 1) {
                clauses.push('no banner with one button');
            }
            if (state.endsWith('-unresolved') && !cells.disabledVersions.includes('unresolved')) {
                clauses.push('no disabled row whose version reads unresolved');
            }
            const present = wanted.filter(id => cells.testIds.includes(id));
            return { value: `present: ${present.join(', ') || (state.endsWith('-unresolved') ? 'Unresolved row' : 'none')}; missing: ${[...missing, ...clauses].join('; ') || 'none'}`, pass: missing.length === 0 && clauses.length === 0 };
        }
        case 'DS-STATE-2': {
            if (cells.progressTop === undefined) {
                return notMeasurable('no progress bar');
            }
            // An overlay: the bar's top meets the first row's or skeleton row's, within a pixel on either side.
            const above = cells.contentTop === undefined || Math.abs(cells.progressTop - cells.contentTop) <= definition.tolerance + 1;
            if (loading && barAlone) {
                return { value: `bar ${above ? 'at list top' : 'below the list top'}; skeleton rows ${cells.skeletonRows}, rows ${cells.rows}; rows 0 before the found chunk`, pass: above && cells.skeletonRows === 0 && cells.rows === 0 };
            }
            // A first provisional list (UX-P4.fix-23): its rows under the first load's bar, busy, and never the skeleton.
            const provisional = state.endsWith('-provisional') || kept;
            const content = loading ? cells.skeletonRows === 3 && cells.rows === 0 : cells.rows >= 1 && cells.listBusy && (!provisional || cells.skeletonRows === 0);
            return { value: `bar ${above ? 'at list top' : 'below the list top'}; ${loading ? `skeleton ${cells.skeletonRows}, rows ${cells.rows}` : `rows ${cells.rows}${cells.listBusy ? '; aria-busy' : ''}${provisional ? `; skeleton ${cells.skeletonRows}` : ''}`}`, pass: above && content };
        }
        case 'DS-STATE-3': {
            if (cells.empties.length === 0) {
                return notMeasurable('no empty state');
            }
            const tolerance = definition.tolerance;
            const off = cells.empties.flatMap(empty => {
                const wanted = empty.buttonWidth === undefined ? undefined : Math.min(empty.width - 40, 300);
                return [
                    ...(empty.textAlign === 'start' ? [] : [`text-align ${empty.textAlign}`]),
                    // Inside a dialog the inline padding is 0 and the dialog's own 16 px inset carries it (DS-STATE-3, UX-P3.6).
                    ...(empty.dialogInset !== undefined
                        ? (empty.paddingLeft === 0 && empty.paddingRight === 0 && Math.abs(empty.dialogInset - 16) <= tolerance ? [] : [`padding ${empty.paddingLeft}/${empty.paddingRight} in a dialog inset ${empty.dialogInset} (target 0/0 in 16)`])
                        : (Math.abs(empty.paddingLeft - 20) > tolerance || Math.abs(empty.paddingRight - 20) > tolerance ? [`padding ${empty.paddingLeft}/${empty.paddingRight}`] : [])),
                    ...(Math.abs(empty.gap - 8) > tolerance ? [`gap ${empty.gap}`] : []),
                    ...(empty.buttons > 1 ? [`${empty.buttons} buttons`] : []),
                    ...(wanted !== undefined && Math.abs((empty.buttonWidth ?? 0) - wanted) > tolerance ? [`button ${empty.buttonWidth} (target ${wanted})`] : []),
                ];
            });
            const first = cells.empties[0];
            const inset = first.dialogInset === undefined ? `${first.paddingLeft}/${first.paddingRight}` : `${first.paddingLeft}/${first.paddingRight} in a dialog inset ${first.dialogInset}`;
            const base = off.length === 0 ? `${first.textAlign}, ${inset}, ${first.buttons} buttons, gap ${first.gap} (${cells.empties.length})` : off.join('; ');
            // The `block` clause (UX-P4.fix-12): every shown empty state, 8/8, or 20/20 in the details pane; a dialog's reads 8/8.
            const blocks = cells.empties.map(empty => {
                const target = empty.inDetails === true ? 20 : 8;
                const top = empty.paddingTop ?? Number.NaN;
                const bottom = empty.paddingBottom ?? Number.NaN;
                const onTarget = Math.abs(top - target) <= tolerance && Math.abs(bottom - target) <= tolerance;
                const where = empty.inDetails === true ? ' in details' : empty.dialogInset !== undefined ? ' in a dialog' : '';
                return { onTarget, text: `${top}/${bottom}${where}${onTarget ? '' : ` (target ${target}/${target})`}` };
            });
            const clause = `block ${blocks.map(block => block.text).join(', ')}${EMPTY_BLOCK_STATUS === 'hard' ? '' : ` (pending ${EMPTY_BLOCK_STATUS.pending})`}`;
            return { value: `${base}; ${clause}`, pass: off.length === 0 && (EMPTY_BLOCK_STATUS !== 'hard' || blocks.every(block => block.onTarget)) };
        }
        case 'DS-STATE-4': {
            if (cells.banners.length === 0) {
                return notMeasurable('no banner');
            }
            const off = cells.banners.flatMap(banner => [
                ...(banner.glyphs.length === 1 && banner.glyphs[0] === banner.severity ? [] : [`glyphs ${banner.glyphs.join(', ') || 'none'} on ${banner.severity}`]),
                ...(banner.buttons > 1 ? [`${banner.buttons} buttons`] : []),
                ...(banner.text.endsWith('.') ? [] : [`no full stop: ${banner.text}`]),
            ]);
            const first = cells.banners[0];
            return { value: off.length === 0 ? `${first.glyphs.length} glyph (${first.severity}), ${first.buttons} buttons, ends with a full stop (${cells.banners.length})` : off.join('; '), pass: off.length === 0 };
        }
        default: {
            if (cells.roles.length === 0) {
                return notMeasurable('no element of the role table');
            }
            const off = cells.roles.filter(entry => entry.actual !== entry.expected);
            const named = [...new Set(cells.roles.map(entry => `${entry.role} = ${entry.key}`))];
            return { value: off.length === 0 ? named.join('; ') : off.map(entry => `${entry.role} ${entry.actual} (target ${entry.key} ${entry.expected})`).join('; '), pass: off.length === 0 };
        }
    }
}

/** A colour as #rrggbb, for a printed line. */
const hexOf = (colour: { r: number; g: number; b: number }): string => `#${[colour.r, colour.g, colour.b].map(value => Math.round(value).toString(16).padStart(2, '0')).join('')}`;

/**
 * The open dialog's rules (UX-P3.5, design-advisor ruling of 2026-11-07): DS-RADIUS-2 and DS-DIVIDER-2 in the `layers`
 * scope, DS-DIVIDER-5, and DS-INSET-2's footer in the `dialogs` scope (its own padding's symmetry).
 */
function evaluateLayers(definition: RuleDefinition, scope: Scope, layout: Layout): { value: string; pass: boolean } | undefined {
    const applies = (scope === 'layers' && (definition.id === 'DS-RADIUS-2' || definition.id === 'DS-DIVIDER-2'))
        || (scope === 'dialogs' && (definition.id === 'DS-DIVIDER-5' || definition.id === 'DS-INSET-2'));
    if (!applies) {
        return undefined;
    }
    const layers = layout.endOfP0.layers;
    if (layers === undefined) {
        return { value: `${NOT_MEASURABLE} (no open dialog)`, pass: false };
    }
    if (definition.id === 'DS-RADIUS-2') {
        const radius = Number.parseFloat(layers.radius);
        const target = Number.parseFloat(layers.radiusTarget);
        return { value: `layer ${radius} (target ${target})`, pass: Number.isFinite(radius) && radius === target };
    }
    if (definition.id === 'DS-DIVIDER-2') {
        // Chromium writes the colour first: "rgba(0, 0, 0, 0.36) 0px 2px 8px 0px". A transparent shadow passes (high contrast).
        const shadowColour = parseCssColor(layers.shadowColour);
        const geometry = layers.boxShadow.replace(/^rgba?\([^)]*\)\s*/, '');
        const colour = layers.boxShadow.slice(0, layers.boxShadow.length - geometry.length).trim();
        const transparent = shadowColour !== null && shadowColour.a === 0;
        const layerOk = layers.boxShadow === 'none' ? transparent : geometry === '0px 2px 8px 0px' && (colour === layers.shadowColour || transparent);
        const scroll = layers.scrollShadows ?? [];
        return {
            // A list's own scroll shadow (DS-SCROLL-2) is counted beside the offenders, never among them (UX-P3.fix-6, follow-up 2).
            value: `layer ${layers.boxShadow === 'none' ? 'none' : `${geometry} ${colour}`}; page ${layers.shadowed.length} shadowed${layers.shadowed.length === 0 ? '' : `: ${layers.shadowed.slice(0, 4).join(', ')}`}`
                + `; scroll shadows ${scroll.length}${scroll.length === 0 ? '' : `: ${scroll.slice(0, 4).join(', ')}`}`,
            pass: layerOk && layers.shadowed.length === 0,
        };
    }
    if (definition.id === 'DS-DIVIDER-5') {
        const scrim = parseCssColor(layers.scrim);
        const surface = parseCssColor(layers.surface);
        if (scrim === null || surface === null) {
            return { value: `${NOT_MEASURABLE} (scrim ${layers.scrim}, surface ${layers.surface})`, pass: false };
        }
        const under = composite(scrim, { ...surface, a: 1 });
        const notLighter = luminance(under) <= luminance(surface) + 1e-9;
        return {
            value: `scrim ${layers.scrim} over ${hexOf(surface)} → ${hexOf(under)} (${notLighter ? 'not lighter' : 'lighter'})`,
            pass: layers.scrim === 'rgba(0, 0, 0, 0.5)' && notLighter,
        };
    }
    const footer = layers.footer;
    if (footer === undefined) {
        return { value: `${NOT_MEASURABLE} (no footer)`, pass: false };
    }
    return {
        value: `footer ${footer.left}/${footer.right} ${footer.top}/${footer.bottom}`,
        pass: near(footer.left, footer.right, definition.tolerance) && near(footer.top, footer.bottom, definition.tolerance),
    };
}

/** The quick-search popup's rules (UX-P3.2): DS-RADIUS-2 and DS-HEIGHT-2 in the `popup` scope, DS-DIVIDER-3. */
function evaluatePopup(definition: RuleDefinition, scope: Scope, layout: Layout): { value: string; pass: boolean } | undefined {
    const isPopupScope = scope === 'popup' && (definition.id === 'DS-RADIUS-2' || definition.id === 'DS-HEIGHT-2');
    if (!isPopupScope && definition.id !== 'DS-DIVIDER-3') {
        return undefined;
    }
    const popup = layout.endOfP0.popup;
    if (popup === undefined) {
        return { value: `${NOT_MEASURABLE} (no popup)`, pass: false };
    }
    const lengthOf = (value: string): number => Number.parseFloat(value);
    if (definition.id === 'DS-RADIUS-2') {
        const rows = popup.optionRadii.length === 0 ? 'rows none' : `rows ${tally(popup.optionRadii.map(radius => `${lengthOf(radius)}`))}`;
        return {
            value: `layer ${lengthOf(popup.radius)}, ${rows} (target layer ${lengthOf(popup.layerTarget)}, rows ${lengthOf(popup.rowTarget)})`,
            pass: popup.radius === popup.layerTarget && popup.optionRadii.every(radius => radius === popup.rowTarget),
        };
    }
    if (definition.id === 'DS-HEIGHT-2') {
        if (popup.optionHeights.length === 0) {
            return notMeasurablePopup('no popup row');
        }
        const check = heightCheck('', popup.optionHeights, HEIGHTS.compactRow, definition.tolerance);
        return { value: `${check.text}; token ${popup.rowHeightTarget}`, pass: check.pass };
    }
    const off: string[] = [];
    if (popup.labels.length < 2) {
        off.push(`labels ${popup.labels.length}`);
    }
    for (const label of popup.labels) {
        if (label.transform !== 'none' || label.size !== 11 || label.colour !== popup.description) {
            off.push(`label ${label.transform} ${label.size}px ${label.colour}`);
        }
    }
    const [first, ...rest] = popup.groups;
    const separators = rest.filter(group => group.width === 1 && group.style === 'solid' && group.colour === popup.pickerBorder).length;
    if (first === undefined || first.width !== 0 || rest.length === 0 || separators !== rest.length) {
        off.push(`first group border ${first?.width ?? 'none'}; separators ${separators}/${rest.length}`);
    }
    return {
        value: off.length === 0 ? `labels ${popup.labels.length} (text-transform none, 11px descriptionForeground); separators ${separators}/${rest.length} pickerGroup.border` : off.join('; '),
        pass: off.length === 0,
    };
}

const notMeasurablePopup = (why: string): { value: string; pass: boolean } => ({ value: `${NOT_MEASURABLE} (${why})`, pass: false });

/** The outer webview frame's scroll offset before a shot: a moved frame puts the editor's chrome into the crop (UX-P2.8b follow-up 2). */
export function outerScrollVerdict(x: number, y: number): { text: string; pass: boolean } {
    return { text: `outer scroll ${x},${y}`, pass: x === 0 && y === 0 };
}

/** Whether two computed lengths agree within a tolerance; a keyword (`normal`) agrees only with itself. */
function sameLength(actual: string, expected: string, tolerance: number): boolean {
    const [a, e] = [Number.parseFloat(actual), Number.parseFloat(expected)];
    return Number.isNaN(a) || Number.isNaN(e) ? actual === expected : near(a, e, tolerance);
}

/**
 * Helper 8, spec conformance (UX-P0.13): every element of the artboard's spec rendered with its rect and content inset
 * within the tolerance, and its padding and gap equal within it. The spec's `tokens` are the artboard's names, not the
 * token file's, and are not compared (UX-P0.27a's ruling, DO 10).
 */
/** SPEC's scopes by test id; `list` is every other id (UX-P2.8a). */
const SPEC_SCOPE_IDS: Readonly<Partial<Record<Scope, readonly string[]>>> = {
    header: ['project-selector', 'source-selector', 'source-settings', 'refresh-button', 'search-input'],
    details: ['package-details-panel', 'uninstall-button', 'version-selector', 'install-update-button', 'details-tab-details', 'details-tab-readme', 'transitive-details', 'details-empty'],
    readme: ['readme-content'],
};
const SPEC_NAMED = Object.values(SPEC_SCOPE_IDS).flat();

function evaluateSpec(layout: Layout, spec: SpecLook | undefined, definition: RuleDefinition, scope: Scope, state: string): { value: string; pass: boolean } {
    const tolerance = definition.tolerance;
    if (spec === undefined) {
        return { value: `${NOT_MEASURABLE} (no artboard spec for this capture's theme and width)`, pass: false };
    }
    const inScope = Object.keys(spec).filter(id => (scope === 'list' ? !SPEC_NAMED.includes(id) : SPEC_SCOPE_IDS[scope]?.includes(id)));
    const composed = inScope.filter(id => spec[id].composed !== undefined && spec[id].composed !== state);
    const belowFold = inScope.filter(id => !composed.includes(id) && spec[id].rect.y >= layout.height);
    const required = inScope.filter(id => !composed.includes(id) && !belowFold.includes(id));
    const missing = required.filter(id => layout.testIds[id] === undefined);
    const off: string[] = [];
    const later: string[] = [];
    const styleOff: string[] = [];
    let pendingCount = 0;
    // UX-P3.fix-1: an id the artboard composes for this state is the current row's instance, the bare key when none is flagged.
    const instanceOf = (id: string): SpecElement | undefined => (spec[id].composed === state
        ? Object.entries(layout.testIds).find(([key, entry]) => (key === id || key.startsWith(`${id}#`)) && entry.current === true)?.[1] ?? layout.testIds[id]
        : layout.testIds[id]);
    for (const id of required) {
        const actual = instanceOf(id);
        if (actual === undefined) {
            continue;
        }
        const expected = spec[id];
        const deltas = {
            x: tenth(actual.rect.x - expected.rect.x), y: tenth(actual.rect.y - expected.rect.y), w: tenth(actual.rect.w - expected.rect.w),
            h: tenth(actual.rect.h - expected.rect.h), inset: tenth(actual.inset - expected.inset),
        };
        const named = Object.entries(deltas).filter(([, delta]) => Math.abs(delta) > tolerance);
        const owner = definition.pendingIds?.[id];
        if (named.length > 0) {
            const text = `${id} ${named.map(([key, delta]) => `Δ${key} ${delta}`).join(' ')}`;
            if (owner === undefined) {
                off.push(text);
            } else {
                later.push(`pending ${owner}: ${text}`);
                pendingCount++;
            }
        }
        // A row's option overlays its action in the end slot where the artboard lays it out in flow: rect and inset compare, the strings do not.
        if (/^package-row-/.test(id)) {
            continue;
        }
        const lengths = (text: string) => text.split(' ');
        const padding = lengths(actual.padding).every((length, index) => sameLength(length, lengths(expected.padding)[index] ?? '', tolerance));
        const gap = lengths(actual.gap).every((length, index) => sameLength(length, lengths(expected.gap)[index] ?? '', tolerance));
        if (!padding || !gap) {
            styleOff.push(`${id}${padding ? '' : ` padding ${actual.padding} (spec ${expected.padding})`}${gap ? '' : ` gap ${actual.gap} (spec ${expected.gap})`}`);
        }
    }
    const within = required.length - missing.length - off.length - pendingCount;
    const parts = required.length > 0 ? [`${within}/${required.length - pendingCount} within ${tolerance}`] : [];
    if (composed.length > 0) {
        parts.push(`composed (${spec[composed[0]].composed}): ${composed.join(', ')}`);
    }
    if (belowFold.length > 0) {
        parts.push(`below the fold: ${belowFold.join(', ')}`);
    }
    if (missing.length > 0) {
        parts.push(`missing: ${missing.join(', ')}`);
    }
    if (off.length > 0) {
        parts.push(`off: ${off.join('; ')}`);
    }
    if (styleOff.length > 0) {
        parts.push(`style: ${styleOff.join('; ')}`);
    }
    parts.push(...later);
    return { value: parts.join('; '), pass: missing.length === 0 && off.length === 0 && styleOff.length === 0 };
}

/** The value and the verdict of one rule in one scope, or undefined when no helper measures that scope. */
/** UX-P3.10 push A (design-advisor opening ruling of 2026-11-14, DO 4): the compact row and its 18.2 px text line (DS-TYPE-4). */
const COMPACT_ROW = 22;
const COMPACT_LINE = 18.2;
/** The level-1 row name's x from the side bar pane's edge, per look (DO 4: Modern UI 28, classic 20). */
const SIDEBAR_NAME_X = { modern: 28, classic: 20 } as const;
/** The side bar width at which the placeholder clause asserts (UX-P3.11). */
const PLACEHOLDER_WIDTH = 300;
/** The details pane's content inset, where its title and tab label start in both looks (DS-INSET-4; UX-P3.10 fix ruling, DEFECTS 1). */
const DETAILS_CONTENT_X = 20;
/** DS-INSET-4 `panel-top` (UX-P5.fix-3): the tab panel's first block at the details content inset, the panel flush under the strip. */
const PANEL_TOP_FIRST = 20;
const PANEL_TOP_UNDER_STRIP = 0;
/** DS-INSET-4 `lead` (UX-P5.3c): the Projects section's caption 20 below the tab panel's top, the next block's content 20 below it. */
const LEAD_CAPTION = 20;
const LEAD_BELOW = 20;
/** DS-STATE-4 `advisories` (UX-P5.2b): the problems level of each severity word, as the row badge maps it. */
const ADVISORY_LEVELS: Record<string, 'error' | 'warning' | 'info'> = { Critical: 'error', High: 'error', Moderate: 'warning', Low: 'info' };
/** DS-INSET-4 `facts-banner` (UX-P5.fix-7, GOLDEN ruling 1): the next block 12 below a banner of the facts, the description's step. */
const FACTS_BANNER_BELOW = 12;
/** DS-INSET-4 `facts-banner` (UX-P5.2b, design-advisor follow-up 1): text attached under the banner in its notice, 4 below it. */
const FACTS_NOTICE_INNER = 4;
/** DS-GRID-2a `dialog-body` (UX-P5.fix-40, DO 5): the space above and below a banner of the sources dialog's body, the body's gap. */
const DIALOG_BODY_GAP = 8;

/** The verdict of a clause UX-P3.10 adds in its own scope (`labels`, `skeleton`, `details-skeleton`, `message-leaf`; `dialog-text` since UX-P4.fix-3), or undefined for another. */
function evaluateStateClauses(definition: RuleDefinition, scope: Scope, layout: Layout, look: 'modern' | 'classic'): { value: string; pass: boolean } | undefined {
    const cells = layout.endOfP0.stateCells;
    const tolerance = definition.tolerance;
    const notMeasurable = (why: string) => ({ value: `${NOT_MEASURABLE} (${why})`, pass: false });
    const own = (definition.id === 'DS-COLOR-6' && scope === 'labels') || (definition.id === 'DS-INSET-1' && (scope === 'skeleton' || scope === 'details-skeleton')) || (definition.id === 'DS-TYPE-4' && (scope === 'message-leaf' || scope === 'dialog-text' || scope === 'message-leaf-main')) || (definition.id === 'DS-OVERFLOW-2' && scope === 'placeholder') || ((definition.id === 'DS-COPY-2' || definition.id === 'DS-OVERFLOW-7') && scope === 'dialog-list') || (definition.id === 'DS-OVERFLOW-8' && scope === 'version-options') || (definition.id === 'DS-INSET-4' && (scope === 'panel-top' || scope === 'facts-banner' || scope === 'lead')) || (definition.id === 'DS-ALIGN-1' && (scope === 'section' || scope === 'pane')) || (definition.id === 'DS-STATE-4' && scope === 'advisories') || ((definition.id === 'DS-COPY-3' || definition.id === 'DS-COLOR-6') && scope === 'check-labels') || (definition.id === 'DS-INSET-1' && scope === 'form-message') || (definition.id === 'DS-GRID-2a' && scope === 'dialog-body');
    if (!own) {
        return undefined;
    }
    if (cells.clauseError !== undefined) {
        return notMeasurable(`collector: ${cells.clauseError}`);
    }
    // UX-P5.fix-9 (design-advisor opening ruling of 2026-11-27, DO 1).
    if (definition.id === 'DS-COPY-3' && scope === 'check-labels') {
        const boxes = cells.dialogCheckLabels ?? [];
        if (boxes.length === 0) {
            return notMeasurable('no check box in a dialog');
        }
        const off = boxes.flatMap(box => [
            ...(box.label.endsWith('.') || box.label.includes(':') ? [`label "${box.label}"`] : []),
            ...box.described.filter(text => !text.endsWith('.')).map(text => `description "${text}"`),
        ]);
        return { value: `check box labels ${boxes.length}: ${off.length === 0 ? 'no period or colon; descriptions end with a full stop' : off.join('; ')}`, pass: off.length === 0 };
    }
    if (definition.id === 'DS-COLOR-6' && scope === 'check-labels') {
        const disabled = (cells.dialogCheckLabels ?? []).filter(box => box.disabled);
        if (disabled.length === 0) {
            return notMeasurable('no disabled check box');
        }
        const target = layout.endOfP0.iconColours.disabled;
        return {
            value: `disabled check box labels ${disabled.length}: colour ${tally(disabled.map(box => box.colour))}, opacity ${tally(disabled.map(box => box.opacity))} (target ${target}, 1)`,
            pass: disabled.every(box => box.colour === target && box.opacity === '1'),
        };
    }
    if (definition.id === 'DS-INSET-1' && scope === 'form-message') {
        const messages = cells.formMessages ?? [];
        if (messages.length === 0) {
            return notMeasurable('no form message');
        }
        return {
            value: `form messages ${messages.length}: glyph ${tally(messages.map(message => message.start))} from the field edge (target 0); padding ${tally(messages.map(message => message.pad))} (target 0px)`,
            pass: messages.every(message => near(message.start, 0, tolerance) && message.pad === '0px'),
        };
    }
    if (definition.id === 'DS-COLOR-6') {
        const labels = cells.disabledLabels ?? [];
        if (labels.length === 0) {
            return notMeasurable('no disabled label');
        }
        const target = layout.endOfP0.iconColours.disabled;
        return {
            value: `disabled labels ${labels.length}: colour ${tally(labels.map(label => label.colour))}, opacity ${tally(labels.map(label => label.opacity))} (target ${target}, 1): ${labels.map(label => label.label).join(', ')}`,
            pass: labels.every(label => label.colour === target && label.opacity === '1'),
        };
    }
    if (definition.id === 'DS-OVERFLOW-2') {
        const fit = cells.placeholderFit;
        if (fit === undefined) {
            return notMeasurable('no search box placeholder');
        }
        // UX-P3.fix-15: the main box, judged from 400 px of webview and printed below; a box holding text shows no placeholder.
        if (fit.main === true) {
            if (fit.empty === false) {
                return { value: 'placeholder not shown (the box holds text)', pass: true };
            }
            const judged = layout.width >= MAIN_PLACEHOLDER_WIDTH;
            const suffix = MAIN_PLACEHOLDER_STATUS === 'hard' ? '' : ` (pending ${MAIN_PLACEHOLDER_STATUS.pending})`;
            return { value: `placeholder "${fit.text}" ${fit.width} of ${fit.room} px${judged ? '' : ` (printed at ${layout.width})`}${suffix}`, pass: !judged || MAIN_PLACEHOLDER_STATUS !== 'hard' || fit.width <= fit.room };
        }
        // Asserted at the side bar's 300 px; the narrower cells print the reading (P3.7b DO 9a binds the primary width).
        const asserted = layout.width >= PLACEHOLDER_WIDTH;
        return { value: `placeholder "${fit.text}" ${fit.width} of ${fit.room} px${asserted ? '' : ` (printed at ${layout.width})`}`, pass: !asserted || fit.width <= fit.room };
    }
    if (definition.id === 'DS-STATE-4' && scope === 'advisories') {
        const advisories = cells.detailsAdvisories;
        if (advisories === undefined || advisories.lines.length === 0) {
            return notMeasurable('no advisory line');
        }
        const off = advisories.lines.filter(line => {
            const level = ADVISORY_LEVELS[line.word];
            return level === undefined || line.codicon !== level || line.colour !== advisories.colours[level];
        });
        return {
            value: `advisory lines ${advisories.lines.length}: ${tally(advisories.lines.map(line => `${line.word} ${line.codicon ?? 'no glyph'}`))}${off.length === 0 ? '; glyph colours on their level' : `; off ${tally(off.map(line => `${line.word} ${line.codicon ?? 'no glyph'} ${line.colour}`))}`} (Critical and High error, Moderate warning, Low info)`,
            pass: off.length === 0,
        };
    }
    if (definition.id === 'DS-INSET-4' && scope === 'facts-banner') {
        const banners = cells.detailsFactsBanner ?? [];
        if (banners.length === 0) {
            return notMeasurable('no banner in the details facts');
        }
        return {
            value: `facts banner ${banners.length}: glyph at ${tally(banners.map(banner => banner.start))} from the pane (target ${DETAILS_CONTENT_X}, the details content inset); inline padding ${tally(banners.map(banner => banner.padStart))}/${tally(banners.map(banner => banner.padEnd))} (target 0); top ${tally(banners.map(banner => banner.top))} (target 0), block padding ${tally(banners.map(banner => banner.padTop))}/${tally(banners.map(banner => banner.padBottom))} (target 0); next block ${tally(banners.map(banner => banner.below ?? 'none'))} below (target ${FACTS_BANNER_BELOW})${banners.some(banner => (banner.inner ?? []).length > 0) ? `; in the notice ${tally(banners.flatMap(banner => banner.inner ?? []))} below the banner (target ${FACTS_NOTICE_INNER})` : ''}`,
            pass: banners.every(banner => near(banner.start, DETAILS_CONTENT_X, tolerance) && near(banner.padStart, 0, tolerance) && near(banner.padEnd, 0, tolerance)
                && near(banner.top, 0, tolerance) && near(banner.padTop, 0, tolerance) && near(banner.padBottom, 0, tolerance) && (banner.below === null || banner.below === undefined || near(banner.below, FACTS_BANNER_BELOW, tolerance))
                && (banner.inner ?? []).every(gap => near(gap, FACTS_NOTICE_INNER, tolerance))),
        };
    }
    if (definition.id === 'DS-GRID-2a' && scope === 'dialog-body') {
        // UX-P5.fix-40 (design-advisor opening ruling of 2026-11-30, DO 5): a gap of none (the banner ends the body) is printed, not
        // asserted; a null cell field arrives as undefined, as the facts banner's does.
        const banners = cells.dialogBodyBanner ?? [];
        if (banners.length === 0) {
            return notMeasurable('no banner in the dialog body');
        }
        const gap = (value: number | null | undefined) => value ?? 'none';
        return {
            value: `dialog body banner ${banners.length}: block padding ${tally(banners.map(banner => banner.padTop))}/${tally(banners.map(banner => banner.padBottom))} (target 0); above ${tally(banners.map(banner => gap(banner.above)))}, below ${tally(banners.map(banner => gap(banner.below)))} (target ${DIALOG_BODY_GAP}, the body's gap)`,
            pass: banners.every(banner => near(banner.padTop, 0, tolerance) && near(banner.padBottom, 0, tolerance)
                && (banner.above === null || banner.above === undefined || near(banner.above, DIALOG_BODY_GAP, tolerance))
                && (banner.below === null || banner.below === undefined || near(banner.below, DIALOG_BODY_GAP, tolerance))),
        };
    }
    if (definition.id === 'DS-ALIGN-1' && scope === 'pane') {
        // UX-P5.fix-32 (DO 4): max − min of the value lefts over every list of the Details tab panel, each value right of its term.
        const pane = cells.detailsPaneLists;
        if (pane === undefined || pane.lists < 2) {
            return notMeasurable('fewer than two lists in the Details tab panel');
        }
        if (pane.values.length < 2) {
            return notMeasurable('fewer than two values read in the Details tab panel');
        }
        const lefts = pane.values.map(item => item.value);
        const spread = lefts.length === 0 ? 0 : tenth(Math.max(...lefts) - Math.min(...lefts));
        const notRight = pane.values.filter(item => item.term === null || item.value <= item.term).length;
        return {
            value: `value left spread ${spread} (${pane.lists} lists, ${lefts.length} values)${notRight > 0 ? `; ${notRight} values not right of their term` : ''}`,
            pass: spread <= tolerance && notRight === 0,
        };
    }
    if (definition.id === 'DS-ALIGN-1' && scope === 'section') {
        // UX-P5.fix-19: max − min of the value lefts over the lists of a details section, every value right of its term (a list
        // collapsed to one column would otherwise read 0).
        const sections = cells.detailsSections ?? [];
        if (sections.length === 0) {
            return notMeasurable('no section with two lists');
        }
        const lefts = sections.flatMap(entry => entry.values.map(item => item.value));
        const spread = lefts.length === 0 ? 0 : tenth(Math.max(...lefts) - Math.min(...lefts));
        const lists = sections.reduce((sum, entry) => sum + entry.lists, 0);
        const notRight = sections.flatMap(entry => entry.values).filter(item => item.term === null || item.value <= item.term).length;
        return {
            value: `value left spread ${spread} (${lists} lists, ${lefts.length} values)${notRight > 0 ? `; ${notRight} values not right of their term` : ''}`,
            pass: spread <= tolerance && notRight === 0,
        };
    }
    if (definition.id === 'DS-INSET-4' && scope === 'lead') {
        // The layout reaches here through `withoutNulls`: an absent caption or next block is `undefined` as well as `null`.
        const caption = cells.detailsLead?.caption ?? null;
        const next = cells.detailsLead?.below ?? null;
        if (caption === null) {
            return notMeasurable('no Projects section');
        }
        const below = next === null ? 'no next block' : `next block ${next} (target ${LEAD_BELOW})`;
        return { value: `caption ${caption} (target ${LEAD_CAPTION}); ${below}`, pass: near(caption, LEAD_CAPTION, tolerance) && (next === null || near(next, LEAD_BELOW, tolerance)) };
    }
    if (definition.id === 'DS-INSET-4') {
        const top = cells.detailsPanelTop;
        if (top === undefined) {
            return notMeasurable('no details tab panel');
        }
        return {
            value: `first block ${top.first} (target ${PANEL_TOP_FIRST}); panel under strip ${top.underStrip} (target ${PANEL_TOP_UNDER_STRIP})`,
            pass: near(top.first, PANEL_TOP_FIRST, tolerance) && near(top.underStrip, PANEL_TOP_UNDER_STRIP, tolerance),
        };
    }
    if (definition.id === 'DS-INSET-1' && scope === 'details-skeleton') {
        const marks = cells.detailsSkeletonMarks ?? [];
        if (marks.length === 0) {
            return notMeasurable('no details skeleton row');
        }
        return { value: `skeleton marks at ${tally(marks)} from the pane (target ${DETAILS_CONTENT_X}, the details content inset)`, pass: marks.every(x => near(x, DETAILS_CONTENT_X, tolerance)) };
    }
    if (definition.id === 'DS-INSET-1') {
        const bars = cells.skeletonBars ?? [];
        if (bars.length === 0) {
            return notMeasurable('no compact skeleton row');
        }
        const target = SIDEBAR_NAME_X[look];
        return { value: `skeleton bars at ${tally(bars)} from the pane (target ${target}, the level-1 row name)`, pass: bars.every(x => near(x, target, tolerance)) };
    }
    if (scope === 'dialog-text') {
        return dialogTextClause(cells.dialogText, tolerance);
    }
    if (scope === 'dialog-list') {
        return definition.id === 'DS-OVERFLOW-7' ? dialogListWrapClause(cells.dialogListLines) : dialogListClause(cells.dialogListItems);
    }
    if (scope === 'version-options') {
        return versionOptionsClause(cells.versionOptions);
    }
    if (scope === 'message-leaf-main') {
        return mainLeafClause(cells.mainLeaves ?? [], tolerance);
    }
    const leaves = cells.messageLeaves ?? [];
    if (leaves.length === 0) {
        return notMeasurable('no compact message leaf');
    }
    const targetOf = (lines: number): number => (lines === 1 ? COMPACT_ROW : tenth(lines * COMPACT_LINE + (COMPACT_ROW - COMPACT_LINE)));
    const holds = (leaf: { lineHeight: number; height: number; lines: number }): boolean => near(leaf.height, targetOf(leaf.lines), tolerance) && (leaf.lines === 1 || near(leaf.lineHeight, COMPACT_LINE, tolerance));
    return {
        value: leaves.map(leaf => `${leaf.lines} line${leaf.lines === 1 ? '' : 's'}: height ${leaf.height}, line ${leaf.lineHeight} (target ${targetOf(leaf.lines)}${leaf.lines === 1 ? '' : `, line ${COMPACT_LINE}`})`).join('; '),
        pass: leaves.every(holds),
    };
}

/** A list item that writes a package and its versions as a label and a value: a leading token, a colon, a version (DS-COPY-2). */
const LABEL_VALUE_ITEM = /^\S+:\s+\d/;

/**
 * DS-COPY-2 `dialog-list` (UX-P4.fix-5, design-advisor opening ruling of 2026-11-18, DO 1f-g): no list item of the topmost
 * dialog writes `<id>: <version>`; the first off item is printed alone, since versions are live content.
 */
function dialogListClause(items: StateCells['dialogListItems']): { value: string; pass: boolean } {
    if (items === undefined || items.length === 0) {
        return { value: `${NOT_MEASURABLE} (no dialog list item)`, pass: false };
    }
    const off = items.filter(item => LABEL_VALUE_ITEM.test(item));
    return off.length === 0
        ? { value: `list items ${items.length}: ok`, pass: true }
        : { value: `list items ${items.length}; off ${off.length}: "${off[0]}"`, pass: false };
}

/**
 * DS-OVERFLOW-8 `version-options` (UX-P5.fix-42, design-advisor opening ruling of 2026-12-01, DO 7): at most 50 options that are
 * neither selected nor marked installed or in use, at most one Show All option, and it is the last.
 */
export function versionOptionsClause(read: StateCells['versionOptions']): { value: string; pass: boolean } {
    if (read === undefined || read === null) {
        return { value: `${NOT_MEASURABLE} (no version select)`, pass: false };
    }
    return {
        value: `options ${read.options}, unpinned ${read.unpinned}, show-all ${read.showAll}${read.showAllLast ? '' : ' (not last)'}`,
        pass: read.unpinned <= VERSION_OPTIONS_BOUND && read.showAll <= 1 && read.showAllLast,
    };
}

/**
 * DS-OVERFLOW-7 `dialog-list` (UX-P4.fix-14, design-advisor opening ruling of 2026-11-19, DO 2c-d): a piece (an id segment up to
 * its dot, a version, any other word) on more than one line is off unless wider than the item's content box (forced); a `→` not
 * on the line of the word after it is off unless the pair is wider (forced). Counts are printed, never pinned (live content).
 */
export function dialogListWrapClause(items: StateCells['dialogListLines']): { value: string; pass: boolean } {
    if (items === undefined || items.length === 0) {
        return { value: `${NOT_MEASURABLE} (no dialog list item)`, pass: false };
    }
    let forced = 0;
    const off = items.filter(item => {
        const pieceOff = item.pieces.filter(piece => piece.lines > 1);
        const arrowOff = item.arrows.filter(arrow => !arrow.sameLine);
        const bad = [...pieceOff.filter(piece => piece.width <= item.width), ...arrowOff.filter(arrow => arrow.width <= item.width)];
        forced += pieceOff.length + arrowOff.length - bad.length;
        return bad.length > 0;
    });
    const wrapped = items.filter(item => item.lines > 1).length;
    const head = `list items ${items.length}, wrapped ${wrapped}`;
    return off.length === 0
        ? { value: `${head}: ok${forced > 0 ? `; forced ${forced}` : ''}`, pass: true }
        : { value: `${head}; off ${off.length}: "${off[0].text}"`, pass: false };
}

/** UX-P4.fix-3 (design-advisor opening ruling of 2026-11-17, DO 2c): a dialog title's line box is 18 × 1.4, its text containers' 13 × 1.4. */
const DIALOG_TITLE_LINE = 25.2;
const DIALOG_TEXT_LINE = 18.2;

/**
 * DS-TYPE-4 `dialog-text`: the title and the description, body and check box label of the topmost dialog, each at its literal
 * target; a value that is not a px length (`normal`) fails as printed; the title and one other part, or not measurable.
 */
function dialogTextClause(parts: StateCells['dialogText'], tolerance: number): { value: string; pass: boolean } {
    if (parts === undefined) {
        return { value: `${NOT_MEASURABLE} (no dialog)`, pass: false };
    }
    const title = parts.filter(part => part.part === 'title');
    const text = parts.filter(part => part.part !== 'title');
    if (title.length === 0 || text.length === 0) {
        return { value: `${NOT_MEASURABLE} (no dialog text)`, pass: false };
    }
    const shown = (lineHeight: string): string => (/^-?[\d.]+px$/.test(lineHeight) ? String(tenth(Number.parseFloat(lineHeight))) : lineHeight);
    const holds = (lineHeight: string, target: number): boolean => /^-?[\d.]+px$/.test(lineHeight) && near(Number.parseFloat(lineHeight), target, tolerance);
    return {
        value: `title ${title.map(part => shown(part.lineHeight)).join(', ')} (target ${DIALOG_TITLE_LINE}); ${text.map(part => `${part.part} ${shown(part.lineHeight)}`).join(', ')} (target ${DIALOG_TEXT_LINE})`,
        pass: title.every(part => holds(part.lineHeight, DIALOG_TITLE_LINE)) && text.every(part => holds(part.lineHeight, DIALOG_TEXT_LINE)),
    };
}

/**
 * UX-P3.10 push E (design-advisor follow-up 1): a pane header's spinner is a first load's cue; in a revalidating side bar cell the
 * pane's 2 px bar stands alone. Printed in every side bar cell, asserted 0 where the state revalidates; a first provisional list is
 * still the first load, so its cell asserts 1 (UX-P4.fix-23, design-advisor ruling DO 6d). Only a pane that has a header: the side
 * bar's Browse results have none, so a first search's rows assert 0 (UX-P5.9a, design-advisor ruling DO 6).
 */
function headerSpinner(layout: Layout, state: string): { text: string; pass: boolean } {
    const count = layout.endOfP0.stateCells.headerSpinners;
    const revalidating = /revalidating/.test(state);
    const provisional = state.endsWith('-provisional') || state.endsWith('-kept');
    if (count === undefined) {
        return { text: 'header spinner not measurable', pass: !revalidating && !provisional };
    }
    const paneFirstLoad = provisional && state.startsWith('sidebar-installed-');
    return { text: `header spinner ${count}`, pass: paneFirstLoad ? count === 1 : provisional ? count === 0 : !revalidating || count === 0 };
}

/**
 * UX-P3.10 (DO 4; follow-up 4, C): a progress track spans the area that loads, the side bar's pane (the workbench's view progress,
 * paneviewlet.css) or the details pane's tab panel.
 */
function cellTrack(layout: Layout): { text: string; pass: boolean } | undefined {
    const { progressBox, paneBox } = layout.endOfP0.stateCells;
    if (progressBox === undefined || paneBox === undefined) {
        return undefined;
    }
    const left = tenth(progressBox.left - paneBox.left);
    const width = tenth(progressBox.width - paneBox.width);
    return { text: `track Δleft ${left} Δwidth ${width} (target 0 0)`, pass: Math.abs(left) <= 1 && Math.abs(width) <= 1 };
}

function evaluate(definition: RuleDefinition, scope: Scope, state: string, layout: Layout, look: 'modern' | 'classic', workbench: WorkbenchHeights, reference: ChromeReference | undefined, spec: SpecLook | undefined, laneWorkbench: WorkbenchHeights | undefined, lane: Lane = 'ui'): { value: string; pass: boolean } | undefined {
    const tolerance = definition.tolerance;
    if (!layout.root) {
        return { value: `${NOT_MEASURABLE} (no root)`, pass: false };
    }
    if (definition.helper === 8) {
        return evaluateSpec(layout, spec, definition, scope, state);
    }
    const clauseVerdict = evaluateStateClauses(definition, scope, layout, look);
    if (clauseVerdict !== undefined) {
        return clauseVerdict;
    }
    const popupVerdict = evaluatePopup(definition, scope, layout) ?? evaluateLayers(definition, scope, layout);
    if (popupVerdict !== undefined) {
        return popupVerdict;
    }
    const heightVerdict = evaluateRowBadges(definition, state, layout) ?? evaluateHeights(definition, layout, look, workbench, laneWorkbench, state, lane) ?? evaluateOverflow(definition, scope, state, layout, look, reference) ?? evaluateEndOfP0(definition, scope, state, layout, reference)
        ?? evaluateFocusAndState(definition, scope, state, layout, look) ?? evaluateType(definition, layout, look);
    if (heightVerdict !== undefined) {
        const track = (definition.id === 'DS-STATE-2' || definition.id === 'DS-HEIGHT-11') && (scope === 'sidebar' || scope === 'details') ? cellTrack(layout) : undefined;
        const spinner = definition.id === 'DS-STATE-2' && scope === 'sidebar' ? headerSpinner(layout, state) : undefined;
        const clauses = [spinner, track].filter((clause): clause is { text: string; pass: boolean } => clause !== undefined);
        return clauses.length === 0 ? heightVerdict : { value: [heightVerdict.value, ...clauses.map(clause => clause.text)].join('; '), pass: heightVerdict.pass && clauses.every(clause => clause.pass) };
    }
    switch (definition.id) {
        case 'PF-6': {
            const lefts = Object.entries(layout.mainLefts);
            if (lefts.length === 0 || lefts.some(([, x]) => x === undefined)) {
                return { value: `${NOT_MEASURABLE} (${lefts.filter(([, x]) => x === undefined).map(([name]) => name).join(', ') || 'no main panel'})`, pass: false };
            }
            // P9.fix-6's tolerance: every edge within 1 px of the title's.
            const edges = Object.fromEntries(lefts) as Record<string, number>;
            const xs = Object.values(edges);
            const spread = tenth(Math.max(...xs) - Math.min(...xs));
            return {
                value: `spread ${spread} (${lefts.map(([name, x]) => `${name} ${tenth(x as number)}`).join(', ')})`,
                pass: edges.title !== undefined && xs.every(x => near(x, edges.title, tolerance)),
            };
        }
        case 'DS-GRID-1':
            if (layout.examined === 0) {
                return { value: NOT_MEASURABLE, pass: false };
            }
            {
                const slots = layout.slots ?? [];
                const slotText = slots.length === 0 ? '' : `; slots ${slots.map(slot => (slot.field ? `${slot.label} ${slot.value} (${slot.overlay / 24} × 24 + ${slot.rest})` : `${slot.label} ${slot.value} (${slot.overlay} + ${slot.rest})`)).join(', ')}`;
                const badgeText = layout.classicBadges ? `; classic count badges ${layout.classicBadges} at 3/5` : '';
                return { value: `${layout.offRampCount === 0 ? '0 off-ramp' : `${layout.offRampCount} off-ramp (${layout.offRamp.join('; ')})`}${slotText}${badgeText}`, pass: layout.offRampCount === 0 && slots.every(slot => slot.onRamp) };
            }
        case 'DS-GRID-2a': {
            if (layout.blockGaps.length === 0) {
                return { value: NOT_MEASURABLE, pass: false };
            }
            const off = layout.blockGaps.filter(gap => !BLOCK_GAPS.some(step => near(gap, step, tolerance)));
            const distinct = [...new Set(layout.blockGaps)].sort((a, b) => a - b);
            return { value: `gaps ${distinct.join(', ')}${off.length > 0 ? ` (${off.length} off {4, 8})` : ''}`, pass: off.length === 0 };
        }
        case 'DS-GRID-2b': {
            const measured = layout.sections.filter(section => section.above !== undefined && section.below !== undefined);
            if (measured.length === 0) {
                return scrolledPastHeaders(layout) ?? { value: NOT_MEASURABLE, pass: false };
            }
            const far = measured.filter(section => (section.below as number) > (section.above as number) + tolerance);
            return { value: measured.map(section => `${section.id} ${section.above}/${section.below}`).join('; '), pass: far.length === 0 };
        }
        case 'DS-INSET-1': {
            if (scope === 'main-installed') {
                const lefts = Object.entries(layout.mainLefts).filter(([, x]) => x !== undefined) as Array<[string, number]>;
                if (layout.mainRegionLeft === undefined || lefts.length === 0) {
                    return { value: NOT_MEASURABLE, pass: false };
                }
                const region = layout.mainRegionLeft;
                const insets = lefts.map(([name, x]) => [name, tenth(x - region)] as const);
                return { value: insets.map(([name, inset]) => `${name} ${inset}`).join(', '), pass: insets.every(([, inset]) => near(inset, MAIN_INSET, tolerance)) };
            }
            if (scope === 'details') {
                if (layout.details === undefined) {
                    return { value: NOT_MEASURABLE, pass: false };
                }
                const inset = tenth(layout.details.contentLeft - layout.details.regionLeft);
                return { value: `content ${inset}`, pass: near(inset, DETAILS_INSET, tolerance) };
            }
            if (scope === 'sidebar') {
                const sidebar = layout.sidebar;
                if (sidebar === undefined) {
                    return { value: NOT_MEASURABLE, pass: false };
                }
                const expected = SIDEBAR_INSETS[look];
                // A Browse cell without rows (loading, empty, error) shows no title and no name: the search row alone (UX-P3.8).
                if (sidebar.titles.length === 0 && sidebar.names.length === 0) {
                    if (sidebar.search === undefined || !state.startsWith('sidebar-browse-')) {
                        return { value: NOT_MEASURABLE, pass: false };
                    }
                    const alone = tenth(sidebar.search - sidebar.rootLeft);
                    return { value: `content none; search ${alone}`, pass: near(alone, expected.header, tolerance) };
                }
                const content = [...sidebar.titles, ...sidebar.names].map(x => tenth(x - sidebar.rootLeft));
                const search = sidebar.search === undefined ? undefined : tenth(sidebar.search - sidebar.rootLeft);
                const pass = content.every(inset => near(inset, expected.content, tolerance)) && (search === undefined || near(search, expected.header, tolerance));
                return { value: `content ${[...new Set(content)].sort((a, b) => a - b).join(', ')}; search ${search ?? 'absent'}`, pass };
            }
            return undefined;
        }
        case 'DS-INSET-2': {
            // A sidebar pane box reads its trailing element's border box as a group box does (UX-P3.7a).
            const sectionBoxes = layout.sections.map(section => [
                // A sidebar pane header, and a tree's group row in the sidebar (UX-P3.7c follow-up 2), read top and bottom only.
                section.variant === 'pane' || (scope === 'sidebar' && section.inList === true) ? `${section.id}\u0001` : section.id,
                section.variant === 'pane' || (scope === 'sidebar' && section.inList === true) ? 'pane' : section.variant,
                section.insets === undefined || !(section.variant === 'pane' || (scope === 'sidebar' && section.inList === true)) ? section.insets : { ...section.insets, end: section.trailingEnd ?? section.paddingEnd ?? section.insets.end },
            ] as [string, string, Insets | undefined]);
            // A header's end inset is its trailing element's border box (the rule's `last.right`), or the slot's padding when nothing
            // trails; the leaf union would read a badge's text or a clipped title's range (UX-P2.6a).
            const groupBoxes = layout.sections.filter(isGroupHeader).map(section => [
                section.trailingEnd === undefined ? `${section.id}\u0000${section.paddingEnd ?? 0}` : section.id,
                section.variant,
                section.insets === undefined ? undefined : { ...section.insets, end: section.trailingEnd ?? section.paddingEnd ?? 0 },
            ] as [string, string, Insets | undefined]);
            let boxes: Array<[string, string, Insets | undefined]>;
            switch (scope) {
                case 'toolbars':
                    boxes = layout.toolbars.map(toolbar => [toolbar.id, '', toolbar.insets]);
                    break;
                case 'headers':
                    if (groupBoxes.length === 0 && layout.flatList) {
                        return { value: 'no group header (flat list)', pass: true };
                    }
                    if (groupBoxes.length === 0 && noListCell(layout, state)) {
                        return { value: 'no group header (no list)', pass: true };
                    }
                    boxes = groupBoxes;
                    break;
                case 'main-header':
                    boxes = [['main-header', '', layout.mainHeader]];
                    break;
                case 'sidebar':
                    boxes = [['sidebar-header', '', layout.sidebarHeader], ...sectionBoxes];
                    break;
                default:
                    return undefined;
            }
            const measured = boxes.filter(([, , insets]) => insets !== undefined) as Array<[string, string, Insets]>;
            if (measured.length === 0) {
                return { value: NOT_MEASURABLE, pass: false };
            }
            const value = measured.length === 1 && scope !== 'headers' ? insetText(measured[0][2]) : measured.map(([id, , insets]) => {
                if (id.endsWith('\u0001')) {
                    return `${id.slice(0, -1)} ${insetText(insets)} (start DS-INSET-1, end DS-INSET-3 b)`;
                }
                const [name, pad] = id.split('\u0000');
                return pad === undefined ? `${name} ${insetText(insets)}` : `${name} ${insets.start}/${insets.end} (pad ${pad}) ${insets.top}/${insets.bottom}`;
            }).join('; ');
            return { value, pass: measured.every(([id, variant, insets]) => meetsInset(insets, insetTarget(scope, id, variant, look), tolerance)) };
        }
        default:
            return undefined;
    }
}

/** A title's computed size and weight. */
export interface TitleFacts {
    fontSize: string;
    fontWeight: string;
}

/** A header of a list's tree (DS-INSET-2, DS-INSET-3 `headers`): a group box, or any box inside a group row. */
const isGroupHeader = (section: SectionBox): boolean => section.variant === 'group' || section.inList === true;

/** The item a `hard` scope waits for at a capture width (`pendingWidths`, within 1 px), or undefined. */
function pendingWidth(definition: RuleDefinition, width: number): string | undefined {
    const listed = Object.entries(definition.pendingWidths ?? {}).find(([candidate]) => Math.abs(Number(candidate) - width) <= 1);
    return listed?.[1];
}

/** The item a `hard` scope waits for in a capture's theme (`pendingThemes`), or undefined. */
function pendingTheme(definition: RuleDefinition, theme: string | undefined): string | undefined {
    return theme === undefined ? undefined : definition.pendingThemes?.[theme];
}

/** WebDriver returns the collector's `undefined` as `null`; the rules read absent as `undefined`. */
function withoutNulls<T>(value: T): T {
    if (value === null) {
        return undefined as T;
    }
    if (Array.isArray(value)) {
        return value.map(withoutNulls) as T;
    }
    if (typeof value === 'object') {
        return Object.fromEntries(Object.entries(value as object).map(([key, entry]) => [key, withoutNulls(entry)])) as T;
    }
    return value;
}

/**
 * Every line of a state: one per rule and scope that applies, in `RULES` order. `spec` is the look's elements of the state's
 * artboard spec when the capture has the spec's theme and width (helper 8), else undefined; `theme` is the capture's
 * (DS-FOCUS-4 in the high-contrast themes only).
 */
export function measureLines(state: string, collected: Layout, look: 'modern' | 'classic', workbench: WorkbenchHeights = {}, reference?: ChromeReference, width?: number, spec?: SpecLook, theme?: string, laneWorkbench?: WorkbenchHeights, lane: Lane = 'ui'): MeasureLine[] {
    const layout = withoutNulls(collected);
    const chromeReference = reference === undefined ? undefined : withoutNulls(reference);
    const group = stateGroup(state);
    const lines: MeasureLine[] = [];
    for (const definition of RULES) {
        // The capture's own width when given (PF-3a at 1200), else the webview's; a pixel rule prints after the shot.
        if (definition.pixels || !appliesTo(definition, state, width ?? layout.width, theme, lane)) {
            continue;
        }
        for (const scope of (definition.helper === 8 ? Object.keys(definition.scopes) : [group, ...elementGroups(group, state)]) as Scope[]) {
            const declared = definition.scopes[scope];
            if (declared === undefined || definition.scopeStates?.[scope]?.includes(state) === false || definition.scopeExceptStates?.[scope]?.includes(state) === true) {
                continue;
            }
            // A hard scope that a state does not hold in yet prints as pending on the item named for that state.
            const later = definition.pendingStates?.[state] ?? pendingWidth(definition, width ?? layout.width) ?? pendingTheme(definition, theme);
            const status: RuleStatus = declared === 'hard' && later !== undefined ? { pending: later } : declared;
            // A scope with a status and no helper is never silent: it prints, and a hard one fails.
            const result = evaluate(definition, scope, state, layout, look, workbench, chromeReference, spec, laneWorkbench, lane) ?? { value: `${NOT_MEASURABLE} (no helper)`, pass: false };
            // A spec scope keeps its name in every state group (a state whose group is `details`; UX-P2.fix-8).
            const name = scope === group && definition.helper !== 8 ? `${definition.id}@${state}` : `${definition.id}@${state}/${scope}`;
            lines.push({ name, value: result.value, status, pass: result.pass });
        }
    }
    return lines;
}

/**
 * The `[measure]` lines of the pixel rules (DS-TYPE-10, UX-P3.fix-4) for a capture, from what the suite read in its PNG:
 * `results` by rule id; a rule that applies and has no result prints `not measurable (no pixels)`, and a hard one fails.
 */
export function pixelRuleLines(state: string, width: number, theme: string, lane: Lane, results: Readonly<Record<string, { value: string; pass: boolean }>>): MeasureLine[] {
    const group = stateGroup(state);
    const lines: MeasureLine[] = [];
    for (const definition of RULES) {
        if (!definition.pixels || !appliesTo(definition, state, width, theme, lane)) {
            continue;
        }
        const declared = definition.scopes[group];
        if (declared === undefined || definition.scopeStates?.[group]?.includes(state) === false || definition.scopeExceptStates?.[group]?.includes(state) === true) {
            continue;
        }
        const later = definition.pendingStates?.[state] ?? pendingWidth(definition, width) ?? pendingTheme(definition, theme);
        const status: RuleStatus = declared === 'hard' && later !== undefined ? { pending: later } : declared;
        const result = results[definition.id] ?? { value: `${NOT_MEASURABLE} (no pixels)`, pass: false };
        lines.push({ name: `${definition.id}@${state}`, value: result.value, status, pass: result.pass });
    }
    return lines;
}
