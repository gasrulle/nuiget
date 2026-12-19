import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * UX-P7.17 (ADR-000 D9; the architecture-advisor's ruling of 2026-12-19, DO 1, DO 2 and DO 4, and its follow-up 1, in
 * `docs/plans/handoff/P7.17.md`): the tag and the GitHub release are made by two workflows dispatched on `main`, each with
 * `contents: write` and `actions: read`, no OIDC token and no package. Their shape is that ruling's approval: a changed
 * trigger, permission set or write step needs a new consultation, so this test holds them. `publish.yml` keeps its own test.
 */
const WORKFLOWS = path.join(process.cwd(), '.github/workflows');
// Windows runners check text files out with CRLF line endings.
const read = (file: string): string => readFileSync(path.join(WORKFLOWS, file), 'utf8').replace(/\r\n/g, '\n');
const TAG = read('release-tag.yml');
const RELEASE = read('github-release.yml');
const CI = read('ci.yml');
const OWN = { 'release-tag.yml': TAG, 'github-release.yml': RELEASE };
const ALL = Object.fromEntries(readdirSync(WORKFLOWS).filter(file => /\.ya?ml$/.test(file)).map(file => [file, read(file)]));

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

/** The text of the step with the given name, from its `- name:` line to the next step or comment. */
function stepRun(workflow: string, name: string): string {
    const start = workflow.indexOf(`- name: ${name}\n`);
    expect(start, name).toBeGreaterThan(-1);
    const rest = workflow.slice(start + 1);
    const end = rest.search(/\n {6}(?:- |# )/);
    return end === -1 ? rest : rest.slice(0, end);
}

/** The positions of the named steps, which must all exist and come in this order. */
function expectOrder(workflow: string, order: string[]): void {
    const positions = order.map(name => workflow.indexOf(`- name: ${name}\n`));
    expect(positions.every(position => position > -1), order.join(', ')).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(workflow.match(/- name: /g)).toHaveLength(order.length);
}

const FORBIDDEN_RELEASE = [
    '--draft',
    '--prerelease',
    '--generate-notes',
    '--target',
    '--clobber',
    'gh release delete',
    'gh release edit',
    'gh release upload',
    '--latest=false',
    'git push',
    'git tag',
    '--method DELETE',
    '--method PATCH',
    'continue-on-error',
    'always()',
    'secrets.',
    'environment:',
    'pull_request',
    'push:',
    'schedule',
    'workflow_run:',
];

describe('the release workflows release-tag.yml and github-release.yml (UX-P7.17)', () => {
    it('release-tag.yml is dispatched by hand only, with no input', () => {
        expect(lines(topLevel(TAG, 'on'))).toEqual(['workflow_dispatch:']);
    });

    it('github-release.yml is dispatched by hand only, with the one required input run_id', () => {
        expect(lines(topLevel(RELEASE, 'on'))).toEqual([
            'workflow_dispatch:',
            'inputs:',
            'run_id:',
            "description: 'The id of the green publishing run whose VSIX the release carries.'",
            'type: string',
            'required: true',
        ]);
    });

    it('each asks for exactly contents: write and actions: read, once, at the workflow level', () => {
        for (const [file, workflow] of Object.entries(OWN)) {
            expect(lines(topLevel(workflow, 'permissions')), file).toEqual(['contents: write', 'actions: read']);
            expect(workflow.match(/permissions:/g), file).toHaveLength(1);
            expect(workflow, file).not.toContain('id-token');
        }
    });

    it('publish.yml stays the only workflow that requests id-token, and no workflow holding id-token: write holds a write permission', () => {
        const withToken = Object.entries(ALL).filter(([, workflow]) => /id-token:/.test(workflow)).map(([file]) => file);
        expect(withToken).toEqual(['publish.yml']);
        for (const file of withToken) {
            const writes = ALL[file].split('\n').filter(line => /^\s*[a-z-]+: write\s*$/.test(line)).map(line => line.trim());
            expect(writes, file).toEqual(['id-token: write']);
        }
    });

    it('only dependabot-auto-merge.yml, release-tag.yml and github-release.yml request contents: write', () => {
        const writers = Object.entries(ALL).filter(([, workflow]) => /contents: write/.test(workflow)).map(([file]) => file).sort();
        expect(writers).toEqual(['dependabot-auto-merge.yml', 'github-release.yml', 'release-tag.yml']);
    });

    it('each runs one job on ubuntu-latest with its limit, in the concurrency group release without cancelling', () => {
        const limits: Record<string, [string, string, number]> = {
            'release-tag.yml': ['tag', 'Tag the release', 5],
            'github-release.yml': ['release', 'Create the GitHub release', 30],
        };
        for (const [file, workflow] of Object.entries(OWN)) {
            const [job, name, minutes] = limits[file];
            const jobs = lines(topLevel(workflow, 'jobs'));
            expect(jobs.slice(0, 4), file).toEqual([`${job}:`, `name: ${name}`, 'runs-on: ubuntu-latest', `timeout-minutes: ${minutes}`]);
            expect(workflow.match(/runs-on:/g), file).toHaveLength(1);
            expect(topLevel(workflow, 'jobs').match(/^ {2}[a-z-]+:$/gm), file).toEqual([`  ${job}:`]);
            expect(lines(topLevel(workflow, 'concurrency')), file).toEqual(['group: release', 'cancel-in-progress: false']);
            expect(lines(topLevel(workflow, 'defaults')), file).toEqual(['run:', 'shell: bash']);
        }
    });

    it('pins checkout and setup-node to ci.yml\'s SHAs, checks out without credentials and with full history, and uses no other action', () => {
        for (const [file, workflow] of Object.entries(OWN)) {
            for (const action of ['actions/checkout', 'actions/setup-node']) {
                const own = pins(workflow, action);
                expect(own, `${file} ${action}`).toHaveLength(1);
                expect(pins(CI, action), `${file} ${action}`).toEqual(own);
            }
            expect(workflow.match(/uses: /g), file).toHaveLength(2);
            expect(workflow, file).toContain('persist-credentials: false');
            expect(workflow, file).toContain('fetch-depth: 0');
            expect(workflow, file).toContain('node-version-file: .nvmrc');
            expect(workflow, file).not.toMatch(/^\s*cache:/m);
        }
    });

    it('installs and runs no package', () => {
        for (const [file, workflow] of Object.entries(OWN)) {
            for (const tool of ['npm', 'npx', 'yarn', 'pnpm']) {
                expect(workflow, `${file} ${tool}`).not.toMatch(new RegExp(`\\b${tool}\\b`));
            }
        }
    });

    it('release-tag.yml checks main\'s tip, the dated CHANGELOG section, the green CI push run and a new, higher version before it creates the tag', () => {
        expectOrder(TAG, ['Check the commit', 'Check the version is new', 'Create the tag', 'Read the tag back']);
        const commit = stepRun(TAG, 'Check the commit');
        expect(commit).toContain('REF: ${{ github.ref }}');
        expect(commit).toContain('GH_TOKEN: ${{ github.token }}');
        expect(commit).toContain('if [ "$REF" != "refs/heads/main" ]; then');
        expect(commit).toContain('TIP=$(git ls-remote origin refs/heads/main | cut -f1)');
        expect(commit).toContain('if [ "$(git rev-parse HEAD)" != "$TIP" ]; then');
        expect(commit).toContain("is not main's tip ($TIP); dispatch again.");
        expect(commit).toContain('VERSION=$(node -p "require(\'./package.json\').version")');
        expect(commit).toContain('if ! node scripts/release-notes.mjs --check --version "$VERSION" --changelog CHANGELOG.md; then');
        expect(commit).toContain(
            'CI=$(gh api "repos/${GITHUB_REPOSITORY}/actions/workflows/ci.yml/runs?branch=main&event=push&head_sha=${GITHUB_SHA}&per_page=1" --jq \'.workflow_runs[0].conclusion // "none"\')',
        );
        expect(commit).toContain('if [ "$CI" != "success" ]; then');
        expect(commit).toContain('echo "VERSION=$VERSION" >> "$GITHUB_ENV"');
        const version = stepRun(TAG, 'Check the version is new');
        expect(version).toContain('if git ls-remote --exit-code --tags origin "refs/tags/v${VERSION}"; then');
        expect(version).toContain('echo "::error::v${VERSION} exists."');
        expect(version).toContain("LATEST=$(git ls-remote --tags --refs origin 'refs/tags/v*' | cut -f2 | sed 's|^refs/tags/||' | sort -V | tail -n 1)");
        expect(version).toContain('HIGHEST=$(printf \'%s\\n\' "$LATEST" "v${VERSION}" | sort -V | tail -n 1)');
        expect(version).toContain('if [ "$HIGHEST" != "v${VERSION}" ] || [ "$LATEST" = "v${VERSION}" ]; then');
        // The exists-check reads the remote before the higher-version check, so a dispatch on a tagged version reads "exists".
        expect(version.indexOf('--exit-code')).toBeLessThan(version.indexOf('--refs'));
    });

    it('release-tag.yml creates a lightweight tag at GITHUB_SHA through the REST API and reads it back', () => {
        expect(stepRun(TAG, 'Create the tag')).toContain(
            'run: gh api --method POST "repos/${GITHUB_REPOSITORY}/git/refs" -f ref="refs/tags/v${VERSION}" -f sha="${GITHUB_SHA}"',
        );
        const back = stepRun(TAG, 'Read the tag back');
        expect(back).toContain('READ=$(gh api "repos/${GITHUB_REPOSITORY}/git/ref/tags/v${VERSION}" --jq \'.object.type + " " + .object.sha\')');
        expect(back).toContain('if [ "$READ" != "commit ${GITHUB_SHA}" ]; then');
        expect(back).toContain('>> "$GITHUB_STEP_SUMMARY"');
        expect(TAG).not.toContain('git/tags');
    });

    it('github-release.yml checks the publishing run, downloads its VSIX, writes the notes and reads both stores back before it creates the release, then reads it back', () => {
        expectOrder(RELEASE, [
            'Check the publishing run',
            "Download the run's VSIX",
            'Write the release notes',
            'Read the stores back',
            'Check that the release is new',
            'Create the release',
            'Read the release back',
        ]);
        const run = stepRun(RELEASE, 'Check the publishing run');
        expect(run).toContain('if [ "$REF" != "refs/heads/main" ]; then');
        expect(run).toContain('if ! [[ "$RUN_ID" =~ ^[0-9]+$ ]]; then');
        expect(run).toContain('gh api "repos/${GITHUB_REPOSITORY}/actions/runs/${RUN_ID}" > "$RUNNER_TEMP/run.json"');
        expect(run).toContain('gh api "repos/${GITHUB_REPOSITORY}/actions/runs/${RUN_ID}/jobs" > "$RUNNER_TEMP/jobs.json"');
        expect(run).toContain('node scripts/release-readback.mjs run --run "$RUNNER_TEMP/run.json" --jobs "$RUNNER_TEMP/jobs.json"');
        expect(run).toContain('READ=$(gh api "repos/${GITHUB_REPOSITORY}/git/ref/tags/${TAG}" --jq \'.object.type + " " + .object.sha\')');
        expect(run).toContain('if [ "$READ" != "commit ${RUN_SHA}" ]; then');
        expect(run).toContain('if ! git merge-base --is-ancestor "$RUN_SHA" origin/main; then');
        expect(run).toContain('git show "${RUN_SHA}:package.json" > "$RUNNER_TEMP/package.json"');
        expect(run).toContain('if [ "$RUN_VERSION" != "$VERSION" ]; then');
        const download = stepRun(RELEASE, "Download the run's VSIX");
        expect(download).toContain('gh run download "$RUN_ID" --repo "$GITHUB_REPOSITORY" -n vsix -D "$RUNNER_TEMP/vsix"');
        expect(download).toContain('if [ "$FILES" != "nuiget-v${VERSION}.vsix" ]; then');
        expect(download).toContain('echo "SHA256=$SHA256" >> "$GITHUB_ENV"');
        const notes = stepRun(RELEASE, 'Write the release notes');
        expect(notes).toContain('git show "${RUN_SHA}:CHANGELOG.md" > "$RUNNER_TEMP/CHANGELOG.md"');
        expect(notes).toContain('node scripts/release-notes.mjs --version "$VERSION" --changelog "$RUNNER_TEMP/CHANGELOG.md" --out "$RUNNER_TEMP/notes.md"');
        expect(stepRun(RELEASE, 'Read the stores back')).toContain(
            'run: node scripts/release-readback.mjs stores --version "$VERSION" --sha256 "$SHA256" --timeout-s 1200',
        );
        expect(RELEASE).not.toContain('--store ');
        expect(stepRun(RELEASE, 'Check that the release is new')).toContain('if gh release view "$TAG" --repo "$GITHUB_REPOSITORY" > /dev/null 2>&1; then');
        const back = stepRun(RELEASE, 'Read the release back');
        expect(back).toContain('gh api "repos/${GITHUB_REPOSITORY}/releases/tags/${TAG}" > "$RUNNER_TEMP/release.json"');
        expect(back).toContain(
            'node scripts/release-readback.mjs release --release "$RUNNER_TEMP/release.json" --version "$VERSION" --sha256 "$SHA256" --notes "$RUNNER_TEMP/notes.md"',
        );
    });

    it('github-release.yml creates the release with --verify-tag, the title nUIget <version>, the notes file and the one VSIX', () => {
        expect(stepRun(RELEASE, 'Create the release')).toContain(
            'run: gh release create "$TAG" "$RUNNER_TEMP/vsix/nuiget-v${VERSION}.vsix" --repo "$GITHUB_REPOSITORY" --verify-tag --title "nUIget ${VERSION}" --notes-file "$RUNNER_TEMP/notes.md"',
        );
        expect(RELEASE.match(/gh release create/g)).toHaveLength(1);
    });

    it('carries no forbidden flag, trigger or method', () => {
        for (const [file, workflow] of Object.entries(OWN)) {
            for (const forbidden of FORBIDDEN_RELEASE) {
                expect(workflow, `${file} ${forbidden}`).not.toContain(forbidden);
            }
        }
        expect(TAG.match(/--method POST/g)).toHaveLength(1);
        expect(RELEASE).not.toContain('--method POST');
        expect(RELEASE).not.toContain('--method');
    });

    it('an expression appears only as an env value, never inside a run script', () => {
        const expressions = (workflow: string): string[] =>
            workflow.split('\n').filter(line => line.includes('${{')).map(line => line.trim().split(':')[0]);
        expect(expressions(TAG)).toEqual(['REF', 'GH_TOKEN', 'GH_TOKEN', 'GH_TOKEN']);
        expect(expressions(RELEASE)).toEqual(['REF', 'RUN_ID', 'GH_TOKEN', 'GH_TOKEN', 'GH_TOKEN', 'GH_TOKEN', 'GH_TOKEN']);
        for (const [file, workflow] of Object.entries(OWN)) {
            for (const line of workflow.split('\n').filter(text => text.includes('${{'))) {
                expect(line, file).toMatch(/^ {10}[A-Z_]+: \$\{\{ (?:github\.ref|github\.token|inputs\.run_id) \}\}$/);
            }
        }
    });
});
