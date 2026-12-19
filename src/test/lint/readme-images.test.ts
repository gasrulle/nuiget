import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adopt, BUDGET, readmeImageProblems, setAwaiting } from '../../../scripts/check-readme-images.mjs';
import { HERO_BUDGET } from '../../../scripts/render-hero.mjs';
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
 * A GIF built by hand (gifenc has no types for a type-checked test): a two-colour global table, the NETSCAPE loop block and one 1 x 1 image
 * per delay, each behind its graphic control block; the logical screen says `width` x `height`.
 */
const gif = (delaysCs: number[], width = 1280, height = 800): Buffer => {
    const screen = Buffer.alloc(13);
    screen.write('GIF89a', 0, 'ascii');
    screen.writeUInt16LE(width, 6);
    screen.writeUInt16LE(height, 8);
    screen[10] = 0x80;
    const loop = Buffer.from([0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0', 'ascii'), 0x03, 0x01, 0x00, 0x00, 0x00]);
    const frames = delaysCs.map(delay => Buffer.from([
        0x21, 0xf9, 0x04, 0x00, delay & 0xff, delay >> 8, 0x00, 0x00,
        0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
        0x02, 0x02, 0x44, 0x01, 0x00,
    ]));
    return Buffer.concat([screen, Buffer.from([0, 0, 0, 255, 255, 255]), loop, ...frames, Buffer.from([0x3b])]);
};

/**
 * The `Hero` job's artifact as `--adopt` reads it (UX-P7.14c): `hero.gif` and its `hero.json` of run 123 at abc1234, the run of both
 * surfaces' crops, written into `folder` (by default the marketing folder); `delaysCs` sets each frame's delay.
 */
const writeHero = (root: string, overrides: Record<string, unknown> = {}, delaysCs = [1000, 1000], folder = 'captures/marketing'): Buffer => {
    const bytes = gif(delaysCs);
    write(root, `${folder}/hero.gif`, bytes);
    write(root, `${folder}/hero.json`, JSON.stringify({
        run: '123', commit: 'abc1234', dpr: 1, theme: 'dark-modern', width: 1280, height: 800, segments: [{ name: 'look-1', kind: 'hold' }], shots: delaysCs.length,
        framesSha256: 'f'.repeat(64), storyboardSha256: 'e'.repeat(64), palettePins: ['#181818', '#1f1f1f'], frames: delaysCs.length,
        durationMs: delaysCs.reduce((sum, delay) => sum + delay * 10, 0), bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), ...overrides,
    }));
    return bytes;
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
        write(root, 'captures/marketing/sidebar-marketing-sections.dark-modern.300.json', JSON.stringify(sidecar({ state: 'sidebar-marketing-sections', from: 'sidebar-sections', surface: 'sidebar', width: 300, height: 799 })));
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
            'screen sidebar: src/webview/shared/tokens.css changed after abc1234; stale: sidebar-marketing-sections.dark-modern.png, hero.gif',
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
        expect(readmeImageProblems(root)).toEqual(['screen sidebar: awaiting UX-P6.9, but no screen file changed since abc1234']);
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

    it('adopts the hero GIF unchanged from its own folder with the crops of its run and refuses one without its manifest, of a local run, of another run than either surface, not 1280 x 800 or outside its budget (UX-P7.14c)', () => {
        const manifest = adopt(root, from, clean) as any;
        const heroJson = JSON.parse(readFileSync(path.join(root, 'captures/marketing/hero.json'), 'utf8'));
        expect(manifest.hero).toEqual({
            file: 'hero.gif', screens: ['main', 'sidebar'], run: '123', commit: 'abc1234', theme: 'dark-modern', budget: HERO_BUDGET, width: 1280, height: 800,
            segments: heroJson.segments, shots: 2, framesSha256: heroJson.framesSha256, frames: 2, durationMs: 20000, bytes: heroJson.bytes, sha256: heroJson.sha256,
        });
        expect(readFileSync(path.join(root, 'resources/readme/hero.gif'))).toEqual(readFileSync(path.join(root, 'captures/marketing/hero.gif')));
        expect(readmeImageProblems(root)).toEqual([]);
        // `--hero <folder>`: the hero comes from the Hero job's own artifact, not from the marketing folder.
        rmSync(path.join(root, 'captures/marketing/hero.gif'));
        rmSync(path.join(root, 'captures/marketing/hero.json'));
        expect(() => adopt(root, from, clean)).toThrow(/marketing: no hero\.gif with its hero\.json/);
        const own = writeHero(root, {}, [900, 900, 300], 'captures/hero');
        expect((adopt(root, from, clean, path.join(root, 'captures/hero')) as any).hero).toMatchObject({ frames: 3, durationMs: 21000, bytes: own.length });
        expect(readFileSync(path.join(root, 'resources/readme/hero.gif'))).toEqual(own);
        const edit = (change: Record<string, unknown>) => writeHero(root, change);
        edit({ run: 'local' });
        expect(() => adopt(root, from, clean)).toThrow(/hero\.gif: a local run/);
        edit({ dpr: 2 });
        expect(() => adopt(root, from, clean)).toThrow(/hero\.gif: DPR 2/);
        edit({ run: '999' });
        expect(() => adopt(root, from, clean)).toThrow(/hero\.gif: run 999 at abc1234, the main crops are of run 123 at abc1234/);
        // Both surfaces are in the hero: a sidebar of another run refuses it although the main crops match.
        writeHero(root);
        write(root, 'captures/marketing/sidebar-marketing-sections.dark-modern.300.json', JSON.stringify(sidecar({ state: 'sidebar-marketing-sections', from: 'sidebar-sections', surface: 'sidebar', width: 300, height: 799, run: '124', commit: 'def5678' })));
        expect(() => adopt(root, from, clean)).toThrow(/hero\.gif: run 123 at abc1234, the sidebar crops are of run 124 at def5678/);
        write(root, 'captures/marketing/sidebar-marketing-sections.dark-modern.300.json', JSON.stringify(sidecar({ state: 'sidebar-marketing-sections', from: 'sidebar-sections', surface: 'sidebar', width: 300, height: 799 })));
        edit({ frames: 4 });
        expect(() => adopt(root, from, clean)).toThrow(/hero\.json says 1280x800, 4 frames/);
        const narrow = gif([1000, 1000], 842, 803);
        write(root, 'captures/marketing/hero.gif', narrow);
        write(root, 'captures/marketing/hero.json', JSON.stringify({ ...heroJson, width: 842, height: 803, bytes: narrow.length, sha256: createHash('sha256').update(narrow).digest('hex') }));
        expect(() => adopt(root, from, clean)).toThrow('hero.gif: 842x803, 20000 ms, ' + narrow.length + ' bytes, outside the budget (1280x800, 16000 to 23000 ms, at most 5000000 bytes)');
        writeHero(root, {}, [750, 750]);
        expect(() => adopt(root, from, clean)).toThrow(/hero\.gif: 1280x800, 15000 ms, \d+ bytes, outside the budget/);
        writeHero(root, {}, [1200, 1110]);
        expect(() => adopt(root, from, clean)).toThrow(/hero\.gif: 1280x800, 23100 ms, \d+ bytes, outside the budget/);
    });

    it('fails a changed, missing, unlisted or out-of-budget hero GIF and one of another run than the main or the sidebar images (UX-P7.14c)', () => {
        adopt(root, from, clean);
        expect(readmeImageProblems(root)).toEqual([]);
        const file = path.join(root, 'resources/readme/hero.gif');
        const original = readFileSync(file);
        const tampered = Buffer.from(original);
        // A colour of the global table: the structure stays readable, the bytes differ.
        tampered[14] ^= 0xff;
        writeFileSync(file, tampered);
        expect(readmeImageProblems(root)).toEqual(['resources/readme/hero.gif: sha256 differs from the manifest']);
        writeFileSync(file, original);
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
        expect(rewrite(manifest => { manifest.hero.durationMs = 21000; })).toEqual([`resources/readme/hero.gif: 1280x800, 2 frames, 20000 ms, ${original.length} bytes, the manifest says 1280x800, 2 frames, 21000 ms, ${original.length} bytes`]);
        expect(rewrite(manifest => { manifest.hero.budget = { ...HERO_BUDGET, maxBytes: 1 }; })).toEqual(['resources/readme/hero.gif: the manifest\'s budget differs from render-hero.mjs\'s']);
        expect(rewrite(manifest => { manifest.hero.screens = ['main']; })).toEqual(['resources/readme/hero.gif: screens ["main"], the hero shows main and sidebar']);
        expect(rewrite(manifest => { manifest.hero.run = '999'; })).toEqual([
            'resources/readme/hero.gif: run 999 at abc1234, the main images are of run 123 at abc1234',
            'resources/readme/hero.gif: run 999 at abc1234, the sidebar images are of run 123 at abc1234',
        ]);
        expect(rewrite(manifest => { manifest.screens.sidebar.run = '124'; })).toEqual(['resources/readme/hero.gif: run 123 at abc1234, the sidebar images are of run 124 at abc1234']);
        expect(rewrite(manifest => { delete manifest.hero; })).toEqual(['resources/readme/manifest.json: no hero entry', 'resources/readme/hero.gif: not in the manifest']);
        adopt(root, from, clean);
        rmSync(file);
        expect(readmeImageProblems(root)).toEqual(['resources/readme/hero.gif: missing']);
        // A GIF outside the budget, read back from the committed file: two 7.5 s frames, with a manifest that describes them exactly.
        adopt(root, from, clean);
        const short = gif([750, 750]);
        writeFileSync(file, short);
        const manifest = manifestOf();
        Object.assign(manifest.hero, { durationMs: 15000, bytes: short.length, sha256: createHash('sha256').update(short).digest('hex') });
        writeFileSync(path.join(root, 'resources/readme/manifest.json'), JSON.stringify(manifest));
        expect(readmeImageProblems(root)).toEqual([`resources/readme/hero.gif: 1280x800, 15000 ms, ${short.length} bytes, outside the budget (1280x800, 16000 to 23000 ms, at most 5000000 bytes)`]);
    });

    it('holds the committed manifest to the marketing pool and reads the repository clean', () => {
        const repo = path.resolve(__dirname, '../../..');
        const manifest = JSON.parse(readFileSync(path.join(repo, 'resources/readme/manifest.json'), 'utf8'));
        const expected = MARKETING_STATES.flatMap(state => state.themes.map(theme => marketingFile(state.name, theme))).sort();
        expect(Object.keys(manifest.images).sort()).toEqual(expected);
        // The committed hero: the Hero job's recording of the storyboard's segments, of the run of both surfaces' images (UX-P7.14c).
        const storyboard = JSON.parse(readFileSync(path.join(repo, 'src/test/ui/v2/hero/storyboard.json'), 'utf8'));
        expect(manifest.hero.segments.map((segment: { name: string }) => segment.name)).toEqual(storyboard.segments.map((segment: { name: string }) => segment.name));
        expect(manifest.hero).toMatchObject({ screens: ['main', 'sidebar'], run: manifest.screens.main.run, commit: manifest.screens.main.commit, budget: HERO_BUDGET });
        expect(manifest.screens.sidebar).toMatchObject({ run: manifest.hero.run, commit: manifest.hero.commit });
        expect(readmeImageProblems(repo)).toEqual([]);
    });
});
