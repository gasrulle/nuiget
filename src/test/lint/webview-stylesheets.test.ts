import { readdirSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseRules } from './cssRules';

/**
 * ADR-008: what a 2.0 webview stylesheet may not do on its own. Reduced motion, forced colours and the type
 * scale are answered once, in `src/webview/shared/tokens.css`; a stylesheet that sets its own duration, its own
 * pixel font size or an `!important` steps out of that answer without a failing test anywhere else.
 */
const ROOTS = ['src/webview/shared', 'src/webview/main', 'src/webview/sidebar'];
const TOKENS = 'src/webview/shared/tokens.css';
const PRIMITIVES = 'src/webview/shared/primitives/primitives.css';

export { parseRules, type CssRule } from './cssRules';

const TIME = /(?<![\w-])\d*\.?\d+m?s\b/;
const TIMED = /^(?:animation|transition)(?:-duration)?$/;
const DELAYED = /^(?:animation|transition)-delay$/;
const SPACING = /^(?:padding|margin|gap|row-gap|column-gap)(?:-[a-z-]+)?$/;
const LENGTH = /(?<![\w.-])-?\d*\.?\d+(?:px|em|rem)\b/;

/** What a stylesheet does that only `tokens.css` may do, one line per defect. */
export function findStylesheetDefects(css: string): Record<'reducedMotion' | 'important' | 'pxFontSize' | 'relativeFontSize' | 'duration' | 'classPrefix' | 'pxSpacing', string[]> {
    const rules = parseRules(css);
    const declarations = rules.flatMap(rule => rule.declarations.map(declaration => {
        const colon = declaration.indexOf(':');
        return { rule: rule.prelude, property: declaration.slice(0, colon).trim().toLowerCase(), value: declaration.slice(colon + 1).trim(), text: `${rule.prelude} { ${declaration} }` };
    }));
    const selectors = rules.map(rule => rule.prelude).filter(prelude => !prelude.startsWith('@'));

    return {
        reducedMotion: rules.filter(rule => /prefers-reduced-motion/i.test(rule.prelude)).map(rule => rule.prelude),
        important: declarations.filter(declaration => /!\s*important/i.test(declaration.value)).map(declaration => declaration.text),
        pxFontSize: declarations
            .filter(declaration => (declaration.property === 'font-size' || declaration.property === 'font') && /\d\s*px\b/i.test(declaration.value))
            .map(declaration => declaration.text),
        // DS-TYPE-8: a relative size compounds (V17); the README follows the Markdown preview and is exempt.
        relativeFontSize: declarations
            .filter(declaration => (declaration.property === 'font-size' || declaration.property === 'font') && /\d\s*(?:r?em|%)/i.test(declaration.value) && !declaration.rule.includes('.nuiget-readme'))
            .map(declaration => declaration.text),
        duration: declarations
            .filter(declaration => {
                if (DELAYED.test(declaration.property)) {
                    return TIME.test(declaration.value);
                }
                if (!TIMED.test(declaration.property) || /^(?:none|inherit|initial|unset|revert)$/i.test(declaration.value)) {
                    return false;
                }
                return TIME.test(declaration.value) || !declaration.value.includes('var(--nuiget-duration-');
            })
            .map(declaration => declaration.text),
        classPrefix: selectors.flatMap(selector => {
            // A dot inside an attribute value or a string is not a class.
            const bare = selector.replace(/\[[^\]]*\]/g, '').replace(/(["'])(?:\\.|(?!\1).)*\1/g, '');
            return [...bare.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].filter(match => !match[1].startsWith('nuiget-')).map(match => `${selector}: .${match[1]}`);
        }),
        // P9.fix-6: every padding, margin and gap comes from the spacing scale of tokens.css.
        pxSpacing: declarations.filter(declaration => SPACING.test(declaration.property) && LENGTH.test(declaration.value)).map(declaration => declaration.text),
    };
}

/**
 * Pointer targets under 24 px (WCAG 2.5.8, `--nuiget-target-min`): a rule that gives the pointer cursor and does not
 * set `min-height: var(--nuiget-target-min)`. A row option keeps the default cursor; its height is the row's: 22 px
 * for a compact row (D47), its pointer target DS-HEIGHT-2's and the AXE_ACCEPTED pair's (UX-P3.7a).
 */
export function findSmallTargets(css: string): string[] {
    const rules = parseRules(css);
    // DS-HEIGHT-8's other form: an absolutely placed ::after that widens the hit to the target.
    const widened = (prelude: string): boolean => {
        const after = rules.find(rule => rule.prelude === `${prelude}::after`)?.declarations ?? [];
        return after.includes('position: absolute') && after.some(declaration => /^inset:.*var\(--nuiget-target-min\)/.test(declaration));
    };
    return rules
        .filter(rule => rule.declarations.some(declaration => /^cursor:\s*pointer$/.test(declaration)))
        .filter(rule => !rule.declarations.some(declaration => /^min-height:\s*var\(--nuiget-target-min\)$/.test(declaration)) && !widened(rule.prelude))
        .map(rule => rule.prelude);
}

function stylesheets(): string[] {
    return ROOTS.flatMap(root => (readdirSync(root, { recursive: true }) as string[])
        .map(entry => path.posix.join(root, entry.split(path.sep).join('/')))
        .filter(file => file.endsWith('.css') && file !== TOKENS))
        .sort();
}

const defectsOf = (kind: keyof ReturnType<typeof findStylesheetDefects>): string[] =>
    stylesheets().flatMap(file => findStylesheetDefects(readFileSync(file, 'utf8'))[kind].map(defect => `${file}: ${defect}`));

describe('2.0 webview stylesheets', () => {
    it('no reduced-motion rule outside tokens.css', () => {
        expect(defectsOf('reducedMotion')).toEqual([]);
    });

    it('no !important', () => {
        expect(defectsOf('important')).toEqual([]);
    });

    it('no px font size', () => {
        expect(defectsOf('pxFontSize')).toEqual([]);
    });

    it('no relative font size outside the README', () => {
        expect(defectsOf('relativeFontSize')).toEqual([]);
    });

    it('every animation and transition duration is a duration token', () => {
        expect(defectsOf('duration')).toEqual([]);
        // The check has something to look at: the primitives move.
        const timed = parseRules(readFileSync(PRIMITIVES, 'utf8')).flatMap(rule => rule.declarations).filter(declaration => /^(?:animation|transition)/.test(declaration));
        expect(timed.length).toBeGreaterThanOrEqual(2);
    });

    // UX-P4.5 (design-advisor opening ruling of 2026-11-17, DO 3): DS-MOTION-1's timings, read from the rules; every capture
    // runs under reduced motion, so the stylesheet is where the un-reduced values are held.
    it('colours move on the fast duration, geometry on the normal one, and the three loops on the workbench timings (DS-MOTION-1)', () => {
        const declarations = stylesheets().flatMap(file => parseRules(readFileSync(file, 'utf8')).flatMap(rule => rule.declarations.map(text => ({ file, prelude: rule.prelude, text }))));
        const transitions = declarations.filter(entry => /^transition\s*:/.test(entry.text));
        expect(transitions.length).toBeGreaterThanOrEqual(5);
        for (const { prelude, text } of transitions) {
            const [property, duration, easing] = text.slice(text.indexOf(':') + 1).trim().split(/\s+/);
            const expected = property === 'color' || property === 'background-color' ? 'var(--nuiget-duration-fast)' : 'var(--nuiget-duration-normal)';
            expect({ prelude, duration, easing }).toEqual({ prelude, duration: expected, easing: 'var(--nuiget-easing)' });
        }
        const animations = declarations.filter(entry => /^animation\s*:/.test(entry.text)).map(entry => entry.text.replace(/\s+/g, ' '));
        expect(animations.sort()).toEqual([
            'animation: nuiget-breathe calc(var(--nuiget-duration-normal) * 6) ease-in-out infinite alternate',
            'animation: nuiget-progress-cross var(--nuiget-duration-progress) linear infinite',
            'animation: nuiget-spin var(--nuiget-duration-spin) var(--nuiget-easing-spin) infinite',
        ]);
        const keyframes = stylesheets().flatMap(file => parseRules(readFileSync(file, 'utf8')).map(rule => rule.prelude).filter(prelude => prelude.startsWith('@keyframes')));
        expect(keyframes.sort()).toEqual(['@keyframes nuiget-breathe', '@keyframes nuiget-progress-cross', '@keyframes nuiget-spin']);
    });

    it('every padding, margin and gap is a spacing token', () => {
        expect(defectsOf('pxSpacing')).toEqual([]);
    });

    it('every class selector starts with .nuiget-', () => {
        expect(defectsOf('classPrefix')).toEqual([]);
    });

    it('every pointer target is at least --nuiget-target-min high or widens its hit to it with an ::after (DS-HEIGHT-8), and the sash takes the pointer over that width', () => {
        expect(stylesheets().flatMap(file => findSmallTargets(readFileSync(file, 'utf8')).map(prelude => `${file}: ${prelude}`))).toEqual([]);
        // The sash is drawn thin; its ::after is the target, widened to the target size from the band's edge into the pane after it.
        const rules = parseRules(readFileSync(PRIMITIVES, 'utf8'));
        const hitArea = (prelude: string): string[] => rules.find(rule => rule.prelude === prelude)?.declarations ?? [];
        // UX-P3.9 (design-advisor follow-up 1, DO 3): one-sided, from the band's list-side edge into the trailing pane, 24 px in all.
        expect(hitArea('.nuiget-sash--vertical::after')).toContain('inset: 0 calc(var(--nuiget-line-width) - var(--nuiget-target-min) - (var(--nuiget-line-width) - var(--nuiget-sash-size)) / 2) 0 calc((var(--nuiget-line-width) - var(--nuiget-sash-size)) / 2)');
        // UX-P3.fix-19: the horizontal sash the same way, from the band's upper edge into the pane below, so the row above keeps its presses.
        expect(hitArea('.nuiget-sash--horizontal::after')).toContain('inset: calc((var(--nuiget-line-width) - var(--nuiget-sash-size)) / 2) 0 calc(var(--nuiget-line-width) - var(--nuiget-target-min) - (var(--nuiget-line-width) - var(--nuiget-sash-size)) / 2)');
        // The check has something to look at.
        expect(rules.filter(rule => rule.declarations.includes('cursor: pointer')).length).toBeGreaterThanOrEqual(3);
    });

    it('the target scan finds a pointer rule without the target height', () => {
        const css = [
            '.nuiget-tag { cursor: pointer; min-height: 16px; }',
            '.nuiget-chip { cursor: pointer; }',
            '.nuiget-button { cursor: pointer; min-height: var(--nuiget-target-min); }',
            '.nuiget-button:disabled { cursor: default; }',
            '.nuiget-icon { cursor: pointer; }',
            '.nuiget-icon::after { position: absolute; inset: calc((var(--nuiget-action-size) - var(--nuiget-target-min)) / 2); }',
            '.nuiget-wide { cursor: pointer; }',
            '.nuiget-wide::after { position: absolute; }',
        ].join('\n');
        expect(findSmallTargets(css)).toEqual(['.nuiget-tag', '.nuiget-chip', '.nuiget-wide']);
    });

    it('the scrollbars are drawn with the scrollbar tokens', () => {
        const rules = parseRules(readFileSync(PRIMITIVES, 'utf8'));
        const declarationsOf = (prelude: string): string[] => rules.find(rule => rule.prelude === prelude)?.declarations ?? [];
        // UX-P0.22 (ADR-011 Decision 6, V15): the reset that keeps the host's `html { scrollbar-color }` from switching
        // the WebKit rules off; a colour pair here would switch them off the same way.
        expect(declarationsOf(':root')).toEqual(['scrollbar-color: auto']);
        expect(stylesheets().flatMap(file => parseRules(readFileSync(file, 'utf8')).flatMap(rule => rule.declarations.filter(declaration => declaration.startsWith('scrollbar-color'))
            .map(declaration => `${file} ${rule.prelude} { ${declaration} }`)))).toEqual([`${PRIMITIVES} :root { scrollbar-color: auto }`]);
        expect(declarationsOf('::-webkit-scrollbar')).toEqual(['width: var(--nuiget-scrollbar-size)', 'height: var(--nuiget-scrollbar-size)']);
        expect(declarationsOf('::-webkit-scrollbar-corner')).toEqual(['background-color: var(--nuiget-color-bg)']);
        // DS-SCROLL-1: the thumb's radius, M 4 / C 0 through the look token (UX-P3.9, the stylesheet lint asserts it).
        expect(declarationsOf('::-webkit-scrollbar-thumb')).toEqual(['border-radius: var(--nuiget-radius-scrollbar)', 'background-color: var(--nuiget-color-scrollbar)']);
        expect(declarationsOf('::-webkit-scrollbar-thumb:hover')).toEqual(['background-color: var(--nuiget-color-scrollbar-hover)']);
        expect(declarationsOf('::-webkit-scrollbar-thumb:active')).toEqual(['background-color: var(--nuiget-color-scrollbar-active)']);
    });

    it('draws the pane line on a pane header only, never on a level or group header inside a lined pane (DS-DIVIDER-1, UX-P3.9)', () => {
        const rules = parseRules(readFileSync(PRIMITIVES, 'utf8'));
        const declarationsOf = (prelude: string): string[] => rules.find(rule => rule.prelude === prelude)?.declarations ?? [];
        expect(declarationsOf('.nuiget-section-header::before')).toContain('background: var(--nuiget-section-header-line, transparent)');
        // The context's carrier inherits into the pane's content; only the pane rule hands it to the line.
        const setters = stylesheets().flatMap(file => parseRules(readFileSync(file, 'utf8')).flatMap(rule => rule.declarations
            .filter(declaration => declaration.startsWith('--nuiget-section-header-line:') || declaration.includes('var(--nuiget-pane-header-line'))
            .map(declaration => `${rule.prelude} { ${declaration} }`)));
        expect(setters).toEqual(['.nuiget-section-header[data-variant="pane"] { --nuiget-section-header-line: var(--nuiget-pane-header-line, transparent) }']);
    });

    it('the scroll shadow is the scroller\'s own inset shadow, never a box over the list (DS-SCROLL-2, H27, UX-P3.fix-6)', () => {
        // Both measured box forms cost subpixel text somewhere (a sticky box in the scroller, an overlay on the list's root):
        // exactly two rules read the scrolled signal or its carrier, both in primitives.css (design-advisor reading ruling, DO 3).
        const hits = stylesheets().flatMap(file => parseRules(readFileSync(file, 'utf8'))
            .filter(rule => rule.prelude.includes('data-scrolled') || rule.declarations.some(declaration => declaration.includes('--nuiget-listbox-shadow')))
            .map(rule => `${file.split(/[\\/]/).pop()} ${rule.prelude}`));
        expect(hits).toEqual(['primitives.css .nuiget-listbox', 'primitives.css .nuiget-listbox-root[data-scrolled="true"]']);
        const listRules = stylesheets().flatMap(file => parseRules(readFileSync(file, 'utf8'))).filter(rule => /\.nuiget-listbox(-root)?(?![\w-])/.test(rule.prelude));
        expect(listRules.filter(rule => /::?(before|after)/.test(rule.prelude) && rule.declarations.some(declaration => declaration.startsWith('box-shadow'))).map(rule => rule.prelude)).toEqual([]);
        expect(listRules.filter(rule => rule.declarations.some(declaration => /^position:\s*sticky/.test(declaration))).map(rule => rule.prelude)).toEqual([]);
    });

    it('a pane header\'s actions rest hidden unless the host says always (UX-P3.7b, UX-P4.1)', () => {
        const rules = stylesheets().flatMap(file => parseRules(readFileSync(file, 'utf8')).map(rule => ({ file: file.split(/[\\/]/).pop() ?? file, ...rule })));
        const declaring = (property: string) => rules.filter(rule => rule.declarations.some(declaration => declaration.startsWith(`${property}:`)));
        const reading = (property: string) => rules.flatMap(rule => rule.declarations.filter(declaration => declaration.includes(`var(${property}`)).map(declaration => `${rule.file} ${rule.prelude} { ${declaration} }`));

        // (a) One rule sets the carrier, from the document element's attribute, and nothing else.
        expect(declaring('--nuiget-header-actions-rest').map(rule => [rule.file, rule.prelude, rule.declarations])).toEqual([
            ['sidebar.css', ':root[data-always-show-header-actions]', ['--nuiget-header-actions-rest: 1']],
        ]);
        // (b) One declaration reads it.
        expect(reading('--nuiget-header-actions-rest')).toEqual(['sidebar.css .nuiget-sidebar-section { --nuiget-section-actions-opacity: var(--nuiget-header-actions-rest, 0) }']);
        // (c) The section rests at the carrier and shows on hover and focus; the actions read the opacity once.
        expect(declaring('--nuiget-section-actions-opacity').map(rule => [rule.file, rule.prelude, rule.declarations])).toEqual([
            ['sidebar.css', '.nuiget-sidebar-section', ['--nuiget-section-actions-opacity: var(--nuiget-header-actions-rest, 0)']],
            ['sidebar.css', '.nuiget-sidebar-section:hover, .nuiget-sidebar-section:focus-within', ['--nuiget-section-actions-opacity: 1']],
        ]);
        expect(reading('--nuiget-section-actions-opacity')).toEqual(['primitives.css .nuiget-section-actions { opacity: var(--nuiget-section-actions-opacity, 1) }']);
        // (d) The three look attributes switch tokens in tokens.css only.
        expect(rules.filter(rule => /data-look|data-density|data-uppercase-headers/.test(rule.prelude)).map(rule => `${rule.file} ${rule.prelude}`)).toEqual([]);
    });

    it('the main split hides the details pane and the sash below the sum of both pane minimums and the line, after the base rules (DS-OVERFLOW-5, UX-P3.fix-15)', () => {
        const tokens = readFileSync(TOKENS, 'utf8');
        const token = (name: string): number => {
            const value = new RegExp(`${name}:\\s*([^;]+);`).exec(tokens)?.[1] ?? '';
            return Number(/(\d+(?:\.\d+)?)px\)?\s*$/.exec(value)?.[1]);
        };
        const floor = token('--nuiget-list-pane-min') + token('--nuiget-details-pane-min') + token('--nuiget-line-width');
        expect(floor).toBe(391);
        const rules = parseRules(readFileSync('src/webview/main/main.css', 'utf8'));
        const query = rules.findIndex(rule => /^@container nuiget-split \(max-width: \d+px\)$/.test(rule.prelude));
        expect(Number(/(\d+)px/.exec(rules[query]?.prelude ?? '')?.[1])).toBe(floor - 1);
        expect(rules.find(rule => rule.prelude === '.nuiget-main-split')?.declarations).toContain('container: nuiget-split / inline-size');
        // A query rule gains no specificity: it comes after every base rule it narrows (UX-P3.fix-12's gotcha row).
        for (const prelude of ['.nuiget-main-split', '.nuiget-main-list', '.nuiget-main-details']) {
            expect(rules.findIndex(rule => rule.prelude === prelude)).toBeLessThan(query);
        }
        expect(rules[query + 1]).toEqual({ prelude: '.nuiget-main-details, .nuiget-main-split > .nuiget-sash', declarations: ['display: none'] });
        expect(rules[query + 2]).toEqual({ prelude: '.nuiget-main-list', declarations: ['width: 100%'] });
    });

    it('the roots of both surfaces paint the surface background (axe measures against white without one)', () => {
        const background = (file: string, prelude: string): string[] => parseRules(readFileSync(file, 'utf8')).find(rule => rule.prelude === prelude)?.declarations.filter(declaration => declaration.startsWith('background')) ?? [];
        expect(background('src/webview/main/main.css', '.nuiget-main')).toEqual(['background: var(--nuiget-color-bg)']);
        expect(background('src/webview/sidebar/sidebar.css', '.nuiget-sidebar')).toEqual(['background: var(--nuiget-color-bg-sidebar)']);
    });

    it('row actions are shown on hover and focus-within of the row, and while it is busy', () => {
        const rules = parseRules(readFileSync(PRIMITIVES, 'utf8'));
        const hidden = rules.find(rule => rule.prelude === '.nuiget-row-actions');
        // Hidden but laid out: `display: none` would move the row's content when the pointer arrives.
        expect(hidden?.declarations).toContain('visibility: var(--nuiget-row-actions-visibility, hidden)');
        expect(hidden?.declarations.some(declaration => /^display:\s*none/.test(declaration))).toBe(false);
        const shown = rules.filter(rule => rule.declarations.includes('--nuiget-row-actions-visibility: visible')).flatMap(rule => rule.prelude.split(',').map(selector => selector.trim()));
        expect(shown).toContain('.nuiget-row:hover');
        expect(shown).toContain('.nuiget-row:focus-within');
        expect(shown).toContain('.nuiget-row--busy');
    });

    it('the controls take their lines, colours and the dialog layer its scrim from the tokens', () => {
        const primitives = parseRules(readFileSync(PRIMITIVES, 'utf8'));
        const declarationsOf = (rules: ReturnType<typeof parseRules>, match: (prelude: string) => boolean): string[] => rules.filter(rule => match(rule.prelude)).flatMap(rule => rule.declarations);
        expect(declarationsOf(primitives, prelude => prelude === '.nuiget-button')).toContain('border: var(--nuiget-line-width) solid var(--nuiget-color-button-border)');
        expect(declarationsOf(primitives, prelude => prelude === '.nuiget-icon-button')).toContain('border: var(--nuiget-line-width) solid transparent');
        expect(declarationsOf(primitives, prelude => prelude === '.nuiget-icon-button:hover')).toContain('border-color: var(--nuiget-color-toolbar-hover-outline)');
        expect(declarationsOf(primitives, prelude => prelude.includes('.nuiget-row-icon img'))).toContain('outline: var(--nuiget-line-width) solid var(--nuiget-color-contrast-border)');
        expect(declarationsOf(primitives, prelude => prelude === '.nuiget-dialog-layer')).toContain('background: var(--nuiget-color-scrim)');
        expect(declarationsOf(primitives, prelude => prelude === '.nuiget-select-input')).toEqual(expect.arrayContaining([
            'border: var(--nuiget-line-width) solid var(--nuiget-color-dropdown-border)',
            'background: var(--nuiget-color-dropdown-bg)',
            'color: var(--nuiget-color-dropdown-fg)',
        ]));
        const checkbox = primitives.find(rule => rule.prelude === '.nuiget-checkbox-input')?.declarations ?? [];
        expect(checkbox).toEqual(expect.arrayContaining(['appearance: none', 'background: var(--nuiget-color-checkbox-bg)']));
    });

    it('the Verified mark takes its colour from its own class, nothing outranks it (DS-ICON-4)', () => {
        const primitives = parseRules(readFileSync(PRIMITIVES, 'utf8'));
        expect(primitives.find(rule => rule.prelude === '.nuiget-verified')?.declarations).toEqual(['color: var(--nuiget-color-verified)']);
        // The six dumped themes give the link and the verified role one value, so a capture cannot see this cascade.
        expect(primitives.filter(rule => rule.prelude.includes(' svg') && rule.prelude.includes('authors')).flatMap(rule => rule.declarations).filter(declaration => declaration.startsWith('color:'))).toEqual([]);
    });

    it('the focus colour marks keyboard focus and nothing else (DS-COLOR-5), but for the one use its item removes', () => {
        const files = [PRIMITIVES, 'src/webview/main/main.css', 'src/webview/sidebar/sidebar.css'];
        const elsewhere = files.flatMap(file => parseRules(readFileSync(file, 'utf8')))
            .filter(rule => rule.declarations.some(declaration => declaration.includes('--nuiget-color-focus') && !/^outline/.test(declaration)))
            .map(rule => rule.prelude.replace(/\s+/g, ' '));
        // UX-P3.9 removed the last use: the sash paints `sash.hoverBorder`, and its keyboard ring is an outline.
        expect(elsewhere).toEqual([]);
    });

    it('a tab rings after a click, inside, as the main panel\'s rows do (DS-FOCUS-3)', () => {
        const shared = parseRules(readFileSync(PRIMITIVES, 'utf8')).find(rule => rule.prelude.includes('.nuiget-select-input:focus-visible'));
        expect(shared?.prelude).toContain('.nuiget-tab:focus');
        expect(shared?.prelude).not.toContain('.nuiget-tab:focus-visible');
    });

    it('selects and text fields ring at offset one stroke inside (DS-FOCUS-1)', () => {
        const rules = parseRules(readFileSync(PRIMITIVES, 'utf8'));
        const shared = rules.find(rule => rule.prelude.includes('.nuiget-select-input:focus-visible'));
        expect(shared?.declarations).toContain('outline-offset: calc(var(--nuiget-line-width) * -1)');
        // UX-P5.fix-14 (design-advisor opening ruling DO 4): the text field rings in a rule of its own, through the carrier an invalid
        // field sets to the error ring, the focus colour otherwise; still one stroke inside.
        expect(shared?.prelude).not.toContain('.nuiget-text-field:focus-visible');
        const field = rules.find(rule => rule.prelude === '.nuiget-text-field:focus-visible');
        expect(field?.declarations).toEqual(['outline: var(--nuiget-line-width) solid var(--nuiget-text-field-ring, var(--nuiget-color-focus))', 'outline-offset: calc(var(--nuiget-line-width) * -1)']);
        expect(rules.find(rule => rule.prelude === '.nuiget-text-field[aria-invalid="true"]')?.declarations).toContain('--nuiget-text-field-ring: var(--nuiget-color-input-error-ring)');
        const setters = rules.filter(rule => rule.declarations.some(declaration => declaration.startsWith('--nuiget-text-field-ring:')));
        expect(setters.map(rule => rule.prelude)).toEqual(['.nuiget-text-field[aria-invalid="true"]']);
    });

    it('text buttons and check boxes ring at offset two strokes (DS-FOCUS-1)', () => {
        const rules = parseRules(readFileSync(PRIMITIVES, 'utf8'));
        const ring = rules.find(rule => rule.prelude.replace(/\s+/g, ' ') === '.nuiget-button:focus-visible, .nuiget-checkbox-input:focus-visible');
        expect(ring?.declarations).toContain('outline-offset: calc(var(--nuiget-line-width) * 2)');
        const shared = rules.find(rule => rule.prelude.includes('.nuiget-select-input:focus-visible'));
        expect(shared?.prelude).not.toContain('.nuiget-button');
    });

    it('the Install in Projects list, a scroller with a check box at its start, leaves room there for the ring and takes it back (DS-FOCUS-1, DS-GRID-1, owner ruling of 2026-12-08)', () => {
        // A scroller clips at its padding box: with no start padding the +2 ring of a focused box lost its left side. The ring
        // reaches three strokes (3 px) past the box; the room is the ramp step above it, 4 px.
        const scroller = parseRules(readFileSync('src/webview/main/main.css', 'utf8')).filter(rule => rule.prelude === '.nuiget-multi-install');
        const own = scroller.find(rule => rule.declarations.includes('overflow-y: auto'));
        expect(own?.declarations).toEqual(expect.arrayContaining([
            'padding-inline-start: var(--nuiget-space-2)',
            'margin-inline-start: calc(var(--nuiget-space-2) * -1)',
        ]));
    });

    it('every focus ring is the focus token at one pixel, on every control', () => {
        const files = [PRIMITIVES, 'src/webview/main/main.css', 'src/webview/sidebar/sidebar.css'];
        const rules = files.flatMap(file => parseRules(readFileSync(file, 'utf8')));
        const ringed = new Set(rules
            .filter(rule => rule.declarations.includes('outline: var(--nuiget-line-width) solid var(--nuiget-color-focus)'))
            .flatMap(rule => rule.prelude.split(',').map(selector => selector.trim())));
        for (const selector of [
            '.nuiget-button:focus-visible', '.nuiget-tab:focus', '.nuiget-icon-button:focus-visible',
            '.nuiget-section-toggle:focus-visible', '.nuiget-sash:focus-visible', '.nuiget-select-input:focus-visible',
            '.nuiget-readme-copy:focus', '.nuiget-checkbox-input:focus-visible',
        ]) {
            expect(ringed, selector).toContain(selector);
        }
        // UX-P5.fix-11 (design-advisor opening ruling DO 12): the README copy button rings on any focus, a click included.
        expect(ringed).not.toContain('.nuiget-readme-copy:focus-visible');
        const outlines = rules.flatMap(rule => rule.declarations).filter(declaration => /^outline:/.test(declaration));
        expect(outlines.filter(declaration => !['outline: none', 'outline: var(--nuiget-line-width) solid var(--nuiget-color-focus)', 'outline: var(--nuiget-line-width) solid var(--nuiget-color-contrast-border)', 'outline: var(--nuiget-line-width) var(--nuiget-row-ring, var(--nuiget-row-outline-style, none) var(--nuiget-row-outline-color, transparent))', 'outline: var(--nuiget-line-width) var(--nuiget-focus-after-click, none) var(--nuiget-color-focus)', 'outline: var(--nuiget-line-width) solid var(--nuiget-text-field-ring, var(--nuiget-color-focus))'].includes(declaration))).toEqual([]);
        // A row rings in `list.focusOutline` through its carriers (DS-FOCUS-2); a selected or current row in the selection band's
        // own focus colour, the carrier only the selected and current rules set (UX-P7.0b, design-advisor opening ruling DO 3, 4, 6).
        const rowRing = rules.find(rule => rule.declarations.includes('--nuiget-row-outline-color: var(--nuiget-row-focus-color, var(--nuiget-color-list-focus-outline))'));
        expect(rowRing?.prelude.split(',').map(selector => selector.trim())).toEqual(['.nuiget-row-option--compact:focus-visible', '.nuiget-row-option--comfortable:focus', '.nuiget-row-group--compact:focus-visible', '.nuiget-row-group--comfortable:focus']);
        expect(rowRing?.declarations).toContain('--nuiget-row-outline-style: solid');
        const focusColour = rules.filter(rule => rule.declarations.some(declaration => declaration.startsWith('--nuiget-row-focus-color:')));
        expect(focusColour.map(rule => [rule.prelude, rule.declarations.filter(declaration => declaration.startsWith('--nuiget-row-focus-color:'))])).toEqual([
            ['.nuiget-row-option[aria-selected="true"]', ['--nuiget-row-focus-color: var(--nuiget-color-list-focus-selection-outline)']],
            ['.nuiget-row-option[aria-current="true"]', ['--nuiget-row-focus-color: var(--nuiget-color-list-focus-selection-outline)']],
        ]);
    });

    it('a control rings on any focus where its surface sets the carrier: the main panel, and the side bar in the classic look (DS-FOCUS-3, UX-P5.fix-2, UX-P5.fix-10, UX-P5.fix-11)', () => {
        const ring = 'outline: var(--nuiget-line-width) var(--nuiget-focus-after-click, none) var(--nuiget-color-focus)';
        const primitives = parseRules(readFileSync(PRIMITIVES, 'utf8'));
        const carried = primitives.filter(rule => rule.declarations.includes(ring));
        expect(carried.map(rule => rule.prelude.split(',').map(selector => selector.trim()))).toEqual([['.nuiget-icon-button:focus', '.nuiget-select-input:focus'], ['.nuiget-button:focus', '.nuiget-checkbox-input:focus'], ['.nuiget-section-toggle:focus']]);
        expect(carried[0]?.declarations).toContain('outline-offset: calc(var(--nuiget-line-width) * -1)');
        expect(carried[1]?.declarations).toContain('outline-offset: calc(var(--nuiget-line-width) * 2)');
        // UX-P5.fix-20 (design-advisor opening ruling DO 16, 17): the toggle reads its offset from the carrier, which only the pane rule sets.
        expect(carried[2]?.declarations).toContain('outline-offset: var(--nuiget-section-toggle-focus-offset, calc(var(--nuiget-line-width) * -1))');
        const setters = [PRIMITIVES, 'src/webview/main/main.css', 'src/webview/sidebar/sidebar.css'].flatMap(file => parseRules(readFileSync(file, 'utf8')))
            .filter(rule => rule.declarations.some(declaration => declaration.startsWith('--nuiget-section-toggle-focus-offset:')));
        expect(setters.map(rule => [rule.prelude, rule.declarations.find(declaration => declaration.startsWith('--nuiget-section-toggle-focus-offset:'))])).toEqual([['.nuiget-section-header[data-variant="pane"]', '--nuiget-section-toggle-focus-offset: var(--nuiget-pane-header-focus-offset)']]);
        // One carrier set by the surface (design-advisor opening ruling of UX-P5.fix-10, DO 7): the dialog's own carrier is gone.
        for (const file of [PRIMITIVES, 'src/webview/main/main.css', 'src/webview/sidebar/sidebar.css']) {
            expect(readFileSync(file, 'utf8'), file).not.toContain('--nuiget-control-outline-style');
        }
        expect(parseRules(readFileSync('src/webview/main/main.css', 'utf8')).find(rule => rule.prelude === 'body')?.declarations).toContain('--nuiget-focus-after-click: solid');
        // The side bar maps the look token onto its carrier, with no look selector (follow-up 2 and 3: ADR-011 Decision 3).
        const sidebar = parseRules(readFileSync('src/webview/sidebar/sidebar.css', 'utf8')).filter(rule => rule.declarations.some(declaration => declaration.startsWith('--nuiget-focus-after-click')));
        expect(sidebar.map(rule => [rule.prelude, rule.declarations.filter(declaration => declaration.startsWith('--nuiget-focus-after-click'))])).toEqual([['body', ['--nuiget-focus-after-click: var(--nuiget-focus-pointer-style)']]]);
        const looks = parseRules(readFileSync(TOKENS, 'utf8')).flatMap(rule => rule.declarations.filter(declaration => declaration.startsWith('--nuiget-focus-pointer-style')).map(declaration => [rule.prelude, declaration]));
        expect(looks).toEqual([[':root', '--nuiget-focus-pointer-style: solid'], [':root[data-look="modern"]', '--nuiget-focus-pointer-style: initial']]);
        // A clicked compact row rings through a focus layer with no fallback, so the state carriers show where the surface sets none.
        const layer = primitives.filter(rule => rule.declarations.some(declaration => declaration.startsWith('--nuiget-row-ring')));
        expect(layer.map(rule => rule.prelude.split(',').map(selector => selector.trim()))).toEqual([['.nuiget-row-option--compact:focus', '.nuiget-row-group--compact:focus', '.nuiget-row-message--compact:focus']]);
        expect(layer[0]?.declarations).toEqual(['--nuiget-row-ring: var(--nuiget-focus-after-click) var(--nuiget-row-focus-color, var(--nuiget-color-list-focus-outline))']);
    });

    it('the scan covers the 2.0 stylesheets and leaves tokens.css out', () => {
        // An empty or misplaced glob must not pass for want of files.
        const files = stylesheets();
        expect(files).toContain(PRIMITIVES);
        expect(files).not.toContain(TOKENS);
    });

    it('the scanner finds planted defects', () => {
        const planted = [
            '/* .ignored-in-a-comment { font-size: 12px !important; } */',
            '@media (prefers-reduced-motion: reduce) {',
            '    .nuiget-spinner svg { animation: none; }',
            '}',
            '.nuiget-row { color: var(--nuiget-color-fg) !important; }',
            '.nuiget-badge { font-size: 11px; font: 12px/1.4 sans-serif; }',
            '.nuiget-banner { font-size: 0.85em; }',
            '.nuiget-icon-button { transition: color 100ms linear; }',
            '.nuiget-banner { transition: opacity; animation-duration: .2s; transition-delay: 1s; }',
            '.nuiget-row.selected,\r\n.codicon-loading > .nuiget-row-option[data-file="a.b"] { margin: 0.5em; }',
            '@keyframes nuiget-spin { 12.5% { transform: rotate(45deg); } }',
            '.nuiget-badge { padding: 1px 4px; }',
        ].join('\n');
        expect(findStylesheetDefects(planted)).toEqual({
            reducedMotion: ['@media (prefers-reduced-motion: reduce)'],
            important: ['.nuiget-row { color: var(--nuiget-color-fg) !important }'],
            pxFontSize: ['.nuiget-badge { font-size: 11px }', '.nuiget-badge { font: 12px/1.4 sans-serif }'],
            relativeFontSize: ['.nuiget-banner { font-size: 0.85em }'],
            duration: [
                '.nuiget-icon-button { transition: color 100ms linear }',
                '.nuiget-banner { transition: opacity }',
                '.nuiget-banner { animation-duration: .2s }',
                '.nuiget-banner { transition-delay: 1s }',
            ],
            classPrefix: [
                '.nuiget-row.selected, .codicon-loading > .nuiget-row-option[data-file="a.b"]: .selected',
                '.nuiget-row.selected, .codicon-loading > .nuiget-row-option[data-file="a.b"]: .codicon-loading',
            ],
            pxSpacing: [
                '.nuiget-row.selected, .codicon-loading > .nuiget-row-option[data-file="a.b"] { margin: 0.5em }',
                '.nuiget-badge { padding: 1px 4px }',
            ],
        });
    });

    it('the scanner accepts what the primitives are allowed to write', () => {
        const allowed = [
            '.nuiget-icon-button { transition: color var(--nuiget-duration-fast) var(--nuiget-easing); }',
            '.nuiget-spinner svg { animation: nuiget-spin var(--nuiget-duration-spin) var(--nuiget-easing-spin) infinite; }',
            '.nuiget-banner { transition: none; font-size: var(--nuiget-font-size-sm); width: 1px; }',
            '.nuiget-readme h1 { font-size: 1.6em; }',
            '@media (forced-colors: active) { .nuiget-row { outline: 1px solid; } }',
            '.nuiget-checkbox::after { margin-block-start: calc(var(--nuiget-space-1) * -1); padding: 0; }',
        ].join('\n');
        expect(Object.values(findStylesheetDefects(allowed)).flat()).toEqual([]);
    });
});
