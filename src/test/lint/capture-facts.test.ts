// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAPTURE_FACTS, sidecarFile } from '../ui/v2/golden';

/**
 * UX-P0.15: the in-page script that reads a capture's facts for its sidecar (`src/test/ui/v2/golden.ts`). jsdom has no
 * layout and no canvas: rectangles are stubbed and the font facts are empty; the UI job proves both in Chromium.
 */
describe('capture facts (UX-P0.15)', () => {
    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    it('names the sidecar beside its crop', () => {
        expect(sidecarFile('main-installed-single.dark-modern.1200.png')).toBe('main-installed-single.dark-modern.1200.json');
    });

    it('resolves each mask to its rectangles, rounded outwards and clipped to the crop and the viewport', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        document.body.innerHTML = '<main data-testid="nuiget-app"><section data-testid="live" data-rect="10.4,20.6,1300,30"></section><section data-testid="live" data-rect="0,0,0,0"></section></main>';
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            const [left, top, right, bottom] = ((this as HTMLElement).dataset.rect ?? '0,0,0,0').split(',').map(Number);
            return { left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) } as DOMRect;
        });
        const facts = new Function(CAPTURE_FACTS).apply(null, ['nuiget-app', [{ selector: '[data-testid="live"]' }, { selector: '.absent' }], 1200]) as {
            masks: Array<{ selector: string; rects: Array<{ x: number; y: number; w: number; h: number }> }>; referenceWidth: number; dpr: number;
        };
        expect(facts.masks).toEqual([
            { selector: '[data-testid="live"]', rects: [{ x: 10, y: 20, w: 1190, h: 10 }] },
            { selector: '.absent', rects: [] },
        ]);
        expect(facts.referenceWidth).toBe(0);
        expect(typeof facts.dpr).toBe('number');
    });

    describe('a mask cut by the opaque layer above it (UX-P5.fix-33)', () => {
        type Rect = { x: number; y: number; w: number; h: number };
        type Facts = { masks: Array<{ selector: string; rects: Rect[]; occludedBy?: { selector: string; radius: number; rects: Rect[]; cut: boolean; matched: number; opaque: boolean } }> };
        const LAYER = 'opacity:1;background-color:rgb(31, 31, 31);border-top-left-radius:12px;border-top-right-radius:12px;border-bottom-left-radius:12px;border-bottom-right-radius:12px';
        /** The layer's box is 100..200 × 100..200; each `live` element is a mask rectangle. */
        function run(lives: string[], layer: string | null = LAYER, layers = 1, withTitle = false): Facts {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const dialogs = layer === null ? '' : Array.from({ length: layers }, () => `<div class="layer" data-rect="100,100,200,200" style="${layer}"></div>`).join('');
            const title = withTitle ? '<h2 data-testid="title" data-rect="120,110,180,130"></h2>' : '';
            document.body.innerHTML = `<main data-testid="nuiget-app">${lives.map(rect => `<section data-testid="live" data-rect="${rect}"></section>`).join('')}${dialogs}${title}</main>`;
            vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
                const [left, top, right, bottom] = ((this as HTMLElement).dataset.rect ?? '0,0,0,0').split(',').map(Number);
                return { left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) } as DOMRect;
            });
            const masks = [{ selector: '[data-testid="live"]', occludedBy: '.layer' }, ...(withTitle ? [{ selector: '[data-testid="title"]' }] : [])];
            return new Function(CAPTURE_FACTS).apply(null, ['nuiget-app', masks, 1200]) as Facts;
        }
        const insideCorner = (rect: Rect): boolean => {
            const corners = [[100, 100], [188, 100], [100, 188], [188, 188]];
            return corners.some(([x, y]) => rect.x >= x && rect.y >= y && rect.x + rect.w <= x + 12 && rect.y + rect.h <= y + 12);
        };
        const crossesBox = (rect: Rect): boolean => rect.x < 200 && rect.x + rect.w > 100 && rect.y < 200 && rect.y + rect.h > 100;

        it('a rect crossing the box\'s bottom-right corner yields the right, bottom and one corner piece', () => {
            const facts = run(['150,150,250,250']);
            expect(facts.masks[0].occludedBy).toEqual({ selector: '.layer', radius: 12, rects: [{ x: 100, y: 100, w: 100, h: 100 }], cut: true, matched: 1, opaque: true });
            expect(facts.masks[0].rects).toEqual([
                { x: 200, y: 150, w: 50, h: 50 },
                { x: 150, y: 200, w: 100, h: 50 },
                { x: 188, y: 188, w: 12, h: 12 },
            ]);
            expect(facts.masks[0].rects.filter(crossesBox).every(insideCorner)).toBe(true);
        });

        it('a rect covering the whole box yields four sides and four corner squares', () => {
            const facts = run(['50,50,250,250']);
            expect(facts.masks[0].rects).toEqual([
                { x: 50, y: 50, w: 200, h: 50 },
                { x: 50, y: 100, w: 50, h: 100 },
                { x: 200, y: 100, w: 50, h: 100 },
                { x: 50, y: 200, w: 200, h: 50 },
                { x: 100, y: 100, w: 12, h: 12 },
                { x: 188, y: 100, w: 12, h: 12 },
                { x: 100, y: 188, w: 12, h: 12 },
                { x: 188, y: 188, w: 12, h: 12 },
            ]);
        });

        it('a rect that misses the box is unchanged', () => {
            expect(run(['300,300,400,400']).masks[0].rects).toEqual([{ x: 300, y: 300, w: 100, h: 100 }]);
        });

        it('keeps the rects whole when the layer is absent, matched twice or not opaque', () => {
            const whole = [{ x: 50, y: 50, w: 200, h: 200 }];
            const absent = run(['50,50,250,250'], null);
            expect(absent.masks[0].rects).toEqual(whole);
            expect(absent.masks[0].occludedBy).toEqual({ selector: '.layer', radius: 0, rects: [], cut: false, matched: 0, opaque: false });
            const twice = run(['50,50,250,250'], LAYER, 2);
            expect(twice.masks[0].rects).toEqual(whole);
            expect(twice.masks[0].occludedBy).toMatchObject({ cut: false, matched: 2 });
            const faded = run(['50,50,250,250'], LAYER.replace('opacity:1', 'opacity:0.5'));
            expect(faded.masks[0].rects).toEqual(whole);
            expect(faded.masks[0].occludedBy).toMatchObject({ cut: false, opaque: false });
            const clear = run(['50,50,250,250'], LAYER.replace('rgb(31, 31, 31)', 'rgba(31, 31, 31, 0.5)'));
            expect(clear.masks[0].rects).toEqual(whole);
            expect(clear.masks[0].occludedBy).toMatchObject({ cut: false, opaque: false });
        });

        it('leaves a mask without occludedBy untouched in the same call (a title inside the layer)', () => {
            const facts = run(['50,50,250,250'], LAYER, 1, true);
            expect(facts.masks[1]).toEqual({ selector: '[data-testid="title"]', rects: [{ x: 120, y: 110, w: 60, h: 20 }] });
        });
    });
});
