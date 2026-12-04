#!/usr/bin/env node
// Writes the README's settings and commands tables from `package.json` `contributes`, in the format docs:check reads (UX-P6.4a, LST-3).
// The generator owns the row set, the first cell (`key`, or `Category: Title` for a palette command) and the Default cell; it never
// reorders rows or rewrites a Description. A missing row is appended in manifest order (a setting seeded with its manifest description,
// " Deprecated." added when the manifest deprecates it; a command with an empty Description, which check-readme.mjs then reports); a row
// the manifest does not contribute is dropped. The tables are found by their docs:check headers; the header and separator stay verbatim.
//
// Usage: node scripts/gen-readme-tables.mjs           (prints both tables: the start of a README written from a blank page)
//        node scripts/gen-readme-tables.mjs --write   (rewrites the rows of both tables in README.md)
//        node scripts/gen-readme-tables.mjs --check   (exit 1 when --write would change README.md, or a table is missing)
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contributedSettings, paletteCommands } from './check-docs-drift.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const SETTINGS_HEADER = '| Setting | Default | Description |';
export const COMMANDS_HEADER = '| Command | Description |';

/** The cells of a table row, as docs:check splits them (an escaped `\|` stays inside its cell). */
const cellsOf = line => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim());
/** A cell's text without the code span or bold markup around it. */
const unquote = cell => {
    const wrapped = /^`([^`]*)`$/.exec(cell) ?? /^\*\*(.*)\*\*$/.exec(cell);
    return (wrapped ? wrapped[1] : cell).trim();
};
const row = cells => `| ${cells.join(' | ')} |`;
/** Manifest text as one table cell: on one line, its pipes escaped. */
const cellText = text => String(text ?? '').replace(/\s*\r?\n\s*/g, ' ').replace(/\|/g, '\\|').trim();

/** The line range of a table: its header's index, and the rows after the separator up to the first line that is no table row. */
function locate(lines, header) {
    const start = lines.findIndex(line => line.trim() === header);
    if (start < 0) {
        return undefined;
    }
    let end = start + 2;
    while (end < lines.length && lines[end].trim().startsWith('|')) {
        end++;
    }
    return { start, rows: lines.slice(start + 2, end), end };
}

/** The settings rows the manifest asks for, given the rows there are. */
export function settingsRows(existing, manifest) {
    const settings = new Map(contributedSettings(manifest));
    const kept = existing.map(cellsOf).filter(cells => settings.has(unquote(cells[0])));
    const listed = new Set(kept.map(cells => unquote(cells[0])));
    const lines = kept.map(cells => row([`\`${unquote(cells[0])}\``, `\`${String(settings.get(unquote(cells[0])).default)}\``, cells.at(-1) ?? '']));
    for (const [key, schema] of settings) {
        if (!listed.has(key)) {
            const deprecated = schema.deprecationMessage || schema.markdownDeprecationMessage;
            const description = cellText(schema.markdownDescription ?? schema.description);
            lines.push(row([`\`${key}\``, `\`${String(schema.default)}\``, deprecated ? `${description} Deprecated.`.trim() : description]));
        }
    }
    return lines;
}

/** The commands rows the manifest asks for (the palette's commands), given the rows there are. */
export function commandsRows(existing, manifest) {
    const commands = paletteCommands(manifest).map(command => ({ names: [command.title, command.category ? `${command.category}: ${command.title}` : undefined].filter(Boolean), cell: command.category ? `${command.category}: ${command.title}` : command.title }));
    const find = name => commands.find(command => command.names.includes(name));
    const kept = existing.map(cellsOf).filter(cells => find(unquote(cells[0])) !== undefined);
    const listed = new Set(kept.map(cells => find(unquote(cells[0]))));
    const lines = kept.map(cells => row([`\`${find(unquote(cells[0])).cell}\``, cells.at(-1) ?? '']));
    for (const command of commands) {
        if (!listed.has(command)) {
            lines.push(row([`\`${command.cell}\``, '']));
        }
    }
    return lines;
}

/** The README with both tables' rows written from the manifest; throws when a table's header is missing. */
export function writeTables(readme, manifest) {
    const newline = readme.includes('\r\n') ? '\r\n' : '\n';
    let lines = readme.split(/\r?\n/);
    for (const [header, rowsFor] of [[SETTINGS_HEADER, settingsRows], [COMMANDS_HEADER, commandsRows]]) {
        const table = locate(lines, header);
        if (table === undefined) {
            throw new Error(`README.md: no table with the header "${header}"`);
        }
        lines = [...lines.slice(0, table.start + 2), ...rowsFor(table.rows, manifest), ...lines.slice(table.end)];
    }
    return lines.join(newline);
}

/** Both tables written from the manifest alone (no existing rows): header, separator and rows. */
export function blankTables(manifest) {
    return [
        SETTINGS_HEADER, '|---------|---------|-------------|', ...settingsRows([], manifest), '',
        COMMANDS_HEADER, '|---------|-------------|', ...commandsRows([], manifest),
    ].join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const mode = process.argv[2];
    const file = path.join(repoRoot, 'README.md');
    const manifest = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    if (mode === undefined) {
        console.log(blankTables(manifest));
    } else if (mode === '--write' || mode === '--check') {
        const readme = readFileSync(file, 'utf8');
        let next;
        try {
            next = writeTables(readme, manifest);
        } catch (error) {
            console.error(error instanceof Error ? error.message : String(error));
            process.exit(1);
        }
        if (mode === '--write') {
            if (next !== readme) {
                writeFileSync(file, next);
            }
            console.log(next === readme ? 'gen-readme-tables: README.md already follows the manifest.' : 'gen-readme-tables: README.md tables written.');
        } else {
            const [before, after] = [readme.split(/\r?\n/), next.split(/\r?\n/)];
            const differing = after.filter((line, index) => line !== before[index]);
            for (const line of differing) {
                console.error(`README.md would read: ${line}`);
            }
            console.log(next === readme ? 'gen-readme-tables: the tables follow the manifest.' : `gen-readme-tables: ${differing.length} row(s) differ; run --write.`);
            process.exitCode = next === readme ? 0 : 1;
        }
    } else {
        console.error('usage: node scripts/gen-readme-tables.mjs [--write | --check]');
        process.exitCode = 2;
    }
}
