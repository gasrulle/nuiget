/**
 * Test support for the primitives and for every test that renders a `Listbox`; nothing here is bundled.
 *
 * jsdom parses and styles a document but lays nothing out: every box is 0 by 0, and
 * `document.elementFromPoint` does not exist. Two things then go wrong without an error. A virtualized list of
 * no height has no row in view, so it renders none. And axe cannot run its `aria-hidden-focus` rule, reports it
 * as "incomplete", and `toHaveNoViolations` accepts that.
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';
import { onTestFinished } from 'vitest';

/** The layout a browser would compute: lists `viewport` pixels high, rows `row` pixels high, one under the other. */
export interface FakeLayout {
    /** Height of every `role="listbox"` or `role="tree"` element. */
    viewport: number;
    /** Height of every row (`[data-index]`). */
    row: number;
}

const LIST = '[role="listbox"], [role="tree"]';
const ROW = '[data-index]';
const LIST_WIDTH = 300;

/** Gives the document a layout until the returned function is called. */
export function installFakeLayout({ viewport, row }: FakeLayout = { viewport: 120, row: 24 }): () => void {
    const replaced: Array<[target: object, name: string, original: PropertyDescriptor | undefined]> = [];
    const define = (target: object, name: string, descriptor: PropertyDescriptor): void => {
        replaced.push([target, name, Object.getOwnPropertyDescriptor(target, name)]);
        Object.defineProperty(target, name, { configurable: true, ...descriptor });
    };

    // The virtualizer reads the size of its scroll element from the client box (virtual-core 3.19.6 and later) or
    // the offset box (earlier versions); the list has no border or scrollbar here, so both are the same.
    for (const [height, width] of [
        ['offsetHeight', 'offsetWidth'],
        ['clientHeight', 'clientWidth'],
    ] as const) {
        define(HTMLElement.prototype, height, {
            get(this: HTMLElement) {
                return this.matches(LIST) ? viewport : 0;
            },
        });
        define(HTMLElement.prototype, width, {
            get(this: HTMLElement) {
                return this.matches(LIST) ? LIST_WIDTH : 0;
            },
        });
    }
    // A row and everything in it has the row's box; the Listbox measures rows and anchors menus with it.
    define(Element.prototype, 'getBoundingClientRect', {
        writable: true,
        value(this: Element): DOMRect {
            const owner = this.closest(ROW);
            const top = owner ? Number(owner.getAttribute('data-index')) * row : 0;
            const height = owner ? row : this.matches(LIST) ? viewport : 0;
            const width = owner || this.matches(LIST) ? LIST_WIDTH : 0;
            return { x: 0, y: top, left: 0, top, width, height, right: width, bottom: top + height, toJSON: () => ({}) };
        },
    });
    // Nothing covers anything: no dialog is open.
    define(document, 'elementFromPoint', { writable: true, value: () => null });

    return () => {
        for (const [target, name, original] of replaced.reverse()) {
            if (original) {
                Object.defineProperty(target, name, original);
            } else {
                delete (target as Record<string, unknown>)[name];
            }
        }
        replaced.length = 0;
    };
}

export type AxeRuleOutcome = 'violations' | 'passes' | 'incomplete' | 'inapplicable';

/**
 * Where axe filed a rule. "No violations" is true of a rule that did not apply and of one axe gave up on; a test
 * of markup that exists for one rule asserts that the rule is among `passes`.
 */
export function axeRuleOutcome(results: object, ruleId: string): AxeRuleOutcome | undefined {
    const filed = results as Partial<Record<AxeRuleOutcome, Array<{ id: string }>>>;
    const outcomes: AxeRuleOutcome[] = ['violations', 'passes', 'incomplete', 'inapplicable'];
    return outcomes.find(outcome => filed[outcome]?.some(rule => rule.id === ruleId));
}

/**
 * Puts `tokens.css` and `primitives.css` into the document until the returned function is called. Vitest injects no
 * CSS for an `import './primitives.css'`, so without this `getComputedStyle` sees no rule of the primitives. jsdom
 * cascades the rules but resolves no `var()` and lays nothing out: a test may read declared values only.
 */
export function installStylesheet(): () => void {
    const style = document.createElement('style');
    style.textContent = ['src/webview/shared/tokens.css', 'src/webview/shared/primitives/primitives.css']
        .map(file => readFileSync(resolve(file), 'utf-8'))
        .join('\n');
    document.head.appendChild(style);
    return () => style.remove();
}

/**
 * UX-P0.24 (`a11y-focus-after-close`, A6, H86): the cases of feature tests whose dialog closes with focus on `<body>` today,
 * with the item that fixes them. Interaction model §5: a dialog returns focus to its opener, or, when the opener is gone or
 * disabled, to the list's active row or the toolbar's first enabled control, never to the page.
 */
export const FOCUS_AFTER_CLOSE_PENDING: Readonly<Record<string, { pending: string }>> = {};

/** The focused element as a test prints it: tag, test id or id. */
const describeFocus = (element: Element): string => {
    const testId = element.getAttribute('data-testid');
    return `${element.tagName.toLowerCase()}${testId ? `[data-testid="${testId}"]` : element.id ? `#${element.id}` : ''}`;
};

/**
 * Called by a feature test right after its dialog closes: fails when focus fell to `<body>`, unless the registry names the
 * case `pending`, which prints `[focus] <case>: … (pending <item>)` and asserts nothing (the gate's printed pending cases).
 */
export function expectFocusAfterClose(caseId: string, registry: Readonly<Record<string, { pending: string }>> = FOCUS_AFTER_CLOSE_PENDING): void {
    const active = document.activeElement;
    const where = active === null || active === document.body ? '<body>' : describeFocus(active);
    const pending = registry[caseId];
    if (pending !== undefined) {
        console.warn(`[focus] ${caseId}: focus on ${where} after the dialog closed (pending ${pending.pending})`);
        return;
    }
    if (where === '<body>') {
        throw new Error(`[focus] ${caseId}: focus fell to <body> after the dialog closed (a11y-focus-after-close)`);
    }
    // UX-P4.4 (design-advisor ruling of 2026-11-17, DO 7): an element that cannot hold the focus does not count as holding it.
    if (active !== null && (!active.isConnected || active.matches(':disabled') || active.closest('[inert], [aria-hidden="true"]') !== null)) {
        throw new Error(`[focus] ${caseId}: focus is on ${where}, which is disabled, disconnected, inert or hidden, after the dialog closed (a11y-focus-after-close)`);
    }
}

/**
 * UX-P4.4 (DO 6): asserts that the focus is on the active row (the roving tab stop, `[tabindex="0"]`) of the list with
 * `data-testid` `listTestId`, called directly before `expectFocusAfterClose` at a close site whose opener is disabled or gone.
 */
export function expectFocusOnListTabStop(listTestId: string): void {
    const list = document.querySelector(`[data-testid="${listTestId}"]`);
    const stop = list?.querySelector('[tabindex="0"]') ?? null;
    if (stop === null) {
        throw new Error(`[focus] the list ${listTestId} has no active row`);
    }
    if (document.activeElement !== stop) {
        const active = document.activeElement;
        throw new Error(`[focus] expected the active row of ${listTestId}, found ${active === null || active === document.body ? '<body>' : describeFocus(active)}`);
    }
}

/**
 * UX-P5.fix-20 (design-advisor opening ruling DO 8): a control that its own activation disables keeps the focus. jsdom keeps the
 * focus on a natively disabled button where Chromium's focus fixup drops it to `<body>`, so the focus alone proves nothing: the
 * element must hold the focus, must not match `:disabled`, and says it is disabled as `aria-disabled="true"`.
 */
export function expectFocusKept(element: Element, caseId: string): void {
    const active = document.activeElement;
    if (active !== element) {
        throw new Error(`[focus] ${caseId}: expected the focus on ${describeFocus(element)}, found ${active === null || active === document.body ? '<body>' : describeFocus(active)}`);
    }
    if (element.matches(':disabled')) {
        throw new Error(`[focus] ${caseId}: ${describeFocus(element)} holds the focus but is natively disabled, which drops the focus in Chromium (A6)`);
    }
    if (element.getAttribute('aria-disabled') !== 'true') {
        throw new Error(`[focus] ${caseId}: ${describeFocus(element)} holds the focus but is not aria-disabled`);
    }
}

/** Records the `contextmenu` events that reach a row's wrapper this test: what VS Code's host page reads (ADR-013 Decision 4). */
export function recordRowMenus(): { contexts: Array<Record<string, unknown>>; positions: Array<{ x: number; y: number }> } {
    const contexts: Array<Record<string, unknown>> = [];
    const positions: Array<{ x: number; y: number }> = [];
    const listener = (event: Event): void => {
        const wrapper = (event.target as Element).closest<HTMLElement>('.nuiget-row[data-vscode-context]');
        if (wrapper) {
            contexts.push(JSON.parse(wrapper.dataset.vscodeContext ?? '{}') as Record<string, unknown>);
            positions.push({ x: (event as MouseEvent).clientX, y: (event as MouseEvent).clientY });
        }
    };
    document.addEventListener('contextmenu', listener);
    onTestFinished(() => document.removeEventListener('contextmenu', listener));
    return { contexts, positions };
}
