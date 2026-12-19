import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { encodePng } from '../../../scripts/crop-png.mjs';
import {
    budgetReasons, composeFrame, gifFrames, gifInfo, HERO_BUDGET, HERO_TIMING, heroLine, heroTiming, infoLine, mapExact, moveFrames, renderRecording,
    surfacesLine, TRANSPARENT_INDEX,
} from '../../../scripts/render-hero.mjs';

describe('the hero GIF (UX-P6.3)', () => {
    // Rewritten for the recording path by UX-P7.14c (architecture-advisor opening ruling DO 28, docs/plans/handoff/P7.14-rulings.md): three
    // titles rewritten in place, the other four kept with a new setup. The stills renderer they read left with its hero.
    let root: string;

    /** One render of the standard walk as a CI run renders it, read by the tests that need no render of their own. */
    let hero: { base: string; dir: string; storyboard: string; out: string; walk: Walk; result: ReturnType<typeof renderRecording> };

    beforeAll(() => {
        const base = mkdtempSync(path.join(tmpdir(), 'nuiget-hero-shared-'));
        const walk = standardWalk();
        const { dir, storyboard } = writeRecording(base, walk);
        const out = path.join(base, 'out', 'hero.gif');
        hero = { base, dir, storyboard, out, walk, result: renderRecording(dir, out, { storyboard }) };
    }, 30_000);

    afterAll(() => {
        rmSync(hero.base, { recursive: true, force: true });
    });

    beforeEach(() => {
        root = mkdtempSync(path.join(tmpdir(), 'nuiget-hero-'));
    });

    afterEach(() => {
        rmSync(root, { recursive: true, force: true });
    });

    it('reads its own size, frame count, duration and loop back from the written GIF, and writes hero.json beside it', () => {
        const { out, result: { lines, inside, info, manifest } } = hero;
        const bytes = readFileSync(out);
        const read = gifInfo(bytes);
        expect(read).toEqual({ width: 1280, height: 800, frames: info.frames, durationMs: info.durationMs, loop: 0, bytes: bytes.length });
        expect(info).toEqual(read);
        expect(inside).toBe(true);
        // `--info` reads the written file back to the render's last line (UX-P7.14c's gate on the committed hero).
        expect(infoLine(bytes)).toEqual({ line: lines.at(-1), inside: true, info: read });
        const written = JSON.parse(readFileSync(path.join(path.dirname(out), 'hero.json'), 'utf8'));
        expect(written).toEqual(manifest);
        expect(written).toMatchObject({
            run: '50500000000', commit: 'abc1234', dpr: 1, theme: 'dark-modern', width: 1280, height: 800, frames: read.frames, durationMs: read.durationMs,
            bytes: read.bytes, sha256: createHash('sha256').update(bytes).digest('hex'),
        });
    });

    it('writes the same bytes on a second render of the same frames', () => {
        const again = path.join(root, 'again.gif');
        renderRecording(hero.dir, again, { storyboard: hero.storyboard });
        expect(readFileSync(again).equals(readFileSync(hero.out))).toBe(true);
    }, 30_000);

    it('merges a frame equal to the previous one into its delay and prints it', () => {
        const { walk, out, result: { lines, info } } = hero;
        // row-details' last two shots are equal: the segment line counts four shots, the file holds them as three frames.
        expect(lines).toContainEqual(expect.stringMatching(/^\[hero\] segment 04 row-details wait: real \d+ ms, played \d+ ms, speed 1\.00, frames 4, /));
        expect(lines).toContain(`[hero] frames: 1 full, ${walk.shots.length - 2} delta (dispose 1, transparent 255)`);
        expect(info.frames).toBe(walk.shots.length - 1);
        const delays = heroTiming({ segments: walk.segments }, recordingOf(walk)).frames.filter(frame => frame.segment === 'row-details').map(frame => frame.delayMs);
        const third = walk.shots.findIndex(shot => shot.segment === 'row-details') + 2;
        const controls = gifFrames(readFileSync(out));
        expect(controls[third].delayMs).toBe(delays[2] + delays[3]);
        expect(controls.reduce((sum, control) => sum + control.delayMs, 0)).toBe(info.durationMs);
    });

    it('says when a GIF is outside the budget and when two probed colours merge', () => {
        // The budget, read from a GIF's own blocks: exactly 1280 x 800, 16,000 to 23,000 ms, at most 5,000,000 B.
        const fits = { width: 1280, height: 800, frames: 2, durationMs: 20000, loop: 0, bytes: 1000 };
        expect(HERO_BUDGET).toEqual({ width: 1280, height: 800, minMs: 16000, maxMs: 23000, maxBytes: 5_000_000 });
        expect(budgetReasons(fits)).toEqual([]);
        expect(budgetReasons({ ...fits, durationMs: 16000 })).toEqual([]);
        expect(budgetReasons({ ...fits, durationMs: 23000, bytes: 5_000_000 })).toEqual([]);
        expect(budgetReasons({ ...fits, width: 842, height: 803, durationMs: 13500, bytes: 5_000_001 })).toEqual(['1280x800', '16000 to 23000 ms', 'at most 5000000 B']);
        expect(budgetReasons({ ...fits, height: 801 })).toEqual(['1280x800']);
        expect(budgetReasons({ ...fits, durationMs: 23010 })).toEqual(['16000 to 23000 ms']);
        expect(heroLine({ ...fits, width: 842, height: 803 }, 256, ['1280x800'])).toBe('[hero] 842x803, 2 frames, 20000 ms, 1000 B, palette 256, loop forever, OUTSIDE the budget (1280x800)');
        expect(heroLine(fits, 256, [])).toBe('[hero] 1280x800, 2 frames, 20000 ms, 1000 B, palette 256, loop forever, inside the budget');
        expect(heroLine(fits, 256, ['16000 to 23000 ms'], true)).toBe('[hero] 1280x800, 2 frames, 20000 ms, 1000 B, palette 256, loop forever, local, not judged');
        // Two probed colours the palette maps to one entry merge; a pair equal before mapping is never counted.
        const probes = [
            { name: 'sidebar-bg', label: 'side bar', pixel: 0, colour: '#181818' }, { name: 'list-bg', label: 'list', pixel: 1, colour: '#181818' },
            { name: 'details-bg', label: 'details', pixel: 2, colour: '#1f1f1f' }, { name: 'titlebar-bg', label: 'title bar', pixel: 3, colour: '#2c2c50' },
        ];
        expect(surfacesLine(probes, [[0x18, 0x18, 0x18], [0x2c, 0x2c, 0x50]], Uint8Array.from([0, 0, 0, 1]), ['#181818', '#2c2c50'])).toEqual({
            line: '[hero] surfaces distinct: side bar, list, details, title bar no (sidebar-bg and details-bg #181818; list-bg and details-bg #181818)', distinct: false,
        });
        expect(surfacesLine(probes, [[0x18, 0x18, 0x18], [0x1f, 0x1f, 0x1f], [0x2c, 0x2c, 0x50]], Uint8Array.from([0, 0, 1, 2]), ['#181818', '#1f1f1f', '#2c2c50'])).toEqual({
            line: '[hero] surfaces distinct: side bar, list, details, title bar yes (pinned #181818, #1f1f1f, #2c2c50)', distinct: true,
        });
    });

    it('refuses a missing frame or timing file, a delay off the step or the range, and a frame of another size than the timing file\'s', () => {
        const out = path.join(root, 'hero.gif');
        const missing = writeRecording(root, standardWalk(), {}, 'missing');
        rmSync(path.join(missing.dir, 'frames', 'f0003.png'));
        expect(() => renderRecording(missing.dir, out, { storyboard: missing.storyboard })).toThrow(/frames\/f0003\.png: no such frame under frames\/ \(refusal 10\)/);
        expect(() => renderRecording(path.join(root, 'none'), out, { storyboard: hero.storyboard })).toThrow(/frames\.json: no such file/);
        /** The shared recording against a storyboard whose segment `name` takes `change`. */
        const against = (name: string, change: Record<string, unknown>) => {
            const storyboard = path.join(root, `storyboard-${name}-${Object.values(change).join('-')}.json`);
            writeFileSync(storyboard, JSON.stringify({ segments: hero.walk.segments.map(segment => (segment.name === name ? { ...segment, ...change } : segment)) }));
            return () => renderRecording(hero.dir, out, { storyboard });
        };
        expect(against('search', { keyMs: 125 })).toThrow(/search: a key delay of 125 ms \(a multiple of 10 from 100 to 150\) \(refusal 3/);
        expect(against('search', { keyMs: 160 })).toThrow(/search: a key delay of 160 ms/);
        expect(against('click-row', { prePressMs: 210 })).toThrow(/click-row: a pre-press delay of 210 ms \(a multiple of 10 from 140 to 200\)/);
        expect(against('look-1', { delayMs: 3010 })).toThrow(/look-1: a hold of 3010 ms/);
        expect(against('look-1', { delayMs: 2995 })).toThrow(/look-1: a hold of 2995 ms/);
        const sized = standardWalk();
        sized.shots.filter(shot => shot.segment === 'details')[0].size = [1280, 801];
        const wrongSize = writeRecording(root, sized, {}, 'sized');
        expect(() => renderRecording(wrongSize.dir, out, { storyboard: wrongSize.storyboard })).toThrow(/1280x801, not 1280x800 \(refusal 10\)/);
        const header = writeRecording(root, standardWalk(), { width: 1440, height: 900 }, 'header');
        expect(() => renderRecording(header.dir, out, { storyboard: header.storyboard })).toThrow(/frames\.json: 1440x900, not 1280x800 \(refusal 10\)/);
    }, 30_000);

    it('refuses a local run, a DPR 2 frame and a frame that is not 1280 x 800, unless rendered as local, which is never judged', () => {
        const out = path.join(root, 'hero.gif');
        const local = writeRecording(root, standardWalk(), { run: 'local', dpr: 2 }, 'local');
        expect(() => renderRecording(local.dir, out, { storyboard: local.storyboard })).toThrow(/frames\.json: run local .* \(refusal 10\)/);
        const dpr = writeRecording(root, standardWalk(), { dpr: 2 }, 'dpr');
        expect(() => renderRecording(dpr.dir, out, { storyboard: dpr.storyboard })).toThrow(/frames\.json: DPR 2 \(a CI frame is DPR 1\) \(refusal 10\)/);
        const small = standardWalk();
        small.shots[0].size = [842, 803];
        const narrow = writeRecording(root, small, {}, 'narrow');
        expect(() => renderRecording(narrow.dir, out, { storyboard: narrow.storyboard })).toThrow(/frames\/f0000\.png: 842x803, not 1280x800 \(refusal 10\)/);
        expect(() => renderRecording(narrow.dir, out, { storyboard: narrow.storyboard, local: true })).toThrow(/842x803, not 1280x800/);
        const { lines, inside } = renderRecording(local.dir, out, { storyboard: local.storyboard, local: true });
        expect(inside).toBe(true);
        expect(lines.at(-1)).toMatch(/, local, not judged$/);
    }, 30_000);

    it('refuses a file that is not a GIF, and a GIF cut short or with an unknown block', () => {
        expect(() => gifInfo(Buffer.from('PNG not a gif'))).toThrow(/not a GIF/);
        expect(() => infoLine(Buffer.from('PNG not a gif'))).toThrow(/not a GIF/);
        const gif = readFileSync(hero.out);
        expect(() => gifInfo(gif.subarray(0, gif.length - 1))).toThrow(/no trailer/);
        const odd = Buffer.from(gif);
        odd[gif.length - 1] = 0x99;
        expect(() => gifInfo(odd)).toThrow(/unexpected block 0x99/);
    });
});

/** The recording path's frame: the whole window, 1280 x 800, four surfaces and any number of marks. */
type Rgb = [number, number, number];
type Mark = { x: number; y: number; size?: number; colour: Rgb };
const W = 1280;
const H = 800;
const SURFACES = { title: [0x2c, 0x2c, 0x50] as Rgb, sidebar: [0x30, 0x60, 0x30] as Rgb, list: [0x70, 0x40, 0x40] as Rgb, details: [0xa0, 0xa0, 0xc0] as Rgb };
const PROBES = [{ name: 'titlebar-bg', x: 640, y: 10 }, { name: 'sidebar-bg', x: 100, y: 400 }, { name: 'list-bg', x: 500, y: 400 }, { name: 'details-bg', x: 1000, y: 600 }];
const pngCache = new Map<string, Buffer>();

/** The PNG bytes of a window frame with `marks` painted over its surfaces (cached: equal marks give equal bytes). */
const windowPng = (marks: Mark[], surfaces = SURFACES, size: [number, number] = [W, H]): Buffer => {
    const key = JSON.stringify([marks, surfaces, size]);
    const cached = pngCache.get(key);
    if (cached !== undefined) {
        return cached;
    }
    const [width, height] = size;
    const data = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const colour = y < 30 ? surfaces.title : x < 300 ? surfaces.sidebar : x < 700 ? surfaces.list : surfaces.details;
            const i = (y * width + x) * 4;
            data[i] = colour[0];
            data[i + 1] = colour[1];
            data[i + 2] = colour[2];
            data[i + 3] = 255;
        }
    }
    for (const { x, y, size: side = 12, colour } of marks) {
        for (let dy = 0; dy < side; dy++) {
            for (let dx = 0; dx < side; dx++) {
                const i = ((y + dy) * width + x + dx) * 4;
                data[i] = colour[0];
                data[i + 1] = colour[1];
                data[i + 2] = colour[2];
            }
        }
    }
    const file = path.join(tmpdir(), `nuiget-hero-png-${process.pid}-${pngCache.size}.png`);
    encodePng(file, width, height, data);
    const bytes = readFileSync(file);
    rmSync(file);
    pngCache.set(key, bytes);
    return bytes;
};

type Segment = Record<string, unknown> & { name: string; kind: string };
type Shot = { segment: string; t: number; x: number; y: number; marks: Mark[]; size?: [number, number] };
type Walk = { segments: Segment[]; shots: Shot[]; waits: { segment: string; inputAt: number; outcomeAt: number }[]; presses: { segment: string; at: number }[] };

const pointer = (x: number, y: number): Mark => ({ x, y, size: 6, colour: [0xff, 0xff, 0xff] });

/**
 * A walk that holds every refusal: frame 1, a move, a press and the load it starts, a hold on the same image as the load's last frame,
 * three typed keys and their load, three long holds on one image, the end hold. 17,080 ms in all.
 */
const standardWalk = (): Walk => {
    const shots: Shot[] = [];
    let t = 1000;
    const shot = (segment: string, x: number, y: number, marks: Mark[], step: number) => {
        t += step;
        shots.push({ segment, t, x, y, marks: [...marks, pointer(x, y)] });
    };
    shot('frame-1', 700, 400, [], 0);
    const count = moveFrames(Math.hypot(200, 100));
    for (let n = 1; n <= count; n++) {
        const x = Math.round(700 - (200 * n) / count);
        const y = Math.round(400 - (100 * n) / count);
        shot('to-row', x, y, [], 45);
    }
    const pressAt = t + 30;
    shot('click-row', 500, 300, [{ x: 320, y: 300, colour: [0x10, 0x80, 0xff] }], 50);
    const detail = (n: number): Mark[] => [{ x: 320, y: 300, colour: [0x10, 0x80, 0xff] }, { x: 760, y: 100 + 20 * Math.min(n, 3), colour: [0xff, 0xc0, 0x10] }];
    [1, 2, 3, 4].forEach(n => shot('row-details', 500, 300, detail(n), 60));
    const outcomeAt = t - 5;
    shot('details', 500, 300, detail(4), 50);
    const typed = (n: number): Mark[] => [...detail(4), ...Array.from({ length: n }, (_, k) => ({ x: 380 + 14 * k, y: 60, size: 8, colour: [0xe0, 0xe0, 0xe0] as Rgb }))];
    [1, 2, 3].forEach(n => shot('search', 500, 300, typed(n), 110));
    const keyAt = t + 5;
    [1, 2].forEach(n => shot('results', 500, 300, [...typed(3), { x: 330, y: 400 + 30 * n, colour: [0x40, 0xff, 0x40] }], 70));
    const resultsAt = t - 1;
    const end = [...typed(3), { x: 330, y: 460, colour: [0x40, 0xff, 0x40] as Rgb }];
    ['look-1', 'look-2', 'look-3', 'end'].forEach(segment => shot(segment, 500, 300, end, 50));
    return {
        segments: [
            { name: 'frame-1', kind: 'hold', delayMs: 1000, floorMs: 800 },
            { name: 'to-row', kind: 'move' },
            { name: 'click-row', kind: 'press', prePressMs: 160 },
            { name: 'row-details', kind: 'wait', class: 'load' },
            { name: 'details', kind: 'hold', delayMs: 3000, floorMs: 1000 },
            { name: 'search', kind: 'type', text: 'abc', keyMs: 120 },
            { name: 'results', kind: 'wait', class: 'load' },
            { name: 'look-1', kind: 'hold', delayMs: 3000, floorMs: 600 },
            { name: 'look-2', kind: 'hold', delayMs: 3000, floorMs: 600 },
            { name: 'look-3', kind: 'hold', delayMs: 3000, floorMs: 600 },
            { name: 'end', kind: 'hold', delayMs: 2500, floorMs: 1800 },
        ],
        shots,
        waits: [{ segment: 'row-details', inputAt: pressAt, outcomeAt }, { segment: 'results', inputAt: keyAt, outcomeAt: resultsAt }],
        presses: [{ segment: 'click-row', at: pressAt }],
    };
};

const recordingOf = (walk: Walk, header: Record<string, unknown> = {}) => ({
    run: '50500000000', commit: 'abc1234', dpr: 1, theme: 'dark-modern', vscode: '1.140.0', chromium: '142.0', platform: 'linux', width: W, height: H,
    frames: walk.shots.map((shot, index) => ({ file: `frames/f${String(index).padStart(4, '0')}.png`, t: shot.t, segment: shot.segment, x: shot.x, y: shot.y })),
    waits: walk.waits,
    presses: walk.presses,
    probes: PROBES,
    ...header,
});

/** Writes a walk as a recording under `<base>/<name>` with its storyboard beside it; returns the directory and the storyboard's path. */
const writeRecording = (base: string, walk: Walk, header: Record<string, unknown> = {}, name = 'rec', surfaces = SURFACES) => {
    const dir = path.join(base, name);
    mkdirSync(path.join(dir, 'frames'), { recursive: true });
    walk.shots.forEach((shot, index) => writeFileSync(path.join(dir, 'frames', `f${String(index).padStart(4, '0')}.png`), windowPng(shot.marks, surfaces, shot.size)));
    writeFileSync(path.join(dir, 'frames.json'), JSON.stringify(recordingOf(walk, header)));
    const storyboard = path.join(dir, 'storyboard.json');
    writeFileSync(storyboard, JSON.stringify({ segments: walk.segments }));
    return { dir, storyboard };
};

describe('the recording renderer (UX-P7.14)', () => {
    let root: string;

    /** Writes a walk as a recording under `<base>/<name>` (`root` by default) with its storyboard beside it; returns the directory and the storyboard's path. */
    const write = (walk: Walk, header: Record<string, unknown> = {}, name = 'rec', surfaces = SURFACES, base = root) => writeRecording(base, walk, header, name, surfaces);
    const timing = (walk: Walk, header: Record<string, unknown> = {}) => heroTiming({ segments: walk.segments }, recordingOf(walk, header));
    const segmentOf = (walk: Walk, name: string) => walk.segments.find(segment => segment.name === name) as Segment;
    const shotsOf = (walk: Walk, name: string) => walk.shots.filter(shot => shot.segment === name);

    /** One render of the standard walk, read by the tests that need no render of their own: its result and each index buffer handed to the encoder. */
    let shared: { base: string; walk: Walk; storyboard: string; out: string; result: ReturnType<typeof renderRecording>; handed: { delta: Uint8Array; first: boolean; delayMs: number }[] };

    beforeAll(() => {
        const base = mkdtempSync(path.join(tmpdir(), 'nuiget-recording-shared-'));
        const walk = standardWalk();
        const { dir, storyboard } = write(walk, {}, 'rec', SURFACES, base);
        const out = path.join(base, 'out', 'hero.gif');
        const handed: { delta: Uint8Array; first: boolean; delayMs: number }[] = [];
        const result = renderRecording(dir, out, {
            storyboard,
            onFrame: (delta: Uint8Array, facts: { first: boolean; delayMs: number }) => handed.push({ delta: Uint8Array.from(delta), first: facts.first, delayMs: facts.delayMs }),
        });
        shared = { base, walk, storyboard, out, result, handed };
    }, 30_000);

    afterAll(() => {
        rmSync(shared.base, { recursive: true, force: true });
    });

    beforeEach(() => {
        root = mkdtempSync(path.join(tmpdir(), 'nuiget-recording-'));
    });

    afterEach(() => {
        rmSync(root, { recursive: true, force: true });
    });

    it('renders a recording against its storyboard into one GIF: the segment lines, the delays, one full frame and delta frames, composite 0, surfaces distinct and the last line inside the budget (UX-P7.14)', () => {
        const { walk, storyboard, out, result: { lines, inside, info, manifest } } = shared;
        const expected = timing(walk);
        expect(inside).toBe(true);
        expect(info).toEqual(gifInfo(readFileSync(out)));
        expect(info).toMatchObject({ width: 1280, height: 800, durationMs: expected.totalMs, loop: 0 });
        expect(expected.totalMs).toBeGreaterThanOrEqual(HERO_BUDGET.minMs);
        expect(lines.slice(0, 11)).toEqual(expected.segments.map(() => expect.stringMatching(/^\[hero\] segment \d\d /)));
        expect(lines[0]).toMatch(/^\[hero\] segment 01 frame-1 step hold: assigned 1000 ms, frames 1, shot 0 ms$/);
        expect(lines[1]).toMatch(/^\[hero\] segment 02 to-row step move: assigned 440 ms, frames 8, shot \d+ ms, distance 224 px$/);
        expect(lines[2]).toMatch(/^\[hero\] segment 03 click-row step press: assigned 40 ms, frames 1, shot \d+ ms$/);
        expect(lines[3]).toMatch(/^\[hero\] segment 04 row-details wait: real \d+ ms, played \d+ ms, speed 1\.00, frames 4, longest real gap 60 ms, longest played 60 ms$/);
        expect(lines[5]).toMatch(/^\[hero\] segment 06 search step type: assigned 360 ms, frames 3, shot \d+ ms$/);
        const tail = lines.slice(11);
        expect(tail[0]).toMatch(/^\[hero\] delays: min 40 ms, max 3000 ms$/);
        expect(tail[1]).toMatch(/^\[hero\] frame 1: full, \d+ B, delay 1000 ms$/);
        expect(tail[2]).toBe(`[hero] frames: 1 full, ${info.frames - 1} delta (dispose 1, transparent 255)`);
        expect(tail[3]).toBe('[hero] composite: frames differing from their mapped source 0 (as encoded)');
        expect(tail[4]).toBe('[hero] surfaces distinct: side bar, list, details, title bar yes (pinned #306030, #704040, #a0a0c0, #2c2c50)');
        expect(tail[5]).toMatch(/^\[hero\] colour: max channel error \d+, worst frame \d\d+ with \d+ pixels over 16 \(\d+\.\d\d %\)$/);
        expect(tail[6]).toBe('[hero] end hold 2500 ms');
        expect(tail[7]).toMatch(/^\[hero\] peak rss \d+ MB, render \d+ ms$/);
        expect(tail[8]).toBe(`[hero] 1280x800, ${info.frames} frames, ${info.durationMs} ms, ${info.bytes} B, palette 256, loop forever, inside the budget`);
        expect(tail).toHaveLength(9);
        const written = JSON.parse(readFileSync(path.join(path.dirname(out), 'hero.json'), 'utf8'));
        expect(written).toEqual(manifest);
        expect(written).toMatchObject({ run: '50500000000', commit: 'abc1234', dpr: 1, theme: 'dark-modern', vscode: '1.140.0', width: 1280, height: 800, shots: walk.shots.length, frames: info.frames, durationMs: info.durationMs, bytes: info.bytes });
        expect(written.segments.map((segment: { name: string }) => segment.name)).toEqual(walk.segments.map(segment => segment.name));
        expect(written.segments[3]).toMatchObject({ kind: 'wait', speed: 1 });
        expect(written.framesSha256).toMatch(/^[0-9a-f]{64}$/);
        expect(written.storyboardSha256).toBe(createHash('sha256').update(readFileSync(storyboard)).digest('hex'));
        expect(written.palettePins).toEqual(['#306030', '#704040', '#a0a0c0', '#2c2c50']);
    });

    it('writes the same bytes on a second render of the same recording (UX-P7.14)', () => {
        const { dir, storyboard } = write(standardWalk());
        const again = renderRecording(dir, path.join(root, 'again.gif'), { storyboard });
        expect(readFileSync(path.join(root, 'again.gif')).equals(readFileSync(shared.out))).toBe(true);
        expect(again.manifest.sha256).toBe(shared.result.manifest.sha256);
    }, 30_000);

    it('assigns a move 180 + 0.7 x its distance in 40 ms frames with the pre-press delay on its last, a press 40 ms, a key its key delay and a hold its own (UX-P7.14)', () => {
        expect([0, 7.9, 8, 20, 300, 674, 675, 2000].map(moveFrames)).toEqual([1, 1, 5, 5, 10, 16, 16, 16]);
        const walk = standardWalk();
        const { frames, segments, totalMs } = timing(walk);
        const delaysOf = (name: string) => frames.filter(frame => frame.segment === name).map(frame => frame.delayMs);
        expect(delaysOf('frame-1')).toEqual([1000]);
        expect(delaysOf('to-row')).toEqual([40, 40, 40, 40, 40, 40, 40, 160]);
        expect(delaysOf('click-row')).toEqual([HERO_TIMING.frameMs]);
        expect(delaysOf('search')).toEqual([120, 120, 120]);
        expect(delaysOf('end')).toEqual([2500]);
        expect(segments.find(segment => segment.name === 'to-row')).toMatchObject({ kind: 'move', frames: 8, playedMs: 440 });
        expect(totalMs).toBe(frames.reduce((sum, frame) => sum + frame.delayMs, 0));
        const near = standardWalk();
        const toRow = shotsOf(near, 'to-row');
        const [first] = toRow;
        near.shots = near.shots.filter(shot => shot.segment !== 'to-row' || shot === first);
        Object.assign(first, { x: 703, y: 404 });
        near.shots.filter(shot => ['click-row', 'row-details', 'details', 'search', 'results', 'look-1', 'look-2', 'look-3', 'end'].includes(shot.segment)).forEach(shot => Object.assign(shot, { x: 703, y: 404 }));
        expect(timing(near).frames.filter(frame => frame.segment === 'to-row').map(frame => frame.delayMs)).toEqual([160]);
    });

    it('plays a wait over one factor within its class\'s cap, drops a shot under 40 ms but never the last, and refuses a wait too slow (UX-P7.14)', () => {
        /** The walk with row-details shot every 20 ms for `span` ms. */
        const respaced = (span: number) => {
            const walk = standardWalk();
            const shots = shotsOf(walk, 'row-details');
            const start = shots[0].t;
            const count = span / 20 + 1;
            const dense = Array.from({ length: count }, (_, k) => ({ ...shots[Math.min(k, 3)], t: start + 20 * k }));
            walk.shots.splice(walk.shots.indexOf(shots[0]), shots.length, ...dense);
            walk.shots.slice(walk.shots.indexOf(dense.at(-1) as Shot) + 1).forEach(shot => {
                shot.t += span;
            });
            walk.waits[0].outcomeAt = (dense.at(-1) as Shot).t;
            walk.waits[1].inputAt += span;
            walk.waits[1].outcomeAt += span;
            return walk;
        };
        const walk = respaced(2820);
        const { frames, segments } = timing(walk);
        const waitFrames = frames.filter(frame => frame.segment === 'row-details');
        const summary = segments.find(segment => segment.name === 'row-details') as { speed: number; playedMs: number; realMs: number; frames: number };
        expect(summary.frames).toBe(142);
        expect(summary.speed).toBeCloseTo(2820 / (1500 - 40), 6);
        expect(summary.playedMs).toBe(1500);
        expect(summary.playedMs).toBe(waitFrames.reduce((sum, frame) => sum + frame.delayMs, 0));
        expect(summary.realMs).toBe(2820 + shotsOf(walk, 'row-details')[0].t - walk.waits[0].inputAt);
        const shown = waitFrames.filter(frame => frame.delayMs > 0);
        expect(shown.length).toBeLessThan(waitFrames.length);
        expect(waitFrames.at(-1)?.delayMs).toBe(40);
        expect(shown.every(frame => frame.delayMs >= 40 && frame.delayMs % 10 === 0)).toBe(true);
        // Inside its cap a wait plays in real time.
        const real = segments.find(segment => segment.name === 'results') as { speed: number };
        expect(real.speed).toBe(1);
        // Above four times the load's cap the wait is too slow.
        expect(() => timing(respaced(5940))).toThrow(/row-details: too slow: \d+ ms real needs a speed of 4\.\d\d \(at most 4 for load\) \(refusal 9\)/);
    });

    it('judges a wait\'s played gap before equal frames merge, from the frame before the wait to its last shot (UX-P7.14)', () => {
        // A still wait: four equal shots 240 ms apart merge into one frame of 760 ms in the file, and pass.
        const still = standardWalk();
        const shots = shotsOf(still, 'row-details');
        shots.forEach((shot, k) => Object.assign(shot, { t: shots[0].t + 240 * k, marks: shots[3].marks }));
        still.waits[0].outcomeAt = shots[3].t;
        const later = still.shots.slice(still.shots.indexOf(shots[3]) + 1);
        later.forEach(shot => {
            shot.t += 1000;
        });
        still.waits[1].inputAt += 1000;
        still.waits[1].outcomeAt += 1000;
        expect(timing(still).segments.find(segment => segment.name === 'row-details')).toMatchObject({ frames: 4, playedMs: 760, longestGapMs: 240 });
        // A gap of 260 ms between two shots fails although nothing on screen changes.
        shots[3].t += 20;
        still.waits[0].outcomeAt = shots[3].t;
        expect(() => timing(still)).toThrow(/row-details: a played gap of 260 ms \(260 ms real at speed 1\.00, at most 250\) \(refusal 9\)/);
        // The gap from the press frame to the wait's first shot counts too.
        const first = standardWalk();
        const press = shotsOf(first, 'click-row')[0];
        const firstShots = shotsOf(first, 'row-details');
        const shift = 300;
        first.shots.slice(first.shots.indexOf(firstShots[0])).forEach(shot => {
            shot.t += shift;
        });
        first.waits[0].outcomeAt += shift;
        first.waits[1].inputAt += shift;
        first.waits[1].outcomeAt += shift;
        expect(firstShots[0].t - press.t).toBeGreaterThan(250);
        expect(() => timing(first)).toThrow(/row-details: a played gap of \d+ ms .* \(refusal 9\)/);
    });

    it('merges equal frames inside a segment and never across a boundary, whose second frame is written with every pixel transparent; gifFrames reads every control block (UX-P7.14)', () => {
        const { walk, out } = shared;
        const deltas = shared.handed.map(({ delta, first, delayMs }) => {
            let transparent = 0;
            for (const index of delta) {
                transparent += index === TRANSPARENT_INDEX ? 1 : 0;
            }
            return { first, delayMs, transparent };
        });
        const controls = gifFrames(readFileSync(out));
        const expected = timing(walk);
        // row-details' shots 3 and 4 are equal: one frame of 60 + 40 ms. details, look-1..3 and end repeat an image across boundaries.
        expect(controls).toHaveLength(walk.shots.length - 1);
        expect(controls.map(control => control.delayMs)).toEqual(deltas.map(delta => delta.delayMs));
        expect(controls[0]).toEqual({ delayMs: 1000, disposal: 1, transparent: false, transparentIndex: TRANSPARENT_INDEX });
        expect(controls.slice(1).every(control => control.disposal === 1 && control.transparent && control.transparentIndex === TRANSPARENT_INDEX)).toBe(true);
        const allTransparent = deltas.filter(delta => !delta.first && delta.transparent === W * H);
        expect(allTransparent.map(delta => delta.delayMs)).toEqual([3000, 3000, 3000, 3000, 2500]);
        expect(controls.reduce((sum, control) => sum + control.delayMs, 0)).toBe(expected.totalMs);
        expect(() => gifFrames(Buffer.from('not a gif'))).toThrow(/not a GIF/);
        const gif = readFileSync(out);
        expect(() => gifFrames(gif.subarray(0, gif.length - 1))).toThrow(/no trailer/);
    });

    it('composes every delta frame from the index buffer handed to the encoder into its mapped source, and counts a frame that differs (UX-P7.14)', () => {
        const handed = shared.handed.map(({ delta }) => delta);
        const canvas = new Uint8Array(W * H);
        const composed = handed.map(delta => Uint8Array.from(composeFrame(canvas, delta)));
        expect(composed).toHaveLength(handed.length);
        expect(handed[0].includes(TRANSPARENT_INDEX)).toBe(false);
        // The composed frames hold the walk's marks where the source has them: frame 2's pointer moved, so frames 1 and 2 differ.
        expect(Buffer.from(composed[0]).equals(Buffer.from(composed[1]))).toBe(false);
        // Composed over a wrong canvas, a delta frame no longer gives its source.
        const wrong = Uint8Array.from(composed[0]);
        wrong[(400 * W) + 700] = (wrong[(400 * W) + 700] + 1) % 255;
        composeFrame(wrong, handed[1]);
        expect(Buffer.from(wrong).equals(Buffer.from(composed[1]))).toBe(handed[1][(400 * W) + 700] !== TRANSPARENT_INDEX);
    });

    it('refuses a palette sample above its ceiling (UX-P7.14)', () => {
        const { dir, storyboard } = write(standardWalk());
        expect(() => renderRecording(dir, path.join(root, 'hero.gif'), { storyboard, maxSampleBytes: W * H * 4 })).toThrow(/the palette sample passes 4096000 B at frames\/f0001\.png/);
    });

    it('refuses a recording whose segments differ from the storyboard\'s, whose clock goes back or whose storyboard values are out of range (refusals 1 to 3, UX-P7.14)', () => {
        const renamed = standardWalk();
        shotsOf(renamed, 'search').forEach(shot => {
            shot.segment = 'typing';
        });
        expect(() => timing(renamed)).toThrow(/differ from the storyboard's .* \(refusal 1\)/);
        const reordered = standardWalk();
        [reordered.segments[7], reordered.segments[8]] = [reordered.segments[8], reordered.segments[7]];
        expect(() => timing(reordered)).toThrow(/\(refusal 1\)/);
        const kind = standardWalk();
        kind.waits.push({ segment: 'details', inputAt: 0, outcomeAt: 1 });
        expect(() => timing(kind)).toThrow(/frames\.json names details a wait, the storyboard a hold \(refusal 1\)/);
        const clock = standardWalk();
        clock.shots[5].t = clock.shots[4].t;
        expect(() => timing(clock)).toThrow(/frame 6 \(frames\/f0005\.png\): t \d+ does not increase \(refusal 2\)/);
        const values: [string, Record<string, unknown>, RegExp][] = [
            ['click-row', { prePressMs: 130 }, /a pre-press delay of 130 ms/],
            ['click-row', { prePressMs: 210 }, /a pre-press delay of 210 ms/],
            ['search', { keyMs: 90 }, /a key delay of 90 ms/],
            ['search', { keyMs: 155 }, /a key delay of 155 ms/],
            ['details', { delayMs: 900 }, /a hold of 900 ms \(its floor 1000/],
            ['details', { delayMs: 3010 }, /a hold of 3010 ms/],
            ['frame-1', { delayMs: 1300, floorMs: 800 }, /a hold of 1300 ms \(its floor 800, 800 to 1200\)/],
            ['end', { delayMs: 1700, floorMs: 1700 }, /a hold of 1700 ms \(its floor 1700, 1800 to 2500\)/],
        ];
        for (const [name, change, message] of values) {
            const walk = standardWalk();
            Object.assign(segmentOf(walk, name), change);
            expect(() => timing(walk)).toThrow(message);
            expect(() => timing(walk)).toThrow(/\(refusal 3, a storyboard value outside its range\)/);
        }
    });

    it('refuses a move with no pointer change or another frame count, a type or a hold that moves the pointer or has a wrong count, and a wait that moves it, lacks its facts or ends elsewhere (refusals 4, 5, 7 and 8, UX-P7.14)', () => {
        const extra = standardWalk();
        const moves = shotsOf(extra, 'to-row');
        extra.shots.splice(extra.shots.indexOf(moves[0]), 0, { ...moves[0], t: moves[0].t - 10 });
        expect(() => timing(extra)).toThrow(/to-row: 9 frames for 223\.6 px \(the formula gives 8\) \(refusal 4\)/);
        const none = standardWalk();
        none.shots.filter(shot => shot.segment === 'to-row' || shot.segment === 'frame-1').forEach(shot => Object.assign(shot, { x: 500, y: 300 }));
        expect(() => timing(none)).toThrow(/to-row: no pointer change \(refusal 4\)/);
        const keys = standardWalk();
        keys.shots.splice(keys.shots.indexOf(shotsOf(keys, 'search')[2]), 1);
        expect(() => timing(keys)).toThrow(/search: 2 frames for 3 keys \(refusal 5\)/);
        const typing = standardWalk();
        shotsOf(typing, 'search')[1].x += 1;
        expect(() => timing(typing)).toThrow(/search: the pointer moves to 501,300 .* \(refusal 5\)/);
        const hold = standardWalk();
        shotsOf(hold, 'details')[0].y += 1;
        expect(() => timing(hold)).toThrow(/details: the pointer moves .* \(refusal 7\)/);
        const twice = standardWalk();
        const [look] = shotsOf(twice, 'look-1');
        twice.shots.splice(twice.shots.indexOf(look) + 1, 0, { ...look, t: look.t + 1 });
        expect(() => timing(twice)).toThrow(/look-1: 2 frames \(a hold has one\) \(refusal 7\)/);
        const moving = standardWalk();
        shotsOf(moving, 'row-details')[2].x += 3;
        expect(() => timing(moving)).toThrow(/row-details: the pointer moves .* \(refusal 8\)/);
        const facts = standardWalk();
        facts.waits = facts.waits.filter(wait => wait.segment !== 'results');
        expect(() => timing(facts)).toThrow(/results: no inputAt or outcomeAt \(refusal 8\)/);
        const early = standardWalk();
        early.waits[1].inputAt = shotsOf(early, 'results')[1].t;
        expect(() => timing(early)).toThrow(/results: frames\/f\d+\.png at \d+, before inputAt \d+ \(refusal 8\)/);
        const late = standardWalk();
        late.waits[0].outcomeAt = shotsOf(late, 'row-details')[1].t;
        expect(() => timing(late)).toThrow(/row-details: it ends on frames\/f\d+\.png, not the first frame at or after outcomeAt \d+ \(refusal 8\)/);
        const short = standardWalk();
        short.waits[0].outcomeAt = shotsOf(short, 'row-details')[3].t + 1;
        expect(() => timing(short)).toThrow(/\(refusal 8\)/);
    });

    it('refuses a press in each of refusal 6\'s four cases: a frame count other than one, a pointer off the frame before, a frame before its at, no load wait from its at (UX-P7.14)', () => {
        const two = standardWalk();
        const [press] = shotsOf(two, 'click-row');
        two.shots.splice(two.shots.indexOf(press) + 1, 0, { ...press, t: press.t + 1 });
        expect(() => timing(two)).toThrow(/click-row: 2 frames \(a press has one\) \(refusal 6\)/);
        const off = standardWalk();
        shotsOf(off, 'click-row')[0].x += 2;
        expect(() => timing(off)).toThrow(/click-row: its frame's pointer differs from the frame before it \(refusal 6\)/);
        const before = standardWalk();
        before.presses[0].at = shotsOf(before, 'click-row')[0].t + 1;
        before.waits[0].inputAt = before.presses[0].at;
        expect(() => timing(before)).toThrow(/click-row: its frame's t \d+ is before the press's at \d+ \(refusal 6\)/);
        const unmatched = standardWalk();
        unmatched.waits[0].inputAt -= 1;
        expect(() => timing(unmatched)).toThrow(/click-row: it is not followed by a wait of class load whose inputAt equals its at \(refusal 6\)/);
        const install = standardWalk();
        segmentOf(install, 'row-details').class = 'install';
        expect(() => timing(install)).toThrow(/click-row: it is not followed by a wait of class load .* \(refusal 6\)/);
    });

    it('refuses a missing or mis-sized frame and a local or DPR 2 run unless rendered as local, which is never judged (refusal 10, UX-P7.14)', () => {
        const walk = standardWalk();
        const { dir, storyboard } = write(walk);
        const out = path.join(root, 'hero.gif');
        rmSync(path.join(dir, 'frames', 'f0003.png'));
        expect(() => renderRecording(dir, out, { storyboard })).toThrow(/frames\/f0003\.png: no such frame under frames\/ \(refusal 10\)/);
        const sized = standardWalk();
        shotsOf(sized, 'details')[0].size = [1280, 801];
        const wrongSize = write(sized, {}, 'sized');
        expect(() => renderRecording(wrongSize.dir, out, { storyboard: wrongSize.storyboard })).toThrow(/1280x801, not 1280x800 \(refusal 10\)/);
        const local = write(standardWalk(), { run: 'local', dpr: 2 }, 'local');
        expect(() => renderRecording(local.dir, out, { storyboard: local.storyboard })).toThrow(/frames\.json: run local .* \(refusal 10\)/);
        const dpr = write(standardWalk(), { dpr: 2 }, 'dpr');
        expect(() => renderRecording(dpr.dir, out, { storyboard: dpr.storyboard })).toThrow(/frames\.json: DPR 2 \(a CI frame is DPR 1\) \(refusal 10\)/);
        const header = write(standardWalk(), { width: 842 }, 'header');
        expect(() => renderRecording(header.dir, out, { storyboard: header.storyboard })).toThrow(/frames\.json: 842x800, not 1280x800 \(refusal 10\)/);
        expect(() => renderRecording(path.join(root, 'none'), out, { storyboard })).toThrow(/frames\.json: no such file/);
        expect(() => renderRecording(dir, out, { storyboard: path.join(root, 'none.json') })).toThrow(/no storyboard/);
        const rendered = renderRecording(local.dir, out, { storyboard: local.storyboard, local: true });
        expect(rendered.inside).toBe(true);
        expect(rendered.lines.at(-1)).toMatch(/, local, not judged$/);
    }, 30_000);

    it('refuses a probe that is missing, twice, unknown, not an integer, out of the frame, on its edge or on two colours, before any frame is mapped (refusal 10, UX-P7.14)', () => {
        const out = path.join(root, 'hero.gif');
        const cases: [string, unknown, RegExp][] = [
            ['missing', PROBES.slice(1), /frames\.json: probe titlebar-bg is missing \(refusal 10\)/],
            ['none', undefined, /frames\.json: the probes are missing \(refusal 10\)/],
            ['twice', [...PROBES, PROBES[1]], /frames\.json: probe sidebar-bg twice \(refusal 10\)/],
            ['unknown', [...PROBES, { name: 'editor-bg', x: 900, y: 400 }], /frames\.json: a probe named "editor-bg" \(refusal 10\)/],
            ['fraction', [PROBES[0], { ...PROBES[1], x: 100.5 }, PROBES[2], PROBES[3]], /frames\.json: probe sidebar-bg at 100\.5,400, not integers \(refusal 10\)/],
            ['outside', [PROBES[0], PROBES[1], PROBES[2], { ...PROBES[3], y: 800 }], /frames\.json: probe details-bg at 1000,800, outside 1280x800 \(refusal 10\)/],
            ['edge', [{ ...PROBES[0], x: 1279, y: 10 }, PROBES[1], PROBES[2], PROBES[3]], /frames\.json: probe titlebar-bg at 1279,10, its 3x3 neighbourhood leaves the frame \(refusal 10\)/],
            ['two colours', [PROBES[0], PROBES[1], { ...PROBES[2], x: 699 }, PROBES[3]], /frames\.json: probe list-bg at 699,400: its 3x3 neighbourhood in frame 1 holds #704040 and #a0a0c0, not one colour \(refusal 10\)/],
        ];
        for (const [name, probes, message] of cases) {
            const handed: Uint8Array[] = [];
            const { dir, storyboard } = write(standardWalk(), { probes }, name.replace(' ', '-'));
            expect(() => renderRecording(dir, out, { storyboard, local: true, onFrame: (delta: Uint8Array) => handed.push(delta) })).toThrow(message);
            expect(handed).toHaveLength(0);
        }
    });

    it('keeps two probe colours of one rgb565 bin (#181818 and #1f1f1f) apart: each is pinned first in the palette, maps to itself with error 0 and the line reads yes with the pins; a probe pair equal before mapping is not merged, and a recording outside its budget says so (UX-P7.14)', () => {
        const dark = { title: [0x2c, 0x2c, 0x50] as Rgb, sidebar: [0x18, 0x18, 0x18] as Rgb, list: [0x18, 0x18, 0x18] as Rgb, details: [0x1f, 0x1f, 0x1f] as Rgb };
        const shortWalk = standardWalk();
        ['look-1', 'look-2', 'look-3'].forEach(name => Object.assign(segmentOf(shortWalk, name), { delayMs: 600 }));
        const { dir, storyboard } = write(shortWalk, {}, 'dark', dark);
        let table: number[][] = [];
        let first: Uint8Array | undefined;
        const { lines, manifest, inside } = renderRecording(dir, path.join(root, 'hero.gif'), {
            storyboard,
            onFrame: (delta: Uint8Array, facts: { first: boolean; palette?: number[][] }) => {
                if (facts.first) {
                    first = Uint8Array.from(delta);
                    table = facts.palette ?? [];
                }
            },
        });
        expect(lines).toContain('[hero] surfaces distinct: side bar, list, details, title bar yes (pinned #181818, #1f1f1f, #2c2c50)');
        expect(manifest.palettePins).toEqual(['#181818', '#1f1f1f', '#2c2c50']);
        expect(table.slice(0, 3)).toEqual([[0x18, 0x18, 0x18], [0x1f, 0x1f, 0x1f], [0x2c, 0x2c, 0x50]]);
        for (const probe of PROBES) {
            const source = probe.y < 30 ? dark.title : probe.x < 300 ? dark.sidebar : probe.x < 700 ? dark.list : dark.details;
            expect(table[(first as Uint8Array)[probe.y * W + probe.x]]).toEqual(source);
        }
        // A probe pair equal before mapping (the side bar and the list) is never counted as merged.
        expect(lines.some(line => line.includes(' no ('))).toBe(false);
        // Three holds of 600 ms leave the recording under its minimum duration.
        expect(inside).toBe(false);
        expect(lines.at(-1)).toMatch(new RegExp(`OUTSIDE the budget \\(${HERO_BUDGET.minMs} to ${HERO_BUDGET.maxMs} ms\\)$`));
    }, 30_000);

    it('maps a colour off the palette to its exact nearest entry by squared RGB distance, where rgb565 bins would merge them (UX-P7.14)', () => {
        const palette = [[0x18, 0x18, 0x18], [0x1f, 0x1f, 0x1f], [0xc0, 0x00, 0x00]];
        const pixels = Uint8Array.from([0x1b, 0x1b, 0x1b, 255, 0x1c, 0x1c, 0x1c, 255, 0x18, 0x18, 0x18, 255, 0x1f, 0x1f, 0x1f, 255, 0x90, 0x10, 0x10, 255]);
        expect(Array.from(mapExact(pixels, palette))).toEqual([0, 1, 0, 1, 2]);
    });

    it('refuses a press after a wait, a type, a press or a hold under 140 ms, and a pre-press delay after a hold (refusal 3, UX-P7.14)', () => {
        /** The storyboard against a recording of one frame per segment, which passes refusals 1 and 2. */
        const values = (segments: Segment[]) => heroTiming({ segments }, {
            frames: segments.map((segment, index) => ({ file: `frames/f${String(index).padStart(4, '0')}.png`, t: 1000 + index, segment: segment.name, x: 0, y: 0 })),
        });
        const hold = (name: string, delayMs: number): Segment => ({ name, kind: 'hold', delayMs, floorMs: 40 });
        const press = (prePressMs?: number): Segment => ({ name: 'click', kind: 'press', ...(prePressMs === undefined ? {} : { prePressMs }) });
        const ends = (middle: Segment[]) => [{ name: 'frame-1', kind: 'hold', delayMs: 1000, floorMs: 800 }, ...middle, { name: 'end', kind: 'hold', delayMs: 2000, floorMs: 1800 }];
        const pause = /\(refusal 3, a press without its pause: after a move with prePressMs, or after a hold of at least 140 ms\)/;
        const after: [Segment, string][] = [
            [{ name: 'loading', kind: 'wait', class: 'load' }, 'a wait'],
            [{ name: 'typing', kind: 'type', text: 'ab', keyMs: 120 }, 'a type'],
            [{ name: 'tap', kind: 'press' }, 'a press'],
        ];
        for (const [previous, words] of after) {
            const segments = ends([hold('aim', 1000), previous, press(160), { name: 'answer', kind: 'wait', class: 'load' }]);
            expect(() => values(segments)).toThrow(new RegExp(`click: a press after ${words} ${pause.source}`));
        }
        expect(() => values(ends([hold('aim', 130), press(), { name: 'answer', kind: 'wait', class: 'load' }]))).toThrow(/click: a press after a hold of 130 ms .*\(refusal 3, a press without its pause/);
        expect(() => values(ends([hold('aim', 140), press(160), { name: 'answer', kind: 'wait', class: 'load' }]))).toThrow(/click: a pre-press delay of 160 ms after a hold, which plays none \(refusal 3, a press without its pause/);
        // After a hold of 140 ms the press passes refusal 3 (the frame checks after it are refusal 6's and the wait's).
        expect(() => values(ends([hold('aim', 140), press(), { name: 'answer', kind: 'wait', class: 'load' }]))).not.toThrow(/refusal 3/);
    });

    it('plays a press after a hold of 140 ms on the hold\'s own delay (UX-P7.14)', () => {
        const walk = standardWalk();
        const last = shotsOf(walk, 'to-row').at(-1) as Shot;
        walk.segments.splice(2, 0, { name: 'aim', kind: 'hold', delayMs: 140, floorMs: 40 });
        delete segmentOf(walk, 'click-row').prePressMs;
        walk.shots.splice(walk.shots.indexOf(last) + 1, 0, { ...last, segment: 'aim', t: last.t + 1 });
        const { frames } = timing(walk);
        expect(frames.filter(frame => ['to-row', 'aim', 'click-row'].includes(frame.segment)).map(frame => frame.delayMs)).toEqual([40, 40, 40, 40, 40, 40, 40, 40, 140, 40]);
    });

    /** The walk with a move of `distance` px off the pressed row after its load wait, and an install wait that answers the click. */
    const withInstall = (distance: number, inputAt?: number) => {
        const walk = standardWalk();
        const shots = shotsOf(walk, 'row-details');
        const last = shots.at(-1) as Shot;
        const count = moveFrames(distance);
        const added: Shot[] = [];
        let t = last.t;
        for (let n = 1; n <= count; n++) {
            t += 40;
            added.push({ ...last, segment: 'move-off', t, x: Math.round(last.x + (distance * n) / count), marks: last.marks });
        }
        const off = added.at(-1) as Shot;
        [1, 2, 3].forEach(n => {
            t += 60;
            added.push({ ...off, segment: 'installing', t, marks: [...off.marks.slice(0, -1), { x: 900, y: 700, colour: [0x20, 0x20, 0xff] as Rgb, size: 4 * n }, pointer(off.x, off.y)] });
        });
        const span = t - last.t;
        walk.shots.slice(walk.shots.indexOf(last) + 1).forEach(shot => {
            shot.t += span;
        });
        walk.shots.splice(walk.shots.indexOf(last) + 1, 0, ...added);
        walk.shots.filter(shot => shot.t > t).forEach(shot => {
            Object.assign(shot, { x: off.x, y: off.y });
        });
        walk.waits[1].inputAt += span;
        walk.waits[1].outcomeAt += span;
        walk.waits.splice(1, 0, { segment: 'installing', inputAt: inputAt ?? walk.presses[0].at, outcomeAt: t });
        walk.segments.splice(4, 0, { name: 'move-off', kind: 'move' }, { name: 'installing', kind: 'wait', class: 'install' });
        return walk;
    };

    it('refuses a move off the pressed button above 10 frames between a load wait and an install wait, and an install wait whose inputAt is not the press\'s at (refusals 4 and 8, UX-P7.14)', () => {
        expect(moveFrames(360)).toBe(11);
        expect(() => timing(withInstall(360))).toThrow(/move-off: 11 frames between a load wait and an install wait \(at most 10, 400 ms\) \(refusal 4\)/);
        const walk = withInstall(200);
        const pressAt = walk.presses[0].at;
        const { segments } = timing(walk);
        const installing = segments.find(segment => segment.name === 'installing') as { realMs: number; speed: number; frames: number };
        expect(installing.realMs).toBe((shotsOf(walk, 'installing').at(-1) as Shot).t - pressAt);
        expect(installing).toMatchObject({ speed: 1, frames: 3 });
        const lines = segments.map(segment => segment.name === 'installing' ? segment : undefined).filter(Boolean);
        expect(lines).toHaveLength(1);
        const late = withInstall(200, shotsOf(withInstall(200), 'move-off')[0].t);
        expect(() => timing(late)).toThrow(/installing: inputAt \d+ is not the at \d+ of click-row, the press its load wait answers \(refusal 8\)/);
    });

    it('refuses a wait whose dropped sample leaves a played delay above 250 ms although no raw gap passes 250 (refusal 9, UX-P7.14)', () => {
        const walk = standardWalk();
        const shots = shotsOf(walk, 'row-details');
        const start = shots[0].t;
        const was = shots[3].t;
        [0, 30, 280, 320].forEach((offset, k) => {
            shots[k].t = start + offset;
        });
        walk.shots.slice(walk.shots.indexOf(shots[3]) + 1).forEach(shot => {
            shot.t += shots[3].t - was;
        });
        walk.waits[0].outcomeAt = shots[3].t;
        walk.waits[1].inputAt += shots[3].t - was;
        walk.waits[1].outcomeAt += shots[3].t - was;
        expect(() => timing(walk)).toThrow(/row-details: a played gap of 280 ms \(280 ms real at speed 1\.00, at most 250\) \(refusal 9\)/);
    });
});
