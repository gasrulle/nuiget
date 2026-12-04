#!/usr/bin/env node
// Checks README.md, the Marketplace's Details tab, against the listing rules of the Design System (UX-P6.4a; LST-1..4, LST-6):
// no developer-only heading, word or plan id, the internal word "surface" included (LST-6); every relative link resolves in the tree
// (LST-1); no line inside a fenced code block over 100 characters (LST-4); no Action cell of a Key and Action table holds a sentence
// break, code spans and straight-quoted texts taken out (LST-4, UX-P6.fix-9); every image is absolute HTTPS,
// no inline SVG, no `data:` source and no SVG from a host vsce does not trust (LST-1, LST-4); an image of raw.githubusercontent.com is
// pinned to a full commit SHA or a version tag, and for this repository names a file of the tree (LST-2); the settings and commands
// tables follow the manifest, each row described (LST-3, through the docs:check functions); the file stays within MAX_BYTES (LST-4).
// One line per finding, `README.md:<line>: <rule id> <text>`.
//
// The check is a fast mirror, not LST-1's proof: `vsce package` in CI's Build & Package job is.
//
// Usage: node scripts/check-readme.mjs                   (exit 1 on any finding)
//        node scripts/check-readme.mjs --pending P6.4b   (exit 0 while the tracker row is not done; then as bare)
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCommandsTable, checkSettingsTable, tableRows, trackerStatuses } from './check-docs-drift.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The README's byte ceiling: under the largest Details page measured without pruning (37,135 bytes, research H89). */
export const MAX_BYTES = 32768;

/** The hosts vsce accepts an SVG image from (`TrustedSVGSources`, @vscode/vsce 4.0.0 `out/package.js`); a test compares the copy. */
export const TRUSTED_SVG_HOSTS = [
    'api.travis-ci.com', 'app.fossa.io', 'badge.buildkite.com', 'badge.fury.io', 'badgen.net', 'badges.frapsoft.com', 'badges.gitter.im',
    'cdn.travis-ci.com', 'ci.appveyor.com', 'circleci.com', 'cla.opensource.microsoft.com', 'codacy.com', 'codeclimate.com', 'codecov.io',
    'coveralls.io', 'david-dm.org', 'deepscan.io', 'dev.azure.com', 'docs.rs', 'flat.badgen.net', 'gitlab.com', 'godoc.org',
    'goreportcard.com', 'img.shields.io', 'isitmaintained.com', 'marketplace.visualstudio.com', 'nodesecurity.io', 'opencollective.com',
    'snyk.io', 'travis-ci.com', 'visualstudio.com', 'vsmarketplacebadges.dev',
];

/** Words a heading of the shipped README never holds (LST-6); whole words, any case. In body text they may be the user's own words. */
export const FORBIDDEN_HEADINGS = ['Development', 'Contributing', 'Architecture', 'Testing'];

/**
 * Developer-only words, anywhere in the file, code spans included (LST-6): case-insensitive tool names, exact paths, then the
 * repository's internal word for the main panel and the sidebar as a whole word in any case (UX-P6.fix-8).
 */
export const FORBIDDEN_WORDS = [/vitest/i, /extester/i, /esbuild/i, /docs\/plans/, /CLAUDE\.md/, /ARCHITECTURE\.md/, /\bsurfaces?\b/i];

/** The longest line inside a fenced code block: a longer one scrolls the block sideways at the 882 px body (LST-4, UX-P6.fix-8). */
export const MAX_FENCED_LINE = 100;

/** A sentence break in a keyboard table's Action cell: a period, white space and the whole word after it (LST-4, UX-P6.fix-9). */
const SENTENCE_BREAK = /\.\s+[A-Z][A-Za-z]*/;

/** The cells of a table row, split on unescaped `|`. */
const rowCells = text => text.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim());

/**
 * The findings of every table whose header row's cells are exactly Key and Action (LST-4, UX-P6.fix-9): an Action cell is a fragment,
 * so it holds no sentence break once its code spans and straight-quoted texts are taken out (a quoted product sentence is no hit).
 * `lines` is the README split into lines; tables inside a fenced block are not read.
 */
export function keyTableFindings(lines) {
    const findings = [];
    let fenced = false;
    let inTable = false;
    lines.forEach((text, index) => {
        if (/^\s*(```|~~~)/.test(text)) {
            fenced = !fenced;
            inTable = false;
            return;
        }
        if (fenced) {
            return;
        }
        const trimmed = text.trim();
        if (!trimmed.startsWith('|')) {
            inTable = false;
            return;
        }
        if (!inTable) {
            const header = rowCells(trimmed);
            const delimiter = rowCells(lines[index + 1] ?? '');
            inTable = header.length === 2 && header[0] === 'Key' && header[1] === 'Action' && delimiter.length === 2
                && delimiter.every(cell => /^:?-+:?$/.test(cell));
            return;
        }
        if (/^\|?\s*:?-+:?\s*\|/.test(trimmed)) {
            return;
        }
        const action = (rowCells(trimmed)[1] ?? '').replace(/`[^`]*`/g, 'code').replace(/"[^"]*"/g, 'quote');
        const match = SENTENCE_BREAK.exec(action);
        if (match) {
            findings.push({ line: index + 1, text: `README.md:${index + 1}: LST-4 the Action cell of a keyboard table holds a sentence break ("${match[0]}")` });
        }
    });
    return findings;
}

/** Plan, finding, rule and ADR ids (LST-6), case-sensitive, outside link and image destinations. */
const IDS = [/UX-P\d/, /\bP\d+\.(?:\d|fix)/, /\b[NVXHWD][1-9]\d{0,2}\b/, /\bDS-[A-Z]+-\d+/, /\bADR-\d+/, /\bLST-\d/];

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const IMAGE = /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const LINK = /\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const IMG_TAG = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;

/** `owner/name` of the manifest's GitHub repository, lower case, or `undefined`. */
function repositoryOf(manifest) {
    const url = typeof manifest.repository === 'string' ? manifest.repository : manifest.repository?.url;
    const match = /github\.com[/:]([^/]+)\/([^/.]+)/.exec(url ?? '');
    return match ? `${match[1]}/${match[2]}`.toLowerCase() : undefined;
}

/** vsce's own rule for a GitHub workflow badge (`isGitHubBadge`). */
const isGitHubBadge = href => /^https:\/\/github\.com\/[^/]+\/[^/]+\/(actions\/)?workflows\/.*badge\.svg/.test(href);

/** The findings of one image source on `line` (LST-1, LST-2, LST-4). */
function imageFindings(source, line, repository, exists) {
    const at = `README.md:${line}:`;
    if (/^data:/i.test(source)) {
        return [`${at} LST-4 an image has a data: source`];
    }
    if (!/^https:\/\//i.test(source)) {
        return [`${at} LST-4 the image ${source} is not an absolute https: URL`];
    }
    const findings = [];
    let url;
    try {
        url = new URL(source);
    } catch {
        // vsce refuses it too ('Invalid image source'); a finding, never a throw out of the check.
        return [`${at} LST-4 the image ${source} is not a valid URL`];
    }
    if (url.pathname.toLowerCase().endsWith('.svg') && !TRUSTED_SVG_HOSTS.includes(url.host.toLowerCase()) && !isGitHubBadge(url.href)) {
        findings.push(`${at} LST-4 the SVG image ${source} is not from a host vsce trusts`);
    }
    if (url.host.toLowerCase() === 'raw.githubusercontent.com') {
        const [owner, name, ref, ...rest] = url.pathname.split('/').filter(Boolean);
        if (!/^[0-9a-f]{40}$/.test(ref ?? '') && !/^v\d+\.\d+\.\d+/.test(ref ?? '')) {
            findings.push(`${at} LST-2 the image ${source} is pinned to ${ref ?? 'nothing'}, not a full commit SHA or a version tag`);
        }
        if (`${owner}/${name}`.toLowerCase() === repository && !exists(decodeURIComponent(rest.join('/')))) {
            findings.push(`${at} LST-2 the image ${source} names ${rest.join('/')}, which is not in the tree`);
        }
    } else if (url.host.toLowerCase() === 'github.com' && /^\/[^/]+\/[^/]+\/(raw|blob)\//.test(url.pathname)) {
        findings.push(`${at} LST-2 the image ${source} uses a github.com /raw/ or /blob/ URL; use raw.githubusercontent.com with a pinned ref`);
    }
    return findings;
}

/** The table findings of docs:check (LST-3), placed on their table's header line, and a row with an empty Description. */
function tableFindings(readme, lines, manifest) {
    const findings = [];
    for (const [header, check] of [['| Setting | Default | Description |', checkSettingsTable], ['| Command | Description |', checkCommandsTable]]) {
        const line = lines.findIndex(text => text.trim() === header) + 1;
        for (const finding of check(readme, manifest)) {
            findings.push(`README.md:${line}: LST-3 ${finding.replace(/^README\.md: /, '')}`);
        }
        (tableRows(readme, header) ?? []).forEach((row, index) => {
            if ((row.at(-1) ?? '') === '') {
                findings.push(`README.md:${line + 2 + index}: LST-3 the row ${row[0]} has no description`);
            }
        });
    }
    return findings;
}

/**
 * Every finding of the README, in line order and then by rule. `exists` answers a path relative to the repository root (the README's
 * folder).
 */
export function readmeFindings(readme, manifest, exists) {
    const lines = readme.split(/\r?\n/);
    const repository = repositoryOf(manifest);
    const findings = [];
    const keyTables = keyTableFindings(lines);
    let fenced = false;
    lines.forEach((text, index) => {
        const line = index + 1;
        const at = `README.md:${line}:`;
        if (/^\s*(```|~~~)/.test(text)) {
            fenced = !fenced;
        } else if (fenced && text.length > MAX_FENCED_LINE) {
            findings.push(`${at} LST-4 a line of a fenced code block is ${text.length} characters, over ${MAX_FENCED_LINE}`);
        }
        findings.push(...keyTables.filter(finding => finding.line === line).map(finding => finding.text));
        const heading = fenced ? null : /^\s{0,3}#{1,6}\s+(.*)$/.exec(text);
        if (heading) {
            for (const word of FORBIDDEN_HEADINGS) {
                if (new RegExp(`\\b${word}\\b`, 'i').test(heading[1])) {
                    findings.push(`${at} LST-6 the heading "${heading[1].trim()}" names ${word}`);
                }
            }
        }
        for (const word of FORBIDDEN_WORDS) {
            const match = word.exec(text);
            if (match) {
                findings.push(`${at} LST-6 "${match[0]}" is developer-only`);
            }
        }
        if (/<svg\b/i.test(text)) {
            findings.push(`${at} LST-4 an inline <svg>`);
        }
        const sources = [...[...text.matchAll(IMAGE)].map(match => match[1]), ...[...text.matchAll(IMG_TAG)].map(match => match[1])];
        for (const source of sources) {
            findings.push(...imageFindings(source, line, repository, exists));
        }
        // Links, with the images (also inside a link's text) taken out first.
        const withoutImages = text.replace(IMAGE, 'image');
        for (const match of withoutImages.matchAll(LINK)) {
            const destination = match[1];
            if (SCHEME.test(destination) || destination.startsWith('#')) {
                continue;
            }
            const target = decodeURIComponent(destination.replace(/[#?].*$/, ''));
            if (target !== '' && !exists(target)) {
                findings.push(`${at} LST-1 the relative link ${destination} names no file of the tree`);
            }
        }
        // Ids outside link and image destinations and outside <img> tags.
        const prose = withoutImages.replace(LINK, (whole, destination) => whole.slice(0, whole.length - destination.length - 2) + ')').replace(IMG_TAG, '');
        for (const id of IDS) {
            const match = id.exec(prose);
            if (match) {
                findings.push(`${at} LST-6 the id "${match[0]}" is a plan, finding, rule or ADR id`);
            }
        }
    });
    findings.push(...tableFindings(readme, lines, manifest));
    const bytes = Buffer.byteLength(lines.join('\n'), 'utf8');
    if (bytes > MAX_BYTES) {
        findings.push(`README.md:1: LST-4 ${bytes} bytes, over the ${MAX_BYTES}-byte ceiling`);
    }
    return findings;
}

/**
 * The verdict of a run: the finding lines, the summary and the exit code. With `pending`, the tracker row of that item decides: not
 * `done`, the findings are printed and the run passes; `done`, the run is the bare check; no such row, the run fails.
 */
export function runCheck(findings, { pending, tracker } = {}) {
    const count = `check-readme: ${findings.length} finding(s)`;
    if (pending === undefined) {
        return { lines: [...findings, count], exitCode: findings.length > 0 ? 1 : 0 };
    }
    const item = pending.replace(/^UX-/, '');
    const status = trackerStatuses(tracker ?? '').get(item);
    if (status === undefined) {
        return { lines: [`check-readme: --pending ${item} names no row of docs/plans/STATUS-ux.md`], exitCode: 1 };
    }
    if (status === 'done') {
        return { lines: [...findings, `${count} (hard: ${item} is done)`], exitCode: findings.length > 0 ? 1 : 0 };
    }
    return { lines: [...findings, `${count}, pending ${item}`], exitCode: 0 };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const flag = args.indexOf('--pending');
    const pending = flag >= 0 ? args[flag + 1] : undefined;
    if (flag >= 0 && (pending === undefined || pending.startsWith('--'))) {
        console.error('usage: node scripts/check-readme.mjs [--pending <item>]');
        process.exit(2);
    }
    const read = file => readFileSync(path.join(repoRoot, file), 'utf8');
    const findings = readmeFindings(read('README.md'), JSON.parse(read('package.json')), file => existsSync(path.join(repoRoot, file)));
    const { lines, exitCode } = runCheck(findings, { pending, tracker: pending === undefined ? undefined : read('docs/plans/STATUS-ux.md') });
    for (const line of lines) {
        console.log(line);
    }
    process.exitCode = exitCode;
}
