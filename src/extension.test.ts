import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { TieredCache } from './core/cache';
import { createScratchDir, writeTree, type ScratchDir } from './core/project/__fixtures__/scratch';
import { FakeTransport, fail, json } from './core/feeds/testSupport';
import { NodeTransport } from './core/http';
import { DefaultProjectMutator } from './core/project';
import { activateWith, proxyConfigured, type ActivatedExtension, type ActivationOverrides } from './extension';
import { LEGACY_GLOBAL_KEYS, LEGACY_WORKSPACE_KEYS } from './host/legacyState';
import { MainPanelHost } from './host/MainPanelHost';
import { readExtensionConfig } from './host/services';
import { ALL_PROJECTS, makeRequest, type BulkOutcome, type EventPayload, type EventType, type InstalledResult, type OperationOutcome, type OperationProgress, type OutboundEnvelope, type RequestPayload, type RequestType } from './protocol';
import {
    commands as mockCommands,
    createMockExtensionContext,
    createMockWebview,
    resetAllMocks,
    window as mockWindow,
    workspace as mockWorkspace,
} from './test/__mocks__/vscode';
import { createFakeDotnet, dotnetCalls, type FakeDotnet } from './test/harness/fakeDotnet';
import { createFakeFeed } from './test/harness/fakeFeed';
import { createFakePanel } from './test/harness/fakePanel';

const SDK_CACHE_KEY = 'nuiget.sdkVersionCache.v2';

const defaultFolders = mockWorkspace.workspaceFolders;
const originalExecuteCommand = mockCommands.executeCommand.getMockImplementation()!;

const appPath = vscode.Uri.file('/test-workspace/App/App.csproj').fsPath;
const libPath = vscode.Uri.file('/test-workspace/Lib/Lib.csproj').fsPath;
const gonePath = vscode.Uri.file('/test-workspace/Gone/Gone.csproj').fsPath;
const appDir = path.dirname(appPath);
const libDir = path.dirname(libPath);
const privateFeed = 'https://private.example/v3/index.json';
const sharedFeed = 'https://shared.example/v3/index.json';

const sameDir = (a: string, b: string) => path.resolve(a) === path.resolve(b);

function deferred<T = void>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(r => { resolve = r; });
    return { promise, resolve };
}

const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
async function flushMicrotasks(rounds = 20): Promise<void> {
    for (let i = 0; i < rounds; i++) {
        await Promise.resolve();
    }
}

type MockWebview = ReturnType<typeof createMockWebview>;

function eventsOf<T extends EventType>(webview: MockWebview, type: T): Array<EventPayload<T>> {
    const posted = (webview.postMessage as Mock).mock.calls.map(call => call[0] as OutboundEnvelope);
    // The envelope's type is narrowed at run time; the payload type follows from it.
    return posted.filter(message => message.kind === 'event' && message.type === type).map(message => (message as unknown as { payload: EventPayload<T> }).payload);
}

describe('extension (2.0 composition root)', () => {
    let dotnet: FakeDotnet;
    let context: ReturnType<typeof createMockExtensionContext>;
    let projectFiles: string[];
    let scratch: ScratchDir | undefined;

    async function start(seed: { workspaceState?: Record<string, unknown>; globalState?: Record<string, unknown>; overrides?: Partial<ActivationOverrides> } = {}): Promise<ActivatedExtension> {
        for (const [key, value] of Object.entries(seed.workspaceState ?? {})) {
            await context.workspaceState.update(key, value);
        }
        for (const [key, value] of Object.entries(seed.globalState ?? {})) {
            await context.globalState.update(key, value);
        }
        const extension = await activateWith(context as unknown as vscode.ExtensionContext, { spawn: dotnet.spawn, resolveExecutable: () => 'dotnet', ...seed.overrides });
        await extension.ready;
        return extension;
    }

    function resolveSidebar(): MockWebview {
        const provider = vi.mocked(vscode.window.registerWebviewViewProvider).mock.calls.at(-1)![1];
        const webview = createMockWebview();
        const view = { webview, visible: true, title: undefined, onDidChangeVisibility: vi.fn(), onDidDispose: vi.fn() };
        void provider.resolveWebviewView(view as unknown as vscode.WebviewView, {} as vscode.WebviewViewResolveContext, {} as vscode.CancellationToken);
        return webview;
    }

    async function openPanel() {
        const panel = createFakePanel(createMockWebview());
        vi.mocked(vscode.window.createWebviewPanel).mockImplementationOnce(() => panel as unknown as vscode.WebviewPanel);
        await mockCommands.executeCommand('nuiget.openManager');
        return panel;
    }

    function watcherFor(glob: string) {
        const index = vi.mocked(vscode.workspace.createFileSystemWatcher).mock.calls.findIndex(call => call[0] === glob);
        expect(index, `no watcher for ${glob}`).toBeGreaterThanOrEqual(0);
        const watcher = mockWorkspace.createFileSystemWatcher.mock.results[index].value;
        return {
            change: (watcher.onDidChange as Mock).mock.calls[0][0] as (uri: vscode.Uri) => void,
            create: (watcher.onDidCreate as Mock).mock.calls[0][0] as (uri: vscode.Uri) => void,
        };
    }

    function submitHeld(extension: ActivatedExtension) {
        const gate = deferred();
        const ticket = extension.services.queue.submit<BulkOutcome>(
            'test operation',
            async ctx => {
                await gate.promise;
                return { opId: ctx.opId, status: 'completed', results: [], restores: [] };
            },
            (reason, opId) => ({ opId, status: 'rejected', results: [], restores: [], message: reason }),
        );
        return { gate, ticket };
    }

    const channel = () => mockWindow.createOutputChannel.mock.results.at(-1)!.value;
    const contextKeys = () => mockCommands.executeCommand.mock.calls.filter(call => call[0] === 'setContext').map(call => [call[1], call[2]]);
    const refreshRuns = () => contextKeys().filter(([key]) => key === 'nuiget.hasProjectFiles').length;
    const listings = () => dotnet.calls.filter(dotnetCalls.listSources());

    beforeEach(() => {
        vi.clearAllMocks();
        dotnet = createFakeDotnet();
        dotnet.sources = () => [sharedFeed];
        context = createMockExtensionContext();
        projectFiles = [appPath, libPath];
        mockWorkspace.findFiles.mockImplementation((async () => projectFiles.map(file => vscode.Uri.file(file))) as unknown as () => Promise<never[]>);
    });

    afterEach(async () => {
        vi.useRealTimers();
        for (const subscription of [...context.subscriptions].reverse()) {
            subscription.dispose();
        }
        // Let what the disposal aborted settle before the next test starts.
        await tick();
        mockWorkspace.workspaceFolders = defaultFolders;
        mockWorkspace.findFiles.mockImplementation(async () => []);
        mockWorkspace.textDocuments.splice(0);
        mockCommands.executeCommand.mockImplementation(originalExecuteCommand);
        resetAllMocks();
        await scratch?.cleanup();
        scratch = undefined;
    });

    it('registers exactly the commands package.json contributes', async () => {
        const manifest = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { contributes: { commands: Array<{ command: string }> } };
        const contributed = manifest.contributes.commands.map(entry => entry.command);

        await start();

        const registered = mockCommands.registerCommand.mock.calls.map(call => call[0]);
        expect(contributed).toHaveLength(24);
        expect([...registered].sort()).toEqual([...contributed].sort());
    });

    it('registers the sidebar view provider and nuiget.openManager creates the nugetManager panel', async () => {
        const { services } = await start();

        expect(vscode.window.registerWebviewViewProvider).toHaveBeenCalledWith('nuiget.sidebarView', expect.anything(), { webviewOptions: { retainContextWhenHidden: true } });

        const panel = createFakePanel(createMockWebview());
        vi.mocked(vscode.window.createWebviewPanel).mockImplementationOnce(() => panel as unknown as vscode.WebviewPanel);
        await mockCommands.executeCommand('nuiget.openManager', vscode.Uri.file(libPath));
        expect(vi.mocked(vscode.window.createWebviewPanel).mock.calls[0].slice(0, 2)).toEqual(['nugetManager', 'nUIget']);
        expect(MainPanelHost.instance).toBeDefined();
        // The project of the menu the command came from is selected.
        await vi.waitFor(() => expect(services.session.snapshot.selectedProject).toBe(libPath));

        await mockCommands.executeCommand('nuiget.sidebar.openFullView');
        expect(vscode.window.createWebviewPanel).toHaveBeenCalledTimes(1);
        expect(panel.reveal).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['a tree item with a resourceUri', () => ({ resourceUri: vscode.Uri.file(libPath) })],
        ['an object with a projectPath', () => ({ projectPath: libPath })],
        ['an object with an fsPath', () => ({ fsPath: libPath })],
    ])('nuiget.openManager selects the project of %s', async (_name, argument) => {
        const { services } = await start({ workspaceState: { 'nuiget.selectedProject': appPath } });
        vi.mocked(vscode.window.createWebviewPanel).mockImplementationOnce(() => createFakePanel(createMockWebview()) as unknown as vscode.WebviewPanel);

        await mockCommands.executeCommand('nuiget.openManager', argument());

        await vi.waitFor(() => expect(services.session.snapshot.selectedProject).toBe(libPath));
    });

    it('a nuiget setting change is announced to the surfaces, an unrelated one is not', async () => {
        await start();
        const sidebar = resolveSidebar();
        const configListener = vi.mocked(vscode.workspace.onDidChangeConfiguration).mock.calls.at(-1)![0];

        configListener({ affectsConfiguration: section => section === 'http' });
        expect(eventsOf(sidebar, 'config/changed')).toHaveLength(0);
        configListener({ affectsConfiguration: section => section === 'nuiget' });

        expect(eventsOf(sidebar, 'config/changed')).toEqual([expect.objectContaining({ searchResultLimit: 20, enablePerformanceLogging: false })]);
    });

    it('look change reaches an open webview', async () => {
        await start();
        const sidebar = resolveSidebar();
        const panel = await openPanel();
        let settings: Record<string, unknown> = {};
        vi.mocked(vscode.workspace.getConfiguration).mockImplementation(((section?: string) => ({
            get: <T>(key: string, fallback?: T) => (settings[`${section}.${key}`] ?? fallback) as T,
            has: () => false,
            inspect: () => undefined,
            update: async () => undefined,
        })) as unknown as typeof vscode.workspace.getConfiguration);
        const configListener = vi.mocked(vscode.workspace.onDidChangeConfiguration).mock.calls.at(-1)![0];
        const changed = (key: string, value: unknown) => {
            settings = { ...settings, [key]: value };
            configListener({ affectsConfiguration: section => section === key });
        };
        const last = (webview: MockWebview) => eventsOf(webview, 'config/changed').at(-1);

        changed('workbench.experimental.modernUI', true);
        changed('window.density.layout', 'compact');
        changed('workbench.experimental.modernUIUppercaseViewHeaders', true);
        changed('workbench.view.alwaysShowHeaderActions', true);

        for (const webview of [sidebar, panel.webview as unknown as MockWebview]) {
            const events = eventsOf(webview, 'config/changed');
            expect(events).toHaveLength(4);
            expect(events.map(event => [event.look, event.density, event.uppercaseViewHeaders, event.alwaysShowHeaderActions])).toEqual([
                ['modern', 'default', false, false],
                ['modern', 'compact', false, false],
                ['modern', 'compact', true, false],
                ['modern', 'compact', true, true],
            ]);
        }
        // A key outside the look and the extension's own settings announces nothing.
        configListener({ affectsConfiguration: section => section === 'workbench.colorTheme' });
        expect(eventsOf(sidebar, 'config/changed')).toHaveLength(4);
        expect(last(sidebar)).toEqual(last(panel.webview as unknown as MockWebview));
    });

    it('readExtensionConfig takes searchDebounceMode as contributed, and anything else as quicksearch (N57)', () => {
        const withMode = (mode: unknown) => {
            vi.mocked(vscode.workspace.getConfiguration).mockImplementationOnce((() => ({
                get: <T>(key: string, fallback?: T) => (key === 'searchDebounceMode' ? mode : fallback) as T,
            })) as unknown as typeof vscode.workspace.getConfiguration);
            return readExtensionConfig();
        };
        expect(withMode('full').searchDebounceMode).toBe('full');
        expect(withMode('off').searchDebounceMode).toBe('off');
        expect(withMode('quicksearch').searchDebounceMode).toBe('quicksearch');
        expect(withMode('instant').searchDebounceMode).toBe('quicksearch');
        // Unset: the contributed defaults (`package.json`), the result limit included.
        expect(readExtensionConfig()).toMatchObject({ searchDebounceMode: 'quicksearch', quickSearchResultsPerSource: 5, searchResultLimit: 20, enablePerformanceLogging: false });
    });

    it('readExtensionConfig reads nuiget.confirmUninstall, on when unset as the manifest contributes it (UX-P4.1)', () => {
        const withConfirm = (value: unknown) => {
            vi.mocked(vscode.workspace.getConfiguration).mockImplementationOnce((() => ({
                get: <T>(key: string, fallback?: T) => (key === 'confirmUninstall' && value !== undefined ? value : fallback) as T,
            })) as unknown as typeof vscode.workspace.getConfiguration);
            return readExtensionConfig().confirmUninstall;
        };
        expect(withConfirm(undefined)).toBe(true);
        expect(withConfirm(false)).toBe(false);
        expect(withConfirm(true)).toBe(true);
        const manifest = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')) as { contributes: { configuration: { properties: Record<string, { default?: unknown }> } } };
        expect(manifest.contributes.configuration.properties['nuiget.confirmUninstall'].default).toBe(true);
    });

    it('proxyConfigured follows http.proxySupport, http.proxy and the proxy environment', () => {
        let settings: Record<string, string> = {};
        vi.mocked(vscode.workspace.getConfiguration).mockImplementation(((section?: string) => ({
            get: <T>(key: string, fallback?: T) => (settings[`${section}.${key}`] ?? fallback) as T,
            has: () => false,
            inspect: () => undefined,
            update: async () => undefined,
        })) as unknown as typeof vscode.workspace.getConfiguration);

        expect(proxyConfigured({})).toBe(false);
        expect(proxyConfigured({ HTTPS_PROXY: 'http://proxy.example:3128' })).toBe(true);
        expect(proxyConfigured({ http_proxy: '  ' })).toBe(false);
        settings = { 'http.proxy': 'http://proxy.example:3128' };
        expect(proxyConfigured({})).toBe(true);
        settings = { 'http.proxy': 'http://proxy.example:3128', 'http.proxySupport': 'off' };
        expect(proxyConfigured({ HTTPS_PROXY: 'http://proxy.example:3128' })).toBe(false);
        settings = { 'http.proxySupport': 'on' };
        expect(proxyConfigured({ HTTP_PROXY: 'http://proxy.example:3128' })).toBe(true);
    });

    it('an http setting change resets the transport and a nuiget change does not', async () => {
        const transport = new NodeTransport({ proxy: { isConfigured: () => false } });
        const reset = vi.spyOn(transport, 'reset');
        await start({ overrides: { transport } });
        const configListener = vi.mocked(vscode.workspace.onDidChangeConfiguration).mock.calls.at(-1)![0];

        configListener({ affectsConfiguration: section => section === 'nuiget' });
        expect(reset).not.toHaveBeenCalled();
        configListener({ affectsConfiguration: section => section === 'http' });
        expect(reset).toHaveBeenCalledTimes(1);
        transport.dispose();
    });

    it('composes the feeds: package/versions and search/query answer through the transport override', async () => {
        const base = sharedFeed.replace('/v3/index.json', '');
        let feedUp = true;
        const transport = new FakeTransport(request => {
            if (!feedUp) {
                return fail('network');
            }
            if (request.url === sharedFeed) {
                return json({ version: '3.0.0', resources: [{ '@id': `${base}/flat/`, '@type': 'PackageBaseAddress/3.0.0' }, { '@id': `${base}/query`, '@type': 'SearchQueryService' }] });
            }
            if (request.url === `${base}/flat/contoso.lib/index.json`) {
                return json({ versions: ['1.0.0', '2.0.0'] });
            }
            return json({ data: [] });
        });
        await start({ workspaceState: { 'nuiget.selectedProject': appPath }, overrides: { transport } });
        const sidebar = resolveSidebar();
        const [receive] = vi.mocked(sidebar.onDidReceiveMessage).mock.calls.at(-1) as unknown as [(message: unknown) => void];
        const ask = async <T extends RequestType>(type: T, payload: RequestPayload<T>, id: string) => {
            receive(makeRequest(type, payload, id));
            return vi.waitFor(() => {
                const response = (sidebar.postMessage as Mock).mock.calls.map(call => call[0] as OutboundEnvelope).find(message => message.kind === 'response' && message.id === id);
                expect(response).toBeDefined();
                return response;
            });
        };

        await expect(ask('package/versions', { packageId: 'Contoso.Lib', includePrerelease: false }, 'v1')).resolves.toMatchObject({ ok: true, result: { packageId: 'Contoso.Lib', versions: ['2.0.0', '1.0.0'] } });

        feedUp = false;
        await vscode.commands.executeCommand('nuiget.refreshPackages');
        await expect(ask('search/query', { query: 'contoso', includePrerelease: false }, 's1')).resolves.toMatchObject({ ok: true, result: { query: 'contoso', results: [], sourcesUnavailable: true } });
    });

    /** A scratch project selected in the session, and a function that sends `installed/get` from the sidebar. */
    async function installedFromSidebar() {
        scratch = await createScratchDir('root-evaluator');
        const project = path.join(scratch.dir, 'App', 'App.csproj');
        await writeTree(scratch.dir, {
            'App/App.csproj': '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="Serilog" Version="3.0.0" /></ItemGroup></Project>',
        });
        projectFiles = [project];
        await start({ workspaceState: { 'nuiget.selectedProject': project } });
        const sidebar = resolveSidebar();
        const [receive] = vi.mocked(sidebar.onDidReceiveMessage).mock.calls.at(-1) as unknown as [(message: unknown) => void];
        const sent = () => (sidebar.postMessage as Mock).mock.calls.map(call => call[0] as OutboundEnvelope);
        const ask = async (id: string) => {
            receive(makeRequest('installed/get', { projectPath: project }, id));
            await vi.waitFor(() => expect(sent().some(message => message.kind === 'response' && message.id === id)).toBe(true), { timeout: 10_000 });
            return sent().filter(message => 'id' in message && message.id === id);
        };
        return { project, ask };
    }

    it('composes the evaluator: installed/get streams the provisional list and answers the evaluated one', async () => {
        // The combined first run of a single-framework project: properties and items in one document (probe row `cpm-combined`, P7.2c).
        dotnet.fail(dotnetCalls.msbuild(), {
            code: 0,
            stdout: JSON.stringify({
                Properties: { TargetFramework: 'net10.0', TargetFrameworks: '', ManagePackageVersionsCentrally: '', CentralPackageVersionOverrideEnabled: '' },
                Items: { PackageReference: [{ Identity: 'Serilog', Version: '3.0.0' }, { Identity: 'Implicit.Sdk', Version: '1.0.0', IsImplicitlyDefined: 'true', DefiningProjectFullPath: '/sdk/Sdk.props' }] },
            }),
        });
        const { project, ask } = await installedFromSidebar();

        const messages = await ask('i1');
        expect(messages.map(message => message.kind)).toEqual(['stream', 'response']);
        expect(messages[0]).toMatchObject({ kind: 'stream', type: 'installed/get', chunk: { kind: 'provisional', result: { projectPath: project, fidelity: 'provisional', packages: [{ id: 'Serilog', version: '3.0.0' }] } } });
        expect(messages[1]).toMatchObject({ kind: 'response', ok: true, result: { projectPath: project, fidelity: 'authoritative' } });
        const result = (messages[1] as { result: InstalledResult }).result;
        expect(result.packages.map(pkg => pkg.id)).toEqual(['Serilog', 'Implicit.Sdk']);
        // One combined run for a single-framework project (P7.2c).
        expect(dotnet.count(dotnetCalls.msbuild(project))).toBe(1);
    });

    /** A scratch project App with Serilog 3.0.0 and Newtonsoft.Json 12.0.1, the sidebar and the panel open; `send` answers with the response. */
    async function operationsFromSidebar(overrides?: Partial<ActivationOverrides>) {
        scratch = await createScratchDir('root-feedback');
        const project = path.join(scratch.dir, 'App', 'App.csproj');
        await writeTree(scratch.dir, {
            'App/App.csproj': '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="Serilog" Version="3.0.0" /><PackageReference Include="Newtonsoft.Json" Version="12.0.1" /></ItemGroup></Project>',
        });
        projectFiles = [project];
        await start({ workspaceState: { 'nuiget.selectedProject': project }, overrides });
        const sidebar = resolveSidebar();
        await openPanel();
        const [receive] = vi.mocked(sidebar.onDidReceiveMessage).mock.calls.at(-1) as unknown as [(message: unknown) => void];
        const sent = () => (sidebar.postMessage as Mock).mock.calls.map(call => call[0] as OutboundEnvelope);
        const send = async <T extends RequestType>(type: T, payload: RequestPayload<T>, id: string) => {
            receive(makeRequest(type, payload, id));
            await vi.waitFor(() => expect(sent().some(message => message.kind === 'response' && message.id === id)).toBe(true), { timeout: 10_000 });
            return sent().find(message => message.kind === 'response' && message.id === id) as { ok: boolean; result: OperationOutcome | BulkOutcome };
        };
        return { project, send, sent };
    }

    it('bulk update shows progress and a summary toast', async () => {
        const { project, send } = await operationsFromSidebar();
        const report = vi.fn();
        mockWindow.withProgress.mockImplementationOnce(((_options: unknown, task: (progress: unknown, token: unknown) => Promise<unknown>) => task({ report }, { isCancellationRequested: false })) as never);
        mockWindow.showInformationMessage.mockClear();
        mockWindow.showWarningMessage.mockClear();

        const response = await send('ops/bulkUpdate', { projectPath: project, packages: [{ id: 'Serilog', version: '4.0.0' }, { id: 'Newtonsoft.Json', version: '13.0.3' }] }, 'b1');
        expect(response).toMatchObject({ ok: true, result: { status: 'completed' } });

        expect(mockWindow.withProgress).toHaveBeenCalledTimes(1);
        expect(mockWindow.withProgress.mock.calls[0][0]).toEqual(expect.objectContaining({ location: vscode.ProgressLocation.Notification, title: 'nUIget: Updating packages' }));
        const messages = report.mock.calls.map(call => (call[0] as { message: string }).message);
        expect(messages.some(message => message.startsWith('1 of 2:'))).toBe(true);
        expect(messages.some(message => message.startsWith('2 of 2:'))).toBe(true);
        // One toast with both surfaces open.
        await vi.waitFor(() => expect(mockWindow.showInformationMessage).toHaveBeenCalledTimes(1));
        expect(mockWindow.showInformationMessage).toHaveBeenCalledWith('nUIget: Updated 2 packages.');
        expect(mockWindow.showWarningMessage).not.toHaveBeenCalled();
    });

    it('the palette commands run through the composed services', async () => {
        const { project, sent } = await operationsFromSidebar();
        // Restore Packages: the selected project, through the real queue; the host reports it queued with its project, then its outcome once.
        await mockCommands.executeCommand('nuiget.restorePackages');
        await vi.waitFor(() => expect(sent().some(message => message.kind === 'event' && message.type === 'ops/progress' && (message.payload as OperationProgress).status === 'queued' && (message.payload as OperationProgress).kind === 'restore' && ((message.payload as OperationProgress).projectPaths ?? []).includes(project))).toBe(true), { timeout: 10_000 });
        await vi.waitFor(() => expect(sent().filter(message => message.kind === 'event' && message.type === 'ops/completed')).toHaveLength(1), { timeout: 10_000 });
        expect(dotnet.calls.filter(dotnetCalls.restore())).toHaveLength(1);
    });

    it('Update All Packages submits the selected project\'s candidates through the composed services', async () => {
        const feed = createFakeFeed();
        feed.publish('Serilog', ['3.0.0', '4.0.0']);
        feed.publish('Newtonsoft.Json', ['12.0.1', '13.0.3']);
        const { project, sent } = await operationsFromSidebar({ transport: new FakeTransport(feed.handler) });
        mockWindow.showInformationMessage.mockClear();
        mockWindow.showInformationMessage.mockResolvedValueOnce('Update' as never);

        await mockCommands.executeCommand('nuiget.updateAllPackages');

        const [message, options, button] = mockWindow.showInformationMessage.mock.calls[0] as unknown as [string, { modal: boolean; detail: string }, string];
        // A project is named by its file (`discovery.ts`).
        expect(message).toBe('Update 2 packages in App.csproj?');
        expect(options.modal).toBe(true);
        expect(options.detail.split('\n').sort()).toEqual(['Newtonsoft.Json 12.0.1 → 13.0.3', 'Serilog 3.0.0 → 4.0.0']);
        expect(button).toBe('Update');
        const progress = () => sent().flatMap(entry => (entry.kind === 'event' && entry.type === 'ops/progress' ? [entry.payload as OperationProgress] : []));
        await vi.waitFor(() => expect(progress().some(report => report.status === 'queued' && report.kind === 'update' && (report.projectPaths ?? []).includes(project) && [...(report.packageIds ?? [])].sort().join(',') === 'Newtonsoft.Json,Serilog')).toBe(true), { timeout: 10_000 });
        await vi.waitFor(() => expect(sent().filter(entry => entry.kind === 'event' && entry.type === 'ops/completed')).toHaveLength(1), { timeout: 10_000 });
        const adds = dotnet.calls.filter(dotnetCalls.packageAdd());
        expect(adds).toHaveLength(2);
        const versionOf = (id: string) => {
            const [call] = adds.filter(dotnetCalls.packageAdd(id));
            return call.args[call.args.indexOf('--version') + 1];
        };
        expect(versionOf('Serilog')).toBe('4.0.0');
        expect(versionOf('Newtonsoft.Json')).toBe('13.0.3');
    });

    it('Update All Packages leaves a centrally managed package out and says so (N76)', async () => {
        scratch = await createScratchDir('root-palette-cpm');
        const project = path.join(scratch.dir, 'App', 'App.csproj');
        await writeTree(scratch.dir, {
            'Directory.Packages.props': '<Project><PropertyGroup><ManagePackageVersionsCentrally>true</ManagePackageVersionsCentrally></PropertyGroup><ItemGroup><PackageVersion Include="Newtonsoft.Json" Version="12.0.1" /></ItemGroup></Project>',
            'App/App.csproj': '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="Newtonsoft.Json" /></ItemGroup></Project>',
        });
        projectFiles = [project];
        dotnet.msbuild = 'files';
        dotnet.root = scratch.dir;
        const feed = createFakeFeed();
        feed.publish('Newtonsoft.Json', ['12.0.1', '13.0.3']);
        const { services } = await start({ workspaceState: { 'nuiget.selectedProject': project }, overrides: { transport: new FakeTransport(feed.handler) } });
        const sidebar = resolveSidebar();
        mockWindow.showInformationMessage.mockClear();

        await mockCommands.executeCommand('nuiget.updateAllPackages');

        expect(mockWindow.showInformationMessage).toHaveBeenCalledWith('nUIget: No update for App.csproj can join a bulk update. Update them one by one on the Updates tab.');
        expect(mockWindow.showInformationMessage.mock.calls.some(call => (call[1] as { modal?: boolean } | undefined)?.modal === true)).toBe(false);
        expect(dotnet.count(dotnetCalls.packageAdd())).toBe(0);
        expect(eventsOf(sidebar, 'ops/progress')).toEqual([]);
        // The evaluation ran: the list that decides `central` is the authoritative one.
        expect(dotnet.count(dotnetCalls.msbuild(project))).toBeGreaterThanOrEqual(1);
        const answer = await services.catalog.installed(project);
        const list = answer.upgrade === undefined ? answer.result : await answer.upgrade;
        expect(list.fidelity).toBe('authoritative');
        expect(list.packages.find(entry => entry.id === 'Newtonsoft.Json')).toMatchObject({ declaration: 'central' });
    });

    /** The panel open and ready (it answered `session/get`, so events are sent, not queued), the side bar resolved, both mocks cleared. */
    async function readySurfaces() {
        const sidebar = resolveSidebar();
        const panel = await openPanel();
        const [receive] = vi.mocked(panel.webview.onDidReceiveMessage).mock.calls.at(-1) as unknown as [(message: unknown) => void];
        receive(makeRequest('session/get', {}, 'ready'));
        const posted = () => (panel.webview.postMessage as Mock).mock.calls.map(call => call[0] as OutboundEnvelope);
        await vi.waitFor(() => expect(posted().some(message => message.kind === 'response' && message.id === 'ready')).toBe(true), { timeout: 10_000 });
        (panel.webview.postMessage as Mock).mockClear();
        (sidebar.postMessage as Mock).mockClear();
        panel.reveal.mockClear();
        return { panel, sidebar };
    }

    it('Check for Package Updates under All Projects opens the Updates tab and invalidates the workspace', async () => {
        const { services } = await start({ workspaceState: { 'nuiget.selectedProject': ALL_PROJECTS } });
        expect(services.session.snapshot.selectedProject).toBe(ALL_PROJECTS);
        const { panel, sidebar } = await readySurfaces();
        const before = { ...services.session.snapshot };

        await mockCommands.executeCommand('nuiget.checkForUpdates');

        expect(eventsOf(panel.webview, 'ui/selectProject')).toEqual([{ projectPath: ALL_PROJECTS, initialTab: 'updates' }]);
        await vi.waitFor(() => expect(eventsOf(sidebar, 'resources/invalidated')).toHaveLength(1));
        expect(eventsOf(sidebar, 'resources/invalidated')[0]).toMatchObject({ scope: { kind: 'workspace' }, reason: 'manual-refresh' });
        expect(services.session.snapshot).toEqual(before);
        expect(eventsOf(panel.webview, 'session/changed')).toEqual([]);
        expect(eventsOf(sidebar, 'session/changed')).toEqual([]);
        expect(panel.reveal).toHaveBeenCalledTimes(1);
    });

    it('Check for Package Updates without a project invalidates the workspace and leaves the panel\'s tab', async () => {
        projectFiles = [];
        const { services } = await start();
        expect(services.session.snapshot.selectedProject).toBe('');
        const { panel, sidebar } = await readySurfaces();

        await mockCommands.executeCommand('nuiget.checkForUpdates');

        await vi.waitFor(() => expect(eventsOf(sidebar, 'resources/invalidated')).toHaveLength(1));
        expect(eventsOf(sidebar, 'resources/invalidated')[0]).toMatchObject({ scope: { kind: 'workspace' }, reason: 'manual-refresh' });
        expect(eventsOf(panel.webview, 'ui/selectProject')).toEqual([]);
        expect(panel.reveal).toHaveBeenCalledTimes(1);
        expect(services.session.snapshot.selectedProject).toBe('');
    });

    it('failed op shows warning and reveals output', async () => {
        dotnet.fail(dotnetCalls.packageAdd('Serilog'));
        const { project, send } = await operationsFromSidebar();
        mockWindow.showInformationMessage.mockClear();
        mockWindow.showWarningMessage.mockClear();
        mockWindow.withProgress.mockClear();

        const response = await send('ops/install', { projectPath: project, packageId: 'Serilog', version: '4.0.0' }, 'i1');
        expect(response).toMatchObject({ ok: true, result: { status: 'failed' } });

        await vi.waitFor(() => expect(mockWindow.showWarningMessage).toHaveBeenCalledTimes(1));
        expect(mockWindow.showWarningMessage).toHaveBeenCalledWith(expect.stringContaining('nUIget: Install of Serilog in App failed'), 'Show Output');
        expect(channel().show).toHaveBeenCalledWith(true);
        expect(mockWindow.showInformationMessage).not.toHaveBeenCalled();
        expect(mockWindow.withProgress).not.toHaveBeenCalled();
    });

    it('composes the mutator: an edit is refused while the project file is open with unsaved changes, and admitted once it is saved', async () => {
        scratch = await createScratchDir('root-mutator');
        const project = path.join(scratch.dir, 'App', 'App.csproj');
        await writeTree(scratch.dir, {
            'App/App.csproj': '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="Serilog" Version="3.0.0" /></ItemGroup></Project>',
        });
        projectFiles = [project];
        const { services } = await start();
        expect(services.mutator).toBeInstanceOf(DefaultProjectMutator);
        const remove = () => services.queue.submit<OperationOutcome>(
            'remove Serilog',
            ctx => services.workflows.single(ctx, { kind: 'remove', projectPath: project, packageId: 'Serilog' }, { skipRestore: true }),
            (reason, opId) => ({ opId, kind: 'remove', status: 'rejected', projectPath: project, message: reason }),
        ).completion;

        const document = { uri: vscode.Uri.file(project), isDirty: true };
        mockWorkspace.textDocuments.push(document);
        const refused = await remove();
        expect(refused).toMatchObject({ status: 'failed', edit: { ok: false, error: 'App.csproj has unsaved changes in the editor; save or close it first' } });
        expect(dotnet.count(dotnetCalls.packageRemove('Serilog'))).toBe(0);

        document.isDirty = false;
        const admitted = await remove();
        expect(admitted).toMatchObject({ status: 'completed', edit: { ok: true } });
        expect(dotnet.count(dotnetCalls.packageRemove('Serilog'))).toBe(1);
    });

    it('an evaluation that fails answers the provisional list once, as the response', async () => {
        // The fake prints nothing for msbuild: no JSON, an evaluation failure.
        const { project, ask } = await installedFromSidebar();

        const messages = await ask('i1');
        expect(messages.map(message => message.kind)).toEqual(['stream', 'response']);
        expect(messages[1]).toMatchObject({ kind: 'response', ok: true, result: { projectPath: project, fidelity: 'provisional', packages: [{ id: 'Serilog', version: '3.0.0' }] } });
        expect(dotnet.count(dotnetCalls.msbuild(project))).toBe(1);
    });

    it('the health monitor probes nothing before a read registers a chain, probes the registered chain\'s sources after it, and reports sources/health to both surfaces', async () => {
        const transport = new FakeTransport(() => fail('network'));
        const { services } = await start({ workspaceState: { 'nuiget.selectedProject': appPath }, overrides: { transport } });
        const sidebar = resolveSidebar();
        const panel = await openPanel();
        await flushMicrotasks();

        expect(transport.urls()).toEqual([]);
        expect(dotnet.calls.filter(call => call.args.join(' ') === 'nuget config paths')).toEqual([]);

        await services.catalog.installed(appPath);

        await vi.waitFor(() => expect(transport.urls()).toContain(sharedFeed));
        for (const webview of [sidebar, panel.webview]) {
            await vi.waitFor(() => expect(eventsOf(webview, 'sources/health').at(-1)).toEqual({ failed: [expect.objectContaining({ url: sharedFeed })] }));
        }
        expect(dotnet.calls.filter(call => call.args.join(' ') === 'nuget config paths')).toHaveLength(1);
    });

    it('a sources invalidation restarts the monitor and a recovery invalidates nothing', async () => {
        let feedUp = false;
        const transport = new FakeTransport(() => (feedUp ? json({ version: '3.0.0', resources: [{ '@id': 'https://shared.example/query', '@type': 'SearchQueryService' }] }) : fail('network')));
        const { services } = await start({ workspaceState: { 'nuiget.selectedProject': appPath }, overrides: { transport } });
        const sidebar = resolveSidebar();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        await services.catalog.installed(appPath);
        await vi.waitFor(() => expect(eventsOf(sidebar, 'sources/health').at(-1)?.failed).toHaveLength(1));

        feedUp = true;
        const invalidations = eventsOf(sidebar, 'resources/invalidated').length;
        await vi.advanceTimersByTimeAsync(120_001);
        await vi.waitFor(() => expect(eventsOf(sidebar, 'sources/health').at(-1)).toEqual({ failed: [] }));
        expect(eventsOf(sidebar, 'resources/invalidated')).toHaveLength(invalidations);

        // After a sources invalidation the chains are gone; the next read registers its chain again and the monitor,
        // restarted, probes it at once instead of at its next interval.
        feedUp = false;
        services.invalidate({ kind: 'sources' }, 'manual-refresh');
        const probesBefore = transport.urls().filter(url => url === sharedFeed).length;
        await services.catalog.updates(appPath, false);
        await vi.waitFor(() => expect(transport.urls().filter(url => url === sharedFeed).length).toBeGreaterThan(probesBefore));
        await vi.waitFor(() => expect(eventsOf(sidebar, 'sources/health').at(-1)?.failed).toHaveLength(1));
    });

    it('sets nuiget.hasProjectFiles, nuiget.prereleaseEnabled and nuiget.restoreEnabled at activation', async () => {
        await start({ workspaceState: { 'nuiget.includePrerelease': true } });

        expect(contextKeys()).toContainEqual(['nuiget.hasProjectFiles', true]);
        expect(contextKeys()).toContainEqual(['nuiget.prereleaseEnabled', true]);
        expect(contextKeys()).toContainEqual(['nuiget.restoreEnabled', true]);
    });

    it('reports a workspace without projects through nuiget.hasProjectFiles', async () => {
        projectFiles = [];

        const { services } = await start();

        expect(contextKeys()).toContainEqual(['nuiget.hasProjectFiles', false]);
        expect(services.session.snapshot.selectedProject).toBe('');
    });

    it('workspaceFolderFor names the deepest workspace folder that contains the path', async () => {
        const outer = vscode.Uri.file('/test-workspace');
        const inner = vscode.Uri.file('/test-workspace/nested');
        mockWorkspace.workspaceFolders = [{ uri: outer, name: 'outer', index: 0 }, { uri: inner, name: 'inner', index: 1 }];
        const { services } = await start();

        expect(services.workspaceFolderFor()).toBe(outer.fsPath);
        expect(services.workspaceFolderFor(appPath)).toBe(outer.fsPath);
        expect(services.workspaceFolderFor(vscode.Uri.file('/test-workspace/nested/Tool/Tool.csproj').fsPath)).toBe(inner.fsPath);
        // A project that no folder contains has no workspace folder; the first one is not a guess for it.
        expect(services.workspaceFolderFor(vscode.Uri.file('/elsewhere/Tool.csproj').fsPath)).toBeUndefined();

        mockWorkspace.workspaceFolders = [];
        expect(services.workspaceFolderFor()).toBeUndefined();
    });

    it('the sidebar commands act on the shared session', async () => {
        const { services } = await start();

        await mockCommands.executeCommand('nuiget.sidebar.togglePrerelease');
        await mockCommands.executeCommand('nuiget.sidebar.toggleRestoreOff');

        expect(services.session.snapshot).toMatchObject({ includePrerelease: true, restoreEnabled: false });
        expect(contextKeys()).toContainEqual(['nuiget.restoreEnabled', false]);
    });

    it('nuiget.openManager from a Solution Explorer project item selects that project', async () => {
        const { services } = await start({ workspaceState: { 'nuiget.selectedProject': appPath } });
        const panel = createFakePanel(createMockWebview());
        vi.mocked(vscode.window.createWebviewPanel).mockImplementationOnce(() => panel as unknown as vscode.WebviewPanel);

        // C# Dev Kit's Solution Explorer hands its tree item, which names the project file by `resourceUri`.
        await mockCommands.executeCommand('nuiget.openManager', { label: 'Lib', contextValue: 'Project', resourceUri: vscode.Uri.file(libPath) });

        expect(MainPanelHost.instance).toBeDefined();
        await vi.waitFor(() => expect(services.session.snapshot.selectedProject).toBe(libPath));
    });

    it('nuiget.sidebar.selectSource commits the source chosen in the picker', async () => {
        dotnet.sources = () => [privateFeed, sharedFeed];
        const { services } = await start({ workspaceState: { 'nuiget.selectedProject': appPath } });
        expect(services.session.snapshot.selectedSource).toBe('all');
        const showQuickPick = vi.mocked(vscode.window.showQuickPick);
        showQuickPick.mockImplementationOnce((async (items: readonly { value?: string }[]) => items.find(item => item.value === sharedFeed)) as never);

        await mockCommands.executeCommand('nuiget.sidebar.selectSource');

        // The picker offered All Sources and both enabled sources, and the choice is the session's.
        expect((showQuickPick.mock.calls.at(-1)?.[0] as unknown as { value?: string }[]).map(item => item.value)).toEqual(expect.arrayContaining(['all', privateFeed, sharedFeed]));
        await vi.waitFor(() => expect(services.session.snapshot.selectedSource).toBe(sharedFeed));
        showQuickPick.mockReset();
    });

    it('nuiget.sidebar.selectProject commits the project chosen in the picker', async () => {
        const { services } = await start({ workspaceState: { 'nuiget.selectedProject': appPath } });
        const createQuickPick = vi.mocked(vscode.window.createQuickPick);
        const create = createQuickPick.getMockImplementation()!;
        let offered: { value?: string }[] = [];
        createQuickPick.mockImplementationOnce(() => {
            const picker = create() as unknown as { items: { value?: string }[]; show: () => void; _autoSelect?: { value?: string } };
            const show = picker.show;
            picker.show = () => {
                offered = picker.items;
                picker._autoSelect = picker.items.find(item => item.value === libPath);
                show();
            };
            return picker as never;
        });

        await mockCommands.executeCommand('nuiget.sidebar.selectProject');

        // The picker offered both projects, and the choice is the session's.
        expect(offered.map(item => item.value)).toEqual(expect.arrayContaining([appPath, libPath]));
        await vi.waitFor(() => expect(services.session.snapshot.selectedProject).toBe(libPath));
    });

    it("a selected-project change reconciles with the new project's sources (C-state-core-5)", async () => {
        dotnet.sources = cwd => sameDir(cwd, appDir) ? [privateFeed, sharedFeed] : [sharedFeed];
        const { services } = await start({ workspaceState: { 'nuiget.selectedProject': appPath, 'nuiget.selectedSource': privateFeed } });
        expect(services.session.snapshot).toMatchObject({ selectedProject: appPath, selectedSource: privateFeed });
        expect(listings().some(call => sameDir(call.cwd, libDir))).toBe(false);

        await services.session.apply({ selectedProject: libPath }, 'sidebar');

        await vi.waitFor(() => expect(services.session.snapshot.selectedSource).toBe('all'));
        expect(services.session.snapshot.selectedProject).toBe(libPath);
        expect(listings().some(call => sameDir(call.cwd, libDir))).toBe(true);
    });

    it("a selection that moves during a refresh is not reconciled against the previous project's sources", async () => {
        dotnet.sources = cwd => sameDir(cwd, appDir) ? [privateFeed, sharedFeed] : [sharedFeed];
        const { services } = await start({ workspaceState: { 'nuiget.selectedProject': appPath, 'nuiget.selectedSource': privateFeed } });
        const broadcast: string[] = [];
        services.session.onDidChange(snapshot => broadcast.push(snapshot.selectedSource));
        const runs = refreshRuns();

        // The listing of Lib's sources is slow; the selection goes back to App before it answers.
        const listing = dotnet.hold(dotnetCalls.listSources(libDir));
        await services.session.apply({ selectedProject: libPath }, 'sidebar');
        await vi.waitFor(() => expect(listing.seen).toBe(1));
        await services.session.apply({ selectedProject: appPath }, 'main');
        listing.release();

        // One run for each selection; the first one must not judge App's source against Lib's list.
        await vi.waitFor(() => expect(refreshRuns()).toBe(runs + 2));
        await pause(20);
        expect(services.session.snapshot).toMatchObject({ selectedProject: appPath, selectedSource: privateFeed });
        expect(broadcast).toEqual([privateFeed, privateFeed]);
    });

    it("a replaced selection is reconciled against the replacement project's sources", async () => {
        dotnet.sources = cwd => sameDir(cwd, appDir) ? [privateFeed, sharedFeed] : [sharedFeed];

        const { services } = await start({ workspaceState: { 'nuiget.selectedProject': gonePath, 'nuiget.selectedSource': privateFeed } });

        // The source is valid for the project that replaces the vanished one, and only its directory was asked.
        expect(services.session.snapshot).toMatchObject({ selectedProject: appPath, selectedSource: privateFeed });
        expect(listings().some(call => sameDir(call.cwd, appDir))).toBe(true);
        expect(listings().some(call => sameDir(call.cwd, path.dirname(gonePath)))).toBe(false);
        // One commit by the host for the replacement, and no second refresh because of it.
        expect(services.session.snapshot).toMatchObject({ rev: 2, origin: 'host' });
        expect(refreshRuns()).toBe(1);
    });

    it('a selection that moves to the replacement project during the listing is still reconciled', async () => {
        const unknownFeed = 'https://unknown.example/v3/index.json';
        // The persisted project is gone, so App replaces it; App's listing is slow.
        const listing = dotnet.hold(dotnetCalls.listSources(appDir));
        for (const [key, value] of Object.entries({ 'nuiget.selectedProject': gonePath, 'nuiget.selectedSource': unknownFeed })) {
            await context.workspaceState.update(key, value);
        }
        const extension = await activateWith(context as unknown as vscode.ExtensionContext, { spawn: dotnet.spawn, resolveExecutable: () => 'dotnet' });
        await vi.waitFor(() => expect(listing.seen).toBe(1));

        // The user picks exactly that project meanwhile. No other run will follow, so this one must reconcile.
        await extension.services.session.apply({ selectedProject: appPath }, 'sidebar');
        listing.release();
        await extension.ready;

        expect(extension.services.session.snapshot).toMatchObject({ selectedProject: appPath, selectedSource: 'all' });
    });

    it('a failed source listing keeps the selected source', async () => {
        dotnet.fail(dotnetCalls.listSources(), { code: 1, stderr: 'error: the feed list could not be read' });

        const { services } = await start({ workspaceState: { 'nuiget.selectedProject': gonePath, 'nuiget.selectedSource': privateFeed } });

        // The reconciliation still ran: a project that no longer exists is replaced.
        expect(services.session.snapshot.selectedProject).toBe(appPath);
        expect(services.session.snapshot.selectedSource).toBe(privateFeed);
        expect(channel().warn).toHaveBeenCalledWith(expect.stringContaining('Package sources could not be listed'));
    });

    it('a failed source listing after a good one keeps the last known sources', async () => {
        dotnet.sources = () => [privateFeed, sharedFeed];
        const { services } = await start({ workspaceState: { 'nuiget.selectedProject': appPath } });
        expect(services.session.snapshot.selectedSource).toBe('all');

        dotnet.fail(dotnetCalls.listSources(), { code: 1 });
        services.invalidate({ kind: 'sources' }, 'manual-refresh');
        await vi.waitFor(() => expect(channel().warn).toHaveBeenCalledWith(expect.stringContaining('Package sources could not be listed')));
        await tick();

        // An empty list would turn this selection back into `all`.
        await services.session.apply({ selectedSource: privateFeed }, 'sidebar');
        expect(services.session.snapshot.selectedSource).toBe(privateFeed);
    });

    it('overlapping refreshes are coalesced', async () => {
        const { services } = await start();
        const before = refreshRuns();
        const hold = deferred();
        let held = false;
        mockCommands.executeCommand.mockImplementation(async (command: string, ...args: unknown[]) => {
            if (command === 'setContext' && args[0] === 'nuiget.hasProjectFiles' && !held) {
                held = true;
                await hold.promise;
            }
            return originalExecuteCommand(command, ...args);
        });

        services.invalidate({ kind: 'sources' }, 'manual-refresh');
        await vi.waitFor(() => expect(refreshRuns()).toBe(before + 1));
        // Two more requests while the first run is held, each in its own invalidation event.
        services.invalidate({ kind: 'sources' }, 'manual-refresh');
        await tick();
        services.invalidate({ kind: 'sources' }, 'manual-refresh');
        await tick();
        hold.resolve();

        await vi.waitFor(() => expect(refreshRuns()).toBe(before + 2));
        await pause(50);
        expect(refreshRuns()).toBe(before + 2);
    });

    it('resources/invalidated reaches both surfaces with keys', async () => {
        await start();
        const sidebar = resolveSidebar();
        const panel = await openPanel();

        await mockCommands.executeCommand('nuiget.refreshPackages');

        await vi.waitFor(() => expect(eventsOf(panel.webview, 'resources/invalidated')).toHaveLength(1));
        const [event] = eventsOf(sidebar, 'resources/invalidated');
        expect(event).toMatchObject({ scope: { kind: 'workspace' }, reason: 'manual-refresh', generation: expect.any(Number) });
        // The first computation of a key is generation 1; this is its first invalidation.
        expect(event.keys).toContainEqual({ key: 'projects', generation: 2 });
        expect(eventsOf(panel.webview, 'resources/invalidated')).toEqual([event]);
    });

    it('a disposed main panel receives no further events', async () => {
        await start();
        const sidebar = resolveSidebar();
        const panel = await openPanel();

        panel.dispose();
        expect(MainPanelHost.instance).toBeUndefined();
        (panel.webview.postMessage as Mock).mockClear();
        await mockCommands.executeCommand('nuiget.sidebar.refresh');

        await vi.waitFor(() => expect(eventsOf(sidebar, 'resources/invalidated')).toHaveLength(1));
        expect(panel.webview.postMessage).not.toHaveBeenCalled();
    });

    it('a host-started single success without an origin is said in the status bar; one with an origin and a webview-asked one are not (UX-P4.fix-11)', async () => {
        const { services } = await start();
        const said = vi.mocked(vscode.window.setStatusBarMessage);
        said.mockClear();
        const outcome = (opId: string) => ({ opId, kind: 'remove' as const, status: 'completed' as const, projectPath: '/w/App/App.csproj', packageId: 'Serilog' });
        // A webview's operation: its outcome is announced with no host report before it.
        services.announceOperation(outcome('asked'));
        expect(said).not.toHaveBeenCalled();
        // The row menu's: the host reports it queued (submitFromHost), then its outcome.
        services.announceProgress({ opId: 'menu', status: 'queued', kind: 'remove', projectPaths: ['/w/App/App.csproj'], packageIds: ['Serilog'] });
        services.announceOperation(outcome('menu'));
        expect(said.mock.calls).toEqual([['nUIget: Uninstalled Serilog from App.', 5000]]);
        // The row menu's with a surface named: that surface's live region says it, the status bar does not (UX-P4.fix-11).
        services.announceProgress({ opId: 'menu2', status: 'queued', kind: 'remove', projectPaths: ['/w/App/App.csproj'], packageIds: ['Serilog'] });
        services.announceOperation({ ...outcome('menu2'), origin: 'sidebar' });
        expect(said).toHaveBeenCalledTimes(1);
    });

    it('the status bar shows the queue and hides when it is idle', async () => {
        const extension = await start();
        const item = mockWindow.createStatusBarItem.mock.results.at(-1)!.value;
        expect(mockWindow.createStatusBarItem).toHaveBeenCalledWith(vscode.StatusBarAlignment.Left, 100);

        const first = submitHeld(extension);
        await vi.waitFor(() => expect(item.text).toBe('$(sync~spin) nUIget: operation running'));
        expect(item.show).toHaveBeenCalled();
        const second = submitHeld(extension);
        await vi.waitFor(() => expect(item.text).toBe('$(sync~spin) nUIget: operation running, 1 queued'));

        first.gate.resolve();
        await first.ticket.completion;
        await vi.waitFor(() => expect(item.text).toBe('$(sync~spin) nUIget: operation running'));
        expect(item.hide).not.toHaveBeenCalled();
        second.gate.resolve();
        await second.ticket.completion;
        await vi.waitFor(() => expect(item.hide).toHaveBeenCalled());
    });

    it('sweeps the 1.x state before the cache and the session hydrate, migrates nothing, and hydrates nuiget.sdkVersionCache.v2', async () => {
        const [legacySelected, legacyPrerelease] = LEGACY_WORKSPACE_KEYS.filter(key => key === 'nuget.selectedProject' || key === 'nuget.includePrerelease');
        const [legacySplit, legacySdkCache] = LEGACY_GLOBAL_KEYS;
        const orphan = 'nuiget.cache.versions:x';
        const { services } = await start({
            workspaceState: {
                // Lib, not App: the session would pick App on its own, so App would prove nothing.
                [legacySelected]: libPath,
                [legacyPrerelease]: true,
                [orphan]: { value: ['1.0.0'], expiresAt: 1, storedAt: 0 },
            },
            globalState: {
                [legacySplit]: 40,
                [legacySdkCache]: { v: '1.18.9', entries: { [appDir]: 9 } },
                [SDK_CACHE_KEY]: { v: '0.0.0-test', entries: { [path.resolve(appDir)]: '10.0.401' } },
            },
        });

        for (const key of [legacySelected, legacyPrerelease, orphan]) {
            expect(context.workspaceState.get(key), key).toBeUndefined();
        }
        for (const key of [legacySplit, legacySdkCache]) {
            expect(context.globalState.get(key), key).toBeUndefined();
        }
        // Nothing was migrated: the session chose for itself.
        expect(services.session.snapshot.selectedProject).toBe(appPath);
        expect(services.session.snapshot.includePrerelease).toBe(false);

        // The SDK of the hydrated directory is known without a probe; the other directory is probed.
        await services.catalog.installed(appPath);
        await services.catalog.installed(libPath);
        const probed = dotnet.calls.filter(call => call.args[0] === '--version').map(call => path.resolve(call.cwd));
        expect(probed).toEqual([path.resolve(libDir)]);
    });

    it('a workspace-folder change refills stopDirs and invalidates the workspace', async () => {
        scratch = await createScratchDir('root-stopdirs');
        const folder = path.join(scratch.dir, 'ws');
        const project = path.join(folder, 'App', 'App.csproj');
        await writeTree(scratch.dir, {
            // Central Package Management declared above the folder that becomes the workspace folder.
            'Directory.Packages.props': '<Project><PropertyGroup><ManagePackageVersionsCentrally>true</ManagePackageVersionsCentrally></PropertyGroup></Project>',
            'ws/App/App.csproj': '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>',
        });
        const { services } = await start();
        const sidebar = resolveSidebar();
        expect((await services.catalog.installed(project)).result.isCpm).toBe(true);

        mockWorkspace.workspaceFolders = [{ uri: vscode.Uri.file(folder), name: 'ws', index: 0 }];
        const folderListener = vi.mocked(vscode.workspace.onDidChangeWorkspaceFolders).mock.calls.at(-1)![0];
        folderListener({ added: [], removed: [] });

        await vi.waitFor(() => expect(eventsOf(sidebar, 'resources/invalidated')).toHaveLength(1));
        expect(eventsOf(sidebar, 'resources/invalidated')[0]).toMatchObject({ scope: { kind: 'workspace' }, reason: 'workspace-folders' });
        // The walk up to the props file now stops at the new workspace folder.
        expect((await services.catalog.installed(project)).result.isCpm).toBe(false);
    });

    it('a project-file change invalidates the project after the debounce and waits for an idle queue', async () => {
        const extension = await start();
        const sidebar = resolveSidebar();
        const projects = watcherFor('**/*.{csproj,fsproj,vbproj}');
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

        projects.change(vscode.Uri.file(appPath));
        await vi.advanceTimersByTimeAsync(1000);
        projects.create(vscode.Uri.file(libPath));
        await vi.advanceTimersByTimeAsync(1499);
        expect(eventsOf(sidebar, 'resources/invalidated')).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(1);
        await flushMicrotasks();

        // One event for both files: the debounce restarted and the coordinator merged the scopes.
        expect(eventsOf(sidebar, 'resources/invalidated')).toHaveLength(1);
        expect(eventsOf(sidebar, 'resources/invalidated')[0]).toMatchObject({ reason: 'file-watcher', scope: { kind: 'project' } });
        const scope = eventsOf(sidebar, 'resources/invalidated')[0].scope as { projectPaths: string[] };
        expect([...scope.projectPaths].sort()).toEqual([appPath, libPath].sort());

        const operation = submitHeld(extension);
        await flushMicrotasks();
        projects.change(vscode.Uri.file(appPath));
        await vi.advanceTimersByTimeAsync(1500);
        await flushMicrotasks();
        expect(eventsOf(sidebar, 'resources/invalidated')).toHaveLength(1);

        operation.gate.resolve();
        await operation.ticket.completion;
        await flushMicrotasks();
        expect(eventsOf(sidebar, 'resources/invalidated')).toHaveLength(2);
        expect(eventsOf(sidebar, 'resources/invalidated')[1]).toMatchObject({ reason: 'file-watcher', scope: { kind: 'project', projectPaths: [appPath] } });
    });

    it('watches props, nuget.config, global.json, lock and assets files with their scopes', async () => {
        scratch = await createScratchDir('root-watchers');
        const project = path.join(scratch.dir, 'App', 'App.csproj');
        await writeTree(scratch.dir, { 'App/App.csproj': '<Project Sdk="Microsoft.NET.Sdk" />' });
        await start({ globalState: { [SDK_CACHE_KEY]: { v: '0.0.0-test', entries: { [path.resolve(appDir)]: '10.0.401' } } } });
        const sidebar = resolveSidebar();
        const invalidations = () => eventsOf(sidebar, 'resources/invalidated').map(event => ({ scope: event.scope, reason: event.reason }));
        expect(vi.mocked(vscode.workspace.createFileSystemWatcher).mock.calls.map(call => call[0])).toEqual([
            '**/*.{csproj,fsproj,vbproj}',
            '**/Directory.{Build,Packages}.{props,targets}',
            '**/{nuget.config,NuGet.Config,NuGet.config}',
            '**/global.json',
            '**/packages.lock.json',
            '**/obj/project.assets.json',
        ]);
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

        watcherFor('**/{nuget.config,NuGet.Config,NuGet.config}').change(vscode.Uri.file('/test-workspace/nuget.config'));
        await vi.advanceTimersByTimeAsync(1000);
        await flushMicrotasks();
        expect(invalidations()).toEqual([{ scope: { kind: 'sources' }, reason: 'file-watcher' }]);

        watcherFor('**/Directory.{Build,Packages}.{props,targets}').change(vscode.Uri.file('/test-workspace/Directory.Packages.props'));
        await vi.advanceTimersByTimeAsync(1500);
        await flushMicrotasks();
        expect(invalidations()[1]).toEqual({ scope: { kind: 'workspace' }, reason: 'file-watcher' });

        watcherFor('**/global.json').change(vscode.Uri.file('/test-workspace/global.json'));
        await vi.advanceTimersByTimeAsync(1000);
        await flushMicrotasks();
        expect(invalidations()[2]).toEqual({ scope: { kind: 'workspace' }, reason: 'file-watcher' });
        // A changed `global.json` can pin another SDK: the persisted answers are dropped.
        expect(context.globalState.get(SDK_CACHE_KEY)).toBeUndefined();

        // These two name a file of the project, not the project: its file is looked up in the directory.
        // One after the other: each flush reads the directory, and two reads in flight finish in either order.
        watcherFor('**/packages.lock.json').change(vscode.Uri.file(path.join(scratch.dir, 'App', 'packages.lock.json')));
        await vi.advanceTimersByTimeAsync(1500);
        await vi.waitFor(() => expect(invalidations()).toHaveLength(4));
        watcherFor('**/obj/project.assets.json').change(vscode.Uri.file(path.join(scratch.dir, 'App', 'obj', 'project.assets.json')));
        await vi.advanceTimersByTimeAsync(2000);
        vi.useRealTimers();
        await vi.waitFor(() => expect(invalidations()).toHaveLength(5));
        expect(invalidations().slice(3)).toEqual([
            { scope: { kind: 'project', projectPaths: [project] }, reason: 'file-watcher' },
            { scope: { kind: 'project', projectPaths: [project] }, reason: 'restore' },
        ]);
    });

    it('nuiget.clearHttpCache clears the network cache and invalidates the workspace', async () => {
        const seed = new TieredCache({ store: context.workspaceState });
        seed.set('search:query', ['Some.Package'], 'search');
        seed.set('icon:some.package', 'data:image/png;base64,AA==', 'iconFound');
        await flushMicrotasks();
        await start();
        const sidebar = resolveSidebar();

        await mockCommands.executeCommand('nuiget.clearHttpCache');

        expect(dotnet.calls.map(call => call.args.join(' '))).toContain('nuget locals http-cache --clear');
        expect(context.workspaceState.get('nuiget.cache.search:query')).toBeUndefined();
        expect(context.workspaceState.get('nuiget.cache.icon:some.package')).toBeDefined();
        await vi.waitFor(() => expect(eventsOf(sidebar, 'resources/invalidated')).toHaveLength(1));
        expect(eventsOf(sidebar, 'resources/invalidated')[0]).toMatchObject({ scope: { kind: 'workspace' }, reason: 'manual-refresh' });
        expect(mockWindow.showInformationMessage).toHaveBeenCalledWith('nUIget: NuGet HTTP cache cleared.');
    });

    it('nuiget.clearSdkVersionCache clears the runner cache and invalidates the workspace', async () => {
        await start({ globalState: { [SDK_CACHE_KEY]: { v: '0.0.0-test', entries: { [path.resolve(appDir)]: '10.0.401' } } } });
        const sidebar = resolveSidebar();

        await mockCommands.executeCommand('nuiget.clearSdkVersionCache');

        expect(context.globalState.get(SDK_CACHE_KEY)).toBeUndefined();
        await vi.waitFor(() => expect(eventsOf(sidebar, 'resources/invalidated')).toHaveLength(1));
        expect(eventsOf(sidebar, 'resources/invalidated')[0]).toMatchObject({ scope: { kind: 'workspace' }, reason: 'manual-refresh' });
        expect(mockWindow.showInformationMessage).toHaveBeenCalledWith('nUIget: SDK version cache cleared.');
    });

    it('the logger handed to the core redacts every message (N45)', async () => {
        // A persisted cache entry whose key carries a credential, in a store that then refuses writes.
        const secretKey = 'search:https://user:secret@feed.example/v3/index.json|query';
        const seed = new TieredCache({ store: context.workspaceState });
        seed.set(secretKey, [], 'search');
        await flushMicrotasks();
        const { services } = await start();
        context.workspaceState.update.mockRejectedValue(new Error('disk full at https://user:secret@feed.example/v3/index.json'));

        await mockCommands.executeCommand('nuiget.clearHttpCache');
        await vi.waitFor(() => expect(channel().warn).toHaveBeenCalledWith(expect.stringContaining('Cache persistence failed')));
        services.logger.warn('listing https://user:secret@feed.example/v3/index.json failed', 'https://user:secret@feed.example', new Error('GET https://user:secret@feed.example'), { untouched: true });
        services.logger.error(new Error('GET https://user:secret@feed.example failed'));

        const written = [channel().warn, channel().error, channel().info, channel().debug].flatMap(method => method.mock.calls.flat());
        const text = written.filter((value): value is string => typeof value === 'string');
        expect(text.some(value => value.includes('feed.example'))).toBe(true);
        expect(text.filter(value => value.includes('secret'))).toEqual([]);
        expect(written.some(value => value instanceof Error)).toBe(false);
        expect(written).toContainEqual({ untouched: true });
    });
});
