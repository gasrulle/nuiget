import { ESLint } from 'eslint';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';

const REPO_ROOT = process.cwd();
const RULE = '@typescript-eslint/no-restricted-imports';

function valueImport(specifier: string): string {
    return `import { x } from '${specifier}';\nexport const y = x;\n`;
}

function typeImport(specifier: string): string {
    return `import type { X } from '${specifier}';\nexport type Y = X;\n`;
}

/** Messages of the import fence for `code` linted as if it were the file at `filePath`. */
async function fenceMessages(eslint: ESLint, filePath: string, code: string): Promise<string[]> {
    const [result] = await eslint.lintText(code, { filePath });
    return result.messages.filter(message => message.ruleId === RULE).map(message => message.message);
}

describe('ESLint import fences (plan §3)', () => {
    let eslint: ESLint;

    beforeAll(async () => {
        expect(existsSync(path.join(REPO_ROOT, 'eslint.config.mjs'))).toBe(true);
        eslint = new ESLint({ cwd: REPO_ROOT });
        // The first lint loads the TypeScript parser; keep that cost out of the individual tests.
        await eslint.lintText('export const warmUp = 1;\n', { filePath: 'src/core/zz-probe.ts' });
    }, 60_000);

    describe('fences', () => {
        const denied: Array<[file: string, specifier: string]> = [
            ['src/core/zz-probe.ts', 'vscode'],
            ['src/core/zz-probe.ts', 'react'],
            ['src/core/zz-probe.ts', 'react-dom'],
            ['src/core/zz-probe.ts', '../host/x'],
            ['src/core/zz-probe.ts', '../extension'],
            ['src/core/zz-probe.ts', '../webview/main/x'],
            ['src/protocol/zz-probe.ts', 'vscode'],
            ['src/protocol/zz-probe.ts', '../webview/shared/x'],
            ['src/webview/sidebar/zz-probe.tsx', 'vscode'],
            ['src/webview/sidebar/zz-probe.tsx', '../../core/x'],
            ['src/webview/shared/zz-probe.ts', 'vscode'],
            ['src/webview/shared/zz-probe.ts', '../../core/x'],
            ['src/host/zz-probe.ts', 'react'],
            ['src/host/zz-probe.ts', 'react-dom'],
        ];

        it.each(denied)('%s may not import %s', async (file, specifier) => {
            expect(await fenceMessages(eslint, file, valueImport(specifier))).toHaveLength(1);
        });

        const allowed: Array<[file: string, specifier: string]> = [
            ['src/core/zz-probe.ts', '../protocol/domain'],
            ['src/core/zz-probe.ts', './util/events'],
            ['src/core/zz-probe.ts', 'node:fs'],
            ['src/webview/sidebar/zz-probe.tsx', 'react'],
            ['src/webview/sidebar/zz-probe.tsx', '../../protocol/x'],
            ['src/webview/sidebar/zz-probe.tsx', '../shared/primitives/icons'],
            ['src/webview/main/zz-probe.tsx', '../sidebar/x'],
            ['src/host/zz-probe.ts', 'vscode'],
            ['src/host/zz-probe.ts', '../core/x'],
            ['src/host/zz-probe.ts', '../protocol/x'],
        ];

        it.each(allowed)('%s may import %s', async (file, specifier) => {
            expect(await fenceMessages(eslint, file, valueImport(specifier))).toEqual([]);
        });

        it('lets core import vscode types but not vscode values', async () => {
            expect(await fenceMessages(eslint, 'src/core/zz-probe.ts', typeImport('vscode'))).toEqual([]);
            expect(await fenceMessages(eslint, 'src/core/zz-probe.ts', valueImport('vscode'))).toHaveLength(1);
        });

        it('gives 2.0 webview code no type exemption for vscode', async () => {
            expect(await fenceMessages(eslint, 'src/webview/shared/zz-probe.ts', typeImport('vscode'))).toHaveLength(1);
        });
    });
});

/** One import or re-export of a module: its specifier, and whether the whole declaration is `import type` or `export type`. */
interface ModuleReference {
    specifier: string;
    typeOnly: boolean;
}

/**
 * The module references of a file's text, read from its syntax tree: every import declaration and every export declaration that
 * names a module. Only a declaration-level `import type` or `export type … from` is type-only; an inline `import { type X }`, a
 * side-effect import and `export * from` are not.
 */
function moduleReferences(file: string, text: string): ModuleReference[] {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
    const references: ModuleReference[] = [];
    for (const statement of source.statements) {
        if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
            references.push({ specifier: statement.moduleSpecifier.text, typeOnly: statement.importClause?.isTypeOnly === true });
        } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier !== undefined && ts.isStringLiteral(statement.moduleSpecifier)) {
            references.push({ specifier: statement.moduleSpecifier.text, typeOnly: statement.isTypeOnly });
        }
    }
    return references;
}

/** The repository-relative target of a relative specifier, with forward slashes; `undefined` for a package specifier. */
function resolvedTarget(importer: string, specifier: string): string | undefined {
    if (!specifier.startsWith('.')) {
        return undefined;
    }
    return path.relative(REPO_ROOT, path.resolve(REPO_ROOT, path.dirname(importer), specifier)).replace(/\\/g, '/');
}

/** Every non-test TypeScript file under `dir`, repository-relative with forward slashes. */
function sourcesUnder(dir: string): string[] {
    return readdirSync(path.join(REPO_ROOT, dir), { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts'))
        .map(entry => path.relative(REPO_ROOT, path.join(entry.parentPath, entry.name)).replace(/\\/g, '/'))
        .sort();
}

/** The `[importer, target]` pairs of `files` whose target lies under `src/webview/`, type-only references included. */
function webviewImports(files: readonly string[], read: (file: string) => string): Array<[string, string]> {
    const pairs: Array<[string, string]> = [];
    for (const file of files) {
        for (const { specifier } of moduleReferences(file, read(file))) {
            const target = resolvedTarget(file, specifier);
            if (target?.startsWith('src/webview/')) {
                pairs.push([file, target]);
            }
        }
    }
    return pairs;
}

const UPDATE_RULE = 'src/webview/shared/installed/updateRule.ts';

describe('the host\'s one webview import (UX-P5.7a DO 2, UX-P5.fix-26)', () => {
    const read = (file: string): string => readFileSync(path.join(REPO_ROOT, file), 'utf8');

    it('the host imports exactly one webview module, the update-candidate rule', () => {
        const files = [...sourcesUnder('src/host'), 'src/extension.ts'];
        expect(files).toContain('src/host/paletteCommands.ts');
        expect(webviewImports(files, read)).toEqual([['src/host/paletteCommands.ts', 'src/webview/shared/installed/updateRule']]);
    });

    it('updateRule.ts has type-only imports', () => {
        const text = read(UPDATE_RULE);
        const references = moduleReferences(UPDATE_RULE, text);
        expect(references.length).toBeGreaterThan(0);
        expect(references.filter(reference => !reference.typeOnly)).toEqual([]);
        expect(text).not.toMatch(/\bimport\s*\(/);
        expect(text).not.toMatch(/\brequire\s*\(/);
    });

    it('the reader sees a value import, a barrel and the forms that are not type-only', () => {
        const probe = 'src/host/zz-probe.ts';
        const store = moduleReferences(probe, 'import { useStore } from \'../webview/shared/store\';\n');
        expect(store).toEqual([{ specifier: '../webview/shared/store', typeOnly: false }]);
        expect(webviewImports([probe], () => 'import { useStore } from \'../webview/shared/store\';\n')).toEqual([[probe, 'src/webview/shared/store']]);
        expect(resolvedTarget(probe, '../webview/shared/installed')).toBe('src/webview/shared/installed');
        expect(resolvedTarget(probe, '../webview/shared/installed')).not.toBe('src/webview/shared/installed/updateRule');
        expect(moduleReferences(probe, 'import { type X } from \'./y\';\nexport * from \'./y\';\nimport \'./z\';\n')).toEqual([
            { specifier: './y', typeOnly: false },
            { specifier: './y', typeOnly: false },
            { specifier: './z', typeOnly: false },
        ]);
        expect(moduleReferences(probe, 'import type { X } from \'./y\';\nexport type { X } from \'./y\';\n')).toEqual([
            { specifier: './y', typeOnly: true },
            { specifier: './y', typeOnly: true },
        ]);
    });
});
