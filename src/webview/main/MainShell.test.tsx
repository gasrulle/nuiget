import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import type React from 'react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { describe, expect, it, vi } from 'vitest';
import { ALL_PROJECTS, resourceKeys, type SessionSnapshot } from '../../protocol';
import { createFakeHost, type FakeHost } from '../shared/bus/testSupport';
import { StoreProvider } from '../shared/store/StoreProvider';
import type { ViewStateStore } from '../shared/viewState';
import { MainShell, type BrowseView, type DetailsView, type ListView } from './MainShell';
import { splitBounds } from './useSplitBounds';
import { InstalledTab } from './features/installed/InstalledTab';
import { UpdatesTab } from './features/updates/UpdatesTab';
import { expectFocusOnListTabStop, installFakeLayout } from '../shared/primitives/testSupport';
import { useOpsActions } from '../shared/store/ops';

const A = '/w/App/App.csproj';
const B = '/w/Lib/Lib.csproj';
const snapshot = (rev: number, changes: Partial<SessionSnapshot> = {}): SessionSnapshot => ({ rev, selectedProject: A, selectedSource: 'all', includePrerelease: false, restoreEnabled: true, origin: 'host', ...changes });

const hostSays = (say: () => void): Promise<void> => act(async () => {
    say();
    await Promise.resolve();
});

/** The lists record what the shell hands them, so a test can read the filter of the shown tab. */
function mount(viewState?: ViewStateStore): { host: FakeHost; shown: () => { tab: string; view: ListView } | undefined } {
    const host = createFakeHost();
    let last: { tab: string; view: ListView } | undefined;
    render(
        <StoreProvider bus={host.bus}>
            <MainShell
                viewState={viewState}
                installed={view => { last = { tab: 'installed', view }; return <p>Installed list</p>; }}
                updates={view => { last = { tab: 'updates', view }; return <p>Updates list</p>; }}
            />
        </StoreProvider>,
    );
    return { host, shown: () => last };
}

async function mountReady(changes: Partial<SessionSnapshot> = {}, viewState?: ViewStateStore) {
    const mounted = mount(viewState);
    await hostSays(() => mounted.host.respond(mounted.host.requests('session/get')[0], snapshot(1, changes)));
    await hostSays(() => mounted.host.respond(mounted.host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }, 1));
    return mounted;
}

const search = (): HTMLInputElement => screen.getByTestId('search-input');

describe('main panel shell', () => {
    it('the live region holds a first load\'s sentence after the frame, said once under StrictMode (a11y-first-load-announced, UX-P4.6)', async () => {
        const host = createFakeHost();
        const heard: string[] = [];
        render(<StrictMode><StoreProvider bus={host.bus}><MainShell installed={view => <InstalledTab {...view} announce={message => { heard.push(message); view.announce(message); }} />} /></StoreProvider></StrictMode>);
        await hostSays(() => host.respond(host.requests('session/get').at(-1)!, snapshot(1)));
        await hostSays(() => host.respond(host.requests('projects/list').at(-1)!, { projects: [{ name: 'App', path: A }] }, 1));
        expect(heard).toEqual(['Loading installed packages']);
        // Filled on the next frame (LiveStatus).
        await waitFor(() => expect(screen.getByTestId('status-live')).toHaveTextContent('Loading installed packages'));
    });

    describe('firstUsefulRender under All Projects (N81a, UX-P4.8b)', () => {
        const marks = (host: FakeHost): string[] => host.requests('perf/mark').map(request => request.payload.name);
        const list = (path: string) => ({ projectPath: path, fidelity: 'authoritative' as const, isCpm: false, packages: [] });
        async function allProjects(): Promise<FakeHost> {
            const { host } = await mountReady({ selectedProject: ALL_PROJECTS });
            await waitFor(() => expect(host.requests('allProjects/installed').length).toBeGreaterThan(0));
            await hostSays(() => host.chunk(host.requests('allProjects/installed')[0], { kind: 'start', projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }));
            return host;
        }

        it('marks firstUsefulRender once under All Projects when the first project\'s list shows', async () => {
            const host = await allProjects();
            expect(marks(host)).toEqual(['webviewReady']);
            const [stream] = host.requests('allProjects/installed');
            await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: A, projectName: 'App', result: list(A) } }));
            expect(marks(host)).toEqual(['webviewReady', 'firstUsefulRender']);
            await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: B, projectName: 'Lib', result: list(B) } }));
            await hostSays(() => host.respond(stream, { projectPaths: [A, B], errored: [] }));
            expect(marks(host)).toEqual(['webviewReady', 'firstUsefulRender']);
        });

        it('marks at the answer when no project has a list', async () => {
            const host = await allProjects();
            const [stream] = host.requests('allProjects/installed');
            await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: A, projectName: 'App', error: 'assets file unreadable' } }));
            expect(marks(host)).toEqual(['webviewReady']);
            await hostSays(() => host.respond(stream, { projectPaths: [], errored: [{ projectPath: A, error: 'assets file unreadable' }] }));
            expect(marks(host)).toEqual(['webviewReady', 'firstUsefulRender']);
        });

        it('never marks twice after a project switch', async () => {
            const host = await allProjects();
            await hostSays(() => host.chunk(host.requests('allProjects/installed')[0], { kind: 'project', chunk: { projectPath: A, projectName: 'App', result: list(A) } }));
            await hostSays(() => host.event('session/changed', snapshot(2)));
            await waitFor(() => expect(host.requests('installed/get').length).toBeGreaterThan(0));
            await hostSays(() => host.respond(host.requests('installed/get').at(-1)!, list(A), 1));
            expect(marks(host)).toEqual(['webviewReady', 'firstUsefulRender']);
        });
    });

    it('sends perf/mark webviewReady once at mount and firstUsefulRender once when the first installed list is shown', async () => {
        const host = createFakeHost();
        const { rerender } = render(<StrictMode><StoreProvider bus={host.bus}><MainShell installed={() => <p>Installed list</p>} /></StoreProvider></StrictMode>);
        expect(host.requests('perf/mark').map(request => request.payload.name)).toEqual(['webviewReady']);
        await hostSays(() => host.respond(host.requests('session/get').at(-1)!, snapshot(1)));
        await hostSays(() => host.respond(host.requests('projects/list').at(-1)!, { projects: [{ name: 'App', path: A }] }, 1));
        await waitFor(() => expect(host.requests('installed/get').length).toBeGreaterThan(0));
        await hostSays(() => host.respond(host.requests('installed/get').at(-1)!, { projectPath: A, fidelity: 'authoritative', isCpm: false, packages: [] }, 1));
        expect(host.requests('perf/mark').map(request => request.payload.name)).toEqual(['webviewReady', 'firstUsefulRender']);
        rerender(<StrictMode><StoreProvider bus={host.bus}><MainShell installed={() => <p>Installed list again</p>} /></StoreProvider></StrictMode>);
        expect(host.requests('perf/mark').map(request => request.payload.name)).toEqual(['webviewReady', 'firstUsefulRender']);
        // Browse unmounts the tabs; leaving it does not mark again.
        fireEvent.change(search(), { target: { value: 'serilog' } });
        fireEvent.change(search(), { target: { value: '' } });
        expect(host.requests('perf/mark').map(request => request.payload.name)).toEqual(['webviewReady', 'firstUsefulRender']);
    });

    it('hands the lists, the browse results and the details the one install action and central-change ask', async () => {
        const host = createFakeHost();
        let list: ListView | undefined;
        let browse: BrowseView | undefined;
        let details: DetailsView | undefined;
        let detailsWithBrowse: DetailsView | undefined;
        render(
            <StoreProvider bus={host.bus}>
                <MainShell
                    installed={view => { list = view; return <p>Installed list</p>; }}
                    browse={view => { browse = view; return <p>Browse results</p>; }}
                    details={view => { details = view; if (browse !== undefined) { detailsWithBrowse = view; } return <p>Details</p>; }}
                />
            </StoreProvider>,
        );
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
        expect(typeof list?.central.ask).toBe('function');
        expect(details?.central.ask).toBe(list?.central.ask);
        expect(typeof details?.install.install).toBe('function');
        expect(typeof details?.install.check).toBe('function');
        expect(details?.install.asking).toBe(false);

        fireEvent.change(search(), { target: { value: 'serilog' } });
        expect(browse).toBeDefined();
        // One render hands the browse results and the details the same install action.
        expect(detailsWithBrowse?.install).toBe(browse?.install);
        expect(detailsWithBrowse?.central.ask).toBe(list?.central.ask);
    });

    it('gives the focus back to the control that asked a central change once the ask ends and the document has the focus (UX-P6.fix-7)', async () => {
        const host = createFakeHost();
        const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
        try {
            render(
                <StoreProvider bus={host.bus}>
                    <MainShell
                        installed={view => (
                            <button type="button" data-testid="asker" onClick={() => view.central.ask({ kind: 'update', projectPath: A, packageId: 'Newtonsoft.Json', toVersion: '13.0.3' })}>Update</button>
                        )}
                    />
                </StoreProvider>,
            );
            await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
            const asker = screen.getByTestId('asker');
            act(() => asker.focus());
            act(() => asker.click());
            expect(host.requests('cpm/confirm')).toHaveLength(1);
            // VS Code's modal takes the focus: the webview's focused element goes to <body> and the document loses the focus.
            act(() => {
                asker.blur();
                hasFocus.mockReturnValue(false);
            });
            await hostSays(() => host.respond(host.requests('cpm/confirm')[0], { confirmed: false }));
            expect(document.activeElement).toBe(document.body);
            act(() => {
                hasFocus.mockReturnValue(true);
                window.dispatchEvent(new FocusEvent('focus'));
            });
            expect(asker).toHaveFocus();
            expect(host.requests('ops/update')).toHaveLength(0);
        } finally {
            hasFocus.mockRestore();
        }
    });

    /** The panel on App with one Serilog update, the Updates tab shown; returns its row's wrapper and focusable item. */
    const updatesRow = async (): Promise<{ row: HTMLElement; option: HTMLElement }> => {
        const host = createFakeHost();
        render(<StoreProvider bus={host.bus}><MainShell installed={view => <InstalledTab {...view} />} updates={view => <UpdatesTab {...view} />} /></StoreProvider>);
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
        await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }] }, 1));
        await hostSays(() => host.respond(host.requests('installed/get')[0], { projectPath: A, fidelity: 'authoritative', isCpm: false, packages: [{ id: 'Serilog', version: '3.0.0', versionType: 'standard', declaration: 'project' }] }, 1));
        await hostSays(() => host.respond(host.requests('updates/get')[0], { projectPath: A, updates: [{ id: 'Serilog', installedVersion: '3.0.0', latestVersion: '3.1.0' }] }, 1));
        await userEvent.setup().click(screen.getByTestId('updates-tab'));
        const row = screen.getByTestId('package-row-serilog');
        const option = row.querySelector<HTMLElement>('[role="treeitem"], [role="option"]');
        if (option === null) {
            throw new Error('no row item for Serilog');
        }
        return { row, option };
    };

    it('the row\'s actions menu by Shift+F10 on the focused row: the focus back on it once the document has the focus again (UX-P7.fix-1)', async () => {
        const removeLayout = installFakeLayout({ viewport: 400, row: 44 });
        const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
        try {
            const { option } = await updatesRow();
            act(() => option.focus());
            // The key reaches the document's capture listener first, then the list, which opens the menu through `openRowMenu`.
            fireEvent.keyDown(option, { key: 'F10', shiftKey: true });
            act(() => {
                option.blur();
                hasFocus.mockReturnValue(false);
            });
            expect(document.activeElement).toBe(document.body);
            act(() => {
                hasFocus.mockReturnValue(true);
                window.dispatchEvent(new FocusEvent('focus'));
            });
            expectFocusOnListTabStop('updates-list');
            expect(option).toHaveFocus();
        } finally {
            hasFocus.mockRestore();
            removeLayout();
        }
    });

    it('gives the focus back to the row whose actions menu ran once the document has the focus again (UX-P7.fix-1)', async () => {
        const removeLayout = installFakeLayout({ viewport: 400, row: 44 });
        const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
        try {
            const host = createFakeHost();
            render(<StoreProvider bus={host.bus}><MainShell installed={view => <InstalledTab {...view} />} updates={view => <UpdatesTab {...view} />} /></StoreProvider>);
            await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
            await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }] }, 1));
            await hostSays(() => host.respond(host.requests('installed/get')[0], { projectPath: A, fidelity: 'authoritative', isCpm: false, packages: [{ id: 'Serilog', version: '3.0.0', versionType: 'standard', declaration: 'project' }] }, 1));
            await hostSays(() => host.respond(host.requests('updates/get')[0], { projectPath: A, updates: [{ id: 'Serilog', installedVersion: '3.0.0', latestVersion: '3.1.0' }] }, 1));
            await userEvent.setup().click(screen.getByTestId('updates-tab'));
            const row = screen.getByTestId('package-row-serilog');
            const option = row.querySelector<HTMLElement>('[role="treeitem"], [role="option"]');
            if (option === null) {
                throw new Error('no row item for Serilog');
            }
            // A right-click on the row's name: the row takes the focus, then the menu (the workbench's) takes the document's focus.
            act(() => option.focus());
            fireEvent.contextMenu(row.querySelector('.nuiget-row-name') ?? option);
            act(() => {
                option.blur();
                hasFocus.mockReturnValue(false);
            });
            expect(document.activeElement).toBe(document.body);
            act(() => {
                hasFocus.mockReturnValue(true);
                window.dispatchEvent(new FocusEvent('focus'));
            });
            expectFocusOnListTabStop('updates-list');
            expect(option).toHaveFocus();
        } finally {
            hasFocus.mockRestore();
            removeLayout();
        }
    });

    it('the Updates tab shows no 0', async () => {
        const { host } = await mountReady();
        const row = (id: string) => ({ id, installedVersion: '1.0.0', latestVersion: '2.0.0' });
        await hostSays(() => host.respond(host.requests('updates/get')[0], { projectPath: A, updates: [row('Serilog'), row('Moq')] }, 1));
        expect(screen.getByRole('tab', { name: 'Updates 2' })).toBeInTheDocument();
        await hostSays(() => host.event('resources/invalidated', { scope: { kind: 'project', projectPaths: [A] }, reason: 'file-watcher', generation: 2, keys: [{ key: resourceKeys.updates(A, false), generation: 2 }] }));
        await hostSays(() => host.respond(host.requests('updates/get')[1], { projectPath: A, updates: [] }, 2));
        expect(screen.getByRole('tab', { name: 'Updates' })).toBeInTheDocument();
    });

    it('the Installed tab counts the listed packages once the list is ready, and shows no 0', async () => {
        const { host } = await mountReady();
        const listed = (packages: string[]) => ({ projectPath: A, fidelity: 'authoritative' as const, isCpm: false, packages: packages.map(id => ({ id, version: '1.0.0', versionType: 'standard' as const, declaration: 'project' as const })) });
        expect(screen.getByRole('tab', { name: 'Installed' })).toBeInTheDocument();
        await hostSays(() => host.respond(host.requests('installed/get')[0], listed(['Serilog', 'Moq']), 1));
        expect(screen.getByRole('tab', { name: 'Installed 2' })).toBeInTheDocument();
        await hostSays(() => host.event('resources/invalidated', { scope: { kind: 'project', projectPaths: [A] }, reason: 'file-watcher', generation: 2, keys: [{ key: resourceKeys.installed(A), generation: 2 }] }));
        await hostSays(() => host.respond(host.requests('installed/get')[1], listed([]), 2));
        expect(screen.getByRole('tab', { name: 'Installed' })).toBeInTheDocument();
    });

    it('renders the header, the search box, the tabs, the split and one live region', async () => {
        await mountReady();
        expect(screen.getByRole('main')).toHaveAttribute('data-testid', 'nuiget-app');
        // The header box of the measurements (UX-P0.10) holds the title, the selectors and the search row (UX-P2.7).
        expect(screen.getByTestId('main-header').tagName).toBe('HEADER');
        expect(screen.getByTestId('main-header')).toContainElement(screen.getByRole('heading', { level: 1 }));
        expect(screen.getByTestId('main-header')).toContainElement(search());
        expect(screen.getByTestId('refresh-button').parentElement).toHaveClass('nuiget-main-actions');
        expect(screen.getByRole('search')).toContainElement(search());
        expect(screen.getByRole('checkbox', { name: 'Restore After Operations' })).toBeChecked();
        expect(screen.getByRole('checkbox', { name: 'Include Pre-Release' })).not.toBeChecked();
        expect(screen.getByRole('tablist', { name: 'Package lists' })).toHaveAttribute('data-testid', 'tab-bar');
        expect(screen.getByTestId('installed-tab')).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByRole('tabpanel', { name: 'Installed' })).toHaveTextContent('Installed list');
        expect(screen.getByTestId('sash')).toHaveAttribute('role', 'separator');
        expect(screen.getByRole('region', { name: 'Package details' })).toHaveAttribute('data-testid', 'package-details-panel');
        expect(screen.getByTestId('package-details-panel')).toHaveTextContent('Select a package to see its details.');
        expect(screen.getAllByTestId('status-live')).toHaveLength(1);
    });

    it('renders the title as the heading of the panel', async () => {
        await mountReady();
        expect(screen.getByRole('heading', { level: 1, name: 'Manage NuGet Packages' })).toBeInTheDocument();
    });

    it('unchecking Restore after operations asks the host once and shows the choice at once', async () => {
        const user = userEvent.setup();
        const { host } = await mountReady();
        const restore = screen.getByRole('checkbox', { name: 'Restore After Operations' });
        await user.click(restore);
        expect(host.requests('session/set').map(request => request.payload)).toEqual([{ restoreEnabled: false }]);
        expect(restore).not.toBeChecked();
        await hostSays(() => host.respond(host.requests('session/set')[0], snapshot(2, { restoreEnabled: false })));
        expect(restore).not.toBeChecked();
        // The sidebar's shield turned it back on.
        await hostSays(() => host.event('session/changed', snapshot(3, { restoreEnabled: true, origin: 'sidebar' })));
        expect(restore).toBeChecked();
    });

    it('the selectors wait for the session; the project selector lists the projects and All Projects', async () => {
        const { host } = mount();
        expect(screen.getByTestId('project-selector')).toBeDisabled();
        expect(screen.getByRole('checkbox', { name: 'Include Pre-Release' })).toBeDisabled();
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
        expect(screen.getByTestId('project-selector')).toHaveDisplayValue('Loading projects...');
        await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }, 1));
        const selector = screen.getByRole('combobox', { name: 'Project' });
        expect(selector).toBeEnabled();
        expect(selector).toHaveValue(A);
        expect([...selector.querySelectorAll('option')].map(option => [option.value, option.textContent])).toEqual([[ALL_PROJECTS, 'All Projects (2)'], [A, 'App'], [B, 'Lib']]);
    });

    it('choosing a project or prerelease asks the host and shows the choice at once', async () => {
        const user = userEvent.setup();
        const { host } = await mountReady();
        await user.selectOptions(screen.getByTestId('project-selector'), B);
        expect(host.requests('session/set').map(request => request.payload)).toEqual([{ selectedProject: B }]);
        expect(screen.getByTestId('project-selector')).toHaveValue(B);
        await user.click(screen.getByRole('checkbox', { name: 'Include Pre-Release' }));
        expect(host.requests('session/set').map(request => request.payload)).toEqual([{ selectedProject: B }, { includePrerelease: true }]);
        expect(screen.getByRole('checkbox', { name: 'Include Pre-Release' })).toBeChecked();
    });

    it('the source selector shows the session source and offers no other yet', async () => {
        await mountReady({ selectedSource: 'https://api.nuget.org/v3/index.json' });
        const selector = screen.getByRole('combobox', { name: 'Package source' });
        expect(selector).toHaveAttribute('data-testid', 'source-selector');
        expect(selector).toBeDisabled();
        expect(selector).toHaveDisplayValue('https://api.nuget.org/v3/index.json');
    });

    it('a project list with one project offers no All Projects; none says so', async () => {
        const { host } = mount();
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
        await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }] }, 1));
        expect([...screen.getByTestId('project-selector').querySelectorAll('option')].map(option => option.textContent)).toEqual(['App']);
        await hostSays(() => host.event('projects/changed', { projects: [] }));
        expect(screen.getByTestId('project-selector')).toHaveDisplayValue('No Projects');
        expect(screen.getByTestId('project-selector')).toBeDisabled();
    });

    it('Refresh keeps the focus and ignores a second press while refresh/all is unanswered, and on Installed the header draws no bar (UX-P5.fix-11)', async () => {
        const user = userEvent.setup();
        const { host } = await mountReady();
        expect(screen.queryByRole('progressbar')).toBeNull();
        await user.click(screen.getByRole('button', { name: 'Refresh' }));
        const button = screen.getByRole('button', { name: 'Refresh' });
        expect(button).toBeEnabled();
        expect(button).toHaveFocus();
        expect(button.querySelector('svg[data-codicon="loading"]')).not.toBeNull();
        await user.click(button);
        expect(host.requests('refresh/all')).toHaveLength(1);
        expect(screen.queryByRole('progressbar', { name: 'Refreshing' })).toBeNull();
        await hostSays(() => host.respond(host.requests('refresh/all')[0], {}));
        expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled();
        expect(screen.getByRole('button', { name: 'Refresh' })).toHaveFocus();
        expect(screen.getByRole('button', { name: 'Refresh' }).querySelector('svg[data-codicon="loading"]')).toBeNull();
        expect(screen.queryByRole('progressbar')).toBeNull();
        await waitFor(() => expect(screen.getByTestId('status-live')).toHaveTextContent('Refreshed'));
        expect(host.requests('refresh/all')).toHaveLength(1);
    });

    it('on Updates and under Browse the header draws no bar while refresh/all is unanswered; Refresh shows its loading glyph and keeps the focus until it answers (UX-P3.10, UX-P5.fix-11)', async () => {
        const user = userEvent.setup();
        const { host } = await mountReady();
        await user.click(screen.getByTestId('updates-tab'));
        await user.click(screen.getByRole('button', { name: 'Refresh' }));
        expect(screen.queryByRole('progressbar', { name: 'Refreshing' })).toBeNull();
        await hostSays(() => host.respond(host.requests('refresh/all')[0], {}));
        await user.type(search(), 'serilog');
        await user.click(screen.getByRole('button', { name: 'Refresh' }));
        // Under Browse the Refresh button's busy state is the cue (design-advisor opening ruling of 2026-11-14, DO 16): its glyph.
        expect(screen.queryByRole('progressbar', { name: 'Refreshing' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled();
        expect(screen.getByRole('button', { name: 'Refresh' })).toHaveFocus();
        expect(screen.getByRole('button', { name: 'Refresh' }).querySelector('svg[data-codicon="loading"]')).not.toBeNull();
        await hostSays(() => host.respond(host.requests('refresh/all')[1], {}));
        expect(screen.getByRole('button', { name: 'Refresh' }).querySelector('svg[data-codicon="loading"]')).toBeNull();
    });

    it('marks firstUsefulRender once when the first installed list answers while Browse is shown, and not again after it (UX-P3.10)', async () => {
        const host = createFakeHost();
        render(<StrictMode><StoreProvider bus={host.bus}><MainShell installed={() => <p>Installed list</p>} /></StoreProvider></StrictMode>);
        await hostSays(() => host.respond(host.requests('session/get').at(-1)!, snapshot(1)));
        await hostSays(() => host.respond(host.requests('projects/list').at(-1)!, { projects: [{ name: 'App', path: A }] }, 1));
        await waitFor(() => expect(host.requests('installed/get').length).toBeGreaterThan(0));
        fireEvent.change(search(), { target: { value: 'serilog' } });
        expect(host.requests('perf/mark').map(request => request.payload.name)).toEqual(['webviewReady']);
        await hostSays(() => host.respond(host.requests('installed/get').at(-1)!, { projectPath: A, fidelity: 'authoritative', isCpm: false, packages: [] }, 1));
        expect(host.requests('perf/mark').map(request => request.payload.name)).toEqual(['webviewReady', 'firstUsefulRender']);
        fireEvent.change(search(), { target: { value: '' } });
        expect(host.requests('perf/mark').map(request => request.payload.name)).toEqual(['webviewReady', 'firstUsefulRender']);
    });

    it('refresh asks the host once and says how it ended', async () => {
        const user = userEvent.setup();
        const { host } = await mountReady();
        await user.click(screen.getByRole('button', { name: 'Refresh' }));
        expect(host.requests('refresh/all')).toHaveLength(1);
        await hostSays(() => host.respond(host.requests('refresh/all')[0], {}));
        await waitFor(() => expect(screen.getByTestId('status-live')).toHaveTextContent('Refreshed'));
        await user.click(screen.getByRole('button', { name: 'Refresh' }));
        await hostSays(() => host.fail(host.requests('refresh/all')[1], 'failed', 'dotnet missing'));
        await waitFor(() => expect(screen.getByTestId('status-live')).toHaveTextContent('Refresh failed'));
    });

    it('a filter mode selects its tab and hands its text to the list; plain text leaves the tabs alone', async () => {
        const user = userEvent.setup();
        const { shown } = await mountReady();
        await user.type(search(), '@updates serilog');
        expect(screen.getByTestId('updates-tab')).toHaveAttribute('aria-selected', 'true');
        expect(shown()).toMatchObject({ tab: 'updates', view: { filter: 'serilog', vulnerableOnly: false } });
        await user.clear(search());
        await user.type(search(), '@vulnerable');
        expect(shown()).toMatchObject({ tab: 'installed', view: { filter: '', vulnerableOnly: true } });
        await user.clear(search());
        await user.click(screen.getByTestId('updates-tab'));
        await user.type(search(), 'Newtonsoft');
        // Browse: the search feature runs it; the shell keeps the tab and filters nothing.
        expect(shown()).toMatchObject({ tab: 'updates', view: { filter: '', vulnerableOnly: false } });
    });

    it('choosing another tab ends a filter mode; the same tab keeps it', async () => {
        const user = userEvent.setup();
        await mountReady();
        await user.type(search(), '@installed moq');
        await user.click(screen.getByTestId('installed-tab'));
        expect(search()).toHaveValue('@installed moq');
        await user.click(screen.getByTestId('updates-tab'));
        expect(search()).toHaveValue('');
        expect(screen.getByTestId('updates-tab')).toHaveAttribute('aria-selected', 'true');
    });

    it('Escape clears a box with text and leaves an empty box', async () => {
        const user = userEvent.setup();
        await mountReady();
        await user.type(search(), '@updates x');
        await user.keyboard('{Escape}');
        expect(search()).toHaveValue('');
        expect(search()).toHaveFocus();
        expect(screen.getByTestId('updates-tab')).toHaveAttribute('aria-selected', 'false');
        await user.keyboard('{Escape}');
        expect(search()).not.toHaveFocus();
    });

    it('the host can focus the search box and open a project on a tab', async () => {
        const user = userEvent.setup();
        const { host } = await mountReady();
        await user.type(search(), '@installed x');
        await hostSays(() => host.event('ui/selectProject', { projectPath: B, initialTab: 'updates' }));
        expect(search()).toHaveValue('');
        expect(screen.getByTestId('updates-tab')).toHaveAttribute('aria-selected', 'true');
        // Without a tab the event changes nothing here: the host has applied the project already.
        await hostSays(() => host.event('ui/selectProject', { projectPath: A }));
        expect(screen.getByTestId('updates-tab')).toHaveAttribute('aria-selected', 'true');
        await user.click(screen.getByTestId('installed-tab'));
        await hostSays(() => host.event('ui/focusSearch', {}));
        expect(search()).toHaveFocus();
    });

    it('the sash resizes the list through one custom property', async () => {
        const user = userEvent.setup();
        await mountReady();
        const split = screen.getByTestId('sash').parentElement as HTMLElement;
        expect(split.getAttribute('style')).toBe('--nuiget-split: 35%;');
        expect(screen.getByTestId('sash')).toHaveAttribute('aria-controls', screen.getByRole('tablist').parentElement?.parentElement?.id);
        screen.getByTestId('sash').focus();
        await user.keyboard('{ArrowRight}{ArrowRight}');
        expect(split.getAttribute('style')).toBe('--nuiget-split: 37%;');
        await user.keyboard('{End}');
        expect(split.getAttribute('style')).toBe('--nuiget-split: 75%;');
    });

    it('clamps the split to the list pane\'s 170 px and the details pane\'s 220 px as percentages of the split\'s width', () => {
        // 1200 px with a 4 px sash: the list from 15 % (170 / 1200, rounded up), the details from 81 % down ((1200 - 4 - 220) / 1200).
        expect(splitBounds(1200, 4, 170, 220)).toEqual({ min: 15, max: 81 });
        expect(splitBounds(800, 4, 170, 220)).toEqual({ min: 22, max: 72 });
        // Not laid out yet: the default 25–75 %.
        expect(splitBounds(0, 4, 170, 220)).toEqual({ min: 25, max: 75 });
        expect(splitBounds(800, 4, Number.NaN, 220)).toEqual({ min: 25, max: 75 });
    });

    it('shows a kept share within the measured px bounds and writes the clamped share', async () => {
        const user = userEvent.setup();
        let resized: (() => void) | undefined;
        vi.stubGlobal('ResizeObserver', class {
            constructor(callback: () => void) {
                resized = callback;
            }
            observe(): void {}
            disconnect(): void {}
        });
        const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
            return this.classList.contains('nuiget-main-split') ? 1200 : 0;
        });
        const style = vi.spyOn(CSSStyleDeclaration.prototype, 'getPropertyValue').mockImplementation(function (this: CSSStyleDeclaration, name: string) {
            return name === '--nuiget-list-pane-min' ? '170px' : name === '--nuiget-details-pane-min' ? '220px' : '';
        });
        try {
            const host = createFakeHost();
            render(<StoreProvider bus={host.bus}><MainShell /></StoreProvider>);
            await act(async () => {
                resized?.();
                await Promise.resolve();
            });
            const sash = screen.getByTestId('sash');
            // 1200 px, no sash width in jsdom: the list from 15 %, the details from 81 % down.
            expect(sash).toHaveAttribute('aria-valuemin', '15');
            expect(sash).toHaveAttribute('aria-valuemax', '81');
            // A kept 15 % is restored as it was, not raised to the old 25 %.
            await hostSays(() => host.respond(host.requests('layout/get')[0], { splitPosition: 15 }));
            expect((sash.parentElement as HTMLElement).getAttribute('style')).toBe('--nuiget-split: 15%;');
            sash.focus();
            await user.keyboard('{End}');
            expect((sash.parentElement as HTMLElement).getAttribute('style')).toBe('--nuiget-split: 81%;');
            expect(host.requests('layout/set').map(request => request.payload)).toEqual([{ splitPosition: 81 }]);
        } finally {
            width.mockRestore();
            style.mockRestore();
            vi.unstubAllGlobals();
        }
    });

    it('keeps the list at its minimum when the split is narrower than both minimums', () => {
        // 300 px cannot hold 170 + 4 + 220: the list keeps its 170 (57 %), the details take what is left.
        expect(splitBounds(300, 4, 170, 220)).toEqual({ min: 57, max: 57 });
    });

    it('split position persists', async () => {
        const user = userEvent.setup();
        const host = createFakeHost();
        render(<StrictMode><StoreProvider bus={host.bus}><MainShell /></StoreProvider></StrictMode>);
        expect(host.requests('layout/get')).toHaveLength(1);
        const split = screen.getByTestId('sash').parentElement as HTMLElement;
        expect(split.getAttribute('style')).toBe('--nuiget-split: 35%;');
        await hostSays(() => host.respond(host.requests('layout/get')[0], { splitPosition: 40 }));
        expect(split.getAttribute('style')).toBe('--nuiget-split: 40%;');
        // Written when a drag or a key ends, never per step.
        screen.getByTestId('sash').focus();
        await user.keyboard('{End}');
        expect(split.getAttribute('style')).toBe('--nuiget-split: 75%;');
        expect(host.requests('layout/set').map(request => request.payload)).toEqual([{ splitPosition: 75 }]);
    });

    it.each([[{}], [{ splitPosition: 'x' }]])('a kept split of %j leaves the default 35 %', async kept => {
        const host = createFakeHost();
        render(<StoreProvider bus={host.bus}><MainShell /></StoreProvider>);
        await hostSays(() => host.respond(host.requests('layout/get')[0], kept as never));
        expect((screen.getByTestId('sash').parentElement as HTMLElement).getAttribute('style')).toBe('--nuiget-split: 35%;');
    });

    it('last tab is remembered in the view state', async () => {
        const user = userEvent.setup();
        let kept: unknown = { tab: 'updates', other: 1 };
        const store: ViewStateStore = { getState: () => kept, setState: vi.fn((state: unknown) => { kept = state; }) };
        await mountReady({}, store);
        expect(screen.getByTestId('updates-tab')).toHaveAttribute('aria-selected', 'true');
        await user.click(screen.getByTestId('installed-tab'));
        expect(store.setState).toHaveBeenLastCalledWith({ tab: 'installed', other: 1 });
    });

    it.each([
        ['an unknown tab', { getState: () => ({ tab: 'x' }), setState: () => undefined }],
        ['a store that throws', { getState: () => { throw new Error('no state'); }, setState: () => undefined }],
    ])('%s starts on Installed', async (_name, store) => {
        await mountReady({}, store as ViewStateStore);
        expect(screen.getByTestId('installed-tab')).toHaveAttribute('aria-selected', 'true');
    });

    it('the Installed tab shows a vulnerability badge once the metadata lists one, and none while the metadata is unknown', async () => {
        const { host } = await mountReady();
        const pkg = (id: string) => ({ id, version: '1.0.0', versionType: 'standard' as const, declaration: 'project' as const });
        await hostSays(() => host.respond(host.requests('installed/get')[0], { projectPath: A, fidelity: 'authoritative', isCpm: false, packages: [pkg('Serilog'), pkg('Moq'), pkg('Polly')] }, 1));
        expect(screen.getByRole('tab', { name: 'Installed 3' })).toBeInTheDocument();
        await waitFor(() => expect(host.requests('transitive/metadata')).toHaveLength(1));
        await hostSays(() => host.respond(host.requests('transitive/metadata')[0], { metadata: [
            { id: 'Moq', version: '1.0.0', vulnerabilities: [{ severity: 'High', advisoryUrl: 'https://github.com/advisories/x' }] },
            { id: 'Serilog', version: '1.0.0' },
        ] }));
        expect(screen.getByRole('tab', { name: 'Installed 3 1 package with known vulnerabilities' })).toBeInTheDocument();
    });

    it('the Installed badge counts the known vulnerable rows, direct plus transitive (a package under two frameworks twice), keeps its title with an unknown part, and the tab is pending until both slices first settle, never on a re-ask (UX-P5.1a)', async () => {
        const { host } = await mountReady();
        const pkg = (id: string) => ({ id, version: '1.0.0', versionType: 'standard' as const, declaration: 'project' as const });
        const advisory = [{ severity: 'High' as const, advisoryUrl: 'https://github.com/advisories/x' }];
        const tab = (): HTMLElement => screen.getByTestId('installed-tab');
        await hostSays(() => host.respond(host.requests('installed/get')[0], { projectPath: A, fidelity: 'authoritative', isCpm: false, packages: [pkg('Serilog'), pkg('Moq'), pkg('Polly')] }, 1));
        expect(tab()).toHaveAttribute('data-pending', '');
        await waitFor(() => expect(host.requests('transitive/metadata')).toHaveLength(1));
        // Polly has no entry: unknown adds nothing and removes nothing; the title keeps its words.
        await hostSays(() => host.respond(host.requests('transitive/metadata')[0], { metadata: [{ id: 'Moq', version: '1.0.0', vulnerabilities: advisory }, { id: 'Serilog', version: '1.0.0', vulnerabilities: [] }] }));
        expect(screen.getByRole('tab', { name: 'Installed 3 1 package with known vulnerabilities' })).toBe(tab());
        expect(tab()).toHaveAttribute('data-pending', '');
        await waitFor(() => expect(host.requests('transitive/get')).toHaveLength(1), { timeout: 2000 });
        const framework = (targetFramework: string) => ({ targetFramework, packages: [{ id: 'X', version: '1.0.0', requiredByChain: ['Moq'] }] });
        await hostSays(() => host.respond(host.requests('transitive/get')[0], { projectPath: A, dataSourceAvailable: true, frameworks: [framework('net8.0'), framework('net10.0')] }, 1));
        await waitFor(() => expect(host.requests('transitive/metadata')).toHaveLength(2));
        await hostSays(() => host.respond(host.requests('transitive/metadata')[1], { metadata: [{ id: 'X', version: '1.0.0', vulnerabilities: advisory }] }));
        expect(screen.getByRole('tab', { name: 'Installed 3 3 packages with known vulnerabilities' })).toBe(tab());
        expect(tab()).not.toHaveAttribute('data-pending');

        // A re-ask of the list keeps the badge and never marks the tab pending again.
        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
        await hostSays(() => host.respond(host.requests('installed/get')[1], { projectPath: A, fidelity: 'authoritative', isCpm: false, packages: [pkg('Serilog'), pkg('Moq'), pkg('Polly'), pkg('Dapper')] }, 2));
        await waitFor(() => expect(host.requests('transitive/metadata')).toHaveLength(3));
        expect(tab()).not.toHaveAttribute('data-pending');
        expect(screen.getByRole('tab', { name: 'Installed 4 3 packages with known vulnerabilities' })).toBe(tab());
    });

    it('the tabs are reached by keyboard', async () => {
        const user = userEvent.setup();
        await mountReady();
        await user.click(search());
        await user.tab();
        expect(screen.getByTestId('installed-tab')).toHaveFocus();
        await user.keyboard('{ArrowRight}');
        expect(screen.getByTestId('updates-tab')).toHaveFocus();
        expect(screen.getByRole('tabpanel', { name: 'Updates' })).toHaveTextContent('Updates list');
    });

    it('a failed project listing is said in a banner', async () => {
        const { host } = mount();
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
        await hostSays(() => host.fail(host.requests('projects/list')[0], 'failed', 'no workspace'));
        expect(screen.getByRole('alert')).toHaveTextContent('The projects could not be listed: no workspace');
    });

    it('announces the outcome of an operation this panel asked for once, and says nothing of one the sidebar asked for (UX-P4.6, A10)', async () => {
        const host = createFakeHost();
        let runHere: ReturnType<typeof useOpsActions>['run'] | undefined;
        function Asker(): React.JSX.Element {
            runHere = useOpsActions().run;
            return <p>Installed list</p>;
        }
        render(<StoreProvider bus={host.bus}><MainShell installed={() => <Asker />} /></StoreProvider>);
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
        await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }] }, 1));
        const outcome = { opId: 'op1', kind: 'remove' as const, status: 'completed' as const, projectPath: A, packageId: 'Serilog' };
        // Started on the sidebar: the main panel hears of it as an event and says nothing.
        await hostSays(() => host.event('ops/completed', outcome));
        await new Promise(resolve => requestAnimationFrame(resolve));
        expect(screen.getByTestId('status-live')).not.toHaveTextContent('Uninstalled Serilog');
        // Asked here: the event, then the response; said once.
        let settled: Promise<unknown> = Promise.resolve();
        act(() => {
            settled = runHere!('ops/remove', { projectPath: A, packageId: 'Moq' }).catch(() => undefined);
        });
        const request = host.requests('ops/remove')[0];
        await hostSays(() => host.event('ops/completed', { ...outcome, opId: 'op2', packageId: 'Moq' }));
        await hostSays(() => host.respond(request, { ...outcome, opId: 'op2', packageId: 'Moq' }));
        await settled;
        await waitFor(() => expect(screen.getByTestId('status-live')).toHaveTextContent('Uninstalled Moq'));
    });

    it('a row-menu outcome with this surface\'s origin is said in status-live (UX-P4.fix-11)', async () => {
        const host = createFakeHost();
        render(<StoreProvider bus={host.bus} surface="main"><MainShell installed={() => <p>Installed list</p>} /></StoreProvider>);
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
        await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }] }, 1));
        const outcome = { opId: 'menu1', kind: 'remove' as const, status: 'completed' as const, projectPath: A, packageId: 'Serilog' };
        // The sidebar's menu: not said here.
        await hostSays(() => host.event('ops/completed', { ...outcome, origin: 'sidebar' as const }));
        await new Promise(resolve => requestAnimationFrame(resolve));
        expect(screen.getByTestId('status-live')).not.toHaveTextContent('Uninstalled Serilog');
        // This panel's menu: said here.
        await hostSays(() => host.event('ops/completed', { ...outcome, opId: 'menu2', packageId: 'Moq', origin: 'main' as const }));
        await waitFor(() => expect(screen.getByTestId('status-live')).toHaveTextContent('Uninstalled Moq'));
    });

    it('has no axe violations', async () => {
        // React reports invalid markup (an option outside a select, a controlled input without onChange) here.
        const consoleError = vi.spyOn(console, 'error');
        await mountReady();
        // Over the whole document: the region rule wants every part of the panel inside a landmark.
        expect(await axe(document.body)).toHaveNoViolations();
        expect(consoleError).not.toHaveBeenCalled();
        consoleError.mockRestore();
    });
});
