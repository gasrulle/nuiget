// Writes the three round-4 concept glyphs (24 grid, one fill, evenodd holes) into docs/design/artboards/round4/.
import { writeFileSync } from 'node:fs';
const n = v => Number(v.toFixed(2)).toString();
const rr = (x0, y0, x1, y1, r) => `M${n(x0 + r)} ${n(y0)}H${n(x1 - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x1)} ${n(y0 + r)}V${n(y1 - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x1 - r)} ${n(y1)}H${n(x0 + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x0)} ${n(y1 - r)}V${n(y0 + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x0 + r)} ${n(y0)}Z`;
const rect = (x0, y0, x1, y1) => `M${n(x0)} ${n(y0)}H${n(x1)}V${n(y1)}H${n(x0)}Z`;
const poly = pts => 'M' + pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L') + 'Z';
const svg = (title, d) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">\n<!-- ${title} (UX-P7.4a, round 4): one fill on the 24 grid; holes are real (evenodd), no feature or gap under 1.5. -->\n<path fill="#000000" fill-rule="evenodd" d="${d}"/>\n</svg>\n`;
const out = 'docs/design/artboards/round4/';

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
