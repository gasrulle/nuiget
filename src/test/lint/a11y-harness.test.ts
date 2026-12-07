// @vitest-environment jsdom
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { acceptedSelectors, acceptedTargetSelectors, ARIA_SNAPSHOT, CONTRAST_PENDING, CONTRAST_STATUS, type ContrastPair, type ContrastRun, LAYER_SELECTOR, momentLines, MOMENTS, pairContrast, type Resolved, RESOLVE_CONTRAST, resolvedLines, RUN_CONTRAST, TEXTS_UNDER, type AriaNode, ariaLine, ariaLineFor, ariaSnapshot, AXE_ACCEPTED, AXE_EXTRA_RULES, AXE_PENDING, type AxeRule, axeLines, compareAria, DESCRIBE_FOCUS, type FocusFacts, focusLine, FULL_AXE_RULE, FULL_AXE_STATUS, type FullAxe, KEYS_AWAITING_ARIA, KEYS_EXPECTED, KEYS_PENDING, KEYS_STATUS, KEYS_TREE_TAIL, FEEDBACK_STATUS, feedbackLines, FOCUS_CLICK_STATUS, focusClickLine, PANE_RING_STATUS, paneRingLine, type FocusClickReading, ringPresent, keysLines, LIVE_EXPECTED, liveLines, maskDigits, MOTION_BREATHE_MS, MOTION_ON, type MotionOnFacts, motionOnLines, MOTION_STATUS, type MotionFacts, motionLines, motionRootLines, MOTION_STATES, READ_LIVE, RUN_FULL_AXE, RUNNING_ANIMATIONS, showsRing, treeTail } from '../ui/v2/a11y';
import type { Mask } from '../ui/v2/states';
import { trackerStatuses } from '../../../scripts/check-design-tokens.mjs';

/**
 * UX-P0.23: the accessibility harness of the capture suite (`src/test/ui/v2/a11y.ts`). The scripts run inside VS Code
 * only in the UI job; here they run on jsdom with the same axe-core, and the verdicts on hand-built results.
 */
beforeAll(() => {
    (window as unknown as { axe: typeof axe }).axe = axe;
});

afterEach(() => {
    document.body.innerHTML = '';
});

/** A rule's result; `count` may exceed the given nodes (a capped list leaves nodes out). */
const rule = (id: string, nodes: Array<Partial<AxeRule['nodes'][number]>>, count = nodes.length, accepted: Record<string, number> = {}): AxeRule => {
    const full = nodes.map(node => ({ target: '.x', summary: '', ...node }));
    return { id, impact: 'serious', count, reasons: [], accepted, nodes: full };
};
const result = (overrides: Partial<FullAxe> = {}): FullAxe => ({ violations: [], incomplete: [], passes: 40, inapplicable: 50, ...overrides });

/** Runs an `executeAsyncScript` body: the arguments, then the callback last. */
const runAsync = (source: string, ...args: unknown[]): Promise<string> =>
    new Promise(resolve => {
        new Function(source).apply(null, [...args, resolve]);
    });

describe('the accessibility harness (UX-P0.23)', () => {
    it('holds the full-axe rule hard since its first run was triaged, turns on the two rules axe leaves off, and names an owner or a decision for every known result', () => {
        expect(FULL_AXE_RULE).toBe('a11y-full-axe-real-page');
        expect(FULL_AXE_STATUS).toBe('hard');
        expect(AXE_EXTRA_RULES).toEqual(['target-size', 'label-content-name-mismatch']);
        // The design-advisor ruling of 2026-10-25 (UX-P0.25): the resolve pass decided the three undecided contrast cases of
        // UX-P0.23 in every state (run 40152178889). UX-P3.4 removed the README results UX-P3.3b had put here (underlined links,
        // link-only list items on a 24 px line; design-advisor ruling of 2026-11-07).
        // UX-P3.10 (design-advisor follow-up 4, B) held the facts' links of main-details-readonly here; UX-P3.12 removed them (the facts
        // rows' pitch 24.2, DS-ALIGN-2; design-advisor opening ruling of 2026-11-16, DO 6).
        expect(AXE_PENDING).toEqual([]);
        expect(AXE_ACCEPTED.map(entry => `${entry.rule} ${entry.selector ?? entry.surface}`)).toEqual(['label-content-name-mismatch .nuiget-row-option', 'page-has-heading-one sidebar', 'target-size .nuiget-icon-button', 'target-size .nuiget-icon-button', 'target-size .nuiget-section-toggle', 'target-size .nuiget-section-toggle', 'target-size .nuiget-row-group', 'target-size .nuiget-row-group', 'target-size .nuiget-row-option--compact', 'target-size .nuiget-row-option--compact', 'target-size .nuiget-row-message', 'target-size .nuiget-row-message']);
        expect(acceptedSelectors()).toEqual(['.nuiget-row-option', '.nuiget-icon-button', '.nuiget-section-toggle', '.nuiget-row-group', '.nuiget-row-option--compact', '.nuiget-row-message']);
        expect(acceptedTargetSelectors()).toEqual(['.nuiget-icon-button', '.nuiget-section-toggle', '.nuiget-row-group', '.nuiget-row-option--compact', '.nuiget-row-message']);
    });

    it('accepts a violation a decision declares only on its selector or its surface', () => {
        const rows = rule('label-content-name-mismatch', [{ target: '#r-option-0' }], 15, { '.nuiget-row-option': 15 });
        const heading = rule('page-has-heading-one', [{ target: 'html' }]);
        const accepted = axeLines('sidebar-sections', 'sidebar', result({ violations: [rows, heading] }), 'hard', []);
        expect(accepted.lines.slice(1)).toEqual([
            '[axe] sidebar-sections: violation label-content-name-mismatch ×15 on .nuiget-row-option (accepted-as-design: DECISIONS.md 2026-10-25: the row keeps its triad)',
            '[axe] sidebar-sections: violation page-has-heading-one ×1 on the sidebar (accepted-as-design: DECISIONS.md 2026-10-25: the sidebar view has no h1)',
        ]);
        expect(accepted.failures).toEqual([]);
        // UX-P3.4 (the P0 review's item 11): the summary counts the accepted results apart, so a green state reads 0 violations.
        expect(accepted.lines[0]).toBe('[axe] sidebar-sections: 0 violations, 0 incomplete, 2 accepted-as-design, 40 rules passed, 50 inapplicable (a11y-full-axe-real-page, hard)');
        // UX-P2.6a: a rule whose nodes span two declared selectors; a node on none of them still fails.
        const spanning = (count: number) => rule('target-size', [{ target: '.a' }], count, { '.nuiget-section-toggle': 2, '.nuiget-icon-button': 1 });
        const spans = axeLines('sidebar-sections', 'sidebar', result({ violations: [spanning(3)] }), 'hard', []);
        expect(spans.failures).toEqual([]);
        expect(spans.lines[1]).toContain('violation target-size ×3 on .nuiget-icon-button ×1, .nuiget-section-toggle ×2 (accepted-as-design:');
        expect(axeLines('sidebar-sections', 'sidebar', result({ violations: [spanning(4)] }), 'hard', []).failures).toEqual(['violation target-size ×4']);
        const groups = axeLines('main-installed-single', 'main', result({ incomplete: [rule('target-size', [{ target: '.a' }], 2, { '.nuiget-row-group': 1, '.nuiget-icon-button': 1 })] }), 'hard', []);
        expect(groups.failures).toEqual([]);
        expect(groups.lines[1]).toContain('incomplete target-size ×2 on .nuiget-icon-button ×1, .nuiget-row-group ×1');
        // Not a pending line: the capture suite's pending list leaves it out.
        expect(accepted.lines.filter(line => /\(pending [^)]+\)$/.test(line))).toEqual([]);
        // One node off a row option, or the heading rule on the main panel, fails.
        const offRow = rule('label-content-name-mismatch', [{ target: '#tab' }], 16, { '.nuiget-row-option': 15 });
        expect(axeLines('main-installed-single', 'main', result({ violations: [offRow, heading] }), 'hard', []).failures).toEqual([
            'violation label-content-name-mismatch ×16', 'violation page-has-heading-one ×1',
        ]);
    });

    it('fails a violation or an incomplete result unless an item is named for it, inside the details pane too (UX-P3.4)', () => {
        const clean = axeLines('main-installed-single', 'main', result(), 'hard', []);
        expect(clean).toEqual({ lines: ['[axe] main-installed-single: 0 violations, 0 incomplete, 0 accepted-as-design, 40 rules passed, 50 inapplicable (a11y-full-axe-real-page, hard)'], failures: [] });
        const found = axeLines('main-installed-single', 'main', result({
            violations: [rule('button-name', [{ target: '.a' }, { target: '.b' }, { target: '.c' }], 5)],
            incomplete: [rule('color-contrast', [{ target: '.readme' }, { target: '.readme-2' }]), rule('aria-hidden-focus', [{ target: '.d' }])],
        }), 'hard', [{ rule: 'aria-hidden-focus', kind: 'incomplete', item: 'P2.1a', states: ['main-installed-single'] }]);
        expect(found.lines).toEqual([
            '[axe] main-installed-single: 1 violations, 2 incomplete, 0 accepted-as-design, 40 rules passed, 50 inapplicable (a11y-full-axe-real-page, hard)',
            '[axe] main-installed-single: violation button-name (serious) ×5: .a, .b (hard)',
            '[axe] main-installed-single: incomplete color-contrast ×2: .readme, .readme-2 (hard)',
            '[axe] main-installed-single: incomplete aria-hidden-focus ×1: .d (pending P2.1a)',
        ]);
        expect(found.failures).toEqual(['violation button-name ×5', 'incomplete color-contrast ×2']);
        // UX-P2.5: an icon button's `target-size` incomplete is declared by DS-HEIGHT-8's hit; a node off the selector still fails.
        const icons = (onSelector: number) => result({ incomplete: [rule('target-size', [{ target: '.f' }, { target: '.g' }], 2, { '.nuiget-icon-button': onSelector })] });
        const declared = axeLines('main-updates', 'main', icons(2), 'hard', []);
        expect(declared.failures).toEqual([]);
        expect(declared.lines[1]).toContain('incomplete target-size ×2 on .nuiget-icon-button (accepted-as-design: DECISIONS.md 2026-10-31');
        expect(axeLines('main-updates', 'main', icons(1), 'hard', []).failures).toEqual(['incomplete target-size ×2']);
        // Contrast axe cannot decide fails wherever it is, the details pane included (UX-P3.4 removed the A5 tolerance), counted
        // over every node before the cap; only the resolve pass stands in for it (below).
        expect(axeLines('main-installed-details', 'main', result({ incomplete: [rule('color-contrast', [{ target: '.readme' }], 30)] }), 'hard', []).failures).toEqual(['incomplete color-contrast ×30']);
        const elsewhere = axeLines('main-updates', 'main', result({ incomplete: [rule('aria-hidden-focus', [{}])], violations: [rule('aria-hidden-focus', [{}])] }), 'hard', [{ rule: 'aria-hidden-focus', kind: 'incomplete', item: 'P2.1a', states: ['main-installed-single'] }]);
        expect(elsewhere.failures).toEqual(['violation aria-hidden-focus ×1', 'incomplete aria-hidden-focus ×1']);
        // While pending, the lines say so; the capture suite fails nothing until the rule is hard.
        expect(axeLines('main-updates', 'main', result({ violations: [rule('region', [{}])] }), { pending: 'P0.23' }, []).lines[1]).toBe('[axe] main-updates: violation region (serious) ×1: .x (pending P0.23)');
        // Axe's reasons follow the sample.
        const reasoned = { ...rule('color-contrast', [{ target: '.row' }]), reasons: [{ text: 'Element is outside the viewport', count: 30 }] };
        expect(axeLines('main-updates', 'main', result({ incomplete: [reasoned] }), 'hard', []).lines[1]).toBe('[axe] main-updates: incomplete color-contrast ×1: .row; "Element is outside the viewport" ×30 (hard)');
        expect(axeLines('main-updates', 'main', result({ error: 'Axe is already running' }), 'hard', [])).toEqual({
            lines: ['[axe] main-updates: axe.run failed: Axe is already running (hard)'], failures: ['axe.run failed: Axe is already running'],
        });
    });

    it('runs the full ruleset with the extra rules, every result type the verdict reads, and caps the nodes', async () => {
        document.body.innerHTML = '<main><h1>NuGet</h1>' + Array.from({ length: 10 }, (_, i) => `<button class="b${i}"></button>`).join('') + '</main>';
        const answer = JSON.parse(await runAsync(RUN_FULL_AXE, AXE_EXTRA_RULES, 3, [])) as FullAxe;
        expect(answer.error).toBeUndefined();
        const buttonName = answer.violations.find(entry => entry.id === 'button-name');
        expect(buttonName).toMatchObject({ id: 'button-name', impact: 'critical', count: 10 });
        // Axe's reasons over every node, not only the capped ones.
        expect(buttonName?.reasons.length).toBeGreaterThanOrEqual(1);
        expect(buttonName?.reasons.length).toBeLessThanOrEqual(3);
        expect(buttonName?.reasons.reduce((sum, reason) => sum + reason.count, 0)).toBe(10);
        expect(buttonName?.reasons[0].text).toMatch(/text|label|title|name/i);
        expect(buttonName?.nodes.map(node => node.target)).toEqual(['.b0', '.b1', '.b2']);
        expect(Object.keys(buttonName?.nodes[0] ?? {}).sort()).toEqual(['summary', 'target']);
        expect(answer.passes).toBeGreaterThan(0);
        expect(answer.inapplicable).toBeGreaterThan(0);
    });

    it('reads a node inside the details pane like any other (UX-P3.4)', async () => {
        document.body.innerHTML = '<main><div data-testid="package-details-panel"><button class="inside"></button></div><button class="outside"></button></main>';
        const answer = JSON.parse(await runAsync(RUN_FULL_AXE, [], 8, [])) as FullAxe;
        const found = answer.violations.find(entry => entry.id === 'button-name');
        expect(found?.nodes.map(node => node.target)).toEqual(['.inside', '.outside']);
        // Counted before the cap: one node returned, both counted.
        const capped = JSON.parse(await runAsync(RUN_FULL_AXE, [], 1, [])) as FullAxe;
        expect(capped.violations.find(entry => entry.id === 'button-name')).toMatchObject({ count: 2, nodes: [{ target: '.inside' }] });
    });

    it('counts the nodes on each accepted selector over every node, before the cap', async () => {
        document.body.innerHTML = '<main><h1>NuGet</h1>' + Array.from({ length: 5 }, (_, i) => `<button class="b${i}${i < 4 ? ' nuiget-row-option' : ''}"></button>`).join('') + '</main>';
        const answer = JSON.parse(await runAsync(RUN_FULL_AXE, [], 2, ['.nuiget-row-option', '.nuiget-tab'])) as FullAxe;
        expect(answer.violations.find(entry => entry.id === 'button-name')).toMatchObject({ count: 5, accepted: { '.nuiget-row-option': 4, '.nuiget-tab': 0 } });
    });

    it('snapshots the accessible tree: roles, names, states and test ids, hidden subtrees and generic containers left out', () => {
        document.body.innerHTML = `
            <div>
              <div role="listbox" aria-label="Installed" aria-multiselectable="true" data-testid="installed-list">
                <div role="option" aria-selected="true" data-testid="package-row-serilog">Serilog 3.1.1</div>
                <div role="option" aria-selected="false">Moq 4.20.70</div>
              </div>
              <div aria-hidden="true"><button>Hidden</button></div>
              <button disabled>Update all (2)</button>
              <input type="checkbox" aria-label="Include prerelease" checked>
              <span role="presentation"><button aria-expanded="false">Transitive packages</button></span>
            </div>`;
        const answer = new Function(ARIA_SNAPSHOT)() as { nodes: AriaNode[] };
        expect(answer.nodes.map(ariaLine)).toEqual([
            'listbox "Installed" [multiselectable] {installed-list}',
            '  option "Serilog #" [selected] {package-row-serilog}',
            '  option "Moq #"',
            'button "Update all (#)" [disabled]',
            'checkbox "Include prerelease" [checked]',
            'button "Transitive packages" [collapsed]',
        ]);
        // The tree is released: axe.run can set up its own afterwards.
        expect(() => axe.setup(document)).not.toThrow();
        axe.teardown();
    });

    it('holds a run of annotated version options under a combobox as one line, whatever its one parenthetical (UX-P5.fix-12)', () => {
        const node = (depth: number, role: string, name: string, states: string[] = [], testid?: string): AriaNode => ({ depth, role, name, states, testid });
        const option = (name: string, states: string[] = []): AriaNode => node(2, 'option', name, states);
        const snapshot = ariaSnapshot('main-installed-details', [
            node(0, 'region', 'Package details', [], 'package-details-panel'),
            node(1, 'combobox', 'Version', [], 'version-selector'),
            option('13.0.4'), option('13.0.3 (vulnerable)'), option('13.0.2 (vulnerable)'),
            option('12.0.1 (installed, vulnerable)'),
            option('12.0.0 (vulnerable)'), option('11.0.2 (vulnerable)'), option('11.0.1 (vulnerable)', ['selected']), option('11.0.0 (vulnerable)'),
            option('10.0.3 (in use)'), option('10.0.2 (in use)'), option('10.0.1'), option('10.0.0'),
            node(1, 'listbox', 'Versions of Serilog', [], 'search-suggestions'),
            option('3.1.1 (vulnerable)'), option('3.1.0 (vulnerable)'),
        ]);
        expect(snapshot.lines).toEqual([
            'region "Package details" {package-details-panel}',
            '  combobox "Version" {version-selector}',
            '    option "#"',
            '    option "# (vulnerable)"',
            '    option "# (installed, vulnerable)"',
            '    option "# (vulnerable)"',
            '    option "# (vulnerable)" [selected]',
            '    option "# (vulnerable)"',
            '    option "# (in use)"',
            '    option "#"',
            '  listbox "Versions of Serilog" {search-suggestions}',
            '    option "# (vulnerable)"',
            '    option "# (vulnerable)"',
        ]);
    });

    it('holds a run of version options under a combobox as one line, collapses a flagged live result list after its first and stateful options, and enumerates every other list (UX-P3.fix-2, UX-P3.fix-8)', () => {
        const node = (depth: number, role: string, name: string, states: string[] = [], testid?: string): AriaNode => ({ depth, role, name, states, testid });
        const version = (depth = 2): AriaNode => node(depth, 'option', '13.0.4');
        const snapshot = ariaSnapshot('main-details-readme', [
            node(0, 'region', 'Details'),
            node(1, 'combobox', 'Version', [], 'version-selector'),
            version(), version(), version(),
            node(2, 'option', '13.0.3 (installed)'),
            version(), version(),
            node(2, 'option', '12.0.1', ['selected']),
            version(), version(),
            node(1, 'listbox', 'Versions of Serilog', [], 'search-suggestions'),
            version(), version(), version(),
            node(1, 'group', 'Filters'),
            version(2),
            node(2, 'combobox', 'Source'),
            version(3), version(3),
            version(2), version(2),
        ]);
        expect(snapshot.lines).toEqual([
            'region "Details"',
            '  combobox "Version" {version-selector}',
            '    option "#"',
            '    option "# (installed)"',
            '    option "#"',
            '    option "#" [selected]',
            '    option "#"',
            '  listbox "Versions of Serilog" {search-suggestions}',
            '    option "#"',
            '    option "#"',
            '    option "#"',
            '  group "Filters"',
            '    option "#"',
            '    combobox "Source"',
            '      option "#"',
            '    option "#"',
            '    option "#"',
        ]);
        // UX-P3.fix-8 (design-advisor rulings of 2026-11-14): a listbox a `liveList` mask names keeps its first option and every
        // option with a state, each with its subtree; each stretch of the others is one `option × # (live)` line.
        const live: Mask[] = [{ selector: '[data-testid="browse-list"]', reason: 'live', liveList: true }];
        const verified = (depth = 3): AriaNode => node(depth, 'img', 'Verified: the package id prefix is reserved by its owner');
        const result = (name: string, states: string[] = []): AriaNode => node(2, 'option', `${name} 13.0.4`, states);
        const list = (...options: AriaNode[]): AriaNode[] => [node(0, 'main', ''), node(1, 'listbox', 'Search results for Newtonsoft.Json', [], 'browse-list'), ...options];
        const lines = (nodes: AriaNode[], masks: Mask[] = live): string[] => ariaSnapshot('main-browse-results', nodes, masks).lines;
        // The first option with its subtree; a stretch collapsed with its subtrees.
        const ranked = list(result('Newtonsoft.Json'), verified(), result('Newtonsoft.Json.Bson'), verified(), result('Newtonsoft.Json.Schema'), result('NJsonSchema'), verified());
        expect(lines(ranked)).toEqual(['main ""', '  listbox "Search results for Newtonsoft.Json" {browse-list}', '    option "Newtonsoft.Json #"', '      img "Verified: the package id prefix is reserved by its owner"', '    option × # (live)']);
        // A stateful option in the middle is kept with its subtree, and the options after it merge (no second "first").
        expect(lines(list(result('Newtonsoft.Json'), verified(), result('A'), result('Bson', ['selected']), verified(), result('B'), verified(), result('C')))).toEqual([
            'main ""', '  listbox "Search results for Newtonsoft.Json" {browse-list}', '    option "Newtonsoft.Json #"', '      img "Verified: the package id prefix is reserved by its owner"',
            '    option × # (live)', '    option "Bson #" [selected]', '      img "Verified: the package id prefix is reserved by its owner"', '    option × # (live)',
        ]);
        // A stretch of one prints the line; a stateful option that is last leaves no trailing line.
        expect(lines(list(result('Newtonsoft.Json'), result('A'), result('Bson', ['selected'])))).toEqual([
            'main ""', '  listbox "Search results for Newtonsoft.Json" {browse-list}', '    option "Newtonsoft.Json #"', '    option × # (live)', '    option "Bson #" [selected]',
        ]);
        // A test id the driver returns as null is none (the webview's script reads `dataset.testid`); a real one keeps the option.
        expect(lines(list(result('Newtonsoft.Json'), { ...result('A'), testid: null as unknown as string }, { ...result('B'), testid: 'package-row-b' }))).toEqual([
            'main ""', '  listbox "Search results for Newtonsoft.Json" {browse-list}', '    option "Newtonsoft.Json #"', '    option × # (live)', '    option "B #" {package-row-b}',
        ]);
        // A stateful first option is the first.
        expect(lines(list(result('Newtonsoft.Json', ['selected', 'focused']), verified(), result('A'), verified()))).toEqual([
            'main ""', '  listbox "Search results for Newtonsoft.Json" {browse-list}', '    option "Newtonsoft.Json #" [selected, focused]', '      img "Verified: the package id prefix is reserved by its owner"', '    option × # (live)',
        ]);
        // Unflagged: no mask, or a mask of the same selector without the flag, enumerates every option.
        const enumerated = ['main ""', '  listbox "Search results for Newtonsoft.Json" {browse-list}', '    option "Newtonsoft.Json #"', '      img "Verified: the package id prefix is reserved by its owner"', '    option "Newtonsoft.Json.Bson #"', '      img "Verified: the package id prefix is reserved by its owner"', '    option "Newtonsoft.Json.Schema #"', '    option "NJsonSchema #"', '      img "Verified: the package id prefix is reserved by its owner"'];
        expect(lines(ranked, [])).toEqual(enumerated);
        expect(lines(ranked, [{ selector: '[data-testid="browse-list"]', reason: 'pixels only' }])).toEqual(enumerated);
        // The quick search's suggestions stay enumerated while the flagged masks are passed.
        expect(lines([node(0, 'listbox', 'Suggestions', [], 'search-suggestions'), result('A'), result('B'), result('C')])).toEqual(['listbox "Suggestions" {search-suggestions}', '    option "A #"', '    option "B #"', '    option "C #"']);
    });

    it('masks digits, collapses white space and compares snapshots line by line', () => {
        expect(maskDigits('  Newtonsoft.Json  13.0.3\n 1,234 downloads ')).toBe('Newtonsoft.Json # # downloads');
        expect(maskDigits('x'.repeat(200))).toHaveLength(120);
        const before = ['listbox "Installed"', '  option "A #"', '  option "B #"'];
        expect(compareAria(before, before)).toEqual({ equal: true, removed: 0, added: 0, firstRemoved: undefined, firstAdded: undefined });
        expect(compareAria(before, ['listbox "Installed"', '  option "B #"', '  option "C #" [selected]'])).toEqual({
            equal: false, removed: 1, added: 1, firstRemoved: 'option "A #"', firstAdded: 'option "C #" [selected]',
        });
        const snapshot = ariaSnapshot('main-updates', [{ depth: 0, role: 'listbox', name: 'Updates', states: [] }]);
        expect(snapshot).toEqual({ state: 'main-updates', lines: ['listbox "Updates"'] });
        expect(ariaLineFor('main-updates', snapshot, undefined)).toBe('[aria] main-updates: 1 nodes, no committed snapshot');
        expect(ariaLineFor('main-updates', snapshot, snapshot)).toBe('[aria] main-updates: 1 nodes, equal');
        expect(ariaLineFor('main-updates', snapshot, { state: 'main-updates', lines: ['listbox "Installed"'] }))
            .toBe('[aria] main-updates: 1 nodes, differs (-1 +1; first removed: listbox "Installed"; first added: listbox "Updates")');
    });
    it('reads the keyboard ring of the side bar pane header against the offset of DS-FOCUS-1, failing only once hard (UX-P5.fix-20)', () => {
        // Hard since push 2 (design-advisor opening ruling DO 13 and 18).
        expect(PANE_RING_STATUS).toBe('hard');
        const ring: FocusClickReading = { kind: 'button', testid: 'section-header-installed', focusVisible: true, width: 1, style: 'solid', colour: 'rgb(0, 120, 212)', offset: -2 };
        const modern = { colour: '#0078d4', offset: -2 };
        expect(paneRingLine('modern', ring, modern, 'hard')).toEqual({
            line: '[probe] DS-FOCUS-1 sidebar pane header modern: button {section-header-installed}, focus-visible true, outline 1 solid rgb(0, 120, 212) offset -2 (target 1 solid #0078d4 offset -2) (hard)',
            failure: undefined,
        });
        // The −1 push 1 read under Modern UI: printed while pending, a failure once hard (the default since push 2).
        const minusOne = { ...ring, offset: -1 };
        expect(paneRingLine('modern', minusOne, modern, { pending: 'P5.fix-20' }).line).toMatch(/offset -1 \(target 1 solid #0078d4 offset -2\) \(pending P5\.fix-20\)$/);
        expect(paneRingLine('modern', minusOne, modern, { pending: 'P5.fix-20' }).failure).toBeUndefined();
        expect(paneRingLine('modern', minusOne, modern).failure).toBeDefined();
        // A ring without focus-visible, or on another element, is not the keyboard ring.
        expect(paneRingLine('modern', { ...ring, focusVisible: false }, modern, 'hard').failure).toBeDefined();
        expect(paneRingLine('modern', { ...ring, testid: 'section-action' }, modern, 'hard').failure).toBeDefined();
        expect(paneRingLine('classic', { ...ring, offset: -1 }, { colour: '#0078d4', offset: -1 }, 'hard').failure).toBeUndefined();
    });

    it('reads DS-FOCUS-3 after a click as a ring present or absent against its target, failing only once hard (UX-P5.fix-10)', () => {
        // Hard since UX-P5.fix-10 push 2 (design-advisor opening ruling and follow-ups 1 to 3 of 2026-11-27).
        expect(FOCUS_CLICK_STATUS).toBe('hard');
        const ring: FocusClickReading = { kind: 'button', testid: 'select-all-button', focusVisible: false, width: 1, style: 'solid', colour: 'rgb(0, 120, 212)', offset: 2 };
        const none: FocusClickReading = { ...ring, width: 0, style: 'none' };
        const target = { colour: '#0078d4', offset: 2, present: true };
        expect(ringPresent(ring, target)).toBe(true);
        expect(ringPresent(none, target)).toBe(false);
        // A dotted selection line or another offset is not the ring.
        expect(ringPresent({ ...ring, style: 'dotted' }, target)).toBe(false);
        expect(ringPresent({ ...ring, offset: -1 }, target)).toBe(false);
        expect(focusClickLine('main button classic', none, target, { pending: 'P5.fix-10' })).toEqual({
            line: '[probe] DS-FOCUS-3 main button classic: button {select-all-button}, focus-visible false, outline 0 none rgb(0, 120, 212) offset 2: ring absent (target present: 1 solid #0078d4 offset 2) (pending P5.fix-10)',
            failure: undefined,
        });
        expect(focusClickLine('main button classic', none, target, 'hard').failure).toContain('ring absent (target present');
        expect(focusClickLine('main button classic', ring, target, 'hard').failure).toBeUndefined();
        // An absent target passes on no ring and fails on the ring; nothing focused reads as such.
        expect(focusClickLine('sidebar row modern', ring, { ...target, present: false }, 'hard').failure).toBeDefined();
        const body: FocusClickReading = { kind: 'body', testid: null, focusVisible: false, width: 0, style: 'none', colour: '', offset: 0 };
        expect(focusClickLine('sidebar row modern', body, { ...target, present: false }, 'hard')).toEqual({
            line: '[probe] DS-FOCUS-3 sidebar row modern: body, focus-visible false, no focused element: ring absent (target absent: 1 solid #0078d4 offset 2) (hard)',
            failure: undefined,
        });
    });
    it('holds the keyboard walks and the motion check hard, and never presses an Enter that writes (UX-P0.24, UX-P4.5)', () => {
        expect(KEYS_STATUS).toBe('hard');
        expect(MOTION_STATUS).toBe('hard');
        // UX-P4.3 removed the last eight (the search box ↔ list bridge): every key path is hard.
        expect(KEYS_PENDING).toEqual({});
        expect(KEYS_AWAITING_ARIA).toEqual({});
        expect(Object.entries(KEYS_EXPECTED).map(([screen, stops]) => `${screen} ${stops?.length} ${stops?.[0]}`)).toEqual([
            'main-installed 5 combobox "Search packages, or filter with @installed, @updates or @vulnerable" {search-input}',
            'main-updates 5 combobox "Search packages, or filter with @installed, @updates or @vulnerable" {search-input}',
            'main-browse 3 combobox "Search packages, or filter with @installed, @updates or @vulnerable" {search-input}',
            'main-consolidate 4 combobox "Search packages, or filter with @installed, @updates or @vulnerable" {search-input}',
            'sidebar 7 combobox "Search packages, or filter with @installed or @updates" {sidebar-search-input}',
        ]);
    });

    it('declares each tree screen\'s tail, checked by the level-1 set size at Home, and fills in the package rows\' size (UX-P3.1a)', () => {
        expect(Object.entries(KEYS_TREE_TAIL).map(([screen, tail]) => `${screen} ${tail?.groups} ${tail?.end} ${tail?.upFromEnd}`)).toEqual([
            'main-installed 2 group 2 row {size}',
            'main-updates 1 row {size} row {size-1}',
        ]);
        expect(treeTail('main-installed', 14)).toEqual({ groups: 2, end: 'group 2', upFromEnd: 'row 14' });
        expect(treeTail('main-installed', 15)).toEqual({ groups: 2, end: 'group 2', upFromEnd: 'row 15' });
        expect(treeTail('main-updates', 14)).toEqual({ groups: 1, end: 'row 14', upFromEnd: 'row 13' });
        expect(treeTail('main-updates', 15)).toEqual({ groups: 1, end: 'row 15', upFromEnd: 'row 14' });
        expect(treeTail('main-browse', 14)).toBeUndefined();
        expect(treeTail('sidebar', 14)).toBeUndefined();
    });

    it('describes the focused element as a line of the screen\'s ARIA snapshot, with what would draw its ring (UX-P0.24)', () => {
        document.body.innerHTML = '<main data-testid="nuiget-app"><button data-testid="refresh-button" aria-label="Refresh 2">R</button></main><div role="dialog" aria-label="Sources"><button>Close</button></div>';
        document.querySelector<HTMLButtonElement>('[data-testid="refresh-button"]')!.focus();
        const focus = new Function(DESCRIBE_FOCUS).apply(null, ['nuiget-app']) as FocusFacts;
        expect(focus).toMatchObject({ role: 'button', name: 'Refresh 2', testid: 'refresh-button', inRoot: true });
        expect(focusLine(focus)).toBe('button "Refresh #" {refresh-button}');
        // A layer portaled out of the root still counts as inside; the page itself does not.
        document.querySelector<HTMLButtonElement>('[role="dialog"] button')!.focus();
        expect((new Function(DESCRIBE_FOCUS).apply(null, ['nuiget-app']) as FocusFacts).inRoot).toBe(true);
        (document.activeElement as HTMLElement).blur();
        expect(new Function(DESCRIBE_FOCUS).apply(null, ['nuiget-app'])).toMatchObject({ role: 'body', inRoot: false });
        expect(() => axe.setup(document)).not.toThrow();
        axe.teardown();
    });

    it('reports the tab order, a ring at every stop and each key against interaction model §5, pending or hard (UX-P0.24)', () => {
        const stop = (role: string, name: string, testid: string | null, ring = true): FocusFacts => ({ role, name, testid, focusVisible: ring, outline: ring ? '1px solid rgb(0, 120, 212)' : 'none', boxShadow: 'none', inRoot: true });
        const stops = [stop('combobox', 'Search', 'search-input'), stop('tab', 'Installed 15', 'installed-tab'), stop('option', 'Serilog 3.1.1', null, false)];
        expect(showsRing(stops[0])).toBe(true);
        expect(showsRing({ ...stops[0], outline: 'none', boxShadow: 'rgb(0, 120, 212) 0px 0px 0px 1px inset' })).toBe(true);
        expect(showsRing(stops[2])).toBe(false);
        const expected = ['combobox "Search" {search-input}', 'tab "Installed #" {installed-tab}', 'option "Serilog #"'];
        const outcomes = [
            { path: 'rows Home', observed: 'row 1', expected: 'row 1' },
            { path: 'rows End', observed: 'row 14', expected: 'row 15' },
            { path: 'rows Enter', observed: '', expected: '', skipped: 'Enter uninstalls' },
        ];
        const hard = keysLines('sidebar', stops, outcomes, 'hard', { sidebar: expected }, { 'sidebar rows Enter': 'P4.2b' });
        expect(hard.lines).toEqual([
            '[keys] sidebar tab: 3 stops: combobox "Search" {search-input} → tab "Installed #" {installed-tab} → option "Serilog #"; as expected (hard)',
            '[keys] sidebar ring: no visible ring at option "Serilog #" (hard)',
            '[keys] sidebar rows Home: row 1 (hard)',
            '[keys] sidebar rows End: row 14; expected row 15 (hard)',
            '[keys] sidebar rows Enter: not pressed (Enter uninstalls) (pending P4.2b)',
        ]);
        expect(hard.failures).toEqual(['sidebar ring ×1', 'sidebar rows End']);
        // Another order, or none recorded yet, fails the sequence; a pending status prints it and fails nothing in the suite.
        expect(keysLines('sidebar', stops.slice(0, 2), [], 'hard', { sidebar: expected }, {}).failures).toEqual(['sidebar tab order']);
        const pending = keysLines('main-browse', stops.slice(0, 2), [], { pending: 'P0.24' }, {}, {});
        expect(pending.lines[0]).toBe('[keys] main-browse tab: 2 stops: combobox "Search" {search-input} → tab "Installed #" {installed-tab}; no expected sequence (pending P0.24)');
        expect(pending.failures).toEqual(['main-browse tab order']);
    });

    it('reads what moves under VS Code\'s reduce-motion signal and holds it to nothing running, the body tokens at 0 and no loop timed (UX-P0.24, UX-P4.5)', () => {
        document.body.classList.add('vscode-reduce-motion');
        document.body.innerHTML = '<div class="nuiget-spinner"><svg></svg></div><div class="nuiget-skeleton-row"></div>';
        const spinner = document.querySelector('.nuiget-spinner')!;
        const animations = [{ playState: 'running', effect: { target: spinner }, animationName: 'nuiget-spin' }, { playState: 'finished', effect: { target: spinner }, animationName: 'nuiget-spin' }];
        (document as unknown as { getAnimations: () => unknown[] }).getAnimations = () => animations;
        try {
            const facts = new Function(RUNNING_ANIMATIONS)() as MotionFacts;
            // jsdom loads no stylesheet: the duration tokens resolve to nothing, and no element has an animation duration.
            expect(facts).toEqual({
                reduceMotion: true, mediaReduce: false, running: 1, groups: { '.nuiget-spinner nuiget-spin': 1 },
                body: { fast: null, normal: null, spin: null, progress: null },
                root: { fast: null, normal: null, spin: null, progress: null, easing: '', easingSpin: '' },
                loops: 2, timedLoops: 0,
            });
            expect(motionLines('main panel at open', facts)).toEqual({
                lines: ['[motion] DS-MOTION-2@main panel at open: body.vscode-reduce-motion set, 1 running (.nuiget-spinner nuiget-spin ×1); body durations fast unset, normal unset, spin unset, progress unset ms; loops 2, 0 timed (hard)'],
                failures: ['1 running animations', 'body durations not 0: fast, normal, spin, progress'],
            });
            // Durations in seconds or milliseconds, as the bundle writes them, are parsed, never compared as text.
            document.body.style.setProperty('--nuiget-duration-fast', '0s');
            document.body.style.setProperty('--nuiget-duration-normal', '0ms');
            document.body.style.setProperty('--nuiget-duration-spin', '.0s');
            document.body.style.setProperty('--nuiget-duration-progress', '0ms');
            (document.querySelector('.nuiget-skeleton-row') as HTMLElement).style.animationDuration = '0.9s';
            expect(new Function(RUNNING_ANIMATIONS)()).toMatchObject({ body: { fast: 0, normal: 0, spin: 0, progress: 0 }, timedLoops: 1 });
        } finally {
            delete (document as unknown as { getAnimations?: unknown }).getAnimations;
            document.body.classList.remove('vscode-reduce-motion');
            document.body.removeAttribute('style');
        }
        const zero = { fast: 0, normal: 0, spin: 0, progress: 0 };
        const still: MotionFacts = { reduceMotion: true, mediaReduce: false, running: 0, groups: {}, body: zero, root: { fast: 100, normal: 150, spin: 1500, progress: 4000, easing: 'ease-out', easingSpin: 'steps(30)' }, loops: 3, timedLoops: 0 };
        expect(motionLines('main-installed-loading', still)).toEqual({
            lines: ['[motion] DS-MOTION-2@main-installed-loading: body.vscode-reduce-motion set, 0 running; body durations fast 0, normal 0, spin 0, progress 0 ms; loops 3, 0 timed (hard)'],
            failures: [],
        });
        expect(motionLines('sidebar', { ...still, reduceMotion: false }).failures).toEqual(['body.vscode-reduce-motion absent']);
        expect(motionLines('sidebar', { ...still, body: { ...zero, normal: 150 } }).failures).toEqual(['body durations not 0: normal']);
        expect(motionLines('sidebar', { ...still, timedLoops: 1 }).failures).toEqual(['1 timed loops']);
        // DS-MOTION-1 on :root, once per run; the OS signal reduces :root too, so the line is not measurable then, and fails.
        expect(motionRootLines(still)).toEqual({ lines: ['[motion] DS-MOTION-1@:root: fast 100, normal 150, spin 1500, progress 4000 ms; easing ease-out, spin steps(30) (hard)'], failures: [] });
        expect(motionRootLines({ ...still, root: { ...still.root, normal: 200 } }).failures).toEqual(['DS-MOTION-1 durations or easings off']);
        expect(motionRootLines({ ...still, mediaReduce: true })).toEqual({
            lines: ['[motion] DS-MOTION-1@:root: not measurable (prefers-reduced-motion matches) (hard)'],
            failures: ['DS-MOTION-1 not measurable: prefers-reduced-motion matches'],
        });
        // UX-P5.9a: main-browse-provisional and sidebar-browse-provisional beside their revalidating siblings.
        // UX-P5.9b: main-browse-loading-kept and sidebar-browse-loading-kept beside their provisional siblings.
        expect(MOTION_STATES).toHaveLength(23);
    });

    it('reads DS-MOTION-1 on five elements with motion on, each loop running, never as 0 when absent (UX-P4.fix-8)', () => {
        const on: MotionOnFacts = {
            reduceMotion: false,
            mediaReduce: false,
            icon: { what: 'color', ms: 100 },
            chevron: { what: 'transform', ms: 150 },
            spinner: { what: 'nuiget-spin', ms: 1500 },
            stripe: { what: 'nuiget-progress-cross', ms: 4000 },
            skeleton: { what: 'nuiget-breathe', ms: MOTION_BREATHE_MS },
            running: { 'nuiget-spin': 1, 'nuiget-progress-cross': 1, 'nuiget-breathe': 3 },
        };
        expect(MOTION_BREATHE_MS).toBe(900);
        expect(motionOnLines('sidebar-installed-loading', on)).toEqual({
            lines: ['[motion] DS-MOTION-1@sidebar-installed-loading: motion on; icon button color 100, chevron transform 150, spinner nuiget-spin 1500, stripe nuiget-progress-cross 4000, skeleton nuiget-breathe 900 ms; running spin 1, stripe 1, breathe 3 (hard)'],
            failures: [],
        });
        expect(motionOnLines('s', { ...on, chevron: { what: 'transform', ms: 0 } }).failures).toEqual(['chevron 0 ms, expected 150']);
        expect(motionOnLines('s', { ...on, icon: { what: 'background-color', ms: 100 } }).failures).toEqual(['icon button background-color, expected color']);
        expect(motionOnLines('s', { ...on, stripe: null })).toMatchObject({ failures: ['stripe absent'] });
        expect(motionOnLines('s', { ...on, stripe: null }).lines[0]).toContain('stripe absent');
        expect(motionOnLines('s', { ...on, running: {} }).failures).toEqual(['no running nuiget-spin', 'no running nuiget-progress-cross', 'no running nuiget-breathe']);
        expect(motionOnLines('s', { ...on, reduceMotion: true })).toEqual({ lines: ['[motion] DS-MOTION-1@s: not measurable (body.vscode-reduce-motion set) (hard)'], failures: ['DS-MOTION-1@s not measurable: body.vscode-reduce-motion set'] });
        expect(motionOnLines('s', { ...on, mediaReduce: true })).toEqual({ lines: ['[motion] DS-MOTION-1@s: not measurable (prefers-reduced-motion matches) (hard)'], failures: ['DS-MOTION-1@s not measurable: prefers-reduced-motion matches'] });
        expect(motionOnLines('s', { ...on, spinner: { what: 'nuiget-spin', ms: null } })).toMatchObject({ failures: ['spinner unset ms, expected 1500'] });
        expect(motionOnLines('s', { ...on, spinner: { what: 'nuiget-spin', ms: null } }).lines[0]).toContain('spinner nuiget-spin unset');
    });

    it('reads the five elements\' computed durations in the page, in seconds or milliseconds, an absent one as null (UX-P4.fix-8)', () => {
        document.body.innerHTML = [
            '<div class="nuiget-sidebar-search"><button class="nuiget-icon-button" style="transition-property: color; transition-duration: 0.1s"></button></div>',
            '<div data-testid="section-header-installed"><span class="nuiget-section-chevron" style="transition-property: transform; transition-duration: 150ms"></span>',
            '<span class="nuiget-spinner"><svg style="animation-name: nuiget-spin; animation-duration: 1.5s"></svg></span></div>',
            '<div class="nuiget-skeleton-row" style="animation-name: nuiget-breathe; animation-duration: 0.9s, 2s"></div>',
        ].join('');
        const animations = [{ playState: 'running', animationName: 'nuiget-spin' }, { playState: 'running', animationName: 'nuiget-breathe' }, { playState: 'paused', animationName: 'nuiget-breathe' }];
        (document as unknown as { getAnimations: () => unknown[] }).getAnimations = () => animations;
        try {
            expect(new Function(MOTION_ON)()).toEqual({
                reduceMotion: false,
                mediaReduce: false,
                icon: { what: 'color', ms: 100 },
                chevron: { what: 'transform', ms: 150 },
                spinner: { what: 'nuiget-spin', ms: 1500 },
                // No progress bar in the page: absent, never read as 0.
                stripe: null,
                skeleton: { what: 'nuiget-breathe', ms: 900 },
                running: { 'nuiget-spin': 1, 'nuiget-breathe': 1 },
            });
        } finally {
            delete (document as unknown as { getAnimations?: unknown }).getAnimations;
            document.body.innerHTML = '';
        }
    });

    it('reads DS-STATE-5 after a single operation: no information notification naming its package, the live region said, every text read and cleared listed (UX-P4.7)', () => {
        expect(FEEDBACK_STATUS).toBe('hard');
        const install = { done: 'Installed' as const, packageId: 'NUnit' };
        expect(feedbackLines('main-search', install, { info: [], all: [] }, ['nUIget: Uninstalled 2 packages.'], 'Installed NUnit 5.0.0', { pending: 'P4.7' })).toEqual({
            lines: ['[feedback] DS-STATE-5@main-search: information notifications 0; read 0; cleared 1 before: "nUIget: Uninstalled 2 packages."; status-live "Installed NUnit 5.0.0" (pending P4.7)'],
            failures: [],
        });
        // Only the operation's own package counts; a bulk summary or another package's line is listed, not counted.
        const after = { info: ['nUIget: Installed NUnit 5.0.0 in TestProject.', 'nUIget: Installed Moq in 2 projects.'], all: ['nUIget: Installed NUnit 5.0.0 in TestProject.', 'nUIget: Installed Moq in 2 projects.', 'nUIget: Restore failed.'] };
        expect(feedbackLines('main-search', install, after, [], 'Installed NUnit 5.0.0', 'hard')).toEqual({
            lines: ['[feedback] DS-STATE-5@main-search: information notifications 1; read 3: "nUIget: Installed NUnit 5.0.0 in TestProject." | "nUIget: Installed Moq in 2 projects." | "nUIget: Restore failed."; cleared 0 before; status-live "Installed NUnit 5.0.0" (hard)'],
            failures: ['1 information notification naming NUnit'],
        });
        expect(feedbackLines('sidebar', { done: 'Uninstalled', packageId: 'Serilog' }, { info: [], all: [] }, [], '  ', 'hard').failures).toEqual(['status-live empty']);
        // The id is matched as text: a dotted id counts its own sentence and not one whose dot is another character.
        const json = { done: 'Updated' as const, packageId: 'Newtonsoft.Json' };
        expect(feedbackLines('s', json, { info: ['nUIget: Updated Newtonsoft.Json to 13.0.3 in App.'], all: [] }, [], 'x').failures).toEqual(['1 information notification naming Newtonsoft.Json']);
        expect(feedbackLines('s', json, { info: ['nUIget: Updated NewtonsoftXJson to 13.0.3 in App.'], all: [] }, [], 'x').failures).toEqual([]);
    });

    it('reads a held loading cell\'s live region: the four main first loads hard, the sidebar\'s Installed and Updates panes hard since P4.fix-9, the two first provisional lists hard since UX-P4.fix-23, the six Browse cells hard since UX-P5.9b (a11y-first-load-announced, UX-P4.6, UX-P4.fix-9, UX-P4.fix-23, UX-P5.9b)', () => {
        expect(Object.entries(LIVE_EXPECTED).filter(([, cell]) => cell.status === 'hard').map(([state]) => state)).toEqual(['main-installed-loading', 'main-updates-loading', 'main-details-loading', 'main-readme-loading', 'main-browse-loading', 'sidebar-installed-loading', 'sidebar-updates-loading', 'sidebar-browse-loading', 'main-browse-provisional', 'sidebar-browse-provisional', 'main-browse-loading-kept', 'sidebar-browse-loading-kept', 'main-installed-provisional', 'sidebar-installed-provisional']);
        // Nothing of the live region is pending or merely printed since UX-P5.9b.
        expect(Object.values(LIVE_EXPECTED).filter(cell => cell.status !== 'hard')).toEqual([]);
        expect(liveLines('main-installed-loading', 'Loading installed packages')).toEqual({ lines: ['[live] main-installed-loading: "Loading installed packages" (hard)'], failures: [] });
        expect(liveLines('main-updates-loading', 'Refreshed')).toEqual({ lines: ['[live] main-updates-loading: "Refreshed" (hard)'], failures: ['[live] main-updates-loading: "Refreshed", expected "Loading updates"'] });
        expect(liveLines('main-details-loading', null).failures).toEqual(['[live] main-details-loading: no live region, expected "Loading details"']);
        expect(liveLines('main-browse-loading', 'Searching')).toEqual({ lines: ['[live] main-browse-loading: "Searching" (hard)'], failures: [] });
        expect(liveLines('main-browse-loading-kept', '1 package found for "Serilog"').failures).toEqual(['[live] main-browse-loading-kept: "1 package found for "Serilog"", expected "Searching"']);
        expect(liveLines('sidebar-updates-loading', 'Loading installed packages')).toEqual({ lines: ['[live] sidebar-updates-loading: "Loading installed packages" (hard)'], failures: ['[live] sidebar-updates-loading: "Loading installed packages", expected "Loading updates"'] });
        expect(liveLines('sidebar-browse-loading', '')).toEqual({ lines: ['[live] sidebar-browse-loading: "" (hard)'], failures: ['[live] sidebar-browse-loading: "", expected "Searching"'] });
        expect(liveLines('main-installed-single', 'Loading installed packages')).toEqual({ lines: [], failures: [] });
        // The reading script, run against a page with the region.
        document.body.innerHTML = '<div data-testid="status-live" role="status">Loading details</div>';
        expect(new Function(READ_LIVE)()).toBe('Loading details');
        document.body.innerHTML = '';
        expect(new Function(READ_LIVE)()).toBeNull();
    });

    it('expects only tab stops that the screen\'s committed ARIA snapshot holds, or that KEYS_AWAITING_ARIA names for the item adopting the snapshot (UX-P0.24, UX-P2.1d)', () => {
        const statuses = trackerStatuses(fs.readFileSync(path.resolve(__dirname, '../../../docs/plans/STATUS-ux.md'), 'utf8'));
        const snapshotOf: Record<string, string> = { 'main-installed': 'main-installed-single', 'main-updates': 'main-updates', 'main-browse': 'main-browse-results', 'main-consolidate': 'main-consolidate', sidebar: 'sidebar-sections' };
        const stripped = (line: string): string => line.trim().replace(/ \[[^\]]*\]/, '');
        for (const [screen, expected] of Object.entries(KEYS_EXPECTED)) {
            const lines = (JSON.parse(fs.readFileSync(path.resolve(__dirname, '../ui/v2/aria', `${snapshotOf[screen]}.json`), 'utf8')) as { lines: string[] }).lines.map(stripped);
            const missing = (expected ?? []).filter(stop => !lines.includes(stop));
            const item = KEYS_AWAITING_ARIA[screen as keyof typeof KEYS_AWAITING_ARIA];
            if (item === undefined) {
                expect(missing, screen).toEqual([]);
            } else {
                expect(missing.length, screen).toBeGreaterThan(0);
                expect(statuses.get(item), item).toBeDefined();
                expect(statuses.get(item), item).not.toBe('done');
            }
        }
    });
    it('holds the contrast moments and the resolve pass hard, with no red line pending since UX-P4.6 fixed the hover moments (UX-P0.25, UX-P4.6)', () => {
        expect(CONTRAST_STATUS).toBe('hard');
        expect(CONTRAST_PENDING).toEqual([]);
        expect(MOMENTS).toEqual(['hover-main', 'readme', 'dialog', 'popup', 'hover-sidebar']);
    });

    it('resolves undecided contrast: a list that scrolls is scrolled and restored, text in a layer is measured on the layer\'s background (UX-P0.25)', async () => {
        document.body.innerHTML = `
            <main style="background-color: rgb(31, 31, 31)">
              <div class="list" style="overflow-y: auto"><span id="row" style="color: rgb(204, 204, 204)">Serilog</span></div>
              <div role="dialog" aria-label="Uninstall" style="background-color: rgb(37, 37, 38)"><p id="text" style="color: rgb(150, 150, 150)">From App:</p></div>
            </main>`;
        const list = document.querySelector<HTMLElement>('.list')!;
        let top = 50;
        const seen: number[] = [];
        Object.defineProperties(list, {
            scrollHeight: { value: 300 }, clientHeight: { value: 100 },
            scrollTop: { get: () => top, set: (value: number) => { top = value; seen.push(value); } },
        });
        const answer = JSON.parse(await runAsync(RESOLVE_CONTRAST, ['#row', '#text', '#gone'], LAYER_SELECTOR)) as Resolved;
        expect(answer.error).toBeUndefined();
        // Every step of the container, then back where it was.
        expect(seen).toEqual([0, 100, 200, 50]);
        expect(top).toBe(50);
        expect(answer.unresolved).toEqual(['#gone']);
        const byTarget = Object.fromEntries(answer.pairs.map(pair => [pair.target, pair]));
        expect(byTarget['#row']).toMatchObject({ color: 'rgb(204, 204, 204)', backgrounds: ['rgb(31, 31, 31)'], layer: false });
        expect(byTarget['#text']).toMatchObject({ color: 'rgb(150, 150, 150)', backgrounds: ['rgb(37, 37, 38)'], layer: true });
    });

    it('hands the resolve pass the contrast axe left undecided, the details pane included, and scoped to a layer (UX-P0.25, UX-P3.4)', async () => {
        const text = 'style="color: rgb(150, 150, 150); background-color: rgb(31, 31, 31)"';
        // Axe on jsdom leaves the first text of a context undecided (no layout): enough to see what each script passes on.
        document.body.innerHTML = `<main><div data-testid="package-details-panel"><p id="in" ${text}>README</p></div></main>`;
        expect((JSON.parse(await runAsync(RUN_FULL_AXE, [], 8, [])) as FullAxe).undecidedContrast).toEqual(['#in']);
        const page = JSON.parse(await runAsync(RUN_CONTRAST, null)) as ContrastRun;
        expect(page).toMatchObject({ undecided: ['#in'], passes: 0 });
        expect(page.error).toBeUndefined();
        document.body.innerHTML = `<main><p id="out" ${text}>Serilog</p><div id="pop" role="listbox"><p id="suggestion" ${text}>Serilog.Sinks</p></div></main>`;
        expect((JSON.parse(await runAsync(RUN_FULL_AXE, [], 8, [])) as FullAxe).undecidedContrast).toEqual(['#out']);
        expect((JSON.parse(await runAsync(RUN_CONTRAST, '#pop')) as ContrastRun).undecided).toEqual(['#suggestion']);
    });

    it('picks the texts an open layer covers: outside it, their box meeting its box (UX-P0.25)', () => {
        document.body.innerHTML = '<div id="pop"><span id="own">Serilog</span></div><span id="under">Newtonsoft.Json</span><span id="beside">13.0.2</span>';
        const box = (left: number, top: number, width: number, height: number) => () => ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
        document.querySelector('#pop')!.getBoundingClientRect = box(10, 30, 300, 120);
        document.querySelector('#under')!.getBoundingClientRect = box(20, 60, 100, 18);
        document.querySelector('#beside')!.getBoundingClientRect = box(320, 60, 40, 18);
        const under = (...args: unknown[]): string[] => new Function(TEXTS_UNDER)(...args) as string[];
        expect(under('#pop', ['#own', '#under', '#beside', '#gone', '['])).toEqual(['#under']);
        expect(under('#closed', ['#under'])).toEqual([]);
    });

    it('measures a pair over its composited backgrounds and judges the resolve pass, hard or pending (UX-P0.25)', () => {
        const pair = (target: string, color: string, backgrounds: string[]): ContrastPair => ({ target, color, backgrounds, fontPx: 13, weight: 400, layer: false });
        expect(pairContrast(pair('#a', 'rgb(204, 204, 204)', ['rgb(31, 31, 31)']))?.ratio).toBeCloseTo(10.26, 1);
        // A translucent hover band over the editor: composited before the text is measured.
        const hovered = pairContrast(pair('#b', 'rgb(157, 157, 157)', ['rgba(255, 255, 255, 0.1)', 'rgb(31, 31, 31)']));
        expect(hovered?.threshold).toBe(4.5);
        expect(hovered!.ratio).toBeLessThan(pairContrast(pair('#b', 'rgb(157, 157, 157)', ['rgb(31, 31, 31)']))!.ratio);
        expect(pairContrast(pair('#c', 'rgb(0, 0, 0)', []))).toBeNull();
        const resolved: Resolved = { targets: 4, decided: 1, violations: [], pairs: [pair('#a', 'rgb(204, 204, 204)', ['rgb(31, 31, 31)']), pair('#d', 'rgb(100, 100, 100)', ['rgb(31, 31, 31)'])], unresolved: ['#e'] };
        const hard = resolvedLines('main-installed-single', 'dark-modern', resolved, 'hard', []);
        expect(hard.lines[0]).toBe('[contrast] main-installed-single: 4 undecided: 1 decided by scrolling, 0 violations, 2 measured as pairs, 1 below, 1 unresolved (hard)');
        expect(hard.failures).toEqual(['pairs below threshold ×1', 'unresolved ×1']);
        const owned = resolvedLines('main-installed-single', 'dark-modern', resolved, 'hard', [{ where: 'main-installed-single', theme: 'dark-modern', rule: 'pair', item: 'P4.6' }]);
        expect(owned.failures).toEqual(['unresolved ×1']);
        expect(owned.lines.find(line => line.includes('pairs below'))).toMatch(/\(pending P4\.6\)$/);
    });

    it('reports a theme pass moment: its violations, its pairs, and a moment that decided nothing or could not be measured (UX-P0.25)', () => {
        const facts = { violations: [{ rule: 'color-contrast' as const, count: 2, sample: '.a, .b' }], passes: 12 };
        expect(momentLines('hover-main', 'light-2026', facts, 'hard', [])).toEqual({
            lines: ['[contrast] hover-main@light-2026: 12 nodes passed, 2 violations, 0 pairs measured (hard)', '[contrast] hover-main@light-2026: violation color-contrast ×2: .a, .b (hard)'],
            failures: ['hover-main@light-2026 color-contrast ×2'],
        });
        expect(momentLines('hover-main', 'light-2026', facts, 'hard', [{ where: 'hover-main', theme: 'light-2026', rule: 'color-contrast', item: 'P4.6' }]).failures).toEqual([]);
        // Axe's check messages follow the sample, as the full run's lines carry them.
        expect(momentLines('hover-sidebar', 'dark-modern', { violations: [], passes: 15, acceptedTargets: 1 }, 'hard', []).lines[0]).toBe('[contrast] hover-sidebar@dark-modern: 15 nodes passed, 0 violations, 0 pairs measured, accepted target-size 1 on .nuiget-icon-button, .nuiget-section-toggle, .nuiget-row-group, .nuiget-row-option--compact, .nuiget-row-message (hard)');
        const withReasons = { violations: [{ rule: 'target-size' as const, count: 3, sample: 'li:nth-child(2) > a', reasons: [{ text: 'Target has insufficient size (16px by 16px, should be at least 24px by 24px)', count: 3 }] }], passes: 5 };
        expect(momentLines('readme', 'dark-modern', withReasons, 'hard', [{ where: 'readme', theme: 'dark-modern', rule: 'target-size', item: 'P3.4' }]).lines[1])
            .toBe('[contrast] readme@dark-modern: violation target-size ×3: li:nth-child(2) > a; "Target has insufficient size (16px by 16px, should be at least 24px by 24px)" ×3 (pending P3.4)');
        expect(momentLines('popup', 'dark-modern', { violations: [], passes: 0 }, 'hard', []).failures).toEqual(['popup@dark-modern decided nothing']);
        // A resolve pass that failed keeps its line: the moment's summary does not stand in for it.
        const failed = momentLines('popup', 'dark-modern', { violations: [], passes: 3, resolved: { targets: 2, decided: 0, violations: [], pairs: [], unresolved: ['#a', '#b'], error: 'script timeout' } }, { pending: 'P0.25' }, []);
        expect(failed.lines).toEqual(['[contrast] popup@dark-modern: 3 nodes passed, 0 violations, 0 pairs measured (pending P0.25)', '[contrast] popup@dark-modern: the resolve pass failed: script timeout (pending P0.25)']);
        expect(failed.failures).toEqual(['popup@dark-modern resolve pass failed: script timeout']);
        expect(momentLines('readme', 'dark-modern', { violations: [], passes: 0, notMeasurable: 'the README did not load (readme-empty)' }, { pending: 'P0.25' }, [])).toEqual({
            lines: ['[contrast] readme@dark-modern: not measurable (the README did not load (readme-empty)) (pending P0.25)'], failures: ['readme@dark-modern not measurable'],
        });
    });

    it('lets the resolve pass stand in for the contrast axe left undecided (UX-P0.25, UX-P3.4)', () => {
        const undecided = { violations: [], incomplete: [rule('color-contrast', [{ target: '#r' }], 21)], passes: 40, inapplicable: 50 };
        expect(axeLines('main-installed-single', 'main', undecided, 'hard', [], [], { unresolved: 0 })).toEqual({
            lines: [
                '[axe] main-installed-single: 0 violations, 1 incomplete, 0 accepted-as-design, 40 rules passed, 50 inapplicable (a11y-full-axe-real-page, hard)',
                '[axe] main-installed-single: color-contrast left 21 undecided, all decided by the resolve pass ([contrast] lines)',
            ],
            failures: [],
        });
        expect(axeLines('main-installed-single', 'main', undecided, 'hard', [], [], { unresolved: 1 }).failures).toEqual(['incomplete color-contrast ×21']);
    });
});
