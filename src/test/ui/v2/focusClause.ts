/**
 * The pure clauses of the focus probes (UX-P7.19a; rulings `docs/plans/handoff/P7.19-rulings.md` §5 DO 11a, §8 (a)): no
 * WebDriver, no file system, so the backend lint project unit-tests them (`src/test/lint/focus-clause.test.ts`). The capture
 * suite's two central-modal clauses and the central suite's six openers read focus through `centralFocusClause`; the Show All
 * case of `main-installed.ui.test.ts` judges its reading through `showAllClause`.
 */

/** A webview's active element, read from its content frame with `document.hasFocus()`. */
export interface FocusInner { hasFocus: boolean; kind: string; testid: string | null }
/** The top document: which element holds the focus, and whether it is the surface's outer webview frame (`main`). */
export interface FocusTop { hasFocus: boolean; main: boolean; element: string }
/** The element a hard opener expects to hold the focus: a constant, or the row pressed read at the press. */
export interface FocusExpected { kind: string; testid: string | null }

/** An inner reading as a probe line prints it. */
export const describeInner = (inner: FocusInner): string => `${inner.kind}${inner.testid ? ` {${inner.testid}}` : ''}, hasFocus ${inner.hasFocus}`;

export interface CentralFocusReading {
    /** The probe's prefix, such as `[probe] focus after the central modal:`. */
    prefix: string;
    opener: string;
    /** `once focused`, `after the frame hop` or `after 5 s, the frame hop not read (<why>)`. */
    form: string;
    /** The focused moment the clause reads: the workbench's own, else the frame hop's. */
    moment: FocusInner | undefined;
    /** The last reading of the 5 s wait, printed when no moment was read. */
    settled: FocusInner;
    /** The top document read at that moment. */
    top: FocusTop | undefined;
    /** `undefined` without `fallback` is an informational opener (no clause); with `fallback` a missing element fails. */
    expected: FocusExpected | null | undefined;
    /** How the line names the surface's frame: `the main panel's webview frame` or `the webview frame`. */
    topLabel: string;
    /** The side bar control's form: an `expected` of `null` or a `null` test id fails, named `option {the row pressed}`. */
    fallback: boolean;
}

/**
 * The hard clause of a central-modal opener: `undefined` when it held, else the failure line. It held when the top document's
 * active element is the surface's frame with the focus and the webview, at that moment, has the focus on the expected element.
 */
export function centralFocusClause(reading: CentralFocusReading): string | undefined {
    const { prefix, opener, form, moment, settled, top, expected, topLabel, fallback } = reading;
    if (!fallback && expected === undefined) {
        return undefined;
    }
    const named = !fallback || (expected !== null && expected !== undefined && expected.testid !== null);
    const held = named && top !== undefined && top.main && top.hasFocus && moment !== undefined && moment.hasFocus && moment.kind === expected?.kind && moment.testid === expected?.testid;
    if (held) {
        return undefined;
    }
    const kind = fallback ? expected?.kind ?? 'option' : expected?.kind;
    const testid = fallback ? expected?.testid ?? 'the row pressed' : expected?.testid;
    return `${prefix} ${opener}: ${form} ${describeInner(moment ?? settled)}, top ${top === undefined ? 'not read' : top.main ? topLabel : top.element}, hasFocus ${top?.hasFocus ?? false}; not ${kind} {${testid}}, hasFocus true`;
}

/** One rendered row of the version pick, read from the top document. */
export interface PickRow { label: string; active: boolean; inView: boolean }

/** What the Show All case reads before and after it accepts Show All (rulings §3 DO 4). */
export interface ShowAllReading {
    /** The text typed into the pick, `SHOW_ALL_FILTER`. */
    typed: string;
    /** The pick's input value after the accept. */
    value: string;
    /** The pick is still open after the accept. */
    open: boolean;
    /** The rendered version rows before the accept (Show All left out). */
    before: PickRow[];
    /** The rendered rows after the accept, Show All included if it is still there. */
    after: PickRow[];
}

const SHOW_ALL = 'Show All';

/**
 * The hard `[pick] show-all` line and its failures, one per conjunct: the value kept, the pick open, no Show All row left, no
 * version row before and at least one after, every row holding the typed text, and exactly one active row that holds it and
 * lies in the list's viewport.
 */
export function showAllClause(reading: ShowAllReading): { line: string; failures: string[] } {
    const { typed, value, open } = reading;
    const kept = value === typed;
    const showAllAfter = reading.after.filter(row => row.label === SHOW_ALL).length;
    const versionsBefore = reading.before.filter(row => row.label !== SHOW_ALL);
    const versionsAfter = reading.after.filter(row => row.label !== SHOW_ALL);
    const unmatched = versionsAfter.filter(row => !row.label.includes(typed)).length;
    const active = reading.after.filter(row => row.active);
    const label = active.length === 0 ? 'none' : active.map(row => row.label).join('", "');
    const inView = active.length === 1 && active[0].inView;
    const yes = (flag: boolean): string => (flag ? 'yes' : 'no');
    const line = `[pick] show-all: value "${typed}" kept ${yes(kept)}; open ${yes(open)}; show-all after ${showAllAfter}; rows before ${versionsBefore.length}, after ${versionsAfter.length}; unmatched ${unmatched}; active "${label}" in view ${yes(inView)} (hard)`;
    const failures: string[] = [];
    if (!kept) {
        failures.push(`the value read "${value}", not "${typed}"`);
    }
    if (!open) {
        failures.push('the pick closed');
    }
    if (showAllAfter > 0) {
        failures.push(`${showAllAfter} Show All rows after the accept`);
    }
    if (versionsBefore.length > 0) {
        failures.push(`${versionsBefore.length} version rows before the accept`);
    }
    if (versionsAfter.length === 0) {
        failures.push('no version row after the accept');
    }
    if (unmatched > 0) {
        failures.push(`${unmatched} rows without "${typed}"`);
    }
    if (active.length !== 1) {
        failures.push(`${active.length} active rows`);
    } else if (!active[0].label.includes(typed)) {
        failures.push(`the active row "${active[0].label}" without "${typed}"`);
    } else if (!active[0].inView) {
        failures.push(`the active row "${active[0].label}" out of view`);
    }
    return { line, failures };
}
