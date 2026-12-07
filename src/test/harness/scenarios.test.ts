import * as fs from 'fs';
import * as path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MainPanelHost } from '../../host/MainPanelHost';
import { commands as mockCommands } from '../__mocks__/vscode';
import { ALL_PROJECTS, makeEvent, makeOk, resourceKeys, type BulkOutcome, type InstalledResult, type OperationOutcome, type RequestType, type ResponseEnvelope } from '../../protocol';
import { dotnetCalls } from './fakeDotnet';
import { FAKE_ICON_DATA_URI, createFakeFeed } from './fakeFeed';
import { FakeWebview } from './FakeWebview';
import {
    PRIVATE_FEED,
    SHARED_FEED,
    WATCHER_DEBOUNCE_MS,
    centralPropsXml,
    createHarness,
    expectOneResponsePerRequest,
    packagesOf,
    projectXml,
    type Harness,
} from './harness';

const TWO_PROJECTS = {
    'A/A.csproj': projectXml(['Serilog', '3.0.0']),
    'B/B.csproj': projectXml(['Newtonsoft.Json', '13.0.1']),
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The result of an ok response; the scenario fails when the request was answered with an error. */
function resultOf<T extends RequestType>(response: ResponseEnvelope<T>) {
    if (!response.ok) {
        throw new Error(`${response.type} was answered with ${response.error.code}: ${response.error.message}`);
    }
    return response.result;
}

/** A few turns of the real event loop: enough for what is already in flight, nothing a scenario's outcome may depend on. */
async function turns(count = 5): Promise<void> {
    for (let i = 0; i < count; i++) {
        await new Promise<void>(resolve => setImmediate(resolve));
    }
}

const statusOf = (outcome: OperationOutcome | BulkOutcome) => outcome.status;

describe('two-surface harness', () => {
    let h: Harness | undefined;

    afterEach(async () => {
        await h?.teardown();
        h = undefined;
    });

    it('A→B→A ordering: both surfaces follow every session revision and end on the last selection', async () => {
        h = await createHarness({
            tree: TWO_PROJECTS,
            selectedProject: 'A/A.csproj',
            selectedSource: PRIVATE_FEED,
            sources: { A: [PRIVATE_FEED, SHARED_FEED], B: [SHARED_FEED] },
        });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const sidebar = await h.resolve('sidebar');
        const main = await h.resolve('main');
        await h.expectState({ selectedProject: A, selectedSource: PRIVATE_FEED, projects: [A, B], installed: ['Serilog@3.0.0'] });
        const before = h.services.session.snapshot.rev;

        // The sidebar selects B and the host starts listing B's sources; the main panel selects A again
        // before that listing has answered.
        const listing = h.dotnet.hold(dotnetCalls.listSources(path.dirname(B)));
        await h.selectProject('sidebar', B);
        await h.settle(() => expect(listing.seen).toBeGreaterThanOrEqual(1));
        await h.selectProject('main', A);
        listing.release();

        // Convergence (ADR-001, the condition of the P1.7 ruling): both surfaces equal the host and show A.
        // The source that only A has is still selected: it was never judged against B's list.
        await h.expectState({ selectedProject: A, selectedSource: PRIVATE_FEED, projects: [A, B], installed: ['Serilog@3.0.0'] });
        const last = h.services.session.snapshot.rev;
        expect(last).toBeGreaterThanOrEqual(before + 2);
        for (const webview of [sidebar, main]) {
            // Every revision reached the surface, in order, none skipped.
            const followed = webview.appliedRevs.filter(rev => rev >= before);
            expect(followed, `${webview.surface}: applied revisions`).toEqual(Array.from({ length: last - before + 1 }, (_, index) => before + index));
            expect(webview.session?.selectedSource).toBe(PRIVATE_FEED);
        }
    });

    type Trigger = 'full' | 'scoped' | 'watcher';
    it.each<[Trigger, Trigger, string[]]>([
        ['full', 'scoped', []],
        ['scoped', 'full', []],
        ['full', 'watcher', ['Serilog@3.0.0', 'Foo@1.0.0']],
        ['watcher', 'full', ['Serilog@3.0.0', 'Foo@1.0.0']],
        ['scoped', 'watcher', ['Foo@1.0.0']],
        ['watcher', 'scoped', ['Foo@1.0.0']],
    ])('full/scoped/watcher invalidation both orders: %s, then %s while the first recomputation runs', async (first, second, expected) => {
        const harness = h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj' });
        const [A, B] = [harness.path('A/A.csproj'), harness.path('B/B.csproj')];
        const main = await harness.resolve('main');
        await harness.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });

        const trigger = async (kind: Trigger): Promise<void> => {
            if (kind === 'full') {
                // A manual refresh: scope `workspace`.
                await harness.refresh('main');
            } else if (kind === 'scoped') {
                // An operation: the fake dotnet removes the reference on disk, the host invalidates the project.
                const outcome = resultOf(await harness.operate('main', 'ops/remove', { projectPath: A, packageId: 'Serilog' }).response);
                expect(outcome.status).toBe('completed');
            } else {
                // An edit from outside, seen by the project-file watcher after its debounce.
                harness.files.addReference(A, 'Foo', '1.0.0');
                await harness.advance(WATCHER_DEBOUNCE_MS);
            }
        };

        // Every recomputation of A's packages stalls at the walk until the scenario lets it go; its provisional chunk is already out (ADR-009 d.3).
        const recomputation = harness.dotnet.hold(dotnetCalls.configPaths(path.dirname(A)));
        await trigger(first);
        await harness.settle(() => expect(recomputation.seen).toBe(1));

        // A surface that arrives now asks for the current state itself (N8); the other one hears nothing new about the session.
        const sessionEventsOfMain = main.events('session/changed').length;
        const sidebar = await harness.resolve('sidebar');
        await trigger(second);
        await harness.settle(() => expect(recomputation.seen).toBe(2));
        const released = new Map<FakeWebview, number>([[main, main.received.length], [sidebar, sidebar.received.length]]);
        recomputation.release();

        await harness.expectState({ selectedProject: A, projects: [A, B], installed: expected });
        expect(main.events('session/changed')).toHaveLength(sessionEventsOfMain);
        for (const [webview, position] of released) {
            // Nothing computed before the second invalidation is delivered afterwards, to any request, whether
            // the surface would still show it or not (ADR-002: a result that an invalidation overtook is never an answer).
            const answers = webview.received.slice(position).filter((message): message is ResponseEnvelope<'installed/get'> => message.kind === 'response' && message.type === 'installed/get');
            expect(answers.length, `${webview.surface}: installed/get responses after the release`).toBeGreaterThan(0);
            for (const answer of answers) {
                expect(packagesOf(resultOf(answer)), `${webview.surface}: an installed/get response after the release`).toEqual(expected);
            }
            expect(packagesOf(webview.installedHistory.at(-1)?.result), `${webview.surface}: the list it shows`).toEqual(expected);
        }
        // One computation per generation for both surfaces: the stalled one was abandoned once, not restarted per request.
        expect(recomputation.seen).toBe(2);
    });

    it('queued menu operation marks the row busy', async () => {
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj' });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const sidebar = await h.resolve('sidebar');
        const main = await h.resolve('main');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });

        // One install held inside `dotnet package add`; the menu's uninstall waits behind it.
        const add = h.dotnet.hold(dotnetCalls.packageAdd());
        const running = h.operate('sidebar', 'ops/install', { projectPath: A, packageId: 'P1', version: '1.0.0' });
        await h.settle(() => expect(add.seen).toBe(1));
        const done = h.command('nuiget.row.uninstall', { webviewSection: 'installedRow', packageId: 'Serilog', projectPath: A, installedVersion: '3.0.0', preventDefaultContextMenuItems: true, webview: 'nuiget.sidebarView' });
        const queued = { status: 'queued', kind: 'remove', projectPaths: [A], packageIds: ['Serilog'] };
        await h.settle(() => {
            for (const webview of [sidebar, main]) {
                expect(webview.events('ops/progress')).toContainEqual(expect.objectContaining(queued));
            }
        });
        expect(h.statusBar.text).toBe('$(sync~spin) nUIget: Installing P1, 1 queued');
        const reports = (): Array<{ opId: string; status: string }> => sidebar.events('ops/progress') as Array<{ opId: string; status: string }>;
        const { opId } = reports().find(report => report.status === 'queued' && (report as unknown as { kind: string }).kind === 'remove') as { opId: string };
        expect(opId).toMatch(UUID);

        add.release();
        await running.response;
        await done;
        await h.settle(() => expect(sidebar.completed().filter(outcome => outcome.opId === opId).map(statusOf)).toEqual(['completed']));
        const statuses = reports().filter(report => report.opId === opId).map(report => report.status);
        expect(statuses[0]).toBe('queued');
        expect(statuses).toContain('running');
    });

    it('a row-menu outcome names the surface whose menu ran it, on both surfaces, and a webview\'s own operation carries no origin', async () => {
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj' });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const sidebar = await h.resolve('sidebar');
        const main = await h.resolve('main');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });

        // The sidebar's menu: both surfaces hear the outcome, named as the sidebar's (UX-P4.fix-11).
        await h.command('nuiget.row.uninstall', { webviewSection: 'installedRow', packageId: 'Serilog', projectPath: A, installedVersion: '3.0.0', preventDefaultContextMenuItems: true, webview: 'nuiget.sidebarView' });
        await h.settle(() => {
            for (const webview of [sidebar, main]) {
                expect(webview.events('ops/completed'), webview.surface).toContainEqual(expect.objectContaining({ kind: 'remove', packageId: 'Serilog', origin: 'sidebar' }));
            }
        });

        // An operation a webview asked for: its response says it; the event carries no origin.
        const asked = h.operate('main', 'ops/install', { projectPath: A, packageId: 'P1', version: '1.0.0' });
        await asked.response;
        await h.settle(() => expect(sidebar.events('ops/completed')).toContainEqual(expect.objectContaining({ kind: 'install', packageId: 'P1' })));
        for (const webview of [sidebar, main]) {
            const event = (webview.events('ops/completed') as Array<{ packageId?: string; origin?: string }>).find(outcome => outcome.packageId === 'P1');
            expect(event, webview.surface).not.toHaveProperty('origin');
        }
    });

    it('queue saturation + exception after admission: the seventh is refused with its ticket, a throwing operation fails and the queue goes on', async () => {
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj' });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const sidebar = await h.resolve('sidebar');
        const main = await h.resolve('main');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });

        // Seven installs from both surfaces while the first one is held inside `dotnet package add`.
        const add = h.dotnet.hold(dotnetCalls.packageAdd());
        const ids = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'];
        const requests = ids.map((packageId, index) => h!.operate(index % 2 === 0 ? 'sidebar' : 'main', 'ops/install', { projectPath: A, packageId, version: '1.0.0' }));

        // One running, five waiting: the seventh is answered at once, as an outcome, with the ticket's id.
        const refused = resultOf(await requests[6].response);
        expect(refused).toMatchObject({ status: 'rejected', kind: 'install', projectPath: A, packageId: 'P7', message: 'the operation queue is full (1 running, 5 waiting)' });
        expect(refused.opId).toMatch(UUID);
        expect(sidebar.chunksFor<'ops/install'>(requests[6].id)).toEqual([{ opId: refused.opId, status: 'rejected' }]);
        await h.settle(() => {
            expect(add.seen).toBe(1);
            for (const webview of [sidebar, main]) {
                expect(webview.completed().filter(outcome => outcome.opId === refused.opId).map(statusOf)).toEqual(['rejected']);
            }
        });
        expect(h.statusBar.text).toBe('$(sync~spin) nUIget: Installing P1, 5 queued');
        expect(h.statusBar.hide).not.toHaveBeenCalled();

        add.release();
        const outcomes = await Promise.all(requests.slice(0, 6).map(async request => resultOf(await request.response)));
        expect(outcomes.map(outcome => [outcome.packageId, outcome.status])).toEqual(ids.slice(0, 6).map(packageId => [packageId, 'completed']));
        const adds = h.dotnet.calls.filter(dotnetCalls.packageAdd());
        // First in, first out, and only the noun-first form.
        expect(adds.map(call => call.args.slice(0, 5))).toEqual(ids.slice(0, 6).map(packageId => ['package', 'add', packageId, '--project', A]));
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0', ...ids.slice(0, 6).map(packageId => `${packageId}@1.0.0`)] });
        for (const webview of [sidebar, main]) {
            // Both surfaces heard about all seven, whoever asked.
            expect(webview.completed().map(statusOf).sort()).toEqual([...Array<string>(6).fill('completed'), 'rejected']);
        }
        expect(h.statusBar.hide).toHaveBeenCalled();

        // A workflow that throws after the queue admitted it: the ticket still settles, as `failed`.
        const thrown = vi.spyOn(h.services.workflows, 'single').mockRejectedValueOnce(new Error('boom at https://user:secret@feed.example/v3/index.json'));
        const failed = resultOf(await h.operate('sidebar', 'ops/remove', { projectPath: A, packageId: 'Serilog' }).response);
        thrown.mockRestore();
        expect(failed).toMatchObject({ status: 'failed', kind: 'remove', projectPath: A, packageId: 'Serilog' });
        expect(failed.message).toContain('boom');
        expect(failed.message).not.toContain('secret');
        await h.settle(() => {
            for (const webview of [sidebar, main]) {
                expect(webview.completed().filter(outcome => outcome.opId === failed.opId).map(statusOf)).toEqual(['failed']);
            }
        });

        // The queue did not stall on it.
        const next = resultOf(await h.operate('main', 'ops/install', { projectPath: A, packageId: 'After', version: '2.0.0' }).response);
        expect(next.status).toBe('completed');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0', ...ids.slice(0, 6).map(packageId => `${packageId}@1.0.0`), 'After@2.0.0'] });
    });

    it('project deletion mid-request: the request is answered once and both surfaces move to the remaining project', async () => {
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj', selectedSource: SHARED_FEED });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];

        // Both surfaces ask for A's packages, and the computation they share stalls.
        const computation = h.dotnet.hold(dotnetCalls.configPaths(path.dirname(A)));
        const sidebar = await h.resolve('sidebar');
        const main = await h.resolve('main');
        await h.settle(() => {
            expect(computation.seen).toBe(1);
            expect(sidebar.latestId('installed')).toBeDefined();
            expect(main.latestId('installed')).toBeDefined();
        });

        // The project file disappears while they wait.
        h.files.deleteProject(A);
        await h.advance(WATCHER_DEBOUNCE_MS);
        await h.settle(() => expect(h!.services.session.snapshot.selectedProject).toBe(B));
        computation.release();

        await h.expectState({ selectedProject: B, selectedSource: SHARED_FEED, projects: [B], installed: ['Newtonsoft.Json@13.0.1'] });
        for (const webview of [sidebar, main]) {
            const askedForA = webview.sent.filter(message => message.kind === 'request' && message.type === 'installed/get' && (message.payload as { projectPath: string }).projectPath === A);
            expect(askedForA.length, `${webview.surface}: requests for the deleted project`).toBeGreaterThanOrEqual(1);
            for (const request of askedForA) {
                // Exactly one terminal response each, and it says what happened to the project.
                const responses = webview.responsesFor(request.id);
                expect(responses).toHaveLength(1);
                expect(resultOf(responses[0] as ResponseEnvelope<'installed/get'>).unsupported).toMatchObject({ reason: 'not-found' });
            }
            // The late answers for A were recorded and never shown (R4).
            expect(webview.installedHistory.map(entry => entry.result.projectPath)).toEqual([B]);
            expect(webview.events('projects/changed').at(-1)?.projects.map(project => project.path)).toEqual([B]);
            expect(webview.events('session/changed').at(-1)?.selectedProject).toBe(B);
        }
    });

    it('N86: a surface is told of a new project only after the session knows it, so choosing it right away is committed', async () => {
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj' });
        const [A, B, C] = [h.path('A/A.csproj'), h.path('B/B.csproj'), h.path('C/C.csproj')];
        const main = await h.resolve('main');
        const sidebar = await h.resolve('sidebar');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });

        // A rescan lists the sources of the kept project before it reconciles: hold that listing.
        const listing = h.dotnet.hold(dotnetCalls.listSources(path.dirname(A)));
        h.files.addProject(C, projectXml(['Moq', '4.20.0']));
        const refresh = h.request('main', 'refresh/all', {});
        await h.settle(() => expect(listing.seen).toBe(1));
        for (const webview of [main, sidebar]) {
            expect(webview.projects?.map(project => project.path), `${webview.surface}: projects while the listing runs`).toEqual([A, B]);
            expect(webview.events('projects/changed').some(event => event.projects.some(project => project.path === C))).toBe(false);
        }
        listing.release();
        await refresh.response;
        await h.settle(() => {
            for (const webview of [main, sidebar]) {
                expect(webview.projects?.map(project => project.path)).toEqual([A, B, C]);
            }
        });

        // One dispatch, no retry: the store knows C by the time a surface does.
        const committed = await h.selectProject('main', C);
        expect(committed.selectedProject).toBe(C);
        await h.expectState({ selectedProject: C, projects: [A, B, C], installed: ['Moq@4.20.0'] });
        [main, sidebar].forEach(expectOneResponsePerRequest);
    });

    it('shared query with one subscriber cancelling: one computation, the other surface is still answered', async () => {
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj' });
        const A = h.path('A/A.csproj');
        const directory = path.dirname(A);

        const computation = h.dotnet.hold(dotnetCalls.configPaths(directory));
        const main = await h.resolve('main');
        const sidebar = await h.resolve('sidebar');
        await h.settle(() => {
            expect(computation.seen).toBe(1);
            expect(main.latestId('installed')).toBeDefined();
            expect(sidebar.latestId('installed')).toBeDefined();
        });
        const [mainId, sidebarId] = [main.latestId('installed')!, sidebar.latestId('installed')!];

        // The main panel loses interest. The computation belongs to the sidebar as well and goes on.
        h.cancel('main', mainId);
        await turns();
        expect(main.responsesFor(mainId)).toEqual([]);
        expect(sidebar.responsesFor(sidebarId)).toEqual([]);
        computation.release();

        await h.settle(() => {
            expect(main.responsesFor(mainId)).toHaveLength(1);
            expect(sidebar.responsesFor(sidebarId)).toHaveLength(1);
        });
        expect(packagesOf(resultOf(sidebar.responsesFor(sidebarId)[0] as ResponseEnvelope<'installed/get'>))).toEqual(['Serilog@3.0.0']);
        expect(main.responsesFor(mainId)[0]).toMatchObject({ ok: false, error: { code: 'cancelled' } });
        // Computed once for both: one SDK probe, one walk of the config chain (ADR-002 invariant 1).
        expect(h.dotnet.count(dotnetCalls.version(directory))).toBe(1);
        expect(h.dotnet.count(dotnetCalls.configPaths(directory))).toBe(1);
        await h.settle();
        [main, sidebar].forEach(expectOneResponsePerRequest);
    });

    it('sidebar Enter opens the row\'s own tab', async () => {
        // UX-P4.2b (architecture-advisor ruling of 2026-11-17): the sidebar asks `ui/viewPackage` with the row's project and
        // tab; the main panel is told the tab and the row; the session stays under All Projects, moves from another project,
        // and an unknown project or tab opens Browse as before.
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj' });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        await h.resolve('sidebar');
        const main = await h.resolve('main');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });
        const ask = async (payload: Record<string, unknown>) => resultOf(await h!.request('sidebar', 'ui/viewPackage', payload as never).response);

        // Under All Projects the session stays where it is on both surfaces; the panel gets the row's project, tab and package.
        await h.selectProject('sidebar', ALL_PROJECTS);
        await h.settle(() => expect(h!.services.session.snapshot.selectedProject).toBe(ALL_PROJECTS));
        const rev = h.services.session.snapshot.rev;
        await ask({ packageId: 'Serilog', version: '3.0.0', projectPath: B, tab: 'updates' });
        await h.settle(() => expect(main.events('ui/selectProject').at(-1)).toEqual({ projectPath: B, initialTab: 'updates', packageId: 'Serilog' }));
        expect(h.services.session.snapshot).toMatchObject({ selectedProject: ALL_PROJECTS, rev });

        // From another project the session moves to the row's on both surfaces.
        await h.selectProject('sidebar', A);
        await ask({ packageId: 'Serilog', version: '3.0.0', projectPath: B, tab: 'installed' });
        await h.settle(() => expect(main.events('ui/selectProject').at(-1)).toEqual({ projectPath: B, initialTab: 'installed', packageId: 'Serilog' }));
        await h.expectState({ selectedProject: B, projects: [A, B] });

        // A project the host does not list, or a tab it does not know: Browse, as before, and the session stays.
        const navigations = main.events('ui/navigateToPackage').length;
        const selections = main.events('ui/selectProject').length;
        await ask({ packageId: 'Serilog', version: '3.0.0', projectPath: h.path('C/C.csproj'), tab: 'installed' });
        await ask({ packageId: 'Serilog', version: '3.0.0', projectPath: A, tab: 'browse' });
        await h.settle(() => expect(main.events('ui/navigateToPackage').length).toBe(navigations + 2));
        expect(main.events('ui/selectProject')).toHaveLength(selections);
        expect(h.services.session.snapshot.selectedProject).toBe(B);
    });

    it('surface disposed with pending ops: the operations finish, the other surface hears of them, the closed one hears nothing', async () => {
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj' });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const sidebar = await h.resolve('sidebar');
        await h.resolve('main');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });

        // The main panel has a read in flight, an operation running and one waiting.
        const read = h.dotnet.hold(dotnetCalls.configPaths(path.dirname(A)));
        await h.refresh('main');
        await h.settle(() => expect(read.seen).toBe(1));
        const add = h.dotnet.hold(dotnetCalls.packageAdd());
        h.operate('main', 'ops/install', { projectPath: A, packageId: 'Foo', version: '1.0.0' });
        h.operate('main', 'ops/remove', { projectPath: A, packageId: 'Serilog' });
        await h.settle(() => expect(add.seen).toBe(1));
        expect(h.services.queue.pendingCount).toBe(1);

        // The user closes it.
        const closed = h.dispose('main');
        expect(MainPanelHost.instance).toBeUndefined();
        const receivedWhenClosed = closed.received.length;
        add.release();
        read.release();

        // Closing a surface cancels nothing it queued (N9): both edits happened, and the sidebar shows them.
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Foo@1.0.0'] });
        expect(h.dotnet.count(dotnetCalls.packageAdd('Foo'))).toBe(1);
        expect(h.dotnet.count(dotnetCalls.packageRemove('Serilog'))).toBe(1);
        expect(sidebar.completed().map(outcome => [(outcome as OperationOutcome).kind, outcome.status])).toEqual([['install', 'completed'], ['remove', 'completed']]);
        expect(h.services.queue.isBusy).toBe(false);
        expect(closed.received).toHaveLength(receivedWhenClosed);

        // A panel opened afterwards is a new surface with the current state.
        const reopened = await h.resolve('main');
        expect(reopened).not.toBe(closed);
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Foo@1.0.0'] });
        expect(reopened.session).toEqual(h.services.session.snapshot);
    });

    it('late allProjects chunk after switching is discarded', async () => {
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj' });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const main = await h.resolve('main');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });
        // B's list in the fan-out waits on its config walk: its chunk comes late.
        const lateWalk = h.dotnet.hold(dotnetCalls.configPaths(path.dirname(B)));

        await h.selectProject('main', ALL_PROJECTS);
        await h.settle(() => expect(main.allProjects.has(A)).toBe(true));
        await h.settle(() => expect(lateWalk.seen).toBeGreaterThanOrEqual(1));
        const stream = main.latestId('allProjects')!;
        expect(main.allProjectsMode).toBe(true);
        expect(main.allProjects.has(B)).toBe(false);

        // Switching to a project leaves All Projects before B's chunk exists: the stream is cancelled.
        await h.selectProject('main', A);
        expect(main.allProjectsMode).toBe(false);
        expect(main.allProjects.size).toBe(0);
        lateWalk.release();

        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });
        // Whatever the host still sent for the old stream was recorded and never shown.
        const lateChunks = main.chunksFor<'allProjects/installed'>(stream).filter(chunk => chunk.kind === 'project' && chunk.chunk.projectPath === B);
        expect(main.allProjects.size, `late chunks recorded: ${lateChunks.length}`).toBe(0);
        expect(main.responsesFor(stream)).toEqual([expect.objectContaining({ kind: 'response', ok: false })]);
        expect(main.latestId('allProjects')).toBeUndefined();
    });

    it('central version change affecting several projects: one props edit reaches both projects on both surfaces', async () => {
        h = await createHarness({
            tree: {
                'Cpm/Directory.Packages.props': centralPropsXml(['Newtonsoft.Json', '13.0.1']),
                'Cpm/C1/C1.csproj': projectXml(['Newtonsoft.Json']),
                'Cpm/C2/C2.csproj': projectXml(['Newtonsoft.Json']),
            },
            selectedProject: 'Cpm/C1/C1.csproj',
        });
        const [C1, C2, props] = [h.path('Cpm/C1/C1.csproj'), h.path('Cpm/C2/C2.csproj'), h.path('Cpm/Directory.Packages.props')];
        // The sidebar shows one project, the main panel all of them.
        const sidebar = await h.resolve('sidebar');
        const main = await h.resolve('main');
        h.showAllProjects('main');
        await h.expectState({
            selectedProject: C1,
            projects: [C1, C2],
            installed: ['Newtonsoft.Json@13.0.1'],
            allProjects: { [C1]: ['Newtonsoft.Json@13.0.1'], [C2]: ['Newtonsoft.Json@13.0.1'] },
        });
        expect(sidebar.installed?.isCpm).toBe(true);
        expect(sidebar.installed?.packages[0]).toMatchObject({ declaration: 'central' });
        const before = new Map([sidebar, main].map(webview => [webview, webview.events('resources/invalidated').length]));

        // The central version changes in the props file; neither project file is touched.
        h.files.writeProps(props, centralPropsXml(['Newtonsoft.Json', '13.0.3']));
        await h.advance(WATCHER_DEBOUNCE_MS - 1);
        await turns();
        for (const [webview, count] of before) {
            expect(webview.events('resources/invalidated'), `${webview.surface}: before the debounce has passed`).toHaveLength(count);
        }
        await h.advance(1);

        await h.expectState({
            selectedProject: C1,
            projects: [C1, C2],
            installed: ['Newtonsoft.Json@13.0.3'],
            allProjects: { [C1]: ['Newtonsoft.Json@13.0.3'], [C2]: ['Newtonsoft.Json@13.0.3'] },
        });
        for (const [webview, count] of before) {
            // One event for the edit, and it names both projects' packages, with their new generations.
            const events = webview.events('resources/invalidated').slice(count);
            expect(events, `${webview.surface}: invalidations for the edit`).toHaveLength(1);
            expect(events[0]).toMatchObject({ scope: { kind: 'workspace' }, reason: 'file-watcher' });
            expect(events[0].keys.map(entry => entry.key)).toEqual(expect.arrayContaining([resourceKeys.installed(C1), resourceKeys.installed(C2)]));
        }
        expect(sidebar.installed?.packages[0]).toMatchObject({ declaration: 'central', definedIn: props });
    });

    it('central version change affects several projects: one central update from a surface reaches both projects on both surfaces, authoritative', async () => {
        h = await createHarness({
            tree: {
                'Cpm/Directory.Packages.props': centralPropsXml(['Newtonsoft.Json', '13.0.1']),
                'Cpm/C1/C1.csproj': projectXml(['Newtonsoft.Json']),
                'Cpm/C2/C2.csproj': projectXml(['Newtonsoft.Json']),
            },
            selectedProject: 'Cpm/C1/C1.csproj',
            evaluate: true,
        });
        const [C1, C2, props] = [h.path('Cpm/C1/C1.csproj'), h.path('Cpm/C2/C2.csproj'), h.path('Cpm/Directory.Packages.props')];
        const sidebar = await h.resolve('sidebar');
        const main = await h.resolve('main');
        h.showAllProjects('main');

        // (a) The provisional list streams first, the evaluated one answers: both surfaces end authoritative.
        await h.expectState({
            selectedProject: C1,
            projects: [C1, C2],
            installed: ['Newtonsoft.Json@13.0.1'],
            allProjects: { [C1]: ['Newtonsoft.Json@13.0.1'], [C2]: ['Newtonsoft.Json@13.0.1'] },
        });
        expect(sidebar.installed?.fidelity).toBe('authoritative');
        expect(sidebar.installed?.packages[0]).toMatchObject({ declaration: 'central', definedIn: props });
        const latest = sidebar.latestId('installed');
        expect(latest).toBeDefined();
        expect(sidebar.chunksFor<'installed/get'>(latest as string)).toEqual([{ kind: 'provisional', result: expect.objectContaining({ projectPath: C1, fidelity: 'provisional' }) }]);
        // One combined run for a single-framework project (P7.2c).
        expect(h.dotnet.count(dotnetCalls.msbuild(C1))).toBe(1);
        const marks = new Map([sidebar, main].map(webview => [webview, webview.received.length]));

        // (b) The preview names every project the central entry applies to, the asking one included.
        const preview = resultOf(await h.request('main', 'cpm/preview', { projectPath: C1, packageId: 'Newtonsoft.Json', version: '13.0.3' }).response);
        expect(preview.preview).toMatchObject({ centralPropsPath: props, packageId: 'Newtonsoft.Json', fromVersion: '13.0.1', toVersion: '13.0.3' });
        expect(new Set(preview.preview?.affectedProjects)).toEqual(new Set([C1, C2]));

        // (c) One central update from the sidebar: the central version changes, both projects are restored and refreshed.
        const outcome = resultOf(await h.operate('sidebar', 'ops/update', { projectPath: C1, packageId: 'Newtonsoft.Json', version: '13.0.3' }).response);
        expect(outcome).toMatchObject({ kind: 'update', status: 'completed', edit: { ok: true }, restore: { ok: true }, affectedProjects: [C2] });
        const adds = h.dotnet.calls.filter(dotnetCalls.packageAdd('Newtonsoft.Json'));
        expect(adds).toHaveLength(1);
        expect(adds[0].args).not.toContain('--no-restore');
        expect(h.dotnet.count(dotnetCalls.restore())).toBe(2);
        expect(fs.readFileSync(props, 'utf8')).toContain('<PackageVersion Include="Newtonsoft.Json" Version="13.0.3" />');
        for (const project of [C1, C2]) {
            expect(fs.readFileSync(project, 'utf8')).not.toMatch(/Include="Newtonsoft\.Json"[^>]*Version=/);
        }
        await h.expectState({
            selectedProject: C1,
            projects: [C1, C2],
            installed: ['Newtonsoft.Json@13.0.3'],
            allProjects: { [C1]: ['Newtonsoft.Json@13.0.3'], [C2]: ['Newtonsoft.Json@13.0.3'] },
        });
        for (const webview of [sidebar, main]) {
            const events = webview.received.slice(marks.get(webview))
                .filter(message => message.kind === 'event' && message.type === 'resources/invalidated')
                .map(message => (message as unknown as { payload: { reason: string; keys: Array<{ key: string }> } }).payload)
                .filter(event => event.reason === 'operation');
            expect(events.length, `${webview.surface}: invalidations of the operation`).toBeGreaterThanOrEqual(1);
            expect(events.flatMap(event => event.keys.map(entry => entry.key))).toEqual(expect.arrayContaining([resourceKeys.installed(C1), resourceKeys.installed(C2)]));
        }

        // (d) The props watcher sees the operation's own edit, as in VS Code: nothing changes for either surface.
        h.files.writeProps(props, fs.readFileSync(props, 'utf8'));
        await h.advance(WATCHER_DEBOUNCE_MS);
        await h.expectState({
            selectedProject: C1,
            projects: [C1, C2],
            installed: ['Newtonsoft.Json@13.0.3'],
            allProjects: { [C1]: ['Newtonsoft.Json@13.0.3'], [C2]: ['Newtonsoft.Json@13.0.3'] },
        });

        // (e) ADR-007 on both surfaces.
        expectOneResponsePerRequest(sidebar);
        expectOneResponsePerRequest(main);
    });

    it('consolidate to the lower version in use: one ops/bulkUpdateAllProjects from the main panel downgrades the higher project, and both projects end authoritative at it (UX-P5.fix-18)', async () => {
        h = await createHarness({ tree: { 'A/A.csproj': projectXml(['Serilog', '3.1.0']), 'B/B.csproj': projectXml(['Serilog', '3.0.0']) }, selectedProject: 'A/A.csproj', evaluate: true });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const sidebar = await h.resolve('sidebar');
        const main = await h.resolve('main');
        h.showAllProjects('main');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.1.0'], allProjects: { [A]: ['Serilog@3.1.0'], [B]: ['Serilog@3.0.0'] } });
        const before = fs.readFileSync(B, 'utf8');
        const projectName = main.projects?.find(project => project.path === A)?.name;
        expect(projectName).toBeDefined();

        // The consolidation the webview sends (`consolidationUpdates`, R372): only the project above the target changes.
        const outcome = resultOf(await h.operate('main', 'ops/bulkUpdateAllProjects', { projectUpdates: [{ projectPath: A, projectName: projectName as string, packages: [{ id: 'Serilog', version: '3.0.0' }] }] }).response);
        expect(outcome).toMatchObject({ status: 'completed' });
        const adds = h.dotnet.calls.filter(dotnetCalls.packageAdd('Serilog'));
        expect(adds).toHaveLength(1);
        expect(adds[0].args).toEqual(expect.arrayContaining(['--version', '3.0.0', '--project', A]));
        expect(fs.readFileSync(A, 'utf8')).toContain('Include="Serilog" Version="3.0.0"');
        expect(fs.readFileSync(B, 'utf8')).toBe(before);

        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'], allProjects: { [A]: ['Serilog@3.0.0'], [B]: ['Serilog@3.0.0'] } });
        await h.settle(() => {
            for (const [path, entry] of main.allProjects) {
                expect('fidelity' in entry ? entry.fidelity : entry.error, `${path}: the main panel's fan-out`).toBe('authoritative');
            }
        });
        await h.selectProject('sidebar', B);
        await h.expectState({ selectedProject: B, projects: [A, B], installed: ['Serilog@3.0.0'] });
        expectOneResponsePerRequest(sidebar);
        expectOneResponsePerRequest(main);
    });

    it('sidebar: uninstall then watcher invalidation converges', async () => {
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj' });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const sidebar = await h.resolve('sidebar');
        const main = await h.resolve('main');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });
        const marks = new Map([sidebar, main].map(webview => [webview, webview.received.length]));

        // The sidebar uninstalls. The reference is out of the project file; the restore after it is still running.
        const restore = h.dotnet.hold(dotnetCalls.restore());
        const request = h.operate('sidebar', 'ops/remove', { projectPath: A, packageId: 'Serilog' });
        await h.settle(() => expect(restore.seen).toBe(1));
        expect(fs.readFileSync(A, 'utf8')).not.toContain('Serilog');
        // The row's spinner: the request was told at once that its operation is in the queue.
        expect(sidebar.chunksFor<'ops/remove'>(request.id)[0]).toMatchObject({ status: 'queued' });

        // The project-file watcher sees the edit the operation made, as it does in VS Code, and its debounce runs out.
        h.files.writeProject(A, fs.readFileSync(A, 'utf8'));
        await h.advance(WATCHER_DEBOUNCE_MS);
        restore.release();
        const outcome = resultOf(await request.response);
        expect(outcome).toMatchObject({ kind: 'remove', status: 'completed', projectPath: A, packageId: 'Serilog' });
        await h.advance(WATCHER_DEBOUNCE_MS);

        // Two invalidations reach both surfaces, the operation's and the watcher's, in whichever order; both
        // surfaces end with the same empty list, and it is the list of the generation the last event listed.
        await h.expectState({ selectedProject: A, projects: [A, B], installed: [] });
        expect(h.dotnet.count(dotnetCalls.packageRemove('Serilog'))).toBe(1);
        for (const webview of [sidebar, main]) {
            const since = webview.received.slice(marks.get(webview));
            const events = since.filter(message => message.kind === 'event' && message.type === 'resources/invalidated').map(message => (message as unknown as { payload: { reason: string; keys: Array<{ key: string; generation: number }> } }).payload);
            expect(new Set(events.map(event => event.reason)), `${webview.surface}: reasons of the invalidations`).toEqual(new Set(['operation', 'file-watcher']));
            expect(webview.completed().map(statusOf), `${webview.surface}: outcomes announced`).toEqual(['completed']);
            expect(webview.installed?.packages, `${webview.surface}: the list that is shown`).toEqual([]);
            const listed = events.flatMap(event => event.keys).filter(entry => entry.key === resourceKeys.installed(A)).at(-1)?.generation;
            const applied = webview.received[webview.installedHistory.at(-1)!.receivedAt] as ResponseEnvelope<'installed/get'> & { ok: true };
            expect(applied.generation, `${webview.surface}: generation of the list that is shown`).toBe(listed);
            // Whatever was answered for an earlier generation was not shown after a newer one (R4, R7).
            expect(webview.installedHistory.map(entry => entry.result.packages.length).slice(-1)).toEqual([0]);
            expectOneResponsePerRequest(webview);
        }
        expect(h.services.queue.isBusy).toBe(false);
    });

    it('X7: a save while the list is authoritative streams the provisional list to both surfaces, and each keeps the evaluated list until the answer', async () => {
        h = await createHarness({ tree: { 'A/A.csproj': projectXml(['Serilog', '3.0.0'], ['Moq', '4.20.0']) }, selectedProject: 'A/A.csproj', evaluate: true });
        const A = h.path('A/A.csproj');
        const sidebar = await h.resolve('sidebar');
        const main = await h.resolve('main');
        await h.expectState({ selectedProject: A, projects: [A], installed: ['Serilog@3.0.0', 'Moq@4.20.0'] });
        for (const webview of [sidebar, main]) {
            expect(webview.installed?.fidelity, `${webview.surface}: before the save`).toBe('authoritative');
        }
        const marks = new Map([sidebar, main].map(webview => [webview, webview.received.length]));

        // A save: Serilog moves to 3.1.0 and Moq leaves the file; the evaluation of the new revision is held.
        const evaluation = h.dotnet.hold(dotnetCalls.msbuild(A));
        h.files.writeProject(A, projectXml(['Serilog', '3.1.0']));
        await h.advance(WATCHER_DEBOUNCE_MS);
        await h.settle(() => expect(evaluation.seen).toBe(1));
        // Both surfaces asked on the same invalidation: each request carries the provisional chunk once, live or replayed (ADR-009 d.3).
        await h.settle(() => {
            for (const webview of [sidebar, main]) {
                expect(webview.chunksFor<'installed/get'>(webview.latestId('installed') as string), `${webview.surface}: chunks of its latest request`).toHaveLength(1);
            }
        });
        for (const webview of [sidebar, main]) {
            const chunks = webview.chunksFor<'installed/get'>(webview.latestId('installed') as string);
            expect(chunks, `${webview.surface}: its chunk`).toEqual([{ kind: 'provisional', result: expect.objectContaining({ projectPath: A, fidelity: 'provisional' }) }]);
            expect(packagesOf(chunks[0].result), `${webview.surface}: the provisional rows`).toEqual(['Serilog@3.1.0']);
        }
        for (const webview of [sidebar, main]) {
            expect(packagesOf(webview.installed), `${webview.surface}: the list shown while the evaluation runs`).toEqual(['Serilog@3.0.0', 'Moq@4.20.0']);
            expect(webview.installed?.fidelity).toBe('authoritative');
            expect(webview.pending(), `${webview.surface}: its request is unanswered`).toContain(webview.latestId('installed'));
        }

        evaluation.release();
        await h.expectState({ selectedProject: A, projects: [A], installed: ['Serilog@3.1.0'] });
        expect(h.dotnet.count(dotnetCalls.msbuild(A))).toBe(2);
        for (const webview of [sidebar, main]) {
            expect(webview.installed?.fidelity, `${webview.surface}: after the answer`).toBe('authoritative');
            const since = webview.received.slice(marks.get(webview));
            const events = since.filter(message => message.kind === 'event' && message.type === 'resources/invalidated').map(message => (message as unknown as { payload: { keys: Array<{ key: string; generation: number }> } }).payload);
            const listed = events.flatMap(event => event.keys).filter(entry => entry.key === resourceKeys.installed(A)).at(-1)?.generation;
            const applied = webview.received[webview.installedHistory.at(-1)!.receivedAt] as ResponseEnvelope<'installed/get'> & { ok: true };
            expect(applied.generation, `${webview.surface}: generation of the list that is shown`).toBe(listed);
            expectOneResponsePerRequest(webview);
        }
    });

    it('a surface that joins a running computation gets its provisional rows (UX-P5.0a, ADR-009 d.3)', async () => {
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj', evaluate: true });
        const A = h.path('A/A.csproj');
        const main = await h.resolve('main');
        await h.expectState({ selectedProject: A, projects: [A, h.path('B/B.csproj')], installed: ['Serilog@3.0.0'] });

        // The recomputation stalls at the walk of A's config chain; its provisional chunk goes out before it.
        const walk = h.dotnet.hold(dotnetCalls.configPaths(path.dirname(A)));
        const refreshing = h.request('main', 'refresh/all', {});
        await h.settle(() => expect(walk.seen).toBe(1));
        await h.settle(() => expect(main.chunksFor<'installed/get'>(main.latestId('installed') as string), 'main: the chunk of its request').toHaveLength(1));

        // A surface that arrives now joins the running computation and gets the chunk it already streamed.
        const sidebar = await h.resolve('sidebar');
        await h.settle(() => {
            const id = sidebar.latestId('installed') as string;
            const chunks = sidebar.chunksFor<'installed/get'>(id);
            expect(chunks, 'sidebar: its chunk').toEqual([{ kind: 'provisional', result: expect.objectContaining({ projectPath: A, fidelity: 'provisional' }) }]);
            expect(packagesOf(chunks[0].result), 'sidebar: the provisional rows').toEqual(['Serilog@3.0.0']);
            expect(sidebar.pending(), 'sidebar: its request is unanswered').toContain(id);
        });

        walk.release();
        expect((await refreshing.response).ok, 'refresh/all from main').toBe(true);
        await h.expectState({ selectedProject: A, projects: [A, h.path('B/B.csproj')], installed: ['Serilog@3.0.0'] });
        for (const webview of [main, sidebar]) {
            expect(webview.installed?.fidelity, `${webview.surface}: after the answer`).toBe('authoritative');
            expectOneResponsePerRequest(webview);
        }
        expect(walk.seen).toBe(1);
    });

    it('N73: an installed computation that read the project file before a write-back is not shown as current', async () => {
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj' });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const sidebar = await h.resolve('sidebar');
        const main = await h.resolve('main');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });
        const marks = new Map([sidebar, main].map(webview => [webview, webview.received.length]));

        // The sidebar uninstalls; the restore after the edit is held, the reference is already out of the file.
        const restore = h.dotnet.hold(dotnetCalls.restore());
        const request = h.operate('sidebar', 'ops/remove', { projectPath: A, packageId: 'Serilog' });
        await h.settle(() => expect(restore.seen).toBe(1));
        expect(fs.readFileSync(A, 'utf8')).not.toContain('Serilog');

        // The operation's invalidation starts a computation that reads the file without Serilog and then waits at
        // the walk of the config chain (every recomputation walks it again; measured before this test was written).
        const walk = h.dotnet.hold(dotnetCalls.configPaths(path.dirname(A)));
        restore.release();
        expect(resultOf(await request.response)).toMatchObject({ kind: 'remove', status: 'completed' });
        await h.settle(() => expect(walk.seen).toBe(1));
        // Real reads finish within a few turns; a read that came later would see the write-back and only weaken
        // the race, never fail the scenario.
        await turns(50);

        // The project file is written back with Serilog, and the watcher's invalidation follows; then the walk goes on.
        h.files.writeProject(A, projectXml(['Serilog', '3.0.0']));
        await h.advance(WATCHER_DEBOUNCE_MS);
        walk.release();
        await h.advance(WATCHER_DEBOUNCE_MS);

        // Both surfaces show the list on disk, of the generation the last invalidation listed for it.
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });
        for (const webview of [sidebar, main]) {
            const since = webview.received.slice(marks.get(webview));
            const events = since.filter(message => message.kind === 'event' && message.type === 'resources/invalidated').map(message => (message as unknown as { payload: { keys: Array<{ key: string; generation: number }> } }).payload);
            const listed = events.flatMap(event => event.keys).filter(entry => entry.key === resourceKeys.installed(A)).at(-1)?.generation;
            const applied = webview.received[webview.installedHistory.at(-1)!.receivedAt] as ResponseEnvelope<'installed/get'> & { ok: true };
            expect(applied.generation, `${webview.surface}: generation of the list that is shown`).toBe(listed);
            expect(webview.installed?.packages.map(row => row.id), `${webview.surface}: the list that is shown`).toEqual(['Serilog']);
            expectOneResponsePerRequest(webview);
        }
        expect(h.services.queue.isBusy).toBe(false);
    });

    it('bulk remove partial failure reconciles: the failed package stays, the others go, both surfaces show the list on disk', async () => {
        h = await createHarness({
            tree: {
                'A/A.csproj': projectXml(['Serilog', '3.0.0'], ['Moq', '4.20.0'], ['Newtonsoft.Json', '13.0.1']),
                'B/B.csproj': projectXml(['Newtonsoft.Json', '13.0.1']),
            },
            selectedProject: 'A/A.csproj',
        });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const sidebar = await h.resolve('sidebar');
        const main = await h.resolve('main');
        const original = ['Serilog@3.0.0', 'Moq@4.20.0', 'Newtonsoft.Json@13.0.1'];
        await h.expectState({ selectedProject: A, projects: [A, B], installed: original });

        // Moq's removal fails, with a credential in its error output; the restore after the edits is held.
        const failing = h.dotnet.fail(dotnetCalls.packageRemove('Moq'), { code: 1, stderr: 'error: Moq could not be removed (https://user:secret@feed.example/v3/index.json)' });
        const restore = h.dotnet.hold(dotnetCalls.restore());
        const marks = new Map([sidebar, main].map(webview => [webview, webview.received.length]));
        const request = h.operate('main', 'ops/bulkRemove', { projectPath: A, packages: ['Serilog', 'Moq', 'Newtonsoft.Json'] });
        await h.settle(() => expect(restore.seen).toBe(1));

        const chunks = main.chunksFor<'ops/bulkRemove'>(request.id);
        expect(chunks[0]).toMatchObject({ status: 'queued' });
        const running = chunks.filter(chunk => chunk.status === 'running' && chunk.kind === 'remove' && chunk.packageIds?.length === 3);
        expect(running).toHaveLength(1);
        expect(running[0].projectPaths).toEqual([A]);
        expect(new Set(running[0].packageIds)).toEqual(new Set(['Serilog', 'Moq', 'Newtonsoft.Json']));
        expect(chunks.some(chunk => chunk.status === 'restoring')).toBe(true);
        // The other two are out of the file; Moq is still in it.
        const onDisk = fs.readFileSync(A, 'utf8');
        expect(onDisk).not.toContain('Serilog');
        expect(onDisk).not.toContain('Newtonsoft.Json');
        expect(onDisk).toContain('Moq');
        // Nothing optimistic: both surfaces still show the list they were given (interaction model §4).
        expect(packagesOf(main.installed)).toEqual(original);
        expect(packagesOf(sidebar.installed)).toEqual(original);

        restore.release();
        const outcome = resultOf(await request.response);
        expect(outcome.status).toBe('partial');
        expect(outcome.opId).toMatch(UUID);
        const results = [...outcome.results].sort((a, b) => (a.packageId ?? '').localeCompare(b.packageId ?? ''));
        // Sorted: without an assets file the workflow keeps no order of its own for the three removals.
        expect(results.map(result => [result.packageId, result.kind, result.status])).toEqual([
            ['Moq', 'remove', 'failed'],
            ['Newtonsoft.Json', 'remove', 'completed'],
            ['Serilog', 'remove', 'completed'],
        ]);
        const moq = results[0];
        expect(moq.edit?.ok).toBe(false);
        expect(moq.message).toContain('Moq');
        expect(moq.message).not.toContain('secret');
        expect(JSON.stringify(outcome)).not.toContain('secret');
        expect(outcome.restores).toEqual([{ projectPath: A, ok: true }]);

        // Reconciled from the host's list, which is what is on disk, on both surfaces.
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Moq@4.20.0'] });
        for (const webview of [sidebar, main]) {
            expect(webview.completed().filter(entry => entry.opId === outcome.opId).map(statusOf), `${webview.surface}: the outcome announced`).toEqual(['partial']);
            const since = webview.received.slice(marks.get(webview));
            const events = since.filter(message => message.kind === 'event' && message.type === 'resources/invalidated')
                .map(message => (message as unknown as { payload: { reason: string; scope: unknown; keys: Array<{ key: string }> } }).payload);
            // The host invalidates the project and the metadata of the packages whose edit succeeded
            // (`invalidateAfter`); the coordinator folds both into one event that names A and those two, never Moq.
            const operation = events.find(event => event.reason === 'operation' && event.keys.some(entry => entry.key === resourceKeys.installed(A)));
            expect(operation, `${webview.surface}: the operation's invalidation in ${JSON.stringify(events.map(event => [event.reason, event.scope]))}`).toBeDefined();
            const scope = operation?.scope as { projectPaths?: string[]; packageIds?: string[] };
            expect(scope.projectPaths).toEqual([A]);
            expect(new Set(scope.packageIds)).toEqual(new Set(['Serilog', 'Newtonsoft.Json']));
            expectOneResponsePerRequest(webview);
        }
        expect(h.dotnet.count(dotnetCalls.packageRemove())).toBe(3);
        // One restore for the project after all edits, not one per edit.
        expect(h.dotnet.count(dotnetCalls.restore())).toBe(1);

        // Once the cause is gone, the package that stayed can be removed, from the other surface.
        failing();
        const again = resultOf(await h.operate('sidebar', 'ops/bulkRemove', { projectPath: A, packages: ['Moq'] }).response);
        expect(again.status).toBe('completed');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: [] });
        expect(h.dotnet.count(dotnetCalls.restore())).toBe(2);
    });

    it('generation on responses: every resource response carries the generation the latest invalidation lists for its key, on both surfaces', async () => {
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj' });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const surfaces = [await h.resolve('sidebar'), await h.resolve('main')];
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });
        const generations = (webview: FakeWebview, type: RequestType, from = 0): Array<number | undefined> => webview.received
            .slice(from)
            .filter((message): message is ResponseEnvelope & { ok: true } => message.kind === 'response' && message.ok && message.type === type)
            .map(message => message.generation);

        // One computation per key for both surfaces, so one generation: both show results of the same number.
        const installedBefore = surfaces.flatMap(webview => generations(webview, 'installed/get'));
        const projectsBefore = surfaces.flatMap(webview => generations(webview, 'projects/list'));
        expect(installedBefore).toEqual([1, 1]);
        expect(projectsBefore).toEqual([1, 1]);

        const marks = surfaces.map(webview => webview.received.length);
        await h.refresh('main');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });
        for (const name of ['sidebar', 'main'] as const) {
            await h.request(name, 'projects/list', {}).response;
        }

        surfaces.forEach((webview, index) => {
            const event = webview.events('resources/invalidated').at(-1);
            const listed = new Map(event?.keys.map(entry => [entry.key, entry.generation]));
            expect(listed.get(resourceKeys.installed(A)), `${webview.surface}: generation listed for the installed packages`).toBe(2);
            expect(listed.get(resourceKeys.projects()), `${webview.surface}: generation listed for the projects`).toBe(2);
            // What the host answers after the event is of exactly the generation the event listed: a webview
            // that compares the two (ADR-008) keeps every one of these and would drop anything older.
            const installedAfter = generations(webview, 'installed/get', marks[index]);
            expect(installedAfter.length, `${webview.surface}: installed/get responses after the refresh`).toBeGreaterThan(0);
            expect(new Set(installedAfter)).toEqual(new Set([listed.get(resourceKeys.installed(A))]));
            expect(new Set(generations(webview, 'projects/list', marks[index]))).toEqual(new Set([listed.get(resourceKeys.projects())]));
            expect(webview.discarded).toEqual([]);
            expectOneResponsePerRequest(webview);
        });
    });

    it('an ok edit is announced before its invalidation is listed, in one event that names the project\'s installed and updates keys; a failed edit lists nothing (X31)', async () => {
        const feed = createFakeFeed();
        feed.publish('Serilog', ['3.0.0', '3.1.0']);
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj', feed });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const main = await h.resolve('main');
        await h.resolve('sidebar');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });
        await h.checkUpdates('main').response;
        await h.settle();

        // The order a surface reads (UX-P4.8c): the outcome, then the operation's listing, which names both lists of the project.
        const mark = main.received.length;
        resultOf(await h.operate('sidebar', 'ops/update', { projectPath: A, packageId: 'Serilog', version: '3.1.0' }).response);
        await h.settle(() => expect(main.received.slice(mark).some(message => message.kind === 'event' && message.type === 'resources/invalidated')).toBe(true));
        const after = main.received.slice(mark).filter(message => message.kind === 'event' && (message.type === 'ops/completed' || message.type === 'resources/invalidated'));
        expect(after.map(message => message.kind === 'event' ? message.type : '').slice(0, 2)).toEqual(['ops/completed', 'resources/invalidated']);
        const listed = (after[1] as { payload: { keys: Array<{ key: string }> } }).payload.keys.map(entry => entry.key);
        expect(listed).toEqual(expect.arrayContaining([resourceKeys.installed(A), resourceKeys.updates(A, false)]));
        await h.settle();

        // A failed edit announces its outcome and lists nothing.
        const failing = h.dotnet.fail(dotnetCalls.packageRemove('Serilog'));
        const failedMark = main.received.length;
        const failed = resultOf(await h.operate('sidebar', 'ops/remove', { projectPath: A, packageId: 'Serilog' }).response);
        failing();
        expect(failed).toMatchObject({ status: 'failed', edit: { ok: false } });
        await h.settle(() => expect(main.events('ops/completed')).toContainEqual(expect.objectContaining({ opId: failed.opId })));
        await h.settle();
        expect(main.received.slice(failedMark).filter(message => message.kind === 'event' && message.type === 'resources/invalidated')).toEqual([]);
    });

    it('updates converge across surfaces', async () => {
        const feed = createFakeFeed();
        feed.publish('Serilog', ['3.0.0', '3.1.0']);
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj', feed });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const main = await h.resolve('main');
        const sidebar = await h.resolve('sidebar');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });
        const expected = { id: 'Serilog', installedVersion: '3.0.0', latestVersion: '3.1.0', sourceUrl: SHARED_FEED };

        const fromMain = resultOf(await h.checkUpdates('main').response);
        // The service-index probes of the health monitor are not reads of this resource; everything else is.
        const reads = () => feed.requests.filter(url => !url.endsWith('/v3/index.json')).length;
        const readsAfterMain = reads();
        const sidebarRequest = h.checkUpdates('sidebar');
        const fromSidebar = resultOf(await sidebarRequest.response);

        // One computation for two surfaces: the sidebar's identical request reached no feed.
        expect(reads()).toBe(readsAfterMain);
        for (const result of [fromMain, fromSidebar]) {
            expect(result.projectPath).toBe(A);
            expect(result.updates).toEqual([expect.objectContaining(expected)]);
            expect(result.sourcesUnavailable).toBeUndefined();
        }
        const generations = [main, sidebar].map(webview => (webview.received.filter(message => message.kind === 'response' && message.type === 'updates/get').at(-1) as { generation?: number }).generation);
        expect(generations[0]).toBeDefined();
        expect(generations[1]).toBe(generations[0]);

        // The sidebar updates; both surfaces ask again on the invalidation and show the new state.
        const outcome = resultOf(await h.operate('sidebar', 'ops/update', { projectPath: A, packageId: 'Serilog', version: '3.1.0' }).response);
        expect(outcome).toMatchObject({ kind: 'update', status: 'completed', projectPath: A, packageId: 'Serilog' });
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.1.0'] });
        await h.settle(() => {
            for (const webview of [main, sidebar]) {
                expect(webview.updates, webview.surface).toMatchObject({ projectPath: A, updates: [] });
            }
        });
        await h.settle();
        [main, sidebar].forEach(expectOneResponsePerRequest);
    });

    it('past the deadline at most eight registration leaves are in flight, and the reads it left behind answer the next ask (UX-P5.fix-13 a)', async () => {
        const feed = createFakeFeed({ holdLeaves: true });
        const packages = Array.from({ length: 24 }, (_, index) => ({ id: `Lib${index}`, version: '1.0.0' }));
        for (const pkg of packages) {
            feed.publish(pkg.id, [pkg.version]);
            feed.deprecate(pkg.id, pkg.version, ['Legacy']);
        }
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj', feed });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const main = await h.resolve('main');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });
        const leafRequests = (): string[] => feed.requests.filter(url => /\/registration\/[^/]+\/1\.0\.0\.json$/.test(url));

        const asked = h.request('main', 'transitive/metadata', { packages });
        let answered = false;
        void asked.response.then(() => { answered = true; });
        await h.settle(() => expect(feed.leaves.inFlight).toBe(8));
        await h.advance(5_001);
        for (let step = 0; step < 50 && !answered; step++) {
            await h.advance(1);
        }
        const first = resultOf(await asked.response).metadata;
        expect(first).toHaveLength(24);
        for (const lite of first) {
            expect(lite, lite.id).toEqual(expect.objectContaining({ authors: 'Harness', iconUrl: FAKE_ICON_DATA_URI }));
            expect(lite, lite.id).not.toHaveProperty('deprecation');
        }
        expect(feed.leaves.peak, 'leaves in flight at once').toBeLessThanOrEqual(8);

        // The reads left behind run on as slots free and fill the cache.
        feed.leaves.release();
        await h.settle(() => expect(leafRequests()).toHaveLength(24));
        await h.settle(() => expect(feed.leaves.inFlight).toBe(0));
        const second = resultOf(await h.request('main', 'transitive/metadata', { packages }).response).metadata;
        for (const lite of second) {
            expect(lite.deprecation, lite.id).toEqual({ reasons: ['Legacy'] });
        }
        expect(leafRequests(), 'no new leaf request for an id already answered').toHaveLength(24);
        expect(feed.leaves.peak).toBeLessThanOrEqual(8);
        await h.settle();
        expectOneResponsePerRequest(main);
    });

    it('a versions answer composed before the vulnerability data loaded is asked again once it has, never with an empty guess (UX-P5.fix-13 b)', async () => {
        const feed = createFakeFeed({ vulnerabilities: { Serilog: [{ severity: 2, url: 'https://advisories.example/GHSA-1', versions: '(, 3.1.0)' }] } });
        feed.publish('Serilog', ['3.0.0', '3.1.0']);
        feed.publish('Newtonsoft.Json', ['13.0.1']);
        feed.vulnerabilityPage = 'fail';
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj', feed });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const main = await h.resolve('main');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });
        await h.settle();
        const harness = h;
        const versionsOf = async (packageId: string) => resultOf(await harness.request('main', 'package/versions', { packageId, includePrerelease: false }).response);
        const invalidations = () => main.events('resources/invalidated');

        // Before the data set: no vulnerableVersions at all (unknown), never [].
        expect(await versionsOf('Serilog')).not.toHaveProperty('vulnerableVersions');

        // A load read in part stores nothing and invalidates nothing.
        const before = invalidations().length;
        const failed = resultOf(await h.request('main', 'package/metadata', { packageId: 'Serilog', version: '3.0.0' }).response);
        expect(failed.metadata).not.toHaveProperty('vulnerabilities');
        await h.advance(0);
        expect(invalidations()).toHaveLength(before);
        expect(await versionsOf('Serilog')).not.toHaveProperty('vulnerableVersions');

        // A complete load: the waiting metadata answer goes out first, then one invalidation of the waiting id.
        feed.vulnerabilityPage = 'hold';
        const asked = h.request('main', 'package/metadata', { packageId: 'Serilog', version: '3.0.0' });
        await h.settle(() => expect(feed.requests.filter(url => url.endsWith('/vulnerability/base.json')).length).toBeGreaterThanOrEqual(2));
        feed.vulnerabilityPage = 'answer';
        feed.releaseVulnerabilityPage();
        const answered = await asked.response;
        expect(answered.ok).toBe(true);
        const answeredAt = main.received.indexOf(answered as never);
        expect(invalidations(), 'no event before the macrotask').toHaveLength(before);
        await h.advance(0);
        const events = invalidations().slice(before);
        expect(events).toHaveLength(1);
        expect(events[0].scope).toEqual({ kind: 'metadata', packageIds: ['serilog'] });
        expect(events[0].reason).toBe('source-changed');
        expect(events[0].keys.map(entry => entry.key).filter(key => key.startsWith('versions:serilog|')).length, 'a versions:serilog| key').toBeGreaterThan(0);
        const eventAt = main.received.findIndex((message, index) => index > answeredAt && message.kind === 'event' && message.type === 'resources/invalidated');
        expect(eventAt, 'the event follows the metadata answer').toBeGreaterThan(answeredAt);

        // Asked again, the versions carry the covered ones; an uncovered id has none, and nothing more is published.
        expect((await versionsOf('Serilog')).vulnerableVersions).toEqual(['3.0.0']);
        expect((await versionsOf('Newtonsoft.Json')).vulnerableVersions).toEqual([]);
        await h.advance(0);
        await h.settle();
        expect(invalidations().slice(before)).toHaveLength(1);
        expectOneResponsePerRequest(main);
    });

    it('enrichment reaches both surfaces: updates/get and transitive/metadata carry authors, Verified and the icon the feed serves (TF7)', async () => {
        const feed = createFakeFeed();
        feed.publish('Serilog', ['3.0.0', '3.1.0']);
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj', feed });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const main = await h.resolve('main');
        const sidebar = await h.resolve('sidebar');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });

        for (const name of ['main', 'sidebar'] as const) {
            const { updates } = resultOf(await h.checkUpdates(name).response);
            expect(updates, name).toEqual([expect.objectContaining({ id: 'Serilog', latestVersion: '3.1.0', authors: 'Harness', verified: true, iconUrl: FAKE_ICON_DATA_URI })]);
            const [lite] = resultOf(await h.request(name, 'transitive/metadata', { packages: [{ id: 'Serilog', version: '3.0.0' }] }).response).metadata;
            expect(lite, name).toEqual(expect.objectContaining({ id: 'Serilog', version: '3.0.0', authors: 'Harness', description: 'Serilog package', verified: true, iconUrl: FAKE_ICON_DATA_URI }));
            // The fake index has no VulnerabilityInfo resource: no source offers the data, so the vulnerabilities are unknown and stay absent (UX-P5.1a; ADR-009 d.1, D38; it was none under P4.8 Q6).
            expect(lite, name).not.toHaveProperty('vulnerabilities');
        }
        await h.settle();
        [main, sidebar].forEach(expectOneResponsePerRequest);
    });

    it('browse rows render before enrichment: one found chunk while the icons are held, then one metadata chunk and the same rows (UX-P5.9a)', async () => {
        const feed = createFakeFeed({ textQuery: true, holdIcons: true });
        feed.publish('Contoso.Json', ['1.0.0', '2.0.0']);
        feed.publish('Contoso.Json.Extra', ['1.1.0']);
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj', feed });
        const main = await h.resolve('main');
        const heldBefore = feed.icons.held;

        const request = h.request('main', 'search/query', { query: 'contoso', includePrerelease: false });
        await h.settle(() => expect(feed.icons.held, 'an icon request of the searched rows is held').toBeGreaterThan(heldBefore));

        const found = main.chunksFor<'search/query'>(request.id);
        expect(found).toEqual([{ kind: 'found', results: [expect.objectContaining({ id: 'Contoso.Json', version: '2.0.0' }), expect.objectContaining({ id: 'Contoso.Json.Extra', version: '1.1.0' })] }]);
        expect(main.responsesFor(request.id)).toEqual([]);
        // The rows carry verified, authors and description: no lookup is asked for them (X23).
        expect(feed.requests.filter(url => /packageid(:|%3A)contoso/i.test(url))).toEqual([]);

        feed.icons.release();
        const { results } = resultOf(await request.response);
        const chunks = main.chunksFor<'search/query'>(request.id);
        expect(chunks.map(chunk => chunk.kind)).toEqual(['found', 'metadata']);
        const rows = (found[0] as { results: Array<{ id: string; version: string }> }).results;
        expect(results.map(row => [row.id, row.version])).toEqual(rows.map(row => [row.id, row.version]));
        // A described row is enriched with `lookup: false` and reaches the answer with its own facts, through the host (UX-P5.fix-46).
        expect(results.map(row => ({ id: row.id, verified: row.verified, authors: row.authors, description: row.description }))).toEqual([
            { id: 'Contoso.Json', verified: true, authors: 'Harness', description: 'Contoso.Json package' },
            { id: 'Contoso.Json.Extra', verified: true, authors: 'Harness', description: 'Contoso.Json.Extra package' },
        ]);
        const metadata = chunks.find(chunk => chunk.kind === 'metadata');
        const packages = metadata?.kind === 'metadata' ? metadata.packages : [];
        expect(packages.map(entry => entry.id)).toEqual(['Contoso.Json', 'Contoso.Json.Extra']);
        for (const entry of packages) {
            expect(entry, String(entry.id)).not.toHaveProperty('verified');
            expect(entry, String(entry.id)).not.toHaveProperty('authors');
            expect(entry, String(entry.id)).not.toHaveProperty('description');
        }
        await h.settle();
        expectOneResponsePerRequest(main);
    });

    it('prerelease toggle re-checks updates', async () => {
        const feed = createFakeFeed();
        feed.publish('Serilog', ['3.0.0', '3.1.0', '4.0.0-beta.1']);
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj', feed });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const main = await h.resolve('main');
        const sidebar = await h.resolve('sidebar');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });
        const latestOf = (webview: FakeWebview) => webview.updates?.updates.map(update => `${update.id}@${update.latestVersion}`);
        const asked = (webview: FakeWebview) => webview.sent
            .filter(message => message.kind === 'request' && message.type === 'updates/get')
            .map(message => (message as { payload: { includePrerelease: boolean } }).payload.includePrerelease);

        for (const webview of [main, sidebar]) {
            await h.checkUpdates(webview.surface).response;
            expect(latestOf(webview), webview.surface).toEqual(['Serilog@3.1.0']);
        }

        // The sidebar turns prerelease on; both surfaces apply the snapshot and ask again under the new flag.
        const on = await h.toggle('sidebar', 'includePrerelease');
        expect(on.includePrerelease).toBe(true);
        await h.settle(() => {
            for (const webview of [main, sidebar]) {
                expect(latestOf(webview), webview.surface).toEqual(['Serilog@4.0.0-beta.1']);
                expect(asked(webview), webview.surface).toEqual([false, true]);
            }
        });

        // Back off: the stable answer is current again, with no third request per surface beyond the toggle.
        await h.toggle('main', 'includePrerelease');
        await h.settle(() => {
            for (const webview of [main, sidebar]) {
                expect(latestOf(webview), webview.surface).toEqual(['Serilog@3.1.0']);
                expect(asked(webview), webview.surface).toEqual([false, true, false]);
            }
        });
        await h.settle();
        [main, sidebar].forEach(expectOneResponsePerRequest);
    });

    it('restore toggle in header syncs with sidebar', async () => {
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj' });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        const main = await h.resolve('main');
        const sidebar = await h.resolve('sidebar');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });

        // The header's checkbox: the host applies it, both surfaces show it, and the sidebar's shield follows.
        const off = await h.toggle('main', 'restoreEnabled');
        expect(off.restoreEnabled).toBe(false);
        await h.settle(() => {
            for (const webview of [main, sidebar]) {
                expect(webview.session?.restoreEnabled, webview.surface).toBe(false);
            }
        });
        expect(vi.mocked(mockCommands.executeCommand).mock.calls).toContainEqual(['setContext', 'nuiget.restoreEnabled', false]);

        // It governs an operation started from the sidebar: no restore runs after the edit.
        const outcome = resultOf(await h.operate('sidebar', 'ops/remove', { projectPath: A, packageId: 'Serilog' }).response);
        expect(outcome.status).toBe('completed');
        expect(h.dotnet.count(dotnetCalls.restore())).toBe(0);

        // The sidebar turns it back on; the header shows it.
        await h.toggle('sidebar', 'restoreEnabled');
        await h.settle(() => expect(main.session?.restoreEnabled).toBe(true));
        await h.settle();
        [main, sidebar].forEach(expectOneResponsePerRequest);
    });

    it('a project with no package answers an empty update list while its one source is down; a project with a package says the source could not be checked (UX-P3.fix-23)', async () => {
        const feed = createFakeFeed();
        feed.publish('Serilog', ['3.0.0', '3.1.0']);
        h = await createHarness({ tree: { 'A/A.csproj': projectXml(['Serilog', '3.0.0']), 'E/E.csproj': projectXml() }, selectedProject: 'E/E.csproj', feed, evaluate: true });
        const [A, E] = [h.path('A/A.csproj'), h.path('E/E.csproj')];
        await h.resolve('main');
        await h.expectState({ selectedProject: E, projects: [A, E], installed: [] });
        feed.down = true;
        const first = resultOf(await h.checkUpdates('main').response);
        expect(first).toMatchObject({ projectPath: E, updates: [] });
        expect(first.sourcesUnavailable).not.toBe(true);
        feed.down = false;
        await h.settle();
        const second = resultOf(await h.checkUpdates('main').response);
        expect(second).toMatchObject({ projectPath: E, updates: [] });
        expect(second.sourcesUnavailable).not.toBe(true);
        // The banner stays where a row may be missing: the project with a package, its source down.
        feed.down = true;
        await h.selectProject('main', A);
        await h.expectState({ selectedProject: A, projects: [A, E], installed: ['Serilog@3.0.0'] });
        const withPackage = resultOf(await h.checkUpdates('main').response);
        expect(withPackage).toMatchObject({ projectPath: A, updates: [], sourcesUnavailable: true });
        await h.settle();
    });

    it('sources unreachable shows banner not empty', async () => {
        const feed = createFakeFeed();
        feed.down = true;
        h = await createHarness({ tree: TWO_PROJECTS, selectedProject: 'A/A.csproj', feed });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        // The first walk of A's config chain registers the feed context and starts the probe: both surfaces exist first.
        const walk = h.dotnet.hold(dotnetCalls.configPaths(path.dirname(A)));
        const main = await h.resolve('main');
        const sidebar = await h.resolve('sidebar');
        await h.settle(() => expect(walk.seen).toBeGreaterThanOrEqual(1));
        walk.release();
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });

        for (const webview of [main, sidebar]) {
            await h.settle(() => expect(webview.health.at(-1), webview.surface).toEqual([expect.objectContaining({ url: SHARED_FEED })]));
            const listed = resultOf(await h.request(webview.surface, 'sources/list', {}).response);
            expect(listed.failed, webview.surface).toEqual([expect.objectContaining({ url: SHARED_FEED })]);
            // An unreachable source is a banner over the list, never an empty list: an ok response with the flag.
            const updates = resultOf(await h.checkUpdates(webview.surface).response);
            expect(updates).toEqual({ projectPath: A, updates: [], sourcesUnavailable: true });
        }

        // The feed comes back with a newer Serilog; a refresh resets the health and both surfaces hear of it.
        feed.down = false;
        feed.publish('Serilog', ['3.0.0', '3.1.0']);
        await h.refresh('main');
        for (const webview of [main, sidebar]) {
            await h.settle(() => expect(webview.health.at(-1), webview.surface).toEqual([]));
            const updates = resultOf(await h.checkUpdates(webview.surface).response);
            expect(updates.updates).toEqual([expect.objectContaining({ id: 'Serilog', latestVersion: '3.1.0', sourceUrl: SHARED_FEED })]);
            expect(updates.sourcesUnavailable).toBeUndefined();
        }
        await h.settle();
        [main, sidebar].forEach(expectOneResponsePerRequest);
    });

    it('package/sourceMapping through the real host and Catalog: a mapped pattern, a pattern on no enabled source, and an unmapped project (UX-P6.fix-3)', async () => {
        // A's config chain is one nuget.config with a package source mapping; B has no config file. The two enabled sources of A are
        // listed as "Feed 1" (private) and "Feed 2" (shared), the names the mapping keys on; "Feed 3" is mapped but not enabled.
        h = await createHarness({
            tree: {
                ...TWO_PROJECTS,
                'A/nuget.config': [
                    '<?xml version="1.0" encoding="utf-8"?>',
                    '<configuration>',
                    '  <packageSources>',
                    `    <add key="Feed 1" value="${PRIVATE_FEED}" />`,
                    `    <add key="Feed 2" value="${SHARED_FEED}" />`,
                    '  </packageSources>',
                    '  <packageSourceMapping>',
                    '    <packageSource key="Feed 1"><package pattern="Contoso.*" /></packageSource>',
                    '    <packageSource key="Feed 2"><package pattern="*" /></packageSource>',
                    '    <packageSource key="Feed 3"><package pattern="Fabrikam.*" /></packageSource>',
                    '  </packageSourceMapping>',
                    '</configuration>',
                    '',
                ].join('\n'),
            },
            selectedProject: 'A/A.csproj',
            sources: { A: [PRIVATE_FEED, SHARED_FEED] },
        });
        const [A, B] = [h.path('A/A.csproj'), h.path('B/B.csproj')];
        // `dotnet nuget config paths` names A's file; set before any surface walks the chain, which is cached per directory.
        h.dotnet.fail(dotnetCalls.configPaths(path.dirname(A)), { code: 0, stdout: `${h.path('A/nuget.config')}\n` });
        const main = await h.resolve('main');
        await h.expectState({ selectedProject: A, projects: [A, B], installed: ['Serilog@3.0.0'] });
        const mappingOf = async (packageId: string, projectPath: string) => resultOf(await h!.request('main', 'package/sourceMapping', { packageId, projectPath }).response).mapping;

        // The more specific pattern wins (NuGet's rule): Contoso.* reaches the private feed alone.
        expect(await mappingOf('Contoso.Core', A)).toEqual({ mapped: true, pattern: 'Contoso.*', sources: [{ name: 'Feed 1', url: PRIVATE_FEED }] });
        // Every other id falls under `*`: the shared feed alone.
        expect(await mappingOf('Serilog', A)).toEqual({ mapped: true, pattern: '*', sources: [{ name: 'Feed 2', url: SHARED_FEED }] });
        // A pattern whose source is not enabled leaves the package no source; the pattern is still named.
        expect(await mappingOf('Fabrikam.Lib', A)).toEqual({ mapped: true, pattern: 'Fabrikam.*', sources: [] });
        // No config file in B's chain: not mapped, every enabled source allowed.
        expect(await mappingOf('Serilog', B)).toEqual({ mapped: false, sources: [{ name: expect.any(String), url: SHARED_FEED }] });

        // A's answers came from its config chain, read through `dotnet nuget config paths`.
        expect(h.dotnet.count(dotnetCalls.configPaths(path.dirname(A)))).toBeGreaterThanOrEqual(1);
        await h.settle();
        expectOneResponsePerRequest(main);
    });
});

describe('fake webview model', () => {
    it('rule 7: a response below the generation an invalidation listed for its key is recorded and not applied', () => {
        const projectPath = '/w/App/App.csproj';
        const resultWith = (id: string): InstalledResult => ({ projectPath, fidelity: 'provisional', isCpm: false, packages: [{ id, version: '1.0.0', versionType: 'standard', declaration: 'project' }] });
        const webview = new FakeWebview('main');
        webview.onDidReceiveMessage(() => undefined);

        const first = webview.request('installed/get', { projectPath });
        void webview.postMessage(makeOk(first.id, 'installed/get', resultWith('Old'), 1));
        expect(packagesOf(webview.installed)).toEqual(['Old@1.0.0']);

        // An invalidation lists generation 3 for the key. No session is applied, so the model asks for nothing itself.
        void webview.postMessage(makeEvent('resources/invalidated', { scope: { kind: 'workspace' }, reason: 'manual-refresh', generation: 9, keys: [{ key: resourceKeys.installed(projectPath), generation: 3 }] }));
        const late = webview.request('installed/get', { projectPath });
        void webview.postMessage(makeOk(late.id, 'installed/get', resultWith('Late'), 2));
        expect(packagesOf(webview.installed)).toEqual(['Old@1.0.0']);
        expect(webview.discarded).toEqual([late.id]);
        expect(webview.responsesFor(late.id)).toHaveLength(1);

        // A result of the listed generation is applied; the event's own `generation` (9) is a sequence number and plays no part.
        const current = webview.request('installed/get', { projectPath });
        void webview.postMessage(makeOk(current.id, 'installed/get', resultWith('New'), 3));
        expect(packagesOf(webview.installed)).toEqual(['New@1.0.0']);
        expect(webview.discarded).toEqual([late.id]);
    });
});
