// The hero recorder (UX-P7.14a; rulings `docs/plans/handoff/P7.14-rulings.md` §1 DO 1 to 22, §2 Q1 to Q7, §3, §4, §5, §7, §8).
//
// One continuous walk with real operations in the whole VS Code window, on the scratch copy of the tracked hero workspace that
// `node scripts/ui-harness.mjs --hero` makes outside the checkout. The suite is outside both UI globs and runs only through
// `npm run test:ui:hero` (the `hero` job of a dispatch with `hero=true`). It shoots one whole-window frame per driven step and a
// shoot-and-check loop while the product answers, and writes the frames and raw facts only (`frames.json`: each frame's `t`,
// segment and pointer position, each wait's `inputAt` and `outcomeAt`, each press's `at`, the four colour probes of frame 1);
// `scripts/render-hero.mjs --recording` assigns every delay and holds every bound. Every beat ends at a predicate read from the
// page, never a sleep, a retry or a second attempt: a beat that does not come prints `[hero] <segment>: not reachable (<reason>)`
// and fails. The one thing written into a page is the pointer, an element of the top document drawn at the position of the last
// real mouse event; nothing is written into a webview.
import { createHash } from 'crypto';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { By, Key, Origin, VSBrowser, WebElement } from 'vscode-extension-tester';
import { openMainPanel } from '../mainWebview';
import { driverOf, openSidebarView, poll } from '../sidebarWebview';

/** The package the walk installs: rank 1 for its own id, sorted before the fixture's first package, its own icon (§2 Q6). */
const HERO_PACKAGE = 'Bogus';

interface Segment { name: string; kind: 'move' | 'press' | 'type' | 'hold' | 'wait'; class?: string; text?: string }
interface Point { x: number; y: number }
interface Rect { x: number; y: number; width: number; height: number }
interface Frame { file: string; t: number; segment: string; x: number; y: number }

const STORYBOARD: { segments: Segment[] } = JSON.parse(fs.readFileSync(path.resolve('src/test/ui/v2/hero/storyboard.json'), 'utf8'));
const { moveFrames } = require(path.resolve('scripts/render-hero.mjs')) as { moveFrames: (distance: number) => number };

const LANE = process.env.NUIGET_UI_LANE;
const WORKSPACE = process.env.NUIGET_HERO_WORKSPACE ?? '';
const SCRATCH_ROOT = WORKSPACE === '' ? '' : path.dirname(WORKSPACE);
const POINTER_ID = 'nuiget-hero-pointer';
/** The path pieces that never show in rendered text (§6 R10), with the scratch root, the home directory and the runner's temp path. */
const REFUSED_PIECES = ['/tmp/', '/runner/', '/home/', 'fixtures/', 'dense-workspace', 'hero-workspace', 'nuiget-ui'];
/** The controls that write; the pointer never rests on one unless the next segment presses it (§2 Q3). */
const WRITING = '[data-testid="install-update-button"], [data-testid="uninstall-button"], [data-testid="confirm-dialog-confirm"], [data-testid="update-all-button"], [data-testid="restore-button"], [data-testid="multi-install-button"], .nuiget-row-actions';

/** A beat that did not come: printed as `[hero] <segment>: not reachable (<reason>)`. */
class NotReachable extends Error {}

/** Prints a failure in the form of §1 DO 13. */
function report(segmentName: string, error: unknown): void {
    const what = error instanceof Error ? error.message.split('\n')[0] : String(error);
    console.warn(`[hero] ${segmentName}: ${error instanceof NotReachable ? `not reachable (${what})` : what}`);
}

const now = (): number => performance.now();
const driver = () => driverOf();

// ---- frames and contexts -----------------------------------------------------------------------------------------------------

type Context = 'top' | 'main' | 'side';
let context: Context = 'top';
const frameRefs: Partial<Record<'main' | 'side', { outer: WebElement; inner: WebElement; at: Rect }>> = {};

/** Finds the two webviews once (the main panel and the side bar stay open for the whole walk) and where each draws. */
async function findWebviews(): Promise<void> {
    await driver().switchTo().defaultContent();
    context = 'top';
    for (const outer of await driver().findElements(By.css('iframe.webview'))) {
        const box = await driver().executeScript<Rect>('const r = arguments[0].getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height };', outer);
        await driver().switchTo().frame(outer);
        const inner = (await driver().findElements(By.css('iframe#active-frame')))[0];
        if (inner !== undefined) {
            const offset = await driver().executeScript<Point>('const r = arguments[0].getBoundingClientRect(); return { x: r.x, y: r.y };', inner);
            await driver().switchTo().frame(inner);
            const which = await driver().executeScript<string>('return document.querySelector(\'[data-testid="nuiget-app"]\') ? "main" : document.querySelector(\'[data-testid="nuiget-sidebar"]\') ? "side" : "";');
            if (which === 'main' || which === 'side') {
                frameRefs[which] = { outer, inner, at: { x: box.x + offset.x, y: box.y + offset.y, width: box.width - offset.x, height: box.height - offset.y } };
            }
        }
        await driver().switchTo().defaultContent();
    }
    if (frameRefs.main === undefined || frameRefs.side === undefined) {
        throw new NotReachable(`the two webviews (main ${frameRefs.main !== undefined}, side bar ${frameRefs.side !== undefined})`);
    }
}

async function enter(which: Context): Promise<void> {
    if (context === which) {
        return;
    }
    await driver().switchTo().defaultContent();
    context = 'top';
    if (which !== 'top') {
        const ref = frameRefs[which];
        if (ref === undefined) {
            throw new NotReachable(`no ${which} webview`);
        }
        await driver().switchTo().frame(ref.outer);
        await driver().switchTo().frame(ref.inner);
        context = which;
    }
}

/** The wait whose shots keep their pace while its outcome is read (refusal 9: a played gap of at most 250 ms). */
let pacing: string | undefined;
const PACE_MS = 110;

/** Before a frame switch (about 50 ms, up to twice that while a restore runs) a wait shoots earlier than before a reading. */
const PACE_BEFORE_SWITCH_MS = 60;

/** Inside a wait, a reading that has run since the last shot long enough shoots first, so a check across both webviews leaves no long gap. */
async function pace(afterMs = PACE_MS): Promise<void> {
    if (pacing !== undefined && lastShot !== undefined && now() - lastShot >= afterMs) {
        await shoot(pacing);
    }
}

async function run<T>(which: Context, body: string, ...args: unknown[]): Promise<T> {
    if (context !== which) {
        await pace(PACE_BEFORE_SWITCH_MS);
        await enter(which);
    }
    await pace();
    return driver().executeScript<T>(body, ...args);
}

// ---- page readings (facts only; nothing is written) --------------------------------------------------------------------------

/** Helpers every webview reading declares inside its own script. */
const PRELUDE = `
const q = (s, r = document) => r.querySelector(s);
const qa = (s, r = document) => [...r.querySelectorAll(s)];
const label = el => { if (!el) return null; const f = el.firstElementChild; return (f && f.getAttribute('aria-hidden') === 'true' ? f.textContent : el.textContent).trim(); };
const cut = row => { const n = row.querySelector('.nuiget-row-name'); if (!n) return true; const range = document.createRange(); range.selectNodeContents(n); return range.getBoundingClientRect().width > n.getBoundingClientRect().width + 0.01; };
const inside = (el, box) => { const r = el.getBoundingClientRect(); const b = box.getBoundingClientRect(); return r.bottom > b.top + 0.5 && r.top < b.bottom - 0.5; };
const whole = (el, box) => { const r = el.getBoundingClientRect(); const b = box.getBoundingClientRect(); return r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5; };
const settled = () => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity);
const rect = el => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
const rowOf = el => { const option = el.querySelector('.nuiget-row-option'); const icon = el.querySelector('.nuiget-row-icon'); const img = icon && icon.querySelector('img');
    return { testid: el.dataset.testid, index: Number(el.dataset.index), name: el.querySelector('.nuiget-row-name')?.textContent ?? '', version: el.querySelector('.nuiget-row-version')?.textContent ?? '',
        current: option?.getAttribute('aria-current') === 'true', busy: option?.getAttribute('aria-busy') === 'true',
        vulnerable: el.querySelector('[data-testid="row-vulnerability"]') !== null, deprecated: el.querySelector('[data-testid="row-deprecation"]') !== null,
        icon: icon === null ? 'none' : img !== null ? (img.complete && img.naturalWidth > 0 ? 'own' : 'loading') : 'default',
        badges: qa('.nuiget-row-badges .nuiget-badge', el).map(label), cut: cut(el), context: el.dataset.vscodeContext ?? null, rect: rect(el) }; };
`;

interface RowReading { testid: string; name: string; version: string; current: boolean; busy: boolean; vulnerable: boolean; deprecated: boolean; icon: string; badges: string[]; cut: boolean; context: string | null; rect: Rect; visible: boolean; whole: boolean }
interface MainReading {
    tab: string | null; browsing: boolean; listId: string | null; rows: RowReading[]; scrollTop: number | null; listRect: Rect | null; groupWhole: boolean | null; setSize: number | null;
    installedCount: string | null; updatesCount: string | null; vulnCount: string | null; installedPending: boolean;
    detailsEmpty: boolean; detailsName: string | null; detailsInstalled: string | null; chosen: string | null; versionsListed: boolean; vulnerabilitiesSection: boolean;
    button: string | null; buttonDisabled: boolean | null; uninstall: boolean; updateAll: string | null; updateAllDisabled: boolean | null;
    search: string | null; searchFocused: boolean; browseAnswered: boolean; dialog: string[] | null; emptyText: string | null; banners: string[]; downgrade: boolean; settled: boolean;
    projects: string[]; reduceMotion: boolean; scripts: string[];
}
const MAIN = `${PRELUDE}
const tabEl = q('[role="tab"][aria-selected="true"]');
const browse = q('[data-testid="browse-list"]');
const list = browse ?? q('[data-testid="installed-list"]') ?? q('[data-testid="updates-list"]');
const scroller = list;
const rows = list ? qa('[data-testid^="package-row-"]', list).map(el => ({ ...rowOf(el), visible: inside(el, list), whole: whole(el, list) })).sort((a, b) => a.index - b.index) : [];
const group = list ? q('.nuiget-row[data-row-kind="group"], [data-row-kind="group"]', list) : null;
const firstOption = list ? q('[data-testid^="package-row-"] .nuiget-row-option', list) : null;
const details = q('[data-testid="package-details-panel"]');
const select = q('[data-testid="version-selector"]');
const button = q('[data-testid="install-update-button"]');
const updateAll = q('[data-testid="update-all-button"]');
const search = q('[data-testid="search-input"]');
const dialog = q('[data-testid="confirm-dialog"]');
const message = list ? qa('[data-row-kind="message"]', list).map(el => el.textContent.trim()).join(' ') : '';
return {
    tab: tabEl ? tabEl.dataset.testid ?? null : null, browsing: browse !== null, listId: list ? list.dataset.testid : null, rows, scrollTop: scroller ? scroller.scrollTop : null,
    listRect: rect(list), groupWhole: group && list ? whole(group, list) : null, setSize: firstOption ? Number(firstOption.getAttribute('aria-setsize')) : null,
    installedCount: label(q('[data-testid="installed-tab"] .nuiget-tab-count .nuiget-badge')), updatesCount: label(q('[data-testid="updates-tab"] .nuiget-tab-count .nuiget-badge')),
    vulnCount: label(q('[data-testid="installed-tab"] .nuiget-tab-badge .nuiget-badge')), installedPending: q('[data-testid="installed-tab"]')?.hasAttribute('data-pending') ?? false,
    detailsEmpty: q('[data-testid="details-empty"]') !== null, detailsName: q('.nuiget-details-name')?.textContent ?? null,
    detailsInstalled: q('[data-testid="details-header"] .nuiget-details-value')?.textContent ?? null, chosen: select ? select.value : null,
    versionsListed: select !== null && !select.disabled && select.options.length > 1 && q('[data-testid="details-header"] [role="alert"]') === null,
    vulnerabilitiesSection: q('section[aria-label="Vulnerabilities"]', details ?? document) !== null,
    button: button ? button.textContent.trim() : null, buttonDisabled: button ? button.disabled || button.getAttribute('aria-disabled') === 'true' : null,
    uninstall: q('[data-testid="uninstall-button"]') !== null,
    updateAll: updateAll ? updateAll.textContent.trim() : null, updateAllDisabled: updateAll ? updateAll.disabled || updateAll.getAttribute('aria-disabled') === 'true' : null,
    search: search ? search.value : null, searchFocused: search !== null && document.activeElement === search,
    browseAnswered: browse !== null && q('[data-testid="browse-progress"]') === null && browse.getAttribute('aria-busy') !== 'true',
    dialog: dialog ? qa('.nuiget-dialog-list li', dialog).map(li => li.textContent.replace(/\\s+/g, ' ').trim()) : null,
    emptyText: message || (list ? null : (q('.nuiget-main-list')?.textContent ?? '').trim()),
    banners: qa('.nuiget-banner').map(el => el.textContent.trim()), downgrade: qa('button').some(b => b.textContent.trim() === 'Downgrade'), settled: settled(),
    projects: qa('[data-testid="project-selector"] option').map(o => o.value),
    reduceMotion: document.body.classList.contains('vscode-reduce-motion'), scripts: qa('script[src]').map(s => s.src),
};`;

interface SideReading {
    settled: boolean; ready: boolean; installedCount: string | null; updatesCount: string | null; installed: RowReading[]; updates: RowReading[];
    updatesEmpty: boolean; banners: string[]; reduceMotion: boolean; busy: boolean; rect: Rect | null;
}
const SIDE = `${PRELUDE}
const installedList = q('[data-testid="sidebar-installed-list"]');
const updatesList = q('[data-testid="sidebar-updates-list"]');
const rowsIn = box => box ? qa('[data-testid^="package-row-"]', box).map(el => ({ ...rowOf(el), visible: inside(el, box), whole: whole(el, box) })).sort((a, b) => a.index - b.index) : [];
const installed = rowsIn(installedList);
const updates = rowsIn(updatesList);
return {
    settled: settled(), ready: q('[data-testid="sidebar-settle"]') !== null && !q('[data-testid="sidebar-settle"]').hasAttribute('data-pending'),
    installedCount: label(q('[data-testid="section-box-installed"] .nuiget-badge--count')), updatesCount: label(q('[data-testid="section-box-updates"] .nuiget-badge--count')),
    installed, updates, updatesEmpty: qa('.nuiget-listbox-empty').some(el => el.textContent.trim() === 'No updates available.'), banners: qa('.nuiget-banner').map(el => el.textContent.trim()),
    reduceMotion: document.body.classList.contains('vscode-reduce-motion'), busy: [...installed, ...updates].some(row => row.busy) || q('.nuiget-progress, [role="progressbar"]') !== null,
    rect: rect(q('[data-testid="nuiget-sidebar"]')),
};`;

interface TopReading {
    inner: string; dpr: number; title: string; parts: string[]; tabs: string[]; status: string[]; badges: number; toasts: string[]; controls: number;
    hovers: number; reduceMotion: boolean; enableMotion: boolean; settled: boolean; chromium: string;
}
const TOP = `
const shown = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && el.checkVisibility(); };
const parts = [...document.querySelectorAll('.monaco-workbench .part')].filter(shown).map(el => ['titlebar', 'activitybar', 'sidebar', 'auxiliarybar', 'panel', 'editor', 'statusbar', 'banner'].find(name => el.classList.contains(name)) ?? el.className);
const toasts = [...document.querySelectorAll('.notifications-toasts .notification-toast')].filter(shown).map(el => (el.querySelector('.notification-list-item-message')?.textContent ?? '').trim());
return {
    inner: innerWidth + 'x' + innerHeight, dpr: devicePixelRatio,
    title: (document.querySelector('.titlebar .command-center') ?? document.querySelector('.titlebar .window-title'))?.textContent.trim() ?? '',
    parts, tabs: [...document.querySelectorAll('.editor .tabs-container .tab')].filter(shown).map(el => (el.querySelector('.label-name')?.textContent ?? el.textContent).trim()),
    status: [...document.querySelectorAll('.statusbar .statusbar-item')].filter(shown).map(el => el.id || el.getAttribute('aria-label') || el.textContent.trim()),
    badges: [...document.querySelectorAll('.activitybar .badge .badge-content')].filter(el => shown(el) && el.textContent.trim() !== '').length,
    toasts, controls: [...document.querySelectorAll('.titlebar .window-controls-container .window-icon')].filter(shown).length,
    hovers: [...document.querySelectorAll('.monaco-hover, .workbench-hover-container, .workbench-hover')].filter(shown).length,
    reduceMotion: document.querySelector('.monaco-reduce-motion') !== null, enableMotion: document.querySelector('.monaco-enable-motion') !== null,
    settled: document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity),
    chromium: (/Chrome\\/(\\S+)/.exec(navigator.userAgent) ?? [])[1] ?? '',
};`;

/** The rendered text of a document (text nodes of displayed elements and the shown values of controls) that holds a refused piece (§4 F21). */
const PATHS_IN_TEXT = `
const pieces = arguments[0];
const found = [];
const visible = el => { if (!el || !el.checkVisibility || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false; return true; };
const onScreen = r => r.width > 1 && r.height > 1 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent;
    if (!text || !pieces.some(piece => text.includes(piece))) continue;
    if (!visible(node.parentElement)) continue;
    const range = document.createRange(); range.selectNodeContents(node);
    if ([...range.getClientRects()].some(onScreen)) found.push(text.trim().slice(0, 120));
}
for (const control of document.querySelectorAll('input, textarea, select')) {
    const value = control.tagName === 'SELECT' ? (control.selectedOptions[0]?.textContent ?? '') : control.value;
    if (value && pieces.some(piece => value.includes(piece)) && visible(control) && onScreen(control.getBoundingClientRect())) found.push(value.slice(0, 120));
}
return found;`;

/** The element under a point of a webview and its ancestors: a writing control, and any `title` holding the scratch root (§4 F22). */
const UNDER = `
const [x, y, writing, root] = arguments;
let el = document.elementFromPoint(x, y);
const hit = el;
let titled = null;
for (; el; el = el.parentElement) { const title = el.getAttribute && el.getAttribute('title'); if (title && root && title.includes(root)) { titled = title; break; } }
return { writing: hit ? hit.closest(writing) !== null : false, titled, tag: hit ? hit.tagName + (hit.dataset?.testid ? '#' + hit.dataset.testid : '') : null };`;

// ---- the recorder --------------------------------------------------------------------------------------------------------------

let recordingDir = '';
const frames: Frame[] = [];
const waits: Array<{ segment: string; inputAt: number; outcomeAt: number }> = [];
const presses: Array<{ segment: string; at: number }> = [];
let probes: Array<{ name: string; x: number; y: number }> = [];
const writes: Array<Promise<void>> = [];
let pointer: Point = { x: 0, y: 0 };
let cursor = 0;
let outcomeReached = false;
let detailsEmpty = false;
let emptyMs = 0;
let lastShot: number | undefined;
let firstShot: number | undefined;
const beatLines: string[] = [];
const updates: Array<{ id: string; from: string; to: string }> = [];
let pathsFound: string[] = [];

/** The next segment of the storyboard, which must be the one the walk is at (a walk out of step fails before any frame of it). */
function segment(name: string, kind: Segment['kind']): Segment {
    const next = STORYBOARD.segments[cursor];
    if (next === undefined || next.name !== name || next.kind !== kind) {
        throw new Error(`[hero] the walk is at ${kind} ${name}, the storyboard at ${next ? `${next.kind} ${next.name}` : 'its end'}`);
    }
    cursor += 1;
    return next;
}

/** One whole-window frame, shot from whatever document the driver is in (a webview frame's screenshot is the window's). */
async function shoot(segmentName: string): Promise<number> {
    const t = now();
    const data = await driver().takeScreenshot();
    const file = `frames/f${String(frames.length).padStart(4, '0')}.png`;
    frames.push({ file, t, segment: segmentName, x: pointer.x, y: pointer.y });
    writes.push(fs.promises.writeFile(path.join(recordingDir, file), Buffer.from(data, 'base64')));
    if (lastShot !== undefined && detailsEmpty) {
        emptyMs += t - lastShot;
    }
    firstShot ??= t;
    lastShot = t;
    return t;
}

async function placePointer(at: Point): Promise<void> {
    await run('top', `document.getElementById("${POINTER_ID}").style.transform = "translate(" + (arguments[0] - 3) + "px, " + (arguments[1] - 2) + "px)";`, at.x, at.y);
}

function insideMain(at: Point): boolean {
    const box = frameRefs.main?.at;
    return box !== undefined && at.x >= box.x && at.y >= box.y && at.x < box.x + box.width && at.y < box.y + box.height;
}

/** A point of a main-panel element in window coordinates, at a fraction of its box. */
function inWindow(box: Rect, fx = 0.5, fy = 0.5): Point {
    const at = frameRefs.main!.at;
    return { x: Math.round(at.x + box.x + box.width * fx), y: Math.round(at.y + box.y + box.height * fy) };
}

const ease = (k: number): number => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

/** A `move`: eased integer positions, one real mouse event and one frame each; the count is the renderer's formula for the distance. */
async function move(name: string, target: Point): Promise<void> {
    segment(name, 'move');
    if (!insideMain(target)) {
        throw new NotReachable(`${name}: the target ${target.x},${target.y} lies outside the main panel's webview`);
    }
    const from = pointer;
    const count = moveFrames(Math.hypot(target.x - from.x, target.y - from.y));
    for (let k = 1; k <= count; k++) {
        const share = ease(k / count);
        const at = k === count ? target : { x: Math.round(from.x + (target.x - from.x) * share), y: Math.round(from.y + (target.y - from.y) * share) };
        await enter('top');
        await driver().actions().move({ x: at.x, y: at.y, origin: Origin.VIEWPORT }).perform();
        pointer = at;
        await placePointer(at);
        await shoot(name);
        if (outcomeReached) {
            await afterOutcome(name);
        }
    }
}

/** A `press`: one click at the pointer, down and up in one command; its frame is the first shot after the command returned (§8). */
async function press(name: string): Promise<number> {
    segment(name, 'press');
    await enter('top');
    await driver().actions().move({ x: pointer.x, y: pointer.y, origin: Origin.VIEWPORT }).press().release().perform();
    const at = now();
    presses.push({ segment: name, at });
    await shoot(name);
    return at;
}

/** A `type`: one key per frame, the box read back after each (§4 F10); returns the moment the last key's command returned. */
async function type(name: string): Promise<number> {
    const { text } = segment(name, 'type');
    if (text !== `${HERO_PACKAGE.toLowerCase()}\n`) {
        throw new Error(`[hero] ${name}: the storyboard types ${JSON.stringify(text)}, the hero package's id in lower case and Enter expected`);
    }
    let typed = '';
    let at = 0;
    for (const key of text) {
        await enter('main');
        await driver().actions().sendKeys(key === '\n' ? Key.ENTER : key).perform();
        at = now();
        if (key !== '\n') {
            typed += key;
        }
        const value = await run<string | null>('main', 'return document.querySelector(\'[data-testid="search-input"]\')?.value ?? null;');
        if (value !== typed) {
            throw new NotReachable(`${name}: the box reads ${JSON.stringify(value)} after ${JSON.stringify(key)}, ${JSON.stringify(typed)} expected`);
        }
        await shoot(name);
    }
    return at;
}

/**
 * A `wait`: shoot, then read the outcome; when it holds, `outcomeAt` is taken and one more frame is shot, the first at or after it.
 * The driver stays in the main panel's document (5 ms a reading); the side bar is read only once the main panel holds.
 */
async function wait(name: string, inputAt: number, outcome: () => Promise<string | true>, budgetMs: number): Promise<void> {
    segment(name, 'wait');
    const start = now();
    try {
        for (;;) {
            if (context !== 'main') {
                await pace(PACE_BEFORE_SWITCH_MS);
                await enter('main');
            }
            await shoot(name);
            pacing = name;
            const verdict = await outcome();
            if (verdict === true) {
                pacing = undefined;
                const outcomeAt = now();
                await shoot(name);
                waits.push({ segment: name, inputAt, outcomeAt });
                return;
            }
            if (now() - start > budgetMs) {
                throw new NotReachable(`${name}: ${verdict} after ${Math.round(now() - start)} ms`);
            }
        }
    } finally {
        pacing = undefined;
    }
}

let mainReading: MainReading | undefined;
async function main(): Promise<MainReading> {
    mainReading = await run<MainReading>('main', MAIN);
    detailsEmpty = mainReading.detailsEmpty;
    return mainReading;
}
const side = (): Promise<SideReading> => run<SideReading>('side', SIDE);
const top = (): Promise<TopReading> => run<TopReading>('top', TOP);

/** What every frame after the Update All outcome must hold (§2 Q2): no Downgrade, no Vulnerabilities heading, no severity mark. */
async function afterOutcome(where: string): Promise<void> {
    const m = await main();
    const s = await side();
    const marks = [...m.rows, ...s.installed, ...s.updates].filter(row => row.vulnerable || row.deprecated).map(row => row.name);
    if (m.downgrade || m.vulnerabilitiesSection || marks.length > 0) {
        throw new NotReachable(`${where}: after the Update All outcome, downgrade ${m.downgrade}, vulnerabilities section ${m.vulnerabilitiesSection}, marks ${marks.join(', ') || 'none'}`);
    }
}

/** The checks of every hold and the end of every wait that the top document and both webviews answer. */
async function frameChecks(where: string): Promise<void> {
    const t = await top();
    const foreign = t.toasts.filter(text => !text.startsWith('nUIget: '));
    if (foreign.length > 0) {
        throw new NotReachable(`${where}: a notification that is not nUIget's: ${JSON.stringify(foreign)}`);
    }
    const m = mainReading ?? await main();
    const s = await side();
    const banners = [...m.banners, ...s.banners];
    if (banners.length > 0) {
        throw new NotReachable(`${where}: a banner: ${JSON.stringify(banners)}`);
    }
    const pieces = [...REFUSED_PIECES, SCRATCH_ROOT, ...[process.env.HOME, process.env.RUNNER_TEMP].filter((piece): piece is string => piece !== undefined && piece.length > 1)];
    for (const which of ['top', 'main', 'side'] as const) {
        const found = await run<string[]>(which, PATHS_IN_TEXT, pieces);
        if (found.length > 0) {
            pathsFound = [...pathsFound, ...found.map(text => `${which}: ${text}`)];
            throw new NotReachable(`${where}: a path in the ${which} document's text: ${JSON.stringify(found)}`);
        }
    }
}

/** A `hold`: one frame, shot once the beat's predicate holds, nothing finite moves and the pointer rests where it may (§3 P2, §4 F22). */
async function hold(name: string, predicate: () => Promise<string | true>): Promise<void> {
    segment(name, 'hold');
    const nextKind = STORYBOARD.segments[cursor]?.kind;
    let reason = 'not read';
    await poll(async () => {
        const verdict = await predicate();
        if (verdict !== true) {
            reason = verdict;
            return undefined;
        }
        const [t, m, s] = [await top(), await main(), await side()];
        if (!(t.settled && m.settled && s.settled)) {
            reason = `a finite transition runs (top ${t.settled}, main ${m.settled}, side bar ${s.settled})`;
            return undefined;
        }
        return true;
    }, `${name}: settled`, 10_000).catch(() => {
        throw new NotReachable(`${name}: ${reason}`);
    });
    const t = await top();
    if (t.hovers > 0) {
        throw new NotReachable(`${name}: a workbench hover is shown`);
    }
    if (!insideMain(pointer)) {
        throw new NotReachable(`${name}: the pointer rests at ${pointer.x},${pointer.y}, outside the main panel's webview`);
    }
    const at = frameRefs.main!.at;
    const under = await run<{ writing: boolean; titled: string | null; tag: string | null }>('main', UNDER, pointer.x - at.x, pointer.y - at.y, WRITING, SCRATCH_ROOT);
    if (under.writing && nextKind !== 'press') {
        throw new NotReachable(`${name}: the pointer rests on a control that writes (${under.tag}) and the next segment is a ${nextKind ?? 'nothing'}`);
    }
    if (under.titled !== null) {
        throw new NotReachable(`${name}: the element under the pointer has the title ${JSON.stringify(under.titled)}`);
    }
    await frameChecks(name);
    if (outcomeReached) {
        await afterOutcome(name);
    }
    await beatLine(name);
    await shoot(name);
}

/** `[hero] <nn>-<name>: current <id>, names cut <n> of <m>, default icons <n> of <m>, details <shown|empty>` (§2 DO 11). */
async function beatLine(name: string): Promise<void> {
    const m = await main();
    const s = await side();
    const visible = [...m.rows.filter(row => row.visible), ...s.installed.filter(row => row.visible), ...s.updates.filter(row => row.visible)];
    const withIcons = m.rows.filter(row => row.visible && row.icon !== 'none');
    const current = m.rows.find(row => row.current)?.name ?? 'none';
    const line = `[hero] ${String(cursor).padStart(2, '0')}-${name}: current ${current}, names cut ${visible.filter(row => row.cut).length} of ${visible.length}, default icons ${withIcons.filter(row => row.icon !== 'own').length} of ${withIcons.length}, details ${m.detailsEmpty ? 'empty' : 'shown'}`;
    beatLines.push(line);
    console.warn(line);
}

// ---- predicates -----------------------------------------------------------------------------------------------------------------

const testIdOf = (id: string): string => `package-row-${id.toLowerCase()}`;
const rowIn = (rows: RowReading[], id: string): RowReading | undefined => rows.find(row => row.testid === testIdOf(id));
const count = (value: string | null): number => (value === null ? 0 : Number(value));

/** One hero-package predicate (§2 Q6), printed and hard. */
function predicateLine(number: number, what: string, holds: boolean, detail: string): void {
    const line = `[hero] ${HERO_PACKAGE} ${number}: ${what}: ${holds ? 'yes' : 'no'} (${detail})`;
    console.warn(line);
    if (!holds) {
        throw new NotReachable(`the hero package's predicate ${number}, ${what}: ${detail}`);
    }
}

// ---- the suite ------------------------------------------------------------------------------------------------------------------

describe('hero recording (UX-P7.14a)', function () {
    let start: { installed: number; updates: number; vulnerable: string } | undefined;

    before(async function () {
        this.timeout(300_000);
        try {
            if (LANE !== 'hero') {
                throw new Error(`[hero] NUIGET_UI_LANE is ${JSON.stringify(LANE)}: the hero suite runs only through npm run test:ui:hero`);
            }
            // The guard, ahead of any click (§1 DO 9): the scratch copy the harness made, outside the checkout.
            const marker = path.join(SCRATCH_ROOT, '.scratch');
            if (WORKSPACE === '' || !fs.existsSync(marker) || path.resolve(WORKSPACE).startsWith(path.resolve('.') + path.sep)) {
                throw new NotReachable(`workspace: scratch no (NUIGET_HERO_WORKSPACE ${JSON.stringify(WORKSPACE)}, marker ${fs.existsSync(marker)})`);
            }
            recordingDir = path.join(path.dirname(VSBrowser.instance.getScreenshotsDir()), 'hero-recording');
            fs.rmSync(recordingDir, { recursive: true, force: true });
            fs.mkdirSync(path.join(recordingDir, 'frames'), { recursive: true });

            // F18: launch (ExTester), the window's size, the pre-roll, the start line, the pointer, the first shot.
            await VSBrowser.instance.setSize(1280, 800);
            // The window line (§1 DO 5), read from the top document and a whole-window screenshot's IHDR before any frame.
            const sized = await top();
            const probeShot = Buffer.from(await driver().takeScreenshot(), 'base64');
            const shotSize = `${probeShot.readUInt32BE(16)}x${probeShot.readUInt32BE(20)}`;
            const windowLine = `[hero] window: inner ${sized.inner}, dpr ${sized.dpr}, shot ${shotSize}`;
            console.warn(windowLine);
            if (sized.inner !== '1280x800' || sized.dpr !== 1 || shotSize !== '1280x800') {
                throw new NotReachable(windowLine.replace('[hero] ', ''));
            }
            await openMainPanel();
            await driver().actions().clear();
            await openSidebarView();
            await findWebviews();

            // The pre-roll (not recorded): both surfaces settled, every mark and icon in, the first Installed row current by a real click.
            let reason = 'not read';
            await poll(async () => {
                const m = await main();
                const s = await side();
                const installed = count(m.installedCount);
                const vulnerable = m.rows.filter(row => row.vulnerable);
                const checks: Array<[boolean, string]> = [
                    [m.tab === 'installed-tab' && m.listId === 'installed-list', `the Installed tab (tab ${m.tab}, list ${m.listId})`],
                    [!m.installedPending && installed > 0 && m.updatesCount !== null, `the main panel's counts (Installed ${m.installedCount}, pending ${m.installedPending}, Updates ${m.updatesCount})`],
                    [s.ready && s.updatesCount !== null && s.installedCount !== null, `the side bar settled (ready ${s.ready}, Installed ${s.installedCount}, Updates ${s.updatesCount})`],
                    [vulnerable.length > 0 && m.vulnCount !== null, `the severity marks (rows ${vulnerable.length}, tab ${m.vulnCount})`],
                    [m.rows.filter(row => row.visible).every(row => row.icon === 'own'), `every visible row with its own icon (${m.rows.filter(row => row.visible && row.icon !== 'own').map(row => row.name).join(', ')})`],
                    [s.installed.some(row => row.vulnerable) && s.updates.some(row => row.vulnerable), 'the side bar\'s severity marks'],
                ];
                const failed = checks.find(([ok]) => !ok);
                reason = failed?.[1] ?? '';
                return failed === undefined ? true : undefined;
            }, 'the pre-roll\'s settled panel and side bar', 180_000).catch(() => {
                throw new NotReachable(`pre-roll: ${reason}`);
            });
            const m0 = await main();
            const first = m0.rows[0];
            await enter('main');
            await (await driver().findElement(By.css(`[data-testid="installed-list"] [data-testid="${first.testid}"] .nuiget-row-name`))).click();
            await poll(async () => {
                const m = await main();
                return m.detailsName === first.name && m.versionsListed && m.rows.find(row => row.testid === first.testid)?.current ? true : undefined;
            }, `the pre-roll's ${first.name} details`, 60_000).catch(() => {
                throw new NotReachable(`pre-roll: ${first.name}'s details`);
            });
            // The rest: inside the details pane, on nothing that writes.
            const restBox = await run<Rect>('main', 'const r = document.querySelector(\'[data-testid="package-details-panel"]\').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height };');
            pointer = inWindow(restBox, 0.62, 0.8);
            await enter('top');
            await driver().actions().move({ x: pointer.x, y: pointer.y, origin: Origin.VIEWPORT }).perform();

            // The start line (§2 DO 2), every field read in the top document and hard but `controls`.
            const t = await top();
            const zoom = Math.round(Math.log(t.dpr) / Math.log(1.2));
            const startLine = `[hero] window ${t.inner} dpr ${t.dpr} zoom ${zoom}, title "${t.title}", parts ${t.parts.join(' ')}, tabs ${t.tabs.length} ${t.tabs.map(tab => `"${tab}"`).join(' ')}, status ${t.status.join(' ')}, badges ${t.badges}, toasts ${t.toasts.length}, controls ${t.controls}`;
            console.warn(startLine);
            const expectedParts = ['titlebar', 'activitybar', 'sidebar', 'editor', 'statusbar'];
            const startFailures = [
                t.inner !== '1280x800' && `window ${t.inner}`, t.dpr !== 1 && `dpr ${t.dpr}`, zoom !== 0 && `zoom ${zoom}`, t.title !== 'Storefront' && `title "${t.title}"`,
                [...t.parts].sort().join(' ') !== [...expectedParts].sort().join(' ') && `parts ${t.parts.join(' ')}`,
                (t.tabs.length !== 1 || t.tabs[0] !== 'nUIget') && `tabs ${t.tabs.join(', ')}`,
                [...t.status].sort().join(' ') !== ['status.host', 'status.notifications', 'status.problems'].join(' ') && `status ${t.status.join(' ')}`,
                t.badges !== 0 && `badges ${t.badges}`, t.toasts.length !== 0 && `toasts ${JSON.stringify(t.toasts)}`,
            ].filter((failure): failure is string => typeof failure === 'string');
            if (startFailures.length > 0) {
                throw new NotReachable(`the start line: ${startFailures.join('; ')}`);
            }

            // The identity (§2 DO 3): the installed extension is the VSIX built from this checkout.
            const manifest = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')) as { version: string };
            const commit = process.env.GITHUB_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
            const extensions = path.join(path.dirname(path.dirname(VSBrowser.instance.getScreenshotsDir())), 'extensions');
            const folders = fs.existsSync(extensions) ? fs.readdirSync(extensions).filter(name => /^gasrulle\.nuiget-/i.test(name)) : [];
            const digest = (dir: string): string => createHash('sha256').update(fs.readdirSync(dir).filter(name => /\.(js|css)$/.test(name)).sort()
                .map(name => `${name} ${createHash('sha256').update(fs.readFileSync(path.join(dir, name))).digest('hex')}\n`).join('')).digest('hex');
            const installedDist = folders.length === 1 ? path.join(extensions, folders[0], 'dist') : '';
            const identityOk = folders.length === 1 && folders[0].toLowerCase() === `gasrulle.nuiget-${manifest.version}` && fs.existsSync(installedDist)
                && digest(installedDist) === digest(path.resolve('dist')) && m0.scripts.some(src => decodeURIComponent(src).includes(folders[0]));
            console.warn(`[hero] extension gasrulle.nuiget ${manifest.version}, commit ${commit}`);
            if (!identityOk) {
                throw new NotReachable(`the identity: installed ${folders.join(', ') || 'none'}, its bundle ${installedDist ? 'differs from the tree\'s dist/ or is not the one the panel loaded' : 'missing'}`);
            }

            // The workspace (§1 DO 9): every project the page names lies under the scratch copy.
            const s0 = await side();
            const named = new Set<string>(m0.projects.filter(value => value.startsWith('/')));
            for (const row of [...m0.rows, ...s0.installed, ...s0.updates]) {
                const projectPath = row.context === null ? undefined : (JSON.parse(row.context) as { projectPath?: string }).projectPath;
                if (projectPath !== undefined) {
                    named.add(projectPath);
                }
            }
            const under = [...named].filter(projectPath => projectPath.startsWith(WORKSPACE + path.sep));
            console.warn(`[hero] workspace: scratch yes, projects under it ${under.length} of ${named.size}`);
            if (named.size === 0 || under.length !== named.size) {
                throw new NotReachable(`the workspace: ${[...named].filter(projectPath => !under.includes(projectPath)).length} projects outside the scratch copy`);
            }

            // Motion (§2 Q5): reduced motion off in the top document and both webviews.
            const motion = `top ${t.reduceMotion ? 'on' : 'off'}, main ${m0.reduceMotion ? 'on' : 'off'}, side bar ${s0.reduceMotion ? 'on' : 'off'}`;
            console.warn(`[hero] motion: reduce off (${motion})`.replace('reduce off', t.reduceMotion || m0.reduceMotion || s0.reduceMotion ? 'reduce on' : 'reduce off'));
            if (t.reduceMotion || m0.reduceMotion || s0.reduceMotion || !t.enableMotion) {
                throw new NotReachable(`motion: ${motion}, enable ${t.enableMotion}`);
            }

            // Frame 1's predicates (§2 Q2), hard; counts are read from the page and compared, never written as literals.
            const m1 = await main();
            const s1 = await side();
            const installed = count(m1.installedCount);
            const vulnerableMain = m1.rows.filter(row => row.vulnerable);
            const visible = m1.rows.filter(row => row.visible);
            const frame1 = [
                [m1.rows.some(row => row.current) && !m1.detailsEmpty && m1.versionsListed, `a current row with its details (${m1.detailsName})`],
                [count(s1.installedCount) === installed && s1.installed.length === installed, `Installed ${installed} on both surfaces (side bar ${s1.installedCount}, ${s1.installed.length} rows)`],
                [count(m1.updatesCount) === installed && count(s1.updatesCount) === installed && s1.updates.length === installed, `Updates equal to Installed on both (main ${m1.updatesCount}, side bar ${s1.updatesCount}, ${s1.updates.length} rows)`],
                [vulnerableMain.length === 1 && s1.installed.filter(row => row.vulnerable).length === 1 && s1.updates.filter(row => row.vulnerable).length === 1
                    && s1.installed.find(row => row.vulnerable)?.testid === vulnerableMain[0].testid && s1.updates.find(row => row.vulnerable)?.testid === vulnerableMain[0].testid,
                `one severity mark per list, on one package (main ${vulnerableMain.map(row => row.name).join(', ')}, of ${m1.rows.length} rendered)`],
                [m1.vulnCount === '1', `the Installed tab's vulnerability count 1 (${m1.vulnCount})`],
                [visible.every(row => row.icon === 'own'), 'every visible Installed row with its own icon'],
                [[...visible, ...s1.installed, ...s1.updates].every(row => !row.cut), 'no package id cut on either surface'],
                [!fs.readdirSync(WORKSPACE, { recursive: true }).some(file => String(file).endsWith('.csproj') && fs.readFileSync(path.join(WORKSPACE, String(file)), 'utf8').includes(`Include="${HERO_PACKAGE}"`)), `${HERO_PACKAGE} referenced by no project`],
            ] as Array<[boolean, string]>;
            for (const [ok, what] of frame1) {
                console.warn(`[hero] frame 1: ${what}: ${ok ? 'yes' : 'no'}`);
            }
            const failed = frame1.find(([ok]) => !ok);
            if (failed !== undefined) {
                throw new NotReachable(`frame 1: ${failed[1]}`);
            }
            start = { installed, updates: count(m1.updatesCount), vulnerable: vulnerableMain[0].name };
            predicateLine(1, 'referenced by no project', true, `${m1.projects.filter(value => value.startsWith('/')).length} projects in the selector, none references it`);

            // The pointer, the one injection (§1 DO 20, §2 Q3), last in `before`: nothing after it can fail before the `it`,
            // whose `afterEach` removes it.
            await run('top', `
    const ns = 'http://www.w3.org/2000/svg';
    const box = document.createElement('div');
    box.id = '${POINTER_ID}';
    box.setAttribute('aria-hidden', 'true');
    Object.assign(box.style, { position: 'fixed', left: '0px', top: '0px', width: '24px', height: '24px', zIndex: '2147483647', pointerEvents: 'none', transition: 'none', animation: 'none' });
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '24'); svg.setAttribute('height', '24'); svg.setAttribute('viewBox', '0 0 24 24');
    const arrow = document.createElementNS(ns, 'path');
    arrow.setAttribute('d', 'M3 2 L3 19 L7.6 14.9 L10.6 21.6 L13.3 20.4 L10.4 13.8 L16.6 13.8 Z');
    arrow.setAttribute('fill', '#ffffff'); arrow.setAttribute('stroke', '#000000'); arrow.setAttribute('stroke-width', '1.3'); arrow.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(arrow); box.appendChild(svg); document.body.appendChild(box);`);
            await placePointer(pointer);
        } catch (error) {
            report('pre-roll', error);
            throw error;
        }
    });

    afterEach(async function () {
        this.timeout(30_000);
        await Promise.all(writes);
        fs.writeFileSync(path.join(recordingDir, 'frames.json'), `${JSON.stringify(recordingFacts(), null, 1)}\n`);
        await driver().switchTo().defaultContent();
        context = 'top';
        const removed = await driver().executeScript<boolean>(`document.getElementById("${POINTER_ID}")?.remove(); return document.getElementById("${POINTER_ID}") === null;`);
        console.warn(`[hero] pointer: removed ${removed ? 'yes' : 'no'}`);
        if (!removed) {
            throw new Error('[hero] pointer: removed no');
        }
    });

    it('records the walk', async function () {
        this.timeout(420_000);
        const began = now();
        try {
            await walk(start!);
        } catch (error) {
            report(STORYBOARD.segments[Math.max(0, cursor - 1)]?.name ?? 'frame-1', error);
            throw error;
        }
        const ms = Math.round(now() - began);
        console.warn(`[hero] recording: ${ms} ms of 420000, ${frames.length} frames${ms > 240_000 ? ' (above 240000: a stop-and-ask)' : ''}`);
    });
});

/** The raw facts the renderer reads (§4 F7, §8): no delay anywhere. */
function recordingFacts(): object {
    const commit = process.env.GITHUB_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    return {
        run: process.env.GITHUB_RUN_ID ?? 'local', commit, dpr: 1, theme: 'dark-modern', vscode: VSBrowser.instance.version, chromium: chromiumVersion,
        platform: process.platform, width: 1280, height: 800, frames, waits, presses, probes,
    };
}
let chromiumVersion = '';

/** The four colour probes of frame 1 (§3 P4): the first candidate of each surface whose 3x3 neighbourhood is one colour. */
async function pickProbes(): Promise<void> {
    const { decodePng } = require(path.resolve('scripts/crop-png.mjs')) as { decodePng: (file: string) => { width: number; height: number; pixels: Uint8Array } };
    const png = decodePng(path.join(recordingDir, frames[0].file));
    const uniform = (x: number, y: number): boolean => {
        const pixels = Buffer.from(png.pixels.buffer, png.pixels.byteOffset, png.pixels.byteLength);
        const at = (dx: number, dy: number): number => ((y + dy) * png.width + (x + dx)) * 4;
        const base = pixels.readUInt32BE(at(0, 0));
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                if (pixels.readUInt32BE(at(dx, dy)) !== base) {
                    return false;
                }
            }
        }
        return true;
    };
    const main = frameRefs.main!.at;
    const sideAt = frameRefs.side!.at;
    const boxes = await run<{ list: Rect; details: Rect }>('main', `
const r = s => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; };
return { list: r('.nuiget-main-list'), details: r('[data-testid="package-details-panel"]') };`);
    const candidates: Record<string, Point[]> = {
        'sidebar-bg': [[4, 4], [sideAt.width - 6, 4], [4, sideAt.height - 6], [sideAt.width - 6, sideAt.height - 6]].map(([x, y]) => ({ x: Math.round(sideAt.x + x), y: Math.round(sideAt.y + y) })),
        'list-bg': [[0.98, 0.99], [0.02, 0.99], [0.5, 0.995], [0.98, 0.5]].map(([fx, fy]) => inWindow(boxes.list, fx, fy)),
        'details-bg': [[0.95, 0.97], [0.05, 0.97], [0.95, 0.6], [0.5, 0.97]].map(([fx, fy]) => inWindow(boxes.details, fx, fy)),
        'titlebar-bg': [{ x: 1000, y: 5 }, { x: 1080, y: 20 }, { x: 960, y: 30 }, { x: 340, y: 5 }],
    };
    probes = Object.entries(candidates).map(([name, points]) => {
        const point = points.find(p => p.x >= 1 && p.y >= 1 && p.x < png.width - 1 && p.y < png.height - 1 && uniform(p.x, p.y)
            && (name === 'titlebar-bg' || name === 'sidebar-bg' || (p.x >= main.x && p.y >= main.y)));
        if (point === undefined) {
            throw new NotReachable(`frame 1: no point of ${name} whose 3x3 neighbourhood is one colour`);
        }
        return { name, x: point.x, y: point.y };
    });
    console.warn(`[hero] probes: ${probes.map(probe => `${probe.name} ${probe.x},${probe.y}`).join(', ')}`);
}

/** The walk of §2 Q2 as amended (§3, §5 R5, §8): one function, every beat reached by a predicate. */
async function walk(start: { installed: number; updates: number; vulnerable: string }): Promise<void> {
    const t0 = await top();
    chromiumVersion = t0.chromium;
    const hero = HERO_PACKAGE;
    const ready = (checks: Array<[boolean, string]>): string | true => checks.find(([ok]) => !ok)?.[1] ?? true;
    const nameBox = async (listId: string, id: string): Promise<Rect> => {
        const box = await run<Rect | null>('main', `const n = document.querySelector('[data-testid="${listId}"] [data-testid="${testIdOf(id)}"] .nuiget-row-name'); if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height };`);
        if (box === null) {
            throw new NotReachable(`${id}'s row in ${listId}: not rendered`);
        }
        return box;
    };
    const boxOf = async (selector: string): Promise<Rect> => {
        const box = await run<Rect | null>('main', `const e = document.querySelector(arguments[0]); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height };`, selector);
        if (box === null) {
            throw new NotReachable(`${selector}: not rendered`);
        }
        return box;
    };
    const detailsRest = async (): Promise<Point> => inWindow(await boxOf('[data-testid="package-details-panel"]'), 0.62, 0.8);

    // Frame 1: a current row with its details.
    await hold('frame-1', async () => true);
    await Promise.all(writes);
    await pickProbes();

    // Beat 1: the vulnerable package's details.
    await move('to-vulnerable', inWindow(await nameBox('installed-list', start.vulnerable), 0.5, 0.5));
    let at = await press('press-vulnerable');
    await wait('vulnerable-details', at, async () => {
        const m = await main();
        return ready([[m.detailsName === start.vulnerable, `the details of ${start.vulnerable} (${m.detailsName})`], [m.versionsListed, 'the versions listed'],
            [m.vulnerabilitiesSection, 'the Vulnerabilities section'], [m.settled, 'a transition runs']]);
    }, 30_000);
    await hold('read-vulnerable', async () => ((await main()).vulnerabilitiesSection ? true : 'the Vulnerabilities section'));

    // Beat 2: the hero package searched for, its Browse row, its install.
    await move('to-search', inWindow(await boxOf('[data-testid="search-input"]'), 0.35, 0.5));
    at = await press('press-search');
    await wait('search-focus', at, async () => {
        const m = await main();
        return ready([[m.searchFocused, 'the search box focused'], [m.settled, 'a transition runs']]);
    }, 10_000);
    at = await type('type-id');
    await wait('browse-results', at, async () => {
        const m = await main();
        const row = rowIn(m.rows, hero);
        return ready([[m.browsing && m.browseAnswered, 'the Browse list answered'], [m.rows[0]?.testid === testIdOf(hero), `${hero} at rank 1 (${m.rows[0]?.name})`],
            [row !== undefined && !row.cut && row.icon === 'own', `${hero}'s name whole and its own icon`], [m.settled, 'a transition runs']]);
    }, 60_000);
    {
        const m = await main();
        const row = rowIn(m.rows, hero)!;
        predicateLine(2, 'rank 1 for its own id typed in lower case', m.rows[0]?.testid === testIdOf(hero), `first of ${m.rows.length} rows`);
        predicateLine(4, 'its own icon', row.icon === 'own', `Browse row ${row.icon}`);
        predicateLine(6, 'its newest stable version with no advisory and no deprecation', !row.vulnerable && !row.deprecated && !/-/.test(row.version), `Browse ${row.version}, vulnerable ${row.vulnerable}, deprecated ${row.deprecated}`);
    }
    await hold('read-results', async () => true);
    await move('to-hero-row', inWindow(await nameBox('browse-list', hero), 0.5, 0.5));
    at = await press('press-hero-row');
    let heroVersion = '';
    await wait('hero-details', at, async () => {
        const m = await main();
        heroVersion = m.chosen ?? '';
        return ready([[m.detailsName === hero, `the details of ${hero} (${m.detailsName})`], [m.versionsListed, 'the versions listed'], [m.button === 'Install' && m.buttonDisabled === false, `Install (${m.button})`],
            [!m.vulnerabilitiesSection, 'no Vulnerabilities section'], [m.settled, 'a transition runs']]);
    }, 30_000);
    await hold('read-hero-details', async () => true);
    const installBox = await boxOf('[data-testid="install-update-button"]');
    await move('to-install', inWindow(installBox, 0.5, 0.5));
    const installAt = await press('press-install');
    await wait('install-started', installAt, async () => {
        const m = await main();
        return ready([[m.button === 'Installing', `the button Installing (${m.button})`]]);
    }, 15_000);
    const restAfterInstall = { x: inWindow(installBox, 0.5, 0.5).x - 120, y: inWindow(installBox, 0.5, 0.5).y + 230 };
    await move('move-off-install', restAfterInstall);
    await wait('install', installAt, async () => {
        const m = await main();
        const row = rowIn(m.rows, hero);
        const checks: Array<[boolean, string]> = [[row !== undefined && row.badges.includes('Installed') && !row.busy, `the Installed badge on ${hero}'s Browse row`],
            [m.uninstall, 'Uninstall in the details'], [m.settled, 'a transition runs']];
        const verdict = ready(checks);
        if (verdict !== true) {
            return verdict;
        }
        const s = await side();
        await enter('main');
        return ready([[rowIn(s.installed, hero) !== undefined && count(s.installedCount) === start.installed + 1, `${hero} in the side bar (Installed ${s.installedCount})`], [!s.busy && s.settled, 'the side bar busy']]);
    }, 120_000);
    await hold('read-installed', async () => true);

    // Beat 3: the search cleared, the package's Installed row, the Updates tab, Update All.
    await move('to-clear', inWindow(await boxOf('.nuiget-search-box [aria-label="Clear Search"]'), 0.5, 0.5));
    at = await press('press-clear');
    await wait('installed-list', at, async () => {
        const m = await main();
        return ready([[!m.browsing && m.tab === 'installed-tab' && m.listId === 'installed-list', `the Installed tab (${m.tab})`], [m.search === '', 'the box empty'],
            [rowIn(m.rows, hero) !== undefined, `${hero}'s Installed row`], [m.settled, 'a transition runs']]);
    }, 15_000);
    await move('to-hero-installed', inWindow(await nameBox('installed-list', hero), 0.5, 0.5));
    at = await press('press-hero-installed');
    await wait('hero-installed-details', at, async () => {
        const m = await main();
        const row = rowIn(m.rows, hero);
        return ready([[row?.current === true, `${hero}'s row current`], [m.detailsName === hero && m.versionsListed, `${hero}'s details`],
            [m.detailsInstalled === m.chosen, `Installed equals the chosen version (${m.detailsInstalled}, ${m.chosen})`], [m.settled, 'a transition runs']]);
    }, 30_000);
    {
        const m = await main();
        const s = await side();
        const row = rowIn(m.rows, hero)!;
        const sideRow = rowIn(s.installed, hero);
        predicateLine(3, 'name whole in its Browse, Installed and side bar rows', !row.cut && sideRow !== undefined && !sideRow.cut, `Installed ${row.cut ? 'cut' : 'whole'}, side bar ${sideRow === undefined ? 'missing' : sideRow.cut ? 'cut' : 'whole'}`);
        predicateLine(5, 'its Installed row whole at scroll position 0', m.scrollTop === 0 && row.whole && m.groupWhole === true, `scrollTop ${m.scrollTop}, row ${row.whole ? 'whole' : 'cut'}, group header ${m.groupWhole ? 'whole' : 'cut'}`);
        predicateLine(7, 'no vulnerability count beyond the one already shown', m.vulnCount === '1', `the Installed tab's count ${m.vulnCount}`);
        predicateLine(6, 'installed at the newest version', m.detailsInstalled === heroVersion, `${m.detailsInstalled}, Browse ${heroVersion}`);
    }
    await hold('read-hero-installed', async () => true);
    await move('to-updates-tab', inWindow(await boxOf('[data-testid="updates-tab"]'), 0.5, 0.5));
    at = await press('press-updates-tab');
    let shownUpdates = 0;
    await wait('updates-list', at, async () => {
        const m = await main();
        shownUpdates = count(m.updatesCount);
        return ready([[m.tab === 'updates-tab' && m.listId === 'updates-list', `the Updates tab (${m.tab})`], [shownUpdates > 0 && m.setSize === shownUpdates, `the rows equal the count (${m.setSize}, ${m.updatesCount})`],
            [m.updateAll === `Update All (${shownUpdates})` && m.updateAllDisabled === false, `Update All (${m.updateAll})`], [m.settled, 'a transition runs']]);
    }, 30_000);
    await move('to-update-all', inWindow(await boxOf('[data-testid="update-all-button"]'), 0.5, 0.5));
    at = await press('press-update-all');
    await wait('update-all-dialog', at, async () => {
        const m = await main();
        return ready([[m.dialog !== null && m.dialog.length === shownUpdates, `the dialog with ${shownUpdates} lines (${m.dialog?.length})`], [m.settled, 'a transition runs']]);
    }, 15_000);
    for (const line of (await main()).dialog ?? []) {
        const match = /^(\S+) (\S+) → (\S+)$/.exec(line);
        if (match === null) {
            throw new NotReachable(`update-all-dialog: a line ${JSON.stringify(line)}`);
        }
        updates.push({ id: match[1], from: match[2], to: match[3] });
        console.warn(`[hero] update: ${match[1]} ${match[2]} -> ${match[3]}`);
    }
    const confirmBox = await boxOf('[data-testid="confirm-dialog-confirm"]');
    await move('to-confirm', inWindow(confirmBox, 0.5, 0.5));
    await hold('read-dialog', async () => ((await main()).dialog !== null ? true : 'the dialog'));
    const updateAt = await press('press-confirm');
    await wait('update-started', updateAt, async () => {
        const m = await main();
        return ready([[m.dialog === null, 'the dialog closed'], [m.rows.some(row => row.busy), 'a busy row']]);
    }, 15_000);
    await move('move-off-update', await detailsRest());
    await wait('update-all', updateAt, async () => {
        const m = await main();
        const verdict = ready([[m.emptyText !== null && m.emptyText.includes('No updates available.'), `"No updates available." in the main panel (${m.emptyText})`],
            [m.vulnCount === null, `no vulnerability count (${m.vulnCount})`], [!m.downgrade && !m.vulnerabilitiesSection, 'no Downgrade and no Vulnerabilities section'],
            [m.rows.every(row => !row.busy && !row.vulnerable && !row.deprecated), 'no busy row and no mark'], [m.settled, 'a transition runs']]);
        if (verdict !== true) {
            return verdict;
        }
        const s = await side();
        await enter('main');
        const stale = updates.filter(update => rowIn(s.installed, update.id)?.version.trim() !== update.to);
        return ready([[s.updatesEmpty, '"No updates available." in the side bar'], [[...s.installed, ...s.updates].every(row => !row.vulnerable && !row.deprecated), 'no mark in the side bar'],
            [stale.length === 0, `the side bar's versions the new ones (${stale.map(update => `${update.id} ${rowIn(s.installed, update.id)?.version}`).join(', ')})`], [!s.busy && s.settled, 'the side bar busy']]);
    }, 300_000);
    outcomeReached = true;
    await afterOutcome('update-all');
    await hold('read-updated', async () => true);

    // Beat 4, the end: the Installed tab with the package's row current.
    await move('to-installed-tab', inWindow(await boxOf('[data-testid="installed-tab"]'), 0.5, 0.5));
    at = await press('press-installed-tab');
    await wait('installed-again', at, async () => {
        const m = await main();
        const row = rowIn(m.rows, hero);
        return ready([[m.tab === 'installed-tab', `the Installed tab (${m.tab})`], [row?.current === true && m.detailsName === hero, `${hero}'s row current with its details (${m.detailsName})`],
            [m.detailsInstalled === m.chosen && m.versionsListed, `Installed equals the chosen version (${m.detailsInstalled}, ${m.chosen})`], [count(m.installedCount) === start.installed + 1, `Installed ${m.installedCount}`],
            [m.scrollTop === 0 && row?.whole === true && m.groupWhole === true, `scroll position 0 with the row and the group header whole (${m.scrollTop})`],
            [m.rows.every(r => !r.vulnerable && !r.deprecated), 'no severity mark'], [m.settled, 'a transition runs']]);
    }, 30_000);
    await move('to-rest', await detailsRest());
    await hold('end', async () => true);

    const t = await top();
    console.warn(`[hero] title: "${t.title}"`);
    if (t.title !== 'Storefront') {
        throw new NotReachable(`end: the title "${t.title}"`);
    }
    console.warn(`[hero] paths in text: ${pathsFound.length}`);
    console.warn(`[hero] details empty ${Math.round(emptyMs)} of ${Math.round((lastShot ?? 0) - (firstShot ?? 0))}`);
    if (cursor !== STORYBOARD.segments.length) {
        throw new Error(`[hero] the walk ended at segment ${cursor} of ${STORYBOARD.segments.length}`);
    }
}
