/**
 * WCAG 2.x contrast for the accessibility harness (UX-P0.25; H49; `a11y-text-contrast-all-states`,
 * `a11y-nontext-contrast`): one implementation of the colour maths for the offline lint over the theme dumps' token
 * records (`src/test/lint/theme-contrast.test.ts`, `docs/design/themes/<theme>[.modern].tokens.css`) and for the pairs the
 * capture audit and the theme pass measure in the webview (`a11y.ts`). The pair table is curated, not "every token pair":
 * the workbench's own pairs fall below the thresholds in places (H49's refutation, D22), and a pair's exemption is a
 * design-advisor ruling.
 *
 * Plain data and pure functions: `src/test/lint` imports it without ExTester.
 */
import type { RuleStatus } from './measure';

/** An sRGB colour with alpha, channels 0–255, alpha 0–1. */
export interface Rgba {
    r: number;
    g: number;
    b: number;
    a: number;
}

/** A colour from CSS text: hex (3, 4, 6, 8 digits), `rgb()`/`rgba()` or `transparent`; null for anything else (never a guess). */
export function parseCssColor(text: string): Rgba | null {
    const value = text.trim().toLowerCase();
    if (value === 'transparent') {
        return { r: 0, g: 0, b: 0, a: 0 };
    }
    const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(value);
    if (hex) {
        const digits = hex[1].length <= 4 ? [...hex[1]].map(digit => digit + digit).join('') : hex[1];
        const [r, g, b, a = 255] = (digits.match(/../g) ?? []).map(pair => Number.parseInt(pair, 16));
        return { r, g, b, a: a / 255 };
    }
    const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(value);
    if (rgb) {
        const alpha = rgb[4] === undefined ? 1 : rgb[4].endsWith('%') ? Number.parseFloat(rgb[4]) / 100 : Number(rgb[4]);
        return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a: alpha };
    }
    return null;
}

/** A colour composited over an opaque backdrop: what the eye sees of a translucent foreground or background. */
export function composite(top: Rgba, backdrop: Rgba): Rgba {
    const a = top.a;
    return { r: top.r * a + backdrop.r * (1 - a), g: top.g * a + backdrop.g * (1 - a), b: top.b * a + backdrop.b * (1 - a), a: 1 };
}

const channel = (value: number): number => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** WCAG 2.x relative luminance of an opaque colour. */
export const luminance = (color: Rgba): number => 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);

/** The contrast ratio of two opaque colours, 1 to 21. */
export function contrastRatio(a: Rgba, b: Rgba): number {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (light + 0.05) / (dark + 0.05);
}

/** The WCAG threshold: 4.5 for text, 3 for large text (24 px, or 18.66 px at weight 700 and up) and for non-text. */
export function thresholdFor(fontPx: number, weight: number, kind: 'text' | 'non-text'): number {
    if (kind === 'non-text') {
        return 3;
    }
    return fontPx >= 24 || (fontPx >= 18.66 && weight >= 700) ? 3 : 4.5;
}

/** A pair the lint measures: a foreground token over a background token (over `over` when the background is translucent). */
export interface TokenPair {
    fg: string;
    bg: string;
    /** The opaque surface a translucent background sits on (the hover band over the editor). */
    over?: string;
    kind: 'text' | 'non-text';
    /** A design-advisor ruling that the pair is held to the workbench's own value, not to the threshold; in `themes` only, or in all. */
    exempt?: { reason: string; themes?: readonly string[] };
}

const text = (fg: string, ...bgs: string[]): TokenPair[] => bgs.map(bg => ({ fg, bg, kind: 'text' as const }));
const nonText = (fg: string, ...bgs: string[]): TokenPair[] => bgs.map(bg => ({ fg, bg, kind: 'non-text' as const }));

const INPUT_BORDER_PARITY = {
    reason: 'workbench parity (D22, H49): input.border of the four default themes (1.15–1.57), the Settings editor and quick input fields',
    themes: ['dark-2026', 'dark-modern', 'light-2026', 'light-modern'],
};

const DROPDOWN_BORDER_PARITY = { reason: 'workbench parity (D22, H49): dropdown.border of the four default themes (1.18–1.57), the Settings editor select', themes: ['dark-2026', 'dark-modern', 'light-2026', 'light-modern'] };

/**
 * The curated pairs (architecture-advisor ruling of 2026-10-25, UX-P0.25): text roles against the surfaces they are drawn
 * on, at 4.5:1; check boxes, the row check's line (A7), the focus ring and input borders against theirs, at 3:1. Token names
 * without the `--nuiget-color-` prefix. The design-advisor ruling of 2026-10-25 (UX-P0.25, DECISIONS) took out the pairs the
 * design never paints (secondary text on a selection inherits the row's foreground, `primitives.css:177-189`, DS §4; a
 * selected row's check is `checkbox.selectBorder`, D52), added the sidebar's hover band (A14) and gave the parity exemptions.
 * UX-P2.3 retired the `border` pairs: `border` draws no control boundary once the row check is in the `checkbox.*` roles.
 */
export const TOKEN_PAIRS: readonly TokenPair[] = [
    ...text('fg', 'bg', 'bg-sidebar', 'widget-bg', 'dropdown-bg'),
    ...text('fg-muted', 'bg', 'bg-sidebar', 'widget-bg'),
    { fg: 'fg', bg: 'list-hover-bg', over: 'bg', kind: 'text' },
    { fg: 'fg-muted', bg: 'list-hover-bg', over: 'bg', kind: 'text' },
    // UX-P4.6 (A14; design-advisor ruling of 2026-11-18, DO 3): a hovered row's text, secondary text included, is
    // list.hoverForeground; the new-version and the side bar's muted text are no longer painted on the hover band.
    { fg: 'list-hover-fg', bg: 'list-hover-bg', over: 'bg', kind: 'text' },
    { fg: 'list-hover-fg', bg: 'list-hover-bg', over: 'bg-sidebar', kind: 'text' },
    ...text('link', 'bg', 'bg-sidebar'),
    ...text('version-new', 'bg', 'bg-sidebar'),
    ...text('list-active-fg', 'list-active-bg'),
    ...text('badge-fg', 'badge-bg'),
    { fg: 'input-placeholder', bg: 'input-bg', kind: 'text', exempt: { reason: 'workbench parity (D22, H49): input.placeholderForeground of the 2026 themes reads 2.34 / 2.85', themes: ['dark-2026', 'light-2026'] } },
    ...text('code-fg', 'code-bg'),
    ...['comment', 'function', 'keyword', 'number', 'string', 'type', 'variable'].flatMap(role => text(`syntax-${role}`, 'code-bg')),
    { fg: 'checkbox-border', bg: 'bg', kind: 'non-text', exempt: { reason: 'D52/F1a (owner round 2): unselected rows keep the exemplar\'s 1.5:1 checkbox.border', themes: ['dark-modern', 'light-modern'] } },
    { fg: 'checkbox-bg', bg: 'bg', kind: 'non-text', exempt: { reason: 'the fill is not the 1.4.11 boundary (checkbox-border carries it, D52); the exemplar\'s checkbox.background equals its input surface and the HC themes draw the box by border alone' } },
    ...nonText('focus', 'bg'),
    // D52: a selected row's check mark (UX-P1.1, T-23).
    ...nonText('checkbox-select-border', 'list-active-bg', 'list-inactive-bg'),
    // UX-P2.3: the glyph on the box, a check box on a dialog's surface, and the text buttons.
    ...nonText('checkbox-fg', 'checkbox-bg', 'checkbox-select-bg'),
    { fg: 'checkbox-border', bg: 'widget-bg', kind: 'non-text', exempt: { reason: 'workbench parity (D22, H49; F1a): checkbox.border on the dialog surface reads 1.5 / 1.6 in Dark and Light Modern', themes: ['dark-modern', 'light-modern'] } },
    ...text('button-fg', 'button-bg'),
    // UX-P2.5: the tabs on the list pane, the icon glyphs on their surfaces and on the band.
    ...text('tab-active-fg', 'bg-sidebar'),
    ...text('tab-inactive-fg', 'bg-sidebar'),
    ...nonText('tab-indicator', 'bg-sidebar'),
    ...nonText('icon', 'bg', 'bg-sidebar'),
    // UX-P7.4d (design-advisor opening ruling DO 10): the package glyph on the row fallback's neutral tile; the tile on the row is
    // deliberately no pair (the glyph carries the meaning, artboard A row 2).
    ...nonText('icon', 'icon-tile'),
    ...nonText('list-active-icon', 'list-active-bg'),
    // UX-P2.4: the select and the text field, on their fills and on the surface.
    ...text('dropdown-fg', 'dropdown-bg'),
    ...text('input-fg', 'input-bg'),
    ...nonText('icon', 'dropdown-bg'),
    { fg: 'dropdown-border', bg: 'bg', kind: 'non-text', exempt: DROPDOWN_BORDER_PARITY },
    { fg: 'dropdown-border', bg: 'dropdown-bg', kind: 'non-text', exempt: DROPDOWN_BORDER_PARITY },
    { fg: 'input-error-border', bg: 'widget-bg', kind: 'non-text', exempt: { reason: 'workbench parity (D22, H49): inputValidation.errorBorder of the two dark default themes reads below 3:1 (2.57 / 2.90 over the editor background)', themes: ['dark-2026', 'dark-modern'] } },
    { fg: 'button-secondary-fg', bg: 'button-secondary-bg', over: 'bg', kind: 'text' },
    { fg: 'list-focus-selection-outline', bg: 'list-active-bg', kind: 'non-text', exempt: { reason: 'workbench parity (D22, H49): the focused selected row rings in focusBorder/list.focusOutline on list.activeSelectionBackground at 2.65 (Dark Modern) and 2.58 (Dark 2026)', themes: ['dark-2026', 'dark-modern'] } },
    { fg: 'input-border', bg: 'input-bg', kind: 'non-text', exempt: INPUT_BORDER_PARITY },
    { fg: 'input-border', bg: 'bg', kind: 'non-text', exempt: INPUT_BORDER_PARITY },
];

/** The lint's status: `hard` since the design-advisor ruled on its first printout (2026-10-25, UX-P0.25). */
export const CONTRAST_LINT_STATUS: RuleStatus = 'hard';

/** A pair today's tokens fail in one theme and look, with the item that fixes it (each under a ruling). */
export interface PairPending {
    pair: string;
    theme: string;
    look: 'classic' | 'modern';
    item: string;
}

/** Every cell of `pairs` × `themes` in both looks, owned by `item`. */
const cells = (pairs: readonly string[], themes: readonly string[], item: string): PairPending[] =>
    pairs.flatMap(pair => themes.flatMap(theme => (['classic', 'modern'] as const).map(look => ({ pair, theme, look, item }))));

/**
 * The red or unmeasurable cells of today's tokens, each with the item that fixes it (design-advisor ruling of 2026-10-25,
 * UX-P0.25; Appendix B: A8 → P3.4, A14 → P4.6; the high-contrast records' empty selection tokens → P1.1, T-21).
 */
export const CONTRAST_PAIRS_PENDING: readonly PairPending[] = [
    // UX-P7.4d: the token records carry `--nuiget-color-icon-tile` only from the item's proving run; its closing commit
    // re-copies the twelve records and removes these cells (design-advisor opening ruling DO 10).
    ...cells(['icon/icon-tile'], ['dark-2026', 'dark-high-contrast', 'dark-modern', 'light-2026', 'light-high-contrast', 'light-modern'], 'P7.4d'),
];

/**
 * UX-P4.10 (design-advisor ruling of 2026-11-20, follow-ups 1 and 2): the curated pairs resolved through the forced-colours
 * block of `tokens.css` must form a pairing CSS Color 4 §6.2 lists (`FORCED_LEGAL`); a pair outside the list fails unless an
 * exact `FORCED_PAIRS_PENDING` entry names the open row that re-values it or the ruled reason it stays (UX-P4.fix-24).
 */
export const FORCED_PAIRS_STATUS: RuleStatus = 'hard';

/**
 * A forced-colours pair outside the listed pairings (a forced resolution has no theme or look), in one of two forms: the open
 * row that re-values it, or a ruled reason with the `docs/design/DECISIONS.md` row (its date and title) that records it
 * (UX-P4.fix-24, design-advisor opening ruling of 2026-11-21, DO 7).
 */
export type ForcedPairPending = { pair: string; item: string } | { pair: string; reason: string; decision: string };

/**
 * The forced-colours pairs outside the listed pairings that UX-P4.fix-24 ruled, each with its reason (design-advisor opening
 * ruling of 2026-11-21): the other nine of UX-P4.10's twelve findings were re-valued to listed pairings.
 */
export const FORCED_PAIRS_PENDING: readonly ForcedPairPending[] = [
    { pair: 'checkbox-bg/bg', reason: 'two backgrounds: the box\'s boundary is checkbox-border, ButtonBorder on Canvas', decision: '2026-11-21 Forced-colours values and the three ruled pairs (UX-P4.fix-24)' },
    { pair: 'focus/bg', reason: 'the ring covers a field\'s border at offset -1 (DS-FOCUS-1); only Highlight keeps it distinct from ButtonBorder. Observed at UX-P7.0a: Chromium paints the field ring Highlight whatever the token says (under Dark High Contrast the token reads the theme\'s own focus colour and the paint is Highlight)', decision: '2026-11-21 Forced-colours values and the three ruled pairs (UX-P4.fix-24)' },
];

/** The backgrounds of the pairings CSS Color 4 §6.2 lists; GrayText is expected to be readable over each of them. */
const FORCED_BACKGROUNDS = ['Canvas', 'ButtonFace', 'Field', 'Mark', 'Highlight', 'SelectedItem', 'AccentColor'];

/**
 * The system-colour pairings CSS Color 4 §6.2 (Candidate Recommendation Draft of 18 November 2026) expects to be legible, as
 * the planning session settled them from the spec text on 2026-11-20 (UX-P4.fix-24's row): CanvasText, LinkText, VisitedText
 * and ActiveText on Canvas; ButtonText on ButtonFace; FieldText on Field; MarkText on Mark; HighlightText on Highlight;
 * SelectedItemText on SelectedItem; AccentColorText on AccentColor; and GrayText over any of the backgrounds. Any other
 * pairing has no guaranteed contrast. Never a pairing of nUIget's own.
 */
export const FORCED_LEGAL: ReadonlySet<string> = new Set([
    'CanvasText on Canvas', 'LinkText on Canvas', 'VisitedText on Canvas', 'ActiveText on Canvas', 'ButtonText on ButtonFace',
    'FieldText on Field', 'MarkText on Mark', 'HighlightText on Highlight', 'SelectedItemText on SelectedItem',
    'AccentColorText on AccentColor', ...FORCED_BACKGROUNDS.map(background => `GrayText on ${background}`),
]);

/** The border pairings of the same list: a ButtonBorder border on Canvas, ButtonFace or Field (a non-text pair only). */
export const FORCED_BORDER_LEGAL: ReadonlySet<string> = new Set(['ButtonBorder on Canvas', 'ButtonBorder on ButtonFace', 'ButtonBorder on Field']);

/** One pair resolved through the forced-colours block (`over` when its background is transparent), as the lint prints it. */
export function forcedPairLine(pair: TokenPair, forced: ReadonlyMap<string, string>, status: RuleStatus | 'ruled' = FORCED_PAIRS_STATUS): { line: string; legal: boolean } {
    const value = (name: string | undefined): string | undefined => (name === undefined ? undefined : forced.get(`--nuiget-color-${name}`));
    const fg = value(pair.fg);
    const bg = value(pair.bg) === 'transparent' ? value(pair.over) : value(pair.bg);
    const listed = (key: string): boolean => FORCED_LEGAL.has(key) || (pair.kind === 'non-text' && FORCED_BORDER_LEGAL.has(key));
    const legal = fg !== undefined && bg !== undefined && fg !== bg && listed(`${fg} on ${bg}`);
    return { line: `[forced] ${pairName(pair)} (${pair.kind}): ${fg ?? 'none'} on ${bg ?? 'none'}${legal ? '' : ' (not a listed pairing)'} (${status === 'ruled' ? 'ruled' : statusText(status)})`, legal };
}

/** Whether the pair is exempt in this theme. */
export const exemptIn = (pair: TokenPair, theme: string): boolean => pair.exempt !== undefined && (pair.exempt.themes === undefined || pair.exempt.themes.includes(theme));

/** A pair's name as the lint prints it: `fg/bg`, or `fg/bg over over`. */
export const pairName = (pair: TokenPair): string => `${pair.fg}/${pair.bg}${pair.over ? ` over ${pair.over}` : ''}`;

const statusText = (status: RuleStatus): string => (status === 'hard' ? 'hard' : `pending ${status.pending}`);

/** One measured pair as the lint prints it, and whether it fails (only while not exempt, not pending and `hard`). */
export function contrastPairLine(pair: TokenPair, theme: string, look: 'classic' | 'modern', ratio: number | null, status: RuleStatus = CONTRAST_LINT_STATUS, pending: readonly PairPending[] = CONTRAST_PAIRS_PENDING): { line: string; failure?: string } {
    const name = pairName(pair);
    const threshold = thresholdFor(13, 400, pair.kind);
    const owner = pending.find(entry => entry.pair === name && entry.theme === theme && entry.look === look);
    const exempt = exemptIn(pair, theme);
    const suffix = exempt ? `exempt: ${pair.exempt?.reason}` : owner ? `pending ${owner.item}` : statusText(status);
    if (ratio === null) {
        return { line: `[contrast] ${name}@${theme}/${look}: not measurable (a token is missing or not a colour) (${suffix})`, failure: exempt || owner ? undefined : `${name}@${theme}/${look} not measurable` };
    }
    const value = Math.round(ratio * 100) / 100;
    const pass = ratio >= threshold;
    return {
        line: `[contrast] ${name}@${theme}/${look}: ${value} vs ${threshold}${pass ? '' : ' (below)'} (${suffix})`,
        failure: pass || exempt || owner ? undefined : `${name}@${theme}/${look} ${value} < ${threshold}`,
    };
}

/** A pair's ratio from a theme's tokens: the background composited over `over` (or opaque), the foreground over that. */
export function pairRatio(pair: TokenPair, tokens: Readonly<Record<string, string>>): number | null {
    const token = (name: string): Rgba | null => parseCssColor(tokens[`--nuiget-color-${name}`] ?? '');
    const fg = token(pair.fg);
    const bg = token(pair.bg);
    if (fg === null || bg === null) {
        return null;
    }
    let surface = bg;
    if (bg.a < 1) {
        const under = token(pair.over ?? 'bg');
        if (under === null || under.a < 1) {
            return null;
        }
        surface = composite(bg, under);
    }
    return contrastRatio(fg.a < 1 ? composite(fg, surface) : fg, surface);
}
