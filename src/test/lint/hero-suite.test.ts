import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { CAPTURE_DIR, HERO_DIR, HERO_FIXTURE, HERO_SETTINGS } from '../../../scripts/ui-harness.mjs';

/**
 * UX-P7.14a: the hero suite (`src/test/ui/v2/hero/`), the one UI suite that runs operations and confirms a dialog, on the
 * scratch copy of the hero workspace that `scripts/ui-harness.mjs --hero` makes, in the dispatch-only `Hero` job. This test
 * holds what the architecture-advisor's rulings (docs/plans/handoff/P7.14-rulings.md §1 DO 2 to 7, §4 F10, F16, F20, §7 R8)
 * name: the script's VS Code and folders, the suite outside both globs, no tracked workspace, no message sent past the
 * product, the pointer as the one injection, the look keys, the job, the fixture's nine packages, and the split between the
 * storyboard's timing and the page's selectors.
 */
const root = path.resolve(__dirname, '../../..');
// The Windows Test job checks out CRLF line ends (gotcha "A test reading a committed text file").
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const SUITE_DIR = 'src/test/ui/v2/hero';
const SUITE = `${SUITE_DIR}/hero.ui.test.ts`;
const suite = read(SUITE);
const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;
const flag = (script: string, name: string): string | undefined => new RegExp(`${name} (\\S+)`).exec(script)?.[1];

/** One job of `ci.yml`, from its key to the next job's key. */
function job(workflow: string, key: string): string {
    const start = workflow.indexOf(`\n  ${key}:\n`);
    expect(start, `the ${key} job`).toBeGreaterThan(-1);
    const rest = workflow.slice(start + 1);
    const end = rest.slice(1).search(/\n {2}[a-z][\w-]*:\n/);
    return end === -1 ? rest : rest.slice(0, end + 1);
}

describe('the hero suite (UX-P7.14a)', () => {
    it('runs through test:ui:hero on the VS Code, storage and extensions directory of test:ui', () => {
        const hero = scripts['test:ui:hero'];
        expect(hero).toBe(`node scripts/ui-harness.mjs --hero --code_version ${flag(scripts['test:ui'], '--code_version')} --storage /tmp/nuiget-ui --extensions_dir /tmp/nuiget-ui/extensions --code_settings ${HERO_SETTINGS}`);
        for (const name of ['--code_version', '--storage', '--extensions_dir']) {
            expect(flag(hero, name), name).toBe(flag(scripts['test:ui'], name));
        }
    });

    it('lies outside the v2 glob and the capture folder, so nothing but test:ui:hero runs it', () => {
        expect(fs.readdirSync(path.join(root, SUITE_DIR)).filter(file => file.endsWith('.ts'))).toEqual(['hero.ui.test.ts']);
        // The v2 suites are `out/test/ui/v2/*.ui.test.js`: one folder deep, no `**`.
        for (const name of ['test:ui', 'test:ui:v2']) {
            const globs = scripts[name].split(' ').filter(word => word.includes('out/test/ui/'));
            expect(globs, name).toEqual(['out/test/ui/v2/*.ui.test.js']);
        }
        for (const [name, script] of Object.entries(scripts)) {
            expect(script, name).not.toMatch(/out\/test\/ui\/\S*\*\*/);
            if (name !== 'test:ui:hero') {
                expect(script, name).not.toContain('--hero');
                expect(script, name).not.toContain(HERO_DIR);
            }
        }
        expect(HERO_DIR).toBe('out/test/ui/v2/hero');
        expect(CAPTURE_DIR).not.toBe(HERO_DIR);
        expect(read('.vscode-test.mjs')).not.toContain('hero');
    });

    it('names no tracked workspace and reads its workspace from the harness alone', () => {
        for (const tracked of ['src/test/ui/fixtures', 'src/test/e2e/fixtures', 'e2e-workspace', '.code-workspace', 'TestProject.csproj', HERO_FIXTURE]) {
            expect(suite, tracked).not.toContain(tracked);
        }
        expect(suite).toContain('process.env.NUIGET_HERO_WORKSPACE');
    });

    it('sends nothing to the host past the product: no ops request, no posted message, no webview API', () => {
        for (const refused of ['ops/', 'postMessage', 'acquireVsCodeApi', "kind: 'request'", 'kind: "request"', 'executeCommand', 'openCommandPrompt']) {
            expect(suite, refused).not.toContain(refused);
        }
    });

    it('injects the pointer and nothing else into a page', () => {
        const writes = /createElement|appendChild|insertBefore|insertAdjacent|setAttribute|\.style\.|innerHTML|outerHTML|textContent\s*=|\.remove\(\)|dispatchEvent|classList\.(add|remove|toggle)|\.value\s*=|\.focus\(\)|\.click\(\)|scrollTo\(|scrollIntoView|scrollTop\s*=[^=]/;
        const start = suite.indexOf("const box = document.createElement('div');");
        const end = suite.indexOf('document.body.appendChild(box);', start);
        expect(start, 'the pointer element').toBeGreaterThan(-1);
        expect(end, 'the pointer appended').toBeGreaterThan(start);
        const block = suite.slice(start, end);
        expect(block).toContain('box.id = \'${POINTER_ID}\';');
        expect(block).toContain("box.setAttribute('aria-hidden', 'true');");
        expect(suite).toContain("const POINTER_ID = 'nuiget-hero-pointer';");
        // Outside the block, a line that writes a page names the pointer; the one click is WebDriver's, a real input.
        const outside = (suite.slice(0, start) + suite.slice(end + 'document.body.appendChild(box);'.length)).split('\n');
        const writing = outside.filter(line => writes.test(line));
        for (const line of writing) {
            const realClick = /await \(await driver\(\)\.findElement\(By\.css\(.*\)\)\)\.click\(\);$/.test(line.trim());
            expect(line.includes('${POINTER_ID}') || realClick, line.trim()).toBe(true);
        }
        expect(writing.filter(line => line.includes('.click()'))).toHaveLength(1);
        expect(suite.match(/document\.body\.appendChild/g)).toHaveLength(1);
    });

    it('keeps the look keys of the capture suites and leaves the title bar to VS Code', () => {
        const look = ['workbench.colorTheme', 'workbench.experimental.modernUI', 'window.density.layout', 'workbench.experimental.modernUIUppercaseViewHeaders'];
        const capture = JSON.parse(read('src/test/ui/settings.json')) as Record<string, unknown>;
        const hero = JSON.parse(read(HERO_SETTINGS)) as Record<string, unknown>;
        for (const key of look) {
            expect(hero[key], key).toEqual(capture[key]);
        }
        // Motion on is set before the launch, never at run time; the title bar and its controls are VS Code's (rulings §4 F16).
        expect(hero['workbench.reduceMotion']).toBe('off');
        expect(Object.keys(hero).filter(key => key.startsWith('window.titleBarStyle') || key.startsWith('window.controlsStyle') || key === 'window.zoomLevel')).toEqual([]);
        expect(suite).not.toMatch(/setReduceMotion|setZoomLevel|reduceMotion['"]?\s*[:=]\s*['"]on/);
    });

    it('runs in the Hero job of a dispatch with hero=true only, with its limit, caches and artifacts', () => {
        const workflow = read('.github/workflows/ci.yml');
        expect(workflow).toMatch(/\n {6}hero:\n {8}description: [^\n]+\n {8}type: boolean\n {8}default: false\n/);
        const hero = job(workflow, 'hero');
        expect(hero).toContain('    name: Hero\n');
        expect(hero).toContain("    if: github.event_name == 'workflow_dispatch' && inputs.hero\n");
        expect(hero).toContain('    timeout-minutes: 20\n');
        expect(hero).not.toContain('needs:');
        expect(hero).not.toContain('continue-on-error');
        expect(hero).not.toMatch(/^ {4}env:\n(?: {6}.*\n)* {6}DOTNET_INSTALL_DIR/m);
        expect(hero).toContain(`key: extester-vscode-${flag(scripts['test:ui'], '--code_version')}-\${{ runner.os }}\n`);
        expect(hero).toContain("key: nuget-hero-${{ runner.os }}-${{ hashFiles('src/test/ui/fixtures/hero-workspace/**') }}\n");
        expect(hero).toContain('run: xvfb-run -a -s "-screen 0 1920x1080x24" npm run test:ui:hero 2>&1 | tee "$RUNNER_TEMP/hero-output.txt"\n');
        expect(hero).not.toContain('fluxbox');
        expect(hero).toContain('run: test -z "$(git status --porcelain --untracked-files=all)"\n');
        expect(hero).toMatch(/if: always\(\)\n {8}uses: actions\/upload-artifact@\S+ # v[\d.]+\n {8}with:\n {10}name: hero-log\n {10}path: \$\{\{ runner\.temp \}\}\/hero-output\.txt\n/);
        expect(hero).toMatch(/if: always\(\)\n {8}uses: actions\/upload-artifact@\S+ # v[\d.]+\n {8}with:\n {10}name: hero\n {10}path: \/tmp\/nuiget-ui\/screenshots\/hero-recording\n {10}if-no-files-found: error\n/);
        // The hero never runs on a push: no other job names its script.
        expect(workflow.split('test:ui:hero')).toHaveLength(2);
        expect(job(workflow, 'ui')).not.toContain('hero');
        expect(job(workflow, 'ui-shard')).not.toContain('test:ui:hero');
    });

    it("keeps the fixture's Api project at nine direct packages, which the Update All length was sized for", () => {
        const api = read(`${HERO_FIXTURE}/src/Storefront.Api/Storefront.Api.csproj`);
        expect(api.match(/<PackageReference Include="[^"]+" Version="[^"]+" \/>/g)).toHaveLength(9);
        expect(api).not.toContain('Bogus');
        expect(read(`${HERO_FIXTURE}/nuget.config`)).toContain('<clear />');
    });

    it('keeps the timing in the storyboard and the selectors in the suite', () => {
        expect(suite).not.toContain('delayMs');
        expect(suite).not.toContain('floorMs');
        const renderer = read('scripts/render-hero.mjs');
        for (const selector of ['querySelector', 'data-testid', 'By.css', '.nuiget-']) {
            expect(renderer, selector).not.toContain(selector);
        }
        expect(suite).toContain("path.resolve('src/test/ui/v2/hero/storyboard.json')");
    });

    it('holds every beat of the storyboard at its ruled floor, frame 1 and the end hold inside their ranges (UX-P7.fix-11)', () => {
        // The design-advisor's floors per beat (docs/plans/handoff/P7.14.md, "The hold floors per beat"; follow-up A of
        // 2026-12-19, DO 1 and 2): the renderer knows no beat, so the floors are held here, against the tracked storyboard.
        const FLOORS: Record<string, number> = {
            'frame-1': 800,
            'read-vulnerable': 1000,
            'read-installed': 800,
            'read-hero-installed': 600,
            'read-dialog': 900,
            'read-updated': 800,
            end: 1800,
        };
        const RANGE_MAX: Record<string, number> = { 'frame-1': 1200, end: 2500 };
        const { segments } = JSON.parse(read('src/test/ui/v2/hero/storyboard.json')) as {
            segments: { name: string, kind: string, delayMs?: number, floorMs?: number }[]
        };
        // Frame 1 opens the walk and the end hold closes it: the renderer reads their ranges by position.
        expect(segments[0]?.name).toBe('frame-1');
        expect(segments.at(-1)?.name).toBe('end');
        for (const [name, floor] of Object.entries(FLOORS)) {
            const beats = segments.filter(segment => segment.name === name);
            expect(beats, name).toHaveLength(1);
            const [beat] = beats;
            expect(beat.kind, name).toBe('hold');
            expect(beat.floorMs, `${name} floorMs`).toBe(floor);
            expect(beat.delayMs, `${name} delayMs`).toBeGreaterThanOrEqual(floor);
            if (name in RANGE_MAX) {
                expect(beat.delayMs, `${name} delayMs`).toBeLessThanOrEqual(RANGE_MAX[name]);
            }
        }
    });
});
