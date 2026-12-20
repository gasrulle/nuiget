// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COLLECT_LAYOUT, type Layout, type LookMeasure, MEASURE_LOOK, MEASURE_WIDGETS, RAMP, TOLERANCES, type WidgetMeasure } from '../ui/v2/measure';

/**
 * UX-P0.10 and UX-P0.11: the in-page collector of `src/test/ui/v2/measure.ts` on a page with stubbed geometry. jsdom
 * has no layout: an element's rectangle is its `data-rect` ("left,top,right,bottom") and a text node's is its parent's
 * `data-text`. Computed styles come from jsdom's cascade of the page's `<style>`, so every rule the collector reads is
 * declared. The geometry in Chromium is proved by the UI job's `[measure]` lines; this test holds the logic on every push.
 */
type Rect = { left: number; top: number; right: number; bottom: number; width: number; height: number; x: number; y: number };
const rect = (spec: string | undefined): Rect => {
    const [left, top, right, bottom] = (spec ?? '0,0,0,0').split(',').map(Number);
    return { left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top };
};

const STYLE = `
button { background-color: rgba(0, 0, 0, 0); }
.nuiget-button { border: 1px solid rgba(0, 0, 0, 0); background-color: rgb(14, 99, 156); font-size: 13px; padding: 0 12px; }
.nuiget-section-toggle { border: 0; background-color: rgba(0, 0, 0, 0); }
.nuiget-badge { font-size: 11px; padding: 0 4px; }
.nuiget-list { overflow-y: auto; }
.nuiget-section-header { padding: 0 16px; }
.nuiget-row-name { text-overflow: ellipsis; }
`;

const PAGE = `
<main data-testid="nuiget-app" data-rect="0,0,600,700">
  <header data-testid="main-header" data-rect="0,0,600,40"><h1 class="nuiget-main-title" data-rect="16,8,200,32" data-text="16,8,120,32">NuGet</h1></header>
  <div data-testid="tab-bar" data-rect="0,40,600,70"><span data-rect="16,45,80,65" data-text="16,45,70,65">Installed</span><span class="nuiget-badge" data-rect="72,46,87,64" data-text="74,47,85,63">15</span></div>
  <div class="nuiget-list" data-rect="0,70,600,500">
    <div role="toolbar" data-testid="installed-toolbar" data-rect="0,70,600,104">
      <button class="nuiget-button" data-testid="select-all-button" data-rect="16,74,100,100" data-text="29,76,87,98">Select all</button>
      <button class="nuiget-button" data-testid="uninstall-selected-button" data-rect="400,74,594,100" data-text="413,76,581,98">Uninstall selected (0)</button>
    </div>
    <div class="nuiget-section-header" data-testid="section-box-direct" data-variant="group" data-rect="0,110,600,132">
      <h2 data-rect="16,110,584,132"><button class="nuiget-section-toggle" aria-controls="direct-content" data-rect="16,110,584,132">
        <svg data-rect="16,113,32,129"></svg><span class="nuiget-section-title" data-rect="36,113,80,129" data-text="36,113,80,129">Direct</span>
        <span class="nuiget-visually-hidden" data-rect="0,0,1,1" data-text="0,0,900,20">a hidden description</span>
      </button></h2>
    </div>
    <div id="direct-content" data-testid="installed-list" class="nuiget-listbox" role="listbox" data-rect="0,136,590,300">
      <div class="nuiget-row nuiget-row--comfortable" data-row-kind="group" data-rect="0,136,600,158"></div>
      <div class="nuiget-row nuiget-row--comfortable" data-rect="0,136,600,214"><div class="nuiget-row-option" role="option" aria-selected="true" data-rect="0,136,600,213">
        <span class="nuiget-row-check" data-rect="16,167,32,183"></span><span class="nuiget-row-icon" data-rect="40,159,72,191"></span>
        <span class="nuiget-row-name" data-rect="80,150,200,166" data-text="80,150,200,166">Serilog</span>
        <span class="nuiget-badge" data-rect="210,150,240,166" data-text="212,151,238,165">CPM<span class="nuiget-visually-hidden">Central</span></span>
        <span class="nuiget-row-version" data-rect="80,170,120,184" data-text="80,170,120,184">3.1.1</span>
        <span class="nuiget-row-authors" data-rect="80,190,200,204" data-text="80,190,200,204">Serilog Contributors</span>
      </div><div class="nuiget-row-actions" data-rect="560,160,594,190"><button class="nuiget-icon-button" data-rect="566,163,590,187"></button></div></div>
      <div class="nuiget-row nuiget-row--comfortable" data-rect="0,214,600,292"><div class="nuiget-row-option" role="option" data-rect="0,214,600,291">
        <span class="nuiget-row-check" data-rect="16,245,32,261"></span><span class="nuiget-row-icon" data-rect="40,237,72,269"></span>
        <span class="nuiget-row-name" data-rect="80,228,200,244" data-text="80,228,200,244">Moq</span>
      </div></div>
    </div>
    <div class="nuiget-section-header" data-testid="section-box-transitive" data-variant="group" data-rect="0,300,600,322">
      <h2 data-rect="16,300,540,322"><button class="nuiget-section-toggle" aria-controls="transitive-content" data-rect="16,300,540,322">
        <span class="nuiget-section-title" data-rect="36,303,180,319" data-text="36,303,180,319">Transitive packages</span>
      </button></h2>
      <div class="nuiget-section-actions" data-rect="540,303,598,319"><span class="nuiget-badge" data-rect="560,304,598,318"><span aria-hidden="true" data-rect="562,305,596,317" data-text="562,305,596,317">provisional</span><span class="nuiget-visually-hidden">Versions come from the project file</span></span></div>
    </div>
  </div>
  <div data-testid="package-details-panel" data-rect="600,70,900,700">
    <div role="tablist" data-rect="600,70,900,100" data-text="620,75,700,95">Details</div>
    <button class="nuiget-button" data-testid="uninstall-button" data-rect="800,110,880,134" data-text="813,112,867,132">Uninstall</button>
    <button class="nuiget-button" data-testid="install-update-button" data-rect="800,140,880,164" data-text="813,142,867,162">Update</button>
  </div>
</main>`;

const collect = (rootTestId = 'nuiget-app'): Layout =>
    new Function(COLLECT_LAYOUT).apply(null, [rootTestId, RAMP, TOLERANCES.gapMembership, TOLERANCES.containment]) as Layout;

describe('the in-page collector on stubbed geometry (UX-P0.10, UX-P0.11)', () => {
    const saved = {
        rect: Element.prototype.getBoundingClientRect,
        select: Range.prototype.selectNodeContents,
        rects: Range.prototype.getClientRects,
        style: window.getComputedStyle,
    };

    beforeEach(() => {
        document.head.innerHTML = `<style>${STYLE}</style>`;
        document.body.innerHTML = PAGE;
        Element.prototype.getBoundingClientRect = function (this: Element) {
            return rect((this as HTMLElement).dataset?.rect) as DOMRect;
        };
        Range.prototype.selectNodeContents = function (this: Range & { node?: Node }, node: Node) {
            this.node = node;
        };
        Range.prototype.getClientRects = function (this: Range & { node?: Node }) {
            if (this.node === undefined) {
                // A range set by setStart/setEnd (UX-P4.fix-14): its text's rects from the list item's `data-pieces` map.
                const item = this.startContainer.parentElement?.closest('li');
                const pieces = item?.dataset.pieces === undefined ? {} : JSON.parse(item.dataset.pieces) as Record<string, string>;
                const found = pieces[this.toString()];
                return (found === undefined ? [] : found.split('|').map(entry => rect(entry))) as unknown as DOMRectList;
            }
            const text = this.node?.parentElement?.dataset.text;
            return (text === undefined ? [] : [rect(text)]) as unknown as DOMRectList;
        };
        // jsdom implements no pseudo-element styles; the element's own style stands in (no ::after widens a target).
        window.getComputedStyle = (element: Element) => saved.style.call(window, element);
    });

    afterEach(() => {
        Element.prototype.getBoundingClientRect = saved.rect;
        Range.prototype.selectNodeContents = saved.select;
        Range.prototype.getClientRects = saved.rects;
        window.getComputedStyle = saved.style;
        document.head.innerHTML = '';
        document.body.innerHTML = '';
    });

    it('a hidden icon leaves its row\'s check box measurable (PF-3b, DS-ROW-6, UX-P2.2)', () => {
        const before = collect().centring[0];
        expect(before.check).toEqual(expect.any(Number));
        expect(before.icon).toEqual(expect.any(Number));
        (document.querySelector('.nuiget-row-option .nuiget-row-icon') as HTMLElement).setAttribute('data-rect', '40,159,40,159');
        const after = collect().centring[0];
        expect(after.check).toEqual(expect.any(Number));
        expect(after.icon).toBeUndefined();
    });

    it('a badge past the end of its line counts as clipped; a whole one does not (DS-ROW-5, UX-P2.2)', () => {
        const name = document.querySelector('.nuiget-row-option .nuiget-row-name') as HTMLElement;
        const badge = document.querySelector('.nuiget-row-option .nuiget-badge') as HTMLElement;
        const line = document.createElement('span');
        line.className = 'nuiget-row-line';
        line.setAttribute('data-rect', '80,150,240,166');
        name.before(line);
        line.append(name, badge);
        expect(collect().rows[0].badgesClipped).toBe(0);
        line.setAttribute('data-rect', '80,150,230,166');
        expect(collect().rows[0].badgesClipped).toBe(1);
    });

    it('a badge a comfortable slot wraps below its clipped line is dropped, not drawn; one the slot cuts is clipped (DS-ROW-5, DS-ROW-6, UX-P5.fix-47)', () => {
        const name = document.querySelector('.nuiget-row-option .nuiget-row-name') as HTMLElement;
        const first = document.querySelector('.nuiget-row-option .nuiget-badge') as HTMLElement;
        const line = document.createElement('span');
        line.className = 'nuiget-row-line';
        line.setAttribute('data-rect', '80,150,300,166');
        const slot = document.createElement('span');
        slot.className = 'nuiget-row-badges';
        // The product's slot is `overflow: clip`, which jsdom does not parse; the collector reads any overflow but `visible` alike.
        slot.style.overflowX = 'hidden';
        slot.style.overflowY = 'hidden';
        slot.setAttribute('data-rect', '210,150,240,166');
        const second = document.createElement('span');
        second.className = 'nuiget-badge nuiget-badge--severity-error';
        second.textContent = 'High';
        second.setAttribute('data-rect', '210,168,240,184');
        name.before(line);
        line.append(name, slot);
        slot.append(first, second);

        const wrapped = collect().rows[0];
        expect(wrapped).toMatchObject({ badgesDropped: 1, severityDropped: 1, badgesClipped: 0, badgesShown: 1, badgeMax: 30 });

        second.setAttribute('data-rect', '230,150,260,166');
        expect(collect().rows[0]).toMatchObject({ badgesDropped: 0, severityDropped: 0, badgesClipped: 1 });

        second.setAttribute('data-rect', '240,150,270,166');
        expect(collect().rows[0]).toMatchObject({ badgesDropped: 1, severityDropped: 1, badgesClipped: 0 });

        // Follow-up 3: a first badge wider than the slot's maximum widens the slot (min-content) and is never clipped.
        slot.setAttribute('data-rect', '210,150,290,166');
        first.setAttribute('data-rect', '210,150,290,166');
        second.setAttribute('data-rect', '210,168,250,184');
        expect(collect().rows[0]).toMatchObject({ badgesDropped: 1, badgesClipped: 0, badgeMax: 80 });
        // The slot wider than the line less the floor and the 8 before it reads as a wide badge (follow-up 3), whichever badge widens it.
        const option = document.querySelector('.nuiget-row-option') as HTMLElement;
        option.style.setProperty('--nuiget-row-name-floor', '36px');
        line.setAttribute('data-rect', '80,150,200,166');
        expect(collect().rows[0]).toMatchObject({ wideBadge: true });
        slot.setAttribute('data-rect', '210,150,250,166');
        first.setAttribute('data-rect', '210,150,250,166');
        expect(collect().rows[0]).toMatchObject({ wideBadge: false });

        // DS-ROW-1 reads the drawn pills in drawn order: a severity led by `order` comes first, a dropped badge not at all.
        first.setAttribute('data-rect', '244,150,270,166');
        second.setAttribute('data-rect', '210,150,240,166');
        slot.setAttribute('data-rect', '210,150,270,166');
        const third = document.createElement('span');
        third.className = 'nuiget-badge';
        third.setAttribute('data-rect', '210,168,240,184');
        slot.append(third);
        const drawnOrder = collect();
        expect(drawnOrder.rows[0]).toMatchObject({ badgesDropped: 1 });
        expect(drawnOrder.endOfP0.rows.find(row => row.badgeGaps !== undefined)?.badgeGaps).toEqual({ name: 10, pills: [4] });
    });

    it('reads each icon slot for DS-ICON-3 fallback: an img, the package tile with its glyph, an empty slot (UX-P7.4d)', () => {
        const [serilog, moq] = [...document.querySelectorAll('.nuiget-row-option .nuiget-row-icon')] as HTMLElement[];
        expect(collect().endOfP0.rows.map(row => row.icon?.slot.kind)).toEqual(['empty', 'empty']);
        serilog.innerHTML = '<img src="data:image/png;base64,AAAA" data-rect="40,159,72,191">';
        moq.innerHTML = '<span class="nuiget-row-icon-tile" data-rect="40,237,72,269"><svg data-codicon="package" data-rect="47,244,65,262"></svg></span>';
        const [own, tile] = collect().endOfP0.rows.map(row => row.icon?.slot);
        expect(own).toEqual({ kind: 'img', emptySrc: false, size: { w: 32, h: 32 } });
        expect(tile).toMatchObject({ kind: 'tile', emptySrc: false, size: { w: 32, h: 32 }, tile: { w: 32, h: 32, left: 0, top: 0 } });
        expect(tile?.glyph).toMatchObject({ codicon: 'package', count: 1, w: 18, h: 18, dx: 0, dy: 0, outline: expect.any(String) });
        // An img without a src, two children, or a child of neither form.
        serilog.innerHTML = '<img data-rect="40,159,72,191">';
        moq.innerHTML = '<img src="data:x"><span class="nuiget-row-icon-tile"></span>';
        expect(collect().endOfP0.rows.map(row => row.icon?.slot)).toEqual([
            { kind: 'img', emptySrc: true, size: { w: 32, h: 32 } },
            { kind: 'both', emptySrc: false, size: { w: 32, h: 32 } },
        ]);
        moq.innerHTML = '<svg data-codicon="package"></svg>';
        expect(collect().endOfP0.rows[1].icon?.slot.kind).toBe('both');
    });

    it('reads the row facts of DS-COLOR-2, DS-DIVIDER-1, DS-RADIUS-2 and DS-COLOR-5 (UX-P2.2b)', () => {
        // jsdom does not resolve var(): the probe's colour stays the declaration, which is what these facts compare.
        const focusBorder = 'var(--vscode-focusBorder, transparent)';
        const option = document.querySelector('.nuiget-row-option') as HTMLElement;
        const row = option.closest('.nuiget-row') as HTMLElement;
        const base = collect().endOfP0;
        expect(base.listSelection.active).toBe('var(--vscode-list-activeSelectionBackground, transparent)');
        expect(base.rows[0]).toMatchObject({ lineWidth: 0, focusPainted: 0, multi: false, listFocused: false });
        row.style.borderBottomWidth = '1px';
        row.style.borderBottomStyle = 'solid';
        option.style.setProperty('background-color', focusBorder);
        const painted = collect().endOfP0;
        expect(painted.rows[0].lineWidth).toBe(1);
        expect(painted.rows[0].focusPainted).toBeGreaterThan(0);
        option.tabIndex = 0;
        option.focus();
        const focused = collect().endOfP0;
        expect(focused.rows[0].focusPainted).toBe(0);
        expect(focused.rows[0].listFocused).toBe(true);
        option.blur();
    });

    it('counts only focus paint as DS-COLOR-5 paint, never a role that shares focusBorder\'s colour (UX-P2.fix-1)', () => {
        const focusBorder = 'var(--vscode-focusBorder, transparent)';
        const option = document.querySelector('.nuiget-row-option') as HTMLElement;
        const painted = () => collect().endOfP0.rows[0].focusPainted;
        const add = (tag: string, className: string, rectSpec = '90,150,110,166') => {
            const el = document.createElement(tag);
            el.className = className;
            el.setAttribute('data-rect', rectSpec);
            option.append(el);
            return el;
        };
        expect(painted()).toBe(0);
        // A fill by role: badge, text button, icon button and link keep their own background whatever its colour.
        for (const [tag, className] of [['span', 'nuiget-badge'], ['button', 'nuiget-button'], ['button', 'nuiget-icon-button'], ['a', '']]) {
            const el = add(tag, className);
            el.style.setProperty('background-color', focusBorder);
            expect(painted(), `${tag}.${className} background`).toBe(0);
            el.remove();
        }
        // A line by role: the badge's box and the row's check mark keep their own border.
        for (const className of ['nuiget-badge', 'nuiget-row-check']) {
            const el = add('span', className);
            el.style.setProperty('border-top-width', '1px');
            el.style.setProperty('border-top-style', 'solid');
            el.style.setProperty('border-top-color', focusBorder);
            expect(painted(), `${className} border`).toBe(0);
            el.remove();
        }
        // A border with no role of its own counts: the exclusion above is the role's, not the line's.
        const lined = add('span', 'nuiget-row-meta');
        lined.style.setProperty('border-top-width', '1px');
        lined.style.setProperty('border-top-style', 'solid');
        lined.style.setProperty('border-top-color', focusBorder);
        expect(painted()).toBe(1);
        lined.remove();
        // DS-FOCUS-4's hover and selection outlines are dashed and dotted; only a solid outline is a focus ring.
        option.style.setProperty('outline-width', '1px');
        option.style.setProperty('outline-color', focusBorder);
        for (const outlineStyle of ['dashed', 'dotted']) {
            option.style.setProperty('outline-style', outlineStyle);
            expect(painted(), `${outlineStyle} outline`).toBe(0);
        }
        option.style.setProperty('outline-style', 'solid');
        expect(painted()).toBe(1);
        for (const name of ['outline-width', 'outline-color', 'outline-style']) {
            option.style.removeProperty(name);
        }
        // The same paint on an element with no role of its own still counts.
        const plain = add('span', 'nuiget-row-meta');
        plain.style.setProperty('background-color', focusBorder);
        expect(painted()).toBe(1);
        plain.remove();
    });

    it('reads a disabled button and the check mark of a current row; a mark that cannot join stays out (UX-P2.3)', () => {
        const row = document.querySelector('.nuiget-row-option') as HTMLElement;
        const check = row.querySelector('.nuiget-row-check') as HTMLElement;
        const button = document.createElement('button');
        button.className = 'nuiget-button';
        button.disabled = true;
        button.style.opacity = '0.4';
        button.setAttribute('data-rect', '16,80,100,106');
        (document.querySelector('[data-testid="nuiget-app"]') as HTMLElement).append(button);
        expect(collect().heights.buttons.at(-1)).toMatchObject({ disabled: true, opacity: '0.4', secondary: false, hovered: false });
        button.classList.add('nuiget-button--secondary');
        expect(collect().heights.buttons.at(-1)).toMatchObject({ secondary: true });
        const matches = button.matches.bind(button);
        Object.defineProperty(button, 'matches', { value: (selector: string) => selector === ':hover' || matches(selector) });
        expect(collect().heights.buttons.at(-1)).toMatchObject({ hovered: true, secondary: true });
        expect(Object.keys(collect().endOfP0.buttonSecondary)).toEqual(['hover', 'rest']);
        expect(collect().endOfP0.rows[0].check).toEqual(expect.objectContaining({ fill: expect.any(String), border: expect.any(String) }));
        row.setAttribute('aria-selected', 'false');
        row.setAttribute('aria-current', 'true');
        const marks = () => collect().heights.checkBoxes.filter(box => box.selected !== undefined).length;
        expect(marks()).toBe(1);
        check.classList.add('nuiget-row-check--off');
        expect(marks()).toBe(0);
        expect(collect().heights.checkBoxes.filter(box => box.off === true)).toHaveLength(1);
        expect(collect().endOfP0.rows[0]).toMatchObject({ check: undefined, checkOff: true });
    });

    it('reads a glyph button of a list toolbar against its tab container: glyph box, centre, label and name (DS-OVERFLOW-3, UX-P3.fix-12)', () => {
        const holder = document.querySelector('.nuiget-list') as HTMLElement;
        holder.classList.add('nuiget-tabs');
        holder.style.paddingLeft = '16px';
        holder.style.paddingRight = '16px';
        const width = (pane: number) => Object.defineProperty(holder, 'clientWidth', { configurable: true, value: pane + 32 });
        const button = document.querySelector('[data-testid="select-all-button"]') as HTMLElement;
        button.setAttribute('data-rect', '16,74,50,100');
        button.innerHTML = '<span class="nuiget-button-icon" aria-hidden="true" data-rect="25,79,41,95"><svg data-rect="25,79,41,95"></svg></span><span class="nuiget-button-label" data-rect="33,87,34,88">Select All</span>';
        const read = () => collect().endOfP0.controlsOut.find(entry => entry.container === 'toolbars')?.collapsible;
        width(170);
        expect(read()).toEqual([{ pane: 170, glyph: { w: 16, h: 16, inside: true, dx: 0, dy: 0, dxRaw: 0, dyRaw: 0 }, labelShown: false, name: 'Select All', secondary: false }]);
        // Above the breakpoint the glyph is not displayed and the label has its box.
        width(400);
        (button.querySelector('.nuiget-button-icon') as HTMLElement).style.display = 'none';
        (button.querySelector('.nuiget-button-label') as HTMLElement).setAttribute('data-rect', '29,76,87,98');
        expect(read()).toEqual([{ pane: 400, glyph: undefined, labelShown: true, name: 'Select All', secondary: false }]);
        // A label hidden outright takes the name with it: the glyph is aria-hidden.
        (button.querySelector('.nuiget-button-label') as HTMLElement).style.display = 'none';
        expect(read()).toEqual([{ pane: 400, glyph: undefined, labelShown: false, name: '', secondary: false }]);
    });

    it('reads the tab strip\'s badges and cut labels against its tab container (DS-OVERFLOW-3, UX-P3.fix-13)', () => {
        const holder = document.querySelector('[data-testid="nuiget-app"]') as HTMLElement;
        holder.classList.add('nuiget-tabs');
        Object.defineProperty(holder, 'clientWidth', { configurable: true, value: 170 });
        const bar = document.querySelector('[data-testid="tab-bar"]') as HTMLElement;
        bar.innerHTML = '<button role="tab" class="nuiget-tab" data-rect="6,45,80,70"><span class="nuiget-tab-label" data-rect="16,45,40,65">Installed</span> <span class="nuiget-tab-count" data-rect="42,46,43,47"><span class="nuiget-badge nuiget-badge--count">15</span></span> <span class="nuiget-tab-badge" data-rect="44,46,45,47"><span class="nuiget-badge nuiget-badge--count">1</span></span></button>';
        const label = bar.querySelector('.nuiget-tab-label') as HTMLElement;
        Object.defineProperty(label, 'scrollWidth', { configurable: true, value: 52 });
        Object.defineProperty(label, 'clientWidth', { configurable: true, value: 24 });
        const read = () => collect().endOfP0.controlsOut.find(entry => entry.container === 'tabs')?.tabBadges;
        // UX-P5.fix-31: also the tabs, the width needed for no cut label (the tab's 74 plus its label's cut 28) and the per-tab widths.
        expect(read()).toEqual({ pane: 170, badges: [{ w: 1, h: 1 }, { w: 1, h: 1 }], labelsCut: 1, tabs: 1, need: 102, perTab: [{ label: 52, badges: [1, 1] }] });
        (bar.querySelector('.nuiget-tab-count') as HTMLElement).setAttribute('data-rect', '42,46,60,64');
        expect(read()?.badges[0]).toEqual({ w: 18, h: 18 });
        expect(collect().endOfP0.controlsOut.find(entry => entry.container === 'toolbars')?.tabBadges).toBeUndefined();
    });

    it('leaves a badge in a clipped tab span out of the badge sizes; a shown one stays (DS-HEIGHT-10, UX-P3.fix-13)', () => {
        const bar = document.querySelector('[data-testid="tab-bar"]') as HTMLElement;
        bar.innerHTML = '<button role="tab" class="nuiget-tab" data-rect="6,45,120,70"><span class="nuiget-tab-label" data-rect="16,45,70,65">Installed</span> <span class="nuiget-tab-count" data-rect="72,46,73,47"><span class="nuiget-badge nuiget-badge--count" data-rect="72,46,91,65" data-text="76,48,87,63">15</span></span></button>';
        const sizes = () => collect().heights.badges.map(badge => [badge.width, badge.height]);
        expect(sizes()).not.toContainEqual([19, 19]);
        (bar.querySelector('.nuiget-tab-count') as HTMLElement).setAttribute('data-rect', '72,46,91,65');
        expect(sizes()).toContainEqual([19, 19]);
    });

    it('reads a severity badge as toned and its glyph as a box (DS-HC-1, DS-HEIGHT-10, UX-P5.1b)', () => {
        const bar = document.querySelector('[data-testid="tab-bar"]') as HTMLElement;
        bar.insertAdjacentHTML('beforeend', '<span class="nuiget-badge nuiget-badge--label nuiget-badge--severity-error" data-rect="200,46,252,66"><span aria-hidden="true"><svg class="nuiget-badge-icon" data-rect="207,51,217,61"></svg>Critical</span></span>');
        const severity = collect().heights.badges.find(badge => badge.glyph !== undefined);
        expect(severity).toMatchObject({ count: false, toned: true, width: 52, height: 20, glyph: { width: 10, height: 10 } });
        // Only the severity badge carries a glyph; the stub's other badges read without one.
        expect(collect().heights.badges.filter(badge => badge.glyph !== undefined)).toHaveLength(1);
    });

    it('reads a banner\'s glyph against its sentence\'s first line by a text range, and its button against the block (DS-ALIGN-2 banner-mark, UX-P5.fix-29)', () => {
        const main = document.querySelector('main') as HTMLElement;
        // The stub's range reads its rects from the text's parent's `data-text`: here the sentence's first line, 611 to 629.
        main.insertAdjacentHTML('beforeend', '<div class="nuiget-banner nuiget-banner--error" style="padding: 7px 16px" data-rect="0,600,600,640" data-text="40,611,300,629"><svg class="nuiget-banner-icon" data-rect="16,612,32,628"></svg><span class="nuiget-banner-text" data-rect="40,602,300,638">The sources could not be read.</span><button class="nuiget-button" data-rect="500,607,560,633">Retry</button></div>');
        main.insertAdjacentHTML('beforeend', '<div class="nuiget-banner nuiget-banner--warning" style="padding: 7px 16px" data-rect="0,650,600,690" data-text="40,661,300,679"><svg class="nuiget-banner-icon" data-rect="16,670,32,686"></svg><span class="nuiget-banner-text" data-rect="40,661,300,679">Read-only.</span></div>');
        expect(collect().endOfP0.stateCells.bannerMarks).toEqual([{ delta: 0, lines: 1, action: 0 }, { delta: 8, lines: 1, action: null }]);
    });

    it('reads a group header\'s label badges at the pane floor: drawn ones shown, clipped ones out of the overflow sets (DS-OVERFLOW-3 headers, UX-P5.fix-30)', () => {
        const main = document.querySelector('main') as HTMLElement;
        const header = (clip: string) => '<div class="nuiget-listbox-root" data-rect="0,320,170,400"><div class="nuiget-row" data-row-kind="group" data-rect="0,320,170,348">'
            + '<div class="nuiget-row-group nuiget-row-group--comfortable" data-rect="0,320,170,348"><div class="nuiget-section-header" data-testid="section-box-unsupported" data-variant="group" data-rect="0,320,170,348">'
            + '<span class="nuiget-section-title" data-rect="36,326,60,342" data-text="36,326,60,342">Unsupported.csproj</span>'
            + `<span class="nuiget-badge nuiget-badge--label" style="${clip}" data-rect="${clip === '' ? '64,326,145,342' : '64,326,65,327'}">Unsupported</span>`
            + `<span class="nuiget-badge nuiget-badge--label" style="${clip}" data-rect="${clip === '' ? '149,326,218,342' : '149,326,150,327'}">provisional</span>`
            + '<span class="nuiget-badge nuiget-badge--count" data-rect="130,326,150,342">3</span></div></div></div></div>';
        // Today's form at a 170 pane: both pills drawn, one past the box's end; the clause reads them as shown.
        main.insertAdjacentHTML('beforeend', header(''));
        const drawn = collect();
        expect(drawn.endOfP0.stateCells.groupHeaders).toEqual({ pane: 170, headers: 1, shown: 2, clipped: 0, cut: 0, zeroWide: 0 });
        expect(drawn.overflow.badges.some(line => line.startsWith('unsupported "provisional"'))).toBe(true);
        // The fixed form: both clipped to 1 × 1 by the query; they leave the overflow sets and count as clipped.
        main.querySelector('.nuiget-listbox-root')?.remove();
        main.insertAdjacentHTML('beforeend', header('position: absolute; clip-path: inset(50%)'));
        const clipped = collect();
        expect(clipped.endOfP0.stateCells.groupHeaders).toEqual({ pane: 170, headers: 1, shown: 0, clipped: 2, cut: 0, zeroWide: 0 });
        // The count stays drawn and listed; the two label badges leave the list.
        expect(clipped.overflow.badges.filter(line => line.startsWith('unsupported '))).toEqual(['unsupported "3" 130–150 (box right 170)']);
        expect(clipped.overflow.outside.some(line => line.includes('provisional') || line.includes('Unsupported'))).toBe(false);
    });

    it('reads a name\'s fractional overflow from a Range rect against its content box, which the integer cut misses (DS-ROW-5, UX-P5.fix-37)', () => {
        const bounds = Range.prototype.getBoundingClientRect;
        // Without a Range rect (jsdom has none) the reading is absent.
        document.body.innerHTML = '<main data-testid="nuiget-sidebar" data-rect="0,0,300,700"><div class="nuiget-listbox" data-testid="sidebar-installed-list" data-rect="0,90,300,160">'
            + '<div class="nuiget-row nuiget-row--compact" data-rect="0,100,300,118"><div class="nuiget-row-option" role="option" data-rect="0,100,300,118"><span class="nuiget-row-name" data-rect="28,100,128.4,118">Newtonsoft.Json</span></div></div>'
            + '<div class="nuiget-row nuiget-row--compact" data-rect="0,130,300,148"><div class="nuiget-row-option" role="option" data-rect="0,130,300,148"><span class="nuiget-row-name" data-rect="28,130,128,148">Moq</span></div></div></div></main>';
        expect(collect('nuiget-sidebar').rows.map(row => row.nameOverflow)).toEqual([undefined, undefined]);
        const widths: Record<string, number> = { 'Newtonsoft.Json': 100.8, Moq: 30 };
        Range.prototype.getBoundingClientRect = function (this: Range & { node?: Node }) {
            const width = widths[this.node?.textContent ?? ''] ?? 0;
            return rect(`0,0,${width},10`) as DOMRect;
        };
        try {
            const rows = collect('nuiget-sidebar').rows;
            // A fractional box 100.4 wide holds a 100.8 text: over by 0.4, while scrollWidth equals clientWidth.
            expect(rows.map(row => [row.name, row.nameCut, row.nameOverflow])).toEqual([['Newtonsoft.Json', false, 0.4], ['Moq', false, -70]]);
        } finally {
            Range.prototype.getBoundingClientRect = bounds;
        }
    });

    it('reads a comfortable message leaf\'s lines, height and block space from its text rects and its row (DS-TYPE-4 message-leaf-main, UX-P5.fix-30)', () => {
        const main = document.querySelector('main') as HTMLElement;
        // Two text lines (tops 461 and 479) in a 36.4 px row: no block space above the first or below the last.
        main.insertAdjacentHTML('beforeend', '<div class="nuiget-row" data-row-kind="message" style="min-block-size: 28px" data-rect="0,461,280,497.4">'
            + '<div class="nuiget-row-message nuiget-row-message--comfortable" style="line-height: 18.2px" data-rect="0,461,280,497.4"><span data-text="36,461,270,479.2">This project</span></div></div>');
        const rects = Range.prototype.getClientRects;
        const bounds = Range.prototype.getBoundingClientRect;
        const isLeaf = (range: Range & { node?: Node }) => (range.node as Element | undefined)?.classList?.contains('nuiget-row-message--comfortable') === true;
        Range.prototype.getClientRects = function (this: Range & { node?: Node }) {
            return isLeaf(this) ? [rect('36,461,270,479.2'), rect('36,479.2,200,497.4')] as unknown as DOMRectList : rects.call(this);
        };
        Range.prototype.getBoundingClientRect = function (this: Range & { node?: Node }) {
            return isLeaf(this) ? rect('36,461,270,497.4') as DOMRect : (bounds ? bounds.call(this) : rect('0,0,0,0') as DOMRect);
        };
        try {
            expect(collect().endOfP0.stateCells.mainLeaves).toEqual([{ lines: 2, height: 36.4, lineHeight: 18.2, minHeight: 28, above: 0, below: 0 }]);
        } finally {
            Range.prototype.getBoundingClientRect = bounds;
        }
    });

    it('counts a comfortable leaf\'s lines by its text height over its line height, never by distinct rect tops (DS-TYPE-4 message-leaf-main, UX-P5.fix-30 follow-up 1)', () => {
        const main = document.querySelector('main') as HTMLElement;
        // One line in a 28 px row, 4.9 above and below; the range also holds an inline box whose top is 0.6 lower (run 46282783462 read "2 lines").
        main.insertAdjacentHTML('beforeend', '<div class="nuiget-row" data-row-kind="message" style="min-block-size: 28px" data-rect="0,461,280,489">'
            + '<div class="nuiget-row-message nuiget-row-message--comfortable" style="line-height: 18.2px" data-rect="0,461,280,489"><span>Not supported.</span></div></div>');
        const rects = Range.prototype.getClientRects;
        const bounds = Range.prototype.getBoundingClientRect;
        const isLeaf = (range: Range & { node?: Node }) => (range.node as Element | undefined)?.classList?.contains('nuiget-row-message--comfortable') === true;
        Range.prototype.getClientRects = function (this: Range & { node?: Node }) {
            return isLeaf(this) ? [rect('36,465.9,200,484.1'), rect('36,466.5,200,483.5')] as unknown as DOMRectList : rects.call(this);
        };
        Range.prototype.getBoundingClientRect = function (this: Range & { node?: Node }) {
            return isLeaf(this) ? rect('36,465.9,200,484.1') as DOMRect : (bounds ? bounds.call(this) : rect('0,0,0,0') as DOMRect);
        };
        try {
            expect(collect().endOfP0.stateCells.mainLeaves).toEqual([{ lines: 1, height: 28, lineHeight: 18.2, minHeight: 28, above: 4.9, below: 4.9 }]);
        } finally {
            Range.prototype.getBoundingClientRect = bounds;
        }
    });

    it('counts a 22 px icon button centred among 26 px buttons as one toolbar line, by vertical centre (DS-OVERFLOW-3, DS-HEIGHT-8, UX-P5.8)', () => {
        // Design-advisor follow-up 1 of 2026-11-28 (UX-P5.8): a control joins a line when its centre is within 1 px of that line's.
        const toolbar = document.querySelector('[data-testid="installed-toolbar"]') as HTMLElement;
        toolbar.querySelector('[data-testid="select-all-button"]')?.insertAdjacentHTML('afterend', '<button class="nuiget-icon-button" data-testid="expand-collapse-button" data-rect="104,76,126,98"></button>');
        const fit = () => collect().endOfP0.controlsOut.find(entry => entry.container === 'toolbars')?.toolbarFit;
        expect(fit()).toMatchObject({ cut: [], lines: 1 });
        // The same button on the next row is a second line.
        (toolbar.querySelector('[data-testid="expand-collapse-button"]') as HTMLElement).setAttribute('data-rect', '16,108,38,130');
        expect(fit()).toMatchObject({ cut: [], lines: 2 });
    });

    it('reads a toolbar\'s cut buttons and control rows, and each line child of a row against its line (DS-OVERFLOW-3, DS-ROW-5, UX-P3.fix-14)', () => {
        const toolbar = document.querySelector('[data-testid="installed-toolbar"]') as HTMLElement;
        const primary = toolbar.querySelector('[data-testid="uninstall-selected-button"]') as HTMLElement;
        const fit = () => collect().endOfP0.controlsOut.find(entry => entry.container === 'toolbars')?.toolbarFit;
        expect(fit()).toMatchObject({ cut: [], lines: 1 });
        Object.defineProperty(primary, 'scrollWidth', { configurable: true, value: 160 });
        Object.defineProperty(primary, 'clientWidth', { configurable: true, value: 138 });
        primary.setAttribute('data-rect', '16,108,154,134');
        expect(fit()).toMatchObject({ cut: ['uninstall-selected-button'], lines: 2 });
        // A row's line: the version past the line's right is sliced; a child that overflows without an ellipsis is plain.
        const option = document.querySelector('.nuiget-row-option') as HTMLElement;
        option.insertAdjacentHTML('beforeend', '<div class="nuiget-row-line" data-rect="80,168,200,186"><span class="nuiget-row-version" data-rect="80,170,230,184">9.5.0-preview.1.25262.9</span></div>');
        const children = () => collect().rows[0].lineChildren;
        expect(children()).toContainEqual({ name: 'nuiget-row-version', sliced: true, plain: false });
        (option.querySelector('.nuiget-row-line .nuiget-row-version') as HTMLElement).setAttribute('data-rect', '80,170,190,184');
        expect(children()).toContainEqual({ name: 'nuiget-row-version', sliced: false, plain: false });
        // A child that overflows its own box without an ellipsis is plain; the version's own ellipsis is read.
        const version = option.querySelector('.nuiget-row-line .nuiget-row-version') as HTMLElement;
        Object.defineProperty(version, 'scrollWidth', { configurable: true, value: 150 });
        Object.defineProperty(version, 'clientWidth', { configurable: true, value: 110 });
        expect(children()).toContainEqual({ name: 'nuiget-row-version', sliced: false, plain: true });
        version.style.textOverflow = 'ellipsis';
        expect(children()).toContainEqual({ name: 'nuiget-row-version', sliced: false, plain: false });
        option.querySelector('.nuiget-row-version')?.remove();
        expect(collect().rows[0].versionEllipsis).toBe(true);
    });

    it('counts a separated part\'s negative start margin in the authors\' room, and reads a fractional version box as whole (PF-3a, DS-ROW-5, UX-P3.fix-14)', () => {
        const option = document.querySelector('.nuiget-row-option') as HTMLElement;
        option.querySelector('.nuiget-row-authors')?.remove();
        option.querySelector('.nuiget-row-version')?.remove();
        option.insertAdjacentHTML('beforeend', '<div class="nuiget-row-line" data-rect="80,168,300,186"><span class="nuiget-row-version" data-rect="80,170,130.6,184">2.1.35</span><span class="nuiget-row-authors nuiget-row-sep" style="margin-left: -8px" data-rect="130.6,170,308.6,184">Sam Saffron, Marc Gravell, Nick Craver</span></div>');
        const authors = option.querySelector('.nuiget-row-line .nuiget-row-authors') as HTMLElement;
        Object.defineProperty(authors, 'scrollWidth', { configurable: true, value: 260 });
        const version = option.querySelector('.nuiget-row-line .nuiget-row-version') as HTMLElement;
        Object.defineProperty(version, 'scrollWidth', { configurable: true, value: 51 });
        Object.defineProperty(version, 'clientWidth', { configurable: true, value: 50 });
        const row = () => collect().rows[0];
        // 220 of line less the version's 50.6, plus the 8 px the separated authors carry in their own box.
        expect(row().authors).toEqual({ width: 178, need: 260, room: 177.4, drawn: true });
        // A box of fractional width one integer short of its scrollWidth is not cut, as a version or as a line child.
        expect(row().versionCut).toBe(false);
        expect(row().lineChildren).toContainEqual({ name: 'nuiget-row-version', sliced: false, plain: false });
        Object.defineProperty(version, 'scrollWidth', { configurable: true, value: 60 });
        expect(row().versionCut).toBe(true);
        expect(row().lineChildren).toContainEqual({ name: 'nuiget-row-version', sliced: false, plain: true });
    });

    it('reads the main split\'s panes against the panel and the main search box\'s placeholder (DS-OVERFLOW-5, DS-OVERFLOW-2, UX-P3.fix-15)', () => {
        const app = document.querySelector('[data-testid="nuiget-app"]') as HTMLElement;
        app.insertAdjacentHTML('beforeend', '<div class="nuiget-main-split" style="--nuiget-list-pane-min: 170px; --nuiget-details-pane-min: 220px; --nuiget-line-width: 1px" data-rect="0,100,220,700"><div class="nuiget-main-list" data-rect="0,100,170,700"></div><div role="separator" data-rect="170,100,171,700"></div><section class="nuiget-main-details" data-rect="171,100,220,700"></section></div>');
        const split = app.querySelector('.nuiget-main-split') as HTMLElement;
        Object.defineProperty(split, 'clientWidth', { configurable: true, value: 220 });
        expect(collect().endOfP0.splitFit).toEqual({ panel: 220, list: 170, details: 49, sash: true, listMin: 170, detailsMin: 220, line: 1 });
        (split.querySelector('.nuiget-main-details') as HTMLElement).style.display = 'none';
        (split.querySelector('[role="separator"]') as HTMLElement).style.display = 'none';
        (split.querySelector('.nuiget-main-list') as HTMLElement).setAttribute('data-rect', '0,100,220,700');
        expect(collect().endOfP0.splitFit).toMatchObject({ panel: 220, list: 220, details: undefined, sash: false });
    });

    it('reads the main search box\'s placeholder against its text room, and whether the box holds text (DS-OVERFLOW-2, UX-P3.fix-15)', () => {
        const app = document.querySelector('[data-testid="nuiget-app"]') as HTMLElement;
        app.insertAdjacentHTML('beforeend', '<input data-testid="search-input" placeholder="Search packages, or filter: @installed, @updates, @vulnerable" style="padding-left: 4px; padding-right: 28px" data-rect="16,40,388,66">');
        const input = app.querySelector('[data-testid="search-input"]') as HTMLInputElement;
        Object.defineProperty(input, 'clientWidth', { configurable: true, value: 372 });
        // jsdom has no canvas: the measured width stands in for Chromium's.
        const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText: () => ({ width: 372.4 }) } as unknown as CanvasRenderingContext2D);
        try {
            expect(collect().endOfP0.stateCells.placeholderFit).toEqual({ text: 'Search packages, or filter: @installed, @updates, @vulnerable', width: 372.4, room: 340, main: true, empty: true });
            input.value = 'Newtonsoft';
            expect(collect().endOfP0.stateCells.placeholderFit).toMatchObject({ main: true, empty: false });
        } finally {
            canvas.mockRestore();
        }
    });

    it('a search box carrying the text field class counts once, as search, with its radius (UX-P2.4)', () => {
        const app = document.querySelector('[data-testid="nuiget-app"]') as HTMLElement;
        const box = document.createElement('input');
        box.type = 'search';
        box.className = 'nuiget-text-field';
        box.dataset.testid = 'search-input';
        box.style.borderTopLeftRadius = '4px';
        box.setAttribute('data-rect', '16,40,500,66');
        const field = document.createElement('input');
        field.className = 'nuiget-text-field';
        field.setAttribute('data-rect', '16,70,500,95');
        app.append(box, field);
        const inputs = collect().heights.inputs.filter(input => input.id === 'search-input' || input.kind === 'field');
        expect(inputs.map(input => input.kind).sort()).toEqual(['field', 'search']);
        expect(inputs.find(input => input.kind === 'search')?.radius).toBe('4px');
    });

    it('a hidden badge is not counted (DS-ROW-6, UX-P2.2)', () => {
        (document.querySelector('.nuiget-row-option .nuiget-badge') as HTMLElement).style.display = 'none';
        expect(collect().rows[0].badgesShown).toBe(0);
        expect(collect().rows[0].badgesClipped).toBe(0);
    });

    it('a badge inside a collapsed wrapper is not shown; in a wrapper of its width it is (DS-ROW-5, UX-P2.2)', () => {
        const name = document.querySelector('.nuiget-row-name') as HTMLElement;
        const badge = document.querySelector('.nuiget-row-option .nuiget-badge') as HTMLElement;
        const wrapper = document.createElement('span');
        wrapper.style.overflowX = 'hidden';
        wrapper.setAttribute('data-rect', '210,150,240,166');
        name.after(wrapper);
        wrapper.append(badge);
        expect(collect().rows[0].badgesShown).toBe(1);
        wrapper.setAttribute('data-rect', '210,150,210,166');
        expect(collect().rows[0].badgesShown).toBe(0);
    });

    it('measures a toolbar to its painted buttons and leaves hidden text out of a header box', () => {
        const layout = collect();
        expect(layout.root).toBe(true);
        expect(layout.toolbars).toEqual([{ id: 'installed-toolbar', insets: { start: 16, end: 6, top: 4, bottom: 4 } }]);
        // The transparent toggle is a container: the box ends at the title (80), not at the 900 px hidden text.
        expect(layout.sections.find(section => section.id === 'direct')?.insets).toEqual({ start: 16, end: 520, top: 3, bottom: 3 });
    });

    it('reads a group caption as its own title: a Required by block heading is a level box (UX-P3.3a)', () => {
        const panel = document.querySelector('[data-testid="package-details-panel"]') as HTMLElement;
        panel.insertAdjacentHTML('beforeend', '<h4 id="caption" class="nuiget-group-caption" data-testid="section-box-required-by-net8.0" data-variant="level" data-rect="620,300,880,318" data-text="620,300,670,318">net8.0</h4>');
        try {
            expect(collect().sections.find(section => section.id === 'required-by-net8.0')).toMatchObject({ variant: 'level', hasTitle: true, titleText: 'net8.0', countBadges: 0 });
        } finally {
            document.getElementById('caption')?.remove();
        }
    });

    it('reads the details empty state\'s top inset and the split\'s sash bounds with the two pane minimums (UX-P3.3b)', () => {
        const panel = document.querySelector('[data-testid="package-details-panel"]') as HTMLElement;
        // The details pane's section (MainShell's `.nuiget-main-details`): its empty state reads 20/20 (UX-P4.fix-12).
        panel.classList.add('nuiget-main-details');
        panel.insertAdjacentHTML('beforeend', '<div id="empty" class="nuiget-empty" data-testid="details-empty" style="padding-top: 20px; padding-bottom: 20px" data-rect="620,77,880,140"><p class="nuiget-empty-text" data-rect="640,97,860,115" data-text="640,97,800,115">Select a package</p></div>');
        const app = document.querySelector('[data-testid="nuiget-app"]') as HTMLElement;
        app.insertAdjacentHTML('beforeend', '<div id="split" class="nuiget-main-split" style="--nuiget-list-pane-min: 170px; --nuiget-details-pane-min: 220px" data-rect="0,77,1200,803"><div role="separator" aria-valuemin="15" aria-valuemax="81" data-rect="420,77,424,803"></div></div>');
        const split = document.getElementById('split') as HTMLElement;
        Object.defineProperty(split, 'clientWidth', { value: 1200, configurable: true });
        try {
            const facts = collect().endOfP0;
            expect(facts.detailsEmpty).toEqual({ top: 20 });
            expect(facts.split).toEqual({ width: 1200, sash: 4, min: 15, max: 81, listMin: 170, detailsMin: 220 });
            expect(facts.stateCells.empties).toContainEqual(expect.objectContaining({ paddingTop: 20, paddingBottom: 20, inDetails: true }));
        } finally {
            panel.classList.remove('nuiget-main-details');
            document.getElementById('empty')?.remove();
            split.remove();
        }
    });

    it('measures header proximity on border boxes and the content the header controls (UX-P2.6b)', () => {
        const layout = collect();
        // Above: the box's top minus the toolbar's bottom; below: the content's top minus the box's bottom.
        const direct = document.querySelector('[data-testid="section-box-direct"]') as HTMLElement;
        const content = document.getElementById('direct-content') as HTMLElement;
        const toolbar = document.querySelector('[data-testid="installed-toolbar"]') as HTMLElement;
        expect(layout.sections.find(section => section.id === 'direct')).toMatchObject({ above: rect(direct.dataset.rect as string).top - rect(toolbar.dataset.rect as string).bottom, below: rect(content.dataset.rect as string).top - rect(direct.dataset.rect as string).bottom });
        // A collapsed header (its content is absent) labels nothing.
        expect(layout.sections.find(section => section.id === 'transitive')?.below).toBeUndefined();
    });

    it('measures a rendered group header in the scroller\'s content coordinates, whatever the clip (UX-P2.fix-5)', () => {
        // The virtualized tree: the toolbar outside the scroller, the Direct header the first rendered wrapper. On the macOS
        // lane the reach scrolls the 539 px list by 137 and the header sits above the clip (captures/42112162242).
        const tree = (scrollTop: number, shift: number, index: string) => {
            document.body.innerHTML = `<main data-testid="nuiget-app" data-rect="0,0,600,700">
  <div role="toolbar" data-testid="installed-toolbar" data-rect="0,113,600,147"></div>
  <div data-testid="installed-list" style="overflow-y: auto" data-rect="0,147,600,686">
    <div class="nuiget-listbox-sizer" data-rect="0,${10 + shift},600,${1146 + shift}">
      <div data-index="${index}" data-row-kind="group" data-rect="0,${10 + shift},600,${38 + shift}">
        <div class="nuiget-section-header" data-testid="section-box-direct" data-variant="group" data-rect="0,${10 + shift},600,${38 + shift}"></div>
      </div>
      <div data-index="${Number(index) + 1}" class="nuiget-row" data-rect="0,${38 + shift},600,${110 + shift}"></div>
    </div>
  </div>
</main>`;
            Object.defineProperty(document.querySelector('[data-testid="installed-list"]'), 'scrollTop', { value: scrollTop, configurable: true });
            return collect().sections.find(section => section.id === 'direct');
        };
        // Scrolled: header top 10 + scrollTop 137 − the toolbar's 147 = 0; below between two rows of the scroller.
        expect(tree(137, 0, '0')).toMatchObject({ above: 0, below: 0 });
        // The same tree unscrolled reads the same gap.
        expect(tree(0, 137, '0')).toMatchObject({ above: 0, below: 0 });
        // A first rendered wrapper past index 0: its real neighbour is an unrendered row, so nothing is measured above it.
        const past = tree(137, 0, '3');
        expect(past?.above).toBeUndefined();
        expect(past?.below).toBe(0);
        // Rendered neighbours past unrendered rows are no neighbours: the next rendered wrapper at index + 5 (the tree scrolled
        // to the Tools folder keeps `folder-app` rendered; run 42117179913 read `folder-app 0/1712`) and a previous one at − 3.
        tree(137, 0, '0');
        (document.querySelector('.nuiget-row') as HTMLElement).dataset.index = '5';
        expect(collect().sections.find(section => section.id === 'direct')?.below).toBeUndefined();
        tree(137, 0, '4');
        const before = document.createElement('div');
        before.dataset.index = '1';
        before.className = 'nuiget-row';
        before.dataset.rect = '0,-62,600,10';
        document.querySelector('[data-index="4"]')?.before(before);
        expect(collect().sections.find(section => section.id === 'direct')?.above).toBeUndefined();
        before.dataset.index = '3';
        expect(collect().sections.find(section => section.id === 'direct')?.above).toBe(0);
    });

    it('reads the scroll shadow a list\'s root draws over a scrolled list, and none without that root (DS-SCROLL-2, UX-P3.9 follow-up 4)', () => {
        const list = document.querySelector<HTMLElement>('[data-testid="installed-list"]')!;
        list.style.overflowY = 'auto';
        Object.defineProperties(list, { scrollHeight: { value: 656 }, clientHeight: { value: 164 }, offsetWidth: { value: 590 }, clientWidth: { value: 580 }, scrollTop: { value: 120 } });
        expect(collect().scrollbar.scrollers[0]).toMatchObject({ label: '[installed-list]', scrollTop: 120, shadow: 'none' });
        // The stub answers a pseudo-element with its element's own style: the root's box-shadow stands for its ::after.
        const root = document.createElement('div');
        root.className = 'nuiget-listbox-root';
        root.style.boxShadow = 'rgb(0, 0, 0) 0px 6px 6px -6px inset';
        list.replaceWith(root);
        root.append(list);
        expect(collect().scrollbar.scrollers[0]).toMatchObject({ label: '[installed-list]', scrollTop: 120, shadow: 'rgb(0, 0, 0) 0px 6px 6px -6px inset' });
    });

    it('reads every list that scrolls, its bar\'s thickness and thumb, the root\'s scrollbar-color and the slider token (UX-P0.22)', () => {
        const list = document.querySelector<HTMLElement>('[data-testid="installed-list"]')!;
        list.style.overflowY = 'auto';
        list.style.backgroundColor = 'rgb(30, 30, 30)';
        // A 164 px list of 656 px content, its bar 10 px wide: offsetWidth 590 against clientWidth 580.
        Object.defineProperties(list, { scrollHeight: { value: 656 }, clientHeight: { value: 164 }, offsetWidth: { value: 590 }, clientWidth: { value: 580 } });
        document.documentElement.style.setProperty('--nuiget-color-scrollbar', 'rgba(121, 121, 121, 0.4)');
        try {
            const { scrollbar } = collect();
            expect(scrollbar.scrollers).toEqual([{ label: '[installed-list]', left: 0, top: 136, width: 590, height: 164, right: 590, size: 10, thumb: 41, backdrop: 'rgb(30, 30, 30)', scrollTop: 0, shadow: 'none' }]);
            expect(scrollbar.slider).toBe('rgba(121, 121, 121, 0.4)');
            expect(typeof scrollbar.rootColor).toBe('string');
            // DS-SCROLL-2's token colour, read through a probe of the token (UX-P3.9 follow-up 3 DO 6). jsdom leaves var() in a
            // computed colour unresolved; Chromium resolves it, and the UI job's DS-SCROLL-2 lines print it as `token …`.
            expect(scrollbar.shadowColour).toBe('var(--nuiget-color-scroll-shadow, transparent)');
        } finally {
            document.documentElement.style.removeProperty('--nuiget-color-scrollbar');
        }
        // A dialog is portaled to the body, outside the root, and scrolls itself: its bar counts too.
        const dialog = document.createElement('div');
        dialog.className = 'nuiget-dialog';
        dialog.dataset.rect = '100,100,400,300';
        dialog.style.overflowY = 'auto';
        Object.defineProperties(dialog, { scrollHeight: { value: 400 }, clientHeight: { value: 200 }, offsetWidth: { value: 300 }, clientWidth: { value: 290 } });
        document.body.append(dialog);
        expect(collect().scrollbar.scrollers.map(scroller => `${scroller.label} ${scroller.size} ${scroller.thumb}`)).toEqual(['[installed-list] 10 41', '.nuiget-dialog 10 100']);
    });

    it('measures a header scrolled out of its list in content coordinates, and keeps its insets (UX-P0.11, UX-P2.fix-5)', () => {
        // The list scrolled by 200: everything inside it moves together, so the gaps are the unscrolled ones (the edge is in
        // the same scroller: no correction), and the box's insets are its own.
        const list = document.querySelector<HTMLElement>('.nuiget-list') as HTMLElement;
        const box = document.querySelector<HTMLElement>('[data-testid="section-box-direct"]') as HTMLElement;
        const toolbar = document.querySelector<HTMLElement>('[data-testid="installed-toolbar"]') as HTMLElement;
        const content = document.getElementById('direct-content') as HTMLElement;
        const above = rect(box.dataset.rect).top - rect(toolbar.dataset.rect).bottom;
        const below = rect(content.dataset.rect).top - rect(box.dataset.rect).bottom;
        const up = (spec: string | undefined) => { const r = rect(spec); return `${r.left},${r.top - 200},${r.right},${r.bottom - 200}`; };
        for (const element of list.querySelectorAll<HTMLElement>('[data-rect]')) {
            element.dataset.rect = up(element.dataset.rect);
        }
        for (const element of list.querySelectorAll<HTMLElement>('[data-text]')) {
            element.dataset.text = up(element.dataset.text);
        }
        Object.defineProperty(list, 'scrollTop', { value: 200, configurable: true });
        const layout = collect();
        const direct = layout.sections.find(section => section.id === 'direct');
        expect(direct).toMatchObject({ above, below });
        expect(direct?.insets?.start).toBe(16);
        expect(layout.sections.find(section => section.id === 'transitive')?.below).toBeUndefined();
    });

    it('collects the heights, the computed styles, the centring and the details buttons (helpers 3 and 4)', () => {
        const layout = collect();
        expect(layout.heights).toMatchObject({
            comfortableRows: [78, 78], comfortablePitches: [78], tabStrip: 30, detailsTabs: 30, progress: [],
            buttons: [
                { height: 26, fontSize: '13px', padding: '0px 12px 0px 12px' }, { height: 26, fontSize: '13px' },
                { height: 24, fontSize: '13px' }, { height: 24, fontSize: '13px' },
            ],
        });
        // The badge's own text tells a count from a label; a title in a hidden child does not count.
        expect(layout.heights.badges.map(badge => [badge.count, badge.width, badge.height])).toEqual([[true, 15, 18], [false, 30, 16], [false, 38, 14]]);
        expect(layout.heights.checkBoxes.map(box => [box.width, box.height, box.selected === undefined])).toEqual([[16, 16, false], [16, 16, true]]);
        expect(layout.centring).toEqual([{ name: 'Serilog', row: 175, check: 175, icon: 175 }, { name: 'Moq', row: 253, check: 253, icon: 253 }]);
        expect(layout.detailsButtons).toEqual({ uninstall: { left: 800, height: 24 }, update: { left: 800, height: 24 } });
    });

    it('collects the rows, the chrome, the overflow offenders and the PF-2 and PF-4 edges (helpers 5 and 6)', () => {
        const layout = collect();
        expect(layout.rows.map(row => [row.list, row.compact, row.name, row.nameEllipsis, row.authors === undefined, row.versionShown, row.versionCut, row.badgesShown, row.actionsEnd])).toEqual([
            ['installed-list', false, 'Serilog', true, false, true, false, 1, 10], ['installed-list', false, 'Moq', true, true, false, false, 0, undefined],
        ]);
        // The width the authors' text needs (PF-3a's input).
        const authors = document.querySelector('.nuiget-row-authors') as HTMLElement;
        Object.defineProperty(authors, 'scrollWidth', { value: 150 });
        expect(collect().rows[0].authors).toMatchObject({ width: 120, need: 150 });
        expect(layout.chrome).toEqual({ 'main-header': { left: 0, top: 0, width: 600, height: 40 }, search: undefined, 'tab-bar': { left: 0, top: 40, width: 600, height: 30 } });
        expect(layout.firstRow).toBe(136);
        // Only section headers are DS-OVERFLOW-2's containers here: the tab label and its count overlapping is not counted.
        // The transitive header's badge reaches past the box's 16 px end padding.
        expect(layout.overflow.containers).toBe(2);
        expect(layout.overflow.collisions).toEqual([]);
        expect(layout.overflow.outside).toEqual(['[section-box-transitive] .nuiget-section-actions 540–598 outside 16–584', '[section-box-transitive] .nuiget-badge 560–598 outside 16–584']);
        expect(layout.overflow.badges).toEqual(['transitive "provisional" 560–598 (box right 600)']);
        expect(layout.sections.find(section => section.id === 'transitive')?.trailingEnd).toBe(2);
        expect(layout.transitiveGap).toEqual({ lastRowBottom: 292, headerTop: 300, sameScroller: true });
        // A tree that holds the Transitive group: the direct rows end at its group row, and no pitch crosses one (UX-P2.1e).
        const sizer = document.querySelector('[data-testid="installed-list"]') as HTMLElement;
        sizer.insertAdjacentHTML('beforeend', '<div class="nuiget-row nuiget-row--comfortable" data-row-kind="group" data-testid="group-row-transitive" data-rect="0,292,600,314"></div><div class="nuiget-row nuiget-row--comfortable" data-rect="0,314,600,392"><div class="nuiget-row-option" role="treeitem" data-rect="0,314,600,391"></div></div>');
        const grouped = collect();
        expect(grouped.transitiveGap?.lastRowBottom).toBe(292);
        expect(grouped.heights.comfortablePitches).toEqual([78]);
        sizer.querySelectorAll('[data-testid="group-row-transitive"], [data-testid="group-row-transitive"] ~ *').forEach(el => el.remove());
        // A tree from before the P0.10 hook (the negative control's 80940aa): the header box is found by P9.fix-2's toggle,
        // here pinned below the list's own scroll port (UX-P0.17); with neither selector PF-2 has nothing to measure.
        const box = document.querySelector('[data-testid="section-box-transitive"]') as HTMLElement;
        box.removeAttribute('data-testid');
        box.dataset.rect = '0,520,600,542';
        (box.querySelector('.nuiget-section-toggle') as HTMLElement).dataset.testid = 'section-header-transitive';
        (document.querySelector('[data-testid="installed-list"]') as HTMLElement).style.overflowY = 'auto';
        document.querySelector('.nuiget-list')?.after(box);
        expect(collect().transitiveGap).toEqual({ lastRowBottom: 292, headerTop: 520, sameScroller: false });
        (box.querySelector('.nuiget-section-toggle') as HTMLElement).removeAttribute('data-testid');
        expect(collect().transitiveGap).toBeUndefined();
        document.body.innerHTML = PAGE;
        // PF-4: the listbox does not scroll itself, so the list's edge is its scroller's (the list column), the listbox's beside it.
        expect(layout.primaryEdges).toEqual([{ list: 'installed-list', button: 594, listRight: 600, listboxRight: 590 }]);
        // MS-8's Browse view and DS-OVERFLOW-6's document sizes (jsdom has no layout: the shape, not the numbers).
        expect(layout.browsing).toBe(false);
        expect(layout.documentOverflow).toMatchObject({ clientWidth: expect.any(Number), clientHeight: expect.any(Number), scrollWidth: expect.any(Number), scrollHeight: expect.any(Number) });
        // A listbox that scrolls itself is its own scroll port.
        (document.querySelector('[data-testid="installed-list"]') as HTMLElement).style.overflowY = 'auto';
        expect(collect().primaryEdges).toEqual([{ list: 'installed-list', button: 594, listRight: 590, listboxRight: 590 }]);
    });

    it('finds what extends the document along the containing-block chain, and the Browse view in place of the tabs', () => {
        const size = (name: string, value: number) => Object.defineProperty(document.documentElement, name, { value, configurable: true });
        size('clientWidth', 600);
        size('clientHeight', 500);
        size('scrollWidth', 600);
        size('scrollHeight', 900);
        try {
            document.body.innerHTML = `
                <main data-testid="nuiget-app" data-rect="0,0,600,500">
                  <div class="nuiget-main-list" data-rect="0,0,600,500"><div class="nuiget-empty" data-rect="0,0,600,40" data-text="16,8,300,24">Press Enter</div></div>
                  <div class="list" style="overflow-y: auto" data-rect="0,40,600,500">
                    <div data-rect="0,40,600,500"><span class="nuiget-visually-hidden" style="position: absolute" data-rect="0,700,1,701">hint</span></div>
                  </div>
                </main>`;
            // An absolutely placed span with no positioned ancestor: the list's overflow does not hold it, so the document grows.
            expect(collect().documentOverflow?.outside).toBe('.nuiget-visually-hidden 0,700 1×1');
            // Under a positioned scroller it is held, and nothing else is past the viewport.
            (document.querySelector('.list') as HTMLElement).style.position = 'relative';
            expect(collect().documentOverflow?.outside).toBeUndefined();
            // The list pane shows the idle Browse view (an empty state), not the Tabs root.
            expect(collect().browsing).toBe(true);
            (document.querySelector('.nuiget-main-list') as HTMLElement).innerHTML = '<div class="nuiget-tabs" data-rect="0,0,600,500"></div>';
            expect(collect().browsing).toBe(false);
        } finally {
            for (const name of ['clientWidth', 'clientHeight', 'scrollWidth', 'scrollHeight']) {
                delete (document.documentElement as unknown as Record<string, unknown>)[name];
            }
        }
    });

    it('reads the topmost dialog\'s title and text containers with their raw line heights, never a covered dialog\'s (DS-TYPE-4 dialog-text, UX-P4.fix-3)', () => {
        document.head.insertAdjacentHTML('beforeend', '<style id="dialog-text">.nuiget-dialog-title { line-height: 25.2px; } .nuiget-dialog-description { line-height: normal; } .nuiget-dialog-option { line-height: 18.2px; } .sources .nuiget-dialog-body { line-height: 30px; }</style>');
        expect(collect().endOfP0.stateCells.dialogText).toBeUndefined();
        // The sources dialog with a confirmation over it, the confirmation inside its body: only the confirmation's parts count.
        document.body.insertAdjacentHTML('beforeend', [
            '<div class="nuiget-dialog-layer" data-rect="0,0,900,700"><div class="nuiget-dialog sources" data-rect="100,100,800,600">',
            '<h2 class="nuiget-dialog-title" data-rect="120,110,400,135">NuGet Sources</h2>',
            '<div class="nuiget-dialog-body" data-rect="120,140,780,580">',
            '<div class="nuiget-dialog" data-rect="200,200,700,400">',
            '<h2 class="nuiget-dialog-title" data-rect="220,210,600,235">Remove nuget.org?</h2>',
            '<div class="nuiget-dialog-description" data-rect="220,240,680,260">It can be added again.</div>',
            '<div class="nuiget-dialog-body" style="display: none" data-rect="220,262,680,280"></div>',
            '<label class="nuiget-dialog-option" data-rect="220,280,400,304">Do not ask me again</label>',
            '</div></div></div></div>',
        ].join(''));
        expect(collect().endOfP0.stateCells.dialogText).toEqual([
            { part: 'title', lineHeight: '25.2px' },
            { part: 'description', lineHeight: 'normal' },
            { part: 'option', lineHeight: '18.2px' },
        ]);
    });

    it('reads the details tab panel\'s first in-flow block on boxes, past the bar and an absolute layer (DS-INSET-4 panel-top, UX-P5.fix-3)', () => {
        expect(collect().endOfP0.stateCells.detailsPanelTop).toBeUndefined();
        // A hidden block, the in-flow bar and an absolute overlay are no block; the skeleton's content box starts at its padding.
        document.querySelector('[data-testid="package-details-panel"] [role="tablist"]')?.insertAdjacentHTML('afterend', [
            '<div role="tabpanel" data-rect="600,101,900,700">',
            '<div style="display: none" data-rect="600,101,900,140"></div>',
            '<div class="nuiget-progress" data-rect="600,101,900,103"></div>',
            '<div style="position: absolute" data-rect="600,101,900,103"></div>',
            '<div class="nuiget-skeleton" style="border-top: 2px solid; padding-top: 18px" data-rect="600,103,900,200"></div>',
            '</div>',
        ].join(''));
        expect(collect().endOfP0.stateCells.detailsPanelTop).toEqual({ first: 22, underStrip: 1 });
    });

    it('reads a Consolidate pane\'s Projects section on boxes: its caption from the tab panel, the next in-flow block below it (DS-INSET-4 lead, UX-P5.3c)', () => {
        expect(collect().endOfP0.stateCells.detailsLead).toBeUndefined();
        // The lead wraps the section; a hidden block and an absolute layer after it are no block; the facts' content box starts at their padding.
        document.querySelector('[data-testid="package-details-panel"] [role="tablist"]')?.insertAdjacentHTML('afterend', [
            '<div role="tabpanel" data-rect="600,101,900,700">',
            '<div class="nuiget-details-lead" data-rect="600,101,900,220">',
            '<section data-testid="consolidate-projects" data-rect="620,121,880,220"><h3 data-rect="620,121,880,139">Projects</h3></section>',
            '</div>',
            '<div style="display: none" data-rect="600,220,900,240"></div>',
            '<div style="position: absolute" data-rect="600,220,900,240"></div>',
            '<div class="nuiget-details-info" style="padding-top: 20px" data-rect="600,220,900,600"></div>',
            '</div>',
        ].join(''));
        expect(collect().endOfP0.stateCells.detailsLead).toEqual({ caption: 20, below: 20 });
    });

    it('reads a loaded Consolidate lead inside the info box: its caption from the tab panel, the next block an unpadded child below it (DS-INSET-4 lead, UX-P5.fix-32)', () => {
        // The loaded form: the info box pads 20, the lead is its first child with no padding and a 20 end margin, the description follows.
        document.querySelector('[data-testid="package-details-panel"] [role="tablist"]')?.insertAdjacentHTML('afterend', [
            '<div role="tabpanel" data-rect="600,101,900,700">',
            '<div class="nuiget-details-info nuiget-details-info--led" style="padding-top: 20px" data-rect="600,101,900,600">',
            '<div class="nuiget-details-lead" data-rect="620,121,880,220">',
            '<section data-testid="consolidate-projects" data-rect="620,121,880,220"><h3 data-rect="620,121,880,139">Projects</h3></section>',
            '</div>',
            '<p class="nuiget-details-description" data-rect="620,240,880,258">Json.NET</p>',
            '</div>',
            '</div>',
        ].join(''));
        expect(collect().endOfP0.stateCells.detailsLead).toEqual({ caption: 20, below: 20 });
    });

    it('reads every list of the Details tab panel, a lead\'s and the facts\', each value\'s left and its term\'s (DS-ALIGN-1 pane, UX-P5.fix-32)', () => {
        // Today's form: the lead's lists put their values at 569, the facts' at 551.
        document.querySelector('[data-testid="package-details-panel"] [role="tablist"]')?.insertAdjacentHTML('afterend', [
            '<div role="tabpanel" data-rect="441,101,900,700">',
            '<div class="nuiget-details-lead" data-rect="441,101,900,240"><section class="nuiget-details-section" data-rect="461,121,880,240">',
            '<dl class="nuiget-property-list" data-rect="461,140,880,160"><dt data-rect="461,140,560,158">Gateway.csproj</dt><dd class="nuiget-property-value" data-rect="569,140,880,158">12.0.1</dd></dl>',
            '<dl class="nuiget-property-list" data-rect="461,180,880,200"><dt data-rect="461,180,560,198">Unresolved.csproj</dt><dd class="nuiget-property-value" data-rect="569,180,880,198">13.0.3</dd></dl>',
            '</section></div>',
            '<div class="nuiget-details-info" data-rect="441,240,900,600"><dl class="nuiget-property-list" data-rect="461,260,880,300"><dt data-rect="461,260,540,278">Version</dt><dd class="nuiget-property-value" data-rect="551,260,880,278">13.0.3</dd></dl></div>',
            '</div>',
        ].join(''));
        expect(collect().endOfP0.stateCells.detailsPaneLists).toEqual({ lists: 3, values: [{ value: 569, term: 461 }, { value: 569, term: 461 }, { value: 551, term: 461 }] });
    });

    it('reads a details section\'s lists: each visible value\'s left and its term\'s, one-row lists included, only where a section holds two lists (DS-ALIGN-1 section, UX-P5.fix-19)', () => {
        expect(collect().endOfP0.stateCells.detailsSections).toEqual([]);
        document.querySelector('[data-testid="package-details-panel"] [role="tablist"]')?.insertAdjacentHTML('afterend', [
            '<section class="nuiget-details-section" data-rect="620,121,880,300">',
            '<dl class="nuiget-property-list" data-rect="620,140,880,190">',
            '<dt class="nuiget-property-term" data-rect="620,140,680,158">App</dt><dd class="nuiget-property-value" data-rect="748,140,880,158">12.0.1</dd>',
            '<dt class="nuiget-property-term" data-rect="620,164,680,182">Lib</dt><dd class="nuiget-property-value" data-rect="748,164,880,182">13.0.2</dd>',
            '</dl>',
            '<div class="nuiget-details-block" data-rect="620,200,880,240">',
            '<dl class="nuiget-property-list" data-rect="620,220,880,238">',
            '<dt class="nuiget-property-term" data-rect="620,220,700,238">Catalog</dt><dd class="nuiget-property-value" data-rect="725,220,880,238">13.0.3</dd>',
            '</dl>',
            '</div>',
            '</section>',
            // A section with one list is not read.
            '<section class="nuiget-details-section" data-rect="620,300,880,340"><dl class="nuiget-property-list" data-rect="620,300,880,318">',
            '<dt class="nuiget-property-term" data-rect="620,300,680,318">Version</dt><dd class="nuiget-property-value" data-rect="748,300,880,318">1.0.0</dd>',
            '</dl></section>',
        ].join(''));
        expect(collect().endOfP0.stateCells.detailsSections).toEqual([{ lists: 2, values: [{ value: 748, term: 620 }, { value: 748, term: 620 }, { value: 725, term: 620 }] }]);
    });

    it('reads each banner of the details facts on boxes: its glyph from the pane and its inline padding (DS-INSET-4 facts-banner, UX-P5.fix-7)', () => {
        expect(collect().endOfP0.stateCells.detailsFactsBanner).toEqual([]);
        // A hidden banner is no banner; a banner outside the facts (the header's) is not read.
        document.querySelector('[data-testid="package-details-panel"]')?.insertAdjacentHTML('beforeend', [
            '<div class="nuiget-banner" style="padding-left: 0px" data-rect="620,80,880,100"><span class="nuiget-banner-icon" data-rect="620,82,636,98"></span></div>',
            '<div class="nuiget-details-info" style="padding-top: 20px" data-rect="600,140,900,600">',
            '<div class="nuiget-details-notice" data-rect="620,160,880,200">',
            '<div class="nuiget-banner nuiget-banner--warning" style="padding: 4px 20px" data-rect="620,164,880,200"><span class="nuiget-banner-icon" data-rect="640,170,656,186"></span><span class="nuiget-banner-text">Offline.</span></div>',
            '</div>',
            '<div style="display: none" data-rect="620,200,880,210"></div>',
            '<p class="nuiget-details-description" data-rect="620,212,880,230">A description.</p>',
            '<div class="nuiget-banner" style="display: none" data-rect="620,210,880,230"><span class="nuiget-banner-icon" data-rect="620,212,636,228"></span></div>',
            '</div>',
        ].join(''));
        // The wrapper's next visible sibling is the next block (the hidden one is skipped); the banner's top is read from the facts'
        // content box (UX-P5.fix-7, GOLDEN ruling 1, DO 4).
        expect(collect().endOfP0.stateCells.detailsFactsBanner).toEqual([{ start: 40, padStart: 20, padEnd: 20, top: 4, padTop: 4, padBottom: 4, below: 12, inner: [] }]);
        // UX-P5.2b (design-advisor follow-up 1): a message in the notice is read 4 below the banner, the next block from the notice's end.
        document.querySelector('.nuiget-details-notice')?.insertAdjacentHTML('beforeend', '<p class="nuiget-details-note" data-rect="620,204,880,208">Moved.</p>');
        expect(collect().endOfP0.stateCells.detailsFactsBanner).toEqual([{ start: 40, padStart: 20, padEnd: 20, top: 4, padTop: 4, padBottom: 4, below: 4, inner: [4] }]);
    });

    it('reads a dialog\'s check boxes outside list rows, and the add form\'s banner from the URL field\'s edge (UX-P5.fix-9)', () => {
        expect(collect().endOfP0.stateCells.dialogCheckLabels).toEqual([]);
        expect(collect().endOfP0.stateCells.formMessages).toEqual([]);
        document.body.insertAdjacentHTML('beforeend', [
            '<div class="nuiget-dialog" data-rect="200,100,700,600"><div data-testid="add-source-panel" data-rect="220,120,680,400">',
            '<div data-testid="add-source-url" data-rect="240,140,660,166"></div>',
            '<div class="nuiget-banner" style="padding: 4px 16px" data-rect="240,170,660,190"><span class="nuiget-banner-icon" data-rect="256,172,272,188"></span></div>',
            '<label class="nuiget-dialog-option" style="color: rgb(1, 2, 3)" data-rect="240,200,660,218"><input type="checkbox" disabled aria-describedby="note" data-rect="240,200,258,218">Store the password encrypted</label>',
            '<span id="note" data-rect="240,220,660,238">Stored in clear text.</span>',
            '<div class="nuiget-source-row" data-rect="240,240,660,262"><input type="checkbox" data-rect="240,242,258,260"></div>',
            '<div class="nuiget-multi-install" data-rect="240,264,660,286"><input type="checkbox" data-rect="240,266,258,284"></div>',
            '<input type="checkbox" id="insecure" data-rect="240,290,258,308"><label for="insecure" data-rect="262,290,660,308">Allow an insecure connection</label>',
            '</div></div>',
        ].join(''));
        // A list row's and the multi-install picker's boxes are left out; a box named by label[for] is read.
        expect(collect().endOfP0.stateCells.dialogCheckLabels?.map(box => box.label)).toEqual(['Store the password encrypted', 'Allow an insecure connection']);
        expect(collect().endOfP0.stateCells.dialogCheckLabels?.[0]).toEqual({ label: 'Store the password encrypted', described: ['Stored in clear text.'], disabled: true, colour: 'rgb(1, 2, 3)', opacity: '1' });
        expect(collect().endOfP0.stateCells.formMessages).toEqual([{ start: 16, pad: '4px 16px' }]);
    });

    it('reads each visible advisory line of the details pane: its severity word, its glyph\'s codicon and colour (DS-STATE-4 advisories, UX-P5.2b)', () => {
        expect(collect().endOfP0.stateCells.detailsAdvisories?.lines).toEqual([]);
        document.querySelector('[data-testid="package-details-panel"]')?.insertAdjacentHTML('beforeend', [
            '<ul data-rect="600,300,900,360">',
            '<li class="nuiget-details-vulnerability nuiget-details-vulnerability--error" data-rect="620,300,880,318"><svg data-codicon="error" style="color: rgb(241, 76, 76)" data-rect="620,301,636,317"></svg><span>High severity</span><a href="https://a.test/1">Advisory</a></li>',
            '<li class="nuiget-details-vulnerability" style="display: none" data-rect="620,320,880,338"><svg data-codicon="info"></svg><span>Low severity</span></li>',
            '</ul>',
        ].join(''));
        expect(collect().endOfP0.stateCells.detailsAdvisories?.lines).toEqual([{ word: 'High', codicon: 'error', colour: 'rgb(241, 76, 76)' }]);
    });

    it('marks a focused control inside a dialog as in the layer, and one outside as not (DS-FOCUS-3 dialog-focus, UX-P5.fix-2)', () => {
        document.body.insertAdjacentHTML('beforeend', '<div class="nuiget-dialog-layer" data-rect="0,0,900,700"><div class="nuiget-dialog" data-rect="200,200,700,400"><button class="nuiget-button" data-testid="confirm-dialog-cancel" data-rect="600,360,680,386">Cancel</button></div></div>');
        (document.querySelector('[data-testid="confirm-dialog-cancel"]') as HTMLButtonElement).focus();
        expect(collect().endOfP0.focus).toMatchObject({ kind: 'button', label: '[confirm-dialog-cancel]', inLayer: true });
        (document.querySelector('[data-testid="select-all-button"]') as HTMLButtonElement).focus();
        expect(collect().endOfP0.focus).toMatchObject({ kind: 'button', inLayer: false });
    });

    it('reads a text button and a dialog option\'s box disabled while focused (aria-disabled) as disabled (UX-P5.fix-20)', () => {
        const button = document.createElement('button');
        button.className = 'nuiget-button';
        button.setAttribute('aria-disabled', 'true');
        button.setAttribute('data-rect', '16,80,100,106');
        (document.querySelector('[data-testid="nuiget-app"]') as HTMLElement).append(button);
        expect(collect().heights.buttons.at(-1)).toMatchObject({ disabled: true });
        document.body.insertAdjacentHTML('beforeend', '<div class="nuiget-dialog" data-rect="200,100,700,600"><label class="nuiget-dialog-option" data-rect="240,200,660,218"><input type="checkbox" aria-disabled="true" data-rect="240,200,258,218">Store the password encrypted</label></div>');
        expect(collect().endOfP0.stateCells.dialogCheckLabels?.[0]).toMatchObject({ label: 'Store the password encrypted', disabled: true });
    });

    it('names a focused section header by its toggle; an action icon button inside the header is an icon button (DS-FOCUS-1, UX-P5.fix-20)', () => {
        document.body.insertAdjacentHTML('beforeend', '<div class="nuiget-section-header" data-variant="pane" data-rect="0,0,300,22"><button class="nuiget-section-toggle" data-testid="section-header-p520" data-rect="0,0,260,22">Installed</button><button class="nuiget-icon-button" data-testid="section-action-p520" data-rect="270,1,290,21"></button></div>');
        (document.querySelector('[data-testid="section-header-p520"]') as HTMLButtonElement).focus();
        expect(collect().endOfP0.focus).toMatchObject({ kind: 'header', label: '[section-header-p520]' });
        (document.querySelector('[data-testid="section-action-p520"]') as HTMLButtonElement).focus();
        expect(collect().endOfP0.focus?.kind).toBe('icon-button');
    });

    it('reads the topmost dialog\'s list items, never a lead or a covered dialog\'s (DS-COPY-2 dialog-list, UX-P4.fix-5)', () => {
        expect(collect().endOfP0.stateCells.dialogListItems).toBeUndefined();
        document.body.insertAdjacentHTML('beforeend', [
            '<div class="nuiget-dialog-layer" data-rect="0,0,900,700"><div class="nuiget-dialog covered" data-rect="100,100,800,600">',
            '<ul class="nuiget-dialog-list" data-rect="120,140,780,200"><li data-rect="120,140,780,160">Covered: 1.0.0 → 2.0.0</li></ul>',
            '<div class="nuiget-dialog-body" data-rect="120,210,780,580">',
            '<div class="nuiget-dialog" data-rect="200,220,700,500">',
            '<div class="nuiget-dialog-group"><p class="nuiget-dialog-lead" data-rect="220,240,680,258">In App:</p>',
            '<ul class="nuiget-dialog-list" data-rect="220,260,680,300"><li data-rect="220,260,680,278"> Dapper 2.1.35 → 2.1.89 </li><li style="display: none" data-rect="220,280,680,298">Hidden 1.0.0 → 1.0.1</li></ul></div>',
            '</div></div></div></div>',
        ].join(''));
        expect(collect().endOfP0.stateCells.dialogListItems).toEqual(['Dapper 2.1.35 → 2.1.89']);
    });

    it('reads a dialog list item\'s lines by text range, whatever its markup: its pieces, its arrows and its content width (DS-OVERFLOW-7, UX-P4.fix-14)', () => {
        // "Abstractions" on two lines and the arrow apart from its version: the facts the clause judges. The item's lines are its
        // pieces' (three tops), never a whole-item range's, which would also hold the parts' boxes.
        const pieces = {
            'Microsoft.Extensions.AI.Abstractions 9.0.0 → 9.1.0': '220,250,440,268',
            'Microsoft.': '220,260,290,278', 'Extensions.': '290,260,360,278', 'AI.': '360,260,380,278', 'Abstractions': '380,260,440,278|220,278,250,296',
            '9.0.0': '255,278,300,296', '→': '305,278,320,296', '9.1.0': '220,296,260,314',
        };
        document.body.insertAdjacentHTML('beforeend', [
            '<div class="nuiget-dialog-layer" data-rect="0,0,900,700"><div class="nuiget-dialog" data-rect="200,220,460,500"><div class="nuiget-dialog-body" data-rect="210,230,450,480">',
            `<ul class="nuiget-dialog-list" data-rect="220,260,440,320"><li data-rect="220,260,440,314" data-pieces='${JSON.stringify(pieces)}'>Microsoft.<wbr>Extensions.<wbr>AI.<wbr>Abstractions <span class="nuiget-dialog-item-part">9.0.0</span> <span class="nuiget-dialog-item-part">→ 9.1.0</span></li></ul>`,
            '</div></div></div>',
        ].join(''));
        expect(collect().endOfP0.stateCells.dialogListLines).toEqual([{
            text: 'Microsoft.Extensions.AI.Abstractions 9.0.0 → 9.1.0', width: 220, lines: 3,
            pieces: [
                { text: 'Microsoft.', lines: 1, width: 70 }, { text: 'Extensions.', lines: 1, width: 70 }, { text: 'AI.', lines: 1, width: 20 },
                { text: 'Abstractions', lines: 2, width: 90 }, { text: '9.0.0', lines: 1, width: 45 }, { text: '→', lines: 1, width: 15 }, { text: '9.1.0', lines: 1, width: 40 },
            ],
            arrows: [{ sameLine: false, width: 55 }],
        }]);
    });

    it('reads the busy rows: the option\'s aria-busy, the spinner glyph\'s box and colour, the action slot\'s end, the buttons left in it and the status (DS-STATE-6, UX-P4.fix-13)', () => {
        document.head.insertAdjacentHTML('beforeend', '<style id="busy-rows">.nuiget-spinner svg { color: rgb(204, 204, 204); } .nuiget-row-actions--current .nuiget-spinner svg { color: rgb(255, 255, 255); }</style>');
        const list = document.querySelector('.nuiget-list') as HTMLElement;
        list.insertAdjacentHTML('afterbegin', [
            '<div id="busy" class="nuiget-row nuiget-row--comfortable nuiget-row--busy" data-testid="package-row-fluentvalidation" data-rect="0,100,408,172">',
            '<div class="nuiget-row-option" role="option" aria-busy="true" data-rect="0,100,408,172"><span class="nuiget-row-status" data-rect="100,140,190,156">Uninstalling</span></div>',
            '<div class="nuiget-row-actions" aria-hidden="true" data-rect="378,124,402,148"><span class="nuiget-spinner" data-rect="378,124,402,148"><svg data-codicon="loading" data-rect="382,128,398,144"></svg></span></div>',
            '</div>',
            // A busy current row: its slot's band, read as the icon buttons' is, for the colour role (UX-P4.fix-15).
            '<div id="busy-current" class="nuiget-row nuiget-row--comfortable nuiget-row--busy" data-testid="package-row-serilog" data-rect="0,300,408,372">',
            '<div class="nuiget-row-option" role="option" aria-busy="true" data-rect="0,300,408,372"><span class="nuiget-row-status" data-rect="100,340,190,356">Updating</span></div>',
            '<div class="nuiget-row-actions nuiget-row-actions--current" aria-hidden="true" data-rect="380,325,402,347"><span class="nuiget-spinner" data-rect="380,325,402,347"><svg data-codicon="loading" data-rect="383,328,399,344"></svg></span></div>',
            '</div>',
            // A busy selected row in a focused multi-selectable list: the three facts DS-ICON-2's role reads.
            '<div id="busy-multi" class="nuiget-listbox" aria-multiselectable="true" data-rect="0,400,408,472">',
            '<div class="nuiget-row nuiget-row--comfortable nuiget-row--busy" data-testid="package-row-newtonsoft.json" data-rect="0,400,408,472">',
            '<div id="busy-multi-option" class="nuiget-row-option" role="option" tabindex="0" aria-busy="true" data-rect="0,400,408,472"><span class="nuiget-row-status" data-rect="100,440,190,456">Queued</span></div>',
            '<div class="nuiget-row-actions nuiget-row-actions--selected" aria-hidden="true" data-rect="380,425,402,447"><span class="nuiget-spinner" data-rect="380,425,402,447"><svg data-codicon="loading" data-rect="383,428,399,444"></svg></span></div>',
            '</div></div>',
            '<div id="idle" class="nuiget-row nuiget-row--comfortable" data-testid="package-row-dapper" data-rect="0,176,408,248"><div class="nuiget-row-option" role="option" data-rect="0,176,408,248"></div>',
            '<div class="nuiget-row-actions" data-rect="380,201,402,223"><button data-testid="row-action-uninstall" data-rect="380,201,402,223"></button></div></div>',
        ].join(''));
        try {
            (document.getElementById('busy-multi-option') as HTMLElement).focus();
            // One entry per busy row; the idle row yields none.
            expect(collect().endOfP0.stateCells.busyRows).toEqual([{
                testId: 'package-row-fluentvalidation', ariaBusy: true, glyph: { w: 16, h: 16 }, colour: 'rgb(204, 204, 204)',
                slotEnd: 6, glyphEnd: 10, centreDy: 0, actions: 0, status: 'Uninstalling', band: undefined, listFocused: false, multi: false,
            }, {
                testId: 'package-row-serilog', ariaBusy: true, glyph: { w: 16, h: 16 }, colour: 'rgb(255, 255, 255)',
                slotEnd: 6, glyphEnd: 9, centreDy: 0, actions: 0, status: 'Updating', band: 'current', listFocused: false, multi: false,
            }, {
                testId: 'package-row-newtonsoft.json', ariaBusy: true, glyph: { w: 16, h: 16 }, colour: 'rgb(204, 204, 204)',
                slotEnd: 6, glyphEnd: 9, centreDy: 0, actions: 0, status: 'Queued', band: 'selected', listFocused: true, multi: true,
            }]);
        } finally {
            document.getElementById('busy')?.remove();
            document.getElementById('busy-current')?.remove();
            document.getElementById('busy-multi')?.remove();
            document.getElementById('idle')?.remove();
            document.getElementById('busy-rows')?.remove();
        }
    });

    it('reads a busy row\'s status word against its parts span: whole, gone past the span, cut on either axis, or read out only; a separated part wholly past its parts span is set apart on any comfortable row, a child of a line without the span never (DS-STATE-6, DS-ROW-5, UX-P7.fix-12, UX-P7.fix-13)', () => {
        const bounds = Range.prototype.getBoundingClientRect;
        // UX-P7.fix-13: the separated parts sit in the span .nuiget-row-parts after the version, its one clipped line.
        const busyRow = (id: string, top: number, status: string, statusRect: string, extra = '') =>
            `<div id="${id}" class="nuiget-row nuiget-row--comfortable nuiget-row--busy" data-testid="package-row-${id}" data-rect="0,${top},408,${top + 40}">`
            + `<div class="nuiget-row-option" role="option" aria-busy="true" data-rect="0,${top},408,${top + 40}"><span class="nuiget-row-name" data-rect="100,${top},200,${top + 16}" data-text="100,${top},200,${top + 16}">${id}</span>`
            + `<span class="nuiget-row-line nuiget-row-facts" data-rect="100,${top + 20},300,${top + 36}"><span class="nuiget-row-version" data-rect="100,${top + 20},160,${top + 36}">1.0.0</span>`
            + `<span class="nuiget-row-parts" data-rect="160,${top + 20},300,${top + 36}"><span class="nuiget-row-status${extra}" data-rect="${statusRect}">${status}</span></span></span></div>`
            + `<div class="nuiget-row-actions" aria-hidden="true" data-rect="378,${top + 8},402,${top + 32}"><span class="nuiget-spinner" data-rect="378,${top + 8},402,${top + 32}"><svg data-codicon="loading" data-rect="382,${top + 12},398,${top + 28}"></svg></span></div></div>`;
        const list = document.querySelector('.nuiget-list') as HTMLElement;
        list.insertAdjacentHTML('afterbegin', [
            // Whole: inside its span and its text no wider than its box.
            busyRow('whole', 100, 'Uninstalling', '170,120,280,136'),
            // Gone: wrapped onto the span's second line, which the span clips.
            busyRow('gone', 150, 'Queued', '160,186,210,202'),
            // Cut on the inline axis: its text runs past its box ("Up…").
            busyRow('cut', 200, 'Updating', '170,220,200,236'),
            // A sliver of a second line: only partly past the span's bottom.
            busyRow('sliver', 250, 'Restoring', '160,280,220,296'),
            // A compact row's word is read out only.
            busyRow('hidden', 300, 'Installing', '0,0,1,1', ' nuiget-visually-hidden'),
            // An idle row whose authors wrapped wholly past its parts span: set apart as well.
            '<div id="idle-parts" class="nuiget-row nuiget-row--comfortable" data-testid="package-row-idle-parts" data-rect="0,350,408,390"><div class="nuiget-row-option" role="option" data-rect="0,350,408,390">'
            + '<span class="nuiget-row-name" data-rect="100,350,200,366" data-text="100,350,200,366">idle-parts</span>'
            + '<span class="nuiget-row-line nuiget-row-facts" data-rect="100,370,300,386"><span class="nuiget-row-version" data-rect="100,370,160,386">2.0.0</span>'
            + '<span class="nuiget-row-parts" data-rect="160,370,300,386"><span class="nuiget-row-authors nuiget-row-sep" data-rect="160,386,260,402">Sam Saffron</span></span></span></div></div>',
            // A child of a line without the span lies past its line: judged as any line child, busy or idle, never set apart.
            '<div id="old-busy" class="nuiget-row nuiget-row--comfortable nuiget-row--busy" data-testid="package-row-old-busy" data-rect="0,400,408,440"><div class="nuiget-row-option" role="option" aria-busy="true" data-rect="0,400,408,440">'
            + '<span class="nuiget-row-name" data-rect="100,400,200,416" data-text="100,400,200,416">old-busy</span>'
            + '<span class="nuiget-row-line nuiget-row-facts" data-rect="100,420,300,436"><span class="nuiget-row-version" data-rect="100,420,160,436">3.0.0</span>'
            + '<span class="nuiget-row-status" data-rect="100,436,150,452">Queued</span></span></div></div>',
            '<div id="idle-past" class="nuiget-row nuiget-row--comfortable" data-testid="package-row-idle" data-rect="0,450,408,490"><div class="nuiget-row-option" role="option" data-rect="0,450,408,490">'
            + '<span class="nuiget-row-name" data-rect="100,450,200,466" data-text="100,450,200,466">idle</span>'
            + '<span class="nuiget-row-line nuiget-row-facts" data-rect="100,470,300,486"><span class="nuiget-row-version" data-rect="100,486,160,502">2.0.0</span></span></div></div>',
        ].join(''));
        const rights: Record<string, number> = { Uninstalling: 270, Queued: 150, Updating: 230, Restoring: 210, Installing: 1 };
        try {
            // Without a Range rect (jsdom has none) only the readings that need none are made.
            expect(collect().endOfP0.stateCells.busyRows?.map(row => [row.testId, row.statusFit])).toEqual([
                ['package-row-whole', undefined], ['package-row-gone', 'gone'], ['package-row-cut', undefined], ['package-row-sliver', undefined], ['package-row-hidden', 'hidden'],
                ['package-row-old-busy', 'gone'],
            ]);
            Range.prototype.getBoundingClientRect = function (this: Range & { node?: Node }) {
                return rect(`0,0,${rights[this.node?.textContent ?? ''] ?? 0},10`) as DOMRect;
            };
            const layout = collect();
            expect(layout.endOfP0.stateCells.busyRows?.map(row => [row.testId, row.statusFit])).toEqual([
                ['package-row-whole', 'whole'], ['package-row-gone', 'gone'], ['package-row-cut', 'cut'], ['package-row-sliver', 'cut'], ['package-row-hidden', 'hidden'],
                ['package-row-old-busy', 'gone'],
            ]);
            const children = (name: string) => layout.rows.find(row => row.name === name)?.lineChildren;
            // The span's word wholly past it is set apart; the sliver is still judged; an idle row's part past its span is set apart too.
            expect(children('gone')).toContainEqual({ name: 'nuiget-row-status', sliced: false, plain: false, past: true });
            expect(children('sliver')).toContainEqual({ name: 'nuiget-row-status', sliced: false, plain: false });
            expect(children('idle-parts')).toEqual([{ name: 'nuiget-row-version', sliced: false, plain: false }, { name: 'nuiget-row-authors', sliced: false, plain: false, past: true }]);
            // Without the span no child is set apart, the busy row's word included (no busy skip since UX-P7.fix-13).
            expect(children('old-busy')).toEqual([{ name: 'nuiget-row-version', sliced: false, plain: false }, { name: 'nuiget-row-status', sliced: false, plain: false }]);
            expect(children('idle')).toEqual([{ name: 'nuiget-row-version', sliced: false, plain: false }]);
        } finally {
            Range.prototype.getBoundingClientRect = bounds;
            for (const id of ['whole', 'gone', 'cut', 'sliver', 'hidden', 'idle-parts', 'old-busy', 'idle-past']) {
                document.getElementById(id)?.remove();
            }
        }
    });

    it('reads each separated part of a comfortable row in either markup: drawn or not against its parts span or line, its floor from the separator\'s margins and the dot and ellipsis, cut and sliver; the authors\' drawn and room inside the span; none on a compact row or for an unseparated first part (DS-ROW-5, PF-3a, UX-P7.fix-13)', () => {
        const bounds = Range.prototype.getBoundingClientRect;
        // jsdom computes no pseudo-element: the separator's ::before answers the margins Chromium resolves (var(--nuiget-space-3)).
        const computed = window.getComputedStyle;
        const pseudo = vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element, which?: string | null) =>
            (which === '::before' ? { marginInlineStart: '6px', marginInlineEnd: '6px' } as CSSStyleDeclaration : computed.call(window, el)));
        const measured: string[] = [];
        const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText: (text: string) => { measured.push(text); return { width: 5 }; } } as unknown as CanvasRenderingContext2D);
        const row = (id: string, top: number, facts: string, compact = false) =>
            `<div id="${id}" class="nuiget-row nuiget-row--${compact ? 'compact' : 'comfortable'}" data-testid="package-row-${id}" data-rect="0,${top},408,${top + 40}"><div class="nuiget-row-option" role="option" data-rect="0,${top},408,${top + 40}">`
            + `<span class="nuiget-row-name" data-rect="100,${top},200,${top + 16}" data-text="100,${top},200,${top + 16}">${id}</span>`
            + `<span class="nuiget-row-line nuiget-row-facts" data-rect="100,${top + 20},300,${top + 36}"><span class="nuiget-row-version" data-rect="100,${top + 20},160,${top + 36}">1.0.0</span>${facts}</span></div></div>`;
        const list = document.querySelector('.nuiget-list') as HTMLElement;
        list.insertAdjacentHTML('afterbegin', [
            // The span: the meta whole, the authors cut, the status gone past the span.
            row('spanned', 100, '<span class="nuiget-row-parts" data-rect="160,120,300,136">'
                + '<span class="nuiget-row-status nuiget-row-sep" data-rect="160,136,220,152">Queued</span>'
                + '<span class="nuiget-row-authors nuiget-row-sep" data-rect="160,120,210,136">Sam Saffron</span>'
                + '<span class="nuiget-row-meta nuiget-row-sep" data-rect="210,120,300,136">1.2M downloads</span></span>'),
            // Without the span: a part only partly past its line is a sliver; a read-out-only word is left out.
            row('lined', 150, '<span class="nuiget-row-authors nuiget-row-sep" data-rect="160,170,220,192">Nick Craver</span>'
                + '<span class="nuiget-row-status nuiget-row-sep nuiget-visually-hidden" data-rect="0,0,1,1">Updating</span>'),
            row('compact', 200, '<span class="nuiget-row-authors nuiget-row-sep" data-rect="160,220,220,236">Marc Gravell</span>', true),
            // The authors wrapped past the span with their floor's width kept: not drawn.
            row('wrapped', 250, '<span class="nuiget-row-parts" data-rect="160,270,300,286">'
                + '<span class="nuiget-row-authors nuiget-row-sep" data-rect="160,286,230,302">Jon Skeet</span>'
                + '<span class="nuiget-row-meta nuiget-row-sep" data-rect="160,270,250,286">9M downloads</span></span>'),
            // No version before it: the first part carries no separator and is no separated part.
            '<div id="unseparated" class="nuiget-row nuiget-row--comfortable" data-testid="package-row-unseparated" data-rect="0,300,408,340"><div class="nuiget-row-option" role="option" data-rect="0,300,408,340">'
            + '<span class="nuiget-row-name" data-rect="100,300,200,316" data-text="100,300,200,316">unseparated</span>'
            + '<span class="nuiget-row-line nuiget-row-facts" data-rect="100,320,300,336"><span class="nuiget-row-parts" data-rect="100,320,300,336">'
            + '<span class="nuiget-row-authors" data-rect="100,320,160,336">Ann Lee</span></span></span></div></div>',
        ].join(''));
        // The span cancels the gap after the version with the separator's negative start margin; the authors' room pays it back.
        (document.querySelector('#spanned .nuiget-row-parts') as HTMLElement).style.marginLeft = '-6px';
        Object.defineProperty(document.querySelector('#spanned .nuiget-row-authors'), 'scrollWidth', { configurable: true, value: 80 });
        Object.defineProperty(document.querySelector('#wrapped .nuiget-row-authors'), 'scrollWidth', { configurable: true, value: 120 });
        const rights: Record<string, number> = { Queued: 210, 'Sam Saffron': 230, '1.2M downloads': 290, 'Nick Craver': 215 };
        try {
            Range.prototype.getBoundingClientRect = function (this: Range & { node?: Node }) {
                return rect(`0,0,${rights[this.node?.textContent ?? ''] ?? 0},10`) as DOMRect;
            };
            const rows = collect().rows;
            const parts = (name: string) => rows.find(r => r.name === name)?.separatedParts;
            const need = 6 + 6 + 5 + 5;
            expect(parts('spanned')).toEqual([
                { part: 'status', rank: 2, drawn: false, width: 60, need, cut: false, sliver: false },
                { part: 'authors', rank: 1, drawn: true, width: 50, need, cut: true, sliver: false },
                { part: 'meta', rank: 0, drawn: true, width: 90, need, cut: false, sliver: false },
            ]);
            expect(parts('lined')).toEqual([{ part: 'authors', rank: 1, drawn: true, width: 60, need, cut: false, sliver: true }]);
            expect(rows.find(r => r.name === 'compact')).not.toHaveProperty('separatedParts');
            expect(parts('unseparated')).toEqual([]);
            // The authors inside the span: 200 of line less the version's 60, plus the span's 6 back, less the drawn meta's 90
            // (the status past the span pays nothing); wrapped past the span they are not drawn.
            expect(rows.find(r => r.name === 'spanned')?.authors).toEqual({ width: 50, need: 80, room: 56, drawn: true });
            expect(rows.find(r => r.name === 'wrapped')?.authors).toEqual({ width: 70, need: 120, room: 50, drawn: false });
            expect(parts('wrapped')).toEqual([
                { part: 'authors', rank: 1, drawn: false, width: 70, need, cut: false, sliver: false },
                { part: 'meta', rank: 0, drawn: true, width: 90, need, cut: false, sliver: false },
            ]);
            expect(measured).toEqual(expect.arrayContaining(['\u00b7', '\u2026']));
        } finally {
            Range.prototype.getBoundingClientRect = bounds;
            canvas.mockRestore();
            pseudo.mockRestore();
            for (const id of ['spanned', 'lined', 'compact', 'wrapped', 'unseparated']) {
                document.getElementById(id)?.remove();
            }
        }
    });

    it('adds a Verified mark the part holds to its need, from its computed width or else its box, and nothing for a part without one (DS-ROW-5, DS-ICON-4, UX-P7.fix-13)', () => {
        const computed = window.getComputedStyle;
        const pseudo = vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element, which?: string | null) =>
            (which === '::before' ? { marginInlineStart: '6px', marginInlineEnd: '6px' } as CSSStyleDeclaration : computed.call(window, el)));
        const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText: () => ({ width: 5 }) } as unknown as CanvasRenderingContext2D);
        const row = (id: string, top: number, authors: string) =>
            `<div id="${id}" class="nuiget-row nuiget-row--comfortable" data-testid="package-row-${id}" data-rect="0,${top},408,${top + 40}"><div class="nuiget-row-option" role="option" data-rect="0,${top},408,${top + 40}">`
            + `<span class="nuiget-row-name" data-rect="100,${top},200,${top + 16}" data-text="100,${top},200,${top + 16}">${id}</span>`
            + `<span class="nuiget-row-line nuiget-row-facts" data-rect="100,${top + 20},300,${top + 36}"><span class="nuiget-row-version" data-rect="100,${top + 20},160,${top + 36}">1.0.0</span>`
            + `<span class="nuiget-row-parts" data-rect="160,${top + 20},300,${top + 36}"><span class="nuiget-row-authors nuiget-row-sep" data-rect="160,${top + 20},191,${top + 36}">${authors}</span></span></span></div></div>`;
        const list = document.querySelector('.nuiget-list') as HTMLElement;
        list.insertAdjacentHTML('afterbegin', [
            // The mark's computed width, read whether or not the ellipsis hid it.
            row('styled', 100, '<svg class="nuiget-verified" style="width: 12px" data-rect="172,124,184,136"></svg> Shay Rojansky'),
            // No resolved width: the mark's box.
            row('boxed', 150, '<svg class="nuiget-verified" data-rect="172,174,186,186"></svg> Michael Wolfenden'),
            row('plain', 200, 'Mehdi Khalili'),
        ].join(''));
        try {
            const rows = collect().rows;
            const need = (name: string) => rows.find(r => r.name === name)?.separatedParts?.[0]?.need;
            expect(need('styled')).toBe(6 + 6 + 5 + 12 + 5);
            expect(need('boxed')).toBe(6 + 6 + 5 + 14 + 5);
            expect(need('plain')).toBe(6 + 6 + 5 + 5);
        } finally {
            canvas.mockRestore();
            pseudo.mockRestore();
            for (const id of ['styled', 'boxed', 'plain']) {
                document.getElementById(id)?.remove();
            }
        }
    });

    it('reads each pane-header spinner glyph\'s computed colour, and none from a row\'s spinner (DS-ICON-2, UX-P4.fix-15)', () => {
        document.head.insertAdjacentHTML('beforeend', '<style id="header-spinners">.nuiget-spinner svg { color: rgb(140, 140, 140); }</style>');
        const list = document.querySelector('.nuiget-list') as HTMLElement;
        list.insertAdjacentHTML('afterbegin', [
            '<div id="header" class="nuiget-section-header" data-testid="section-box-installed" data-rect="0,100,300,122"><span class="nuiget-section-toggle" data-testid="section-header-installed" data-rect="0,100,300,122"><span class="nuiget-spinner" data-rect="80,103,96,119"><svg data-codicon="loading" data-rect="80,103,96,119"></svg></span></span></div>',
            '<div id="row" class="nuiget-row nuiget-row--busy" data-rect="0,130,300,152"><div class="nuiget-row-actions" data-rect="270,130,292,152"><span class="nuiget-spinner" data-rect="270,130,292,152"><svg data-codicon="loading" data-rect="273,133,289,149"></svg></span></div></div>',
        ].join(''));
        try {
            const cells = collect().endOfP0.stateCells;
            expect(cells.headerSpinners).toBe(1);
            expect(cells.headerSpinnerColours).toEqual(['rgb(140, 140, 140)']);
        } finally {
            document.getElementById('header')?.remove();
            document.getElementById('row')?.remove();
            document.getElementById('header-spinners')?.remove();
        }
    });

    it('reads each section header chevron\'s computed colour, expanded or collapsed, and no other chevron (DS-ICON-2, UX-P4.fix-18)', () => {
        document.head.insertAdjacentHTML('beforeend', '<style id="header-chevrons">.nuiget-section-chevron { color: rgb(140, 140, 140); } .nuiget-section-chevron--expanded { color: rgb(96, 96, 96); }</style>');
        const list = document.querySelector('.nuiget-list') as HTMLElement;
        list.insertAdjacentHTML('afterbegin', [
            '<div id="pane" class="nuiget-section-header" data-variant="pane" data-testid="section-box-installed" data-rect="0,100,300,122"><span class="nuiget-section-toggle" data-testid="section-header-installed" data-rect="0,100,300,122"><svg class="nuiget-section-chevron nuiget-section-chevron--expanded" data-codicon="chevron-right" data-rect="4,103,20,119"></svg></span></div>',
            '<div id="level" class="nuiget-section-header" data-variant="level" data-testid="section-box-framework" data-rect="0,130,300,152"><span class="nuiget-section-toggle" data-testid="section-header-framework" data-rect="0,130,300,152"><svg class="nuiget-section-chevron" data-codicon="chevron-right" data-rect="12,133,28,149"></svg></span></div>',
            '<div id="stray" data-rect="0,160,300,182"><svg class="nuiget-section-chevron" data-codicon="chevron-right" data-rect="4,163,20,179"></svg></div>',
        ].join(''));
        try {
            const cells = collect().endOfP0.stateCells;
            expect(cells.headerChevronColours).toEqual(['rgb(96, 96, 96)', 'rgb(140, 140, 140)']);
        } finally {
            document.getElementById('pane')?.remove();
            document.getElementById('level')?.remove();
            document.getElementById('stray')?.remove();
            document.getElementById('header-chevrons')?.remove();
        }
    });

    it('collects the Installed cells: markers, bar, skeleton, empty state, banner, leaf and colour roles (UX-P2.8b)', () => {
        document.head.insertAdjacentHTML('beforeend', '<style id="state-cells">.nuiget-empty { text-align: start; padding-left: 20px; padding-right: 20px; padding-top: 8px; padding-bottom: 8px; row-gap: 8px; }</style>');
        const list = document.querySelector('.nuiget-list') as HTMLElement;
        list.insertAdjacentHTML('afterbegin', [
            '<div class="nuiget-progress" data-testid="installed-progress" data-rect="0,100,600,102"><div class="nuiget-progress-bar" data-rect="0,100,180,102"></div></div>',
            '<div class="nuiget-skeleton"><div class="nuiget-skeleton-row nuiget-skeleton-row--comfortable" data-rect="0,104,600,172"></div><div class="nuiget-skeleton-row nuiget-skeleton-row--comfortable" data-rect="0,176,600,244"></div></div>',
            '<div class="nuiget-empty" data-rect="0,250,600,290"><p class="nuiget-empty-text" data-rect="20,250,580,270" data-text="20,250,200,270">No packages installed.</p><button data-rect="20,270,320,290">Add</button></div>',
            '<div class="nuiget-banner nuiget-banner--error" data-rect="0,300,600,330"><svg class="nuiget-banner-icon" data-codicon="error" data-rect="16,306,32,322"></svg><span class="nuiget-banner-text" data-rect="40,306,500,322" data-text="40,306,300,322">It failed. </span><button data-rect="500,304,580,326">Retry</button></div>',
            '<div class="nuiget-row" data-row-kind="message" data-rect="0,340,600,368"><div class="nuiget-row-message" data-rect="0,340,600,368" data-text="40,342,300,366">A sentence. </div></div>',
        ].join(''));
        const collected = collect().endOfP0;
        const cells = collected.stateCells;
        expect(cells.testIds).toContain('installed-progress');
        expect(cells.skeletonRows).toBe(2);
        expect(cells.progressTop).toBe(100);
        expect(cells.contentTop).toBeGreaterThanOrEqual(100);
        expect(cells.empties).toEqual([{ textAlign: 'start', paddingLeft: 20, paddingRight: 20, paddingTop: 8, paddingBottom: 8, gap: 8, buttons: 1, buttonWidth: 300, width: 600 }]);
        expect(cells.banners).toEqual([{ severity: 'error', glyphs: ['error'], buttons: 1, text: 'It failed.' }]);
        expect([...new Set(cells.roles.map(role => role.key))]).toEqual(expect.arrayContaining(['--vscode-progressBar-background', '--vscode-problemsErrorIcon-foreground', '--vscode-descriptionForeground', '--vscode-list-hoverBackground']));
        expect(cells.roles.filter(role => role.role === 'skeleton')).toHaveLength(2);
        expect(collected.copyEnds).toContainEqual({ kind: 'banner', text: 'It failed.' });
        expect(collected.copyEnds).toContainEqual({ kind: 'leaf', text: 'A sentence.' });
        // A message row is not a package row.
        expect(cells.rows).toBe(collected.rows.length);
        expect(collected.rows.every(row => row.band.top !== 340)).toBe(true);
        document.getElementById('state-cells')?.remove();
    });

    it('reads a compact row\'s band inside the option\'s margin and its action from that band (UX-P3.7a)', () => {
        document.querySelector('.nuiget-list')?.insertAdjacentHTML('beforeend', '<div class="nuiget-row nuiget-row--compact" data-rect="0,400,300,422"><div class="nuiget-row-option nuiget-row-option--compact" role="option" style="margin-left: 4px; margin-right: 4px" data-rect="4,400,296,422"><span class="nuiget-row-name" data-rect="28,403,100,419" data-text="28,403,90,419">Polly</span></div><div class="nuiget-row-actions"><button data-rect="268,400,290,422"></button></div></div>');
        const facts = collect();
        // DS-INSET-3 (a): the action ends 6 inside the inset band, not 10 inside the wrapper.
        expect(facts.rows.find(row => row.name === 'Polly')?.actionsEnd).toBe(6);
        // DS-ROW-3: the band is the wrapper inset by the option's margin, so a painted option coincides with it.
        expect(facts.endOfP0.rows.find(row => row.nameLeft === 28)?.band).toEqual({ left: 4, top: 400, right: 296, bottom: 422 });
    });

    it('reads a compact row\'s badges against its option and its list\'s width, a hidden badge as not shown (DS-ROW-5, DS-ROW-6, UX-P5.4)', () => {
        document.querySelector('.nuiget-list')?.insertAdjacentHTML('beforeend', '<div class="nuiget-listbox-root" data-rect="0,400,250,460"><div class="nuiget-row nuiget-row--compact" data-rect="0,400,250,422"><div class="nuiget-row-option nuiget-row-option--compact" role="option" data-rect="4,400,246,422">'
            + '<span class="nuiget-row-name" data-rect="28,403,120,419" data-text="28,403,120,419">Newtonsoft.Json</span><span class="nuiget-row-badges" data-rect="190,401,251,421"><span class="nuiget-badge nuiget-badge--label nuiget-badge--severity-error" data-rect="190,401,239,421">High</span><span class="nuiget-badge nuiget-badge--label nuiget-badge--warning" style="display: none" data-rect="0,0,0,0">Deprecated</span></span></div></div></div>');
        const newtonsoft = collect().rows.find(row => row.name === 'Newtonsoft.Json' && row.compact);
        expect(newtonsoft?.listWidth).toBe(250);
        expect(newtonsoft?.compactBadges).toEqual([{ severity: true, shown: true, described: false, out: 0 }, { severity: false, shown: false, described: false, out: 0 }]);
        // A badge past the option's right edge is read by how far it passes.
        (document.querySelector('.nuiget-badge--severity-error') as HTMLElement).setAttribute('data-rect', '200,401,249,421');
        expect(collect().rows.find(row => row.name === 'Newtonsoft.Json' && row.compact)?.compactBadges?.[0]).toEqual({ severity: true, shown: true, described: false, out: 3 });
        // Follow-up 1 (DO 4, 6): clipped to the line width with a clip-path, a badge is not shown, and its words are described when its
        // title is rendered and the option's aria-describedby names the slot; size alone never hides it.
        const deprecated = document.querySelector('.nuiget-badge--warning') as HTMLElement;
        deprecated.style.display = '';
        deprecated.setAttribute('data-rect', '190,401,191,402');
        deprecated.insertAdjacentHTML('beforeend', '<span class="nuiget-visually-hidden">This version is deprecated.</span>');
        const slot = document.querySelector('.nuiget-listbox-root .nuiget-row-badges') as HTMLElement;
        slot.id = 'row-badges-1';
        (slot.closest('.nuiget-row-option') as HTMLElement).setAttribute('aria-describedby', 'row-version-1 row-badges-1');
        expect(collect().rows.find(row => row.name === 'Newtonsoft.Json' && row.compact)?.compactBadges?.[1]).toEqual({ severity: false, shown: true, described: true, out: 0 });
        deprecated.style.clipPath = 'inset(50%)';
        expect(collect().rows.find(row => row.name === 'Newtonsoft.Json' && row.compact)?.compactBadges?.[1]).toEqual({ severity: false, shown: false, described: true, out: 0 });
        // DS-ROW-7's reader leaves the clipped badge out too.
        expect(collect().rowBadges.filter(badge => badge.name === 'Newtonsoft.Json')).toHaveLength(1);
        // A comfortable row carries neither fact.
        expect(collect().rows.find(row => row.name === 'Serilog')).not.toHaveProperty('compactBadges');
    });

    it('reads a cut compact version\'s width and the width of its first character plus the ellipsis, nothing elsewhere (DS-ROW-5, UX-P5.fix-17)', () => {
        document.querySelector('.nuiget-list')?.insertAdjacentHTML('beforeend', '<div class="nuiget-row nuiget-row--compact" data-rect="0,400,300,422"><div class="nuiget-row-option nuiget-row-option--compact" role="option" data-rect="4,400,296,422"><span class="nuiget-row-name" data-rect="28,403,254,419" data-text="28,403,254,419">Microsoft.Extensions.AI.Abstractions</span><span class="nuiget-row-version" data-rect="262,404,270,418" data-text="262,404,270,418">9.5.0</span></div></div>'
            + '<div class="nuiget-row nuiget-row--compact" data-rect="0,422,300,444"><div class="nuiget-row-option nuiget-row-option--compact" role="option" data-rect="4,422,296,444"><span class="nuiget-row-name" data-rect="28,425,60,441" data-text="28,425,60,441">Moq</span><span class="nuiget-row-version" data-rect="68,426,98,440" data-text="68,426,98,440">4.20.72</span></div></div>');
        const [cut, whole] = [...document.querySelectorAll('.nuiget-row--compact .nuiget-row-version')] as HTMLElement[];
        Object.defineProperty(cut, 'scrollWidth', { configurable: true, value: 28 });
        Object.defineProperty(whole, 'scrollWidth', { configurable: true, value: 30 });
        const measured: string[] = [];
        // jsdom has no canvas: the measured width stands in for Chromium's.
        const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText: (text: string) => { measured.push(text); return { width: 15.64 }; } } as unknown as CanvasRenderingContext2D);
        try {
            const rows = collect().rows;
            expect(rows.find(row => row.name === 'Microsoft.Extensions.AI.Abstractions')).toMatchObject({ compact: true, versionCut: true, versionWidth: 8, versionNeed: 15.6 });
            // The first character and the ellipsis, read once: a whole compact version and a comfortable row carry neither number.
            expect(measured).toEqual(['9…']);
            const moq = rows.find(row => row.name === 'Moq' && row.compact);
            expect(moq?.versionCut).toBe(false);
            expect(moq).not.toHaveProperty('versionNeed');
            expect(rows.find(row => row.name === 'Serilog')).not.toHaveProperty('versionWidth');
        } finally {
            canvas.mockRestore();
        }
        // Without a 2D context the width is read and the need is not: the clause prints it as not measurable.
        const none = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        try {
            expect(collect().rows.find(row => row.name === 'Microsoft.Extensions.AI.Abstractions')).toMatchObject({ versionWidth: 8, versionNeed: undefined });
        } finally {
            none.mockRestore();
        }
    });

    it('reads a source row: its check box centre less the centre of its name line (DS-ALIGN-2 lead-mark, UX-P5.fix-14)', () => {
        document.body.insertAdjacentHTML('beforeend', '<div class="nuiget-dialog" data-rect="200,100,700,600"><ul><li class="nuiget-source-row" data-rect="220,380,680,440"><span class="nuiget-checkbox"><input type="checkbox" class="nuiget-checkbox-input" data-rect="220,402,238,420"></span><span class="nuiget-source-text" data-rect="246,382,640,438"><label class="nuiget-source-name" data-rect="246,382,310,400">nuget.org</label></span></li></ul></div>');
        // The box centre (411) sits 20 below the name line's centre (391): today's centring on the whole block.
        expect(collect().endOfP0.stateCells.sourceRows).toEqual([{ name: 'nuget.org', delta: 20 }]);
    });

    it('reads a compact row that draws no version beside its badge slot: the slot start less the name box end, and the facts width (DS-ROW-5, UX-P5.fix-22)', () => {
        const rowHtml = (top: number, name: string, facts: string, badges: string) => `<div class="nuiget-row nuiget-row--compact" data-rect="0,${top},300,${top + 22}"><div class="nuiget-row-option nuiget-row-option--compact" role="option" data-rect="4,${top},296,${top + 22}"><span class="nuiget-row-name" data-rect="28,${top + 3},96,${top + 19}" data-text="28,${top + 3},96,${top + 19}">${name}</span>${facts}${badges}</div></div>`;
        const slot = (top: number) => `<span class="nuiget-row-badges" data-rect="108,${top + 2},160,${top + 20}"><span class="nuiget-badge nuiget-badge--severity-high" data-rect="108,${top + 2},160,${top + 20}">High</span></span>`;
        document.querySelector('.nuiget-list')?.insertAdjacentHTML('beforeend',
            // A zero-wide version in a facts line, a row with no version element, a drawn version, and a row with no badge slot.
            rowHtml(500, 'Newtonsoft.Json', '<span class="nuiget-row-facts" data-rect="102,503,102,519"><span class="nuiget-row-version" data-rect="102,503,102,519">13.0.1</span></span>', slot(500))
            + rowHtml(522, 'Humanizer.Core', '', slot(522))
            + rowHtml(544, 'Dapper', '<span class="nuiget-row-facts" data-rect="102,547,140,563"><span class="nuiget-row-version" data-rect="102,547,140,563">2.1.35</span></span>', slot(544))
            + rowHtml(566, 'Polly', '<span class="nuiget-row-facts" data-rect="102,569,102,585"><span class="nuiget-row-version" data-rect="102,569,102,585">8.4.2</span></span>', ''));
        const rows = collect().rows;
        // Two body gaps today: the slot starts 12 after the name's box; the zero-wide facts line has no width.
        expect(rows.find(row => row.name === 'Newtonsoft.Json' && row.compact)?.nameToBadge).toEqual({ gap: 12, facts: 0 });
        expect(rows.find(row => row.name === 'Humanizer.Core')?.nameToBadge).toEqual({ gap: 12, facts: 0 });
        // A drawn version or no badge slot: no reading. A comfortable row carries none either.
        expect(rows.find(row => row.name === 'Dapper')?.nameToBadge).toBeUndefined();
        expect(rows.find(row => row.name === 'Polly')?.nameToBadge).toBeUndefined();
        expect(rows.find(row => row.name === 'Serilog')).not.toHaveProperty('nameToBadge');
    });

    it('reads a sidebar tree row at its level: the title and name x less its indents, a group row as a compact row, a start padding as a slot (UX-P3.7c)', () => {
        document.body.insertAdjacentHTML('beforeend', '<main data-testid="nuiget-sidebar" id="tree-fixture" style="--nuiget-tree-indent: 8px" data-rect="0,0,300,600">'
            + '<div class="nuiget-row nuiget-row--compact" data-row-kind="group" data-level="2" data-rect="0,100,300,122"><div class="nuiget-row-group nuiget-row-group--compact" role="treeitem" data-rect="4,100,296,122"><div class="nuiget-section-header" data-rect="4,100,296,122"><span class="nuiget-section-title" data-rect="36,103,80,119" data-text="36,103,80,119">App</span></div></div></div>'
            + '<div class="nuiget-row nuiget-row--compact" data-level="3" data-rect="0,122,300,144"><div class="nuiget-row-option nuiget-row-option--compact" style="padding-left: 44px; --nuiget-row-indent: 16px" data-rect="4,122,296,144"><span class="nuiget-row-name" data-rect="44,125,90,141" data-text="44,125,90,141">Moq</span></div></div>'
            + '<div class="nuiget-row nuiget-row--compact" data-row-kind="message" data-level="3" data-rect="0,144,300,166"><div class="nuiget-row-message" style="padding-left: 45px; --nuiget-row-indent: 16px" data-rect="0,144,300,166" data-text="45,147,200,163">No packages installed.</div></div>'
            + '</main>');
        try {
            const layout = collect('nuiget-sidebar');
            // DS-INSET-1: the level-2 title at 36 and the level-3 name at 44 both read 28 after their indents.
            expect(layout.sidebar).toMatchObject({ titles: [28], names: [28] });
            // DS-HEIGHT-2: a compact tree's group row is a compact row; the message leaf stays out.
            expect(layout.heights.compactRows).toEqual([22, 22]);
            // DS-GRID-1: a start padding less its 16 px twistie column and its indent is judged: 44 - 16 - 16 = 12 holds, 45 does not.
            expect(layout.offRamp.filter(entry => entry.includes('(slot)'))).toEqual(['.nuiget-row-message padding-left 45 = 13 + 16 + 16 (slot)']);
        } finally {
            document.getElementById('tree-fixture')?.remove();
        }
    });

    it('reads each facts row\'s height, gap, pitch and mark, and a comfortable row\'s badge gaps (DS-ALIGN-2, DS-ROW-1, UX-P3.12)', () => {
        const panel = document.querySelector('[data-testid="package-details-panel"]') as HTMLElement;
        panel.insertAdjacentHTML('beforeend', '<dl class="nuiget-property-list" style="line-height: 18px" data-rect="620,200,880,280">'
            + '<dt class="nuiget-property-term" style="line-height: 18px" data-rect="620,200,690,218">Version</dt><dd class="nuiget-property-value" style="line-height: 18px" data-rect="700,200,880,218">1.0.0</dd>'
            + '<dt class="nuiget-property-term" style="line-height: 18px" data-rect="620,222,690,241">Authors</dt><dd class="nuiget-property-value" style="line-height: 18px" data-rect="700,222,880,241"><svg data-rect="700,223,712,235"></svg> Microsoft</dd>'
            + '<dt class="nuiget-property-term" style="line-height: 18px" data-rect="620,245,690,263">Tags</dt><dd class="nuiget-property-value" style="line-height: 18px" data-rect="700,245,880,281">json serialization</dd></dl>');
        const list = document.querySelector('[data-testid="installed-list"]') as HTMLElement;
        list.insertAdjacentHTML('beforeend', '<div class="nuiget-row nuiget-row--comfortable" data-rect="0,300,600,372"><div class="nuiget-row-option" role="option" data-rect="0,300,600,371">'
            + '<span class="nuiget-row-name" data-rect="80,310,180,326">NETStandard.Library</span><span class="nuiget-row-badges" data-rect="186,310,250,326"><span class="nuiget-badge" data-rect="186,310,210,326">SDK</span><span class="nuiget-badge" data-rect="214,310,250,326">Props</span></span></div></div>');
        const facts = collect().endOfP0;
        expect(facts.factRows).toEqual([{ heights: [18, 19, 36], oneLine: [true, true, false], gaps: [4, 4], pitches: [22, 23], marks: [{ centre: 229, line: 231 }] }]);
        expect(facts.rows.find(row => row.badgeGaps !== undefined)?.badgeGaps).toEqual({ name: 6, pills: [4] });
        // A compact row reads no badge gaps.
        expect(facts.rows.filter(row => row.compact).every(row => row.badgeGaps === undefined)).toBe(true);
    });

    it('collects the facts of the rules registered at the end of P0 (UX-P0.13)', () => {
        const panel = document.querySelector('[data-testid="package-details-panel"]') as HTMLElement;
        panel.insertAdjacentHTML('beforeend', '<dl class="nuiget-property-list" data-rect="620,200,880,260"><dt class="nuiget-property-term" data-rect="620,200,690,220" data-text="620,200,680,220">Owner</dt><dd class="nuiget-property-value" data-rect="700,200,880,220" data-text="700,200,760,220">Microsoft</dd><dt class="nuiget-property-term" data-rect="620,230,690,250" data-text="620,230,670,250">License</dt><dd class="nuiget-property-value" data-rect="704,230,880,250" data-text="704,230,750,250">MIT</dd></dl><p class="nuiget-empty-text" data-rect="620,300,880,320" data-text="620,300,800,320">Select a package</p>');
        const facts = collect().endOfP0;
        expect(facts.rows.map(row => [row.list, row.compact, row.icon?.w, row.nameLeft, row.actions])).toEqual([['installed-list', false, 32, 80, 1], ['installed-list', false, 32, 80, 0]]);
        expect(facts.rows[0].band).toEqual({ left: 0, top: 136, right: 600, bottom: 214 });
        expect(facts.factLefts).toEqual([[700, 704]]);
        // DS-COPY-2 (UX-P3.3a): the property terms of the details pane, in document order.
        expect(facts.detailsLabels).toEqual(['Owner', 'License']);
        expect(facts.copyEnds).toEqual([{ kind: 'empty', text: 'Select a package' }]);
        expect(facts.controlsOut.map(entry => [entry.container, entry.out, entry.total])).toEqual([['main-header', 0, 0], ['toolbars', 0, 2], ['tabs', 0, 0]]);

        // The type, the details header, the list pane, overflow menus and min-content widths.
        document.head.insertAdjacentHTML('beforeend', '<style id="end-of-p0">main, main * { font-family: sans-serif; } main { line-height: 18.2px; } .nuiget-row--compact { line-height: 22px; } .nuiget-row-version, .nuiget-row-authors { font-size: 11px; color: rgb(157, 157, 157); }</style>');
        document.documentElement.style.setProperty('--vscode-descriptionForeground', '#9d9d9d');
        try {
            (document.querySelector('.nuiget-list') as HTMLElement).classList.add('nuiget-main-list');
            const tabBar = document.querySelector('[data-testid="tab-bar"]') as HTMLElement;
            tabBar.insertAdjacentHTML('beforeend', '<button aria-haspopup="menu" data-rect="560,45,580,65"></button><button style="display: none"></button>');
            panel.insertAdjacentHTML('afterbegin', '<div class="nuiget-details-header" style="padding: 20px" data-rect="600,100,900,180"><h2 class="nuiget-details-title" data-rect="620,120,800,140" data-text="620,120,760,140">Serilog</h2></div><div role="tab" data-rect="616,75,680,95" data-text="620,77,670,93">Readme</div>');
            panel.insertAdjacentHTML('beforeend', '<span class="odd" style="font-family: serif" data-rect="620,400,700,420" data-text="620,400,690,420">Odd</span>');
            document.querySelector('.nuiget-list')?.insertAdjacentHTML('beforeend', '<div class="nuiget-row nuiget-row--compact" data-rect="0,300,300,322"><div class="nuiget-row-option" role="option" data-rect="0,300,300,322"><span class="nuiget-row-name" data-rect="20,303,100,319" data-text="20,303,90,319">Polly</span></div></div>');
            const toolbar = document.querySelector('[data-testid="installed-toolbar"]') as HTMLElement;
            Object.defineProperties(toolbar, { scrollWidth: { value: 620, configurable: true }, clientWidth: { value: 600, configurable: true } });
            const more = collect().endOfP0;
            expect(more.listPaneWidth).toBe(600);
            expect(more.detailsHeader).toMatchObject({ insets: { start: 20, top: 20 }, titleLeft: 620, tabLabelLeft: 620 });
            expect(more.controlsOut.find(entry => entry.container === 'tabs')).toMatchObject({ out: 0, hidden: 1, menu: true, total: 2 });
            expect(more.minContent).toEqual({ toolbar: { scroll: 620, client: 600 }, header: { scroll: 0, client: 0 } });
            expect(more.rootLineHeight).toBe(18.2);
            expect(more.compactLineHeights).toEqual([22]);
            expect(more.fonts.others).toEqual(['serif']);
            expect(more.descriptionForeground).toBe('#9d9d9d');
            expect(more.metaText).toEqual([
                { kind: 'meta', fontSize: 11, colour: 'rgb(157, 157, 157)', fontWeight: '400', authors: false, selected: true, hovered: false },
                { kind: 'meta', fontSize: 11, colour: 'rgb(157, 157, 157)', fontWeight: '400', authors: true, selected: true, hovered: false },
            ]);
            // UX-P3.fix-17: a compact row's version collapsed to zero width (present, displayed, 22 high) is recorded; one with display:
            // none or visibility: hidden is not, and the visible version of the row above is metadata, not a collapsed version.
            document.querySelector('.nuiget-list')?.insertAdjacentHTML('beforeend', '<div class="nuiget-row nuiget-row--compact" data-rect="0,330,300,352"><div class="nuiget-row-option" role="option" data-rect="0,330,300,352"><span class="nuiget-row-name" data-rect="20,333,296,349" data-text="20,333,296,349">Newtonsoft.Json.Schema.Extensions</span><span class="nuiget-row-version" data-rect="296,330,296,352">13.0.1</span></div></div>'
                + '<div class="nuiget-row nuiget-row--compact" data-rect="0,352,300,374"><div class="nuiget-row-option" role="option" data-rect="0,352,300,374"><span class="nuiget-row-name" data-rect="20,355,296,371" data-text="20,355,296,371">Newtonsoft.Json.Bson.Extensions</span><span class="nuiget-row-version" style="display: none" data-rect="296,352,296,374">1.0.2</span></div></div>'
                + '<div class="nuiget-row nuiget-row--compact" data-rect="0,374,300,396"><div class="nuiget-row-option" role="option" data-rect="0,374,300,396"><span class="nuiget-row-name" data-rect="20,377,296,393" data-text="20,377,296,393">Newtonsoft.Json.Linq.Extensions</span><span class="nuiget-row-version" style="visibility: hidden" data-rect="296,374,296,396">2.0.0</span></div></div>');
            expect(collect().endOfP0.collapsedVersions).toEqual([{ fontSize: 11, colour: 'rgb(157, 157, 157)', selected: false, hovered: false }]);
            // Without a menu the hidden tab control is out of reach.
            tabBar.querySelector('[aria-haspopup]')?.remove();
            expect(collect().endOfP0.controlsOut.find(entry => entry.container === 'tabs')).toMatchObject({ out: 1, hidden: 1, menu: false, total: 1 });
        } finally {
            document.getElementById('end-of-p0')?.remove();
            document.documentElement.style.removeProperty('--vscode-descriptionForeground');
        }
    });

    it('collects the size, the weight and the header flag of the visible text, the README and hidden text left out, and the look (UX-P1.1)', () => {
        document.head.insertAdjacentHTML('beforeend', '<style id="type-facts">main { font-size: 13px; font-weight: 400; } .nuiget-section-title { font-size: 11px; font-weight: 700; } .nuiget-row-name { font-weight: 600; } .nuiget-readme, .nuiget-readme * { font-size: 21px; font-weight: 700; }</style>');
        const panel = document.querySelector('[data-testid="package-details-panel"]') as HTMLElement;
        panel.insertAdjacentHTML('beforeend', '<div class="nuiget-readme" data-rect="620,300,880,340"><h3 data-level="1" data-rect="620,300,880,340" data-text="620,300,880,340">A README title</h3></div>');
        document.documentElement.dataset.look = 'modern';
        document.documentElement.style.setProperty('--vscode-extensionIcon-verifiedForeground', '#4daafc');
        document.head.insertAdjacentHTML('beforeend', '<style id="verified-facts">.verified { color: rgb(77, 170, 252); }</style>');
        panel.insertAdjacentHTML('beforeend', '<svg class="verified" data-codicon="verified-filled" data-rect="620,350,632,362"></svg>');
        document.documentElement.style.setProperty('--nuiget-scrollbar-size', '8px');
        try {
            const facts = collect().endOfP0;
            expect(facts.textStyles.length).toBeGreaterThan(0);
            // The README's 21 px and every hidden description stay out; a title and a row name are read.
            expect(facts.textStyles.filter(text => text.fontSize === 21)).toEqual([]);
            // UX-P3.4: the README heading is read apart, at its own size (DS-TYPE-2's README clause).
            expect(facts.readmeHeadings).toEqual([21]);
            expect(facts.textStyles).toContainEqual({ fontSize: 11, fontWeight: 700, header: true });
            expect(facts.textStyles).toContainEqual({ fontSize: 13, fontWeight: 600, header: false });
            // A badge inside a section header is no title: only the title may be 700 (DS-TYPE-3).
            expect(facts.textStyles.filter(text => text.header).every(text => text.fontSize === 11)).toBe(true);
            expect(facts.dataLook).toBe('modern');
            expect(facts.verifiedMarks).toEqual([{ w: 12, h: 12, colour: 'rgb(77, 170, 252)' }]);
            expect(facts.verifiedForeground).toBe('#4daafc');
            expect(facts.lookTokens['--nuiget-scrollbar-size']).toBe('8px');
            // UX-P5.fix-10 (design-advisor follow-up 2, DO 6): the look table gains --nuiget-focus-pointer-style.
            expect(Object.keys(facts.lookTokens)).toHaveLength(17);
        } finally {
            document.getElementById('type-facts')?.remove();
            document.getElementById('verified-facts')?.remove();
            document.documentElement.style.removeProperty('--vscode-extensionIcon-verifiedForeground');
            delete document.documentElement.dataset.look;
            document.documentElement.style.removeProperty('--nuiget-scrollbar-size');
        }
        // The missing root's layout has the empty values, so each of the three rules prints not measurable.
        const empty = collect('no-such-root').endOfP0;
        expect(empty).toMatchObject({ textStyles: [], dataLook: undefined, lookTokens: {} });
    });

    it('collects the focused element and its ring and the disabled affordances (UX-P0.14)', () => {
        document.head.insertAdjacentHTML('beforeend', '<style id="p014">.nuiget-button:focus { outline-width: 1px; outline-style: solid; outline-color: rgb(0, 120, 212); outline-offset: 2px; } [role="option"] { outline-width: 1px; outline-style: dotted; outline-color: rgb(243, 133, 24); outline-offset: -1px; }</style>');
        document.documentElement.style.setProperty('--vscode-focusBorder', '#0078d4');
        document.documentElement.style.setProperty('--vscode-contrastActiveBorder', '#f38518');
        try {
            const toolbar = document.querySelector('[data-testid="installed-toolbar"]') as HTMLElement;
            toolbar.insertAdjacentHTML('beforeend', '<span id="why" class="nuiget-visually-hidden">Select packages first.</span>');
            const uninstall = document.querySelector('[data-testid="uninstall-selected-button"]') as HTMLButtonElement;
            uninstall.disabled = true;
            // Two ids, one of them missing: the list splits on white space.
            uninstall.setAttribute('aria-describedby', 'missing why');
            const select = document.querySelector('[data-testid="select-all-button"]') as HTMLButtonElement;
            select.setAttribute('aria-disabled', 'true');
            select.removeAttribute('disabled');
            (document.querySelector('[data-testid="package-details-panel"] [data-testid="uninstall-button"]') as HTMLButtonElement).focus();
            const facts = collect().endOfP0;
            expect(facts.focus).toMatchObject({ kind: 'button', label: '[uninstall-button]', outline: { width: 1, style: 'solid', colour: 'rgb(0, 120, 212)', offset: 2 }, band: undefined, inLayer: false });
            // UX-P5.fix-14: the error colour resolves through a probe span (jsdom reads the declared value).
            expect(facts.focusColours).toEqual({ focusBorder: '#0078d4', listFocusOutline: '', contrastActiveBorder: '#f38518', inputErrorBorder: 'var(--nuiget-color-input-error-border, transparent)' });
            expect(facts.disabled).toEqual([{ label: '[select-all-button]', reason: '' }, { label: '[uninstall-selected-button]', reason: 'Select packages first.' }]);
            expect(facts.rows[0]).toMatchObject({ outline: { width: 1, style: 'dotted', colour: 'rgb(243, 133, 24)', offset: -1 }, focused: false });
            // A focused option is the focus, inside its row band.
            const option = document.querySelector('[role="option"]') as HTMLElement;
            option.tabIndex = 0;
            option.focus();
            const onRow = collect().endOfP0;
            expect(onRow.focus).toMatchObject({ kind: 'option', band: { left: 0, top: 136, right: 600, bottom: 214 } });
            expect(onRow.rows[0].focused).toBe(true);
            // An icon button is a kind of its own (DS-FOCUS-1 names no offset for it).
            (document.querySelector('.nuiget-row-actions .nuiget-icon-button') as HTMLButtonElement).focus();
            expect(collect().endOfP0.focus?.kind).toBe('icon-button');
            // UX-P4.4: a link and a list's empty slot are kinds of their own (DS-FOCUS-1 controls, inside offset).
            document.body.insertAdjacentHTML('beforeend', '<a id="p44-link" href="https://example.org" data-rect="10,10,60,24">Project</a><div id="p44-root" class="nuiget-listbox-root" data-rect="0,30,200,300"><div id="p44-empty" class="nuiget-listbox-empty nuiget-listbox-empty--compact" role="group" tabindex="-1" data-rect="0,30,200,60"></div></div>');
            (document.getElementById('p44-link') as HTMLElement).focus();
            expect(collect().endOfP0.focus?.kind).toBe('link');
            (document.getElementById('p44-empty') as HTMLElement).focus();
            // Its band is its list's box (UX-P4.4, GOLDEN ruling DO 2).
            expect(collect().endOfP0.focus).toMatchObject({ kind: 'empty', box: { left: 0, top: 30, right: 200, bottom: 60 }, band: { left: 0, top: 30, right: 200, bottom: 300 } });
            document.getElementById('p44-link')?.remove();
            document.getElementById('p44-root')?.remove();
            // Nothing focused: no subject.
            (document.activeElement as HTMLElement).blur();
            option.blur();
            expect(collect().endOfP0.focus).toBeUndefined();
        } finally {
            document.getElementById('p014')?.remove();
            document.documentElement.style.removeProperty('--vscode-focusBorder');
            document.documentElement.style.removeProperty('--vscode-contrastActiveBorder');
        }
    });

    it('reads every element with a test id relative to the root, a repeated id numbered, as the artboard export does (helper 8, UX-P0.13)', () => {
        const testIds = collect().testIds;
        expect(testIds['tab-bar']).toMatchObject({ rect: { x: 0, y: 40, w: 600, h: 30 }, inset: 0 });
        // Padding as the four computed sides, top first (jsdom writes the stylesheet's own values).
        expect(testIds['select-all-button']).toMatchObject({ rect: { x: 16, y: 74, w: 84, h: 26 }, inset: 29 });
        expect(testIds['select-all-button'].padding.split(' ')).toHaveLength(4);
        expect(testIds['select-all-button'].padding.split(' ')[1]).toBe('12px');
        // The root itself is not listed; its rect is the origin.
        expect(testIds['nuiget-app']).toBeUndefined();
        document.querySelector('[data-testid="installed-toolbar"]')?.insertAdjacentHTML('beforeend', '<button class="nuiget-button" data-testid="select-all-button" data-rect="120,74,200,100"></button>');
        expect(collect().testIds['select-all-button#2']).toMatchObject({ rect: { x: 120, y: 74, w: 80, h: 26 }, inset: 133 });
    });

    it('flags the test ids inside the row made current, the keys unchanged (SPEC, UX-P3.fix-1)', () => {
        const row = (id: string, top: number, current: boolean) => `<div class="nuiget-row" data-testid="package-row-${id}" data-rect="0,${top},600,${top + 72}">
            <div class="nuiget-row-option" role="treeitem"${current ? ' aria-current="true"' : ''} data-rect="0,${top},600,${top + 72}"></div>
            <div class="nuiget-row-actions" aria-hidden="true" data-rect="560,${top},600,${top + 72}"><button class="nuiget-icon-button" data-testid="row-action-uninstall" data-rect="572,${top + 25},594,${top + 47}"></button></div>
          </div>`;
        document.body.innerHTML = `<main data-testid="nuiget-app" data-rect="0,0,600,700">
          <div class="nuiget-listbox" role="tree" data-testid="installed-list" data-rect="0,70,600,400">${row('a', 70, false)}${row('b', 142, true)}${row('c', 214, false)}</div>
        </main>`;
        const testIds = collect().testIds;
        expect(testIds['row-action-uninstall']).toMatchObject({ rect: { x: 572, y: 95, w: 22, h: 22 } });
        expect(testIds['row-action-uninstall'].current).toBeUndefined();
        expect(testIds['row-action-uninstall#2']).toMatchObject({ rect: { x: 572, y: 167, w: 22, h: 22 }, current: true });
        expect(testIds['row-action-uninstall#3']).toMatchObject({ rect: { x: 572, y: 239, w: 22, h: 22 } });
        expect(testIds['row-action-uninstall#3'].current).toBeUndefined();
        expect(testIds['package-row-b']).toMatchObject({ current: true });
        expect(testIds['package-row-a'].current).toBeUndefined();
        document.querySelector('[aria-current="true"]')?.removeAttribute('aria-current');
        expect(Object.values(collect().testIds).filter(entry => entry.current !== undefined)).toEqual([]);
    });

    it('reads each compact row\'s badge against its band, the option or the group row, and leaves out a band the list cuts (DS-ROW-7, UX-P3.fix-5)', () => {
        document.body.innerHTML = `
<main data-testid="nuiget-sidebar" data-rect="0,0,300,400">
  <div role="tree" data-testid="sidebar-installed-list" data-rect="0,50,300,120">
    <div class="nuiget-row-group nuiget-row--compact" data-rect="0,50,300,72"><span class="nuiget-section-title" data-rect="28,52,120,70">Gateway</span><span class="nuiget-badge nuiget-badge--count" data-rect="270,51,290,71">3</span></div>
    <div class="nuiget-row nuiget-row--compact" data-rect="0,72,300,94"><div class="nuiget-row-option" data-rect="0,72,300,94"><span class="nuiget-row-name" data-rect="28,74,90,92">Serilog</span><span class="nuiget-badge nuiget-badge--label" data-rect="230,74,280,94">Installed</span></div></div>
    <div class="nuiget-row nuiget-row--compact" data-rect="0,110,300,132"><div class="nuiget-row-option" data-rect="0,110,300,132"><span class="nuiget-row-name" data-rect="28,112,90,130">Moq</span><span class="nuiget-badge nuiget-badge--label" data-rect="230,112,280,132">CPM</span></div></div>
  </div>
</main>`;
        // jsdom lays nothing out: the list's client box is its rect (70 px high, no border).
        const list = document.querySelector('[role="tree"]') as HTMLElement;
        Object.defineProperty(list, 'clientTop', { value: 0 });
        Object.defineProperty(list, 'clientHeight', { value: 70 });
        expect(collect('nuiget-sidebar').rowBadges).toEqual([
            { name: 'Gateway', band: 50, count: true, top: 1, bottom: 1 },
            { name: 'Serilog', band: 72, count: false, top: 2, bottom: 0 },
        ]);
    });

    it('reads each sash at rest: its thickness, background, band and the panes\' gap (DS-DIVIDER-6, UX-P3.9)', () => {
        document.body.innerHTML = `
<main data-testid="nuiget-app" data-rect="0,0,1200,800">
  <div class="nuiget-main-split" data-rect="0,77,1200,800">
    <div data-testid="installed-pane" data-rect="0,77,420,800">list</div>
    <div class="nuiget-sash" role="separator" aria-valuemin="20" aria-valuemax="80" data-rect="420,77,424,800" style="background-color: rgb(43, 43, 43); width: 4px"></div>
    <div data-testid="package-details-panel" data-rect="424,77,1200,800">details</div>
  </div>
</main>`;
        // jsdom has no pseudo-element styles (the stub answers the element's own style for ::before) and no elementFromPoint:
        // without one every hit reads nothing; with one standing in for the page, the hit points read what it answers.
        expect(collect().endOfP0.sashes).toEqual([{ thickness: 4, background: 'rgb(43, 43, 43)', band: { width: 4, background: 'rgb(43, 43, 43)', delay: '0s' }, gap: 4, focused: false, outlineFocus: false, hits: [
            { name: 'line -1', hit: 'nothing', ok: false }, { name: 'line +1', hit: 'nothing', ok: false }, { name: 'details content +3', hit: 'nothing', ok: false },
        ], secondHits: [] }]);
        const sash = document.querySelector('.nuiget-sash') as Element;
        const details = document.querySelector('[data-testid="package-details-panel"]') as Element;
        (document as unknown as { elementFromPoint: (x: number, y: number) => Element | null }).elementFromPoint = x => (x < 430 ? sash : details);
        try {
            expect(collect().endOfP0.sashes?.[0].hits).toEqual([
                { name: 'line -1', hit: '.nuiget-sash', ok: true }, { name: 'line +1', hit: '.nuiget-sash', ok: true }, { name: 'details content +3', hit: '[package-details-panel]', ok: true },
            ]);
        } finally {
            delete (document as unknown as { elementFromPoint?: unknown }).elementFromPoint;
        }
    });

    it('reads the vertical sash again at the tab strip\'s and a banner\'s mid height, and counts the sidebar\'s shown sections (DS-DIVIDER-6, UX-P3.fix-9)', () => {
        document.body.innerHTML = `
<main data-testid="nuiget-app" data-rect="0,0,1200,800">
  <div class="nuiget-main-split" data-rect="0,77,1200,800">
    <div data-testid="installed-pane" data-rect="0,77,420,800"><div data-testid="tab-bar" data-rect="0,77,420,113">tabs</div><div class="nuiget-banner" data-rect="0,113,420,145">banner</div></div>
    <div class="nuiget-sash" role="separator" aria-valuemin="20" aria-valuemax="80" data-rect="420,77,421,800" style="background-color: rgb(43, 43, 43); width: 1px"></div>
    <div data-testid="package-details-panel" data-rect="421,77,1200,800">details</div>
  </div>
</main>`;
        const sash = document.querySelector('.nuiget-sash') as Element;
        const tabs = document.querySelector('[data-testid="tab-bar"]') as Element;
        const details = document.querySelector('[data-testid="package-details-panel"]') as Element;
        // The band takes 1 px either side of the line at every height but the banner's, where the pane's start wins.
        (document as unknown as { elementFromPoint: (x: number, y: number) => Element | null }).elementFromPoint = (x, y) => (x >= 419 && x <= 422 && !(y > 113 && y < 145 && x > 420) ? sash : x < 420 ? tabs : details);
        try {
            expect(collect().endOfP0.sashes?.[0].secondHits).toEqual([
                { name: 'line -1 @tabs', hit: '.nuiget-sash', ok: true }, { name: 'line +1 @tabs', hit: '.nuiget-sash', ok: true },
                { name: 'line -1 @banner', hit: '.nuiget-sash', ok: true }, { name: 'line +1 @banner', hit: '[package-details-panel]', ok: false },
            ]);
            expect(collect().endOfP0.sidebarPanes).toBeUndefined();
        } finally {
            delete (document as unknown as { elementFromPoint?: unknown }).elementFromPoint;
        }
        document.body.innerHTML = '<main data-testid="nuiget-sidebar" data-rect="0,0,300,800"><section class="nuiget-sidebar-section" data-rect="0,40,300,400">a</section><section class="nuiget-sidebar-section" data-rect="0,404,300,800">b</section></main>';
        expect(collect('nuiget-sidebar').endOfP0.sidebarPanes).toBe(2);
    });

    it('reads the list scrollbar\'s centre beside the vertical sash: the list keeps its presses (DS-DIVIDER-6, UX-P3.9)', () => {
        document.body.innerHTML = `
<main data-testid="nuiget-app" data-rect="0,0,1200,800">
  <div class="nuiget-main-split" data-rect="0,77,1200,800">
    <div data-testid="installed-pane" data-rect="0,77,420,800"><div class="nuiget-list" data-testid="installed-list" data-rect="0,111,420,800">rows</div></div>
    <div class="nuiget-sash" role="separator" aria-valuemin="20" aria-valuemax="80" data-rect="420,77,421,800" style="background-color: rgb(43, 43, 43); width: 1px"></div>
    <div data-testid="package-details-panel" data-rect="421,77,1200,800">details</div>
  </div>
</main>`;
        const list = document.querySelector('[data-testid="installed-list"]') as HTMLElement;
        Object.defineProperty(list, 'offsetWidth', { configurable: true, value: 420 });
        Object.defineProperty(list, 'clientWidth', { configurable: true, value: 412 });
        const sash = document.querySelector('.nuiget-sash') as Element;
        const details = document.querySelector('[data-testid="package-details-panel"]') as Element;
        // The bar's centre (x 416) is the list's; the sash takes only the line and the details pane's padding.
        (document as unknown as { elementFromPoint: (x: number, y: number) => Element | null }).elementFromPoint = x => (x < 419 ? list : x < 430 ? sash : details);
        try {
            expect(collect().endOfP0.sashes?.[0].hits).toEqual([
                { name: 'line -1', hit: '.nuiget-sash', ok: true }, { name: 'line +1', hit: '.nuiget-sash', ok: true }, { name: 'details content +3', hit: '[package-details-panel]', ok: true },
                { name: 'list scrollbar', hit: '[installed-list]', ok: true },
            ]);
            // A sash that takes the bar's presses fails the point.
            (document as unknown as { elementFromPoint: (x: number, y: number) => Element | null }).elementFromPoint = x => (x < 430 ? sash : details);
            expect(collect().endOfP0.sashes?.[0]?.hits?.at(-1)).toEqual({ name: 'list scrollbar', hit: '.nuiget-sash', ok: false });
        } finally {
            delete (document as unknown as { elementFromPoint?: unknown }).elementFromPoint;
        }
    });

    it('reads the sidebar sash: its hit points, and the line it draws above the later pane (DS-DIVIDER-6, DS-DIVIDER-1, UX-P3.9)', () => {
        document.body.innerHTML = `
<div data-testid="nuiget-sidebar" data-rect="0,0,300,800">
  <section class="nuiget-sidebar-section" data-rect="0,40,300,400">
    <div class="nuiget-section-header" data-testid="section-box-installed" data-variant="pane" style="margin-left: 4px" data-rect="4,40,296,62"><span class="nuiget-section-title" data-rect="20,44,100,58" data-text="20,44,100,58">Installed</span></div>
    <div role="tree" data-rect="0,62,300,400">
      <div class="nuiget-row-option" role="treeitem" data-rect="0,62,300,84">Dapper</div>
      <div class="nuiget-row-option" role="treeitem" data-rect="0,84,300,106">Polly</div>
      <div class="nuiget-row-option" role="treeitem" data-rect="0,400,300,422">below the list</div>
    </div>
  </section>
  <div class="nuiget-sash nuiget-sash--horizontal" role="separator" style="background-color: rgb(43, 43, 43); margin-left: 4px" data-rect="4,400,296,401"></div>
  <section class="nuiget-sidebar-section" data-rect="0,401,300,800">
    <div class="nuiget-section-header" data-testid="section-box-updates" data-variant="pane" style="margin-left: 4px" data-rect="4,401,296,423"><span class="nuiget-section-title" data-rect="20,405,100,419" data-text="20,405,100,419">Updates</span></div>
  </section>
</div>`;
        const sash = document.querySelector('.nuiget-sash') as Element;
        const header = document.querySelector('[data-testid="section-box-updates"]') as Element;
        const polly = [...document.querySelectorAll('.nuiget-row-option')][1];
        // The page: 1 px either side of the line is the sash, below it the Updates header, above it the last row inside the list.
        (document as unknown as { elementFromPoint: (x: number, y: number) => Element | null }).elementFromPoint = (_x, y) => (y >= 399 && y <= 402 ? sash : y > 402 ? header : polly);
        try {
            const layout = collect('nuiget-sidebar');
            expect(layout.endOfP0.sashes?.[0]).toMatchObject({ thickness: 1, background: 'rgb(43, 43, 43)', hits: [
                { name: 'line -1', hit: '.nuiget-sash', ok: true }, { name: 'line +1', hit: '.nuiget-sash', ok: true },
                { name: 'header +3', hit: '[section-box-updates]', ok: true }, { name: 'last row -3', hit: '.nuiget-row-option', ok: true, at: { x: 150, y: 103 }, rowTop: 84, rowBottom: 106, listBottom: 400, lineTop: 400, lineBottom: 401 },
                // UX-P3.fix-19: 3 px above the line is the pane, never the sash; the last row's distance to the line is a fact.
                { name: 'pane -3', hit: '.nuiget-row-option', ok: true, at: { x: 150, y: 397 } },
            ], lastRowGap: 294 });
            // The later pane reads the sash as its line: 1 px, the sash's colour and inset beside the header's own.
            expect(layout.sections.find(section => section.id === 'updates')?.sashLine).toMatchObject({ height: 1, colour: 'rgb(43, 43, 43)', inset: 4, expectedInset: 4 });
            expect(layout.sections.find(section => section.id === 'installed')?.sashLine).toBeUndefined();
        } finally {
            delete (document as unknown as { elementFromPoint?: unknown }).elementFromPoint;
        }
    });

    it('answers a missing root with an empty layout', () => {
        expect(collect('nuiget-sidebar')).toMatchObject({ root: false, sections: [], centring: [] });
    });

    it('measures the first visible match of a workbench control, and null for none', () => {
        const widgets = new Function(MEASURE_WIDGETS).apply(null, [[['tabs', ['.nope', '[data-testid="tab-bar"]']], ['absent', ['.nope']]]]) as Record<string, WidgetMeasure | null>;
        expect(widgets.tabs).toMatchObject({ selector: '[data-testid="tab-bar"]', height: 30, width: 600 });
        expect(widgets.absent).toBeNull();
    });

    it('measures the box and paint of a workbench element by visible match, and null for none (the exemplar, UX-P0.14)', () => {
        const looks = new Function(MEASURE_LOOK).apply(null, [[['button', ['.nope', '.nuiget-button']], ['absent', ['.nope']]], 1]) as Record<string, LookMeasure | null>;
        expect(looks.button).toMatchObject({ selector: '.nuiget-button', classes: 'nuiget-button', rect: { x: 400, y: 74, w: 194, h: 26 }, background: 'rgb(14, 99, 156)', overflowsX: false });
        expect(looks.button?.border).toBe('1px 1px 1px 1px solid rgba(0, 0, 0, 0)');
        expect(looks.button).toMatchObject({ fontSize: '13px', padding: '0px 12px 0px 12px' });
        expect(looks.absent).toBeNull();
    });

    it('reads the Installed tree\'s scrollTop, 0 when it is not scrolled (UX-P3.fix-1)', () => {
        document.body.innerHTML = `<main data-testid="nuiget-app" data-rect="0,0,600,700">
          <div class="nuiget-listbox" role="tree" data-testid="installed-list" data-rect="0,70,600,300"></div>
        </main>`;
        expect(collect().listScrollTop).toBe(0);
        Object.defineProperty(document.querySelector('[data-testid="installed-list"]'), 'scrollTop', { value: 480 });
        expect(collect().listScrollTop).toBe(480);
    });

    it('reads the scrollTop of the list the cell shows: the Updates tree, or with both lists mounted the shown one (UX-P5.fix-50)', () => {
        document.body.innerHTML = `<main data-testid="nuiget-app" data-rect="0,0,600,700">
          <div class="nuiget-listbox" role="tree" data-testid="updates-list" data-rect="0,70,600,300"></div>
        </main>`;
        expect(collect().listScrollTop).toBe(0);
        Object.defineProperty(document.querySelector('[data-testid="updates-list"]'), 'scrollTop', { value: 512 });
        expect(collect().listScrollTop).toBe(512);
        // Both mounted: the hidden Installed tree (no box) is not the one read.
        document.body.innerHTML = `<main data-testid="nuiget-app" data-rect="0,0,600,700">
          <div class="nuiget-listbox" role="tree" data-testid="installed-list" data-rect="0,0,0,0"></div>
          <div class="nuiget-listbox" role="tree" data-testid="updates-list" data-rect="0,70,600,300"></div>
        </main>`;
        Object.defineProperty(document.querySelector('[data-testid="installed-list"]'), 'scrollTop', { value: 40 });
        Object.defineProperty(document.querySelector('[data-testid="updates-list"]'), 'scrollTop', { value: 512 });
        expect(collect().listScrollTop).toBe(512);
    });

    it('reads the icon buttons and the tabs (UX-P2.5)', () => {
        document.body.innerHTML = `<main data-testid="nuiget-app" data-rect="0,0,600,700">
          <div role="tablist" data-testid="tab-bar" data-rect="0,0,600,36"><button role="tab" aria-selected="true" data-testid="installed-tab" data-rect="6,0,100,36">Installed</button><button role="tab" aria-selected="false" data-testid="updates-tab" data-rect="100,0,200,36">Updates</button></div>
          <div class="nuiget-section-header" data-variant="pane" data-rect="0,40,600,62"><button class="nuiget-icon-button" data-testid="refresh-button" data-rect="570,41,590,61"><svg data-rect="572,43,588,59"></svg></button></div>
          <div class="nuiget-listbox" role="listbox" data-rect="0,70,600,300"><div class="nuiget-row-actions nuiget-row-actions--current" data-rect="560,70,600,92"><button class="nuiget-icon-button" aria-label="Uninstall" data-rect="572,70,594,92"><svg data-rect="575,73,591,89"></svg></button></div></div>
        </main>`;
        const facts = collect().heights;
        expect(collect().flatList).toBe(true);
        expect(facts.toggles).toEqual([]);
        // UX-P2.6a: a section toggle's hit is read on the button alone; jsdom's ::after has no box, so the hit reads its rect.
        (document.querySelector('[data-testid="nuiget-app"]') as HTMLElement).insertAdjacentHTML('beforeend', '<button class="nuiget-section-toggle" data-testid="section-header-installed" data-rect="0,100,200,124"></button><span class="nuiget-section-toggle" data-testid="section-header-direct" data-rect="0,130,200,150"></span>');
        expect(collect().heights.toggles).toEqual([{ label: 'section-header-installed', height: 24, hit: { width: 200, height: 24 } }]);
        expect(facts.iconButtons).toMatchObject([
            { inHeader: true, width: 20, height: 20, label: 'refresh-button', glyph: { w: 16, h: 16 }, band: undefined, multi: false },
            { inHeader: false, width: 22, height: 22, label: 'Uninstall', glyph: { w: 16, h: 16 }, band: 'current', multi: false },
        ]);
        expect(facts.tabs.map(tab => [tab.id, tab.selected, tab.text, tab.countBadges])).toEqual([['installed-tab', true, 'Installed', 0], ['updates-tab', false, 'Updates', 0]]);
        // UX-P3.fix-18: each tab says whether it is under the pointer; nothing is hovered in jsdom.
        expect(facts.tabs.map(tab => tab.hovered)).toEqual([false, false]);
        // UX-P2.6: a badge's kind, and what a header box reads.
        const app = document.querySelector('[data-testid="nuiget-app"]') as HTMLElement;
        app.insertAdjacentHTML('beforeend', '<div class="nuiget-row" data-row-kind="group" data-rect="0,100,600,128"><div class="nuiget-row-group nuiget-row-group--divided" role="treeitem" aria-level="1" aria-posinset="2" data-rect="0,100,600,128"><div class="nuiget-section-header" data-testid="section-box-direct" data-variant="group" data-rect="0,100,600,128"><span class="nuiget-section-title" data-rect="16,106,120,122" data-text="16,106,120,122">Direct packages</span><span class="nuiget-section-count" data-rect="565,104,584,123"><span class="nuiget-badge nuiget-badge--count nuiget-badge--neutral" data-rect="565,104,584,123" data-text="570,108,580,119">3</span></span></div></div></div>');
        const header = collect().sections.find(section => section.id === 'direct');
        expect(header).toMatchObject({ inList: true, hasTitle: true, countBadges: 1, titleText: 'Direct packages', level: 1, posInSet: 2, trailingEnd: 16, paddingEnd: expect.any(Number) });
        // In a list: the block above is the last block before the group row; nothing follows it here.
        expect(header?.below).toBeUndefined();
        expect(header?.above).toEqual(expect.any(Number));
        expect(collect().heights.badges.at(-1)).toMatchObject({ count: true, toned: false });
        // DS-COLOR-3 (UX-P2.5b): the hovered icon button and the toolbar's hover fill the rule compares it with.
        expect(facts.iconButtons.map(button => button.hovered)).toEqual([false, false]);
        const refresh = document.querySelector('[data-testid="refresh-button"]') as HTMLElement;
        const matches = refresh.matches.bind(refresh);
        Object.defineProperty(refresh, 'matches', { value: (selector: string) => selector === ':hover' || matches(selector) });
        const hovered = collect();
        expect(hovered.heights.iconButtons.map(button => button.hovered)).toEqual([true, false]);
        expect(Object.keys(hovered.endOfP0.iconColours)).toContain('hoverBg');
    });

    it('reads no gap across a sash the panes abut, and the whole gap when they do not (DS-GRID-2 a, UX-P3.9 follow-up 2)', () => {
        const column = (upperBottom: number, sash: string, lowerTop: number): number[] => {
            document.body.innerHTML = `<main class="nuiget-main" data-testid="nuiget-app" data-rect="0,0,300,600">
              <section data-rect="0,0,300,${upperBottom}"></section>${sash}<section data-rect="0,${lowerTop},300,600"></section>
            </main>`;
            return collect().blockGaps;
        };
        // Two blocks abutting a 1 px separator: the sash's line is no gap.
        expect(column(200, '<div class="nuiget-sash" role="separator" data-rect="0,200,300,201"></div>', 201)).toEqual([]);
        // 4 px between the separator and the next block: the whole gap is read.
        expect(column(200, '<div class="nuiget-sash" role="separator" data-rect="0,200,300,201"></div>', 205)).toEqual([5]);
        // No separator: the gap is read as before.
        expect(column(200, '', 204)).toEqual([4]);
    });

    it('reads a gap between content boxes, a select slot, a classic count badge and the rows of the main header (UX-P2.7a)', () => {
        document.documentElement.style.setProperty('--nuiget-icon-size-md', '16px');
        document.documentElement.style.setProperty('--nuiget-target-min', '24px');
        document.body.innerHTML = `<main class="nuiget-main" data-testid="nuiget-app" data-rect="0,0,600,700">
          <header data-testid="main-header" data-rect="0,0,600,77" style="padding-bottom: 8px; border-bottom-width: 1px; border-bottom-style: solid"><div data-rect="16,8,584,34"><h1 class="nuiget-main-title" data-rect="16,12,120,30" data-text="16,12,120,30">NuGet</h1><select class="nuiget-select-input" data-testid="project-selector" style="padding-right: 22px" data-rect="300,8,584,34"></select></div><div data-rect="16,42,584,68"></div></header>
          <div class="nuiget-main-split" data-rect="0,77,600,700"><span class="nuiget-badge nuiget-badge--count" style="padding: 3px 5px" data-rect="10,80,30,100" data-text="15,83,25,97">3</span></div>
        </main>`;
        const layout = collect();
        expect(layout.blockGaps).toContain(8);
        expect(layout.slots).toMatchObject([{ label: '[project-selector]', value: 22, overlay: 16, rest: 6, onRamp: true }]);
        expect(layout.offRamp.join()).not.toContain('project-selector');
        expect(layout.classicBadges).toBe(1);
        (document.querySelector('.nuiget-badge--count') as HTMLElement).style.padding = '4px 6px';
        expect(collect().offRamp.join()).toContain('.nuiget-badge padding 4px 6px 4px 6px');
        expect(layout.mainHeader).toMatchObject({ top: 8, bottom: 8 });
        expect(layout.endOfP0.titles.panel).toBeDefined();
        expect(layout.endOfP0.headings.map(heading => heading.tag)).toEqual(['h1']);
        expect(layout.endOfP0.dividers.header).toBeDefined();
        document.documentElement.style.removeProperty('--nuiget-icon-size-md');
        document.documentElement.style.removeProperty('--nuiget-target-min');
    });

    it('reads the room the facts line leaves the authors (PF-3a, UX-P2.8a)', () => {
        const page = (authorsRight: number) => `<main data-testid="nuiget-app" data-rect="0,0,600,700"><div class="nuiget-row nuiget-row--comfortable" data-rect="0,0,600,72"><div class="nuiget-row-option" data-rect="0,0,600,72">
          <span class="nuiget-row-line" style="column-gap: 6px" data-rect="0,40,200,56"><span class="nuiget-row-version" data-rect="0,40,40,56">2.1.35</span><span class="nuiget-row-authors" data-rect="46,40,${authorsRight},56">Sam Saffron</span></span>
        </div></div></main>`;
        document.body.innerHTML = page(200);
        expect(collect().rows[0].authors).toMatchObject({ width: 154, room: 154 });
        // A span clipped short of its room: the defect's shape.
        document.body.innerHTML = page(146);
        expect(collect().rows[0].authors).toMatchObject({ width: 100, room: 154 });
    });

    it('measures a row hook on its option and records the root\'s height (SPEC, UX-P2.8a)', () => {
        document.body.innerHTML = `<main data-testid="nuiget-app" data-rect="0,0,932,803"><div class="nuiget-row" data-testid="package-row-serilog" data-rect="0,100,327,172"><div class="nuiget-row-option" style="padding-left: 16px" data-rect="0,101,319,172"></div></div></main>`;
        const layout = collect();
        expect(layout.height).toBe(803);
        expect(layout.testIds['package-row-serilog']).toMatchObject({ rect: { x: 0, y: 101, w: 319, h: 71 }, inset: 16 });
    });

    it('reads the rows with a muted check mark, their status and their group (UX-P2.8a)', () => {
        document.body.innerHTML = `<main class="nuiget-main" data-testid="nuiget-app" data-rect="0,0,600,700">
          <div class="nuiget-row" data-row-kind="group" data-testid="group-row-direct" data-rect="0,0,600,22"></div>
          <div class="nuiget-row" data-rect="0,22,600,94"><div class="nuiget-row-option" data-rect="0,22,600,94"><span class="nuiget-row-check nuiget-row-check--off" data-rect="4,30,20,46"></span><span class="nuiget-row-status" data-rect="40,30,200,46">Read-only</span></div></div>
          <div class="nuiget-row" data-row-kind="group" data-testid="group-row-transitive" data-rect="0,94,600,116"></div>
          <div class="nuiget-row" data-rect="0,116,600,188"><div class="nuiget-row-option" data-rect="0,116,600,188"><span class="nuiget-row-check nuiget-row-check--off" data-rect="4,124,20,140"></span></div></div>
        </main>`;
        expect(collect().endOfP0.unselectable).toEqual([
            { label: '.nuiget-row-option', status: 'Read-only', transitive: false },
            { label: '.nuiget-row-option', status: '', transitive: true },
        ]);
    });

    it('reads the open dialog\'s layer: its radius, its shadow, the scrim, the surface under it and the footer\'s padding (UX-P3.5)', () => {
        document.head.insertAdjacentHTML('beforeend', '<style id="layer-facts">:root { --nuiget-radius-layer: 8px; --nuiget-color-shadow: rgba(0, 0, 0, 0.36); --nuiget-color-bg: rgb(31, 31, 31); } .nuiget-dialog-layer { background-color: rgba(0, 0, 0, 0.5); } .nuiget-dialog { border-top-left-radius: 8px; box-shadow: rgba(0, 0, 0, 0.36) 0px 2px 8px 0px; } ' + '.nuiget-dialog { padding-left: 16px; } .nuiget-empty { padding-left: 0px; padding-right: 0px; } .nuiget-dialog-footer { padding: 0px; } .glow { box-shadow: rgb(0, 0, 0) 0px 0px 4px 0px; } .nuiget-listbox { box-shadow: var(--nuiget-color-scroll-shadow, transparent) 0px 6px 6px -6px inset; } .nuiget-listbox.other { box-shadow: var(--nuiget-color-scroll-shadow, transparent) 0px 3px 6px -6px inset; }</style>');
        document.body.innerHTML = `<main data-testid="nuiget-app" data-rect="0,0,1200,803"><div class="glow" data-rect="10,10,50,50"></div><div class="nuiget-listbox" data-testid="scrolled-list" data-rect="0,60,600,400"></div><div class="nuiget-listbox" data-testid="start-list" data-rect="600,60,1200,400"></div><div class="nuiget-listbox other" data-testid="other-list" data-rect="0,400,600,800"></div></main>
          <div class="nuiget-dialog-layer" data-rect="0,0,1200,803"><div class="nuiget-dialog" role="alertdialog" data-rect="375,332,825,471"><h2 class="nuiget-dialog-title" data-rect="391,344,700,368">Uninstall 1 package?</h2><ul><li class="nuiget-source-row" data-rect="391,372,809,410">nuget.org</li></ul><div class="nuiget-empty" data-rect="391,412,809,430"><p class="nuiget-empty-text">No package sources.</p></div><div class="nuiget-dialog-footer" data-rect="391,440,809,466"></div></div></div>`;
        // UX-P3.fix-6 (follow-up 2): only a list scrolled from its start with exactly the DS-SCROLL-2 shadow is a scroll shadow. jsdom
        // resolves no var(): the collector's token colour and the computed shadow both keep it literally, as Chromium resolves both.
        for (const id of ['scrolled-list', 'other-list']) {
            Object.defineProperty(document.querySelector(`[data-testid="${id}"]`)!, 'scrollTop', { configurable: true, value: 120 });
        }
        try {
            const layers = collect().endOfP0.layers;
            expect(layers?.scrollShadows).toEqual(['[scrolled-list]']);
            expect(layers).toMatchObject({ radius: '8px', radiusTarget: '8px', boxShadow: 'rgba(0, 0, 0, 0.36) 0px 2px 8px 0px', scrim: 'rgba(0, 0, 0, 0.5)', footer: { left: 0, right: 0, top: 0, bottom: 0 } });
            // Every other element with a shadow is named; the dialog is not.
            expect(layers?.shadowed).toEqual(['.glow', '[start-list]', '[other-list]']);
            // UX-P3.6: a sources row counts as a row; an empty state in a dialog reads the dialog's inset.
            expect(collect().endOfP0.stateCells.rows).toBe(1);
            expect(collect().endOfP0.stateCells.empties[0]).toMatchObject({ paddingLeft: 0, paddingRight: 0, dialogInset: 16 });
            expect(collect().endOfP0.titles.dialog).toMatchObject({ fontWeight: expect.any(String) });
            document.querySelector('.nuiget-dialog-layer')?.remove();
            expect(collect().endOfP0.layers).toBeUndefined();
        } finally {
            document.getElementById('layer-facts')?.remove();
        }
    });
});
