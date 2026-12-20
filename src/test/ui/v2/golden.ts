/**
 * The capture sidecar of the pixel diff (UX-P0.15; plan MS-9, H27, H76, H78): beside each webview crop
 * `<state>.<theme>.<width>.png` the capture suite writes `<state>.<theme>.<width>.json` with what `scripts/compare-goldens.mjs`
 * needs to compare the crop with its golden offline: the state's masks resolved to rectangles in the crop (live regions a
 * diff leaves out), the state's tolerance, and a text-metrics fingerprint (the resolved font, the width of a reference
 * string, the device pixel ratio, the host) that tells a font or host change from a regression. The goldens under
 * `src/test/ui/v2/golden/` carry the sidecar of the run they were copied from.
 *
 * Plain data and string scripts, like `measure.ts`: `src/test/lint` imports it without ExTester.
 */

/** A rectangle in the crop, in CSS px (equal to image px at DPR 1). */
export interface CropRect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** What tells one rendering host from another: a diff across two fingerprints is not a regression signal. */
export interface Fingerprint {
    /** The webview root's computed `font-family`. */
    fontFamily: string;
    /** The canvas font the reference string was measured in. */
    font: string;
    /** The width of `REFERENCE_TEXT` in that font, in CSS px to 0.01. */
    referenceWidth: number;
    dpr: number;
    vscode: string;
    chromium: string;
    /** The runner image (`ImageOS` and `ImageVersion` on GitHub's runners), else the platform. */
    image: string;
}

export interface Sidecar {
    state: string;
    theme: string;
    look: 'modern' | 'classic';
    width: number;
    /** The share of the crop's pixels that may differ, in percent (`NamedState.diffTolerance`). */
    tolerance: number;
    /** `occludedBy`: the opaque layer cut out of the mask's rectangles, its box and corner radius, and whether it was cut (UX-P5.fix-33). */
    masks: Array<{ selector: string; reason: string; rects: CropRect[]; occludedBy?: OccludedBy }>;
    fingerprint: Fingerprint;
    run: string;
    /** The `ui` lane's shard that wrote the crop (UX-P7.16a), absent from a whole pass; never a fingerprint key. */
    shard?: string;
    /** The run attempt (`GITHUB_RUN_ATTEMPT`, UX-P7.16a), absent from a local run; never a fingerprint key. */
    attempt?: number;
    /**
     * A cell reached on its second attempt after a lost nuget.org answer (UX-P7.13c, R3): the sentence seen, the wait that timed out
     * and attempt 1's time. `compare-goldens.mjs --adopt` refuses such a crop; never a fingerprint key.
     */
    retry?: { sentence: string; wait: string; attempt1Ms: number };
}

/** The layer a mask is cut by in the page (UX-P5.fix-33): its box in the crop, its largest corner radius, and whether the cut ran. */
export interface OccludedBy {
    selector: string;
    radius: number;
    rects: CropRect[];
    cut: boolean;
}

export const REFERENCE_TEXT = 'The quick brown fox jumps over the lazy dog 0123456789';

/** The sidecar's file name beside its crop. */
export const sidecarFile = (crop: string): string => crop.replace(/\.png$/, '.json');

/**
 * Runs in the webview: `arguments[0]` is the root's test id, `arguments[1]` the state's masks (`{ selector, occludedBy? }`),
 * `arguments[2]` the crop's width. Returns the root's font facts and each mask's rectangles clipped to the crop. A mask with
 * `occludedBy` loses the box of that one opaque layer (rounded inwards), keeping a radius-square at each of its corners; when the
 * selector does not match exactly one element, or the layer is not opaque, the rectangles stay whole (UX-P5.fix-33).
 *
 * Before that cut each rectangle is also clipped, per axis, to the client box (rounded outwards) of every ancestor below `body`
 * whose computed `overflow-x` or `overflow-y` clips, so a row scrolled out of its list masks no chrome (UX-P7.fix-16). An ancestor
 * with `display: contents` or `inline` clips nothing; an absolutely positioned element skips the static ancestors below its
 * containing block, and nothing above a fixed one clips it. Only positioned ancestors count as containing blocks: a transform or
 * containment that makes one lower is not modelled, and every case left out leaves a mask wider, never narrower.
 */
export const CAPTURE_FACTS = `
const [rootTestId, masks, width] = arguments;
const root = document.querySelector('[data-testid="' + rootTestId + '"]') || document.body;
const style = getComputedStyle(root);
const context = document.createElement('canvas').getContext('2d');
if (context) context.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
const round = n => Math.round(n * 100) / 100;
const height = window.innerHeight;
// A colour's alpha: the part after a slash, else the fourth part of rgb()/rgba(); a syntax it does not read counts as not opaque.
const alphaOf = colour => {
    const open = colour ? colour.indexOf('(') : -1;
    const close = colour ? colour.lastIndexOf(')') : -1;
    if (open < 0 || close < open) return 0;
    const name = colour.slice(0, open).trim();
    const body = colour.slice(open + 1, close);
    const slash = body.indexOf('/');
    if (slash >= 0) return Number(body.slice(slash + 1).trim());
    if (name !== 'rgb' && name !== 'rgba') return 0;
    const parts = body.split(',');
    return parts.length === 4 ? Number(parts[3]) : parts.length === 3 ? 1 : 0;
};
const inner = el => {
    const r = el.getBoundingClientRect();
    const left = Math.max(0, Math.ceil(r.left)), top = Math.max(0, Math.ceil(r.top));
    const right = Math.min(width, Math.floor(r.right)), bottom = Math.min(height, Math.floor(r.bottom));
    return { x: left, y: top, w: right - left, h: bottom - top };
};
const CLIPPING = ['hidden', 'clip', 'auto', 'scroll', 'overlay'];
const POSITIONED = ['relative', 'absolute', 'fixed', 'sticky'];
// The box every ancestor that clips the element leaves it, rounded outwards; unbounded where nothing clips.
const clipOf = el => {
    let left = -Infinity, top = -Infinity, right = Infinity, bottom = Infinity;
    const own = getComputedStyle(el).position;
    let escaping = own === 'absolute';
    for (let node = own === 'fixed' ? null : el.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
        const style = getComputedStyle(node);
        const boxed = style.display !== 'contents';
        const positioned = boxed && POSITIONED.includes(style.position);
        if (escaping && !positioned) continue;
        if (boxed && style.display !== 'inline') {
            const clipX = CLIPPING.includes(style.overflowX), clipY = CLIPPING.includes(style.overflowY);
            if (clipX || clipY) {
                const r = node.getBoundingClientRect();
                const x = r.left + node.clientLeft, y = r.top + node.clientTop;
                if (clipX) {
                    left = Math.max(left, x);
                    right = Math.min(right, x + node.clientWidth);
                }
                if (clipY) {
                    top = Math.max(top, y);
                    bottom = Math.min(bottom, y + node.clientHeight);
                }
            }
        }
        if (positioned && style.position === 'fixed') break;
        if (positioned) escaping = style.position === 'absolute';
    }
    return { left: Math.floor(left), top: Math.floor(top), right: Math.ceil(right), bottom: Math.ceil(bottom) };
};
const cutOut = (rects, b, radius) => {
    const out = [];
    const bl = b.x, bt = b.y, br = b.x + b.w, bb = b.y + b.h;
    for (const rect of rects) {
        const rl = rect.x, rt = rect.y, rr = rect.x + rect.w, rb = rect.y + rect.h;
        if (rr <= bl || rl >= br || rb <= bt || rt >= bb) {
            out.push(rect);
            continue;
        }
        const pieces = [
            [rl, rt, rr, Math.min(rb, bt)],
            [rl, Math.max(rt, bt), Math.min(rr, bl), Math.min(rb, bb)],
            [Math.max(rl, br), Math.max(rt, bt), rr, Math.min(rb, bb)],
            [rl, Math.max(rt, bb), rr, rb],
        ];
        for (const [cl, ct, cr, cb] of [[bl, bt, bl + radius, bt + radius], [br - radius, bt, br, bt + radius], [bl, bb - radius, bl + radius, bb], [br - radius, bb - radius, br, bb]]) {
            pieces.push([Math.max(rl, cl), Math.max(rt, ct), Math.min(rr, cr), Math.min(rb, cb)]);
        }
        for (const [l, t, r, bottom] of pieces) {
            if (r > l && bottom > t) out.push({ x: l, y: t, w: r - l, h: bottom - t });
        }
    }
    return out;
};
return {
    fontFamily: style.fontFamily,
    font: context ? context.font : '',
    referenceWidth: context ? round(context.measureText(${JSON.stringify(REFERENCE_TEXT)}).width) : 0,
    dpr: window.devicePixelRatio,
    masks: masks.map(mask => {
        const rects = [...document.querySelectorAll(mask.selector)].map(el => {
            const r = el.getBoundingClientRect();
            const clip = clipOf(el);
            const left = Math.max(0, Math.floor(r.left), clip.left), top = Math.max(0, Math.floor(r.top), clip.top);
            const right = Math.min(width, Math.ceil(r.right), clip.right), bottom = Math.min(height, Math.ceil(r.bottom), clip.bottom);
            return { x: left, y: top, w: right - left, h: bottom - top };
        }).filter(r => r.w > 0 && r.h > 0);
        if (!mask.occludedBy) return { selector: mask.selector, rects };
        const layers = [...document.querySelectorAll(mask.occludedBy)];
        const layer = layers[0];
        const style = layer ? getComputedStyle(layer) : null;
        const radius = style ? Math.ceil(Math.max(...[style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomLeftRadius, style.borderBottomRightRadius].map(value => parseFloat(value) || 0))) : 0;
        const box = layer ? inner(layer) : null;
        const opaque = !!style && Number(style.opacity) === 1 && alphaOf(style.backgroundColor) === 1;
        const cut = layers.length === 1 && opaque && !!box && box.w > 0 && box.h > 0;
        return {
            selector: mask.selector,
            rects: cut ? cutOut(rects, box, radius) : rects,
            occludedBy: { selector: mask.occludedBy, radius, rects: box && box.w > 0 && box.h > 0 ? [box] : [], cut, matched: layers.length, opaque },
        };
    }),
};
`;
