/**
 * The WebDriver side of the central-modal focus probes (UX-P7.19a; rulings `docs/plans/handoff/P7.19-rulings.md` §5 DO 11b with
 * §7 (a) and §8 (a)), moved out of the capture suite's describe "focus after the central modal (UX-P6.fix-2)" with their bodies and
 * printed text unchanged: the focus recorder, the outer frame and top document readers, the one frame hop, the modal and menu
 * dismissals and the files guard. They gain parameters only for what they closed over there: the prefix of the lines, the files
 * compared, the baseline those files are compared with, and the not-reachable throw. The capture suite and the central suite
 * (`central/central.ui.test.ts`) import them; the pure clause is `focusClause.ts`.
 */
import * as fs from 'fs';
import { By, Key, type WebElement } from 'vscode-extension-tester';
import { describeInner, type FocusInner, type FocusTop } from './focusClause';
import { driverOf, leaveWebview, poll } from './sidebarWebview';

export { describeInner };

const script = <T>(source: string, ...args: unknown[]): Promise<T> => driverOf().executeScript<T>(source, ...args);

/** VS Code's modal in the top document under `window.dialogStyle: custom`, and a row's actions menu. */
export const MODAL = '.monaco-dialog-box';
export const MENU = '.context-view .monaco-menu';

/**
 * The outer webview frame in the top document whose content frame holds the root `rootTestId`, as a WebElement the top
 * document's reading compares with. UX-P7.fix-3 push A (architecture-advisor opening ruling of 2026-12-06, DO 2): the side
 * bar's frame is found the same way as the main panel's.
 */
export const outerFrameOf = async (rootTestId: string, name: string, unreachable: (what: string) => never): Promise<WebElement> => {
    const driver = driverOf();
    await driver.switchTo().defaultContent();
    for (const outer of await driver.findElements(By.css('iframe.webview'))) {
        await driver.switchTo().frame(outer);
        const inner = await driver.findElements(By.css('iframe#active-frame'));
        const found = inner.length > 0 && await driver.switchTo().frame(inner[0]).then(async () => (await driver.findElements(By.css(`[data-testid="${rootTestId}"]`))).length > 0);
        await driver.switchTo().defaultContent();
        if (found) {
            return outer;
        }
    }
    return unreachable(`${name} webview frame in the top document`);
};
/** An outer webview frame in the top document. */
export type OuterFrame = WebElement;

/** Dismisses every central modal from the top document by Escape on the dialog, never by a button. */
export const dismissModals = async (what: string): Promise<void> => {
    await leaveWebview();
    await poll(async () => {
        const modals = await driverOf().findElements(By.css(MODAL));
        if (modals.length === 0) {
            return true;
        }
        await modals[0].sendKeys(Key.ESCAPE);
        return undefined;
    }, `${what}: the central modal dismissed`, 15_000);
};

/** Closes every row menu from the top document by Escape on the menu, never by an item (as the `[menu]` reach does). */
export const dismissMenus = async (what: string): Promise<void> => {
    await leaveWebview();
    await poll(async () => {
        const menus = await driverOf().findElements(By.css(MENU));
        if (menus.length === 0) {
            return true;
        }
        await menus[0].sendKeys(Key.ESCAPE);
        return undefined;
    }, `${what}: the row menu closed`, 15_000);
};

/**
 * UX-P6.fix-7 Step 1 (architecture-advisor and design-advisor rulings of 2026-12-04): a focus recorder in the main webview's
 * content frame. It logs focusin and focusout (document, capture), the window's focus and blur, and the `kind` and `type` of
 * each message, each with the page's clock, the target, the active element, `document.hasFocus()` and four facts of the
 * pressed node (kept by reference from the `pressed` marker, with one observer on its `disabled` and `aria-disabled`); the
 * test pushes markers into the same log. It reads only: it posts nothing, moves no focus and stops no event. Capped at 300
 * entries; removed after each opener and again in the afterEach. The pressed node is the one its selector names at the `before press`
 * marker, or at the first later marker where it resolves (the details button appears only once its row is chosen): a local run read
 * `<body>` as the active element already at the `pressed` marker, so the active element there cannot name it.
 */
export const INSTALL_RECORDER = `if (window.__nuigetFocusProbe) window.__nuigetFocusProbe.remove();
const describe = el => {
    if (!el) return 'none';
    if (el === document.body) return 'body';
    if (el === document.documentElement) return 'html';
    if (el === window) return 'window';
    if (!el.getAttribute) return String(el);
    const owner = el.closest('[data-testid]');
    return (el.getAttribute('role') || el.tagName.toLowerCase()) + (owner ? ' {' + owner.getAttribute('data-testid') + '}' : '');
};
const state = { log: [], dropped: 0, pressed: null, selector: null, observer: null };
const facts = () => {
    const p = state.pressed;
    if (!p) return 'pressed none';
    const now = state.selector ? document.querySelector(state.selector) : null;
    return 'pressed connected ' + p.isConnected + ', same ' + (now === p) + ', disabled ' + (p.disabled === true) + ', aria-disabled ' + (p.getAttribute('aria-disabled') || 'none');
};
const push = (what, target, related) => {
    if (state.log.length >= 300) { state.dropped += 1; return; }
    state.log.push(Math.round(performance.now()) + ' ' + what + (target === undefined ? '' : ' ' + describe(target)) + (related ? ' (related ' + describe(related) + ')' : '')
        + ' → active ' + describe(document.activeElement) + ', hasFocus ' + document.hasFocus() + ', ' + facts());
};
const onFocusIn = event => push('focusin', event.target, event.relatedTarget);
const onFocusOut = event => push('focusout', event.target, event.relatedTarget);
const onFocus = event => push('window focus', event.target === window ? undefined : event.target);
const onBlur = event => push('window blur', event.target === window ? undefined : event.target);
const onMenu = event => push('contextmenu', event.target);
const onMessage = event => {
    const data = event.data;
    if (data && typeof data === 'object' && (data.kind !== undefined || data.type !== undefined)) push('message ' + (data.kind === undefined ? '-' : data.kind) + ' ' + (data.type === undefined ? '-' : data.type));
};
document.addEventListener('focusin', onFocusIn, true);
document.addEventListener('focusout', onFocusOut, true);
window.addEventListener('focus', onFocus);
window.addEventListener('blur', onBlur);
window.addEventListener('message', onMessage);
document.addEventListener('contextmenu', onMenu, true);
window.__nuigetFocusProbe = {
    mark: (label, selector) => {
        if (selector !== undefined) state.selector = selector;
        if (state.selector !== null && state.pressed === null) {
            const node = document.querySelector(state.selector);
            if (node) {
                state.pressed = node;
                state.observer = new MutationObserver(records => records.forEach(record => push('mutation ' + record.attributeName)));
                state.observer.observe(node, { attributes: true, attributeFilter: ['disabled', 'aria-disabled'] });
            }
        }
        push('marker ' + label);
    },
    read: () => ({ log: state.log.slice(), dropped: state.dropped }),
    remove: () => {
        document.removeEventListener('focusin', onFocusIn, true);
        document.removeEventListener('focusout', onFocusOut, true);
        window.removeEventListener('focus', onFocus);
        window.removeEventListener('blur', onBlur);
        window.removeEventListener('message', onMessage);
        document.removeEventListener('contextmenu', onMenu, true);
        if (state.observer) state.observer.disconnect();
        delete window.__nuigetFocusProbe;
    },
};
return true;`;
export const REMOVE_RECORDER = 'if (window.__nuigetFocusProbe) window.__nuigetFocusProbe.remove(); return true;';

/** A marker in the recorder's log; `selector` on the `before press` marker names the node to be pressed. In the main webview's frame. */
export const mark = async (label: string, selector?: string): Promise<void> => {
    await script<void>('if (window.__nuigetFocusProbe) window.__nuigetFocusProbe.mark(arguments[0], arguments[1] === null ? undefined : arguments[1]);', label, selector ?? null);
};

/** The webview's active element with `hasFocus()` and the pressed node's facts, read from the main webview's content frame. */
export const READ_INNER = `const a = document.activeElement;
const owner = a && a !== document.body ? a.closest('[data-testid]') : null;
return { hasFocus: document.hasFocus(), kind: !a || a === document.body ? 'body' : (a.getAttribute('role') || a.tagName.toLowerCase()), testid: owner ? owner.getAttribute('data-testid') : null };`;
export type Inner = FocusInner;

/** The outer webview document (the frame that holds `iframe#active-frame`): its active element and `hasFocus()`. Frame switches only. */
export const readOuter = async (frame: OuterFrame): Promise<string> => {
    const driver = driverOf();
    await driver.switchTo().defaultContent();
    await driver.switchTo().frame(frame);
    const outer = await script<{ active: string; hasFocus: boolean }>(`const a = document.activeElement;
return { hasFocus: document.hasFocus(), active: !a || a === document.body ? 'body' : a.tagName.toLowerCase() + (a.id ? '#' + a.id : '') };`);
    await driver.switchTo().defaultContent();
    return `${outer.active}, hasFocus ${outer.hasFocus}`;
};

export type Top = FocusTop;
/** The top document: which element holds the focus, and whether it is the outer webview frame `frame` (`main`). */
export const readTopOf = async (frame: OuterFrame): Promise<Top> => script<Top>(`const a = document.activeElement;
const part = a && a.closest ? a.closest('.part') : null;
const name = !a || a === document.body ? 'body' : a.tagName.toLowerCase() + (typeof a.className === 'string' && a.className.trim() !== '' ? '.' + a.className.trim().split(/\\s+/).slice(0, 2).join('.') : '');
return { hasFocus: document.hasFocus(), main: a === arguments[0], element: name + (part ? ' in ' + (part.id || part.className.split(/\\s+/).slice(0, 2).join('.')) : '') };`, frame);
export type Hopped = { inner?: Inner; top?: Top; why?: string };
/**
 * UX-P6.fix-7 (both advisors' rulings on red run 47400023784): VS Code does not always return the focus into a webview's
 * document after its own modal or menu. When no focused moment came within 5 s, the probe gives the content frame the
 * focus from the outer document `frame` (its content window's focus call: no key, no pointer, no element) and reads the
 * document `enter` enters and the top document again. Such a reading proves the webview's half only. The suite's one content
 * window focus call, shared by `read` and, since UX-P7.fix-3 push A (architecture-advisor opening ruling of
 * 2026-12-06, DO 2), the side bar's menu-only control. Called in the webview the recorder runs in; ends there.
 */
export const frameHop = async (opener: string, frame: OuterFrame, enter: () => Promise<void>): Promise<Hopped> => {
    await mark('focus hop');
    const driver = driverOf();
    await driver.switchTo().defaultContent();
    await driver.switchTo().frame(frame);
    const why = await script<string>('const f = document.getElementById("active-frame"); if (!f) return "no iframe#active-frame"; if (!f.contentWindow) return "no contentWindow"; f.contentWindow.focus(); return "";');
    await driver.switchTo().defaultContent();
    let hopped: Hopped;
    if (why !== '') {
        hopped = { why };
    } else {
        const topAfter = await readTopOf(frame);
        await enter();
        const inner = await poll(async () => {
            const read = await script<Inner>(READ_INNER);
            return read.hasFocus ? read : undefined;
        }, `${opener}: the webview focused after the frame hop`, 5_000).catch(async () => script<Inner>(READ_INNER));
        hopped = { inner, top: topAfter };
    }
    await enter();
    return hopped;
};
/** The hop's field of a probe line, empty when no hop was made. */
export const hopFieldOf = (hopped: Hopped | undefined): string => hopped === undefined ? '' : hopped.inner === undefined ? `; after the frame hop not read (${hopped.why})` : `; after the frame hop ${describeInner(hopped.inner)}`;

/** The recorder's log as one line, then the recorder removed. In the main webview's frame. */
export const printEvents = async (prefix: string, opener: string): Promise<void> => {
    const recorded = await script<{ log: string[]; dropped: number } | null>('return window.__nuigetFocusProbe ? window.__nuigetFocusProbe.read() : null;');
    await script<boolean>(REMOVE_RECORDER);
    console.warn(recorded === null
        ? `${prefix} ${opener}: events not read (the recorder was gone)`
        : `${prefix} ${opener}: events ${recorded.log.length}${recorded.dropped > 0 ? ` (dropped ${recorded.dropped})` : ''}: ${recorded.log.join('; ')}`);
};

/**
 * The files guard of a case: `guarded` takes the baseline at the case's start (the files as found, unless `baseline` names the
 * contents they must equal) and compares the files on every path out of the body; a write outranks any other failure and throws
 * `written(changed)`. `changedFiles` compares again, for an afterEach.
 */
export const fileGuard = (files: string[], written: (changed: string[]) => string, baseline: () => string[] = () => files.map(file => fs.readFileSync(file, 'utf8'))) => {
    /** The central files as the probe found them, compared on every path out of the case and again in the afterEach. */
    let before: string[] = [];
    const changedFiles = (): string[] => (before.length === 0 ? [] : files.filter((file, index) => fs.readFileSync(file, 'utf8') !== before[index]));

    /** Runs a case with the files compared on every path out of it: a write to the static workspace outranks any other failure. */
    const guarded = async (body: () => Promise<void>): Promise<void> => {
        before = baseline();
        let failure: unknown;
        try {
            await body();
        } catch (error) {
            failure = error;
        }
        const changed = changedFiles();
        if (changed.length > 0) {
            throw new Error(written(changed));
        }
        if (failure !== undefined) {
            throw failure;
        }
    };

    return { guarded, changedFiles };
};
