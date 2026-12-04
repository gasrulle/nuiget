import { describe, expect, it } from 'vitest';
import { blankTables, writeTables } from '../../../scripts/gen-readme-tables.mjs';

/**
 * `scripts/gen-readme-tables.mjs` (UX-P6.4a, LST-3) on inline READMEs: it owns the row set, the first cell and the Default cell, keeps
 * the rows' order and Descriptions, appends and drops rows by the manifest, and refuses a README without a table.
 */

const manifest = {
    contributes: {
        configuration: {
            properties: {
                'nuiget.first': { type: 'string', default: 'a', description: 'First.' },
                'nuiget.second': { type: 'number', default: 5, markdownDescription: 'Second, as `markdown`.' },
                'nuiget.old': { type: 'boolean', default: false, description: 'Old.', deprecationMessage: 'Gone.' },
            },
        },
        commands: [
            { command: 'nuiget.open', title: 'Open', category: 'nUIget' },
            { command: 'nuiget.refresh', title: 'Refresh', category: 'nUIget' },
            { command: 'nuiget.row.copyId', title: 'Copy Package ID' },
        ],
        menus: { commandPalette: [{ command: 'nuiget.row.copyId', when: 'false' }] },
    },
};

const readmeOf = (settings: string[], commands: string[]): string => [
    '# nUIget', '',
    '| Setting | Default | Description |', '|---------|---------|-------------|', ...settings, '',
    '## Commands', '',
    '| Command | Description |', '|---------|-------------|', ...commands, '',
    'The end.', '',
].join('\n');

describe('gen-readme-tables (UX-P6.4a)', () => {
    it('keeps the rows\' order and Descriptions, rewrites the first and Default cells, appends a missing row and drops a stray one', () => {
        const readme = readmeOf(
            ['| `nuiget.second` | `4` | Kept words. |', '| nuiget.first | a | Also kept. |', '| `nuiget.gone` | `x` | Dropped. |'],
            ['| `nUIget: Refresh` | Read again. |', '| `Open` | Open it. |', '| `nUIget: Gone` | Dropped. |'],
        );
        expect(writeTables(readme, manifest)).toBe(readmeOf(
            ['| `nuiget.second` | `5` | Kept words. |', '| `nuiget.first` | `a` | Also kept. |', '| `nuiget.old` | `false` | Old. Deprecated. |'],
            ['| `nUIget: Refresh` | Read again. |', '| `nUIget: Open` | Open it. |'],
        ));
    });

    it('seeds a new setting with its markdown description and a new command with an empty Description', () => {
        const written = writeTables(readmeOf([], []), manifest);
        expect(written).toContain('| `nuiget.second` | `5` | Second, as `markdown`. |');
        expect(written).toContain('| `nUIget: Open` |  |');
        expect(written).not.toContain('Copy Package ID');
    });

    it('is idempotent: a README it wrote is written again unchanged', () => {
        const once = writeTables(readmeOf([], ['| `nUIget: Open` | Open it. |']), manifest);
        expect(writeTables(once, manifest)).toBe(once);
    });

    it('keeps CRLF line ends', () => {
        const readme = readmeOf(['| `nuiget.first` | `a` | Kept. |'], []).replace(/\n/g, '\r\n');
        expect(writeTables(readme, manifest).split('\r\n').length).toBe(writeTables(readme, manifest).split('\n').length);
    });

    it('refuses a README without either table', () => {
        expect(() => writeTables('# nUIget\n\n| Command | Description |\n|---|---|\n', manifest)).toThrow('no table with the header "| Setting | Default | Description |"');
        expect(() => writeTables('| Setting | Default | Description |\n|---|---|---|\n', manifest)).toThrow('no table with the header "| Command | Description |"');
    });

    it('writes both tables from the manifest alone for a README started from a blank page', () => {
        expect(blankTables(manifest).split('\n')).toEqual([
            '| Setting | Default | Description |', '|---------|---------|-------------|',
            '| `nuiget.first` | `a` | First. |', '| `nuiget.second` | `5` | Second, as `markdown`. |', '| `nuiget.old` | `false` | Old. Deprecated. |',
            '',
            '| Command | Description |', '|---------|-------------|',
            '| `nUIget: Open` |  |', '| `nUIget: Refresh` |  |',
        ]);
    });
});
