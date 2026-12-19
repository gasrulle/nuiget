#!/usr/bin/env node
// The body of a GitHub release: the CHANGELOG section of one published version, without its heading (UX-P7.17; ADR-000
// D9; the architecture-advisor's ruling of 2026-12-19, DO 3, `docs/plans/handoff/P7.17-rulings.md`). The release v2.0.3
// carries exactly that text, so `.github/workflows/github-release.yml` writes the notes of every later release the same way
// and `release-tag.yml` refuses a version whose section is missing or undated.
//
// Usage: node scripts/release-notes.mjs --version <x.y.z> --changelog <file> (--check | --out <file>)
//   --check   exit 0 when the section exists, is dated and has a `### ` heading; exit 1 with the reason otherwise
//   --out     writes the section's text to the file (exit 1 with the reason when it cannot)
// Exit 2 for a usage error. Node built-ins only.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Escapes a version for a regular expression. */
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The lines between `## [<version>] - YYYY-MM-DD` and the next `## [` heading, without the heading or the blank lines around
 * them, joined with `\n` and ending in one. Throws for a missing or undated heading, for `Unreleased` and for a section that
 * has no `### ` heading.
 */
export function releaseNotes(changelog, version) {
    if (!/^\d+\.\d+\.\d+$/.test(version)) {
        throw new Error(`'${version}' is not a release version (x.y.z); [Unreleased] has no release notes.`);
    }
    const lines = changelog.replace(/\r\n/g, '\n').split('\n');
    const start = lines.findIndex(line => line.startsWith(`## [${version}]`));
    if (start < 0) {
        throw new Error(`CHANGELOG has no section ## [${version}].`);
    }
    if (!new RegExp(`^## \\[${escape(version)}\\] - \\d{4}-\\d{2}-\\d{2}$`).test(lines[start])) {
        throw new Error(`The section of ${version} is not dated: '${lines[start]}' (expected '## [${version}] - YYYY-MM-DD').`);
    }
    const next = lines.findIndex((line, index) => index > start && line.startsWith('## ['));
    const body = lines.slice(start + 1, next < 0 ? lines.length : next);
    while (body.length > 0 && body[0].trim() === '') {
        body.shift();
    }
    while (body.length > 0 && body[body.length - 1].trim() === '') {
        body.pop();
    }
    if (!body.some(line => line.startsWith('### '))) {
        throw new Error(`The section of ${version} has no ### heading.`);
    }
    return `${body.join('\n')}\n`;
}

/** Parses `--version`, `--changelog` and exactly one of `--check` or `--out <file>`; throws a usage message otherwise. */
export function parseArgs(argv) {
    const options = { check: false };
    for (let index = 0; index < argv.length; index++) {
        const flag = argv[index];
        if (flag === '--check') {
            options.check = true;
        } else if (flag === '--version' || flag === '--changelog' || flag === '--out') {
            const value = argv[++index];
            if (value === undefined || value.startsWith('--')) {
                throw new Error(`${flag} needs a value.`);
            }
            options[flag.slice(2)] = value;
        } else {
            throw new Error(`Unknown argument '${flag}'.`);
        }
    }
    if (options.version === undefined || options.changelog === undefined || options.check === (options.out !== undefined)) {
        throw new Error('Usage: node scripts/release-notes.mjs --version <x.y.z> --changelog <file> (--check | --out <file>)');
    }
    return options;
}

/** Runs the CLI on `argv`; returns its exit code (0 written or checked, 1 refused, 2 usage) and writes its messages to `log`. */
export function main(argv, log = console.error) {
    let options;
    try {
        options = parseArgs(argv);
    } catch (error) {
        log(error.message);
        return 2;
    }
    try {
        const notes = releaseNotes(readFileSync(options.changelog, 'utf8'), options.version);
        if (!options.check) {
            writeFileSync(options.out, notes);
        }
        return 0;
    } catch (error) {
        log(`release-notes: ${error.message}`);
        return 1;
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
