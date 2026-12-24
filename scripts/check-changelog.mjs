#!/usr/bin/env node
// Checks CHANGELOG.md, the Marketplace's Changelog tab, for its readers (UX-P6.6, UX-P7.6, UX-P7.8, UX-P7.11a, UX-P7.15a, UX-P7.18a, UX-P7.20a, UX-P7.22a; D21, D40): in the sections above the
// newest published release's heading (`PUBLISHED`; `[Unreleased]`, optional, and the release being prepared, if any) no plan, finding, rule or
// ADR id, no source path or file name and no internal name; the release headings in order (`[Unreleased]` if present, then the releases newer
// than `PUBLISHED` from the newest down, then `PUBLISHED`) and, inside a release, its `###` headings in the order Breaking changes, Added,
// Changed, Fixed; the published part, `PUBLISHED` and every release below it, byte-identical to `origin/main` (line ends aside). The published
// part is held by that comparison alone: it is never edited (the 1.x history also predates the audience rule).
// One line per finding, `CHANGELOG.md:<line>: <text>`.
//
// Usage: node scripts/check-changelog.mjs   (exit 1 on any finding; `origin/main` must exist, CI's Lint job fetches it)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Plan, finding, rule and ADR ids, case-sensitive (the patterns of `check-readme.mjs`). */
export const IDS = [/UX-P\d/, /\bP\d+\.(?:\d|fix)/, /\b[NVXHWD][1-9]\d{0,2}\b/, /\bDS-[A-Z]+-\d+/, /\bADR-\d+/, /\bLST-\d/];

/** Source paths and file names of the repository. */
export const PATHS = [/\bsrc\//, /\bscripts\//, /\bdocs\//, /\b[\w-]+\.(?:tsx?|mjs|cjs)\b/];

/** The repository's internal names (D40: "bus, store, slice, Catalog, harness"), whole words; and its word for the main panel and the sidebar. */
export const INTERNAL = [/\bbus\b/i, /\bslices?\b/i, /\bCatalog\b/, /\bharness\b/i, /\bstore\b/, /\bsurfaces?\b/i];


/** The `###` headings of a release, in this order. */
export const KINDS = ['Breaking changes', 'Added', 'Changed', 'Fixed'];

/** The newest published release: its section and every one below it are frozen (UX-P7.6, UX-P7.8, UX-P7.11a, UX-P7.15a, UX-P7.18a, UX-P7.20a, UX-P7.22a; 2.0.6 published 2026-12-24). */
export const PUBLISHED = '2.0.6';

/** The line index of the published release's heading, or the line count when there is none. */
const firstPublished = lines => {
    const index = lines.findIndex(line => line.startsWith(`## [${PUBLISHED}]`));
    return index < 0 ? lines.length : index;
};

/** A positive number when version `a` is newer than `b` (both `major.minor.patch`). */
const compareVersions = (a, b) => {
    const left = a.split('.').map(Number);
    const right = b.split('.').map(Number);
    return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
};

/** The release headings above the published one: `Unreleased` first if present, then versions newer than it, newest first. */
const releasesInOrder = names => {
    const versions = names[0] === 'Unreleased' ? names.slice(1) : names;
    let previous;
    for (const name of versions) {
        if (!/^\d+\.\d+\.\d+$/.test(name) || compareVersions(name, PUBLISHED) <= 0 || (previous !== undefined && compareVersions(previous, name) <= 0)) {
            return false;
        }
        previous = name;
    }
    return true;
};

/** The findings of the sections above the published release: forbidden words and the heading order. */
export function contentFindings(changelog) {
    const lines = changelog.split(/\r?\n/);
    const end = firstPublished(lines);
    const findings = [];
    const releases = [];
    let kinds = [];
    for (let index = 0; index < end; index++) {
        const text = lines[index];
        const at = `CHANGELOG.md:${index + 1}:`;
        const release = /^## \[([^\]]+)\]/.exec(text);
        if (release) {
            releases.push({ name: release[1], line: index + 1 });
            kinds = [];
            continue;
        }
        const kind = /^### (.+)$/.exec(text);
        if (kind) {
            const order = KINDS.indexOf(kind[1].trim());
            if (order < 0) {
                findings.push(`${at} the heading "${kind[1].trim()}" is none of ${KINDS.join(', ')}`);
            } else if (kinds.some(seen => seen >= order)) {
                findings.push(`${at} the heading "${kind[1].trim()}" is out of order (${KINDS.join(', ')})`);
            }
            kinds.push(order);
            continue;
        }
        for (const [rules, what] of [[IDS, 'a plan, finding, rule or ADR id'], [PATHS, 'a source path or file name'], [INTERNAL, 'an internal name']]) {
            for (const rule of rules) {
                const match = rule.exec(text);
                if (match) {
                    findings.push(`${at} "${match[0]}" is ${what}`);
                }
            }
        }
    }
    const names = releases.map(release => release.name);
    if (!releasesInOrder(names)) {
        findings.push(`CHANGELOG.md:${releases[0]?.line ?? 1}: above the published [${PUBLISHED}] there is [Unreleased] (optional), then releases newer than ${PUBLISHED}, newest first, and nothing else (found ${names.join(', ')})`);
    }
    return findings;
}

/** The findings of the published part (`PUBLISHED` and every release below it) against `origin/main`'s: it is byte-identical, line ends aside. */
export function legacyFindings(changelog, base) {
    const ours = changelog.split(/\r?\n/);
    const theirs = base.split(/\r?\n/);
    const start = firstPublished(ours);
    const baseStart = firstPublished(theirs);
    if (baseStart === theirs.length) {
        return [`CHANGELOG.md:1: origin/main has no [${PUBLISHED}] release to compare with`];
    }
    if (start === ours.length) {
        return [`CHANGELOG.md:1: the published [${PUBLISHED}] release is missing`];
    }
    const a = ours.slice(start);
    const b = theirs.slice(baseStart);
    for (let index = 0; index < Math.max(a.length, b.length); index++) {
        if (a[index] !== b[index]) {
            return [`CHANGELOG.md:${start + index + 1}: the published releases differ from origin/main (its line ${baseStart + index + 1})`];
        }
    }
    return [];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const changelog = readFileSync(path.join(repoRoot, 'CHANGELOG.md'), 'utf8');
    let base;
    try {
        base = execFileSync('git', ['show', 'origin/main:CHANGELOG.md'], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
        console.error(`check-changelog: origin/main:CHANGELOG.md could not be read (${error instanceof Error ? error.message.split('\n')[0] : String(error)}); fetch origin/main first`);
        process.exit(1);
    }
    const findings = [...contentFindings(changelog), ...legacyFindings(changelog, base)];
    for (const finding of findings) {
        console.log(finding);
    }
    console.log(`check-changelog: ${findings.length} finding(s)`);
    process.exitCode = findings.length > 0 ? 1 : 0;
}
