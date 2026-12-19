import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adopt, BUDGET, readmeImageProblems, setAwaiting } from '../../../scripts/check-readme-images.mjs';
import { encodePng } from '../../../scripts/crop-png.mjs';
import { HERO_BUDGET, renderHero } from '../../../scripts/render-hero.mjs';
import { MARKETING_STATES, marketingFile } from '../ui/v2/states';

/** A PNG header the script reads (the signature and IHDR's width and height), padded to `bytes`. */
const png = (width: number, height: number, fill = 0, bytes = 64): Buffer => {
    const buffer = Buffer.alloc(bytes, fill);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer, 0);
    buffer.writeUInt32BE(13, 8);
    buffer.write('IHDR', 12, 'ascii');
    buffer.writeUInt32BE(width, 16);
    buffer.writeUInt32BE(height, 20);
    return buffer;
};

const write = (root: string, file: string, content: string | Buffer): void => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
};

/**
 * A small real hero GIF in `captures/marketing` (UX-P6.3), rendered by render-hero.mjs from three flat frames of run 123 at abc1234, the main
 * crops' run; `delayMs` sets each frame's delay.
 */
const writeHero = (root: string, overrides: Record<string, unknown> = {}, delayMs = 2000): void => {
    const frames = [0x30, 0x60, 0x90].map((shade, index) => {
        const file = path.join(root, 'captures', 'hero', `hero-0${index + 1}-frame.dark-modern.842.png`);
        encodePng(file, 40, 20, Buffer.alloc(40 * 20 * 4, shade));
        writeFileSync(file.replace(/\.png$/, '.json'), JSON.stringify({ state: `hero-0${index + 1}-frame`, theme: 'dark-modern', run: '123', commit: 'abc1234', dpr: 1, delayMs, ...overrides }));
        return file;
    });
    renderHero(frames, path.join(root, 'captures', 'marketing', 'hero.gif'));
};

const sidecar = (overrides: Record<string, unknown> = {}) => ({ state: 'main-marketing-browse', from: 'main-browse-details', theme: 'dark-modern', surface: 'main', run: '123', commit: 'abc1234', dpr: 1, width: 842, height: 803, defaultIcons: 0, rows: 10, namesCut: 2, headerRows: 2, ...overrides });

describe('the README image pool (UX-P6.2)', () => {
    let root: string;
    let from: string;
    const clean = (): any => Buffer.alloc(0);

    beforeEach(() => {
        root = mkdtempSync(path.join(tmpdir(), 'nuiget-readme-'));
        from = path.join(root, 'captures', 'marketing');
        write(root, 'src/webview/main/App.tsx', 'export const app = 1;\r\n');
        write(root, 'src/webview/main/App.test.tsx', 'test\n');
        write(root, 'src/webview/shared/tokens.css', ':root {}\n');
        write(root, 'src/webview/sidebar/View.tsx', 'export const view = 1;\n');
        write(root, '.vscodeignore', 'out/**\r\nresources/readme/**\r\n');
        write(root, 'docs/plans/STATUS-ux.md', '| P6.9 | P6 | open item | open |  |  |  |\n| P6.8 | P6 | done item | done |  |  |  |\n');
        write(root, 'captures/marketing/main-marketing-browse.dark-modern.842.png', png(842, 803));
        write(root, 'captures/marketing/main-marketing-browse.dark-modern.842.json', JSON.stringify(sidecar()));
        write(root, 'captures/marketing/sidebar-marketing-sections.dark-modern.300.png', png(300, 799, 1));
        write(root, 'captures/marketing/sidebar-marketing-sections.dark-modern.300.json', JSON.stringify(sidecar({ state: 'sidebar-marketing-sections', from: 'sidebar-sections', surface: 'sidebar', width: 300, height: 799, run: '124', commit: 'def5678' })));
        writeHero(root);
    });

    afterEach(() => {
        rmSync(root, { recursive: true, force: true });
    });

    const manifestOf = () => JSON.parse(readFileSync(path.join(root, 'resources/readme/manifest.json'), 'utf8'));

    it('adopts a run\'s crops unchanged with a manifest the check reads clean', () => {
        const manifest = adopt(root, from, clean) as any;
        expect(Object.keys(manifest.images).sort()).toEqual(['main-marketing-browse.dark-modern.png', 'sidebar-marketing-sections.dark-modern.png']);
        expect(manifest.budget).toEqual(BUDGET);
        expect(manifest.images['main-marketing-browse.dark-modern.png']).toMatchObject({ screen: 'main', width: 842, height: 803, bytes: 64, namesCut: 2, headerRows: 2, defaultIcons: 0 });
        expect(manifest.screens.main).toMatchObject({ run: '123', commit: 'abc1234' });
        // Tests are not screen files; the shared code is in both groups.
        expect(Object.keys(manifest.screens.main.files)).toEqual(['src/webview/main/App.tsx', 'src/webview/shared/tokens.css']);
        expect(Object.keys(manifest.screens.sidebar.files)).toEqual(['src/webview/shared/tokens.css', 'src/webview/sidebar/View.tsx']);
        expect(readFileSync(path.join(root, 'resources/readme/main-marketing-browse.dark-modern.png'))).toEqual(png(842, 803));
        expect(readmeImageProblems(root)).toEqual([]);
    });

    it('refuses a crop without its sidecar, a local run, a DPR other than 1, a width off its sidecar or the budget, two runs in a surface and a changed tree', () => {
        const refuse = (prepare: () => void, message: RegExp, git: () => any = clean) => {
            prepare();
            expect(() => adopt(root, from, git)).toThrow(message);
        };
        const browse = 'captures/marketing/main-marketing-browse.dark-modern.842';
        refuse(() => write(root, `${browse}.json`, JSON.stringify(sidecar({ run: 'local' }))), /a local run/);
        refuse(() => write(root, `${browse}.json`, JSON.stringify(sidecar({ dpr: 2 }))), /DPR 2/);
        refuse(() => write(root, `${browse}.json`, JSON.stringify(sidecar({ width: 840 }))), /its sidecar says 840/);
        refuse(() => {
            write(root, `${browse}.png`, png(900, 803));
            write(root, `${browse}.json`, JSON.stringify(sidecar({ width: 900 })));
        }, /above the budget of 882/);
        refuse(() => {
            write(root, `${browse}.png`, png(842, 803));
            write(root, `${browse}.json`, JSON.stringify(sidecar()));
            write(root, 'captures/marketing/main-marketing-updates.dark-modern.842.png', png(842, 803));
            write(root, 'captures/marketing/main-marketing-updates.dark-modern.842.json', JSON.stringify(sidecar({ state: 'main-marketing-updates', run: '999' })));
        }, /the other main crops are of run 123/);
        rmSync(path.join(root, 'captures/marketing/main-marketing-updates.dark-modern.842.json'));
        refuse(() => undefined, /no sidecar/);
        rmSync(path.join(root, 'captures/marketing/main-marketing-updates.dark-modern.842.png'));
        refuse(() => undefined, /differ from abc1234/, () => {
            throw new Error('diff');
        });
    });

    it('refuses a marketing crop reached after a recovery from a lost answer, and writes nothing (UX-P7.13c R3)', () => {
        const browse = 'captures/marketing/main-marketing-browse.dark-modern.842';
        write(root, `${browse}.json`, JSON.stringify(sidecar({ retry: { sentence: 'Some package sources could not be searched.', wait: 'the Newtonsoft.Json Browse row, answered', attempt1Ms: 120_456 } })));
        expect(() => adopt(root, from, clean)).toThrow('main-marketing-browse.dark-modern.842.png: reached after a recovery from a lost answer ("Some package sources could not be searched."), never adopted');
        expect(() => readFileSync(path.join(root, 'resources/readme/manifest.json'))).toThrow();
    });

    it('fails a changed, oversized, missing or unlisted image and a .vscodeignore without the line', () => {
        adopt(root, from, clean);
        write(root, 'resources/readme/main-marketing-browse.dark-modern.png', png(842, 803, 9));
        expect(readmeImageProblems(root)).toEqual(['resources/readme/main-marketing-browse.dark-modern.png: sha256 differs from the manifest']);
        adopt(root, from, clean);
        write(root, 'resources/readme/extra.png', png(10, 10));
        expect(readmeImageProblems(root)).toEqual(['resources/readme/extra.png: not in the manifest']);
        rmSync(path.join(root, 'resources/readme/extra.png'));
        rmSync(path.join(root, 'resources/readme/sidebar-marketing-sections.dark-modern.png'));
        expect(readmeImageProblems(root)).toEqual(['resources/readme/sidebar-marketing-sections.dark-modern.png: missing']);
        adopt(root, from, clean);
        const manifest = manifestOf();
        manifest.budget = { maxWidth: 800, maxBytes: 32 };
        writeFileSync(path.join(root, 'resources/readme/manifest.json'), JSON.stringify(manifest));
        expect(readmeImageProblems(root)).toEqual([
            'resources/readme/main-marketing-browse.dark-modern.png: 842 px wide, above the budget of 800',
            'resources/readme/main-marketing-browse.dark-modern.png: 64 bytes, above the budget of 32',
            'resources/readme/sidebar-marketing-sections.dark-modern.png: 64 bytes, above the budget of 32',
        ]);
        adopt(root, from, clean);
        write(root, '.vscodeignore', 'out/**\n');
        expect(readmeImageProblems(root)).toEqual(['.vscodeignore: no line resources/readme/**']);
    });

    it('fails a stale screen group by path and image unless an open row awaits it; an awaiting mark must be live', () => {
        adopt(root, from, clean);
        // A CRLF checkout of the same content is not a change.
        write(root, 'src/webview/main/App.tsx', 'export const app = 1;\n');
        expect(readmeImageProblems(root)).toEqual([]);
        write(root, 'src/webview/shared/tokens.css', ':root { --x: 1px; }\n');
        write(root, 'src/webview/main/New.tsx', 'export {};\n');
        expect(readmeImageProblems(root)).toEqual([
            'screen main: src/webview/main/New.tsx (added) changed after abc1234; stale: main-marketing-browse.dark-modern.png, hero.gif',
            'screen main: src/webview/shared/tokens.css changed after abc1234; stale: main-marketing-browse.dark-modern.png, hero.gif',
            'screen sidebar: src/webview/shared/tokens.css changed after def5678; stale: sidebar-marketing-sections.dark-modern.png',
        ]);
        // A test file is no screen file.
        write(root, 'src/webview/main/App.test.tsx', 'changed\n');
        const mark = (screen: 'main' | 'sidebar', item: string) => {
            const manifest = manifestOf();
            manifest.screens[screen].awaiting = item;
            writeFileSync(path.join(root, 'resources/readme/manifest.json'), JSON.stringify(manifest));
        };
        mark('main', 'UX-P6.9');
        mark('sidebar', 'P6.9');
        expect(readmeImageProblems(root)).toEqual([]);
        mark('main', 'UX-P6.8');
        expect(readmeImageProblems(root)).toEqual(['screen main: awaiting UX-P6.8, which is done: re-adopt its images']);
        mark('main', 'UX-P9.9');
        expect(readmeImageProblems(root)).toEqual(['screen main: awaiting UX-P9.9, which is no row of docs/plans/STATUS-ux.md']);
        adopt(root, from, clean);
        mark('sidebar', 'UX-P6.9');
        expect(readmeImageProblems(root)).toEqual(['screen sidebar: awaiting UX-P6.9, but no screen file changed since def5678']);
    });

    it('reads a Markdown note as no screen file and sets the awaiting mark through --await only (design-advisor follow-up 2)', () => {
        write(root, 'src/webview/main/STATUS.md', '# a note\n');
        adopt(root, from, clean);
        expect(Object.keys(manifestOf().screens.main.files)).not.toContain('src/webview/main/STATUS.md');
        write(root, 'src/webview/main/STATUS.md', '# the note rewritten\n');
        expect(readmeImageProblems(root)).toEqual([]);
        // A fresh screen, an unknown screen, a missing or done item: refused.
        expect(() => setAwaiting(root, 'main', 'UX-P6.9')).toThrow(/no screen file changed since abc1234/);
        write(root, 'src/webview/main/App.tsx', 'export const app = 2;\n');
        expect(() => setAwaiting(root, 'panel', 'UX-P6.9')).toThrow(/no screen group panel/);
        expect(() => setAwaiting(root, 'main', 'UX-P9.9')).toThrow(/no row/);
        expect(() => setAwaiting(root, 'main', 'UX-P6.8')).toThrow(/is done/);
        expect(readmeImageProblems(root)).toHaveLength(1);
        // A stale screen with an open item: the check passes; the mark is the one field written.
        const before = manifestOf();
        setAwaiting(root, 'main', 'UX-P6.9');
        expect(manifestOf()).toEqual({ ...before, screens: { ...before.screens, main: { ...before.screens.main, awaiting: 'UX-P6.9' } } });
        expect(readmeImageProblems(root)).toEqual([]);
        // The item done: the check fails until a re-adoption, which clears the mark.
        write(root, 'docs/plans/STATUS-ux.md', '| P6.9 | P6 | open item | done |  |  |  |\n');
        expect(readmeImageProblems(root)).toEqual(['screen main: awaiting UX-P6.9, which is done: re-adopt its images']);
        adopt(root, from, clean);
        expect(manifestOf().screens.main.awaiting).toBeUndefined();
        expect(readmeImageProblems(root)).toEqual([]);
    });

    it('adopts the hero GIF unchanged with the main crops and refuses one without its manifest, of a local run, of another run or outside its budget (UX-P6.3)', () => {
        const manifest = adopt(root, from, clean) as any;
        expect(manifest.hero).toMatchObject({ file: 'hero.gif', screen: 'main', run: '123', commit: 'abc1234', theme: 'dark-modern', budget: HERO_BUDGET, width: 40, height: 20, frames: 3, durationMs: 6000 });
        expect(manifest.hero.sequence).toEqual(['hero-01-frame', 'hero-02-frame', 'hero-03-frame']);
        // Design-advisor follow-up 1 DO 2: each source frame's name, delay and sha256, as render-hero.mjs wrote them.
        expect(manifest.hero.sources).toEqual(JSON.parse(readFileSync(path.join(root, 'captures/marketing/hero.json'), 'utf8')).sources);
        expect(manifest.hero.sources.map((source: { delayMs: number }) => source.delayMs)).toEqual([2000, 2000, 2000]);
        expect(readFileSync(path.join(root, 'resources/readme/hero.gif'))).toEqual(readFileSync(path.join(root, 'captures/marketing/hero.gif')));
        expect(manifest.hero.bytes).toBe(readFileSync(path.join(root, 'resources/readme/hero.gif')).length);
        const heroJson = path.join(root, 'captures/marketing/hero.json');
        const edit = (change: Record<string, unknown>) => writeFileSync(heroJson, JSON.stringify({ ...JSON.parse(readFileSync(heroJson, 'utf8')), ...change }));
        rmSync(heroJson);
        expect(() => adopt(root, from, clean)).toThrow(/no hero\.gif with its hero\.json/);
        writeHero(root);
        edit({ run: 'local' });
        expect(() => adopt(root, from, clean)).toThrow(/hero\.gif: a local run/);
        writeHero(root);
        edit({ dpr: 2 });
        expect(() => adopt(root, from, clean)).toThrow(/hero\.gif: DPR 2/);
        writeHero(root, { run: '999' });
        expect(() => adopt(root, from, clean)).toThrow(/hero\.gif: run 999 at abc1234, the main crops are of run 123 at abc1234/);
        writeHero(root);
        edit({ frames: 4 });
        expect(() => adopt(root, from, clean)).toThrow(/hero\.json says 40x20, 4 frames/);
        writeHero(root, {}, 1500);
        expect(() => adopt(root, from, clean)).toThrow(/hero\.gif: 40 px, 4500 ms, \d+ bytes, outside the budget/);
    });

    it('fails a changed, missing, unlisted or out-of-budget hero GIF and one of another run than the main images (UX-P6.3)', () => {
        adopt(root, from, clean);
        expect(readmeImageProblems(root)).toEqual([]);
        const gif = path.join(root, 'resources/readme/hero.gif');
        const original = readFileSync(gif);
        const tampered = Buffer.from(original);
        // A colour of the global table: the structure stays readable, the bytes differ.
        tampered[14] ^= 0xff;
        writeFileSync(gif, tampered);
        expect(readmeImageProblems(root)).toEqual(['resources/readme/hero.gif: sha256 differs from the manifest']);
        writeFileSync(gif, original);
        write(root, 'resources/readme/other.gif', original);
        expect(readmeImageProblems(root)).toEqual(['resources/readme/other.gif: not in the manifest']);
        rmSync(path.join(root, 'resources/readme/other.gif'));
        const rewrite = (change: (manifest: any) => void) => {
            adopt(root, from, clean);
            const manifest = manifestOf();
            change(manifest);
            writeFileSync(path.join(root, 'resources/readme/manifest.json'), JSON.stringify(manifest));
            return readmeImageProblems(root);
        };
        expect(rewrite(manifest => { manifest.hero.durationMs = 7000; })).toEqual([`resources/readme/hero.gif: 40x20, 3 frames, 6000 ms, ${original.length} bytes, the manifest says 40x20, 3 frames, 7000 ms, ${original.length} bytes`]);
        expect(rewrite(manifest => { manifest.hero.budget = { ...HERO_BUDGET, maxBytes: 1 }; })).toEqual(['resources/readme/hero.gif: the manifest\'s budget differs from render-hero.mjs\'s']);
        expect(rewrite(manifest => { manifest.hero.run = '999'; })).toEqual(['resources/readme/hero.gif: run 999 at abc1234, the main images are of run 123 at abc1234']);
        expect(rewrite(manifest => { delete manifest.hero; })).toEqual(['resources/readme/manifest.json: no hero entry', 'resources/readme/hero.gif: not in the manifest']);
        adopt(root, from, clean);
        rmSync(gif);
        expect(readmeImageProblems(root)).toEqual(['resources/readme/hero.gif: missing']);
        // A GIF outside the budget, read back from the committed file: three 1500 ms frames, with a manifest that describes them exactly.
        adopt(root, from, clean);
        writeHero(root, {}, 1500);
        const short = readFileSync(path.join(root, 'captures/marketing/hero.gif'));
        writeFileSync(gif, short);
        const manifest = manifestOf();
        Object.assign(manifest.hero, { durationMs: 4500, bytes: short.length, sha256: createHash('sha256').update(short).digest('hex') });
        writeFileSync(path.join(root, 'resources/readme/manifest.json'), JSON.stringify(manifest));
        expect(readmeImageProblems(root)).toEqual([`resources/readme/hero.gif: 40 px, 4500 ms, ${short.length} bytes, outside the budget (at most 882 px, 5000 to 24000 ms, at most 5000000 bytes)`]);
    });

    it('holds the committed manifest to the marketing pool and reads the repository clean', () => {
        const repo = path.resolve(__dirname, '../../..');
        const manifest = JSON.parse(readFileSync(path.join(repo, 'resources/readme/manifest.json'), 'utf8'));
        const expected = MARKETING_STATES.flatMap(state => state.themes.map(theme => marketingFile(state.name, theme))).sort();
        expect(Object.keys(manifest.images).sort()).toEqual(expected);
        // The committed hero's frames, as adopted (UX-P6.3); UX-P7.14c rewrites this with its adoption.
        expect(manifest.hero.sequence).toEqual(['hero-01-installed', 'hero-02-search', 'hero-03-browse', 'hero-04-installing', 'hero-05-updates', 'hero-06-update-all']);
        expect(readmeImageProblems(repo)).toEqual([]);
    });
});
