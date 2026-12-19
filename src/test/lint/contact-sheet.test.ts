import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { composeSheet, diffLine, gifSize, judgeVerdict, listingScreens, measurementSummary, pairCells, parseArgs, PNG, readRunLogs, renderHtml } from '../../../scripts/contact-sheet.mjs';

/**
 * UX-P2.10: `scripts/contact-sheet.mjs`, the owner's before/after page. This test holds what the page may not get wrong: the
 * checkpoint's states, a capture without a "before" named as such, images at 1:1, the verdict and the counts read from the
 * logs, and one question per state.
 */
const image = (width: number, height: number, value: number) => {
    const png = new PNG({ width, height });
    png.data.fill(value);
    return { png, bytes: Buffer.from([1, 2, 3]), width, height, sha256: `sha-${value}` };
};

describe('contact-sheet (UX-P2.10)', () => {
    it('takes a known checkpoint and both directories', () => {
        expect(parseArgs(['slice-1', '--before', 'a', '--after', 'b'])).toMatchObject({ checkpoint: 'slice-1', before: 'a', after: 'b' });
        expect(() => parseArgs(['slice-2', '--before', 'a', '--after', 'b'])).toThrow(/usage/);
        expect(() => parseArgs(['slice-1', '--before', 'a'])).toThrow(/required/);
    });

    it('pairs by file name, inside the checkpoint, the primary cell first, and names a missing before', () => {
        const after = ['main-installed-single.light-modern.1200.png', 'main-installed-single.dark-modern.932.png', 'main-installed-single.dark-modern.1200.png', 'main-installed-empty.dark-modern.1200.png', 'main-updates.dark-modern.1200.png', 'workbench.modern.json'];
        const before = ['main-installed-single.dark-modern.1200.png', 'main-installed-single.light-modern.1200.png', 'main-installed-single.dark-modern.932.png', 'main-installed-single.webview.png'];
        const states = pairCells('slice-1', after, before);
        expect(states.map(entry => entry.state)).toEqual(['main-installed-empty', 'main-installed-single']);
        expect(states[0].cells).toEqual([{ file: 'main-installed-empty.dark-modern.1200.png', cell: 'main-installed-empty.dark-modern.1200', hasBefore: false }]);
        expect(states[1].cells.map((cell: { cell: string }) => cell.cell)).toEqual(['main-installed-single.dark-modern.1200', 'main-installed-single.dark-modern.932', 'main-installed-single.light-modern.1200']);
        expect(pairCells('release', after, before).map(entry => entry.state)).toContain('main-updates');
    });

    it('reads the last panel that scored a state, and says when none did', () => {
        const logs = [
            { item: 'P2.1', runs: [{ runId: '1', captures: { a: {} }, findings: [{ state: 'a', severity: 'blocking', rule: 'DS-X', owner: 'P9' }] }] },
            { item: 'P2.2', runs: [
                { runId: '2', captures: { a: {} }, findings: [{ state: 'a', severity: 'major', rule: 'DS-Y', owner: 'P3' }, { state: 'b', severity: 'major', rule: 'DS-Z' }], refuted: [{ state: 'a' }] },
                { runId: '3', captures: { b: {} }, findings: [] },
            ] },
        ];
        expect(judgeVerdict('a', logs).text).toBe('Judge (UX-P2.2, run 2): 1 standing, 0 blocking, 1 refuted; rules DS-Y; owners P3');
        expect(judgeVerdict('c', logs)).toEqual({ judged: false, text: 'Judge: no panel scored this state' });
    });

    it('counts a state\'s own measurement lines, not those of a state whose name starts the same', () => {
        const log = [
            '[measure] DS-A@main-installed-focus: 1 (hard)',
            '[measure] DS-B@main-installed-focus/rows: 2 (hard)',
            '[measure] DS-C@main-installed-focus: 3 (pending P3.9)',
            '[measure] DS-A@main-installed-focus-x: 1 (hard)',
            '[axe] main-installed-focus: 0 violations, 0 incomplete, 40 rules passed, 48 inapplicable (a11y-full-axe-real-page, hard)',
            '[aria] main-installed-focus: 60 nodes, equal',
        ].join('\r\n');
        expect(measurementSummary('main-installed-focus', log)).toBe('Measurements: 2 hard; 1 pending (P3.9). axe: 0 violations, 0 incomplete, 40 rules passed, 48 inapplicable. ARIA: 60 nodes, equal');
        expect(diffLine('a.dark-modern.1200', '[diff] a.dark-modern.1200: 0 px (within)')).toBe('0 px (within)');
        expect(diffLine('b.dark-modern.1200', '[diff] a.dark-modern.1200: 0 px (within)')).toBe('no golden line');
    });

    it('renders 1:1, one question per state, and no stand-in for a missing before', () => {
        const html = renderHtml({
            checkpoint: 'slice-1', runId: '42', states: [{
                state: 'main-installed-empty', verdict: 'Judge: <none>', summary: 'Measurements: 0 hard',
                cells: [{ cell: 'main-installed-empty.dark-modern.1200', diff: '0 px', after: image(1200, 803, 1) }, { cell: 'main-installed-empty.light-modern.1200', diff: '0 px', before: image(1200, 803, 2), after: image(1200, 803, 3) }],
            }],
        });
        expect(html.match(/width="1200" height="803"/g)).toHaveLength(3);
        expect(html).toContain('img { display: block; max-width: none;');
        expect(html).toContain('No 2.0 capture');
        expect(html.match(/type="radio"/g)).toHaveLength(2);
        expect(html).toContain('Judge: &lt;none&gt;');
        const unpaired = renderHtml({ checkpoint: 'slice-1', runId: '42', states: [{ state: 'main-installed-loading', verdict: 'v', summary: 's', cells: [{ cell: 'c', diff: '0 px', after: image(10, 10, 1) }] }] });
        expect(unpaired).not.toContain('type="radio"');
        expect(unpaired).toContain('no question for this state');
    });

    // UX-P7.4: the release page also shows the README preview's screens and the hero GIF, after the states, with no question.
    it('release: lists the README preview\'s screens in order, reads a GIF\'s size, and shows them without a question', () => {
        expect(listingScreens(['readme.light-modern.02.png', 'readme.dark-modern.01.json', 'readme.dark-modern.02.png', 'readme.dark-modern.01.png', 'other.png']))
            .toEqual(['readme.dark-modern.01.png', 'readme.dark-modern.02.png', 'readme.light-modern.02.png']);
        const gif = Buffer.concat([Buffer.from('GIF89a', 'ascii'), Buffer.from([0x3a, 0x03, 0xc2, 0x01])]);
        expect(gifSize(gif)).toEqual({ width: 826, height: 450 });
        expect(gifSize(Buffer.from('not a gif at all'))).toBeNull();
        const html = renderHtml({
            checkpoint: 'release', runId: '42', states: [],
            extras: [{ title: 'The hero GIF', note: 'n', images: [{ label: 'hero.gif', image: { ...image(826, 450, 1), mime: 'image/gif' } }] }],
        });
        expect(html).toContain('data:image/gif;base64,');
        expect(html).toContain('width="826" height="450"');
        expect(html).not.toContain('type="radio"');
        expect(html).toContain('no question here');
    });

    it('composes the pairs at 1:1, leaving a missing before empty', () => {
        const sheet = composeSheet([{ before: image(4, 2, 200), after: image(6, 3, 100) }, { after: image(6, 2, 50) }]);
        expect(sheet.width).toBe(24 * 3 + 6 + 6);
        expect(sheet.height).toBe(24 + 3 + 24 + 2 + 24);
        const at = (x: number, y: number) => sheet.data[(y * sheet.width + x) * 4];
        expect(at(24, 24)).toBe(200);
        expect(at(24 * 2 + 6, 24)).toBe(100);
        expect(at(24, 24 + 3 + 24)).toBe(0x80);
        expect(at(24 * 2 + 6, 24 + 3 + 24)).toBe(50);
    });
});

// UX-P7.fix-10: since UX-P7.16a the aggregate `UI` uploads the shard logs `ui-output.A.txt`, `.B.txt` and `.C.txt` in place of
// `ui-output.txt`; the script reads either form, and a folder with neither fails instead of writing empty summaries.
describe('contact-sheet run logs (UX-P7.fix-10)', () => {
    const dirs: string[] = [];
    const folder = (files: Record<string, string>) => {
        const dir = mkdtempSync(path.join(tmpdir(), 'contact-sheet-'));
        dirs.push(dir);
        for (const [name, text] of Object.entries(files)) {
            writeFileSync(path.join(dir, name), text);
        }
        return dir;
    };
    afterEach(() => {
        dirs.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true }));
    });
    const line = (rule: string, state: string) => `[measure] ${rule}@${state}: 1 (hard)`;

    it('unsharded: reads ui-output.txt and the classic log, and ignores shard logs beside it', () => {
        const dir = folder({
            'ui-output.txt': line('DS-A', 's'),
            'ui-output.A.txt': line('DS-B', 's'),
            'ui-classic-output.txt': line('DS-C', 's'),
        });
        const { files, text } = readRunLogs(dir);
        expect(files).toEqual(['ui-output.txt', 'ui-classic-output.txt']);
        expect(measurementSummary('s', text)).toBe('Measurements: 2 hard; 0 pending');
        expect(readRunLogs(folder({ 'ui-output.txt': line('DS-A', 's') })).files).toEqual(['ui-output.txt']);
    });

    it('shard logs: reads A, B and C with the classic log, and refuses an incomplete set by name', () => {
        const { files, text } = readRunLogs(folder({
            'ui-output.A.txt': line('DS-A', 's'),
            'ui-output.B.txt': `${line('DS-B', 's')}\r\n${line('DS-B', 't')}`,
            'ui-output.C.txt': 'v2 suites',
            'ui-classic-output.txt': line('DS-C', 's'),
        }));
        expect(files).toEqual(['ui-output.A.txt', 'ui-output.B.txt', 'ui-output.C.txt', 'ui-classic-output.txt']);
        expect(measurementSummary('s', text)).toBe('Measurements: 3 hard; 0 pending');
        expect(measurementSummary('t', text)).toBe('Measurements: 1 hard; 0 pending');
        expect(readRunLogs(folder({ 'ui-output.A.txt': '', 'ui-output.B.txt': '', 'ui-output.C.txt': '' })).files)
            .toEqual(['ui-output.A.txt', 'ui-output.B.txt', 'ui-output.C.txt']);
        expect(() => readRunLogs(folder({ 'ui-output.A.txt': '', 'ui-output.B.txt': '' }))).toThrow(/missing ui-output\.C\.txt$/);
    });

    it('none: a folder with no capture log throws naming the files it looked for', () => {
        expect(() => readRunLogs(folder({ 'ui-classic-output.txt': line('DS-C', 's'), 'ui-diff.txt': '' })))
            .toThrow('no capture log; looked for ui-output.txt, ui-output.A.txt, ui-output.B.txt, ui-output.C.txt');
    });
});
