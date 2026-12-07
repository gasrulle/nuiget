import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_BYTES, readmeFindings, runCheck, TRUSTED_SVG_HOSTS } from '../../../scripts/check-readme.mjs';

/**
 * `scripts/check-readme.mjs` (UX-P6.4a; LST-1..4, LST-6) on inline READMEs: one passing and one failing case per rule, and the three
 * outcomes of `--pending`. The committed README's verdict is never asserted here: it is red until UX-P6.4b rewrites it.
 */

const SHA = '0123456789abcdef0123456789abcdef01234567';
const manifest = {
    repository: { type: 'git', url: 'https://github.com/gasrulle/nuiget' },
    contributes: {
        configuration: { properties: { 'nuiget.limit': { type: 'number', default: 20, description: 'Limit.' } } },
        commands: [{ command: 'nuiget.open', title: 'Open', category: 'nUIget' }],
    },
};
const TABLES = [
    '| Setting | Default | Description |',
    '|---------|---------|-------------|',
    '| `nuiget.limit` | `20` | The most results a search returns. |',
    '',
    '| Command | Description |',
    '|---------|-------------|',
    '| `nUIget: Open` | Open the main panel. |',
];
const TREE = new Set(['LICENSE', 'CHANGELOG.md', 'resources/readme/main.png']);
const exists = (file: string): boolean => TREE.has(file);
/** The findings of a README made of `body` and the two valid tables. */
const findingsOf = (...body: string[]): string[] => readmeFindings([...body, '', ...TABLES].join('\n'), manifest, exists);

describe('check-readme (UX-P6.4a)', () => {
    it('passes a README of user content, pinned images and tables that follow the manifest', () => {
        expect(findingsOf(
            '# nUIget for VS Code',
            '## Features',
            `![Installed](https://raw.githubusercontent.com/gasrulle/nuiget/${SHA}/resources/readme/main.png)`,
            '[![Version](https://img.shields.io/visual-studio-marketplace/v/gasrulle.nuiget)](https://marketplace.visualstudio.com/items?itemName=gasrulle.nuiget)',
            'Works in Remote development and on [the license](LICENSE) terms; see [Settings](#settings).',
        )).toEqual([]);
    });

    it('a: a heading that names developer content fails; the word in body text does not', () => {
        expect(findingsOf('## Contributing')).toEqual(['README.md:1: LST-6 the heading "Contributing" names Contributing']);
        expect(findingsOf('### Testing and Architecture')).toHaveLength(2);
        expect(findingsOf('Works in Remote development.')).toEqual([]);
        expect(findingsOf('```', '# Development', '```')).toEqual([]);
    });

    it('b: a developer-only word fails anywhere, a code span included', () => {
        expect(findingsOf('Built with `esbuild`.')).toEqual(['README.md:1: LST-6 "esbuild" is developer-only']);
        expect(findingsOf('See docs/plans for more.')).toEqual(['README.md:1: LST-6 "docs/plans" is developer-only']);
        expect(findingsOf('Read CLAUDE.md first.')).toHaveLength(1);
        expect(findingsOf('Tested with Vitest and ExTester.')).toHaveLength(2);
        expect(findingsOf('Fast builds and quick tests.')).toEqual([]);
    });

    it('c: a plan, finding, rule or ADR id fails in text, never in a link destination', () => {
        // An item id meets two of the patterns (the UX prefix and the plan number): two lines.
        expect(findingsOf('Fixed in UX-P6.4a.')).toEqual(['README.md:1: LST-6 the id "UX-P6" is a plan, finding, rule or ADR id', 'README.md:1: LST-6 the id "P6.4" is a plan, finding, rule or ADR id']);
        expect(findingsOf('Fixed in P9.fix-3.')).toHaveLength(1);
        expect(findingsOf('See finding N1.')).toHaveLength(1);
        expect(findingsOf('Rule DS-ROW-5 holds.')).toHaveLength(1);
        expect(findingsOf('As ADR-013 says.')).toHaveLength(1);
        expect(findingsOf('LST-2 holds.')).toHaveLength(1);
        expect(findingsOf('[the page](https://example.com/N1/P9.1)')).toEqual([]);
        expect(findingsOf('Version 2.0 on .NET 10 and Node 20.')).toEqual([]);
    });

    it('d: a relative link to a file the tree lacks fails; one it has, an anchor and an absolute link pass', () => {
        expect(findingsOf('[Contributing](.github/CONTRIBUTING.md)')).toEqual(['README.md:1: LST-1 the relative link .github/CONTRIBUTING.md names no file of the tree']);
        expect(findingsOf('[License](LICENSE) [log](CHANGELOG.md#200) [top](#features) [mail](mailto:a@example.com) [site](https://example.com)')).toEqual([]);
    });

    it('e: an inline SVG, a data: image, a relative or http: image and an SVG from an untrusted host fail', () => {
        expect(findingsOf('<svg viewBox="0 0 1 1"></svg>')).toEqual(['README.md:1: LST-4 an inline <svg>']);
        expect(findingsOf('![x](data:image/png;base64,AAAA)')).toEqual(['README.md:1: LST-4 an image has a data: source']);
        expect(findingsOf('![x](resources/readme/main.png)')).toEqual(['README.md:1: LST-4 the image resources/readme/main.png is not an absolute https: URL']);
        expect(findingsOf('<img src="http://example.com/a.png">')).toHaveLength(1);
        expect(findingsOf('![a](https://[bad)')).toEqual(['README.md:1: LST-4 the image https://[bad is not a valid URL']);
        expect(findingsOf('![x](https://example.com/badge.svg)')).toEqual(['README.md:1: LST-4 the SVG image https://example.com/badge.svg is not from a host vsce trusts']);
        expect(findingsOf('![x](https://img.shields.io/badge/a.svg) ![ci](https://github.com/gasrulle/nuiget/actions/workflows/ci.yml/badge.svg) ![p](https://example.com/a.png)')).toEqual([]);
    });

    it('f: a raw.githubusercontent.com image pinned to a branch or a short SHA fails; a full SHA or a version tag passes', () => {
        expect(findingsOf('![x](https://raw.githubusercontent.com/gasrulle/nuiget/main/resources/readme/main.png)')).toEqual(['README.md:1: LST-2 the image https://raw.githubusercontent.com/gasrulle/nuiget/main/resources/readme/main.png is pinned to main, not a full commit SHA or a version tag']);
        expect(findingsOf('![x](https://raw.githubusercontent.com/gasrulle/nuiget/0123456/resources/readme/main.png)')).toHaveLength(1);
        expect(findingsOf('![x](https://raw.githubusercontent.com/gasrulle/nuiget/v2.0.0/resources/readme/main.png)')).toEqual([]);
        expect(findingsOf(`![x](https://raw.githubusercontent.com/gasrulle/nuiget/${SHA}/resources/readme/gone.png)`)).toEqual([`README.md:1: LST-2 the image https://raw.githubusercontent.com/gasrulle/nuiget/${SHA}/resources/readme/gone.png names resources/readme/gone.png, which is not in the tree`]);
        expect(findingsOf(`![x](https://raw.githubusercontent.com/someone/else/${SHA}/a.png)`)).toEqual([]);
        expect(findingsOf('![x](https://github.com/gasrulle/nuiget/raw/main/resources/readme/main.png)')).toHaveLength(1);
    });

    it('g: a table that does not follow the manifest, or a row with no description, fails', () => {
        const readme = (rows: string[]): string => ['# nUIget', '', ...rows].join('\n');
        const missing = readme(['| Setting | Default | Description |', '|---|---|---|', '', ...TABLES.slice(4)]);
        expect(readmeFindings(missing, manifest, exists)).toEqual(['README.md:3: LST-3 the settings table has no row for nuiget.limit']);
        const empty = readme([...TABLES.slice(0, 4), '| Command | Description |', '|---|---|', '| `nUIget: Open` |  |']);
        expect(readmeFindings(empty, manifest, exists)).toEqual(['README.md:9: LST-3 the row `nUIget: Open` has no description']);
    });

    it('h: a README over the byte ceiling fails', () => {
        expect(findingsOf('a'.repeat(MAX_BYTES))).toEqual([`README.md:1: LST-4 ${MAX_BYTES + [...TABLES, ''].join('\n').length + 1} bytes, over the ${MAX_BYTES}-byte ceiling`]);
        expect(findingsOf('a'.repeat(1000))).toEqual([]);
    });

    it('i: the internal word "surface" fails as a whole word in any case; a longer word that holds it passes (UX-P6.fix-8)', () => {
        expect(findingsOf('An installed search result of one project on both surfaces.')).toEqual(['README.md:1: LST-6 "surfaces" is developer-only']);
        expect(findingsOf('Surface settings.')).toEqual(['README.md:1: LST-6 "Surface" is developer-only']);
        expect(findingsOf('The error surfaced once and may resurface.')).toEqual([]);
    });

    it('j: a line inside a fenced code block over 100 characters fails; 100, a fence line and a line outside a fence pass (UX-P6.fix-8)', () => {
        const long = `<add key="Feed" value="https://${'a'.repeat(101 - '<add key="Feed" value="https://'.length - '" />'.length)}" />`;
        expect(long).toHaveLength(101);
        expect(findingsOf('```xml', long, '```')).toEqual(['README.md:2: LST-4 a line of a fenced code block is 101 characters, over 100']);
        expect(findingsOf('~~~', long, '~~~')).toHaveLength(1);
        expect(findingsOf('```xml', long.slice(1), '```')).toEqual([]);
        expect(findingsOf(long)).toEqual([]);
        expect(findingsOf(`\`\`\`${'x'.repeat(120)}`, 'short', '```')).toEqual([]);
    });

    it('k: an Action cell of a Key and Action table that holds a sentence break fails; quoted text, code spans and other tables pass (UX-P6.fix-9)', () => {
        const KEYS = ['| Key | Action |', '|-----|--------|'];
        // A sentence break in the second Key and Action table of the document.
        expect(findingsOf(...KEYS, '| `Tab` | Take the suggestion |', '', 'Text.', '', ...KEYS, '| `Enter` | Main panel: show the details. Sidebar: open it |')).toEqual([
            'README.md:9: LST-4 the Action cell of a keyboard table holds a sentence break (". Sidebar")',
        ]);
        // A quoted text and a break outside the quotes (the Delete cell's earlier shape).
        expect(findingsOf(...KEYS, '| `Delete` | Uninstall (Installed and Updates). Asks first, with "Do not ask me again" (`nuiget.confirmUninstall`) |')).toEqual([
            'README.md:3: LST-4 the Action cell of a keyboard table holds a sentence break (". Asks")',
        ]);
        expect(findingsOf(
            ...KEYS,
            '| `→` | Main panel: list the versions; on the row "The suggestions could not be loaded. Press → to retry.", ask again |',
            '| `Enter` | Run `a. B` in the box |',
            '| `Delete` | Uninstall the package, after a confirmation (`nuiget.confirmUninstall`); under All Projects use the menu |',
            '',
            '| Issue | Solution |',
            '|-------|----------|',
            '| A problem | Do this. Then that. |',
            '',
            '| Key | Action | Notes |',
            '|-----|--------|-------|',
            '| `Enter` | Open it. Then close it. | None |',
            '',
            '```',
            ...KEYS,
            '| `Enter` | Open it. Then close it. |',
            '```',
        )).toEqual([]);
    });

    it('--pending: an open row passes with the findings listed, a done row is the bare check, an unknown row fails', () => {
        const tracker = ['| ID | Phase | Item | Status | Commit | Date | Notes |', '|---|---|---|---|---|---|---|', '| P6.4b | P6 | README | open |  |  |  |', '| P0.1 | P0 | Probe | done | abc |  |  |'].join('\n');
        const findings = ['README.md:1: LST-6 x'];
        expect(runCheck(findings)).toEqual({ lines: ['README.md:1: LST-6 x', 'check-readme: 1 finding(s)'], exitCode: 1 });
        expect(runCheck([])).toEqual({ lines: ['check-readme: 0 finding(s)'], exitCode: 0 });
        expect(runCheck(findings, { pending: 'UX-P6.4b', tracker })).toEqual({ lines: ['README.md:1: LST-6 x', 'check-readme: 1 finding(s), pending P6.4b'], exitCode: 0 });
        expect(runCheck(findings, { pending: 'P0.1', tracker })).toEqual({ lines: ['README.md:1: LST-6 x', 'check-readme: 1 finding(s) (hard: P0.1 is done)'], exitCode: 1 });
        expect(runCheck([], { pending: 'P0.1', tracker }).exitCode).toBe(0);
        expect(runCheck(findings, { pending: 'P99.9', tracker })).toEqual({ lines: ['check-readme: --pending P99.9 names no row of docs/plans/STATUS-ux.md'], exitCode: 1 });
    });

    it('the trusted SVG hosts are vsce\'s own list', () => {
        const source = readFileSync(path.resolve('node_modules/@vscode/vsce/out/package.js'), 'utf8');
        const list = /const TrustedSVGSources = \[([^\]]*)\]/.exec(source)?.[1] ?? '';
        expect([...list.matchAll(/'([^']+)'/g)].map(match => match[1])).toEqual(TRUSTED_SVG_HOSTS);
    });
});
