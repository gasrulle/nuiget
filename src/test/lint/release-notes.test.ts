import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { main, parseArgs, releaseNotes } from '../../../scripts/release-notes.mjs';

/**
 * `scripts/release-notes.mjs` (UX-P7.17; the architecture-advisor's ruling of 2026-12-19, DO 3 and DO 4): the body of a
 * GitHub release is the CHANGELOG section of its version without the heading, as release v2.0.3's is.
 */

// Windows runners check text files out with CRLF line endings; the function reads either.
const CHANGELOG = readFileSync(path.join(process.cwd(), 'CHANGELOG.md'), 'utf8');

/** The body of release v2.0.3 as GitHub serves it (`gh api repos/gasrulle/nuiget/releases/tags/v2.0.3`, read 2026-12-19). */
const V203_BODY = [
    '### Added',
    '',
    '- **Available on Open VSX** — nUIget can now be installed from the Open VSX Registry as well as the Visual Studio Marketplace',
    '',
    '### Changed',
    '',
    "- **A New Animation on the Extension's Page: a Search, an Install and Update All**",
    '',
].join('\n');

const sample = (...sections: string[]): string => ['# Changelog', '', '## [Unreleased]', '', ...sections].join('\n');

describe('release-notes (UX-P7.17)', () => {
    it('writes the notes of 2.0.3 from the CHANGELOG equal to the body of release v2.0.3', () => {
        expect(releaseNotes(CHANGELOG, '2.0.3').trimEnd()).toBe(V203_BODY.trimEnd());
    });

    it('returns the section without its heading and the blank lines around it, up to the next release heading', () => {
        const notes = releaseNotes(sample('## [1.2.3] - 2026-01-02', '', '', '### Fixed', '', '- **A Fix**', '', '', '## [1.2.2] - 2026-01-01', '', '### Added', '- **Old**'), '1.2.3');
        expect(notes).toBe('### Fixed\n\n- **A Fix**\n');
        expect(releaseNotes(sample('## [1.2.3] - 2026-01-02', '### Fixed', '- **Last**'), '1.2.3')).toBe('### Fixed\n- **Last**\n');
        expect(releaseNotes(sample('## [1.2.3] - 2026-01-02', '', '### Fixed', '- **Crlf**', '').replace(/\n/g, '\r\n'), '1.2.3')).toBe('### Fixed\n- **Crlf**\n');
    });

    it('refuses a missing section', () => {
        expect(() => releaseNotes(sample('## [1.2.2] - 2026-01-01', '### Fixed', '- **A Fix**'), '1.2.3')).toThrow('no section ## [1.2.3]');
    });

    it('refuses an undated heading', () => {
        expect(() => releaseNotes(sample('## [1.2.3]', '### Fixed', '- **A Fix**'), '1.2.3')).toThrow('is not dated');
        expect(() => releaseNotes(sample('## [1.2.3] - soon', '### Fixed', '- **A Fix**'), '1.2.3')).toThrow('is not dated');
    });

    it('refuses Unreleased and any name that is not a release version', () => {
        expect(() => releaseNotes(sample('### Added', '- **New**'), 'Unreleased')).toThrow('[Unreleased] has no release notes');
        expect(() => releaseNotes(sample('## [1.2] - 2026-01-02', '### Fixed'), '1.2')).toThrow('is not a release version');
    });

    it('refuses a section with no ### heading', () => {
        expect(() => releaseNotes(sample('## [1.2.3] - 2026-01-02', '', '- **A Fix**', '', '## [1.2.2] - 2026-01-01', '### Fixed'), '1.2.3')).toThrow('no ### heading');
        expect(() => releaseNotes(sample('## [1.2.3] - 2026-01-02', '', '## [1.2.2] - 2026-01-01', '### Fixed'), '1.2.3')).toThrow('no ### heading');
    });

    it('reads its arguments: --version, --changelog and exactly one of --check or --out', () => {
        expect(parseArgs(['--version', '1.2.3', '--changelog', 'C.md', '--check'])).toEqual({ check: true, version: '1.2.3', changelog: 'C.md' });
        expect(parseArgs(['--version', '1.2.3', '--changelog', 'C.md', '--out', 'n.md'])).toEqual({ check: false, version: '1.2.3', changelog: 'C.md', out: 'n.md' });
        expect(() => parseArgs(['--version', '1.2.3', '--changelog', 'C.md'])).toThrow('Usage');
        expect(() => parseArgs(['--version', '1.2.3', '--changelog', 'C.md', '--check', '--out', 'n.md'])).toThrow('Usage');
        expect(() => parseArgs(['--version', '--changelog', 'C.md', '--check'])).toThrow('--version needs a value');
        expect(() => parseArgs(['--bogus'])).toThrow("Unknown argument '--bogus'");
    });

    describe('the command line', () => {
        let dir: string | undefined;
        afterEach(() => {
            if (dir !== undefined) {
                rmSync(dir, { recursive: true, force: true });
                dir = undefined;
            }
        });

        it('exits 0 and writes the notes, 0 on a passing check, 1 on a refusal and 2 on a usage error', () => {
            dir = mkdtempSync(path.join(tmpdir(), 'nuiget-release-notes-'));
            const changelog = path.join(dir, 'CHANGELOG.md');
            const out = path.join(dir, 'notes.md');
            writeFileSync(changelog, sample('## [1.2.3] - 2026-01-02', '', '### Fixed', '- **A Fix**', ''));
            const log: string[] = [];
            const capture = (line: string): void => {
                log.push(line);
            };
            expect(main(['--version', '1.2.3', '--changelog', changelog, '--out', out], capture)).toBe(0);
            expect(readFileSync(out, 'utf8')).toBe('### Fixed\n- **A Fix**\n');
            expect(main(['--version', '1.2.3', '--changelog', changelog, '--check'], capture)).toBe(0);
            expect(log).toEqual([]);
            expect(main(['--version', '1.2.4', '--changelog', changelog, '--check'], capture)).toBe(1);
            expect(log.at(-1)).toBe('release-notes: CHANGELOG has no section ## [1.2.4].');
            expect(main(['--version', '1.2.3', '--changelog', changelog], capture)).toBe(2);
            expect(log.at(-1)).toMatch(/^Usage/);
        });
    });
});
