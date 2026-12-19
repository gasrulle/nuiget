import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { ActivityBar, By, EditorView, Key, VSBrowser } from 'vscode-extension-tester';
import { selectTheme, setPanelWidth, setPartWidth, setSidebarWidth, webviewRect, windowSize } from '../layout';
import { type ArtboardSpec, cellList, DIALOG_FRINGE_STATES, type ChromeReference, COLLECT_LAYOUT, ROW_LEFTS_REFERENCE, rowLeftsOf, formatLine, type Layout, type LookMeasure, measureLines, outerScrollVerdict, pixelRuleLines, RAMP, type SpecLook, thumbVerdict, TOLERANCES, type WorkbenchHeights, ZOOM_STATUS } from '../measure';
import { COLLECT_TEXT_LINES, fringeLine, fringeVerdict, hostGuard, type HostReading, type LineVerdict, summarize, type TextLine } from '../fringe';
import { chooseProject, chooseProjectCommitted, enterMainWebview, openMainPanel, optionFor, untilProjects } from '../mainWebview';
import { authoritative, BROWSE_ROW, dependencies, details, icons, INSTALLED_ROW, installedRowOf, type PerfChain, perfComplete, perfLines, perfRecorder, type PerfResult, PROVISIONAL, READ_PERF, REVALIDATING, SETTLED, STOP_PERF } from '../perf';
import { driverOf, enterSidebarWebview, findByTestId, leaveWebview, openSidebarView, poll, typeHeld, waitForTestIdGone, waitForText } from '../sidebarWebview';
import { measureExemplar, measureWorkbench, runLooked, setReduceMotion, setZoomLevel, sideBarShown } from '../workbench';
import { artboardOf } from '../artboards';
import { type Capture, captureFile, floorCaptures, HERO_PACKAGE, HERO_SEQUENCE, HERO_THEME, heroCaptureFile, type HeroFrame, isReady, type Lane, LISTING_THEMES, listingCaptureFile, listingStateName, type Look, marketingCaptureFile, MARKETING_PANEL_WIDTH, MARKETING_STATES, type MarketingState, matrixCaptures, MATRIX_PARTS, type MatrixPart, MATRIX_THEMES, type NamedState, PANEL_WIDTH, parseUiShard, SIDEBAR_WIDTH, STATES, headShard, tailShard, type Theme, THEMES, uiShard, type UiShard } from '../states';
import { declaredTokens, DUMP_THEME, formatThemeDump, formatTokenDump, type ThemeDump, themeDumpFile, tokenDumpFile } from '../themeDump';
import { CAPTURE_FACTS, type CropRect, type OccludedBy, type Sidecar, sidecarFile } from '../golden';
import { contrastRatio, parseCssColor } from '../contrast';
import { acceptedSelectors, ARIA_SNAPSHOT, CONTRAST_STATUS, FOCUS_CLICK_STATUS, type FocusClickReading, type FocusClickTarget, focusClickLine, PANE_RING_STATUS, PANE_RING_TESTID, paneRingLine, READ_FOCUS_CLICK, LAYER_SELECTOR, type Resolved, RESOLVE_CONTRAST, resolvedLines, type AriaNode, type AriaSnapshot, ariaLineFor, ariaSnapshot, AXE_EXTRA_RULES, AXE_NODES_PER_RULE, axeLines, DESCRIBE_FOCUS, type FocusFacts, FULL_AXE_STATUS, type FullAxe, type KeyOutcome, type KeyScreen, KEYS_STATUS, KEYS_TREE_TAIL, keysLines, MOTION_STATES, MOTION_STATUS, type MotionFacts, liveLines, MOTION_ON, type MotionOnFacts, motionOnLines, motionLines, motionRootLines, READ_LIVE, RUN_FULL_AXE, RUNNING_ANIMATIONS, treeTail } from '../a11y';

/**
 * The capture suite of the named states (UX-P0.8), on the dense workspace (`npm run test:ui:capture`, and the classic
 * pass `npm run test:ui:classic` with `NUIGET_UI_LOOK=classic`). For each `ready` state of `states.ts` and each of its
 * captures in this run's look, it sets the theme and the surface width, reaches the state, waits for the state's
 * readiness predicate and writes the window PNG (ExTester's timestamp folder) and the webview crop
 * `<state>.<theme>.<width>.png` (the screenshots folder's root). A predicate that does not hold fails the test as
 * `not reachable` and writes no PNG under that name. Nothing is installed, removed, restored or confirmed: the
 * workspace is static (plan §2.6), and dialogs are cancelled.
 */

const LOOK: Look = process.env.NUIGET_UI_LOOK === 'classic' ? 'classic' : 'modern';
/** Ctrl, or Cmd on macOS: select all in the search box, and a bulk toggle with a click. */
const MODIFIER = process.platform === 'darwin' ? Key.COMMAND : Key.CONTROL;
const ALL_PROJECTS = '__all_projects__';

/** The lane (`NUIGET_UI_LANE`, UX-P0.9): unset is the per-push `ui` job; `NUIGET_UI_THEME` names a matrix shard. */
const LANE: Lane = (['matrix', 'floor', 'macos'] as const).find(lane => lane === process.env.NUIGET_UI_LANE) ?? 'ui';
const SHARD_THEME = MATRIX_THEMES.find(theme => theme === process.env.NUIGET_UI_THEME) ?? 'dark-modern';
// One of a matrix theme's two jobs (UX-P4.fix-25): unset or empty runs the whole shard; any other value fails at load, never a silent default.
const SHARD_PART: MatrixPart | undefined = (() => {
    const value = process.env.NUIGET_UI_PART;
    if (value === undefined || value === '') {
        return undefined;
    }
    const part = MATRIX_PARTS.find(candidate => candidate === value);
    if (part === undefined) {
        throw new Error(`NUIGET_UI_PART is ${JSON.stringify(value)}, not one of ${MATRIX_PARTS.join(', ')}`);
    }
    return part;
})();

/**
 * The `ui` lane's shard (`NUIGET_UI_SHARD`, UX-P7.16a; rulings file `docs/plans/handoff/P7.16-rulings.md` §2 to §4): unset or empty runs
 * the whole pass. A runs the Modern pass's head (the `before`'s run-wide lines, the workbench exemplar) and its Dark Modern default-width
 * cells, B every later Modern cell and the whole tail, C the classic pass whole. A value outside the `ui` lane, or a shard that holds no
 * cell of this look (never an empty pass), fails at load.
 */
const SHARD: UiShard | undefined = (() => {
    const shard = parseUiShard(process.env.NUIGET_UI_SHARD);
    if (shard !== undefined && (LANE !== 'ui' || (shard !== headShard(LOOK) && shard !== tailShard(LOOK)))) {
        throw new Error(`NUIGET_UI_SHARD ${shard} runs no part of the ${LANE} lane's ${LOOK} pass`);
    }
    return shard;
})();
/**
 * The shard and the run attempt every sidecar carries beside its run (UX-P7.16a, design-advisor ruling DO 4): `compare-goldens.mjs
 * --adopt` copies both into `index.json`; neither is a fingerprint key. A whole pass names no shard, a local run no attempt.
 */
const SIDECAR_PROVENANCE: { shard?: UiShard; attempt?: number } = {
    ...(SHARD === undefined ? {} : { shard: SHARD }),
    ...(process.env.GITHUB_RUN_ATTEMPT === undefined ? {} : { attempt: Number(process.env.GITHUB_RUN_ATTEMPT) }),
};
/** This process runs the look's head: the run-wide lines of the `before` and the workbench exemplar. */
const RUNS_HEAD = SHARD === undefined || SHARD === headShard(LOOK);
/** This process runs the look's tail: every describe after the cells, in today's order. */
const RUNS_TAIL = SHARD === undefined || SHARD === tailShard(LOOK);
/**
 * `NUIGET_UI_RECOVERY` (UX-P7.13c, architecture-advisor implementation ruling P5): unset or empty lets a lost live answer be recovered
 * once; `off` (the `negative-control` job alone) prints every candidate as `not attempted` and registers no probe. Any other value
 * fails at load, never a silent default.
 */
const RECOVERY_OFF: boolean = (() => {
    const value = process.env.NUIGET_UI_RECOVERY;
    if (value !== undefined && value !== '' && value !== 'off') {
        throw new Error(`NUIGET_UI_RECOVERY is ${JSON.stringify(value)}, not "off" or unset`);
    }
    return value === 'off';
})();

/** Throws `not reachable` with what the readiness predicate waited for. */
class NotReachable extends Error {}
const notReachable = (what: string): never => {
    throw new NotReachable(what);
};

// ---- the main panel ------------------------------------------------------------------------------------------------

/** A new main panel: close the editor and open it again, so no current row, filter, tab or dialog stays from before. */
async function freshMainPanel(): Promise<void> {
    await leaveWebview();
    const editors = new EditorView();
    if ((await editors.getOpenEditorTitles()).includes('nUIget')) {
        await editors.closeEditor('nUIget');
    }
    await openMainPanel();
    await enterMainWebview();
}

async function chooseFixtureProject(file: string): Promise<void> {
    const value = file === ALL_PROJECTS
        ? await untilProjects(values => (values.includes(ALL_PROJECTS) ? ALL_PROJECTS : undefined), 'the All Projects option')
        : await optionFor(file);
    await chooseProjectCommitted(value, 60_000);
}

const script = <T>(source: string, ...args: unknown[]): Promise<T> => driverOf().executeScript<T>(source, ...args);

/**
 * The product's own sentences for a lost nuget.org answer (UX-P7.13c, the rulings' R6), each under the ask whose wait depends on
 * it: the versions banner of the details header (`failure('The versions', 'listed', …)` over the host's reason, `handlers.ts:328`),
 * the Browse banner, the Updates banner and the details' empty state. A recovery needs one of them word for word.
 */
const LOST_ANSWERS = {
    versions: 'The versions could not be listed: No package source could be reached for this package.',
    search: 'Some package sources could not be searched.',
    updates: 'Some package sources could not be checked.',
    details: 'No details: a package source could not be reached.',
} as const;
/** The live nuget.org ask a wait depends on (UX-P7.13c): only a wait that names one can lead to a recovery. */
type LiveAsk = keyof typeof LOST_ANSWERS;

/** A wait on a live ask that ran out of its budget (UX-P7.13c): the one `NotReachable` that `reachWithRecovery` may recover from. */
class LiveWaitTimedOut extends NotReachable {
    constructor(readonly ask: LiveAsk, readonly wait: string, message: string) {
        super(message);
    }
}

/** Runs a wait on a live ask: its own timeout becomes `LiveWaitTimedOut` with the same message; every other error passes unchanged. */
async function liveWait<T>(ask: LiveAsk, what: string, wait: () => Promise<T>): Promise<T> {
    try {
        return await wait();
    } catch (error) {
        if (error instanceof Error && error.message.startsWith('Timed out after ')) {
            throw new LiveWaitTimedOut(ask, what, error.message);
        }
        throw error;
    }
}

/** Polls a page predicate; `ask` names the live ask the wait depends on, if any (UX-P7.13c). */
const until = async (predicate: string, what: string, timeoutMs = 120_000, ask?: LiveAsk): Promise<void> => {
    const wait = (): Promise<true> => poll(async () => ((await script<boolean>(`return (${predicate});`)) ? true : undefined), what, timeoutMs);
    await (ask === undefined ? wait() : liveWait(ask, what, wait));
};

/**
 * Where each ask's sentence of `LOST_ANSWERS` is read (UX-P7.13c, the architecture-advisor's implementation ruling P1 (a)): only inside
 * this container, printed as the line's `<testid>`. A sentence elsewhere is no evidence for that ask.
 */
const LOSS_CONTAINERS: Record<LiveAsk, { testid: string; text: string }> = {
    versions: { testid: 'details-header', text: '.nuiget-banner-text' },
    search: { testid: 'browse-unavailable-banner', text: '.nuiget-banner-text' },
    updates: { testid: 'updates-unavailable-banner', text: '.nuiget-banner-text' },
    details: { testid: 'package-details-panel', text: '.nuiget-empty-text' },
};

/**
 * What the main webview shows of a lost answer (UX-P7.13c): every banner's and empty state's sentence with the nearest test id, each
 * ask's sentences read inside its own container (`LOSS_CONTAINERS`, the script's argument), the source-health indicator's label (the
 * source in `failed()`, case (ii) of the architecture-advisor's follow-up 1), the HTTP failure the source selector names for an
 * unreachable source, and the capture hold, if one is armed.
 */
const READ_LOSS = `
const clean = el => (el.textContent || '').replace(/\\s+/g, ' ').trim();
const texts = [...document.querySelectorAll('.nuiget-banner-text, .nuiget-empty-text')].map(el => {
    const owner = el.closest('[data-testid]');
    return { text: clean(el), testid: owner === null ? 'none' : owner.dataset.testid };
});
const asks = Object.fromEntries(Object.entries(arguments[0]).map(([ask, where]) => [ask, [...document.querySelectorAll('[data-testid="' + where.testid + '"] ' + where.text)].map(clean)]));
const indicator = document.querySelector('[data-testid="source-health-indicator"]');
const unreachable = [...document.querySelectorAll('[data-testid="source-selector"] option')].filter(option => /\\(unreachable\\)$/.test((option.textContent || '').trim())).map(option => option.title || (option.textContent || '').trim());
const hold = window.__nuigetHold;
return {
    texts,
    asks,
    health: indicator === null ? null : (indicator.getAttribute('aria-label') || 'indicator'),
    http: unreachable.length === 0 ? null : unreachable.join('; '),
    hold: hold === undefined ? null : { type: hold.type, rewrite: hold.rewrite, failure: hold.failure },
};`;
interface LossReading {
    texts: Array<{ text: string; testid: string }>;
    asks: Record<LiveAsk, string[]>;
    health: string | null;
    http: string | null;
    hold: { type: string; rewrite: string | null; failure: string | null } | null;
}

/** A recovered reach (UX-P7.13c): written into the cell's sidecar and ARIA snapshot, which every adoption then refuses (R3). */
interface Recovery {
    sentence: string;
    wait: string;
    testid: string;
    attempt1Ms: number;
    attempt2Ms: number;
}

/** A cell `reachWithRecovery` reaches: its file, its surface, and the R11 probe's mark (the probe spends no recovery of the job). */
interface RecoveryCell {
    file: string;
    surface: 'main' | 'sidebar';
    probe?: true;
}

/** A reach `reachWithRecovery` may run twice: `attempt` is 1, then 2 after a fresh panel; `leave` is the cell's own. */
interface Recoverable {
    reach: (attempt: 1 | 2) => Promise<void>;
    leave?: () => Promise<void>;
}

/** A sentence of `LOST_ANSWERS` the main webview still shows, if any (R10: a recovered cell shows none at shot time). */
async function lossTextLeft(): Promise<{ text: string; testid: string } | undefined> {
    const listed: readonly string[] = Object.values(LOST_ANSWERS);
    return (await script<LossReading>(READ_LOSS, LOSS_CONTAINERS)).texts.find(entry => listed.includes(entry.text));
}

/** The folder of attempt 1's window screenshots, beside the crops: evidence only, never a golden (R9). */
const retriesDir = (): string => path.join(path.dirname(VSBrowser.instance.getScreenshotsDir()), 'retries');
const PROBE_PREFIX = 'probe-';

/** The cell that already took this job's one recovery, from `retries/` (shared by the passes of one job), the probe's left out. */
function recoveryTaken(): string | undefined {
    const dir = retriesDir();
    if (!fs.existsSync(dir)) {
        return undefined;
    }
    const taken = fs.readdirSync(dir).filter(name => name.endsWith('.attempt1.png') && !name.startsWith(PROBE_PREFIX)).sort();
    return taken.length === 0 ? undefined : taken[0].replace(/\.attempt1\.png$/, '');
}

/**
 * Runs a cell's reach, and once more from a fresh main panel when a live nuget.org answer was lost (UX-P7.13c; the rulings' R1, R2,
 * R4 to R11 and S1 to S3 in docs/plans/handoff/P7.13c-rulings.md). It recovers only a main-panel reach whose wait on a live ask timed
 * out (`LiveWaitTimedOut`) while the main webview shows that ask's sentence of `LOST_ANSWERS` word for word, with no rewritten or
 * failed hold armed, no source in `failed()` (`source-health-indicator`) and no recovery taken in this job; then it saves attempt 1's
 * window as `retries/<file>.attempt1.png`, runs the cell's `leave`, opens a fresh main panel and runs the whole reach again with the
 * same budgets. Never the product's Retry, Refresh, a re-selected row, a longer budget or a wait for health. Prints the one retry
 * line; every other failure, and attempt 2's, is thrown as it came.
 */
async function reachWithRecovery(cell: RecoveryCell, reach: Recoverable): Promise<Recovery | undefined> {
    const started = Date.now();
    try {
        await reach.reach(1);
        return undefined;
    } catch (error) {
        if (!(error instanceof NotReachable) || !(error instanceof LiveWaitTimedOut) || cell.surface !== 'main') {
            throw error;
        }
        const attempt1Ms = Date.now() - started;
        await enterMainWebview();
        const seen = await script<LossReading>(READ_LOSS, LOSS_CONTAINERS);
        const sentence = LOST_ANSWERS[error.ask];
        const container = LOSS_CONTAINERS[error.ask].testid;
        if (!seen.asks[error.ask].includes(sentence)) {
            throw error;
        }
        const head = `[retry] ${cell.file}: ${error.wait} timed out at ${attempt1Ms}; seen "${sentence}" in ${container}; health ${seen.health ?? 'none'}${seen.http === null ? '' : `; http "${seen.http}"`}`;
        const refusal = RECOVERY_OFF ? 'recovery off in this job'
            : seen.health !== null ? `source in failed() (${seen.health})`
                : cell.probe !== true && seen.hold !== null && (seen.hold.rewrite !== null || seen.hold.failure !== null) ? `a ${seen.hold.rewrite === null ? 'failed' : 'rewritten'} hold of ${seen.hold.type} is armed`
                    : cell.probe !== true && recoveryTaken() !== undefined ? `this job's one recovery went to ${recoveryTaken()}`
                        : undefined;
        if (refusal !== undefined) {
            console.warn(`[retry] ${cell.file}: not attempted, ${refusal}`);
            throw error;
        }
        await leaveWebview();
        fs.mkdirSync(retriesDir(), { recursive: true });
        fs.writeFileSync(path.join(retriesDir(), `${cell.file.replace(/\.png$/, '')}.attempt1.png`), await driverOf().takeScreenshot(), 'base64');
        try {
            if (reach.leave) {
                await enterMainWebview();
                await reach.leave();
            }
            await enterMainWebview();
            const held = await script<string | null>('return window.__nuigetHold === undefined ? null : window.__nuigetHold.type;');
            if (held !== null) {
                notReachable(`a hold of ${held} is still armed after the cell's leave`);
            }
            await freshMainPanel();
        } catch (setup) {
            const reason = setup instanceof Error ? setup.message : String(setup);
            console.warn(`${head}; fresh panel; attempt 2 not reachable (${reason})`);
            throw setup;
        }
        const second = Date.now();
        try {
            await reach.reach(2);
            await enterMainWebview();
            const left = await lossTextLeft();
            if (left !== undefined) {
                notReachable(`loss text left after the recovery: "${left.text}" in ${left.testid}`);
            }
        } catch (again) {
            const reason = again instanceof Error ? again.message : String(again);
            console.warn(`${head}; fresh panel; attempt 2 not reachable (${reason})`);
            throw again;
        }
        const attempt2Ms = Date.now() - second;
        console.warn(`${head}; fresh panel; attempt 2 reached in ${attempt2Ms}`);
        return { sentence, wait: error.wait, testid: container, attempt1Ms, attempt2Ms };
    }
}

/**
 * One `[live] vulnerability <id> <label>` line per row of the Installed list that shows a vulnerability badge, so a later diff
 * on a vulnerable cell can be put down to nuget.org's advisories (UX-P5.1b design ruling DO 6). Prints only; asserts nothing.
 */
async function printVulnerabilityBadges(): Promise<void> {
    const rows = await script<Array<{ id: string; label: string }>>(`return [...document.querySelectorAll('[data-testid="installed-list"] .nuiget-row-option')].flatMap(option => {
        const badge = option.querySelector('[data-testid="row-vulnerability"]');
        if (badge === null) return [];
        const shown = badge.querySelector('[aria-hidden="true"]');
        const name = option.querySelector('.nuiget-row-name');
        return [{ id: name === null ? '?' : name.textContent.trim(), label: (shown === null ? badge.textContent : shown.textContent).trim() }];
    });`);
    for (const row of rows) {
        console.warn(`[live] vulnerability ${row.id} ${row.label}`);
    }
    // UX-P5.2b (design-advisor opening ruling of 2026-11-27, DO 9): one line per row that shows the Deprecated badge.
    const deprecated = await script<string[]>(`return [...document.querySelectorAll('[data-testid="installed-list"] .nuiget-row-option')].flatMap(option => {
        const name = option.querySelector('.nuiget-row-name');
        return option.querySelector('[data-testid="row-deprecation"]') === null ? [] : [name === null ? '?' : name.textContent.trim()];
    });`);
    for (const id of deprecated) {
        console.warn(`[live] deprecation ${id}`);
    }
}

/**
 * The side bar's marks (UX-P5.4, design-advisor opening ruling of 2026-11-28, DO 7): one `[live] vulnerability <list> <id> <label>` and
 * `[live] deprecation <list> <id>` line per row of the side bar's Installed and Updates lists that shows one. Prints only.
 */
async function printSidebarMarks(): Promise<void> {
    const marks = await script<Array<{ list: string; id: string; vulnerability: string | null; deprecated: boolean }>>(`return ['sidebar-installed-list', 'sidebar-updates-list'].flatMap(list => [...document.querySelectorAll('[data-testid="' + list + '"] .nuiget-row-option')].flatMap(option => {
        const badge = option.querySelector('[data-testid="row-vulnerability"]');
        const deprecated = option.querySelector('[data-testid="row-deprecation"]') !== null;
        if (badge === null && !deprecated) return [];
        const shown = badge === null ? null : badge.querySelector('[aria-hidden="true"]');
        const name = option.querySelector('.nuiget-row-name');
        return [{ list, id: name === null ? '?' : name.textContent.trim(), vulnerability: badge === null ? null : (shown === null ? badge.textContent : shown.textContent).trim(), deprecated }];
    }));`);
    for (const mark of marks) {
        if (mark.vulnerability !== null) {
            console.warn(`[live] vulnerability ${mark.list} ${mark.id} ${mark.vulnerability}`);
        }
        if (mark.deprecated) {
            console.warn(`[live] deprecation ${mark.list} ${mark.id}`);
        }
    }
}

/** The side bar's settle truth (UX-P5.4, DO 6): the marker is mounted and the lite metadata has settled for the view. */
const SIDEBAR_SETTLED = '(() => { const mark = document.querySelector(\'[data-testid="sidebar-settle"]\'); return mark !== null && !mark.hasAttribute("data-pending"); })()';

const optionOf = async (rowTestId: string, timeoutMs = 120_000) => (await findByTestId(rowTestId, timeoutMs)).findElement(By.css('.nuiget-row-option'));

/**
 * Clicks a tab at the centre of its visible part, the intersection of its rect with its tab list's (and the viewport):
 * the tab's centre where it fits its strip; at the editor's 220 px minimum, where the centre lies under the list/details
 * sash's 24 px pointer target, a point the user can see inside the list pane (V50; UX-P0.14 design-advisor ruling). No
 * visible part, or a click still intercepted, fails as not reachable.
 */
async function clickVisible(testId: string, timeoutMs = 30_000): Promise<void> {
    const element = await findByTestId(testId, timeoutMs);
    // WebDriver's offset is from the element's in-view centre, the centre of its rect within the viewport.
    const offset = await script<{ dx: number; dy: number } | null>(`
        const el = arguments[0];
        const clip = (a, b) => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
        const viewport = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
        const own = clip(el.getBoundingClientRect(), viewport);
        const list = el.closest('[role="tablist"]');
        const shown = list ? clip(own, list.getBoundingClientRect()) : own;
        if (shown.right <= shown.left || shown.bottom <= shown.top) return null;
        return { dx: (shown.left + shown.right) / 2 - (own.left + own.right) / 2, dy: (shown.top + shown.bottom) / 2 - (own.top + own.bottom) / 2 };
    `, element);
    if (offset === null) {
        throw new NotReachable(`${testId} has no visible part`);
    }
    await driverOf().actions().move({ origin: element, x: Math.round(offset.dx), y: Math.round(offset.dy) }).click().perform();
}

/**
 * Selects a tab and holds it through the wait for its content (UX-P3.fix-7, architecture-advisor rulings of 2026-11-14): the
 * first probe clicks it, as every site did once; each later probe re-clicks it while it is not selected and prints a
 * `[reach]` line; once it is selected the wait ends when `ready`, a predicate with no side effect, holds in the page. A click
 * that did not select the tab (UX-P3.7c red run 1, UX-P3.9 red run 2) is held for the whole wait, never re-clicked once.
 */
async function holdTab(tabTestId: string, ready: string, label: string, what: string): Promise<void> {
    let clicks = 0;
    await poll(async () => {
        if (clicks === 0) {
            // Counted before the click: a click that throws is never repeated as a first one; the later probes re-click only while the tab is not selected.
            clicks = 1;
            await clickVisible(tabTestId);
            return undefined;
        }
        const selected = await script<string | null>(`return document.querySelector('[data-testid="${tabTestId}"]')?.getAttribute("aria-selected") ?? null;`);
        if (selected !== 'true') {
            clicks += 1;
            const evidence = await script<string>('return (document.querySelector(\'[role="tab"][aria-selected="true"]\')?.getAttribute("data-testid") ?? "none") + "; tab badges " + document.querySelectorAll(".nuiget-tab-count").length;');
            console.warn(`[reach] ${label}: ${tabTestId} re-clicked (${clicks}; selected: ${evidence})`);
            await clickVisible(tabTestId);
            return undefined;
        }
        return (await script<boolean>(`return (${ready});`)) ? true : undefined;
    }, what, 120_000);
}

/** The tree is virtualized and keeps its offset: a state starts at the list's top, where its rows are rendered (UX-P2.1e). */
async function installedListAtTop(): Promise<void> {
    await findByTestId('installed-list', 120_000);
    await script<void>('document.querySelector(\'[data-testid="installed-list"]\').scrollTop = 0;');
}

/** The states whose answers are held while they are read: their list is busy by design, so the audit does not wait for it to settle. */
const HELD_STATES = ['main-browse-loading-kept', 'sidebar-browse-loading-kept', 'main-installed-busy', 'sidebar-installed-busy', 'main-installed-loading', 'main-installed-revalidating', 'main-installed-provisional', 'sidebar-installed-provisional', 'main-updates-loading', 'main-updates-revalidating', 'main-browse-loading', 'main-browse-revalidating', 'main-browse-provisional', 'sidebar-browse-provisional', 'main-quicksearch-loading', 'main-sources-revalidating', 'sidebar-browse-loading', 'sidebar-browse-revalidating', 'sidebar-installed-loading', 'sidebar-installed-revalidating', 'sidebar-updates-loading', 'sidebar-updates-revalidating', 'main-details-loading', 'main-details-readonly', 'main-readme-loading'];
/** The cells whose tabs have no count by design (no list, or none in it): only the busy clause of the settle predicate can clear there. */
const NO_COUNT_STATES = ['main-installed-empty', 'main-installed-error', 'main-updates-empty', 'main-updates-empty-uptodate', 'main-updates-error', 'main-updates-unavailable', 'sidebar-updates-unavailable', 'sidebar-updates-empty', 'sidebar-updates-nomatch', 'sidebar-updates-error', 'main-details-error', 'main-readme-error'];

/**
 * Holds every envelope of one request type (`installed/get`, or `updates/get` since UX-P3.1b; one type per hold, never two)
 * before it is dispatched: the outer frame hands the host's messages to the content frame through its `postMessage`, so a
 * wrapper there sees them first. A `message` listener cannot: on `window` listeners run in registration order whatever their
 * capture flag, so the bus's comes first (run on 2e5c48c; UX-P2.8b architecture follow-up). The stream is held too, or the
 * provisional chunk paints rows, unless the hold is the answer-only form of the Provisional cells (`'answer'`, `installed/get`
 * since UX-P4.fix-23 and `search/query` since UX-P5.9a): its chunks reach the bus and their request ids are kept in `passed`, a
 * `found` chunk's also in `found`, its answers are held. A failure (`failHeld`) or a rewrite (`rewriteHeld`) then applies to every later answer of
 * the type until the state's `leave`.
 */
const HOLD_SOURCE = `
const real = window.postMessage;
const hold = { real, type: arguments[0], held: [], failure: null, failed: 0, failedIds: [], rewrite: null, rewritten: 0, pass: arguments[1] === 'answer', passed: [], found: [] };
if (hold.pass && hold.type !== 'installed/get' && hold.type !== 'search/query') throw new Error('[hold] the answer-only form is bound to installed/get and search/query, not ' + hold.type);
window.__nuigetHold = hold;
// Each rewrite is an answer the host itself gives for its type, bound to that type (UX-P3.1b, UX-P3.2 architecture rulings):
// an update check with no source answered or no update (Catalog.updates); a search one source could not answer, the rows of
// the others kept (Catalog.ts:447); a quick search answered by two sources, the second unreachable by construction (RFC 2606
// .invalid), so no request the product sends can reach it.
// UX-P5.2b (architecture-advisor ruling of 2026-11-27): the one deprecation the capture literals add, an alternate under a fixture id.
// UX-P5.10b (architecture-advisor ruling of 2026-12-01): \`mapped\`, the source mapping of a chain that sends Serilog* to its one source,
// derived from the real answer, whose sources it keeps.
hold.deprecation = { reasons: ['Legacy', 'CriticalBugs'], message: 'This package is no longer maintained.', alternatePackage: { id: 'Fixture.Alternative', range: '*' } };
hold.literals = {
    unavailable: { type: 'updates/get', of: result => ({ projectPath: result.projectPath, updates: [], sourcesUnavailable: true }) },
    uptodate: { type: 'updates/get', of: result => ({ projectPath: result.projectPath, updates: [] }) },
    'browse-unavailable': { type: 'search/query', of: result => ({ ...result, sourcesUnavailable: true }) },
    // The host's answer for a config chain with no source (UX-P3.6).
    'sources-empty': { type: 'sources/list', of: result => ({ ...result, sources: [] }) },
    // The one live nuget.org answer split in two, no id twice (design-advisor follow-up, UX-P3.2): the first half stays under
    // nuget.org, the rest under a second source unreachable by construction (architecture-advisor, UX-P3.2).
    'quicksearch-grouped': { type: 'search/autocomplete', of: result => {
        const [first] = result.groups;
        const half = Math.ceil(first.packageIds.length / 2);
        return { ...result, groups: [{ ...first, packageIds: first.packageIds.slice(0, half) },
            { ...first, sourceName: 'Fixture source', sourceUrl: 'https://fixture.invalid/v3/index.json', packageIds: first.packageIds.slice(half) }] };
    } },
    // The host's package-cache answer when no allowed source produced metadata (Catalog.ts:548, offline.ts:83): the nuspec's
    // fields alone, marked offline, vulnerabilities absent as when the data is unknown (UX-P5.fix-7, design-advisor DO 2,
    // architecture-advisor ruling of 2026-11-26).
    offline: { type: 'package/metadata', of: result => {
        const live = result && result.metadata;
        if (!live) return result;
        const metadata = { id: live.id, version: live.version, description: live.description, authors: live.authors, dependencies: live.dependencies };
        for (const key of ['license', 'licenseUrl', 'projectUrl']) {
            if (live[key] !== undefined) metadata[key] = live[key];
        }
        return { ...result, metadata: { ...metadata, offline: true } };
    } },
    // The host's answer for a deprecated version: the registration metadata with its catalog entry's deprecation (registration.ts:108,
    // UX-P5.2b, architecture-advisor ruling of 2026-11-27); an offline or null answer carries none and passes through.
    deprecated: { type: 'package/metadata', of: result => (!result || !result.metadata || result.metadata.offline === true ? result
        : { ...result, metadata: { ...result.metadata, deprecation: hold.deprecation } }) },
    // The host's lite entry of a deprecated installed version (enricher.ts:110, UX-P5.2b, architecture-advisor ruling of 2026-11-27):
    // the same deprecation on Serilog's entry only; no entry is added and no other field or entry is touched.
    'installed-deprecated': { type: 'transitive/metadata', of: result => (!result || !Array.isArray(result.metadata) ? result
        : { ...result, metadata: result.metadata.map(entry => (String(entry.id).toLowerCase() === 'serilog' ? { ...entry, deprecation: hold.deprecation } : entry)) }) },
    // UX-P5.4 (design-advisor follow-up 1, DO 5): the same deprecation on Serilog's and Newtonsoft.Json's entries, so one side bar row
    // carries a severity badge beside Deprecated; no entry is added and no other field or entry is touched.
    'sidebar-deprecated': { type: 'transitive/metadata', of: result => (!result || !Array.isArray(result.metadata) ? result
        : { ...result, metadata: result.metadata.map(entry => (['serilog', 'newtonsoft.json'].includes(String(entry.id).toLowerCase()) ? { ...entry, deprecation: hold.deprecation } : entry)) }) },
    // The host's answer for a chain whose mapping sends Serilog* to its one source (Catalog.sourceMapping; UX-P5.10b,
    // architecture-advisor ruling of 2026-12-01): the real answer's sources kept; any other real answer passes through.
    mapped: { type: 'package/sourceMapping', of: result => (!result || !result.mapping || result.mapping.mapped !== false || result.mapping.sources.length !== 1 ? result
        : { mapping: { mapped: true, pattern: 'Serilog*', sources: result.mapping.sources } }) },
};
hold.literal = (mode, result) => hold.literals[mode].of(result);
hold.apply = data => {
    if (hold.failure !== null) {
        hold.failed += 1;
        if (data.kind === 'response') hold.failedIds.push(data.id);
        if (data.kind === 'response') real.call(window, { kind: data.kind, id: data.id, type: data.type, ok: false, error: { code: 'failed', message: hold.failure } }, '*');
        return;
    }
    if (data.kind !== 'response') return;
    hold.rewritten += 1;
    real.call(window, data.ok ? { ...data, result: hold.literal(hold.rewrite, data.result) } : data, '*');
};
window.postMessage = function (data, ...rest) {
    if (!data || data.type !== hold.type || (data.kind !== 'stream' && data.kind !== 'response')) return real.call(window, data, ...rest);
    if (hold.pass && data.kind === 'stream') { hold.passed.push(data.id); if (data.chunk && data.chunk.kind === 'found') hold.found.push(data.id); return real.call(window, data, ...rest); }
    if (hold.failure === null && hold.rewrite === null) { hold.held.push(data); return undefined; }
    hold.apply(data);
    return undefined;
};`;

// `package/versions` is held by the R11 probe of UX-P7.13c alone, and never beside another type.
type HeldType = 'installed/get' | 'updates/get' | 'search/query' | 'search/autocomplete' | 'sources/list' | 'package/metadata' | 'package/readme' | 'transitive/metadata' | 'package/sourceMapping' | 'package/versions';
/** The rewrite modes, each bound to the one type whose answer it replaces. */
type RewriteMode = 'unavailable' | 'uptodate' | 'browse-unavailable' | 'quicksearch-grouped' | 'sources-empty' | 'offline' | 'deprecated' | 'installed-deprecated' | 'sidebar-deprecated' | 'mapped';

/** Holds `type`'s envelopes; `'answer'` lets the provisional chunks of `installed/get` through and holds its answers (UX-P4.fix-23). */
async function holdRequest(type: HeldType, hold: 'all' | 'answer' = 'all'): Promise<void> {
    await script<void>(HOLD_SOURCE, type, hold);
}

/** Ends the hold, handing the bus what was held in order, and prints what it held. */
async function releaseHeld(state: string): Promise<void> {
    const counts = await script<{ stream: number; response: number; type: string; passed: number | null }>(`
const hold = window.__nuigetHold;
if (!hold) return { stream: 0, response: 0, type: 'none', passed: null };
window.postMessage = hold.real;
const counts = { stream: hold.held.filter(d => d.kind === 'stream').length, response: hold.held.filter(d => d.kind === 'response').length, type: hold.type, passed: hold.pass ? hold.passed.length : null };
for (const d of hold.held) window.postMessage(d, '*');
delete window.__nuigetHold;
return counts;`);
    console.warn(`[hold] ${state}: ${counts.stream + counts.response} held (stream ${counts.stream}, response ${counts.response}, ${counts.type}${counts.passed === null ? '' : `; passed ${counts.passed}`})`);
}

/**
 * From here on every real answer of the held type reaches the bus as a failure, its id and type kept, and its stream not at
 * all: the host invalidates a provisional list once it is evaluated, and the answer to that second request would replace the
 * cell (UX-P2.8b). Printed as `[hold]` and ended by the state's `leave`.
 */
async function failHeld(state: string, message: string): Promise<void> {
    const failed = await script<{ count: number; type: string }>(`
const hold = window.__nuigetHold;
if (hold.pass) throw new Error('[hold] the answer-only form takes no failure');
hold.failure = arguments[0];
for (const d of hold.held) hold.apply(d);
hold.held = [];
return { count: hold.failed, type: hold.type };`, message);
    console.warn(`[hold] ${state}: ${failed.count} answers failed (${failed.type})`);
}

/**
 * From here on every real ok answer of `updates/get` reaches the bus with its result replaced by one of the host's own two
 * answers, the envelope spread so its id, type and generation stay, and its stream not at all: no source answered
 * (`unavailable`) or no update (`uptodate`) (UX-P3.1b, architecture-advisor ruling of 2026-11-06). Ended by `endHold`.
 */
async function rewriteHeld(state: string, mode: RewriteMode): Promise<void> {
    const rewritten = await script<{ count: number; type: string }>(`
const hold = window.__nuigetHold;
if (hold.pass) throw new Error('[hold] the answer-only form takes no rewrite');
const bound = hold.literals[arguments[0]];
if (bound === undefined || bound.type !== hold.type) throw new Error('[hold] ' + arguments[1] + ': mode ' + arguments[0] + ' on type ' + hold.type);
hold.rewrite = arguments[0];
for (const d of hold.held) hold.apply(d);
hold.held = [];
return { count: hold.rewritten, type: hold.type };`, mode, state);
    console.warn(`[hold] ${state}: ${rewritten.count} answers rewritten (${rewritten.type})`);
}

/** Ends `failHeld` or `rewriteHeld`: the content frame's own `postMessage` back by assignment. */
async function endHold(): Promise<void> {
    await script<void>('const hold = window.__nuigetHold; if (hold) { window.postMessage = hold.real; delete window.__nuigetHold; }');
}

/**
 * A busy row without a write (UX-P4.fix-13, architecture-advisor ruling of 2026-11-18; UX-P5.fix-5, architecture-advisor opening
 * ruling of 2026-11-27): the frame posts to its own window the progress events the host sends, one per listed row, so the ops
 * slice marks the rows busy and no request leaves the webview. A row is `running` or `queued` (the payload `submitFromHost`
 * sends for an operation waiting behind a running one; it reads Queued). Its operation id is `capture-busy:<state>:<index>`, so
 * `clearBusy` ends every one with a terminal progress (cancelled), unconditionally, never an outcome: an id is not remembered as
 * ended and the next reach can mark it again. The project path and the package id come verbatim from each row wrapper's own menu
 * context; a read-only or central row, or one of All Projects, is refused (it has no action for the spinner to replace).
 */
const BUSY_SOURCE = `
const [state, rows] = arguments;
const marked = [];
rows.forEach((wanted, index) => {
    const row = document.querySelector('[data-testid="' + wanted.rowTestId + '"]');
    if (row === null) throw new Error('[busy] ' + state + ': no row ' + wanted.rowTestId);
    const context = JSON.parse(row.getAttribute('data-vscode-context') || '{}');
    if (!context.projectPath || !context.packageId) throw new Error('[busy] ' + state + ': the row context names no project or package');
    if (context.projectPath === '__all_projects__' || context['nuiget.readOnly'] === true || context['nuiget.central'] === true) throw new Error('[busy] ' + state + ': the row is of All Projects, read-only or central');
    const opId = 'capture-busy:' + state + ':' + index;
    window.postMessage({ kind: 'event', type: 'ops/progress', payload: { opId, status: wanted.status, kind: wanted.kind, projectPaths: [context.projectPath], packageIds: [context.packageId] } }, '*');
    marked.push(context.packageId);
});
return marked;`;

const CLEAR_BUSY_SOURCE = `
const [state, count] = arguments;
for (let index = count - 1; index >= 0; index--) {
    window.postMessage({ kind: 'event', type: 'ops/progress', payload: { opId: 'capture-busy:' + state + ':' + index, status: 'cancelled' } }, '*');
}
return count;`;

/** One row a busy cell marks: its wrapper's test id, the reported status and kind, and the test id of the action the spinner replaces. */
interface BusyRow {
    rowTestId: string;
    status: 'running' | 'queued';
    /** `install` only for the hero walk's Browse row (UX-P6.3, architecture-advisor follow-up 1 DO 3); every named state's row is `remove`. */
    kind: 'remove' | 'install';
    action: string;
}

async function markBusy(state: string, rows: readonly BusyRow[]): Promise<void> {
    await script<string[]>(BUSY_SOURCE, state, rows.map(({ rowTestId, status, kind }) => ({ rowTestId, status, kind })));
}

/** Ends `markBusy` for every row of the state, waits until no row is busy and each row's own action is back, and prints what it ended. */
async function clearBusy(state: string, rows: readonly BusyRow[]): Promise<void> {
    await script<number>(CLEAR_BUSY_SOURCE, state, rows.length);
    const back = rows.map(row => `document.querySelector('[data-testid="${row.rowTestId}"] [data-testid="${row.action}"]') !== null`);
    await until([`document.querySelectorAll('.nuiget-row--busy, .nuiget-row-option[aria-busy="true"]').length === 0`, ...back].join(' && '), 'no row busy and each row\'s action back', 10_000);
    console.warn(`[busy] ${state}: ${rows.map(row => row.rowTestId.replace(/^package-row-/, '')).join(', ')} busy ${rows.length} -> 0`);
}

/** `main-installed-busy` (UX-P5.fix-5, design-advisor opening ruling DO 1): FluentValidation running, Humanizer.Core queued behind it. */
const MAIN_BUSY_ROWS: readonly BusyRow[] = [
    { rowTestId: 'package-row-fluentvalidation', status: 'running', kind: 'remove', action: 'row-action-uninstall' },
    { rowTestId: 'package-row-humanizer.core', status: 'queued', kind: 'remove', action: 'row-action-uninstall' },
];

/** `sidebar-installed-busy` (UX-P5.fix-5, design-advisor opening ruling DO 6): FluentValidation running, in the side bar frame. */
const SIDEBAR_BUSY_ROWS: readonly BusyRow[] = [
    { rowTestId: 'package-row-fluentvalidation', status: 'running', kind: 'remove', action: 'row-action-uninstall' },
];

/** The hero walk's install frame (UX-P6.3, architecture-advisor follow-up 1 DO 3): the hero package's Browse row, running, kind `install`. */
const HERO_BUSY_ROWS: readonly BusyRow[] = [
    { rowTestId: `package-row-${HERO_PACKAGE.toLowerCase()}`, status: 'running', kind: 'install', action: 'row-action-install' },
];

/** What a busy row shows (DS-STATE-6): the busy class, `aria-busy` on its option, the spinner in its action slot, no action left, its word. */
function busyRowHolds(rowTestId: string, word: string, within = ''): string[] {
    const row = `${within}[data-testid="${rowTestId}"]`;
    return [
        `document.querySelector('${row}').classList.contains("nuiget-row--busy")`,
        `document.querySelector('${row} .nuiget-row-option').getAttribute("aria-busy") === "true"`,
        `document.querySelector('${row} .nuiget-row-actions .nuiget-spinner svg[data-codicon="loading"]') !== null`,
        `document.querySelector('${row} [data-testid="row-action-uninstall"]') === null`,
        `document.querySelector('${row} .nuiget-row-status')?.textContent.trim() === "${word}"`,
    ];
}

/**
 * Brings a row to the list's top by the list's own scroll. An element's own scroll-into-view call moves the outer webview
 * frame by 5 px and the crop shows the editor chrome (UX-P2.8b follow-up 2, runs 41296382421 and 41298538865).
 */
async function scrollListTo(listTestId: string, rowTestId: string): Promise<void> {
    const step = `const list = document.querySelector('[data-testid="${listTestId}"]'); const row = list.querySelector('[data-testid="${rowTestId}"]'); if (!row) { list.scrollTop += 300; return false; } list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top; return true;`;
    await poll(async () => ((await script<boolean>(step)) ? true : undefined), `${rowTestId} at the top of ${listTestId}`, 60_000);
}

/**
 * Gateway's Installed list with its rows and their lite metadata. The rendered window shrinks with the pane's width: the
 * wait is on what every width renders, never on a row by position (UX-P2.1e).
 */
async function gatewayInstalled(): Promise<void> {
    await chooseFixtureProject('Gateway.csproj');
    await holdTab('installed-tab', 'document.querySelector(\'[data-testid="installed-list"]\') !== null', 'gatewayInstalled', 'the Installed list');
    await installedListAtTop();
    await until('document.querySelector(\'[data-testid="installed-list"] .nuiget-row:not([data-row-kind="group"])\') !== null', 'the first package row of the list');
    await poll(async () => ((await script<string>(UNSETTLED)) === '' ? true : undefined), 'the rendered rows\' authors and the tab counts', 120_000);
}

/** Gateway's Updates tab with an update row (the `main-updates` reach). */
async function gatewayUpdates(): Promise<void> {
    await chooseFixtureProject('Gateway.csproj');
    // The wait that runs out when the update check is lost (the Updates tab then shows its banner and no row) carries the ask.
    await liveWait('updates', 'an update row', () => holdTab('updates-tab', 'document.querySelectorAll(\'[data-testid="updates-list"] .nuiget-row-option\').length > 0', 'gatewayUpdates', 'an update row'));
    await findByTestId('updates-list', 120_000);
    await until('document.querySelectorAll(\'[data-testid="updates-list"] .nuiget-row-option\').length > 0', 'an update row', 120_000);
}

/** Types a search and submits it with Enter (a Browse search, UX-P3.2). */
async function searchWithEnter(text: string): Promise<void> {
    await typeInSearch(text);
    await (await findByTestId('search-input')).sendKeys(Key.ENTER);
}

/**
 * Types into the main search box through `typeHeld`, which reads the box back and retypes with a `[typed]` line: run 43884327577 lost
 * the N of Newtonsoft.Json in one sendKeys and the search answered nothing (UX-P3.fix-20).
 */
async function typeInSearch(text: string, what = 'main search'): Promise<void> {
    const search = await findByTestId('search-input', 30_000);
    await typeHeld(search, text, what);
}

/** The details header's version select holds its live list and no versions error: a held details cell shoots the header too (UX-P5.fix-38). */
const VERSIONS_LISTED = '(() => { const select = document.querySelector(\'[data-testid="version-selector"]\'); return select !== null && !select.disabled && select.options.length > 1 && document.querySelector(\'[data-testid="details-header"] [role="alert"]\') === null; })()';

/** Makes a row current and waits for its selection in the details panel only: a held cell withholds what `currentDetails` waits for (UX-P3.10). */
async function selectRow(rowTestId: string): Promise<void> {
    await (await optionOf(rowTestId)).click();
    const id = rowTestId.replace(/^package-row-/, '');
    await poll(async () => (((await (await findByTestId('package-details-panel', 30_000)).getAttribute('textContent')) ?? '').toLowerCase().includes(id) ? true : undefined), `${id} in the details panel`, 30_000);
}

async function currentDetails(rowTestId: string): Promise<void> {
    await (await optionOf(rowTestId)).click();
    const id = rowTestId.replace(/^package-row-/, '');
    await poll(async () => (((await (await findByTestId('package-details-panel', 30_000)).getAttribute('textContent')) ?? '').toLowerCase().includes(id) ? true : undefined), `${id} in the details panel`, 30_000);
    await findByTestId('version-selector', 30_000);
    await liveWait('details', 'the details\' Dependencies', () => waitForText('package-details-panel', 'Dependencies', 60_000));
}

/** The rows under the Transitive group row, its last level-1 group (UX-P2.1e). */
const TRANSITIVE_ROWS = '[data-testid="group-row-transitive"] ~ .nuiget-row:not([data-row-kind="group"]) .nuiget-row-option';

async function expandTransitive(): Promise<void> {
    // The tree is virtualized: at its end, with the group still collapsed, the last direct rows sit above the group row,
    // and expanding grows the content below this offset (PF-2's picture).
    await findByTestId('installed-list', 60_000);
    await poll(async () => {
        await script<void>('document.querySelector(\'[data-testid="installed-list"]\').scrollTop = 1e9;');
        return (await driverOf().findElements(By.css('[data-testid="section-header-transitive"]'))).length > 0 ? true : undefined;
    }, 'the Transitive group row at the end of the list', 60_000);
    const header = await findByTestId('section-header-transitive', 60_000);
    await header.click();
    await until('document.querySelector(\'[data-testid="group-row-transitive"] [role="treeitem"]\').getAttribute("aria-expanded") === "true"', 'the Transitive group open', 10_000);
    const listed = await poll(async () => {
        if ((await driverOf().findElements(By.css('[data-testid="transitive-restore-banner"]'))).length > 0) {
            return 'banner';
        }
        return (await driverOf().findElements(By.css(TRANSITIVE_ROWS))).length > 0 ? 'rows' : undefined;
    }, 'the transitive rows', 120_000);
    if (listed === 'banner') {
        // The dense workspace is restored by the UI job; a restore from the suite would write its obj folders.
        notReachable('the transitive section offers Restore: the dense workspace was not restored');
    }
}

/** Ctrl/Cmd+click toggles a row into the bulk selection without making it the current row. */
async function toggleIntoSelection(rowTestId: string): Promise<void> {
    const option = await optionOf(rowTestId);
    await driverOf().actions().keyDown(MODIFIER).click(option).keyUp(MODIFIER).perform();
    await poll(async () => ((await option.getAttribute('aria-selected')) === 'true' ? true : undefined), `${rowTestId} selected`, 10_000);
}

// ---- the side bar --------------------------------------------------------------------------------------------------

async function sidebarSections(): Promise<void> {
    // The side bar follows the session: Gateway is chosen in the main panel.
    await freshMainPanel();
    await chooseFixtureProject('Gateway.csproj');
    await leaveWebview();
    await openSidebarView();
    await enterSidebarWebview();
    // A box left filled by a state that could not leave (a reach that timed out) would hide a pane: start from an empty box.
    const box = await findByTestId('sidebar-search-input', 60_000);
    if ((await box.getAttribute('value')) !== '') {
        await box.sendKeys(Key.chord(MODIFIER, 'a'), Key.BACK_SPACE);
    }
    await findByTestId('sidebar-installed-list', 120_000);
    await findByTestId('package-row-serilog', 120_000);
    await poll(async () => ((await driverOf().findElements(By.css('[data-testid="sidebar-updates-list"] .nuiget-row-option'))).length > 0 ? true : undefined), 'an update row in the sidebar', 120_000);
    await parkSidebarPointer();
}

/**
 * Rests the pointer in the search row's start padding, inside the side bar but off both lists: a shot's composition never
 * depends on where a sash drag left the cursor (UX-P3.7a, design-advisor ruling DO 5). Moving to the window's corner leaves
 * the webview's last :hover in place.
 */
async function parkSidebarPointer(): Promise<void> {
    const input = await findByTestId('sidebar-search-input', 30_000);
    const { width } = await input.getRect();
    await driverOf().actions().move({ origin: input, x: -Math.ceil(width / 2) - 3, y: 0 }).perform();
    await until('document.querySelector(\'.nuiget-sidebar .nuiget-row-option:hover\') === null', 'no sidebar row under the pointer', 10_000);
}

/**
 * Rests the pointer in the main header's start inset, at the title's centre line: no control, no title attribute and no hover
 * rule there, so a non-hover main state is measured with nothing under the pointer (UX-P3.fix-18, design-advisor ruling of
 * 2026-11-16: a tab left under the pointer read the hover colour on DS-COLOR-4). Moving to the window's corner leaves the
 * webview's last :hover in place.
 */
async function parkMainPointer(): Promise<void> {
    await enterMainWebview();
    const title = await driverOf().findElement(By.css('[data-testid="main-header"] .nuiget-main-title'));
    const { width } = await title.getRect();
    await driverOf().actions().move({ origin: title, x: -Math.ceil(width / 2) - 8, y: 0 }).perform();
    await until('document.querySelector(\'[role="tab"]:hover, .nuiget-row-option:hover, button:hover\') === null', 'nothing of the main panel under the pointer', 10_000);
}

/**
 * The side bar with Gateway selected and `text` typed and submitted with Enter in its box: a Browse search whose results
 * take the place of the sections (UX-P3.8). The box's own debounced search may have gone first; Enter asks again at once.
 */
async function sidebarSearchWithEnter(text: string, state: string): Promise<void> {
    await sidebarSections();
    const search = await findByTestId('sidebar-search-input', 30_000);
    await typeHeld(search, text, state);
    await search.sendKeys(Key.ENTER);
}

/**
 * Types `text` over the box's selected text, never emptying it, and reads it back as `typeHeld` does: an emptied box drops the
 * rows a new text keeps (UX-P5.9b, X74), so the kept cells cannot go through `typeHeld`.
 */
async function typeOver(box: Awaited<ReturnType<typeof findByTestId>>, text: string, what: string): Promise<void> {
    const modifier = process.platform === 'darwin' ? Key.COMMAND : Key.CONTROL;
    const type = async (): Promise<void> => {
        await box.click();
        await box.sendKeys(Key.chord(modifier, 'a'), text);
    };
    await type();
    await poll(async () => {
        const value = await box.getAttribute('value');
        if (value === text) {
            return true;
        }
        console.warn(`[typed] ${what}: the box read "${value}", retyped`);
        await type();
        throw new Error(`the box read "${value}" instead of "${text}"`);
    }, `the box to read "${text}" (${what})`, 10_000);
}

/** Chooses a project in the main panel and returns to the side bar, which follows the session. */
async function sidebarChooses(file: string): Promise<void> {
    await leaveWebview();
    await enterMainWebview();
    await chooseFixtureProject(file);
    await leaveWebview();
    await enterSidebarWebview();
}

/** Ends a sidebar cell's held rewrite and puts Gateway back in the main panel (UX-P3.10). */
async function leaveSidebarHold(): Promise<void> {
    await enterSidebarWebview();
    await endHold();
    await leaveWebview();
    await enterMainWebview();
    await chooseFixtureProject('Gateway.csproj');
}

/** Clears the sidebar box after a Browse cell, the hold ended first: the two sections come back (UX-P3.8). */
async function leaveSidebarSearch(): Promise<void> {
    await enterSidebarWebview();
    const search = await findByTestId('sidebar-search-input', 30_000);
    await search.sendKeys(Key.chord(MODIFIER, 'a'), Key.BACK_SPACE);
    await findByTestId('sidebar-installed-list', 60_000);
    await parkSidebarPointer();
}

/** The Serilog search of the sidebar's Browse cells: its installed row and a row that can be installed (UX-P3.8, SB9). */
// A badge with a title reads its label first and the title in a visually hidden span: the label is the first text node.
const SIDEBAR_SERILOG_LISTED = 'document.querySelector(\'[data-testid="sidebar-browse-list"] [data-testid="package-row-serilog"] .nuiget-badge\')?.firstChild?.textContent === "Installed" && document.querySelector(\'[data-testid="sidebar-browse-list"] [data-testid="row-action-install"]\') !== null && document.querySelector(\'[data-testid="sidebar-browse-list"]\')?.getAttribute("aria-busy") !== "true"';

// ---- the states ------------------------------------------------------------------------------------------------------

interface Reach {
    /** Brings the surface to the state and waits for its readiness predicate. */
    reach: () => Promise<void>;
    /**
     * A JS predicate, true when every truth the state's hard rules read holds at once; polled again inside `measure()` before
     * the collector reads (UX-P3.1b, architecture-advisor ruling on run 42263438578). A function, since the module's later
     * constants (`UNSETTLED`) are not initialised when this table is.
     */
    settled?: () => string;
    /** A page script naming what does not hold yet, printed when `settled` times out (UX-P4.fix-23); else the list's leaf facts. */
    settledFacts?: () => string;
    /** Leaves the state after the capture (closes a dialog, clears a search); nothing is confirmed. */
    leave?: () => Promise<void>;
}

/** The transitive header is not revalidating: its insets are measured on a still header (UX-P0.15 DO 5; UX-P0.fix-2). */
const TRANSITIVE_HEADER_STILL = 'document.querySelector(\'[data-testid="section-header-transitive"]\')?.querySelector(\'.nuiget-spinner\') === null';

/**
 * The Transitive group row settled: present, its count a number, no spinner. "No spinner" alone also holds before the
 * transitive request has started, and a shot then shows the row without its badges (UX-P2.fix-7, dispatch 42092022943).
 */
const TRANSITIVE_GROUP_SETTLED = '(() => { const row = document.querySelector(\'[data-testid="group-row-transitive"]\'); return row !== null && /^\\d+$/.test(row.querySelector(".nuiget-badge--count")?.textContent ?? "") && row.querySelector(".nuiget-spinner") === null; })()';

/** No CSS transition runs in the webview: a measurement reads a still subject (the chevron rotates for 100 ms; UX-P0.fix-4). */
const NO_RUNNING_TRANSITION = 'document.getAnimations().every(animation => !(animation instanceof CSSTransition) || animation.playState !== "running")';

/** Opens the sources dialog from the header's gear and waits for its listed, settled rows (UX-P3.6). */
const openSources = async (): Promise<void> => {
    await clickVisible('source-settings');
    await until('document.querySelector(\'[data-testid="source-row-nuget.org"]\') !== null && document.querySelector(\'[data-testid="source-settings-list"]\')?.getAttribute("aria-busy") !== "true"', 'the sources dialog with its rows', 60_000);
};

/** Closes the sources dialog with Escape on the focused element. */
const closeSources = async (): Promise<void> => {
    await driverOf().switchTo().activeElement().sendKeys(Key.ESCAPE);
    await waitForTestIdGone('source-settings-modal', 10_000);
};

const cancelDialog = async (): Promise<void> => {
    await (await findByTestId('confirm-dialog-cancel', 10_000)).click();
    await waitForTestIdGone('confirm-dialog', 10_000);
};

/** Utility's own packages: a row of one of them is a row of the project the Provisional cells choose (as perf.ts's UTILITY_ROW). */
const UTILITY_IDS = ['system.commandline', 'spectre.console', 'csvhelper', 'yamldotnet', 'nodatime'];
/** The answer-only hold passed a chunk of the request whose answer it holds (UX-P4.fix-23, architecture-advisor ruling). */
const CHUNK_PASSED = 'window.__nuigetHold !== undefined && window.__nuigetHold.held.some(d => d.kind === "response" && window.__nuigetHold.passed.includes(d.id))';
/**
 * The main panel's first provisional list (UX-P4.fix-23, design-advisor ruling DO 2): the first load's bar, the list busy, a row of
 * Utility, the Provisional badge, no skeleton, the authors of every comfortable row whose version is concrete (a pattern version
 * has none to ask metadata for until the answer: ADR-009 d.1, design-advisor follow-up 1), the Updates tab's count, the Transitive
 * group row at rest, and the answer still held.
 */
const MAIN_PROVISIONAL_CLAUSES: ReadonlyArray<readonly [string, string]> = [
    ['bar', 'document.querySelector(\'[data-testid="installed-progress"]\')?.getAttribute("aria-label") === "Loading installed packages"'],
    ['list busy', 'document.querySelector(\'[data-testid="installed-list"]\')?.getAttribute("aria-busy") === "true"'],
    ['utility row', installedRowOf(UTILITY_IDS)],
    ['badge', 'document.querySelector(\'[data-testid="installed-provisional"]\') !== null'],
    ['no skeleton', 'document.querySelectorAll(".nuiget-skeleton-row").length === 0'],
    ['authors', '(() => { const rows = [...document.querySelectorAll(\'[data-testid="installed-list"] .nuiget-row--comfortable:not([data-row-kind])\')].filter(row => /^[0-9]+(\\.[0-9]+)*([-+][0-9A-Za-z.+-]+)?$/.test((row.querySelector(".nuiget-row-version")?.textContent ?? "").trim())); return rows.length > 0 && rows.every(row => row.querySelector(".nuiget-row-authors") !== null); })()'],
    ['updates count', '/[0-9]/.test(document.querySelector(\'[data-testid="updates-tab"]\')?.textContent ?? "")'],
    ['transitive at rest', 'document.querySelector(\'[data-testid="group-row-transitive"] .nuiget-spinner\') === null'],
    ['chunk passed, answer held', CHUNK_PASSED],
];
/**
 * The side bar's first provisional list (design-advisor ruling DO 3): the pane's first-load bar, the list busy, a row of Utility,
 * the Provisional badge, the header spinner and its count, no skeleton, and the answer still held.
 */
const SIDEBAR_PROVISIONAL_CLAUSES: ReadonlyArray<readonly [string, string]> = [
    ['bar', 'document.querySelector(\'[data-testid="sidebar-installed-progress"]\')?.getAttribute("aria-label") === "Loading installed packages"'],
    ['list busy', 'document.querySelector(\'[data-testid="sidebar-installed-list"]\')?.getAttribute("aria-busy") === "true"'],
    ['utility row', `[...document.querySelectorAll('[data-testid="sidebar-installed-list"] [data-testid^="package-row-"]')].some(row => ${JSON.stringify(UTILITY_IDS)}.includes(row.dataset.testid.slice('package-row-'.length)))`],
    ['badge', 'document.querySelector(\'[data-testid="sidebar-installed-provisional"]\') !== null'],
    ['header spinner', 'document.querySelector(\'[data-testid="section-header-installed"] .nuiget-spinner\') !== null'],
    ['header count', '/^[0-9]+$/.test(document.querySelector(\'[data-testid="section-box-installed"] .nuiget-badge--count\')?.textContent ?? "")'],
    ['no skeleton', 'document.querySelectorAll(".nuiget-sidebar .nuiget-skeleton-row").length === 0'],
    ['chunk passed, answer held', CHUNK_PASSED],
];

/** The answer-only hold of `search/query` passed a `found` chunk of the request whose answer it holds; a `metadata` chunk does not count (UX-P5.9a). */
const FOUND_PASSED = 'window.__nuigetHold !== undefined && window.__nuigetHold.held.some(d => d.kind === "response" && window.__nuigetHold.found.includes(d.id))';
/**
 * A first search's rows under its bar (UX-P5.9a, design-advisor ruling DO 5): the bar named "Searching" (the clause that tells first
 * rows from a revalidation), the list busy, a row, no skeleton, banner or error, no current row in the main panel, and the `found`
 * chunk passed while the answer is held.
 */
const browseProvisionalClauses = (prefix: '' | 'sidebar-'): ReadonlyArray<readonly [string, string]> => [
    ['bar', `document.querySelector('[data-testid="${prefix}browse-progress"]')?.getAttribute("aria-label") === "Searching"`],
    ['list busy', `document.querySelector('[data-testid="${prefix}browse-list"]')?.getAttribute("aria-busy") === "true"`],
    ['rows', `document.querySelector('[data-testid="${prefix}browse-list"] .nuiget-row-option') !== null`],
    ['no skeleton', 'document.querySelectorAll(".nuiget-skeleton-row").length === 0'],
    ['no banner or error', prefix === '' ? 'document.querySelector(\'[data-testid="browse-unavailable-banner"]\') === null && document.querySelector(\'[data-testid="browse-error"]\') === null' : 'document.querySelector(\'[data-testid="sidebar-browse-unavailable"]\') === null && document.querySelector(\'[data-testid="sidebar-browse-error"]\') === null'],
    ...(prefix === '' ? [['no current row', 'document.querySelector(\'[data-testid="browse-list"] [aria-current="true"]\') === null'] as const] : []),
    ['found passed, answer held', FOUND_PASSED],
];
const MAIN_BROWSE_PROVISIONAL_CLAUSES = browseProvisionalClauses('');
/**
 * A new text over the last answered rows (UX-P5.9b, design-advisor opening ruling DO 7): "Serilog" answered, then "Newtonsoft.Json"
 * asked with its answer held: the bar named "Searching", the list busy and still labelled for Serilog, the box holding the new text,
 * no skeleton or banner.
 */
const MAIN_BROWSE_KEPT_CLAUSES: ReadonlyArray<readonly [string, string]> = [
    ['bar', `document.querySelector('[data-testid="browse-progress"]')?.getAttribute("aria-label") === "Searching"`],
    ['list busy', `document.querySelector('[data-testid="browse-list"]')?.getAttribute("aria-busy") === "true"`],
    ['list label names the kept text', `document.querySelector('[data-testid="browse-list"]')?.getAttribute("aria-label") === "Search results for Serilog"`],
    ['box holds the new text', `document.querySelector('[data-testid="search-input"]')?.value === "Newtonsoft.Json"`],
    ['no skeleton', 'document.querySelectorAll(".nuiget-skeleton-row").length === 0'],
    ['no banner', 'document.querySelector(\'[data-testid="browse-unavailable-banner"]\') === null && document.querySelector(\'[data-testid="browse-error"]\') === null'],
    ['answer held', 'window.__nuigetHold !== undefined && window.__nuigetHold.held.some(d => d.kind === "response")'],
];
const SIDEBAR_BROWSE_KEPT_CLAUSES: ReadonlyArray<readonly [string, string]> = [
    ['bar', `document.querySelector('[data-testid="sidebar-browse-progress"]')?.getAttribute("aria-label") === "Searching"`],
    ['list busy', `document.querySelector('[data-testid="sidebar-browse-list"]')?.getAttribute("aria-busy") === "true"`],
    ['list label names the kept text', `document.querySelector('[data-testid="sidebar-browse-list"]')?.getAttribute("aria-label") === "Search results for Serilog"`],
    ['box holds the new text', `document.querySelector('[data-testid="sidebar-search-input"]')?.value === "Newtonsoft.Json"`],
    ['no skeleton', 'document.querySelectorAll(".nuiget-skeleton-row").length === 0'],
    ['no banner', 'document.querySelector(\'[data-testid="sidebar-browse-unavailable"]\') === null && document.querySelector(\'[data-testid="sidebar-browse-error"]\') === null'],
    ['answer held', 'window.__nuigetHold !== undefined && window.__nuigetHold.held.some(d => d.kind === "response")'],
];
const SIDEBAR_BROWSE_PROVISIONAL_CLAUSES = browseProvisionalClauses('sidebar-');
/** A Browse list answered: its bar gone and the list no longer busy, so first rows are never read as the answer (UX-P5.9a, architecture DO 6). */
const BROWSE_ANSWERED = 'document.querySelector(\'[data-testid="browse-progress"]\') === null && document.querySelector(\'[data-testid="browse-list"]\')?.getAttribute("aria-busy") !== "true"';
const SIDEBAR_BROWSE_ANSWERED = 'document.querySelector(\'[data-testid="sidebar-browse-progress"]\') === null && document.querySelector(\'[data-testid="sidebar-browse-list"]\')?.getAttribute("aria-busy") !== "true"';

/** All clauses at once, as one predicate. */
const allOf = (clauses: ReadonlyArray<readonly [string, string]>): string => clauses.map(([, clause]) => `(${clause})`).join(' && ');
/** A page script naming the clauses that do not hold, for the `[reach]` line of a timed-out wait. */
const failingOf = (clauses: ReadonlyArray<readonly [string, string]>): string => `return [${clauses.map(([name, clause]) => `(${clause}) ? null : ${JSON.stringify(name)}`).join(', ')}].filter(name => name !== null).join(', ') || 'none';`;
const MAIN_PROVISIONAL = allOf(MAIN_PROVISIONAL_CLAUSES);
const SIDEBAR_PROVISIONAL = allOf(SIDEBAR_PROVISIONAL_CLAUSES);
const MAIN_BROWSE_PROVISIONAL = allOf(MAIN_BROWSE_PROVISIONAL_CLAUSES);
const SIDEBAR_BROWSE_PROVISIONAL = allOf(SIDEBAR_BROWSE_PROVISIONAL_CLAUSES);
const MAIN_BROWSE_KEPT = allOf(MAIN_BROWSE_KEPT_CLAUSES);
const SIDEBAR_BROWSE_KEPT = allOf(SIDEBAR_BROWSE_KEPT_CLAUSES);

/** The states whose subject is the pointer: the shot leaves it where it is. */
const HOVER_STATES = ['main-installed-hover', 'main-installed-hover-current', 'main-installed-toolbar-hover', 'main-installed-refresh-hover', 'main-updates-hover', 'main-browse-hover', 'main-browse-hover-install', 'sidebar-hover', 'sidebar-browse-hover'];

const REACH: Record<string, Reach> = {
    'main-installed-single': { reach: gatewayInstalled },
    // UX-P4.10 (design-advisor ruling DO 8): the same reach, at window.zoomLevel 2, run by the zoom describe alone.
    'main-installed-zoom2-800px': { reach: gatewayInstalled },
    'main-installed-loading': {
        reach: async () => {
            await gatewayInstalled();
            await holdRequest('installed/get');
            await chooseFixtureProject('Utility.csproj');
            await until('document.querySelector(\'[data-testid="installed-progress"]\') !== null && document.querySelectorAll(".nuiget-skeleton-row").length === 3 && document.querySelector(\'[data-testid="installed-list"] .nuiget-row-option\') === null', 'the bar and the skeleton with no row');
        },
        leave: () => releaseHeld('main-installed-loading'),
    },
    'main-installed-revalidating': {
        reach: async () => {
            await gatewayInstalled();
            await holdRequest('installed/get');
            await clickVisible('refresh-button');
            await until('document.querySelector(\'[data-testid="installed-progress"]\') !== null && document.querySelector(\'[data-testid="installed-list"]\').getAttribute("aria-busy") === "true" && document.querySelector(\'[data-testid="installed-list"] .nuiget-row-option\') !== null && document.querySelector(\'[data-testid="refresh-button"] svg[data-codicon="loading"]\') === null', 'the rows under the bar, the list busy');
        },
        leave: () => releaseHeld('main-installed-revalidating'),
    },
    'main-installed-provisional': {
        reach: async () => {
            // A fresh computation of Utility (UX-P4.fix-23, architecture-advisor ruling DO 2): Refresh on Gateway, proven and
            // settled, then the answer-only hold and the project change, whose provisional chunk shows as the first list.
            await gatewayInstalled();
            await holdRequest('installed/get');
            await clickVisible('refresh-button');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'Gateway\'s refreshed answer');
            await releaseHeld('main-installed-provisional (refresh)');
            await poll(async () => ((await script<string>(UNSETTLED)) === '' ? true : undefined), 'the rendered rows\' authors and the tab counts', 120_000);
            await holdRequest('installed/get', 'answer');
            await chooseFixtureProject('Utility.csproj');
            await until(CHUNK_PASSED, 'Utility\'s chunk passed and its answer held', 120_000);
            await settleOrReport('main-installed-provisional', `return ${MAIN_PROVISIONAL};`, failingOf(MAIN_PROVISIONAL_CLAUSES));
        },
        settled: () => `return ${MAIN_PROVISIONAL};`,
        settledFacts: () => failingOf(MAIN_PROVISIONAL_CLAUSES),
        leave: () => releaseHeld('main-installed-provisional'),
    },
    'main-installed-empty': {
        reach: async () => {
            await chooseFixtureProject('Empty.csproj');
            await holdTab('installed-tab', 'document.querySelector(\'[data-testid="installed-empty"]\')?.textContent.includes("No packages installed.") === true', 'main-installed-empty', 'the empty state');
            await until('document.querySelector(\'[data-testid="installed-empty"]\')?.textContent.includes("No packages installed.") === true', 'the empty state');
            await until(TRANSITIVE_GROUP_SETTLED, 'the Transitive group settled (count, no spinner)', 60_000);
        },
    },
    'main-installed-error': {
        reach: async () => {
            await gatewayInstalled();
            await holdRequest('installed/get');
            await chooseFixtureProject('Utility.csproj');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer');
            await failHeld('main-installed-error', 'The project file could not be read.');
            await until('document.querySelector(\'[data-testid="installed-error"] button\') !== null', 'the inline error with Retry');
            // The Updates tab's count for Utility comes from `updates/get`, not held here and answered by the feeds; the shot waited
            // only for the inline error and lost that race on 3 of 32 ui runs (UX-P3.2 fix-forward, runs 42292613923 and 42301793109).
            await until('/[0-9]/.test(document.querySelector(\'[data-testid="updates-tab"]\')?.textContent ?? "")', 'the Updates tab\'s count');
        },
        leave: endHold,
    },
    'main-installed-unresolved': {
        reach: async () => {
            await chooseFixtureProject('Unresolved.csproj');
            await holdTab('installed-tab', 'document.querySelector(\'[data-testid="package-row-serilog"] .nuiget-row-option\')?.getAttribute("aria-disabled") === "true" && document.querySelector(\'[data-testid="package-row-serilog"] .nuiget-row-version\')?.textContent === "unresolved"', 'main-installed-unresolved', 'the unresolved row');
            await until('document.querySelector(\'[data-testid="package-row-serilog"] .nuiget-row-option\')?.getAttribute("aria-disabled") === "true" && document.querySelector(\'[data-testid="package-row-serilog"] .nuiget-row-version\')?.textContent === "unresolved"', 'the unresolved row');
            await until('document.querySelector(\'[data-testid="package-row-newtonsoft.json"] .nuiget-row-authors\') !== null', 'the other row\'s authors');
            // The Updates tab's count comes from `updates/get`, answered by the feeds after the list: the shot preceded it on run
            // 47528170680 (266 px, the badge) and followed it on 47540037350 (0 px). The reach waits for it, as
            // `main-installed-error`'s does since UX-P3.2 (UX-P7.fix-2; UX-P7.fix-1's note, design follow-up 1 DO 3).
            await until('/[0-9]/.test(document.querySelector(\'[data-testid="updates-tab"]\')?.textContent ?? "")', 'the Updates tab\'s count');
        },
    },
    'main-installed-all': {
        reach: async () => {
            await chooseFixtureProject(ALL_PROJECTS);
            await holdTab('installed-tab', '/\\d/.test(document.querySelector(\'[data-testid="installed-tab"]\').textContent) && Number(document.querySelector(\'[data-testid^="group-row-"] [role="treeitem"]\')?.getAttribute("aria-setsize")) >= 3', 'main-installed-all', 'the settled fan-out');
            // The tree is virtualized: the fan-out settled is the tab's count, shown once every project answered, and the
            // level-1 groups in the tree, the two folders and Transitive (UX-P2.1e).
            await until('/\\d/.test(document.querySelector(\'[data-testid="installed-tab"]\').textContent) && Number(document.querySelector(\'[data-testid^="group-row-"] [role="treeitem"]\')?.getAttribute("aria-setsize")) >= 3', 'the settled fan-out');
            // UX-P0.fix-2 (P0 phase review, design-2): the settled data before the shot, P0.23's predicate (its goldens show it).
            // The window is pinned at the Tools folder so both looks compose the same and the leaf is rendered (UX-P2.8b follow-up).
            await scrollListTo('installed-list', 'group-row-folder-tools');
            // The suite's data budget: the leaf renders when the Unsupported chunk has answered through the fan-out (macOS Intel, dispatch 41310624224).
            // UX-P2.fix-6: the pin is renewed on every probe; rows above the folder that grow as their data arrives move it
            // past the rendered window between a single pin and the leaf (the light-theme cell, floor and macOS lanes).
            // UX-P3.1b: every truth on one probe (the pin, the three markers, nothing unsettled), re-checked before the collector.
            await settleAndPrint('main-installed-all', INSTALLED_ALL_SETTLED());
        },
        settled: () => INSTALLED_ALL_SETTLED(),
    },
    'main-installed-unsupported': {
        reach: async () => {
            await chooseFixtureProject('Unsupported.csproj');
            await holdTab('installed-tab', 'document.querySelector(\'[data-testid="installed-list"]\') !== null', 'main-installed-unsupported', 'the Installed list');
            await installedListAtTop();
            await findByTestId('package-row-polly', 120_000);
            await until('document.querySelector(\'[data-testid="installed-unsupported"]\') !== null', 'the Unsupported banner');
            await until('document.querySelector(\'[data-testid="installed-provisional"]\') !== null', 'the provisional badge');
            await until('(() => { const row = document.querySelector(\'[data-testid="group-row-transitive"]\'); return row === null || (/^\\d+$/.test(row.querySelector(".nuiget-badge--count")?.textContent ?? "") && row.querySelector(".nuiget-spinner") === null); })()', 'the transitive section settled (count, no spinner)', 60_000);
        },
    },
    'main-installed-cpm': {
        reach: async () => {
            await chooseFixtureProject('Catalog.csproj');
            await holdTab('installed-tab', 'document.querySelector(\'[data-testid="installed-list"]\') !== null', 'main-installed-cpm', 'the Installed list');
            await installedListAtTop();
            await findByTestId('package-row-mapster', 120_000);
            await until('(() => { const row = document.querySelector(\'[data-testid="group-row-transitive"]\'); return row === null || (/^\\d+$/.test(row.querySelector(".nuiget-badge--count")?.textContent ?? "") && row.querySelector(".nuiget-spinner") === null); })()', 'the transitive section settled (count, no spinner)', 60_000);
        },
    },
    'main-installed-details': {
        reach: async () => {
            await gatewayInstalled();
            // Newtonsoft.Json sorts past the fold: the list is scrolled to its end, the row current there (UX-P3.fix-1).
            await scrollListTo('installed-list', 'package-row-newtonsoft.json');
            await currentDetails('package-row-newtonsoft.json');
        },
    },
    'main-installed-filter': {
        reach: async () => {
            await gatewayInstalled();
            await typeInSearch('@installed Microsoft.Extensions');
            await until('(() => { const ids = [...document.querySelectorAll(\'[data-testid="installed-list"] [data-testid^="package-row-"]\')].map(row => row.dataset.testid); return ids.length >= 3 && ids.every(id => id.startsWith("package-row-microsoft.extensions.")); })()', 'only Microsoft.Extensions rows in the list', 30_000);
        },
    },
    'main-installed-filter-nomatch': {
        reach: async () => {
            await gatewayInstalled();
            await typeInSearch('@installed zz-no-such-package');
            await until('document.querySelectorAll(\'[data-testid="installed-list"] .nuiget-row-option\').length === 0 && document.body.textContent.includes("No installed package matches")', 'the no-match text and no option', 30_000);
        },
    },
    // UX-P5.1a (design-advisor ruling DO 9): a predicate that does not hold is `not reachable`, never a retry or a Refresh.
    'main-installed-vulnerable-unavailable': {
        reach: async () => {
            await chooseFixtureProject('Unresolved.csproj');
            await holdTab('installed-tab', 'document.querySelector(\'[data-testid="package-row-serilog"]\') !== null', 'the Unresolved list', 'the Installed list');
            await typeInSearch('@vulnerable');
            await until('document.querySelector(\'[data-testid="installed-vulnerable-unavailable-banner"]\') !== null && document.querySelector(\'[data-testid="installed-empty"]\') === null && !document.querySelector(\'[data-testid="installed-tab"]\').hasAttribute("data-pending")', 'the vulnerability banner, no empty sentence, the tab settled', 120_000);
        },
    },
    // UX-P5.1a push 3b (design-advisor ruling for push 3b, DO 8): a predicate that does not hold is `not reachable`, never a retry.
    'main-installed-all-vulnerable-unavailable': {
        reach: async () => {
            await chooseFixtureProject(ALL_PROJECTS);
            await holdTab('installed-tab', 'document.querySelector(\'[data-testid="installed-list"]\') !== null', 'the All Projects list', 'the Installed list');
            await typeInSearch('@vulnerable');
            await installedListAtTop();
            await until('(() => { const options = [...document.querySelectorAll(\'[data-testid="installed-list"] .nuiget-row-option\')].filter(option => !option.closest(\'[data-row-kind]\')); const aggregate = document.querySelector(\'[data-testid="section-box-transitive"]\'); return document.querySelector(\'[data-testid="installed-vulnerable-unavailable-banner"]\') !== null && document.querySelector(\'[data-testid="installed-empty"]\') === null && !document.querySelector(\'[data-testid="installed-tab"]\').hasAttribute("data-pending") && options.length >= 1 && options.every(option => option.querySelector(\'[data-testid="row-vulnerability"]\') !== null) && aggregate !== null && /[0-9]/.test(aggregate.textContent || ""); })()', 'the banner, the vulnerable rows, the aggregate count, the tab settled', 120_000);
            await printVulnerabilityBadges();
        },
    },
    'main-installed-vulnerable': {
        reach: async () => {
            await gatewayInstalled();
            await typeInSearch('@vulnerable');
            await until('(() => { const options = [...document.querySelectorAll(\'[data-testid="installed-list"] .nuiget-row-option\')].filter(option => !option.closest(\'[data-row-kind]\')); return options.length >= 1 && options.every(option => option.querySelector(\'[data-testid="row-vulnerability"]\') !== null) && document.querySelector(\'[data-testid="installed-vulnerable-unavailable-banner"]\') === null && !document.querySelector(\'[data-testid="installed-tab"]\').hasAttribute("data-pending"); })()', 'the vulnerable rows, no banner, the tab settled', 120_000);
            await printVulnerabilityBadges();
        },
    },
    'main-installed-hover': {
        reach: async () => {
            await gatewayInstalled();
            // Serilog sorts past the fold: the list is scrolled to it, never by the pointer (UX-P3.fix-1).
            await scrollListTo('installed-list', 'package-row-serilog');
            const option = await optionOf('package-row-serilog');
            await driverOf().actions().move({ origin: option }).perform();
            await until('document.querySelector(\'[data-testid="package-row-serilog"] .nuiget-row-option\').matches(":hover")', 'the Serilog row under the pointer', 10_000);
        },
    },
    'main-installed-hover-current': {
        reach: async () => {
            await gatewayInstalled();
            await scrollListTo('installed-list', 'package-row-newtonsoft.json');
            await currentDetails('package-row-newtonsoft.json');
            const option = await optionOf('package-row-newtonsoft.json');
            await driverOf().actions().move({ origin: option }).perform();
            await until('document.querySelector(\'[data-testid="package-row-newtonsoft.json"] .nuiget-row-option\').matches(":hover")', 'the current row under the pointer', 10_000);
        },
    },
    'main-installed-busy': {
        reach: async () => {
            await gatewayInstalled();
            await markBusy('main-installed-busy', MAIN_BUSY_ROWS);
            await until([
                ...busyRowHolds('package-row-fluentvalidation', 'Uninstalling'),
                ...busyRowHolds('package-row-humanizer.core', 'Queued'),
                'document.querySelectorAll(\'[data-testid="installed-list"] .nuiget-row--busy\').length === 2',
                'document.querySelector(\'[data-testid="installed-list"] [aria-current="true"]\') === null',
                'document.querySelector(\'[data-testid="installed-list"]\').scrollTop === 0',
            ].join(' && '), 'the FluentValidation row Uninstalling and the Humanizer.Core row Queued, each with its spinner in the action slot, no row current, the list at its top');
        },
        leave: () => clearBusy('main-installed-busy', MAIN_BUSY_ROWS),
    },
    'main-installed-toolbar-hover': {
        reach: async () => {
            await gatewayInstalled();
            await driverOf().actions().move({ origin: await findByTestId('select-all-button', 30_000) }).perform();
            await until('document.querySelector(\'[data-testid="select-all-button"]\').matches(":hover")', 'the Select all button under the pointer', 10_000);
        },
    },
    'main-installed-refresh-hover': {
        reach: async () => {
            await gatewayInstalled();
            await driverOf().actions().move({ origin: await findByTestId('refresh-button', 30_000) }).perform();
            await until('document.querySelector(\'[data-testid="refresh-button"]\').matches(":hover")', 'the Refresh button under the pointer', 10_000);
        },
    },
    'main-installed-focus': {
        reach: async () => {
            await gatewayInstalled();
            const search = await findByTestId('search-input', 30_000);
            await search.click();
            await poll(async () => {
                if (await script<boolean>('const active = document.activeElement; return active !== null && active.closest(\'[data-testid="installed-list"]\') !== null;')) {
                    return true;
                }
                await (await driverOf().switchTo().activeElement()).sendKeys(Key.TAB);
                return undefined;
            }, 'the list reached with Tab', 15_000);
            // The tab stop is the group row: twice keeps the ring on the second package row.
            await (await driverOf().switchTo().activeElement()).sendKeys(Key.ARROW_DOWN);
            await (await driverOf().switchTo().activeElement()).sendKeys(Key.ARROW_DOWN);
            await until('document.activeElement.matches(\'[data-testid="installed-list"] .nuiget-row-option:focus-visible\')', 'a focus-visible option', 10_000);
        },
    },
    'main-installed-unfocused': {
        reach: async () => {
            await gatewayInstalled();
            await scrollListTo('installed-list', 'package-row-serilog');
            await toggleIntoSelection('package-row-serilog');
            await (await findByTestId('search-input', 30_000)).click();
            await until('!document.querySelector(\'[data-testid="installed-list"]\').contains(document.activeElement) && document.querySelector(\'[data-testid="installed-list"] .nuiget-row-option[aria-selected="true"]\') !== null', 'a selected row in an unfocused list', 10_000);
        },
    },
    'main-installed-bulk-dialog': {
        reach: async () => {
            await gatewayInstalled();
            await scrollListTo('installed-list', 'package-row-serilog');
            await toggleIntoSelection('package-row-serilog');
            await (await findByTestId('uninstall-selected-button', 10_000)).click();
            await findByTestId('confirm-dialog', 10_000);
        },
        leave: cancelDialog,
    },
    'main-installed-uninstall-dialog': {
        // The Delete key's confirmation (UX-P4.2a): the option focused by script, no click, so the details stay as in the
        // bulk state; Delete opens the dialog, which is cancelled after the capture, never confirmed, its box never ticked.
        reach: async () => {
            await gatewayInstalled();
            await scrollListTo('installed-list', 'package-row-serilog');
            await script('arguments[0].focus();', await optionOf('package-row-serilog'));
            if (!(await hintHas('installed-list', DELETE_ASKS))) {
                throw new Error(`the Installed hint lacks "${DELETE_ASKS}": a build where Delete uninstalls, not pressed`);
            }
            await press(Key.DELETE);
            await findByTestId('confirm-dialog', 10_000);
            await findByTestId('confirm-dialog-do-not-ask', 10_000);
        },
        leave: cancelDialog,
    },
    'main-transitive-expanded': {
        reach: async () => {
            await gatewayInstalled();
            await expandTransitive();
            await until(TRANSITIVE_HEADER_STILL, 'the transitive header without its spinner', 60_000);
        },
    },
    'main-transitive-details': {
        reach: async () => {
            await gatewayInstalled();
            await expandTransitive();
            const [first] = await driverOf().findElements(By.css(TRANSITIVE_ROWS));
            await first.click();
            await waitForText('transitive-details', 'Required by', 30_000);
            await until(TRANSITIVE_HEADER_STILL, 'the transitive header without its spinner', 60_000);
        },
    },
    'main-updates': { reach: gatewayUpdates },
    // UX-P5.fix-5 (design-advisor opening ruling DO 8): the installed version's badge of an update row (UX-P5.2b). The label is
    // the highest severity (UX-P5.1b); the title names the installed version the lite entry describes (`liteOfInstalled`).
    'main-updates-vulnerable': {
        reach: async () => {
            await gatewayUpdates();
            await scrollListTo('updates-list', 'package-row-newtonsoft.json');
            await poll(async () => ((await script<string>(UNSETTLED)) === '' ? true : undefined), 'the rendered rows\' authors and the tab counts', 120_000);
            await until([
                '(() => { const badge = document.querySelector(\'[data-testid="updates-list"] [data-testid="package-row-newtonsoft.json"] [data-testid="row-vulnerability"]\'); return badge !== null && (badge.firstChild?.textContent || "").trim() !== "" && (badge.querySelector(".nuiget-visually-hidden")?.textContent || "").startsWith("Installed 12.0.1: "); })()',
                'document.querySelector(\'[data-testid="updates-list"] [aria-current="true"]\') === null',
                '!document.querySelector(\'[data-testid="updates-tab"]\').hasAttribute("data-pending")',
            ].join(' && '), 'the Newtonsoft.Json update row with its installed 12.0.1 vulnerability badge, no row current, the Updates tab settled', 120_000);
            await parkMainPointer();
        },
    },
    'main-updates-hover': {
        reach: async () => {
            await gatewayUpdates();
            const [option] = await driverOf().findElements(By.css('[data-testid="updates-list"] .nuiget-row-option'));
            await driverOf().actions().move({ origin: option }).perform();
            await until('document.querySelector(\'[data-testid="updates-list"] .nuiget-row-option:hover\') !== null', 'an update row under the pointer', 10_000);
        },
    },
    'main-updates-update-all-dialog': {
        // The main panel's Update All confirmation (UX-P4.fix-19): a known count and nothing selected ("Update Selected" is a
        // leftover selection, not reachable), then every update listed and the focus on Cancel; cancelled, never confirmed.
        reach: async () => {
            await gatewayUpdates();
            const label = 'document.querySelector(\'[data-testid="update-all-button"]\')';
            await until(`${label} !== null && !${label}.disabled && /^Update All \\(\\d+\\)$/.test(${label}.textContent.trim())`, 'Update All with a known count and no selection', 120_000);
            const count = Number(/\d+/.exec(await script<string>(`return ${label}.textContent.trim();`))?.[0]);
            await (await findByTestId('update-all-button', 10_000)).click();
            await findByTestId('confirm-dialog', 10_000);
            await until(`document.querySelectorAll('[data-testid="confirm-dialog"] .nuiget-dialog-list li').length === ${count} && document.activeElement === document.querySelector('[data-testid="confirm-dialog-cancel"]')`, `${count} listed updates and the focus on Cancel`, 10_000);
        },
        leave: cancelDialog,
    },
    'main-updates-all': {
        reach: async () => {
            await chooseFixtureProject(ALL_PROJECTS);
            await holdTab('updates-tab', '/\\d/.test(document.querySelector(\'[data-testid="updates-tab"]\').textContent) && Number(document.querySelector(\'[data-testid="updates-list"] [data-testid^="group-row-"] [role="treeitem"]\')?.getAttribute("aria-setsize")) >= 2', 'main-updates-all', 'the settled fan-out');
            // The fan-out settled: the tab's count and the level-1 groups, the two workspace folders (UX-P3.1b, as main-installed-all).
            await until('/\\d/.test(document.querySelector(\'[data-testid="updates-tab"]\').textContent) && Number(document.querySelector(\'[data-testid="updates-list"] [data-testid^="group-row-"] [role="treeitem"]\')?.getAttribute("aria-setsize")) >= 2', 'the settled fan-out');
            // The window is pinned at the Tools folder with its markers and nothing unsettled, on one probe (as main-installed-all).
            await settleAndPrint('main-updates-all', UPDATES_ALL_SETTLED(), UPDATES_ALL_FACTS);
        },
        settled: () => UPDATES_ALL_SETTLED(),
    },
    'main-consolidate': {
        // The tab is clicked, never a row (follow-up 1, DO 8): no row current and the details pane empty (UX-P5.3b).
        reach: async () => {
            await chooseFixtureProject(ALL_PROJECTS);
            await holdTab('consolidate-tab', 'document.querySelector(\'[data-testid="consolidate-list"]\') !== null', 'main-consolidate', 'the Consolidate list');
            // The list starts at its top (installedListAtTop's form); the settle only reads it.
            await script<void>('document.querySelector(\'[data-testid="consolidate-list"]\').scrollTop = 0;');
            await settleOrReport('main-consolidate', CONSOLIDATE_SETTLED(), CONSOLIDATE_FACTS);
        },
        settled: () => CONSOLIDATE_SETTLED(),
        settledFacts: () => CONSOLIDATE_FACTS,
    },
    'main-consolidate-details': {
        // The tab settled as `main-consolidate`'s, then the Newtonsoft.Json row pressed, never by position (opening ruling DO 9).
        reach: async () => {
            await REACH['main-consolidate'].reach();
            await (await optionOf('package-row-newtonsoft.json')).click();
            await settleOrReport('main-consolidate-details', CONSOLIDATE_DETAILS_SETTLED(), CONSOLIDATE_DETAILS_FACTS);
        },
        settled: () => CONSOLIDATE_DETAILS_SETTLED(),
        settledFacts: () => CONSOLIDATE_DETAILS_FACTS,
    },
    'main-consolidate-dialog': {
        // Consolidate... pressed on the settled pane; the dialog is cancelled after the capture, never confirmed (DO 9).
        reach: async () => {
            await REACH['main-consolidate-details'].reach();
            await (await findByTestId('consolidate-button', 10_000)).click();
            await findByTestId('confirm-dialog', 10_000);
            await until(`(() => { const dialog = document.querySelector('[data-testid="confirm-dialog"]'); const title = dialog?.querySelector('h2, [role="heading"]')?.textContent?.trim() ?? ''; const items = [...(dialog?.querySelectorAll('.nuiget-dialog-list li') ?? [])].map(item => item.textContent.trim()); return /^Consolidate Newtonsoft\\.Json to \\S+\\?$/.test(title) && items.length > 0 && items.every(item => /^Newtonsoft\\.Json \\S+ → \\S+$/.test(item)) && document.activeElement === document.querySelector('[data-testid="confirm-dialog-cancel"]'); })()`, 'the confirmation listing each project and the focus on Cancel', 10_000);
        },
        leave: cancelDialog,
    },
    'main-updates-loading': {
        reach: async () => {
            await gatewayUpdates();
            await holdRequest('updates/get');
            await chooseFixtureProject('Utility.csproj');
            await until('document.querySelector(\'[data-testid="updates-progress"]\') !== null && document.querySelectorAll(".nuiget-skeleton-row").length === 3 && document.querySelector(\'[data-testid="updates-list"] .nuiget-row-option\') === null', 'the bar and the skeleton with no row');
        },
        leave: () => releaseHeld('main-updates-loading'),
    },
    'main-updates-revalidating': {
        reach: async () => {
            await gatewayUpdates();
            await holdRequest('updates/get');
            await clickVisible('refresh-button');
            await until('document.querySelector(\'[data-testid="updates-progress"]\') !== null && document.querySelector(\'[data-testid="updates-list"]\').getAttribute("aria-busy") === "true" && document.querySelector(\'[data-testid="updates-list"] .nuiget-row-option\') !== null && document.querySelector(\'[data-testid="refresh-button"] svg[data-codicon="loading"]\') === null', 'the rows under the bar, the list busy');
        },
        leave: () => releaseHeld('main-updates-revalidating'),
    },
    'main-updates-empty': {
        reach: async () => {
            await chooseFixtureProject('Empty.csproj');
            // The Updates tab is held for the whole wait (UX-P3.7c red run 1, UX-P3.fix-7).
            // "No updates available." first means the installed result had not arrived: the wait goes on (MU10).
            await holdTab('updates-tab', 'document.querySelector(\'[data-testid="updates-empty"]\')?.textContent === "No packages installed."', 'main-updates-empty', 'the empty state');
        },
    },
    'main-updates-error': {
        reach: async () => {
            await gatewayUpdates();
            await holdRequest('updates/get');
            await chooseFixtureProject('Utility.csproj');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer');
            await failHeld('main-updates-error', 'The package sources could not be read.');
            await until('document.querySelector(\'[data-testid="updates-error"] button\') !== null', 'the inline error with Retry');
        },
        leave: endHold,
    },
    // UX-P3.6 (design-advisor ruling of 2026-11-07, DO 7): the sources dialog over Gateway; Escape closes it, nothing is
    // removed or added. The cells hold `sources/list` across Refresh (the slice keeps its list on a re-ask).
    'main-sources': {
        reach: async () => {
            await gatewayInstalled();
            await openSources();
        },
        leave: closeSources,
    },
    'main-sources-add': {
        reach: async () => {
            await gatewayInstalled();
            await openSources();
            await clickVisible('add-source-button');
            await until('document.querySelector(\'[data-testid="add-source-panel"] .nuiget-select-input\') !== null && document.activeElement?.getAttribute("data-testid") === "add-source-url"', 'the add form with its config file select and the URL field focused', 30_000);
        },
        leave: closeSources,
    },
    'main-sources-add-invalid': {
        reach: async () => {
            await REACH['main-sources-add'].reach();
            await clickVisible('add-source-credentials');
            await (await findByTestId('add-source-password', 10_000)).sendKeys('%NUGET_TOKEN%');
            await clickVisible('add-source-submit');
            await until('document.querySelector(\'[data-testid="add-source-error"]\') !== null && document.querySelector(\'[data-testid="add-source-url"]\')?.getAttribute("aria-invalid") === "true" && document.querySelector(\'[data-testid="add-source-clear-text"]\') !== null && document.activeElement?.getAttribute("data-testid") === "add-source-url"', 'the inline error, aria-invalid, the clear-text note and the focus on the URL field (UX-P5.fix-9 (f))', 30_000);
        },
        leave: closeSources,
    },
    'main-sources-remove-dialog': {
        reach: async () => {
            await gatewayInstalled();
            await openSources();
            await clickVisible('source-row-remove-nuget.org');
            await findByTestId('confirm-dialog', 10_000);
        },
        leave: async () => {
            await cancelDialog();
            await closeSources();
        },
    },
    'main-sources-revalidating': {
        reach: async () => {
            await gatewayInstalled();
            await holdRequest('sources/list');
            await clickVisible('refresh-button');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held sources answer');
            await clickVisible('source-settings');
            await until('document.querySelector(\'[data-testid="source-settings-progress"]\') !== null && document.querySelector(\'[data-testid="source-settings-list"]\')?.getAttribute("aria-busy") === "true" && document.querySelector(\'[data-testid="source-row-nuget.org"]\') !== null', 'the rows under the bar, the list busy');
        },
        leave: async () => {
            await closeSources();
            await releaseHeld('main-sources-revalidating');
        },
    },
    'main-sources-empty': {
        reach: async () => {
            await gatewayInstalled();
            await holdRequest('sources/list');
            await clickVisible('refresh-button');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held sources answer');
            await rewriteHeld('main-sources-empty', 'sources-empty');
            await clickVisible('source-settings');
            await until('document.querySelector(\'[data-testid="source-settings-empty"]\')?.textContent === "No package sources."', 'the empty sentence');
        },
        leave: async () => {
            await closeSources();
            await endHold();
        },
    },
    'main-sources-error': {
        reach: async () => {
            await gatewayInstalled();
            await holdRequest('sources/list');
            await clickVisible('refresh-button');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held sources answer');
            await failHeld('main-sources-error', 'The NuGet configuration could not be read.');
            await clickVisible('source-settings');
            await until('document.querySelector(\'[data-testid="source-settings-error"] button\') !== null && document.querySelector(\'[data-testid="source-row-nuget.org"]\') !== null', 'the inline error with Retry above the kept list');
        },
        leave: async () => {
            await closeSources();
            await endHold();
        },
    },
    // UX-P3.10 push D (DO 15): the Unsupported project's update rows under its banner, read-only; their versions are live (masked).
    'main-updates-unsupported': {
        reach: async () => {
            await chooseFixtureProject('Unsupported.csproj');
            await holdTab('updates-tab', 'document.querySelectorAll(\'[data-testid="updates-list"] .nuiget-row-option\').length > 0', 'main-updates-unsupported', 'an update row');
            await until('document.querySelector(\'[data-testid="updates-unsupported"]\') !== null && document.querySelectorAll(\'[data-testid="updates-list"] .nuiget-row-option\').length > 0 && document.querySelector(\'[data-testid="updates-progress"]\') === null', 'the banner above the read-only update rows, no bar', 120_000);
        },
    },
    'main-updates-unavailable': {
        reach: async () => {
            await gatewayUpdates();
            await holdRequest('updates/get');
            await chooseFixtureProject('Utility.csproj');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer');
            await rewriteHeld('main-updates-unavailable', 'unavailable');
            await until('document.querySelector(\'[data-testid="updates-unavailable-banner"] button\') !== null && document.querySelector(\'[data-testid="updates-list"]\') === null', 'the unavailable banner with Retry, alone');
        },
        leave: endHold,
    },
    'main-updates-empty-uptodate': {
        reach: async () => {
            await gatewayUpdates();
            await holdRequest('updates/get');
            await chooseFixtureProject('Utility.csproj');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer');
            await rewriteHeld('main-updates-empty-uptodate', 'uptodate');
            await until('document.querySelector(\'[data-testid="updates-empty"]\')?.textContent === "No updates available."', 'the up-to-date sentence');
        },
        leave: endHold,
    },
    'main-browse-results': {
        reach: async () => {
            await chooseFixtureProject('Gateway.csproj');
            await typeInSearch('Newtonsoft.Json', 'main-browse-results');
            await (await findByTestId('search-input')).sendKeys(Key.ENTER);
            await findByTestId('browse-list', 120_000);
            await until(`document.querySelector('[data-testid="browse-list"] [data-testid="package-row-newtonsoft.json"]') !== null && ${BROWSE_ANSWERED}`, 'the Newtonsoft.Json Browse row, answered', 120_000, 'search');
        },
    },
    'main-browse-hover': {
        reach: async () => {
            await REACH['main-browse-results'].reach();
            const option = await optionOf('package-row-newtonsoft.json');
            await driverOf().actions().move({ origin: option }).perform();
            await until(`document.querySelector('[data-testid="browse-list"] .nuiget-row-option:hover') !== null && ${BROWSE_ANSWERED}`, 'a Browse row under the pointer', 10_000);
        },
    },
    // UX-P5.fix-43 (design-advisor opening ruling of 2026-12-01, DO 6b): the Install form of the row action, under the pointer.
    'main-browse-hover-install': {
        reach: async () => {
            await REACH['main-browse-results'].reach();
            await until('document.querySelector(\'[data-testid="browse-list"] [data-testid="package-row-newtonsoft.json.bson"]\') !== null', 'the Newtonsoft.Json.Bson Browse row');
            const option = await optionOf('package-row-newtonsoft.json.bson');
            await driverOf().actions().move({ origin: option }).perform();
            await until(`document.querySelector('[data-testid="browse-list"] [data-testid="package-row-newtonsoft.json.bson"] .nuiget-row-option:hover') !== null && document.querySelector('[data-testid="browse-list"] [data-testid="package-row-newtonsoft.json.bson"] [data-testid="row-action-install"]') !== null && ${BROWSE_ANSWERED}`, 'the Bson row under the pointer with its Install action', 10_000);
        },
    },
    'main-browse-empty': {
        reach: async () => {
            await chooseFixtureProject('Gateway.csproj');
            await typeInSearch('zz-no-such-package-nuiget', 'main-browse-empty');
            await (await findByTestId('search-input')).sendKeys(Key.ENTER);
            await until('document.querySelector(\'[data-testid="browse-empty"]\')?.textContent === \'No results for "zz-no-such-package-nuiget".\'', 'the Browse empty state', 120_000, 'search');
        },
    },
    'main-browse-loading': {
        reach: async () => {
            await chooseFixtureProject('Gateway.csproj');
            await holdRequest('search/query');
            await searchWithEnter('Newtonsoft.Json');
            // The bar stands because the answer is held, not because nuget.org is slow (VERIFY: `[hold] … N held`, N ≥ 1).
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer');
            await until('document.querySelector(\'[data-testid="browse-progress"]\') !== null && document.querySelector(\'[data-testid="browse-list"]\') === null && document.querySelectorAll(".nuiget-skeleton-row").length === 0', 'the bar alone');
        },
        leave: () => releaseHeld('main-browse-loading'),
    },
    // UX-P5.9a (design-advisor ruling DO 5): a first search's rows under its bar, the answer held by the answer-only form.
    'main-browse-provisional': {
        reach: async () => {
            await chooseFixtureProject('Gateway.csproj');
            await holdRequest('search/query', 'answer');
            await searchWithEnter('Newtonsoft.Json');
            await settleOrReport('main-browse-provisional', `return ${MAIN_BROWSE_PROVISIONAL};`, failingOf(MAIN_BROWSE_PROVISIONAL_CLAUSES));
        },
        settled: () => `return ${MAIN_BROWSE_PROVISIONAL};`,
        settledFacts: () => failingOf(MAIN_BROWSE_PROVISIONAL_CLAUSES),
        leave: () => releaseHeld('main-browse-provisional'),
    },
    // UX-P5.9b (design-advisor opening ruling DO 7): a new text over the last answered rows, its answer held in full.
    'main-browse-loading-kept': {
        reach: async () => {
            await chooseFixtureProject('Gateway.csproj');
            await searchWithEnter('Serilog');
            await until(`document.querySelector('[data-testid="browse-list"] [data-testid="package-row-serilog"]') !== null && ${BROWSE_ANSWERED}`, 'the Serilog Browse rows, answered', 120_000, 'search');
            await holdRequest('search/query');
            const box = await findByTestId('search-input', 30_000);
            await typeOver(box, 'Newtonsoft.Json', 'main-browse-loading-kept');
            await box.sendKeys(Key.ENTER);
            await settleOrReport('main-browse-loading-kept', `return ${MAIN_BROWSE_KEPT};`, failingOf(MAIN_BROWSE_KEPT_CLAUSES));
        },
        settled: () => `return ${MAIN_BROWSE_KEPT};`,
        settledFacts: () => failingOf(MAIN_BROWSE_KEPT_CLAUSES),
        leave: () => releaseHeld('main-browse-loading-kept'),
    },
    'main-browse-revalidating': {
        reach: async () => {
            await REACH['main-browse-results'].reach();
            await holdRequest('search/query');
            await (await findByTestId('search-input')).sendKeys(Key.ENTER);
            await until('document.querySelector(\'[data-testid="browse-progress"]\') !== null && document.querySelector(\'[data-testid="browse-list"]\')?.getAttribute("aria-busy") === "true" && document.querySelector(\'[data-testid="browse-list"] .nuiget-row-option\') !== null', 'the rows under the bar, the list busy');
        },
        leave: () => releaseHeld('main-browse-revalidating'),
    },
    'main-browse-error': {
        reach: async () => {
            await chooseFixtureProject('Gateway.csproj');
            await holdRequest('search/query');
            await searchWithEnter('Newtonsoft.Json');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer');
            await failHeld('main-browse-error', 'The package source could not be read.');
            await until('document.querySelector(\'[data-testid="browse-error"] button\') !== null', 'the inline error with Retry');
        },
        leave: endHold,
    },
    'main-browse-unavailable': {
        reach: async () => {
            await chooseFixtureProject('Gateway.csproj');
            await holdRequest('search/query');
            await searchWithEnter('Newtonsoft.Json');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer');
            await rewriteHeld('main-browse-unavailable', 'browse-unavailable');
            await until(`document.querySelector('[data-testid="browse-unavailable-banner"] button') !== null && document.querySelector('[data-testid="browse-list"] [data-testid="package-row-newtonsoft.json"]') !== null && ${BROWSE_ANSWERED}`, 'the banner over the rows');
        },
        leave: endHold,
    },
    'main-browse-details': {
        reach: async () => {
            await REACH['main-browse-results'].reach();
            await currentDetails('package-row-newtonsoft.json');
        },
    },
    // UX-P3.5 (design-advisor ruling of 2026-11-07, DO 5): a package installed in no project offers Install in Projects...;
    // the dialog's list is aria-busy while a project is unlisted or a cpm/preview (read-only) is unanswered, and no project
    // may read "Not listed yet" (design-advisor follow-up 2; the note's casing since UX-P3.11). Cancelled with Escape, never confirmed.
    'main-browse-multi-install-dialog': {
        reach: async () => {
            await REACH['main-browse-results'].reach();
            await currentDetails('package-row-newtonsoft.json.bson');
            await (await findByTestId('multi-install-button', 30_000)).click();
            await until('(() => { const list = document.querySelector(\'[data-testid="multi-install-dialog"] ul[aria-label="Projects"]\'); return list !== null && list.getAttribute("aria-busy") !== "true" && ![...list.querySelectorAll(".nuiget-multi-install-note")].some(note => note.textContent === "Not listed yet"); })()', 'the Multi Install dialog with every project listed and its previews answered', 60_000);
        },
        leave: async () => {
            await driverOf().switchTo().activeElement().sendKeys(Key.ESCAPE);
            await waitForTestIdGone('multi-install-dialog', 10_000);
        },
    },
    'main-quicksearch-open': {
        reach: async () => {
            await chooseFixtureProject('Gateway.csproj');
            await typeInSearch('Serilog');
            const suggestions = await findByTestId('search-suggestions', 60_000);
            await poll(async () => ((await suggestions.findElements(By.css('[role="option"]:not([aria-disabled="true"])'))).length > 0 ? true : undefined), 'a suggestion', 60_000);
        },
    },
    'main-quicksearch-versions': {
        reach: async () => {
            await REACH['main-quicksearch-open'].reach();
            await (await findByTestId('search-input')).sendKeys(Key.ARROW_DOWN, Key.ARROW_RIGHT);
            await poll(async () => ((await (await findByTestId('search-suggestions', 10_000)).findElements(By.css('.nuiget-search-option--version'))).length > 0 ? true : undefined), 'a version', 60_000);
        },
    },
    // Each keystroke aborts the previous quick-search ask and the bus drops answers to aborted ids, so a hold here counts more
    // than one answer (architecture-advisor ruling, UX-P3.2).
    'main-quicksearch-loading': {
        reach: async () => {
            await chooseFixtureProject('Gateway.csproj');
            await holdRequest('search/autocomplete');
            await typeInSearch('Serilog');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'a held answer');
            await until('document.querySelector(\'[data-testid="search-suggestions-loading"]\') !== null', 'the Searching row');
        },
        leave: () => releaseHeld('main-quicksearch-loading'),
    },
    'main-quicksearch-error': {
        reach: async () => {
            await chooseFixtureProject('Gateway.csproj');
            await holdRequest('search/autocomplete');
            await typeInSearch('Serilog');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'a held answer');
            await failHeld('main-quicksearch-error', 'The package source did not answer.');
            await until('document.querySelector(\'[data-testid="search-suggestions-error"]\') !== null', 'the error row');
        },
        leave: endHold,
    },
    'main-quicksearch-grouped': {
        reach: async () => {
            await chooseFixtureProject('Gateway.csproj');
            await holdRequest('search/autocomplete');
            await typeInSearch('Serilog');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'a held answer');
            await rewriteHeld('main-quicksearch-grouped', 'quicksearch-grouped');
            // Two groups, each with an option: fewer than two live suggestions is not reachable, never one group under the name.
            // No key and no click from here to leave (the second source is unreachable by construction).
            await until('(() => { const groups = [...document.querySelectorAll(\'[data-testid="search-suggestions"] [role="group"]\')]; return groups.length === 2 && groups.every(group => group.querySelector(\'[role="option"]:not([aria-disabled="true"])\') !== null) && groups[1].querySelector(".nuiget-search-group-header")?.textContent === "Fixture source"; })()', 'two groups with their labels');
        },
        leave: async () => {
            await endHold();
            await (await findByTestId('search-input')).sendKeys(Key.ESCAPE, Key.ESCAPE);
        },
    },
    // UX-P3.10 push C (opening ruling DO 11-13; follow-up 1, B; follow-up 3): the details and README cells.
    'main-details-empty': {
        reach: async () => {
            await gatewayInstalled();
            await until('document.querySelector(\'[data-testid="details-empty"]\') !== null', 'the details pane with no row current');
        },
    },
    'main-details-loading': {
        reach: async () => {
            await gatewayInstalled();
            await holdRequest('package/metadata');
            await selectRow('package-row-serilog');
            await until('window.__nuigetHold.held.length > 0', 'the held metadata', 60_000);
            await until('document.querySelector(\'[data-testid="details-progress"]\') !== null && document.querySelectorAll(\'[data-testid="package-details-panel"] .nuiget-skeleton-row\').length > 0', 'the bar over the skeleton facts');
            await until(VERSIONS_LISTED, 'the version list in the details header', 60_000, 'versions');
        },
        leave: () => releaseHeld('main-details-loading'),
    },
    'main-details-error': {
        reach: async () => {
            await gatewayInstalled();
            await holdRequest('package/metadata');
            await selectRow('package-row-serilog');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer', 60_000);
            await failHeld('main-details-error', 'The package source could not be read.');
            await until('document.querySelector(\'[data-testid="details-error"] button\') !== null', 'the inline error with Retry');
        },
        leave: endHold,
    },
    // UX-P5.fix-7 (design-advisor opening ruling of 2026-11-26, DO 3): Serilog's metadata answered as the package cache would.
    'main-details-offline': {
        reach: async () => {
            await gatewayInstalled();
            await holdRequest('package/metadata');
            await selectRow('package-row-serilog');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer', 60_000);
            await rewriteHeld('main-details-offline', 'offline');
            await until(`(() => {
                const banners = [...document.querySelectorAll('[data-testid="package-details-panel"] .nuiget-details-info .nuiget-banner--warning')];
                const text = banners.length === 1 ? (banners[0].querySelector('.nuiget-banner-text')?.textContent ?? '').trim() : '';
                return text === 'Offline: no package source knows this version. These details come from the package cache on this machine.'
                    && document.querySelector('[data-testid="details-progress"]') === null;
            })()`, 'the offline warning over the cached facts');
        },
        leave: endHold,
    },
    // UX-P5.2b (design-advisor DO 8; architecture-advisor DO 6): Gateway's lite metadata answered with Serilog's installed version
    // deprecated. The hold is armed on Utility, before Gateway is chosen, so Gateway's ask is held.
    'main-installed-deprecated': {
        reach: async () => {
            await chooseFixtureProject('Utility.csproj');
            await holdTab('installed-tab', 'document.querySelector(\'[data-testid="installed-list"]\') !== null', 'main-installed-deprecated', 'the Installed list');
            await poll(async () => ((await script<string>(UNSETTLED)) === '' ? true : undefined), 'Utility settled', 120_000);
            await holdRequest('transitive/metadata');
            await chooseFixtureProject('Gateway.csproj');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held lite metadata', 60_000);
            await rewriteHeld('main-installed-deprecated', 'installed-deprecated');
            await installedListAtTop();
            await scrollListTo('installed-list', 'package-row-serilog');
            await until('document.querySelectorAll(\'[data-testid="row-deprecation"]\').length === 1 && document.querySelector(\'[data-testid="package-row-serilog"] [data-testid="row-deprecation"]\') !== null', 'the Deprecated badge on the Serilog row');
            await poll(async () => ((await script<string>(UNSETTLED)) === '' ? true : undefined), 'the rendered rows\' authors and the tab counts', 120_000);
            await printVulnerabilityBadges();
        },
        leave: endHold,
    },
    // UX-P5.2b (design-advisor opening ruling of 2026-11-27, DO 8): Serilog's metadata answered as a deprecated version's.
    'main-details-deprecated': {
        reach: async () => {
            await gatewayInstalled();
            await holdRequest('package/metadata');
            await selectRow('package-row-serilog');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer', 60_000);
            await rewriteHeld('main-details-deprecated', 'deprecated');
            await until(`(() => {
                const banner = document.querySelector('[data-testid="details-deprecation"]');
                const text = (banner?.querySelector('.nuiget-banner-text')?.textContent ?? '').trim();
                const message = (document.querySelector('[data-testid="details-deprecation-message"]')?.textContent ?? '').trim();
                return text === 'This version is deprecated: it is legacy and no longer maintained, and it has critical bugs. Use Fixture.Alternative instead.'
                    && [...(banner?.querySelectorAll('button') ?? [])].some(button => button.textContent.trim() === 'Find Alternative')
                    && message === 'This package is no longer maintained.'
                    && document.querySelector('[data-testid="details-progress"]') === null;
            })()`, 'the deprecation notice over the facts');
        },
        leave: endHold,
    },
    // UX-P5.10b (design-advisor opening ruling of 2026-12-01, DO 10; architecture-advisor ruling of 2026-12-01, DO 4): Serilog's
    // source mapping answered as a chain's that sends Serilog* to nuget.org: the fact "Source mapping" after Project URL.
    'main-details-mapped': {
        reach: async () => {
            await gatewayInstalled();
            await holdRequest('package/sourceMapping');
            await selectRow('package-row-serilog');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer', 60_000);
            await rewriteHeld('main-details-mapped', 'mapped');
            await until(`(() => {
                const term = [...document.querySelectorAll('.nuiget-property-term')].find(node => node.textContent.trim() === 'Source mapping');
                return (term?.nextElementSibling?.textContent ?? '').trim() === 'nuget.org (pattern Serilog*)'
                    && document.querySelector('[data-testid="details-progress"]') === null;
            })()`, 'the Source mapping fact');
            await until(VERSIONS_LISTED, 'the version select listing its versions', 60_000, 'versions');
        },
        leave: endHold,
    },
    'main-details-readonly': {
        reach: async () => {
            // Serilog current on Gateway, then Utility chosen with its list held: the selection kept read-only under its note.
            await gatewayInstalled();
            await currentDetails('package-row-serilog');
            await holdRequest('installed/get');
            await chooseFixtureProject('Utility.csproj');
            await until('document.querySelector(\'[data-testid="details-readonly"]\') !== null', 'the stale note');
        },
        leave: () => releaseHeld('main-details-readonly'),
    },
    'main-details-unsupported': {
        reach: async () => {
            await REACH['main-installed-unsupported'].reach();
            await currentDetails('package-row-polly');
            await until('document.querySelector(\'[data-testid="details-readonly"]\') !== null && document.querySelector(\'[data-testid="install-update-button"]\')?.disabled === true', 'the read-only note at the disabled control');
        },
    },
    'main-readme-loading': {
        reach: async () => {
            await gatewayInstalled();
            await currentDetails('package-row-serilog');
            await holdRequest('package/readme');
            await clickVisible('details-tab-readme');
            await until('window.__nuigetHold.held.length > 0', 'the held README', 60_000);
            await until('document.querySelector(\'[data-testid="readme-progress"]\') !== null', 'the bar over the README skeleton');
            await until(VERSIONS_LISTED, 'the version list in the details header', 60_000, 'versions');
        },
        leave: () => releaseHeld('main-readme-loading'),
    },
    'main-readme-error': {
        reach: async () => {
            await gatewayInstalled();
            await currentDetails('package-row-serilog');
            await holdRequest('package/readme');
            await clickVisible('details-tab-readme');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer', 60_000);
            await failHeld('main-readme-error', 'The package source could not be read.');
            await until('document.querySelector(\'[data-testid="readme-error"] button\') !== null', 'the inline error with Retry');
        },
        leave: endHold,
    },
    'main-details-readme': {
        reach: async () => {
            await gatewayInstalled();
            // Artboard A's scene: the first direct row current (UX-P3.3b); SPEC reads the select's width, so its versions are listed.
            await currentDetails('package-row-microsoft.extensions.dependencyinjection.abstractions');
            await until('(() => { const select = document.querySelector(\'[data-testid="version-selector"]\'); return select !== null && !select.disabled && (select.selectedOptions[0]?.textContent ?? "").endsWith("(installed)") && document.querySelector(\'[data-testid="details-header"] [role="alert"]\') === null; })()', 'the version selector listing the installed version, no alert in the details header', 60_000, 'versions');
            await clickVisible('details-tab-readme');
            await until('document.querySelector(\'[data-testid="readme-content"], [data-testid="readme-empty"]\') !== null', 'the README or its empty state', 60_000);
            // The artboard's scene keeps the focus on the current row: back from the README tab with Shift+Tab, bounded; a
            // spent bound is `not reachable`, never a shot (design-advisor rulings of UX-P3.9: opening DO 4, follow-up 3 DO 8).
            await poll(async () => {
                if (await script<boolean>('const active = document.activeElement; return active !== null && active.matches(\'[data-testid="package-row-microsoft.extensions.dependencyinjection.abstractions"] .nuiget-row-option\');')) {
                    return true;
                }
                await (await driverOf().switchTo().activeElement()).sendKeys(Key.chord(Key.SHIFT, Key.TAB));
                return undefined;
            }, 'the current row reached with Shift+Tab', 15_000).catch(() => notReachable('the current row reached with Shift+Tab'));
        },
    },
    'sidebar-sections': { reach: sidebarSections },
    'sidebar-narrow-200px': { reach: sidebarSections },
    'sidebar-all-projects': {
        reach: async () => {
            // The side bar follows the session: All Projects is chosen in the main panel (UX-P3.7c).
            await freshMainPanel();
            await chooseFixtureProject(ALL_PROJECTS);
            await leaveWebview();
            await openSidebarView();
            await enterSidebarWebview();
            const search = await findByTestId('sidebar-search-input', 60_000);
            await typeHeld(search, '@installed ', 'sidebar-all-projects');
            // Settled: the pane's count shown once every project answered, and the two folder rows at level 1 of the one tree.
            await until('/\\d/.test(document.querySelector(\'[data-testid="section-box-installed"] .nuiget-badge--count\')?.textContent ?? "") && Number(document.querySelector(\'[data-testid="sidebar-installed-list"] [role="treeitem"][aria-level="1"]\')?.getAttribute("aria-setsize")) === 2 && document.querySelector(\'[data-testid="sidebar-installed-list"] .nuiget-spinner\') === null', 'the sidebar\'s All Projects tree settled', 120_000);
            await parkSidebarPointer();
        },
        leave: async () => {
            await enterSidebarWebview();
            const search = await findByTestId('sidebar-search-input', 30_000);
            await search.sendKeys(Key.chord(MODIFIER, 'a'), Key.BACK_SPACE);
            await leaveWebview();
            await enterMainWebview();
            await chooseFixtureProject('Gateway.csproj');
        },
    },
    'sidebar-all-projects-updates': {
        reach: async () => {
            // The Updates tree of All Projects (UX-P3.7d), reached as `sidebar-all-projects` is, with "@updates" typed.
            await freshMainPanel();
            await chooseFixtureProject(ALL_PROJECTS);
            await leaveWebview();
            await openSidebarView();
            await enterSidebarWebview();
            const search = await findByTestId('sidebar-search-input', 60_000);
            await typeHeld(search, '@updates ', 'sidebar-all-projects-updates');
            // Settled: the pane's count shown once every project answered, and the two folder rows at level 1 of the one tree.
            await until('/\\d/.test(document.querySelector(\'[data-testid="section-box-updates"] .nuiget-badge--count\')?.textContent ?? "") && Number(document.querySelector(\'[data-testid="sidebar-updates-list"] [role="treeitem"][aria-level="1"]\')?.getAttribute("aria-setsize")) === 2 && document.querySelector(\'[data-testid="sidebar-updates-list"] .nuiget-spinner\') === null', 'the sidebar\'s All Projects Updates tree settled', 120_000);
            // Pinned at the Tools folder, its two leaves rendered (design-advisor ruling of 2026-11-08, DO 7).
            await settleOrReport('sidebar-all-projects-updates', SIDEBAR_UPDATES_ALL_SETTLED(), SIDEBAR_UPDATES_FACTS);
            console.warn(`[reach] sidebar-all-projects-updates: ${await script<string>(PIN_FACTS('sidebar-updates-list', 'group-row-updates-folder-tools'))}`);
            await parkSidebarPointer();
        },
        settled: () => SIDEBAR_UPDATES_ALL_SETTLED(),
        leave: async () => {
            await enterSidebarWebview();
            const search = await findByTestId('sidebar-search-input', 30_000);
            await search.sendKeys(Key.chord(MODIFIER, 'a'), Key.BACK_SPACE);
            await leaveWebview();
            await enterMainWebview();
            await chooseFixtureProject('Gateway.csproj');
        },
    },
    'sidebar-filter': {
        reach: async () => {
            await sidebarSections();
            const search = await findByTestId('sidebar-search-input', 30_000);
            await typeHeld(search, '@installed Seri', 'sidebar-filter');
            await until('/^\\d+ of \\d+$/.test(document.querySelector(\'[data-testid="section-box-installed"] .nuiget-section-count-text\')?.textContent ?? "") && document.querySelector(\'[data-testid="sidebar-updates-list"]\') === null && document.querySelector(\'[data-testid="sidebar-installed-list"] .nuiget-row-option\') !== null', 'the Installed section filtered, "k of N"', 30_000);
            await parkSidebarPointer();
        },
        leave: async () => {
            await enterSidebarWebview();
            const search = await findByTestId('sidebar-search-input', 30_000);
            await search.sendKeys(Key.chord(MODIFIER, 'a'), Key.BACK_SPACE);
            await findByTestId('sidebar-updates-list', 30_000);
        },
    },
    // UX-P5.fix-5 (design-advisor opening ruling DO 6; architecture-advisor opening ruling DO 4 and 5): a compact busy row. The
    // describe's `afterEach` ends the report again, since nothing else resets the side bar's document.
    'sidebar-installed-busy': {
        reach: async () => {
            await sidebarSections();
            await markBusy('sidebar-installed-busy', SIDEBAR_BUSY_ROWS);
            await until([
                ...busyRowHolds('package-row-fluentvalidation', 'Uninstalling', '[data-testid="sidebar-installed-list"] '),
                'document.querySelectorAll(\'[data-testid="sidebar-installed-list"] .nuiget-row--busy\').length === 1',
                '(() => { const busy = [...document.querySelectorAll(".nuiget-row--busy")]; return busy.length >= 1 && busy.length <= 2 && busy.every(row => row.getAttribute("data-testid") === "package-row-fluentvalidation" && (row.querySelector(".nuiget-row-status")?.textContent || "").trim() === "Uninstalling"); })()',
            ].join(' && '), 'the FluentValidation rows busy and "Uninstalling" (Installed, and Updates when shown)');
            await parkSidebarPointer();
        },
        leave: () => clearBusy('sidebar-installed-busy', SIDEBAR_BUSY_ROWS),
    },
    // UX-P5.4 (design-advisor opening ruling of 2026-11-28, DO 9; follow-up 1, DO 5): the side bar's lite metadata of Gateway answered
    // with Serilog's and Newtonsoft.Json's installed versions deprecated, main-installed-deprecated's rewrite in the side bar frame. The hold is armed on Gateway and the
    // project goes to Utility and back, so Gateway's ask is held (Utility's, if held too, is rewritten and touches no row shown).
    'sidebar-installed-deprecated': {
        reach: async () => {
            await sidebarSections();
            await holdRequest('transitive/metadata');
            await sidebarChooses('Utility.csproj');
            await sidebarChooses('Gateway.csproj');
            await findByTestId('package-row-serilog', 120_000);
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held lite metadata', 60_000);
            await rewriteHeld('sidebar-installed-deprecated', 'sidebar-deprecated');
            await until('document.querySelectorAll(\'[data-testid="sidebar-installed-list"] [data-testid="row-deprecation"]\').length === 2 && document.querySelector(\'[data-testid="sidebar-installed-list"] [data-testid="package-row-serilog"] [data-testid="row-deprecation"]\') !== null && document.querySelector(\'[data-testid="sidebar-installed-list"] [data-testid="package-row-newtonsoft.json"] [data-testid="row-deprecation"]\') !== null', 'the Deprecated badges on the side bar\'s Serilog and Newtonsoft.Json rows');
            await until(SIDEBAR_SETTLED, 'the side bar\'s lite metadata settled', 60_000);
            await parkSidebarPointer();
        },
        // The side bar keeps the rewritten answer until it asks again: the hold ends, the project goes to Utility and back, and the
        // side bar's Serilog row is plain again before the next cell.
        leave: async () => {
            await enterSidebarWebview();
            await endHold();
            await sidebarChooses('Utility.csproj');
            await sidebarChooses('Gateway.csproj');
            await findByTestId('package-row-serilog', 120_000);
            await until(`${SIDEBAR_SETTLED} && document.querySelector('[data-testid="sidebar-installed-list"] [data-testid="row-deprecation"]') === null`, 'the side bar\'s Serilog row plain again', 120_000);
            await leaveWebview();
            await enterMainWebview();
        },
    },
    'sidebar-hover': {
        reach: async () => {
            await sidebarSections();
            const option = await optionOf('package-row-serilog');
            await driverOf().actions().move({ origin: option }).perform();
            await until('document.querySelector(\'.nuiget-sidebar [data-testid="package-row-serilog"] .nuiget-row-option\').matches(":hover")', 'the Serilog row under the pointer', 10_000);
        },
        leave: async () => {
            await enterSidebarWebview();
            await parkSidebarPointer();
        },
    },
    // UX-P3.8 (design-advisor ruling of 2026-11-13, DO 9): no reach presses Delete, Enter on a row, Ctrl+Enter or a row action.
    'sidebar-browse-results': {
        reach: async () => {
            await sidebarSearchWithEnter('Serilog', 'sidebar-browse-results');
            await until(SIDEBAR_SERILOG_LISTED, 'the Serilog results, its installed row and an install action', 120_000);
            await parkSidebarPointer();
        },
        leave: leaveSidebarSearch,
    },
    'sidebar-browse-hover': {
        reach: async () => {
            await REACH['sidebar-browse-results'].reach();
            const option = await optionOf('package-row-serilog');
            await driverOf().actions().move({ origin: option }).perform();
            await until(`document.querySelector('[data-testid="sidebar-browse-list"] [data-testid="package-row-serilog"] .nuiget-row-option').matches(":hover") && ${SIDEBAR_BROWSE_ANSWERED}`, 'the Serilog Browse row under the pointer', 10_000);
        },
        leave: leaveSidebarSearch,
    },
    'sidebar-browse-loading': {
        reach: async () => {
            await sidebarSections();
            await holdRequest('search/query');
            const search = await findByTestId('sidebar-search-input', 30_000);
            await typeHeld(search, 'Newtonsoft.Json', 'sidebar-browse-loading');
            await search.sendKeys(Key.ENTER);
            // The bar stands because the answer is held, not because nuget.org is slow (VERIFY: `[hold] … N held`, N ≥ 1).
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer');
            await until('document.querySelector(\'[data-testid="sidebar-browse-progress"]\') !== null && document.querySelector(\'[data-testid="sidebar-browse-list"]\') === null && document.querySelectorAll(".nuiget-skeleton-row").length === 0', 'the bar alone');
            await parkSidebarPointer();
        },
        leave: async () => {
            await enterSidebarWebview();
            await releaseHeld('sidebar-browse-loading');
            await leaveSidebarSearch();
        },
    },
    // UX-P5.9a (design-advisor ruling DO 5): a text no other side bar cell or walk asks, so its rows are a first search's.
    'sidebar-browse-provisional': {
        reach: async () => {
            await sidebarSections();
            await holdRequest('search/query', 'answer');
            const search = await findByTestId('sidebar-search-input', 30_000);
            await typeHeld(search, 'Dapper', 'sidebar-browse-provisional');
            await search.sendKeys(Key.ENTER);
            await settleOrReport('sidebar-browse-provisional', `return ${SIDEBAR_BROWSE_PROVISIONAL};`, failingOf(SIDEBAR_BROWSE_PROVISIONAL_CLAUSES));
            await parkSidebarPointer();
        },
        settled: () => `return ${SIDEBAR_BROWSE_PROVISIONAL};`,
        settledFacts: () => failingOf(SIDEBAR_BROWSE_PROVISIONAL_CLAUSES),
        leave: async () => {
            await enterSidebarWebview();
            await releaseHeld('sidebar-browse-provisional');
            await leaveSidebarSearch();
        },
    },
    // UX-P5.9b (design-advisor opening ruling DO 7): the side bar's new text over the last answered rows, its answer held in full.
    'sidebar-browse-loading-kept': {
        reach: async () => {
            await sidebarSearchWithEnter('Serilog', 'sidebar-browse-loading-kept');
            await until(`document.querySelector('[data-testid="sidebar-browse-list"] [data-testid="package-row-serilog"]') !== null && ${SIDEBAR_BROWSE_ANSWERED}`, 'the Serilog results, answered', 120_000);
            await holdRequest('search/query');
            const box = await findByTestId('sidebar-search-input', 30_000);
            await typeOver(box, 'Newtonsoft.Json', 'sidebar-browse-loading-kept');
            await box.sendKeys(Key.ENTER);
            await settleOrReport('sidebar-browse-loading-kept', `return ${SIDEBAR_BROWSE_KEPT};`, failingOf(SIDEBAR_BROWSE_KEPT_CLAUSES));
            await parkSidebarPointer();
        },
        settled: () => `return ${SIDEBAR_BROWSE_KEPT};`,
        settledFacts: () => failingOf(SIDEBAR_BROWSE_KEPT_CLAUSES),
        leave: async () => {
            await enterSidebarWebview();
            await releaseHeld('sidebar-browse-loading-kept');
            await leaveSidebarSearch();
        },
    },
    'sidebar-browse-revalidating': {
        reach: async () => {
            await sidebarSearchWithEnter('Newtonsoft.Json', 'sidebar-browse-revalidating');
            await until(`document.querySelector('[data-testid="sidebar-browse-list"] .nuiget-row-option') !== null && ${SIDEBAR_BROWSE_ANSWERED}`, 'the Newtonsoft.Json results', 120_000);
            await holdRequest('search/query');
            await (await findByTestId('sidebar-search-input', 30_000)).sendKeys(Key.ENTER);
            await until('document.querySelector(\'[data-testid="sidebar-browse-progress"]\') !== null && document.querySelector(\'[data-testid="sidebar-browse-list"]\')?.getAttribute("aria-busy") === "true" && document.querySelector(\'[data-testid="sidebar-browse-list"] .nuiget-row-option\') !== null', 'the rows under the bar, the list busy');
            await parkSidebarPointer();
        },
        leave: async () => {
            await enterSidebarWebview();
            await releaseHeld('sidebar-browse-revalidating');
            await leaveSidebarSearch();
        },
    },
    'sidebar-browse-empty': {
        reach: async () => {
            await sidebarSearchWithEnter('zz-no-such-package-nuiget', 'sidebar-browse-empty');
            await until('document.querySelector(\'[data-testid="sidebar-browse-empty"]\')?.textContent === \'No results for "zz-no-such-package-nuiget".\'', 'the sidebar Browse empty state', 120_000);
            await parkSidebarPointer();
        },
        leave: leaveSidebarSearch,
    },
    'sidebar-browse-error': {
        reach: async () => {
            await sidebarSections();
            await holdRequest('search/query');
            const search = await findByTestId('sidebar-search-input', 30_000);
            await typeHeld(search, 'Newtonsoft.Json', 'sidebar-browse-error');
            await search.sendKeys(Key.ENTER);
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer');
            await failHeld('sidebar-browse-error', 'The package source could not be read.');
            await until('document.querySelector(\'[data-testid="sidebar-browse-error"] button\') !== null', 'the inline error with Retry');
            await parkSidebarPointer();
        },
        leave: async () => {
            await enterSidebarWebview();
            await endHold();
            await leaveSidebarSearch();
        },
    },
    'sidebar-installed-loading': {
        reach: async () => {
            // The Installed pane alone, so no Updates row counts as a row of the cell (design-advisor DO 9).
            await sidebarSections();
            await typeHeld(await findByTestId('sidebar-search-input', 30_000), '@installed ', 'sidebar-installed-loading');
            await findByTestId('sidebar-installed-list', 30_000);
            await holdRequest('installed/get');
            await leaveWebview();
            await enterMainWebview();
            await chooseFixtureProject('Utility.csproj');
            await leaveWebview();
            await enterSidebarWebview();
            await until('window.__nuigetHold.held.length > 0', 'the held Installed answer', 60_000);
            await until('document.querySelector(\'[data-testid="sidebar-installed-progress"]\') !== null && document.querySelector(\'[data-testid="section-header-installed"] .nuiget-spinner\') !== null && document.querySelector(\'[data-testid="section-box-installed"] .nuiget-badge--count\') === null && document.querySelector(".nuiget-sidebar .nuiget-row-option") === null', 'the pane loading: its bar, the header spinner, no count, no row');
            await parkSidebarPointer();
        },
        leave: async () => {
            await enterSidebarWebview();
            await releaseHeld('sidebar-installed-loading');
            await leaveSidebarSearch();
            await leaveWebview();
            await enterMainWebview();
            await chooseFixtureProject('Gateway.csproj');
        },
    },
    // UX-P3.10 push A (design-advisor opening ruling of 2026-11-14, DO 2): the sidebar cells today's markers already show.
    'sidebar-updates-unavailable': {
        reach: async () => {
            // Utility's update check held in the sidebar document and rewritten to the host's "no source answered" answer.
            await sidebarSections();
            await holdRequest('updates/get');
            await sidebarChooses('Utility.csproj');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer');
            await rewriteHeld('sidebar-updates-unavailable', 'unavailable');
            await until('document.querySelector(\'[data-testid="sidebar-updates-unavailable"] button\') !== null && document.querySelector(\'[data-testid="sidebar-updates-list"] .nuiget-row-option\') === null', 'the unavailable banner with Retry, no update row');
            await parkSidebarPointer();
        },
        leave: leaveSidebarHold,
    },
    'sidebar-updates-empty': {
        reach: async () => {
            // Utility's update check held in the sidebar document and rewritten to the host's "no update" answer.
            await sidebarSections();
            await holdRequest('updates/get');
            await sidebarChooses('Utility.csproj');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer');
            await rewriteHeld('sidebar-updates-empty', 'uptodate');
            await until('document.querySelector(\'[data-testid="sidebar-updates-empty"]\')?.textContent === "No updates available."', 'the up-to-date sentence');
            await parkSidebarPointer();
        },
        leave: leaveSidebarHold,
    },
    'sidebar-updates-nomatch': {
        reach: async () => {
            // Gateway has updates; a filter that matches none of them leaves Update all disabled (DS-COLOR-6 icon-buttons).
            await sidebarSections();
            await typeHeld(await findByTestId('sidebar-search-input', 30_000), '@updates zz-no-match', 'sidebar-updates-nomatch');
            await until('document.querySelector(\'[data-testid="sidebar-updates-empty"]\')?.textContent === \'No updates match "zz-no-match".\' && document.querySelector(\'[data-testid="sidebar-update-all-button"]\')?.disabled === true', 'the no-match sentence and Update all disabled', 60_000);
            await parkSidebarPointer();
        },
        leave: leaveSidebarSearch,
    },
    'sidebar-browse-unavailable': {
        reach: async () => {
            await sidebarSections();
            await holdRequest('search/query');
            const search = await findByTestId('sidebar-search-input', 30_000);
            await typeHeld(search, 'Newtonsoft.Json', 'sidebar-browse-unavailable');
            await search.sendKeys(Key.ENTER);
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer');
            await rewriteHeld('sidebar-browse-unavailable', 'browse-unavailable');
            await until(`document.querySelector('[data-testid="sidebar-browse-unavailable"] button') !== null && document.querySelector('[data-testid="sidebar-browse-list"] [data-testid="package-row-newtonsoft.json"]') !== null && ${SIDEBAR_BROWSE_ANSWERED}`, 'the banner over the rows');
            await parkSidebarPointer();
        },
        leave: async () => {
            await enterSidebarWebview();
            await endHold();
            await leaveSidebarSearch();
        },
    },
    'sidebar-installed-revalidating': {
        reach: async () => {
            // The Installed pane alone, listed, then its next answer held while the main panel's Refresh asks again.
            await sidebarSections();
            await typeHeld(await findByTestId('sidebar-search-input', 30_000), '@installed ', 'sidebar-installed-revalidating');
            await findByTestId('package-row-serilog', 60_000);
            await holdRequest('installed/get');
            await leaveWebview();
            await enterMainWebview();
            await clickVisible('refresh-button');
            await leaveWebview();
            await enterSidebarWebview();
            await until('window.__nuigetHold.held.length > 0', 'the held Installed answer', 60_000);
            await until('document.querySelector(\'[data-testid="sidebar-installed-progress"]\') !== null && document.querySelector(\'[data-testid="sidebar-installed-list"]\')?.getAttribute("aria-busy") === "true" && document.querySelector(\'[data-testid="sidebar-installed-list"] .nuiget-row-option\') !== null', 'the rows under the bar, the list busy');
            await parkSidebarPointer();
        },
        leave: async () => {
            await enterSidebarWebview();
            await releaseHeld('sidebar-installed-revalidating');
            await leaveSidebarSearch();
        },
    },
    'sidebar-installed-provisional': {
        reach: async () => {
            // The Installed pane alone; a fresh computation of Utility (architecture-advisor ruling DO 3): the main panel's Refresh on
            // Gateway, proven in the side bar and settled, then the answer-only hold and the project change.
            await sidebarSections();
            await typeHeld(await findByTestId('sidebar-search-input', 30_000), '@installed ', 'sidebar-installed-provisional');
            await findByTestId('package-row-serilog', 60_000);
            await holdRequest('installed/get');
            await leaveWebview();
            await enterMainWebview();
            await clickVisible('refresh-button');
            await leaveWebview();
            await enterSidebarWebview();
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'Gateway\'s refreshed Installed answer', 60_000);
            await releaseHeld('sidebar-installed-provisional (refresh)');
            await until('document.querySelector(\'[data-testid="sidebar-installed-list"]\')?.getAttribute("aria-busy") !== "true" && document.querySelector(\'[data-testid="sidebar-installed-progress"]\') === null', 'the pane settled after the refresh', 60_000);
            await holdRequest('installed/get', 'answer');
            await sidebarChooses('Utility.csproj');
            await until(CHUNK_PASSED, 'Utility\'s chunk passed and its answer held', 120_000);
            await settleOrReport('sidebar-installed-provisional', `return ${SIDEBAR_PROVISIONAL};`, failingOf(SIDEBAR_PROVISIONAL_CLAUSES));
            await parkSidebarPointer();
        },
        settled: () => `return ${SIDEBAR_PROVISIONAL};`,
        settledFacts: () => failingOf(SIDEBAR_PROVISIONAL_CLAUSES),
        leave: async () => {
            await enterSidebarWebview();
            await releaseHeld('sidebar-installed-provisional');
            await leaveSidebarSearch();
            await leaveWebview();
            await enterMainWebview();
            await chooseFixtureProject('Gateway.csproj');
        },
    },
    'sidebar-all-projects-tools': {
        reach: async () => {
            // `sidebar-all-projects` (a chrome probe state, its golden kept) with its tree pinned at the Tools folder: the
            // Empty and Unsupported leaves rendered (UX-P3.7d hand-off; a new cell, never a re-pin).
            await REACH['sidebar-all-projects'].reach();
            await settleAndPrint('sidebar-all-projects-tools', SIDEBAR_INSTALLED_TOOLS_SETTLED(), SIDEBAR_INSTALLED_TOOLS_FACTS);
            console.warn(`[reach] sidebar-all-projects-tools: ${await script<string>(PIN_FACTS('sidebar-installed-list', 'group-row-folder-tools'))}`);
            await parkSidebarPointer();
        },
        settled: () => SIDEBAR_INSTALLED_TOOLS_SETTLED(),
        leave: async () => {
            await REACH['sidebar-all-projects'].leave?.();
        },
    },
    // UX-P3.10 push B (opening ruling DO 6-7, 10): the Updates pane's bar, error and unsupported cells.
    'sidebar-updates-loading': {
        reach: async () => {
            // The Updates pane alone, so no Installed row counts as a row of the cell (as sidebar-installed-loading).
            await sidebarSections();
            await typeHeld(await findByTestId('sidebar-search-input', 30_000), '@updates ', 'sidebar-updates-loading');
            await findByTestId('sidebar-updates-list', 30_000);
            await holdRequest('updates/get');
            await sidebarChooses('Utility.csproj');
            await until('window.__nuigetHold.held.length > 0', 'the held update check', 60_000);
            await until('document.querySelector(\'[data-testid="sidebar-updates-progress"]\') !== null && document.querySelectorAll(".nuiget-skeleton-row").length > 0 && document.querySelector(".nuiget-sidebar .nuiget-row-option") === null', 'the pane loading: its bar and skeleton, no row');
            await parkSidebarPointer();
        },
        leave: async () => {
            await enterSidebarWebview();
            await releaseHeld('sidebar-updates-loading');
            await leaveSidebarSearch();
            await leaveWebview();
            await enterMainWebview();
            await chooseFixtureProject('Gateway.csproj');
        },
    },
    'sidebar-updates-revalidating': {
        reach: async () => {
            await sidebarSections();
            await typeHeld(await findByTestId('sidebar-search-input', 30_000), '@updates ', 'sidebar-updates-revalidating');
            await poll(async () => ((await driverOf().findElements(By.css('[data-testid="sidebar-updates-list"] .nuiget-row-option'))).length > 0 ? true : undefined), 'an update row in the sidebar', 120_000);
            await holdRequest('updates/get');
            await leaveWebview();
            await enterMainWebview();
            await clickVisible('refresh-button');
            await leaveWebview();
            await enterSidebarWebview();
            await until('window.__nuigetHold.held.length > 0', 'the held update check', 60_000);
            await until('document.querySelector(\'[data-testid="sidebar-updates-progress"]\') !== null && document.querySelector(\'[data-testid="sidebar-updates-list"]\')?.getAttribute("aria-busy") === "true" && document.querySelector(\'[data-testid="sidebar-updates-list"] .nuiget-row-option\') !== null', 'the rows under the bar, the list busy');
            await parkSidebarPointer();
        },
        leave: async () => {
            await enterSidebarWebview();
            await releaseHeld('sidebar-updates-revalidating');
            await leaveSidebarSearch();
        },
    },
    'sidebar-updates-error': {
        reach: async () => {
            // Both panes, as sidebar-updates-unavailable: Utility's check held in the sidebar document and failed.
            await sidebarSections();
            await holdRequest('updates/get');
            await sidebarChooses('Utility.csproj');
            await until('window.__nuigetHold.held.some(d => d.kind === "response")', 'the held answer');
            await failHeld('sidebar-updates-error', 'The package sources could not be read.');
            await until('document.querySelector(\'[data-testid="sidebar-updates-error"] button\') !== null && document.querySelector(\'[data-testid="sidebar-updates-empty"]\') === null', 'the inline error with Retry, alone');
            await parkSidebarPointer();
        },
        leave: leaveSidebarHold,
    },
    'sidebar-updates-unsupported': {
        reach: async () => {
            await sidebarSections();
            await sidebarChooses('Unsupported.csproj');
            await typeHeld(await findByTestId('sidebar-search-input', 30_000), '@updates ', 'sidebar-updates-unsupported');
            await until('document.querySelector(\'[data-testid="sidebar-updates-unsupported"]\') !== null && document.querySelector(\'[data-testid="sidebar-updates-list"] .nuiget-row-option\') !== null && document.querySelector(\'[data-testid="sidebar-updates-progress"]\') === null && document.querySelector(\'[data-testid="sidebar-update-all-button"]\') === null', 'the banner above the read-only update rows, no Update all', 120_000);
            await parkSidebarPointer();
        },
        leave: async () => {
            await leaveSidebarSearch();
            await leaveWebview();
            await enterMainWebview();
            await chooseFixtureProject('Gateway.csproj');
        },
    },
    'sidebar-update-all-dialog': {
        reach: async () => {
            await sidebarSections();
            // The header's actions show on the section's hover (UX-P3.7b): rest the pointer on the Updates header first.
            await driverOf().actions().move({ origin: await findByTestId('section-header-updates', 30_000) }).perform();
            await (await findByTestId('sidebar-update-all-button', 30_000)).click();
            await findByTestId('confirm-dialog', 10_000);
        },
        leave: cancelDialog,
    },
    'sidebar-uninstall-dialog': {
        // The sidebar's Delete confirmation (UX-P4.2b): the Installed pane's Serilog option focused by script, Delete pressed
        // behind the hint guard, the dialog cancelled after the capture, never confirmed, its box never ticked.
        reach: async () => {
            await sidebarSections();
            await script('arguments[0].focus();', await driverOf().findElement(By.css('[data-testid="sidebar-installed-list"] [data-testid="package-row-serilog"] .nuiget-row-option')));
            if (!(await hintHas('sidebar-installed-list', DELETE_ASKS))) {
                throw new Error(`the sidebar Installed hint lacks "${DELETE_ASKS}": a build where Delete uninstalls, not pressed`);
            }
            await press(Key.DELETE);
            await findByTestId('confirm-dialog', 10_000);
            await findByTestId('confirm-dialog-do-not-ask', 10_000);
        },
        leave: cancelDialog,
    },
};

// ---- theme, width and the capture ----------------------------------------------------------------------------------

let currentTheme: Theme = 'dark-modern';

async function applyTheme(theme: Theme): Promise<void> {
    if (theme !== currentTheme) {
        await selectTheme(THEMES[theme].labels);
        currentTheme = theme;
    }
    await openMainPanel();
    await enterMainWebview();
    const { labels, bodyClass } = THEMES[theme];
    // The class tells the kind of theme; the name tells Modern from 2026, which share their class.
    await poll(async () => {
        const body = await script<{ classes: string; name: string }>('return { classes: document.body.className, name: document.body.dataset.vscodeThemeName ?? "" };');
        const classes = body.classes.split(/\s+/);
        const kind = classes.includes(bodyClass) && !(bodyClass === 'vscode-high-contrast' && classes.includes('vscode-high-contrast-light'));
        return kind && labels.includes(body.name) ? true : undefined;
    }, `the body class ${bodyClass} and the theme name ${labels[0]}`, 60_000);
}

async function applyWidth(state: NamedState, width: number): Promise<void> {
    // One sash sets the captured surface's width; the other part takes the slack (the P0.8 width ruling).
    await leaveWebview();
    // `applyTheme`'s palette reach can leave ExTester's Ctrl/Cmd+Shift held (UX-P3.fix-11); an activity-bar click made
    // while they are held left the keyboard focus in the side bar webview's outer frame, and no key reached the workbench
    // (UX-P4.fix-4, `[palette2]` and `[palette3]` reads).
    await driverOf().actions().clear();
    await openSidebarView();
    if (state.surface === 'main') {
        await openMainPanel();
        await setPanelWidth(width);
    } else {
        await setSidebarWidth(width);
    }
}

/** A window PNG of a capture, the webview's offset in it in CSS px, and the device pixels per CSS px. */
interface Shot {
    png: string;
    x: number;
    y: number;
    dpr: number;
}

/** The outer webview frame's scroll offset, read in that frame: the inner document's measurements cannot see it (UX-P2.8b follow-up 2). */
async function outerFrameScroll(rootTestId: string): Promise<[number, number]> {
    const driver = driverOf();
    await driver.switchTo().defaultContent();
    try {
        for (const outer of await driver.findElements(By.css('iframe.webview'))) {
            await driver.switchTo().frame(outer);
            const offset = await script<[number, number]>('const page = document.scrollingElement || document.documentElement; return [page.scrollLeft + document.body.scrollLeft, page.scrollTop + document.body.scrollTop];');
            const inner = await driver.findElements(By.css('iframe#active-frame'));
            if (inner.length > 0) {
                await driver.switchTo().frame(inner[0]);
                if ((await driver.findElements(By.css(`[data-testid="${rootTestId}"]`))).length > 0) {
                    return offset;
                }
            }
            await driver.switchTo().defaultContent();
        }
    } finally {
        await driver.switchTo().defaultContent();
    }
    throw new Error(`no webview holds ${rootTestId}`);
}

/**
 * Writes the window PNG and the webview crop of `capture`, exactly `capture.width` CSS px wide from the webview's left
 * edge, and logs the rectangle. The pointer is moved to the window's corner first, outside both webviews, except for
 * the state that is about its hover.
 */
async function shoot(state: NamedState, capture: Capture): Promise<Shot> {
    const file = captureFile(state.name, capture);
    // UX-P5.1a (design-advisor ruling DO 11, architecture follow-up 1 DO 11): the Installed tab's text and its settle truth at
    // the shot, read in the webview before the shot leaves it; informational; the reading before any adoption.
    if (state.surface === 'main') {
        const tab = await script<{ text: string; pending: boolean; transitive: string | null } | null>('const tab = document.querySelector(\'[data-testid="installed-tab"]\'); const aggregate = document.querySelector(\'[data-testid="section-box-transitive"]\'); return tab ? { text: (tab.textContent || "").replace(/\\s+/g, " ").trim(), pending: tab.hasAttribute("data-pending"), transitive: aggregate ? (aggregate.textContent || "").replace(/\\s+/g, " ").trim() : null } : null;');
        console.warn(`[pending] ${file}: ${tab === null ? 'no Installed tab' : `tab "${tab.text}", data-pending ${tab.pending ? 'present' : 'absent'}${tab.transitive === null ? '' : `, transitive group "${tab.transitive}"`}`}`);
    }
    // UX-P5.4 (DO 6, 7): the side bar's settle truth at the shot (measure waited for it) and the side bar's marks.
    if (state.surface === 'sidebar') {
        const pending = await script<boolean>('return document.querySelector(\'[data-testid="sidebar-settle"][data-pending]\') !== null;');
        console.warn(`[pending] ${file}: side bar, data-pending ${pending ? 'present' : 'absent'}`);
        await printSidebarMarks();
    }
    if (!HOVER_STATES.includes(state.name)) {
        await leaveWebview();
        await driverOf().actions().move({ x: 1, y: 1 }).perform();
    }
    const rect = await webviewRect(state.surface === 'main' ? 'nuiget-app' : 'nuiget-sidebar');
    const outer = outerScrollVerdict(...await outerFrameScroll(state.surface === 'main' ? 'nuiget-app' : 'nuiget-sidebar'));
    if (!outer.pass) {
        console.warn(`[capture] ${file}: not reachable (${outer.text})`);
        throw new Error(`${state.name} is not reachable: ${outer.text}`);
    }
    if (rect.width < capture.width - 0.5) {
        throw new Error(`${file}: the webview is ${rect.width} px wide, narrower than the capture`);
    }
    const dpr = await script<number>('return window.devicePixelRatio;');
    const windowName = file.replace(/\.png$/, '.window');
    await VSBrowser.instance.takeScreenshot(windowName);
    const dir = VSBrowser.instance.getScreenshotsDir();
    execFileSync(process.execPath, [
        path.resolve('scripts/crop-png.mjs'),
        path.join(dir, `${windowName}.png`),
        String(rect.x), String(rect.y), String(capture.width), String(rect.height),
        path.join(path.dirname(dir), file),
        String(dpr),
    ], { stdio: 'pipe' });
    console.warn(`[capture] ${file}: iframe.webview ${rect.x},${rect.y} ${rect.width}x${rect.height} (dpr ${dpr}), cropped ${capture.width}x${rect.height}, ${outer.text}`);
    return { png: path.join(dir, `${windowName}.png`), x: rect.x, y: rect.y, dpr };
}

/** The facts a marketing crop records (UX-P6.2, design-advisor opening ruling DO 6), read in the webview before the shot. */
interface MarketingFacts {
    focus: string;
    current: string;
    rows: number;
    defaultIcons: number;
    namesCut: number;
    headerRows: number;
    headerHeight: number | null;
    /** Follow-up 1 DO 3 (informational): the main list pane's width and the first visible row's name text in its box. */
    listPane: number | null;
    firstName: { text: number; box: number } | null;
}

/** UX-P6.2 DO 5: nothing focused, nothing focus-visible, nothing hovered; the current row and the details kept (main). */
const MARKETING_STILL = (surface: 'main' | 'sidebar'): string => `(() => {
    if (document.activeElement !== document.body) return false;
    if (document.querySelector(':focus-visible') !== null) return false;
    if (document.querySelector('[role="tab"]:hover, .nuiget-row-option:hover, button:hover') !== null) return false;
    if (${surface === 'main'}) {
        const panel = document.querySelector('[data-testid="package-details-panel"]');
        if (panel === null || /Select a package/.test(panel.textContent || '')) return false;
        if (document.querySelector('.nuiget-row-option[aria-current="true"], .nuiget-row-option[aria-selected="true"]') === null) return false;
    }
    return true;
})()`;

const READ_MARKETING_FACTS = `
const root = document.querySelector('[data-testid="nuiget-app"], [data-testid="nuiget-sidebar"]');
const view = root ? root.getBoundingClientRect() : { top: 0, bottom: innerHeight };
const rows = [...document.querySelectorAll('.nuiget-row-option')].filter(option => { const r = option.getBoundingClientRect(); return r.height > 0 && r.bottom > view.top && r.top < view.bottom; });
const defaultIcons = rows.filter(option => { const slot = option.closest('.nuiget-row') ? option.closest('.nuiget-row').querySelector('.nuiget-row-icon') : null; return slot !== null && slot.querySelector('[data-codicon="package"]') !== null; }).length;
const namesCut = rows.filter(option => { const name = option.querySelector('.nuiget-row-name'); if (!name) return false; const range = document.createRange(); range.selectNodeContents(name); return range.getBoundingClientRect().width > name.getBoundingClientRect().width + 0.01; }).length;
const current = document.querySelector('.nuiget-row-option[aria-current="true"], .nuiget-row-option[aria-selected="true"]');
const currentRow = current ? current.closest('[data-testid^="package-row-"]') || current.querySelector('[data-testid^="package-row-"]') : null;
const pane = document.querySelector('.nuiget-main-list');
const listPane = pane ? Math.round(pane.getBoundingClientRect().width * 10) / 10 : null;
const firstNameEl = rows.length > 0 ? rows[0].querySelector('.nuiget-row-name') : null;
const firstName = firstNameEl ? (() => { const range = document.createRange(); range.selectNodeContents(firstNameEl); return { text: Math.round(range.getBoundingClientRect().width * 10) / 10, box: Math.round(firstNameEl.getBoundingClientRect().width * 10) / 10 }; })() : null;
const header = document.querySelector('[data-testid="main-header"]');
const headerHeight = header ? Math.round(header.getBoundingClientRect().height * 10) / 10 : null;
return { focus: document.activeElement === document.body ? 'none' : document.activeElement.tagName.toLowerCase(), current: currentRow ? currentRow.dataset.testid.replace(/^package-row-/, '') : (current ? 'unnamed' : 'none'), rows: rows.length, defaultIcons, namesCut, headerRows: headerHeight === null ? 0 : headerHeight > 80 ? 2 : 1, headerHeight, listPane, firstName };`;

/** UX-P6.2 DO 2: Gateway's first Updates row made current, its details listed with no alert; presses nothing that writes. */
async function firstUpdateCurrent(): Promise<void> {
    await enterMainWebview();
    const first = await script<string | null>('const row = document.querySelector(\'[data-testid="updates-list"] [data-testid^="package-row-"]\'); return row ? row.dataset.testid : null;');
    if (first === null) {
        throw new Error('no row in the Updates list');
    }
    await currentDetails(first);
    await until(VERSIONS_LISTED, 'the version select listed, no alert in the details header', 60_000, 'versions');
}

/** UX-P6.2: one marketing cell, reached, stilled and shot into `marketing/`, with its sidecar; `leave` runs whatever threw before it. */
async function shootMarketingCell(marketing: MarketingState, theme: Theme): Promise<void> {
    const from = STATES.find(state => state.name === marketing.from);
    const reach = REACH[marketing.from];
    if (from === undefined || reach === undefined) {
        throw new Error(`no ready state ${marketing.from} for ${marketing.name}`);
    }
    const file = marketingCaptureFile(marketing, theme);
    await applyTheme(theme);
    await applyWidth(from, marketing.width);
    if (from.surface === 'main') {
        await freshMainPanel();
    }
    let failure: unknown;
    try {
        let facts: MarketingFacts;
        let retry: Recovery | undefined;
        try {
            // UX-P7.13c: the marketing reach, with its first update made current, recovers once from a lost nuget.org answer.
            retry = await reachWithRecovery({ file, surface: from.surface }, {
                reach: async () => {
                    await reach.reach();
                    if (marketing.then === 'first-update-current') {
                        await firstUpdateCurrent();
                    }
                },
                leave: reach.leave,
            });
            if (from.surface === 'main') {
                await enterMainWebview();
                // As measure() does: the transitions end, then the state's settled truths (a statement script, `settleOrReport`'s form).
                await until(NO_RUNNING_TRANSITION, 'the CSS transitions to end', 30_000);
                if (reach.settled !== undefined) {
                    await settleOrReport(marketing.from, reach.settled(), reach.settledFacts?.());
                }
                await parkMainPointer();
            } else {
                await enterSidebarWebview();
                await until(SIDEBAR_SETTLED, 'the side bar settled', 120_000);
                await parkSidebarPointer();
            }
            await script('if (document.activeElement && document.activeElement !== document.body) { document.activeElement.blur(); }');
            await until(MARKETING_STILL(from.surface), 'no focus, no focus ring, nothing hovered, the current row and its details kept', 30_000);
            facts = await script<MarketingFacts>(READ_MARKETING_FACTS);
            if (retry !== undefined) {
                // R10: a recovered cell shows no listed sentence at shot time.
                const left = await lossTextLeft();
                if (left !== undefined) {
                    notReachable(`loss text left after the recovery at shot time: "${left.text}" in ${left.testid}`);
                }
            }
        } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            console.warn(`[marketing] ${file}: not reachable (${reason})`);
            throw new Error(`${marketing.name} is not reachable: ${reason}`, { cause: error });
        }
        // The pointer stays where the park left it: moving it to the window's corner would keep the webview's last :hover.
        await leaveWebview();
        const rect = await webviewRect(from.surface === 'main' ? 'nuiget-app' : 'nuiget-sidebar');
        if (rect.width < marketing.width - 0.5) {
            throw new Error(`${file}: the webview is ${rect.width} px wide, narrower than the capture`);
        }
        const windowName = `marketing-${file.replace(/\.png$/, '')}.window`;
        await VSBrowser.instance.takeScreenshot(windowName);
        const dir = VSBrowser.instance.getScreenshotsDir();
        const outDir = path.join(path.dirname(dir), 'marketing');
        fs.mkdirSync(outDir, { recursive: true });
        const dpr = await script<number>('return window.devicePixelRatio;');
        execFileSync(process.execPath, [
            path.resolve('scripts/crop-png.mjs'),
            path.join(dir, `${windowName}.png`),
            String(rect.x), String(rect.y), String(marketing.width), String(rect.height),
            path.join(outDir, file),
            String(dpr),
        ], { stdio: 'pipe' });
        const sidecar = {
            state: marketing.name, from: marketing.from, theme, surface: marketing.surface,
            run: process.env.GITHUB_RUN_ID ?? 'local', ...SIDECAR_PROVENANCE, commit: process.env.GITHUB_SHA ?? 'local',
            vscode: VSBrowser.instance.version, chromium: host.chromium, platform: process.platform, dpr,
            width: marketing.width, height: Math.round(rect.height),
            defaultIcons: facts.defaultIcons, rows: facts.rows, namesCut: facts.namesCut, headerRows: facts.headerRows,
            // UX-P7.13c (R3): `check-readme-images.mjs --adopt` refuses a recovered marketing cell.
            ...(retry === undefined ? {} : { retry: { sentence: retry.sentence, wait: retry.wait, attempt1Ms: retry.attempt1Ms } }),
        };
        fs.writeFileSync(path.join(outDir, file.replace(/\.png$/, '.json')), JSON.stringify(sidecar, null, 2) + '\n');
        console.warn(`[marketing] ${file}: focus ${facts.focus}, hover none, current ${facts.current}`);
        console.warn(`[marketing] ${file}: ${marketing.width}x${Math.round(rect.height)}, header rows ${facts.headerRows}${facts.headerHeight === null ? '' : ` (${facts.headerHeight})`}, names cut ${facts.namesCut} of ${facts.rows}, default icons ${facts.defaultIcons} of ${facts.rows}${facts.listPane === null ? '' : `, list pane ${facts.listPane}`}${facts.firstName === null ? '' : `, first name ${facts.firstName.text} in ${facts.firstName.box}`}`);
    } catch (error) {
        failure = error;
    }
    if (reach.leave) {
        try {
            await (from.surface === 'main' ? enterMainWebview() : enterSidebarWebview());
            await reach.leave();
        } catch (leaveError) {
            if (failure === undefined) {
                failure = leaveError;
            } else {
                console.warn(`[marketing] ${file}: leave failed after an earlier error (${leaveError instanceof Error ? leaveError.message : String(leaveError)})`);
            }
        }
    }
    if (failure !== undefined) {
        throw failure;
    }
}

/** UX-P6.3: the folder the hero walk shoots into, beside `marketing/` under the run's screenshots. */
const heroDir = (): string => path.join(path.dirname(VSBrowser.instance.getScreenshotsDir()), 'hero');

/** UX-P6.3 (design-advisor opening ruling DO 7): nothing hovered; the focus where the frame says, in the box or in the dialog. */
const HERO_FOCUSED = (focus: 'search' | 'dialog'): string => `(() => {
    if (document.querySelector('[role="tab"]:hover, .nuiget-row-option:hover, button:hover') !== null) return false;
    const active = document.activeElement;
    if (${focus === 'search'}) {
        const box = document.querySelector('[data-testid="search-input"]');
        const popup = document.querySelector('[data-testid="search-suggestions"]');
        return active === box && box.value === ${JSON.stringify(HERO_PACKAGE)} && popup !== null && popup.querySelector('[role="option"]:not([aria-disabled="true"])') !== null;
    }
    const dialog = document.querySelector('[data-testid="confirm-dialog"]');
    return dialog !== null && active !== null && dialog.contains(active);
})()`;

/**
 * UX-P6.3: one hero frame, settled, its pointer parked, its focus where the frame says, cropped at the README body's width into
 * `hero/` with a sidecar that carries the frame's delay (architecture-advisor follow-up 1 DO 4; design-advisor opening ruling DO 7-8).
 * A predicate that does not hold throws `not reachable`; nothing is retried.
 */
async function shootHeroFrame(frame: HeroFrame): Promise<void> {
    const file = heroCaptureFile(frame);
    let facts: MarketingFacts;
    try {
        await enterMainWebview();
        await until(NO_RUNNING_TRANSITION, 'the CSS transitions to end', 30_000);
        await parkMainPointer();
        if (frame.focus === 'none') {
            await script('if (document.activeElement && document.activeElement !== document.body) { document.activeElement.blur(); }');
            await until(MARKETING_STILL('main'), 'no focus, no focus ring, nothing hovered, the current row and its details kept', 30_000);
        } else {
            await until(HERO_FOCUSED(frame.focus), frame.focus === 'search' ? 'the focus in the search box with its suggestions, nothing hovered' : 'the focus in the dialog, nothing hovered', 30_000);
        }
        facts = await script<MarketingFacts>(READ_MARKETING_FACTS);
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        console.warn(`[hero] ${frame.name}: not reachable (${reason})`);
        throw new Error(`${frame.name} is not reachable: ${reason}`, { cause: error });
    }
    await leaveWebview();
    const rect = await webviewRect('nuiget-app');
    if (rect.width < MARKETING_PANEL_WIDTH - 0.5) {
        throw new Error(`${file}: the webview is ${rect.width} px wide, narrower than the frame`);
    }
    const windowName = `hero-${file.replace(/\.png$/, '')}.window`;
    await VSBrowser.instance.takeScreenshot(windowName);
    const dir = VSBrowser.instance.getScreenshotsDir();
    fs.mkdirSync(heroDir(), { recursive: true });
    const dpr = await script<number>('return window.devicePixelRatio;');
    execFileSync(process.execPath, [
        path.resolve('scripts/crop-png.mjs'),
        path.join(dir, `${windowName}.png`),
        String(rect.x), String(rect.y), String(MARKETING_PANEL_WIDTH), String(rect.height),
        path.join(heroDir(), file),
        String(dpr),
    ], { stdio: 'pipe' });
    const sidecar = {
        state: frame.name, step: frame.step, focus: frame.focus, delayMs: frame.delayMs, theme: HERO_THEME,
        run: process.env.GITHUB_RUN_ID ?? 'local', ...SIDECAR_PROVENANCE, commit: process.env.GITHUB_SHA ?? 'local',
        vscode: VSBrowser.instance.version, chromium: host.chromium, platform: process.platform, dpr,
        width: MARKETING_PANEL_WIDTH, height: Math.round(rect.height),
        defaultIcons: facts.defaultIcons, rows: facts.rows, namesCut: facts.namesCut, headerRows: facts.headerRows,
    };
    fs.writeFileSync(path.join(heroDir(), file.replace(/\.png$/, '.json')), JSON.stringify(sidecar, null, 2) + '\n');
    console.warn(`[hero] ${frame.name}: ${MARKETING_PANEL_WIDTH}x${Math.round(rect.height)}, focus ${frame.focus}, hover none, current ${facts.current}, names cut ${facts.namesCut} of ${facts.rows}, default icons ${facts.defaultIcons} of ${facts.rows}`);
}

/** The hero frame of a name in `HERO_SEQUENCE`. */
const heroFrame = (name: string): HeroFrame => {
    const frame = HERO_SEQUENCE.find(entry => entry.name === name);
    if (frame === undefined) {
        throw new Error(`no hero frame ${name}`);
    }
    return frame;
};

/**
 * UX-P6.3 (architecture-advisor follow-up 1 DO 5; design-advisor opening ruling DO 2-5): the hero walk, one main panel on Gateway, with
 * existing helpers only. No step runs an operation or confirms: the install frame is the busy page script of kind `install`, ended by its
 * terminal event right after the shot, and the Update All dialog is left with Cancel. Browse hides the tab strip, so one fresh panel
 * separates the install frame from the Updates frames (follow-up 1, trigger 3's admitted fallback).
 */
async function walkHero(): Promise<void> {
    const rowTestId = `package-row-${HERO_PACKAGE.toLowerCase()}`;
    // 1, open: Gateway's Installed list with Newtonsoft.Json current, as `main-installed-details` reaches it.
    await gatewayInstalled();
    await scrollListTo('installed-list', 'package-row-newtonsoft.json');
    await currentDetails('package-row-newtonsoft.json');
    await until(VERSIONS_LISTED, 'the version select listed, no alert in the details header', 60_000);
    await shootHeroFrame(heroFrame('hero-01-installed'));
    // 2, search: the package's id typed, its suggestions open, the focus kept in the box.
    await enterMainWebview();
    await typeInSearch(HERO_PACKAGE, 'hero search');
    const suggestions = await findByTestId('search-suggestions', 60_000);
    await poll(async () => ((await suggestions.findElements(By.css('[role="option"]:not([aria-disabled="true"])'))).length > 0 ? true : undefined), 'a suggestion', 60_000);
    await shootHeroFrame(heroFrame('hero-02-search'));
    // 3, search: Browse results with the package current, its name whole in its row, the details offering Install.
    await enterMainWebview();
    await (await findByTestId('search-input')).sendKeys(Key.ENTER);
    await findByTestId('browse-list', 120_000);
    await until(`document.querySelector('[data-testid="browse-list"] [data-testid="${rowTestId}"]') !== null && ${BROWSE_ANSWERED}`, `the ${HERO_PACKAGE} Browse row, answered`);
    await currentDetails(rowTestId);
    await until(VERSIONS_LISTED, 'the version select listed, no alert in the details header', 60_000);
    const nameWhole = `(() => { const name = document.querySelector('[data-testid="${rowTestId}"] .nuiget-row-name'); if (!name) return false; const range = document.createRange(); range.selectNodeContents(name); return range.getBoundingClientRect().width <= name.getBoundingClientRect().width + 0.01; })()`;
    await until(nameWhole, `the ${HERO_PACKAGE} name whole in its row`, 10_000);
    await until('document.querySelector(\'[data-testid="install-update-button"]\')?.textContent.trim() === "Install"', 'the details\' button reading Install', 30_000);
    await shootHeroFrame(heroFrame('hero-03-browse'));
    // 4, install: the row and the details' button read Installing; ended by its terminal event right after the shot.
    await enterMainWebview();
    await markBusy('hero', HERO_BUSY_ROWS);
    try {
        // A Browse row is comfortable: its busy form is the spinner where its action stood and no status word (DS-STATE-6's "or a 16 px
        // spinner"); the details' button carries the word. busyRowHolds reads a compact Installed row's word, so the Browse form is written here.
        const row = `[data-testid="${rowTestId}"]`;
        await until([
            `document.querySelector('${row}').classList.contains("nuiget-row--busy")`,
            `document.querySelector('${row} .nuiget-row-option').getAttribute("aria-busy") === "true"`,
            `document.querySelector('${row} .nuiget-row-actions .nuiget-spinner svg[data-codicon="loading"]') !== null`,
            `document.querySelector('${row} [data-testid^="row-action-"]') === null`,
            'document.querySelector(\'[data-testid="install-update-button"]\')?.textContent.trim() === "Installing"',
        ].join(' && '), `the ${HERO_PACKAGE} row and the details' button Installing`, 10_000);
    } catch (error) {
        // Follow-up 1 trigger 2: the DOM reading goes to the design-advisor, so the failure prints what the row and the button show.
        const seen = await script<string>(`const row = document.querySelector('[data-testid="${rowTestId}"]'); const option = row && row.querySelector('.nuiget-row-option'); const button = document.querySelector('[data-testid="install-update-button"]'); return JSON.stringify({ rowClass: row ? row.className : null, ariaBusy: option ? option.getAttribute('aria-busy') : null, status: row ? (row.querySelector('.nuiget-row-status')?.textContent ?? null) : null, spinner: row ? row.querySelector('.nuiget-row-actions .nuiget-spinner') !== null : null, actions: row ? [...row.querySelectorAll('[data-testid^="row-action-"]')].map(el => el.dataset.testid) : null, context: row ? row.getAttribute('data-vscode-context') : null, button: button ? button.textContent.trim() : null, buttonDisabled: button ? button.disabled : null });`);
        console.warn(`[hero] hero-04-installing: not reachable (${seen})`);
        throw error;
    }
    await shootHeroFrame(heroFrame('hero-04-installing'));
    await enterMainWebview();
    await clearBusy('hero', HERO_BUSY_ROWS);
    // 5, update all: Gateway's Updates list with its first row current and its details.
    await freshMainPanel();
    await gatewayUpdates();
    await firstUpdateCurrent();
    await shootHeroFrame(heroFrame('hero-05-updates'));
    // 6, update all: the confirmation listing every update, the focus in the dialog; left with Cancel, never confirmed.
    await enterMainWebview();
    const label = 'document.querySelector(\'[data-testid="update-all-button"]\')';
    await until(`${label} !== null && !${label}.disabled && /^Update All \\(\\d+\\)$/.test(${label}.textContent.trim())`, 'Update All with a known count and no selection', 120_000);
    const count = Number(/\d+/.exec(await script<string>(`return ${label}.textContent.trim();`))?.[0]);
    await (await findByTestId('update-all-button', 10_000)).click();
    await findByTestId('confirm-dialog', 10_000);
    await until(`document.querySelectorAll('[data-testid="confirm-dialog"] .nuiget-dialog-list li').length === ${count}`, `${count} listed updates`, 10_000);
    await shootHeroFrame(heroFrame('hero-06-update-all'));
    await enterMainWebview();
    await cancelDialog();
}

/**
 * UX-P3.9 push 1 (design-advisor opening ruling, DO 1f): the code point the Extensions view's Refresh title action draws,
 * beside the `refresh` and `sync` code points of the pinned `@vscode/codicons`. Informational; never throws.
 */
async function workbenchRefreshGlyph(): Promise<void> {
    const pinned = (name: string): string => {
        try {
            const css = fs.readFileSync(path.resolve('node_modules/@vscode/codicons/dist/codicon.css'), 'utf8');
            const match = new RegExp(`\\.codicon-${name}:before \\{ content: "\\\\([0-9a-f]+)" \\}`).exec(css);
            return match ? `U+${match[1].toUpperCase()}` : 'unread';
        } catch {
            return 'unread';
        }
    };
    try {
        await leaveWebview();
        await (await new ActivityBar().getViewControl('Extensions'))?.openView();
        const glyph = await script<string | null>(`
const action = [...document.querySelectorAll('.part.sidebar .composite.title .action-label')].find(el => /refresh/i.test(el.getAttribute('aria-label') || el.title || ''));
if (!action) return null;
const content = getComputedStyle(action, '::before').content.replace(/^"|"$/g, '');
return content && content !== 'none' ? 'U+' + content.codePointAt(0).toString(16).toUpperCase() : 'no glyph';`);
        console.warn(`[probe] workbench refresh glyph: ${glyph ?? 'not found (no Refresh title action in the Extensions view)'} (refresh ${pinned('refresh')}, sync ${pinned('sync')})`);
    } catch (error) {
        console.warn(`[probe] workbench refresh glyph: not read (${error instanceof Error ? error.message.split('\n')[0] : String(error)})`);
    }
}

/** UX-P3.9 push 1 (DO 1e, 1g): the states whose chrome the probes read, once each, in the Modern UI pass of the `ui` lane. */
const CHROME_PROBE_STATES: readonly string[] = ['main-installed-single', 'sidebar-sections', 'sidebar-all-projects'];
const chromeProbed = new Set<string>();

/** In the webview: what the page shows at a point, and the boxes of a sidebar pane header's parts (DO 1e, 1g). */
const CHROME_PROBES = `
const state = arguments[0];
const label = el => !el ? 'nothing' : el.dataset && el.dataset.testid ? '[' + el.dataset.testid + ']' : (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/ +/)[0] : el.tagName.toLowerCase());
const hit = (x, y) => label(document.elementFromPoint(x, y)) + ' at ' + Math.round(x) + ',' + Math.round(y);
const lines = [];
if (state === 'main-installed-single') {
    const list = document.querySelector('[data-testid="installed-list"]');
    if (list) {
        const r = list.getBoundingClientRect();
        const bar = list.offsetWidth - list.clientWidth;
        lines.push('[probe] sash-hit main-installed-single list scrollbar: ' + (bar > 0 ? hit(r.right - bar / 2, r.top + r.height / 2) + ' (bar ' + bar + ')' : 'no scrollbar'));
    } else lines.push('[probe] sash-hit main-installed-single list scrollbar: no installed-list');
}
if (state === 'sidebar-sections') {
    const header = document.querySelector('[data-testid="section-box-updates"]');
    if (header) { const r = header.getBoundingClientRect(); lines.push('[probe] sash-hit sidebar-sections Updates header 3 px inside its top: ' + hit(r.left + r.width / 2, r.top + 3)); }
    else lines.push('[probe] sash-hit sidebar-sections Updates header: none');
    const list = document.querySelector('[data-testid="sidebar-installed-list"]');
    const listBox = list ? list.getBoundingClientRect() : null;
    const rows = [...document.querySelectorAll('[data-testid="sidebar-installed-list"] .nuiget-row-option')].filter(el => el.getBoundingClientRect().height > 0 && (!listBox || el.getBoundingClientRect().bottom <= listBox.bottom + 0.5));
    const last = rows[rows.length - 1];
    if (last) { const r = last.getBoundingClientRect(); lines.push('[probe] sash-hit sidebar-sections last Installed row 3 px inside its bottom: ' + hit(r.left + r.width / 2, r.bottom - 3)); }
    else lines.push('[probe] sash-hit sidebar-sections last Installed row: none');
}
if (state === 'sidebar-all-projects') {
    const box = document.querySelector('[data-testid="section-box-installed"]');
    if (box) {
        const b = box.getBoundingClientRect();
        const style = getComputedStyle(box);
        const part = el => { if (!el) return 'none'; const r = el.getBoundingClientRect(); return 'top ' + Math.round((r.top - b.top) * 10) / 10 + ', bottom ' + Math.round((b.bottom - r.bottom) * 10) / 10; };
        lines.push('[probe] pane-header centre sidebar-all-projects: header ' + Math.round(b.top) + '..' + Math.round(b.bottom) + ' (box-sizing ' + style.boxSizing + ', border-top ' + style.borderTopWidth + ' ' + style.borderTopStyle + ', border-bottom ' + style.borderBottomWidth + '); chevron ' + part(box.querySelector('.nuiget-section-toggle svg')) + '; count badge ' + part(box.querySelector('.nuiget-badge--count')) + '; title ' + part(box.querySelector('.nuiget-section-title')));
    } else lines.push('[probe] pane-header centre sidebar-all-projects: no section-box-installed');
}
return lines;`;

/** The chrome probes' lines for one state; a probe that throws prints `not read`. Moves nothing. */
async function chromeProbes(state: string): Promise<string[]> {
    try {
        return await script<string[]>(CHROME_PROBES, state);
    } catch (error) {
        return [`[probe] ${state}: not read (${error instanceof Error ? error.message.split('\n')[0] : String(error)})`];
    }
}

/**
 * This pass's `[fringe] host` reading (UX-P3.fix-4, follow-up 3), read at its first sidebar cell, where the side bar's title
 * label is not covered. A dialog cell judged before it waits in `deferredFringe` and prints its line once the pass has it, or
 * at the pass's end (UX-P3.9 design-advisor follow-up 5, DO 5).
 */
let hostReading: HostReading | undefined;
const deferredFringe: Array<{ state: string; width: number; theme: string; cell: string; png: string; lines: readonly TextLine[]; dpr: number }> = [];

/** A cell's `[fringe]` line and its DS-TYPE-10 lines under the pass's host reading; a pending line joins the pending list, a red hard one `red`. */
function judgeFringe(cell: { state: string; width: number; theme: string; cell: string; png: string; lines: readonly TextLine[]; dpr: number }, host: HostReading, red: string[]): void {
    const fringe = fringeOf(cell.cell, cell.png, cell.lines, cell.dpr, host);
    console.warn(fringe.text);
    for (const line of pixelRuleLines(cell.state, cell.width, cell.theme, LANE, fringe.result === undefined ? {} : { 'DS-TYPE-10': fringe.result })) {
        const text = formatLine(line);
        console.warn(text);
        if (line.status !== 'hard') {
            pendingLines.push(text);
        } else if (!line.pass) {
            red.push(`${line.name}: ${line.value}`);
        }
    }
}

/** Prints the line verdicts of a crop (DS-TYPE-10, `fringe.ts`), read with the decoder of `scripts/crop-png.mjs`; JSON in on stdin. */
const READ_FRINGE = 'const { decodePng } = await import(process.argv[1]); const { lineVerdicts } = await import(process.argv[2]); let input = \'\'; '
    + 'for await (const chunk of process.stdin) { input += chunk; } const { file, lines, dpr } = JSON.parse(input); '
    + 'console.log(JSON.stringify(lineVerdicts(decodePng(file), lines, dpr)));';

/** The verdict of every text line of a PNG taken at `dpr` (UX-P3.fix-4). */
function lineVerdictsOf(png: string, lines: readonly TextLine[], dpr: number): LineVerdict[] {
    const decoder = pathToFileURL(path.resolve('scripts/crop-png.mjs')).href;
    const reader = pathToFileURL(path.join(__dirname, '..', 'fringe.js')).href;
    return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', READ_FRINGE, decoder, reader], { encoding: 'utf8', input: JSON.stringify({ file: png, lines, dpr }) })) as LineVerdict[];
}

/**
 * A crop's `[fringe]` line and DS-TYPE-10's result (UX-P3.fix-4): a reading that throws prints `not read` and leaves the
 * rule without a result, which prints `not measurable (no pixels)`.
 */
function fringeOf(name: string, png: string, lines: readonly TextLine[], dpr: number, host: HostReading): { text: string; result?: { value: string; pass: boolean } } {
    try {
        const summary = summarize(lineVerdictsOf(png, lines, dpr));
        return { text: fringeLine(name, summary), result: fringeVerdict(summary, host) };
    } catch (error) {
        return { text: `[fringe] ${name}: not read (${error instanceof Error ? error.message.split('\n')[0] : String(error)})` };
    }
}

/**
 * `[fringe] host` (opening ruling, DO 9; follow-up 3): the side bar's own title label in a window screenshot, read as one
 * text line in the top document: the exemplar of DS-TYPE-10 and its condition. Never throws.
 */
async function hostFringe(windowPng: string, dpr: number): Promise<HostReading> {
    try {
        await leaveWebview();
        const label = await script<TextLine | null>(`
const element = document.querySelector('.part.sidebar .composite.title .title-label h2') || document.querySelector('.part.sidebar .title-label');
const node = element ? [...element.childNodes].find(child => child.nodeType === Node.TEXT_NODE && child.textContent.trim()) : undefined;
if (!element || !node) { return null; }
const range = document.createRange();
range.selectNodeContents(node);
const rect = range.getBoundingClientRect();
const m = /rgba?\\(([^)]+)\\)/.exec(getComputedStyle(element).color) || ['', '0,0,0'];
const p = m[1].split(',').map(Number);
const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
return { x: rect.left, y: rect.top, width: rect.width, height: rect.height, label: element.textContent.trim().slice(0, 20), color: [p[0], p[1], p[2]], visible: hit !== null && (hit === element || element.contains(hit)) };`);
        if (label === null) {
            console.warn('[fringe] host: not read (no side bar title label)');
            return 'not read';
        }
        const [verdict] = lineVerdictsOf(windowPng, [label], dpr);
        const reading: HostReading = verdict.skipped !== undefined ? 'not read' : verdict.greyscale ? 'greyscale' : 'lcd';
        console.warn(`[fringe] host: ${verdict.fringe}/${verdict.ink} (${verdict.skipped !== undefined ? `not read: ${verdict.skipped}` : reading}) "${label.label}"`);
        return reading;
    } catch (error) {
        console.warn(`[fringe] host: not read (${error instanceof Error ? error.message.split('\n')[0] : String(error)})`);
        return 'not read';
    }
}

/** Prints the RGBA of one device pixel of a PNG, read with the decoder of `scripts/crop-png.mjs`. */
const PIXEL_AT = 'const { decodePng } = await import(process.argv[1]); const [file, x, y] = process.argv.slice(2); const png = decodePng(file); '
    + 'const at = (Number(y) * png.width + Number(x)) * 4; console.log(JSON.stringify([...png.pixels.subarray(at, at + 4)]));';

/** The RGBA of the device pixel at `x`, `y` of a PNG. */
function pixelAt(png: string, x: number, y: number): number[] {
    const decoder = pathToFileURL(path.resolve('scripts/crop-png.mjs')).href;
    return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', PIXEL_AT, decoder, png, String(Math.round(x)), String(Math.round(y))], { encoding: 'utf8' })) as number[];
}

/** The axe-core the harness injects into a webview, as `theme.ui.test.ts` does. */
const AXE_SOURCE = fs.readFileSync(path.resolve('node_modules/axe-core/axe.min.js'), 'utf8');

/**
 * Runs in the webview: why the state's data is still arriving, or `''` once it is all there (UX-P0.23 design-advisor follow-up):
 * no busy element; each visible tab with its count (the slice is `ready`); every comfortable row with its authors (its
 * metadata arrived). The snapshot reads counts and marks that arrive after the crop.
 */
const UNSETTLED = `
const clauses = [];
if (document.querySelector('[aria-busy="true"]')) clauses.push('a busy element');
for (const id of ['installed-tab', 'updates-tab']) {
    const tab = document.querySelector('[data-testid="' + id + '"]');
    if (tab && tab.offsetParent !== null && !/[0-9]/.test(tab.textContent || '')) clauses.push(id + ' without a count');
}
// A Consolidate row names no authors by design (UX-P5.3b, opening ruling DO 3).
if ([...document.querySelectorAll('.nuiget-row--comfortable:not([data-row-kind])')].some(row => !row.querySelector('.nuiget-row-authors') && !row.querySelector('[aria-disabled="true"]') && row.closest('[data-testid="consolidate-list"]') === null)) clauses.push('a comfortable row without authors');
// UX-P5.1a (design-advisor ruling DO 5): the Installed tab's vulnerability count has not settled yet.
if (document.querySelector('[data-testid="installed-tab"][data-pending]')) clauses.push('installed-tab pending');
// UX-P5.4 (DO 6): the side bar's lite metadata has not settled yet.
if (document.querySelector('[data-testid="sidebar-settle"][data-pending]')) clauses.push('sidebar pending');
return clauses.join('; ');
`;

/**
 * UX-P2.fix-6: what the tree holds when the Unsupported project's leaf never came (the tab, the pin, the project's group row);
 * since UX-P7.fix-2 also the three markers `main-installed-all` settles on and the `unsettled` clause, as the Consolidate facts
 * print it, so a settle timeout can be classed from its log (UX-P7.0b's note, architecture DO 7 a). Since UX-P7.fix-5 one form for
 * the three All Projects states that settle through `settleAndPrint`, each with its own list, count and markers (UX-P7.fix-2's note).
 */
const allProjectsFacts = (listTestId: string, count: { label: string; testId: string }, cellPrefix: string, markers: readonly string[]): string => `
const unsettled = (() => { ${UNSETTLED} })();
const list = document.querySelector('[data-testid="${listTestId}"]');
if (list === null) return 'no ${listTestId}, unsettled "' + unsettled + '"';
const box = list.getBoundingClientRect();
const at = el => { if (el === null) return 'absent'; const rect = el.getBoundingClientRect(); return Math.round(rect.top) + '–' + Math.round(rect.bottom); };
const project = list.querySelector('[data-testid^="group-row-project-unsupported"]');
const item = project === null ? null : project.querySelector('[role="treeitem"]');
const rows = list.querySelectorAll('[data-index]').length;
return '${count.label} "' + (document.querySelector('[data-testid="${count.testId}"]')?.textContent ?? '') + '", clip y ' + Math.round(box.top) + '–' + Math.round(box.bottom)
    + ', scrollTop ' + Math.round(list.scrollTop) + ' of ' + list.scrollHeight + ', rendered ' + rows
    + ', tools folder y ' + at(list.querySelector('[data-testid="group-row-folder-tools"]'))
    + ', Unsupported group row y ' + at(project) + (item === null ? '' : ' expanded ' + item.getAttribute('aria-expanded') + ', busy ' + (project.querySelector('.nuiget-spinner') !== null))
    + ', unsupported cells ' + [...document.querySelectorAll('[data-testid^="${cellPrefix}"]')].map(el => el.dataset.testid).join(' ')
    + ', markers ' + ${JSON.stringify(markers)}
        .map(id => id + ' ' + (document.querySelector('[data-testid="' + id + '"]') === null ? 'absent' : 'present')).join(', ')
    + ', unsettled "' + unsettled + '"';
`;
const LEAF_FACTS = allProjectsFacts('installed-list', { label: 'tab', testId: 'installed-tab' }, 'installed-unsupported', ['installed-provisional-unsupported.csproj', 'installed-unsupported-unsupported.csproj', 'installed-empty-empty.csproj']);
/** UX-P7.fix-5: `main-updates-all`'s own facts, its list, tab and the markers `UPDATES_ALL_SETTLED` waits for. */
const UPDATES_ALL_FACTS = allProjectsFacts('updates-list', { label: 'tab', testId: 'updates-tab' }, 'updates-unsupported', ['updates-unsupported-unsupported.csproj', 'updates-empty-empty.csproj']);
/** UX-P7.fix-5: `sidebar-all-projects-tools`'s own facts, the side bar's Installed tree, its pane header and the markers `SIDEBAR_INSTALLED_TOOLS_SETTLED` waits for. */
const SIDEBAR_INSTALLED_TOOLS_FACTS = allProjectsFacts('sidebar-installed-list', { label: 'header', testId: 'section-header-installed' }, 'sidebar-installed-unsupported', ['sidebar-installed-empty-empty.csproj', 'sidebar-installed-unsupported-unsupported.csproj']);

/**
 * An All Projects list pinned at the Tools folder with every marker its hard rules read rendered and nothing unsettled, in one
 * evaluation (UX-P3.1b, architecture-advisor ruling on run 42263438578; the P2.fix-6 pin). A probe that has to move the pin
 * answers false: the virtualizer renders the new window after it, and the next probe reads it.
 */
const allProjectsSettled = (listTestId: string, markers: readonly string[], pinRow = 'group-row-folder-tools', pin: 'top' | 'top-or-end' = 'top'): string => `
const list = document.querySelector('[data-testid="${listTestId}"]');
if (list === null) return false;
const row = list.querySelector('[data-testid="${pinRow}"]');
if (row === null) { list.scrollTop += 300; return false; }
const delta = row.getBoundingClientRect().top - list.getBoundingClientRect().top;
${pin === 'top-or-end'
        // The sidebar's tree ends before the Tools row can reach the list's top: pinned at its end (UX-P3.7d). Only the exact end
        // settles: "within 1 px of it" let two outcomes 1 px apart through (run 43647226119, UX-P3.10 push E follow-up 2). A row
        // below the top by less than a pixel is at the top, so the jump to the end needs a whole pixel of delta (no oscillation).
        ? 'if (delta >= 1 && list.scrollHeight - list.clientHeight - list.scrollTop >= 0.5) { list.scrollTop = list.scrollHeight; return false; }\nconst atEnd = list.scrollTop >= list.scrollHeight - list.clientHeight - 1;\nif (Math.abs(delta) >= 1 && !(delta > 0 && atEnd)) { list.scrollTop += delta; return false; }'
        : 'if (Math.abs(delta) >= 1) { list.scrollTop += delta; return false; }'}
if (!${JSON.stringify(markers)}.every(id => document.querySelector('[data-testid="' + id + '"]') !== null)) return false;
const unsettled = (() => { ${UNSETTLED} })();
return unsettled === '';`;

/** `STATE_MARKERS['main-installed-all']` of `measure.ts`: the markers DS-STATE-1 reads in this state. */
const INSTALLED_ALL_SETTLED = (): string => allProjectsSettled('installed-list', ['installed-provisional-unsupported.csproj', 'installed-unsupported-unsupported.csproj', 'installed-empty-empty.csproj']);
/**
 * `STATE_MARKERS['main-consolidate']` of `measure.ts` (UX-P5.3b): the list at its top with the Newtonsoft.Json row, the tab's
 * count, the banner of the project not compared, the empty details pane, no bar and nothing unsettled, on one probe.
 */
const CONSOLIDATE_SETTLED = (): string => `
const list = document.querySelector('[data-testid="consolidate-list"]');
if (list === null) return false;
if (list.scrollTop !== 0) return false;
if (list.querySelector('[data-testid="package-row-newtonsoft.json"]') === null) return false;
if (!/[0-9]/.test(document.querySelector('[data-testid="consolidate-tab"]')?.textContent || '')) return false;
if (!['consolidate-incomplete-banner', 'details-empty'].every(id => document.querySelector('[data-testid="' + id + '"]') !== null)) return false;
if (document.querySelector('[data-testid="consolidate-progress"]') !== null) return false;
const unsettled = (() => { ${UNSETTLED} })();
return unsettled === '';`;
/** What `CONSOLIDATE_SETTLED` did not find, printed when it times out. */
const CONSOLIDATE_FACTS = `
const list = document.querySelector('[data-testid="consolidate-list"]');
const unsettled = (() => { ${UNSETTLED} })();
return 'list ' + (list === null ? 'absent' : 'scrollTop ' + Math.round(list.scrollTop) + ', rows ' + list.querySelectorAll('[role="option"]').length)
    + ', tab "' + (document.querySelector('[data-testid="consolidate-tab"]')?.textContent ?? 'absent') + '"'
    + ', markers ' + ['consolidate-incomplete-banner', 'details-empty', 'consolidate-progress'].filter(id => document.querySelector('[data-testid="' + id + '"]') !== null).join(' ')
    + ', unsettled "' + unsettled + '"';
`;
/**
 * The Consolidate pane of Newtonsoft.Json settled (UX-P5.3c, design-advisor opening ruling DO 9): the row selected, Consolidate...
 * enabled, the selector at a version in use, the facts of that version, at least two projects listed, no bar, nothing unsettled.
 */
const CONSOLIDATE_DETAILS_SETTLED = (): string => `
const option = document.querySelector('[data-testid="package-row-newtonsoft.json"] [role="option"]');
if (!option || option.getAttribute('aria-selected') !== 'true') return false;
const button = document.querySelector('[data-testid="consolidate-button"]');
if (!button || button.disabled || button.textContent.trim() !== 'Consolidate...') return false;
const select = document.querySelector('[data-testid="version-selector"]');
if (!select || select.disabled || !select.selectedOptions[0] || !/ \\((in use|in use, vulnerable)\\)$/.test(select.selectedOptions[0].textContent || '')) return false;
const term = [...document.querySelectorAll('.nuiget-details-info .nuiget-property-term')].find(el => el.textContent.trim() === 'Version');
if (!term || !term.nextElementSibling || term.nextElementSibling.textContent.trim() !== select.value) return false;
if (document.querySelectorAll('[data-testid="consolidate-projects"] .nuiget-property-term').length < 2) return false;
if (document.querySelector('[data-testid="details-progress"], [data-testid="consolidate-progress"]') !== null) return false;
const unsettled = (() => { ${UNSETTLED} })();
return unsettled === '';`;
/** What `CONSOLIDATE_DETAILS_SETTLED` did not find, printed when it times out. */
const CONSOLIDATE_DETAILS_FACTS = `
const select = document.querySelector('[data-testid="version-selector"]');
const button = document.querySelector('[data-testid="consolidate-button"]');
const unsettled = (() => { ${UNSETTLED} })();
return 'selected ' + (document.querySelector('[data-testid="package-row-newtonsoft.json"] [role="option"]')?.getAttribute('aria-selected') ?? 'absent')
    + ', button ' + (button ? (button.disabled ? 'disabled "' + (button.title || '') + '"' : 'enabled') + ' "' + button.textContent.trim() + '"' : 'absent')
    + ', select ' + (select ? (select.disabled ? 'disabled ' : '') + '"' + (select.selectedOptions[0]?.textContent ?? '') + '"' : 'absent')
    + ', projects ' + document.querySelectorAll('[data-testid="consolidate-projects"] .nuiget-property-term').length
    + ', bars ' + document.querySelectorAll('[data-testid="details-progress"], [data-testid="consolidate-progress"]').length
    + ', verified marks ' + document.querySelectorAll('[data-testid="package-details-panel"] [data-codicon="verified-filled"]').length
    + ', unsettled "' + unsettled + '"';
`;
/** `STATE_MARKERS['main-updates-all']` of `measure.ts`. */
const UPDATES_ALL_SETTLED = (): string => allProjectsSettled('updates-list', ['updates-unsupported-unsupported.csproj', 'updates-empty-empty.csproj']);
/** What the sidebar's Updates tree shows when its settle times out: the scroll box, the pin row, the markers and what is unsettled (UX-P3.7d). */
const SIDEBAR_UPDATES_FACTS = `
const list = document.querySelector('[data-testid="sidebar-updates-list"]');
if (list === null) return 'no sidebar-updates-list';
const row = list.querySelector('[data-testid="group-row-updates-folder-tools"]');
const unsettled = (() => { ${UNSETTLED} })();
return 'scrollTop ' + Math.round(list.scrollTop) + ' of ' + list.scrollHeight + ', client ' + list.clientHeight + ', rendered ' + list.querySelectorAll('[data-index]').length
    + ', tools row ' + (row === null ? 'absent' : 'at ' + Math.round(row.getBoundingClientRect().top - list.getBoundingClientRect().top))
    + ', markers ' + [...document.querySelectorAll('[data-testid^="sidebar-updates-empty-"], [data-testid^="sidebar-updates-unsupported-"]')].map(el => el.dataset.testid).join(' ')
    + ', unsettled "' + unsettled + '"';
`;
/** `STATE_MARKERS['sidebar-all-projects-updates']` of `measure.ts`, pinned at the Updates tree's Tools folder (UX-P3.7d). */
const SIDEBAR_UPDATES_ALL_SETTLED = (): string => allProjectsSettled('sidebar-updates-list', ['sidebar-updates-unsupported-unsupported.csproj', 'sidebar-updates-empty-empty.csproj'], 'group-row-updates-folder-tools', 'top-or-end');
/**
 * The scroll position a pinned sidebar tree settled on, printed after its settle (UX-P3.10 push E follow-up 2, DO 2), and
 * the tree's tab stop: its wrapper's test id, or its text, and the count of tab stops (UX-P3.fix-10, DO 6).
 */
const PIN_FACTS = (listTestId: string, pinRow: string): string => `
const list = document.querySelector('[data-testid="${listTestId}"]');
if (list === null) return 'no ${listTestId}';
const row = list.querySelector('[data-testid="${pinRow}"]');
const stops = list.querySelectorAll('[tabindex="0"]');
const stop = stops[0];
const stopName = stop === undefined ? 'none' : (stop.closest('[data-index]')?.getAttribute('data-testid') || (stop.textContent ?? '').replace(/\\s+/g, ' ').trim().slice(0, 60) || 'unnamed');
return 'scrollTop ' + Math.round(list.scrollTop * 10) / 10 + ' of ' + list.scrollHeight + ', client ' + list.clientHeight
    + ', tools row ' + (row === null ? 'absent' : 'at ' + Math.round((row.getBoundingClientRect().top - list.getBoundingClientRect().top) * 10) / 10)
    + ', tab stop "' + stopName + '", stops ' + stops.length;
`;
/** `sidebar-all-projects-tools`: the sidebar's Installed tree pinned at the Tools folder, its two leaves rendered (UX-P3.10, DO 2). */
const SIDEBAR_INSTALLED_TOOLS_SETTLED = (): string => allProjectsSettled('sidebar-installed-list', ['sidebar-installed-empty-empty.csproj', 'sidebar-installed-unsupported-unsupported.csproj'], 'group-row-folder-tools', 'top-or-end');

/** Polls a state's settle predicate; on a timeout prints the list's facts as a `[reach]` line, then fails. */
async function settleOrReport(state: string, predicate: string, facts = LEAF_FACTS): Promise<void> {
    try {
        await poll(async () => ((await script<boolean>(predicate)) ? true : undefined), `${state} settled (the pin, its markers, nothing unsettled)`, 120_000);
    } catch (error) {
        console.warn(`[reach] ${state}: ${await script<string>(facts)}`);
        throw error;
    }
}

/**
 * `settleOrReport` for the All Projects states with `LEAF_FACTS`, which also prints the facts once the state settled, as a
 * `[reach] <state> settled: …` line: the one reading of the facts on a green run, so their markers and `unsettled` clause are
 * seen before a timeout needs them (UX-P7.fix-2).
 */
async function settleAndPrint(state: string, predicate: string, facts = LEAF_FACTS): Promise<void> {
    await settleOrReport(state, predicate, facts);
    console.warn(`[reach] ${state} settled: ${await script<string>(facts)}`);
}

/** The settle wait's budget: bounded and never fatal. */
const SETTLE_MS = 120_000;

/** The states this run has audited (UX-P0.23): once per state, at its first capture. */
const audited = new Set<string>();

/**
 * UX-P0.23 (`a11y.ts`): the full axe ruleset over the page the state shows, layers open, and in the Modern UI pass the
 * snapshot of its accessible tree, written to `aria/<state>.json` beside the crops and compared with the committed one.
 * Prints the `[axe]` and `[aria]` lines; returns the axe failures, which fail the capture once the rule is `hard`.
 */
async function auditAccessibility(state: NamedState, retry?: Recovery): Promise<string[]> {
    await (state.surface === 'main' ? enterMainWebview() : enterSidebarWebview());
    const driver = driverOf();
    if (!(await script<boolean>('return typeof window.axe !== "undefined";'))) {
        await script(AXE_SOURCE);
    }
    // UX-P4.5 (design-advisor ruling of 2026-11-17, DO 6): a state whose loading cue moved until reduced motion stilled it reads
    // DS-MOTION-2 after its shot, before its hold is released, in the Modern UI pass.
    // What a held cell reads before its hold is released: DS-MOTION-2 and the live region.
    const heldFailures: string[] = [];
    if (LOOK === 'modern' && MOTION_STATES.includes(state.name)) {
        const motion = motionLines(state.name, await script<MotionFacts>(RUNNING_ANIMATIONS));
        printLines(motion.lines);
        if (MOTION_STATUS === 'hard') {
            heldFailures.push(...motion.failures.map(failure => `[motion] ${failure}`));
        }
    }
    // UX-P4.6 (design-advisor ruling of 2026-11-18, DO 11): a held loading cell's live region, read after its shot, before
    // its hold is released, in the Modern UI pass.
    if (LOOK === 'modern') {
        const live = liveLines(state.name, await script<string | null>(READ_LIVE));
        printLines(live.lines);
        heldFailures.push(...live.failures);
    }
    // After the shot and the measurements, never before them: the snapshot and axe read the state's settled data.
    if (!HELD_STATES.includes(state.name)) {
        const unsettled = NO_COUNT_STATES.includes(state.name) ? 'return document.querySelector(\'[aria-busy="true"]\') ? "a busy element" : "";' : UNSETTLED;
        try {
            await poll(async () => ((await script<string>(unsettled)) === '' ? true : undefined), 'the state\'s data to settle', SETTLE_MS);
        } catch {
            console.warn(`[aria] ${state.name}: not settled after ${SETTLE_MS / 1000} s (${await script<string>(unsettled)})`);
        }
    }
    if (LOOK === 'modern') {
        const tree = await script<{ nodes?: AriaNode[]; error?: string }>(ARIA_SNAPSHOT);
        if (tree.nodes === undefined) {
            console.warn(`[aria] ${state.name}: not read (${tree.error ?? 'no answer'})`);
        } else {
            // UX-P7.13c (R3): the snapshot of a recovered cell says so; a committed snapshot never carries `retry` (named-states.test.ts).
            const snapshot: AriaSnapshot & { retry?: { sentence: string; wait: string } } = { ...ariaSnapshot(state.name, tree.nodes, state.masks), ...(retry === undefined ? {} : { retry: { sentence: retry.sentence, wait: retry.wait } }) };
            const dir = path.join(path.dirname(VSBrowser.instance.getScreenshotsDir()), 'aria');
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, `${state.name}.json`), JSON.stringify(snapshot, null, 2) + '\n');
            const committedFile = path.resolve('src/test/ui/v2/aria', `${state.name}.json`);
            const committed = fs.existsSync(committedFile) ? JSON.parse(fs.readFileSync(committedFile, 'utf8')) as AriaSnapshot : undefined;
            console.warn(ariaLineFor(state.name, snapshot, committed));
        }
    }
    await driver.manage().setTimeouts({ script: 120_000 });
    const result = JSON.parse(await driver.executeAsyncScript<string>(RUN_FULL_AXE, AXE_EXTRA_RULES, AXE_NODES_PER_RULE, acceptedSelectors())) as FullAxe;
    // UX-P0.25: what axe left undecided outside the details pane is decided by scrolling or measured as pairs; no layer is
    // closed and every scroll is restored, so the state's later captures stay as they were.
    const undecided = result.undecidedContrast ?? [];
    let resolved: Resolved | undefined;
    if (undecided.length > 0) {
        try {
            resolved = JSON.parse(await driver.executeAsyncScript<string>(RESOLVE_CONTRAST, undecided, LAYER_SELECTOR)) as Resolved;
        } catch (error) {
            // A script timeout or a bad answer belongs to the resolve pass (CONTRAST_STATUS), not to the full run.
            resolved = { targets: undecided.length, decided: 0, violations: [], pairs: [], unresolved: undecided, error: error instanceof Error ? error.message : String(error) };
        }
    }
    const contrast = resolved === undefined ? { lines: [], failures: [] } : resolvedLines(state.name, 'dark-modern', resolved);
    // The full run's undecided contrast stands (with its AXE_PENDING owner) unless the resolve pass decided all of it with no
    // failure of its own: a violation, a pair below threshold, an unresolved node or an error keeps it.
    const unresolved = resolved === undefined ? undefined : { unresolved: contrast.failures.length };
    const { lines, failures } = axeLines(state.name, state.surface, result, undefined, undefined, undefined, unresolved);
    for (const line of [...lines, ...contrast.lines]) {
        console.warn(line);
        if (/\(pending [^)]+\)$/.test(line)) {
            pendingLines.push(line);
        }
    }
    return [...heldFailures, ...(FULL_AXE_STATUS === 'hard' ? failures : []), ...(CONTRAST_STATUS === 'hard' ? contrast.failures : [])];
}

/** The audit with its own errors caught: an error is a failure, which fails the capture only once the rule is `hard`. */
async function auditSafely(state: NamedState, retry?: Recovery): Promise<string[]> {
    try {
        return await auditAccessibility(state, retry);
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        console.warn(`[axe] ${state.name}: the audit failed: ${reason}`);
        return FULL_AXE_STATUS === 'hard' ? [`the audit failed: ${reason}`] : [];
    }
}

// ---- UX-P0.24: the keyboard walks and the motion check ---------------------------------------------------------------

/**
 * Runs in the webview: whether a list's hint (its `aria-describedby` text) holds `text`. A walk or a reach reads it before a
 * key that writes on an older build (Enter on a main Updates row, Delete on a main row before UX-P4.2a), so that an old
 * VSIX (`negative-control`, `--build-sha`) is never sent the key (design-advisor ruling of 2026-11-17, DO 11).
 */
const HINT_HAS = 'const list = document.querySelector(\'[data-testid="\' + arguments[0] + \'"]\'); const ids = (list && list.getAttribute("aria-describedby") || "").split(" ").filter(Boolean); return ids.map(id => (document.getElementById(id) || {}).textContent || "").join(" ").includes(arguments[1]);';
const hintHas = (listTestId: string, text: string): Promise<boolean> => script<boolean>(HINT_HAS, listTestId, text);

/** The Updates hint that says Enter writes nothing, and the Installed and Updates hint that says Delete asks (UX-P4.2a). */
const ENTER_SHOWS = 'Enter shows its details.';
const DELETE_ASKS = 'Delete (Cmd+Backspace) uninstalls it.';

/** Sends keys to the focused element of the webview the driver is in: the driver's action queue does not reach it (H48). */
const press = async (...keys: string[]): Promise<void> => {
    await (await driverOf().switchTo().activeElement()).sendKeys(...keys);
};

/** The focused element of the webview the driver is in (`DESCRIBE_FOCUS`), axe injected first. */
async function focused(rootTestId: string): Promise<FocusFacts> {
    if (!(await script<boolean>('return typeof window.axe !== "undefined";'))) {
        await script(AXE_SOURCE);
    }
    return script<FocusFacts>(DESCRIBE_FOCUS, rootTestId);
}

/** Tab from the search box: every stop until focus leaves the webview root, comes back to the search box, or 40 stops. */
async function walkTab(rootTestId: string, searchTestId: string): Promise<FocusFacts[]> {
    await (await findByTestId(searchTestId, 30_000)).click();
    const stops = [await focused(rootTestId)];
    for (let step = 0; step < 40; step++) {
        await press(Key.TAB);
        const stop = await focused(rootTestId);
        if (!stop.inRoot || stop.testid === searchTestId) {
            break;
        }
        stops.push(stop);
    }
    return stops;
}

/**
 * Runs in the webview: the focused option of the list `arguments[0]` as `row <posinset>` (`current row …` when it is the
 * row whose details show: `aria-current` in a multi-selectable list, `aria-selected` in a single-select one), else what has
 * focus.
 */
const ACTIVE_ROW = `
const el = document.activeElement;
if (!el || el === document.body) return 'body';
if (!el.closest('[data-testid="' + arguments[0] + '"]') || !el.matches('.nuiget-row-option, .nuiget-row-group')) return el.getAttribute('data-testid') || el.tagName.toLowerCase();
if (el.matches('.nuiget-row-group')) return 'group ' + el.getAttribute('aria-posinset');
const list = el.closest('.nuiget-listbox');
const current = list && list.getAttribute('aria-multiselectable') === 'true' ? el.getAttribute('aria-current') === 'true' : el.getAttribute('aria-selected') === 'true';
return (current ? 'current ' : '') + 'row ' + el.getAttribute('aria-posinset');
`;

const A_ROW = /^(current )?(row|group) /;
const activeRow = (listTestId: string): Promise<string> => script<string>(ACTIVE_ROW, listTestId);

const focusedTestId = async (): Promise<string> => (await script<string | null>('const el = document.activeElement; return el && el !== document.body ? el.getAttribute("data-testid") || el.tagName.toLowerCase() : "body";')) ?? 'body';

/**
 * The row keys of interaction model §5 that write nothing, on the list reached from the search box: Ctrl+DownArrow, Home,
 * ArrowDown, ArrowUp, End, Enter where it only shows the details (else `enter` says why it is not pressed), Ctrl+UpArrow.
 */
async function rowKeys(screen: KeyScreen, listTestId: string, searchTestId: string, enter: 'press' | 'later' | { skipped: string }): Promise<KeyOutcome[]> {
    const outcomes: KeyOutcome[] = [];
    await (await findByTestId(searchTestId, 30_000)).click();
    // An open list under the box keeps the arrows (ADR-013 Decision 6): close it first.
    if ((await script<string | null>('return document.querySelector(\'[data-testid="\' + arguments[0] + \'"]\').getAttribute("aria-expanded");', searchTestId)) === 'true') {
        await press(Key.ESCAPE);
    }
    await press(Key.chord(MODIFIER, Key.ARROW_DOWN));
    const landed = await activeRow(listTestId);
    outcomes.push({ path: 'search Ctrl+DownArrow', observed: A_ROW.test(landed) ? 'a row of the list' : landed, expected: 'a row of the list' });
    if (!A_ROW.test(landed)) {
        // The list reached with Tab instead, as the focus state's setup does, so that the row keys are still read.
        await poll(async () => {
            if (A_ROW.test(await activeRow(listTestId))) {
                return true;
            }
            await press(Key.TAB);
            return undefined;
        }, `${listTestId} reached with Tab`, 15_000);
    }
    const tree = await script<boolean>('return document.querySelector(\'[data-testid="\' + arguments[0] + \'"]\').getAttribute("role") === "tree";', listTestId);
    const readSize = (): Promise<number> => script<number>('return Number(document.activeElement.getAttribute("aria-setsize"));');
    let size = await readSize();
    const step = async (path: string, key: string, expected: string): Promise<void> => {
        await press(key);
        outcomes.push({ path, observed: (await activeRow(listTestId)).replace(/^current /, ''), expected });
    };
    if (tree) {
        // A grouped list (D48): the group row comes first and the package rows count among themselves.
        await step('rows Home', Key.HOME, 'group 1');
        // The level-1 set size checks the declared tail: a group added or removed fails until `KEYS_TREE_TAIL` follows.
        const declared = KEYS_TREE_TAIL[screen];
        outcomes.push({ path: 'rows Home groups', observed: String(await readSize()), expected: declared === undefined ? 'no KEYS_TREE_TAIL entry' : String(declared.groups) });
        await step('rows ArrowDown', Key.ARROW_DOWN, 'row 1');
        size = await readSize();
        await step('rows ArrowUp', Key.ARROW_UP, 'group 1');
    } else {
        await step('rows Home', Key.HOME, 'row 1');
        await step('rows ArrowDown', Key.ARROW_DOWN, size > 1 ? 'row 2' : 'row 1');
        await step('rows ArrowUp', Key.ARROW_UP, 'row 1');
    }
    // UX-P4.3: a page on and back, then type-ahead to the row below the first; expectations name no package or count.
    const facts = (): Promise<{ index: number; inView: boolean }> => script<{ index: number; inView: boolean }>(ACTIVE_FACTS, listTestId);
    const relation = (before: { index: number }, after: { index: number; inView: boolean }): string =>
        `${after.index > before.index ? 'a later row' : after.index < before.index ? 'an earlier row' : 'the same row'}${after.inView ? ', in view' : ', out of view'}`;
    const single = !tree && size <= 1;
    const beforePage = await facts();
    await press(Key.PAGE_DOWN);
    const afterDown = await facts();
    outcomes.push({ path: 'rows PageDown', observed: relation(beforePage, afterDown), expected: single ? 'the same row, in view' : 'a later row, in view' });
    await press(Key.PAGE_UP);
    outcomes.push({ path: 'rows PageUp', observed: relation(afterDown, await facts()), expected: single ? 'the same row, in view' : 'an earlier row, in view' });
    await press(Key.HOME);
    const letter = await script<string>(NEXT_ROW_LETTER, listTestId);
    await press(letter);
    outcomes.push({ path: 'rows type-ahead', observed: (await activeRow(listTestId)).replace(/^current /, ''), expected: tree ? 'row 1' : single ? 'row 1' : 'row 2' });

    // A tree's tail is the screen's declaration in `KEYS_TREE_TAIL` (End on its last treeitem, interaction model §5), checked
    // by the level-1 set size read at Home; a tree screen without an entry fails, never guessed.
    if (tree) {
        const tail = treeTail(screen, size);
        if (tail === undefined) {
            outcomes.push({ path: 'rows End', observed: await activeRow(listTestId), expected: 'no KEYS_TREE_TAIL entry' });
        } else {
            await step('rows End', Key.END, tail.end);
            await step('rows ArrowUp from End', Key.ARROW_UP, tail.upFromEnd);
        }
    } else {
        await step('rows End', Key.END, `row ${size}`);
    }
    // Enter on the row active before it: a tree's is the row up from End (`KEYS_TREE_TAIL`), a flat list's its last row.
    const enterExpected = `current ${tree ? treeTail(screen, size)?.upFromEnd ?? 'no KEYS_TREE_TAIL entry' : `row ${size}`}`;
    if (enter === 'press' && screen === 'main-updates' && !(await hintHas(listTestId, ENTER_SHOWS))) {
        outcomes.push({ path: 'rows Enter', observed: `not pressed: the hint lacks "${ENTER_SHOWS}" (a build where Enter writes)`, expected: enterExpected });
    } else if (enter === 'press') {
        await press(Key.ENTER);
        const current = await poll(async () => {
            const now = await activeRow(listTestId);
            return now.startsWith('current ') ? now : undefined;
        }, 'the row made current', 10_000).catch(() => activeRow(listTestId));
        outcomes.push({ path: 'rows Enter', observed: current, expected: enterExpected });
    } else if (enter === 'later') {
        // The screen presses Enter itself, last, where the key leaves the frame (the sidebar's, UX-P4.2b).
    } else {
        outcomes.push({ path: 'rows Enter', observed: '', expected: '', skipped: enter.skipped });
    }
    await press(Key.chord(MODIFIER, Key.ARROW_UP));
    outcomes.push({ path: 'rows Ctrl+UpArrow', observed: await focusedTestId(), expected: searchTestId });
    return outcomes;
}

/** Runs in the webview: whether focus is inside an open dialog. */
const FOCUS_IN_DIALOG = 'const el = document.activeElement; return Boolean(el && el.closest(\'[role="alertdialog"], [role="dialog"]\'));';

/**
 * The bulk dialog of the Installed list by keyboard (`main-installed-bulk-dialog`'s path, never confirmed): opened with
 * Enter on its button, Tab kept inside, closed with Escape, focus back on the opener; the selection is put back after.
 */
async function dialogKeys(): Promise<KeyOutcome[]> {
    const outcomes: KeyOutcome[] = [];
    await scrollListTo('installed-list', 'package-row-serilog');
    await toggleIntoSelection('package-row-serilog');
    await script('document.querySelector(\'[data-testid="uninstall-selected-button"]\').focus();');
    await press(Key.ENTER);
    await findByTestId('confirm-dialog', 10_000);
    outcomes.push({ path: 'dialog open', observed: (await script<boolean>(FOCUS_IN_DIALOG)) ? 'focus inside the dialog' : 'focus outside the dialog', expected: 'focus inside the dialog' });
    let inside = true;
    for (let step = 0; step < 6; step++) {
        await press(Key.TAB);
        inside = inside && (await script<boolean>(FOCUS_IN_DIALOG));
    }
    outcomes.push({ path: 'dialog Tab ×6', observed: inside ? 'focus stays inside' : 'focus left the dialog', expected: 'focus stays inside' });
    await press(Key.ESCAPE);
    const closed = await poll(async () => ((await driverOf().findElements(By.css('[data-testid="confirm-dialog"]'))).length === 0 ? true : undefined), 'the dialog closed', 10_000).then(() => true, () => false);
    outcomes.push({ path: 'dialog Escape', observed: closed ? 'closed' : 'still open', expected: 'closed' });
    if (!closed) {
        await cancelDialog();
    }
    outcomes.push({ path: 'dialog restore', observed: await focusedTestId(), expected: 'uninstall-selected-button' });
    await scrollListTo('installed-list', 'package-row-serilog');
    const option = await optionOf('package-row-serilog');
    await driverOf().actions().keyDown(MODIFIER).click(option).keyUp(MODIFIER).perform();
    await poll(async () => ((await option.getAttribute('aria-selected')) !== 'true' ? true : undefined), 'package-row-serilog out of the selection', 10_000);
    return outcomes;
}

/**
 * The Consolidate pane and its confirmation from the keyboard (UX-P5.fix-18, architecture-advisor opening ruling DO 4): Enter on the
 * Newtonsoft.Json row shows its pane, Tab reaches Consolidate..., Enter opens the confirmation on Cancel, Tab stays inside, Escape
 * closes it and the focus returns to the button. Never Ctrl+Enter, Confirm, Space or Delete; each step is an outcome, never a throw.
 */
async function consolidateDialogKeys(): Promise<KeyOutcome[]> {
    const outcomes: KeyOutcome[] = [];
    const option = await driverOf().findElement(By.css('[data-testid="consolidate-list"] [data-testid="package-row-newtonsoft.json"] .nuiget-row-option'));
    await script('arguments[0].focus();', option);
    await press(Key.ENTER);
    const current = await poll(async () => {
        const row = await activeRow('consolidate-list');
        return row.startsWith('current ') ? row : undefined;
    }, 'the Consolidate row current', 10_000).catch(async () => activeRow('consolidate-list'));
    outcomes.push({ path: 'dialog row Enter', observed: current, expected: 'current row 1' });
    const settled = await poll(async () => ((await script<boolean>(CONSOLIDATE_DETAILS_SETTLED())) ? true : undefined), 'the Consolidate pane settled', 60_000).then(() => true, () => false);
    if (!settled) {
        outcomes.push({ path: 'dialog pane', observed: await script<string>(CONSOLIDATE_DETAILS_FACTS), expected: 'settled' });
        return outcomes;
    }
    const passed: string[] = [];
    for (let step = 0; step < 6 && (await focusedTestId()) !== 'consolidate-button'; step++) {
        await press(Key.TAB);
        passed.push(await focusedTestId());
    }
    outcomes.push({ path: 'row Tab to consolidate-button', observed: passed.join(' → '), expected: 'sash → version-selector → consolidate-button' });
    if ((await focusedTestId()) !== 'consolidate-button') {
        outcomes.push({ path: 'dialog open', observed: 'not pressed: the focus is not on consolidate-button', expected: 'confirm-dialog-cancel' });
        return outcomes;
    }
    await press(Key.ENTER);
    const opened = await findByTestId('confirm-dialog', 10_000).then(() => true, () => false);
    outcomes.push({ path: 'dialog open', observed: opened ? await focusedTestId() : 'no dialog', expected: 'confirm-dialog-cancel' });
    if (!opened) {
        return outcomes;
    }
    let inside = true;
    for (let step = 0; step < 6; step++) {
        await press(Key.TAB);
        inside = inside && (await script<boolean>(FOCUS_IN_DIALOG));
    }
    outcomes.push({ path: 'dialog Tab ×6', observed: inside ? 'focus stays inside' : 'focus left the dialog', expected: 'focus stays inside' });
    await press(Key.ESCAPE);
    const closed = await poll(async () => ((await driverOf().findElements(By.css('[data-testid="confirm-dialog"]'))).length === 0 ? true : undefined), 'the dialog closed', 10_000).then(() => true, () => false);
    outcomes.push({ path: 'dialog Escape', observed: closed ? 'closed' : 'still open', expected: 'closed' });
    if (!closed) {
        await cancelDialog();
    }
    outcomes.push({ path: 'dialog restore', observed: await focusedTestId(), expected: 'consolidate-button' });
    return outcomes;
}

/**
 * The Delete key on an Installed row (UX-P4.2a): it opens the confirmation on Cancel, Escape closes it, and the row is
 * active again; never confirmed, the box never ticked. On a build whose hint does not say Delete asks, the key is not
 * pressed and the path is red.
 */
async function deleteKeys(): Promise<KeyOutcome[]> {
    await scrollListTo('installed-list', 'package-row-serilog');
    const option = await optionOf('package-row-serilog');
    await script('arguments[0].focus();', option);
    const before = await activeRow('installed-list');
    if (!(await hintHas('installed-list', DELETE_ASKS))) {
        return [{ path: 'rows Delete', observed: `not pressed: the hint lacks "${DELETE_ASKS}" (a build where Delete writes)`, expected: 'confirm-dialog-cancel' }];
    }
    const outcomes: KeyOutcome[] = [];
    await press(Key.DELETE);
    const opened = await findByTestId('confirm-dialog', 10_000).then(() => true, () => false);
    outcomes.push({ path: 'rows Delete', observed: opened ? await focusedTestId() : 'no dialog', expected: 'confirm-dialog-cancel' });
    await press(Key.ESCAPE);
    const closed = await poll(async () => ((await driverOf().findElements(By.css('[data-testid="confirm-dialog"]'))).length === 0 ? true : undefined), 'the dialog closed', 10_000).then(() => true, () => false);
    outcomes.push({ path: 'rows Delete Escape', observed: closed ? 'closed' : 'still open', expected: 'closed' });
    if (!closed) {
        await cancelDialog();
    }
    outcomes.push({ path: 'rows Delete restore', observed: await activeRow('installed-list'), expected: before });
    return outcomes;
}

/**
 * The Delete key on an Updates row of the main panel and on a side bar Installed row (UX-P5.1a push 0, architecture-advisor
 * ruling of 2026-11-21 DO 1; the P4 phase review): it opens the confirmation with the focus on Cancel, Enter on Cancel closes
 * it, and the row is active again; never confirmed, the box never ticked. On a build whose hint does not say Delete asks, the
 * key is not pressed and the path is red.
 */
async function deleteCancelKeys(listTestId: string, rowTestId: string): Promise<KeyOutcome[]> {
    await scrollListTo(listTestId, rowTestId);
    // Scoped to the list: the side bar's Installed and Updates panes can both show the id.
    const option = await driverOf().findElement(By.css(`[data-testid="${listTestId}"] [data-testid="${rowTestId}"] .nuiget-row-option`));
    await script('arguments[0].focus();', option);
    const before = await activeRow(listTestId);
    if (!(await hintHas(listTestId, DELETE_ASKS))) {
        return [{ path: 'rows Delete', observed: `not pressed: the hint lacks "${DELETE_ASKS}" (a build where Delete writes)`, expected: 'confirm-dialog-cancel' }];
    }
    const outcomes: KeyOutcome[] = [];
    await press(Key.DELETE);
    const opened = await findByTestId('confirm-dialog', 10_000).then(() => true, () => false);
    const focused = opened ? await focusedTestId() : 'no dialog';
    outcomes.push({ path: 'rows Delete', observed: focused, expected: 'confirm-dialog-cancel' });
    // Leave with Cancel: Enter on the focused Cancel button; any other focus is closed by the Cancel button itself, never by a confirm.
    if (focused === 'confirm-dialog-cancel') {
        await press(Key.ENTER);
    }
    const closed = await poll(async () => ((await driverOf().findElements(By.css('[data-testid="confirm-dialog"]'))).length === 0 ? true : undefined), 'the dialog closed', 10_000).then(() => true, () => false);
    outcomes.push({ path: 'rows Delete Cancel', observed: closed ? 'closed' : 'still open', expected: 'closed' });
    if (!closed) {
        await cancelDialog();
    }
    outcomes.push({ path: 'rows Delete restore', observed: await activeRow(listTestId), expected: before });
    return outcomes;
}

/** Runs in the webview: the active row's index in the list and whether its box lies inside the list's (UX-P4.3). */
const ACTIVE_FACTS = 'const list = document.querySelector(\'[data-testid="\' + arguments[0] + \'"]\'); const row = document.activeElement && document.activeElement.closest(\'[data-index]\'); if (!list || !row) { return { index: -1, inView: false }; } const a = row.getBoundingClientRect(); const b = list.getBoundingClientRect(); return { index: Number(row.getAttribute("data-index")), inView: a.top >= b.top - 1 && a.bottom <= b.bottom + 1 };';

/** Runs in the webview: the first character of the name of the row below the active one (the active one in a one-row list). */
const NEXT_ROW_LETTER = 'const list = document.querySelector(\'[data-testid="\' + arguments[0] + \'"]\'); const row = document.activeElement && document.activeElement.closest(\'[data-index]\'); const index = row ? Number(row.getAttribute("data-index")) : 0; const next = list.querySelector(\'[data-index="\' + (index + 1) + \'"]\') || row; const name = next && (next.querySelector(".nuiget-row-name") || next.querySelector("[data-testid^=\\"section-header-\\"]") || next); return (name.textContent || "").trim().charAt(0);';

/** Runs in the main panel's webview: the selected tab and the row made current, as `<tab test id>, <row test id>`. */
const MAIN_SHOWN = 'const tab = document.querySelector(\'[role="tab"][aria-selected="true"]\'); const row = document.querySelector(\'.nuiget-row-option[aria-current="true"]\'); return (tab ? tab.getAttribute("data-testid") : "no tab") + ", " + (row ? (row.closest(\'[data-testid^="package-row-"]\') || row).getAttribute("data-testid") : "no current row");';

/** The sidebar hint that says Enter opens the main panel; an older build's hints lack it, and its Enter writes. */
const ENTER_OPENS = 'Enter opens the package in the main panel.';

/**
 * Enter on a sidebar row, the walk's last steps (UX-P4.2b, design-advisor ruling of 2026-11-17, DO 9): the Serilog row of the
 * Updates pane, then of the Installed pane; each opens the main panel on the row's own tab with the row current, read from
 * the panel's frame. Each press is behind the hint guard, so an older build is never sent a key that writes.
 */
async function sidebarEnterKeys(): Promise<KeyOutcome[]> {
    const outcomes: KeyOutcome[] = [];
    const enterOn = async (path: string, listTestId: string, expected: string): Promise<void> => {
        await driverOf().actions().clear();
        await enterSidebarWebview();
        if (!(await hintHas(listTestId, ENTER_OPENS))) {
            outcomes.push({ path, observed: `not pressed: the hint lacks "${ENTER_OPENS}" (a build where Enter writes)`, expected });
            await leaveWebview();
            return;
        }
        await script('arguments[0].focus();', await driverOf().findElement(By.css(`[data-testid="${listTestId}"] [data-testid="package-row-serilog"] .nuiget-row-option`)));
        await press(Key.ENTER);
        await leaveWebview();
        await enterMainWebview();
        const shown = await poll(async () => {
            const now = await script<string>(MAIN_SHOWN);
            return now === expected ? now : undefined;
        }, `${path}: the main panel on ${expected}`, 30_000).catch(() => script<string>(MAIN_SHOWN));
        outcomes.push({ path, observed: shown, expected });
        await leaveWebview();
    };
    await leaveWebview();
    await enterOn('updates rows Enter', 'sidebar-updates-list', 'updates-tab, package-row-serilog');
    await enterOn('rows Enter', 'sidebar-installed-list', 'installed-tab, package-row-serilog');
    return outcomes;
}

/** Prints a walk's or a check's lines, the pending ones into the run's pending list. */
function printLines(lines: readonly string[]): void {
    for (const line of lines) {
        console.warn(line);
        if (/\(pending [^)]+\)$/.test(line)) {
            pendingLines.push(line);
        }
    }
}

/** A screen's walk: the tab sequence from its search box, then its keys; fails only once `KEYS_STATUS` is `hard`. */
async function walkScreen(screen: KeyScreen, rootTestId: string, searchTestId: string, keys: () => Promise<KeyOutcome[]>): Promise<void> {
    // The settled state the ARIA snapshot reads: a tab's name arrives with its count (design-advisor ruling of 2026-10-25).
    try {
        await poll(async () => ((await script<string>(UNSETTLED)) === '' ? true : undefined), 'the screen\'s data to settle', SETTLE_MS);
    } catch {
        console.warn(`[keys] ${screen}: not settled after ${SETTLE_MS / 1000} s (${await script<string>(UNSETTLED)})`);
    }
    const stops = await walkTab(rootTestId, searchTestId);
    const { lines, failures } = keysLines(screen, stops, await keys());
    printLines(lines);
    if (KEYS_STATUS === 'hard' && failures.length > 0) {
        throw new Error(`[keys] ${screen}: ${failures.join('; ')}`);
    }
}

/** The state whose default capture a walk's screen is set up like. */
const stateNamed = (name: string): NamedState => {
    const state = STATES.find(candidate => candidate.name === name);
    if (state === undefined) {
        throw new Error(`no named state ${name}`);
    }
    return state;
};

// ---- UX-P0.26: the in-page timings -----------------------------------------------------------------------------------

/** Utility's packages that Gateway lacks: its own rows, told apart from the rows the list showed before. */
const UTILITY_ROW = installedRowOf(['system.commandline', 'spectre.console', 'csvhelper', 'yamldotnet', 'nodatime']);
/** A Utility row whose details no earlier test opens. */
const DETAILS_ID = 'system.commandline';
/** A text no earlier test searches for with Enter: the host has no answer for it yet. */
const SEARCH_TEXT = 'Humanizer';

const PROVISIONAL_FLAG = { name: 'provisional', predicate: PROVISIONAL, seen: 'a provisional list came first', unseen: 'no provisional list (the first answer was the evaluated one)' };

/**
 * A reopen, its lists cached: the recorder starts once the driver reaches the content frame, and every mark may be there
 * by then (an upper bound). The session's first open is not timed: the exemplar test closes every editor before a read
 * could wait for it, and a wait there would move the captures (run 41025682652).
 */
const PANEL_OPEN: PerfChain = {
    label: 'panel open again',
    context: 'Gateway, its lists cached by the captures',
    start: { kind: 'load' },
    marks: [
        { name: 'first row', predicate: INSTALLED_ROW },
        { name: 'authoritative list', predicate: authoritative(INSTALLED_ROW) },
        { name: 'icons', predicate: icons(INSTALLED_ROW) },
    ],
    flags: [PROVISIONAL_FLAG],
};

const REFRESH: PerfChain = {
    label: 'refresh',
    context: 'Gateway, every resource invalidated by the Refresh button',
    start: { kind: 'event', type: 'pointerdown', selector: '[data-testid="refresh-button"]' },
    marks: [{ name: 'list settled', predicate: SETTLED, after: 'revalidating' }],
    flags: [{ name: 'revalidating', predicate: REVALIDATING, seen: 'the list revalidated', unseen: 'no revalidation seen' }, PROVISIONAL_FLAG],
};

const PROJECT_CHOSEN: PerfChain = {
    label: 'project chosen',
    context: 'Utility, not read since the Refresh',
    start: { kind: 'event', type: 'change', selector: '[data-testid="project-selector"]' },
    marks: [
        { name: 'first row', predicate: UTILITY_ROW },
        { name: 'authoritative list', predicate: authoritative(UTILITY_ROW) },
        { name: 'icons', predicate: icons(UTILITY_ROW) },
    ],
    flags: [PROVISIONAL_FLAG],
};

const SELECT: PerfChain = {
    label: 'select',
    context: `${DETAILS_ID} in Utility's Installed list, its details not read before`,
    start: { kind: 'event', type: 'pointerdown', selector: `[data-testid="package-row-${DETAILS_ID}"] .nuiget-row-option` },
    marks: [{ name: 'details', predicate: details(DETAILS_ID) }, { name: 'dependencies', predicate: dependencies(DETAILS_ID) }],
};

/** `search` (a new text: the line P5.9a's gate reads) and `search again` (the same text, its answer cached). */
const searchChain = (label: 'search' | 'search again'): PerfChain => ({
    label,
    context: `"${SEARCH_TEXT}"${label === 'search' ? ', not searched before' : ' again'}, Enter in the search box`,
    start: { kind: 'event', type: 'keydown', selector: '[data-testid="search-input"]', key: 'Enter' },
    marks: [{ name: 'first result', predicate: BROWSE_ROW }],
});

/** Waits at most `timeoutMs` for the marks of the armed `chain`, disarms its recorder and prints its lines. */
async function finishChain(chain: PerfChain, timeoutMs: number): Promise<void> {
    let result: PerfResult | null;
    try {
        result = await poll(async () => {
            const read = await script<PerfResult | null>(READ_PERF);
            return perfComplete(chain, read) ? read : undefined;
        }, `the marks of ${chain.label}`, timeoutMs);
    } catch {
        result = await script<PerfResult | null>(READ_PERF).catch(() => null);
    }
    await script(STOP_PERF).catch(() => undefined);
    printLines(perfLines(chain, result, timeoutMs));
}

/** Arms `chain` in the webview the driver is in, acts, and prints the chain. */
async function timeChain(chain: PerfChain, act: () => Promise<void>, timeoutMs = 60_000): Promise<void> {
    await script(perfRecorder(chain));
    await act();
    await finishChain(chain, timeoutMs);
}

/**
 * A new main panel with the recorder of a `load` chain armed as soon as the driver reaches the content frame: the
 * outer frame's pending frame as well as its active one, once the static `#root` is written and before the bundle has
 * rendered, when the driver is that quick. A mark already shown is then an upper bound.
 */
async function openMainPanelTimed(chain: PerfChain): Promise<void> {
    await leaveWebview();
    const editors = new EditorView();
    if ((await editors.getOpenEditorTitles()).includes('nUIget')) {
        await editors.closeEditor('nUIget');
    }
    await openMainPanel();
    const driver = driverOf();
    const install = perfRecorder(chain, '#root');
    const deadline = Date.now() + 60_000;
    // No pause between tries: each costs a few WebDriver round trips, and the first rows can follow the bundle closely.
    for (;;) {
        try {
            await driver.switchTo().defaultContent();
            for (const outer of await driver.findElements(By.css('iframe.webview'))) {
                await driver.switchTo().frame(outer);
                for (const inner of await driver.findElements(By.css('iframe#active-frame, iframe#pending-frame'))) {
                    await driver.switchTo().frame(inner);
                    if (await script<boolean>(install)) {
                        return;
                    }
                    await driver.switchTo().parentFrame();
                }
                await driver.switchTo().defaultContent();
            }
        } catch {
            // A frame that went away while it was entered is "not yet".
        }
        if (Date.now() > deadline) {
            throw new Error('the new main panel\'s content frame was not reached in 60 s');
        }
    }
}

/** Clears the search box with Escape until the tabs are back (a first Escape may close the suggestions only). */
async function clearSearch(): Promise<void> {
    const box = await findByTestId('search-input', 30_000);
    await poll(async () => {
        if ((await driverOf().findElements(By.css('[data-testid="tab-bar"]'))).length > 0 && (await box.getAttribute('value')) === '') {
            return true;
        }
        await box.click();
        await box.sendKeys(Key.ESCAPE);
        return undefined;
    }, 'the tabs back after Escape', 10_000);
    await waitForTestIdGone('browse-list', 10_000);
}

/** One step of the timings: a step that throws prints why it was not measured, and the next one runs. */
async function perfStep(label: string, run: () => Promise<void>): Promise<void> {
    try {
        await run();
    } catch (error) {
        console.warn(`[perf] ${label}: not measured (${error instanceof Error ? error.message : String(error)})`);
    }
}

/** Whether this run has printed its `[probe] scrollbar` line. */
let scrollbarProbed = false;

/**
 * UX-P0.22 (V15, ADR-011 Decision 6): once per run, at the first capture with a list that scrolls, the bar's thickness, the
 * root's `scrollbar-color` and the thumb's pixel in the window PNG against the slider token over the track's backdrop
 * (the track is transparent). The thumb is sampled at the bar's centre line, near its top: at `scrollTop` 0 it starts there.
 */
function probeScrollbar(state: NamedState, capture: Capture, layout: Layout, shot: Shot): void {
    const scroller = layout.root ? layout.scrollbar.scrollers.find(candidate => candidate.size > 0) ?? layout.scrollbar.scrollers[0] : undefined;
    // Once per pass, at its first cell with a list that scrolls: the head of a sharded pass takes it (UX-P7.16a, DO 1).
    if (scrollbarProbed || scroller === undefined || !RUNS_HEAD) {
        return;
    }
    scrollbarProbed = true;
    const x = shot.x + scroller.right - scroller.size / 2;
    const y = shot.y + scroller.top + Math.min(scroller.thumb / 2, 6);
    const [r, g, b] = pixelAt(shot.png, x * shot.dpr, y * shot.dpr);
    const { expected, match } = thumbVerdict(layout.scrollbar.slider, scroller.backdrop, [r, g, b]);
    const verdict = expected === undefined ? 'no expected colour' : `${match ? 'the token colour' : 'not the token colour'} ${expected}`;
    console.warn(`[probe] scrollbar ${captureFile(state.name, capture)}: ${scroller.label} ${scroller.size} px, :root scrollbar-color ${layout.scrollbar.rootColor || 'unset'}, `
        + `thumb rgb(${r}, ${g}, ${b}) at ${Math.round(x)},${Math.round(y)}, slider ${layout.scrollbar.slider || 'unset'} over ${scroller.backdrop || 'nothing'}: ${verdict}`);
}

/** The run's host, for each capture's fingerprint (UX-P0.15): set in `before`. */
const host = { chromium: 'unknown', image: process.env.ImageOS ? `${process.env.ImageOS} ${process.env.ImageVersion ?? ''}`.trim() : process.platform };

/** What the webview says about a capture before its screenshot: the root's font facts and the masks' rectangles. */
interface CaptureFacts {
    fontFamily: string;
    font: string;
    referenceWidth: number;
    dpr: number;
    masks: Array<{ selector: string; rects: CropRect[]; occludedBy?: OccludedBy & { matched: number; opaque: boolean } }>;
}

/** One line per mask cut by a layer (UX-P5.fix-33): the layer's box and radius, or why the rectangles stayed whole. */
function printMaskCuts(file: string, facts: CaptureFacts): void {
    for (const mask of facts.masks) {
        const layer = mask.occludedBy;
        if (layer === undefined) {
            continue;
        }
        const [box] = layer.rects;
        console.warn(layer.cut && box
            ? `[mask] ${file}: ${mask.selector} cut by ${layer.selector} ${box.x},${box.y},${box.w},${box.h} radius ${layer.radius}`
            : `[mask] ${file}: ${mask.selector} not cut (matched ${layer.matched}, opaque ${layer.opaque})`);
    }
}

/**
 * Writes the crop's sidecar `<state>.<theme>.<width>.json` beside it (UX-P0.15, `golden.ts`): the masks as rectangles in
 * the crop, the state's tolerance and the fingerprint `scripts/compare-goldens.mjs` reads.
 */
function writeSidecar(state: NamedState, capture: Capture, facts: CaptureFacts, retry?: Recovery): void {
    const file = captureFile(state.name, capture);
    const sidecar: Sidecar = {
        state: state.name, theme: capture.theme, look: capture.look, width: capture.width, tolerance: state.diffTolerance,
        masks: state.masks.map((mask, index) => {
            const fact = facts.masks[index];
            const entry: Sidecar['masks'][number] = { selector: mask.selector, reason: mask.reason, rects: fact?.rects ?? [] };
            if (fact?.occludedBy !== undefined) {
                const { selector, radius, rects, cut } = fact.occludedBy;
                entry.occludedBy = { selector, radius, rects, cut };
            }
            return entry;
        }),
        fingerprint: {
            fontFamily: facts.fontFamily, font: facts.font, referenceWidth: facts.referenceWidth, dpr: facts.dpr,
            vscode: VSBrowser.instance.version, chromium: host.chromium, image: host.image,
        },
        run: process.env.GITHUB_RUN_ID ?? 'local',
        ...SIDECAR_PROVENANCE,
        // UX-P7.13c (R3): a recovered cell says so; `compare-goldens.mjs --adopt` refuses it.
        ...(retry === undefined ? {} : { retry: { sentence: retry.sentence, wait: retry.wait, attempt1Ms: retry.attempt1Ms } }),
    };
    fs.writeFileSync(path.join(path.dirname(VSBrowser.instance.getScreenshotsDir()), sidecarFile(file)), JSON.stringify(sidecar, null, 2) + '\n');
}

/** The pending lines of this run, printed again at its end. */
const pendingLines: string[] = [];

/**
 * Helper 3's parity: the exemplar's controls (`docs/design/workbench/<look>.json`, measured on the `ui` lane with VS Code
 * 1.140.0) in every lane, and this run's own controls, measured once at its start (UX-P0.11), printed beside them as
 * information (UX-P2.fix-2: D22's "same ExTester session" is the `ui` lane's).
 */
const exemplarHeights = (look: string): WorkbenchHeights => {
    const file = JSON.parse(fs.readFileSync(path.resolve('docs/design/workbench', `${look}.json`), 'utf8')) as { widgets: Record<string, { height: number } | null> };
    return Object.fromEntries(Object.entries(file.widgets).flatMap(([name, widget]) => (widget === null ? [] : [[name, widget.height]])));
};
const workbench: WorkbenchHeights = exemplarHeights(LOOK);
let laneWorkbench: WorkbenchHeights = {};

let lookReported = false;

const READ_DOCUMENT = 'const doc = document.documentElement; return { width: doc.clientWidth, height: doc.clientHeight, scrollWidth: doc.scrollWidth, scrollHeight: doc.scrollHeight };';

/**
 * The virtualized tree's numbers (design-advisor, UX-P2.1e; informational): the scroller, its sizer, the rendered rows and
 * their heights, and the items of the sets a rendered row belongs to (an unrendered group's children are not counted).
 */
const READ_VIRTUAL = `
const list = document.querySelector('[data-testid="installed-list"]');
if (list === null) return null;
const scroller = list.matches('.nuiget-listbox') ? list : list.querySelector('.nuiget-listbox');
const sizer = list.querySelector('.nuiget-listbox-sizer');
const rows = sizer === null ? [] : [...sizer.children].filter(row => row.hasAttribute('data-index'));
const sets = new Map();
let parent = '';
for (const row of rows) {
    const item = row.querySelector('[role="treeitem"]') ?? row;
    const level = Number(item.getAttribute('aria-level'));
    const size = Number(item.getAttribute('aria-setsize'));
    if (row.getAttribute('data-row-kind') === 'group') parent = row.getAttribute('data-index');
    sets.set(level === 1 ? 'root' : parent + '/' + level, size);
}
return {
    client: scroller.clientHeight,
    scroll: scroller.scrollHeight,
    sizer: sizer === null ? 0 : sizer.getBoundingClientRect().height,
    rendered: rows.length,
    heights: rows.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0),
    items: [...sets.values()].reduce((sum, size) => sum + size, 0),
    // UX-P2.fix-5: where the list stands and where the Direct header sits against its clip (DS-GRID-2b's inView).
    scrollTop: Math.round(scroller.scrollTop * 10) / 10,
    clip: (() => { const box = scroller.getBoundingClientRect(); return Math.round(box.top) + '–' + Math.round(box.bottom); })(),
    direct: (() => { const box = list.querySelector('[data-testid="section-box-direct"]'); if (box === null) return 'absent'; const rect = box.getBoundingClientRect(); return Math.round(rect.top) + '–' + Math.round(rect.bottom); })(),
};
`;

/** MS-8's reference: the chrome of the first state measured at each surface, theme, width and look (UX-P0.12). */
const chromeReferences = new Map<string, ChromeReference>();

/**
 * The look's elements of the state's artboard spec (`docs/design/artboards/<state>.spec.json`, UX-P0.27a) when the
 * capture has the spec's theme and width, else undefined: helper 8's input (UX-P0.13).
 */
function specFor(state: NamedState, capture: Capture): SpecLook | undefined {
    const file = path.resolve('docs/design/artboards', `${artboardOf(state.name)}.spec.json`);
    if (!fs.existsSync(file)) {
        return undefined;
    }
    const spec = JSON.parse(fs.readFileSync(file, 'utf8')) as ArtboardSpec;
    return spec.theme === capture.theme && spec.width === capture.width ? spec.looks[capture.look] : undefined;
}

/**
 * DS-OVERFLOW-4 (UX-P3.7b): the side bar's visible view-title actions in the top document, the `...` item left out (the
 * research probe's `sidebar_title` count).
 */
const VIEW_TITLE_ACTIONS = `return [...document.querySelectorAll('.part.sidebar .title-actions .action-item')].filter(item => {
    const label = item.querySelector('.action-label');
    const more = label !== null && (label.classList.contains('codicon-toolbar-more') || /more actions/i.test(label.getAttribute('aria-label') ?? ''));
    return !more && item.getBoundingClientRect().width > 0;
}).length;`;

/**
 * Measures the state the driver has just reached (UX-P0.10, `measure.ts`): one `[measure]` line per rule that applies;
 * returns the names of the red `hard` rules.
 */
async function measure(state: NamedState, capture: Capture): Promise<{ red: string[]; layout: Layout; overflowHard: boolean }> {
    let viewTitleActions: number | undefined;
    if (state.surface === 'sidebar') {
        await leaveWebview();
        viewTitleActions = await script<number>(VIEW_TITLE_ACTIONS);
    }
    await (state.surface === 'main' ? enterMainWebview() : enterSidebarWebview());
    // UX-P5.4 (DO 6): a side bar cell is measured and shot once its lite metadata has settled for the view (the marks are in).
    if (state.surface === 'sidebar') {
        try {
            await until(SIDEBAR_SETTLED, 'the side bar\'s lite metadata settled', 60_000);
        } catch {
            console.warn(`[pending] ${captureFile(state.name, capture)}: side bar, data-pending present`);
            throw new Error(`${state.name} is not reachable: the side bar's lite metadata did not settle`);
        }
    }
    await until(NO_RUNNING_TRANSITION, 'the CSS transitions to end', 30_000);
    // A state that declares its settled truths has them re-checked here, before the collector reads (UX-P3.1b).
    const settled = REACH[state.name]?.settled;
    if (settled !== undefined) {
        await settleOrReport(state.name, settled(), REACH[state.name]?.settledFacts?.());
    }
    const layout = { ...await script<Layout>(COLLECT_LAYOUT, state.surface === 'main' ? 'nuiget-app' : 'nuiget-sidebar', RAMP, TOLERANCES.gapMembership, TOLERANCES.containment, cellList(state.name)), viewTitleActions };
    const key = `${state.surface} ${capture.theme} ${capture.width} ${capture.look}`;
    const before = chromeReferences.get(key);
    // Measured against the reference as it stood; then an element (or first row) the reference lacked joins it.
    const reference = before === undefined ? undefined : { ...before, chrome: { ...before.chrome } };
    const red: string[] = [];
    // The look of a capture is the document's (UX-P1.3): a run whose host shows another look than its name measures nothing true.
    if (layout.root) {
        if (!lookReported) {
            console.warn(`[capture] data-look "${layout.endOfP0.dataLook}" on the document element (${state.name})`);
            lookReported = true;
        }
        if (layout.endOfP0.dataLook !== capture.look) {
            red.push(`data-look "${layout.endOfP0.dataLook}" in a ${capture.look} capture`);
        }
    }
    const lines = measureLines(state.name, layout, capture.look, workbench, reference, capture.width, specFor(state, capture), capture.theme, laneWorkbench, LANE);
    if (layout.root) {
        const merged = before ?? { state: state.name, chrome: {}, firstRow: undefined };
        for (const [name, rect] of Object.entries(layout.chrome)) {
            merged.chrome[name] ??= rect ?? undefined;
        }
        merged.firstRow ??= layout.firstRow ?? undefined;
        merged.documentWidth ??= layout.documentWidth ?? undefined;
        // DS-ROW-2 across views reads the Browse rows against these (UX-P3.2).
        if (state.name === ROW_LEFTS_REFERENCE) {
            merged.rowLefts ??= rowLeftsOf(state.name, layout);
        }
        chromeReferences.set(key, merged);
    }
    for (const line of lines) {
        const text = formatLine(line);
        console.warn(text);
        if (line.status === 'hard') {
            if (!line.pass) {
                red.push(`${line.name}: ${line.value}`);
            }
        } else {
            pendingLines.push(text);
        }
    }
    return { red, layout, overflowHard: lines.some(line => line.name.startsWith('DS-OVERFLOW-6@') && line.status === 'hard') };
}

/** This run's captures: the lane's set (Tier A in this run's look for the `ui` job and macOS), theme by theme, the default width of each surface first. */
const laneJobs = LANE === 'matrix'
    ? matrixCaptures(SHARD_THEME, SHARD_PART)
    : LANE === 'floor'
        ? floorCaptures()
        : STATES.filter(isReady).flatMap(state => state.captures.filter(capture => capture.look === LOOK).map(capture => ({ state, capture })));
const isDefaultWidth = (job: { state: NamedState; capture: Capture }): boolean =>
    job.capture.width === (job.state.surface === 'main' ? PANEL_WIDTH : SIDEBAR_WIDTH);
/** A zoomed state (UX-P4.10) is captured by the last nested describe, never in the per-cell loop: its zoom would outlive a failed cell. */
const zoomJobs = laneJobs.filter(job => job.state.zoomLevel !== undefined);
const passJobs = laneJobs
    .filter(job => job.state.zoomLevel === undefined)
    .map((job, order) => ({ ...job, order }))
    .sort((a, b) => MATRIX_THEMES.indexOf(a.capture.theme) - MATRIX_THEMES.indexOf(b.capture.theme)
        || Number(!isDefaultWidth(a)) - Number(!isDefaultWidth(b))
        || a.order - b.order);
/** This process's cells: the shard's (UX-P7.16a), each block whole and in the pass's order; the whole pass when no shard is named. */
const jobs = passJobs.filter(job => SHARD === undefined || uiShard(job.state, job.capture) === SHARD);
/**
 * The run-wide "once" readings (UX-P7.16a, design-advisor ruling DO 1): the shard that holds a state's first cell in the whole pass's
 * order takes its audit and its chrome probes, never a shard that meets the state later; within that shard a later cell of the state
 * takes them when the first cell failed before them, as the whole pass does.
 */
const firstShardOf = new Map<string, UiShard | undefined>();
for (const job of passJobs) {
    if (!firstShardOf.has(job.state.name)) {
        firstShardOf.set(job.state.name, LANE === 'ui' ? uiShard(job.state, job.capture) : undefined);
    }
}
const takesOnce = (state: NamedState): boolean => SHARD === undefined || firstShardOf.get(state.name) === SHARD;

/**
 * The sha256 of the installed extension's bundles (UX-P7.16a, architecture-advisor follow-up 1 DO 3): `dist/*.js` and `dist/*.css` of
 * the nUIget folder under `<storage>/extensions`, each as `<name> <sha256>` in name order, hashed together; `none` when no folder holds them.
 */
function installedBundle(storage: string): string {
    const extensions = path.join(storage, 'extensions');
    const folders = fs.existsSync(extensions) ? fs.readdirSync(extensions).filter(name => /^gasrulle\.nuiget-/i.test(name)).sort() : [];
    if (folders.length !== 1) {
        return folders.length === 0 ? 'none' : `ambiguous (${folders.join(', ')})`;
    }
    const dist = path.join(extensions, folders[0], 'dist');
    const files = fs.existsSync(dist) ? fs.readdirSync(dist).filter(name => /\.(js|css)$/.test(name)).sort() : [];
    if (files.length === 0) {
        return 'none';
    }
    const list = files.map(name => `${name} ${createHash('sha256').update(fs.readFileSync(path.join(dist, name))).digest('hex')}\n`).join('');
    return createHash('sha256').update(list).digest('hex');
}

/** The width and height of a PNG, from its IHDR chunk. */
const pngSize = (png: Buffer): string => `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;

describe(`named states (${LANE} lane, ${LOOK} look)`, () => {
    before(async function () {
        // The workbench phases (at most about 3 minutes when every control is absent) and the panel's first list.
        this.timeout(600_000);
        if (LANE === 'ui' && LOOK === 'modern' && RUNS_HEAD) {
            for (const state of STATES) {
                if (typeof state.status === 'object') {
                    console.warn(`[capture] ${state.name}: not captured (pending ${state.status.pending})`);
                }
            }
        }
        // The provenance of every crop of this run. The suite never sizes the window (ChromeDriver cannot on Electron):
        // the window VS Code opened, and the size of a window screenshot, show here.
        const window = await windowSize();
        const chromium = /Chrome\/(\d+)/.exec(await script<string>('return navigator.userAgent;'))?.[1] ?? 'unknown';
        host.chromium = chromium;
        const dpr = await script<number>('return window.devicePixelRatio;');
        const png = Buffer.from(await driverOf().takeScreenshot(), 'base64');
        // A shard names itself and the bundle it installed (UX-P7.16a): the aggregate fails when the shards' bundles differ.
        const sharded = SHARD === undefined ? '' : ` shard ${SHARD} bundle ${installedBundle(path.dirname(path.dirname(VSBrowser.instance.getScreenshotsDir())))}`;
        console.warn(`[capture] lane ${LANE}${SHARD_PART === undefined ? '' : ` part ${SHARD_PART}`} vscode ${VSBrowser.instance.version} chromium ${chromium} ${process.platform} dpr ${dpr} look ${LOOK} window ${window.width}x${window.height} png ${pngSize(png)}${sharded}`);
        // The workbench of this run, in its look (UX-P0.11): written next to the crops as workbench.<look>.json, the
        // file docs/design/workbench/<look>.json is copied from.
        const widgets = await measureWorkbench();
        for (const [name, widget] of Object.entries(widgets)) {
            console.warn(`[workbench] ${name}: ${widget === null ? 'absent' : `${widget.height} (${widget.selector})`}`);
        }
        laneWorkbench = Object.fromEntries(Object.entries(widgets).flatMap(([name, widget]) => (widget === null ? [] : [[name, widget.height]])));
        const crops = path.dirname(VSBrowser.instance.getScreenshotsDir());
        fs.mkdirSync(crops, { recursive: true });
        fs.writeFileSync(path.join(crops, `workbench.${LOOK}.json`), JSON.stringify({
            look: LOOK, lane: LANE, vscode: VSBrowser.instance.version, chromium, platform: process.platform, dpr, window: `${window.width}x${window.height}`,
            run: process.env.GITHUB_RUN_ID ?? 'local', widgets,
        }, null, 2) + '\n');
        await openSidebarView();
        await openMainPanel();
        await enterMainWebview();
        // The dense workspace's six projects, discovered across its two folders.
        await optionFor('Unsupported.csproj');
    });

    afterEach(async function () {
        // UX-P5.fix-5 (architecture-advisor opening ruling DO 5): a side bar busy cell's report is ended here too, with its own
        // time, since a case Mocha timed out never ran its `leave` and nothing else resets the side bar's document.
        const title = this.currentTest?.title ?? '';
        if (title.startsWith('sidebar-installed-busy.')) {
            this.timeout(60_000);
            await leaveWebview();
            // Budgets inside the hook's: a side bar that cannot be entered fails with the poll's named error, not the hook's timeout.
            await enterSidebarWebview(30_000);
            await script<number>(CLEAR_BUSY_SOURCE, 'sidebar-installed-busy', SIDEBAR_BUSY_ROWS.length);
            await until('document.querySelectorAll(\'.nuiget-row--busy, .nuiget-row-option[aria-busy="true"]\').length === 0', 'no side bar row busy after the busy cell', 10_000);
        }
        await leaveWebview();
    });

    if (LANE === 'ui' && RUNS_HEAD) {
        // First, so the captures start from the side bar width it restores. A probe that logs and goes on, as the heights
        // of the `before` do: a step that fails prints `[exemplar] <step>: <reason>` and leaves its entries out; a test of
        // its own, so its time is its own and not the `before`'s (UX-P0.14).
        it(`workbench exemplar, ${LOOK} look (UX-P0.14)`, async function () {
            this.timeout(300_000);
            const started = Date.now();
            const exemplar = await measureExemplar();
            const paint = (look: LookMeasure | null): string => (look === null ? 'absent' : `background ${look.background}, outline ${look.outline} ${look.outlineOffset}`);
            for (const [name, state] of Object.entries(exemplar.rowStates)) {
                console.warn(`[exemplar] row ${name}: ${paint(state.row)}, list focused ${state.listFocused}, classes "${state.row?.classes ?? ''}"`);
            }
            for (const label of exemplar.editor.navbarLabels) {
                const indicator = Object.entries(label.pseudo).map(([which, box]) => `::${which} ${box?.height} ${box?.background} ${box?.borderBottom}`).join(', ');
                console.warn(`[exemplar] navbar label "${label.classes}": ${label.fontSize}/${label.fontWeight} ${label.textTransform}, line ${label.lineHeight}, padding ${label.padding}, colour ${label.color}, border-bottom ${label.borderBottom}${indicator ? `, ${indicator}` : ''}`);
            }
            console.warn(`[exemplar] editor header: ${exemplar.editor.header === null ? 'absent' : `padding ${exemplar.editor.header.padding}, ${exemplar.editor.header.rect.w}x${exemplar.editor.header.rect.h}`}`);
            for (const [width, parts] of Object.entries(exemplar.sideBarWidths)) {
                console.warn(`[exemplar] side bar ${width}: viewlet "${parts.viewlet?.classes ?? ''}", row ${parts.row?.rect.h ?? 'absent'}, icon ${parts.icon === null ? 'hidden' : `${parts.icon.rect.w}x${parts.icon.rect.h}`}`);
            }
            // UX-P5.fix-14 (design-advisor opening ruling DO 1): the focused invalid Search box.
            const invalid = exemplar.invalidInput;
            console.warn(invalid === undefined || invalid === null
                ? `[exemplar] invalid input: ${invalid === null ? 'the Search box never carried error' : 'not read'}`
                : `[exemplar] invalid input: classes "${invalid.classes}", focused ${invalid.focused}, border ${invalid.border.width} ${invalid.border.style} ${invalid.border.colour}, box outline ${invalid.boxOutline.width} ${invalid.boxOutline.style} ${invalid.boxOutline.colour} ${invalid.boxOutline.offset}, field outline ${invalid.fieldOutline.width} ${invalid.fieldOutline.style} ${invalid.fieldOutline.colour} ${invalid.fieldOutline.offset}`);
            // UX-P5.fix-23 (design-advisor opening ruling DO 1): the Extensions box's placeholder at each side bar width.
            for (const [width, reading] of Object.entries(exemplar.placeholders)) {
                console.warn(reading.found
                    ? `[exemplar] placeholder ${width}: "${reading.text}" ${reading.scrollWidth} of ${reading.clientWidth} px, text ${reading.textWidth ?? '?'} px, overflow ${reading.overflowX}, text-overflow ${reading.textOverflow}, white-space ${reading.whiteSpace}`
                    : `[exemplar] placeholder ${width}: not found (${reading.classes})`);
            }
            for (const [width, parts] of Object.entries(exemplar.editorWidths)) {
                console.warn(`[exemplar] editor ${width}: header ${parts.header === null ? 'absent' : `${parts.header.rect.w}x${parts.header.rect.h} padding ${parts.header.padding}${parts.header.overflowsX ? ' overflows' : ''}`}, navbar ${parts.navbar?.rect.h ?? 'absent'}, actions ${parts.actions === null ? 'absent' : `${parts.actions.rect.w}${parts.actions.overflowsX ? ' overflow' : ''}`}`);
            }
            const { widget, separator, separatorLabel } = exemplar.layer;
            console.warn(`[exemplar] layer: ${widget === null ? 'absent' : `radius ${widget.radius}, shadow ${widget.boxShadow}, border ${widget.border}`}; separator ${separator === null ? 'absent' : separator.border}, label ${separatorLabel === null ? 'absent' : `${separatorLabel.fontSize} ${separatorLabel.textTransform} ${separatorLabel.color}`}`);
            console.warn(`[exemplar] measured in ${Math.round((Date.now() - started) / 1000)} s`);
            // Beside the heights of the run's `before`, in the file docs/design/workbench/<look>.json is copied from.
            const file = path.join(path.dirname(VSBrowser.instance.getScreenshotsDir()), `workbench.${LOOK}.json`);
            fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), exemplar }, null, 2) + '\n');
            if (LOOK === 'modern') {
                await workbenchRefreshGlyph();
            }
        });
    }

    for (const { state, capture } of jobs) {
        const reach = REACH[state.name];
        // The title spelled out, not captureFile(): scripts/check-regression-matrix.mjs reads a test's title from the source and keeps a template's placeholders (the matrix rows of the named states, UX-P0.29; the format is states.ts captureFile).
        it(`${state.name}.${capture.theme}${capture.look === 'classic' ? '-classic' : ''}.${capture.width}.png`, async function () {
            this.timeout(300_000);
            if (reach === undefined) {
                throw new Error(`no setup for the ready state ${state.name}`);
            }
            await applyTheme(capture.theme);
            await applyWidth(state, capture.width);
            if (state.surface === 'main') {
                await freshMainPanel();
            }
            // UX-P3.10 (design-advisor opening ruling, DO 1): the state's `leave` runs whatever threw before it, so a held
            // cell whose crop or audit throws never leaves its `postMessage` hold to swallow the next cells' answers; a
            // failing `leave` never replaces the first error.
            let failure: unknown;
            try {
                // UX-P7.13c: one recovery from a fresh panel when a live nuget.org answer was lost (main panel only).
                let retry: Recovery | undefined;
                try {
                    retry = await reachWithRecovery({ file: captureFile(state.name, capture), surface: state.surface }, { reach: () => reach.reach(), leave: reach.leave });
                } catch (error) {
                    const reason = error instanceof Error ? error.message : String(error);
                    console.warn(`[capture] ${captureFile(state.name, capture)}: not reachable (${reason})`);
                    throw new Error(`${state.name} is not reachable: ${reason}`, { cause: error });
                }
                if (state.surface === 'main' && !HOVER_STATES.includes(state.name)) {
                    await parkMainPointer();
                }
                const { red, layout, overflowHard } = await measure(state, capture);
                // In the webview still (measure entered it): the masks are read before the shot moves the pointer.
                const facts = await script<CaptureFacts>(CAPTURE_FACTS, state.surface === 'main' ? 'nuiget-app' : 'nuiget-sidebar', state.masks.map(mask => ({ selector: mask.selector, occludedBy: mask.occludedBy })), capture.width);
                printMaskCuts(captureFile(state.name, capture), facts);
                // UX-P2.1a: the document as it stands immediately before the shot; a state whose DS-OVERFLOW-6 is hard fails as the rule does.
                const page = await script<{ width: number; height: number; scrollWidth: number; scrollHeight: number }>(READ_DOCUMENT);
                console.warn(`[overflow] ${captureFile(state.name, capture)}: document ${page.width}×${page.height}, scroll ${page.scrollWidth}×${page.scrollHeight}`);
                if (overflowHard && (page.scrollWidth > page.width || page.scrollHeight > page.height)) {
                    red.push(`[overflow] the document scrolls before the shot: ${page.scrollWidth}×${page.scrollHeight} in ${page.width}×${page.height}`);
                }
                const virtual = await script<{ client: number; scroll: number; sizer: number; rendered: number; heights: number; items: number; scrollTop: number; clip: string; direct: string } | null>(READ_VIRTUAL);
                if (virtual !== null) {
                    console.warn(`[virtual] ${captureFile(state.name, capture).replace(/\.png$/, '')}: client ${virtual.client}, scroll ${virtual.scroll}, sizer ${virtual.sizer}, rendered ${virtual.rendered} of ${virtual.items}, rendered heights ${virtual.heights}, scrollTop ${virtual.scrollTop}, clip y ${virtual.clip}, direct header y ${virtual.direct}`);
                }
                // UX-P3.9 push 1 (DO 1e, 1g): the chrome probes, once per state, in the webview under the same settle.
                if (LANE === 'ui' && LOOK === 'modern' && CHROME_PROBE_STATES.includes(state.name) && takesOnce(state) && !chromeProbed.has(state.name)) {
                    chromeProbed.add(state.name);
                    printLines(await chromeProbes(state.name));
                }
                // DS-TYPE-10 (UX-P3.fix-4): the side bar's text lines under the same settle, read in the crop after the shot; a
                // dialog of DIALOG_FRINGE_STATES gives its title and body lines, not its buttons' (UX-P3.9 follow-up 4).
                // A dialog state is tested first, so the dialog over the side bar gives its own lines (UX-P3.fix-6, DO 2).
                const textLines = LANE !== 'ui' ? undefined
                    : DIALOG_FRINGE_STATES.includes(state.name) ? (await script<TextLine[]>(COLLECT_TEXT_LINES, 'confirm-dialog')).filter(line => line.label === 'confirm-dialog')
                        : state.surface === 'sidebar' ? await script<TextLine[]>(COLLECT_TEXT_LINES, 'nuiget-sidebar')
                            : undefined;
                if (retry !== undefined) {
                    // R10: a recovered cell shows no listed sentence at shot time.
                    await enterMainWebview();
                    const left = await lossTextLeft();
                    if (left !== undefined) {
                        throw new Error(`${state.name} is not reachable: loss text left after the recovery at shot time: "${left.text}" in ${left.testid}`);
                    }
                }
                const shot = await shoot(state, capture);
                writeSidecar(state, capture, facts, retry);
                probeScrollbar(state, capture, layout, shot);
                if (textLines !== undefined) {
                    // Once per pass, at its first sidebar cell: the side bar's own title in that cell's window screenshot
                    // (opening ruling DO 9, follow-up 3 DO 1-2); on Linux in the ui lane a host not drawing LCD is red. A dialog
                    // cell, whose scrim covers the label, takes no reading of its own and waits for this one (UX-P3.9 follow-up 5).
                    if (hostReading === undefined && state.surface === 'sidebar') {
                        hostReading = await hostFringe(shot.png, shot.dpr);
                        const guard = hostGuard(hostReading, process.platform, LANE);
                        if (guard !== undefined) {
                            console.warn(guard);
                            red.push(guard);
                        }
                    }
                    const file = captureFile(state.name, capture);
                    const judged = { state: state.name, width: capture.width, theme: capture.theme, cell: file.replace(/\.png$/, ''), png: path.join(path.dirname(VSBrowser.instance.getScreenshotsDir()), file), lines: textLines, dpr: shot.dpr };
                    if (hostReading === undefined) {
                        deferredFringe.push(judged);
                    } else {
                        for (const waiting of deferredFringe.splice(0)) {
                            judgeFringe(waiting, hostReading, red);
                        }
                        judgeFringe(judged, hostReading, red);
                    }
                }
                // Once per state in the `ui` lane, after the PNG and before the setup's layer closes.
                const inaccessible = LANE === 'ui' && takesOnce(state) && !audited.has(state.name) ? await auditSafely(state, retry) : [];
                audited.add(state.name);
                // The PNG is written first: a red hard rule leaves its evidence.
                if (red.length > 0) {
                    throw new Error(`hard measurement red: ${red.join('; ')}`);
                }
                if (inaccessible.length > 0) {
                    throw new Error(`axe (a11y-full-axe-real-page): ${inaccessible.join('; ')}`);
                }
            } catch (error) {
                failure = error;
            }
            if (reach.leave) {
                try {
                    await (state.surface === 'main' ? enterMainWebview() : enterSidebarWebview());
                    await reach.leave();
                } catch (leaveError) {
                    if (failure === undefined) {
                        failure = leaveError;
                    } else {
                        console.warn(`[capture] ${captureFile(state.name, capture)}: leave failed after an earlier error (${leaveError instanceof Error ? leaveError.message : String(leaveError)})`);
                    }
                }
            }
            if (failure !== undefined) {
                throw failure;
            }
        });
    }

    if (LANE === 'ui' && LOOK === 'modern' && RUNS_TAIL) {
        // UX-P0.24 (H48): the keyboard paths of interaction model §5, each screen from scratch in Dark Modern at its default
        // width; a key that writes on today's tree (Enter on a main Updates row, Enter or Delete on a sidebar or Installed row,
        // Ctrl+Enter, Confirm) is never pressed. Before the theme dump, after every capture.
        it('keyboard paths: main panel, Installed (UX-P0.24)', async function () {
            this.timeout(300_000);
            await applyTheme('dark-modern');
            await applyWidth(stateNamed('main-installed-single'), PANEL_WIDTH);
            await freshMainPanel();
            // The motion check, once per run, while the panel's first list is still loading (H87): DS-MOTION-2 on the body and
            // DS-MOTION-1 on :root, which the body class does not reach (UX-P4.5, DO 5).
            const facts = await script<MotionFacts>(RUNNING_ANIMATIONS);
            const reduced = motionLines('main panel at open', facts);
            const root = motionRootLines(facts);
            const motion = { lines: [...reduced.lines, ...root.lines], failures: [...reduced.failures, ...root.failures] };
            printLines(motion.lines);
            await gatewayInstalled();
            await walkScreen('main-installed', 'nuiget-app', 'search-input', async () => [...await rowKeys('main-installed', 'installed-list', 'search-input', 'press'), ...await dialogKeys(), ...await deleteKeys()]);
            if (MOTION_STATUS === 'hard' && motion.failures.length > 0) {
                throw new Error(`[motion] ${motion.failures.join('; ')}`);
            }
        });

        it('keyboard paths: main panel, Updates (UX-P0.24)', async function () {
            this.timeout(300_000);
            await applyTheme('dark-modern');
            await applyWidth(stateNamed('main-updates'), PANEL_WIDTH);
            await freshMainPanel();
            await REACH['main-updates'].reach();
            await walkScreen('main-updates', 'nuiget-app', 'search-input', async () => [...await rowKeys('main-updates', 'updates-list', 'search-input', 'press'), ...await deleteCancelKeys('updates-list', 'package-row-dapper')]);
        });

        it('keyboard paths: main panel, Browse (UX-P0.24)', async function () {
            this.timeout(300_000);
            await applyTheme('dark-modern');
            await applyWidth(stateNamed('main-browse-results'), PANEL_WIDTH);
            await freshMainPanel();
            await REACH['main-browse-results'].reach();
            await walkScreen('main-browse', 'nuiget-app', 'search-input', () => rowKeys('main-browse', 'browse-list', 'search-input', 'press'));
        });

        it('keyboard paths: sidebar (UX-P0.24)', async function () {
            this.timeout(300_000);
            await applyTheme('dark-modern');
            await applyWidth(stateNamed('sidebar-sections'), SIDEBAR_WIDTH);
            await sidebarSections();
            // Delete before Enter: Enter on a side bar row opens the main panel, so it stays the walk's last step (UX-P4.2b).
            await walkScreen('sidebar', 'nuiget-sidebar', 'sidebar-search-input', async () => [...await rowKeys('sidebar', 'sidebar-installed-list', 'sidebar-search-input', 'later'), ...await deleteCancelKeys('sidebar-installed-list', 'package-row-serilog'), ...await sidebarEnterKeys()]);
        });

        // UX-P5.fix-18 (architecture-advisor opening ruling DO 3): the Consolidate list and its confirmation, under All Projects; the
        // Tab stops are read with no row current (REACH leaves the pane empty), then the row keys and the dialog's, left with Escape.
        it('keyboard paths: main panel, Consolidate (UX-P5.fix-18)', async function () {
            this.timeout(300_000);
            await driverOf().actions().clear();
            await applyTheme('dark-modern');
            await applyWidth(stateNamed('main-consolidate'), PANEL_WIDTH);
            await freshMainPanel();
            await REACH['main-consolidate'].reach();
            await walkScreen('main-consolidate', 'nuiget-app', 'search-input', async () => [...await rowKeys('main-consolidate', 'consolidate-list', 'search-input', 'press'), ...await consolidateDialogKeys()]);
        });

        // UX-P0.26 (H57–H59): informational `[perf]` lines, timed in page; after the walks, so no capture's data state
        // moves, and before the theme dump, which reuses the panel in Dark Modern. Nothing is written or confirmed.
        it('in-page timings (UX-P0.26)', async function () {
            // Above the sum of the chains' waits (540 s), so a mark never stamped prints `not measured` and fails nothing.
            this.timeout(900_000);
            await applyTheme('dark-modern');
            await applyWidth(stateNamed('main-installed-single'), PANEL_WIDTH);
            await freshMainPanel();
            // Gateway is the session's project, and its lists are settled, before the panel is opened again.
            await gatewayInstalled();
            await perfStep(PANEL_OPEN.label, async () => {
                await openMainPanelTimed(PANEL_OPEN);
                await finishChain(PANEL_OPEN, 60_000);
            });
            await perfStep(REFRESH.label, async () => {
                await enterMainWebview();
                await timeChain(REFRESH, async () => (await findByTestId('refresh-button', 30_000)).click());
            });
            await perfStep(PROJECT_CHOSEN.label, async () => {
                await enterMainWebview();
                const utility = await optionFor('Utility.csproj');
                await timeChain(PROJECT_CHOSEN, () => chooseProject(utility), 120_000);
            });
            await perfStep(SELECT.label, async () => {
                await enterMainWebview();
                await scrollListTo('installed-list', `package-row-${DETAILS_ID}`);
                await timeChain(SELECT, async () => (await optionOf(`package-row-${DETAILS_ID}`, 30_000)).click());
            });
            for (const label of ['search', 'search again'] as const) {
                const chain = searchChain(label);
                await perfStep(chain.label, async () => {
                    await enterMainWebview();
                    await clearSearch();
                    await typeInSearch(SEARCH_TEXT);
                    await waitForTestIdGone('tab-bar', 10_000);
                    const box = await findByTestId('search-input', 10_000);
                    await timeChain(chain, () => box.sendKeys(Key.ENTER), 120_000);
                    // Outside the timed chain: the first row may be a found chunk's (UX-P5.9a), so the loop waits for the answer before the
                    // next step clears the box, and `search again` re-asks a text whose answer completed, as the before set measured.
                    await until(BROWSE_ANSWERED, 'the Browse answer', 120_000);
                });
            }
            // Back to the panel the captures left: no search, Gateway.
            try {
                await enterMainWebview();
                await clearSearch();
                await chooseFixtureProject('Gateway.csproj');
            } catch (error) {
                console.warn(`[perf] the panel was not restored: ${error instanceof Error ? error.message : String(error)}`);
            }
        });
    }

    if (LANE === 'ui' && RUNS_TAIL) {
        // Last, so the captures above keep their theme order.
        it(`theme dump, six themes, ${LOOK} look (UX-P0.14)`, async function () {
            this.timeout(600_000);
            const names = declaredTokens(fs.readFileSync(path.resolve('src/webview/shared/tokens.css'), 'utf8'));
            const dir = path.join(path.dirname(VSBrowser.instance.getScreenshotsDir()), 'themes');
            fs.mkdirSync(dir, { recursive: true });
            const provenance = {
                look: LOOK, vscode: VSBrowser.instance.version, platform: process.platform,
                run: process.env.GITHUB_RUN_ID ?? 'local', date: new Date().toISOString().slice(0, 10),
            };
            const started = Date.now();
            for (const theme of MATRIX_THEMES) {
                await applyTheme(theme);
                // A colour read during a transition is a mix of two themes (the gotcha of theme.ui.test.ts).
                await until(NO_RUNNING_TRANSITION, 'the colour transitions to end', 30_000);
                const dump = await script<ThemeDump>(DUMP_THEME, names);
                const unresolved = names.filter(name => dump.tokens[name] === '');
                fs.writeFileSync(path.join(dir, themeDumpFile(theme, LOOK)), formatThemeDump(THEMES[theme].labels[0], dump, provenance));
                fs.writeFileSync(path.join(dir, tokenDumpFile(theme, LOOK)), formatTokenDump(THEMES[theme].labels[0], dump, provenance));
                console.warn(`[theme] ${themeDumpFile(theme, LOOK)}: ${Object.keys(dump.vars).length} --vscode-* properties, ${names.length - unresolved.length}/${names.length} --nuiget-* tokens resolved${unresolved.length > 0 ? ` (empty: ${unresolved.join(', ')})` : ''}; body "${dump.bodyClass}", theme name "${dump.themeName ?? ''}"`);
            }
            console.warn(`[theme] six themes in ${Math.round((Date.now() - started) / 1000)} s`);
            // The artboard export runs next in the same window, in the theme the captures started in.
            await applyTheme('dark-modern');
            await leaveWebview();
        });
    }

    // UX-P2.9b: the menu is the workbench's, read from the top document; on Linux with the custom title bar it is HTML (ruling).
    // Last in the suite: a right-click makes its row the list's current row and tab stop, which the sidebar's walk reads.
    if ((LANE === 'ui' && LOOK === 'modern' && RUNS_TAIL) || LANE === 'floor') {
        it('the row menu opens on right-click and Shift+F10 (UX-P2.9b)', async function () {
            this.timeout(240_000);
            if (process.platform !== 'linux') {
                console.warn(`[menu] ${LANE}: not read on ${process.platform}: a native menu cannot be read or closed from the suite`);
                return;
            }
            const manifest = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')) as { contributes: { commands: Array<{ command: string; title: string }> } };
            const titleOf = (name: string): string => manifest.contributes.commands.find(entry => entry.command === `nuiget.row.${name}`)?.title ?? name;
            const expected = ['changeVersion', 'uninstall', 'copyId', 'viewDetails'].map(titleOf).join(', ');
            const read = async (where: string, enter: () => Promise<void>, open: () => Promise<void>): Promise<void> => {
                await open();
                await until('document.body.classList.contains("vscode-context-menu-visible")', `the menu of ${where} visible`, 15_000);
                await leaveWebview();
                const labels = await poll(async () => {
                    const found = await script<string[]>('return [...document.querySelectorAll(".context-view .monaco-menu .action-label")].map(label => label.textContent.trim()).filter(Boolean);');
                    return found.length > 0 ? found : undefined;
                }, `the labels of ${where}`, 15_000);
                console.warn(`[menu] ${LANE} ${where}: ${labels.join(', ')}`);
                // Closed from where the keyboard is: the menu in the top document, which has the focus; never by an item.
                await poll(async () => {
                    const menus = await driverOf().findElements(By.css('.context-view .monaco-menu'));
                    if (menus.length === 0) {
                        return true;
                    }
                    await menus[0].sendKeys(Key.ESCAPE);
                    return undefined;
                }, `the menu of ${where} closed`, 15_000);
                await enter();
                if (labels.join(', ') !== expected) {
                    throw new Error(`[menu] ${where}: ${labels.join(', ')}; expected ${expected}`);
                }
            };
            await freshMainPanel();
            await gatewayInstalled();
            const row = 'package-row-newtonsoft.json';
            await read('right-click', enterMainWebview, async () => driverOf().actions().contextClick(await optionOf(row)).perform());
            await read('Shift+F10', enterMainWebview, async () => {
                await (await optionOf(row)).click();
                await (await driverOf().switchTo().activeElement()).sendKeys(Key.chord(Key.SHIFT, Key.F10));
            });
            if (LANE === 'ui') {
                await leaveWebview();
                await openSidebarView();
                await enterSidebarWebview();
                await read('sidebar right-click', enterSidebarWebview, async () => driverOf().actions().contextClick(await optionOf('package-row-serilog')).perform());
            }
            await leaveWebview();
        });
    }

    // UX-P5.fix-10 (design-advisor opening ruling and follow-up 1 of 2026-11-27): DS-FOCUS-3 after a pointer click, read by a
    // probe since no reach ends on a clicked control that keeps the focus. The main panel (an editor surface) rings after a click
    // in both looks: Select All (a text button) and Sources (an icon button, after its dialog was opened and closed by pointer).
    // The side bar rings after a click in the classic look only: a row, and a pointer-opened dialog's initial focus. After the
    // walks and the row menu, since the side bar click makes Serilog its list's tab stop. No key before a reading (a key puts
    // Chromium in keyboard modality), never Confirm, never Enter on a row.
    if ((LANE === 'ui' && RUNS_TAIL) || LANE === 'floor') {
        describe('DS-FOCUS-3 after a click (UX-P5.fix-10)', () => {
            // UX-P5.fix-11 (design-advisor opening ruling DO 4): the toggles the probe clicked, with the state each started in.
            const toggled: Array<{ webview: 'main' | 'sidebar'; selector: string; expanded: string }> = [];
            afterEach(async function () {
                this.timeout(120_000);
                await driverOf().actions().clear();
                // What the probe opened is closed, the bulk set it made emptied, whichever step it stopped at.
                const steps: Array<[string, () => Promise<void>]> = [
                    ['the side bar dialog', async () => {
                        await leaveWebview();
                        await enterSidebarWebview();
                        if ((await driverOf().findElements(By.css('[data-testid="confirm-dialog"]'))).length > 0) {
                            await cancelDialog();
                        }
                    }],
                    ['the main panel', async () => {
                        await leaveWebview();
                        await enterMainWebview();
                        if ((await driverOf().findElements(By.css('[data-testid="source-settings-modal"]'))).length > 0) {
                            await (await driverOf().findElement(By.css('[data-testid="source-settings-modal"] .nuiget-dialog-header .nuiget-icon-button'))).click();
                            await waitForTestIdGone('source-settings-modal', 10_000);
                        }
                        if (await script<boolean>('const b = document.querySelector(\'[data-testid="select-all-button"]\'); return b !== null && b.getAttribute("aria-pressed") === "true";')) {
                            await clickVisible('select-all-button');
                        }
                    }],
                ];
                // UX-P5.fix-11 (DO 4): a toggle left in another state than it started in is clicked back.
                for (const toggle of toggled.splice(0)) {
                    steps.push([`the toggle ${toggle.selector}`, async () => {
                        await leaveWebview();
                        await (toggle.webview === 'main' ? enterMainWebview() : enterSidebarWebview());
                        if (await script<boolean>(`const t = document.querySelector('${toggle.selector}'); return t !== null && t.getAttribute("aria-expanded") !== ${JSON.stringify(toggle.expanded)};`)) {
                            await (await driverOf().findElement(By.css(toggle.selector))).click();
                        }
                    }]);
                }
                for (const [what, step] of steps) {
                    await step().catch(error => console.warn(`[probe] DS-FOCUS-3 restore of ${what}: ${error instanceof Error ? error.message : String(error)}`));
                }
                await leaveWebview();
            });

            it('DS-FOCUS-3 after a click (UX-P5.fix-10)', async function () {
                this.timeout(300_000);
                // VS Code 1.90 (the floor) has no Modern UI: its side bar is the classic look's.
                const sidebarRings = LOOK === 'classic' || LANE === 'floor';
                const failures: string[] = [];
                const read = async (where: string, target: (colours: { focus: string; list: string }) => FocusClickTarget, testid?: string, status = FOCUS_CLICK_STATUS): Promise<void> => {
                    const { reading, focus, list } = await script<{ reading: FocusClickReading; focus: string; list: string }>(READ_FOCUS_CLICK);
                    if (reading.kind === 'body' || (testid !== undefined && reading.testid !== testid)) {
                        notReachable(`${where}: the focus is on ${reading.kind}${reading.testid ? ` {${reading.testid}}` : ''}, not {${testid ?? 'a control'}}`);
                    }
                    const verdict = focusClickLine(`${where} ${LOOK}`, reading, target({ focus, list }), status);
                    console.warn(verdict.line);
                    if (verdict.failure !== undefined) {
                        failures.push(verdict.failure);
                    }
                };
                await driverOf().actions().clear();
                await freshMainPanel();
                await gatewayInstalled();
                // a. A text button: Select All, pressed and released again.
                if (await script<boolean>('return document.querySelector(\'[data-testid="select-all-button"]\').disabled;')) {
                    notReachable('Select All is disabled on Gateway');
                }
                await clickVisible('select-all-button');
                await until('document.querySelector(\'[data-testid="select-all-button"]\').getAttribute("aria-pressed") === "true"', 'Select All pressed', 10_000);
                await read('main button', colours => ({ colour: colours.focus, offset: 2, present: true }), 'select-all-button');
                await clickVisible('select-all-button');
                await until('document.querySelector(\'[data-testid="select-all-button"]\').getAttribute("aria-pressed") === "false"', 'Select All released', 10_000);
                // b. An icon button: Sources, its dialog opened and closed by pointer (the close returns the focus to it).
                await clickVisible('source-settings');
                await findByTestId('source-settings-modal', 10_000);
                await (await driverOf().findElement(By.css('[data-testid="source-settings-modal"] .nuiget-dialog-header .nuiget-icon-button'))).click();
                await waitForTestIdGone('source-settings-modal', 10_000);
                await read('main icon-button', colours => ({ colour: colours.focus, offset: -1, present: true }), 'source-settings');
                // b2. Refresh, clicked: it stays enabled while it runs and keeps the focus (UX-P5.fix-11; UX-P5.fix-10 follow-up 1, DO 5).
                await clickVisible('refresh-button');
                // UX-P5.fix-11 (DO 5): settled is the refresh glyph back and the list not busy.
                await until('document.querySelector(\'[data-testid="refresh-button"] svg[data-codicon="loading"]\') === null && document.querySelector(\'[data-testid="installed-list"]\').getAttribute("aria-busy") !== "true"', 'Refresh back and the list settled', 120_000);
                const after = await script<{ reading: FocusClickReading }>(READ_FOCUS_CLICK);
                // UX-P5.fix-11 (opening ruling DO 13): Refresh is never disabled, so it keeps the focus; then its ring is read.
                console.warn(`[probe] focus after Refresh ${LOOK}: ${after.reading.kind}${after.reading.testid ? ` {${after.reading.testid}}` : ''} (hard)`);
                if (after.reading.testid !== 'refresh-button') {
                    failures.push(`[probe] focus after Refresh ${LOOK}: ${after.reading.kind}${after.reading.testid ? ` {${after.reading.testid}}` : ''}, not {refresh-button}`);
                } else {
                    await read('main refresh', colours => ({ colour: colours.focus, offset: -1, present: true }), 'refresh-button');
                }
                // e. A details toggle (a dependency group, the main panel's one kind of button toggle), clicked and clicked back
                // (UX-P5.fix-11, opening ruling DO 2). The pane's own scroller brings it into view; never scrollIntoView.
                await scrollListTo('installed-list', 'package-row-newtonsoft.json');
                await currentDetails('package-row-newtonsoft.json');
                const TOGGLE = '[data-testid="package-details-panel"] button.nuiget-section-toggle';
                try {
                    await until(`document.querySelector('${TOGGLE}') !== null`, 'a details toggle', 60_000);
                } catch {
                    notReachable(`main toggle: no ${TOGGLE} (${await script<string>('return (document.querySelector(\'[data-testid="package-details-panel"]\')?.textContent ?? "").replace(/\\s+/g, " ").slice(0, 160);')})`);
                }
                const mainToggle = await script<{ testid: string; expanded: string }>(`const t = document.querySelector('${TOGGLE}');
let s = t.parentElement; while (s && !/(auto|scroll)/.test(getComputedStyle(s).overflowY)) s = s.parentElement;
if (s) { const d = t.getBoundingClientRect().top - s.getBoundingClientRect().top; if (d < 0 || d > s.clientHeight - 30) s.scrollTop += d - 40; }
return { testid: t.dataset.testid ?? '', expanded: t.getAttribute('aria-expanded') ?? '' };`);
                const mainSelector = `[data-testid="package-details-panel"] [data-testid="${mainToggle.testid}"]`;
                toggled.push({ webview: 'main', selector: mainSelector, expanded: mainToggle.expanded });
                await (await driverOf().findElement(By.css(mainSelector))).click();
                await read('main toggle', colours => ({ colour: colours.focus, offset: -1, present: true }), mainToggle.testid);
                await (await driverOf().findElement(By.css(mainSelector))).click();
                await until(`document.querySelector('${mainSelector}')?.getAttribute("aria-expanded") === ${JSON.stringify(mainToggle.expanded)}`, 'the details toggle back', 10_000);
                // c. A side bar row, clicked.
                await sidebarSections();
                await (await driverOf().findElement(By.css('[data-testid="sidebar-installed-list"] [data-testid="package-row-serilog"] .nuiget-row-option'))).click();
                await read('sidebar row', colours => ({ colour: colours.list, offset: -1, present: sidebarRings }), 'package-row-serilog');
                // d. A side bar dialog opened by pointer (Update All); its initial focus follows the side bar's branch.
                await REACH['sidebar-update-all-dialog'].reach();
                await read('sidebar dialog', colours => ({ colour: colours.focus, offset: 2, present: sidebarRings }));
                await cancelDialog();
                // f. The side bar's Installed pane header, clicked and clicked back (UX-P5.fix-11, opening ruling DO 3).
                const PANES = 'return [...document.querySelectorAll(".nuiget-sidebar-section-content")].map(content => Math.round(content.parentElement.getBoundingClientRect().height)).join(", ");';
                const panesBefore = await script<string>(PANES);
                const SIDEBAR_TOGGLE = '[data-testid="section-header-installed"]';
                const sidebarExpanded = await script<string>(`return document.querySelector('${SIDEBAR_TOGGLE}')?.getAttribute("aria-expanded") ?? "";`);
                toggled.push({ webview: 'sidebar', selector: SIDEBAR_TOGGLE, expanded: sidebarExpanded });
                await (await driverOf().findElement(By.css(SIDEBAR_TOGGLE))).click();
                await read('sidebar toggle', colours => ({ colour: colours.focus, offset: sidebarRings ? -1 : -2, present: sidebarRings }), 'section-header-installed');
                await (await driverOf().findElement(By.css(SIDEBAR_TOGGLE))).click();
                await until(`document.querySelector('${SIDEBAR_TOGGLE}')?.getAttribute("aria-expanded") === "true"`, 'the Installed pane open again', 10_000);
                console.warn(`[probe] DS-FOCUS-3 restore panes: ${panesBefore} → ${await script<string>(PANES)}`);
                // g. The same pane header by keyboard, Shift+Tab then Tab: DS-FOCUS-1's ring, −2 under Modern UI, −1 in the classic
                // look and on the floor (UX-P5.fix-20, design-advisor opening ruling DO 13 and 14).
                await driverOf().actions().clear();
                await driverOf().actions().keyDown(Key.SHIFT).sendKeys(Key.TAB).keyUp(Key.SHIFT).sendKeys(Key.TAB).perform();
                try {
                    await until(`document.activeElement?.closest('[data-testid]')?.getAttribute('data-testid') === '${PANE_RING_TESTID}'`, 'the Installed pane header focused by keyboard', 10_000);
                } catch {
                    const where = await script<{ reading: FocusClickReading }>(READ_FOCUS_CLICK);
                    notReachable(`sidebar pane header: the focus is on ${where.reading.kind}${where.reading.testid ? ` {${where.reading.testid}}` : ''}, not {${PANE_RING_TESTID}}`);
                }
                const pane = await script<{ reading: FocusClickReading; focus: string }>(READ_FOCUS_CLICK);
                const paneVerdict = paneRingLine(LOOK, pane.reading, { colour: pane.focus, offset: sidebarRings ? -1 : -2 }, PANE_RING_STATUS);
                console.warn(paneVerdict.line);
                if (paneVerdict.failure !== undefined) {
                    failures.push(paneVerdict.failure);
                }
                await leaveWebview();
                if (failures.length > 0) {
                    throw new Error(failures.join('\n'));
                }
            });
        });
    }

    if (LANE === 'ui' && RUNS_TAIL) {
        // UX-P5.fix-31 (design-advisor opening ruling of 2026-11-29, DO 4 and DO 6): under All Projects, the bulk toolbar's primary width
        // with every package selected (a reading, no status) and the Collapse All / Expand All toggle keeping the focus on its swap (A6),
        // by pointer and by Enter. Never Restore, Ctrl+Enter or Confirm; the selection and the collapsed groups are restored.
        describe('the bulk toolbar and the Collapse All toggle under All Projects (UX-P5.fix-31)', () => {
            afterEach(async function () {
                this.timeout(120_000);
                await driverOf().actions().clear();
                await leaveWebview();
                await enterMainWebview();
                if (await script<boolean>('const b = document.querySelector(\'[data-testid="select-all-button"]\'); return b !== null && b.getAttribute("aria-pressed") === "true";')) {
                    await clickVisible('select-all-button');
                }
                if (await script<boolean>('const b = document.querySelector(\'[data-testid="expand-collapse-button"]\'); return b !== null && b.getAttribute("aria-label") === "Expand All";')) {
                    await clickVisible('expand-collapse-button');
                    await until('document.querySelector(\'[data-testid="expand-collapse-button"]\').getAttribute("aria-label") === "Collapse All"', 'Collapse All back', 10_000);
                }
                await script<void>('delete window.__nuigetToggle;');
                await parkMainPointer();
                await leaveWebview();
            });

            it('reads the bulk toolbar with every package selected and the focus kept on the Collapse All toggle (UX-P5.fix-31)', async function () {
                this.timeout(300_000);
                await driverOf().actions().clear();
                await freshMainPanel();
                await REACH['main-installed-all'].reach();
                // (b) The primary's width at 0 and with every package selected; one line needs a pane of 96 + W (32 + 34 + 4 + 22 + 4).
                const primaryWidth = 'return Math.round(document.querySelector(\'[data-testid="uninstall-selected-button"]\').getBoundingClientRect().width * 10) / 10;';
                const w0 = await script<number>(primaryWidth);
                await clickVisible('select-all-button');
                await until('document.querySelector(\'[data-testid="select-all-button"]\').getAttribute("aria-pressed") === "true"', 'Select All pressed', 10_000);
                const w = await script<number>(primaryWidth);
                const n = await script<string>('return ((document.querySelector(\'[data-testid="uninstall-selected-button"]\').textContent || "").match(/\\d+/) || ["?"])[0];');
                await clickVisible('select-all-button');
                await until('document.querySelector(\'[data-testid="select-all-button"]\').getAttribute("aria-pressed") === "false"', 'Select All released', 10_000);
                // UX-P5.fix-31 follow-up 1 (DO 2): the unrounded need, and the projection with one more digit in the count.
                const need = Math.round((96 + w) * 10) / 10;
                const more = Math.round((96 + w + (w - w0)) * 10) / 10;
                const wraps = (pane: number): string => (Math.ceil(pane) > 251 ? `wraps at 251..${Math.ceil(pane) - 1}` : 'no wrap above 250');
                console.warn(`[probe] bulk toolbar with ${n} selected ${LOOK}: primary ${w} px (${w0} at 0); one line needs a pane of ${need}; ${wraps(need)}; with one more digit ${more}: ${wraps(more)}`);
                // (d) The toggle, marked by an expando (no attribute), pressed by pointer and then by Enter: the same element keeps the focus.
                const NAME = 'document.querySelector(\'[data-testid="expand-collapse-button"]\')?.getAttribute("aria-label")';
                await until(`${NAME} === "Collapse All"`, 'the toggle named Collapse All', 30_000);
                await script<void>('window.__nuigetToggle = document.querySelector(\'[data-testid="expand-collapse-button"]\');');
                const reading = 'const a = document.activeElement; return { same: a === window.__nuigetToggle, testid: a && a.dataset ? a.dataset.testid || "" : "", tag: a ? a.tagName.toLowerCase() : "", name: a && a.getAttribute ? a.getAttribute("aria-label") || "" : "" };';
                await clickVisible('expand-collapse-button');
                await until(`${NAME} === "Expand All" && [...document.querySelectorAll('[data-testid^="group-row-project-"]')].every(row => row.getAttribute("aria-expanded") !== "true" && row.querySelector('[aria-expanded="true"]') === null)`, 'Expand All, no project group row expanded', 10_000);
                const afterClick = await script<{ same: boolean; testid: string; tag: string; name: string }>(reading);
                await driverOf().actions().sendKeys(Key.ENTER).perform();
                await until(`${NAME} === "Collapse All"`, 'Collapse All again', 10_000);
                const afterEnter = await script<{ same: boolean; testid: string; tag: string; name: string }>(reading);
                const describeFocus = (r: { same: boolean; testid: string; tag: string; name: string }): string => `${r.tag === 'button' ? 'button' : r.tag || 'nothing'} {${r.testid}} "${r.name}", ${r.same ? 'same element' : 'another element'}`;
                console.warn(`[probe] focus after Collapse All ${LOOK}: ${describeFocus(afterClick)}; after Enter: ${describeFocus(afterEnter)} (hard)`);
                if (!afterClick.same || !afterEnter.same) {
                    throw new Error(`[probe] focus after Collapse All ${LOOK}: the focus left the toggle (${describeFocus(afterClick)}; ${describeFocus(afterEnter)})`);
                }
            });
        });
    }

    if (LANE === 'ui' && LOOK === 'modern' && RUNS_TAIL) {
        // UX-P6.2 (design-advisor opening ruling of 2026-12-02): the README image pool, after the walks and the theme dump and before
        // "motion on", which stays last. Each cell reaches its `from` state, parks the pointer, blurs the focus and shoots into
        // `marketing/`; no measure(), axe, ARIA, golden or [measure] line. Its predicates fail as `not reachable`.
        describe('marketing (UX-P6.2)', () => {
            for (const marketing of MARKETING_STATES) {
                for (const theme of marketing.themes) {
                    // A space before the file name: the harness's `--states` grep finds a cell by ` <name>.` (scripts/ui-harness.mjs `stateGrep`).
                    it(`marketing ${marketingCaptureFile(marketing, theme)}`, async function () {
                        this.timeout(300_000);
                        await shootMarketingCell(marketing, theme);
                    });
                }
            }
        });
    }

    if (LANE === 'ui' && LOOK === 'modern' && RUNS_TAIL && !RECOVERY_OFF) {
        // UX-P7.13c (the rulings' R11 and S3; architecture-advisor implementation ruling P3): the one probe of the recovery, its third
        // and last call site. Attempt 1 loses Serilog's `package/versions` answer through the capture hold, failed with the host's exact
        // reason (`handlers.ts:328`), and its wait runs out on the versions banner; the recovery runs the probe's `leave`, a fresh panel
        // and attempt 2, which holds nothing. Attempt 1's failed request ids are read from the hold before the `leave`; a passive
        // `message` listener (after the bus's, consuming nothing) records attempt 2's answers. The line compares the two as sets: the
        // webview made a new ask, which the host may have answered from its cache (no host re-fetch is claimed). The negative case fails
        // the answer with another reason, which no recovery admits: it ends `not reachable` with no attempt 2. Both lines are hard. The
        // probe's recovery spends none of the job's one (its file starts `probe-`); after the marketing pool, before the hero, and
        // never in a job whose recovery is off.
        describe('recovery from a lost answer (UX-P7.13c)', () => {
            const PROBE_BUDGET_MS = 20_000;
            const OBSERVE_VERSIONS = `if (window.__nuigetVersionsSeen === undefined) {
    window.__nuigetVersionsSeen = [];
    window.addEventListener('message', event => {
        const data = event.data;
        if (data && data.kind === 'response' && data.type === 'package/versions') window.__nuigetVersionsSeen.push({ id: data.id, ok: data.ok === true });
    });
}`;
            const READ_ATTEMPT = `const hold = window.__nuigetHold;
return { failed: hold === undefined ? [] : hold.failedIds.slice(), answered: (window.__nuigetVersionsSeen || []).filter(seen => seen.ok).map(seen => seen.id) };`;
            interface Attempt { failed: string[]; answered: string[] }
            /** Gateway's Serilog made current with its versions asked; attempt 1 fails every versions answer with `reason`. */
            const lostVersions = (file: string, reason: string, seen: Map<number, Attempt>) => async (attempt: 1 | 2): Promise<void> => {
                await gatewayInstalled();
                await script<void>(OBSERVE_VERSIONS);
                if (attempt === 1) {
                    await holdRequest('package/versions');
                    await failHeld(file, reason);
                }
                await selectRow('package-row-serilog');
                try {
                    await until(VERSIONS_LISTED, 'the version list in the details header', PROBE_BUDGET_MS, 'versions');
                } finally {
                    seen.set(attempt, await script<Attempt>(READ_ATTEMPT));
                }
            };

            /** The probe's one call of the recovery (its call site), for both cases. */
            const lose = (file: string, reason: string, seen: Map<number, Attempt>): Promise<Recovery | undefined> =>
                reachWithRecovery({ file, surface: 'main', probe: true }, { reach: lostVersions(file, reason, seen), leave: () => releaseHeld(file) });

            afterEach(async function () {
                this.timeout(60_000);
                // Nothing stays held for the hero: the hold of a failed attempt is ended, and the next describe opens its own panel.
                await enterMainWebview();
                await releaseHeld('probe-lost-versions');
            });

            it('probe-lost-versions: a lost versions answer recovers once from a fresh panel (UX-P7.13c R11)', async function () {
                this.timeout(300_000);
                const file = `${PROBE_PREFIX}lost-versions`;
                const seen = new Map<number, Attempt>();
                // The describe before this one may leave the driver in a webview frame; the Activity Bar is the top document's.
                await leaveWebview();
                await openSidebarView();
                await freshMainPanel();
                const retry = await lose(file, 'No package source could be reached for this package', seen);
                const failed = seen.get(1)?.failed ?? [];
                const answered = seen.get(2)?.answered ?? [];
                const disjoint = answered.every(id => !failed.includes(id));
                const pass = retry !== undefined && failed.length > 0 && answered.length > 0 && disjoint;
                console.warn(`[probe] ${file}: recovery ${retry === undefined ? 'none' : `attempt 2 reached in ${retry.attempt2Ms}`}; attempt 1 failed ${failed.join(', ') || 'none'}; attempt 2 answered ${answered.join(', ') || 'none'}; a new webview ask ${pass ? 'yes' : 'no'} (hard)`);
                if (!pass) {
                    throw new Error(`[probe] ${file}: the recovery did not reach the versions through a new webview ask`);
                }
            });

            it('probe-lost-versions-negative: another reason is never recovered (UX-P7.13c R11)', async function () {
                this.timeout(300_000);
                const file = `${PROBE_PREFIX}lost-versions-negative`;
                const seen = new Map<number, Attempt>();
                // The describe before this one may leave the driver in a webview frame; the Activity Bar is the top document's.
                await leaveWebview();
                await openSidebarView();
                await freshMainPanel();
                let outcome: string;
                try {
                    await lose(file, 'The package source could not be read.', seen);
                    outcome = 'reached';
                } catch (error) {
                    outcome = error instanceof LiveWaitTimedOut ? `not reachable (${error.message})` : `failed otherwise (${error instanceof Error ? error.message : String(error)})`;
                }
                await enterMainWebview();
                const banner = (await script<LossReading>(READ_LOSS, LOSS_CONTAINERS)).asks.versions[0];
                const pass = outcome.startsWith('not reachable') && seen.get(2) === undefined;
                console.warn(`[probe] ${file}: ${outcome}; seen ${banner === undefined ? 'no versions banner' : `"${banner}"`}; attempt 2 ${seen.get(2) === undefined ? 'not run' : 'ran'} (hard)`);
                if (!pass) {
                    throw new Error(`[probe] ${file}: a reason outside the list was recovered, or the wait did not run out`);
                }
            });
        });
    }

    if (LANE === 'ui' && LOOK === 'modern' && RUNS_TAIL) {
        // UX-P6.3 (architecture-advisor opening ruling and follow-up 1 of 2026-12-03; design-advisor opening ruling): the hero GIF's
        // frames, one walk in one main panel, then the GIF rendered from them by scripts/render-hero.mjs (on CI into `marketing/`, which
        // `check-readme-images.mjs --adopt` reads; on a local run into `hero/hero.local.gif`, never judged). After the marketing pool,
        // before "motion on", which stays last. No operation runs and no dialog is confirmed; the describe's afterEach ends the busy row
        // and closes a dialog the walk left.
        describe('hero (UX-P6.3)', () => {
            let walked = false;

            afterEach(async function () {
                if (!(this.currentTest?.title ?? '').startsWith('hero walk')) {
                    return;
                }
                this.timeout(60_000);
                await leaveWebview();
                await driverOf().actions().clear();
                await enterMainWebview(30_000);
                await script<number>(CLEAR_BUSY_SOURCE, 'hero', HERO_BUSY_ROWS.length);
                await until('document.querySelectorAll(\'.nuiget-row--busy, .nuiget-row-option[aria-busy="true"]\').length === 0', 'no row busy after the hero walk', 10_000);
                if ((await driverOf().findElements(By.css('[data-testid="confirm-dialog"]'))).length > 0) {
                    await cancelDialog();
                }
                await freshMainPanel();
                await leaveWebview();
            });

            it('hero walk', async function () {
                this.timeout(420_000);
                fs.rmSync(heroDir(), { recursive: true, force: true });
                // The row's "sources" step has no frame (design-advisor opening ruling DO 6; architecture-advisor follow-up 1 DO 7).
                console.warn('[hero] sources: dropped (the dialog names the fixture workspace\'s config path)');
                await applyTheme(HERO_THEME);
                const main = STATES.find(state => state.name === 'main-installed-details');
                if (main === undefined) {
                    throw new Error('no state main-installed-details');
                }
                await applyWidth(main, MARKETING_PANEL_WIDTH);
                await freshMainPanel();
                await walkHero();
                walked = true;
            });

            it('hero.gif', function () {
                this.timeout(120_000);
                if (!walked) {
                    throw new Error('the hero walk did not complete: no GIF is rendered');
                }
                const local = process.env.GITHUB_RUN_ID === undefined;
                const out = local ? path.join(heroDir(), 'hero.local.gif') : path.join(path.dirname(heroDir()), 'marketing', 'hero.gif');
                const frames = HERO_SEQUENCE.map(frame => path.join(heroDir(), heroCaptureFile(frame)));
                let stdout: string;
                try {
                    stdout = execFileSync(process.execPath, [path.resolve('scripts/render-hero.mjs'), ...(local ? ['--local'] : []), out, ...frames], { stdio: 'pipe', encoding: 'utf8' });
                } catch (error) {
                    const failed = error as { stdout?: string; stderr?: string };
                    for (const line of `${failed.stdout ?? ''}${failed.stderr ?? ''}`.split(/\r?\n/).filter(line => line !== '')) {
                        console.warn(line);
                    }
                    throw new Error('render-hero.mjs failed: the GIF is outside its budget or a frame was refused', { cause: error });
                }
                for (const line of stdout.split(/\r?\n/).filter(line => line !== '')) {
                    console.warn(line);
                }
            });
        });
    }

    if (LANE === 'ui' && LOOK === 'modern' && RUNS_TAIL) {
        // UX-P6.fix-2 (UX-P5.11b's note DO 13 b; the P5.11 review's design 3): where the focus is after VS Code's central-change modal
        // (ExTester's custom dialog style) is dismissed with Escape, opened from the details button and from the Updates row's action on
        // Catalog, the dense workspace's one project under Central Package Management. Never Confirm, never
        // Ctrl+Enter: the row must be central (it asks before it writes), and the central files are compared before and after. After the
        // hero, before "motion on", which stays last; the describe's afterEach closes a row menu and dismisses a modal left open, removes
        // the focus recorder and goes back to Gateway. UX-P6.fix-7 adds the recorder, the reading of the outer webview frame and the
        // actions menu's path in a case of its own (Step 1), and makes the details button's and the Updates row action's lines hard (Step
        // 3); the actions menu's lines stay informational (both advisors' rulings of 2026-12-04).
        describe('focus after the central modal (UX-P6.fix-2)', () => {
            const CENTRAL_FILES = ['src/test/ui/fixtures/dense-workspace/app/Directory.Packages.props', 'src/test/ui/fixtures/dense-workspace/app/Catalog/Catalog.csproj'].map(file => path.resolve(file));
            const MODAL = '.monaco-dialog-box';
            const MENU = '.context-view .monaco-menu';
            const ROW = 'package-row-newtonsoft.json';
            const BUTTON_SELECTOR = '[data-testid="install-update-button"]';
            const OPTION_SELECTOR = `[data-testid="${ROW}"] .nuiget-row-option`;
            const PROBE = '[probe] focus after the central modal:';

            /**
             * The outer webview frame in the top document whose content frame holds the root `rootTestId`, as a WebElement the top
             * document's reading compares with. UX-P7.fix-3 push A (architecture-advisor opening ruling of 2026-12-06, DO 2): the side
             * bar's frame is found the same way as the main panel's.
             */
            const outerFrameOf = async (rootTestId: string, name: string) => {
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
                return notReachable(`${name} webview frame in the top document`);
            };
            /** The main panel's outer webview frame in the top document. */
            const mainOuterFrame = async () => outerFrameOf('nuiget-app', 'the main panel\'s');
            /** The side bar's outer webview frame in the top document (UX-P7.fix-3). */
            const sidebarOuterFrame = async () => outerFrameOf('nuiget-sidebar', 'the side bar\'s');
            type OuterFrame = Awaited<ReturnType<typeof outerFrameOf>>;

            /** Dismisses every central modal from the top document by Escape on the dialog, never by a button. */
            const dismissModals = async (what: string): Promise<void> => {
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
            const dismissMenus = async (what: string): Promise<void> => {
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
            const INSTALL_RECORDER = `if (window.__nuigetFocusProbe) window.__nuigetFocusProbe.remove();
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
            const REMOVE_RECORDER = 'if (window.__nuigetFocusProbe) window.__nuigetFocusProbe.remove(); return true;';

            /** A marker in the recorder's log; `selector` on the `before press` marker names the node to be pressed. In the main webview's frame. */
            const mark = async (label: string, selector?: string): Promise<void> => {
                await script<void>('if (window.__nuigetFocusProbe) window.__nuigetFocusProbe.mark(arguments[0], arguments[1] === null ? undefined : arguments[1]);', label, selector ?? null);
            };

            /** The webview's active element with `hasFocus()` and the pressed node's facts, read from the main webview's content frame. */
            const READ_INNER = `const a = document.activeElement;
const owner = a && a !== document.body ? a.closest('[data-testid]') : null;
return { hasFocus: document.hasFocus(), kind: !a || a === document.body ? 'body' : (a.getAttribute('role') || a.tagName.toLowerCase()), testid: owner ? owner.getAttribute('data-testid') : null };`;
            type Inner = { hasFocus: boolean; kind: string; testid: string | null };
            const describeInner = (inner: Inner): string => `${inner.kind}${inner.testid ? ` {${inner.testid}}` : ''}, hasFocus ${inner.hasFocus}`;

            /** The outer webview document (the frame that holds `iframe#active-frame`): its active element and `hasFocus()`. Frame switches only. */
            const readOuter = async (frame: OuterFrame): Promise<string> => {
                const driver = driverOf();
                await driver.switchTo().defaultContent();
                await driver.switchTo().frame(frame);
                const outer = await script<{ active: string; hasFocus: boolean }>(`const a = document.activeElement;
return { hasFocus: document.hasFocus(), active: !a || a === document.body ? 'body' : a.tagName.toLowerCase() + (a.id ? '#' + a.id : '') };`);
                await driver.switchTo().defaultContent();
                return `${outer.active}, hasFocus ${outer.hasFocus}`;
            };

            type Top = { hasFocus: boolean; main: boolean; element: string };
            /** The top document: which element holds the focus, and whether it is the outer webview frame `frame` (`main`). */
            const readTopOf = async (frame: OuterFrame): Promise<Top> => script<Top>(`const a = document.activeElement;
const part = a && a.closest ? a.closest('.part') : null;
const name = !a || a === document.body ? 'body' : a.tagName.toLowerCase() + (typeof a.className === 'string' && a.className.trim() !== '' ? '.' + a.className.trim().split(/\\s+/).slice(0, 2).join('.') : '');
return { hasFocus: document.hasFocus(), main: a === arguments[0], element: name + (part ? ' in ' + (part.id || part.className.split(/\\s+/).slice(0, 2).join('.')) : '') };`, frame);
            type Hopped = { inner?: Inner; top?: Top; why?: string };
            /**
             * UX-P6.fix-7 (both advisors' rulings on red run 47400023784): VS Code does not always return the focus into a webview's
             * document after its own modal or menu. When no focused moment came within 5 s, the probe gives the content frame the
             * focus from the outer document `frame` (its content window's focus call: no key, no pointer, no element) and reads the
             * document `enter` enters and the top document again. Such a reading proves the webview's half only. The suite's one content
             * window focus call, shared by `read` and, since UX-P7.fix-3 push A (architecture-advisor opening ruling of
             * 2026-12-06, DO 2), the side bar's menu-only control. Called in the webview the recorder runs in; ends there.
             */
            const frameHop = async (opener: string, frame: OuterFrame, enter: () => Promise<void>): Promise<Hopped> => {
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
            const hopFieldOf = (hopped: Hopped | undefined): string => hopped === undefined ? '' : hopped.inner === undefined ? `; after the frame hop not read (${hopped.why})` : `; after the frame hop ${describeInner(hopped.inner)}`;

            /** The recorder's log as one line, then the recorder removed. In the main webview's frame. */
            const printEvents = async (opener: string): Promise<void> => {
                const recorded = await script<{ log: string[]; dropped: number } | null>('return window.__nuigetFocusProbe ? window.__nuigetFocusProbe.read() : null;');
                await script<boolean>(REMOVE_RECORDER);
                console.warn(recorded === null
                    ? `${PROBE} ${opener}: events not read (the recorder was gone)`
                    : `${PROBE} ${opener}: events ${recorded.log.length}${recorded.dropped > 0 ? ` (dropped ${recorded.dropped})` : ''}: ${recorded.log.join('; ')}`);
            };

            /** The central files as the probe found them, compared on every path out of the case and again in the afterEach. */
            let before: string[] = [];
            const changedFiles = (): string[] => (before.length === 0 ? [] : CENTRAL_FILES.filter((file, index) => fs.readFileSync(file, 'utf8') !== before[index]));
            const firstLine = (error: unknown): string => (error instanceof Error ? error.message.split('\n')[0] : String(error));

            afterEach(async function () {
                this.timeout(120_000);
                await driverOf().actions().clear();
                await dismissMenus('afterEach').catch(error => console.warn(`${PROBE} restore: ${error instanceof Error ? error.message : String(error)}`));
                await dismissModals('afterEach').catch(error => console.warn(`${PROBE} restore: ${error instanceof Error ? error.message : String(error)}`));
                await enterMainWebview(30_000);
                await script<boolean>(REMOVE_RECORDER);
                await chooseFixtureProject('Gateway.csproj');
                await parkMainPointer();
                await leaveWebview();
                const changed = changedFiles();
                if (changed.length > 0) {
                    console.warn(`${PROBE} the dense workspace was written: ${changed.join(', ')}`);
                }
            });

            /** Catalog's Updates tab with the central Newtonsoft.Json row, its central flag read on the row; leaves the webview entered. */
            const openCatalogUpdates = async (): Promise<void> => {
                await driverOf().actions().clear();
                await applyTheme('dark-modern');
                await applyWidth(stateNamed('main-updates'), PANEL_WIDTH);
                await freshMainPanel();
                await chooseFixtureProject('Catalog.csproj');
                await holdTab('updates-tab', `document.querySelector('[data-testid="updates-list"] [data-testid="${ROW}"]') !== null`, 'focus after the central modal', 'the Newtonsoft.Json update of Catalog');
                await assertCentral();
            };

            /** The central flag of the row's menu context; a row that is not central would write, so this stays a throw. */
            const assertCentral = async (): Promise<void> => {
                const context = await script<string>(`return document.querySelector('[data-testid="updates-list"] [data-testid="${ROW}"]')?.getAttribute('data-vscode-context') ?? '';`);
                if (!/"nuiget\.central":\s*true/.test(context)) {
                    notReachable(`the Newtonsoft.Json update of Catalog is not central (context ${context || 'none'}): its action would write`);
                }
            };

            /** Runs a case with the files compared on every path out of it: a write to the static workspace outranks any other failure. */
            const guarded = async (body: () => Promise<void>): Promise<void> => {
                before = CENTRAL_FILES.map(file => fs.readFileSync(file, 'utf8'));
                let failure: unknown;
                try {
                    await body();
                } catch (error) {
                    failure = error;
                }
                const changed = changedFiles();
                if (changed.length > 0) {
                    throw new Error(`${PROBE} the dense workspace was written: ${changed.join(', ')}`);
                }
                if (failure !== undefined) {
                    throw failure;
                }
            };

            const ASKING = 'return (document.querySelector(\'[data-testid="install-update-button"]\')?.getAttribute("title") ?? "").includes("being checked");';
            const ASK_ENDED = '(() => { const b = document.querySelector(\'[data-testid="install-update-button"]\'); return b === null || (b.getAttribute("aria-disabled") !== "true" && !b.disabled); })()';

            /**
             * One opener. `open` presses and returns nothing, or returns why it could not press (a `not read` line follows). A press
             * that brings no modal is printed as `not read (<evidence>)` and the opener ends with nothing left open (architecture-advisor
             * ruling of 2026-12-03, DO 4): the central-flag, wrong-modal and files-changed checks stay throws. `pressedSelector` names the
             * pressed node for the recorder. Since UX-P6.fix-7 Step 1 each opener prints its outer frame at the close and one `events` line
             * from the recorder. The pointer openers enter no frame between the press and the Escape (architecture-advisor follow-ups 3 and 4):
             * on the runs whose probe read the webview while the modal was open, one opener per run stayed unfocused after the close. The
             * menu opener's one entry is the return to the webview after its item click, where `read` reads the pressed control.
             * UX-P6.fix-7 Step 3: with `expected` (the two pointer openers, from the constants, never from the `pressed` reading) the line
             * ends in ` (hard)` and the opener returns a failure unless the top document's active element is the main panel's frame with the
             * focus and the webview, at its first focused moment within 5 s, holds the expected element; a `not read` line is a failure too.
             * When no focused moment comes within 5 s, the probe hops the focus from the outer webview document into the content frame and
             * judges that reading, labelled `after the frame hop`, with the top document read after it (it proves the main panel's half only).
             * The failure is returned after the opener's cleanup, so the next opener is still read; the case throws them after both.
             * UX-P7.fix-1 push B (design-advisor opening ruling of 2026-12-05, DO 5): `hop` gives an informational opener the same frame
             * hop; since push C the actions menu's opener is hard too, with its `expected` row.
             */
            const read = async (opener: string, pressedSelector: string, open: () => Promise<string | undefined>, atTimeout?: () => Promise<string>, expected?: { kind: string; testid: string }, hop = expected !== undefined): Promise<string | undefined> => {
                const frame = await mainOuterFrame();
                // Held Ctrl/Cmd+Shift from the palette would make a row click a Ctrl+click (UX-P3.fix-11): released before each opener.
                await driverOf().actions().clear();
                await enterMainWebview();
                await script<boolean>(INSTALL_RECORDER);
                await mark('before press', pressedSelector);
                const askingBefore = await script<boolean>(ASKING);
                const buttonBefore = await script<string>('const b = document.querySelector(\'[data-testid="install-update-button"]\'); return b === null ? "none" : "disabled " + b.disabled + ", aria-disabled " + (b.getAttribute("aria-disabled") ?? "none");');
                // `open` ends in the main webview's frame, so the pressed control is read with no frame switch after the press.
                const unpressed = await open();
                await mark('pressed');
                // The control pressed: the webview keeps its active element while the modal holds the workbench focus.
                const pressed = await script<string>('const a = document.activeElement; const owner = a && a !== document.body ? a.closest("[data-testid]") : null; return !a || a === document.body ? "body" : (a.getAttribute("role") || a.tagName.toLowerCase()) + (owner ? " {" + owner.getAttribute("data-testid") + "}" : "");');
                // Whether the press reached the central ask: the details button says the central version is being checked while it runs.
                const asking = await script<boolean>(ASKING);
                await leaveWebview();
                const notRead = async (why: string): Promise<void> => {
                    // What shows instead: the workbench's toasts (a failed preview's warning, UX-P6.fix-1), whether the press reached
                    // the ask, and the webview's live region, focus and row action.
                    await leaveWebview();
                    const toasts = await script<string>('return [...document.querySelectorAll(".notifications-toasts .notification-toast")].map(toast => toast.textContent.replace(/\\s+/g, " ").trim()).join(" | ") || "none";');
                    await enterMainWebview(30_000);
                    const evidence = await script<string>(`const live = document.querySelector('[data-testid="status-live"]');
const a = document.activeElement; const owner = a && a !== document.body ? a.closest('[data-testid]') : null;
const action = document.querySelector('[data-testid="${ROW}"] [data-testid="row-action-update"]');
const box = action ? action.getBoundingClientRect() : null;
return 'live "' + (live ? live.textContent.trim() : 'none') + '"; focus ' + (!a || a === document.body ? 'body' : a.tagName.toLowerCase() + (owner ? ' {' + owner.getAttribute('data-testid') + '}' : '')) + '; action ' + (action ? getComputedStyle(action.parentElement).visibility + ' ' + Math.round(box.left) + ',' + Math.round(box.top) + ' ' + Math.round(box.width) + 'x' + Math.round(box.height) : 'none');`);
                    const line = `${why}; pressed ${pressed}, asking before the press ${askingBefore} (button ${buttonBefore}), asking after the press ${asking}; toasts ${toasts}; ${evidence}`;
                    console.warn(`${PROBE} ${opener}: not read (${line})`);
                    await dismissMenus(opener).catch(error => console.warn(`${PROBE} ${opener}: not read (the row menu: ${firstLine(error)})`));
                    await dismissModals(opener);
                    await enterMainWebview(30_000);
                    await until(ASK_ENDED, `${opener}: the central ask ended`, 30_000).catch(() => console.warn(`${PROBE} ${opener}: not read (${line}; ask still open)`));
                    await printEvents(opener);
                };
                const notReadFailure = expected === undefined ? undefined : `${PROBE} ${opener}: not read, not ${expected.kind} {${expected.testid}}`;
                if (unpressed !== undefined) {
                    await notRead(unpressed);
                    return notReadFailure;
                }
                let modal;
                try {
                    modal = await poll(async () => (await driverOf().findElements(By.css(MODAL)))[0], `${opener}: the central modal`, 60_000);
                } catch (error) {
                    // The menu opener adds what tells an inert click from a command that returned with no modal (UX-P6.fix-7 follow-up 2).
                    await notRead(`no central modal (${firstLine(error)})${atTimeout === undefined ? '' : `; ${await atTimeout()}`}`);
                    return notReadFailure;
                }
                const message = ((await modal.getAttribute('textContent')) ?? '').replace(/\s+/g, ' ').trim();
                if (!message.includes('Update the central version of Newtonsoft.Json')) {
                    notReachable(`${opener}: the modal is not the central confirmation ("${message.slice(0, 120)}")`);
                }
                await dismissModals(opener);
                // The top document: which element holds the focus once the modal is gone, and whether it is the main panel's frame.
                const top = await readTopOf(frame);
                const outerAtClose = await readOuter(frame);
                // The webview: its active element says nothing alone (an unfocused frame keeps it), so with document.hasFocus().
                await enterMainWebview();
                await mark('after Escape');
                const atClose = await script<Inner>(READ_INNER);
                // The webview's own focus may follow the frame's a moment later: a bounded wait for it, then the reading again.
                const settled = await poll(async () => {
                    const inner = await script<Inner>(READ_INNER);
                    return inner.hasFocus ? inner : undefined;
                }, `${opener}: the webview focused`, 5_000).then(inner => ({ inner, within: true }), async () => ({ inner: await script<Inner>(READ_INNER), within: false }));
                // On 3 of 7 runs VS Code stopped at the webview's outer frame after the modal: for the hard openers (and an informational
                // one given `hop`) the frame hop, when no focused moment came within 5 s (`frameHop`).
                const hopped = hop && !settled.within ? await frameHop(opener, frame, enterMainWebview) : undefined;
                const hopField = hopFieldOf(hopped);
                console.warn(`${PROBE} ${opener} (pressed ${pressed}): top ${top.main ? 'the main panel\'s webview frame' : top.element}, hasFocus ${top.hasFocus}; webview at close ${describeInner(atClose)}; ${settled.within ? 'once focused' : 'after 5 s'} ${describeInner(settled.inner)}${hopField}; outer at close ${outerAtClose}${expected === undefined ? '' : ' (hard)'}`);
                // The ask ends with the modal's answer: the details button is back from "being checked" before the next opener.
                await until(ASK_ENDED, `${opener}: the central ask ended`, 30_000);
                await mark('ask ended');
                await printEvents(opener);
                // The focused moment the clause reads: the workbench's own, else the frame hop's (with the top document read after it).
                const moment = settled.within ? settled.inner : hopped?.inner;
                const topThen = settled.within ? top : hopped?.top;
                const form = settled.within ? 'once focused' : hopped?.inner !== undefined ? 'after the frame hop' : `after 5 s, the frame hop not read (${hopped?.why ?? 'not made'})`;
                const held = topThen !== undefined && topThen.main && topThen.hasFocus && moment !== undefined && moment.hasFocus && moment.kind === expected?.kind && moment.testid === expected.testid;
                return expected === undefined || held ? undefined : `${PROBE} ${opener}: ${form} ${describeInner(moment ?? settled.inner)}, top ${topThen === undefined ? 'not read' : topThen.main ? 'the main panel\'s webview frame' : topThen.element}, hasFocus ${topThen?.hasFocus ?? false}; not ${expected.kind} {${expected.testid}}, hasFocus true`;
            };

            it('focus after the central modal (UX-P6.fix-2)', async function () {
                this.timeout(300_000);
                await guarded(async () => {
                    await openCatalogUpdates();
                    const failures: string[] = [];
                    const details = await read('details button', BUTTON_SELECTOR, async () => {
                        await currentDetails(ROW);
                        await until('(() => { const b = document.querySelector(\'[data-testid="install-update-button"]\'); return b !== null && !b.disabled && b.getAttribute("aria-disabled") !== "true"; })()', 'the details button enabled', 60_000);
                        await (await findByTestId('install-update-button', 10_000)).click();
                        return undefined;
                    }, undefined, { kind: 'button', testid: 'install-update-button' });
                    if (details !== undefined) {
                        failures.push(details);
                    }
                    const row = await read('Updates row action', OPTION_SELECTOR, async () => {
                        // Run 47206546115 opened no modal from the action on Linux, cause not established: the row is scrolled to the top of
                        // the list and focused first, so its action shows (focus-within) and the action's mousedown, which focuses the row
                        // (`keepFocusOnOption`), has nothing to move. A wait before the press that times out is a `not read` line.
                        let action;
                        try {
                            await scrollListTo('updates-list', ROW);
                            await (await optionOf(ROW, 10_000)).click();
                            await until(`document.activeElement !== null && document.activeElement.closest('[data-testid="${ROW}"]') !== null`, 'the Newtonsoft.Json row focused', 10_000);
                            action = await findByTestId('row-action-update', 10_000, await findByTestId(ROW, 10_000));
                        } catch (error) {
                            return `before the press: ${firstLine(error)}`;
                        }
                        await action.click();
                        return undefined;
                    }, undefined, { kind: 'treeitem', testid: ROW });
                    if (row !== undefined) {
                        failures.push(row);
                    }
                    if (failures.length > 0) {
                        throw new Error(failures.join('\n'));
                    }
                });
            });

            /** Right-clicks the central row in the main panel. */
            const rightClick = async (): Promise<void> => {
                await scrollListTo('updates-list', ROW);
                await driverOf().actions().contextClick(await optionOf(ROW, 10_000)).perform();
            };
            /**
             * Opens a row menu by `press` (the central row's right-click by default) and waits for it; returns the labels, or why the
             * menu did not open. `enter` is the webview the press is made in (UX-P7.fix-1 push A reads the side bar's too).
             */
            const openMenu = async (press: () => Promise<void> = rightClick, enter: () => Promise<void> = enterMainWebview): Promise<{ labels: string[] } | { why: string }> => {
                // The central flag stays a throw: read before the waits that end as a `not read` line.
                await enterMainWebview();
                await assertCentral();
                await enter();
                try {
                    await press();
                    await until('document.body.classList.contains("vscode-context-menu-visible")', 'the row menu visible', 15_000);
                    await mark('menu open');
                    await leaveWebview();
                    const labels = await poll(async () => {
                        const found = await script<string[]>(`return [...document.querySelectorAll('${MENU} .action-label')].map(label => label.textContent.trim()).filter(Boolean);`);
                        return found.length > 0 ? found : undefined;
                    }, 'the labels of the row menu', 15_000);
                    return { labels };
                } catch (error) {
                    // A menu that opened before a later wait failed is closed, so the next reading starts with none open.
                    await dismissMenus('the row menu').catch(() => undefined);
                    return { why: `the row menu: ${firstLine(error)}` };
                }
            };

            /**
             * A control: a row menu opened by `press` and closed by Escape with no item, read with the recorder installed in the
             * webview `enter` names. The main panel's outer frame is read when `frame` is given. UX-P7.fix-1 push A (architecture-advisor
             * opening ruling of 2026-12-05, DO 1): the recorder logs the `contextmenu` event's target; the Shift+F10 and side bar
             * controls read the same, informationally.
             */
            const menuOnly = async (opener: string, enter: () => Promise<void>, pressedSelector: string, press?: () => Promise<void>, frame?: OuterFrame, hopFrame?: OuterFrame, hard = false): Promise<string | undefined> => {
                await enter();
                await script<boolean>(INSTALL_RECORDER);
                await mark('before press', pressedSelector);
                // UX-P7.fix-3 push C (design-advisor DO 8): a hard control expects the option of the row pressed, read here at the press.
                const expected = hard ? await script<{ kind: string; testid: string | null } | null>('const o = document.querySelector(arguments[0]); if (!o) return null; const owner = o.closest("[data-testid]"); return { kind: o.getAttribute("role") || o.tagName.toLowerCase(), testid: owner ? owner.getAttribute("data-testid") : null };', pressedSelector) : null;
                let failure: string | undefined = hard ? `${PROBE} ${opener}: not read, not ${expected?.kind ?? 'option'} {${expected?.testid ?? 'the row pressed'}}` : undefined;
                const control = await openMenu(press, enter);
                if ('why' in control) {
                    console.warn(`${PROBE} ${opener}: not read (${control.why})`);
                } else {
                    let closed = true;
                    await dismissMenus(opener).catch(error => {
                        closed = false;
                        console.warn(`${PROBE} ${opener}: not read (labels ${control.labels.join(', ')}; ${firstLine(error)})`);
                    });
                    if (closed) {
                        const top = await script<string>('const a = document.activeElement; return (!a || a === document.body ? "body" : a.tagName.toLowerCase()) + ", hasFocus " + document.hasFocus();');
                        const outer = frame === undefined ? undefined : await readOuter(frame);
                        await enter();
                        await mark('menu closed');
                        const atClose = await script<Inner>(READ_INNER);
                        const settled = await poll(async () => {
                            const inner = await script<Inner>(READ_INNER);
                            return inner.hasFocus ? inner : undefined;
                        }, `${opener}: the webview focused`, 5_000).then(inner => ({ inner, within: true }), async () => ({ inner: await script<Inner>(READ_INNER), within: false }));
                        // UX-P7.fix-3 push A (architecture-advisor DO 2, design-advisor DO 6, opening rulings of 2026-12-06): with `hopFrame`
                        // the control takes the frame hop when no focused moment came within 5 s, with the top document read after it.
                        // Since push C (design-advisor DO 8) the side bar's control is `hard`: at the first focused moment, or after the hop,
                        // the top document's active element is the side bar's webview frame with the focus and the webview's is the row
                        // pressed; such a reading after the hop proves the side bar's half only.
                        const hopped = hopFrame !== undefined && !settled.within ? await frameHop(opener, hopFrame, enter) : undefined;
                        const topAfter = hopped?.top === undefined ? '' : `; top after the hop ${hopped.top.main ? 'the webview frame' : hopped.top.element}, hasFocus ${hopped.top.hasFocus}`;
                        let topThen = hopped?.top;
                        if (hard && settled.within && hopFrame !== undefined) {
                            await leaveWebview();
                            topThen = await readTopOf(hopFrame);
                            await enter();
                        }
                        console.warn(`${PROBE} ${opener} (labels ${control.labels.join(', ')}): top ${top}; ${outer === undefined ? '' : `outer at close ${outer}; `}webview at close ${describeInner(atClose)}; ${settled.within ? 'once focused' : 'after 5 s'} ${describeInner(settled.inner)}${hopFieldOf(hopped)}${topAfter}${hard ? ' (hard)' : ''}`);
                        if (hard) {
                            const moment = settled.within ? settled.inner : hopped?.inner;
                            const form = settled.within ? 'once focused' : hopped?.inner !== undefined ? 'after the frame hop' : `after 5 s, the frame hop not read (${hopped?.why ?? 'not made'})`;
                            const held = expected !== null && expected.testid !== null && topThen !== undefined && topThen.main && topThen.hasFocus && moment !== undefined && moment.hasFocus && moment.kind === expected.kind && moment.testid === expected.testid;
                            failure = held ? undefined : `${PROBE} ${opener}: ${form} ${describeInner(moment ?? settled.inner)}, top ${topThen === undefined ? 'not read' : topThen.main ? 'the webview frame' : topThen.element}, hasFocus ${topThen?.hasFocus ?? false}; not ${expected?.kind ?? 'option'} {${expected?.testid ?? 'the row pressed'}}, hasFocus true`;
                        }
                    }
                }
                await enter();
                await printEvents(opener);
                return failure;
            };

            // UX-P6.fix-7 Step 1 (design 9 b; both advisors' rulings of 2026-12-04): the actions menu's path to the same modal, read
            // informationally, Linux only (the menu is HTML there, as the `[menu]` reach of UX-P2.9b reads it). First a control: the
            // menu opened and closed by Escape with no item; then the one menu-item click of the suite, "Update to Latest Version" on the
            // central row only, matched by its exact title from package.json, and the modal left by Escape. Every wait that is not one of
            // the three throws (central flag, wrong modal, files written) ends as a `not read` line. Since UX-P7.fix-1 push C the item's
            // line is hard (the row whose menu ran, at the first focused moment or after the frame hop); the menu-only control stays
            // informational (the workbench's residue, P7.3 (o)), and a hard `not read` line is a failure.
            it('focus after the central modal: actions menu (UX-P6.fix-7)', async function () {
                this.timeout(300_000);
                if (process.platform !== 'linux') {
                    console.warn(`${PROBE} actions menu: not read on ${process.platform}`);
                    return;
                }
                const manifest = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')) as { contributes: { commands: Array<{ command: string; title: string }> } };
                const updateTitle = manifest.contributes.commands.find(entry => entry.command === 'nuiget.row.updateLatest')?.title ?? 'nuiget.row.updateLatest';
                await guarded(async () => {
                    await openCatalogUpdates();
                    // The control: the menu alone, closed by Escape with no item.
                    await menuOnly('actions menu, menu only', enterMainWebview, OPTION_SELECTOR, undefined, await mainOuterFrame());

                    // The item: "Update to Latest Version" on the central row, matched by its exact title, clicked only when it is one item.
                    // The opener ends in the main webview's frame on every path, as the other openers do.
                    // UX-P6.fix-7 follow-up 2 (both advisors): the row context's latestVersion before the click, and whether the menu is
                    // still open right after it and when the modal wait times out, so an inert click and a host command that returned with
                    // no modal read apart. Reads only: no click, key or retry is added.
                    let itemEvidence = 'latestVersion not read; menu open right after the click not read';
                    const menuOpen = async (): Promise<boolean> => {
                        await leaveWebview();
                        return (await driverOf().findElements(By.css(MENU))).length > 0;
                    };
                    const pressMenuItem = async (): Promise<string | undefined> => {
                        const menu = await openMenu();
                        if ('why' in menu) {
                            return menu.why;
                        }
                        await enterMainWebview();
                        const rowContext = await script<string>(`return document.querySelector('[data-testid="updates-list"] [data-testid="${ROW}"]')?.getAttribute('data-vscode-context') ?? '';`);
                        await leaveWebview();
                        const latestVersion = /"latestVersion":\s*"([^"]*)"/.exec(rowContext)?.[1];
                        const items = [];
                        for (const label of await driverOf().findElements(By.css(`${MENU} .action-label`))) {
                            if (((await label.getAttribute('textContent')) ?? '').trim() === updateTitle) {
                                items.push(label);
                            }
                        }
                        if (items.length !== 1) {
                            await enterMainWebview();
                            const flags = await script<string>(`return document.querySelector('[data-testid="updates-list"] [data-testid="${ROW}"]')?.getAttribute('data-vscode-context') ?? 'none';`);
                            await leaveWebview();
                            return `labels ${menu.labels.join(', ')}; ${items.length} items titled "${updateTitle}"; context flags ${flags}`;
                        }
                        await items[0].click();
                        itemEvidence = `latestVersion ${latestVersion ?? 'absent'}; menu open right after the click ${await menuOpen()}`;
                        return undefined;
                    };
                    // UX-P7.fix-1 push C (design-advisor opening ruling of 2026-12-05, DO 6): hard in the pointer lines' form, the frame hop
                    // included: the row whose menu ran, the list's tab stop, at the first focused moment or after the hop.
                    const menu = await read('actions menu', OPTION_SELECTOR, async () => {
                        const why = await pressMenuItem();
                        await enterMainWebview();
                        return why;
                    }, async () => `${itemEvidence}; menu open at the timeout ${await menuOpen()}`, { kind: 'treeitem', testid: ROW });
                    if (menu !== undefined) {
                        throw new Error(menu);
                    }
                });
            });

            // UX-P7.fix-1 push A (architecture-advisor opening ruling of 2026-12-05, DO 1 b and c; design-advisor opening ruling DO 8):
            // two more menus closed by Escape with no item, read informationally, Linux only, after the item reading so that reading
            // stays comparable with its before-readings: the main panel's row menu opened by Shift+F10 (a click on the row first, as the
            // `[menu]` reach does), and the side bar's, a right-click on its first Updates row. The side bar's document outlives the
            // case: its own afterEach closes the menus and removes the recorder there, with its own timeout. Since UX-P7.fix-3 push C the
            // side bar's control is hard (the row pressed, at the first focused moment or after the frame hop; design-advisor DO 8); the
            // Shift+F10 control stays informational.
            describe('menus closed with no item (UX-P7.fix-1)', () => {
                const SIDE_ROW = '[data-testid="sidebar-updates-list"] .nuiget-row-option';
                afterEach(async function () {
                    this.timeout(60_000);
                    await dismissMenus('side bar restore').catch(() => undefined);
                    // UX-P7.fix-3 push B (architecture-advisor opening ruling of 2026-12-06, DO 7): the side bar's menu debt this case armed
                    // ends through the product's own end, one real press in its document: a click on the search box, as `claimOnce` does.
                    await enterSidebarWebview(30_000).then(async () => {
                        await script<boolean>(REMOVE_RECORDER);
                        await (await findByTestId('sidebar-search-input', 10_000)).click();
                    }).catch(error => console.warn(`${PROBE} restore: side bar ${firstLine(error)}`));
                    await leaveWebview();
                });

                it('focus after a menu closed with no item: Shift+F10 and the side bar (UX-P7.fix-1)', async function () {
                    this.timeout(300_000);
                    if (process.platform !== 'linux') {
                        console.warn(`${PROBE} actions menu, Shift+F10 and side bar: not read on ${process.platform}`);
                        return;
                    }
                    await guarded(async () => {
                        await openCatalogUpdates();
                        await menuOnly('actions menu, Shift+F10, menu only', enterMainWebview, OPTION_SELECTOR, async () => {
                            await scrollListTo('updates-list', ROW);
                            await (await optionOf(ROW, 10_000)).click();
                            await (await driverOf().switchTo().activeElement()).sendKeys(Key.chord(Key.SHIFT, Key.F10));
                        }, await mainOuterFrame());
                        const enterSide = async (): Promise<void> => {
                            await leaveWebview();
                            await enterSidebarWebview();
                        };
                        // UX-P7.fix-3 push C (design-advisor DO 8, architecture-advisor DO 8): the side bar's control is hard; a `not read`
                        // line is a failure, thrown after the case's cleanup.
                        let sideFailure: string | undefined;
                        try {
                            await leaveWebview();
                            await openSidebarView();
                            await enterSidebarWebview();
                            await poll(async () => ((await driverOf().findElements(By.css(SIDE_ROW))).length > 0 ? true : undefined), 'an update row in the side bar', 30_000);
                            const sideFrame = await sidebarOuterFrame();
                            sideFailure = await menuOnly('actions menu, side bar, menu only', enterSide, SIDE_ROW, async () => {
                                await driverOf().actions().contextClick(await driverOf().findElement(By.css(SIDE_ROW))).perform();
                            }, undefined, sideFrame, true);
                        } catch (error) {
                            console.warn(`${PROBE} actions menu, side bar, menu only: not read (${firstLine(error)})`);
                            sideFailure = `${PROBE} actions menu, side bar, menu only: not read (${firstLine(error)})`;
                        }
                        await leaveWebview();
                        if (sideFailure !== undefined) {
                            throw new Error(sideFailure);
                        }
                    });
                });
            });
        });
    }

    if (LANE === 'ui' && LOOK === 'modern' && RUNS_TAIL) {
        // UX-P6.5 (design-advisor opening ruling of 2026-12-04): the README preview, nUIget's own Details tab in the Extensions view, cut
        // into screens of the README webview's height in Dark Modern and Light Modern under `listing/`. Hard: the extension and page are
        // nUIget's own README (identity), no image is broken, the pinned images draw 1:1, the rendered structure equals the file's
        // (LST-4), and the value line, the two badge lines (the Marketplace's three, then Open VSX's three, UX-P7.13b) and the hero's top
        // lie in the first screen (rubric L1); the hero's visible height is printed with no status. No golden, diff, axe or ARIA. After
        // the central-modal probe, before "motion on", which stays last.
        describe('listing (UX-P6.5)', () => {
            const manifest = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')) as { publisher: string; name: string };
            const extensionId = `${manifest.publisher}.${manifest.name}`.toLowerCase();
            /** The page the first badge line links to, in the lower case the README writes; an image linked here is a badge (UX-P6.fix-6). */
            const MARKETPLACE_PAGE = `https://marketplace.visualstudio.com/items?itemName=${extensionId}`;
            /** The page the second badge line links to, a literal: the Open VSX namespace's case is not the manifest's (UX-P7.13b). */
            const OPEN_VSX_PAGE = 'https://open-vsx.org/extension/Gasrulle/nuiget';
            const SEARCH_BOX = '.extensions-viewlet .suggest-input-container textarea';

            /** The README file's own counts and image URLs, which the rendered page must equal (LST-4). */
            const expected = (() => {
                const lines = fs.readFileSync(path.resolve('README.md'), 'utf8').split(/\r?\n/);
                let fenced = false;
                let headings = 0;
                let fences = 0;
                let tables = 0;
                lines.forEach((line, index) => {
                    if (/^\s*(```|~~~)/.test(line)) {
                        fenced = !fenced;
                        fences++;
                        return;
                    }
                    if (fenced) {
                        return;
                    }
                    if (/^#{1,6}\s/.test(line)) {
                        headings++;
                    }
                    if (line.trim().startsWith('|') && /^\s*\|[\s:|-]+\|\s*$/.test(lines[index + 1] ?? '')) {
                        tables++;
                    }
                });
                const images = lines.flatMap(line => [...line.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)>?\s*\)/g)].map(match => match[1]));
                return { headings, tables, codeBlocks: fences / 2, images };
            })();

            /** The README webview's content frame: the one `iframe.webview` whose inner document shows the README's title. */
            const enterReadme = async (timeoutMs = 60_000): Promise<void> => {
                const driver = driverOf();
                await poll(async () => {
                    await driver.switchTo().defaultContent();
                    for (const outer of await driver.findElements(By.css('.extension-editor ~ * iframe.webview, iframe.webview'))) {
                        await driver.switchTo().frame(outer);
                        const inner = await driver.findElements(By.css('iframe#active-frame'));
                        if (inner.length > 0) {
                            await driver.switchTo().frame(inner[0]);
                            if ((await driver.findElements(By.css('[data-testid="nuiget-app"], [data-testid="nuiget-sidebar"]'))).length === 0 && (await driver.findElements(By.css('h1'))).length > 0) {
                                return true;
                            }
                        }
                        await driver.switchTo().defaultContent();
                    }
                    return undefined;
                }, 'the README webview of the extension editor', timeoutMs);
            };

            /** The README webview's outer frame in the top document, for the crop (`x`, `y`, `width`, `height` in CSS px). */
            const readmeFrameRect = async (): Promise<{ x: number; y: number; width: number; height: number }> => {
                await leaveWebview();
                return script<{ x: number; y: number; width: number; height: number }>(`const frames = [...document.querySelectorAll('iframe.webview')].filter(f => { const r = f.getBoundingClientRect(); const e = document.querySelector('.extension-editor'); if (!e) return false; const b = e.getBoundingClientRect(); return r.width > 0 && r.left >= b.left - 1 && r.right <= b.right + 1 && r.top >= b.top - 1; });
if (frames.length !== 1) throw new Error(frames.length + ' webview frames inside the extension editor');
const r = frames[0].getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height };`);
            };

            /** The primary side bar as the test found it (design-advisor follow-up 1 of 2026-12-04, DO 2): hidden for the shots, restored after. */
            const TOGGLE = 'Toggle Primary Side Bar Visibility';
            const sideBarWidth = (): Promise<number> => script<number>('const part = document.getElementById("workbench.parts.sidebar"); return part ? Math.round(part.getBoundingClientRect().width) : 0;');
            let start: { shown: boolean; width: number } | undefined;

            afterEach(async function () {
                this.timeout(120_000);
                await leaveWebview();
                await driverOf().actions().clear();
                // The side bar first, with its own proof: a later describe reaches its views through it (DO 7).
                await new EditorView().closeAllEditors().catch(() => undefined);
                await driverOf().actions().clear();
                if (start !== undefined && start.shown) {
                    if (!(await sideBarShown())) {
                        await runLooked(TOGGLE, label => label.includes(TOGGLE));
                        await poll(async () => ((await sideBarShown()) ? true : undefined), 'the side bar shown again', 10_000);
                    }
                    if (Math.abs((await sideBarWidth()) - start.width) > 1) {
                        await setPartWidth('sidebar', start.width);
                    }
                    const width = await sideBarWidth();
                    console.warn(`[listing] restored: side bar shown ${width}`);
                    if (!(await sideBarShown()) || Math.abs(width - start.width) > 1) {
                        throw new Error(`[listing] the side bar was not restored: shown ${await sideBarShown()}, width ${width} (start ${start.width})`);
                    }
                }
                start = undefined;
                const steps: Array<[string, () => Promise<void>]> = [
                    ['the Extensions filter', async () => {
                        const boxes = await driverOf().findElements(By.css(SEARCH_BOX));
                        if (boxes.length > 0) {
                            await boxes[0].sendKeys(Key.chord(process.platform === 'darwin' ? Key.COMMAND : Key.CONTROL, 'a'), Key.BACK_SPACE);
                        }
                    }],
                    ['the held keys', async () => driverOf().actions().clear()],
                    ['the theme', async () => applyTheme('dark-modern')],
                ];
                for (const [what, step] of steps) {
                    await step().catch(error => console.warn(`[listing] restore of ${what}: ${error instanceof Error ? error.message : String(error)}`));
                }
                await leaveWebview();
            });

            for (const theme of LISTING_THEMES) {
                it(`listing readme.${theme}`, async function () {
                    this.timeout(420_000);
                    const driver = driverOf();
                    let pageFacts: { innerHeight: number; scrollHeight: number };
                    try {
                        await applyTheme(theme);
                        await leaveWebview();
                        await driver.actions().clear();
                        start = { shown: await sideBarShown(), width: await sideBarWidth() };
                        console.warn(`[listing] ${theme}: side bar at start ${start.shown ? 'shown' : 'hidden'} ${start.width}`);
                        const control = await poll(async () => new ActivityBar().getViewControl('Extensions'), 'the Extensions view control', 20_000);
                        await control.openView();
                        const box = await poll(async () => (await driver.findElements(By.css(SEARCH_BOX)))[0], 'the Extensions search box', 20_000);
                        await box.sendKeys(Key.chord(process.platform === 'darwin' ? Key.COMMAND : Key.CONTROL, 'a'), Key.BACK_SPACE, `@installed ${manifest.name}`);
                        // The row of this extension: its icon is served from the installed extension's own folder.
                        const row = await poll(async () => {
                            for (const candidate of await driver.findElements(By.css('.extension-list-item'))) {
                                const icon = await candidate.findElements(By.css('img.icon'));
                                const src = icon.length > 0 ? (await icon[0].getAttribute('src')) ?? '' : '';
                                if (src.toLowerCase().includes(`/${extensionId}-`)) {
                                    return candidate;
                                }
                            }
                            return undefined;
                        }, `the Extensions row of ${extensionId}`, 60_000);
                        await row.click();
                        await poll(async () => ((await driver.findElements(By.css('.extension-editor .header'))).length > 0 ? true : undefined), 'the extension editor', 30_000);
                        const details = await poll(async () => {
                            for (const label of await driver.findElements(By.css('.extension-editor .navbar .action-label'))) {
                                if (((await label.getAttribute('textContent')) ?? '').trim().toLowerCase() === 'details') {
                                    return label;
                                }
                            }
                            return undefined;
                        }, 'the Details tab of the extension editor', 20_000);
                        if (!((await details.getAttribute('class')) ?? '').includes('checked')) {
                            await details.click();
                        }
                        const identity = await script<{ id: string; name: string }>(`const e = document.querySelector('.extension-editor .header'); const img = e.querySelector('img.icon') || document.querySelector('.extension-list-item img.icon');
const m = /\\/extensions\\/([^/]+?)-\\d+\\.\\d+\\.\\d+[^/]*\\//.exec((img && img.getAttribute('src')) || ''); return { id: m ? m[1].toLowerCase() : 'unknown', name: (e.querySelector('.name') || {}).textContent || '' };`);
                        console.warn(`[listing] ${theme}: extension ${identity.id} "${identity.name.trim()}"`);
                        if (identity.id !== extensionId) {
                            throw new Error(`the extension editor shows ${identity.id}, not ${extensionId}`);
                        }
                        // Hidden after the row was clicked (the row lives in the side bar): the README webview is about 0.711 of the editor
                        // part and needs 882 px, which the 1440 window gives only without the side bar (follow-up 1, DO 3 and 4).
                        if (start.shown) {
                            await runLooked(TOGGLE, label => label.includes(TOGGLE));
                            await leaveWebview();
                            await driver.actions().clear();
                            await poll(async () => ((await sideBarShown()) ? undefined : true), 'the side bar hidden', 10_000);
                        }
                        let lastWidth = -1;
                        const widths = await poll(async () => {
                            const rect = await readmeFrameRect();
                            const editor = await script<number>('return Math.round(document.getElementById("workbench.parts.editor").getBoundingClientRect().width);');
                            const settled = Math.round(rect.width) === lastWidth;
                            lastWidth = Math.round(rect.width);
                            return settled && rect.width >= 882 ? { editor, webview: Math.round(rect.width) } : undefined;
                        }, 'the README webview at 882 px or more, settled', 20_000);
                        console.warn(`[listing] ${theme}: side bar hidden, editor ${widths.editor}, webview ${widths.webview}`);
                        await enterReadme();
                        await until('[...document.images].length > 0 && [...document.images].every(image => image.complete)', 'every README image complete', 60_000);
                        pageFacts = await script<{ innerHeight: number; scrollHeight: number }>('window.scrollTo(0, 0); return { innerHeight: window.innerHeight, scrollHeight: document.documentElement.scrollHeight };');
                    } catch (error) {
                        const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
                        console.warn(`[listing] ${theme}: not reachable (${reason})`);
                        throw new Error(`listing readme.${theme} is not reachable: ${reason}`, { cause: error });
                    }
                    const failures: string[] = [];
                    // Identity: the images the page renders are the file's, in order, and the title is nUIget's.
                    const page = await script<{ h1: string; srcs: string[]; loaded: number; broken: number; dpr: number; body: number; scaled: string[]; counts: { headings: number; tables: number; codeBlocks: number; images: number }; overflowX: number }>(`
const images = [...document.images];
const pinned = images.filter(image => (image.getAttribute('src') || '').startsWith('https://raw.githubusercontent.com/'));
return {
    h1: (document.querySelector('h1') || {}).textContent || '',
    srcs: images.map(image => image.getAttribute('src') || ''),
    loaded: images.filter(image => image.complete && image.naturalWidth > 0).length,
    broken: images.filter(image => image.naturalWidth === 0).length,
    dpr: window.devicePixelRatio,
    // The content width the Details body caps at 882 (max-width 882px, its 20 px side padding outside it).
    body: Math.round((document.body.clientWidth - parseFloat(getComputedStyle(document.body).paddingLeft) - parseFloat(getComputedStyle(document.body).paddingRight)) * 10) / 10,
    scaled: pinned.filter(image => Math.abs(image.getBoundingClientRect().width - image.naturalWidth) > 0.5).map(image => (image.getAttribute('src') || '').replace(/.*\\//, '') + ' ' + Math.round(image.getBoundingClientRect().width * 10) / 10 + ' of ' + image.naturalWidth),
    counts: { headings: document.querySelectorAll('h1, h2, h3, h4, h5, h6').length, tables: document.querySelectorAll('table').length, codeBlocks: document.querySelectorAll('pre').length, images: images.length },
    overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
};`);
                    const identityHolds = page.h1.trim() === 'nUIget' && JSON.stringify(page.srcs) === JSON.stringify(expected.images);
                    console.warn(`[listing] ${theme}: identity h1 "${page.h1.trim()}", images ${identityHolds ? 'as README.md' : `differ (${page.srcs.length} rendered, ${expected.images.length} in README.md)`}`);
                    if (!identityHolds) {
                        failures.push(`identity: the page is not this tree's README.md`);
                    }
                    console.warn(`[listing] ${theme}: images ${page.loaded}/${page.srcs.length}, broken ${page.broken}`);
                    if (page.broken > 0 || page.loaded !== page.srcs.length) {
                        failures.push(`${page.broken} broken image(s)`);
                    }
                    console.warn(`[listing] ${theme}: dpr ${page.dpr}, body ${page.body}, scaled ${page.scaled.length}${page.scaled.length > 0 ? ` (${page.scaled.join('; ')})` : ''}`);
                    if (page.scaled.length > 0 || page.body !== 882 || (process.env.GITHUB_RUN_ID !== undefined && page.dpr !== 1)) {
                        failures.push(`scaled ${page.scaled.length}, body ${page.body}, dpr ${page.dpr}`);
                    }
                    const pair = (rendered: number, source: number): string => `${rendered}/${source}`;
                    console.warn(`[listing] ${theme}: headings ${pair(page.counts.headings, expected.headings)}, tables ${pair(page.counts.tables, expected.tables)}, code blocks ${pair(page.counts.codeBlocks, expected.codeBlocks)}, images ${pair(page.counts.images, expected.images.length)}, overflow-x ${page.overflowX}`);
                    if (page.counts.headings !== expected.headings || page.counts.tables !== expected.tables || page.counts.codeBlocks !== expected.codeBlocks || page.counts.images !== expected.images.length || page.overflowX > 0) {
                        failures.push('the rendered structure differs from README.md (LST-4)');
                    }
                    // The first screen (rubric L1): the value line, the two badge lines and the hero's top above the fold. A badge is an
                    // image linked to the Marketplace page or the Open VSX page exactly, whatever its host (UX-P6.fix-6, design-advisor
                    // opening ruling DO 2; UX-P7.13b, design-advisor opening ruling DO 3): three of each, the three tops of a line equal
                    // and the Open VSX line below the Marketplace line.
                    const first = await script<{ viewport: number; value: [number, number]; badges: Array<[number, number]>; badgeSrcs: string[]; badgeLinks: string[]; heroTop: number; heroVisible: number; heroHeight: number }>(`
window.scrollTo(0, 0);
const box = el => { const r = el.getBoundingClientRect(); return [Math.round(r.top * 10) / 10, Math.round(r.bottom * 10) / 10]; };
const h1 = document.querySelector('h1');
let value = h1 ? h1.nextElementSibling : null;
while (value && value.tagName !== 'P') value = value.nextElementSibling;
const pages = [arguments[0], arguments[1]];
const badges = [...document.images].filter(image => { const link = image.closest('a'); return link !== null && pages.includes(link.getAttribute('href')); });
const hero = [...document.images].find(image => (image.getAttribute('src') || '').endsWith('/hero.gif'));
const hr = hero ? hero.getBoundingClientRect() : { top: -1, bottom: -1, height: 0 };
return { viewport: window.innerHeight, value: value ? box(value) : [-1, -1], badges: badges.map(box), badgeSrcs: badges.map(image => image.getAttribute('src') || ''), badgeLinks: badges.map(image => image.closest('a').getAttribute('href')), heroTop: Math.round(hr.top * 10) / 10, heroVisible: Math.max(0, Math.round(Math.min(hr.bottom, window.innerHeight) - Math.max(hr.top, 0))), heroHeight: Math.round(hr.height) };`, MARKETPLACE_PAGE, OPEN_VSX_PAGE);
                    const storeOf = (link: string): 'marketplace' | 'open-vsx' => link === OPEN_VSX_PAGE ? 'open-vsx' : 'marketplace';
                    const stores = first.badgeLinks.map(storeOf);
                    const boxesOf = (store: 'marketplace' | 'open-vsx'): Array<[number, number]> => first.badges.filter((_, index) => stores[index] === store);
                    const marketplace = boxesOf('marketplace');
                    const openVsx = boxesOf('open-vsx');
                    const lineCount = new Set(first.badges.map(b => b[0])).size;
                    const oneTop = (boxes: Array<[number, number]>): boolean => boxes.length > 0 && boxes.every(b => b[0] === boxes[0][0]);
                    const twoLines = oneTop(marketplace) && oneTop(openVsx) && lineCount === 2
                        && Math.min(...openVsx.map(b => b[0])) > Math.max(...marketplace.map(b => b[1]));
                    const badgeSpan = first.badges.length === 0 ? 'none' : `${Math.min(...first.badges.map(b => b[0]))}..${Math.max(...first.badges.map(b => b[1]))}`;
                    console.warn(`[listing] first screen ${theme}: viewport ${first.viewport}, value line ${first.value[0]}..${first.value[1]}, badges ${badgeSpan} (${first.badges.length}), lines ${lineCount}, hero top ${first.heroTop}, hero visible ${first.heroVisible} of ${first.heroHeight}`);
                    if (first.value[0] < 0 || first.value[1] > first.viewport || marketplace.length !== 3 || openVsx.length !== 3 || !twoLines || first.badges.some(b => b[1] > first.viewport) || first.heroTop < 0 || first.heroTop >= first.viewport) {
                        failures.push('the first screen does not hold the value line, the two badge lines (the Marketplace\'s three, then Open VSX\'s three) and the hero\'s top (rubric L1)');
                    }
                    // Every badge shows a value (rubric L1, L4; UX-P6.fix-6): its SVG is read from the test process, its text holds no
                    // placeholder word and its value holds a digit or a star. An HTTP 200 and a loaded image prove neither.
                    // An Open VSX rating badge may read "unrated", its host's answer for an extension with no review (UX-P7.13b, DO 4).
                    const readings = await Promise.all(first.badgeSrcs.map((src, index) => readBadge(src, first.badgeLinks[index])));
                    readings.forEach((reading, index) => {
                        console.warn(`[listing] ${theme}: badge ${index + 1} ${stores[index]} "${reading.title}"${reading.unrated ? ' unrated' : ''}${reading.placeholder === undefined ? '' : ` placeholder (${reading.placeholder})`}`);
                    });
                    const placeholders = readings.filter(reading => reading.placeholder !== undefined).length;
                    const unrated = readings.filter(reading => reading.unrated).length;
                    console.warn(`[listing] ${theme}: badges ${readings.length} (marketplace ${marketplace.length}, open-vsx ${openVsx.length}), placeholder ${placeholders}, unrated ${unrated}`);
                    if (placeholders > 0) {
                        failures.push(`${placeholders} badge(s) show a placeholder, not a value (rubric L1, L4)`);
                    }
                    if (unrated > 1) {
                        failures.push(`${unrated} badges read "unrated"; only the Open VSX rating badge may (UX-P7.13b)`);
                    }
                    // The screens: the content frame's own document scrolled a viewport at a time, the README frame cropped from the window.
                    await parkPointerOutsideReadme();
                    const total = Math.ceil(pageFacts.scrollHeight / pageFacts.innerHeight);
                    const dir = VSBrowser.instance.getScreenshotsDir();
                    const outDir = path.join(path.dirname(dir), 'listing');
                    fs.mkdirSync(outDir, { recursive: true });
                    for (let screen = 1; screen <= total; screen++) {
                        await enterReadme();
                        const at = await script<{ scrollTop: number; headings: string[]; images: string[] }>(`
window.scrollTo(0, Math.min((arguments[0] - 1) * window.innerHeight, document.documentElement.scrollHeight - window.innerHeight));
const inScreen = el => { const t = el.getBoundingClientRect().top; return t >= 0 && t < window.innerHeight; };
return { scrollTop: Math.round(window.scrollY), headings: [...document.querySelectorAll('h1, h2, h3')].filter(inScreen).map(h => h.textContent.trim()), images: [...document.images].filter(inScreen).map(image => (image.getAttribute('src') || '').replace(/[?#].*$/, '').replace(/.*\\//, '')) };`, screen);
                        const rect = await readmeFrameRect();
                        const file = listingCaptureFile(theme, screen);
                        const windowName = `listing-${file.replace(/\.png$/, '')}.window`;
                        await VSBrowser.instance.takeScreenshot(windowName);
                        const dpr = await script<number>('return window.devicePixelRatio;');
                        execFileSync(process.execPath, [
                            path.resolve('scripts/crop-png.mjs'),
                            path.join(dir, `${windowName}.png`),
                            String(rect.x), String(rect.y), String(rect.width), String(rect.height),
                            path.join(outDir, file),
                            String(dpr),
                        ], { stdio: 'pipe' });
                        fs.writeFileSync(path.join(outDir, file.replace(/\.png$/, '.json')), JSON.stringify({
                            state: listingStateName(theme, screen, total), theme, screen, of: total,
                            run: process.env.GITHUB_RUN_ID ?? 'local', ...SIDECAR_PROVENANCE, commit: process.env.GITHUB_SHA ?? 'local',
                            vscode: VSBrowser.instance.version, chromium: host.chromium, platform: process.platform, dpr,
                            scrollTop: at.scrollTop, viewport: pageFacts.innerHeight, webview: Math.round(rect.width), width: Math.round(rect.width), height: Math.round(rect.height),
                        }, null, 2) + '\n');
                        const nn = (n: number): string => String(n).padStart(2, '0');
                        console.warn(`[listing] screen ${theme} ${nn(screen)}/${nn(total)}: scrollTop ${at.scrollTop}, headings "${at.headings.join('", "')}", images ${at.images.join(', ') || 'none'}`);
                    }
                    await leaveWebview();
                    if (failures.length > 0) {
                        throw new Error(`[listing] ${theme}: ${failures.join('; ')}`);
                    }
                });
            }

            /**
             * One README badge read as the Marketplace page would show it (UX-P6.fix-6, design-advisor opening ruling DO 4): its SVG
             * fetched once, with no retry; `placeholder` names why it shows no value, `undefined` when it shows one. `unrated` is true
             * for the one admitted value without a digit or a star: the exact value `unrated` of an img.shields.io badge linked to
             * `OPEN_VSX_PAGE` whose path starts with `/open-vsx/stars/` (UX-P7.13b, design-advisor opening ruling DO 4; no other host,
             * DO NOT).
             */
            async function readBadge(src: string, link: string): Promise<{ title: string; placeholder?: string; unrated: boolean }> {
                const decode = (text: string): string => text
                    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
                    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
                    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, '\'').replace(/&amp;/g, '&')
                    .trim();
                let response: Response;
                let body: string;
                try {
                    response = await fetch(src, { redirect: 'follow', signal: AbortSignal.timeout(15_000) });
                    body = await response.text();
                } catch (error) {
                    return { title: '', placeholder: (error instanceof Error ? error.message : String(error)).split('\n')[0], unrated: false };
                }
                const title = decode(/<title[^>]*>([^<]*)<\/title>/i.exec(body)?.[1] ?? '');
                const texts = [...body.matchAll(/<text[^>]*>([^<]*)<\/text>/gi)].map(match => decode(match[1])).filter(text => text.length > 0);
                const colon = title.indexOf(': ');
                const value = colon >= 0 ? title.slice(colon + 2).trim() : (texts[texts.length - 1] ?? '');
                const type = response.headers.get('content-type') ?? '';
                const word = ['retired', 'not found', 'invalid', 'inaccessible', 'unknown'].find(candidate => `${title} ${texts.join(' ')}`.toLowerCase().includes(candidate));
                const url = new URL(src);
                const admitted = link === OPEN_VSX_PAGE && url.hostname === 'img.shields.io' && url.pathname.startsWith('/open-vsx/stars/') && value === 'unrated';
                const placeholder = !response.ok ? `HTTP ${response.status}`
                    : !type.startsWith('image/svg+xml') ? `content type ${type || 'none'}`
                        : title.length === 0 || value.length === 0 ? 'no value'
                            : word !== undefined ? word
                                : !/[0-9★☆]/.test(value) && !admitted ? 'no value'
                                    : undefined;
                return { title, placeholder, unrated: placeholder === undefined && admitted };
            }

            /** Rests the pointer on the extension editor's header, off the README webview, so no link of the page shows its hover. */
            async function parkPointerOutsideReadme(): Promise<void> {
                await leaveWebview();
                const header = await driverOf().findElement(By.css('.extension-editor .header'));
                await driverOf().actions().move({ origin: header, x: 0, y: 0 }).perform();
            }
        });
    }

    // UX-P7.fix-6 (design-advisor opening ruling of 2026-12-06): the brand mark as VS Code draws it, in the `ui` lane's two passes,
    // Dark Modern and Light Modern, read in the top document with the main panel open. Hard: each image URL names this extension's
    // file, the installed file's bytes equal the tree's, the page loads it at its natural size, the activity bar's mask is drawn
    // 24 x 24 and the tab's tile 16 x 16, each centred in its box within 1 px (D34). VS Code's own boxes, the tab's height and the
    // colours are printed after the last `|`, never asserted. `brand/workbench.<cell>.png` is evidence for the owner: no golden,
    // no sidecar, no diff. Nothing on the activity bar or the tab is pressed or hovered.
    if (LANE === 'ui' && RUNS_TAIL) {
        describe('brand in the workbench (UX-P7.fix-6)', () => {
            const BRAND_THEMES: readonly Theme[] = ['dark-modern', 'light-modern'];
            const manifest = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')) as {
                publisher: string; name: string; version: string;
                contributes: { viewsContainers: { activitybar: Array<{ title: string; icon: string }> } };
            };
            const container = manifest.contributes.viewsContainers.activitybar[0];
            const TAB_ICON = 'resources/tab-icon.png';
            /** The main panel's title, as `MainPanelHost` creates it and the suite closes it by. */
            const PANEL_TITLE = 'nUIget';
            const folder = `/${manifest.publisher}.${manifest.name}-${manifest.version}/`.toLowerCase();
            const sha256 = (file: string): string => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
            const near = (value: number): boolean => Math.abs(value) <= 1;
            const fixed = (value: number): string => String(Math.round(value * 100) / 100);

            interface Box { x: number; y: number; width: number; height: number }
            interface MarkReading {
                count: number; url: string; natural: [number, number] | null;
                /** The drawn box of the image, in CSS px of the top document; null when the computed values cannot be resolved. */
                drawn: Box | null; repeat: string; fit: string;
                /** The box the drawn image is centred in: the activity-bar item, or the tab's icon element. */
                frame: Box | null; tab: number; tabBox: Box | null; checked: boolean; color: string;
            }
            /**
             * One top-document read of the activity-bar item (arguments[0]: the container's title) or of the main panel's tab
             * icon (arguments[1]: 'tab', arguments[0]: the panel's title). It loads the image URL in the page for its natural size and resolves the drawn box from
             * the computed mask or background size and position over the positioning area, the element's padding box.
             */
            const READ_MARK = `
const done = arguments[arguments.length - 1];
const title = arguments[0];
const kind = arguments[1];
const urlOf = value => { const m = /url\\(["']?([^"')]+)["']?\\)/.exec(value || ''); return m ? m[1] : ''; };
const pick = () => {
    if (kind === 'activity-bar') {
        const items = [...document.querySelectorAll('.activitybar .action-item')].filter(item => {
            const label = item.querySelector('.action-label');
            return label !== null && (label.getAttribute('aria-label') || item.getAttribute('aria-label') || '').trim() === title;
        });
        if (items.length !== 1) return { count: items.length };
        const label = items[0].querySelector('.action-label');
        const cs = getComputedStyle(label);
        return { count: 1, element: label, frame: items[0], value: cs.webkitMaskImage || cs.maskImage, size: cs.webkitMaskSize || cs.maskSize,
            position: cs.webkitMaskPosition || cs.maskPosition, repeat: cs.webkitMaskRepeat || cs.maskRepeat, checked: items[0].classList.contains('checked'), color: cs.backgroundColor };
    }
    const icons = [...document.querySelectorAll('.tabs-container .tab')].filter(tab => (tab.getAttribute('aria-label') || '').trim() === title)
        .map(tab => ({ tab, icon: tab.querySelector('.monaco-icon-label-iconpath') })).filter(entry => entry.icon !== null);
    if (icons.length !== 1) return { count: icons.length };
    const cs = getComputedStyle(icons[0].icon);
    return { count: 1, element: icons[0].icon, frame: icons[0].icon, tabElement: icons[0].tab, tab: icons[0].tab.getBoundingClientRect().height, value: cs.backgroundImage, size: cs.backgroundSize,
        position: cs.backgroundPosition, repeat: cs.backgroundRepeat, checked: false, color: '' };
};
const found = pick();
if (found.count !== 1) { done({ count: found.count, url: '', natural: null, drawn: null, repeat: '', fit: '', frame: null, tab: 0, tabBox: null, checked: false, color: '' }); return; }
const url = urlOf(found.value);
const rectOf = el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
const finish = natural => {
    const el = found.element;
    const cs = getComputedStyle(el);
    const box = rectOf(el);
    const area = { x: box.x + parseFloat(cs.borderLeftWidth), y: box.y + parseFloat(cs.borderTopWidth), width: el.clientWidth, height: el.clientHeight };
    let drawn = null;
    const size = found.size.trim().split(/\\s+/);
    if (natural !== null && natural[0] > 0 && natural[1] > 0) {
        let w; let h;
        if (size[0] === 'contain' || size[0] === 'cover') {
            const scale = (size[0] === 'contain' ? Math.min : Math.max)(area.width / natural[0], area.height / natural[1]);
            w = natural[0] * scale; h = natural[1] * scale;
        } else if (/px$/.test(size[0])) {
            w = parseFloat(size[0]);
            h = size[1] === undefined || size[1] === 'auto' ? w * natural[1] / natural[0] : (/px$/.test(size[1]) ? parseFloat(size[1]) : NaN);
        } else if (size[0] === 'auto' && (size[1] === undefined || size[1] === 'auto')) {
            w = natural[0]; h = natural[1];
        }
        const at = (token, free) => /%$/.test(token) ? free * parseFloat(token) / 100 : (/px$/.test(token) ? parseFloat(token) : NaN);
        const position = found.position.trim().split(/\\s+/);
        if (Number.isFinite(w) && Number.isFinite(h) && position.length === 2) {
            const x = area.x + at(position[0], area.width - w);
            const y = area.y + at(position[1], area.height - h);
            if (Number.isFinite(x) && Number.isFinite(y)) drawn = { x, y, width: w, height: h };
        }
    }
    done({ count: 1, url, natural, drawn, repeat: found.repeat, fit: size.join(' '), frame: rectOf(found.frame), tab: found.tab || 0, tabBox: found.tabElement ? rectOf(found.tabElement) : null, checked: found.checked, color: found.color });
};
if (url === '') { finish(null); return; }
const image = new Image();
image.onload = () => finish([image.naturalWidth, image.naturalHeight]);
image.onerror = () => finish(null);
image.src = url;`;

            /** The installed file a URL names, or undefined when the URL is not a file of this extension's folder. */
            const installedFile = (url: string): string | undefined => {
                try {
                    const file = decodeURIComponent(new URL(url).pathname);
                    return file.toLowerCase().includes(folder) ? file : undefined;
                } catch {
                    return undefined;
                }
            };

            /** The hard clauses of one mark, before the first `|`, and their failures. */
            function identity(reading: MarkReading, relative: string, natural: [number, number]): { text: string; failures: string[] } {
                const failures: string[] = [];
                const name = path.basename(relative);
                if (reading.count !== 1) {
                    return { text: `not read (${reading.count} elements)`, failures: [`${reading.count} elements, one expected`] };
                }
                let text = `file ${name}`;
                const file = installedFile(reading.url);
                if (file === undefined || !file.toLowerCase().endsWith(`${folder}${relative}`.toLowerCase())) {
                    text += ` url ${reading.url || 'none'}`;
                    failures.push(`the URL ${reading.url || 'none'} names no ${folder}${relative}`);
                } else if (!fs.existsSync(file)) {
                    text += ' installed missing';
                    failures.push(`the installed file ${file} does not exist`);
                } else if (sha256(file) !== sha256(path.resolve(relative))) {
                    text += ' installed differs';
                    failures.push(`the installed ${name} differs from the tree's`);
                } else {
                    text += ' installed equal';
                }
                if (reading.natural === null) {
                    text += ', loaded no';
                    failures.push(`the page did not load ${name}`);
                } else {
                    text += `, loaded ${reading.natural[0]} x ${reading.natural[1]}`;
                    if (reading.natural[0] !== natural[0] || reading.natural[1] !== natural[1]) {
                        failures.push(`${name} loaded ${reading.natural[0]} x ${reading.natural[1]}, ${natural[0]} x ${natural[1]} expected`);
                    }
                }
                return { text, failures };
            }

            /** The drawn box's clause: its size, the repeat, and its centre against the frame's (dx, dy in CSS px). */
            function drawing(reading: MarkReading, label: string, size: number, fit: string | undefined): { text: string; failures: string[] } {
                const failures: string[] = [];
                if (reading.drawn === null || reading.frame === null) {
                    return { text: `${label} not resolved (${reading.fit || 'none'})`, failures: [`the drawn box was not resolved from "${reading.fit}"`] };
                }
                const { drawn, frame } = reading;
                const dx = drawn.x + drawn.width / 2 - (frame.x + frame.width / 2);
                const dy = drawn.y + drawn.height / 2 - (frame.y + frame.height / 2);
                const text = `${label} ${fixed(drawn.width)} x ${fixed(drawn.height)}${fit === undefined ? '' : ` ${reading.fit}`} ${reading.repeat}, centred ${fixed(dx)},${fixed(dy)}`;
                if (drawn.width !== size || drawn.height !== size) {
                    failures.push(`drawn ${fixed(drawn.width)} x ${fixed(drawn.height)}, ${size} x ${size} expected`);
                }
                if (fit !== undefined && reading.fit !== fit) {
                    failures.push(`size ${reading.fit}, ${fit} expected`);
                }
                if (reading.repeat !== 'no-repeat') {
                    failures.push(`repeat ${reading.repeat}, no-repeat expected`);
                }
                if (!near(dx) || !near(dy)) {
                    failures.push(`centred ${fixed(dx)},${fixed(dy)}, within 1 px expected`);
                }
                const contained = drawn.x >= frame.x - 0.5 && drawn.y >= frame.y - 0.5
                    && drawn.x + drawn.width <= frame.x + frame.width + 0.5 && drawn.y + drawn.height <= frame.y + frame.height + 0.5;
                if (!contained) {
                    failures.push('the drawn box leaves its frame');
                }
                return { text, failures };
            }

            const readMark = (kind: 'activity-bar' | 'tab', title: string): Promise<MarkReading> =>
                driverOf().executeAsyncScript<MarkReading>(READ_MARK, title, kind);

            afterEach(async function () {
                this.timeout(120_000);
                await applyTheme('dark-modern');
                await leaveWebview();
                console.warn('[brand] restored: theme dark-modern');
            });

            for (const theme of BRAND_THEMES) {
                const cell = `${theme}${LOOK === 'classic' ? '-classic' : ''}`;
                it(`brand workbench.${cell}`, async function () {
                    this.timeout(240_000);
                    await applyTheme(theme);
                    await enterMainWebview();
                    await until(NO_RUNNING_TRANSITION, 'the CSS transitions to end', 30_000);
                    await parkMainPointer();
                    await leaveWebview();
                    const activity = await readMark('activity-bar', container.title);
                    const tab = await readMark('tab', PANEL_TITLE);

                    const activityIdentity = identity(activity, container.icon, [24, 24]);
                    const activityDrawing = drawing(activity, 'mask', 24, undefined);
                    const activityFacts = activity.frame === null ? 'item not read'
                        : `item ${fixed(activity.frame.width)} x ${fixed(activity.frame.height)}, checked ${activity.checked ? 'yes' : 'no'}, color ${activity.color}`;
                    if (activity.count === 1 && !/^24px( 24px)?$/.test(activity.fit)) {
                        activityDrawing.failures.push(`mask-size ${activity.fit}, 24px expected`);
                        activityDrawing.text += ` size ${activity.fit}`;
                    }
                    console.warn(`[brand] activity-bar ${cell}: ${activityIdentity.text} | ${activityDrawing.text} | ${activityFacts} (hard)`);

                    const tabIdentity = identity(tab, TAB_ICON, [32, 32]);
                    const tabDrawing = drawing(tab, 'drawn', 16, 'contain');
                    const dpr = await script<number>('return window.devicePixelRatio;');
                    const tabFacts = tab.frame === null ? 'box not read' : `box ${fixed(tab.frame.width)} x ${fixed(tab.frame.height)}, tab ${fixed(tab.tab)}, dpr ${dpr}`;
                    console.warn(`[brand] tab ${cell}: ${tabIdentity.text} | ${tabDrawing.text} | ${tabFacts} (hard)`);

                    // The owner's crop: the window from its top-left corner to 16 px past the tab and the item, raw pixels.
                    const window = await script<{ width: number; height: number }>('return { width: window.innerWidth, height: window.innerHeight };');
                    const right = Math.min(window.width, Math.ceil(Math.max(tab.tabBox === null ? 0 : tab.tabBox.x + tab.tabBox.width, activity.frame === null ? 0 : activity.frame.x + activity.frame.width) + 16));
                    const bottom = Math.min(window.height, Math.ceil(Math.max(tab.tabBox === null ? 0 : tab.tabBox.y + tab.tabBox.height, activity.frame === null ? 0 : activity.frame.y + activity.frame.height) + 16));
                    const dir = VSBrowser.instance.getScreenshotsDir();
                    const outDir = path.join(path.dirname(dir), 'brand');
                    fs.mkdirSync(outDir, { recursive: true });
                    const windowName = `brand-workbench.${cell}.window`;
                    await VSBrowser.instance.takeScreenshot(windowName);
                    const file = `workbench.${cell}.png`;
                    execFileSync(process.execPath, [
                        path.resolve('scripts/crop-png.mjs'),
                        path.join(dir, `${windowName}.png`),
                        '0', '0', String(right), String(bottom),
                        path.join(outDir, file),
                        String(dpr),
                    ], { stdio: 'pipe' });
                    console.warn(`[brand] png brand/${file} ${right} x ${bottom}`);

                    const failures = [...activityIdentity.failures, ...activityDrawing.failures, ...tabIdentity.failures, ...tabDrawing.failures];
                    if (failures.length > 0) {
                        throw new Error(`[brand] ${cell}: ${failures.join('; ')}`);
                    }
                });
            }
        });
    }

    // UX-P7.0a (design-advisor opening ruling and follow-up 1 of 2026-12-05): forced colours rendered once. A nested describe in the
    // `ui` lane's Modern UI pass (dark-modern, after the walks, the theme dump and the README preview, before "motion on") and in the
    // dark-high-contrast matrix shard's part 2. The emulation is set per webview frame target over CDP (`Target.attachToTarget`, then
    // `Emulation.setEmulatedMedia` through `Target.sendMessageToTarget`), never on the page, so the workbench's own media stays as it is;
    // the describe's own afterEach clears it through the same sessions, on every frame target still listed, and proves the restore.
    // Hard (follow-up 1 DO 2): the used colour of each painted control equals the system colour its token names, resolved in the same
    // document (`used yes`); the pixel of the evidence PNG under `forced/` is printed beside it and never asserted (no golden). The
    // pairs, the palette, the control reading and the readings of follow-up 1 DO 5 to 10 are informational (closing commit). UX-P7.0b
    // (design-advisor opening ruling of 2026-12-05, DO 16, 18 A, 19): hard too are the ring on the selection band (HighlightText, solid,
    // on the Highlight band) of the side bar's clicked row, the main panel's current row and its bulk-marked row; the side bar ring's
    // identity on the row after one ArrowDown (focused, unselected, focus-visible); and an unselected tab's box drawing nothing (style
    // `none`, width 0px). A missed reach fails as not measurable. Focus moves only by the reach's keys, clicks on a row or a search
    // box, the walks' list key, the arrows after a click, and the bulk reach's Ctrl/Cmd+click; never Enter, Ctrl+Enter, Delete, a row
    // check box or a toolbar button.
    if ((LANE === 'ui' && LOOK === 'modern' && RUNS_TAIL) || (LANE === 'matrix' && SHARD_THEME === 'dark-high-contrast' && SHARD_PART === '2')) {
        describe('forced colours (UX-P7.0a)', () => {
            const FORCED_THEME: Theme = LANE === 'matrix' ? 'dark-high-contrast' : 'dark-modern';
            const MATCH = 'return matchMedia("(forced-colors: active)").matches;';
            type Cdp = { sendAndGetDevToolsCommand(cmd: string, params?: object): Promise<Record<string, unknown>> };
            const cdp = (): Cdp => driverOf() as unknown as Cdp;

            /** The webview frame targets (`iframe`, `vscode-webview://…`) listed now: a reopened panel is a new target. */
            const frameTargets = async (): Promise<Array<{ targetId: string; url: string }>> => {
                await leaveWebview();
                const listed = await cdp().sendAndGetDevToolsCommand('Target.getTargets', {});
                return (listed.targetInfos as Array<{ type: string; url: string; targetId: string }>)
                    .filter(target => target.type === 'iframe' && target.url.startsWith('vscode-webview://'));
            };

            /**
             * The CDP session of each webview frame target that took the emulation. An override belongs to the session that set it, so it
             * is cleared through the same session; the session is never detached, because ChromeDriver reads a `detachedFromTarget` as the
             * frame going away and then finds no webview (follow-up 1: a ruled deviation). A cleared session is inert and ends with its frame.
             */
            const sessions = new Map<string, string>();
            const send = async (sessionId: string, features: Array<{ name: string; value: string }>): Promise<void> => {
                await cdp().sendAndGetDevToolsCommand('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id: 1, method: 'Emulation.setEmulatedMedia', params: { features } }) });
            };
            /** Sets forced colours on every webview frame target listed now; returns how many frames took it. */
            const emulate = async (): Promise<number> => {
                for (const target of await frameTargets()) {
                    const { sessionId } = await cdp().sendAndGetDevToolsCommand('Target.attachToTarget', { targetId: target.targetId, flatten: false });
                    sessions.set(target.targetId, String(sessionId));
                    await send(String(sessionId), [{ name: 'forced-colors', value: 'active' }]);
                }
                return sessions.size;
            };
            /** Clears the emulation through each session that set it, for the frame targets still listed (a panel reopened since is a new
             * target that never took it); returns how many were cleared. */
            const clearEmulation = async (): Promise<number> => {
                const listed = new Set((await frameTargets()).map(target => target.targetId));
                let cleared = 0;
                for (const [targetId, sessionId] of sessions) {
                    if (listed.has(targetId)) {
                        await send(sessionId, []);
                        cleared++;
                    }
                }
                sessions.clear();
                return cleared;
            };

            /** `forced-colors: active` in the top document and both webviews (the panel and the side bar opened for it). */
            const forcedIn = async (): Promise<{ top: boolean; main: boolean; sidebar: boolean }> => {
                await leaveWebview();
                const top = await script<boolean>(MATCH);
                await enterMainWebview(30_000);
                const main = await script<boolean>(MATCH);
                await leaveWebview();
                await openSidebarView();
                await enterSidebarWebview();
                const sidebar = await script<boolean>(MATCH);
                await leaveWebview();
                return { top, main, sidebar };
            };
            const line = (what: string, at: { top: boolean; main: boolean; sidebar: boolean }): string => `[forced-render] ${what}: top ${at.top} main ${at.main} sidebar ${at.sidebar}`;

            /** A page-script helper: an element's role-or-tag, nearest test id and classes, for naming the active element. */
            const NAME = 'const nameOf = el => { if (!el || el === document.body) return "body"; const owner = el.closest("[data-testid]"); return (el.getAttribute("role") || el.tagName.toLowerCase()) + (owner ? " {" + owner.getAttribute("data-testid") + "}" : "") + (el.className && typeof el.className === "string" ? " ." + el.className.trim().split(/\\s+/)[0] : ""); };\n';

            /**
             * Runs in a webview: the system colours resolved by one probe element (appended, read, removed), the used colours of the painted
             * controls of the opening ruling's table with each one's sample point at the line's own edge pixel (follow-up 1 DO 1), and the
             * focused row's state. `arguments[0]` is the surface.
             */
            const READ_FORCED = `${NAME}const surface = arguments[0];
const probe = document.createElement('span');
document.body.appendChild(probe);
const palette = {};
for (const key of ['Canvas', 'CanvasText', 'Highlight', 'HighlightText', 'ButtonBorder', 'ButtonFace', 'ButtonText', 'Field', 'FieldText', 'GrayText', 'LinkText']) {
    probe.style.color = key;
    palette[key] = getComputedStyle(probe).color;
}
probe.remove();
const rows = [];
const read = (token, keyword, el, property, style, point) => {
    if (!el) { rows.push({ token, keyword, painted: false }); return; }
    const box = el.getBoundingClientRect();
    const at = point(box);
    rows.push({ token, keyword, painted: true, property, value: getComputedStyle(el)[property], style: style ? getComputedStyle(el)[style] : '', x: at.x, y: at.y,
        selected: el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-current') === 'true', focused: el === document.activeElement, fv: el.matches(':focus-visible') });
};
const border = box => ({ x: box.left, y: box.top + box.height / 2 });
const fill = box => ({ x: box.left + 3, y: box.top + 3 });
const outlineAt = el => box => { const s = getComputedStyle(el); const width = parseFloat(s.outlineWidth) || 1; const offset = parseFloat(s.outlineOffset) || 0; return { x: box.left - offset - width, y: box.top + box.height / 2 }; };
const main = surface === 'main';
const checkbox = main ? document.querySelector('.nuiget-main-header .nuiget-checkbox-input') : null;
const select = main ? document.querySelector('.nuiget-main-header .nuiget-select-input') : null;
const field = document.querySelector(main ? '[data-testid="search-input"]' : '[data-testid="sidebar-search-input"]');
const active = document.activeElement;
const focusedRow = active && active.classList.contains('nuiget-row-option') ? active : null;
const tab = main ? document.querySelector('.nuiget-tab[aria-selected="true"]') : null;
read('checkbox-border', 'ButtonBorder', checkbox, 'borderLeftColor', 'borderLeftStyle', border);
read('dropdown-border', 'ButtonBorder', select, 'borderLeftColor', 'borderLeftStyle', border);
read('dropdown-bg', 'Canvas', select, 'backgroundColor', '', fill);
read('dropdown-fg', 'CanvasText', select, 'color', '', fill);
read('input-border', 'ButtonBorder', field && field !== active ? field : null, 'borderLeftColor', 'borderLeftStyle', border);
read('tab-indicator', 'CanvasText', tab, 'borderBottomColor', 'borderBottomStyle', box => ({ x: box.left + box.width / 2, y: box.bottom - 1 }));
read('list-focus-outline', 'CanvasText', focusedRow, 'outlineColor', 'outlineStyle', focusedRow ? outlineAt(focusedRow) : border);
read('checkbox-bg', 'Field', checkbox, 'backgroundColor', '', fill);
const nameEl = focusedRow ? focusedRow.querySelector('.nuiget-row-name') : document.querySelector('.nuiget-row-name');
return { palette, rows, body: getComputedStyle(document.body).backgroundColor, control: nameEl ? getComputedStyle(nameEl).color : 'none', active: nameOf(active) };`;

            /**
             * Runs in a webview: one row's ring and band, its state and `:focus-visible` (follow-up 1 DO 5, 8, 10), with the system colours
             * the clauses compare it with. `arguments[0]` names the row's test id; without it the row is the active element (UX-P7.0b DO 9).
             */
            const READ_ROW = `${NAME}const a = document.activeElement;
const named = arguments[0] ? document.querySelector('[data-testid="' + arguments[0] + '"] .nuiget-row-option') : null;
const row = arguments[0] ? named : a && a.classList.contains('nuiget-row-option') ? a : null;
const p = document.createElement('span'); document.body.appendChild(p); const palette = {};
for (const k of ['CanvasText', 'Highlight', 'HighlightText']) { p.style.color = k; palette[k] = getComputedStyle(p).color; }
p.remove();
if (!row) return { row: false, active: nameOf(a), palette };
const s = getComputedStyle(row);
return { row: true, active: nameOf(a), focused: row === a, palette, selected: row.getAttribute('aria-selected') === 'true', current: row.getAttribute('aria-current') === 'true', fv: row.matches(':focus-visible'), outline: s.outlineColor, style: s.outlineStyle, band: s.backgroundColor };`;
            type RowRead = { row: boolean; active: string; focused?: boolean; palette: Record<string, string>; selected?: boolean; current?: boolean; fv?: boolean; outline?: string; style?: string; band?: string };

            type Reading = { token: string; keyword: string; painted: boolean; property?: string; value?: string; style?: string; x?: number; y?: number; selected?: boolean; focused?: boolean; fv?: boolean };
            type Read = { palette: Record<string, string>; rows: Reading[]; body: string; control: string; active: string };
            const rgbOf = (value: string): number[] => (/rgba?\(([^)]+)\)/.exec(value)?.[1] ?? '').split(',').map(part => Number.parseFloat(part));
            /** The contrast ratio of two used colours by the tested formula of `contrast.ts`; `n/a` for a colour it cannot parse. */
            const ratio = (a: string, b: string): string => {
                const [first, second] = [parseCssColor(a), parseCssColor(b)];
                return first === null || second === null ? 'n/a' : contrastRatio(first, second).toFixed(2);
            };

            /** Crops the surface's webview into `forced/<state>.<theme>.<width>.png` and returns the PNG and its device pixel ratio. */
            const shootForced = async (surface: 'main' | 'sidebar', state: string, width: number): Promise<{ png: string; dpr: number }> => {
                await leaveWebview();
                await driverOf().actions().move({ x: 1, y: 1 }).perform();
                const rect = await webviewRect(surface === 'main' ? 'nuiget-app' : 'nuiget-sidebar');
                const file = `${state}.${FORCED_THEME}.${width}.png`;
                const windowName = `forced-${file.replace(/\.png$/, '')}.window`;
                await VSBrowser.instance.takeScreenshot(windowName);
                const dir = VSBrowser.instance.getScreenshotsDir();
                const outDir = path.join(path.dirname(dir), 'forced');
                fs.mkdirSync(outDir, { recursive: true });
                if (surface === 'main') {
                    await enterMainWebview(30_000);
                } else {
                    await enterSidebarWebview();
                }
                const dpr = await script<number>('return window.devicePixelRatio;');
                const png = path.join(outDir, file);
                execFileSync(process.execPath, [
                    path.resolve('scripts/crop-png.mjs'),
                    path.join(dir, `${windowName}.png`),
                    String(rect.x), String(rect.y), String(rect.width), String(rect.height),
                    png,
                    String(dpr),
                ], { stdio: 'pipe' });
                console.warn(`[forced-render] ${surface} shot ${path.join('forced', file)}: iframe.webview ${rect.x},${rect.y} ${rect.width}x${rect.height} (dpr ${dpr})`);
                return { png, dpr };
            };
            const pixelText = (shot: { png: string; dpr: number }, x: number, y: number): { text: string; rgb: string } => {
                const [px, py] = [Math.floor(x * shot.dpr), Math.floor(y * shot.dpr)];
                const rgb = `rgb(${pixelAt(shot.png, px, py).slice(0, 3).join(', ')})`;
                return { text: `${px},${py} ${rgb}`, rgb };
            };

            /**
             * The tokens whose `used` identity is hard per surface (follow-up 1 DO 2); a row outline only in the state the ruling names. The
             * side bar's ring is hard on the row after one ArrowDown (UX-P7.0b, opening ruling DO 18 A); the reading from the search box
             * stays and is never hard.
             */
            const HARD: Record<'main' | 'sidebar', readonly string[]> = {
                main: ['checkbox-border', 'dropdown-border', 'dropdown-bg', 'dropdown-fg', 'input-border', 'tab-indicator', 'checkbox-bg', 'list-focus-outline'],
                sidebar: ['input-border'],
            };

            /** Prints the palette, one line per painted control (used and pixel verdicts), the control reading; returns the hard failures. */
            const printReading = (surface: 'main' | 'sidebar', reading: Read, shot: { png: string; dpr: number }): string[] => {
                const at = `[forced-render] ${FORCED_THEME} ${surface}`;
                const failures: string[] = [];
                console.warn(`${at} palette: ${Object.entries(reading.palette).map(([key, value]) => `${key} ${value}`).join(', ')}`);
                console.warn(`${at} active: ${reading.active}`);
                for (const row of reading.rows) {
                    if (!row.painted) {
                        // A hard control with nothing painted fails as not measurable, never a vacuous pass.
                        const hard = HARD[surface].includes(row.token);
                        console.warn(`${at} ${row.token}: ${hard ? 'not measurable (hard)' : 'n/p'}`);
                        if (hard) {
                            failures.push(`${FORCED_THEME} ${surface} ${row.token}: not measurable (nothing painted)`);
                        }
                        continue;
                    }
                    const expect = reading.palette[row.keyword] ?? 'none';
                    const used = row.value === expect;
                    // A text colour has no fill to sample: its line says so instead of a pixel that would read the background.
                    let pixel = 'text, not sampled';
                    if (row.property !== 'color' && row.x !== undefined && row.y !== undefined) {
                        const sample = pixelText(shot, row.x, row.y);
                        pixel = `${sample.text} ${sample.rgb === `rgb(${rgbOf(expect).slice(0, 3).join(', ')})` ? 'yes' : 'no'}`;
                    }
                    const isRow = row.token === 'list-focus-outline';
                    const rowState = isRow ? ` [${row.selected ? 'selected ' : ''}${row.focused ? 'focused' : ''}, focus-visible ${row.fv ? 'yes' : 'no'}]` : '';
                    // The ring is hard on an unselected focused row (main), and on one that also matches :focus-visible (sidebar).
                    const ruled = HARD[surface].includes(row.token) && (!isRow || (!row.selected && row.focused === true));
                    const notHard = surface === 'sidebar' ? '(not hard: reached from the search box)' : `(not hard: the row is ${row.selected ? 'selected' : 'not focused'})`;
                    console.warn(`${at} ${row.token}: ${row.property} ${row.value}${row.style ? ` style ${row.style}` : ''}${rowState} | expect ${row.keyword} ${expect} | used ${used ? 'yes' : 'no'} | pixel ${pixel} ${ruled ? '(hard)' : isRow ? notHard : ''}`.trimEnd());
                    if (ruled && !used) {
                        failures.push(`${FORCED_THEME} ${surface} ${row.token}: used ${row.value}, not ${row.keyword} ${expect}`);
                    }
                }
                const ring = reading.rows.find(row => row.token === 'checkbox-bg' && row.painted);
                if (ring?.value !== undefined) {
                    const cannot = reading.palette.Field === reading.palette.Canvas;
                    console.warn(`${at} pair checkbox-bg/bg: ${ring.value} on ${reading.body} distinct ${ring.value === reading.body ? 'no' : 'yes'} ratio ${ratio(ring.value, reading.body)}${cannot ? ' palette cannot tell' : ''}`);
                }
                console.warn(`${at} control: row name color ${reading.control}`);
                return failures;
            };

            /** A row's state as the lines print it: `[selected current focused, focus-visible yes|no]`. */
            const stateOf = (read: RowRead): string => `[${read.selected ? 'selected ' : ''}${read.current ? 'current ' : ''}${read.focused ? 'focused' : 'not focused'}, focus-visible ${read.fv ? 'yes' : 'no'}]`;
            /** The system colour a used colour equals in the row's document, or `other`. */
            const keywordOf = (value: string | undefined, palette: Record<string, string>): string => Object.entries(palette).find(([, colour]) => colour === value)?.[0] ?? 'other';

            /**
             * The ring on the selection band (UX-P7.0b, design-advisor opening ruling DO 9, 10): a selected, current or bulk-marked row's
             * outline, style and band, `used yes` when the outline is the resolved HighlightText, solid, on the resolved Highlight band.
             * `palette cannot tell` when HighlightText resolves equal to CanvasText or Highlight in that document. Hard (DO 16): returns the
             * failure, a missing row or an undecidable palette failing as not measurable.
             */
            const printPair = async (surface: 'main' | 'sidebar', what: string, band: 'list-active-bg' | 'list-inactive-bg', testId?: string): Promise<string | null> => {
                const read = await script<RowRead>(READ_ROW, testId ?? '');
                const at = `[forced-render] ${FORCED_THEME} ${surface}`;
                const name = `${FORCED_THEME} ${surface} ${what} pair list-focus-selection-outline/${band}`;
                if (!read.row) {
                    console.warn(`${at} ${what} pair list-focus-selection-outline/${band}: not measurable: no row ${testId === undefined ? 'focused' : `{${testId}}`} (active ${read.active}) (hard)`);
                    return `${name}: not measurable (no row)`;
                }
                const { palette } = read;
                const cannot = palette.HighlightText === palette.CanvasText || palette.HighlightText === palette.Highlight;
                const used = read.outline === palette.HighlightText && read.style === 'solid' && read.band === palette.Highlight;
                console.warn(`${at} ${what} pair list-focus-selection-outline/${band}: ${read.outline} style ${read.style} on ${read.band} ${stateOf(read)} (active ${read.active}); outline ${keywordOf(read.outline, palette)}, band ${keywordOf(read.band, palette)} | used ${cannot ? 'palette cannot tell' : used ? 'yes' : 'no'} (hard)`);
                return cannot ? `${name}: not measurable (palette cannot tell)` : used ? null : `${name}: outline ${read.outline} style ${read.style} on ${read.band}, not HighlightText solid on Highlight`;
            };
            /** Collects a hard line's failure. */
            const hardLine = (failures: string[], failure: string | null): void => {
                if (failure !== null) {
                    failures.push(failure);
                }
            };

            /** The field's ring, focused by a click: the token's computed text against the painted outline (follow-up 1 DO 6). */
            const printField = async (surface: 'main' | 'sidebar'): Promise<void> => {
                const field = await script<{ token: string; ring: string; outline: string; style: string; border: string; body: string; focused: boolean; highlight: string; canvas: string }>(`const f = document.querySelector(arguments[0]);
const s = getComputedStyle(f); const p = document.createElement('span'); document.body.appendChild(p);
p.style.color = 'Highlight'; const highlight = getComputedStyle(p).color; p.style.color = 'Canvas'; const canvas = getComputedStyle(p).color; p.remove();
return { token: s.getPropertyValue('--nuiget-color-focus').trim(), ring: s.getPropertyValue('--nuiget-text-field-ring').trim(), outline: s.outlineColor, style: s.outlineStyle, border: s.borderLeftColor, body: getComputedStyle(document.body).backgroundColor, focused: f === document.activeElement, highlight, canvas };`, surface === 'main' ? '[data-testid="search-input"]' : '[data-testid="sidebar-search-input"]');
                const at = `[forced-render] ${FORCED_THEME} ${surface}`;
                console.warn(`${at} pair focus/bg: ${field.outline} on ${field.body} distinct ${field.outline === field.body ? 'no' : 'yes'} ratio ${ratio(field.outline, field.body)}; border ${field.border}, ring≠border ${field.outline === field.border ? 'no' : 'yes'}; focused ${field.focused}${field.highlight === field.canvas ? ' palette cannot tell' : ''}`);
                console.warn(`${at} field ring: token "${field.token}"${field.ring ? ` ring "${field.ring}"` : ''} painted ${field.outline} style ${field.style}`);
            };

            /** The row marked for a bulk action in the main panel's Installed list, if any (follow-up 1 DO 9). */
            const MARKED = 'return [...document.querySelectorAll(\'[data-testid="installed-list"] .nuiget-row-option[aria-selected="true"]\')].map(o => (o.closest("[data-testid]") || o).getAttribute("data-testid"));';

            afterEach(async function () {
                this.timeout(120_000);
                await driverOf().actions().clear();
                const cleared = await clearEmulation().catch(error => {
                    console.warn(`[forced-render] restore: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
                    return -1;
                });
                const after = await forcedIn();
                // The count is the frame targets still listed that took the emulation; a panel reopened since never took it.
                console.warn(`${line('restored', after)} (frames ${cleared})`);
                await enterMainWebview(30_000);
                const marked = await script<string[]>(MARKED);
                await chooseFixtureProject('Gateway.csproj');
                await parkMainPointer();
                await leaveWebview();
                if (after.top || after.main || after.sidebar) {
                    throw new Error(`[forced-render] the emulation was not cleared: ${line('restored', after)}`);
                }
                if (marked.length > 0) {
                    throw new Error(`[forced-render] a row is still marked for a bulk action: ${marked.join(', ')}`);
                }
            });

            it(`forced colours rendered, ${FORCED_THEME} (UX-P7.0a)`, async function () {
                this.timeout(300_000);
                const failures: string[] = [];
                await driverOf().actions().clear();
                await applyTheme(FORCED_THEME);
                await applyWidth(stateNamed('main-installed-focus'), PANEL_WIDTH);
                await freshMainPanel();
                await gatewayInstalled();
                await leaveWebview();
                await openSidebarView();
                const before = await forcedIn();
                console.warn(line('before', before));
                if (before.top || before.main || before.sidebar) {
                    throw new Error(`[forced-render] forced colours already active: ${line('before', before)}`);
                }
                const frames = await emulate();
                const active = await forcedIn();
                console.warn(`${line('active', active)} (frames ${frames})`);
                if (!active.main || !active.sidebar) {
                    throw new Error(`[forced-render] the emulation did not reach both webviews: ${line('active', active)}`);
                }
                // The main panel: the reach's focused row (Tab into the list, two ArrowDown), the header's controls, the selected tab.
                await enterMainWebview(30_000);
                await REACH['main-installed-focus'].reach();
                const mainRow = await script<Read>(READ_FORCED, 'main');
                const mainShot = await shootForced('main', 'main-installed-focus', PANEL_WIDTH);
                failures.push(...printReading('main', mainRow, mainShot));
                // An unselected tab's ::before box (follow-up 1 DO 7), drawn only where a carrier sets its style (UX-P7.0b DO 12: `drawn no`
                // is a style `none` at width 0px; the pixel one px inside the tab is printed, never asserted), and the tab's own bottom
                // line beside it. UX-P7.fix-4 (design-advisor opening ruling of 2026-12-06, DO 4 and 5): the line is `drawn no` (style
                // `none`, width 0px), its stroke kept as block-end padding equal to the selected tab's line (`reserve`), the label, the tab's
                // height and the ::before box's end level with the selected tab's (`level`, exact); hard since the closing commit, after the
                // change push and the tier B dispatch read both cells (DO 10); the pixel is printed, never asserted.
                type TabSide = { paddingBottom: string; borderBottomWidth: string; height: number; labelTop: number | null; boxEnd: string };
                const tabBox = await script<{ color: string; style: string; width: string; x: number; y: number; line: { color: string; style: string; width: string; x: number; y: number }; unselected: TabSide; selected: TabSide | null } | null>(`const t = document.querySelector('.nuiget-tab:not([aria-selected="true"])'); if (!t) return null;
const side = tab => { const own = getComputedStyle(tab); const label = tab.querySelector('.nuiget-tab-label'); return { paddingBottom: own.paddingBottom, borderBottomWidth: own.borderBottomWidth, height: tab.getBoundingClientRect().height, labelTop: label ? label.getBoundingClientRect().top : null, boxEnd: getComputedStyle(tab, '::before').bottom }; };
const sel = document.querySelector('.nuiget-tab[aria-selected="true"]');
const s = getComputedStyle(t, '::before'); const own = getComputedStyle(t); const b = t.getBoundingClientRect();
return { color: s.borderLeftColor, style: s.borderLeftStyle, width: s.borderLeftWidth, x: b.left + 1, y: b.top + b.height / 2, line: { color: own.borderBottomColor, style: own.borderBottomStyle, width: own.borderBottomWidth, x: b.left + b.width / 2, y: b.bottom - 1 }, unselected: side(t), selected: sel ? side(sel) : null };`);
                if (tabBox === null) {
                    console.warn(`[forced-render] ${FORCED_THEME} main tab-box: not measurable: no unselected tab (hard)`);
                    failures.push(`${FORCED_THEME} main tab-box: not measurable (no unselected tab)`);
                    console.warn(`[forced-render] ${FORCED_THEME} main tab-line: not measurable: no unselected tab (hard)`);
                    failures.push(`${FORCED_THEME} main tab-line: not measurable (no unselected tab)`);
                } else {
                    // Hard (DO 19) on the computed style and width, never the pixel.
                    const drawn = !(tabBox.style === 'none' && tabBox.width === '0px');
                    console.warn(`[forced-render] ${FORCED_THEME} main tab-box: ${tabBox.style} ${tabBox.width} ${tabBox.color} drawn ${drawn ? 'yes' : 'no'} | pixel ${pixelText(mainShot, tabBox.x, tabBox.y).text} (hard)`);
                    if (drawn) {
                        failures.push(`${FORCED_THEME} main tab-box: drawn (${tabBox.style} ${tabBox.width} ${tabBox.color})`);
                    }
                    const lineDrawn = !(tabBox.line.style === 'none' && tabBox.line.width === '0px');
                    const sel = tabBox.selected;
                    const pixel = pixelText(mainShot, tabBox.line.x, tabBox.line.y).text;
                    if (sel === null || sel.labelTop === null || tabBox.unselected.labelTop === null) {
                        const why = sel === null ? 'no selected tab' : 'no tab label';
                        console.warn(`[forced-render] ${FORCED_THEME} main tab-line: ${tabBox.line.style} ${tabBox.line.width} ${tabBox.line.color} drawn ${lineDrawn ? 'yes' : 'no'} | not measurable: ${why} | pixel ${pixel} (hard)`);
                        failures.push(`${FORCED_THEME} main tab-line: not measurable (${why})`);
                    } else {
                        const reserve = tabBox.unselected.paddingBottom === sel.borderBottomWidth;
                        const labelDelta = tabBox.unselected.labelTop - sel.labelTop;
                        const heightDelta = tabBox.unselected.height - sel.height;
                        const level = labelDelta === 0 && heightDelta === 0 && tabBox.unselected.boxEnd === sel.borderBottomWidth;
                        const tabLine = `${tabBox.line.style} ${tabBox.line.width} ${tabBox.line.color} drawn ${lineDrawn ? 'yes' : 'no'} | reserve ${tabBox.unselected.paddingBottom} = selected line ${sel.borderBottomWidth} ${reserve ? 'yes' : 'no'} | level ${level ? 'yes' : 'no'} (label Δtop ${labelDelta}, height Δ ${heightDelta}, box end ${tabBox.unselected.boxEnd})`;
                        console.warn(`[forced-render] ${FORCED_THEME} main tab-line: ${tabLine} | pixel ${pixel} (hard)`);
                        if (lineDrawn || !reserve || !level) {
                            failures.push(`${FORCED_THEME} main tab-line: ${tabLine}`);
                        }
                    }
                }
                // The search box focused by a click: its ring against its border and the page, and the token behind it.
                await (await findByTestId('search-input', 30_000)).click();
                await printField('main');
                // The current row: a row clicked as the details reach does (follow-up 1 DO 8).
                await scrollListTo('installed-list', 'package-row-newtonsoft.json');
                await currentDetails('package-row-newtonsoft.json');
                hardLine(failures, await printPair('main', 'current row', 'list-active-bg'));
                // A row marked for a bulk action by the bulk reach's step, then unmarked (follow-up 1 DO 9).
                await scrollListTo('installed-list', 'package-row-serilog');
                await toggleIntoSelection('package-row-serilog');
                const marked = await script<{ border: string; check: boolean; highlightText: string }>(`const o = document.querySelector('[data-testid="package-row-serilog"] .nuiget-row-option');
const c = o ? o.querySelector('.nuiget-row-check') : null; const p = document.createElement('span'); document.body.appendChild(p); p.style.color = 'HighlightText'; const highlightText = getComputedStyle(p).color; p.remove();
return { border: c ? getComputedStyle(c).borderLeftColor : 'none', check: c !== null, highlightText };`);
                console.warn(`[forced-render] ${FORCED_THEME} main checkbox-select-border: ${marked.check ? `borderLeftColor ${marked.border} | expect HighlightText ${marked.highlightText} | used ${marked.border === marked.highlightText ? 'yes' : 'no'}` : 'no row check'}`);
                // The marked row's ring on its band, before the unmark (UX-P7.0b DO 9).
                hardLine(failures, await printPair('main', 'marked row', 'list-inactive-bg', 'package-row-serilog'));
                // Unmarked by the same Ctrl/Cmd+click, without the marking helper's wait for the mark.
                await driverOf().actions().keyDown(MODIFIER).click(await optionOf('package-row-serilog')).keyUp(MODIFIER).perform();
                await until('document.querySelector(\'[data-testid="package-row-serilog"] .nuiget-row-option\').getAttribute("aria-selected") !== "true"', 'Serilog unmarked', 10_000)
                    .catch(() => console.warn(`[forced-render] ${FORCED_THEME} main: Serilog still marked`));
                const left = await script<string[]>(MARKED);
                console.warn(`[forced-render] ${FORCED_THEME} main bulk cleared ${left.length === 0 ? 'yes' : `no (${left.join(', ')})`}`);
                // The side bar: the sections' reach, its search box focused by a click, then the list reached from the box by the walks' key.
                await leaveWebview();
                await applyWidth(stateNamed('sidebar-sections'), SIDEBAR_WIDTH);
                await sidebarSections();
                await enterSidebarWebview();
                await (await findByTestId('sidebar-search-input', 30_000)).click();
                await printField('sidebar');
                await (await driverOf().switchTo().activeElement()).sendKeys(Key.chord(MODIFIER, Key.ARROW_DOWN));
                await until('document.activeElement !== null && document.activeElement.classList.contains("nuiget-row-option")', 'a side bar row focused', 10_000).catch(() => console.warn(`[forced-render] ${FORCED_THEME} sidebar: no row took the focus from the box`));
                const sideRow = await script<Read>(READ_FORCED, 'sidebar');
                const sideShot = await shootForced('sidebar', 'sidebar-sections', SIDEBAR_WIDTH);
                failures.push(...printReading('sidebar', sideRow, sideShot));
                // A side bar row clicked as the DS-FOCUS-3 probe does, then ArrowDown and ArrowUp (follow-up 1 DO 10). After the ArrowDown
                // the next row is focused and, the arrows moving no selection, unselected: its ring's identity (UX-P7.0b DO 11).
                await (await driverOf().findElement(By.css('[data-testid="sidebar-installed-list"] [data-testid="package-row-serilog"] .nuiget-row-option'))).click();
                await (await driverOf().switchTo().activeElement()).sendKeys(Key.ARROW_DOWN);
                // Hard (DO 18 A): a row that is not focused, unselected and focus-visible fails as not measurable, never a vacuous pass.
                const next = await script<RowRead>(READ_ROW, '');
                const reached = next.row && !next.selected && !next.current && next.fv === true;
                const nextUsed = next.outline === next.palette.CanvasText;
                console.warn(next.row
                    ? `[forced-render] ${FORCED_THEME} sidebar after ArrowDown list-focus-outline: outlineColor ${next.outline} style ${next.style} ${stateOf(next)} (active ${next.active}) | expect CanvasText ${next.palette.CanvasText} | used ${nextUsed ? 'yes' : 'no'}${reached ? '' : ' | not measurable'} (hard)`
                    : `[forced-render] ${FORCED_THEME} sidebar after ArrowDown list-focus-outline: not measurable: no row focused (active ${next.active}) (hard)`);
                if (!reached) {
                    failures.push(`${FORCED_THEME} sidebar after ArrowDown list-focus-outline: not measurable (${next.row ? stateOf(next) : 'no row focused'})`);
                } else if (!nextUsed) {
                    failures.push(`${FORCED_THEME} sidebar after ArrowDown list-focus-outline: used ${next.outline}, not CanvasText ${next.palette.CanvasText}`);
                }
                await (await driverOf().switchTo().activeElement()).sendKeys(Key.ARROW_UP);
                hardLine(failures, await printPair('sidebar', 'clicked row, ArrowDown, ArrowUp', 'list-active-bg'));
                await leaveWebview();
                if (failures.length > 0) {
                    throw new Error(`hard measurement red: [forced-render] ${failures.join('; ')}`);
                }
            });
        });
    }

    if (LANE === 'ui' && LOOK === 'modern' && RUNS_TAIL) {
        // UX-P4.fix-8 (architecture-advisor and design-advisor rulings of 2026-11-18): the one reading with motion on. A nested
        // describe, so it runs after every test above it, the walks and the theme dump included (the dump's body class is tracked
        // evidence); never a shot, a measure() or a golden. `workbench.reduceMotion` is written off for this reading alone and
        // written on again in the describe's own afterEach, which proves the restore in both webviews (DS-MOTION-2).
        describe('motion on (UX-P4.fix-8)', () => {
            let held = false;

            afterEach(async function () {
                this.timeout(180_000);
                await leaveWebview();
                await driverOf().actions().clear();
                if (held) {
                    held = false;
                    await REACH['sidebar-installed-loading'].leave?.().catch(() => undefined);
                    await leaveWebview();
                }
                await setReduceMotion('on');
                await openMainPanel();
                await enterMainWebview();
                await until('document.body.classList.contains("vscode-reduce-motion")', 'the main panel reduced again', 30_000);
                const main = motionLines('main panel after motion-on', await script<MotionFacts>(RUNNING_ANIMATIONS));
                printLines(main.lines);
                await leaveWebview();
                await openSidebarView();
                await enterSidebarWebview();
                await until('document.body.classList.contains("vscode-reduce-motion")', 'the side bar reduced again', 30_000);
                const sidebar = motionLines('sidebar after motion-on', await script<MotionFacts>(RUNNING_ANIMATIONS));
                printLines(sidebar.lines);
                await leaveWebview();
                const failures = [...main.failures, ...sidebar.failures];
                if (MOTION_STATUS === 'hard' && failures.length > 0) {
                    throw new Error(`[motion] after motion-on: ${failures.join('; ')}`);
                }
            });

            it('DS-MOTION-1 with motion on: the computed durations of the held side bar Installed pane (UX-P4.fix-8)', async function () {
                this.timeout(300_000);
                await applyTheme('dark-modern');
                await applyWidth(stateNamed('sidebar-installed-loading'), SIDEBAR_WIDTH);
                await setReduceMotion('off');
                await freshMainPanel();
                await until('!document.body.classList.contains("vscode-reduce-motion")', 'the main panel with motion on', 30_000);
                await leaveWebview();
                await openSidebarView();
                await enterSidebarWebview();
                await until('!document.body.classList.contains("vscode-reduce-motion")', 'the side bar with motion on', 30_000);
                held = true;
                await REACH['sidebar-installed-loading'].reach();
                await enterSidebarWebview();
                const facts = await script<MotionOnFacts>(MOTION_ON);
                held = false;
                await REACH['sidebar-installed-loading'].leave?.();
                const reading = motionOnLines('sidebar-installed-loading', facts);
                printLines(reading.lines);
                if (MOTION_STATUS === 'hard' && reading.failures.length > 0) {
                    throw new Error(`[motion] ${reading.failures.join('; ')}`);
                }
            });
        });
    }

    if (zoomJobs.length > 0) {
        // UX-P4.10 (design-advisor ruling of 2026-11-20, DO 8-9): the one cell at a fractional device pixel ratio. A nested
        // describe, last, so its zoom never reaches another cell; `window.zoomLevel` is written for this cell alone and written 0
        // again in the describe's own afterEach, which proves the baseline ratio in the top document and both webviews.
        describe('zoom (UX-P4.10)', () => {
            const ratio = 'return window.devicePixelRatio;';
            let baseline: number | undefined;

            /** The device pixel ratio of the top document and of both webviews, the panel and the side bar opened for it. */
            const ratios = async (): Promise<{ top: number; main: number; sidebar: number }> => {
                await leaveWebview();
                const top = await script<number>(ratio);
                await openMainPanel();
                await enterMainWebview();
                const main = await script<number>(ratio);
                await leaveWebview();
                await openSidebarView();
                await enterSidebarWebview();
                const sidebar = await script<number>(ratio);
                await leaveWebview();
                return { top, main, sidebar };
            };

            afterEach(async function () {
                this.timeout(180_000);
                await leaveWebview();
                await driverOf().actions().clear();
                await setZoomLevel(0);
                const restored = await ratios();
                console.warn(`[zoom] restored: dpr ${restored.top} main ${restored.main} sidebar ${restored.sidebar} (baseline ${baseline ?? 'not read'})`);
                if (baseline !== undefined && [restored.top, restored.main, restored.sidebar].some(value => value !== baseline)) {
                    throw new Error(`[zoom] not restored: dpr ${restored.top} main ${restored.main} sidebar ${restored.sidebar}, baseline ${baseline}`);
                }
            });

            // The title spelled out, as the per-cell loop's (scripts/check-regression-matrix.mjs reads it from the source).
            it('main-installed-zoom2-800px.dark-high-contrast.800.png', async function () {
                this.timeout(300_000);
                const { state, capture } = zoomJobs[0];
                await leaveWebview();
                baseline = await script<number>(ratio);
                // The ruled absolute range holds on the CI runner, whose ratio is 1 before the zoom (design-advisor ruling DO 11).
                if (process.env.CI === 'true' && baseline !== 1) {
                    throw new Error(`[zoom] the baseline device pixel ratio is ${baseline} on CI, not 1`);
                }
                await applyTheme(capture.theme);
                await setZoomLevel(state.zoomLevel ?? 0);
                const zoomed = await ratios();
                const window = await script<{ width: number; height: number }>('return { width: window.innerWidth, height: window.innerHeight };');
                console.warn(`[zoom] dpr ${zoomed.top} main ${zoomed.main} sidebar ${zoomed.sidebar} window ${window.width}x${window.height}`);
                // Chromium's zoom step is 1.2 per level: level 2 multiplies the host's ratio by about 1.44 (1 on the CI runner).
                const factor = (value: number): number => value / (baseline ?? 1);
                if ([zoomed.top, zoomed.main, zoomed.sidebar].some(value => factor(value) < 1.43 || factor(value) > 1.45)) {
                    throw new Error(`[zoom] window.zoomLevel ${state.zoomLevel} did not reach every document: dpr ${zoomed.top} main ${zoomed.main} sidebar ${zoomed.sidebar}`);
                }
                await applyWidth(state, capture.width);
                await freshMainPanel();
                try {
                    await REACH[state.name].reach();
                } catch (error) {
                    const reason = error instanceof Error ? error.message : String(error);
                    console.warn(`[capture] ${captureFile(state.name, capture)}: not reachable (${reason})`);
                    throw new Error(`${state.name} is not reachable: ${reason}`, { cause: error });
                }
                await parkMainPointer();
                const { red, overflowHard } = await measure(state, capture);
                const facts = await script<CaptureFacts>(CAPTURE_FACTS, 'nuiget-app', state.masks.map(mask => ({ selector: mask.selector, occludedBy: mask.occludedBy })), capture.width);
                printMaskCuts(captureFile(state.name, capture), facts);
                // The document as it stands immediately before the shot, as the per-cell loop reads it (UX-P2.1a).
                const page = await script<{ width: number; height: number; scrollWidth: number; scrollHeight: number }>(READ_DOCUMENT);
                console.warn(`[overflow] ${captureFile(state.name, capture)}: document ${page.width}×${page.height}, scroll ${page.scrollWidth}×${page.scrollHeight}`);
                if (overflowHard && (page.scrollWidth > page.width || page.scrollHeight > page.height)) {
                    red.push(`[overflow] the document scrolls before the shot: ${page.scrollWidth}×${page.scrollHeight} in ${page.width}×${page.height}`);
                }
                await shoot(state, capture);
                writeSidecar(state, capture, facts);
                // A reading while pending: the cell's reds are printed, not thrown; the mechanics above throw regardless.
                if (red.length > 0) {
                    if (ZOOM_STATUS === 'hard') {
                        throw new Error(`hard measurement red: ${red.join('; ')}`);
                    }
                    console.warn(`[zoom] red: ${red.join('; ')}`);
                }
            });
        });
    }

    after(() => {
        // Dialog cells still waiting when the pass had no sidebar cell (UX-P3.9 follow-up 5): judged `not read`, which the
        // verdict reads as not measurable; their reds, if a later item makes the scope hard, fail the run after the pending list.
        const deferredRed: string[] = [];
        for (const waiting of deferredFringe.splice(0)) {
            judgeFringe(waiting, hostReading ?? 'not read', deferredRed);
        }
        if (!scrollbarProbed && RUNS_HEAD) {
            console.warn('[probe] scrollbar: no capture of this run had a list that scrolls');
        }
        // The pending list (plan §2.7): the rules each pending item flips, at the end of the run.
        console.warn(`[measure] pending list: ${pendingLines.length} lines`);
        for (const line of pendingLines) {
            console.warn(line);
        }
        if (deferredRed.length > 0) {
            throw new Error(`hard measurement red: ${deferredRed.join('; ')}`);
        }
    });
});
