import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';
import { By, Key } from 'vscode-extension-tester';
import { type PickRow, showAllClause } from './focusClause';
import { enterMainWebview, measureLoadedRows, openMainPanel } from './mainWebview';
import { driverOf, findByTestId, leaveWebview, poll, screenshot, tokenPx, waitForTestIdGone } from './sidebarWebview';

/**
 * The Installed tab of the 2.0 main panel in VS Code (plan item P5.4), on the VSIX that `npm run test:ui` packages: the
 * multi-selectable list of the fixture project, a row selected for a bulk action, the bulk uninstall dialog
 * cancelled with Escape and confirmed, with the project file following. Nothing waits on the live region (N66).
 */
describe('2.0 main panel: Installed tab', () => {
    const csprojPath = path.resolve('src/test/e2e/fixtures/e2e-workspace/TestProject.csproj');
    let originalCsproj = '';

    const serilogOption = async () => (await findByTestId('package-row-serilog', 120_000)).findElement(By.css('.nuiget-row-option'));
    const attribute = async (testId: string, name: string): Promise<string | null> => (await findByTestId(testId)).getAttribute(name);

    before(() => {
        originalCsproj = fs.readFileSync(csprojPath, 'utf-8');
    });

    after(() => {
        // The fixture project is shared with the other suites: leave it as it was found.
        fs.writeFileSync(csprojPath, originalCsproj, 'utf-8');
    });

    beforeEach(async function () {
        // This file runs first, right after VS Code starts: the palette and the webview may take a while. Mocha's
        // default of 2 s is the hook's limit otherwise; the helpers' own polls are bounded within this one.
        this.timeout(150_000);
        await openMainPanel();
        await enterMainWebview();
    });

    afterEach(async () => {
        await leaveWebview();
    });

    it('lists the installed packages of the fixture project', async function () {
        this.timeout(180_000);
        // The first list needs the SDK probe and the project's sources: generous, and still bounded.
        const list = await findByTestId('installed-list', 120_000);
        expect(await list.getAttribute('role')).to.equal('tree');
        expect(await list.getAttribute('aria-multiselectable')).to.equal('true');
        await findByTestId('package-row-serilog', 120_000);
        await findByTestId('package-row-newtonsoft.json');
        await screenshot('main-installed-single');
    });

    it('a select and the search box ring in focusBorder at offset -1 on keyboard focus (DS-FOCUS-1, UX-P2.4)', async function () {
        this.timeout(180_000);
        await findByTestId('select-all-button', 120_000);
        const ring = (): Promise<{ width: string; style: string; offset: string; colour: string; focus: string }> => driverOf().executeScript(`
            const style = getComputedStyle(document.activeElement);
            const probe = document.createElement('span');
            probe.style.color = 'var(--vscode-focusBorder)';
            document.body.append(probe);
            const focus = getComputedStyle(probe).color;
            probe.remove();
            return { width: style.outlineWidth, style: style.outlineStyle, offset: style.outlineOffset, colour: style.outlineColor, focus };`);
        await (await findByTestId('search-input', 30_000)).click();
        const search = await ring();
        expect([search.width, search.style, search.offset, search.colour]).to.deep.equal(['1px', 'solid', '-1px', search.focus]);
        // Reached by Shift+Tab, never a click: a click opens the native list.
        await poll(async () => {
            if (await driverOf().executeScript<boolean>('return document.activeElement?.matches?.(".nuiget-select-input") === true;')) {
                return true;
            }
            await (await driverOf().switchTo().activeElement()).sendKeys(Key.chord(Key.SHIFT, Key.TAB));
            return undefined;
        }, 'a select reached with Shift+Tab', 30_000);
        const select = await ring();
        expect([select.width, select.style, select.offset, select.colour]).to.deep.equal(['1px', 'solid', '-1px', select.focus]);
    });

    it('a text button and a check box ring in focusBorder at offset 2 on keyboard focus (DS-FOCUS-1, UX-P2.3)', async function () {
        this.timeout(180_000);
        await findByTestId('select-all-button', 120_000);
        const tabUntil = async (keys: string, predicate: string, what: string): Promise<{ width: string; style: string; offset: string; colour: string; focus: string }> => {
            await (await findByTestId('search-input', 30_000)).click();
            await poll(async () => {
                if (await driverOf().executeScript<boolean>(`return ${predicate};`)) {
                    return true;
                }
                await (await driverOf().switchTo().activeElement()).sendKeys(keys);
                return undefined;
            }, what, 30_000);
            return driverOf().executeScript(`
                const style = getComputedStyle(document.activeElement);
                const probe = document.createElement('span');
                probe.style.color = 'var(--vscode-focusBorder)';
                document.body.append(probe);
                const focus = getComputedStyle(probe).color;
                probe.remove();
                return { width: style.outlineWidth, style: style.outlineStyle, offset: style.outlineOffset, colour: style.outlineColor, focus };`);
        };
        const button = await tabUntil(Key.TAB, 'document.activeElement?.dataset?.testid === "select-all-button"', 'Select all reached with Tab');
        expect([button.width, button.style, button.offset, button.colour]).to.deep.equal(['1px', 'solid', '2px', button.focus]);
        const box = await tabUntil(Key.chord(Key.SHIFT, Key.TAB), 'document.activeElement?.matches?.(".nuiget-checkbox-input") === true', 'a check box reached with Shift+Tab');
        expect([box.width, box.style, box.offset, box.colour]).to.deep.equal(['1px', 'solid', '2px', box.focus]);
    });

    it('lays the rows out as comfortable rows with a loaded icon, as tall as the token, and shows the authors and the Verified mark (TF1, TF3), the authors fit and the check box is centred (P9.fix-3, UX-P2.2)', async function () {
        this.timeout(180_000);
        await findByTestId('package-row-serilog', 120_000);
        await findByTestId('package-row-newtonsoft.json');
        const token = tokenPx('--nuiget-row-height-comfortable');
        const rows = await measureLoadedRows('installed-list');
        console.warn('[P9.12] comfortable rows: ' + JSON.stringify(rows));
        expect(rows.length).to.be.at.least(2);
        for (const row of rows) {
            expect(row.blockSize, row.name).to.equal(`${token}px`);
            expect(row.height, row.name).to.be.within(token, token + 2);
            // The package's own icon, or the package codicon on the neutral tile when it has none (UX-P7.4d): there with or without the feed.
            expect(row.iconSrc !== '' || row.fallback, row.name).to.equal(true);
        }
        // The one live part: the enrichment of nuget.org reaches the row (precedent: main-transitive's 60 s poll).
        const newtonsoft = await findByTestId('package-row-newtonsoft.json');
        await poll(async () => {
            const text = (await newtonsoft.getAttribute('textContent')) ?? '';
            return text.includes('James Newton-King') && text.includes('Verified: the package id prefix is reserved by its owner') ? true : undefined;
        }, 'the authors and the Verified mark on the Newtonsoft.Json row', 120_000);
        // The authors fit on the row's second line at the default split (P9.fix-3).
        const authors = await driverOf().executeScript<{ scrollWidth: number; clientWidth: number }>(`
            const span = document.querySelector('[data-testid="package-row-newtonsoft.json"] .nuiget-row-authors');
            return { scrollWidth: span.scrollWidth, clientWidth: span.clientWidth };`);
        console.warn('[P9.fix-3] Newtonsoft.Json authors: ' + JSON.stringify(authors));
        expect(authors.scrollWidth, 'the authors span of Newtonsoft.Json is not ellipsized').to.be.at.most(authors.clientWidth);
        // The check box sits on the card's vertical centre (P9.fix-3): within 2 px of the row wrapper's centre.
        const centres = await driverOf().executeScript<{ name: string; check: number; card: number }[]>(`
            return Array.from(document.querySelectorAll('[data-testid="installed-list"] .nuiget-row-option')).map(option => {
                const card = (option.closest('.nuiget-row') ?? option).getBoundingClientRect();
                const check = option.querySelector('.nuiget-row-check').getBoundingClientRect();
                return { name: option.querySelector('.nuiget-row-name')?.textContent ?? '', check: check.top + check.height / 2, card: card.top + card.height / 2 };
            });`);
        console.warn('[P9.fix-3] check box centres: ' + JSON.stringify(centres));
        expect(centres.length).to.be.at.least(2);
        for (const row of centres) {
            expect(Math.abs(row.check - row.card), row.name).to.be.at.most(2);
        }
    });

    it('the Uninstall selected button ends on the list\'s inset line (P9.fix-4, MS-1, UX-P2.5)', async function () {
        this.timeout(180_000);
        await findByTestId('package-row-newtonsoft.json', 120_000);
        const edges = await driverOf().executeScript<{ button: number; list: number; inset: number }>(`
            return {
                inset: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nuiget-inset')),
                button: document.querySelector('[data-testid="uninstall-selected-button"]').getBoundingClientRect().right,
                list: document.querySelector('[data-testid="installed-list"]').getBoundingClientRect().right,
            };`);
        console.warn('[P9.fix-4] uninstall-selected-button right edge: ' + JSON.stringify(edges));
        expect(Math.abs(edges.list - edges.inset - edges.button), 'from the primary button to the list\'s inset line (MS-1)').to.be.at.most(1);
    });

    it('the Transitive group row opens with what the project gets through its references, right under the last direct row (P9.0, P9.fix-2, UX-P2.1e)', async function () {
        this.timeout(300_000);
        await findByTestId('package-row-serilog', 120_000);
        await driverOf().executeScript('document.querySelector(\'[data-testid="installed-list"]\').scrollTop = 1e9;');
        const header = await findByTestId('section-header-transitive', 30_000);
        const expanded = (): Promise<string> => driverOf().executeScript<string>('return document.querySelector(\'[data-testid="group-row-transitive"] [role="treeitem"]\').getAttribute("aria-expanded");');
        await header.click();
        await poll(async () => ((await expanded()) === 'true' ? true : undefined), 'the Transitive group open', 10_000);
        // The rows, the empty state or, on a runner that has not restored the fixture, the banner that offers Restore.
        const shown = async (): Promise<'list' | 'empty' | 'banner' | undefined> => {
            if ((await driverOf().findElements(By.css('[data-testid="group-row-transitive"] ~ .nuiget-row'))).length > 0) {
                return 'list';
            }
            if (((await (await findByTestId('nuiget-app')).getAttribute('textContent')) ?? '').includes('No transitive dependencies')) {
                return 'empty';
            }
            return (await driverOf().findElements(By.css('[data-testid="transitive-restore-banner"]'))).length > 0 ? 'banner' : undefined;
        };
        if ((await poll(shown, 'the transitive packages, their empty state or the restore banner', 120_000)) === 'banner') {
            await (await (await findByTestId('transitive-restore-banner')).findElement(By.css('button'))).click();
            await poll(async () => {
                const now = await shown();
                return now === 'banner' ? undefined : now;
            }, 'the transitive packages after the restore', 240_000);
        }
        // One scroller: the transitive header follows the last direct row, with no gap of more than one row (P9.fix-2).
        const edges = await driverOf().executeScript<{ lastRowBottom: number; headerTop: number }>(`
            const group = document.querySelector('[data-testid="group-row-transitive"]');
            const rows = Array.from(document.querySelectorAll('[data-testid="installed-list"] .nuiget-row-option')).filter(row => (row.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
            const header = document.querySelector('[data-testid="section-header-transitive"]').closest('.nuiget-section-header');
            return {
                lastRowBottom: Math.max(...rows.map(option => (option.closest('.nuiget-row') ?? option).getBoundingClientRect().bottom)),
                headerTop: header.getBoundingClientRect().top,
            };`);
        console.warn('[P9.fix-2] transitive header: ' + JSON.stringify(edges));
        const gap = edges.headerTop - edges.lastRowBottom;
        expect(gap, 'from the last direct row to the transitive header (subpixel slack)').to.be.within(-1, tokenPx('--nuiget-row-height-comfortable'));
        // The files after this one measure the Installed tab with the group closed.
        await header.click();
        await poll(async () => ((await expanded()) === 'false' ? true : undefined), 'the Transitive group closed', 10_000);
    });

    it('selects a row and marks it for a bulk action', async function () {
        this.timeout(120_000);
        const option = await serilogOption();
        await option.click();
        await poll(async () => ((await option.getAttribute('aria-current')) === 'true' ? true : undefined), 'Serilog current', 10_000);
        await option.sendKeys(Key.SPACE);
        await poll(async () => ((await option.getAttribute('aria-selected')) === 'true' ? true : undefined), 'Serilog selected for a bulk action', 10_000);
        expect(await (await findByTestId('uninstall-selected-button')).isEnabled()).to.equal(true);
        // Leave nothing selected for the next test.
        await option.sendKeys(Key.SPACE);
        await poll(async () => ((await option.getAttribute('aria-selected')) === 'false' ? true : undefined), 'Serilog deselected', 10_000);
    });

    it('Select all marks every row for a bulk action, and a second press clears it (P5.12b)', async function () {
        this.timeout(120_000);
        const list = await findByTestId('installed-list', 120_000);
        await findByTestId('package-row-serilog', 120_000);
        const selection = async (): Promise<string[]> => Promise.all((await list.findElements(By.css('.nuiget-row-option'))).map(option => option.getAttribute('aria-selected').then(value => value ?? '')));
        const button = await findByTestId('select-all-button');

        await button.click();
        await poll(async () => ((await selection()).every(value => value === 'true') ? true : undefined), 'every row selected', 10_000);
        expect(await button.getAttribute('aria-pressed')).to.equal('true');
        expect(await (await findByTestId('uninstall-selected-button')).getText()).to.contain('(2)');

        await button.click();
        await poll(async () => ((await selection()).every(value => value === 'false') ? true : undefined), 'no row selected', 10_000);
        expect(await button.getAttribute('aria-pressed')).to.equal('false');
    });

    it('the bulk uninstall dialog cancels on Escape and leaves the project file as it was', async function () {
        this.timeout(120_000);
        const option = await serilogOption();
        await option.click();
        await option.sendKeys(Key.SPACE);
        await (await findByTestId('uninstall-selected-button')).click();
        const dialog = await findByTestId('confirm-dialog', 10_000);
        expect(await dialog.getAttribute('textContent')).to.contain('Serilog');
        await (await findByTestId('confirm-dialog-cancel')).sendKeys(Key.ESCAPE);
        await waitForTestIdGone('confirm-dialog', 10_000);
        expect(fs.readFileSync(csprojPath, 'utf-8')).to.equal(originalCsproj);
        expect(await attribute('uninstall-selected-button', 'disabled')).to.equal(null);
    });

    it('confirms the bulk uninstall and the project file follows', async function () {
        this.timeout(300_000);
        // Serilog is still selected from the test before; select it only if it is not.
        const option = await serilogOption();
        if ((await option.getAttribute('aria-selected')) !== 'true') {
            await option.click();
            await option.sendKeys(Key.SPACE);
        }
        await (await findByTestId('uninstall-selected-button')).click();
        await (await findByTestId('confirm-dialog-confirm', 10_000)).click();
        await waitForTestIdGone('confirm-dialog', 10_000);
        // UX-P4.4 (A6; design-advisor ruling of 2026-11-17, DO 8): Confirm disables the opener in the same update, and the
        // focus goes to the list's active row, never to the page; jsdom cannot show what Chromium does with a disabled button.
        const focused = await poll(async () => {
            const reading = await driverOf().executeScript<{ role: string | null; inList: boolean; text: string }>(`
                const active = document.activeElement;
                return { role: active ? active.getAttribute('role') : null, inList: Boolean(active && active.closest('[data-testid="installed-list"]')), text: active ? (active.textContent || '').trim().slice(0, 40) : '' };`);
            return reading.role === 'treeitem' && reading.inList ? reading : undefined;
        }, 'the focus on a treeitem of installed-list after Confirm', 10_000);
        console.warn(`[focus] main-installed bulk confirm: treeitem of installed-list "${focused.text}"`);
        // The row leaves with the host's next list, after `dotnet package remove` and the restore.
        await waitForTestIdGone('package-row-serilog', 240_000);
        await poll(async () => (fs.readFileSync(csprojPath, 'utf-8').includes('Serilog') ? undefined : true), 'Serilog out of TestProject.csproj', 30_000);
        await findByTestId('package-row-newtonsoft.json');
    });

    it('Uninstall from the details pane hands the focus to the list (UX-P5.fix-34, A6)', async function () {
        this.timeout(420_000);
        // The case before removed Serilog: the project as it was found brings it back.
        fs.writeFileSync(csprojPath, originalCsproj, 'utf-8');
        const option = await serilogOption();
        await option.click();
        const uninstall = await findByTestId('uninstall-button', 60_000);
        await poll(async () => ((await uninstall.isEnabled()) && (await uninstall.getAttribute('aria-disabled')) !== 'true' ? true : undefined), 'the details Uninstall enabled', 60_000);
        await uninstall.click();
        const focusOf = (): Promise<string> => driverOf().executeScript<string>("const el = document.activeElement; if (!el || el === document.body || el === document.documentElement) return 'body'; const id = el.getAttribute('data-testid'); return id ? (el.getAttribute('role') || el.tagName.toLowerCase()) + ' {' + id + '}' : 'role ' + (el.getAttribute('role') || el.tagName.toLowerCase());");
        let pressed = '';
        try {
            await poll(async () => {
                pressed = await focusOf();
                return pressed.endsWith('{uninstall-button}') ? true : undefined;
            }, 'the focus on the pressed Uninstall (UX-P5.fix-20)', 10_000);
        } finally {
            console.warn(`[probe] focus after Uninstall main-installed: ${pressed}`);
        }
        // The row leaves with the host's next list, after `dotnet package remove` and the restore; the focus goes to the list.
        await waitForTestIdGone('package-row-serilog', 240_000);
        let reading = { role: null as string | null, inList: false, text: '', hasFocus: false, body: true };
        try {
            await poll(async () => {
                reading = await driverOf().executeScript<typeof reading>(`
                    const active = document.activeElement;
                    return { role: active ? active.getAttribute('role') : null, inList: Boolean(active && active.closest('[data-testid="installed-list"]')), text: active ? (active.textContent || '').trim().slice(0, 40) : '', hasFocus: document.hasFocus(), body: !active || active === document.body || active === document.documentElement };`);
                return reading.role === 'treeitem' && reading.inList ? true : undefined;
            }, 'the focus on a treeitem of installed-list after the Uninstall', 10_000);
        } finally {
            const where = reading.body ? 'body' : reading.role === 'treeitem' && reading.inList ? `treeitem of installed-list "${reading.text}"` : `${reading.role ?? 'element'} outside installed-list "${reading.text}"`;
            console.warn(`[probe] focus after Uninstall main-installed, row gone: ${where}, hasFocus ${reading.hasFocus}`);
        }
        expect(await driverOf().findElements(By.css('[data-testid="uninstall-button"]'))).to.have.length(0);
        await poll(async () => (fs.readFileSync(csprojPath, 'utf-8').includes('Serilog') ? undefined : true), 'Serilog out of TestProject.csproj', 30_000);
    });

    // UX-P7.19a (rulings docs/plans/handoff/P7.19-rulings.md §3 DO 1-5 and 15, §5 DO 5): the version pick's Show All, which widens the
    // same pick to every version and keeps the typed filter (DECISIONS 2026-12-04, "Version pick escape"). Linux only (the menu is
    // HTML there). The Installed row's Change Version... opens the pick; the filter matches none of the newest 50 versions and the
    // first one beyond them; Enter is pressed only on the row read as exactly Show All and last; Escape closes the pick. No version
    // is ever accepted: the project file is compared byte for byte, and a difference outranks every other failure.
    describe('the version pick\'s Show All (UX-P7.19a)', () => {
        const PICK = '.quick-input-widget';
        const MENU = '.context-view .monaco-menu';
        /**
         * A version fragment from the live list of Newtonsoft.Json on nuget.org (prerelease off): it matches none of the newest 50
         * listed versions and the first version beyond them, the one Show All makes active (never `13.`).
         */
        const SHOW_ALL_FILTER = '4.0.2';
        const manifest = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')) as { contributes: { commands: Array<{ command: string; title: string }> } };
        const CHANGE_TITLE = manifest.contributes.commands.find(entry => entry.command === 'nuiget.row.changeVersion')?.title ?? 'nuiget.row.changeVersion';
        /** The pick's rendered rows in the top document: label, active, the last row's position, and whether it lies in the list's viewport. */
        const READ_PICK = `const widget = document.querySelector('${PICK}');
const open = widget !== null && widget.offsetParent !== null && getComputedStyle(widget).display !== 'none';
const input = widget ? widget.querySelector('.quick-input-box input') : null;
const title = widget ? (widget.querySelector('.quick-input-title')?.textContent ?? '').trim() : '';
const viewport = widget ? widget.querySelector('.quick-input-list .monaco-list') : null;
const box = viewport ? viewport.getBoundingClientRect() : null;
const rows = widget ? [...widget.querySelectorAll('.quick-input-list .monaco-list-row')].map(row => {
    const r = row.getBoundingClientRect();
    return {
        label: (row.querySelector('.label-name')?.textContent ?? row.getAttribute('aria-label') ?? '').trim(),
        active: row.classList.contains('focused'),
        posinset: Number(row.getAttribute('aria-posinset') ?? '0'),
        setsize: Number(row.getAttribute('aria-setsize') ?? '0'),
        inView: box !== null && r.height > 0 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5,
    };
}) : [];
return { open, title, value: input ? input.value : '', rows };`;
        interface PickReading { open: boolean; title: string; value: string; rows: Array<PickRow & { posinset: number; setsize: number }> }
        const readPick = async (): Promise<PickReading> => driverOf().executeScript<PickReading>(READ_PICK);
        /** The rows of a reading as the clause takes them: separators (no label) left out. */
        const rowsOf = (reading: PickReading): PickRow[] => reading.rows.filter(row => row.label !== '').map(({ label, active, inView }) => ({ label, active, inView }));

        afterEach(async function () {
            this.timeout(60_000);
            await driverOf().actions().clear();
            await leaveWebview();
            // The pick and the menu closed by Escape, never by a row.
            await poll(async () => {
                const [menu] = await driverOf().findElements(By.css(MENU));
                if (menu !== undefined) {
                    await menu.sendKeys(Key.ESCAPE);
                    return undefined;
                }
                if ((await readPick()).open) {
                    await (await driverOf().findElement(By.css(`${PICK} .quick-input-box input`))).sendKeys(Key.ESCAPE);
                    return undefined;
                }
                return true;
            }, 'the version pick and the row menu closed', 30_000).catch(error => console.warn(`[pick] show-all: restore ${error instanceof Error ? error.message : String(error)}`));
        });

        it('Show All in the version pick keeps the typed filter and makes the first version not listed before active (UX-P7.19a)', async function () {
            this.timeout(300_000);
            if (process.platform !== 'linux') {
                console.warn(`[pick] show-all: not read on ${process.platform}`);
                return;
            }
            const before = fs.readFileSync(csprojPath, 'utf-8');
            const failures: string[] = [];
            try {
                await driverOf().actions().clear();
                const option = await (await findByTestId('package-row-newtonsoft.json', 120_000)).findElement(By.css('.nuiget-row-option'));
                await driverOf().actions().contextClick(option).perform();
                await leaveWebview();
                await poll(async () => ((await driverOf().findElements(By.css(MENU))).length > 0 ? true : undefined), 'the row menu', 15_000);
                const labels = await driverOf().executeScript<string[]>(`return [...document.querySelectorAll('${MENU} .action-label')].map(label => (label.textContent ?? '').trim()).filter(Boolean);`);
                const matching = labels.filter(label => label === CHANGE_TITLE).length;
                if (matching !== 1) {
                    await (await driverOf().findElement(By.css(MENU))).sendKeys(Key.ESCAPE);
                    throw new Error(`[pick] show-all: not read (${matching} menu items titled "${CHANGE_TITLE}")`);
                }
                // The item is activated by keyboard, as the central suite's menus are: a pointer click on it after the file's earlier
                // cases focused the item without running it (shard C of run 50657488802, reproduced in the cloud).
                const FOCUSED = `const a = document.activeElement; const item = a && a.closest ? a.closest('${MENU} .action-item') : null; return item ? (item.querySelector('.action-label')?.textContent ?? '').trim() : null;`;
                let focused = await driverOf().executeScript<string | null>(FOCUSED);
                for (let step = 0; step <= labels.length && focused !== CHANGE_TITLE; step++) {
                    await driverOf().switchTo().activeElement().sendKeys(Key.ARROW_DOWN);
                    focused = await driverOf().executeScript<string | null>(FOCUSED);
                }
                if (focused !== CHANGE_TITLE) {
                    await (await driverOf().findElement(By.css(MENU))).sendKeys(Key.ESCAPE);
                    throw new Error(`[pick] show-all: not read (the focused menu item read "${focused ?? 'none'}", never "${CHANGE_TITLE}")`);
                }
                await driverOf().switchTo().activeElement().sendKeys(Key.ENTER);
                const title = 'nUIget — Newtonsoft.Json Versions';
                await poll(async () => {
                    const reading = await readPick();
                    return reading.open && reading.title === title && reading.rows.length > 0 ? true : undefined;
                }, `the version pick titled "${title}"`, 60_000);
                const input = await driverOf().findElement(By.css(`${PICK} .quick-input-box input`));
                await input.sendKeys(SHOW_ALL_FILTER);
                const beforeAccept = await poll(async () => {
                    const reading = await readPick();
                    return reading.value === SHOW_ALL_FILTER ? reading : undefined;
                }, `the pick filtered on "${SHOW_ALL_FILTER}"`, 10_000);
                console.warn(`[pick] show-all: before the accept ${JSON.stringify(beforeAccept.rows)}`);
                // Show All by keyboard: ArrowUp from the first row wraps to the last; Enter only on the row read as exactly Show All and last.
                const isShowAll = (reading: PickReading): boolean => reading.rows.some(row => row.active && row.label === 'Show All' && row.posinset > 0 && row.posinset === row.setsize);
                let reading = beforeAccept;
                for (let step = 0; step < 3 && !isShowAll(reading); step++) {
                    await input.sendKeys(Key.ARROW_UP);
                    reading = await readPick();
                }
                if (!isShowAll(reading)) {
                    const active = reading.rows.find(row => row.active)?.label ?? 'none';
                    await input.sendKeys(Key.ESCAPE);
                    throw new Error(`[pick] show-all: not read (active "${active}")`);
                }
                await input.sendKeys(Key.ENTER);
                const afterAccept = await poll(async () => {
                    const next = await readPick();
                    return !next.open || !next.rows.some(row => row.label === 'Show All') ? next : undefined;
                }, 'the pick widened', 10_000).catch(() => readPick());
                console.warn(`[pick] show-all: after the accept ${JSON.stringify(afterAccept.rows)}`);
                const clause = showAllClause({ typed: SHOW_ALL_FILTER, value: afterAccept.value, open: afterAccept.open, before: rowsOf(beforeAccept), after: rowsOf(afterAccept) });
                console.warn(clause.line);
                failures.push(...clause.failures.map(failure => `[pick] show-all: ${failure}`));
                await input.sendKeys(Key.ESCAPE);
                await poll(async () => ((await readPick()).open ? undefined : true), 'the version pick closed by Escape', 10_000).catch(() => failures.push('[pick] show-all: the pick is still open after Escape'));
                await enterMainWebview();
                const busy = await driverOf().executeScript<number>('return document.querySelectorAll(\'[data-testid="installed-list"] [aria-busy="true"]\').length;');
                if (busy > 0) {
                    failures.push(`[pick] show-all: ${busy} busy rows after Escape`);
                }
            } catch (error) {
                failures.push(error instanceof Error ? error.message.split('\n')[0] : String(error));
            }
            const after = fs.readFileSync(csprojPath, 'utf-8');
            if (after !== before) {
                const changed = after.split(/\r?\n/).filter(line => !before.split(/\r?\n/).includes(line));
                throw new Error(`[pick] show-all: a version was accepted (${changed.length} lines changed in TestProject.csproj: ${changed.map(line => line.trim()).join(' | ')})`);
            }
            if (failures.length > 0) {
                throw new Error(failures.join('\n'));
            }
        });
    });
});
