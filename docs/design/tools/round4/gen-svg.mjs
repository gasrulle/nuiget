// Writes the concept glyphs (24 grid, one fill, evenodd holes) of a design round of the icon. With no argument it writes
// round 4's three into docs/design/artboards/round4/ (UX-P7.4a); with `round4b` the eight of round 4b into round4b/ (UX-P7.4e).
import { mkdirSync, writeFileSync } from 'node:fs';
const n = v => Number(v.toFixed(2)).toString();
const rr = (x0, y0, x1, y1, r) => `M${n(x0 + r)} ${n(y0)}H${n(x1 - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x1)} ${n(y0 + r)}V${n(y1 - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x1 - r)} ${n(y1)}H${n(x0 + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x0)} ${n(y1 - r)}V${n(y0 + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x0 + r)} ${n(y0)}Z`;
const rect = (x0, y0, x1, y1) => `M${n(x0)} ${n(y0)}H${n(x1)}V${n(y1)}H${n(x0)}Z`;
const poly = pts => 'M' + pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L') + 'Z';
// A pointy-top hexagon's vertices, clockwise from the top.
const hexagon = (cx, cy, radius) => [0, 1, 2, 3, 4, 5].map(k => [cx + radius * Math.sin(k * Math.PI / 3), cy - radius * Math.cos(k * Math.PI / 3)]);
const circle = (cx, cy, radius) => `M${n(cx - radius)} ${n(cy)}A${n(radius)} ${n(radius)} 0 1 1 ${n(cx + radius)} ${n(cy)}A${n(radius)} ${n(radius)} 0 1 1 ${n(cx - radius)} ${n(cy)}Z`;

// Plane arithmetic for the knocked-out check of `cube-check`.
const add = ([ax, ay], [bx, by]) => [ax + bx, ay + by];
const scale = ([x, y], k) => [x * k, y * k];
const unit = ([x, y]) => scale([x, y], 1 / Math.hypot(x, y));
const meet = (p, d, q, e) => { const t = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / (d[0] * e[1] - d[1] * e[0]); return add(p, scale(d, t)); };

const round = process.argv[2] ?? 'round4';
const ROUNDS = {
    round4: { item: 'UX-P7.4a', label: 'round 4' },
    round4b: { item: 'UX-P7.4e', label: 'round 4b' },
};
if (!(round in ROUNDS)) {
    throw new Error(`unknown round ${round}; expected one of ${Object.keys(ROUNDS).join(', ')}`);
}
const { item, label } = ROUNDS[round];
const svg = (title, d) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">\n<!-- ${title} (${item}, ${label}): one fill on the 24 grid; holes are real (evenodd), no feature or gap under 1.5. -->\n<path fill="#000000" fill-rule="evenodd" d="${d}"/>\n</svg>\n`;
const out = `docs/design/artboards/${round}/`;
mkdirSync(out, { recursive: true });

if (round === 'round4') {
    // A "Box and list": a lidded box whose body holds a three-line list (dot and line holes).
    const list = [12.5, 15.5, 18.5].flatMap(y => [rect(6.5, y, 8, y + 1.5), rect(9.5, y, 17.5, y + 1.5)]);
    writeFileSync(out + 'box-list.svg', svg('Concept A, box and list', [rr(2, 3, 22, 8.5, 1.5), rr(3.5, 10, 20.5, 22, 1.5), ...list].join('')));

    // B "nU cup": a lowercase n and a U that cradles a small package.
    const nGlyph = 'M2 21V12.5A4 4 0 0 1 10 12.5V21H7.5V12.5A1.5 1.5 0 0 0 4.5 12.5V21Z';
    const uGlyph = 'M11.5 5V15.5A5.5 5.5 0 0 0 22.5 15.5V5H20.2V15.5A3.2 3.2 0 0 1 13.8 15.5V5Z';
    writeFileSync(out + 'nu-cup.svg', svg('Concept B, nU cup', [nGlyph, uGlyph, rr(15.3, 11.5, 18.7, 14.9, 0.75)].join('')));

    // C "Stacked packages": three stacked blocks, the top one carrying an up chevron (hole).
    const chevron = poly([[8, 7.2], [12, 3.6], [16, 7.2], [14.9, 8.3], [12, 5.7], [9.1, 8.3]]);
    writeFileSync(out + 'stacked.svg', svg('Concept C, stacked packages', [rr(6, 1.5, 18, 10, 1.5), chevron, rr(4, 11.5, 20, 16, 1.5), rr(2, 17.5, 22, 22.5, 1.5)].join('')));
} else {
    // Round 4b (the design-advisor's opening ruling of UX-P7.4e): every positive part and every gap the reading depends on
    // is at least 2.5 units, letters have square inner corners, and each bounding box is centred on (12, 12).

    // 1a "nU link": a square-shouldered n and a taller U that share one stem (stroke 3).
    writeFileSync(out + 'nu-link.svg', svg('Concept 1a, nU link', poly([[2, 11], [10, 11], [10, 3], [13, 3], [13, 18], [19, 18], [19, 3], [22, 3], [22, 21], [10, 21], [10, 14], [5, 14], [5, 21], [2, 21]])));

    // 1b "nU box": a box and its lifted lid, front view; the lid a wide squared n, the box a squared U (stroke 3, gap 2.5).
    const lid = poly([[3, 2], [21, 2], [21, 9.5], [18, 9.5], [18, 5], [6, 5], [6, 9.5], [3, 9.5]]);
    const box = poly([[3, 12], [6, 12], [6, 19], [18, 19], [18, 12], [21, 12], [21, 22], [3, 22]]);
    writeFileSync(out + 'nu-box.svg', svg('Concept 1b, nU box', lid + box));

    // 2a "open box": a box, front view, its two flaps opened outward 20 degrees from the vertical (2.5 thick across), in the
    // body's one outline, and a round seal of diameter 5 knocked out of the front (3.25 of land above and below it).
    const tilt = 20 * Math.PI / 180;
    const across = 2.5 / Math.cos(tilt); // the flap's width along the body's top edge, for a thickness of 2.5 across it
    const reach = (10 - 2.5) * Math.tan(tilt); // how far a flap leans out between the body's top (y 10) and its tip (y 2.5)
    const openBox = `M4 10L${n(4 - reach)} 2.5L${n(4 - reach + across)} 2.5L${n(4 + across)} 10H${n(20 - across)}L${n(20 + reach - across)} 2.5L${n(20 + reach)} 2.5L20 10V20A1.5 1.5 0 0 1 18.5 21.5H5.5A1.5 1.5 0 0 1 4 20Z`;
    writeFileSync(out + 'open-box.svg', svg('Concept 2a, open box', openBox + circle(12, 15.75, 2.5)));

    // 2b "lit cube": an isometric cube in two solid pieces, the top face and the two side faces merged below a V gap
    // (2.9 high, 2.5 across).
    const top = poly([[12, 2], [20.66, 7], [12, 12], [3.34, 7]]);
    const sides = poly([[3.34, 9.9], [12, 14.9], [20.66, 9.9], [20.66, 17], [12, 22], [3.34, 17]]);
    writeFileSync(out + 'lit-cube.svg', svg('Concept 2b, lit cube', top + sides));

    // 3a "package row": the product's row, a solid hexagon (the package icon, 11 wide) and two text bars beside it.
    writeFileSync(out + 'package-row.svg', svg('Concept 3a, package row', [poly(hexagon(6.5, 12, 11 / Math.sqrt(3))), rr(14.5, 7, 23, 10, 1.5), rr(14.5, 14, 20, 17, 1.5)].join('')));

    // 3b "cube check": a solid hexagon (circumradius 10.5) with a check of stroke 2.75 knocked out; the check's long arm runs
    // out through the middle of the upper-right edge, so the hole is a notch of the one outline.
    const hex = hexagon(12, 12, 10.5);
    const half = 2.75 / 2;
    const start = [7.5, 12];
    const corner = [11, 15.5];
    const exit = scale(add(hex[0], hex[1]), 0.5); // the upper-right edge's midpoint
    const shortArm = unit([corner[0] - start[0], corner[1] - start[1]]);
    const longArm = unit([exit[0] - corner[0], exit[1] - corner[1]]);
    const shortNormal = [shortArm[1], -shortArm[0]]; // towards the check's inside (up and right)
    const longNormal = [longArm[1], -longArm[0]]; // towards the check's inside (up and left)
    const edge = [hex[1][0] - hex[0][0], hex[1][1] - hex[0][1]];
    const innerCorner = meet(add(start, scale(shortNormal, half)), shortArm, add(corner, scale(longNormal, half)), longArm);
    const outerCorner = meet(add(start, scale(shortNormal, -half)), shortArm, add(corner, scale(longNormal, -half)), longArm);
    const innerExit = meet(add(corner, scale(longNormal, half)), longArm, hex[0], edge);
    const outerExit = meet(add(corner, scale(longNormal, -half)), longArm, hex[0], edge);
    const cubeCheck = [hex[0], innerExit, innerCorner, add(start, scale(shortNormal, half)), add(start, scale(shortNormal, -half)), outerCorner, outerExit, ...hex.slice(1)];
    writeFileSync(out + 'cube-check.svg', svg('Concept 3b, cube check', poly(cubeCheck)));

    // 4a "interlock": two equal solid rounded squares on a diagonal; their 8 x 8 overlap is a real hole.
    writeFileSync(out + 'interlock.svg', svg('Concept 4a, interlock', rr(2, 2, 16, 16, 2.5) + rr(8, 8, 22, 22, 2.5)));

    // 4b "split tile": a rounded square 2..22 (radius 3) split by one stepped gap 2.5 wide whose centre line runs
    // (15, 2) (15, 12) (9, 12) (9, 22): a Γ piece and its half-turn about (12, 12).
    const left = 'M2 5A3 3 0 0 1 5 2H13.75V10.75H7.75V22H5A3 3 0 0 1 2 19Z';
    const right = 'M16.25 2H19A3 3 0 0 1 22 5V19A3 3 0 0 1 19 22H10.25V13.25H16.25Z';
    writeFileSync(out + 'split-tile.svg', svg('Concept 4b, split tile', left + right));
}
