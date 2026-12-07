import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TOKENS } from '../../../docs/design/tools/spec.mjs';
import { ALLOWANCE, blockOf, countDefects, ruleDefects, ruleRows, specDefects, tokenDefects, trackerStatuses } from '../../../scripts/check-design-tokens.mjs';

/** UX-P1.5: the design reference check on the tree and on planted defects. */
const CSS = `
/* A comment { --nuiget-a: wrong; } */
:root {
    --nuiget-a: var(--vscode-a, 1px);
    --nuiget-b: 2px;
    --nuiget-held: 24px;
}

:root[data-look="modern"] {
    --nuiget-b: 3px;
}

@media (forced-colors: active) {
    :root {
        --nuiget-a: Canvas;
    }
}
`;
const token = (name: string, value: string, more: Record<string, string> = {}) => ({ name, value, ...more });
const REFERENCE = { tokens: [token('--nuiget-a', 'var(--vscode-a, 1px)', { forcedColors: 'Canvas' }), token('--nuiget-b', '2px', { modernValue: '3px' }), token('--nuiget-held', '22px')] };
const OWNER = { '--nuiget-held': 'P9.9' };

describe('check-design-tokens', () => {
    it('the tree holds', () => {
        const reference = JSON.parse(readFileSync('docs/design/tokens.json', 'utf8')) as typeof REFERENCE;
        const tracker = readFileSync('docs/plans/STATUS-ux.md', 'utf8');
        expect(tokenDefects(reference, readFileSync('src/webview/shared/tokens.css', 'utf8'), trackerStatuses(tracker))).toEqual([]);
        const rows = ruleRows(readFileSync('docs/design/design-system.md', 'utf8'));
        expect(rows.length).toBeGreaterThan(0);
        expect(ruleDefects(rows)).toEqual([]);
        // Every allowance names an item the tracker knows.
        expect(Object.values(ALLOWANCE).filter(item => !trackerStatuses(tracker).has(item))).toEqual([]);
        // The generator's spec follows the reference, and the reference's counts follow its tokens (UX-P5.fix-39).
        expect(specDefects(reference, TOKENS)).toEqual([]);
        expect(countDefects(reference)).toEqual([]);
    });

    it('reads a block, comments left out, the media block through its nested root', () => {
        expect(blockOf(CSS, ':root {')?.get('--nuiget-a')).toBe('var(--vscode-a, 1px)');
        expect(blockOf(CSS, ':root[data-look="modern"] {')?.get('--nuiget-b')).toBe('3px');
        expect(blockOf(CSS, '@media (forced-colors: active) {')?.get('--nuiget-a')).toBe('Canvas');
        expect(blockOf(CSS, 'body.nothing {')).toBeUndefined();
    });

    it('accepts the reference and an allowed difference', () => {
        expect(tokenDefects(REFERENCE, CSS, new Map([['P9.9', 'open']]), OWNER)).toEqual([]);
    });

    it('finds a colour token with a forced-colours value in neither file (UX-P4.10)', () => {
        const statuses = new Map([['P9.9', 'open']]);
        const colour = { tokens: [...REFERENCE.tokens, token('--nuiget-color-c', 'var(--vscode-c)', { kind: 'color' })] };
        const css = CSS.replace('    --nuiget-b: 2px;\n', '    --nuiget-b: 2px;\n    --nuiget-color-c: var(--vscode-c);\n');
        expect(tokenDefects(colour, css, statuses, OWNER)).toEqual(['--nuiget-color-c forced colours: tokens.json has none']);
        // A size token needs none, and a colour token with its forced value passes.
        const withForced = { tokens: [...REFERENCE.tokens.map(entry => entry.name === '--nuiget-a' ? { ...entry, kind: 'color' } : entry)] };
        expect(tokenDefects(withForced, CSS, statuses, OWNER)).toEqual([]);
    });

    it('finds a token that differs in any block, one that is absent and one the reference lacks', () => {
        const statuses = new Map([['P9.9', 'open']]);
        expect(tokenDefects(REFERENCE, CSS.replace('var(--vscode-a, 1px)', 'var(--vscode-a, 9px)'), statuses, OWNER)).toEqual(['--nuiget-a :root: tokens.css var(--vscode-a, 9px), tokens.json var(--vscode-a, 1px)']);
        expect(tokenDefects(REFERENCE, CSS.replace('--nuiget-b: 3px;', '--nuiget-b: 4px;'), statuses, OWNER)).toEqual(['--nuiget-b Modern UI: tokens.css 4px, tokens.json 3px']);
        expect(tokenDefects(REFERENCE, CSS.replace('--nuiget-a: Canvas;', '--nuiget-a: Field;'), statuses, OWNER)).toEqual(['--nuiget-a forced colours: tokens.css Field, tokens.json Canvas']);
        expect(tokenDefects(REFERENCE, CSS.replace('    --nuiget-b: 2px;\n', ''), statuses, OWNER)).toEqual(['--nuiget-b :root: tokens.css has none, tokens.json 2px']);
        expect(tokenDefects(REFERENCE, CSS.replace('--nuiget-b: 2px;', '--nuiget-b: 2px;\n    --nuiget-extra: 1px;'), statuses, OWNER)).toEqual(['--nuiget-extra :root: not in tokens.json']);
    });

    it('an allowance fails once the tokens agree, once its item is done, and for a token that is gone', () => {
        const open = new Map([['P9.9', 'open']]);
        expect(tokenDefects(REFERENCE, CSS.replace('--nuiget-held: 24px', '--nuiget-held: 22px'), open, OWNER)).toEqual(['--nuiget-held: tokens.css agrees with tokens.json, remove its allowance (P9.9)']);
        expect(tokenDefects(REFERENCE, CSS, new Map([['P9.9', 'done']]), OWNER)).toEqual(['--nuiget-held: its allowance names P9.9, which is done']);
        expect(tokenDefects(REFERENCE, CSS, open, { ...OWNER, '--nuiget-gone': 'P9.9' })).toEqual(['--nuiget-gone: an allowance for a token tokens.json does not have']);
    });

    describe('the token spec against tokens.json (UX-P5.fix-39)', () => {
        const json = (name: string, more: Record<string, unknown> = {}) => ({ name: `--nuiget-${name}`, kind: 'space', group: 'inset', value: '0px', usage: 'Use.', rules: ['DS-A-1'], ...more });
        const spec = (name: string, more: Record<string, unknown> = {}) => ({ name, kind: 'space', group: 'inset', value: '0px', usage: 'Use.', rules: ['DS-A-1'], ...more });
        const reference = { tokens: [json('a'), json('b', { modernValue: '4px' }), json('color-c', { kind: 'color', group: 'color-line', forcedColors: 'Canvas' })] };
        const tokens = [spec('a'), spec('b', { modern: '4px' }), spec('color-c', { kind: 'color', group: 'color-line', forced: 'Canvas' })];
        const changed = (name: string, more: Record<string, unknown>) => tokens.map(entry => (entry.name === name ? { ...entry, ...more } : entry));

        it('accepts a spec that agrees in every name, field and place', () => {
            expect(specDefects(reference, tokens)).toEqual([]);
        });

        it('finds a name in one file only, either way', () => {
            expect(specDefects(reference, tokens.filter(entry => entry.name !== 'b'))).toEqual(['--nuiget-b spec.mjs: not in TOKENS']);
            expect(specDefects(reference, [...tokens, spec('retired')])).toEqual(['--nuiget-retired spec.mjs: not in tokens.json']);
        });

        it('finds a field that differs: value, modern, forced, rules and usage', () => {
            expect(specDefects(reference, changed('a', { value: '1px' }))).toEqual(['--nuiget-a spec.mjs value: TOKENS 1px, tokens.json 0px']);
            expect(specDefects(reference, changed('b', { modern: undefined }))).toEqual(['--nuiget-b spec.mjs modern: TOKENS has none, tokens.json 4px']);
            expect(specDefects(reference, changed('color-c', { forced: 'Field' }))).toEqual(['--nuiget-color-c spec.mjs forced: TOKENS Field, tokens.json Canvas']);
            expect(specDefects(reference, changed('a', { rules: ['DS-A-1', 'DS-A-2'] }))).toEqual(['--nuiget-a spec.mjs rules: TOKENS ["DS-A-1","DS-A-2"], tokens.json ["DS-A-1"]']);
            expect(specDefects(reference, changed('a', { usage: 'Old use.' }))).toEqual(['--nuiget-a spec.mjs usage: TOKENS Old use., tokens.json Use.']);
        });

        it('finds two entries swapped', () => {
            expect(specDefects(reference, [tokens[1], tokens[0], tokens[2]])).toEqual([
                'spec.mjs order: place 1 of the shared names is --nuiget-b in TOKENS, --nuiget-a in tokens.json',
                'spec.mjs order: place 2 of the shared names is --nuiget-a in TOKENS, --nuiget-b in tokens.json',
            ]);
        });

        it('reads the counts against the tokens: total, each kind either way, the look-switched ones', () => {
            const counts = { total: 3, byKind: { space: 2, color: 1 }, lookSwitched: 1 };
            expect(countDefects({ ...reference, counts })).toEqual([]);
            expect(countDefects({ ...reference, counts: { ...counts, total: 2 } })).toEqual(['counts.total: tokens.json 2, its tokens 3']);
            expect(countDefects({ ...reference, counts: { ...counts, byKind: { space: 1, color: 1 } } })).toEqual(['counts.byKind.space: tokens.json 1, its tokens 2']);
            expect(countDefects({ ...reference, counts: { ...counts, byKind: { space: 2, color: 1, size: 1 } } })).toEqual(['counts.byKind.size: tokens.json 1, its tokens none']);
            expect(countDefects({ ...reference, counts: { ...counts, byKind: { space: 2 } } })).toEqual(['counts.byKind.color: tokens.json has none, its tokens 1']);
            expect(countDefects({ ...reference, counts: { ...counts, lookSwitched: 0 } })).toEqual(['counts.lookSwitched: tokens.json 0, its tokens 1']);
        });
    });

    it('reads the tracker row whatever its notes hold', () => {
        const statuses = trackerStatuses('| P1.1 | P1 | `tokens` | done | abc | 2026-10-30 | Notes \\| with a bar |\r\n| P1.5a | P1 | Item | open |  |  |  |\n| Rule | Helper |\n');
        expect([...statuses]).toEqual([['P1.1', 'done'], ['P1.5a', 'open']]);
    });

    it('reads the rules of section 1 only, and finds a repeated id and a rule without a measurement', () => {
        const markdown = ['', '## 1. Rules', '| Id | Rule | Measurement |', '| DS-A-1 | Rule | Lint \\| reads it |', '| DS-A-2 | Rule | — |', '| DS-A-1 | Rule |  |', '## 2. Other', '| DS-A-9 | Not a rule row | x |'].join('\n');
        const rows = ruleRows(markdown);
        expect(rows.map(row => row.id)).toEqual(['DS-A-1', 'DS-A-2', 'DS-A-1']);
        expect(ruleDefects(rows)).toEqual(['DS-A-2: no measurement line', 'DS-A-1: the id is repeated', 'DS-A-1: no measurement line']);
    });
});
