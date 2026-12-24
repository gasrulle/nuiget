import { describe, expect, it } from 'vitest';
import { contentFindings, legacyFindings, PUBLISHED } from '../../../scripts/check-changelog.mjs';

/**
 * `scripts/check-changelog.mjs` (UX-P6.6, UX-P7.6, UX-P7.8, UX-P7.11a, UX-P7.15a, UX-P7.18a, UX-P7.20a, UX-P7.22a; D21, D40) on inline CHANGELOGs: the content rules above the published `[2.0.6]`, the
 * heading order and the byte-identical published part. The committed CHANGELOG is never read here (the Windows job checks it out with CRLF).
 */

const HEADER = ['# Changelog', '', 'All notable changes.', ''];
/** The published part: `[2.0.6]`, `[2.0.5]`, `[2.0.4]`, `[2.0.3]`, `[2.0.2]`, `[2.0.1]`, `[2.0.0]` and a 1.x release, whose text is never checked for words. */
const PUBLISHED_PART = [
    '## [2.0.6] - 2026-12-24', '', '### Changed', '- **Homepage** — Changed in UX-P7.21 by `package.json` and `scripts/check-readme.mjs` (2.0.6 text is never checked)', '',
    '## [2.0.5] - 2026-12-24', '', '### Fixed', '- **Images** — Fixed in UX-P7.20 by `README.md` and `scripts/check-readme.mjs` (2.0.5 text is never checked)', '',
    '## [2.0.4] - 2026-12-20', '', '### Fixed', '- **Status** — Fixed in UX-P7.fix-12 by `src/webview/shared/primitives/Row.tsx` (2.0.4 text is never checked)', '',
    '## [2.0.3] - 2026-12-19', '', '### Added', '- **Hero** — Added in UX-P7.13b by `README.md` and `scripts/render-hero.mjs` (2.0.3 text is never checked)', '',
    '## [2.0.2] - 2026-12-18', '', '### Changed', '- **Name** — Changed in UX-P7.9 by `package.json` and `scripts/check-readme.mjs` (2.0.2 text is never checked)', '',
    '## [2.0.1] - 2026-12-08', '', '### Fixed', '- **Focus** — Fixed in UX-P7.fix-9 by `src/webview/App.tsx` (2.0.1 text is never checked)', '',
    '## [2.0.0] - 2026-12-07', '', '### Added', '- **Focus** — Fixed in UX-P6.fix-7 by `src/webview/App.tsx` (published text is never checked)', '',
    '## [1.18.9] - 2026-10-10', '', '### Fixed', '- Fixed `src/webview/App.tsx` and V3 of N12 (1.x text is never checked)', '',
];
/** A CHANGELOG with `[Unreleased]` holding the lines given, then the published part. */
const changelog = (...unreleased: string[]): string => [...HEADER, '## [Unreleased]', '', ...unreleased, '', ...PUBLISHED_PART].join('\n');

describe('check-changelog (UX-P6.6, UX-P7.6, UX-P7.8, UX-P7.11a, UX-P7.15a, UX-P7.18a, UX-P7.20a, UX-P7.22a)', () => {
    it('freezes at the published 2.0.6', () => {
        expect(PUBLISHED).toBe('2.0.6');
    });

    it('passes an [Unreleased] written for users, with user vocabulary', () => {
        expect(contentFindings(changelog(
            '### Breaking changes', '', '- **VS Code 1.90 or newer** — Update VS Code; 1.85 to 1.89 keep 1.18.9.', '',
            '### Added', '- **Consolidate Tab** — Brings packages to one version across the feeds of `nuget.config` sources.', '',
            '### Changed', '- **The Delete key asks first, with the `nuiget.confirmUninstall` setting**', '',
            '### Fixed', '- **Installed packages restore from the stored list**',
        ))).toEqual([]);
    });

    it('a plan, finding, rule or ADR id fails above the published 2.0.6', () => {
        expect(contentFindings(changelog('### Added', '- **Focus** — Fixed in UX-P6.fix-7.'))).toEqual([
            'CHANGELOG.md:8: "UX-P6" is a plan, finding, rule or ADR id',
            'CHANGELOG.md:8: "P6.fix" is a plan, finding, rule or ADR id',
        ]);
        expect(contentFindings(changelog('### Fixed', '- **N12 fixed**'))).toEqual(['CHANGELOG.md:8: "N12" is a plan, finding, rule or ADR id']);
        expect(contentFindings(changelog('### Fixed', '- **V3 fixed**'))).toHaveLength(1);
        expect(contentFindings(changelog('### Fixed', '- **DS-ROW-5 and ADR-013 hold**'))).toHaveLength(2);
    });

    it('the published 2.0.6, 2.0.5, 2.0.4, 2.0.3, 2.0.2, 2.0.1, 2.0.0 and the 1.x releases are held by the comparison alone, never by the content rules', () => {
        expect(contentFindings([...HEADER, ...PUBLISHED_PART].join('\n'))).toEqual([]);
        expect(contentFindings(changelog())).toEqual([]);
    });

    it('a release being prepared above the published 2.0.6 is checked like [Unreleased]', () => {
        const release = (...lines: string[]): string => [...HEADER, '## [Unreleased]', '', '## [2.0.7] - 2027-01-05', '', ...lines, '', ...PUBLISHED_PART].join('\n');
        expect(contentFindings(release('### Fixed', '- **Lists no longer show stale data after a change**'))).toEqual([]);
        expect(contentFindings(release('### Fixed', '- **N12 fixed in the bus**'))).toEqual([
            'CHANGELOG.md:10: "N12" is a plan, finding, rule or ADR id',
            'CHANGELOG.md:10: "bus" is an internal name',
        ]);
    });

    it('a source path, a file name and an internal name fail; whole words only', () => {
        expect(contentFindings(changelog('### Changed', '- **Moved `src/core/cli` and `rowMenu.ts`**'))).toEqual([
            'CHANGELOG.md:8: "src/" is a source path or file name',
            'CHANGELOG.md:8: "rowMenu.ts" is a source path or file name',
        ]);
        expect(contentFindings(changelog('### Changed', '- **The bus, the store, the slice, the Catalog and the harness on both surfaces**'))).toHaveLength(6);
        expect(contentFindings(changelog('### Changed', '- **Restored packages, a stored password and the catalog of a feed**'))).toEqual([]);
    });

    it('the release headings: [Unreleased] if present, then releases newer than 2.0.6 from the newest down, then [2.0.6]', () => {
        const above = (...headings: string[]): string => [...HEADER, ...headings.flatMap(heading => [heading, '']), ...PUBLISHED_PART].join('\n');
        expect(contentFindings(above())).toEqual([]);
        expect(contentFindings(above('## [Unreleased]'))).toEqual([]);
        expect(contentFindings(above('## [Unreleased]', '## [2.0.7] - 2027-01-05'))).toEqual([]);
        expect(contentFindings(above('## [2.1.0] - 2027-01-10', '## [2.0.7] - 2027-01-05'))).toEqual([]);
        expect(contentFindings(above('## [Unreleased]', '## [2.0.7]', '## [2.1.0]'))).toEqual([
            'CHANGELOG.md:5: above the published [2.0.6] there is [Unreleased] (optional), then releases newer than 2.0.6, newest first, and nothing else (found Unreleased, 2.0.7, 2.1.0)',
        ]);
        expect(contentFindings(above('## [2.0.7]', '## [Unreleased]'))).toHaveLength(1);
        expect(contentFindings(above('## [2.0.7]', '## [2.0.7]'))).toHaveLength(1);
        expect(contentFindings(above('## [1.19.0]'))).toHaveLength(1);
        expect(contentFindings(above('## [2.0.0]'))).toHaveLength(1);
        expect(contentFindings(above('## [2.0.1]'))).toHaveLength(1);
        expect(contentFindings(above('## [2.0.2]'))).toHaveLength(1);
        expect(contentFindings(above('## [2.0.3]'))).toHaveLength(1);
        expect(contentFindings(above('## [2.0.4]'))).toHaveLength(1);
        expect(contentFindings(above('## [2.0.5]'))).toHaveLength(1);
        expect(contentFindings(above('## [2.0.6]'))).toHaveLength(0);
        expect(contentFindings(above('## [Next]'))).toHaveLength(1);
    });

    it('the ### headings of a release in the order Breaking changes, Added, Changed, Fixed, and no other', () => {
        expect(contentFindings(changelog('### Fixed', '- **A**', '', '### Added', '- **B** — C.'))).toEqual(['CHANGELOG.md:10: the heading "Added" is out of order (Breaking changes, Added, Changed, Fixed)']);
        expect(contentFindings(changelog('### Security', '- **A**'))).toEqual(['CHANGELOG.md:7: the heading "Security" is none of Breaking changes, Added, Changed, Fixed']);
        expect(contentFindings(changelog('### Added', '- **A** — B.', '', '### Added', '- **C** — D.'))).toHaveLength(1);
    });

    it('the published releases are byte-identical to origin/main\'s, line ends aside', () => {
        const base = changelog('### Added', '- **Old** — Text.');
        expect(legacyFindings(changelog('### Added', '- **New** — Other text.'), base)).toEqual([]);
        expect(legacyFindings(changelog('### Added', '- **New** — Other text.').replace(/\n/g, '\r\n'), base)).toEqual([]);
        const released = [...HEADER, '## [Unreleased]', '', '## [2.0.7] - 2027-01-05', '', '### Fixed', '- **A fix**', '', ...PUBLISHED_PART].join('\n');
        expect(legacyFindings(released, base)).toEqual([]);
        const edited206 = changelog('### Added', '- **New** — Text.').replace('(2.0.6 text is never checked)', '(edited)');
        expect(legacyFindings(edited206, base)).toEqual(['CHANGELOG.md:13: the published releases differ from origin/main (its line 13)']);
        const edited205 = changelog('### Added', '- **New** — Text.').replace('(2.0.5 text is never checked)', '(edited)');
        expect(legacyFindings(edited205, base)).toEqual(['CHANGELOG.md:18: the published releases differ from origin/main (its line 18)']);
        const edited204 = changelog('### Added', '- **New** — Text.').replace('(2.0.4 text is never checked)', '(edited)');
        expect(legacyFindings(edited204, base)).toEqual(['CHANGELOG.md:23: the published releases differ from origin/main (its line 23)']);
        const edited203 = changelog('### Added', '- **New** — Text.').replace('(2.0.3 text is never checked)', '(edited)');
        expect(legacyFindings(edited203, base)).toEqual(['CHANGELOG.md:28: the published releases differ from origin/main (its line 28)']);
        const edited202 = changelog('### Added', '- **New** — Text.').replace('(2.0.2 text is never checked)', '(edited)');
        expect(legacyFindings(edited202, base)).toEqual(['CHANGELOG.md:33: the published releases differ from origin/main (its line 33)']);
        const edited201 = changelog('### Added', '- **New** — Text.').replace('(2.0.1 text is never checked)', '(edited)');
        expect(legacyFindings(edited201, base)).toEqual(['CHANGELOG.md:38: the published releases differ from origin/main (its line 38)']);
        const edited2 = changelog('### Added', '- **New** — Text.').replace('(published text is never checked)', '(edited)');
        expect(legacyFindings(edited2, base)).toEqual(['CHANGELOG.md:43: the published releases differ from origin/main (its line 43)']);
        const edited1 = changelog('### Added', '- **New** — Text.').replace('(1.x text is never checked)', '(edited)');
        expect(legacyFindings(edited1, base)).toEqual(['CHANGELOG.md:48: the published releases differ from origin/main (its line 48)']);
        expect(legacyFindings([...HEADER, '## [Unreleased]', '', ...PUBLISHED_PART.slice(5)].join('\n'), base)).toEqual(['CHANGELOG.md:1: the published [2.0.6] release is missing']);
        expect(legacyFindings(base, '# Changelog')).toEqual(['CHANGELOG.md:1: origin/main has no [2.0.6] release to compare with']);
    });
});
