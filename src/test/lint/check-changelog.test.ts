import { describe, expect, it } from 'vitest';
import { contentFindings, legacyFindings } from '../../../scripts/check-changelog.mjs';

/**
 * `scripts/check-changelog.mjs` (UX-P6.6; D21, D40) on inline CHANGELOGs: the content rules above the 1.x releases, the heading
 * order and the byte-identical 1.x part. The committed CHANGELOG is never read here (the Windows job checks it out with CRLF).
 */

const HEADER = ['# Changelog', '', 'All notable changes.', ''];
const LEGACY = ['## [1.18.9] - 2026-10-10', '', '### Fixed', '- Fixed `src/webview/App.tsx` and V3 of N12 (1.x text is never checked)', ''];
/** A CHANGELOG with an empty `[Unreleased]`, the `[2.0.0]` lines given and the 1.x part. */
const changelog = (...release: string[]): string => [...HEADER, '## [Unreleased]', '', '## [2.0.0] - 2026-10-17', '', ...release, '', ...LEGACY].join('\n');

describe('check-changelog (UX-P6.6)', () => {
    it('passes a 2.0.0 written for users, with user vocabulary', () => {
        expect(contentFindings(changelog(
            '### Breaking changes', '', '- **VS Code 1.90 or newer** — Update VS Code; 1.85 to 1.89 keep 1.18.9.', '',
            '### Added', '- **Consolidate Tab** — Brings packages to one version across the feeds of `nuget.config` sources.', '',
            '### Changed', '- **The Delete key asks first, with the `nuiget.confirmUninstall` setting**', '',
            '### Fixed', '- **Installed packages restore from the stored list**',
        ))).toEqual([]);
    });

    it('a plan, finding, rule or ADR id fails above the 1.x releases', () => {
        expect(contentFindings(changelog('### Added', '- **Focus** — Fixed in UX-P6.fix-7.'))).toEqual([
            'CHANGELOG.md:10: "UX-P6" is a plan, finding, rule or ADR id',
            'CHANGELOG.md:10: "P6.fix" is a plan, finding, rule or ADR id',
        ]);
        expect(contentFindings(changelog('### Fixed', '- **N12 fixed**'))).toEqual(['CHANGELOG.md:10: "N12" is a plan, finding, rule or ADR id']);
        expect(contentFindings(changelog('### Fixed', '- **V3 fixed**'))).toHaveLength(1);
        expect(contentFindings(changelog('### Fixed', '- **DS-ROW-5 and ADR-013 hold**'))).toHaveLength(2);
    });

    it('a source path, a file name and an internal name fail; whole words only', () => {
        expect(contentFindings(changelog('### Changed', '- **Moved `src/core/cli` and `rowMenu.ts`**'))).toEqual([
            'CHANGELOG.md:10: "src/" is a source path or file name',
            'CHANGELOG.md:10: "rowMenu.ts" is a source path or file name',
        ]);
        expect(contentFindings(changelog('### Changed', '- **The bus, the store, the slice, the Catalog and the harness on both surfaces**'))).toHaveLength(6);
        expect(contentFindings(changelog('### Changed', '- **Restored packages, a stored password and the catalog of a feed**'))).toEqual([]);
    });

    it('the release headings: [Unreleased] if present, then [2.0.0], then the 1.x releases', () => {
        expect(contentFindings([...HEADER, '## [2.0.0] - 2026-10-17', '', ...LEGACY].join('\n'))).toEqual([]);
        const extra = [...HEADER, '## [Unreleased]', '', '## [2.1.0]', '', '## [2.0.0] - 2026-10-17', '', ...LEGACY].join('\n');
        expect(contentFindings(extra)).toEqual(['CHANGELOG.md:5: above the 1.x releases there is [Unreleased] (optional), then [2.0.0], and nothing else (found Unreleased, 2.1.0, 2.0.0)']);
        const swapped = [...HEADER, '## [2.0.0] - 2026-10-17', '', '## [Unreleased]', '', ...LEGACY].join('\n');
        expect(contentFindings(swapped)).toHaveLength(1);
    });

    it('the ### headings of a release in the order Breaking changes, Added, Changed, Fixed, and no other', () => {
        expect(contentFindings(changelog('### Fixed', '- **A**', '', '### Added', '- **B** — C.'))).toEqual(['CHANGELOG.md:12: the heading "Added" is out of order (Breaking changes, Added, Changed, Fixed)']);
        expect(contentFindings(changelog('### Security', '- **A**'))).toEqual(['CHANGELOG.md:9: the heading "Security" is none of Breaking changes, Added, Changed, Fixed']);
        expect(contentFindings(changelog('### Added', '- **A** — B.', '', '### Added', '- **C** — D.'))).toHaveLength(1);
    });

    it('the 1.x releases are byte-identical to origin/main\'s, line ends aside', () => {
        const base = changelog('### Added', '- **Old** — Text.');
        expect(legacyFindings(changelog('### Added', '- **New** — Other text.'), base)).toEqual([]);
        expect(legacyFindings(changelog('### Added', '- **New** — Other text.').replace(/\n/g, '\r\n'), base)).toEqual([]);
        const edited = changelog('### Added', '- **New** — Text.').replace('(1.x text is never checked)', '(edited)');
        expect(legacyFindings(edited, base)).toEqual(['CHANGELOG.md:15: the 1.x releases differ from origin/main (its line 15)']);
        expect(legacyFindings([...HEADER, '## [Unreleased]', ''].join('\n'), base)).toEqual(['CHANGELOG.md:1: the 1.x releases are missing']);
        expect(legacyFindings(base, '# Changelog')).toEqual(['CHANGELOG.md:1: origin/main has no 1.x release to compare with']);
    });
});
