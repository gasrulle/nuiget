import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import userEvent from '@testing-library/user-event';
import { recordRowMenus } from '../shared/primitives/testSupport';
import { axe } from 'jest-axe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALL_PROJECTS, resourceKeys, type InstalledPackage, type InstalledResult, type OperationOutcome, type OperationProgress, type PackageMetadataLite, type SessionSnapshot } from '../../protocol';
import { createFakeHost, type FakeHost } from '../shared/bus/testSupport';
import { axeRuleOutcome, expectFocusAfterClose, installFakeLayout } from '../shared/primitives/testSupport';
import { SidebarStoreProvider as StoreProvider } from '../shared/store/StoreProvider';
import { UNRESOLVED_HINT, whyNotUpdatable } from '../shared/installed/rules';
import { shownVersion, whyNotRemovable } from './InstalledSection';
import { SidebarView } from './SidebarView';

/** What the view says, recorded on its way to the live region (UX-P4.fix-9): the region keeps only the last sentence. */
const heard = vi.hoisted(() => [] as string[]);
vi.mock('../shared/shellChrome', async importOriginal => {
    const actual = await importOriginal<typeof import('../shared/shellChrome')>();
    const { useCallback } = await import('react');
    return {
        ...actual,
        useShellChrome: (): ReturnType<typeof actual.useShellChrome> => {
            const chrome = actual.useShellChrome();
            const { announce } = chrome;
            const recorded = useCallback((message: string): void => {
                heard.push(message);
                announce(message);
            }, [announce]);
            return { ...chrome, announce: recorded };
        },
    };
});

const A = '/w/App/App.csproj';
const B = '/w/Lib/Lib.csproj';
const snapshot = (rev: number, selectedProject: string): SessionSnapshot => ({ rev, selectedProject, selectedSource: 'all', includePrerelease: false, restoreEnabled: true, origin: 'host' });
const pkg = (id: string, changes: Partial<InstalledPackage> = {}): InstalledPackage => ({ id, version: '1.0.0', versionType: 'standard', declaration: 'project', ...changes });
const installed = (projectPath: string, packages: InstalledPackage[], changes: Partial<InstalledResult> = {}): InstalledResult => ({ projectPath, fidelity: 'authoritative', isCpm: false, packages, ...changes });
const removed = (opId: string, packageId: string, changes: Partial<OperationOutcome> = {}): OperationOutcome => ({ opId, kind: 'remove', status: 'completed', projectPath: A, packageId, ...changes });
const running = (opId: string, packageId: string, changes: Partial<OperationProgress> = {}): OperationProgress => ({ opId, status: 'running', kind: 'remove', projectPaths: [A], packageIds: [packageId], ...changes });

const hostSays = (say: () => void): Promise<void> => act(async () => {
    say();
    await Promise.resolve();
});

function mount(): FakeHost {
    const host = createFakeHost();
    render(<StoreProvider bus={host.bus}><SidebarView /></StoreProvider>);
    return host;
}

/** A sidebar that shows the packages of project A. */
async function mountWith(packages: InstalledPackage[], changes: Partial<InstalledResult> = {}): Promise<FakeHost> {
    const host = mount();
    await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1, A)));
    await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }, 1));
    await hostSays(() => host.respond(host.requests('installed/get')[0], installed(A, packages, changes), 1));
    return host;
}

const list = (): HTMLElement => screen.getByTestId('sidebar-installed-list');
/** The content of the Installed section, found through its toggle; the Updates section has skeleton rows of its own. */
const installedContent = (): HTMLElement => document.getElementById(screen.getByTestId('section-header-installed').getAttribute('aria-controls')!)!;
const skeletonRows = (): NodeListOf<Element> => installedContent().querySelectorAll('.nuiget-skeleton-row');
const row = (id: string): HTMLElement => screen.getByTestId(`package-row-${id.toLowerCase()}`);
const option = (id: string): HTMLElement => within(row(id)).getByRole('option');
const names = (): string[] => screen.queryAllByRole('option').map(element => element.querySelector('.nuiget-row-name')?.textContent ?? '');
const said = (): string => screen.getByTestId('status-live').textContent ?? '';
const removals = (host: FakeHost) => host.requests('ops/remove');
const sectionSpinner = (): Element | null => screen.getByTestId('section-header-installed').querySelector('.nuiget-spinner');

beforeEach(() => {
    heard.length = 0;
});

describe('sidebar: Installed section', () => {
    it('a provisional first list is aria-busy under the pane\'s bar (X78)', async () => {
        const host = mount();
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1, A)));
        await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }] }, 1));
        const [request] = host.requests('installed/get');
        expect(installedContent().querySelector('[aria-busy="true"]')).toBeNull();
        await hostSays(() => host.chunk(request, { kind: 'provisional', result: installed(A, [pkg('Serilog')], { fidelity: 'provisional' }) }));
        expect(list()).toHaveAttribute('aria-busy', 'true');
        expect(screen.getByTestId('sidebar-installed-progress')).toHaveAccessibleName('Loading installed packages');
        await hostSays(() => host.respond(request, installed(A, [pkg('Serilog')]), 1));
        expect(list()).not.toHaveAttribute('aria-busy', 'true');
        expect(screen.queryByTestId('sidebar-installed-progress')).toBeNull();
    });

    describe('firstUsefulRender under All Projects (N81a, UX-P4.8b)', () => {
        const marks = (host: FakeHost): string[] => host.requests('perf/mark').map(request => request.payload.name);
        async function allProjects(): Promise<FakeHost> {
            const host = mount();
            await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1, ALL_PROJECTS)));
            await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }, 1));
            await waitFor(() => expect(host.requests('allProjects/installed').length).toBeGreaterThan(0));
            await hostSays(() => host.chunk(host.requests('allProjects/installed')[0], { kind: 'start', projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }));
            return host;
        }

        it('marks firstUsefulRender once under All Projects when the first project\'s list shows', async () => {
            const host = await allProjects();
            expect(marks(host)).toEqual(['webviewReady']);
            const [stream] = host.requests('allProjects/installed');
            await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: A, projectName: 'App', result: installed(A, [pkg('Serilog')]) } }));
            expect(marks(host)).toEqual(['webviewReady', 'firstUsefulRender']);
            await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: B, projectName: 'Lib', result: installed(B, []) } }));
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
            await hostSays(() => host.chunk(host.requests('allProjects/installed')[0], { kind: 'project', chunk: { projectPath: A, projectName: 'App', result: installed(A, [pkg('Serilog')]) } }));
            await hostSays(() => host.event('session/changed', snapshot(2, A)));
            await waitFor(() => expect(host.requests('installed/get').length).toBeGreaterThan(0));
            await hostSays(() => host.respond(host.requests('installed/get').at(-1)!, installed(A, [pkg('Serilog')]), 1));
            expect(marks(host)).toEqual(['webviewReady', 'firstUsefulRender']);
        });
    });

    it('sends perf/mark webviewReady once at mount and firstUsefulRender once when the first installed list is shown', async () => {
        const host = createFakeHost();
        const { rerender } = render(<StrictMode><StoreProvider bus={host.bus}><SidebarView /></StoreProvider></StrictMode>);
        expect(host.requests('perf/mark').map(request => request.payload.name)).toEqual(['webviewReady']);
        await hostSays(() => host.respond(host.requests('session/get').at(-1)!, snapshot(1, A)));
        await hostSays(() => host.respond(host.requests('projects/list').at(-1)!, { projects: [{ name: 'App', path: A }] }, 1));
        await waitFor(() => expect(host.requests('installed/get').length).toBeGreaterThan(0));
        await hostSays(() => host.respond(host.requests('installed/get').at(-1)!, installed(A, [pkg('Serilog')]), 1));
        expect(host.requests('perf/mark').map(request => request.payload.name)).toEqual(['webviewReady', 'firstUsefulRender']);
        rerender(<StrictMode><StoreProvider bus={host.bus}><SidebarView /></StoreProvider></StrictMode>);
        expect(host.requests('perf/mark').map(request => request.payload.name)).toEqual(['webviewReady', 'firstUsefulRender']);
    });

    let removeLayout: () => void;

    beforeEach(() => {
        removeLayout = installFakeLayout({ viewport: 240, row: 22 });
    });

    afterEach(() => {
        removeLayout();
    });

    it('shows skeleton rows while the first list is loading, then the packages of the selected project', async () => {
        const host = mount();
        expect(screen.getByRole('main')).toBe(screen.getByTestId('nuiget-sidebar'));
        expect(skeletonRows()).toHaveLength(3);
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1, A)));
        expect(host.requests('installed/get').map(request => request.payload)).toEqual([{ projectPath: A }]);
        expect(skeletonRows()).toHaveLength(3);
        // Each pane says its own first load, Installed then Updates in document order; the region keeps the last (UX-P4.fix-9).
        expect(heard).toEqual(['Loading installed packages', 'Loading updates']);
        await waitFor(() => expect(said()).toBe('Loading updates'));
        // The section says that it is busy, to the eye; the words are the live region's.
        expect(sectionSpinner()).not.toBeNull();

        await hostSays(() => host.respond(host.requests('installed/get')[0], installed(A, [pkg('Serilog', { version: '3.0.0' }), pkg('Moq', { version: '4.20.0' })]), 1));
        expect(skeletonRows()).toHaveLength(0);
        expect(screen.getByRole('listbox', { name: 'Installed' })).toBe(list());
        expect(names()).toEqual(['Moq', 'Serilog']);
        expect(option('Serilog')).toHaveAccessibleName('Serilog 3.0.0');
        // The section says how many, and the list says which keys act on a row.
        expect(screen.getByTestId('section-header-installed')).toHaveAccessibleName('Installed 2');
        // A pane box of the measurements (UX-P0.10).
        expect(screen.getByTestId('section-box-installed')).toHaveAttribute('data-variant', 'pane');
        expect(list()).toHaveAccessibleDescription('Enter opens the package in the main panel. Delete (Cmd+Backspace) uninstalls it. Shift+F10 opens the actions menu. Ctrl+Up (Cmd+Up) returns to the search box.');
        expect(screen.queryByTestId('sidebar-installed-provisional')).toBeNull();
        expect(sectionSpinner()).toBeNull();
    });

    it('provisional: the section carries a badge that says the evaluation is pending', async () => {
        await mountWith([pkg('Serilog')], { fidelity: 'provisional' });
        const badge = screen.getByTestId('sidebar-installed-provisional');
        expect(badge).toHaveTextContent('Provisional');
        expect(badge).toHaveAttribute('title', expect.stringContaining('evaluation is pending'));
        // Actions stay available on provisional data.
        expect(within(row('Serilog')).getByTestId('row-action-uninstall')).toBeInTheDocument();
    });

    it('provisional: the badge leaves when the authoritative list replaces the chunk', async () => {
        const host = mount();
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1, A)));
        await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }] }, 1));
        const request = host.requests('installed/get')[0];
        await hostSays(() => host.chunk(request, { kind: 'provisional', result: installed(A, [pkg('Serilog')], { fidelity: 'provisional' }) }));
        expect(screen.getByTestId('sidebar-installed-provisional')).toBeInTheDocument();
        expect(names()).toEqual(['Serilog']);
        await hostSays(() => host.respond(request, installed(A, [pkg('Serilog'), pkg('Moq')]), 1));
        expect(screen.queryByTestId('sidebar-installed-provisional')).toBeNull();
        expect(names()).toEqual(['Moq', 'Serilog']);
    });

    it('unresolved: the row says so, is disabled and has no action', async () => {
        const host = await mountWith([pkg('Broken', { version: '', versionType: 'unresolved', declaration: 'unresolved' }), pkg('Serilog')]);
        expect(option('Broken')).toHaveAccessibleName('Broken unresolved');
        expect(option('Broken')).toHaveAccessibleDescription('Unresolved');
        expect(option('Broken')).toHaveAttribute('aria-disabled', 'true');
        expect(within(row('Broken')).queryByTestId('row-action-uninstall')).toBeNull();
        // The version cell's tooltip says why (interaction model §4).
        expect(within(row('Broken')).getByText('unresolved')).toHaveAttribute('title', UNRESOLVED_HINT);
        expect(within(row('Serilog')).getByText('1.0.0')).not.toHaveAttribute('title');
        // The keys that act on a row do nothing on it.
        await userEvent.click(option('Broken'));
        await userEvent.keyboard('{Enter}{Delete}');
        expect(removals(host)).toHaveLength(0);
    });

    it('CPM: a centrally managed package has the badge, its central version, and uninstalls from this project', async () => {
        const host = await mountWith([
            pkg('Serilog', { declaration: 'central', version: '3.1.0', definedIn: '/w/Directory.Packages.props' }),
            pkg('Moq', { declaration: 'central-override', version: '4.18.0' }),
            pkg('xunit'),
        ], { isCpm: true });
        expect(option('Serilog')).toHaveAccessibleName('Serilog 3.1.0');
        expect(option('Serilog')).toHaveAccessibleDescription('Centrally managed');
        expect(within(row('Serilog')).getByText('CPM')).toBeInTheDocument();
        expect(option('Moq')).toHaveAccessibleDescription('Centrally managed');
        expect(option('xunit')).not.toHaveAccessibleDescription();
        // An uninstall removes the project's reference only; the central entry stays (ADR-004), so no preview is needed.
        expect(within(row('Serilog')).getByTestId('row-action-uninstall')).toBeInTheDocument();
        expect(within(row('xunit')).getByTestId('row-action-uninstall')).toBeInTheDocument();
        await userEvent.click(option('Serilog'));
        await userEvent.keyboard('{Delete}');
        await userEvent.click(screen.getByTestId('confirm-dialog-confirm'));
        expectFocusAfterClose('sidebar-delete-confirm-uninstall');
        expect(removals(host).map(request => request.payload)).toEqual([{ projectPath: A, packageId: 'Serilog' }]);
        expect(option('Serilog')).not.toHaveAttribute('aria-disabled');
    });

    it('unsupported SDK: a banner says why, the packages are listed, and nothing can be uninstalled', async () => {
        const host = await mountWith([pkg('Serilog'), pkg('Moq')], { unsupported: { reason: 'sdk-too-old', message: 'requires .NET SDK 10 or newer' } });
        const banner = screen.getByTestId('sidebar-unsupported');
        expect(banner).toHaveAttribute('role', 'status');
        expect(banner).toHaveTextContent('Warning: Unsupported project: requires .NET SDK 10 or newer');
        expect(names()).toEqual(['Moq', 'Serilog']);
        expect(screen.queryAllByTestId('row-action-uninstall')).toHaveLength(0);
        expect(list()).toHaveAccessibleDescription('Read-only. Enter opens the package in the main panel. Shift+F10 opens the actions menu. Ctrl+Up (Cmd+Up) returns to the search box.');
        await userEvent.click(option('Serilog'));
        await userEvent.keyboard('{Delete}');
        expect(removals(host)).toHaveLength(0);
        await waitFor(() => expect(said()).toBe('Serilog cannot be uninstalled: requires .NET SDK 10 or newer'));
    });

    it('a floating or ranged reference shows the version it resolves to; an implicit or props reference has no action', async () => {
        await mountWith([
            pkg('Floating', { version: '10.*', versionType: 'floating', resolvedVersion: '10.2.0' }),
            pkg('Ranged', { version: '[1.0,2.0)', versionType: 'range' }),
            pkg('Microsoft.NET.Sdk.Thing', { isImplicit: true }),
            pkg('FromProps', { declaration: 'props', definedIn: '/w/Directory.Build.props' }),
        ]);
        expect(option('Floating')).toHaveAccessibleName('Floating 10.2.0');
        // Not restored yet: what the project says.
        expect(option('Ranged')).toHaveAccessibleName('Ranged [1.0,2.0)');
        expect(within(row('Floating')).getByTestId('row-action-uninstall')).toBeInTheDocument();
        expect(within(row('Microsoft.NET.Sdk.Thing')).queryByTestId('row-action-uninstall')).toBeNull();
        expect(within(row('FromProps')).queryByTestId('row-action-uninstall')).toBeNull();
    });

    it('uninstall: the button asks ops/remove, the row shows a spinner until the operation has ended, and the outcome is announced', async () => {
        const host = await mountWith([pkg('Serilog'), pkg('Moq')]);
        await userEvent.click(within(row('Serilog')).getByTestId('row-action-uninstall'));
        expect(removals(host).map(request => request.payload)).toEqual([{ projectPath: A, packageId: 'Serilog' }]);
        // At once, before the host has said anything: the operation may wait in the queue.
        expect(option('Serilog')).toHaveAttribute('aria-busy', 'true');
        expect(option('Serilog')).toHaveAccessibleDescription('Uninstalling');
        expect(within(row('Serilog')).queryByTestId('row-action-uninstall')).toBeNull();
        expect(row('Serilog').querySelector('.nuiget-spinner')).not.toBeNull();
        expect(option('Moq')).not.toHaveAttribute('aria-busy');
        // A second press while it is busy asks for nothing more.
        await userEvent.click(option('Serilog'));
        await userEvent.keyboard('{Delete}{Enter}');
        expect(removals(host)).toHaveLength(1);

        await hostSays(() => host.event('ops/progress', running('op1', 'Serilog')));
        expect(option('Serilog')).toHaveAttribute('aria-busy', 'true');
        await hostSays(() => host.event('ops/completed', removed('op1', 'Serilog')));
        await hostSays(() => host.respond(removals(host)[0], removed('op1', 'Serilog')));
        expect(option('Serilog')).not.toHaveAttribute('aria-busy');
        await waitFor(() => expect(said()).toBe('Uninstalled Serilog'));
        // Nothing was taken out of the list by guessing: the row goes when the host's new list says so.
        expect(names()).toEqual(['Moq', 'Serilog']);
        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
        await hostSays(() => host.respond(host.requests('installed/get').at(-1)!, installed(A, [pkg('Moq')]), 2));
        expect(names()).toEqual(['Moq']);
        expect(screen.getByTestId('section-header-installed')).toHaveAccessibleName('Installed 1');
    });

    it('Shift+F10, the ContextMenu key and a right-click open the row\'s menu with its project and versions', async () => {
        const user = userEvent.setup();
        const menus = recordRowMenus();
        const host = await mountWith([pkg('Serilog', { version: '3.*', resolvedVersion: '3.1.1', versionType: 'floating' }), pkg('Moq')]);
        const expected = { preventDefaultContextMenuItems: true, packageId: 'Serilog', installedVersion: '3.1.1', webviewSection: 'installedRow', projectPath: A, versionType: 'floating', 'nuiget.central': false, 'nuiget.readOnly': false };

        await user.click(option('Serilog'));
        await user.keyboard('{Shift>}{F10}{/Shift}');
        await user.keyboard('{ContextMenu}');
        await user.pointer({ keys: '[MouseRight]', target: option('Serilog') });

        expect(menus.contexts).toEqual([expected, expected, expected]);
        expect(host.requests('ops/remove')).toHaveLength(0);
    });

    it('Enter asks ui/viewPackage with the row\'s project, its tab and the installed version; Ctrl+Enter does nothing', async () => {
        const user = userEvent.setup();
        const host = await mountWith([pkg('Serilog', { version: '3.1.1' })]);
        await user.click(option('Serilog'));
        await user.keyboard('{Enter}');
        expect(host.requests('ui/viewPackage').map(request => request.payload)).toEqual([{ packageId: 'Serilog', version: '3.1.1', projectPath: A, tab: 'installed' }]);
        expect(host.requests('ops/remove')).toHaveLength(0);

        await user.keyboard('{Control>}{Enter}{/Control}');
        expect(host.requests('ui/viewPackage')).toHaveLength(1);
        expect(host.requests('ops/remove')).toHaveLength(0);
    });

    it('uninstall: Delete on the active row asks first and Uninstall does the same as the button; Enter writes nothing, and focus stays in the list when the row goes', async () => {
        const host = await mountWith([pkg('Serilog'), pkg('Moq'), pkg('xunit')]);
        await userEvent.click(option('Moq'));
        await userEvent.keyboard('{Delete}');
        expect(screen.getByTestId('confirm-dialog')).toHaveAccessibleName('Uninstall Moq from App.csproj?');
        await userEvent.click(screen.getByTestId('confirm-dialog-confirm'));
        await userEvent.keyboard('{ArrowDown}{Enter}');
        expect(removals(host).map(request => request.payload.packageId)).toEqual(['Moq']);
        await userEvent.keyboard('{Delete}');
        await userEvent.click(screen.getByTestId('confirm-dialog-confirm'));
        expect(removals(host).map(request => request.payload.packageId)).toEqual(['Moq', 'Serilog']);
        await hostSays(() => host.respond(removals(host)[0], removed('op1', 'Moq')));
        await hostSays(() => host.respond(removals(host)[1], removed('op2', 'Serilog')));
        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
        await hostSays(() => host.respond(host.requests('installed/get').at(-1)!, installed(A, [pkg('xunit')]), 2));
        expect(option('xunit')).toHaveFocus();
    });

    it('Delete asks first: Cancel and Escape send nothing; with nuiget.confirmUninstall off it uninstalls at once; the row button never asks (UX-P4.2b)', async () => {
        const user = userEvent.setup();
        const host = await mountWith([pkg('Serilog'), pkg('Moq')]);
        await user.click(option('Serilog'));
        await user.keyboard('{Delete}');
        expect(screen.getByTestId('confirm-dialog-cancel')).toHaveFocus();
        await user.click(screen.getByTestId('confirm-dialog-cancel'));
        expectFocusAfterClose('sidebar-delete-confirm-cancel');
        await user.click(option('Serilog'));
        await user.keyboard('{Delete}');
        await user.keyboard('{Escape}');
        expectFocusAfterClose('sidebar-delete-confirm-escape');
        expect(removals(host)).toHaveLength(0);

        await user.click(within(row('Moq')).getByTestId('row-action-uninstall'));
        expect(screen.queryByTestId('confirm-dialog')).toBeNull();
        expect(removals(host).map(request => request.payload.packageId)).toEqual(['Moq']);

        await hostSays(() => host.event('config/changed', { searchDebounceMode: 'quicksearch', quickSearchResultsPerSource: 5, searchResultLimit: 20, enablePerformanceLogging: false, confirmUninstall: false, treeIndent: 8, look: 'classic', density: 'default', uppercaseViewHeaders: false, alwaysShowHeaderActions: false, isWindows: false }));
        await user.click(option('Serilog'));
        await user.keyboard('{Delete}');
        expect(screen.queryByTestId('confirm-dialog')).toBeNull();
        expect(removals(host).map(request => request.payload.packageId)).toEqual(['Moq', 'Serilog']);
    });

    it('Ctrl+ArrowDown in the box moves to the first visible pane\'s list and Ctrl+ArrowUp returns to the box (UX-P4.3)', async () => {
        const user = userEvent.setup();
        await mountWith([pkg('Serilog'), pkg('Moq')]);
        await user.click(screen.getByTestId('sidebar-search-input'));
        await user.keyboard('{Control>}{ArrowDown}{/Control}');
        expect(screen.getByTestId('sidebar-installed-list').contains(document.activeElement)).toBe(true);
        await user.keyboard('{Control>}{ArrowUp}{/Control}');
        expect(screen.getByTestId('sidebar-search-input')).toHaveFocus();
    });

    it('a failed or refused uninstall leaves the row as it was and says why', async () => {
        const host = await mountWith([pkg('Serilog')]);
        await userEvent.click(within(row('Serilog')).getByTestId('row-action-uninstall'));
        await hostSays(() => host.respond(removals(host)[0], removed('op1', 'Serilog', { status: 'failed', message: 'dotnet exited with 1' })));
        expect(option('Serilog')).not.toHaveAttribute('aria-busy');
        expect(within(row('Serilog')).getByTestId('row-action-uninstall')).toBeInTheDocument();
        await waitFor(() => expect(said()).toBe('Uninstall of Serilog failed: dotnet exited with 1'));

        await userEvent.click(within(row('Serilog')).getByTestId('row-action-uninstall'));
        await hostSays(() => host.respond(removals(host)[1], removed('op2', 'Serilog', { status: 'rejected', message: 'Five operations are waiting' })));
        await waitFor(() => expect(said()).toBe('Uninstall of Serilog was not started: Five operations are waiting'));
        expect(option('Serilog')).not.toHaveAttribute('aria-busy');

        // The request itself gets no outcome: the spinner goes all the same, and the reason is said.
        await userEvent.click(within(row('Serilog')).getByTestId('row-action-uninstall'));
        await hostSays(() => host.fail(removals(host)[2], 'not-found', 'The project is gone'));
        expect(option('Serilog')).not.toHaveAttribute('aria-busy');
        await waitFor(() => expect(said()).toBe('Uninstall of Serilog failed: The project is gone'));
    });

    it('a row whose operation waits behind a running one reads Queued, with aria-busy (UX-P4.7, X77)', async () => {
        const host = await mountWith([pkg('Serilog'), pkg('Moq')]);
        await hostSays(() => host.event('ops/progress', running('op-run', 'Serilog')));
        await hostSays(() => host.event('ops/progress', running('op-wait', 'Moq', { status: 'queued', kind: 'update' })));
        expect(option('Serilog')).toHaveAccessibleDescription('Uninstalling');
        expect(option('Moq')).toHaveAttribute('aria-busy', 'true');
        expect(option('Moq')).toHaveAccessibleDescription('Queued');
        // The running one ends: the waiting one is no longer behind anything.
        await hostSays(() => host.event('ops/completed', removed('op-run', 'Serilog')));
        expect(option('Moq')).toHaveAccessibleDescription('Updating');
    });

    it('the row reads Finishing with its spinner until the list answers; its action is not offered (X31, UX-P4.8c)', async () => {
        const host = await mountWith([pkg('Serilog'), pkg('Moq')]);
        expect(within(row('Serilog')).getByTestId('row-action-uninstall')).toBeInTheDocument();
        await hostSays(() => host.event('ops/completed', removed('op-1', 'Serilog', { kind: 'update', edit: { ok: true } })));
        expect(option('Serilog')).toHaveAttribute('aria-busy', 'true');
        expect(option('Serilog')).toHaveAccessibleDescription('Finishing');
        expect(row('Serilog').querySelector('.nuiget-spinner')).not.toBeNull();
        expect(within(row('Serilog')).queryByTestId('row-action-uninstall')).toBeNull();
        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
        expect(option('Serilog')).toHaveAccessibleDescription('Finishing');
        await hostSays(() => host.respond(host.requests('installed/get')[1], installed(A, [pkg('Serilog'), pkg('Moq')]), 2));
        expect(option('Serilog')).not.toHaveAttribute('aria-busy');
        expect(within(row('Serilog')).getByTestId('row-action-uninstall')).toBeInTheDocument();
    });

    it('an operation started on the other surface shows on the row and is not announced here (UX-P4.6, A10)', async () => {
        const host = await mountWith([pkg('Serilog'), pkg('Moq')]);
        await hostSays(() => host.event('ops/progress', running('op-main', 'serilog')));
        expect(option('Serilog')).toHaveAttribute('aria-busy', 'true');
        expect(within(row('Serilog')).queryByTestId('row-action-uninstall')).toBeNull();
        expect(removals(host)).toHaveLength(0);
        // The row says what is being done to the package: here an uninstall the other surface asked for.
        expect(option('Serilog')).toHaveAccessibleDescription('Uninstalling');
        await hostSays(() => host.event('ops/completed', removed('op-main', 'Serilog')));
        expect(option('Serilog')).not.toHaveAttribute('aria-busy');

        // Not every operation on a row is an uninstall.
        await hostSays(() => host.event('ops/progress', running('op-update', 'Moq', { kind: 'update' })));
        expect(option('Moq')).toHaveAccessibleDescription('Updating');
        await hostSays(() => host.event('ops/progress', running('op-install', 'Serilog', { kind: 'install', projectPaths: [B, A] })));
        expect(option('Serilog')).toHaveAccessibleDescription('Installing');
        await hostSays(() => host.event('ops/completed', removed('op-update', 'Moq', { kind: 'update' })));
        await hostSays(() => host.event('ops/completed', removed('op-install', 'Serilog', { kind: 'install' })));
        // An operation that does not say what it is still shows as one; what happens to the package in another
        // project is not this row's business.
        await hostSays(() => host.event('ops/progress', running('op-other-project', 'Moq', { kind: 'install', projectPaths: [B] })));
        expect(option('Moq')).not.toHaveAttribute('aria-busy');
        await hostSays(() => host.event('ops/progress', { opId: 'op-unnamed', status: 'running', projectPaths: [A], packageIds: ['Moq'] }));
        expect(option('Moq')).toHaveAccessibleDescription('In progress');
        await hostSays(() => host.event('ops/completed', removed('op-unnamed', 'Moq')));
        // The surface that asked says how they ended; here nothing is said, also two frames later.
        await act(async () => {
            await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        });
        expect(said()).not.toMatch(/Uninstalled|Updated|Installed/);
    });

    it('revalidate without blanking: the rows stay, the list is busy and a progress bar shows until the new list is there', async () => {
        const host = await mountWith([pkg('Serilog'), pkg('Moq')]);
        // The Installed pane's bar; the Updates pane has its own while its check is unanswered (UX-P3.10).
        expect(screen.queryByRole('progressbar', { name: /installed packages/ })).toBeNull();
        // Something else was said since the first load, so that a second "Loading" would show: an uninstall asked here.
        await userEvent.click(within(row('Moq')).getByTestId('row-action-uninstall'));
        await hostSays(() => host.respond(removals(host)[0], removed('op-main', 'Moq')));
        await waitFor(() => expect(said()).toBe('Uninstalled Moq'));

        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
        expect(host.requests('installed/get')).toHaveLength(2);
        expect(names()).toEqual(['Moq', 'Serilog']);
        expect(list()).toHaveAttribute('aria-busy', 'true');
        expect(screen.getByRole('progressbar', { name: 'Refreshing installed packages' })).not.toHaveAttribute('aria-valuenow');
        // A revalidation is the pane's bar alone: the header's spinner is the first load's (UX-P3.10 push E, design-advisor follow-up 1).
        expect(sectionSpinner()).toBeNull();
        expect(skeletonRows()).toHaveLength(0);
        // Not a first load: nothing new is said, also two frames later, when an announcement would be there.
        await act(async () => {
            await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        });
        expect(said()).toBe('Uninstalled Moq');

        await hostSays(() => host.respond(host.requests('installed/get')[1], installed(A, [pkg('Serilog'), pkg('Moq'), pkg('xunit')]), 2));
        expect(names()).toEqual(['Moq', 'Serilog', 'xunit']);
        expect(list()).not.toHaveAttribute('aria-busy');
        // The Installed pane's bar; the Updates pane has its own while its check is unanswered (UX-P3.10).
        expect(screen.queryByRole('progressbar', { name: /installed packages/ })).toBeNull();
    });

    it('under @installed the Installed pane says its first load once; under @updates the region never holds the Installed sentence (UX-P4.fix-9)', async () => {
        const user = userEvent.setup();
        const C = '/w/Tool/Tool.csproj';
        const host = await mountWith([pkg('Serilog')]);
        await hostSays(() => host.respond(host.requests('updates/get')[0], { projectPath: A, updates: [] }, 1));
        const search = screen.getByTestId('sidebar-search-input');
        await user.type(search, '@installed');
        heard.length = 0;
        // The Updates pane is not mounted: only the Installed pane says its first load, once.
        await hostSays(() => host.event('session/changed', snapshot(2, B)));
        await waitFor(() => expect(said()).toBe('Loading installed packages'));
        await hostSays(() => host.respond(host.requests('installed/get').at(-1)!, installed(B, [pkg('xunit')]), 1));
        expect(names()).toEqual(['xunit']);
        expect(heard).toEqual(['Loading installed packages']);

        await user.clear(search);
        await user.type(search, '@updates');
        heard.length = 0;
        // The Installed pane is not mounted: its load says nothing, so the region holds the Updates pane's sentence.
        await hostSays(() => host.event('session/changed', snapshot(3, C)));
        expect(host.requests('installed/get').at(-1)!.payload).toEqual({ projectPath: C });
        await waitFor(() => expect(said()).toBe('Loading updates'));
        expect(heard).toEqual(['Loading updates']);
    });

    it('All Projects: each pane says its first load once, and a revalidation says nothing (UX-P4.fix-9)', async () => {
        const host = await mountWith([pkg('Serilog')]);
        heard.length = 0;
        await hostSays(() => host.event('session/changed', snapshot(2, ALL_PROJECTS)));
        await waitFor(() => expect(said()).toBe('Loading updates'));
        expect(heard).toEqual(['Loading installed packages', 'Loading updates']);
        const projects = [{ name: 'App', path: A }];
        const stream = host.requests('allProjects/installed')[0];
        await hostSays(() => host.chunk(stream, { kind: 'start', projects }));
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: A, projectName: 'App', result: installed(A, [pkg('Serilog')]) } }));
        await hostSays(() => host.respond(stream, { projectPaths: [A], errored: [] }));
        const updates = host.requests('allProjects/updates')[0];
        await hostSays(() => host.chunk(updates, { kind: 'start', projects }));
        await hostSays(() => host.chunk(updates, { kind: 'project', chunk: { projectPath: A, projectName: 'App', updates: [] } }));
        await hostSays(() => host.respond(updates, { projectPaths: [A] }));
        expect(screen.getByTestId('section-header-installed')).toHaveAccessibleName('Installed 1');
        // An invalidation of an installed key asks both streams again: a revalidation, not a first load.
        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
        expect(host.requests('allProjects/installed').length).toBeGreaterThan(1);
        expect(heard).toEqual(['Loading installed packages', 'Loading updates']);
    });

    it('a row-menu outcome with this surface\'s origin is said in status-live (UX-P4.fix-11)', async () => {
        const host = createFakeHost();
        render(<StoreProvider bus={host.bus} surface="sidebar"><SidebarView /></StoreProvider>);
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1, A)));
        await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }] }, 1));
        await hostSays(() => host.respond(host.requests('installed/get')[0], installed(A, [pkg('Serilog'), pkg('Moq')]), 1));
        // The main panel's menu: not said here.
        await hostSays(() => host.event('ops/completed', { ...removed('menu1', 'Serilog'), origin: 'main' }));
        await act(async () => {
            await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        });
        expect(said()).not.toContain('Uninstalled Serilog');
        // This view's menu: said here.
        await hostSays(() => host.event('ops/completed', { ...removed('menu2', 'Moq'), origin: 'sidebar' }));
        await waitFor(() => expect(said()).toBe('Uninstalled Moq'));
    });

    it('another project: its packages replace the list after skeleton rows, never mixed', async () => {
        const host = await mountWith([pkg('Serilog')]);
        await hostSays(() => host.event('session/changed', snapshot(2, B)));
        expect(screen.queryByTestId('sidebar-installed-list')).toBeNull();
        expect(skeletonRows()).toHaveLength(3);
        await hostSays(() => host.respond(host.requests('installed/get').at(-1)!, installed(B, [pkg('xunit')]), 1));
        expect(names()).toEqual(['xunit']);
    });

    it('an error is a banner with Retry; a list that is shown stays under it', async () => {
        const host = mount();
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1, A)));
        await hostSays(() => host.fail(host.requests('installed/get')[0], 'failed', 'dotnet is not installed'));
        const banner = screen.getByTestId('sidebar-installed-error');
        expect(banner).toHaveAttribute('role', 'alert');
        expect(banner).toHaveTextContent('Error: The installed packages could not be loaded: dotnet is not installed');
        // Loading has ended.
        expect(skeletonRows()).toHaveLength(0);

        await userEvent.click(within(banner).getByRole('button', { name: 'Retry' }));
        expect(host.requests('installed/get')).toHaveLength(2);
        expect(screen.queryByTestId('sidebar-installed-error')).toBeNull();
        await hostSays(() => host.respond(host.requests('installed/get')[1], installed(A, [pkg('Serilog')]), 1));
        expect(names()).toEqual(['Serilog']);

        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
        await hostSays(() => host.fail(host.requests('installed/get')[2], 'failed', 'timed out'));
        expect(screen.getByTestId('sidebar-installed-error')).toHaveTextContent('timed out');
        expect(names()).toEqual(['Serilog']);
    });

    it('empty states: no packages, no project, all projects, and a filter that matches nothing', async () => {
        const host = await mountWith([]);
        expect(screen.getByTestId('sidebar-installed-empty')).toHaveTextContent('No packages installed.');
        expect(screen.queryByRole('listbox')).toBeNull();
        // SB13 (UX-P3.7b): an empty project's header shows no count badge; the empty sentence says it.
        expect(screen.getByTestId('section-header-installed')).toHaveAccessibleName('Installed');
        expect(screen.getByTestId('section-box-installed').querySelector('.nuiget-badge--count')).toBeNull();

        await hostSays(() => host.event('session/changed', snapshot(2, '')));
        expect(screen.getByTestId('sidebar-installed-empty')).toHaveTextContent('No .NET projects found in this workspace.');
        // All Projects: the grouped sections over allProjects/installed (P5.10), skeleton rows until the first chunk.
        await hostSays(() => host.event('session/changed', snapshot(3, ALL_PROJECTS)));
        expect(host.requests('allProjects/installed')).toHaveLength(1);
        expect(screen.queryByTestId('sidebar-installed-empty')).toBeNull();
        expect(host.requests('installed/get')).toHaveLength(1);
    });

    it('the header line names the active source: "All Sources", a source by its name, an unknown one by its URL (X15, UX-P3.7b)', async () => {
        const host = await mountWith([pkg('Serilog')]);
        expect(screen.getByTestId('sidebar-source')).toHaveTextContent('All Sources');
        // The line is no part of the search landmark.
        expect(screen.getByRole('search')).not.toContainElement(screen.getByTestId('sidebar-source'));
        await hostSays(() => host.respond(host.requests('sources/list')[0], { sources: [{ name: 'nuget.org', url: 'https://api.nuget.org/v3/index.json', enabled: true }], failed: [] }));
        await hostSays(() => host.event('session/changed', { ...snapshot(2, A), selectedSource: 'https://api.nuget.org/v3/index.json' }));
        expect(screen.getByTestId('sidebar-source')).toHaveTextContent('Package source nuget.org');
        expect(screen.getByTestId('sidebar-source')).toHaveAttribute('title', 'https://api.nuget.org/v3/index.json');
        await hostSays(() => host.event('session/changed', { ...snapshot(3, A), selectedSource: 'https://feed.example/v3/index.json' }));
        expect(screen.getByTestId('sidebar-source')).toHaveTextContent('https://feed.example/v3/index.json');
    });

    it('a loading list shows the spinner and no count badge (SB13, UX-P3.7b)', async () => {
        const host = mount();
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1, A)));
        await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }] }, 1));
        expect(screen.getByTestId('section-box-installed').querySelector('.nuiget-spinner')).not.toBeNull();
        expect(screen.getByTestId('section-box-installed').querySelector('.nuiget-badge--count')).toBeNull();
    });

    it('All Projects tree: an empty project and an unsupported one say so in a leaf, a failed one in a banner with Retry; Left and Right fold a project row (UX-P3.7c)', async () => {
        const user = userEvent.setup();
        const host = await mountWith([pkg('Serilog')]);
        const C = '/w/Old/Old.csproj';
        const D = '/w/Bad/Bad.csproj';
        await hostSays(() => host.event('session/changed', snapshot(2, ALL_PROJECTS)));
        const stream = host.requests('allProjects/installed')[0];
        await hostSays(() => host.chunk(stream, { kind: 'start', projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }, { name: 'Old', path: C }, { name: 'Bad', path: D }] }));
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: A, projectName: 'App', result: { projectPath: A, fidelity: 'authoritative', isCpm: false, packages: [pkg('Serilog')] } } }));
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: B, projectName: 'Lib', result: { projectPath: B, fidelity: 'authoritative', isCpm: false, packages: [] } } }));
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: C, projectName: 'Old', result: { projectPath: C, fidelity: 'authoritative', isCpm: false, packages: [pkg('Moq')], unsupported: { reason: 'sdk-too-old', message: 'needs SDK 10' } } } }));
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: D, projectName: 'Bad', error: 'boom' } }));
        await hostSays(() => host.respond(stream, { projectPaths: [A, B, C, D], errored: [{ projectPath: D, error: 'boom' }] }));

        expect(screen.getByTestId('sidebar-installed-empty-lib')).toHaveTextContent('No packages installed.');
        expect(screen.getByTestId('sidebar-installed-unsupported-old')).toHaveTextContent('Unsupported project: needs SDK 10');
        // An unsupported project's rows are read-only: no uninstall button.
        expect(within(screen.getByTestId('package-row-moq')).queryByTestId('row-action-uninstall')).toBeNull();
        // A failed project is a banner above the tree, never inside a treeitem.
        const banner = screen.getByTestId('sidebar-installed-error-bad');
        expect(screen.getByRole('tree')).not.toContainElement(banner);
        await user.click(within(banner).getByRole('button', { name: 'Retry' }));
        expect(host.requests('allProjects/installed').length).toBeGreaterThan(1);
        // Left folds a project row, Right unfolds it.
        const app = within(screen.getByTestId('group-row-project-app')).getByRole('treeitem');
        await user.click(app);
        await user.keyboard('{ArrowLeft}');
        expect(app).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByTestId('package-row-serilog')).toBeNull();
        await user.keyboard('{ArrowRight}');
        expect(app).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByTestId('package-row-serilog')).toBeInTheDocument();
    });

    it('All Projects: one tree with a folder row per workspace folder and a project row under it, in folder order; uninstall sends the row\'s project', async () => {
        const user = userEvent.setup();
        const menus = recordRowMenus();
        const host = await mountWith([pkg('Serilog')]);
        const B = '/w2/Lib/Lib.csproj';
        await hostSays(() => host.event('session/changed', snapshot(2, ALL_PROJECTS)));
        const stream = host.requests('allProjects/installed')[0];
        const projects = [{ name: 'App', path: A, workspaceFolder: 'w1' }, { name: 'Lib', path: B, workspaceFolder: 'w2' }];
        await hostSays(() => host.chunk(stream, { kind: 'start', projects }));
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: A, projectName: 'App', workspaceFolder: 'w1', result: { projectPath: A, fidelity: 'authoritative', isCpm: false, packages: [pkg('Serilog')] } } }));
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: B, projectName: 'Lib', workspaceFolder: 'w2', result: { projectPath: B, fidelity: 'provisional', isCpm: false, packages: [pkg('Moq'), pkg('xunit')] } } }));
        await hostSays(() => host.respond(stream, { projectPaths: [A, B], errored: [] }));

        expect(screen.getByTestId('section-header-installed')).toHaveAccessibleName('Installed 3');
        // SB10 (UX-P3.7b): a provisional project's header says so under All Projects; an authoritative one does not.
        expect(screen.getByTestId('sidebar-installed-provisional-lib')).toHaveTextContent('Provisional');
        expect(screen.queryByTestId('sidebar-installed-provisional-app')).toBeNull();
        // D48 (UX-P3.7c): one tree, a folder row per workspace folder at level 1, its projects at level 2, their packages at level 3.
        const tree = screen.getByRole('tree');
        expect(tree).toHaveAttribute('data-testid', 'sidebar-installed-list');
        // In folder order: w1's rows before w2's.
        expect([...document.querySelectorAll('[data-testid^="group-row-folder-"]')].map(row => row.getAttribute('data-testid'))).toEqual(['group-row-folder-w1', 'group-row-folder-w2']);
        for (const [testId, level] of [['group-row-folder-w1', '1'], ['group-row-folder-w2', '1'], ['group-row-project-app', '2'], ['group-row-project-lib', '2']] as const) {
            expect(within(screen.getByTestId(testId)).getByRole('treeitem')).toHaveAttribute('aria-level', level);
        }
        expect(within(screen.getByTestId('group-row-project-lib')).getByTestId('section-header-project-lib')).toHaveTextContent('Lib');
        expect(within(screen.getByTestId('group-row-project-lib')).getByTestId('sidebar-installed-provisional-lib')).toBeInTheDocument();
        const moq = within(screen.getByTestId('package-row-moq')).getByRole('treeitem');
        expect(moq).toHaveAttribute('aria-level', '3');
        await user.click(moq);
        // Enter opens the row on its own project's Installed tab (UX-P4.2b).
        await user.keyboard('{Enter}');
        expect(host.requests('ui/viewPackage').map(request => request.payload)).toEqual([expect.objectContaining({ packageId: 'Moq', projectPath: B, tab: 'installed' })]);
        await user.keyboard('{Delete}');
        expect(screen.getByTestId('confirm-dialog')).toHaveAccessibleName('Uninstall Moq from Lib?');
        await user.click(screen.getByTestId('confirm-dialog-confirm'));
        expect(host.requests('ops/remove').map(request => request.payload)).toEqual([{ projectPath: B, packageId: 'Moq' }]);
        await user.keyboard('{Shift>}{F10}{/Shift}');
        expect(menus.contexts[0]).toMatchObject({ packageId: 'Moq', webviewSection: 'installedRow', projectPath: B });
        // Both panes are trees in one document (UX-P3.7d): the Updates tree's group ids are prefixed, so each hook is there once.
        const updates = host.requests('allProjects/updates')[0];
        await hostSays(() => host.chunk(updates, { kind: 'start', projects }));
        await hostSays(() => host.chunk(updates, { kind: 'project', chunk: { projectPath: A, projectName: 'App', workspaceFolder: 'w1', updates: [] } }));
        await hostSays(() => host.chunk(updates, { kind: 'project', chunk: { projectPath: B, projectName: 'Lib', workspaceFolder: 'w2', updates: [] } }));
        await hostSays(() => host.respond(updates, { projectPaths: [A, B] }));
        expect(screen.getAllByTestId('group-row-folder-w1')).toHaveLength(1);
        expect(screen.getAllByTestId('group-row-updates-folder-w1')).toHaveLength(1);
        expect(screen.getAllByTestId('group-row-project-app')).toHaveLength(1);
        expect(screen.getAllByTestId('group-row-updates-project-app')).toHaveLength(1);
        const results = await axe(document.body);
        expect(results).toHaveNoViolations();
        expect(axeRuleOutcome(results, 'aria-required-children')).toBe('passes');
    });

    // SB14 (UX-P3.8, design-advisor ruling of 2026-11-13): the box claims the focus once, only while the side bar's document
    // has the focus and nothing in it does; `document.hasFocus` is stubbed, jsdom having no window focus of its own.
    it('SB14: the box takes the focus at mount when the sidebar document has the focus and nothing in it does', () => {
        const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
        try {
            mount();
            expect(document.activeElement).toBe(screen.getByTestId('sidebar-search-input'));
        } finally {
            hasFocus.mockRestore();
        }
    });

    it('SB14: a document without the focus at mount leaves the body active, and its first focus gain moves the focus to the box', () => {
        const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
        try {
            mount();
            expect(document.activeElement).toBe(document.body);
            hasFocus.mockReturnValue(true);
            act(() => { window.dispatchEvent(new FocusEvent('focus')); });
            expect(document.activeElement).toBe(screen.getByTestId('sidebar-search-input'));
        } finally {
            hasFocus.mockRestore();
        }
    });

    it('SB14: a focus gain while another element holds the focus leaves it there', () => {
        const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
        try {
            mount();
            const toggle = screen.getByTestId('section-header-installed');
            toggle.focus();
            hasFocus.mockReturnValue(true);
            act(() => { window.dispatchEvent(new FocusEvent('focus')); });
            expect(document.activeElement).toBe(toggle);
        } finally {
            hasFocus.mockRestore();
        }
    });

    it('SB14: under StrictMode the box claims at mount once, and a later focus gain with nothing focused claims again', () => {
        const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
        try {
            const host = createFakeHost();
            render(<StrictMode><StoreProvider bus={host.bus}><SidebarView /></StoreProvider></StrictMode>);
            const search = screen.getByTestId('sidebar-search-input');
            expect(document.activeElement).toBe(search);
            search.blur();
            act(() => { window.dispatchEvent(new FocusEvent('focus')); });
            expect(document.activeElement).toBe(search);
        } finally {
            hasFocus.mockRestore();
        }
    });

    // UX-P4.fix-4 (design-advisor ruling of 2026-11-17): the side bar's document lives for the session, so the box claims on
    // every focus gain with nothing focused, as the Extensions view focuses its box whenever the view takes the focus.
    it('SB14: every focus gain with nothing focused moves the focus to the box', () => {
        const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
        try {
            mount();
            const search = screen.getByTestId('sidebar-search-input');
            expect(document.activeElement).toBe(search);
            for (let gain = 0; gain < 2; gain++) {
                search.blur();
                expect(document.activeElement).toBe(document.body);
                act(() => { window.dispatchEvent(new FocusEvent('blur')); window.dispatchEvent(new FocusEvent('focus')); });
                expect(document.activeElement).toBe(search);
            }
        } finally {
            hasFocus.mockRestore();
        }
    });

    it('SB14: a focus gain that a pointer press in the document caused claims nothing; the next gain without one claims', () => {
        const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
        try {
            mount();
            expect(document.activeElement).toBe(document.body);
            hasFocus.mockReturnValue(true);
            act(() => { fireEvent.pointerDown(document.body); window.dispatchEvent(new FocusEvent('focus')); });
            expect(document.activeElement).toBe(document.body);
            act(() => { window.dispatchEvent(new FocusEvent('blur')); window.dispatchEvent(new FocusEvent('focus')); });
            expect(document.activeElement).toBe(screen.getByTestId('sidebar-search-input'));
        } finally {
            hasFocus.mockRestore();
        }
    });

    it('SB14: a focus gain while a dialog is open leaves the focus in the dialog', async () => {
        const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
        try {
            const user = userEvent.setup();
            await mountWith([pkg('Serilog'), pkg('Moq')]);
            await user.click(option('Serilog'));
            await user.keyboard('{Delete}');
            const cancel = screen.getByTestId('confirm-dialog-cancel');
            expect(cancel).toHaveFocus();
            act(() => { window.dispatchEvent(new FocusEvent('blur')); window.dispatchEvent(new FocusEvent('focus')); });
            expect(cancel).toHaveFocus();
            await user.click(cancel);
            expectFocusAfterClose('sidebar-delete-confirm-cancel');
        } finally {
            hasFocus.mockRestore();
        }
    });

    it('SB14: the focus listener is removed on unmount', () => {
        const remove = vi.spyOn(window, 'removeEventListener');
        const removeFromDocument = vi.spyOn(document, 'removeEventListener');
        try {
            const host = createFakeHost();
            const { unmount } = render(<StoreProvider bus={host.bus}><SidebarView /></StoreProvider>);
            unmount();
            expect(remove).toHaveBeenCalledWith('focus', expect.any(Function));
            // Form B's two other listeners (UX-P4.fix-4): the focus loss and the press in the document.
            expect(remove).toHaveBeenCalledWith('blur', expect.any(Function));
            expect(removeFromDocument).toHaveBeenCalledWith('pointerdown', expect.any(Function), true);
        } finally {
            remove.mockRestore();
            removeFromDocument.mockRestore();
        }
    });

    it('the search box filters the installed packages by id, and the host can ask for the focus to be there', async () => {
        const host = await mountWith([pkg('Serilog'), pkg('Serilog.Sinks.Console'), pkg('Moq')]);
        const search = screen.getByTestId('sidebar-search-input');
        expect(search).toHaveAccessibleName('Search packages, or filter with @installed or @updates');
        expect(screen.getByRole('search')).toContainElement(search);
        await userEvent.type(search, '@installed SERI');
        expect(names()).toEqual(['Serilog', 'Serilog.Sinks.Console']);
        // The count reads the filter, "k of N" in the badge's place (DS-COPY-5, UX-P3.7b).
        expect(screen.getByTestId('section-header-installed')).toHaveAccessibleName('Installed 2 of 3');
        await userEvent.type(search, 'x');
        expect(screen.getByTestId('sidebar-installed-empty')).toHaveTextContent('No installed packages match "SERIx".');
        await userEvent.clear(search);
        expect(names()).toEqual(['Moq', 'Serilog', 'Serilog.Sinks.Console']);

        await userEvent.click(option('Moq'));
        expect(search).not.toHaveFocus();
        await hostSays(() => host.event('ui/focusSearch', {}));
        expect(search).toHaveFocus();
    });

    it('the section collapses and expands; a click selects a row', async () => {
        await mountWith([pkg('Serilog'), pkg('Moq')]);
        const toggle = screen.getByTestId('section-header-installed');
        expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await userEvent.click(option('Moq'));
        expect(option('Moq')).toHaveAttribute('aria-selected', 'true');
        expect(option('Serilog')).toHaveAttribute('aria-selected', 'false');
        await userEvent.click(toggle);
        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByRole('listbox')).toBeNull();
        await userEvent.click(toggle);
        expect(names()).toEqual(['Moq', 'Serilog']);
        expect(option('Moq')).toHaveAttribute('aria-selected', 'true');
    });

    it('has no axe violations: loading, a list with every kind of row, a banner, and empty', async () => {
        const host = mount();
        expect(await axe(document.body)).toHaveNoViolations();
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1, A)));
        await hostSays(() => host.respond(host.requests('installed/get')[0], installed(A, [
            pkg('Serilog'),
            pkg('Central', { declaration: 'central' }),
            pkg('Broken', { version: '', versionType: 'unresolved', declaration: 'unresolved' }),
            pkg('Busy'),
        ], { fidelity: 'provisional', isCpm: true }), 1));
        await hostSays(() => host.event('ops/progress', running('op1', 'Busy')));
        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
        const results = await axe(document.body);
        expect(results).toHaveNoViolations();
        expect(['nested-interactive', 'aria-required-children', 'aria-hidden-focus'].map(rule => axeRuleOutcome(results, rule))).toEqual(['passes', 'passes', 'passes']);

        await hostSays(() => host.respond(host.requests('installed/get')[1], installed(A, [], { unsupported: { reason: 'sdk-too-old', message: 'requires .NET SDK 10 or newer' } }), 2));
        expect(screen.getByTestId('sidebar-installed-empty')).toHaveTextContent('No packages to show.');
        expect(await axe(document.body)).toHaveNoViolations();
    });
});

// UX-P7.fix-3 (design-advisor and architecture-advisor opening rulings of 2026-12-06): after a row's actions menu closes, the side
// bar's next focused moment gives that row back, before SB14's claim of the search box, whichever listener runs first; the debt
// survives a restore and ends on a pointer or key press in the document or at a gain that finds another element focused. The
// workbench's part is simulated: the row loses the focus to <body> when the menu opens, the window's blur, then its focus.
describe('sidebar: the focus after a row\'s actions menu (UX-P7.fix-3)', () => {
    const FEED = 'https://feed.example/v3/index.json';
    let removeLayout: () => void;
    let hasFocus: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        removeLayout = installFakeLayout({ viewport: 240, row: 22 });
        hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    });

    afterEach(() => {
        hasFocus.mockRestore();
        removeLayout();
    });

    /** A side bar on project A (a CPM project) with Serilog and the central Newtonsoft.Json installed and an update for each. */
    async function mountUpdates(): Promise<FakeHost> {
        const host = await mountWith([pkg('Serilog', { version: '3.0.0' }), pkg('Newtonsoft.Json', { version: '13.0.1', declaration: 'central' })], { isCpm: true });
        await waitFor(() => expect(host.requests('updates/get').length).toBeGreaterThan(0));
        await hostSays(() => host.respond(host.requests('updates/get')[0], { projectPath: A, updates: [
            { id: 'Serilog', installedVersion: '3.0.0', latestVersion: '3.1.0', sourceUrl: FEED },
            { id: 'Newtonsoft.Json', installedVersion: '13.0.1', latestVersion: '13.0.3', sourceUrl: FEED },
        ] }, 1));
        return host;
    }
    const updatesList = (): HTMLElement => screen.getByTestId('sidebar-updates-list');
    const updateOption = (id: string): HTMLElement => within(within(updatesList()).getByTestId(`package-row-${id.toLowerCase()}`)).getByRole('option');
    const search = (): HTMLElement => screen.getByTestId('sidebar-search-input');
    /** The menu takes the workbench's focus: the row loses it to <body> and the window blurs. */
    const menuOpens = (): void => act(() => {
        (document.activeElement as HTMLElement | null)?.blur();
        window.dispatchEvent(new FocusEvent('blur'));
    });
    /** The side bar's document gains the focus again (the menu, its picker or the modal closed, or the view was focused). */
    const gain = (): void => act(() => {
        window.dispatchEvent(new FocusEvent('focus'));
    });

    it('a right-click on an Updates row: the next focus gain gives that row back, never the search box', async () => {
        const user = userEvent.setup();
        await mountUpdates();
        await user.pointer({ keys: '[MouseRight]', target: updateOption('Serilog') });
        menuOpens();
        expect(document.activeElement).toBe(document.body);
        gain();
        expect(document.activeElement).toBe(updateOption('Serilog'));
        expect(search()).not.toHaveFocus();
    });

    it('Shift+F10 on the focused row, and Ctrl+Enter on a central row (the actions menu): the row each time', async () => {
        const user = userEvent.setup();
        const menus = recordRowMenus();
        await mountUpdates();
        await user.click(updateOption('Serilog'));
        await user.keyboard('{Shift>}{F10}{/Shift}');
        menuOpens();
        gain();
        expect(document.activeElement).toBe(updateOption('Serilog'));

        await user.click(updateOption('Newtonsoft.Json'));
        await user.keyboard('{Control>}{Enter}{/Control}');
        expect(menus.contexts.map(context => context.packageId)).toEqual(['Serilog', 'Newtonsoft.Json']);
        menuOpens();
        gain();
        expect(document.activeElement).toBe(updateOption('Newtonsoft.Json'));
    });

    it('two focused moments after the menu (a picker, then the central modal), <body> active between: the row both times', async () => {
        const user = userEvent.setup();
        await mountUpdates();
        await user.pointer({ keys: '[MouseRight]', target: updateOption('Newtonsoft.Json') });
        for (let moment = 0; moment < 2; moment++) {
            menuOpens();
            expect(document.activeElement).toBe(document.body);
            gain();
            expect(document.activeElement).toBe(updateOption('Newtonsoft.Json'));
        }
    });

    it('the row gone before the focus gain (updated or uninstalled): the Installed list\'s tab stop, never <body>; with no row left, the search box', async () => {
        const user = userEvent.setup();
        const host = await mountUpdates();
        await user.pointer({ keys: '[MouseRight]', target: updateOption('Serilog') });
        menuOpens();
        await hostSays(() => host.invalidate([[resourceKeys.updates(A, false), 2]]));
        await hostSays(() => host.respond(host.requests('updates/get').at(-1)!, { projectPath: A, updates: [{ id: 'Newtonsoft.Json', installedVersion: '13.0.1', latestVersion: '13.0.3', sourceUrl: FEED }] }, 2));
        expect(within(updatesList()).queryByTestId('package-row-serilog')).toBeNull();
        gain();
        // `restoreFocus`'s order from a row that left: the first list's tab stop in the document, the Installed pane's.
        expect(document.activeElement).not.toBe(document.body);
        expect(screen.getByTestId('sidebar-installed-list')).toContainElement(document.activeElement as HTMLElement);
        expect(document.activeElement).toHaveAttribute('tabindex', '0');

        // No list row left anywhere: the order ends on the first tabbable, the search box.
        await user.pointer({ keys: '[MouseRight]', target: updateOption('Newtonsoft.Json') });
        menuOpens();
        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2], [resourceKeys.updates(A, false), 3]]));
        await hostSays(() => host.respond(host.requests('installed/get').at(-1)!, installed(A, [], { isCpm: true }), 2));
        await hostSays(() => host.respond(host.requests('updates/get').at(-1)!, { projectPath: A, updates: [] }, 3));
        expect(screen.queryAllByRole('option')).toHaveLength(0);
        gain();
        expect(document.activeElement).toBe(search());
    });

    it('a pointer press, or a key press, in the document after the menu: the debt ends and SB14 applies', async () => {
        const user = userEvent.setup();
        await mountUpdates();
        await user.pointer({ keys: '[MouseRight]', target: updateOption('Serilog') });
        menuOpens();
        // A pointer press: the gain it causes claims nothing; the next gain without one claims the box.
        act(() => { fireEvent.pointerDown(document.body); });
        gain();
        expect(document.activeElement).toBe(document.body);
        menuOpens();
        gain();
        expect(document.activeElement).toBe(search());

        await user.pointer({ keys: '[MouseRight]', target: updateOption('Serilog') });
        menuOpens();
        // A key press: the gain gives the box, as with no debt.
        act(() => { fireEvent.keyDown(document.body, { key: 'a' }); });
        gain();
        expect(document.activeElement).toBe(search());
    });

    it('the focus on another element at the gain: it stays there and nothing is owed after', async () => {
        const user = userEvent.setup();
        await mountUpdates();
        await user.pointer({ keys: '[MouseRight]', target: updateOption('Serilog') });
        menuOpens();
        const toggle = screen.getByTestId('section-header-installed');
        act(() => { toggle.focus(); });
        gain();
        expect(document.activeElement).toBe(toggle);
        menuOpens();
        gain();
        expect(document.activeElement).toBe(search());
    });

    it('the document without the focus: no focus() until a gain finds it focused', async () => {
        const user = userEvent.setup();
        await mountUpdates();
        await user.pointer({ keys: '[MouseRight]', target: updateOption('Serilog') });
        menuOpens();
        hasFocus.mockReturnValue(false);
        gain();
        expect(document.activeElement).toBe(document.body);
        hasFocus.mockReturnValue(true);
        gain();
        expect(document.activeElement).toBe(updateOption('Serilog'));
    });

    it('a contextmenu outside a row: nothing is owed and the gain gives the box', async () => {
        await mountUpdates();
        act(() => { fireEvent.contextMenu(screen.getByTestId('section-header-updates')); });
        menuOpens();
        gain();
        expect(document.activeElement).toBe(search());
    });
});

describe('sidebar: what a row shows and allows', () => {
    it('shownVersion', () => {
        expect(shownVersion(pkg('A', { version: '1.2.3' }))).toBe('1.2.3');
        expect(shownVersion(pkg('A', { version: '1.2.3', resolvedVersion: '1.2.4' }))).toBe('1.2.3');
        expect(shownVersion(pkg('A', { version: '1.*', versionType: 'floating', resolvedVersion: '1.9.0' }))).toBe('1.9.0');
        expect(shownVersion(pkg('A', { version: '1.*', versionType: 'floating' }))).toBe('1.*');
        expect(shownVersion(pkg('A', { version: '[1,2)', versionType: 'range', resolvedVersion: '1.5.0' }))).toBe('1.5.0');
        expect(shownVersion(pkg('A', { version: '', versionType: 'unresolved', declaration: 'unresolved' }))).toBe('unresolved');
        expect(shownVersion(pkg('A', { version: '$(V)', declaration: 'unresolved' }))).toBe('unresolved');
    });

    it('whyNotUpdatable', () => {
        const result = installed(A, []);
        expect(whyNotUpdatable(pkg('A'), result)).toBeUndefined();
        expect(whyNotUpdatable(pkg('A', { declaration: 'central' }), result)).toBeUndefined();
        expect(whyNotUpdatable(pkg('A', { declaration: 'central-override' }), result)).toBeUndefined();
        expect(whyNotUpdatable(pkg('A', { declaration: 'unresolved' }), result)).toBe('A cannot be updated: its reference could not be resolved');
        expect(whyNotUpdatable(pkg('A', { declaration: 'central' }), { ...result, unsupported: { reason: 'packages-config', message: 'uses packages.config' } })).toBe('A cannot be updated: uses packages.config');
    });

    it('whyNotRemovable', () => {
        const result = installed(A, []);
        expect(whyNotRemovable(pkg('A'), result)).toBeUndefined();
        expect(whyNotRemovable(pkg('A'), { ...result, fidelity: 'provisional' })).toBeUndefined();
        expect(whyNotRemovable(pkg('A', { declaration: 'unresolved' }), result)).toBe('A cannot be uninstalled: its reference could not be resolved');
        expect(whyNotRemovable(pkg('A', { isImplicit: true }), result)).toBe('A is added by the .NET SDK and cannot be uninstalled');
        expect(whyNotRemovable(pkg('A', { declaration: 'props' }), result)).toBe('A is declared in an imported props file and cannot be uninstalled from the project');
        // A centrally managed package uninstalls from its project; its central entry stays (ADR-004).
        expect(whyNotRemovable(pkg('A', { declaration: 'central' }), result)).toBeUndefined();
        expect(whyNotRemovable(pkg('A', { declaration: 'central-override' }), result)).toBeUndefined();
        // An unsupported project comes first: nothing in it can be changed.
        expect(whyNotRemovable(pkg('A', { declaration: 'central' }), { ...result, unsupported: { reason: 'packages-config', message: 'uses packages.config' } })).toBe('A cannot be uninstalled: uses packages.config');
    });
});

describe('sidebar: vulnerability and deprecation marks (UX-P5.4)', () => {
    let removeLayout: () => void;

    beforeEach(() => {
        removeLayout = installFakeLayout({ viewport: 400, row: 22 });
    });

    afterEach(() => {
        removeLayout();
    });

    const high = { severity: 'High' as const, advisoryUrl: 'https://github.com/advisories/x' };
    const deprecation = { reasons: ['Legacy'], alternatePackage: { id: 'Moq.Next' } };
    const badgeLabels = (id: string): string[] => [...row(id).querySelectorAll('.nuiget-badge')].map(badge => badge.firstChild?.textContent ?? '');
    const settle = (): HTMLElement => screen.getByTestId('sidebar-settle');

    async function withMetadata(packages: InstalledPackage[], metadata: PackageMetadataLite[]): Promise<FakeHost> {
        const host = await mountWith(packages);
        await waitFor(() => expect(host.requests('transitive/metadata').length).toBeGreaterThan(0));
        await hostSays(() => host.respond(host.requests('transitive/metadata')[0], { metadata }));
        return host;
    }

    it('an Installed row shows CPM, then the severity, then Deprecated, the main panel\'s marks in their order; axe finds nothing', async () => {
        await withMetadata(
            [pkg('Moq', { version: '4.20.0', declaration: 'central' }), pkg('Serilog', { version: '3.0.0' })],
            [{ id: 'Moq', version: '4.20.0', vulnerabilities: [high], deprecation }, { id: 'Serilog', version: '3.0.0', vulnerabilities: [] }],
        );
        expect(badgeLabels('Moq')).toEqual(['CPM', 'High', 'Deprecated']);
        expect(within(row('Moq')).getByTestId('row-vulnerability')).toBeInTheDocument();
        expect(within(row('Moq')).getByTestId('row-deprecation')).toBeInTheDocument();
        expect(option('Moq')).toHaveAccessibleDescription(/1 known vulnerability, High severity/);
        expect(option('Moq')).toHaveAccessibleDescription(/This version is deprecated: it is legacy and no longer maintained\. Use Moq\.Next instead\./);
        // A clear row has no mark and no badge slot.
        expect(row('Serilog').querySelector('.nuiget-row-badges')).toBeNull();
        const results = await axe(list());
        expect(results).toHaveNoViolations();
    });

    it('an unknown row shows no mark: no answer yet, or an entry without the field', async () => {
        const host = await mountWith([pkg('Moq', { version: '4.20.0' })]);
        expect(row('Moq').querySelector('.nuiget-badge')).toBeNull();
        await waitFor(() => expect(host.requests('transitive/metadata').length).toBeGreaterThan(0));
        await hostSays(() => host.respond(host.requests('transitive/metadata')[0], { metadata: [{ id: 'Moq', version: '4.20.0' }] }));
        expect(row('Moq').querySelector('.nuiget-badge')).toBeNull();
        expect(await axe(list())).toHaveNoViolations();
    });

    it('under All Projects a row reads its own project\'s metadata', async () => {
        const host = mount();
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1, ALL_PROJECTS)));
        await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }, 1));
        await waitFor(() => expect(host.requests('allProjects/installed').length).toBeGreaterThan(0));
        const [stream] = host.requests('allProjects/installed');
        await hostSays(() => host.chunk(stream, { kind: 'start', projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }));
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: A, projectName: 'App', result: installed(A, [pkg('Moq', { version: '4.20.0' })]) } }));
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: B, projectName: 'Lib', result: installed(B, [pkg('Moq', { version: '4.18.0' })]) } }));
        // Only Lib's Moq is vulnerable: App's row keeps no mark.
        await hostSays(() => host.chunk(stream, { kind: 'metadata', projectPath: A, packages: [{ id: 'Moq', version: '4.20.0', vulnerabilities: [] }] }));
        await hostSays(() => host.chunk(stream, { kind: 'metadata', projectPath: B, packages: [{ id: 'Moq', version: '4.18.0', vulnerabilities: [high] }] }));
        await hostSays(() => host.respond(stream, { projectPaths: [A, B], errored: [] }));
        const marked = [...screen.getByTestId('sidebar-installed-list').querySelectorAll('.nuiget-row-option')].map(item => item.querySelector('[data-testid="row-vulnerability"]') !== null);
        expect(marked).toEqual([false, true]);
        expect(await axe(screen.getByTestId('sidebar-installed-list'))).toHaveNoViolations();
    });

    it('an Updates row shows its installed version\'s severity, named in its title, and never Deprecated', async () => {
        const host = await withMetadata([pkg('Moq', { version: '4.20.0' })], [{ id: 'Moq', version: '4.20.0', vulnerabilities: [high], deprecation }]);
        await waitFor(() => expect(host.requests('updates/get').length).toBeGreaterThan(0));
        await hostSays(() => host.respond(host.requests('updates/get')[0], { projectPath: A, updates: [{ id: 'Moq', installedVersion: '4.20.0', latestVersion: '4.21.0' }] }, 1));
        const update = within(screen.getByTestId('sidebar-updates-list')).getByTestId('package-row-moq');
        expect(within(update).getByTestId('row-vulnerability')).toBeInTheDocument();
        expect(within(update).getByRole('option')).toHaveAccessibleDescription(/Installed 4\.20\.0: 1 known vulnerability, High severity/);
        expect(within(update).queryByTestId('row-deprecation')).toBeNull();
        expect(await axe(screen.getByTestId('sidebar-updates-list'))).toHaveNoViolations();
    });

    it('the settle marker is pending from the list\'s answer until its metadata settles, latched per view, never on a re-ask', async () => {
        const host = await mountWith([pkg('Moq', { version: '4.20.0' })]);
        expect(settle()).toHaveAttribute('data-pending');
        await waitFor(() => expect(host.requests('transitive/metadata').length).toBeGreaterThan(0));
        await hostSays(() => host.respond(host.requests('transitive/metadata')[0], { metadata: [{ id: 'Moq', version: '4.20.0', vulnerabilities: [] }] }));
        expect(settle()).not.toHaveAttribute('data-pending');
        // A revalidation asks again; the view stays settled.
        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
        await waitFor(() => expect(host.requests('installed/get').length).toBeGreaterThan(1));
        await hostSays(() => host.respond(host.requests('installed/get').at(-1)!, installed(A, [pkg('Moq', { version: '4.21.0' })]), 2));
        expect(settle()).not.toHaveAttribute('data-pending');
        // Another view is pending again from its own list's answer until its own metadata settles.
        await hostSays(() => host.event('session/changed', snapshot(2, B)));
        await waitFor(() => expect(host.requests('installed/get').some(request => request.payload.projectPath === B)).toBe(true));
        await hostSays(() => host.respond(host.requests('installed/get').filter(request => request.payload.projectPath === B).at(-1)!, installed(B, [pkg('Polly', { version: '8.0.0' })]), 1));
        expect(settle()).toHaveAttribute('data-pending');
        await waitFor(() => expect(host.requests('transitive/metadata').length).toBeGreaterThan(1));
        await hostSays(() => host.respond(host.requests('transitive/metadata').at(-1)!, { metadata: [{ id: 'Polly', version: '8.0.0', vulnerabilities: [] }] }));
        expect(settle()).not.toHaveAttribute('data-pending');
    });

    // The fan-out's metadata chunks come before its answer and `metadataSettled` is the answer with no ask outstanding, so the All
    // Projects view is settled at its answer: the marker is never pending there on a first ask.
    it('under All Projects the settle marker is never pending: the fan-out\'s metadata settles with its answer', async () => {
        const host = mount();
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1, ALL_PROJECTS)));
        await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }] }, 1));
        await waitFor(() => expect(host.requests('allProjects/installed').length).toBeGreaterThan(0));
        const [stream] = host.requests('allProjects/installed');
        await hostSays(() => host.chunk(stream, { kind: 'start', projects: [{ name: 'App', path: A }] }));
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: A, projectName: 'App', result: installed(A, [pkg('Moq', { version: '4.20.0' })]) } }));
        // Before the answer nothing is pending: the list has not answered.
        expect(settle()).not.toHaveAttribute('data-pending');
        await hostSays(() => host.chunk(stream, { kind: 'metadata', projectPath: A, packages: [{ id: 'Moq', version: '4.20.0', vulnerabilities: [] }] }));
        await hostSays(() => host.respond(stream, { projectPaths: [A], errored: [] }));
        expect(settle()).not.toHaveAttribute('data-pending');
    });
});
