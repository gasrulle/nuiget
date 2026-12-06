// Writes nUIget's three brand files from the picked mark: node scripts/export-brand.mjs --write | --check
//
// The mark is nU link (design round 4b, the owner's pick of 2026-12-06), read in place from
// docs/design/artboards/round4b/nu-link.svg, whose one writer is docs/design/tools/round4/gen-svg.mjs. It is the one glyph
// that is not a codicon (DS-ICON-1), drawn only outside the webviews: resources/icon.png (the Marketplace and Extensions
// icon, the tile at 512), resources/tab-icon.png (the main panel's tab, the tile at 32) and resources/sidebar-icon.svg
// (the activity bar, the glyph alone at 24). The constants are the design-advisor's ruling of UX-P7.4b: glyph share 0.75
// and tile radius 0.1875 of the tile, so with u = size / 32 the glyph starts at 4u, one unit of the 24 grid is u pixels
// and the corner radius is 6u. Every comparison is integer arithmetic, so the pixels are the same on every host.
// `--check` compares the committed files with the generation (decoded pixels, never PNG bytes) and fails on any
// difference; both modes print the four [brand] readings of the n's counter and the n-to-U stem.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng } from './crop-png.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const SOURCE = 'docs/design/artboards/round4b/nu-link.svg';
export const ACCENT = [0x0e, 0x8f, 0x80];
export const GLYPH = [0xff, 0xff, 0xff];
export const SIDEBAR_FILL = '#C5C5C5';
/** The tile renderings: size in pixels, a multiple of 32. */
export const TILES = { 'resources/icon.png': 512, 'resources/tab-icon.png': 32 };
export const SIDEBAR = 'resources/sidebar-icon.svg';
/** The n's counter and the stem the n and the U share, in units of the 24 grid: [x0, y0, x1, y1]. */
export const COUNTER = [5, 14, 10, 21];
export const STEM = [10, 3, 13, 21];
/** Samples per pixel along each axis for coverage. */
const SAMPLES = 16;

/**
 * Reads the mark's path from the source text and refuses anything this export does not draw exactly: a viewBox other
 * than 0 0 24 24, more or fewer than one path, a fill rule other than evenodd, a command other than absolute M, L and Z,
 * a coordinate that is not an integer, or an edge that is neither horizontal nor vertical.
 */
export function parseMark(text) {
    const svg = text.replace(/\r\n/g, '\n');
    const viewBox = /viewBox="([^"]*)"/.exec(svg);
    if (!viewBox || viewBox[1] !== '0 0 24 24') {
        throw new Error(`the mark's viewBox is ${viewBox ? `"${viewBox[1]}"` : 'missing'}, not "0 0 24 24"`);
    }
    const paths = svg.match(/<path\b[^>]*>/g) ?? [];
    if (paths.length !== 1) {
        throw new Error(`the mark has ${paths.length} paths, not one`);
    }
    const rule = /\sfill-rule="([^"]*)"/.exec(paths[0]);
    if (!rule || rule[1] !== 'evenodd') {
        throw new Error(`the mark's fill-rule is ${rule ? `"${rule[1]}"` : 'missing'}, not "evenodd"`);
    }
    const d = /\sd="([^"]*)"/.exec(paths[0])?.[1];
    if (!d) {
        throw new Error('the mark\'s path has no d');
    }
    const tokens = d.match(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
    if (d.replace(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|[\s,]/g, '') !== '') {
        throw new Error('the mark\'s path has characters that are neither commands nor numbers');
    }
    const rings = [];
    let ring = null;
    let command = null;
    for (let i = 0; i < tokens.length;) {
        const token = tokens[i];
        if (/^[A-Za-z]$/.test(token)) {
            if (!['M', 'L', 'Z'].includes(token)) {
                throw new Error(`the mark's path uses the command ${token}; only absolute M, L and Z are exported`);
            }
            command = token;
            i++;
            if (token === 'Z') {
                if (!ring) {
                    throw new Error('the mark\'s path closes a ring it never opened');
                }
                rings.push(ring);
                ring = null;
            }
            continue;
        }
        if (command !== 'M' && command !== 'L') {
            throw new Error(`the mark's path has a coordinate "${token}" outside M or L`);
        }
        const pair = [tokens[i], tokens[i + 1]];
        if (pair.some(value => value === undefined || !/^-?\d+$/.test(value))) {
            throw new Error(`the mark's path has a coordinate that is not an integer: ${pair.join(' ')}`);
        }
        const point = pair.map(Number);
        i += 2;
        if (command === 'M') {
            if (ring) {
                throw new Error('the mark\'s path opens a ring before closing the last one');
            }
            ring = [point];
            command = 'L';
        } else {
            ring.push(point);
        }
    }
    if (ring || rings.length === 0) {
        throw new Error('the mark\'s path must close every ring with Z');
    }
    for (const points of rings) {
        points.forEach(([x, y], index) => {
            const [nx, ny] = points[(index + 1) % points.length];
            if (x !== nx && y !== ny) {
                throw new Error(`the mark's edge ${x} ${y} to ${nx} ${ny} is neither horizontal nor vertical`);
            }
        });
    }
    return { d, rings };
}

/** The vertical edges of the rings, each as [x, yLow, yHigh] in the 24 grid. */
function verticalEdges(rings) {
    return rings.flatMap(points => points.flatMap(([x, y], index) => {
        const [nx, ny] = points[(index + 1) % points.length];
        return x === nx && y !== ny ? [[x, Math.min(y, ny), Math.max(y, ny)]] : [];
    }));
}

/**
 * The glyph's coverage per pixel, 0 to SAMPLES², on a `size` pixel square whose glyph starts at `origin` pixels with
 * `perUnit` pixels per unit of the 24 grid. A sample is inside by the even-odd rule along a horizontal ray, in integers.
 */
export function glyphCoverage(rings, size, origin, perUnit) {
    const scale = 2 * SAMPLES;
    const edges = verticalEdges(rings).map(([x, y0, y1]) => [scale * (origin + x * perUnit), scale * (origin + y0 * perUnit), scale * (origin + y1 * perUnit)]);
    const coverage = new Uint16Array(size * size);
    for (let py = 0; py < size; py++) {
        for (let j = 0; j < SAMPLES; j++) {
            const sy = scale * py + 2 * j + 1;
            const crossing = edges.filter(([, y0, y1]) => y0 < sy && sy < y1).map(([x]) => x);
            for (let px = 0; px < size; px++) {
                for (let i = 0; i < SAMPLES; i++) {
                    const sx = scale * px + 2 * i + 1;
                    if (crossing.filter(x => x > sx).length % 2 === 1) {
                        coverage[py * size + px]++;
                    }
                }
            }
        }
    }
    return coverage;
}

/** Whether the pixel centre lies in the glyph (even-odd), in integers. */
function centreInside(rings, px, py, origin, perUnit) {
    const edges = verticalEdges(rings).map(([x, y0, y1]) => [2 * (origin + x * perUnit), 2 * (origin + y0 * perUnit), 2 * (origin + y1 * perUnit)]);
    const cx = 2 * px + 1;
    const cy = 2 * py + 1;
    return edges.filter(([x, y0, y1]) => y0 < cy && cy < y1 && x > cx).length % 2 === 1;
}

/** The tile rendering at `size` (a multiple of 32): the glyph in white on the accent tile with rounded corners. */
export function renderTile(rings, size) {
    if (!Number.isInteger(size) || size <= 0 || size % 32 !== 0) {
        throw new Error(`a tile size must be a multiple of 32, not ${size}`);
    }
    const u = size / 32;
    const origin = 4 * u;
    const scale = 2 * SAMPLES;
    const radius = scale * 6 * u;
    const far = scale * size - radius;
    const pixels = Buffer.alloc(size * size * 4);
    for (let py = 0; py < size; py++) {
        for (let px = 0; px < size; px++) {
            const offset = (py * size + px) * 4;
            if (centreInside(rings, px, py, origin, u)) {
                pixels.set([...GLYPH, 255], offset);
                continue;
            }
            let inside = 0;
            for (let j = 0; j < SAMPLES; j++) {
                const sy = scale * py + 2 * j + 1;
                const dy = sy < radius ? radius - sy : sy > far ? sy - far : 0;
                for (let i = 0; i < SAMPLES; i++) {
                    const sx = scale * px + 2 * i + 1;
                    const dx = sx < radius ? radius - sx : sx > far ? sx - far : 0;
                    if (dx * dx + dy * dy <= radius * radius) {
                        inside++;
                    }
                }
            }
            pixels.set([...ACCENT, Math.floor((inside * 255 + 128) / 256)], offset);
        }
    }
    return pixels;
}

/** The activity bar's file: the glyph alone, the source's path byte for byte, one literal fill (the bar masks it). */
export function sidebarSvg(d) {
    return [
        '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">',
        `  <!-- nU link, written by scripts/export-brand.mjs from ${SOURCE} (UX-P7.4b); never edit by hand. -->`,
        `  <path fill-rule="evenodd" d="${d}" fill="${SIDEBAR_FILL}"/>`,
        '</svg>',
        '',
    ].join('\n');
}

/**
 * Columns and rows of the pixels wholly inside a unit rectangle whose every pixel passes `test`. `bounds` are the
 * rectangle's edges in pixels times `divisor`, so a half-pixel edge stays an integer.
 */
function span(values, size, bounds, divisor, test) {
    const [x0, y0, x1, y1] = bounds;
    const columns = [];
    const rows = [];
    for (let p = 0; p < size; p++) {
        if (p * divisor >= x0 && (p + 1) * divisor <= x1) {
            columns.push(p);
        }
        if (p * divisor >= y0 && (p + 1) * divisor <= y1) {
            rows.push(p);
        }
    }
    const passingColumns = columns.filter(x => rows.every(y => test(values[y * size + x])));
    const passingRows = rows.filter(y => columns.every(x => test(values[y * size + x])));
    return `${passingColumns.length} x ${passingRows.length}`;
}

/** A unit rectangle mapped to pixels: origin plus units times pixels per unit, times `divisor`. */
const mapped = (rect, origin, perUnit, divisor = 1) => rect.map(value => (origin + value * perUnit) * divisor);

/** The four [brand] readings: the n's counter clear and the stem full at 24, 32, 16 (a model) and 512 pixels. */
export function brandLines(rings) {
    const full = SAMPLES * SAMPLES;
    const exact = (label, size, origin, perUnit) => {
        const coverage = glyphCoverage(rings, size, origin, perUnit);
        const partial = coverage.filter(value => value > 0 && value < full).length;
        const counter = span(coverage, size, mapped(COUNTER, origin, perUnit), 1, value => value === 0);
        const stem = span(coverage, size, mapped(STEM, origin, perUnit), 1, value => value === full);
        return { coverage, line: `[brand] ${label}: n-counter ${counter} clear, stem ${stem} full, partial ${partial}` };
    };
    const glyph = exact('glyph 24', 24, 0, 1);
    const tab = exact('tab 32', 32, 4, 1);
    // The 16 px tab at DPR 1 as a model: each pixel the mean of a 2 x 2 block of the 32 px raster, kept as a sum.
    const model = new Uint32Array(16 * 16);
    for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
            model[y * 16 + x] = [0, 1].reduce((sum, dy) => sum + tab.coverage[(2 * y + dy) * 32 + 2 * x] + tab.coverage[(2 * y + dy) * 32 + 2 * x + 1], 0);
        }
    }
    const counter16 = span(model, 16, mapped(COUNTER, 4, 1), 2, value => value === 0);
    const stem16 = span(model, 16, mapped(STEM, 4, 1), 2, value => value === 4 * full);
    const icon = exact('icon 512', 512, 64, 16);
    return [glyph.line, tab.line, `[brand] tab 16 (model, 2x2 mean of 32): n-counter ${counter16} clear, stem ${stem16} full`, icon.line];
}

const read = (file, root = repoRoot) => readFileSync(path.join(root, file), 'utf8');

/** Writes the three files from the source under `root` (the repository by default). */
export function write(sourceText = read(SOURCE), root = repoRoot) {
    const { d, rings } = parseMark(sourceText);
    for (const [file, size] of Object.entries(TILES)) {
        encodePng(path.join(root, file), size, size, renderTile(rings, size));
    }
    mkdirSync(path.dirname(path.join(root, SIDEBAR)), { recursive: true });
    writeFileSync(path.join(root, SIDEBAR), sidebarSvg(d));
}

/** Compares the files under `root` with the generation; throws on any difference, returns the [brand] lines. */
export function check(sourceText = read(SOURCE), root = repoRoot) {
    const { d, rings } = parseMark(sourceText);
    for (const [file, size] of Object.entries(TILES)) {
        const committed = decodePng(path.join(root, file));
        if (committed.width !== size || committed.height !== size) {
            throw new Error(`${file} is ${committed.width} x ${committed.height}, not ${size} x ${size}: run the script, never edit the file`);
        }
        if (!committed.pixels.equals(renderTile(rings, size))) {
            throw new Error(`${file} differs from the export of ${SOURCE}: run the script, never edit the file`);
        }
    }
    if (read(SIDEBAR, root).replace(/\r\n/g, '\n') !== sidebarSvg(d)) {
        throw new Error(`${SIDEBAR} differs from the export of ${SOURCE}: run the script, never edit the file`);
    }
    return brandLines(rings);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const writing = process.argv.includes('--write');
    if (!writing && !process.argv.includes('--check')) {
        console.error('usage: node scripts/export-brand.mjs --write | --check');
        process.exit(2);
    }
    try {
        if (writing) {
            write();
        }
        for (const line of check()) {
            console.log(line);
        }
    } catch (error) {
        console.error(`export-brand: ${error.message}`);
        process.exit(1);
    }
}
