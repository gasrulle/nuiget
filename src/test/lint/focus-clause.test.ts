import { describe, expect, it } from 'vitest';
import { centralFocusClause, type CentralFocusReading, describeInner, type FocusInner, type FocusTop, type PickRow, showAllClause, type ShowAllReading } from '../ui/v2/focusClause';

// UX-P7.19a (rulings docs/plans/handoff/P7.19-rulings.md §5 DO 11a, §8 (a)): the pure clauses of the focus probes. The two
// literal pins hold the capture suite's two failure strings byte for byte, built from the inputs that suite passes.

const PROBE = '[probe] focus after the central modal:';
const BUTTON = { kind: 'button', testid: 'install-update-button' };
const ROW = 'package-row-newtonsoft.json';
const focusedButton: FocusInner = { hasFocus: true, kind: 'button', testid: 'install-update-button' };
const mainTop: FocusTop = { hasFocus: true, main: true, element: 'iframe.webview.ready in workbench.parts.editor' };

const main = (overrides: Partial<CentralFocusReading> = {}): CentralFocusReading => ({
    prefix: PROBE, opener: 'details button', form: 'once focused', moment: focusedButton, settled: focusedButton, top: mainTop,
    expected: BUTTON, topLabel: 'the main panel\'s webview frame', fallback: false, ...overrides,
});

describe('centralFocusClause (UX-P7.19a)', () => {
    it('holds once focused on the expected element with the frame focused in the top document', () => {
        expect(centralFocusClause(main())).toBeUndefined();
    });

    it('holds after the frame hop on the expected element', () => {
        expect(centralFocusClause(main({ form: 'after the frame hop', settled: { hasFocus: false, kind: 'button', testid: 'install-update-button' } }))).toBeUndefined();
    });

    it('asserts nothing for an informational opener (no expected element, no fallback)', () => {
        expect(centralFocusClause(main({ expected: undefined, moment: undefined, top: undefined }))).toBeUndefined();
    });

    it('fails on the wrong element', () => {
        const body: FocusInner = { hasFocus: true, kind: 'body', testid: null };
        expect(centralFocusClause(main({ moment: body, settled: body })))
            .toBe(`${PROBE} details button: once focused body, hasFocus true, top the main panel's webview frame, hasFocus true; not button {install-update-button}, hasFocus true`);
    });

    it('fails when the webview has no focus at the moment read', () => {
        const unfocused: FocusInner = { ...focusedButton, hasFocus: false };
        expect(centralFocusClause(main({ moment: unfocused, settled: unfocused })))
            .toBe(`${PROBE} details button: once focused button {install-update-button}, hasFocus false, top the main panel's webview frame, hasFocus true; not button {install-update-button}, hasFocus true`);
    });

    it('fails when the top document holds the focus elsewhere than the frame', () => {
        const top: FocusTop = { hasFocus: true, main: false, element: 'div.monaco-workbench in workbench.parts.sidebar' };
        expect(centralFocusClause(main({ top })))
            .toBe(`${PROBE} details button: once focused button {install-update-button}, hasFocus true, top div.monaco-workbench in workbench.parts.sidebar, hasFocus true; not button {install-update-button}, hasFocus true`);
    });

    it('fails when the top document has no focus, even on the frame', () => {
        expect(centralFocusClause(main({ top: { ...mainTop, hasFocus: false } })))
            .toBe(`${PROBE} details button: once focused button {install-update-button}, hasFocus true, top the main panel's webview frame, hasFocus false; not button {install-update-button}, hasFocus true`);
    });

    it('fails after 5 s with the frame hop not read, naming the last reading', () => {
        const settled: FocusInner = { hasFocus: false, kind: 'treeitem', testid: ROW };
        expect(centralFocusClause(main({ form: 'after 5 s, the frame hop not read (no iframe#active-frame)', moment: undefined, settled, top: undefined })))
            .toBe(`${PROBE} details button: after 5 s, the frame hop not read (no iframe#active-frame) treeitem {${ROW}}, hasFocus false, top not read, hasFocus false; not button {install-update-button}, hasFocus true`);
    });

    it('pins the main panel\'s failure string of the capture suite (the details button, the row action, the actions menu)', () => {
        // capture.ui.test.ts `read`: `top the main panel's webview frame`, `not <kind> {<testid>}` from the constant.
        const settled: FocusInner = { hasFocus: false, kind: 'body', testid: null };
        const hopped: FocusInner = { hasFocus: true, kind: 'body', testid: null };
        expect(centralFocusClause(main({ opener: 'Updates row action', form: 'after the frame hop', moment: hopped, settled, expected: { kind: 'treeitem', testid: ROW } })))
            .toBe('[probe] focus after the central modal: Updates row action: after the frame hop body, hasFocus true, top the main panel\'s webview frame, hasFocus true; not treeitem {package-row-newtonsoft.json}, hasFocus true');
    });

    it('pins the side bar control\'s failure string of the capture suite (`the webview frame`, `option {the row pressed}`)', () => {
        // capture.ui.test.ts `menuOnly` with `hard`: no element read at the press, so the row pressed is named by its fallback.
        const settled: FocusInner = { hasFocus: false, kind: 'option', testid: 'package-row-serilog' };
        const top: FocusTop = { hasFocus: true, main: true, element: 'iframe.webview.ready in workbench.parts.sidebar' };
        expect(centralFocusClause({
            prefix: PROBE, opener: 'actions menu, side bar, menu only', form: 'once focused', moment: settled, settled, top, expected: null,
            topLabel: 'the webview frame', fallback: true,
        })).toBe('[probe] focus after the central modal: actions menu, side bar, menu only: once focused option {package-row-serilog}, hasFocus false, top the webview frame, hasFocus true; not option {the row pressed}, hasFocus true');
    });

    it('fails the side bar form whose expected element has no test id, even on a matching reading', () => {
        const option: FocusInner = { hasFocus: true, kind: 'option', testid: null };
        expect(centralFocusClause({
            prefix: PROBE, opener: 'side bar', form: 'once focused', moment: option, settled: option, top: mainTop, expected: { kind: 'option', testid: null },
            topLabel: 'the webview frame', fallback: true,
        })).toBe(`${PROBE} side bar: once focused option, hasFocus true, top the webview frame, hasFocus true; not option {the row pressed}, hasFocus true`);
    });

    it('describes an inner reading as the probe lines print it', () => {
        expect(describeInner({ hasFocus: true, kind: 'combobox', testid: 'search-input' })).toBe('combobox {search-input}, hasFocus true');
        expect(describeInner({ hasFocus: false, kind: 'body', testid: null })).toBe('body, hasFocus false');
    });
});

const row = (label: string, active = false, inView = true): PickRow => ({ label, active, inView });
const TYPED = '4.0.2';
const green = (overrides: Partial<ShowAllReading> = {}): ShowAllReading => ({
    typed: TYPED, value: TYPED, open: true, before: [row('Show All', true)], after: [row('4.0.2', true)], ...overrides,
});

describe('showAllClause (UX-P7.19a)', () => {
    it('passes with the value kept, the pick open and the one matching active row in view', () => {
        expect(showAllClause(green())).toEqual({
            line: '[pick] show-all: value "4.0.2" kept yes; open yes; show-all after 0; rows before 0, after 1; unmatched 0; active "4.0.2" in view yes (hard)',
            failures: [],
        });
    });

    it('is red when the value was not kept', () => {
        const { line, failures } = showAllClause(green({ value: '' }));
        expect(line).toContain('kept no;');
        expect(failures).toEqual(['the value read "", not "4.0.2"']);
    });

    it('is red when the pick closed', () => {
        expect(showAllClause(green({ open: false })).failures).toEqual(['the pick closed']);
    });

    it('is red when a Show All row is left after the accept', () => {
        expect(showAllClause(green({ after: [row('4.0.2', true), row('Show All')] })).failures).toEqual(['1 Show All rows after the accept']);
    });

    it('is red when a version row showed before the accept', () => {
        const { line, failures } = showAllClause(green({ before: [row('14.0.2'), row('Show All', true)] }));
        expect(line).toContain('rows before 1, after 1');
        expect(failures).toEqual(['1 version rows before the accept']);
    });

    it('is red with no version row after the accept', () => {
        expect(showAllClause(green({ after: [] })).failures).toEqual(['no version row after the accept', '0 active rows']);
    });

    it('is red when a row lacks the typed text', () => {
        expect(showAllClause(green({ after: [row('4.0.2', true), row('3.5.8')] })).failures).toEqual(['1 rows without "4.0.2"']);
    });

    it('is red with no active row', () => {
        const { line, failures } = showAllClause(green({ after: [row('4.0.2')] }));
        expect(line).toContain('active "none" in view no');
        expect(failures).toEqual(['0 active rows']);
    });

    it('is red with two active rows', () => {
        expect(showAllClause(green({ typed: '4.0.', value: '4.0.', after: [row('4.0.2', true), row('4.0.1', true)] })).failures).toEqual(['2 active rows']);
    });

    it('is red when the active row is out of view', () => {
        const { line, failures } = showAllClause(green({ after: [row('4.0.2', true, false)] }));
        expect(line).toContain('in view no');
        expect(failures).toEqual(['the active row "4.0.2" out of view']);
    });
});
