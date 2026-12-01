import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALL_PROJECTS, resourceKeys, type InstalledPackage, type NuGetSource, type PackageMetadata, type SessionSnapshot } from '../../../../protocol';
import { createFakeHost, type FakeHost } from '../../../shared/bus/testSupport';
import { axeRuleOutcome, expectFocusAfterClose, expectFocusKept, expectFocusOnListTabStop, installFakeLayout } from '../../../shared/primitives/testSupport';
import { StoreProvider } from '../../../shared/store/StoreProvider';
import { MainShell } from '../../MainShell';
import { InstalledTab } from '../installed/InstalledTab';
import { BrowseList } from '../search/BrowseList';
import { UpdatesTab } from '../updates/UpdatesTab';
import { boundedVersions, DetailsPane, primaryAction, VERSION_BOUND } from './DetailsPane';
import { COPIED_MS } from './markdown';

const A = '/w/App/App.csproj';
const B = '/w/Lib/Lib.csproj';
const FEED = 'https://feed.example/v3/index.json';
const LOCAL = '/packages';
const SOURCES: NuGetSource[] = [{ name: 'feed', url: FEED, enabled: true }, { name: 'local', url: LOCAL, enabled: true, isLocal: true }];
const snapshot = (rev: number, selectedProject = A): SessionSnapshot => ({ rev, selectedProject, selectedSource: 'all', includePrerelease: false, restoreEnabled: true, origin: 'host' });
const pkg = (id: string, version: string, changes: Partial<InstalledPackage> = {}): InstalledPackage => ({ id, version, versionType: 'standard', declaration: 'project', ...changes });
const metadata = (id: string, version: string, changes: Partial<PackageMetadata> = {}): PackageMetadata => ({ id, version, description: `About ${id}`, authors: 'Ada', dependencies: [], ...changes });

const hostSays = (say: () => void): Promise<void> => act(async () => {
    say();
    await Promise.resolve();
});

/** The panel on project A, its packages listed; `heard` records what the details pane announces (UX-P4.6). */
async function mountReady(packages: InstalledPackage[] = [pkg('Serilog', '3.0.0')], isCpm = false, unsupported?: { reason: 'sdk-too-old'; message: string }, heard?: string[]): Promise<FakeHost> {
    const host = createFakeHost();
    render(
        <StoreProvider bus={host.bus}>
            <MainShell
                installed={view => <InstalledTab {...view} />}
                updates={view => <UpdatesTab {...view} />}
                browse={view => <BrowseList {...view} />}
                details={view => <DetailsPane {...view} announce={message => { heard?.push(message); view.announce(message); }} />}
            />
        </StoreProvider>,
    );
    await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
    await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }, 1));
    await hostSays(() => host.respond(host.requests('installed/get')[0], { projectPath: A, fidelity: 'authoritative', isCpm, packages, ...(unsupported === undefined ? {} : { unsupported }) }, 1));
    await hostSays(() => host.respond(host.requests('sources/list')[0], { sources: SOURCES, failed: [] }, 1));
    return host;
}

const pane = (): HTMLElement => screen.getByTestId('package-details-panel');
const option = (listId: string, id: string): HTMLElement => within(within(screen.getByTestId(listId)).getByTestId(`package-row-${id.toLowerCase()}`)).getByRole(listId === 'installed-list' || listId === 'updates-list' ? 'treeitem' : 'option');
const selector = (): HTMLSelectElement => screen.getByTestId('version-selector');
const primary = (): HTMLButtonElement => screen.getByTestId('install-update-button');
const versionsOf = (host: FakeHost) => host.requests('package/versions');
const metadataOf = (host: FakeHost) => host.requests('package/metadata');

async function selectInstalled(host: FakeHost, id = 'Serilog', versions = ['3.1.0', '3.0.0', '2.12.0']): Promise<void> {
    const user = userEvent.setup();
    await user.click(option('installed-list', id));
    await hostSays(() => host.respond(versionsOf(host)[versionsOf(host).length - 1], { packageId: id, versions }));
}

describe('main panel: details', () => {
    let removeLayout: () => void;

    beforeEach(() => {
        removeLayout = installFakeLayout({ viewport: 440, row: 44 });
    });

    afterEach(() => {
        removeLayout();
    });

    it('says how to get details until a row is made current, then shows the package and its versions', async () => {
        const host = await mountReady();
        expect(pane()).toHaveTextContent('Select a package to see its details.');
        expect(screen.getByTestId('details-empty')).toHaveTextContent('Select a package to see its details.');

        await selectInstalled(host);

        expect(within(pane()).getByRole('heading', { name: 'Serilog' })).toBeInTheDocument();
        expect(versionsOf(host)[0].payload).toEqual({ packageId: 'Serilog', sourceUrl: undefined, includePrerelease: false });
        expect([...selector().options].map(element => element.textContent)).toEqual(['3.1.0', '3.0.0 (installed)', '2.12.0']);
        expect(selector()).toHaveValue('3.0.0');
        expect(primary()).toHaveTextContent('Update');
        expect(primary()).toBeDisabled();
        // The installed version says why in the tooltip; no note shows for it (DS-STATE-7, UX-P3.3b).
        expect(primary()).toHaveAttribute('title', 'This version is installed');
        expect(primary()).not.toHaveAttribute('aria-describedby');
        expect(screen.getByTestId('uninstall-button')).toBeEnabled();
        // The header and the tab strip carry their hooks; the title's name is one line with the full id as its tooltip.
        expect(screen.getByTestId('details-header')).toContainElement(within(pane()).getByRole('heading', { name: 'Serilog' }));
        expect(within(screen.getByTestId('details-header')).getByText('Serilog')).toHaveAttribute('title', 'Serilog');
        expect(screen.getByTestId('details-tab-bar')).toHaveAttribute('role', 'tablist');
        // One grid for both rows, so Uninstall and Update share a column (P9.fix-5).
        expect(screen.getByTestId('uninstall-button').parentElement).toHaveClass('nuiget-details-actions');
        expect(primary().parentElement).toBe(screen.getByTestId('uninstall-button').parentElement);
    });

    it('an override row changes its version in its project alone: ops/update without a preview', async () => {
        const user = userEvent.setup();
        const host = await mountReady([pkg('Serilog', '3.0.0', { declaration: 'central-override' })], true);
        await selectInstalled(host);
        await user.selectOptions(selector(), '3.1.0');
        expect(primary()).toBeEnabled();
        await user.click(primary());
        expect(host.requests('ops/update').map(request => request.payload)).toEqual([{ projectPath: A, packageId: 'Serilog', version: '3.1.0', sourceUrl: undefined }]);
        expect(host.requests('cpm/confirm')).toHaveLength(0);
    });

    it('Update for a newer version, Downgrade for an older one, each asking ops/update with the chosen version', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        await selectInstalled(host);

        await user.selectOptions(selector(), '2.12.0');
        expect(primary()).toHaveTextContent('Downgrade');
        expect(metadataOf(host).map(request => request.payload.version)).toEqual(['3.0.0', '2.12.0']);
        await user.selectOptions(selector(), '3.1.0');
        expect(primary()).toHaveTextContent('Update');
        await user.click(primary());
        expect(host.requests('ops/update').map(request => request.payload)).toEqual([{ projectPath: A, packageId: 'Serilog', version: '3.1.0', sourceUrl: undefined }]);
        // UX-P5.fix-20: the pressed button keeps the focus while it waits, and a second press asks nothing.
        expectFocusKept(primary(), 'details Update pressed');
        await user.click(primary());
        expect(host.requests('ops/update')).toHaveLength(1);

        await user.click(screen.getByTestId('uninstall-button'));
        // Busy until the operation ends: nothing more is asked.
        expect(host.requests('ops/remove')).toHaveLength(0);
    });

    it('an install into a Central Package Management project asks VS Code\'s confirmation first: confirmed it installs, declined it sends nothing (UX-P5.11b)', async () => {
        const user = userEvent.setup();
        const host = await mountReady([pkg('Serilog', '3.0.0', { declaration: 'central' })], true);
        await user.type(screen.getByTestId('search-input'), 'polly{Enter}');
        await hostSays(() => host.respond(host.requests('search/query')[0], { query: 'polly', results: [
            { id: 'Polly', version: '8.4.2', description: '', authors: '', versions: ['8.4.2'], sourceUrl: FEED },
            { id: 'Xunit', version: '2.9.0', description: '', authors: '', versions: ['2.9.0'], sourceUrl: FEED },
        ] }));
        await user.click(option('browse-list', 'Polly'));
        await hostSays(() => host.respond(versionsOf(host)[0], { packageId: 'Polly', versions: ['8.4.2'] }));
        await user.click(primary());
        // UX-P5.fix-20: the pressed button keeps the focus while VS Code asks, says why, and a second press asks nothing.
        expectFocusKept(primary(), 'details Install asking the central change');
        expect(primary()).toHaveAttribute('title', 'The central version is being checked.');
        await user.click(primary());
        expect(host.requests('cpm/confirm').map(request => request.payload)).toEqual([{ projectPath: A, packageId: 'Polly', version: '8.4.2' }]);
        // Declined: nothing is sent, and the focus stays on the pressed button.
        await hostSays(() => host.respond(host.requests('cpm/confirm')[0], { confirmed: false }));
        expect(host.requests('ops/install')).toHaveLength(0);
        // The ask is over: the pressed button holds the focus, enabled again (DS-STATE-7; expectFocusKept is for a disabled control).
        expect(document.activeElement).toBe(primary());
        expect(primary()).toBeEnabled();
        // Confirmed (or no central entry, which the host confirms without a modal): the install runs with its version.
        await user.click(primary());
        await hostSays(() => host.respond(host.requests('cpm/confirm')[1], { confirmed: true }));
        expect(host.requests('ops/install').map(request => request.payload)).toEqual([{ projectPath: A, packageId: 'Polly', version: '8.4.2', sourceUrl: FEED }]);
        expectFocusKept(primary(), 'details Install confirmed');
    });

    it('a failed central ask says the projects could not be listed and installs nothing', async () => {
        const user = userEvent.setup();
        const host = await mountReady([pkg('Serilog', '3.0.0', { declaration: 'central' })], true);
        await user.type(screen.getByTestId('search-input'), 'polly{Enter}');
        await hostSays(() => host.respond(host.requests('search/query')[0], { query: 'polly', results: [{ id: 'Polly', version: '8.4.2', description: '', authors: '', versions: ['8.4.2'], sourceUrl: FEED }] }));
        await user.click(option('browse-list', 'Polly'));
        await hostSays(() => host.respond(versionsOf(host)[0], { packageId: 'Polly', versions: ['8.4.2'] }));
        // The live region says the selection's first details first (gotcha "A live region's text read before its frame").
        await waitFor(() => expect(screen.getByTestId('status-live').textContent).not.toBe(''));
        await user.click(primary());
        await hostSays(() => host.fail(host.requests('cpm/confirm')[0], 'failed', 'no context'));
        await waitFor(() => expect(screen.getByTestId('status-live')).toHaveTextContent('The projects this change reaches could not be listed: no context.'));
        expect(host.requests('ops/install')).toHaveLength(0);
        expect(document.activeElement).toBe(primary());
        expect(primary()).toBeEnabled();
        // Pressing again asks again.
        await user.click(primary());
        expect(host.requests('cpm/confirm')).toHaveLength(2);
    });

    it('another selection cancels the pane\'s own central ask', async () => {
        const user = userEvent.setup();
        const host = await mountReady([pkg('Serilog', '3.0.0', { declaration: 'central' })], true);
        await user.type(screen.getByTestId('search-input'), 'polly{Enter}');
        await hostSays(() => host.respond(host.requests('search/query')[0], { query: 'polly', results: [
            { id: 'Polly', version: '8.4.2', description: '', authors: '', versions: ['8.4.2'], sourceUrl: FEED },
            { id: 'Xunit', version: '2.9.0', description: '', authors: '', versions: ['2.9.0'], sourceUrl: FEED },
        ] }));
        await user.click(option('browse-list', 'Polly'));
        await hostSays(() => host.respond(versionsOf(host)[0], { packageId: 'Polly', versions: ['8.4.2'] }));
        await user.click(primary());
        const [asked] = host.requests('cpm/confirm');
        expect(asked.payload).toEqual({ projectPath: A, packageId: 'Polly', version: '8.4.2' });
        expect(host.cancelled()).not.toContain(asked.id);

        await user.click(option('browse-list', 'Xunit'));
        expect(host.cancelled()).toContain(asked.id);
        // An answer that comes after all installs nothing; the pane's Install is free again.
        await hostSays(() => host.respond(asked, { confirmed: true }));
        expect(host.requests('ops/install')).toHaveLength(0);
        await hostSays(() => host.respond(versionsOf(host).at(-1)!, { packageId: 'Xunit', versions: ['2.9.0'] }));
        expect(primary()).toBeEnabled();
    });

    it('a browse result that is not installed is installed into the selected project from its source', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        await user.type(screen.getByTestId('search-input'), 'polly{Enter}');
        await hostSays(() => host.respond(host.requests('search/query')[0], { query: 'polly', results: [{ id: 'Polly', version: '8.4.2', description: '', authors: '', versions: ['8.4.2'], sourceUrl: FEED }] }));
        await user.click(option('browse-list', 'Polly'));
        await hostSays(() => host.respond(versionsOf(host)[0], { packageId: 'Polly', versions: ['8.4.2', '8.4.1'] }));

        expect(versionsOf(host)[0].payload.sourceUrl).toBe(FEED);
        expect(screen.queryByTestId('uninstall-button')).toBeNull();
        expect(primary()).toHaveTextContent('Install');
        await user.click(primary());
        expect(host.requests('ops/install').map(request => request.payload)).toEqual([{ projectPath: A, packageId: 'Polly', version: '8.4.2', sourceUrl: FEED }]);
    });

    it('a pressed Install keeps the focus while it runs and after its list settles, then says the version is installed (UX-P5.fix-20, A6)', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        await user.type(screen.getByTestId('search-input'), 'polly{Enter}');
        await hostSays(() => host.respond(host.requests('search/query')[0], { query: 'polly', results: [{ id: 'Polly', version: '8.4.2', description: '', authors: '', versions: ['8.4.2'], sourceUrl: FEED }] }));
        await user.click(option('browse-list', 'Polly'));
        await hostSays(() => host.respond(versionsOf(host)[0], { packageId: 'Polly', versions: ['8.4.2', '8.4.1'] }));
        await user.click(primary());
        expectFocusKept(primary(), 'details Install while ops/install runs');
        expect(primary()).toHaveAttribute('title', 'An operation on this package is running.');
        await user.click(primary());
        expect(host.requests('ops/install')).toHaveLength(1);
        await hostSays(() => host.respond(host.requests('ops/install')[0], { opId: 'op-1', kind: 'install', status: 'completed', projectPath: A, packageId: 'Polly', version: '8.4.2', edit: { ok: true } }));
        await hostSays(() => host.event('ops/completed', { opId: 'op-1', kind: 'install', status: 'completed', projectPath: A, packageId: 'Polly', version: '8.4.2', edit: { ok: true } }));
        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
        await hostSays(() => host.respond(host.requests('installed/get')[1], { projectPath: A, fidelity: 'authoritative', isCpm: false, packages: [pkg('Serilog', '3.0.0'), pkg('Polly', '8.4.2')] }, 2));
        expect(primary()).toHaveAttribute('title', 'This version is installed');
        expectFocusKept(primary(), 'details Install after its list settled');
        await user.click(primary());
        expect(host.requests('ops/install')).toHaveLength(1);
    });

    it('an update row shows its latest version first; a centrally managed package asks VS Code\'s confirmation and updates when confirmed (UX-P5.11b)', async () => {
        const user = userEvent.setup();
        const host = await mountReady([pkg('Newtonsoft.Json', '13.0.1', { declaration: 'central' })], true);
        await user.click(screen.getByTestId('updates-tab'));
        await hostSays(() => host.respond(host.requests('updates/get')[0], { projectPath: A, updates: [{ id: 'Newtonsoft.Json', installedVersion: '13.0.1', latestVersion: '13.0.3', sourceUrl: FEED }] }, 1));
        await user.click(option('updates-list', 'Newtonsoft.Json'));
        await hostSays(() => host.respond(versionsOf(host)[0], { packageId: 'Newtonsoft.Json', versions: ['13.0.3', '13.0.1'] }));

        expect(selector()).toHaveValue('13.0.3');
        expect(screen.getByText(/Its version is set centrally in Directory.Packages.props/)).toBeInTheDocument();
        await user.click(primary());
        expect(host.requests('cpm/confirm').map(request => request.payload)).toEqual([{ projectPath: A, packageId: 'Newtonsoft.Json', version: '13.0.3' }]);
        // The central update waits like an install: the button says why and keeps the focus; nothing is sent yet.
        expect(primary()).toHaveAttribute('title', 'The central version is being checked.');
        expectFocusKept(primary(), 'details central Update asking');
        expect(host.requests('ops/update')).toHaveLength(0);
        await hostSays(() => host.respond(host.requests('cpm/confirm')[0], { confirmed: true }));
        expect(host.requests('ops/update').map(request => request.payload)).toEqual([{ projectPath: A, packageId: 'Newtonsoft.Json', version: '13.0.3', sourceUrl: FEED }]);
        expectFocusKept(primary(), 'details central Update confirmed');
    });

    it('another selection cancels the pane\'s own central update ask, and its late answer updates nothing (UX-P5.11b)', async () => {
        const user = userEvent.setup();
        const host = await mountReady([pkg('Newtonsoft.Json', '13.0.1', { declaration: 'central' }), pkg('Serilog', '3.0.0')], true);
        await user.click(screen.getByTestId('updates-tab'));
        await hostSays(() => host.respond(host.requests('updates/get')[0], { projectPath: A, updates: [
            { id: 'Newtonsoft.Json', installedVersion: '13.0.1', latestVersion: '13.0.3', sourceUrl: FEED },
            { id: 'Serilog', installedVersion: '3.0.0', latestVersion: '3.1.0', sourceUrl: FEED },
        ] }, 1));
        await user.click(option('updates-list', 'Newtonsoft.Json'));
        await hostSays(() => host.respond(versionsOf(host)[0], { packageId: 'Newtonsoft.Json', versions: ['13.0.3', '13.0.1'] }));
        await user.click(primary());
        const [asked] = host.requests('cpm/confirm');
        expect(host.cancelled()).not.toContain(asked.id);
        await user.click(option('updates-list', 'Serilog'));
        expect(host.cancelled()).toContain(asked.id);
        await hostSays(() => host.respond(asked, { confirmed: true }));
        expect(host.requests('ops/update')).toHaveLength(0);
    });

    it('while an operation on the package runs, both buttons are disabled and say why (DS-STATE-7, UX-P3.3b)', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        await selectInstalled(host);
        await user.click(screen.getByTestId('uninstall-button'));
        expect(host.requests('ops/remove')).toHaveLength(1);
        for (const button of [screen.getByTestId('uninstall-button'), primary()]) {
            expect(button).toHaveAttribute('title', 'An operation on this package is running.');
        }
        // UX-P5.fix-20: the pressed Uninstall keeps the focus while ops/remove is unanswered; the sibling is disabled natively.
        expectFocusKept(screen.getByTestId('uninstall-button'), 'details Uninstall pressed');
        expect(primary()).toBeDisabled();
        await user.click(screen.getByTestId('uninstall-button'));
        expect(host.requests('ops/remove')).toHaveLength(1);
        expect(primary()).not.toHaveAttribute('aria-describedby');
    });

    /** A successful Uninstall from the details pane: the press, the outcome, the listing and the list's answer without the package. */
    async function uninstallFromPane(host: FakeHost, remaining: InstalledPackage[], beforeAnswer?: () => Promise<void>): Promise<void> {
        const user = userEvent.setup();
        await user.click(screen.getByTestId('uninstall-button'));
        expectFocusKept(screen.getByTestId('uninstall-button'), 'details Uninstall pressed');
        await beforeAnswer?.();
        await hostSays(() => host.respond(host.requests('ops/remove')[0], { opId: 'op-1', kind: 'remove', status: 'completed', projectPath: A, packageId: 'Serilog', edit: { ok: true } }));
        await hostSays(() => host.event('ops/completed', { opId: 'op-1', kind: 'remove', status: 'completed', projectPath: A, packageId: 'Serilog', edit: { ok: true } }));
        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
        await hostSays(() => host.respond(host.requests('installed/get')[1], { projectPath: A, fidelity: 'authoritative', isCpm: false, packages: remaining }, 2));
    }

    it('after a successful Uninstall from the details pane the focus goes to the list\'s active row, the row after it (UX-P5.fix-34, A6)', async () => {
        const host = await mountReady([pkg('Newtonsoft.Json', '13.0.1'), pkg('Serilog', '3.0.0')]);
        await selectInstalled(host);
        await uninstallFromPane(host, [pkg('Newtonsoft.Json', '13.0.1')]);
        expect(screen.queryByTestId('uninstall-button')).toBeNull();
        expectFocusOnListTabStop('installed-list');
        // The list made the row after the removed one its active row: the Transitive group row.
        expect(document.activeElement).toBe(screen.getByTestId('section-box-transitive').closest('[role="treeitem"]'));
        expect(primary()).toHaveTextContent('Install');
        expect(within(pane()).getByRole('heading', { name: 'Serilog' })).toBeInTheDocument();
        expect(within(screen.getByTestId('installed-list')).queryAllByRole('treeitem').filter(item => item.hasAttribute('aria-current'))).toEqual([]);
    });

    it('after a successful Uninstall of the last package the focus goes to the list\'s Transitive group row, never the page or the pane (UX-P5.fix-34, A6)', async () => {
        const host = await mountReady();
        await selectInstalled(host);
        await uninstallFromPane(host, []);
        expect(screen.queryByTestId('uninstall-button')).toBeNull();
        expect(document.activeElement).not.toBe(document.body);
        expect(pane().contains(document.activeElement)).toBe(false);
        expectFocusOnListTabStop('installed-list');
        expect(document.activeElement).toBe(screen.getByTestId('section-box-transitive').closest('[role="treeitem"]'));
    });

    it('a focus moved elsewhere before the list answers stays where it is (UX-P5.fix-34)', async () => {
        const host = await mountReady([pkg('Newtonsoft.Json', '13.0.1'), pkg('Serilog', '3.0.0')]);
        await selectInstalled(host);
        await uninstallFromPane(host, [pkg('Newtonsoft.Json', '13.0.1')], async () => {
            await act(async () => { screen.getByTestId('search-input').focus(); });
        });
        expect(document.activeElement).toBe(screen.getByTestId('search-input'));
    });

    it('the button that ran reads Finishing; both stay disabled (X31, UX-P4.8c)', async () => {
        const host = await mountReady();
        await selectInstalled(host);
        expect(screen.getByTestId('uninstall-button')).toBeEnabled();
        await hostSays(() => host.event('ops/completed', { opId: 'op-1', kind: 'update', status: 'completed', projectPath: A, packageId: 'Serilog', version: '3.1.0', edit: { ok: true } }));
        expect(primary()).toHaveTextContent('Finishing');
        expect(screen.getByTestId('uninstall-button')).toHaveTextContent('Uninstall');
        for (const button of [screen.getByTestId('uninstall-button'), primary()]) {
            expect(button).toBeDisabled();
            expect(button).toHaveAttribute('title', 'An operation on this package is running.');
        }
        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
        expect(primary()).toBeDisabled();
        await hostSays(() => host.respond(host.requests('installed/get')[1], { projectPath: A, fidelity: 'authoritative', isCpm: false, packages: [pkg('Serilog', '3.1.0')] }, 2));
        expect(primary()).not.toHaveTextContent('Finishing');
        expect(screen.getByTestId('uninstall-button')).toBeEnabled();
    });

    it('a centrally managed package uninstalls from its project without a dialog', async () => {
        const user = userEvent.setup();
        const host = await mountReady([pkg('Newtonsoft.Json', '13.0.1', { declaration: 'central' })], true);
        await user.click(option('installed-list', 'Newtonsoft.Json'));
        await hostSays(() => host.respond(versionsOf(host)[0], { packageId: 'Newtonsoft.Json', versions: ['13.0.3', '13.0.1'] }));
        expect(screen.getByTestId('uninstall-button')).toBeEnabled();
        await user.click(screen.getByTestId('uninstall-button'));
        expect(host.requests('cpm/confirm')).toHaveLength(0);
        expect(host.requests('ops/remove').map(request => request.payload)).toEqual([{ projectPath: A, packageId: 'Newtonsoft.Json' }]);
    });

    it('the Details tab: description, facts, vulnerabilities in words and dependencies by framework', async () => {
        const host = await mountReady();
        await selectInstalled(host);
        await hostSays(() => host.respond(metadataOf(host)[0], {
            metadata: metadata('Serilog', '3.0.0', {
                totalDownloads: 1234567, published: '2023-06-01T10:00:00Z', license: 'Apache-2.0', projectUrl: 'https://serilog.net', packageSize: 2_097_152,
                vulnerabilities: [{ advisoryUrl: 'https://github.com/advisories/GHSA-1', severity: 'High' }],
                dependencies: [{ targetFramework: 'net8.0', dependencies: [{ id: 'System.Diagnostics.DiagnosticSource', versionRange: '>= 8.0.0' }] }, { targetFramework: 'net6.0', dependencies: [] }],
            }),
        }));

        expect(screen.getByTestId('details-tab-details')).toHaveAttribute('aria-selected', 'true');
        expect(pane()).toHaveTextContent('About Serilog');
        expect(pane()).toHaveTextContent('1,234,567');
        expect(pane()).toHaveTextContent('2023-06-01');
        expect(pane()).toHaveTextContent('2.0 MB');
        expect(within(pane()).getByRole('link', { name: 'https://serilog.net' })).toHaveAttribute('href', 'https://serilog.net');
        expect(within(pane()).getByRole('region', { name: 'Vulnerabilities' })).toHaveTextContent('High severity');
        // The captions are headings, never the UA's bold alone (DS-TYPE-9): their weight is the stylesheet's.
        expect(within(pane()).getByRole('heading', { level: 3, name: 'Vulnerabilities' })).toHaveClass('nuiget-group-caption');
        expect(within(pane()).getByRole('heading', { level: 3, name: 'Dependencies' })).toHaveClass('nuiget-group-caption');
        // The groups start collapsed: their toggles name the framework and the count, and no dependency is shown.
        const dependencies = within(pane()).getByRole('region', { name: 'Dependencies' });
        expect(within(dependencies).getByRole('button', { name: 'net8.0 1' })).toHaveAttribute('aria-expanded', 'false');
        expect(within(dependencies).getByRole('button', { name: 'net6.0 0' })).toHaveAttribute('aria-expanded', 'false');
        expect(dependencies).not.toHaveTextContent('System.Diagnostics.DiagnosticSource');
    });

    it('a details pane without a lead keeps the info box a plain block: no led grid (DS-ALIGN-1 pane, UX-P5.fix-32)', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        await user.type(screen.getByTestId('search-input'), 'polly{Enter}');
        await hostSays(() => host.respond(host.requests('search/query')[0], { query: 'polly', results: [{ id: 'Polly', version: '8.4.2', description: '', authors: 'App vNext', versions: ['8.4.2'], sourceUrl: FEED, totalDownloads: 42_000, verified: true }] }));
        await user.click(option('browse-list', 'Polly'));
        await hostSays(() => host.respond(metadataOf(host)[0], { metadata: metadata('Polly', '8.4.2', { sourceUrl: FEED }) }));
        const info = pane().querySelector('.nuiget-details-info') as HTMLElement;
        expect(info).not.toBeNull();
        expect(info).not.toHaveClass('nuiget-details-info--led');
        expect(pane().querySelector('.nuiget-details-lead')).toBeNull();
    });

    it('details show size and downloads', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        await user.type(screen.getByTestId('search-input'), 'polly{Enter}');
        await hostSays(() => host.respond(host.requests('search/query')[0], { query: 'polly', results: [{ id: 'Polly', version: '8.4.2', description: '', authors: 'App vNext', versions: ['8.4.2'], sourceUrl: FEED, totalDownloads: 42_000, verified: true }] }));
        await user.click(option('browse-list', 'Polly'));
        await hostSays(() => host.respond(metadataOf(host)[0], { metadata: metadata('Polly', '8.4.2', { authors: 'App vNext', packageSize: 2_097_152, sourceUrl: FEED }) }));

        const fact = (term: string): HTMLElement => within(pane()).getByText(term, { selector: 'dt' }).nextElementSibling as HTMLElement;
        expect(fact('Version')).toHaveTextContent('8.4.2');
        expect(fact('Downloads')).toHaveTextContent('42,000');
        expect(fact('Package size')).toHaveTextContent('2.0 MB');
        const mark = within(fact('Authors')).getByRole('img', { name: /Verified/ });
        // DS-ICON-4: the drawing, the compact size beside an author, the class that paints its role.
        expect(mark).toHaveAttribute('data-codicon', 'verified-filled');
        expect(mark).toHaveAttribute('width', '12');
        expect(mark).toHaveClass('nuiget-verified');
        expect([...pane().querySelectorAll('dt')].map(term => term.textContent)).toEqual(['Version', 'Authors', 'Downloads', 'Package size']);
        // DS-COPY-2: the header's labels carry no colon either.
        expect([...pane().querySelectorAll('.nuiget-details-label')].map(label => label.textContent)).toEqual(['Version']);
        expect(screen.getByTestId('version-selector')).toHaveAccessibleName('Version');
        expect(within(pane()).queryByText('Report abuse')).toBeNull();
    });

    it('the Details tab links Report abuse for a nuget.org package and not for a private feed', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        const NUGET = 'https://api.nuget.org/v3/index.json';
        await user.type(screen.getByTestId('search-input'), 'polly{Enter}');
        await hostSays(() => host.respond(host.requests('search/query')[0], { query: 'polly', results: [
            { id: 'Polly', version: '8.4.2', description: '', authors: '', versions: ['8.4.2'], sourceUrl: NUGET },
            { id: 'Private.Lib', version: '1.0.0', description: '', authors: '', versions: ['1.0.0'], sourceUrl: FEED },
        ] }));
        await user.click(option('browse-list', 'Polly'));
        await hostSays(() => host.respond(metadataOf(host)[0], { metadata: metadata('Polly', '8.4.2', { sourceUrl: NUGET }) }));
        expect(within(pane()).getByRole('link', { name: 'Report this package' })).toHaveAttribute('href', 'https://www.nuget.org/packages/Polly/8.4.2/ReportAbuse');

        await user.click(option('browse-list', 'Private.Lib'));
        await hostSays(() => host.respond(metadataOf(host)[1], { metadata: metadata('Private.Lib', '1.0.0', { sourceUrl: FEED }) }));
        expect(within(pane()).queryByRole('link', { name: 'Report this package' })).toBeNull();
    });

    it('dependency groups collapsed with counts', async () => {
        const user = userEvent.setup();
        const host = await mountReady([pkg('Serilog', '3.0.0'), pkg('Moq', '4.20.0')]);
        await selectInstalled(host);
        await hostSays(() => host.respond(metadataOf(host)[0], { metadata: metadata('Serilog', '3.0.0', {
            dependencies: [{ targetFramework: 'net8.0', dependencies: [{ id: 'System.Diagnostics.DiagnosticSource', versionRange: '>= 8.0.0' }] }, { targetFramework: 'net6.0', dependencies: [] }],
        }) }));
        const dependencies = (): HTMLElement => within(pane()).getByRole('region', { name: 'Dependencies' });
        const toggle = (name: string): HTMLElement => within(dependencies()).getByRole('button', { name });
        expect(toggle('net8.0 1')).toHaveAttribute('aria-expanded', 'false');
        expect(toggle('net6.0 0')).toHaveAttribute('aria-expanded', 'false');
        // The count is the badge beside the name, never "(N)" in the title (DS-COPY-5).
        expect(dependencies()).not.toHaveTextContent('(1)');
        expect(within(dependencies()).getByTestId('section-box-dependencies-net8.0').querySelector('.nuiget-badge--count')).toHaveTextContent('1');
        // Each framework's header is a level box of the measurements (UX-P0.10).
        expect(within(dependencies()).getByTestId('section-box-dependencies-net8.0')).toHaveAttribute('data-variant', 'level');
        expect(within(dependencies()).getByTestId('section-box-dependencies-net6.0')).toHaveAttribute('data-variant', 'level');
        expect(dependencies()).not.toHaveTextContent('System.Diagnostics.DiagnosticSource');

        await user.click(toggle('net8.0 1'));
        expect(toggle('net8.0 1')).toHaveAttribute('aria-expanded', 'true');
        expect(dependencies()).toHaveTextContent('System.Diagnostics.DiagnosticSource >= 8.0.0');
        await user.click(toggle('net6.0 0'));
        expect(dependencies()).toHaveTextContent('No dependencies.');

        // Another package starts collapsed, and so does this one made current again.
        await selectInstalled(host, 'Moq', ['4.20.0']);
        expect(within(pane()).getByRole('heading', { name: 'Moq' })).toBeInTheDocument();
        await user.click(option('installed-list', 'Serilog'));
        // Made current again, the package is asked for once more.
        const asked = metadataOf(host).filter(request => request.payload.packageId === 'Serilog');
        expect(asked).toHaveLength(2);
        await hostSays(() => host.respond(asked[1], { metadata: metadata('Serilog', '3.0.0', {
            dependencies: [{ targetFramework: 'net8.0', dependencies: [{ id: 'System.Diagnostics.DiagnosticSource', versionRange: '>= 8.0.0' }] }, { targetFramework: 'net6.0', dependencies: [] }],
        }) }));
        expect(toggle('net8.0 1')).toHaveAttribute('aria-expanded', 'false');
    });

    it('the multi-install button says why it is disabled while the central version is asked or an operation runs (UX-P5.fix-34, DS-STATE-7)', async () => {
        const user = userEvent.setup();
        const host = await mountReady([pkg('Serilog', '3.0.0', { declaration: 'central' })], true);
        await user.type(screen.getByTestId('search-input'), 'polly{Enter}');
        await hostSays(() => host.respond(host.requests('search/query')[0], { query: 'polly', results: [{ id: 'Polly', version: '8.4.2', description: '', authors: '', versions: ['8.4.2'], sourceUrl: FEED }] }));
        await user.click(option('browse-list', 'Polly'));
        await hostSays(() => host.respond(versionsOf(host)[0], { packageId: 'Polly', versions: ['8.4.2', '8.4.1'] }));
        const multi = (): HTMLElement => screen.getByTestId('multi-install-button');
        expect(multi()).toHaveAttribute('title', 'Install this version into several projects.');
        // A CPM project: the install asks cpm/confirm first; while it is unanswered the button says so.
        await user.click(primary());
        expect(host.requests('cpm/confirm')).toHaveLength(1);
        expect(multi()).toBeDisabled();
        expect(multi()).toHaveAttribute('title', 'The central version is being checked.');
        await hostSays(() => host.respond(host.requests('cpm/confirm')[0], { confirmed: true }));
        // The install runs: busy.
        expect(host.requests('ops/install')).toHaveLength(1);
        expect(multi()).toBeDisabled();
        expect(multi()).toHaveAttribute('title', 'An operation on this package is running.');
    });

    it('multi install offered in single project mode', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        await user.type(screen.getByTestId('search-input'), 'polly{Enter}');
        await hostSays(() => host.respond(host.requests('search/query')[0], { query: 'polly', results: [{ id: 'Polly', version: '8.4.2', description: '', authors: '', versions: ['8.4.2'], sourceUrl: FEED }] }));
        await user.click(option('browse-list', 'Polly'));
        expect(primary()).toHaveTextContent('Install');
        await user.click(screen.getByTestId('multi-install-button'));

        expect(host.requests('allProjects/installed')).toHaveLength(1);
        // UX-P3.5 (design-advisor follow-up 2): busy until every list arrived and every preview answered, derived in render.
        const projectsList = (): HTMLElement => within(screen.getByTestId('multi-install-dialog')).getByRole('list', { name: 'Projects' });
        expect(projectsList()).toHaveAttribute('aria-busy', 'true');
        const stream = host.requests('allProjects/installed')[0];
        await hostSays(() => host.chunk(stream, { kind: 'start', projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }));
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: A, projectName: 'App', result: { projectPath: A, fidelity: 'authoritative', isCpm: false, packages: [] } } }));
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: B, projectName: 'Lib', result: { projectPath: B, fidelity: 'authoritative', isCpm: true, packages: [] } } }));
        await hostSays(() => host.respond(stream, { projectPaths: [A, B], errored: [] }));
        await waitFor(() => expect(host.requests('cpm/preview').map(request => request.payload)).toEqual([{ projectPath: B, packageId: 'Polly', version: '8.4.2' }]));
        expect(projectsList()).toHaveAttribute('aria-busy', 'true');
        await hostSays(() => host.respond(host.requests('cpm/preview')[0], { preview: null }));
        await waitFor(() => expect(projectsList()).toHaveAttribute('aria-busy', 'false'));

        const results = await axe(document.body);
        expect(results).toHaveNoViolations();
        expect(axeRuleOutcome(results, 'aria-dialog-name')).toBe('passes');
        const dialog = screen.getByTestId('multi-install-dialog');
        await user.click(within(dialog).getByRole('checkbox', { name: 'Lib' }));
        await user.click(within(dialog).getByRole('button', { name: 'Install in 1 Project' }));
        expect(host.requests('ops/bulkInstall').map(request => request.payload)).toEqual([{ projectPaths: [B], packageId: 'Polly', version: '8.4.2' }]);
        expect(screen.queryByTestId('multi-install-dialog')).toBeNull();
        expectFocusAfterClose('details-multi-install-confirm');
    });

    it('an installed package offers no Install in projects', async () => {
        const user = userEvent.setup();
        const host = await mountReady([pkg('Polly', '8.4.2')]);
        await user.type(screen.getByTestId('search-input'), 'polly{Enter}');
        await hostSays(() => host.respond(host.requests('search/query')[0], { query: 'polly', results: [{ id: 'Polly', version: '8.4.2', description: '', authors: '', versions: ['8.4.2'], sourceUrl: FEED }] }));
        await user.click(option('browse-list', 'Polly'));
        expect(screen.queryByTestId('multi-install-button')).toBeNull();
    });

    it('offline details say whether a source is down or no source knows the version', async () => {
        const host = await mountReady();
        await selectInstalled(host);
        await hostSays(() => host.respond(metadataOf(host)[0], { metadata: metadata('Serilog', '3.0.0', { offline: true }) }));
        expect(pane()).toHaveTextContent('Offline: no package source knows this version.');
        // UX-P5.fix-7 (design-advisor GOLDEN ruling 1, DO 6): the banner is a block of the facts, set apart by its wrapper.
        expect(pane().querySelector('.nuiget-details-info > .nuiget-details-notice > .nuiget-banner')).not.toBeNull();

        await hostSays(() => host.event('sources/health', { failed: [{ url: FEED, error: 'timeout' }] }));
        expect(pane()).toHaveTextContent('Offline: a package source could not be reached.');
    });

    it('a deprecated version shows its notice, the source message as text only, and Find Alternative searches Browse for the alternate (UX-P5.2b)', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        await selectInstalled(host);
        await hostSays(() => host.respond(metadataOf(host)[0], { metadata: metadata('Serilog', '3.0.0', { deprecation: { reasons: ['Legacy', 'CriticalBugs'], message: 'Moved: see https://example.test/next now.', alternatePackage: { id: 'Contoso.Next', range: '*' } } }) }));

        expect(screen.getByTestId('details-deprecation')).toHaveTextContent('This version is deprecated: it is legacy and no longer maintained, and it has critical bugs. Use Contoso.Next instead.');
        const message = screen.getByTestId('details-deprecation-message');
        expect(message).toHaveTextContent('Moved: see https://example.test/next now.');
        expect(message.querySelector('a')).toBeNull();
        expect(pane().querySelector('.nuiget-details-info > .nuiget-details-notice > [data-testid="details-deprecation"]')).not.toBeNull();

        const asked = host.requests('search/autocomplete').length;
        await user.click(within(screen.getByTestId('details-deprecation')).getByRole('button', { name: 'Find Alternative' }));
        expect(host.requests('search/query').at(-1)?.payload).toMatchObject({ query: 'Contoso.Next', exactMatch: true });
        expect(host.requests('search/autocomplete')).toHaveLength(asked);
        expect(screen.getByTestId('search-input')).toHaveValue('Contoso.Next');
        expect(document.activeElement).toBe(screen.getByTestId('search-input'));
    });

    it('a deprecation without an alternate shows no Find Alternative, and none without a message shows no message (UX-P5.2b)', async () => {
        const host = await mountReady();
        await selectInstalled(host);
        await hostSays(() => host.respond(metadataOf(host)[0], { metadata: metadata('Serilog', '3.0.0', { deprecation: { reasons: ['Other'] } }) }));

        expect(screen.getByTestId('details-deprecation')).toHaveTextContent('This version is deprecated.');
        expect(within(screen.getByTestId('details-deprecation')).queryByRole('button')).toBeNull();
        expect(screen.queryByTestId('details-deprecation-message')).toBeNull();
    });

    it('an advisory line takes the glyph and colour role of its severity, as the row badge does (DS-STATE-4 advisories, UX-P5.2b)', async () => {
        const host = await mountReady();
        await selectInstalled(host);
        const vulnerabilities = [{ severity: 'High' as const, advisoryUrl: 'https://a.test/1' }, { severity: 'Moderate' as const, advisoryUrl: 'https://a.test/2' }, { severity: 'Low' as const, advisoryUrl: 'https://a.test/3' }];
        await hostSays(() => host.respond(metadataOf(host)[0], { metadata: metadata('Serilog', '3.0.0', { vulnerabilities }) }));

        const lines = [...pane().querySelectorAll('.nuiget-details-vulnerability')];
        expect(lines.map(line => [line.className, line.querySelector('svg')?.getAttribute('data-codicon'), line.textContent])).toEqual([
            ['nuiget-details-vulnerability nuiget-details-vulnerability--error', 'error', 'High severityAdvisory'],
            ['nuiget-details-vulnerability nuiget-details-vulnerability--warning', 'warning', 'Moderate severityAdvisory'],
            ['nuiget-details-vulnerability nuiget-details-vulnerability--info', 'info', 'Low severityAdvisory'],
        ]);
    });

    it('the version selector marks the versions the host names vulnerable, and nothing while it does not know (UX-P5.2b)', async () => {
        const user = userEvent.setup();
        const host = await mountReady([pkg('Serilog', '3.0.0'), pkg('Dapper', '2.0.0')]);
        await user.click(option('installed-list', 'Serilog'));
        await hostSays(() => host.respond(versionsOf(host).at(-1) as never, { packageId: 'Serilog', versions: ['3.1.0', '3.0.0', '2.12.0'], vulnerableVersions: ['3.0.0', '2.12.0'] }));
        const texts = () => [...screen.getByTestId('version-selector').querySelectorAll('option')].map(entry => entry.textContent);
        expect(texts()).toEqual(['3.1.0', '3.0.0 (installed, vulnerable)', '2.12.0 (vulnerable)']);

        await user.click(option('installed-list', 'Dapper'));
        await hostSays(() => host.respond(versionsOf(host).at(-1) as never, { packageId: 'Dapper', versions: ['2.1.0', '2.0.0'] }));
        expect(texts()).toEqual(['2.1.0', '2.0.0 (installed)']);
    });

    it('the README tab renders the README, fetches its images through the host and copies code', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        await selectInstalled(host);
        expect(host.requests('package/readme')).toHaveLength(0);

        await user.click(screen.getByTestId('details-tab-readme'));
        expect(host.requests('package/readme').map(request => request.payload)).toEqual([{ packageId: 'Serilog', version: '3.0.0', sourceUrl: undefined }]);
        await hostSays(() => host.respond(host.requests('package/readme')[0], { readme: '# Serilog\n\n![build](http://img.shields.io/b.svg)\n\n<script>alert(1)</script>\n\n```csharp\nvar log = 1;\n```\n\n- [Docs](https://serilog.net)\n- See [the wiki](https://serilog.net/wiki)' }));

        const content = screen.getByTestId('readme-content');
        expect(within(content).getByRole('heading', { name: 'Serilog' })).toBeInTheDocument();
        // UX-P3.4: a list item that is only a link is marked for its 24 px line; a link inside a sentence is not.
        expect(within(content).getByRole('link', { name: 'Docs' }).parentElement).toHaveClass('nuiget-readme-link-item');
        expect(within(content).getByRole('link', { name: 'the wiki' }).parentElement).not.toHaveClass('nuiget-readme-link-item');
        expect(content.querySelector('script')).toBeNull();
        await waitFor(() => expect(host.requests('readme/image').map(request => request.payload)).toEqual([{ url: 'https://img.shields.io/b.svg', sourceUrl: undefined }]));
        await hostSays(() => host.respond(host.requests('readme/image')[0], { url: 'https://img.shields.io/b.svg', dataUri: 'data:image/svg+xml;base64,AAAA' }));
        await waitFor(() => expect(content.querySelector('img')).toHaveAttribute('src', 'data:image/svg+xml;base64,AAAA'));

        const copied: string[] = [];
        const copy = (): HTMLElement => within(content).getByRole('button', { name: 'Copy C# code' });
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
            // user-event's setup puts its own clipboard on navigator: the test's goes in after it.
            const clicker = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
            Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (value: string) => { copied.push(value); } } });
            await clicker.click(copy());
            expect(copied).toEqual(['var log = 1;']);
            await waitFor(() => expect(copy()).toHaveAttribute('data-copied'));
            expect(copy()).toHaveTextContent('Copied');
            await waitFor(() => expect(screen.getByTestId('status-live')).toHaveTextContent('Copied the C# code.'));
            act(() => {
                vi.advanceTimersByTime(COPIED_MS);
            });
            expect(copy()).not.toHaveAttribute('data-copied');
            expect(copy()).toHaveTextContent('C#');
        } finally {
            vi.useRealTimers();
        }

        // Without the webview's clipboard the host copies it.
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
        await user.click(copy());
        await waitFor(() => expect(host.requests('ui/copyToClipboard').map(request => request.payload)).toEqual([{ text: 'var log = 1;' }]));
        await hostSays(() => host.respond(host.requests('ui/copyToClipboard')[0], {}));
        await waitFor(() => expect(copy()).toHaveAttribute('data-copied'));
    });

    it('the same row made current again keeps the README tab and shows its README; another package starts on Details', async () => {
        const user = userEvent.setup();
        const host = await mountReady([pkg('Serilog', '3.0.0'), pkg('Moq', '4.20.0')]);
        await selectInstalled(host);
        await user.click(screen.getByTestId('details-tab-readme'));
        await user.click(option('installed-list', 'Serilog'));

        expect(screen.getByTestId('details-tab-readme')).toHaveAttribute('aria-selected', 'true');
        expect(host.requests('package/readme')).toHaveLength(2);
        await hostSays(() => host.respond(host.requests('package/readme')[1], { readme: '# Serilog' }));
        expect(screen.getByTestId('readme-content')).toHaveTextContent('Serilog');

        await user.click(option('installed-list', 'Moq'));
        expect(screen.getByTestId('details-tab-details')).toHaveAttribute('aria-selected', 'true');
        expect(host.requests('package/readme')).toHaveLength(2);
    });

    it('no README is an empty state; a failure is Retry', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        await selectInstalled(host);
        await user.click(screen.getByTestId('details-tab-readme'));
        await hostSays(() => host.respond(host.requests('package/readme')[0], { readme: null }));
        expect(screen.getByTestId('readme-empty')).toHaveTextContent('No README available.');
        // UX-P3.4 (P3.3a #D5): the EmptyState sits directly in the tab panel, so the details pane's carrier alone places it.
        expect(screen.getByTestId('readme-empty').parentElement).toHaveAttribute('role', 'tabpanel');
        expect(screen.getByTestId('readme-empty')).toHaveClass('nuiget-empty');

        await user.selectOptions(selector(), '3.1.0');
        await hostSays(() => host.fail(host.requests('package/readme')[1], 'failed', 'timeout'));
        await user.click(within(pane()).getByRole('button', { name: 'Retry' }));
        expect(host.requests('package/readme')).toHaveLength(3);
    });

    it('lays the details and README loading bars over the tab panel and puts the skeleton and the error first in it (DS-INSET-4 panel-top, UX-P5.fix-3)', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        await selectInstalled(host);
        // The bar sits in the overlay wrapper, out of the flow, so the skeleton is the panel's first block.
        const overlay = screen.getByTestId('details-progress').parentElement;
        expect(overlay).toHaveClass('nuiget-details-progress');
        expect(overlay?.parentElement).toHaveAttribute('role', 'tabpanel');
        expect(overlay?.nextElementSibling).toHaveClass('nuiget-skeleton');
        await hostSays(() => host.fail(metadataOf(host)[0], 'failed', 'the feed is down'));
        expect(screen.getByTestId('details-error').parentElement).toHaveAttribute('role', 'tabpanel');
        await user.click(screen.getByTestId('details-tab-readme'));
        const readmeOverlay = screen.getByTestId('readme-progress').parentElement;
        expect(readmeOverlay).toHaveClass('nuiget-details-progress');
        expect(readmeOverlay?.parentElement).toHaveAttribute('role', 'tabpanel');
        expect(readmeOverlay?.nextElementSibling).toHaveClass('nuiget-skeleton');
        await hostSays(() => host.fail(host.requests('package/readme')[0], 'failed', 'timeout.'));
        expect(screen.getByTestId('readme-error').parentElement).toHaveAttribute('role', 'tabpanel');
    });

    it('marks the details and README cells: their bars while loading, their errors with one full stop, the stale note (UX-P3.10)', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        await selectInstalled(host);
        // The selection's metadata is unanswered: the bar over the skeleton facts.
        expect(screen.getByTestId('details-progress')).toHaveAccessibleName('Loading details');
        await hostSays(() => host.fail(metadataOf(host)[0], 'failed', 'the feed is down'));
        expect(screen.queryByTestId('details-progress')).toBeNull();
        expect(screen.getByTestId('details-error')).toHaveTextContent('The details could not be loaded: the feed is down.');
        await user.click(screen.getByTestId('details-tab-readme'));
        expect(screen.getByTestId('readme-progress')).toHaveAccessibleName('Loading the README');
        await hostSays(() => host.fail(host.requests('package/readme')[0], 'failed', 'timeout.'));
        expect(screen.queryByTestId('readme-progress')).toBeNull();
        expect(screen.getByTestId('readme-error')).toHaveTextContent('The README could not be loaded: timeout.');
        expect(screen.getByTestId('readme-error')).not.toHaveTextContent('timeout..');
        // Another project chosen: the selection is kept read-only under its note.
        await hostSays(() => host.event('session/changed', snapshot(2, B)));
        expect(screen.getByTestId('details-readonly')).toHaveTextContent('Showing Serilog of App until the packages of the selected project are listed.');
    });

    it('a selection in an unsupported project offers no write: Update/Install disabled and described by the read-only note, Uninstall disabled with its reason (UX-P3.10)', async () => {
        const host = await mountReady([pkg('Serilog', '3.0.0')], false, { reason: 'sdk-too-old', message: 'requires .NET SDK 10 or newer.' });
        await selectInstalled(host);
        await userEvent.setup().selectOptions(selector(), '3.1.0');
        const note = screen.getByTestId('details-readonly');
        expect(note.textContent).toBe('Unsupported project: requires .NET SDK 10 or newer.');
        expect(primary()).toBeDisabled();
        expect(primary()).toHaveAccessibleDescription('Unsupported project: requires .NET SDK 10 or newer.');
        expect(screen.getByTestId('uninstall-button')).toBeDisabled();
        expect(screen.getByTestId('uninstall-button')).toHaveAttribute('title', 'Serilog cannot be uninstalled: requires .NET SDK 10 or newer.');
    });

    it('stale selection: another project keeps the details read-only until its list confirms the package', async () => {
        const host = await mountReady();
        await selectInstalled(host);

        await hostSays(() => host.event('session/changed', snapshot(2, B)));
        expect(pane()).toHaveTextContent('Showing Serilog of App until the packages of the selected project are listed.');
        expect(primary()).toBeDisabled();
        // The reason shows as a note, and the disabled button is described by it (DS-STATE-7, UX-P3.3b).
        expect(primary()).toHaveAccessibleDescription('Checking the selected project.');
        expect(primary()).not.toHaveAttribute('title');
        await hostSays(() => host.respond(host.requests('installed/get')[1], { projectPath: B, fidelity: 'authoritative', isCpm: false, packages: [pkg('Serilog', '2.12.0')] }, 1));
        expect(pane()).not.toHaveTextContent('Showing Serilog of App');
        expect([...selector().options].map(element => element.textContent)).toContain('2.12.0 (installed)');
    });

    it('a browse selection under All Projects opens the project picker and installs into the projects picked', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        await hostSays(() => host.event('session/changed', snapshot(2, ALL_PROJECTS)));
        const stream = host.requests('allProjects/installed')[0];
        await hostSays(() => host.chunk(stream, { kind: 'start', projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }));
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: A, projectName: 'App', result: { projectPath: A, fidelity: 'authoritative', isCpm: false, packages: [pkg('Polly', '8.4.2')] } } }));
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: B, projectName: 'Lib', result: { projectPath: B, fidelity: 'authoritative', isCpm: false, packages: [pkg('Polly', '7.2.4')] } } }));
        await user.type(screen.getByTestId('search-input'), 'polly{Enter}');
        await hostSays(() => host.respond(host.requests('search/query')[0], { query: 'polly', results: [{ id: 'Polly', version: '8.4.2', description: '', authors: '', versions: ['8.4.2'], sourceUrl: FEED }] }));
        await user.click(option('browse-list', 'Polly'));

        expect(primary()).toHaveTextContent('Install...');
        await user.click(primary());
        const dialog = screen.getByTestId('multi-install-dialog');
        expect(within(dialog).getByRole('checkbox', { name: 'App' })).toBeDisabled();
        expect(dialog).toHaveTextContent('This version is installed');
        expect(dialog).toHaveTextContent('Installed: 7.2.4');
        expect(within(dialog).getByRole('button', { name: 'Install in 0 Projects' })).toBeDisabled();
        const results = await axe(document.body);
        expect(results).toHaveNoViolations();
        expect(axeRuleOutcome(results, 'aria-dialog-name')).toBe('passes');
        await user.click(within(dialog).getByRole('checkbox', { name: 'Lib' }));
        await user.click(within(dialog).getByRole('button', { name: 'Install in 1 Project' }));

        expect(host.requests('ops/bulkInstall').map(request => request.payload)).toEqual([{ projectPaths: [B], packageId: 'Polly', version: '8.4.2' }]);
        expect(screen.queryByTestId('multi-install-dialog')).toBeNull();
        expectFocusAfterClose('details-all-projects-multi-install-confirm');
    });

    it('an installed row under All Projects changes its own project', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        await hostSays(() => host.event('session/changed', snapshot(2, ALL_PROJECTS)));
        const stream = host.requests('allProjects/installed')[0];
        await hostSays(() => host.chunk(stream, { kind: 'start', projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }));
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: B, projectName: 'Lib', result: { projectPath: B, fidelity: 'authoritative', isCpm: false, packages: [pkg('Moq', '4.18.0')] } } }));
        await hostSays(() => host.respond(stream, { projectPaths: [A, B], errored: [] }));
        await user.click(option('installed-list', 'Moq'));
        await hostSays(() => host.respond(versionsOf(host)[0], { packageId: 'Moq', versions: ['4.20.0', '4.18.0'] }));

        expect([...selector().options].map(element => element.textContent)).toContain('4.18.0 (installed)');
        await user.selectOptions(selector(), '4.20.0');
        await user.click(primary());
        expect(host.requests('ops/update').map(request => request.payload)).toEqual([{ projectPath: B, packageId: 'Moq', version: '4.20.0', sourceUrl: undefined }]);
    });

    it('no version of a local source can be listed, and it says so', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        await user.type(screen.getByTestId('search-input'), 'mylib{Enter}');
        await hostSays(() => host.respond(host.requests('search/query')[0], { query: 'mylib', results: [{ id: 'MyLib', version: '1.0.0', description: '', authors: '', versions: [], sourceUrl: LOCAL }] }));
        await user.click(option('browse-list', 'MyLib'));
        await hostSays(() => host.respond(versionsOf(host)[0], { packageId: 'MyLib', versions: [] }));
        expect(pane()).toHaveTextContent('Versions of a local source cannot be listed.');
        expect(selector()).toHaveValue('1.0.0');
    });

    it('has no axe violations with details shown', async () => {
        const host = await mountReady();
        await selectInstalled(host);
        await hostSays(() => host.respond(metadataOf(host)[0], { metadata: metadata('Serilog', '3.0.0', { vulnerabilities: [{ advisoryUrl: 'https://github.com/advisories/GHSA-1', severity: 'Moderate' }] }) }));
        const results = await axe(document.body);
        expect(results).toHaveNoViolations();
        expect(axeRuleOutcome(results, 'label')).toBe('passes');
    });
    it('details pane does not show stale installed package in browse mode', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        await selectInstalled(host);
        expect(pane()).toHaveTextContent('Serilog');
        await user.type(screen.getByTestId('search-input'), 'polly{Enter}');
        expect(pane()).toHaveTextContent('Select a package to see its details.');
        expect(screen.queryByTestId('install-update-button')).toBeNull();
        await hostSays(() => host.respond(host.requests('search/query')[0], { query: 'polly', results: [{ id: 'Polly', version: '8.4.2', description: '', authors: '', versions: ['8.4.2'], sourceUrl: FEED }] }));
        await user.click(option('browse-list', 'Polly'));
        expect(pane()).toHaveTextContent('Polly');
        // Clearing the box ends Browse: the Installed tab's own selection comes back.
        await user.clear(screen.getByTestId('search-input'));
        expect(screen.getByTestId('tab-bar')).toBeInTheDocument();
        expect(pane()).toHaveTextContent('Serilog');
    });

    it('switching tabs and back restores each tab\'s selection and its row', async () => {
        const user = userEvent.setup();
        const host = await mountReady();
        await selectInstalled(host);
        await user.click(screen.getByTestId('updates-tab'));
        expect(pane()).toHaveTextContent('Select a package to see its details.');
        await user.click(screen.getByTestId('installed-tab'));
        expect(pane()).toHaveTextContent('Serilog');
        expect(option('installed-list', 'Serilog')).toHaveAttribute('aria-current', 'true');
    });

    it('the button of the action in progress reads its -ing word, or Queued behind a running one; the other keeps its label (DS-STATE-6, UX-P4.7)', async () => {
        const host = await mountReady([pkg('Serilog', '3.0.0'), pkg('Moq', '4.20.0')]);
        await selectInstalled(host);
        await hostSays(() => host.event('ops/progress', { opId: 'op-1', status: 'running', kind: 'update', projectPaths: [A], packageIds: ['Serilog'] }));
        expect(primary()).toHaveTextContent('Updating');
        expect(primary()).toBeDisabled();
        expect(screen.getByTestId('uninstall-button')).toHaveTextContent('Uninstall');
        await hostSays(() => host.event('ops/completed', { opId: 'op-1', kind: 'update', status: 'completed', projectPath: A, packageId: 'Serilog' }));
        // An uninstall waiting behind another package's running operation: Uninstall reads Queued, the primary keeps its label.
        await hostSays(() => host.event('ops/progress', { opId: 'op-run', status: 'running', kind: 'install', projectPaths: [A], packageIds: ['Moq'] }));
        await hostSays(() => host.event('ops/progress', { opId: 'op-2', status: 'queued', kind: 'remove', projectPaths: [A], packageIds: ['Serilog'] }));
        expect(screen.getByTestId('uninstall-button')).toHaveTextContent('Queued');
        expect(primary()).not.toHaveTextContent('Queued');
        expect(primary()).not.toHaveTextContent('Working');
    });

    describe('the version list bound (UX-P5.fix-42, DS-OVERFLOW-8)', () => {
        /** 120 versions, newest first: V[0] is 1.119.0, V[80] is 1.39.0. */
        const V = Array.from({ length: 120 }, (_, index) => `1.${119 - index}.0`);
        const texts = (): string[] => [...selector().options].map(option => option.textContent ?? '');

        it('boundedVersions keeps a list of 50 or fewer whole, else the newest 50 and each pinned version beyond them, in list order', () => {
            expect(VERSION_BOUND).toBe(50);
            expect(boundedVersions(V.slice(0, 50), new Set(), false)).toEqual(V.slice(0, 50));
            expect(boundedVersions(V, new Set([V[100], V[80], V[3]]), false)).toEqual([...V.slice(0, 50), V[80], V[100]]);
            expect(boundedVersions(V, new Set([V[100]]), true)).toEqual(V);
        });

        it('lists the newest 50 versions and Show All Versions last when more are listed', async () => {
            const host = await mountReady([pkg('Serilog', V[80])]);
            await selectInstalled(host, 'Serilog', V);
            expect(texts().slice(0, 50)).toEqual(V.slice(0, 50));
            expect(texts().at(-1)).toBe('Show All Versions');
            expect(selector().options).toHaveLength(52);
            const results = await axe(document.body);
            expect(results).toHaveNoViolations();
        });

        it('keeps an installed version beyond the newest 50 listed, in list order, marked (installed)', async () => {
            const host = await mountReady([pkg('Serilog', V[80])]);
            await selectInstalled(host, 'Serilog', V);
            expect(texts()[50]).toBe(`${V[80]} (installed)`);
        });

        it('keeps a chosen version beyond the newest 50 listed and selected', async () => {
            // A Browse result at V[100] is the chosen version of a bounded list: listed, selected, Show All Versions still last.
            const user = userEvent.setup();
            const host = await mountReady();
            await user.type(screen.getByTestId('search-input'), 'polly{Enter}');
            await hostSays(() => host.respond(host.requests('search/query')[0], { query: 'polly', results: [{ id: 'Polly', version: V[100], description: '', authors: '', versions: [V[100]], sourceUrl: FEED }] }));
            await user.click(option('browse-list', 'Polly'));
            await hostSays(() => host.respond(versionsOf(host).at(-1)!, { packageId: 'Polly', versions: V }));
            expect(selector()).toHaveValue(V[100]);
            expect(texts()[50]).toBe(V[100]);
            expect(texts().at(-1)).toBe('Show All Versions');
            expect(selector().options).toHaveLength(52);
        });

        it('Show All Versions lists every version, keeps the chosen version and the focus, and asks no package/metadata', async () => {
            const user = userEvent.setup();
            const host = await mountReady([pkg('Serilog', V[80])]);
            await selectInstalled(host, 'Serilog', V);
            const asked = metadataOf(host).length;
            selector().focus();
            await user.selectOptions(selector(), '');
            expect(selector()).toHaveValue(V[80]);
            expect(document.activeElement).toBe(selector());
            expect(texts()).not.toContain('Show All Versions');
            expect(selector().options).toHaveLength(120);
            expect(metadataOf(host)).toHaveLength(asked);
            expect(host.requests('ops/update')).toHaveLength(0);
        });

        it('says All versions are listed. once', async () => {
            const user = userEvent.setup();
            const heard: string[] = [];
            const host = await mountReady([pkg('Serilog', V[80])], false, undefined, heard);
            await selectInstalled(host, 'Serilog', V);
            await user.selectOptions(selector(), '');
            expect(heard.filter(message => message === 'All versions are listed.')).toHaveLength(1);
        });

        it('a list of 50 or fewer has no Show All Versions option', async () => {
            const host = await mountReady([pkg('Serilog', V[10])]);
            await selectInstalled(host, 'Serilog', V.slice(0, 50));
            expect(texts()).not.toContain('Show All Versions');
            expect(selector().options).toHaveLength(50);
        });

        it('the expansion survives a version choice, a revalidation and a prerelease change, and a new selection is bounded again', async () => {
            const user = userEvent.setup();
            const host = await mountReady([pkg('Serilog', V[80]), pkg('Polly', '8.4.2')]);
            await selectInstalled(host, 'Serilog', V);
            await user.selectOptions(selector(), '');
            await user.selectOptions(selector(), V[90]);
            expect(selector().options).toHaveLength(120);
            await hostSays(() => host.invalidate([[resourceKeys.versions('Serilog', undefined, false), 2]]));
            await hostSays(() => host.respond(versionsOf(host).at(-1)!, { packageId: 'Serilog', versions: V }));
            expect(selector().options).toHaveLength(120);
            await hostSays(() => host.event('session/changed', { ...snapshot(2), includePrerelease: true }));
            await hostSays(() => host.respond(versionsOf(host).at(-1)!, { packageId: 'Serilog', versions: V }));
            expect(selector().options).toHaveLength(120);
            await selectInstalled(host, 'Polly', V);
            expect(texts().at(-1)).toBe('Show All Versions');
        });

        it('Downgrade and Update still compare against the full list', async () => {
            const user = userEvent.setup();
            // Installed at index 80, chosen at index 3: an update.
            const host = await mountReady([pkg('Serilog', V[80])]);
            await selectInstalled(host, 'Serilog', V);
            await user.selectOptions(selector(), V[3]);
            expect(primary()).toHaveTextContent('Update');
            cleanup();
            // Installed at index 3, chosen at index 80 (after the expansion): a downgrade.
            const again = await mountReady([pkg('Serilog', V[3])]);
            await selectInstalled(again, 'Serilog', V);
            await user.selectOptions(selector(), '');
            await user.selectOptions(selector(), V[80]);
            expect(primary()).toHaveTextContent('Downgrade');
        });
    });

    describe('package source mapping (UX-P5.10b, G8)', () => {
        const mappingOf = (host: FakeHost) => host.requests('package/sourceMapping');
        const terms = (): Array<string | null> => [...pane().querySelectorAll('dt')].map(term => term.textContent);
        const fact = (term: string): HTMLElement => within(pane()).getByText(term, { selector: 'dt' }).nextElementSibling as HTMLElement;
        const NOWHERE = 'Package source mapping leaves no enabled source for this package';

        it('a package under no mapping shows no Source mapping fact and no mapping note', async () => {
            const host = await mountReady();
            await selectInstalled(host);
            await hostSays(() => host.respond(mappingOf(host)[0], { mapping: { mapped: false, sources: [{ name: 'feed', url: FEED }] } }));
            await hostSays(() => host.respond(metadataOf(host)[0], { metadata: metadata('Serilog', '3.0.0', { projectUrl: 'https://serilog.net' }) }));
            expect(terms()).not.toContain('Source mapping');
            expect(pane()).not.toHaveTextContent(NOWHERE);
        });

        it('a mapped package lists its sources and the winning pattern as the Source mapping fact, after Project URL', async () => {
            const host = await mountReady();
            await selectInstalled(host);
            await hostSays(() => host.respond(metadataOf(host)[0], { metadata: metadata('Serilog', '3.0.0', { projectUrl: 'https://serilog.net' }) }));
            await hostSays(() => host.respond(mappingOf(host)[0], { mapping: { mapped: true, pattern: 'Serilog*', sources: [{ name: 'feed', url: FEED }, { name: 'local', url: LOCAL }] } }));
            expect(terms()).toEqual(['Version', 'Authors', 'Project URL', 'Source mapping']);
            expect(fact('Source mapping').textContent).toBe('feed, local (pattern Serilog*)');
            // Configuration text: plain, never a link.
            expect(within(fact('Source mapping')).queryByRole('link')).toBeNull();
            expect(pane()).not.toHaveTextContent(NOWHERE);
            const results = await axe(document.body);
            expect(results).toHaveNoViolations();
        });

        it('a mapping that leaves no source says so in the header in place of the versions note, with and without a pattern, in the loading, empty and loaded states', async () => {
            const user = userEvent.setup();
            const host = await mountReady();
            await selectInstalled(host, 'Serilog', []);
            expect(screen.getByTestId('details-header')).toHaveTextContent('No versions were found on the package sources.');
            await hostSays(() => host.respond(mappingOf(host)[0], { mapping: { mapped: true, pattern: 'Contoso.*', sources: [] } }));
            // Loading: the note shows while the details bar runs.
            expect(screen.getByTestId('details-progress')).toBeInTheDocument();
            expect(screen.getByTestId('details-header')).toHaveTextContent(`${NOWHERE} (pattern Contoso.*).`);
            expect(screen.getByTestId('details-header')).not.toHaveTextContent('No versions were found on the package sources.');
            // Loaded: the facts carry no Source mapping fact for a mapping that leaves no source.
            await hostSays(() => host.respond(metadataOf(host)[0], { metadata: metadata('Serilog', '3.0.0') }));
            expect(terms()).not.toContain('Source mapping');
            expect(screen.getByTestId('details-header')).toHaveTextContent(`${NOWHERE} (pattern Contoso.*).`);
            const results = await axe(document.body);
            expect(results).toHaveNoViolations();
            // Empty: no source has details; the note stays, also on the README tab.
            await hostSays(() => host.invalidate([[resourceKeys.sources('/w/App'), 2]]));
            await hostSays(() => host.respond(mappingOf(host)[1], { mapping: { mapped: true, sources: [] } }));
            await hostSays(() => host.invalidate([[resourceKeys.metadata('Serilog', '3.0.0', undefined), 2]]));
            await hostSays(() => host.respond(metadataOf(host)[metadataOf(host).length - 1], { metadata: null }));
            expect(pane()).toHaveTextContent('No package source has details for this version.');
            expect(screen.getByTestId('details-header')).toHaveTextContent(`${NOWHERE}.`);
            expect(screen.getByTestId('details-header')).not.toHaveTextContent('(pattern');
            await user.click(screen.getByTestId('details-tab-readme'));
            expect(screen.getByTestId('details-header')).toHaveTextContent(`${NOWHERE}.`);
        });

        it('the versions error keeps its Retry beside the mapping note', async () => {
            const user = userEvent.setup();
            const host = await mountReady();
            await user.click(option('installed-list', 'Serilog'));
            await hostSays(() => host.fail(versionsOf(host)[0], 'failed', 'the feed is down'));
            await hostSays(() => host.respond(mappingOf(host)[0], { mapping: { mapped: true, pattern: 'Contoso.*', sources: [] } }));
            const header = screen.getByTestId('details-header');
            expect(header).toHaveTextContent(`${NOWHERE} (pattern Contoso.*).`);
            expect(within(header).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
        });

        it('a rejected or unanswered mapping ask shows nothing', async () => {
            const host = await mountReady();
            await selectInstalled(host, 'Serilog', []);
            await hostSays(() => host.respond(metadataOf(host)[0], { metadata: metadata('Serilog', '3.0.0') }));
            // Unanswered: nothing is claimed, and the versions note keeps its place.
            expect(terms()).not.toContain('Source mapping');
            expect(screen.getByTestId('details-header')).toHaveTextContent('No versions were found on the package sources.');
            await hostSays(() => host.fail(mappingOf(host)[0], 'failed', 'the config could not be read'));
            expect(terms()).not.toContain('Source mapping');
            expect(pane()).not.toHaveTextContent(NOWHERE);
            expect(screen.getByTestId('details-header')).toHaveTextContent('No versions were found on the package sources.');
        });

        it('the mapping is asked again when the sources are invalidated and the shown answer stays until the new one', async () => {
            const host = await mountReady();
            await selectInstalled(host);
            await hostSays(() => host.respond(metadataOf(host)[0], { metadata: metadata('Serilog', '3.0.0') }));
            await hostSays(() => host.respond(mappingOf(host)[0], { mapping: { mapped: true, pattern: 'Serilog*', sources: [{ name: 'feed', url: FEED }] } }));
            expect(fact('Source mapping').textContent).toBe('feed (pattern Serilog*)');
            // Another invalidation asks nothing.
            await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
            expect(mappingOf(host)).toHaveLength(1);
            await hostSays(() => host.invalidate([[resourceKeys.sources('/w/App'), 2]]));
            expect(mappingOf(host)).toHaveLength(2);
            expect(fact('Source mapping').textContent).toBe('feed (pattern Serilog*)');
            await hostSays(() => host.respond(mappingOf(host)[1], { mapping: { mapped: true, sources: [{ name: 'feed', url: FEED }] } }));
            expect(fact('Source mapping').textContent).toBe('feed');
        });

        it('a transitive row asks no mapping and shows none', async () => {
            const user = userEvent.setup();
            const host = await mountReady();
            await user.click(screen.getByTestId('section-header-transitive'));
            await waitFor(() => expect(host.requests('transitive/get')).toHaveLength(1));
            await hostSays(() => host.respond(host.requests('transitive/get')[0], { projectPath: A, dataSourceAvailable: true, frameworks: [{ targetFramework: 'net8.0', packages: [{ id: 'Microsoft.Extensions.Logging', version: '9.0.0', requiredByChain: ['Serilog'] }] }] }, 1));
            await user.click(within(screen.getByTestId('package-row-microsoft.extensions.logging')).getByRole('treeitem'));
            const details = screen.getByTestId('transitive-details');
            expect(details).toHaveTextContent('Required by');
            expect(mappingOf(host)).toHaveLength(0);
            expect([...details.querySelectorAll('dt')].map(term => term.textContent)).not.toContain('Source mapping');
        });

        it('the mapping ask names no project and never the All Projects sentinel', async () => {
            const user = userEvent.setup();
            const host = await mountReady();
            await selectInstalled(host);
            await hostSays(() => host.event('session/changed', snapshot(2, ALL_PROJECTS)));
            await user.type(screen.getByTestId('search-input'), 'polly{Enter}');
            await hostSays(() => host.respond(host.requests('search/query')[0], { query: 'polly', results: [{ id: 'Polly', version: '8.4.2', description: '', authors: '', versions: ['8.4.2'], sourceUrl: FEED }] }));
            await user.click(option('browse-list', 'Polly'));
            expect(mappingOf(host).map(request => request.payload.packageId)).toContain('Polly');
            expect(mappingOf(host).every(request => !('projectPath' in request.payload))).toBe(true);
        });
    });

    describe('a first load is said in the live region (a11y-first-load-announced, UX-P4.6)', () => {
        it('the details and the README of the shown package, once each: not on a revalidation, another version or a tab shown again; again for another package', async () => {
            const user = userEvent.setup();
            const heard: string[] = [];
            const host = await mountReady([pkg('Serilog', '3.0.0'), pkg('Moq', '4.20.0')], false, undefined, heard);
            await selectInstalled(host);
            expect(heard).toEqual(['Loading details']);
            await waitFor(() => expect(screen.getByTestId('status-live')).toHaveTextContent('Loading details'));
            await hostSays(() => host.respond(metadataOf(host).at(-1)!, { metadata: metadata('Serilog', '3.0.0') }));
            await hostSays(() => host.invalidate([[resourceKeys.metadata('Serilog', '3.0.0', undefined), 2]]));
            await hostSays(() => host.respond(metadataOf(host).at(-1)!, { metadata: metadata('Serilog', '3.0.0') }));
            // Another version of the shown package is the same shown key.
            await user.selectOptions(selector(), '3.1.0');
            await hostSays(() => host.respond(metadataOf(host).at(-1)!, { metadata: metadata('Serilog', '3.1.0') }));
            expect(heard).toEqual(['Loading details']);
            await user.click(screen.getByTestId('details-tab-readme'));
            expect(heard).toEqual(['Loading details', 'Loading the README']);
            await hostSays(() => host.respond(host.requests('package/readme').at(-1)!, { readme: '# Serilog' }));
            await user.click(screen.getByTestId('details-tab-details'));
            await user.click(screen.getByTestId('details-tab-readme'));
            expect(screen.getByTestId('readme-content')).toBeInTheDocument();
            expect(heard).toEqual(['Loading details', 'Loading the README']);
            await selectInstalled(host, 'Moq', ['4.20.0']);
            expect(heard).toEqual(['Loading details', 'Loading the README', 'Loading details']);
        });
    });
});

describe('primaryAction', () => {
    it('Install without an installed version; Update and Downgrade by the order of the list, Update when it cannot tell', () => {
        expect(primaryAction(undefined, '1.0.0', ['1.0.0'])).toBe('Install');
        expect(primaryAction('2.0.0', '3.0.0', ['3.0.0', '2.0.0', '1.0.0'])).toBe('Update');
        expect(primaryAction('2.0.0', '1.0.0', ['3.0.0', '2.0.0', '1.0.0'])).toBe('Downgrade');
        expect(primaryAction('2.0.0-beta', '1.0.0', ['3.0.0', '1.0.0'])).toBe('Update');
    });

});
