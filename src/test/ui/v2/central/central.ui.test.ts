/**
 * UX-P7.19a (rulings `docs/plans/handoff/P7.19-rulings.md` §3 DO 6-10 and 15, §5 DO 8 and 11b, §7 (a), §8 (a)): where the focus
 * lands after VS Code's central-change modal, opened by keyboard from six openers and declined with Escape on the dialog, on a
 * scratch copy of the tracked central fixture (`src/test/ui/fixtures/central-workspace/Ledger`, one project under Central Package
 * Management). The harness makes the copy outside the checkout with its `.scratch` marker beside it, and only
 * `node scripts/ui-harness.mjs --central` (`npm run test:ui:central`) runs this suite.
 *
 * The openers: (1) the details button by Tab and Enter, (2) Ctrl+Enter on the central Updates row, (3) Shift+F10 on that row and
 * the item "Update to Latest Version" by arrow keys, (4) the same on the side bar's central Updates row, (5) a Browse row's
 * Ctrl+Enter for Serilog, which has a central entry and no reference, and (6) the search box's Ctrl+Enter with Serilog's suggestion
 * highlighted. Every opener line is hard from the start, in the capture probe's clause (`centralFocusClause`): at the first
 * focused moment within 5 s, or after the frame hop, the top document's active element is the surface's webview frame with the
 * focus and the webview's active element is the expected control. Each opener runs inside the files guard, compared byte for
 * byte with the tracked fixture: a write is the hard red `written, the press bypassed the central confirmation`. Nothing is
 * confirmed, no dialog button is pressed and no `ops/*` message is held, marked or posted from a frame.
 */
import * as fs from 'fs';
import * as path from 'path';
import { By, EditorView, Key } from 'vscode-extension-tester';
import { dismissMenus, dismissModals, fileGuard, frameHop, hopFieldOf, type Inner, INSTALL_RECORDER, MENU, MODAL, mark, outerFrameOf, type OuterFrame, printEvents, READ_INNER, readOuter, readTopOf, REMOVE_RECORDER } from '../centralProbe';
import { centralFocusClause, describeInner, type FocusExpected } from '../focusClause';
import { chooseProjectCommitted, enterMainWebview, openMainPanel, optionFor } from '../mainWebview';
import { driverOf, enterSidebarWebview, findByTestId, leaveWebview, openSidebarView, poll, typeHeld } from '../sidebarWebview';

const LANE = process.env.NUIGET_UI_LANE ?? '';
const WORKSPACE = process.env.NUIGET_CENTRAL_WORKSPACE ?? '';
/** The tracked fixture the scratch copy must still equal after each opener; nothing writes it. */
const FIXTURE = path.resolve('src/test/ui/fixtures/central-workspace/Ledger');
const PROJECT = 'Ledger.csproj';
const PROBE = '[probe] focus after the central modal, by keyboard:';
/** The referenced central package, its row and its Updates row option. */
const CENTRAL_ID = 'Newtonsoft.Json';
const ROW = 'package-row-newtonsoft.json';
const OPTION_SELECTOR = `[data-testid="updates-list"] [data-testid="${ROW}"] .nuiget-row-option`;
const SIDE_OPTION_SELECTOR = `[data-testid="sidebar-updates-list"] [data-testid="${ROW}"] .nuiget-row-option`;
const BUTTON_SELECTOR = '[data-testid="install-update-button"]';
/** The central package the project does not reference: the Browse row's and the search box's installs ask for it. */
const SECOND_ID = 'Serilog';
const SECOND_ROW = 'package-row-serilog';
const BROWSE_OPTION_SELECTOR = `[data-testid="browse-list"] [data-testid="${SECOND_ROW}"] .nuiget-row-option`;
const SEARCH_SELECTOR = '[data-testid="search-input"]';

/** The landings, constants from the fixture (rulings §3 DO 6); the side bar's is read at the press. */
const EXPECTED = {
    details: { kind: 'button', testid: 'install-update-button' },
    row: { kind: 'treeitem', testid: ROW },
    browse: { kind: 'option', testid: SECOND_ROW },
    search: { kind: 'combobox', testid: 'search-input' },
} as const;

class NotReachable extends Error {}
const notReachable = (what: string): never => {
    throw new NotReachable(`not reachable: ${what}`);
};
const script = <T>(source: string, ...args: unknown[]): Promise<T> => driverOf().executeScript<T>(source, ...args);
const firstLine = (error: unknown): string => (error instanceof Error ? error.message.split('\n')[0] : String(error));
const until = async (predicate: string, what: string, timeoutMs: number): Promise<void> => {
    await poll(async () => ((await script<boolean>(`return (${predicate});`)) ? true : undefined), what, timeoutMs);
};
const activeElement = async () => driverOf().switchTo().activeElement();

/** The files of the tracked fixture, relative to it (obj/ is the restore's, never tracked). */
const fixtureFiles = (): string[] => fs.readdirSync(FIXTURE, { recursive: true }).map(String).filter(file => fs.statSync(path.join(FIXTURE, file)).isFile()).sort();

const manifest = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')) as { contributes: { commands: Array<{ command: string; title: string }> } };
const UPDATE_TITLE = manifest.contributes.commands.find(entry => entry.command === 'nuiget.row.updateLatest')?.title ?? 'nuiget.row.updateLatest';

/** Whether the main panel's central ask is over: no details button, or one that is enabled again. */
const ASK_ENDED = '(() => { const b = document.querySelector(\'[data-testid="install-update-button"]\'); return b === null || (b.getAttribute("aria-disabled") !== "true" && !b.disabled); })()';
/** The active element of the webview the driver is in, as the probe names it. */
const PRESSED = 'const a = document.activeElement; const owner = a && a !== document.body ? a.closest("[data-testid]") : null; return !a || a === document.body ? "body" : (a.getAttribute("role") || a.tagName.toLowerCase()) + (owner ? " {" + owner.getAttribute("data-testid") + "}" : "");';

if (LANE === 'central') {
    describe('focus after the central modal, by keyboard (UX-P7.19a)', function () {
        const files = (): string[] => fixtureFiles().map(file => path.join(WORKSPACE, file));
        /** Whether each opener's settled reading came within 5 s, for the informational workbench-half line. */
        const halves: boolean[] = [];
        let sidebarTouched = false;

        before(async function () {
            this.timeout(300_000);
            // The guard, ahead of any press: the scratch copy the harness made, outside the checkout, with its marker beside it.
            const marker = path.join(path.dirname(WORKSPACE), '.scratch');
            const inside = path.resolve(WORKSPACE).startsWith(path.resolve('.') + path.sep);
            if (WORKSPACE === '' || !fs.existsSync(marker) || inside) {
                throw new NotReachable(`${PROBE} workspace: scratch no (NUIGET_CENTRAL_WORKSPACE ${JSON.stringify(WORKSPACE)}, marker ${fs.existsSync(marker)}, inside the checkout ${inside})`);
            }
            const changed = files().filter(file => fs.readFileSync(file, 'utf8') !== fs.readFileSync(path.join(FIXTURE, path.relative(WORKSPACE, file)), 'utf8'));
            if (changed.length > 0) {
                throw new NotReachable(`${PROBE} workspace: the scratch copy differs from the fixture before any press (${changed.join(', ')})`);
            }
            await openMainPanel();
            await driverOf().actions().clear();
        });

        afterEach(async function () {
            this.timeout(120_000);
            await driverOf().actions().clear();
            await dismissMenus('afterEach').catch(error => console.warn(`${PROBE} restore: ${firstLine(error)}`));
            await dismissModals('afterEach').catch(error => console.warn(`${PROBE} restore: ${firstLine(error)}`));
            if (sidebarTouched) {
                // The side bar's menu debt the opener armed ends through the product's own end: one click on its search box.
                sidebarTouched = false;
                await enterSidebarWebview(30_000).then(async () => {
                    await script<boolean>(REMOVE_RECORDER);
                    await (await findByTestId('sidebar-search-input', 10_000)).click();
                }).catch(error => console.warn(`${PROBE} restore: side bar ${firstLine(error)}`));
            }
            await enterMainWebview(30_000).then(() => script<boolean>(REMOVE_RECORDER)).catch(error => console.warn(`${PROBE} restore: ${firstLine(error)}`));
            await leaveWebview();
        });

        after(function () {
            console.warn(`${PROBE} workbench half: once focused ${halves.filter(Boolean).length} of ${halves.length}`);
        });

        /** Runs one opener inside the files guard over the scratch copy, compared with the tracked fixture after the Escape. */
        const guardedOpener = async (opener: string, body: () => Promise<void>): Promise<void> => {
            const { guarded, changedFiles } = fileGuard(files(), () => `${PROBE} ${opener}: written, the press bypassed the central confirmation`, () => fixtureFiles().map(file => fs.readFileSync(path.join(FIXTURE, file), 'utf8')));
            try {
                await guarded(body);
            } finally {
                if (changedFiles().length === 0) {
                    console.warn(`${PROBE} ${opener}: files unchanged`);
                }
            }
        };

        /** The preconditions, read from the scratch files on disk before a press (rulings §3 DO 8): nothing is pressed without them. */
        const requireCentral = (id: string, referenced: boolean): void => {
            const props = fs.readFileSync(path.join(WORKSPACE, 'Directory.Packages.props'), 'utf8');
            if (!new RegExp(`<PackageVersion Include="${id.replace('.', '\\.')}" Version="[^"]+"`).test(props)) {
                notReachable(`${id} has no central entry in the scratch Directory.Packages.props`);
            }
            const project = fs.readFileSync(path.join(WORKSPACE, PROJECT), 'utf8');
            if (project.includes(`Include="${id}"`) !== referenced) {
                notReachable(`${PROJECT} ${referenced ? 'lacks' : 'has'} the reference to ${id}`);
            }
        };

        /** The central flag of a row's menu context, read in the webview the driver is in; a row that is not central would write. */
        const requireCentralRow = async (listTestId: string): Promise<void> => {
            const context = await script<string>(`return document.querySelector('[data-testid="${listTestId}"] [data-testid="${ROW}"]')?.getAttribute('data-vscode-context') ?? '';`);
            if (!/"nuiget\.central":\s*true/.test(context)) {
                notReachable(`the ${CENTRAL_ID} row of ${listTestId} is not central (context ${context || 'none'}): its press would write`);
            }
        };

        /** A new main panel on Ledger: the editor closed and opened again, so no current row, filter or tab stays. Ends in its frame. */
        const freshLedger = async (): Promise<void> => {
            await leaveWebview();
            const editors = new EditorView();
            if ((await editors.getOpenEditorTitles()).includes('nUIget')) {
                await editors.closeEditor('nUIget');
            }
            await openMainPanel();
            await enterMainWebview();
            await chooseProjectCommitted(await optionFor(PROJECT), 60_000);
            await poll(async () => ((await script<boolean>('return document.querySelector(\'[data-testid="installed-list"] .nuiget-row-option\') !== null;')) ? true : undefined), 'the Installed rows of Ledger', 120_000);
        };

        /** Ledger's Updates tab with the central row, the tab held while it is not selected. Ends in the main webview. */
        const ledgerUpdates = async (): Promise<void> => {
            await freshLedger();
            await poll(async () => {
                const selected = await script<string | null>('return document.querySelector(\'[data-testid="updates-tab"]\')?.getAttribute("aria-selected") ?? null;');
                if (selected !== 'true') {
                    await (await findByTestId('updates-tab', 10_000)).click();
                    return undefined;
                }
                return (await script<boolean>(`return document.querySelector('${OPTION_SELECTOR}') !== null;`)) ? true : undefined;
            }, `the ${CENTRAL_ID} update of Ledger`, 120_000);
            await requireCentralRow('updates-list');
        };

        /** Focuses a row of the main panel by a click on its option (the row the key is pressed on). */
        const focusRow = async (optionSelector: string): Promise<void> => {
            await (await driverOf().findElement(By.css(optionSelector))).click();
            await until(`document.activeElement !== null && document.activeElement === document.querySelector('${optionSelector}')`, 'the row focused', 10_000);
        };

        /**
         * Opens the focused row's actions menu by Shift+F10 in the webview `enter` names, moves through it by ArrowDown and presses
         * Enter only when the focused item's text equals the item's title from package.json, once exactly one item carries it.
         * Returns why it could not, or nothing; ends in the webview, as the press left it.
         */
        const menuItemByKeys = async (enter: () => Promise<void>, notePressed: () => Promise<void>): Promise<string | undefined> => {
            await notePressed();
            await (await activeElement()).sendKeys(Key.chord(Key.SHIFT, Key.F10));
            await leaveWebview();
            try {
                await poll(async () => ((await driverOf().findElements(By.css(MENU))).length > 0 ? true : undefined), 'the row menu', 15_000);
                const labels = await script<string[]>(`return [...document.querySelectorAll('${MENU} .action-label')].map(label => label.textContent.trim()).filter(Boolean);`);
                if (labels.filter(label => label === UPDATE_TITLE).length !== 1) {
                    await dismissMenus('the row menu');
                    return `labels ${labels.join(', ')}; ${labels.filter(label => label === UPDATE_TITLE).length} items titled "${UPDATE_TITLE}"`;
                }
                const FOCUSED = `const a = document.activeElement; const item = a && a.closest ? a.closest('${MENU} .action-item') : null; return item ? (item.querySelector('.action-label')?.textContent ?? '').trim() : null;`;
                let focused = await script<string | null>(FOCUSED);
                for (let step = 0; step <= labels.length && focused !== UPDATE_TITLE; step++) {
                    await (await activeElement()).sendKeys(Key.ARROW_DOWN);
                    focused = await script<string | null>(FOCUSED);
                }
                if (focused !== UPDATE_TITLE) {
                    await dismissMenus('the row menu');
                    return `labels ${labels.join(', ')}; the focused item read "${focused ?? 'none'}", never "${UPDATE_TITLE}"`;
                }
                await (await activeElement()).sendKeys(Key.ENTER);
                return undefined;
            } catch (error) {
                await dismissMenus('the row menu').catch(() => undefined);
                return `the row menu: ${firstLine(error)}`;
            } finally {
                await enter();
            }
        };

        interface Surface {
            enter: () => Promise<void>;
            frame: () => Promise<OuterFrame>;
            topLabel: string;
            fallback: boolean;
        }
        const MAIN: Surface = {
            enter: () => enterMainWebview(),
            frame: () => outerFrameOf('nuiget-app', 'the main panel\'s', notReachable),
            topLabel: 'the main panel\'s webview frame',
            fallback: false,
        };
        const SIDE: Surface = {
            enter: async () => {
                await leaveWebview();
                await enterSidebarWebview();
            },
            frame: () => outerFrameOf('nuiget-sidebar', 'the side bar\'s', notReachable),
            topLabel: 'the webview frame',
            fallback: true,
        };

        /**
         * One opener in the capture probe's form. `open` presses (ending in the surface's webview) and returns nothing, or why it could
         * not press; it calls `notePressed` right before the key that presses, so `pressed` names the control the key went to (a
         * keyboard press moves the focus out of the webview a few milliseconds later, so a reading after the press finds `body`). The modal is waited for, checked to be the central confirmation of `id` and declined with Escape on the dialog;
         * then the top document, the outer frame and the webview are read, with the 5 s wait for a focused moment and the frame hop
         * after it. Returns the hard clause's failure, after the opener's cleanup.
         */
        const read = async (opener: string, surface: Surface, id: string, pressedSelector: string, open: (notePressed: () => Promise<void>) => Promise<string | undefined>, expectedOf: () => Promise<FocusExpected | null>): Promise<string | undefined> => {
            const frame = await surface.frame();
            await driverOf().actions().clear();
            await surface.enter();
            await script<boolean>(INSTALL_RECORDER);
            await mark('before press', pressedSelector);
            const expected = await expectedOf();
            let pressedAtKey: string | undefined;
            const unpressed = await open(async () => {
                pressedAtKey = await script<string>(PRESSED);
            });
            await mark('pressed');
            const pressed = pressedAtKey ?? `not pressed, active ${await script<string>(PRESSED)}`;
            await leaveWebview();
            const notRead = async (why: string): Promise<string> => {
                await leaveWebview();
                const toasts = await script<string>('return [...document.querySelectorAll(".notifications-toasts .notification-toast")].map(toast => toast.textContent.replace(/\\s+/g, " ").trim()).join(" | ") || "none";');
                await surface.enter();
                const live = await script<string>('const live = document.querySelector(\'[data-testid="status-live"]\'); return live ? live.textContent.trim() : "none";');
                console.warn(`${PROBE} ${opener}: not read (${why}; pressed ${pressed}; toasts ${toasts}; live "${live}")`);
                await dismissMenus(opener).catch(error => console.warn(`${PROBE} ${opener}: not read (the row menu: ${firstLine(error)})`));
                await dismissModals(opener);
                await surface.enter();
                await printEvents(PROBE, opener);
                return `${PROBE} ${opener}: not read, not ${expected?.kind ?? 'option'} {${expected?.testid ?? 'the row pressed'}}`;
            };
            if (unpressed !== undefined) {
                return notRead(`before the press: ${unpressed}`);
            }
            let modal;
            try {
                modal = await poll(async () => (await driverOf().findElements(By.css(MODAL)))[0], `${opener}: the central modal`, 60_000);
            } catch (error) {
                return notRead(`no central modal (${firstLine(error)})`);
            }
            const message = ((await modal.getAttribute('textContent')) ?? '').replace(/\s+/g, ' ').trim();
            if (!message.includes(`Update the central version of ${id}`)) {
                notReachable(`${opener}: the modal is not the central confirmation of ${id} ("${message.slice(0, 120)}")`);
            }
            await dismissModals(opener);
            const top = await readTopOf(frame);
            const outerAtClose = await readOuter(frame);
            await surface.enter();
            await mark('after Escape');
            const atClose = await script<Inner>(READ_INNER);
            const settled = await poll(async () => {
                const inner = await script<Inner>(READ_INNER);
                return inner.hasFocus ? inner : undefined;
            }, `${opener}: the webview focused`, 5_000).then(inner => ({ inner, within: true }), async () => ({ inner: await script<Inner>(READ_INNER), within: false }));
            halves.push(settled.within);
            const hopped = !settled.within ? await frameHop(opener, frame, surface.enter) : undefined;
            console.warn(`${PROBE} ${opener} (pressed ${pressed}): top ${top.main ? surface.topLabel : top.element}, hasFocus ${top.hasFocus}; webview at close ${describeInner(atClose)}; ${settled.within ? 'once focused' : 'after 5 s'} ${describeInner(settled.inner)}${hopFieldOf(hopped)}; outer at close ${outerAtClose} (hard)`);
            if (surface === MAIN) {
                await until(ASK_ENDED, `${opener}: the central ask ended`, 30_000);
            }
            await mark('ask ended');
            await printEvents(PROBE, opener);
            const moment = settled.within ? settled.inner : hopped?.inner;
            let topThen = settled.within ? top : hopped?.top;
            if (surface === SIDE && settled.within) {
                await leaveWebview();
                topThen = await readTopOf(frame);
                await surface.enter();
            }
            const form = settled.within ? 'once focused' : hopped?.inner !== undefined ? 'after the frame hop' : `after 5 s, the frame hop not read (${hopped?.why ?? 'not made'})`;
            return centralFocusClause({ prefix: PROBE, opener, form, moment, settled: settled.inner, top: topThen, expected, topLabel: surface.topLabel, fallback: surface.fallback });
        };

        const constant = (expected: FocusExpected) => async (): Promise<FocusExpected> => expected;
        const fail = (failure: string | undefined): void => {
            if (failure !== undefined) {
                throw new Error(failure);
            }
        };

        it('focus after the central modal, by keyboard: details button by Tab and Enter (UX-P7.19a)', async function () {
            this.timeout(300_000);
            const opener = 'details button by Tab and Enter';
            await guardedOpener(opener, async () => {
                requireCentral(CENTRAL_ID, true);
                await ledgerUpdates();
                fail(await read(opener, MAIN, CENTRAL_ID, BUTTON_SELECTOR, async notePressed => {
                    try {
                        await focusRow(OPTION_SELECTOR);
                        await poll(async () => (((await (await findByTestId('package-details-panel', 30_000)).getAttribute('textContent')) ?? '').toLowerCase().includes(CENTRAL_ID.toLowerCase()) ? true : undefined), `${CENTRAL_ID} in the details panel`, 30_000);
                        await until(`(() => { const b = document.querySelector('${BUTTON_SELECTOR}'); return b !== null && !b.disabled && b.getAttribute("aria-disabled") !== "true"; })()`, 'the details button enabled', 60_000);
                        // Tab from the row until the details button holds the focus; nothing else is pressed on the way.
                        for (let step = 0; step < 30; step++) {
                            if (await script<boolean>(`return document.activeElement === document.querySelector('${BUTTON_SELECTOR}');`)) {
                                break;
                            }
                            await (await activeElement()).sendKeys(Key.TAB);
                        }
                        if (!(await script<boolean>(`return document.activeElement === document.querySelector('${BUTTON_SELECTOR}');`))) {
                            return `Tab never reached the details button (active ${await script<string>(PRESSED)})`;
                        }
                    } catch (error) {
                        return firstLine(error);
                    }
                    await notePressed();
                    await (await activeElement()).sendKeys(Key.ENTER);
                    return undefined;
                }, constant(EXPECTED.details)));
            });
        });

        it('focus after the central modal, by keyboard: Updates row by Ctrl+Enter (UX-P7.19a)', async function () {
            this.timeout(300_000);
            const opener = 'Updates row by Ctrl+Enter';
            await guardedOpener(opener, async () => {
                requireCentral(CENTRAL_ID, true);
                await ledgerUpdates();
                fail(await read(opener, MAIN, CENTRAL_ID, OPTION_SELECTOR, async notePressed => {
                    try {
                        await focusRow(OPTION_SELECTOR);
                    } catch (error) {
                        return firstLine(error);
                    }
                    await notePressed();
                    await (await activeElement()).sendKeys(Key.chord(Key.CONTROL, Key.ENTER));
                    return undefined;
                }, constant(EXPECTED.row)));
            });
        });

        it('focus after the central modal, by keyboard: Updates row by Shift+F10 and Update to Latest Version (UX-P7.19a)', async function () {
            this.timeout(300_000);
            const opener = 'Updates row by Shift+F10 and Update to Latest Version';
            if (process.platform !== 'linux') {
                console.warn(`${PROBE} ${opener}: not read on ${process.platform}`);
                return;
            }
            await guardedOpener(opener, async () => {
                requireCentral(CENTRAL_ID, true);
                await ledgerUpdates();
                fail(await read(opener, MAIN, CENTRAL_ID, OPTION_SELECTOR, async notePressed => {
                    try {
                        await focusRow(OPTION_SELECTOR);
                    } catch (error) {
                        return firstLine(error);
                    }
                    return menuItemByKeys(MAIN.enter, notePressed);
                }, constant(EXPECTED.row)));
            });
        });

        it('focus after the central modal, by keyboard: side bar Updates row by Shift+F10 and Update to Latest Version (UX-P7.19a)', async function () {
            this.timeout(300_000);
            const opener = 'side bar Updates row by Shift+F10 and Update to Latest Version';
            if (process.platform !== 'linux') {
                console.warn(`${PROBE} ${opener}: not read on ${process.platform}`);
                return;
            }
            await guardedOpener(opener, async () => {
                requireCentral(CENTRAL_ID, true);
                await leaveWebview();
                await openSidebarView();
                sidebarTouched = true;
                await enterSidebarWebview();
                await poll(async () => ((await driverOf().findElements(By.css(SIDE_OPTION_SELECTOR))).length > 0 ? true : undefined), `the ${CENTRAL_ID} update row in the side bar`, 120_000);
                await requireCentralRow('sidebar-updates-list');
                fail(await read(opener, SIDE, CENTRAL_ID, SIDE_OPTION_SELECTOR, async notePressed => {
                    try {
                        await (await driverOf().findElement(By.css(SIDE_OPTION_SELECTOR))).click();
                        await until(`document.activeElement !== null && document.activeElement === document.querySelector('${SIDE_OPTION_SELECTOR}')`, 'the side bar row focused', 10_000);
                    } catch (error) {
                        return firstLine(error);
                    }
                    return menuItemByKeys(SIDE.enter, notePressed);
                }, async () => script<FocusExpected | null>('const o = document.querySelector(arguments[0]); if (!o) return null; const owner = o.closest("[data-testid]"); return { kind: o.getAttribute("role") || o.tagName.toLowerCase(), testid: owner ? owner.getAttribute("data-testid") : null };', SIDE_OPTION_SELECTOR)));
            });
        });

        it('focus after the central modal, by keyboard: Browse row by Ctrl+Enter (UX-P7.19a)', async function () {
            this.timeout(300_000);
            const opener = 'Browse row by Ctrl+Enter';
            await guardedOpener(opener, async () => {
                requireCentral(SECOND_ID, false);
                await freshLedger();
                const search = await findByTestId('search-input', 30_000);
                await typeHeld(search, SECOND_ID, 'central Browse');
                await search.sendKeys(Key.ENTER);
                await poll(async () => ((await script<boolean>(`return document.querySelector('${BROWSE_OPTION_SELECTOR}') !== null;`)) ? true : undefined), `${SECOND_ID} in the Browse list`, 120_000);
                fail(await read(opener, MAIN, SECOND_ID, BROWSE_OPTION_SELECTOR, async notePressed => {
                    try {
                        await focusRow(BROWSE_OPTION_SELECTOR);
                    } catch (error) {
                        return firstLine(error);
                    }
                    await notePressed();
                    await (await activeElement()).sendKeys(Key.chord(Key.CONTROL, Key.ENTER));
                    return undefined;
                }, constant(EXPECTED.browse)));
            });
        });

        it('focus after the central modal, by keyboard: search box suggestion by Ctrl+Enter (UX-P7.19a)', async function () {
            this.timeout(300_000);
            const opener = 'search box suggestion by Ctrl+Enter';
            await guardedOpener(opener, async () => {
                requireCentral(SECOND_ID, false);
                await freshLedger();
                fail(await read(opener, MAIN, SECOND_ID, SEARCH_SELECTOR, async notePressed => {
                    // The suggestion highlighted by ArrowDown, its id read from the active descendant, never by position.
                    const ACTIVE = `const box = document.querySelector('${SEARCH_SELECTOR}'); const id = box ? box.getAttribute('aria-activedescendant') : null; const option = id ? document.getElementById(id) : null; return option ? (option.querySelector('span')?.textContent ?? '').trim() : null;`;
                    try {
                        const search = await findByTestId('search-input', 30_000);
                        await typeHeld(search, SECOND_ID, 'central search box');
                        await poll(async () => ((await script<number>('return document.querySelectorAll(\'[data-testid="search-suggestions"] [role="option"]:not([aria-disabled="true"])\').length;')) > 0 ? true : undefined), `the suggestions for ${SECOND_ID}`, 60_000);
                        let active = await script<string | null>(ACTIVE);
                        for (let step = 0; step < 10 && active !== SECOND_ID; step++) {
                            await search.sendKeys(Key.ARROW_DOWN);
                            active = await script<string | null>(ACTIVE);
                        }
                        if (active !== SECOND_ID) {
                            return `the highlighted suggestion read "${active ?? 'none'}", never "${SECOND_ID}"`;
                        }
                        await notePressed();
                        await search.sendKeys(Key.chord(Key.CONTROL, Key.ENTER));
                    } catch (error) {
                        return firstLine(error);
                    }
                    return undefined;
                }, constant(EXPECTED.search)));
            });
        });
    });
}
