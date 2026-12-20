/**
 * The credential paths of the release checklist (R166, R167, R168), run against a local NuGet feed that demands Basic
 * auth (UX-P7.19). The composition root is activated as VS Code activates it, through the vscode mock, with no `spawn`
 * or `transport` override: the real dotnet runner, transport, credential provider and output channel logger. Every
 * case has its own scratch workspace whose `nuget.config` clears its sources, adds the feed over plain http with
 * `allowInsecureConnections` and keeps the global packages folder in scratch, so neither nUIget's offline read nor
 * dotnet's restore can be served from the user's package cache.
 */

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi, type Mock } from 'vitest';
import { DefaultDotnetRunner, resolveDotnetExecutable, runPowerShellEncoded } from './core/cli';
import { createScratchDir, writeTree, type ScratchDir } from './core/project/__fixtures__/scratch';
import { NuGetConfigReader, type NuGetConfigDocument } from './core/sources';
import { activateWith } from './extension';
import { makeRequest, type OutboundEnvelope, type OperationOutcome, type PackageMetadataLite, type RequestPayload, type RequestType } from './protocol';
import { createMockExtensionContext, createMockWebview, resetAllMocks, window as mockWindow, workspace as mockWorkspace } from './test/__mocks__/vscode';
import { startCredentialFeed, type CredentialFeed } from './test/credentialFeed';

const SDK_TESTS = process.env.NUIGET_SDK_TESTS === '1';
const notWindowsWithSdk = process.platform !== 'win32' || process.env.NUIGET_SDK_TESTS !== '1';

const PACKAGE_ID = 'Nuiget.CredentialProbe';
const VERSIONS = ['1.0.0', '1.1.0'];
const SOURCE_NAME = 'CredentialFeed';
const USERNAME = 'probe-user';
const FIXTURES = path.join(__dirname, 'test', 'fixtures', 'credentials');

const defaultFolders = mockWorkspace.workspaceFolders;
const runner = new DefaultDotnetRunner({ resolveExecutable: () => resolveDotnetExecutable() });

/** A `nuget.config` that clears its sources, keeps packages in scratch and, when given, names the feed and its credential. */
function nugetConfig(dir: string, feed?: { url: string; password?: string }): string {
    const source = feed ? `<add key="${SOURCE_NAME}" value="${feed.url}" allowInsecureConnections="true" />` : '';
    const credential = feed?.password === undefined ? '' : `<packageSourceCredentials><${SOURCE_NAME}><add key="Username" value="${USERNAME}" /><add key="ClearTextPassword" value="${feed.password}" /></${SOURCE_NAME}></packageSourceCredentials>`;
    return `<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <packageSources><clear />${source}</packageSources>
  <config><add key="globalPackagesFolder" value="${path.join(dir, 'packages')}" /></config>
  ${credential}
</configuration>
`;
}

async function dotnet(args: string[], cwd: string, env: Record<string, string>): Promise<void> {
    const result = await runner.run(args, { cwd, env, timeoutMs: 150_000 });
    expect(result.exitCode, `dotnet ${args.join(' ')}\n${result.stdout.slice(-2000)}\n${result.stderr.slice(-2000)}`).toBe(0);
}

/** The first PowerShell of a Windows job is a cold start; the product's decryption is measured on a warm one (N84). */
async function warmPowerShell(): Promise<number> {
    const started = Date.now();
    const result = await runPowerShellEncoded([
        'Add-Type -AssemblyName System.Security',
        "$bytes = [System.Security.Cryptography.ProtectedData]::Protect([System.Text.Encoding]::UTF8.GetBytes('warm'), $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)",
        '[Console]::Out.Write([System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser).Length)',
    ].join('; '), { timeoutMs: 60_000 });
    expect(result).toMatchObject({ exitCode: 0, stdout: '4' });
    return Date.now() - started;
}

describe('credentials against a local feed that demands Basic auth (UX-P7.19)', () => {
    let build: ScratchDir | undefined;
    let feed: CredentialFeed | undefined;
    let pluginDll = '';
    let icon = Buffer.alloc(0);
    let scratch: ScratchDir | undefined;
    let context: ReturnType<typeof createMockExtensionContext> | undefined;

    beforeAll(async () => {
        if (!SDK_TESTS) {
            return;
        }
        build = await createScratchDir('credentials-build');
        await fs.promises.cp(FIXTURES, build.dir, { recursive: true, filter: source => !source.endsWith('README.md') });
        await fs.promises.writeFile(path.join(build.dir, 'nuget.config'), nugetConfig(build.dir), 'utf-8');
        const env = { NUGET_HTTP_CACHE_PATH: path.join(build.dir, 'http-cache') };
        const packed = path.join(build.dir, 'packed');
        for (const version of VERSIONS) {
            await dotnet(['pack', path.join(build.dir, 'CredentialProbe'), '-c', 'Release', '-o', packed, `-p:Version=${version}`], build.dir, env);
        }
        const pluginDir = path.join(build.dir, 'plugin');
        await dotnet(['build', path.join(build.dir, 'StandInPlugin'), '-c', 'Release', '-o', pluginDir], build.dir, env);
        pluginDll = path.join(pluginDir, 'StandInPlugin.dll');
        icon = await fs.promises.readFile(path.join(FIXTURES, 'CredentialProbe', 'icon.png'));
        feed = await startCredentialFeed({
            packageId: PACKAGE_ID,
            description: 'A package served by a local feed that demands Basic auth.',
            authors: 'nUIget tests',
            iconPath: 'icon.png',
            versions: await Promise.all(VERSIONS.map(async version => ({ version, nupkg: await fs.promises.readFile(path.join(packed, `${PACKAGE_ID}.${version}.nupkg`)) }))),
        });
    }, 180_000);

    afterAll(async () => {
        await feed?.close();
        await build?.cleanup();
    });

    afterEach(async () => {
        for (const subscription of [...(context?.subscriptions ?? [])].reverse()) {
            subscription.dispose();
        }
        context = undefined;
        vi.unstubAllEnvs();
        mockWorkspace.workspaceFolders = defaultFolders;
        mockWorkspace.findFiles.mockImplementation(async () => []);
        resetAllMocks();
        await scratch?.cleanup();
        scratch = undefined;
    });

    /** A scratch workspace with one net10.0 project and the given `nuget.config`, activated, with the sidebar resolved. */
    async function activate(name: string, config: (dir: string) => string) {
        vi.stubEnv('NO_PROXY', ['127.0.0.1', 'localhost', process.env.NO_PROXY].filter(Boolean).join(','));
        // Windows reads the environment without regard to case: a second stub would record the first as its original.
        if (process.platform !== 'win32') {
            vi.stubEnv('no_proxy', ['127.0.0.1', 'localhost', process.env.no_proxy].filter(Boolean).join(','));
        }
        scratch = await createScratchDir(`credentials-${name}`);
        const dir = scratch.dir;
        vi.stubEnv('NUGET_HTTP_CACHE_PATH', path.join(dir, 'http-cache'));
        const project = path.join(dir, 'App', 'App.csproj');
        const configFile = path.join(dir, 'nuget.config');
        await writeTree(dir, {
            'App/App.csproj': '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>',
            'nuget.config': config(dir),
        });
        mockWorkspace.workspaceFolders = [{ uri: vscode.Uri.file(dir), name: 'credentials', index: 0 }] as unknown as typeof defaultFolders;
        mockWorkspace.findFiles.mockImplementation((async () => [vscode.Uri.file(project)]) as unknown as () => Promise<never[]>);
        context = createMockExtensionContext();
        await context.workspaceState.update('nuiget.selectedProject', project);
        const extension = await activateWith(context as unknown as vscode.ExtensionContext);
        await extension.ready;

        const provider = vi.mocked(vscode.window.registerWebviewViewProvider).mock.calls.at(-1)![1];
        const webview = createMockWebview();
        const view = { webview, visible: true, title: undefined, onDidChangeVisibility: vi.fn(), onDidDispose: vi.fn() };
        void provider.resolveWebviewView(view as unknown as vscode.WebviewView, {} as vscode.WebviewViewResolveContext, {} as vscode.CancellationToken);
        const [receive] = vi.mocked(webview.onDidReceiveMessage).mock.calls.at(-1) as unknown as [(message: unknown) => void];
        const sent = () => (webview.postMessage as Mock).mock.calls.map(call => call[0] as OutboundEnvelope);
        let next = 0;
        /** Sends one request from the sidebar; answers with its response and the chunks it streamed before it. */
        const ask = async <T extends RequestType>(type: T, payload: RequestPayload<T>, timeout = 10_000) => {
            const id = `${type}-${next++}`;
            receive(makeRequest(type, payload, id));
            await vi.waitFor(() => expect(sent().some(message => message.kind === 'response' && message.id === id)).toBe(true), { timeout });
            const messages = sent().filter(message => 'id' in message && message.id === id);
            const response = messages.find(message => message.kind === 'response') as unknown as { ok: boolean; result: unknown; error?: unknown };
            const chunks = messages.flatMap(message => (message.kind === 'stream' ? [(message as unknown as { chunk: unknown }).chunk] : []));
            return { response, chunks };
        };
        return { dir, project, configFile, ask };
    }

    type Workspace = Awaited<ReturnType<typeof activate>>;

    /** Every line the output channel received, by level. */
    function channelLines(): Array<{ level: string; text: string }> {
        const channel = mockWindow.createOutputChannel.mock.results.at(-1)!.value as Record<string, Mock>;
        return ['trace', 'debug', 'info', 'warn', 'error', 'appendLine', 'append'].flatMap(level => (channel[level]?.mock.calls ?? []).map(call => ({ level, text: call.map(String).join(' ') })));
    }

    function expectQuietChannel(password: string): void {
        const lines = channelLines();
        expect(lines.filter(line => (line.level === 'warn' || line.level === 'error') && /401|unauthori[sz]ed|authentication/i.test(line.text))).toEqual([]);
        expect(lines.filter(line => line.text.includes(password))).toEqual([]);
    }

    /**
     * Search, versions, details and the icon, each answered from the feed; returns the legs' timings. `afterSearch` runs
     * once the search has answered, before its answer is judged.
     */
    async function reads(workspace: Workspace, afterSearch?: () => Promise<void>): Promise<string[]> {
        const timings: string[] = [];
        const timed = async <T>(leg: string, run: () => Promise<T>): Promise<T> => {
            const started = Date.now();
            const value = await run();
            timings.push(`${leg} ${Date.now() - started} ms`);
            return value;
        };

        const search = await timed('search', () => workspace.ask('search/query', { query: 'CredentialProbe', includePrerelease: false }));
        await afterSearch?.();
        expect(search.response).toMatchObject({ ok: true, result: { results: [{ id: PACKAGE_ID, version: '1.1.0', authors: 'nUIget tests', sourceUrl: feed!.indexUrl }] } });
        expect((search.response.result as { sourcesUnavailable?: boolean }).sourcesUnavailable).toBeFalsy();

        const versions = await timed('versions', () => workspace.ask('package/versions', { packageId: PACKAGE_ID, includePrerelease: false }));
        expect(versions.response).toMatchObject({ ok: true, result: { packageId: PACKAGE_ID, versions: ['1.1.0', '1.0.0'] } });

        const details = await timed('details', () => workspace.ask('package/metadata', { packageId: PACKAGE_ID, version: '1.1.0' }));
        expect(details.response).toMatchObject({ ok: true, result: { metadata: { id: PACKAGE_ID, version: '1.1.0', description: 'A package served by a local feed that demands Basic auth.', authors: 'nUIget tests', sourceUrl: feed!.indexUrl } } });
        expect((details.response.result as { metadata: { offline?: boolean } }).metadata.offline).toBeFalsy();

        // The icon travels as a `data:` URI with the search's lite metadata (the host fetches it with the source's credential).
        const lite = search.chunks.flatMap(chunk => ((chunk as { kind: string }).kind === 'metadata' ? (chunk as { packages: PackageMetadataLite[] }).packages : []));
        expect(lite.find(entry => entry.id === PACKAGE_ID)?.iconUrl).toBe(`data:image/png;base64,${icon.toString('base64')}`);
        expect(feed!.ledger.some(entry => entry.path.endsWith('/1.1.0/icon') && entry.status === 200 && entry.matched)).toBe(true);
        timings.push('icon from the search');
        return timings;
    }

    /** An install whose restore downloads the `.nupkg` from the feed with the credential. */
    async function install(workspace: Workspace): Promise<string> {
        const started = Date.now();
        const { response } = await workspace.ask('ops/install', { projectPath: workspace.project, packageId: PACKAGE_ID, version: '1.1.0' }, 90_000);
        expect(response).toMatchObject({ ok: true, result: { status: 'completed', restore: { ok: true } } });
        expect((response.result as OperationOutcome).restore?.skipped).toBeFalsy();
        expect(await fs.promises.readFile(workspace.project, 'utf-8')).toMatch(/<PackageReference Include="Nuiget\.CredentialProbe" Version="1\.1\.0" \/>/);
        const assets = JSON.parse(await fs.promises.readFile(path.join(path.dirname(workspace.project), 'obj', 'project.assets.json'), 'utf-8')) as { libraries: Record<string, unknown> };
        expect(Object.keys(assets.libraries)).toContain(`${PACKAGE_ID}/1.1.0`);
        expect(feed!.ledger.some(entry => entry.path.endsWith('/nuiget.credentialprobe.1.1.0.nupkg') && entry.status === 200 && entry.matched)).toBe(true);
        return `install ${Date.now() - started} ms`;
    }

    it.skipIf(!SDK_TESTS)('credentials (SDK 10): a clear-text nuget.config credential reaches a local feed that demands Basic auth: search, versions, details, icon and an install', async () => {
        const password = `p719-${crypto.randomBytes(12).toString('hex')}`;
        feed!.expect(USERNAME, password);
        feed!.ledger.splice(0);
        const workspace = await activate('clear', dir => nugetConfig(dir, { url: feed!.indexUrl, password }));

        const timings = await reads(workspace);
        timings.push(await install(workspace));

        expectQuietChannel(password);
        console.warn(`[P7.19] clear-text credential: ${timings.join(', ')}; feed ${feed!.ledger.length} requests, ${feed!.ledger.filter(entry => entry.status === 401).length} challenged`);
    }, 120_000);

    it.skipIf(notWindowsWithSdk)('credentials (Windows, SDK 10): a password that sources/add stored encrypted reaches the same feed: search, versions, details, icon and an install', async () => {
        const password = `p719-${crypto.randomBytes(12).toString('hex')}`;
        feed!.expect(USERNAME, password);
        feed!.ledger.splice(0);
        const workspace = await activate('encrypted', dir => nugetConfig(dir));

        const added = await workspace.ask('sources/add', { url: feed!.indexUrl, name: SOURCE_NAME, username: USERNAME, password, configFile: workspace.configFile, allowInsecure: true, storeEncrypted: true }, 60_000);
        expect(added.response).toMatchObject({ ok: true });
        const stored = await fs.promises.readFile(workspace.configFile, 'utf-8');
        expect(stored).toMatch(/allowInsecureConnections="true"/i);
        expect(stored).not.toContain(password);
        const document = await new NuGetConfigReader({ env: {} }).read(workspace.configFile) as NuGetConfigDocument;
        const credential = document.credentials.find(entry => entry.kind === 'item' && entry.name === SOURCE_NAME);
        expect(credential).toMatchObject({ username: USERNAME, passwordKind: 'encrypted' });

        // The product's decryption runs with its own budget, never a `timeoutMs` (N83, N84).
        const coldStartMs = await warmPowerShell();
        const timings = await reads(workspace);
        timings.push(await install(workspace));

        expectQuietChannel(password);
        console.warn(`[P7.19] encrypted credential (DPAPI): powershell.exe cold start ${coldStartMs} ms, ${timings.join(', ')}; feed ${feed!.ledger.length} requests, ${feed!.ledger.filter(entry => entry.status === 401).length} challenged`);
    }, 180_000);

    it.skipIf(!SDK_TESTS)('credentials (SDK 10): the credential provider plugin reaches a feed on a host listed in ARTIFACTS_CREDENTIALPROVIDER_HOSTS: search, versions, details and icon', async () => {
        const password = `p719-${crypto.randomBytes(12).toString('hex')}`;
        feed!.expect(USERNAME, password);
        feed!.ledger.splice(0);
        const pluginDir = path.dirname(pluginDll);
        await fs.promises.writeFile(path.join(pluginDir, 'credential.txt'), `${USERNAME}\n${password}\n`, 'utf-8');
        await fs.promises.rm(path.join(pluginDir, 'argv.json'), { force: true });
        vi.stubEnv('NUGET_NETCORE_PLUGIN_PATHS', pluginDll);
        vi.stubEnv('ARTIFACTS_CREDENTIALPROVIDER_HOSTS', '127.0.0.1');
        const workspace = await activate('plugin', dir => nugetConfig(dir, { url: feed!.indexUrl }));

        // The stand-in answers only `-U <url> -N -F Json`, the URL one argument of its own: its argv is judged first.
        const timings = await reads(workspace, async () => {
            expect(JSON.parse(await fs.promises.readFile(path.join(pluginDir, 'argv.json'), 'utf-8'))).toEqual(['-U', feed!.indexUrl, '-N', '-F', 'Json']);
        });

        expectQuietChannel(password);
        console.warn(`[P7.19] credential provider plugin: ${timings.join(', ')}; feed ${feed!.ledger.length} requests, ${feed!.ledger.filter(entry => entry.status === 401).length} challenged`);
    }, 120_000);

    it.skipIf(!SDK_TESTS)('credentials (SDK 10): a wrong password is refused by the feed and reported as an unavailable source, never as an empty result', async () => {
        feed!.expect(USERNAME, `p719-${crypto.randomBytes(12).toString('hex')}`);
        feed!.ledger.splice(0);
        const wrong = `p719-wrong-${crypto.randomBytes(12).toString('hex')}`;
        const workspace = await activate('wrong', dir => nugetConfig(dir, { url: feed!.indexUrl, password: wrong }));

        const search = await workspace.ask('search/query', { query: 'CredentialProbe', includePrerelease: false });
        expect(search.response).toMatchObject({ ok: true, result: { results: [], sourcesUnavailable: true } });
        // An unknown list is a failure, never `[]`.
        const versions = await workspace.ask('package/versions', { packageId: PACKAGE_ID, includePrerelease: false });
        expect(versions.response.ok).toBe(false);

        expect(feed!.ledger.length).toBeGreaterThan(0);
        expect(feed!.ledger.every(entry => entry.status === 401 && !entry.matched)).toBe(true);
        // The refusal is reported, the password the configuration holds is not.
        expect(channelLines().filter(line => line.text.includes(wrong))).toEqual([]);
        console.warn(`[P7.19] wrong password: search sourcesUnavailable, versions refused; feed ${feed!.ledger.length} requests, all 401`);
    }, 120_000);
});
