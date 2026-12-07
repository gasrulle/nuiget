import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** The non-test TSX of the webviews: where a feature could write a primitive's class (ADR-010 Decision 4, UX-P2.3). */
function sources(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const file = path.join(dir, name);
        if (statSync(file).isDirectory()) {
            return sources(file);
        }
        return file.endsWith('.tsx') && !file.endsWith('.test.tsx') ? [file] : [];
    });
}

const holders = (needle: string): string[] => sources('src/webview').filter(file => readFileSync(file, 'utf8').includes(needle)).map(file => path.basename(file));

describe('the webviews\' controls', () => {
    it('every text button renders through Button: no nuiget-button class outside Button.tsx', () => {
        expect(holders('nuiget-button')).toEqual(['Button.tsx']);
    });

    it('every select renders through Select: no <select outside Select.tsx', () => {
        expect(holders('<select')).toEqual(['Select.tsx']);
    });

    it('every text input renders through TextField: no <input outside Checkbox.tsx and TextField.tsx', () => {
        expect(holders('<input').sort()).toEqual(['Checkbox.tsx', 'TextField.tsx']);
    });

    it('every check box renders through Checkbox: no input type=checkbox outside Checkbox.tsx', () => {
        expect(holders('type="checkbox"')).toEqual(['Checkbox.tsx']);
    });

    it('a central change is asked in its owner files only (UX-P5.11b)', () => {
        // VS Code's confirmation through cpm/confirm, asked by the one owner (design-advisor ruling of 2026-12-01, DO 8); no in-webview dialog.
        const walk = (dir: string): string[] => readdirSync(dir).flatMap(name => {
            const file = path.join(dir, name);
            if (statSync(file).isDirectory()) {
                return walk(file);
            }
            return /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) ? [file] : [];
        });
        const files = walk('src/webview');
        expect(files.filter(file => readFileSync(file, 'utf8').includes('<CentralUpdateDialog'))).toEqual([]);
        expect(files.filter(file => readFileSync(file, 'utf8').includes("'cpm/confirm'")).map(file => path.basename(file))).toEqual(['useCentralChange.ts']);
    });

    it('the Delete key\'s confirmation is mounted once per surface, in MainShell.tsx and SidebarView.tsx (UX-P4.2a, UX-P4.2b)', () => {
        expect(holders('<UninstallConfirmDialog').sort()).toEqual(['MainShell.tsx', 'SidebarView.tsx']);
    });

    it('restores start in one place, useRestore.ts (UX-P5.8)', () => {
        // The banner and the header's Restore Packages share the one path; `holders` reads TSX only, so this walks TS too.
        const walk = (dir: string): string[] => readdirSync(dir).flatMap(name => {
            const file = path.join(dir, name);
            if (statSync(file).isDirectory()) {
                return walk(file);
            }
            return /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) ? [file] : [];
        });
        const starters = walk('src/webview').filter(file => readFileSync(file, 'utf8').includes("run('ops/restore'")).map(file => path.basename(file));
        expect(starters).toEqual(['useRestore.ts']);
    });

    it('the source mapping is asked in one place, useSourceMapping.ts (UX-P5.10b)', () => {
        // The one webview caller of package/sourceMapping, main panel only (architecture-advisor ruling of 2026-12-01, DO 5).
        const walk = (dir: string): string[] => readdirSync(dir).flatMap(name => {
            const file = path.join(dir, name);
            if (statSync(file).isDirectory()) {
                return walk(file);
            }
            return /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) ? [file] : [];
        });
        const askers = walk('src/webview').filter(file => readFileSync(file, 'utf8').includes("'package/sourceMapping'")).map(file => path.basename(file));
        expect(askers).toEqual(['useSourceMapping.ts']);
    });

    it('gives a Button its collapse glyph only in a bulk toolbar, a secondary one only for Select All (§8 Bulk toolbar, UX-P5.fix-31)', () => {
        // The 250 and 300 px collapse rules of primitives.css are scoped by the `icon` prop alone; this set is what they reach.
        const tag = /<Button\b(?:[^<>{}]|\{(?:[^{}]|\{[^{}]*\})*\})*>/g;
        const sites = sources('src/webview').flatMap(file => {
            const text = readFileSync(file, 'utf8');
            return [...text.matchAll(tag)].filter(match => /\bicon=\{/.test(match[0])).map(match => {
                const at = match.index ?? 0;
                const inToolbar = text.lastIndexOf('<Toolbar', at) > text.lastIndexOf('</Toolbar>', at);
                return `${path.basename(file)} ${/data-testid="([^"]+)"/.exec(match[0])?.[1] ?? '?'} ${/variant="secondary"/.test(match[0]) ? 'secondary' : 'primary'}${inToolbar ? '' : ' outside a Toolbar'}`;
            });
        }).sort();
        expect(sites, 'a Button with `icon` collapses to its glyph in a narrow pane: §8\'s Bulk toolbar row names every site').toEqual([
            'AllProjectsUpdates.tsx select-all-button secondary',
            'AllProjectsUpdates.tsx update-all-button primary',
            'InstalledTab.tsx select-all-button secondary',
            'InstalledTab.tsx uninstall-selected-button primary',
            'UpdatesTab.tsx select-all-button secondary',
            'UpdatesTab.tsx update-all-button primary',
        ]);
    });
});
