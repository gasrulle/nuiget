import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { encodePng } from '../../../scripts/crop-png.mjs';
import { FRAME_DELAY, gifInfo, HERO_BUDGET, renderHero } from '../../../scripts/render-hero.mjs';

/** A frame of two panes (a list pane on the left third, a details pane on the rest, one colour when `flat`) with a band whose shade `shade` sets. */
const framePixels = (width: number, height: number, shade: number, flat = false): Buffer => {
    const data = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            const list = !flat && x < width / 3;
            const band = y < height / 4;
            const value = band ? shade : list ? 0x18 : 0x1f;
            data[i] = value;
            data[i + 1] = value;
            data[i + 2] = list ? 0x18 : 0x24;
            data[i + 3] = 255;
        }
    }
    return data;
};

const sidecar = (overrides: Record<string, unknown> = {}) => ({ state: 'hero-01-installed', theme: 'dark-modern', run: '123', commit: 'abc1234', dpr: 1, width: 120, height: 60, delayMs: 2500, ...overrides });

describe('the hero GIF (UX-P6.3)', () => {
    let root: string;

    /** Writes frame `n` with its sidecar and returns its path. */
    const frame = (n: number, shade: number, overrides: Record<string, unknown> = {}, size: [number, number] = [120, 60], flat = false): string => {
        const file = path.join(root, `hero-0${n}-frame.dark-modern.842.png`);
        encodePng(file, size[0], size[1], framePixels(size[0], size[1], shade, flat));
        writeFileSync(file.replace(/\.png$/, '.json'), JSON.stringify(sidecar({ state: `hero-0${n}-frame`, ...overrides })));
        return file;
    };

    beforeEach(() => {
        root = mkdtempSync(path.join(tmpdir(), 'nuiget-hero-'));
    });

    afterEach(() => {
        rmSync(root, { recursive: true, force: true });
    });

    it('reads its own size, frame count, duration and loop back from the written GIF, and writes hero.json beside it', () => {
        const frames = [frame(1, 0x40), frame(2, 0x80, { delayMs: 2000 }), frame(3, 0xc0, { delayMs: 1500 })];
        const out = path.join(root, 'out', 'hero.gif');
        const { lines, inside, info, manifest } = renderHero(frames, out);
        const read = gifInfo(readFileSync(out));
        expect(read).toEqual({ width: 120, height: 60, frames: 3, durationMs: 6000, loop: 0, bytes: readFileSync(out).length });
        expect(info).toEqual(read);
        expect(inside).toBe(true);
        expect(lines.filter(line => /^\[hero\] frame 0\d hero-0\d-frame: \d+ B, delay \d+, max channel error \d+, pixels over 16: \d+ of 7200 \(as encoded\)$/.test(line))).toHaveLength(3);
        expect(lines.at(-1)).toMatch(/^\[hero\] 120x60, 3 frames, 6000 ms, \d+ B, palette \d+, list bg and details bg distinct: yes, inside the budget$/);
        const written = JSON.parse(readFileSync(path.join(root, 'out', 'hero.json'), 'utf8'));
        expect(written).toEqual(manifest);
        expect(written).toMatchObject({ run: '123', commit: 'abc1234', dpr: 1, theme: 'dark-modern', width: 120, height: 60, frames: 3, durationMs: 6000 });
        expect(written.sequence).toEqual(['hero-01-frame', 'hero-02-frame', 'hero-03-frame']);
        expect(written.sources.map((source: { delayMs: number }) => source.delayMs)).toEqual([2500, 2000, 1500]);
        expect(written.sha256).toMatch(/^[0-9a-f]{64}$/);
    });

    it('writes the same bytes on a second render of the same frames', () => {
        const frames = [frame(1, 0x40), frame(2, 0x80), frame(3, 0xc0)];
        renderHero(frames, path.join(root, 'a.gif'));
        renderHero(frames, path.join(root, 'b.gif'));
        expect(readFileSync(path.join(root, 'a.gif')).equals(readFileSync(path.join(root, 'b.gif')))).toBe(true);
    });

    it('merges a frame equal to the previous one into its delay and prints it', () => {
        const frames = [frame(1, 0x40), frame(2, 0x40, { delayMs: 2000 }), frame(3, 0xc0)];
        const { lines, info, manifest } = renderHero(frames, path.join(root, 'hero.gif'));
        expect(lines).toContain('[hero] merged hero-02-frame into the previous frame (4500 ms)');
        expect(info.frames).toBe(2);
        expect(info.durationMs).toBe(7000);
        expect(manifest.sequence).toHaveLength(3);
        expect(manifest.frames).toBe(2);
    });

    it('says when a GIF is outside the budget and when the panes\' backgrounds are equal', () => {
        const { lines, inside } = renderHero([frame(1, 0x40, { delayMs: 1500 }), frame(2, 0x80, { delayMs: 1500 })], path.join(root, 'hero.gif'));
        expect(inside).toBe(false);
        expect(lines.at(-1)).toContain(`3000 ms`);
        expect(lines.at(-1)).toContain(`OUTSIDE the budget (${HERO_BUDGET.minMs} to ${HERO_BUDGET.maxMs} ms, at most ${HERO_BUDGET.maxBytes} B)`);
        const flat = renderHero([frame(1, 0x40, {}, [120, 60], true), frame(2, 0x80, {}, [120, 60], true), frame(3, 0xc0, {}, [120, 60], true)], path.join(root, 'flat.gif'));
        expect(flat.lines.at(-1)).toContain('list bg and details bg distinct: no (equal before encoding), inside the budget');
    });

    it('refuses a missing frame or sidecar, a delay off the step or the range, frames of two sizes or two runs', () => {
        const one = frame(1, 0x40);
        const out = path.join(root, 'hero.gif');
        expect(() => renderHero([], out)).toThrow(/no frame given/);
        expect(() => renderHero([one, path.join(root, 'missing.png')], out)).toThrow(/no such frame/);
        const bare = path.join(root, 'bare.png');
        encodePng(bare, 120, 60, framePixels(120, 60, 0x40));
        expect(() => renderHero([one, bare], out)).toThrow(/no sidecar bare\.json/);
        expect(() => renderHero([one, frame(2, 0x80, { delayMs: 2005 })], out)).toThrow(/a delay of 2005 ms/);
        expect(() => renderHero([one, frame(2, 0x80, { delayMs: FRAME_DELAY.minMs - 10 })], out)).toThrow(/a delay of 1490 ms/);
        expect(() => renderHero([one, frame(2, 0x80, { delayMs: FRAME_DELAY.maxMs + 10 })], out)).toThrow(/a delay of 3010 ms/);
        expect(() => renderHero([one, frame(2, 0x80, {}, [100, 60])], out)).toThrow(/100x60, the first frame is 120x60/);
        expect(() => renderHero([one, frame(2, 0x80, { run: '999' })], out)).toThrow(/run 999/);
        expect(() => renderHero([one, frame(2, 0x80, { commit: 'def' })], out)).toThrow(/commit def/);
        expect(() => renderHero([one, frame(2, 0x80, { dpr: 2 })], out)).toThrow(/DPR 2/);
    });

    it('refuses a local run, a DPR 2 frame and a frame wider than the README body, unless rendered as local, which is never judged', () => {
        const out = path.join(root, 'hero.gif');
        expect(() => renderHero([frame(1, 0x40, { run: 'local' })], out)).toThrow(/a local run/);
        expect(() => renderHero([frame(1, 0x40, { dpr: 2 })], out)).toThrow(/DPR 2 \(a CI frame is DPR 1\)/);
        expect(() => renderHero([frame(1, 0x40, {}, [900, 4])], out)).toThrow(/900 px wide, above 882/);
        const { lines, inside } = renderHero([frame(1, 0x40, { run: 'local', dpr: 2 }), frame(2, 0x80, { run: 'local', dpr: 2 })], out, { local: true });
        expect(inside).toBe(true);
        expect(lines.at(-1)).toMatch(/, local, not judged$/);
    });

    it('refuses a file that is not a GIF, and a GIF cut short or with an unknown block', () => {
        expect(() => gifInfo(Buffer.from('PNG not a gif'))).toThrow(/not a GIF/);
        const out = path.join(root, 'hero.gif');
        renderHero([frame(1, 0x40), frame(2, 0x80), frame(3, 0xc0)], out);
        const gif = readFileSync(out);
        expect(() => gifInfo(gif.subarray(0, gif.length - 1))).toThrow(/no trailer/);
        const odd = Buffer.from(gif);
        odd[gif.length - 1] = 0x99;
        expect(() => gifInfo(odd)).toThrow(/unexpected block 0x99/);
    });
});
