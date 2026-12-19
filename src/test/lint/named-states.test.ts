import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundleProblems, mergePlan, SHARDS } from '../../../scripts/merge-ui-shards.mjs';
import { DIALOG_FRINGE_STATES, ZOOM_STATUS } from '../ui/v2/measure';
import { captureFile, DIFF_TOLERANCE_START, expectedFiles, floorCaptures, HERO_PACKAGE, HERO_SEQUENCE, HERO_THEME, heroCaptureFile, type HeroStep, isReady, laneFiles, laneProblems, LISTING_THEMES, listingCaptureFile, listingStateName, MARKETING_PANEL_WIDTH, MARKETING_STATES, marketingCaptureFile, marketingFile, LEGACY_STATES, MATRIX_PARTS, MATRIX_THEMES, matrixCaptures, matrixPart, PANEL_WIDTH, parseUiShard, pending as pendingState, screenshotProblems, shardHostProblems, SIDEBAR_WIDTH, STATES, THEMES, UI_SHARDS, uiShard } from '../ui/v2/states';

/**
 * UX-P0.8: the one list of named states (`src/test/ui/v2/states.ts`). A pending state names an item that is still
 * open, a ready state has a setup in the capture suite, and every PNG name is unique. The suite itself runs only in
 * the UI job (ExTester); this test holds the list's shape on every push.
 */
const read = (relative: string): string => readFileSync(path.join(process.cwd(), relative), 'utf8').replace(/\r\n/g, '\n');

/** The status of each row of the UX tracker, by item id. */
function trackerStatuses(): Map<string, string> {
    const rows = read('docs/plans/STATUS-ux.md').split('\n').filter(line => /^\| P\d/.test(line));
    return new Map(rows.map(line => {
        const cells = line.split('|').map(cell => cell.trim());
        return [cells[1], cells[4]];
    }));
}

describe('the named states (UX-P0.8)', () => {
    it('names every state once and every capture file once', () => {
        const names = STATES.map(state => state.name);
        expect(new Set(names).size).toBe(names.length);
        const files = expectedFiles();
        expect(new Set(files).size).toBe(files.length);
        for (const state of STATES) {
            expect(state.name, 'a state name is kebab-case').toMatch(/^(main|sidebar)-[a-z0-9-]+$/);
            expect(state.name.startsWith(`${state.surface}-`), `${state.name} is named after its surface`).toBe(true);
            // A Tier B state is captured by its lane alone and lists no Tier A capture (UX-P4.10).
            if (state.tier === 'A') {
                expect(state.captures.length, `${state.name} has a capture`).toBeGreaterThan(0);
            } else {
                expect(state.captures, `${state.name} is Tier B`).toEqual([]);
            }
            expect(state.setup.length, `${state.name} says how it is reached`).toBeGreaterThan(0);
        }
    });

    it('names in ZOOM_STATUS, while pending, a tracker row that is not done (UX-P4.10)', () => {
        if (ZOOM_STATUS !== 'hard') {
            const statuses = trackerStatuses();
            expect(statuses.has(ZOOM_STATUS.pending) && statuses.get(ZOOM_STATUS.pending) !== 'done', ZOOM_STATUS.pending).toBe(true);
        }
    });

    it('gives each pending state an item that is a tracker row and not done', () => {
        const statuses = trackerStatuses();
        const pending = STATES.filter(state => !isReady(state)).map(state => [state.name, (state.status as { pending: string }).pending] as const);
        // Empty since UX-P3.10 push D; the loop holds for a later item's pending state.
        for (const [name, item] of pending) {
            expect(statuses.has(item), `${name}: ${item} is a row of STATUS-ux.md`).toBe(true);
            expect(statuses.get(item), `${name}: ${item} is still open`).not.toBe('done');
        }
    });

    it('keeps the pending states of the P0.8 ruling on their items', () => {
        const byItem = (item: string): string[] => STATES.filter(state => !isReady(state) && (state.status as { pending: string }).pending === item).map(state => state.name);
        expect(byItem('P2.8b')).toEqual([]);
        expect(byItem('P3.1b')).toEqual([]);
        // UX-P3.10 push A: the cells that wait for their markers (design-advisor opening ruling of 2026-11-14, DO 3); push D made the last one ready.
        expect(byItem('P3.10')).toEqual([]);
    });

    it('has a setup in the capture suite for every ready state', () => {
        const suite = read('src/test/ui/v2/capture/capture.ui.test.ts');
        for (const state of STATES.filter(isReady)) {
            expect(suite.includes(`'${state.name}': {`), `the capture suite reaches ${state.name}`).toBe(true);
        }
    });

    it('sends nothing to the host from the capture suite: its one host message is the busy cell\'s progress event, posted in the frame (UX-P4.fix-13)', () => {
        const suite = read('src/test/ui/v2/capture/capture.ui.test.ts');
        // Every operation message names `ops/progress`, and only inside the two page scripts of the busy cell.
        const opsMessages = suite.match(/ops\/[a-zA-Z]+/g) ?? [];
        expect(opsMessages).toEqual(['ops/progress', 'ops/progress']);
        const start = suite.indexOf('const BUSY_SOURCE = `');
        const end = suite.indexOf('async function markBusy(');
        expect(start).toBeGreaterThan(0);
        expect(end).toBeGreaterThan(start);
        for (const index of [...suite.matchAll(/ops\/progress/g)].map(match => match.index ?? -1)) {
            expect(index > start && index < end, 'ops/progress outside the busy page scripts').toBe(true);
        }
        // No request envelope and no VS Code API from the suite: it never writes.
        expect(suite.includes("kind: 'request'")).toBe(false);
        expect(suite.includes('acquireVsCodeApi')).toBe(false);
    });

    it('lets a stream through only in the four Provisional cells: the answer-only hold of installed/get is called twice, that of search/query twice, and nowhere else (UX-P4.fix-23, UX-P5.9a)', () => {
        const suite = read('src/test/ui/v2/capture/capture.ui.test.ts');
        expect(suite.split("holdRequest('installed/get', 'answer')").length - 1).toBe(2);
        expect(suite.split("holdRequest('search/query', 'answer')").length - 1).toBe(2);
        expect(suite.split(", 'answer')").length - 1).toBe(4);
    });

    it('the two held details cells wait for the version list (UX-P5.fix-38)', () => {
        const suite = read('src/test/ui/v2/capture/capture.ui.test.ts');
        // The ask names the live answer the wait depends on (UX-P7.13c), so a lost version list may be recovered once.
        expect(suite.split("await until(VERSIONS_LISTED, 'the version list in the details header', 60_000, 'versions')").length - 1).toBe(2);
    });

    it('captures the Tier A defaults, the theme subset, the classic pass and the widths of the plan', () => {
        const files = new Set(expectedFiles());
        for (const file of [
            'main-installed-single.dark-modern.1200.png',
            'main-installed-single.light-modern.1200.png',
            'main-installed-single.dark-high-contrast.1200.png',
            'main-installed-single.dark-modern-classic.1200.png',
            'main-installed-single.dark-modern.932.png',
            'main-installed-single.dark-modern-classic.932.png',
            'main-installed-single.dark-modern.800.png',
            'main-installed-single.dark-modern.600.png',
            'main-installed-single.dark-modern.400.png',
            'main-installed-single.dark-modern.220.png',
            'main-installed-details.dark-modern.400.png',
            'sidebar-sections.dark-modern.300.png',
            'sidebar-sections.dark-modern.250.png',
            'sidebar-sections.dark-modern.170.png',
            'sidebar-narrow-200px.dark-modern.200.png',
        ]) {
            expect(files.has(file), file).toBe(true);
        }
        expect(captureFile('main-updates', { theme: 'dark-modern', look: 'classic', width: 1200 })).toBe('main-updates.dark-modern-classic.1200.png');
        expect(expectedFiles('classic').every(file => file.includes('-classic.'))).toBe(true);
    });

    it('fails CI for a missing crop, a crop of a pending state and a missing window PNG of the 2.0 set', () => {
        const crops = expectedFiles();
        const windows = LEGACY_STATES.map(state => `${state}.png`);
        expect(screenshotProblems(crops, windows)).toEqual([]);
        expect(screenshotProblems(crops.slice(1), windows)).toEqual([`no capture ${crops[0]}`]);
        // No state is pending since UX-P3.10 push D: a probe state proves the check (architecture ruling of 2026-11-14).
        const probe = pendingState('main-pending-probe', 'main', 'P3.10', 'A state no item renders: the proof of the pending-crop branch.');
        expect(screenshotProblems([...crops, 'main-pending-probe.dark-modern.1200.png'], windows, [...STATES, probe]))
            .toEqual(['a capture of the pending state main-pending-probe: main-pending-probe.dark-modern.1200.png']);
        expect(screenshotProblems(crops, windows.filter(file => file !== 'main-updates.png'))).toEqual(['no window PNG of the 2.0 state main-updates']);
        // An empty folder fails for every expected file.
        expect(screenshotProblems([], [])).toHaveLength(crops.length + LEGACY_STATES.length);
    });

    it('runs the capture scripts on the VS Code, storage and extensions directory of test:ui', () => {
        const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;
        const flag = (script: string, name: string): string | undefined => new RegExp(`--${name} (\\S+)`).exec(scripts[script])?.[1];
        for (const name of ['code_version', 'storage', 'extensions_dir']) {
            expect(flag('test:ui', name), `test:ui --${name}`).toBeDefined();
            expect(flag('test:ui:capture', name), `test:ui:capture --${name}`).toBe(flag('test:ui', name));
            expect(flag('test:ui:classic', name), `test:ui:classic --${name}`).toBe(flag('test:ui', name));
        }
        expect(scripts['test:ui']).toMatch(/&& npm run test:ui:capture$/);
        expect(scripts['test:ui:classic']).toContain('NUIGET_UI_LOOK=classic');
        expect(scripts['test:ui:classic']).toContain('--code_settings src/test/ui/settings.classic.json');
    });

    it('gives each Tier B shard every ready state at its surface\'s three widths, Modern UI (UX-P0.9)', () => {
        expect(MATRIX_THEMES).toEqual(Object.keys(THEMES));
        for (const theme of MATRIX_THEMES) {
            const files = laneFiles('matrix', theme);
            // The two hover states are not in a high-contrast shard: neither has a fill to read there (UX-P2.3, UX-P2.5b); nor is the hovered current row (UX-P2.8a).
            // UX-P3.1b: eight Updates states, three widths each; UX-P3.2: six Browse and three quick-search states; UX-P3.5: the Multi Install dialog; UX-P3.6: seven sources states; UX-P3.7a: sidebar-hover; UX-P3.7b: sidebar-filter; UX-P3.7c: sidebar-all-projects; UX-P3.7d: sidebar-all-projects-updates; UX-P3.8: seven sidebar Browse and Installed cells; UX-P3.10: ten sidebar state cells, seven details cells and main-updates-unsupported; UX-P4.2a: main-installed-uninstall-dialog; UX-P4.2b: sidebar-uninstall-dialog; UX-P4.fix-13: main-installed-busy; UX-P4.fix-19: main-updates-update-all-dialog; UX-P4.fix-23: main-installed-provisional and sidebar-installed-provisional; UX-P4.10: main-installed-zoom2-800px, in the dark-high-contrast shard only, at 800 only.
            // UX-P5.1a: main-installed-vulnerable and main-installed-vulnerable-unavailable, three widths each.
            // UX-P5.1a push 3b: main-installed-all-vulnerable-unavailable, three widths.
            // UX-P5.fix-7: main-details-offline, three widths. UX-P5.2b: main-details-deprecated, main-installed-deprecated.
            // UX-P5.3b: main-consolidate, three widths. UX-P5.3c: main-consolidate-details and main-consolidate-dialog, three widths each.
            // UX-P5.fix-5: main-updates-vulnerable and sidebar-installed-busy, three widths each. UX-P5.4: sidebar-installed-deprecated, three widths.
            // UX-P5.9a: main-browse-provisional and sidebar-browse-provisional, three widths each.
            // UX-P5.9b: main-browse-loading-kept and sidebar-browse-loading-kept, three widths each. UX-P5.10b: main-details-mapped, three widths.
            // UX-P5.fix-43: main-browse-hover-install, three widths.
            const expected = theme === 'dark-high-contrast' ? 314 : theme.includes('high-contrast') ? 313 : 322;
            expect(files, theme).toHaveLength(expected);
            const zoomed = files.filter(file => file.startsWith('main-installed-zoom2-'));
            expect(zoomed, theme).toEqual(theme === 'dark-high-contrast' ? ['main-installed-zoom2-800px.dark-high-contrast.800.png'] : []);
            expect(new Set(files).size).toBe(expected);
            expect(files.every(file => file.includes(`.${theme}.`) && !file.includes('-classic'))).toBe(true);
        }
        const widths = new Set(matrixCaptures('dark-modern').map(({ state, capture }) => `${state.surface}:${capture.width}`));
        expect([...widths].sort()).toEqual(['main:1200', 'main:1600', 'main:800', 'sidebar:200', 'sidebar:300', 'sidebar:400']);
        expect(laneFiles('matrix', 'light-2026').filter(file => file.startsWith('sidebar-narrow-200px.'))).toEqual(['sidebar-narrow-200px.light-2026.200.png']);
    });

    it('gives every state the start tolerance of the pixel diff or 0 once masked (UX-P0.15)', () => {
        expect(DIFF_TOLERANCE_START).toBe(0.5);
        for (const state of STATES) {
            expect([0, DIFF_TOLERANCE_START], state.name).toContain(state.diffTolerance);
        }
    });

    it('captures every Tier A theme and width once on the floor, in the classic look', () => {
        const files = laneFiles('floor');
        // 36 at UX-P0.9, and UX-P0.14's four narrow widths (main-installed-single at 600/400/220, main-installed-details at 400), and UX-P2.3's main-installed-toolbar-hover, and UX-P2.5b's main-installed-refresh-hover, and UX-P2.8a's main-installed-hover-current, and UX-P3.1b's eight Updates states, and UX-P3.2's six Browse and three quick-search states, and UX-P3.3b's main-details-readme at 932, and UX-P3.5's main-browse-multi-install-dialog, and UX-P3.6's seven sources states, and UX-P3.7a's sidebar-hover, and UX-P3.7b's sidebar-filter, and UX-P3.7c's sidebar-all-projects, and UX-P3.7d's sidebar-all-projects-updates, and UX-P3.8's seven sidebar Browse and Installed cells, and UX-P3.10's ten sidebar state cells, seven details cells and main-updates-unsupported, and UX-P4.2a's main-installed-uninstall-dialog, and UX-P4.2b's sidebar-uninstall-dialog, and UX-P4.fix-13's main-installed-busy, and UX-P4.fix-19's main-updates-update-all-dialog, and UX-P4.fix-23's main-installed-provisional and sidebar-installed-provisional.
        // UX-P5.1a: the two @vulnerable states. UX-P5.fix-7: main-details-offline. UX-P5.2b: main-details-deprecated, main-installed-deprecated.
        // UX-P5.3b: main-consolidate at its primary width and at 400. UX-P5.3c: main-consolidate-details and main-consolidate-dialog.
        // UX-P5.fix-5: main-updates-vulnerable and sidebar-installed-busy, one classic file each. UX-P5.4: sidebar-installed-deprecated at 300 and 250.
        // UX-P5.8: main-installed-all and main-updates-all at 800. UX-P5.fix-30: main-installed-all at 400.
        // UX-P5.9a: main-browse-provisional and sidebar-browse-provisional, one classic file each.
        // UX-P5.9b: main-browse-loading-kept and sidebar-browse-loading-kept, one classic file each. UX-P5.10b: main-details-mapped, one classic file. UX-P5.fix-43: main-browse-hover-install, one classic file.
        expect(files).toHaveLength(132);
        // The zoomed cell is in no lane but its matrix shard (UX-P4.10).
        expect([...expectedFiles(), ...files, ...laneFiles('macos')].filter(file => file.startsWith('main-installed-zoom2-'))).toEqual([]);
        expect(new Set(files).size).toBe(132);
        expect(files.every(file => file.includes('-classic.'))).toBe(true);
        expect(floorCaptures().every(({ capture }) => capture.look === 'classic')).toBe(true);
        expect(laneFiles('macos')).toEqual(expectedFiles());
    });

    it('splits each Tier B theme into two jobs by (surface, width), disjoint and together the whole shard (UX-P4.fix-25)', () => {
        expect([...MATRIX_PARTS]).toEqual(['1', '2']);
        // Architecture-advisor ruling of 2026-11-21: part 1 the main panel below its widest width, part 2 the main panel at its widest width and the side bar.
        // UX-P5.1a: the two @vulnerable states add 800 and 1200 to part 1 and 1600 to part 2. UX-P5.3b: main-consolidate the same; UX-P5.3c: its two pane states the same.
        // UX-P5.fix-5: main-updates-vulnerable adds 800 and 1200 to part 1 and 1600 to part 2; sidebar-installed-busy adds its three widths to part 2.
        // UX-P5.9a: main-browse-provisional adds 800 and 1200 to part 1 and 1600 to part 2; sidebar-browse-provisional its three widths to part 2.
        // UX-P5.9b: main-browse-loading-kept adds 800 and 1200 to part 1 and 1600 to part 2; sidebar-browse-loading-kept its three widths to part 2.
        // UX-P5.10b: main-details-mapped adds 800 and 1200 to part 1 and 1600 to part 2. UX-P5.fix-43: main-browse-hover-install the same.
        const counts: Record<string, [number, number]> = { 'dark-high-contrast': [151, 163], 'light-high-contrast': [150, 163] };
        for (const theme of MATRIX_THEMES) {
            const [one, two] = MATRIX_PARTS.map(part => laneFiles('matrix', theme, part));
            expect([one.length, two.length], theme).toEqual(counts[theme] ?? [156, 166]);
            expect(one.filter(file => two.includes(file)), theme).toEqual([]);
            expect(new Set([...one, ...two]), theme).toEqual(new Set(laneFiles('matrix', theme)));
            const keys = (part: '1' | '2') => new Set(matrixCaptures(theme, part).map(({ state, capture }) => `${state.surface}:${capture.width}`));
            const [first, second] = [keys('1'), keys('2')];
            expect([...first].filter(key => second.has(key)), theme).toEqual([]);
            expect(one.filter(file => file.startsWith('main-installed-zoom2-')), theme).toEqual(theme === 'dark-high-contrast' ? ['main-installed-zoom2-800px.dark-high-contrast.800.png'] : []);
            expect(two.filter(file => file.startsWith('main-installed-zoom2-')), theme).toEqual([]);
        }
        expect(matrixCaptures('dark-modern').every(({ state, capture }) => matrixPart(state, capture) === (state.surface === 'main' && capture.width < 1600 ? '1' : '2'))).toBe(true);
    });

    it('runs ci.yml\'s ui-matrix as the two parts of states.ts, each with its own artifacts (UX-P4.fix-25)', () => {
        const workflow = read('.github/workflows/ci.yml');
        const start = workflow.indexOf('\n  ui-matrix:\n');
        const job = workflow.slice(start, workflow.indexOf('\n  ui-floor:\n', start));
        const parts = /\n {8}part: \[ ([^\]]+) \]/.exec(job)?.[1].split(',').map(part => part.trim());
        expect(parts).toEqual([...MATRIX_PARTS]);
        expect(job).toContain('NUIGET_UI_PART: ${{ matrix.part }}');
        expect(job).toContain('name: ui-log-${{ matrix.theme }}-${{ matrix.part }}');
        expect(job).toContain('name: ui-screenshots-${{ matrix.theme }}-${{ matrix.part }}');
    });

    it('keeps the marketing pool apart from the named states, each subject on a ready Tier A state (UX-P6.2)', () => {
        const names = MARKETING_STATES.map(state => state.name);
        expect(new Set(names).size).toBe(names.length);
        for (const marketing of MARKETING_STATES) {
            expect(marketing.name, marketing.name).toMatch(/^(main|sidebar)-marketing-/);
            expect(STATES.some(state => state.name === marketing.name), marketing.name).toBe(false);
            const from = STATES.find(state => state.name === marketing.from);
            expect(from && isReady(from), `${marketing.name} from ${marketing.from}`).toBe(true);
            expect(from?.tier, marketing.from).toBe('A');
            expect(from?.surface, marketing.from).toBe(marketing.surface);
            expect(marketing.tier).toBe('marketing');
            expect([...marketing.themes]).toEqual(['dark-modern', 'light-modern']);
            expect(marketing.width, marketing.name).toBe(marketing.surface === 'main' ? MARKETING_PANEL_WIDTH : SIDEBAR_WIDTH);
            expect(marketing.setup.trim(), marketing.name).not.toBe('');
            expect(marketingCaptureFile(marketing, 'dark-modern')).toBe(`${marketing.name}.dark-modern.${marketing.width}.png`);
            expect(marketingFile(marketing.name, 'light-modern')).toBe(`${marketing.name}.light-modern.png`);
        }
        expect(MARKETING_PANEL_WIDTH).toBe(842);
        expect(STATES.filter(state => (state.tier as string) === 'marketing')).toEqual([]);
        // No lane set holds a marketing crop.
        expect(expectedFiles().some(file => file.includes('-marketing-'))).toBe(false);
        expect(laneFiles('macos').some(file => file.includes('-marketing-'))).toBe(false);
    });

    it('keeps the README preview\'s screens apart from every lane set, numbered from 01 (UX-P6.5)', () => {
        expect(LISTING_THEMES).toEqual(['dark-modern', 'light-modern']);
        expect(listingCaptureFile('dark-modern', 1)).toBe('readme.dark-modern.01.png');
        expect(listingCaptureFile('light-modern', 12)).toBe('readme.light-modern.12.png');
        expect(listingStateName('dark-modern', 7, 16)).toBe('listing-readme-dark-modern-07-of-16');
        const lanes = [
            ...expectedFiles(), ...expectedFiles('classic'), ...laneFiles('macos'), ...laneFiles('macos', undefined, undefined, 'classic'), ...laneFiles('floor'),
            ...MATRIX_THEMES.flatMap(theme => laneFiles('matrix', theme)),
        ];
        expect(lanes.filter(file => file.startsWith('readme.') || file.includes('listing'))).toEqual([]);
        expect(STATES.some(state => state.name.startsWith('listing-'))).toBe(false);
    });

    it('keeps the hero\'s frames apart from the named states and the pool, in the row\'s order, within the GIF\'s timing (UX-P6.3)', () => {
        const names = HERO_SEQUENCE.map(frame => frame.name);
        expect(new Set(names).size).toBe(names.length);
        for (const frame of HERO_SEQUENCE) {
            expect(frame.name, frame.name).toMatch(/^hero-\d\d-/);
            expect(STATES.some(state => state.name === frame.name), frame.name).toBe(false);
            expect(MARKETING_STATES.some(state => state.name === frame.name), frame.name).toBe(false);
            expect(frame.tier).toBe('hero');
            expect(frame.delayMs % 10, frame.name).toBe(0);
            expect(frame.delayMs, frame.name).toBeGreaterThanOrEqual(1500);
            expect(frame.delayMs, frame.name).toBeLessThanOrEqual(3000);
            expect(frame.setup.trim(), frame.name).not.toBe('');
            expect(heroCaptureFile(frame)).toBe(`${frame.name}.dark-modern.${MARKETING_PANEL_WIDTH}.png`);
        }
        // The frames are numbered in order, and their steps follow the row's (open, search, install, update all; sources has no frame).
        expect(names.map(name => Number(/^hero-(\d\d)-/.exec(name)?.[1]))).toEqual(names.map((_, index) => index + 1));
        const order: readonly HeroStep[] = ['open', 'search', 'install', 'update all'];
        const steps = HERO_SEQUENCE.map(frame => order.indexOf(frame.step));
        expect(steps.every((step, index) => step >= 0 && (index === 0 || step >= steps[index - 1]))).toBe(true);
        expect(new Set(HERO_SEQUENCE.map(frame => frame.step)).size).toBe(order.length);
        const total = HERO_SEQUENCE.reduce((sum, frame) => sum + frame.delayMs, 0);
        expect(total).toBeGreaterThanOrEqual(5000);
        expect(total).toBeLessThanOrEqual(24000);
        expect(HERO_THEME).toBe('dark-modern');
        // Gateway references no package of the hero's id, in its project or in the central versions it reads.
        const id = HERO_PACKAGE.toLowerCase();
        for (const file of ['src/test/ui/fixtures/dense-workspace/app/Gateway/Gateway.csproj', 'src/test/ui/fixtures/dense-workspace/app/Directory.Packages.props']) {
            const includes = read(file).split(/\r?\n/).flatMap(line => [...line.matchAll(/Include="([^"]+)"/g)].map(match => match[1].toLowerCase()));
            expect(includes.length, file).toBeGreaterThan(0);
            expect(includes, file).not.toContain(id);
        }
        expect(STATES.filter(state => (state.tier as string) === 'hero')).toEqual([]);
        // No lane set holds a hero frame.
        const lanes = [
            ...expectedFiles(), ...expectedFiles('classic'), ...laneFiles('macos'), ...laneFiles('macos', undefined, undefined, 'classic'), ...laneFiles('floor'),
            ...MATRIX_THEMES.flatMap(theme => laneFiles('matrix', theme)),
        ];
        expect(lanes.some(file => file.startsWith('hero-'))).toBe(false);
    });

    it('fails a lane for a missing, an extra and a pending crop', () => {
        const files = laneFiles('matrix', 'dark-2026');
        expect(laneProblems(files, 'matrix', 'dark-2026')).toEqual([]);
        expect(laneProblems(files.slice(1), 'matrix', 'dark-2026')).toEqual([`no capture ${files[0]}`]);
        expect(laneProblems([...files, 'main-installed-single.dark-modern.1200.png'], 'matrix', 'dark-2026')).toEqual(['an unexpected capture main-installed-single.dark-modern.1200.png']);
        // No state is pending since UX-P3.10 push D: a probe state proves the check (architecture ruling of 2026-11-14).
        const probe = pendingState('main-pending-probe', 'main', 'P3.10', 'A state no item renders: the proof of the pending-crop branch.');
        expect(laneProblems([...files, 'main-pending-probe.dark-2026.1200.png'], 'matrix', 'dark-2026', [...STATES, probe])).toEqual(['a capture of the pending state main-pending-probe: main-pending-probe.dark-2026.1200.png']);
        expect(laneProblems([...files, 'main-pending-probe.dark-2026.1200.png'], 'matrix', 'dark-2026')).toEqual(['an unexpected capture main-pending-probe.dark-2026.1200.png']);
        // A part's check (UX-P4.fix-25): a crop of the other part is unexpected there.
        const one = laneFiles('matrix', 'dark-2026', '1');
        expect(laneProblems(one, 'matrix', 'dark-2026', undefined, '1')).toEqual([]);
        expect(laneProblems([...one, 'main-installed-single.dark-2026.1600.png'], 'matrix', 'dark-2026', undefined, '1')).toEqual(['an unexpected capture main-installed-single.dark-2026.1600.png']);
        // The macOS lane's two jobs (UX-P5.fix-51): each look's crops, disjoint, together the lane's; the other look's crop is unexpected.
        const modern = laneFiles('macos', undefined, undefined, 'modern');
        const classic = laneFiles('macos', undefined, undefined, 'classic');
        expect(modern.length).toBeGreaterThan(0);
        expect(classic.length).toBeGreaterThan(0);
        expect(modern.filter(file => classic.includes(file))).toEqual([]);
        expect([...modern, ...classic].sort()).toEqual([...laneFiles('macos')].sort());
        expect(laneProblems(modern, 'macos', undefined, undefined, undefined, 'modern')).toEqual([]);
        expect(laneProblems([...modern, classic[0]], 'macos', undefined, undefined, undefined, 'modern')).toEqual([`an unexpected capture ${classic[0]}`]);
        expect(laneProblems([...classic, modern[0]], 'macos', undefined, undefined, undefined, 'classic')).toEqual([`an unexpected capture ${modern[0]}`]);
        // With no look a lane reads as before.
        expect(laneProblems(laneFiles('macos'), 'macos')).toEqual([]);
    });

    it('runs the Linux lanes under a window manager and the ui job without one', () => {
        const workflow = read('.github/workflows/ci.yml');
        const between = (from: string, to: string): string => workflow.slice(workflow.indexOf(`\n  ${from}:\n`), workflow.indexOf(`\n  ${to}:\n`));
        for (const [job, next, script] of [['ui-matrix', 'ui-floor', 'test:ui:matrix'], ['ui-floor', 'ui-macos', 'test:ui:floor']] as const) {
            const block = between(job, next);
            expect(block, `${job} installs fluxbox`).toContain('apt-get install -y --no-install-recommends fluxbox');
            expect(block, `${job} runs under fluxbox`).toContain(`bash -c 'fluxbox >/dev/null 2>&1 & sleep 2; npm run ${script}'`);
        }
        // The ui job (its comment block included) and the macOS lane keep their own windows.
        expect(between('ui', 'ui-matrix')).not.toContain('fluxbox');
        expect(between('ui-macos', 'build')).not.toContain('fluxbox');
    });

    it('runs the lane scripts on the storage of test:ui, the floor on 1.90.0 classic', () => {
        const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;
        const flag = (script: string, name: string): string | undefined => new RegExp(`--${name} (\\S+)`).exec(scripts[script])?.[1];
        for (const script of ['test:ui:matrix', 'test:ui:floor', 'test:ui:macos', 'test:ui:macos:classic']) {
            for (const name of ['storage', 'extensions_dir']) {
                expect(flag(script, name), `${script} --${name}`).toBe(flag('test:ui', name));
            }
            expect(scripts[script], script).toContain('--open_resource src/test/ui/fixtures/dense-workspace/dense.code-workspace');
        }
        expect(flag('test:ui:matrix', 'code_version')).toBe(flag('test:ui', 'code_version'));
        expect(flag('test:ui:macos', 'code_version')).toBe(flag('test:ui', 'code_version'));
        expect(flag('test:ui:macos:classic', 'code_version')).toBe(flag('test:ui', 'code_version'));
        expect(flag('test:ui:matrix', 'code_settings')).toBe(flag('test:ui', 'code_settings'));
        // The floor is the engines floor (D54, D55): it never moves with the capture pin.
        expect(flag('test:ui:floor', 'code_version')).toBe('1.90.0');
        expect(flag('test:ui:floor', 'code_settings')).toBe('src/test/ui/settings.classic.json');
        // The macOS lane runs one look per job since UX-P5.fix-51: each script packages its own VSIX.
        expect(scripts['test:ui:macos']).not.toContain('test:ui:classic');
        expect(scripts['test:ui:macos']).not.toContain('NUIGET_UI_LOOK');
        expect(flag('test:ui:macos', 'code_settings')).toBe(flag('test:ui', 'code_settings'));
        expect(flag('test:ui:macos:classic', 'code_settings')).toBe('src/test/ui/settings.classic.json');
        expect(scripts['test:ui:macos:classic']).toContain('NUIGET_UI_LOOK=classic extest setup-and-run');
        expect(scripts['test:ui:macos:classic']).not.toContain('--installed');

        // Each lane job caches the VS Code its script runs.
        const workflow = read('.github/workflows/ci.yml');
        const jobBlock = (job: string): string => {
            const start = workflow.indexOf(`\n  ${job}:\n`);
            const rest = workflow.slice(start + 1);
            const end = rest.search(/\n {2}[a-z][\w-]*:\n/);
            return end === -1 ? rest : rest.slice(0, end);
        };
        for (const [job, script] of [['ui-matrix', 'test:ui:matrix'], ['ui-floor', 'test:ui:floor']] as const) {
            expect(jobBlock(job), `${job} caches its VS Code`).toContain(`key: extester-vscode-${flag(script, 'code_version')}-`);
            expect(jobBlock(job), `${job} runs ${script}`).toContain(`npm run ${script}`);
        }
        // ui-macos runs one job per look from a matrix (UX-P5.fix-51), each caching the VS Code of its script.
        const macos = jobBlock('ui-macos');
        for (const script of ['test:ui:macos', 'test:ui:macos:classic']) {
            expect(macos, `ui-macos caches the VS Code of ${script}`).toContain(`key: extester-vscode-${flag(script, 'code_version')}-`);
            expect(macos, `ui-macos lists ${script}`).toContain(`script: ${script}\n`);
        }
        for (const text of ['npm run ${{ matrix.script }}', 'fail-fast: false', 'timeout-minutes: 60', 'NUIGET_UI_LOOK: ${{ matrix.look }}', 'name: ui-log-macos-${{ matrix.look }}', 'name: ui-screenshots-macos-${{ matrix.look }}']) {
            expect(macos, text).toContain(text);
        }
    });

    it('lists the themes as the theme pass does', () => {
        const suite = read('src/test/ui/v2/theme.ui.test.ts');
        const listed = [...suite.matchAll(/\{ labels: \[([^\]]+)\], bodyClass: '([a-z-]+)' \}/g)]
            .map(match => ({ labels: match[1].split(',').map(label => label.trim().replace(/^'|'$/g, '')), bodyClass: match[2] }));
        expect(listed).toEqual(MATRIX_THEMES.map(theme => ({ labels: [...THEMES[theme].labels], bodyClass: THEMES[theme].bodyClass })));
    });

    it('shards ci.yml\'s ui-matrix by the themes of states.ts', () => {
        const workflow = read('.github/workflows/ci.yml');
        const job = workflow.slice(workflow.indexOf('\n  ui-matrix:\n'));
        const themes = /\n {8}theme: \[ ([^\]]+) \]/.exec(job)?.[1].split(',').map(theme => theme.trim());
        expect(themes).toEqual([...MATRIX_THEMES]);
    });

    it('keeps the 15 states of the 2.0 set that the v2 suites screenshot', () => {
        expect(LEGACY_STATES).toHaveLength(15);
        const suites = ['main-all-projects', 'main-details', 'main-installed', 'main-search', 'main-transitive', 'main-updates', 'sidebar', 'sidebar-parity', 'theme']
            .map(name => read(`src/test/ui/v2/${name}.ui.test.ts`)).join('\n');
        const shot = new Set([...suites.matchAll(/screenshot\('([a-z0-9-]+)'\)/g)].map(match => match[1]));
        // The light and high-contrast variants come from the theme pass, which builds the name.
        for (const state of LEGACY_STATES.filter(name => !/-(light|hc)$/.test(name))) {
            expect(shot.has(state), `a v2 suite screenshots ${state}`).toBe(true);
        }
    });
});

describe('the ui lane\'s shards (UX-P7.16a)', () => {
    const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;
    const flag = (script: string, name: string): string | undefined => new RegExp(`--${name} (\\S+)`).exec(scripts[script])?.[1];
    const header = (shard: string, bundle: string) => ({ lane: 'ui', vscode: '1.140.0', chromium: '150', platform: 'linux', dpr: '1', look: 'modern', window: '1440x900', png: '1440x900', shard, bundle });

    it('splits the lane into disjoint shards whose union is the lane, each block of a (surface, theme, width, look) whole', () => {
        const lists = UI_SHARDS.map(shard => laneFiles('ui', undefined, undefined, undefined, shard));
        for (const list of lists) {
            expect(list.length).toBeGreaterThan(0);
        }
        const all = lists.flat();
        expect(new Set(all).size).toBe(all.length);
        expect([...all].sort()).toEqual([...laneFiles('ui')].sort());
        // The partition of the design-advisor's ruling: A the Dark Modern default widths, C every classic capture, B the rest.
        for (const state of STATES.filter(isReady)) {
            for (const capture of state.captures) {
                const defaultWidth = capture.width === (state.surface === 'main' ? PANEL_WIDTH : SIDEBAR_WIDTH);
                const expected = capture.look === 'classic' ? 'C' : capture.theme === 'dark-modern' && defaultWidth ? 'A' : 'B';
                expect(uiShard(state, capture), captureFile(state.name, capture)).toBe(expected);
            }
        }
        // A shard is a union of whole blocks: one (surface, theme, width, look) never lies in two shards.
        const blocks = new Map<string, Set<string>>();
        for (const state of STATES.filter(isReady)) {
            for (const capture of state.captures) {
                const key = `${state.surface} ${capture.theme} ${capture.width} ${capture.look}`;
                blocks.set(key, (blocks.get(key) ?? new Set()).add(uiShard(state, capture)));
            }
        }
        for (const [key, shards] of blocks) {
            expect(shards.size, key).toBe(1);
        }
        // Only the ui lane has shards.
        expect(laneFiles('macos', undefined, undefined, undefined, 'A')).toEqual([]);
    });

    it('reads NUIGET_UI_SHARD strictly and lists the same shards in ci.yml and the merge script', () => {
        expect(parseUiShard(undefined)).toBeUndefined();
        expect(parseUiShard('')).toBeUndefined();
        expect(parseUiShard('B')).toBe('B');
        expect(() => parseUiShard('D')).toThrow('NUIGET_UI_SHARD is "D", not one of A, B, C');
        expect(() => parseUiShard('a')).toThrow();
        const workflow = read('.github/workflows/ci.yml');
        const job = workflow.slice(workflow.indexOf('\n  ui-shard:\n'));
        expect(/\n {8}shard: \[ ([^\]]+) \]/.exec(job)?.[1].split(',').map(shard => shard.trim())).toEqual([...UI_SHARDS]);
        expect(job).toContain('\n    name: UI shard (${{ matrix.shard }})\n');
        expect(job).toContain('\n      NUIGET_UI_SHARD: ${{ matrix.shard }}\n');
        expect(job).toContain('\n    timeout-minutes: 30\n');
        expect(SHARDS).toEqual([...UI_SHARDS]);
    });

    it('runs test:ui as test:ui:v2 then test:ui:capture, and test:ui:shard with test:ui:capture\'s flags on its own VSIX', () => {
        expect(scripts['test:ui']).toBe(`${scripts['test:ui:v2']} && npm run test:ui:capture`);
        expect(scripts['test:ui:shard']).toBe(scripts['test:ui:capture'].replace(' --installed', ''));
        expect(scripts['test:ui:shard']).not.toContain('--installed');
        for (const name of ['code_version', 'storage', 'extensions_dir', 'code_settings']) {
            expect(flag('test:ui:shard', name), `test:ui:shard --${name}`).toBe(flag('test:ui', name));
            expect(flag('test:ui:v2', name), `test:ui:v2 --${name}`).toBe(flag('test:ui', name));
        }
        const workflow = read('.github/workflows/ci.yml');
        const job = workflow.slice(workflow.indexOf('\n  ui-shard:\n'), workflow.indexOf('\n  ui-matrix:\n'));
        expect(job).toContain('npm run test:ui:shard 2>&1');
        expect(job).toContain('npm run test:ui:v2 2>&1');
        expect(job).toContain('npm run test:ui:classic 2>&1');
        expect(job).not.toContain('npm run test:ui 2>&1');
    });

    it('fails a shard for a missing crop, another shard\'s crop, and a DS-TYPE-10 dialog cell without a side bar cell', () => {
        const a = laneFiles('ui', undefined, undefined, undefined, 'A');
        const b = laneFiles('ui', undefined, undefined, undefined, 'B');
        expect(laneProblems(a, 'ui', undefined, STATES, undefined, undefined, 'A')).toEqual([]);
        expect(laneProblems(a.slice(1), 'ui', undefined, STATES, undefined, undefined, 'A')).toEqual([`no capture ${a[0]}`]);
        expect(laneProblems([...a, b[0]], 'ui', undefined, STATES, undefined, undefined, 'A')).toEqual([`an unexpected capture ${b[0]}`]);
        // Every shard that holds a dialog cell of DIALOG_FRINGE_STATES also holds a side bar cell.
        for (const shard of UI_SHARDS) {
            expect(shardHostProblems(shard, laneFiles('ui', undefined, undefined, undefined, shard)), shard).toEqual([]);
        }
        // The negative case of the design-advisor's VERIFY 2: a shard holding only main-installed-bulk-dialog.
        expect(DIALOG_FRINGE_STATES).toContain('main-installed-bulk-dialog');
        expect(shardHostProblems('A', ['main-installed-bulk-dialog.dark-modern.1200.png'])).toEqual([
            'shard A holds the DS-TYPE-10 dialog cells of main-installed-bulk-dialog and no side bar cell: its [fringe] host reading would be not read',
        ]);
        expect(shardHostProblems('A', ['main-installed-bulk-dialog.dark-modern.1200.png', 'sidebar-sections.dark-modern.300.png'])).toEqual([]);
    });

    it('fails the merge for a path two shards wrote with equal bytes, a missing crop and unequal bundle hashes', () => {
        // Exactly one owner per path, whatever the bytes (architecture-advisor follow-up 1 DO 5): the plan reads names, not bytes.
        const lists = { A: ['workbench.modern.json', 'main-installed-single.dark-modern.1200.png'], B: ['main-installed-single.dark-modern.1200.png'], C: ['workbench.classic.json'] };
        expect(mergePlan(lists).problems).toEqual(['main-installed-single.dark-modern.1200.png is written by shards A and B: exactly one shard may write a path']);
        // A missing crop: the merged set fails the named-screenshot check.
        const merged = [...laneFiles('ui')].slice(1);
        expect(screenshotProblems(merged, LEGACY_STATES.map(state => `${state}.png`))).toEqual([`no capture ${laneFiles('ui')[0]}`]);
        // Unequal bundle hashes.
        const one = 'a'.repeat(64);
        const two = 'b'.repeat(64);
        expect(bundleProblems({ A: [header('A', one)], B: [header('B', one)], C: [header('C', one)] }).problems).toEqual([]);
        expect(bundleProblems({ A: [header('A', one)], B: [header('B', two)], C: [header('C', one)] }).problems).toEqual([`the shards installed different bundles: ${one}, ${two}`]);
    });
});

/**
 * UX-P7.13c (the rulings' R2, R6, R11 and S3 in docs/plans/handoff/P7.13c-rulings.md): one recovery for a lost nuget.org
 * answer, in one helper of the capture suite, called at exactly three sites, on the product's own sentences only, never
 * through Mocha's retries, and never adopted from.
 */
describe('the recovery from a lost answer (UX-P7.13c)', () => {
    const suite = read('src/test/ui/v2/capture/capture.ui.test.ts');
    /** The source of the helper: from its declaration to the first line that closes a top-level block. */
    const helper = (() => {
        const start = suite.indexOf('async function reachWithRecovery(');
        return suite.slice(start, suite.indexOf('\n}\n', start) + 2);
    })();

    it('has one helper, called at exactly three sites: the named-state reach, the marketing reach and the probe', () => {
        expect(suite.split('async function reachWithRecovery(').length - 1).toBe(1);
        const calls = [...suite.matchAll(/(?<!function )reachWithRecovery\(/g)];
        expect(calls).toHaveLength(3);
        expect(suite).toContain('retry = await reachWithRecovery({ file: captureFile(state.name, capture), surface: state.surface }, { reach: () => reach.reach(), leave: reach.leave });');
        expect(suite).toContain('retry = await reachWithRecovery({ file, surface: from.surface }, {');
        expect(suite).toContain("reachWithRecovery({ file, surface: 'main', probe: true }, { reach: lostVersions(file, reason, seen), leave: () => releaseHeld(file) });");
        // The marketing site sits in shootMarketingCell, never in the hero's, the listing's or a walk's code.
        const marketing = suite.slice(suite.indexOf('async function shootMarketingCell('), suite.indexOf('const heroDir = '));
        expect(marketing).toContain('reachWithRecovery(');
        // It catches only NotReachable, and recovers only the timeout of a wait that names its live ask.
        expect(helper).toContain('if (!(error instanceof NotReachable) || !(error instanceof LiveWaitTimedOut) || cell.surface !== \'main\') {');
        // Never the product's Retry, Refresh or the health indicator: the helper presses nothing.
        expect(helper).not.toMatch(/\.click\(|clickVisible|sendKeys|refresh-button|source-health-indicator"\]'\)\.click/);
    });

    it('prints every [retry] line in the helper alone', () => {
        const outside = suite.replace(helper, '');
        expect(helper).toContain('console.warn(`[retry] ');
        expect(outside).not.toMatch(/`\[retry\]/);
    });

    it('lists exactly the product\'s four sentences, each where the product writes it', () => {
        const block = /const LOST_ANSWERS = \{\n([\s\S]*?)\n\} as const;/.exec(suite);
        expect(block).not.toBeNull();
        const listed = Object.fromEntries([...(block?.[1] ?? '').matchAll(/^ {4}(\w+): '([^']*)',$/gm)].map(match => [match[1], match[2]]));
        const reason = 'No package source could be reached for this package';
        expect(read('src/host/handlers.ts')).toContain(`throw new HostRequestError('failed', '${reason}');`);
        expect(read('src/webview/main/features/details/DetailsPane.tsx')).toContain("{failure('The versions', 'listed', versions.error.message)}");
        expect(read('src/webview/shared/updates/sentence.ts')).toContain('`${what} could not be ${verb}: ${told}.`');
        expect(listed).toEqual({
            versions: `The versions could not be listed: ${reason}.`,
            search: 'Some package sources could not be searched.',
            updates: 'Some package sources could not be checked.',
            details: 'No details: a package source could not be reached.',
        });
        expect(read('src/webview/main/features/search/BrowseList.tsx')).toContain(`>${listed.search}</Banner>`);
        expect(read('src/webview/main/features/updates/UpdatesTab.tsx')).toContain(`>${listed.updates}</Banner>`);
        expect(read('src/webview/main/features/details/DetailsInfo.tsx')).toContain(`'${listed.details}'`);
    });

    it('reads each ask\'s sentence only in its own container (architecture-advisor implementation ruling P1)', () => {
        const block = /const LOSS_CONTAINERS: Record<LiveAsk, \{ testid: string; text: string \}> = \{\n([\s\S]*?)\n\};/.exec(suite);
        expect(block).not.toBeNull();
        expect(block?.[1].split('\n')).toEqual([
            "    versions: { testid: 'details-header', text: '.nuiget-banner-text' },",
            "    search: { testid: 'browse-unavailable-banner', text: '.nuiget-banner-text' },",
            "    updates: { testid: 'updates-unavailable-banner', text: '.nuiget-banner-text' },",
            "    details: { testid: 'package-details-panel', text: '.nuiget-empty-text' },",
        ]);
        expect(read('src/webview/main/features/search/BrowseList.tsx')).toContain('data-testid="browse-unavailable-banner"');
        expect(read('src/webview/main/features/updates/UpdatesTab.tsx')).toContain('data-testid="updates-unavailable-banner"');
        expect(helper).toContain('if (!seen.asks[error.ask].includes(sentence)) {');
    });

    it('tags only waits whose sentence the main panel can show at that moment (P1 (b), (d))', () => {
        const body = (name: string): string => {
            const start = suite.indexOf(`async function ${name}(`);
            return suite.slice(start, suite.indexOf('\n}\n', start));
        };
        // The Installed tab shows no update banner, and the hero is never recovered.
        expect(body('gatewayInstalled')).not.toMatch(/liveWait\(|, '(versions|search|updates|details)'\)/);
        expect(body('walkHero')).not.toMatch(/liveWait\(|, '(versions|search|updates|details)'\)/);
        // The one wait tagged with the update check is the one that runs out on the Updates tab: holdTab's, in gatewayUpdates.
        expect([...suite.matchAll(/'updates'/g)]).toHaveLength(1);
        expect(body('gatewayUpdates')).toContain("await liveWait('updates', 'an update row', () => holdTab('updates-tab', ");
        expect(body('gatewayUpdates')).not.toMatch(/, 120_000, 'updates'\)/);
    });

    it('reads NUIGET_UI_RECOVERY once, as off or unset, and registers the probe only when it is not off (P3, P5)', () => {
        expect(suite.split('process.env.NUIGET_UI_RECOVERY').length - 1).toBe(1);
        expect(suite).toContain("if (value !== undefined && value !== '' && value !== 'off') {");
        expect(suite).toContain("if (LANE === 'ui' && LOOK === 'modern' && RUNS_TAIL && !RECOVERY_OFF) {");
    });

    it('never uses Mocha\'s retries under src/test/ui/v2', () => {
        const files = (dir: string): string[] => readdirSync(path.join(process.cwd(), dir), { withFileTypes: true })
            .flatMap(entry => (entry.isDirectory() ? files(path.join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [path.join(dir, entry.name)] : []));
        const sources = files('src/test/ui/v2');
        expect(sources.length).toBeGreaterThan(10);
        for (const file of sources) {
            expect(read(file), file).not.toMatch(/retries\(/);
        }
    });

    it('keeps every committed ARIA snapshot to a cell nobody helped (R3)', () => {
        const dir = 'src/test/ui/v2/aria';
        const snapshots = readdirSync(path.join(process.cwd(), dir)).filter(name => name.endsWith('.json'));
        expect(snapshots.length).toBeGreaterThan(0);
        for (const file of snapshots) {
            expect(JSON.parse(read(path.join(dir, file))), file).not.toHaveProperty('retry');
        }
    });
});
