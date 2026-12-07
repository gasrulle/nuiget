import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { check, parseMark, renderTile, sidebarSvg, SIDEBAR, SOURCE, TILES, write } from '../../../scripts/export-brand.mjs';
import { decodePng } from '../../../scripts/crop-png.mjs';

/**
 * DS-ICON-1, the brand clause (UX-P7.4b): nU link is the one glyph that is not a codicon. Its three `resources/` files
 * come only from `node scripts/export-brand.mjs --write`, read from the round-4b source in place; the n's counter and the
 * stem the n and the U share are read on the script's rasters at fixed values (the design-advisor's ruling).
 */
const EXPECTED_LINES = [
    '[brand] glyph 24: n-counter 5 x 7 clear, stem 3 x 18 full, partial 0',
    '[brand] tab 32: n-counter 5 x 7 clear, stem 3 x 18 full, partial 0',
    '[brand] tab 16 (model, 2x2 mean of 32): n-counter 2 x 3 clear, stem 1 x 8 full',
    '[brand] icon 512: n-counter 80 x 112 clear, stem 48 x 288 full, partial 0',
];
const sourceText = readFileSync(SOURCE, 'utf8');
const mark = (d: string, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"${extra}><path fill-rule="evenodd" d="${d}"/></svg>`;

describe('the brand files against the picked mark (DS-ICON-1, UX-P7.4b)', () => {
    // The 512 px raster is the slow part: the check runs once for the cases that read its lines.
    let lines: string[] = [];
    beforeAll(() => {
        lines = check() as string[];
    });

    it('keeps the three committed files equal to the export of the source, with the four readings at their fixed values', () => {
        for (const line of lines) {
            console.warn(line);
        }
        expect(lines).toEqual(EXPECTED_LINES);
    });

    it('writes each tile at its size with the glyph in white and the corners transparent', () => {
        const { rings } = parseMark(sourceText);
        for (const [file, size] of Object.entries(TILES) as [string, number][]) {
            const committed = decodePng(file) as { width: number; height: number; pixels: Buffer };
            expect([committed.width, committed.height]).toEqual([size, size]);
            const pixel = (x: number, y: number) => [...committed.pixels.subarray((y * size + x) * 4, (y * size + x) * 4 + 4)];
            expect(pixel(0, 0)).toEqual([0x0e, 0x8f, 0x80, 0]);
            expect(pixel(size / 2, 2)).toEqual([0x0e, 0x8f, 0x80, 255]);
            // The stem shared by the n and the U, unit (11, 10), lies at 4u + 11u, 4u + 10u.
            const u = size / 32;
            expect(pixel(15 * u, 14 * u)).toEqual([255, 255, 255, 255]);
            expect(committed.pixels.equals(renderTile(rings, size))).toBe(true);
        }
    });

    it('writes the activity bar file as the glyph alone with the source path byte for byte', () => {
        const committed = readFileSync(SIDEBAR, 'utf8').split(/\r?\n/).join('\n');
        const { d } = parseMark(sourceText);
        expect(committed).toBe(sidebarSvg(d));
        expect(committed).toContain(`d="${d}"`);
        expect(committed).toContain('viewBox="0 0 24 24"');
    });

    it('writes files the check accepts, under another root', () => {
        const root = mkdtempSync(path.join(tmpdir(), 'nuiget-brand-'));
        try {
            write(sourceText, root);
            expect(check(sourceText, root)).toEqual(lines);
            expect(readFileSync(path.join(root, SIDEBAR), 'utf8')).toBe(sidebarSvg(parseMark(sourceText).d));
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('refuses a curve command', () => {
        expect(() => parseMark(mark('M2 2L10 2Q12 4 10 10L2 10Z'))).toThrow(/only absolute M, L and Z/);
    });

    it('refuses a coordinate that is not an integer', () => {
        expect(() => parseMark(mark('M2 2L10.5 2L10.5 10L2 10Z'))).toThrow(/not an integer/);
    });

    it('refuses a viewBox other than 0 0 24 24, a second path, another fill rule and a slanted edge', () => {
        expect(() => parseMark(mark('M2 2L10 2L10 10L2 10Z').replace('0 0 24 24', '0 0 16 16'))).toThrow(/viewBox/);
        expect(() => parseMark(mark('M2 2L10 2L10 10L2 10Z').replace('</svg>', '<path d="M1 1L2 1L2 2L1 2Z"/></svg>'))).toThrow(/2 paths/);
        expect(() => parseMark(mark('M2 2L10 2L10 10L2 10Z').replace('evenodd', 'nonzero'))).toThrow(/fill-rule/);
        expect(() => parseMark(mark('M2 2L10 2L12 10L2 10Z'))).toThrow(/neither horizontal nor vertical/);
    });

    it('refuses a tile size that is not a multiple of 32', () => {
        expect(() => renderTile(parseMark(sourceText).rings, 16)).toThrow(/multiple of 32/);
    });

    it('keeps the mark out of the codicon plan', () => {
        const plan = readFileSync('docs/design/icons.json', 'utf8');
        expect(plan).not.toMatch(/nu-link|nU link|export-brand/);
    });
});
