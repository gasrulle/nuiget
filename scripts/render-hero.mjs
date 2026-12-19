// Renders the README's hero GIF from the hero suite's whole-window recording (UX-P7.14, UX-P7.14c; LST-5, H50, H55):
//
//   node scripts/render-hero.mjs [--local] --recording <dir> <out.gif>  renders a recording, see below; only --local takes
//                                                                       --storyboard <file.json> and is never judged
//   node scripts/render-hero.mjs --info <file.gif>                      prints a GIF's size, frames, duration, bytes and palette,
//                                                                       judged against HERO_BUDGET
//
// The hero suite (src/test/ui/v2/hero/, the dispatch-only `Hero` job, UX-P7.14a) records the walk and runs this script on CI; its
// artifact `hero` holds `hero.gif` and `hero.json`, which `node scripts/check-readme-images.mjs --adopt <marketing> --hero <folder>`
// copies unchanged with the pool of the same run. The GIF is never rendered or re-encoded from a local run for the README. The
// UX-P6.3 stills renderer left with the hero it made (UX-P7.14c; the rulings in docs/plans/handoff/P7.14-rulings.md, §1 DO 24 and
// §7 "UX-P7.14c, adopting commit").
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as gifencModule from 'gifenc';
import { PNG } from 'pngjs';

// Node loads gifenc's CommonJS build (its exports under `default`), Vite its ES module build (named exports, `default` the encoder).
const { GIFEncoder, quantize } = typeof gifencModule.quantize === 'function' ? gifencModule : gifencModule.default;

/**
 * The hero's budget, exact in size (the design-advisor's opening ruling Q1, Q2 and Q8; the architecture-advisor's opening DO 24): the
 * whole window at 1280 x 800, 16 to 23 s (inside LST-5's 5 to 24 s), at most 5,000,000 B.
 */
export const HERO_BUDGET = { width: 1280, height: 800, minMs: 16000, maxMs: 23000, maxBytes: 5_000_000 };

/** A channel error above this counts a pixel as visibly off in the frame line. */
const VISIBLE_ERROR = 16;

/** The storyboard a CI render reads: the hero suite's own (UX-P7.14a). Only a local render may name another. */
const DEFAULT_STORYBOARD = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'test', 'ui', 'v2', 'hero', 'storyboard.json');

const sha256 = buffer => createHash('sha256').update(buffer).digest('hex');

/** A refusal: the CLI prints it and exits 1. */
export class HeroError extends Error {}

/**
 * Reads a GIF's own blocks: the logical screen's size, the number of images, the sum of their graphic control delays (in ms) and
 * the loop count of the NETSCAPE2.0 extension (0 is forever, undefined when absent).
 */
export function gifInfo(buffer) {
    const header = buffer.toString('ascii', 0, 6);
    if (header !== 'GIF89a' && header !== 'GIF87a') {
        throw new HeroError('not a GIF');
    }
    const width = buffer.readUInt16LE(6);
    const height = buffer.readUInt16LE(8);
    const packed = buffer[10];
    let offset = 13 + ((packed & 0x80) !== 0 ? 3 * (1 << ((packed & 0x07) + 1)) : 0);
    let frames = 0;
    let durationMs = 0;
    let loop;
    const skipSubBlocks = () => {
        while (offset < buffer.length && buffer[offset] !== 0) {
            offset += buffer[offset] + 1;
        }
        offset += 1;
    };
    while (offset < buffer.length) {
        const introducer = buffer[offset];
        if (introducer === 0x3b) {
            return { width, height, frames, durationMs, loop, bytes: buffer.length };
        }
        if (introducer === 0x21) {
            const label = buffer[offset + 1];
            if (label === 0xf9) {
                durationMs += buffer.readUInt16LE(offset + 4) * 10;
            } else if (label === 0xff && buffer.toString('ascii', offset + 3, offset + 14) === 'NETSCAPE2.0') {
                loop = buffer.readUInt16LE(offset + 16);
            }
            offset += 2;
            skipSubBlocks();
        } else if (introducer === 0x2c) {
            const local = buffer[offset + 9];
            offset += 10 + ((local & 0x80) !== 0 ? 3 * (1 << ((local & 0x07) + 1)) : 0);
            offset += 1; // the LZW minimum code size
            skipSubBlocks();
            frames += 1;
        } else {
            throw new HeroError(`unexpected block 0x${introducer.toString(16)} at byte ${offset}`);
        }
    }
    throw new HeroError('the GIF has no trailer');
}

const hex = ([r, g, b]) => `#${[r, g, b].map(value => value.toString(16).padStart(2, '0')).join('')}`;

// ---------------------------------------------------------------------------------------------------------------------------------
// The recording path (UX-P7.14; the rulings of 2026-12-18 in docs/plans/handoff/P7.14-rulings.md, §5 R5 as corrected by §6, §7 and
// §8). A recording is `<dir>/frames.json` and the frames it names under `<dir>/frames/`: the whole VS Code window at 1280 x 800, shot
// by the hero suite (UX-P7.14a) one frame per driven step and in real time while the product answers. `frames.json` holds raw facts
// only, never a delay:
//
//   { run, commit, dpr, theme, vscode, chromium, platform, width, height,
//     frames:  [{ file, t, segment, x, y }],        file under frames/, t one monotonic clock in ms, the pointer's position
//     waits:   [{ segment, inputAt, outcomeAt }],    when the input that a wait answers returned, and when its outcome held
//     presses: [{ segment, at }],                   when a click returned
//     probes:  [{ name, x, y }] }                   points of frame 1: sidebar-bg, list-bg, details-bg, titlebar-bg
//
// The storyboard (`src/test/ui/v2/hero/storyboard.json`, which the suite reads too) lists the segments in order:
//
//   { segments: [{ name, kind: 'move' }, { name, kind: 'press', prePressMs }, { name, kind: 'type', text, keyMs },
//                { name, kind: 'hold', delayMs, floorMs }, { name, kind: 'wait', class: 'load' | 'install' | 'update-all' }] }
//
// This script assigns every delay. A move, a press, typed keys and a hold play on the walk's own clock; a wait plays its real shots
// over one factor for the whole wait. The encoding: one global palette of 255 colours, index 255 transparent, no dithering; its
// first entries are the colours of the four probed surfaces of frame 1, kept exact, and gifenc's quantizer fills the rest from frame
// 1 and every later frame's changed pixels; every pixel maps to its exact nearest entry by squared RGB distance (never through
// gifenc's 5-bit bins, which put #181818 and #1f1f1f in one); frame 1 full, every later frame full-size with its unchanged pixels
// transparent and disposal 1; equal consecutive frames merged inside one segment, never across a boundary; one frame decoded at a
// time (the encoding rulings of 2026-12-19 in docs/plans/handoff/P7.14.md).
//
// The script refuses a recording (rulings §7 "F9 as it now reads", §8, and the rulings of 2026-12-19) when:
//  1. its segments differ from the storyboard's in name, kind, wait class or order;
//  2. `t` does not increase from frame to frame;
//  3. a storyboard value is outside its range (pre-press 140 to 200, key 100 to 150, a hold under its floor or over 3000), or a
//     press is without its pause (after a move with `prePressMs`, or after a hold of at least 140 ms);
//  4. a `move` has no pointer change, or a frame count other than the formula's for its recorded distance (one frame under 8 px),
//     or, between a `load` wait and an `install` or `update-all` wait, more than 10 frames (400 ms);
//  5. a `type` has a frame count other than its text's length, or a pointer change;
//  6. a `press` has a frame count other than one; its frame's pointer differs from the frame before it; its frame's `t` is before
//     the press's `at`; or it is not followed by a `wait` of class `load` whose `inputAt` equals that `at`;
//  7. a `hold` has more than one frame, or a pointer change;
//  8. a `wait` has a pointer change, lacks `inputAt` or `outcomeAt`, has a frame before `inputAt`, or ends on a frame that is not the
//     first at or after `outcomeAt`; or an `install` or `update-all` wait that follows a press, its `load` wait (and optionally one
//     move) has an `inputAt` other than that press's `at`;
//  9. a `wait` needs more than its class's speed (`too slow`), or plays a gap above 250 ms: the gap from the frame before it to its
//     first shot, or a delay it assigns once its dropped samples are gone, before equal frames merge;
// 10. a frame is missing or is not 1280 x 800; the run, commit or DPR rules fail; or a probe is missing, twice, unknown, not an
//     integer, out of the frame, or its 3x3 neighbourhood in frame 1 leaves the frame or is not one exact colour.

/** Every range and cap the timing holds (rulings §3 P2 and P3, §5 R5, §6 R5 and R7, §7 R5, §8). */
export const HERO_TIMING = {
    frameMs: 40,
    maxDelayMs: 3000,
    stepMs: 10,
    move: { baseMs: 180, msPerPx: 0.7, minMs: 180, maxMs: 650, onePx: 8 },
    prePress: { minMs: 140, maxMs: 200 },
    key: { minMs: 100, maxMs: 150 },
    hold: { maxMs: 3000 },
    firstHold: { minMs: 800, maxMs: 1200 },
    endHold: { minMs: 1800, maxMs: 2500 },
    waits: { load: { maxPlayedMs: 1500, maxSpeed: 4 }, install: { maxPlayedMs: 1200, maxSpeed: 8 }, 'update-all': { maxPlayedMs: 3000, maxSpeed: 8 } },
    maxPlayedGapMs: 250,
    moveOffFrames: 10,
};

/** The wait classes of an operation, which answer the press before their load wait. */
const OPERATION_WAITS = new Set(['install', 'update-all']);

/** The palette sample's ceiling (frame 1 and every later frame's changed pixels, RGBA). */
export const PALETTE_SAMPLE_MAX_BYTES = 256 * 1024 * 1024;

/** The index every delta frame leaves transparent; the palette's 255 colours are 0 to 254. */
export const TRANSPARENT_INDEX = 255;

/** The four points of frame 1 whose colours must stay apart after the palette. */
const SURFACE_PROBES = [['sidebar-bg', 'side bar'], ['list-bg', 'list'], ['details-bg', 'details'], ['titlebar-bg', 'title bar']];

const STEP_KINDS = new Set(['move', 'press', 'type', 'hold']);
const KINDS = new Set([...STEP_KINDS, 'wait']);
const isNumber = value => typeof value === 'number' && Number.isFinite(value);
const onStep = value => Number.isInteger(value) && value % HERO_TIMING.stepMs === 0;
const pad2 = n => String(n).padStart(2, '0');
const roundStep = ms => Math.round(ms / HERO_TIMING.stepMs) * HERO_TIMING.stepMs;
const samePointer = (a, b) => a.x === b.x && a.y === b.y;

/** A move's designed duration for a distance in px, before the 40 ms frames: 180 + 0.7 x px, clamped to 180..650, a multiple of 40. */
export function moveFrames(distance) {
    const { baseMs, msPerPx, minMs, maxMs, onePx } = HERO_TIMING.move;
    if (distance < onePx) {
        return 1;
    }
    const designed = Math.min(maxMs, Math.max(minMs, baseMs + msPerPx * distance));
    return Math.round(designed / HERO_TIMING.frameMs);
}

/** Refuses a storyboard that is not a list of named segments of the five kinds. */
function readStoryboard(storyboard) {
    const segments = storyboard?.segments;
    if (!Array.isArray(segments) || segments.length === 0) {
        throw new HeroError('storyboard: no segments');
    }
    const names = new Set();
    for (const segment of segments) {
        if (typeof segment?.name !== 'string' || segment.name === '' || names.has(segment.name)) {
            throw new HeroError(`storyboard: a segment named ${JSON.stringify(segment?.name)} (each name once)`);
        }
        names.add(segment.name);
        if (!KINDS.has(segment.kind)) {
            throw new HeroError(`storyboard: ${segment.name} has kind ${JSON.stringify(segment.kind)}`);
        }
        if (segment.kind === 'wait' && !(segment.class in HERO_TIMING.waits)) {
            throw new HeroError(`storyboard: ${segment.name} has wait class ${JSON.stringify(segment.class)}`);
        }
        if (segment.kind === 'type' && (typeof segment.text !== 'string' || segment.text === '')) {
            throw new HeroError(`storyboard: ${segment.name} types no text`);
        }
    }
    if (segments[0].kind !== 'hold' || segments.at(-1).kind !== 'hold') {
        throw new HeroError('storyboard: the walk starts with frame 1\'s hold and ends with the end hold');
    }
    return segments;
}

/** Refusal 3: a storyboard value outside its range, or a press without its pause. */
function checkStoryboardValues(segments) {
    const refuse = (segment, what) => {
        throw new HeroError(`${segment.name}: ${what} (refusal 3, a storyboard value outside its range)`);
    };
    const refusePause = (segment, what) => {
        throw new HeroError(`${segment.name}: ${what} (refusal 3, a press without its pause: after a move with prePressMs, or after a hold of at least ${HERO_TIMING.prePress.minMs} ms)`);
    };
    segments.forEach((segment, index) => {
        const previous = segments[index - 1];
        if (segment.kind === 'press' && previous?.kind === 'move') {
            const { minMs, maxMs } = HERO_TIMING.prePress;
            if (!onStep(segment.prePressMs) || segment.prePressMs < minMs || segment.prePressMs > maxMs) {
                refuse(segment, `a pre-press delay of ${segment.prePressMs} ms (a multiple of ${HERO_TIMING.stepMs} from ${minMs} to ${maxMs})`);
            }
        } else if (segment.kind === 'press' && previous?.kind === 'hold') {
            if (segment.prePressMs !== undefined) {
                refusePause(segment, `a pre-press delay of ${segment.prePressMs} ms after a hold, which plays none`);
            }
            if (!(previous.delayMs >= HERO_TIMING.prePress.minMs)) {
                refusePause(segment, `a press after a hold of ${previous.delayMs} ms`);
            }
        } else if (segment.kind === 'press') {
            refusePause(segment, `a press after ${previous === undefined ? 'nothing' : `a ${previous.kind}`}`);
        }
        if (segment.kind === 'type') {
            const { minMs, maxMs } = HERO_TIMING.key;
            if (!onStep(segment.keyMs) || segment.keyMs < minMs || segment.keyMs > maxMs) {
                refuse(segment, `a key delay of ${segment.keyMs} ms (a multiple of ${HERO_TIMING.stepMs} from ${minMs} to ${maxMs})`);
            }
        }
        if (segment.kind === 'hold') {
            const range = index === 0 ? HERO_TIMING.firstHold : index === segments.length - 1 ? HERO_TIMING.endHold : { minMs: 0, maxMs: HERO_TIMING.hold.maxMs };
            if (!onStep(segment.floorMs) || segment.floorMs < HERO_TIMING.frameMs) {
                refuse(segment, `a floor of ${segment.floorMs} ms`);
            }
            if (!onStep(segment.delayMs) || segment.delayMs < segment.floorMs || segment.delayMs < range.minMs || segment.delayMs > Math.min(range.maxMs, HERO_TIMING.hold.maxMs)) {
                refuse(segment, `a hold of ${segment.delayMs} ms (its floor ${segment.floorMs}, ${range.minMs} to ${Math.min(range.maxMs, HERO_TIMING.hold.maxMs)})`);
            }
        }
    });
}

/**
 * The timing of a recording against its storyboard (rulings §7 "F9 as it now reads", with refusal 6 as §8 words it). Returns one
 * entry per frame of the recording with its assigned or played delay (0 for a sample a wait drops), one summary per segment and the
 * total. Every step and wait bound is judged here, on these values, before equal frames merge.
 */
export function heroTiming(storyboard, recording) {
    const segments = readStoryboard(storyboard);
    const frames = recording?.frames;
    if (!Array.isArray(frames) || frames.length === 0) {
        throw new HeroError('frames.json: no frames');
    }

    // Refusal 1: the recording's segments, in the order its frames run, are the storyboard's.
    const runs = [];
    frames.forEach((frame, index) => {
        if (runs.length === 0 || runs.at(-1).name !== frame.segment) {
            runs.push({ name: frame.segment, first: index, last: index });
        } else {
            runs.at(-1).last = index;
        }
    });
    const recorded = runs.map(run => run.name);
    const expected = segments.map(segment => segment.name);
    if (recorded.length !== expected.length || recorded.some((name, index) => name !== expected[index])) {
        throw new HeroError(`the recording's segments ${recorded.join(', ')} differ from the storyboard's ${expected.join(', ')} (refusal 1)`);
    }
    const waits = new Map((recording.waits ?? []).map(wait => [wait.segment, wait]));
    const presses = new Map((recording.presses ?? []).map(press => [press.segment, press]));
    for (const [name, kind] of [...[...waits.keys()].map(name => [name, 'wait']), ...[...presses.keys()].map(name => [name, 'press'])]) {
        const segment = segments.find(candidate => candidate.name === name);
        if (segment?.kind !== kind) {
            throw new HeroError(`frames.json names ${name} a ${kind}, the storyboard ${segment ? `a ${segment.kind}` : 'no such segment'} (refusal 1)`);
        }
    }

    // Refusal 2: one clock that only moves forward.
    frames.forEach((frame, index) => {
        if (!isNumber(frame.t) || (index > 0 && frame.t <= frames[index - 1].t)) {
            throw new HeroError(`frame ${index + 1} (${frame.file}): t ${frame.t} does not increase (refusal 2)`);
        }
    });

    checkStoryboardValues(segments);

    // The press an operation wait answers: the one before its load wait, with at most one move between that wait and this one.
    const pressAnswered = index => {
        if (!OPERATION_WAITS.has(segments[index].class)) {
            return undefined;
        }
        let at = index - 1;
        if (segments[at]?.kind === 'move') {
            at -= 1;
        }
        const load = segments[at];
        const press = segments[at - 1];
        if (load?.kind !== 'wait' || load.class !== 'load' || press?.kind !== 'press') {
            return undefined;
        }
        return { segment: press.name, at: presses.get(press.name)?.at };
    };

    const delays = new Array(frames.length).fill(0);
    const summaries = [];
    segments.forEach((segment, index) => {
        const { first, last } = runs[index];
        const own = frames.slice(first, last + 1);
        const before = frames[first - 1];
        const next = segments[index + 1];
        const shotMs = before === undefined ? own.at(-1).t - own[0].t : own.at(-1).t - before.t;
        const refuse = (number, what) => {
            throw new HeroError(`${segment.name}: ${what} (refusal ${number})`);
        };
        const still = (number, from) => {
            const moved = own.find(frame => !samePointer(frame, from));
            if (moved !== undefined) {
                refuse(number, `the pointer moves to ${moved.x},${moved.y} in ${moved.file}`);
            }
        };
        const summary = { index: index + 1, name: segment.name, kind: segment.kind, frames: own.length, shotMs };

        if (segment.kind === 'move') {
            if (before === undefined || samePointer(own.at(-1), before)) {
                refuse(4, 'no pointer change');
            }
            const distance = Math.hypot(own.at(-1).x - before.x, own.at(-1).y - before.y);
            const count = moveFrames(distance);
            if (own.length !== count) {
                refuse(4, `${own.length} frames for ${distance.toFixed(1)} px (the formula gives ${count})`);
            }
            const previousSegment = segments[index - 1];
            if (previousSegment?.kind === 'wait' && previousSegment.class === 'load' && next?.kind === 'wait' && OPERATION_WAITS.has(next.class)
                && own.length > HERO_TIMING.moveOffFrames) {
                refuse(4, `${own.length} frames between a load wait and an ${next.class} wait (at most ${HERO_TIMING.moveOffFrames}, ${HERO_TIMING.moveOffFrames * HERO_TIMING.frameMs} ms)`);
            }
            own.forEach((_, offset) => {
                delays[first + offset] = HERO_TIMING.frameMs;
            });
            if (next?.kind === 'press') {
                delays[last] = next.prePressMs;
            }
            summary.distance = distance;
        } else if (segment.kind === 'press') {
            const press = presses.get(segment.name);
            const wait = next?.kind === 'wait' ? waits.get(next.name) : undefined;
            if (own.length !== 1) {
                refuse(6, `${own.length} frames (a press has one)`);
            }
            if (before === undefined || !samePointer(own[0], before)) {
                refuse(6, 'its frame\'s pointer differs from the frame before it');
            }
            if (!isNumber(press?.at) || own[0].t < press.at) {
                refuse(6, `its frame's t ${own[0].t} is before the press's at ${press?.at}`);
            }
            if (next?.kind !== 'wait' || next.class !== 'load' || wait?.inputAt !== press.at) {
                refuse(6, 'it is not followed by a wait of class load whose inputAt equals its at');
            }
            delays[first] = HERO_TIMING.frameMs;
        } else if (segment.kind === 'type') {
            const length = [...segment.text].length;
            if (own.length !== length) {
                refuse(5, `${own.length} frames for ${length} keys`);
            }
            still(5, before ?? own[0]);
            own.forEach((_, offset) => {
                delays[first + offset] = segment.keyMs;
            });
        } else if (segment.kind === 'hold') {
            if (own.length !== 1) {
                refuse(7, `${own.length} frames (a hold has one)`);
            }
            still(7, before ?? own[0]);
            delays[first] = segment.delayMs;
        } else {
            const wait = waits.get(segment.name);
            still(8, before ?? own[0]);
            if (!isNumber(wait?.inputAt) || !isNumber(wait?.outcomeAt)) {
                refuse(8, 'no inputAt or outcomeAt');
            }
            const early = own.find(frame => frame.t < wait.inputAt);
            if (early !== undefined) {
                refuse(8, `${early.file} at ${early.t}, before inputAt ${wait.inputAt}`);
            }
            if (own.at(-1).t < wait.outcomeAt || (own.length > 1 && own.at(-2).t >= wait.outcomeAt)) {
                refuse(8, `it ends on ${own.at(-1).file}, not the first frame at or after outcomeAt ${wait.outcomeAt}`);
            }
            const answered = pressAnswered(index);
            if (answered !== undefined && wait.inputAt !== answered.at) {
                refuse(8, `inputAt ${wait.inputAt} is not the at ${answered.at} of ${answered.segment}, the press its load wait answers`);
            }
            const { maxPlayedMs, maxSpeed } = HERO_TIMING.waits[segment.class];
            const span = own.at(-1).t - own[0].t;
            const speed = Math.max(1, span / (maxPlayedMs - HERO_TIMING.frameMs));
            const realMs = own.at(-1).t - wait.inputAt;
            if (speed > maxSpeed) {
                refuse(9, `too slow: ${Math.round(realMs)} ms real needs a speed of ${speed.toFixed(2)} (at most ${maxSpeed} for ${segment.class})`);
            }
            const gaps = own.map((frame, offset) => frame.t - (offset === 0 ? (before ?? frame).t : own[offset - 1].t));
            const longestGap = Math.max(...gaps);
            // Played times from the wait's first shot; a sample less than one 40 ms frame after the last kept one is dropped, evenly
            // by construction, and the segment's last frame is never dropped.
            const played = own.map(frame => (frame.t - own[0].t) / speed);
            const kept = [0];
            for (let offset = 1; offset < own.length; offset++) {
                if (played[offset] - played[kept.at(-1)] >= HERO_TIMING.frameMs) {
                    kept.push(offset);
                }
            }
            if (kept.at(-1) !== own.length - 1) {
                kept[kept.length - 1] = own.length - 1;
            }
            // What plays: the gap from the frame before the wait to its first shot, then every delay the kept samples assign.
            let longestPlayed = { playedMs: gaps[0] / speed, realMs: gaps[0] };
            kept.forEach((offset, position) => {
                const following = kept[position + 1];
                delays[first + offset] = following === undefined ? HERO_TIMING.frameMs : roundStep(played[following]) - roundStep(played[offset]);
                if (following !== undefined && delays[first + offset] > longestPlayed.playedMs) {
                    longestPlayed = { playedMs: delays[first + offset], realMs: own[following].t - own[offset].t };
                }
            });
            if (longestPlayed.playedMs > HERO_TIMING.maxPlayedGapMs) {
                refuse(9, `a played gap of ${Math.round(longestPlayed.playedMs)} ms (${Math.round(longestPlayed.realMs)} ms real at speed ${speed.toFixed(2)}, at most ${HERO_TIMING.maxPlayedGapMs})`);
            }
            Object.assign(summary, { realMs, speed, longestGapMs: longestGap, longestPlayedMs: longestPlayed.playedMs });
        }
        summary.playedMs = delays.slice(first, last + 1).reduce((sum, delay) => sum + delay, 0);
        summaries.push(summary);
    });

    return {
        frames: frames.map((frame, index) => ({ file: frame.file, segment: frame.segment, delayMs: delays[index] })),
        segments: summaries,
        totalMs: delays.reduce((sum, delay) => sum + delay, 0),
    };
}

/** The number of entries of a GIF's global colour table, 0 when it has none. */
export function gifPaletteSize(buffer) {
    return (buffer[10] & 0x80) !== 0 ? 1 << ((buffer[10] & 0x07) + 1) : 0;
}

/** Why a GIF's own blocks lie outside `HERO_BUDGET` (its size exact, its duration, its bytes), in that order; none when inside. */
export function budgetReasons(info) {
    const reasons = [];
    if (info.width !== HERO_BUDGET.width || info.height !== HERO_BUDGET.height) {
        reasons.push(`${HERO_BUDGET.width}x${HERO_BUDGET.height}`);
    }
    if (info.durationMs < HERO_BUDGET.minMs || info.durationMs > HERO_BUDGET.maxMs) {
        reasons.push(`${HERO_BUDGET.minMs} to ${HERO_BUDGET.maxMs} ms`);
    }
    if (info.bytes > HERO_BUDGET.maxBytes) {
        reasons.push(`at most ${HERO_BUDGET.maxBytes} B`);
    }
    return reasons;
}

/** The last line of a render and the line of `--info`: the GIF's own facts and its verdict (a local render is never judged). */
export function heroLine(info, paletteSize, reasons, local = false) {
    const verdict = local ? ', local, not judged' : reasons.length === 0 ? ', inside the budget' : `, OUTSIDE the budget (${reasons.join(', ')})`;
    return `[hero] ${info.width}x${info.height}, ${info.frames} frames, ${info.durationMs} ms, ${info.bytes} B, palette ${paletteSize}, loop ${info.loop === 0 ? 'forever' : String(info.loop)}${verdict}`;
}

/**
 * `--info` (UX-P7.14c): a GIF read back from its own blocks and judged against `HERO_BUDGET` alone, so the committed hero's line equals
 * the last line of the render that made it; the render's own checks (composite, surfaces) need the frames and are not read here.
 */
export function infoLine(buffer) {
    const info = gifInfo(buffer);
    const reasons = budgetReasons(info);
    return { line: heroLine(info, gifPaletteSize(buffer), reasons), inside: reasons.length === 0, info };
}

/**
 * The surfaces line: every pair of probes whose colours differ before the palette must differ after it, read from frame 1's index
 * buffer. `probes` are `readProbes`' (name, label, pixel, colour); `pins` the pinned colours as hex.
 */
export function surfacesLine(probes, palette, firstIndexed, pins) {
    const surfaces = probes.map(probe => ({ ...probe, mapped: hex(palette[firstIndexed[probe.pixel]]) }));
    const merged = [];
    surfaces.forEach((a, i) => surfaces.slice(i + 1).forEach(b => {
        if (a.colour !== b.colour && a.mapped === b.mapped) {
            merged.push(`${a.name} and ${b.name} ${a.mapped}`);
        }
    }));
    const distinct = merged.length === 0;
    return { line: `[hero] surfaces distinct: ${surfaces.map(surface => surface.label).join(', ')} ${distinct ? `yes (pinned ${pins.join(', ')})` : `no (${merged.join('; ')})`}`, distinct };
}

/** A segment's line (rulings §3 P2 as §5 R7 orders it). */
function segmentLine(summary) {
    const head = `[hero] segment ${pad2(summary.index)} ${summary.name}`;
    if (summary.kind === 'wait') {
        return `${head} wait: real ${Math.round(summary.realMs)} ms, played ${summary.playedMs} ms, speed ${summary.speed.toFixed(2)}, frames ${summary.frames}, longest real gap ${Math.round(summary.longestGapMs)} ms, longest played ${Math.round(summary.longestPlayedMs)} ms`;
    }
    return `${head} step ${summary.kind}: assigned ${summary.playedMs} ms, frames ${summary.frames}, shot ${Math.round(summary.shotMs)} ms${summary.kind === 'move' ? `, distance ${Math.round(summary.distance)} px` : ''}`;
}

/** Each image's graphic control block: its delay (ms), disposal, transparency flag and transparent index, in order. */
export function gifFrames(buffer) {
    const header = buffer.toString('ascii', 0, 6);
    if (header !== 'GIF89a' && header !== 'GIF87a') {
        throw new HeroError('not a GIF');
    }
    const packed = buffer[10];
    let offset = 13 + ((packed & 0x80) !== 0 ? 3 * (1 << ((packed & 0x07) + 1)) : 0);
    const frames = [];
    let control;
    const skipSubBlocks = () => {
        while (offset < buffer.length && buffer[offset] !== 0) {
            offset += buffer[offset] + 1;
        }
        offset += 1;
    };
    while (offset < buffer.length) {
        const introducer = buffer[offset];
        if (introducer === 0x3b) {
            return frames;
        }
        if (introducer === 0x21) {
            if (buffer[offset + 1] === 0xf9) {
                const fields = buffer[offset + 3];
                control = { delayMs: buffer.readUInt16LE(offset + 4) * 10, disposal: (fields >> 2) & 0x07, transparent: (fields & 0x01) !== 0, transparentIndex: buffer[offset + 6] };
            }
            offset += 2;
            skipSubBlocks();
        } else if (introducer === 0x2c) {
            const local = buffer[offset + 9];
            offset += 10 + ((local & 0x80) !== 0 ? 3 * (1 << ((local & 0x07) + 1)) : 0);
            offset += 1;
            skipSubBlocks();
            frames.push(control ?? { delayMs: 0, disposal: 0, transparent: false, transparentIndex: 0 });
            control = undefined;
        } else {
            throw new HeroError(`unexpected block 0x${introducer.toString(16)} at byte ${offset}`);
        }
    }
    throw new HeroError('the GIF has no trailer');
}

/** The full-size delta of `indexed` over the composed `canvas`: unchanged pixels become the transparent index. */
export function deltaFrame(canvas, indexed) {
    const delta = new Uint8Array(indexed.length);
    let changed = 0;
    for (let i = 0; i < indexed.length; i++) {
        if (indexed[i] === canvas[i]) {
            delta[i] = TRANSPARENT_INDEX;
        } else {
            delta[i] = indexed[i];
            changed += 1;
        }
    }
    return { delta, changed };
}

/** Composes a delta frame over the canvas in place, as a decoder does under disposal 1. */
export function composeFrame(canvas, delta) {
    for (let i = 0; i < delta.length; i++) {
        if (delta[i] !== TRANSPARENT_INDEX) {
            canvas[i] = delta[i];
        }
    }
    return canvas;
}

const equalBytes = (a, b) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));

/**
 * Maps RGBA pixels to their nearest palette entry by squared RGB distance, cached per 24-bit colour. With `stats`, it also reads each
 * pixel's largest channel error against its entry (cached per colour in `stats.errors`) into `stats.maxError` and `stats.over`.
 */
export function mapExact(rgba, palette, cache = new Int16Array(1 << 24).fill(-1), stats = undefined) {
    const indexed = new Uint8Array(rgba.length / 4);
    const errors = stats?.errors;
    let maxError = 0;
    let over = 0;
    for (let pixel = 0; pixel < indexed.length; pixel++) {
        const i = pixel * 4;
        const key = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
        let index = cache[key];
        if (index < 0) {
            let best = Infinity;
            for (let k = 0; k < palette.length; k++) {
                const dr = rgba[i] - palette[k][0];
                const dg = rgba[i + 1] - palette[k][1];
                const db = rgba[i + 2] - palette[k][2];
                const distance = dr * dr + dg * dg + db * db;
                if (distance < best) {
                    best = distance;
                    index = k;
                }
            }
            cache[key] = index;
            if (errors !== undefined) {
                const colour = palette[index];
                errors[key] = Math.max(Math.abs(rgba[i] - colour[0]), Math.abs(rgba[i + 1] - colour[1]), Math.abs(rgba[i + 2] - colour[2]));
            }
        }
        indexed[pixel] = index;
        if (errors !== undefined) {
            const error = errors[key];
            if (error > maxError) {
                maxError = error;
            }
            if (error > VISIBLE_ERROR) {
                over += 1;
            }
        }
    }
    if (stats !== undefined) {
        Object.assign(stats, { maxError, over });
    }
    return indexed;
}

/** Decodes one frame of a recording and refuses what refusal 10 rules out. */
function readRecordedFrame(dir, file) {
    const framesDir = path.resolve(dir, 'frames');
    const resolved = path.resolve(dir, typeof file === 'string' ? file : '');
    if (typeof file !== 'string' || !resolved.startsWith(framesDir + path.sep) || !existsSync(resolved)) {
        throw new HeroError(`${file}: no such frame under frames/ (refusal 10)`);
    }
    const buffer = readFileSync(resolved);
    const png = PNG.sync.read(buffer);
    if (png.width !== HERO_BUDGET.width || png.height !== HERO_BUDGET.height) {
        throw new HeroError(`${file}: ${png.width}x${png.height}, not ${HERO_BUDGET.width}x${HERO_BUDGET.height} (refusal 10)`);
    }
    // gifenc reads the pixels through a Uint32Array over the whole buffer: hand it one of its own.
    return { rgba: new Uint8Array(png.data), sha256: sha256(buffer) };
}

/**
 * Refusal 10 for the probes: the four names each once, integer points whose 3x3 neighbourhood lies inside the frame and is one exact
 * colour in frame 1. Returns the probes in SURFACE_PROBES order with their colours, and the pins (those colours deduplicated, in that
 * order; the encoding rulings of 2026-12-19).
 */
function readProbes(probes, frame1) {
    const { width, height } = HERO_BUDGET;
    if (!Array.isArray(probes)) {
        throw new HeroError('frames.json: the probes are missing (refusal 10)');
    }
    const known = new Map(SURFACE_PROBES);
    const byName = new Map();
    for (const probe of probes) {
        if (!known.has(probe?.name)) {
            throw new HeroError(`frames.json: a probe named ${JSON.stringify(probe?.name)} (refusal 10)`);
        }
        if (byName.has(probe.name)) {
            throw new HeroError(`frames.json: probe ${probe.name} twice (refusal 10)`);
        }
        byName.set(probe.name, probe);
    }
    const read = SURFACE_PROBES.map(([name, label]) => {
        const probe = byName.get(name);
        if (probe === undefined) {
            throw new HeroError(`frames.json: probe ${name} is missing (refusal 10)`);
        }
        const { x, y } = probe;
        if (!Number.isInteger(x) || !Number.isInteger(y)) {
            throw new HeroError(`frames.json: probe ${name} at ${x},${y}, not integers (refusal 10)`);
        }
        if (x < 0 || y < 0 || x >= width || y >= height) {
            throw new HeroError(`frames.json: probe ${name} at ${x},${y}, outside ${width}x${height} (refusal 10)`);
        }
        if (x < 1 || y < 1 || x > width - 2 || y > height - 2) {
            throw new HeroError(`frames.json: probe ${name} at ${x},${y}, its 3x3 neighbourhood leaves the frame (refusal 10)`);
        }
        const colourAt = (px, py) => {
            const i = (py * width + px) * 4;
            return hex([frame1[i], frame1[i + 1], frame1[i + 2]]);
        };
        const colour = colourAt(x, y);
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const other = colourAt(x + dx, y + dy);
                if (other !== colour) {
                    throw new HeroError(`frames.json: probe ${name} at ${x},${y}: its 3x3 neighbourhood in frame 1 holds ${colour} and ${other}, not one colour (refusal 10)`);
                }
            }
        }
        const i = (y * width + x) * 4;
        return { name, label, pixel: y * width + x, colour, rgb: [frame1[i], frame1[i + 1], frame1[i + 2]] };
    });
    const pins = [];
    for (const probe of read) {
        if (!pins.some(pin => hex(pin) === probe.colour)) {
            pins.push(probe.rgb);
        }
    }
    return { probes: read, pins };
}

/**
 * Renders the recording in `dir` into `out` against the storyboard and writes `hero.json` beside it. Returns the lines it prints and
 * whether the GIF is inside the budget (a `local` render is never judged). `onFrame` is handed each index buffer given to the encoder,
 * and with the first the palette table written.
 *
 * @param {string} dir
 * @param {string} out
 * @param {{ local?: boolean, storyboard?: string, maxSampleBytes?: number,
 *           onFrame?: (delta: Uint8Array, facts: { first: boolean, delayMs: number, palette?: number[][] }) => void }} [options]
 */
export function renderRecording(dir, out, { local = false, storyboard: storyboardPath = DEFAULT_STORYBOARD, maxSampleBytes = PALETTE_SAMPLE_MAX_BYTES, onFrame } = {}) {
    const started = performance.now();
    let peakRss = process.memoryUsage().rss;
    const sampleRss = () => {
        peakRss = Math.max(peakRss, process.memoryUsage().rss);
    };
    const recordingPath = path.join(dir, 'frames.json');
    if (!existsSync(recordingPath)) {
        throw new HeroError(`${recordingPath}: no such file`);
    }
    if (!existsSync(storyboardPath)) {
        throw new HeroError(`${storyboardPath}: no storyboard`);
    }
    const recording = JSON.parse(readFileSync(recordingPath, 'utf8'));
    const storyboardBytes = readFileSync(storyboardPath);
    const storyboard = JSON.parse(storyboardBytes.toString('utf8'));
    const { width, height } = HERO_BUDGET;
    if (recording.width !== width || recording.height !== height) {
        throw new HeroError(`frames.json: ${recording.width}x${recording.height}, not ${width}x${height} (refusal 10)`);
    }
    if (!local) {
        if (recording.run === 'local' || recording.run === undefined) {
            throw new HeroError(`frames.json: run ${recording.run} (render a local run with --local, never for the README) (refusal 10)`);
        }
        if (recording.dpr !== 1) {
            throw new HeroError(`frames.json: DPR ${recording.dpr} (a CI frame is DPR 1) (refusal 10)`);
        }
        if (typeof recording.commit !== 'string' || recording.commit === '') {
            throw new HeroError('frames.json: no commit (refusal 10)');
        }
    }
    const timing = heroTiming(storyboard, recording);
    const shown = timing.frames.filter(frame => frame.delayMs > 0);

    // The probes and the pins, read once from frame 1 before pass 1 (a hold, so never a dropped sample).
    const frame1 = readRecordedFrame(dir, timing.frames[0].file);
    const { probes, pins } = readProbes(recording.probes, frame1.rgba);
    if (pins.length > SURFACE_PROBES.length) {
        throw new HeroError(`${pins.length} pins, more than the ${SURFACE_PROBES.length} probes`);
    }

    // Pass 1: the palette sample, frame 1 whole and every later frame's changed pixels.
    const chunks = [];
    let sampleBytes = 0;
    let previous;
    const digests = [];
    for (const [position, frame] of timing.frames.entries()) {
        const { rgba, sha256: digest } = position === 0 ? frame1 : readRecordedFrame(dir, frame.file);
        digests.push(digest);
        if (frame.delayMs === 0) {
            continue;
        }
        let chunk;
        if (previous === undefined) {
            chunk = rgba;
        } else {
            const current32 = new Uint32Array(rgba.buffer);
            const previous32 = new Uint32Array(previous.buffer);
            let changed = 0;
            for (let i = 0; i < current32.length; i++) {
                if (current32[i] !== previous32[i]) {
                    changed += 1;
                }
            }
            chunk = new Uint8Array(changed * 4);
            const chunk32 = new Uint32Array(chunk.buffer);
            for (let i = 0, j = 0; i < current32.length; i++) {
                if (current32[i] !== previous32[i]) {
                    chunk32[j++] = current32[i];
                }
            }
        }
        sampleBytes += chunk.length;
        if (sampleBytes > maxSampleBytes) {
            throw new HeroError(`the palette sample passes ${maxSampleBytes} B at ${frame.file}`);
        }
        chunks.push(chunk);
        previous = rgba;
        sampleRss();
    }
    const sample = new Uint8Array(sampleBytes);
    chunks.reduce((at, chunk) => {
        sample.set(chunk, at);
        return at + chunk.length;
    }, 0);
    chunks.length = 0;
    const quantized = quantize(sample, 255 - pins.length, { format: 'rgb565' });
    const palette = [...pins, ...quantized.filter(colour => !pins.some(pin => pin[0] === colour[0] && pin[1] === colour[1] && pin[2] === colour[2]))];
    if (palette.length > TRANSPARENT_INDEX) {
        throw new HeroError(`a palette of ${palette.length} colours, more than ${TRANSPARENT_INDEX}`);
    }
    const table = [...palette];
    while (table.length < 256) {
        table.push([0, 0, 0]);
    }
    sampleRss();

    // Pass 2: map, delta, compose, merge inside a segment, encode.
    const nearestCache = new Int16Array(1 << 24).fill(-1);
    const errorCache = new Uint8Array(1 << 24);
    const gif = GIFEncoder();
    const pixels = width * height;
    const canvas = new Uint8Array(pixels);
    let pending;
    let written = 0;
    let firstBytes = 0;
    let firstDelay = 0;
    let differing = 0;
    let worst = { position: 0, maxError: 0, over: -1 };
    let maxError = 0;
    let firstIndexed;
    const write = () => {
        const before = gif.bytesView().length;
        const first = written === 0;
        onFrame?.(pending.delta, { first, delayMs: pending.delayMs, ...(first ? { palette: table } : {}) });
        gif.writeFrame(pending.delta, width, height, {
            delay: pending.delayMs, dispose: 1, transparent: !first, transparentIndex: TRANSPARENT_INDEX, ...(first ? { palette: table, repeat: 0 } : {}),
        });
        if (first) {
            firstBytes = gif.bytesView().length - before;
            firstDelay = pending.delayMs;
        }
        written += 1;
    };
    shown.forEach((frame, position) => {
        const { rgba } = position === 0 ? frame1 : readRecordedFrame(dir, frame.file);
        const stats = { errors: errorCache, maxError: 0, over: 0 };
        const indexed = mapExact(rgba, palette, nearestCache, stats);
        if (position === 0 && indexed.includes(TRANSPARENT_INDEX)) {
            throw new HeroError(`frame 1 maps a pixel to index ${TRANSPARENT_INDEX}, the transparent one`);
        }
        const { over } = stats;
        maxError = Math.max(maxError, stats.maxError);
        if (over > worst.over) {
            worst = { position: position + 1, over };
        }
        let delta;
        let changed;
        if (position === 0) {
            delta = indexed;
            changed = pixels;
            firstIndexed = indexed;
        } else {
            ({ delta, changed } = deltaFrame(canvas, indexed));
        }
        composeFrame(canvas, delta);
        if (!equalBytes(canvas, indexed)) {
            differing += 1;
        }
        if (changed === 0 && pending !== undefined && pending.segment === frame.segment) {
            pending.delayMs += frame.delayMs;
        } else {
            if (pending !== undefined) {
                write();
            }
            pending = { delta, delayMs: frame.delayMs, segment: frame.segment };
        }
        sampleRss();
    });
    write();
    gif.finish();
    const buffer = Buffer.from(gif.bytes());
    mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    writeFileSync(out, buffer);

    // Read back from the written file.
    const fileBytes = readFileSync(out);
    const info = gifInfo(fileBytes);
    const controls = gifFrames(fileBytes);
    const fileDelays = controls.map(control => control.delayMs);
    const minDelay = Math.min(...fileDelays);
    const maxDelay = Math.max(...fileDelays);
    if (minDelay < HERO_TIMING.frameMs || maxDelay > HERO_TIMING.maxDelayMs || info.durationMs !== timing.totalMs) {
        throw new HeroError(`the written file holds delays from ${minDelay} to ${maxDelay} ms and ${info.durationMs} ms in all, against ${HERO_TIMING.frameMs} to ${HERO_TIMING.maxDelayMs} and ${timing.totalMs} assigned and played`);
    }
    const deltas = controls.slice(1);
    if (deltas.some(control => control.disposal !== 1 || !control.transparent || control.transparentIndex !== TRANSPARENT_INDEX) || controls[0].transparent) {
        throw new HeroError('the written file\'s frames are not one full frame and delta frames with disposal 1 and transparent index 255');
    }
    const paletteSize = gifPaletteSize(fileBytes);

    // The four surfaces of frame 1, before and after the palette.
    const palettePins = pins.map(hex);
    const surfaces = surfacesLine(probes, palette, firstIndexed, palettePins);

    const lines = timing.segments.map(segmentLine);
    const endHold = timing.segments.at(-1).playedMs;
    const renderMs = Math.round(performance.now() - started);
    sampleRss();
    lines.push(`[hero] delays: min ${minDelay} ms, max ${maxDelay} ms`);
    lines.push(`[hero] frame 1: full, ${firstBytes} B, delay ${firstDelay} ms`);
    lines.push(`[hero] frames: 1 full, ${deltas.length} delta (dispose 1, transparent ${TRANSPARENT_INDEX})`);
    lines.push(`[hero] composite: frames differing from their mapped source ${differing} (as encoded)`);
    lines.push(surfaces.line);
    lines.push(`[hero] colour: max channel error ${maxError}, worst frame ${pad2(worst.position)} with ${worst.over} pixels over ${VISIBLE_ERROR} (${((100 * worst.over) / pixels).toFixed(2)} %)`);
    lines.push(`[hero] end hold ${endHold} ms`);
    lines.push(`[hero] peak rss ${Math.round(peakRss / (1024 * 1024))} MB, render ${renderMs} ms`);

    const reasons = budgetReasons(info);
    if (differing > 0) {
        reasons.push('composite 0');
    }
    if (!surfaces.distinct) {
        reasons.push('surfaces distinct');
    }
    const inside = reasons.length === 0;
    lines.push(heroLine(info, paletteSize, reasons, local));

    const { run, commit, dpr, theme, vscode, chromium, platform } = recording;
    const manifest = {
        run, commit, dpr, theme, vscode, chromium, platform, width: info.width, height: info.height,
        segments: timing.segments.map(summary => ({
            name: summary.name, kind: summary.kind, frames: summary.frames, playedMs: summary.playedMs,
            ...(summary.kind === 'wait' ? { realMs: Math.round(summary.realMs), speed: Number(summary.speed.toFixed(2)) } : {}),
        })),
        shots: timing.frames.length,
        // The sha256 of the frames' lower-case hex sha256 digests joined by '\n', in frames.json order, dropped samples included.
        framesSha256: createHash('sha256').update(digests.join('\n')).digest('hex'),
        storyboardSha256: sha256(storyboardBytes),
        palettePins,
        frames: info.frames, durationMs: info.durationMs, bytes: info.bytes, sha256: sha256(buffer),
    };
    writeFileSync(path.join(path.dirname(path.resolve(out)), `${path.basename(out, '.gif')}.json`), JSON.stringify(manifest, null, 2) + '\n');
    return { lines, inside: local || inside, info, manifest, peakRss, renderMs };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    try {
        if (args[0] === '--info') {
            if (args.length !== 2) {
                throw new HeroError('usage: node scripts/render-hero.mjs --info <file.gif>');
            }
            const { line, inside } = infoLine(readFileSync(args[1]));
            console.log(line);
            process.exit(inside ? 0 : 1);
        }
        if (args.includes('--recording')) {
            const rest = [...args];
            const take = flag => {
                const at = rest.indexOf(flag);
                if (at === -1) {
                    return undefined;
                }
                const [, value] = rest.splice(at, 2);
                return value ?? '';
            };
            const local = rest.includes('--local');
            if (local) {
                rest.splice(rest.indexOf('--local'), 1);
            }
            const dir = take('--recording');
            const storyboard = take('--storyboard');
            if (!dir || rest.length !== 1 || !rest[0].endsWith('.gif') || storyboard === '' || (storyboard !== undefined && !local)) {
                throw new HeroError('usage: node scripts/render-hero.mjs [--local [--storyboard <file.json>]] --recording <dir> <out.gif>');
            }
            const { lines, inside } = renderRecording(dir, rest[0], { local, ...(storyboard === undefined ? {} : { storyboard }) });
            for (const line of lines) {
                console.log(line);
            }
            process.exit(inside ? 0 : 1);
        }
        throw new HeroError('usage: node scripts/render-hero.mjs [--local [--storyboard <file.json>]] --recording <dir> <out.gif> | --info <file.gif>');
    } catch (error) {
        console.error(`[hero] ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
    }
}
