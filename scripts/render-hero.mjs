// Renders the README's hero GIF from the hero walk's frames (UX-P6.3; LST-5, H50, H54, H55):
//
//   node scripts/render-hero.mjs <out.gif> <frame.png>...            renders a CI run's frames, inside the budget or not at all
//   node scripts/render-hero.mjs --local <out.gif> <frame.png>...    renders a local run's frames, printed "local, not judged"
//   node scripts/render-hero.mjs --info <file.gif>                   prints a GIF's size, frame count, duration and bytes
//
// The capture suite's describe "hero (UX-P6.3)" shoots each frame of `HERO_SEQUENCE` (src/test/ui/v2/states.ts) into `hero/` with a
// sidecar `.json` (the run, the commit, the device pixel ratio, the frame's name and its `delayMs`) and runs this script on them; on
// CI it writes `marketing/hero.gif` and `marketing/hero.json`, which `node scripts/check-readme-images.mjs --adopt` copies unchanged.
// The GIF is never rendered or re-encoded from a local run for the README (architecture-advisor follow-up 1 of 2026-12-03).
//
// The encoding (design-advisor opening ruling of 2026-12-03): one global 256-colour palette quantized over every frame (gifenc's
// PnnQuant, rgb565), no dithering, every frame at its own size, never resampled, looped forever, an index buffer equal to the previous
// one merged into the previous frame's delay. Duration, bytes, size and frame count are read back from the written file; the colour
// error is computed from the index buffers handed to the encoder ("as encoded"), since no GIF decoder is installed.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as gifencModule from 'gifenc';
import { PNG } from 'pngjs';

// Node loads gifenc's CommonJS build (its exports under `default`), Vite its ES module build (named exports, `default` the encoder).
const { GIFEncoder, quantize, applyPalette } = typeof gifencModule.quantize === 'function' ? gifencModule : gifencModule.default;

/** The plan row's budget (5 to 24 s, at most 5 MB, written as 5,000,000 bytes) and the README body's width. */
export const HERO_BUDGET = { minMs: 5000, maxMs: 24000, maxBytes: 5_000_000, maxWidth: 882 };

/** A frame's delay: a multiple of the GIF's 10 ms unit, held long enough to read and short enough to keep the hero moving. */
export const FRAME_DELAY = { minMs: 1500, maxMs: 3000, stepMs: 10 };

/** A channel error above this counts a pixel as visibly off in the frame line. */
const VISIBLE_ERROR = 16;

const sha256 = buffer => createHash('sha256').update(buffer).digest('hex');

/** A refusal: the CLI prints it and exits 1. */
export class HeroError extends Error {}

/** The sidecar of a frame: `<frame>.json` beside `<frame>.png`. */
const sidecarOf = frame => frame.replace(/\.png$/, '.json');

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

/** The most frequent colour of a region of an RGBA frame, as `[r, g, b]`. */
function modalColour(data, width, x0, x1, y0, y1) {
    const counts = new Map();
    for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
            const i = (y * width + x) * 4;
            const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }
    }
    let best = 0;
    let bestCount = -1;
    for (const [key, count] of counts) {
        if (count > bestCount) {
            best = key;
            bestCount = count;
        }
    }
    return [(best >> 16) & 0xff, (best >> 8) & 0xff, best & 0xff];
}

const hex = ([r, g, b]) => `#${[r, g, b].map(value => value.toString(16).padStart(2, '0')).join('')}`;

/** Reads the frames and their sidecars and refuses what the budget or the provenance rules out. */
function readFrames(framePaths, local) {
    if (framePaths.length === 0) {
        throw new HeroError('no frame given');
    }
    const frames = framePaths.map(file => {
        if (!existsSync(file)) {
            throw new HeroError(`${file}: no such frame`);
        }
        if (!existsSync(sidecarOf(file))) {
            throw new HeroError(`${file}: no sidecar ${path.basename(sidecarOf(file))}`);
        }
        const sidecar = JSON.parse(readFileSync(sidecarOf(file), 'utf8'));
        const buffer = readFileSync(file);
        const png = PNG.sync.read(buffer);
        return { file, sidecar, png, sha256: sha256(buffer) };
    });
    const [first] = frames;
    for (const frame of frames) {
        const name = path.basename(frame.file);
        const { delayMs, run, commit, dpr } = frame.sidecar;
        if (!Number.isInteger(delayMs) || delayMs % FRAME_DELAY.stepMs !== 0 || delayMs < FRAME_DELAY.minMs || delayMs > FRAME_DELAY.maxMs) {
            throw new HeroError(`${name}: a delay of ${delayMs} ms (a multiple of ${FRAME_DELAY.stepMs} from ${FRAME_DELAY.minMs} to ${FRAME_DELAY.maxMs} is needed)`);
        }
        if (frame.png.width !== first.png.width || frame.png.height !== first.png.height) {
            throw new HeroError(`${name}: ${frame.png.width}x${frame.png.height}, the first frame is ${first.png.width}x${first.png.height}`);
        }
        if (run !== first.sidecar.run || commit !== first.sidecar.commit || dpr !== first.sidecar.dpr) {
            throw new HeroError(`${name}: run ${run}, commit ${commit}, DPR ${dpr}, the first frame's are ${first.sidecar.run}, ${first.sidecar.commit}, ${first.sidecar.dpr}`);
        }
        if (!local) {
            if (run === 'local') {
                throw new HeroError(`${name}: a local run (render it with --local, never for the README)`);
            }
            if (dpr !== 1) {
                throw new HeroError(`${name}: DPR ${dpr} (a CI frame is DPR 1)`);
            }
        }
    }
    if (!local && first.png.width > HERO_BUDGET.maxWidth) {
        throw new HeroError(`${path.basename(first.file)}: ${first.png.width} px wide, above ${HERO_BUDGET.maxWidth}`);
    }
    return frames;
}

/**
 * Renders the frames into `out` and writes `hero.json` beside it. Returns the lines it prints and whether the GIF is inside the
 * budget (`local` renders are never judged).
 */
export function renderHero(framePaths, out, { local = false } = {}) {
    const frames = readFrames(framePaths, local);
    const { width, height } = frames[0].png;
    const all = new Uint8Array(frames.length * width * height * 4);
    frames.forEach((frame, index) => all.set(frame.png.data, index * width * height * 4));
    const palette = quantize(all, 256, { format: 'rgb565' });
    const gif = GIFEncoder();
    const lines = [];
    const encoded = [];
    let previous;
    frames.forEach((frame, index) => {
        const name = frame.sidecar.state ?? path.basename(frame.file, '.png');
        const indexed = applyPalette(frame.png.data, palette, 'rgb565');
        const view = array => Buffer.from(array.buffer, array.byteOffset, array.byteLength);
        if (previous !== undefined && view(indexed).equals(view(previous.indexed))) {
            previous.delayMs += frame.sidecar.delayMs;
            lines.push(`[hero] merged ${name} into the previous frame (${previous.delayMs} ms)`);
            return;
        }
        let maxError = 0;
        let over = 0;
        const data = frame.png.data;
        for (let pixel = 0; pixel < indexed.length; pixel++) {
            const colour = palette[indexed[pixel]];
            const i = pixel * 4;
            const error = Math.max(Math.abs(data[i] - colour[0]), Math.abs(data[i + 1] - colour[1]), Math.abs(data[i + 2] - colour[2]));
            maxError = Math.max(maxError, error);
            if (error > VISIBLE_ERROR) {
                over += 1;
            }
        }
        previous = { name, indexed, delayMs: frame.sidecar.delayMs, maxError, over, position: index + 1 };
        encoded.push(previous);
    });
    encoded.forEach((frame, index) => {
        const before = gif.bytesView().length;
        gif.writeFrame(frame.indexed, width, height, { delay: frame.delayMs, ...(index === 0 ? { palette, repeat: 0 } : {}) });
        const bytes = gif.bytesView().length - before;
        lines.push(`[hero] frame ${String(frame.position).padStart(2, '0')} ${frame.name}: ${bytes} B, delay ${frame.delayMs}, max channel error ${frame.maxError}, pixels over ${VISIBLE_ERROR}: ${frame.over} of ${width * height} (as encoded)`);
    });
    gif.finish();
    const buffer = Buffer.from(gif.bytes());
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, buffer);
    const info = gifInfo(readFileSync(out));

    // The list pane's and the details pane's backgrounds in the first frame: the most frequent colour of the lower left third and of the
    // lower right half, before and after the palette (the two panes differ by a few levels, which rgb565 could merge).
    const first = frames[0].png.data;
    const lower = [Math.floor(height * 0.6), height];
    const listBefore = modalColour(first, width, 0, Math.floor(width * 0.3), ...lower);
    const detailsBefore = modalColour(first, width, Math.floor(width * 0.5), width, ...lower);
    const nearest = colour => palette[applyPalette(new Uint8Array([...colour, 255]), palette, 'rgb565')[0]];
    const listAfter = nearest(listBefore);
    const detailsAfter = nearest(detailsBefore);
    const distinctBefore = hex(listBefore) !== hex(detailsBefore);
    const distinct = distinctBefore && hex(listAfter) !== hex(detailsAfter);

    const inside = info.durationMs >= HERO_BUDGET.minMs && info.durationMs <= HERO_BUDGET.maxMs && info.bytes <= HERO_BUDGET.maxBytes && info.width <= HERO_BUDGET.maxWidth;
    lines.push(`[hero] list bg ${hex(listBefore)} -> ${hex(listAfter)}, details bg ${hex(detailsBefore)} -> ${hex(detailsAfter)} (as encoded)`);
    lines.push(`[hero] ${info.width}x${info.height}, ${info.frames} frames, ${info.durationMs} ms, ${info.bytes} B, palette ${palette.length}, list bg and details bg distinct: ${distinct ? 'yes' : distinctBefore ? 'no' : 'no (equal before encoding)'}${local ? ', local, not judged' : inside ? ', inside the budget' : `, OUTSIDE the budget (${HERO_BUDGET.minMs} to ${HERO_BUDGET.maxMs} ms, at most ${HERO_BUDGET.maxBytes} B)`}`);

    const { run, commit, dpr, theme } = frames[0].sidecar;
    const manifest = {
        run, commit, dpr, theme, width: info.width, height: info.height,
        sequence: frames.map(frame => frame.sidecar.state ?? path.basename(frame.file, '.png')),
        sources: frames.map(frame => ({ name: frame.sidecar.state ?? path.basename(frame.file, '.png'), delayMs: frame.sidecar.delayMs, sha256: frame.sha256 })),
        frames: info.frames, durationMs: info.durationMs, bytes: info.bytes, sha256: sha256(buffer),
    };
    writeFileSync(path.join(path.dirname(out), `${path.basename(out, '.gif')}.json`), JSON.stringify(manifest, null, 2) + '\n');
    return { lines, inside: local || inside, info, manifest };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    try {
        if (args[0] === '--info') {
            if (args.length !== 2) {
                throw new HeroError('usage: node scripts/render-hero.mjs --info <file.gif>');
            }
            const info = gifInfo(readFileSync(args[1]));
            console.log(`[hero] ${info.width}x${info.height}, ${info.frames} frames, ${info.durationMs} ms, ${info.bytes} B, loop ${info.loop === 0 ? 'forever' : String(info.loop)}`);
            process.exit(0);
        }
        const local = args[0] === '--local';
        const [out, ...framePaths] = local ? args.slice(1) : args;
        if (out === undefined || !out.endsWith('.gif')) {
            throw new HeroError('usage: node scripts/render-hero.mjs [--local] <out.gif> <frame.png>...');
        }
        const { lines, inside } = renderHero(framePaths, out, { local });
        for (const line of lines) {
            console.log(line);
        }
        process.exit(inside ? 0 : 1);
    } catch (error) {
        console.error(`[hero] ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
    }
}
