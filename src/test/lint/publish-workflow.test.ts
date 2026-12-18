import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * UX-P7.4c (ADR-000 D9 as amended 2026-12-05; architecture-advisor ruling DO 7 and DO 8) and UX-P7.13 (architecture-advisor
 * ruling of 2026-12-18, DO 4): the release workflow publishes through the Marketplace's Trusted Publishing policy, then
 * through Open VSX's trusted publisher, and nothing else. Its shape is part of those approvals: a changed trigger,
 * permission set or publish step needs a new consultation, so this test holds them.
 */
// Windows runners check text files out with CRLF line endings.
const read = (relative: string): string => readFileSync(path.join(process.cwd(), relative), 'utf8').replace(/\r\n/g, '\n');
const PUBLISH = read('.github/workflows/publish.yml');
const CI = read('.github/workflows/ci.yml');
const MANIFEST = JSON.parse(read('package.json')) as {
    publisher: string;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
};
const LOCK = JSON.parse(read('package-lock.json')) as { packages: Record<string, { version: string; dev?: boolean }> };

/** The text of a top-level key, from its line to the next top-level key. */
function topLevel(workflow: string, key: string): string {
    const match = new RegExp(`^${key}:.*\\n((?:[ #].*\\n|\\n)*)`, 'm').exec(workflow);
    expect(match, key).not.toBeNull();
    return match?.[1] ?? '';
}

/** The non-blank, non-comment lines of a block, trimmed. */
const lines = (block: string): string[] => block.split('\n').map(line => line.trim()).filter(line => line !== '' && !line.startsWith('#'));

/** Every `uses:` reference to an action, with its pinned SHA and version comment. */
const pins = (workflow: string, action: string): string[] =>
    [...new Set([...workflow.matchAll(new RegExp(`uses: (${action}@[0-9a-f]{40} # v[\\d.]+)`, 'g'))].map(match => match[1]))];

/** The `run` line of the step with the given name. */
function stepRun(name: string): string {
    const start = PUBLISH.indexOf(`- name: ${name}\n`);
    expect(start, name).toBeGreaterThan(-1);
    const rest = PUBLISH.slice(start + 1);
    const end = rest.search(/\n {6}(?:- |# )/);
    return end === -1 ? rest : rest.slice(0, end);
}

/** True when the dotted version `actual` is at least `floor`, compared part by part as numbers. */
function atLeast(actual: string, floor: string): boolean {
    const a = actual.split('.').map(Number);
    const b = floor.split('.').map(Number);
    for (let i = 0; i < b.length; i++) {
        if (a[i] !== b[i]) {
            return a[i] > b[i];
        }
    }
    return true;
}

const FORBIDDEN = [
    '--pre-release',
    '--pat',
    '--azure-credential',
    '--skip-duplicate',
    '--idToken',
    '--oidcAudience',
    '--registrationCode',
    '--registryUrl',
    'continue-on-error',
];

describe('the release workflow publish.yml (UX-P7.4c, UX-P7.13)', () => {
    it('is dispatched by hand only, with the one input dry_run defaulting to true', () => {
        expect(lines(topLevel(PUBLISH, 'on'))).toEqual([
            'workflow_dispatch:',
            'inputs:',
            'dry_run:',
            "description: 'Build, check and package only; skip the publish step.'",
            'type: boolean',
            'default: true',
        ]);
    });

    it('asks for exactly contents: read and id-token: write, once, at the workflow level', () => {
        expect(lines(topLevel(PUBLISH, 'permissions'))).toEqual(['contents: read', 'id-token: write']);
        expect(PUBLISH.match(/permissions:/g)).toHaveLength(1);
        expect(PUBLISH.match(/id-token: write/g)).toHaveLength(1);
    });

    it('publishes the checked package with --oidc and --packagePath, only when dry_run is false', () => {
        const publish = stepRun('Publish');
        expect(publish).toContain('if: ${{ !inputs.dry_run }}');
        expect(publish).toContain('run: npx vsce publish --oidc --packagePath "nuiget-v${VERSION}.vsix"');
        expect(stepRun('Package VSIX')).toContain('run: npx vsce package --out "nuiget-v${VERSION}.vsix"');
        expect(PUBLISH.match(/vsce publish/g)).toHaveLength(1);
    });

    it('publishes the same package to Open VSX by trusted publishing, after the Marketplace, only when dry_run is false', () => {
        const openVsx = stepRun('Publish to Open VSX');
        expect(openVsx).toContain('if: ${{ !inputs.dry_run }}');
        expect(openVsx).toContain('run: npx ovsx publish "nuiget-v${VERSION}.vsix" --trusted-publishing');
        expect(PUBLISH.match(/ovsx publish/g)).toHaveLength(1);
        expect(PUBLISH).not.toMatch(/OVSX_/);
        // The publisher is the Open VSX namespace, whose case must match exactly; ovsx comes from the lockfile, 1.4.0 or newer
        // (it asks the registry for the audience and sends the ID token over https only).
        expect(MANIFEST.publisher).toBe('Gasrulle');
        expect(MANIFEST.devDependencies?.ovsx).toBeDefined();
        expect(MANIFEST.dependencies?.ovsx).toBeUndefined();
        const locked = LOCK.packages['node_modules/ovsx'];
        expect(locked?.dev).toBe(true);
        expect(atLeast(locked?.version ?? '0', '1.4.0'), locked?.version).toBe(true);
    });

    it('carries no pre-release, token, Entra, duplicate-skipping or registry flag, no continue-on-error, no secret and no environment', () => {
        for (const flag of FORBIDDEN) {
            expect(PUBLISH, flag).not.toContain(flag);
        }
        expect(PUBLISH).not.toMatch(/secrets\./);
        expect(PUBLISH).not.toMatch(/^\s*environment:/m);
    });

    it('pins checkout and setup-node to ci.yml\'s SHAs, checks out without credentials and with full history', () => {
        for (const action of ['actions/checkout', 'actions/setup-node', 'actions/upload-artifact']) {
            const own = pins(PUBLISH, action);
            expect(own, action).toHaveLength(1);
            expect(pins(CI, action), action).toEqual(own);
        }
        expect(PUBLISH).toContain('persist-credentials: false');
        expect(PUBLISH).toContain('fetch-depth: 0');
        expect(PUBLISH).toContain('node-version-file: .nvmrc');
    });

    it('runs on a release tag of package.json\'s version on main, the context values through env', () => {
        const guard = stepRun('Check the tag');
        expect(guard).toContain('REF_TYPE: ${{ github.ref_type }}');
        expect(guard).toContain('REF_NAME: ${{ github.ref_name }}');
        expect(guard).toContain('if [ "$REF_TYPE" != "tag" ]; then');
        expect(guard).toContain('if [ "${REF_NAME#v}" != "$VERSION" ]; then');
        expect(guard).toContain('if ! git merge-base --is-ancestor HEAD origin/main; then');
        // An expression appears only as a step's env value, its condition or the artifact path, never inside a run script.
        const expressions = PUBLISH.split('\n').filter(line => line.includes('${{')).map(line => line.trim().split(':')[0]);
        expect(expressions).toEqual(['REF_TYPE', 'REF_NAME', 'path', 'if', 'if']);
    });

    it('builds, checks and packages before it publishes', () => {
        const order = ['Check the tag', 'Type check', 'Build extension', 'Check VSIX contents', 'Package VSIX', 'Record the VSIX checksum', 'Upload VSIX', 'Publish', 'Publish to Open VSX'];
        const positions = order.map(name => PUBLISH.indexOf(`- name: ${name}\n`));
        expect(positions.every(position => position > -1)).toBe(true);
        expect([...positions].sort((a, b) => a - b)).toEqual(positions);
        expect(PUBLISH).toContain('run: npm ci --no-audit --no-fund');
        expect(stepRun('Build extension')).toContain('run: node esbuild.mjs --production --analyze');
        expect(stepRun('Check VSIX contents')).toContain('run: npm run check:vsix');
        expect(stepRun('Record the VSIX checksum')).toContain('shasum -a 256 "nuiget-v${VERSION}.vsix"');
    });
});
