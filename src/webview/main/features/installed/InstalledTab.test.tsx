import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALL_PROJECTS, resourceKeys, type BulkOutcome, type InstalledPackage, type InstalledResult, type OperationOutcome, type SessionSnapshot, type TransitiveResult } from '../../../../protocol';
import { createFakeHost, type FakeHost } from '../../../shared/bus/testSupport';
import { axeRuleOutcome, expectFocusAfterClose, expectFocusKept, expectFocusOnListTabStop, installFakeLayout } from '../../../shared/primitives/testSupport';
import { StoreProvider } from '../../../shared/store/StoreProvider';
import { TYPEAHEAD_RESET_MS } from '../../../shared/primitives';
import { MainShell } from '../../MainShell';
import { DetailsPane } from '../details/DetailsPane';
import { InstalledTab } from './InstalledTab';

const A = '/w/App/App.csproj';
const B = '/w/Lib/Lib.csproj';
const snapshot = (rev: number, selectedProject = A): SessionSnapshot => ({ rev, selectedProject, selectedSource: 'all', includePrerelease: false, restoreEnabled: true, origin: 'host' });
const pkg = (id: string, changes: Partial<InstalledPackage> = {}): InstalledPackage => ({ id, version: '1.0.0', versionType: 'standard', declaration: 'project', ...changes });
const installed = (projectPath: string, packages: InstalledPackage[]): InstalledResult => ({ projectPath, fidelity: 'authoritative', isCpm: false, packages });
const THREE = [pkg('Serilog', { version: '3.0.0' }), pkg('Moq', { version: '4.20.0' }), pkg('Newtonsoft.Json', { version: '13.0.1', declaration: 'central' })];

// The bundled default icon the host puts on the root; `defaultPackageIcon()` keeps the first value it finds.
const DEFAULT_ICON = 'https://file+.vscode-resource.vscode-cdn.net/ext/resources/package-icon.png';
document.body.setAttribute('data-package-icon', DEFAULT_ICON);

const hostSays = (say: () => void): Promise<void> => act(async () => {
    say();
    await Promise.resolve();
});

function mount(withDetails = false): FakeHost {
    const host = createFakeHost();
    render(<StoreProvider bus={host.bus}><MainShell installed={view => <InstalledTab {...view} />} {...(withDetails ? { details: view => <DetailsPane {...view} /> } : {})} /></StoreProvider>);
    return host;
}

/** The panel on project A with the three packages listed; with the details pane when asked. */
async function mountWith(packages: InstalledPackage[] = THREE, withDetails = false): Promise<FakeHost> {
    const host = mount(withDetails);
    await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
    await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }, 1));
    await hostSays(() => host.respond(host.requests('installed/get')[0], installed(A, packages), 1));
    return host;
}

const optionOf = (id: string): HTMLElement => within(screen.getByTestId(`package-row-${id.toLowerCase()}`)).getByRole('treeitem');
/** The package rows of the tree; its group rows are treeitems too. */
const names = (): string[] => {
    const list = screen.queryByTestId('installed-list');
    return list === null ? [] : [...list.querySelectorAll('.nuiget-row-option')].map(element => element.querySelector('.nuiget-row-name')?.textContent ?? '');
};
/** The rows under the Transitive group row, its last level-1 group. */
const transitiveRows = (): HTMLElement[] => [...screen.getByTestId('installed-list').querySelectorAll<HTMLElement>('[data-testid="group-row-transitive"] ~ .nuiget-row:not([data-row-kind="group"]) .nuiget-row-option')];
const groupItem = (id: string): HTMLElement => screen.getByTestId(`group-row-${id}`).querySelector('[role="treeitem"]') as HTMLElement;
const uninstallSelected = (): HTMLElement => screen.getByTestId('uninstall-selected-button');
const said = (): string => screen.getByTestId('status-live').textContent ?? '';
/** A restore's bulk outcome in the workflow's shape: one `results` and one `restores` entry per project (UX-P4.fix-10). */
const restoreOf = (opId: string, status: BulkOutcome['status'], steps: Array<{ projectPath: string; ok: boolean; error?: string }>): BulkOutcome => ({
    opId,
    status,
    results: steps.map(step => ({ opId, kind: 'restore', status: step.ok ? 'completed' : 'failed', projectPath: step.projectPath, restore: { ok: step.ok, error: step.error }, message: step.error })),
    restores: steps.map(step => ({ projectPath: step.projectPath, ok: step.ok, error: step.error })),
});

describe('main panel: Installed tab', () => {
    let removeLayout: () => void;

    beforeEach(() => {
        removeLayout = installFakeLayout({ viewport: 400, row: 44 });
    });

    afterEach(() => {
        removeLayout();
    });

    it("lists the committed project's packages as a multi-selectable tree under the Direct packages group row, with the filter applied", async () => {
        const user = userEvent.setup();
        await mountWith();
        const list = screen.getByTestId('installed-list');
        expect(list).toHaveAttribute('role', 'tree');
        expect(within(list).getByTestId('group-row-direct').querySelector('[role="treeitem"]')).toHaveAttribute('aria-expanded', 'true');
        expect(list).toHaveAttribute('aria-multiselectable', 'true');
        expect(list).toHaveAccessibleName('Installed packages');
        // The fixture lists Serilog, Moq, Newtonsoft.Json; the rows read in id order, as the sidebar's (UX-P3.fix-1).
        expect(THREE.map(entry => entry.id)).toEqual(['Serilog', 'Moq', 'Newtonsoft.Json']);
        expect(names()).toEqual(['Moq', 'Newtonsoft.Json', 'Serilog']);
        expect(optionOf('Newtonsoft.Json')).toHaveAccessibleDescription(/Centrally managed/);
        await user.type(screen.getByTestId('search-input'), '@installed ser');
        expect(names()).toEqual(['Serilog']);
        await user.clear(screen.getByTestId('search-input'));
        await user.type(screen.getByTestId('search-input'), '@installed zzz');
        expect(screen.getByText('No installed package matches "zzz".')).toBeInTheDocument();
        // The current row: a click, shown as aria-current; the bulk set is apart from it.
        await user.clear(screen.getByTestId('search-input'));
        await user.click(optionOf('Moq'));
        expect(optionOf('Moq')).toHaveAttribute('aria-current', 'true');
        expect(optionOf('Moq')).toHaveAttribute('aria-selected', 'false');
    });

    it('a package row carries its menu context: read-only rows say so, the group row has none', async () => {
        await mountWith([pkg('Serilog', { version: '3.*', resolvedVersion: '3.1.1', versionType: 'floating' }), pkg('Moq', { declaration: 'central' }), pkg('Sdk', { isImplicit: true })]);
        const contextOf = (id: string): unknown => JSON.parse(screen.getByTestId(`package-row-${id}`).dataset.vscodeContext ?? '{}');
        expect(contextOf('serilog')).toEqual({ preventDefaultContextMenuItems: true, webviewSection: 'installedRow', packageId: 'Serilog', projectPath: A, installedVersion: '3.1.1', versionType: 'floating', 'nuiget.central': false, 'nuiget.readOnly': false });
        expect(contextOf('moq')).toMatchObject({ 'nuiget.central': true, 'nuiget.readOnly': false });
        expect(contextOf('sdk')).toMatchObject({ 'nuiget.readOnly': true });
        expect(screen.getByTestId('group-row-direct')).not.toHaveAttribute('data-vscode-context');
    });

    it('the bar stays over a provisional first list until the answer, with no skeleton and the list aria-busy (X78)', async () => {
        const host = mount();
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
        await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }] }, 1));
        const [request] = host.requests('installed/get');
        // The skeleton's first load is never aria-busy (the cells main-installed-loading and sidebar-installed-loading).
        expect(document.querySelector('[aria-busy="true"]')).toBeNull();
        await hostSays(() => host.chunk(request, { kind: 'provisional', result: { ...installed(A, THREE), fidelity: 'provisional' } }));
        expect(names()).toHaveLength(3);
        expect(screen.getByTestId('installed-progress')).toHaveAccessibleName('Loading installed packages');
        expect(document.querySelector('.nuiget-skeleton')).toBeNull();
        expect(screen.getByTestId('installed-list')).toHaveAttribute('aria-busy', 'true');
        await hostSays(() => host.respond(request, installed(A, THREE), 1));
        expect(screen.queryByTestId('installed-progress')).toBeNull();
        expect(screen.getByTestId('installed-list')).not.toHaveAttribute('aria-busy', 'true');
    });

    it('a first load is the bar and the skeleton; an answer replaces them, a revalidation keeps the rows under the bar', async () => {
        const host = mount();
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
        await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }] }, 1));
        expect(screen.getByTestId('installed-progress')).toHaveAccessibleName('Loading installed packages');
        expect(document.querySelectorAll('.nuiget-listbox-empty .nuiget-skeleton-row')).toHaveLength(3);
        expect(screen.queryByTestId('group-row-direct')).toBeNull();
        expect(screen.queryByTestId('group-row-transitive')).toBeNull();
        await hostSays(() => host.respond(host.requests('installed/get')[0], installed(A, THREE), 1));
        expect(screen.queryByTestId('installed-progress')).toBeNull();
        expect(document.querySelector('.nuiget-skeleton')).toBeNull();
        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
        expect(screen.getByTestId('installed-progress')).toHaveAccessibleName('Refreshing installed packages');
        expect(names()).toHaveLength(3);
        expect(screen.getByTestId('installed-list')).toHaveAttribute('aria-busy', 'true');
        // Revalidation is the bar's: the group row shows no spinner of its own.
        expect(screen.getByTestId('group-row-direct').querySelector('.nuiget-spinner')).toBeNull();
    });

    it('an empty project and a failed read have their markers; the sentence ends with one full stop', async () => {
        await mountWith([]);
        expect(screen.getByTestId('installed-empty')).toHaveTextContent('No packages installed.');
        expect(screen.queryByTestId('installed-error')).toBeNull();
        cleanup();
        const failing = mount();
        await hostSays(() => failing.respond(failing.requests('session/get')[0], snapshot(1)));
        await hostSays(() => failing.respond(failing.requests('projects/list')[0], { projects: [{ name: 'App', path: A }] }, 1));
        await hostSays(() => failing.fail(failing.requests('installed/get')[0], 'failed', 'The project file could not be read.'));
        const banner = screen.getByTestId('installed-error');
        expect(banner).toHaveTextContent('The installed packages of App could not be loaded: The project file could not be read.');
        expect(banner.querySelector('.nuiget-banner-text')?.textContent?.endsWith('read.')).toBe(true);
        expect(within(banner).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
        expect(screen.queryByTestId('group-row-direct')).toBeNull();
        expect(screen.queryByTestId('group-row-transitive')).toBeNull();
    });

    it('an unresolved row says why in its description; its version cell keeps the word', async () => {
        await mountWith([pkg('Serilog', { version: '', versionType: 'unresolved', declaration: 'unresolved' })]);
        const option = optionOf('Serilog');
        expect(option).toHaveAttribute('aria-disabled', 'true');
        expect(option).toHaveAccessibleDescription(expect.stringContaining('Its reference could not be resolved.'));
        expect(option.querySelector('.nuiget-row-version')).toHaveTextContent('unresolved');
    });

    it('provisional: the badge leaves when the authoritative list replaces the chunk', async () => {
        // The main panel shows a project header, and with it the badge, in All Projects; the evaluated list arrives
        // as a second `project` chunk for the same project.
        const host = await mountWith();
        await hostSays(() => host.event('session/changed', snapshot(2, ALL_PROJECTS)));
        const request = host.requests('allProjects/installed')[0];
        await hostSays(() => host.chunk(request, { kind: 'project', chunk: { projectPath: A, projectName: 'App', result: { ...installed(A, THREE), fidelity: 'provisional' } } }));
        const header = (): HTMLElement => screen.getByTestId('section-header-project-app').closest('.nuiget-section-header') as HTMLElement;
        expect(within(header()).getByText('Provisional')).toBeInTheDocument();
        await hostSays(() => host.chunk(request, { kind: 'project', chunk: { projectPath: A, projectName: 'App', result: installed(A, THREE) } }));
        expect(within(header()).queryByText('provisional')).toBeNull();
    });

    it('provisional: the Direct packages group row carries the badge until the authoritative list replaces it', async () => {
        const host = mount();
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
        await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }, 1));
        await hostSays(() => host.respond(host.requests('installed/get')[0], { ...installed(A, THREE), fidelity: 'provisional' }, 1));
        expect(within(screen.getByTestId('group-row-direct')).getByTestId('installed-provisional')).toHaveTextContent('Provisional');
        expect(names()).toEqual(['Moq', 'Newtonsoft.Json', 'Serilog']);

        // The evaluation finishes: the host invalidates the key and the authoritative list replaces the provisional one.
        await hostSays(() => host.event('resources/invalidated', { scope: { kind: 'project', projectPaths: [A] }, reason: 'file-watcher', generation: 2, keys: [{ key: resourceKeys.installed(A), generation: 2 }] }));
        await hostSays(() => host.respond(host.requests('installed/get')[1], installed(A, THREE), 2));
        expect(screen.queryByText('provisional')).toBeNull();
    });

    it('one project: no Collapse All or Expand All on the toolbar (UX-P5.8, MI10)', async () => {
        await mountWith();
        expect(within(screen.getByTestId('installed-toolbar')).queryByTestId('expand-collapse-button')).toBeNull();
    });

    it('select all selects the removable rows only and the toolbar counts them', async () => {
        const user = userEvent.setup();
        await mountWith();
        // The toolbar box of the measurements (UX-P0.10).
        expect(screen.getByTestId('installed-toolbar')).toHaveAttribute('role', 'toolbar');
        expect(screen.getByTestId('installed-toolbar')).toContainElement(screen.getByTestId('select-all-button'));
        expect(uninstallSelected()).toBeDisabled();
        expect(uninstallSelected()).toHaveTextContent('Uninstall Selected (0)');
        // The primary collapses to its glyph below 250 and keeps its label and count as its name (UX-P3.fix-14).
        expect(uninstallSelected().querySelector('.nuiget-button-icon svg')).not.toBeNull();
        expect(uninstallSelected()).toHaveAccessibleName('Uninstall Selected (0)');
        await user.click(screen.getByTestId('select-all-button'));
        expect(screen.getByTestId('select-all-button')).toHaveAttribute('aria-pressed', 'true');
        // A centrally managed row is removable: an uninstall keeps its central entry (ADR-004).
        expect(['Serilog', 'Moq', 'Newtonsoft.Json'].map(id => optionOf(id).getAttribute('aria-selected'))).toEqual(['true', 'true', 'true']);
        expect(uninstallSelected()).toHaveTextContent('Uninstall Selected (3)');
        // A second press clears.
        await user.click(screen.getByTestId('select-all-button'));
        expect(uninstallSelected()).toHaveTextContent('Uninstall Selected (0)');
        // Space on the central row selects it.
        optionOf('Newtonsoft.Json').focus();
        await user.keyboard(' ');
        expect(optionOf('Newtonsoft.Json')).toHaveAttribute('aria-selected', 'true');
        optionOf('Moq').focus();
        await user.keyboard(' ');
        expect(uninstallSelected()).toHaveTextContent('Uninstall Selected (2)');
    });

    it('Enter, ArrowLeft and ArrowRight collapse and expand a group row; its rows leave and return and the bulk set survives', async () => {
        const user = userEvent.setup();
        await mountWith();
        await user.click(screen.getByTestId('select-all-button'));
        const group = (): HTMLElement => screen.getByTestId('group-row-direct').querySelector('[role="treeitem"]') as HTMLElement;
        group().focus();
        await user.keyboard('{Enter}');
        expect(group()).toHaveAttribute('aria-expanded', 'false');
        expect(names()).toEqual([]);
        expect(uninstallSelected()).toHaveTextContent('Uninstall Selected (3)');
        await user.keyboard('{ArrowRight}');
        expect(group()).toHaveAttribute('aria-expanded', 'true');
        expect(names()).toEqual(['Moq', 'Newtonsoft.Json', 'Serilog']);
        await user.keyboard('{ArrowLeft}');
        expect(group()).toHaveAttribute('aria-expanded', 'false');
        await user.keyboard('{ArrowRight}');
        expect(optionOf('Moq')).toHaveAttribute('aria-selected', 'true');
    });

    it('the tree is described by the hint that names the group keys', async () => {
        await mountWith();
        expect(screen.getByTestId('installed-list')).toHaveAccessibleDescription('Space selects the package for a bulk action. Enter shows its details. Delete (Cmd+Backspace) uninstalls it. Shift+F10 opens the actions menu. On a group row, Enter, Left and Right expand and collapse it. Ctrl+Up (Cmd+Up) returns to the search box.');
    });

    it('a busy row cannot join the bulk set and Space says why', async () => {
        const user = userEvent.setup();
        await mountWith();
        await user.click(within(screen.getByTestId('package-row-moq')).getByTestId('row-action-uninstall'));
        expect(optionOf('Moq')).toHaveAttribute('aria-busy', 'true');
        optionOf('Moq').focus();
        await user.keyboard(' ');
        expect(optionOf('Moq')).toHaveAttribute('aria-selected', 'false');
        await waitFor(() => expect(said()).toBe('An operation on this package is running.'));
        expect(uninstallSelected()).toHaveTextContent('Uninstall Selected (0)');
    });

    it('the dialog lists the selected packages; Escape and Cancel send nothing', async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        await user.click(screen.getByTestId('select-all-button'));
        await user.click(uninstallSelected());
        const dialog = screen.getByRole('alertdialog', { name: 'Uninstall 3 packages?' });
        expect(within(dialog).getAllByRole('listitem').map(item => item.textContent)).toEqual(['Moq', 'Newtonsoft.Json', 'Serilog']);
        expect(dialog).toHaveTextContent('From App:');
        await user.keyboard('{Escape}');
        expect(screen.queryByRole('alertdialog')).toBeNull();
        expectFocusAfterClose('installed-bulk-uninstall-escape');
        await user.click(uninstallSelected());
        await user.click(screen.getByTestId('confirm-dialog-cancel'));
        expect(screen.queryByRole('alertdialog')).toBeNull();
        expectFocusAfterClose('installed-bulk-uninstall-cancel');
        expect(host.requests('ops/bulkRemove')).toHaveLength(0);
        expect(uninstallSelected()).toHaveTextContent('Uninstall Selected (3)');
    });

    it('Confirm asks ops/bulkRemove with exactly the listed ids, closes the dialog, and the rows are busy until the request settles', async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        await user.click(screen.getByTestId('select-all-button'));
        await user.click(uninstallSelected());
        await user.click(screen.getByTestId('confirm-dialog-confirm'));
        expect(screen.queryByRole('alertdialog')).toBeNull();
        expectFocusOnListTabStop('installed-list');
        expectFocusAfterClose('installed-bulk-uninstall-confirm');
        expect(host.requests('ops/bulkRemove').map(request => request.payload)).toEqual([{ projectPath: A, packages: ['Moq', 'Newtonsoft.Json', 'Serilog'] }]);
        // Busy from the request on, before the host reports anything (N61), and nothing left the list.
        expect(optionOf('Serilog')).toHaveAttribute('aria-busy', 'true');
        expect(optionOf('Moq')).toHaveAttribute('aria-busy', 'true');
        expect(optionOf('Newtonsoft.Json')).toHaveAttribute('aria-busy', 'true');
        expect(uninstallSelected()).toHaveTextContent('Uninstall Selected (0)');
        const done: BulkOutcome = { opId: 'op1', status: 'completed', results: [], restores: [] };
        await hostSays(() => host.respond(host.requests('ops/bulkRemove')[0], done));
        for (const id of ['Serilog', 'Moq', 'Newtonsoft.Json']) {
            expect(optionOf(id)).not.toHaveAttribute('aria-busy');
        }
        expect(names()).toEqual(['Moq', 'Newtonsoft.Json', 'Serilog']);
    });

    it("a partial outcome leaves the failed row where the host's list has it and is announced", async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        await user.click(screen.getByTestId('select-all-button'));
        await user.click(uninstallSelected());
        await user.click(screen.getByTestId('confirm-dialog-confirm'));
        expectFocusOnListTabStop('installed-list');
        expectFocusAfterClose('installed-bulk-uninstall-partial-confirm');
        const removed = (packageId: string, status: OperationOutcome['status']): OperationOutcome => ({ opId: `op-${packageId}`, kind: 'remove', status, projectPath: A, packageId, message: status === 'failed' ? 'Moq could not be removed' : undefined });
        const partial: BulkOutcome = { opId: 'op2', status: 'partial', results: [removed('Serilog', 'completed'), removed('Moq', 'failed')], restores: [{ projectPath: A, ok: true }] };
        await hostSays(() => host.respond(host.requests('ops/bulkRemove')[0], partial));
        await waitFor(() => expect(said()).toBe('Uninstalled 1 of 2 packages'));
        // Rows leave only with the host's next list: then Moq is still there.
        expect(names()).toEqual(['Moq', 'Newtonsoft.Json', 'Serilog']);
        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
        await hostSays(() => host.respond(host.requests('installed/get')[1], installed(A, [THREE[1], THREE[2]]), 2));
        expect(names()).toEqual(['Moq', 'Newtonsoft.Json']);
    });

    it('All Projects: one tree with a group row per project; selections across projects become ops/bulkRemoveAllProjects with the project names', async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        await hostSays(() => host.event('session/changed', snapshot(2, ALL_PROJECTS)));
        const request = host.requests('allProjects/installed')[0];
        await hostSays(() => host.chunk(request, { kind: 'start', projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }));
        await hostSays(() => host.chunk(request, { kind: 'project', chunk: { projectPath: A, projectName: 'App', result: installed(A, [pkg('Serilog')]) } }));
        await hostSays(() => host.chunk(request, { kind: 'project', chunk: { projectPath: B, projectName: 'Lib', result: installed(B, [pkg('Moq'), pkg('xunit')]) } }));
        await hostSays(() => host.respond(request, { projectPaths: [A, B], errored: [] }));
        const tree = screen.getByRole('tree', { name: 'Installed packages' });
        expect(tree).toHaveAttribute('data-testid', 'installed-list');
        expect(within(tree).getByTestId('group-row-project-app').querySelector('[role="treeitem"]')).toHaveAttribute('aria-level', '1');
        expect(within(tree).getByTestId('group-row-project-lib').querySelector('[role="treeitem"]')).toHaveAttribute('aria-level', '1');
        expect(groupItem('transitive')).toHaveAttribute('aria-expanded', 'false'); expect(host.requests('allProjects/transitive')).toHaveLength(1); // Asked once after the fan-out answered, without a click (UX-P5.1a push 3b).
        await user.click(optionOf('Serilog').querySelector('.nuiget-row-check') as Element);
        await user.click(optionOf('xunit').querySelector('.nuiget-row-check') as Element);
        expect(uninstallSelected()).toHaveTextContent('Uninstall Selected (2)');
        await user.click(uninstallSelected());
        expect(screen.getByRole('alertdialog')).toHaveTextContent('From App:SerilogFrom Lib:xunit');
        await user.click(screen.getByTestId('confirm-dialog-confirm'));
        expectFocusOnListTabStop('installed-list');
        expectFocusAfterClose('installed-all-projects-uninstall-confirm');
        expect(host.requests('ops/bulkRemoveAllProjects').map(entry => entry.payload)).toEqual([{
            projectRemovals: [{ projectPath: A, projectName: 'App', packages: ['Serilog'] }, { projectPath: B, projectName: 'Lib', packages: ['xunit'] }],
        }]);
    });

    it('the Transitive group row asks on first expand, shows the restore banner above the tree when the assets file is missing, and Restore asks ops/restore for the project (UX-P4.fix-10)', async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        // One tree: the Transitive group row follows the direct rows (P9.fix-2, D48).
        expect(screen.getByTestId('installed-list')).toContainElement(screen.getByTestId('group-row-transitive'));
        expect(host.requests('transitive/get')).toHaveLength(0);
        await user.click(screen.getByTestId('section-header-transitive'));
        expect(groupItem('transitive')).toHaveAttribute('aria-expanded', 'true');
        expect(host.requests('transitive/get').map(request => request.payload)).toEqual([{ projectPath: A }]);
        const missing: TransitiveResult = { projectPath: A, frameworks: [], dataSourceAvailable: false };
        await hostSays(() => host.respond(host.requests('transitive/get')[0], missing, 1));
        const banner = screen.getByTestId('transitive-restore-banner');
        expect(screen.getByTestId('installed-list').contains(banner)).toBe(false);
        expect(banner.compareDocumentPosition(screen.getByTestId('installed-list')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(screen.queryByTestId('transitive-progress')).toBeNull();
        await user.click(within(banner).getByRole('button', { name: 'Restore' }));
        // An operation of this panel's (the ops slice), never a transitive/get with forceRestore.
        expect(host.requests('ops/restore').map(request => request.payload)).toEqual([{ projectPaths: [A] }]);
        expect(host.requests('transitive/get')).toHaveLength(1);
        // While it is queued or running the Transitive group says so: its bar and its spinner; the banner stays as it is.
        expect(screen.getByTestId('transitive-progress')).toHaveAccessibleName('Restoring the project');
        expect(screen.getByTestId('group-row-transitive').querySelector('.nuiget-spinner')).not.toBeNull();
        expect(within(screen.getByTestId('transitive-restore-banner')).getByRole('button', { name: 'Restore' })).toBeEnabled();
        // A second press starts nothing and says why.
        await user.click(within(screen.getByTestId('transitive-restore-banner')).getByRole('button', { name: 'Restore' }));
        expect(host.requests('ops/restore')).toHaveLength(1);
        await waitFor(() => expect(said()).toBe('A restore of this project is running.'));
        // Settled: the host's invalidation of the project's transitive key lists again, plainly.
        const outcome = restoreOf('restore1', 'completed', [{ projectPath: A, ok: true }]);
        await hostSays(() => host.event('ops/completed', outcome));
        await hostSays(() => host.invalidate([[resourceKeys.transitive(A), 2]]));
        await hostSays(() => host.respond(host.requests('ops/restore')[0], outcome));
        expect(host.requests('transitive/get').map(request => request.payload)).toEqual([{ projectPath: A }, { projectPath: A }]);
        expect(screen.getByTestId('transitive-progress')).toHaveAccessibleName('Loading transitive packages');
        const restored: TransitiveResult = { projectPath: A, dataSourceAvailable: true, frameworks: [{ targetFramework: 'net10.0', packages: [{ id: 'Microsoft.Extensions.Logging', version: '9.0.0', requiredByChain: ['Serilog'] }] }] };
        await hostSays(() => host.respond(host.requests('transitive/get')[1], restored, 2));
        expect(screen.queryByTestId('transitive-restore-banner')).toBeNull();
        expect(transitiveRows()).toHaveLength(1);
        expect(transitiveRows()[0]).not.toHaveAccessibleDescription(/Required by/);
        // The metadata request of the rows is answered `unsupported` until the feeds exist: still the rows.
        await hostSays(() => host.fail(host.requests('transitive/metadata')[0], 'unsupported', 'not yet available'));
        expect(transitiveRows()).toHaveLength(1);
    });

    it('Restore pressed from the keyboard keeps the focus on the same Restore button while the restore runs (UX-P4.fix-16, A6)', async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        await user.click(screen.getByTestId('section-header-transitive'));
        await hostSays(() => host.respond(host.requests('transitive/get')[0], { projectPath: A, frameworks: [], dataSourceAvailable: false } satisfies TransitiveResult, 1));
        const button = within(screen.getByTestId('transitive-restore-banner')).getByRole('button', { name: 'Restore' });
        button.focus();
        await user.keyboard('{Enter}');
        expect(host.requests('ops/restore').map(request => request.payload)).toEqual([{ projectPaths: [A] }]);
        expect(screen.getByTestId('transitive-progress')).toHaveAccessibleName('Restoring the project');
        // The banner is the same element while the bar shows: its button keeps the focus.
        expect(document.activeElement).toBe(button);
        expect(button.isConnected).toBe(true);
    });

    /** Gateway's Transitive expanded on a missing assets file, Restore pressed from the keyboard; answers the restore. */
    const restoreFromKeyboard = async (user: ReturnType<typeof userEvent.setup>, host: FakeHost): Promise<HTMLElement> => {
        await user.click(screen.getByTestId('section-header-transitive'));
        await hostSays(() => host.respond(host.requests('transitive/get')[0], { projectPath: A, frameworks: [], dataSourceAvailable: false } satisfies TransitiveResult, 1));
        const button = within(screen.getByTestId('transitive-restore-banner')).getByRole('button', { name: 'Restore' });
        button.focus();
        await user.keyboard('{Enter}');
        expect(document.activeElement).toBe(button);
        const outcome = restoreOf('restore1', 'completed', [{ projectPath: A, ok: true }]);
        await hostSays(() => host.event('ops/completed', outcome));
        await hostSays(() => host.invalidate([[resourceKeys.transitive(A), 2]]));
        await hostSays(() => host.respond(host.requests('ops/restore')[0], outcome));
        return button;
    };
    const restoredTransitive: TransitiveResult = { projectPath: A, dataSourceAvailable: true, frameworks: [{ targetFramework: 'net10.0', packages: [{ id: 'Microsoft.Extensions.Logging', version: '9.0.0', requiredByChain: ['Serilog'] }] }] };

    it('when the restore banner leaves with the focus on Restore, the focus lands on the Transitive group row, which becomes the tab stop (UX-P4.fix-16, A6)', async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        const button = await restoreFromKeyboard(user, host);
        // While the list asks again the banner stays, and so does the focus: never <body>.
        expect(document.activeElement).toBe(button);
        await hostSays(() => host.respond(host.requests('transitive/get')[1], restoredTransitive, 2));
        expect(screen.queryByTestId('transitive-restore-banner')).toBeNull();
        expect(document.activeElement).not.toBe(document.body);
        expect(document.activeElement).toBe(groupItem('transitive'));
        expectFocusOnListTabStop('installed-list');
    });

    it('the restore banner leaving with the focus elsewhere moves nothing (UX-P4.fix-16)', async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        await restoreFromKeyboard(user, host);
        act(() => optionOf('Serilog').focus());
        await hostSays(() => host.respond(host.requests('transitive/get')[1], restoredTransitive, 2));
        expect(screen.queryByTestId('transitive-restore-banner')).toBeNull();
        expect(optionOf('Serilog')).toHaveFocus();
    });

    it('the restore banner leaving while the document has no focus moves the focus on the window\'s next focus (UX-P4.fix-16)', async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        const button = await restoreFromKeyboard(user, host);
        const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
        try {
            // The focus leaves the webview with the button: the record stays, and the banner goes while the document has no focus.
            act(() => button.blur());
            await hostSays(() => host.respond(host.requests('transitive/get')[1], restoredTransitive, 2));
            expect(screen.queryByTestId('transitive-restore-banner')).toBeNull();
            expect(document.activeElement).toBe(document.body);
            hasFocus.mockReturnValue(true);
            act(() => { window.dispatchEvent(new FocusEvent('focus')); });
            expect(document.activeElement).toBe(groupItem('transitive'));
            expectFocusOnListTabStop('installed-list');
        } finally {
            hasFocus.mockRestore();
        }
    });

    it('a single-project Restore is an operation this panel asked for: its outcome is said here, once (UX-P4.fix-10, A10)', async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        await user.click(screen.getByTestId('section-header-transitive'));
        await hostSays(() => host.respond(host.requests('transitive/get')[0], { projectPath: A, frameworks: [], dataSourceAvailable: false }, 1));
        await user.click(within(screen.getByTestId('transitive-restore-banner')).getByRole('button', { name: 'Restore' }));
        expect(host.requests('transitive/get').every(request => !('forceRestore' in request.payload))).toBe(true);
        const done = restoreOf('restore1', 'completed', [{ projectPath: A, ok: true }]);
        // The event and the response of the same operation: one sentence.
        await hostSays(() => host.event('ops/completed', done));
        await hostSays(() => host.respond(host.requests('ops/restore')[0], done));
        await waitFor(() => expect(said()).toBe('Restored App'));
        const live = screen.getByTestId('status-live');
        const sentences = live.childNodes.length;
        await act(async () => {
            await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        });
        expect(said()).toBe('Restored App');
        expect(live.childNodes.length).toBe(sentences);
        expect(said()).not.toContain('operations completed');

        // A failed restore: its reason is said; the warning banner stays, its Restore the retry; no error banner.
        await user.click(within(screen.getByTestId('transitive-restore-banner')).getByRole('button', { name: 'Restore' }));
        const failed = restoreOf('restore2', 'failed', [{ projectPath: A, ok: false, error: 'NU1301' }]);
        await hostSays(() => host.event('ops/completed', failed));
        await hostSays(() => host.respond(host.requests('ops/restore')[1], failed));
        await waitFor(() => expect(said()).toBe('Restore of App failed: NU1301'));
        expect(within(screen.getByTestId('transitive-restore-banner')).getByRole('button', { name: 'Restore' })).toBeInTheDocument();
        expect(screen.queryByTestId('transitive-error')).toBeNull();
        expect(screen.queryByTestId('transitive-progress')).toBeNull();

        // A request that got no answer: the panel says the request failed.
        await user.click(within(screen.getByTestId('transitive-restore-banner')).getByRole('button', { name: 'Restore' }));
        await hostSays(() => host.fail(host.requests('ops/restore')[2], 'failed', 'The queue is closed'));
        await waitFor(() => expect(said()).toBe('Restore failed: The queue is closed'));
    });

    describe('the Delete key asks before it uninstalls (ADR-013 Decision 3, UX-P4.2a)', () => {
        const dialog = (): HTMLElement => screen.getByTestId('confirm-dialog');
        const config = (confirmUninstall: boolean) => ({ searchDebounceMode: 'quicksearch' as const, quickSearchResultsPerSource: 5, searchResultLimit: 20, enablePerformanceLogging: false, confirmUninstall, treeIndent: 8, look: 'classic' as const, density: 'default' as const, uppercaseViewHeaders: false, alwaysShowHeaderActions: false, isWindows: false });

        it('Delete opens "Uninstall <id> from <project>?" on Cancel; Cancel and Escape send nothing, whatever the box says', async () => {
            const user = userEvent.setup();
            const host = await mountWith();
            await user.click(optionOf('Serilog'));
            await user.keyboard('{Delete}');
            expect(dialog()).toHaveAccessibleName('Uninstall Serilog from App?');
            expect(dialog()).toHaveAccessibleDescription('Removes the package reference from the project file.');
            expect(screen.getByTestId('confirm-dialog-cancel')).toHaveFocus();
            expect(screen.getByTestId('confirm-dialog-confirm')).toHaveTextContent('Uninstall');
            expect(screen.getByRole('checkbox', { name: 'Do not ask me again' })).not.toBeChecked();
            await user.click(screen.getByTestId('confirm-dialog-do-not-ask'));
            await user.click(screen.getByTestId('confirm-dialog-cancel'));
            expectFocusAfterClose('installed-delete-confirm-cancel');
            expect(screen.queryByTestId('confirm-dialog')).toBeNull();

            await user.click(optionOf('Serilog'));
            await user.keyboard('{Delete}');
            // The box starts unchecked at every open.
            expect(screen.getByRole('checkbox', { name: 'Do not ask me again' })).not.toBeChecked();
            await user.keyboard('{Escape}');
            expectFocusAfterClose('installed-delete-confirm-escape');
            expect(host.requests('ops/remove')).toHaveLength(0);
            expect(host.requests('config/doNotConfirmUninstall')).toHaveLength(0);
        });

        it('Uninstall removes the package; with the box checked the setting is turned off first', async () => {
            const user = userEvent.setup();
            const host = await mountWith();
            await user.click(optionOf('Serilog'));
            await user.keyboard('{Delete}');
            await user.click(screen.getByTestId('confirm-dialog-confirm'));
            expectFocusAfterClose('installed-delete-confirm-uninstall');
            expect(host.requests('ops/remove').map(sent => sent.payload)).toEqual([{ projectPath: A, packageId: 'Serilog' }]);
            expect(host.requests('config/doNotConfirmUninstall')).toHaveLength(0);

            await user.click(optionOf('Moq'));
            await user.keyboard('{Delete}');
            await user.click(screen.getByTestId('confirm-dialog-do-not-ask'));
            await user.click(screen.getByTestId('confirm-dialog-confirm'));
            const order = host.sent.flatMap(message => (message.kind === 'request' && (message.type === 'config/doNotConfirmUninstall' || message.type === 'ops/remove') ? [message.type === 'ops/remove' ? `ops/remove ${(message.payload as { packageId: string }).packageId}` : message.type] : []));
            expect(order).toEqual(['ops/remove Serilog', 'config/doNotConfirmUninstall', 'ops/remove Moq']);
        });

        it('with nuiget.confirmUninstall off Delete uninstalls at once; the row button never asks', async () => {
            const user = userEvent.setup();
            const host = await mountWith();
            await user.click(within(screen.getByTestId('package-row-moq')).getByTestId('row-action-uninstall'));
            expect(screen.queryByTestId('confirm-dialog')).toBeNull();
            expect(host.requests('ops/remove').map(sent => sent.payload.packageId)).toEqual(['Moq']);

            await hostSays(() => host.event('config/changed', config(false)));
            await user.click(optionOf('Serilog'));
            await user.keyboard('{Delete}');
            expect(screen.queryByTestId('confirm-dialog')).toBeNull();
            expect(host.requests('ops/remove').map(sent => sent.payload.packageId)).toEqual(['Moq', 'Serilog']);
        });

        it('a change of the selected project closes the confirmation and sends nothing; a failed uninstall is said in the live region', async () => {
            const user = userEvent.setup();
            const host = await mountWith();
            await user.click(optionOf('Moq'));
            await user.keyboard('{Delete}');
            await user.click(screen.getByTestId('confirm-dialog-confirm'));
            await hostSays(() => host.fail(host.requests('ops/remove')[0], 'failed', 'the project file is read-only'));
            await waitFor(() => expect(said()).toBe('Uninstall of Moq failed: the project file is read-only'));

            await user.click(optionOf('Serilog'));
            await user.keyboard('{Delete}');
            expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument();
            await hostSays(() => host.event('session/changed', snapshot(2, B)));
            expect(screen.queryByTestId('confirm-dialog')).toBeNull();
            expect(host.requests('ops/remove')).toHaveLength(1);
        });

        it('Enter on an unresolved row shows its details and writes nothing', async () => {
            const user = userEvent.setup();
            const host = await mountWith([pkg('Serilog', { version: '', versionType: 'unresolved', declaration: 'unresolved' })]);
            optionOf('Serilog').focus();
            await user.keyboard('{Enter}');
            expect(optionOf('Serilog')).toHaveAttribute('aria-current', 'true');
            expect(host.requests('ops/remove')).toHaveLength(0);
            expect(host.requests('ops/update')).toHaveLength(0);
        });
    });

    it('a row another surface asks for is made current on the Installed tab, its group opened first (UX-P4.2b)', async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        // The group collapsed, then the sidebar's Enter on Moq: the tab shows it current, its details asked.
        groupItem('direct').focus();
        await user.keyboard('{Enter}');
        await waitFor(() => expect(screen.queryByTestId('package-row-moq')).toBeNull());
        await hostSays(() => host.event('ui/selectProject', { projectPath: A, initialTab: 'installed', packageId: 'Moq' }));
        await waitFor(() => expect(optionOf('Moq')).toHaveAttribute('aria-current', 'true'));
        expect(host.requests('package/metadata').map(sent => sent.payload.packageId)).toContain('Moq');
        // A package the project does not have changes nothing.
        await hostSays(() => host.event('ui/selectProject', { projectPath: A, initialTab: 'installed', packageId: 'Absent' }));
        expect(optionOf('Moq')).toHaveAttribute('aria-current', 'true');
    });

    it('Ctrl+ArrowDown in the search box moves to the Installed list\'s active row and Ctrl+ArrowUp returns to the box (UX-P4.3)', async () => {
        const user = userEvent.setup();
        await mountWith();
        await user.click(screen.getByTestId('search-input'));
        await user.keyboard('{Control>}{ArrowDown}{/Control}');
        expect(screen.getByTestId('installed-list').contains(document.activeElement)).toBe(true);
        await user.keyboard('{Control>}{ArrowUp}{/Control}');
        expect(screen.getByTestId('search-input')).toHaveFocus();
    });

    it('type-ahead reaches a package by its id and a group row by its title (UX-P4.3)', async () => {
        const user = userEvent.setup();
        await mountWith();
        optionOf('Serilog').focus();
        await user.keyboard('m');
        expect(optionOf('Moq')).toHaveFocus();
        // The buffer clears after the workbench's interval; a fresh first character then searches on from the active row.
        await new Promise(resolve => setTimeout(resolve, TYPEAHEAD_RESET_MS + 50));
        await user.keyboard('t');
        expect(groupItem('transitive')).toHaveFocus();
    });

    it('Space and Delete on a transitive row change nothing and the live region says why', async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        await user.click(screen.getByTestId('section-header-transitive'));
        await hostSays(() => host.respond(host.requests('transitive/get')[0], { projectPath: A, dataSourceAvailable: true, frameworks: [{ targetFramework: 'net8.0', packages: [{ id: 'Core', version: '1.0.0', requiredByChain: ['Serilog'] }] }] }, 1));
        transitiveRows()[0].focus();
        await user.keyboard(' ');
        await waitFor(() => expect(said()).toBe('Transitive packages cannot be selected: they come with the packages that require them.'));
        expect(uninstallSelected()).toHaveTextContent('Uninstall Selected (0)');
        expect(transitiveRows()[0]).toHaveAttribute('aria-selected', 'false');
        await user.keyboard('{Delete}');
        await waitFor(() => expect(said()).toBe('Transitive packages cannot be uninstalled: uninstall the package that requires them.'));
        expect(host.requests('ops/remove')).toHaveLength(0);
    });

    it('the transitive messages stand above the tree: a failed read, an unreadable assets file and no packages', async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        await user.click(screen.getByTestId('section-header-transitive'));
        const aboveTree = (element: HTMLElement): void => {
            expect(screen.getByTestId('installed-list').contains(element)).toBe(false);
            expect(element.compareDocumentPosition(screen.getByTestId('installed-list')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        };
        await hostSays(() => host.fail(host.requests('transitive/get')[0], 'unsupported', 'broken'));
        aboveTree(screen.getByText('The transitive packages could not be listed: broken.'));
        await user.click(screen.getByRole('button', { name: 'Retry' }));
        await hostSays(() => host.respond(host.requests('transitive/get')[1], { projectPath: A, dataSourceAvailable: true, frameworks: [], errorKind: 'parse-failed' }, 2));
        aboveTree(screen.getByText('The assets file of the project could not be read'));
        await user.click(screen.getByRole('button', { name: 'Retry' }));
        await hostSays(() => host.respond(host.requests('transitive/get')[2], { projectPath: A, dataSourceAvailable: true, frameworks: [] }, 3));
        aboveTree(screen.getByText('No transitive dependencies.'));
    });

    it('a row that cannot be uninstalled says why in text (DS-STATE-7)', async () => {
        await mountWith([pkg('Implicit', { isImplicit: true }), pkg('FromProps', { declaration: 'props' }), pkg('Serilog')]);
        expect(optionOf('Implicit')).toHaveAccessibleDescription(/Added by the SDK/);
        expect(optionOf('FromProps')).toHaveAccessibleDescription(/From a props file/);
        expect(optionOf('Serilog')).not.toHaveAccessibleDescription(/Added by|props file|Read-only/);
    });

    it('every row of an unsupported project reads Read-only', async () => {
        const host = mount();
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
        await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }] }, 1));
        await hostSays(() => host.respond(host.requests('installed/get')[0], { ...installed(A, [pkg('Serilog')]), unsupported: { reason: 'sdk-too-old', message: 'Needs SDK 10' } }, 1));
        expect(optionOf('Serilog')).toHaveAccessibleDescription(/Read-only/);
    });

    it('the bulk buttons say why only while they are disabled (DS-STATE-7)', async () => {
        const user = userEvent.setup();
        await mountWith([pkg('Serilog')]);
        expect(uninstallSelected()).toHaveAttribute('title', 'Select packages to uninstall them together.');
        expect(screen.getByTestId('select-all-button')).not.toHaveAttribute('title');
        await user.click(screen.getByTestId('select-all-button'));
        expect(uninstallSelected()).not.toHaveAttribute('title');
    });

    it('Select all says why when no row can join a bulk action', async () => {
        await mountWith([pkg('Implicit', { isImplicit: true })]);
        expect(screen.getByTestId('select-all-button')).toHaveAttribute('title', 'No package in this list can join a bulk action.');
    });

    it('the transitive group renders its progress, empty and error hooks', async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        await user.click(screen.getByTestId('section-header-transitive'));
        expect(screen.getByTestId('transitive-progress')).toHaveAttribute('aria-label', 'Loading transitive packages');
        await hostSays(() => host.respond(host.requests('transitive/get')[0], { projectPath: A, dataSourceAvailable: true, frameworks: [], errorKind: 'parse-failed' }, 1));
        expect(screen.queryByTestId('transitive-progress')).toBeNull();
        expect(screen.getByTestId('transitive-error')).toHaveTextContent('The assets file of the project could not be read');
        await user.click(within(screen.getByTestId('transitive-error')).getByRole('button', { name: 'Retry' }));
        await hostSays(() => host.respond(host.requests('transitive/get')[1], { projectPath: A, dataSourceAvailable: true, frameworks: [] }, 2));
        expect(screen.getByTestId('transitive-empty')).toHaveTextContent('No transitive dependencies.');
    });

    it('another project closes Transitive, and a transitive selection that comes back is the current row', async () => {
        const user = userEvent.setup();
        const host = await mountWith(THREE, true);
        await user.click(screen.getByTestId('section-header-transitive'));
        await hostSays(() => host.respond(host.requests('transitive/get')[0], { projectPath: A, dataSourceAvailable: true, frameworks: [{ targetFramework: 'net8.0', packages: [{ id: 'Core', version: '1.0.0', requiredByChain: ['Serilog'] }] }] }, 1));
        await user.click(transitiveRows()[0]);
        expect(transitiveRows()[0]).toHaveAttribute('aria-current', 'true');
        // Collapsed and open again: the rows are new, the selection the same.
        await user.click(screen.getByTestId('section-header-transitive'));
        await user.click(screen.getByTestId('section-header-transitive'));
        expect(transitiveRows()[0]).toHaveAttribute('aria-current', 'true');
        await hostSays(() => host.event('session/changed', snapshot(2, B)));
        // A project without a result lists no group rows (UX-P2.8b): the group is read once it has answered.
        await hostSays(() => host.respond(host.requests('installed/get').at(-1)!, installed(B, THREE), 2));
        expect(groupItem('transitive')).toHaveAttribute('aria-expanded', 'false');
    });

    it('collapsing Transitive keeps what was listed', async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        await user.click(screen.getByTestId('section-header-transitive'));
        await hostSays(() => host.respond(host.requests('transitive/get')[0], { projectPath: A, dataSourceAvailable: true, frameworks: [{ targetFramework: 'net8.0', packages: [{ id: 'Core', version: '1.0.0', requiredByChain: ['Serilog'] }] }] }, 1));
        await user.click(screen.getByTestId('section-header-transitive'));
        expect(groupItem('transitive')).toHaveAttribute('aria-expanded', 'false');
        expect(transitiveRows()).toHaveLength(0);
        expect(screen.getByTestId('section-header-transitive')).toHaveTextContent(/^Transitive Packages$/);
        expect(screen.getByTestId('section-box-transitive').querySelector('.nuiget-badge--count')).toHaveTextContent('1');
        await user.click(screen.getByTestId('section-header-transitive'));
        expect(transitiveRows()).toHaveLength(1);
        expect(host.requests('transitive/get')).toHaveLength(1);
    });

    it('@vulnerable shows the vulnerable rows, or says that the data is not there yet', async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        await user.type(screen.getByTestId('search-input'), '@vulnerable');
        expect(screen.getByText('Vulnerability data is not available for this project yet.')).toBeInTheDocument();
        // The slice asks the metadata of the rows on screen; its answer brings the vulnerabilities.
        const ask = host.requests('transitive/metadata')[0];
        await hostSays(() => host.respond(ask, { metadata: [{ id: 'Moq', version: '4.20.0', vulnerabilities: [{ severity: 'High', advisoryUrl: 'https://github.com/advisories/x' }] }, { id: 'Serilog', version: '3.0.0' }] }));
        expect(names()).toEqual(['Moq']);
        expect(optionOf('Moq')).toHaveAccessibleDescription(/1 known vulnerability, High severity/);
    });

    it('a deprecated installed version shows the Deprecated label badge with its sentence, and none otherwise (UX-P5.2b)', async () => {
        const host = await mountWith();
        await hostSays(() => host.respond(host.requests('transitive/metadata')[0], { metadata: [{ id: 'Moq', version: '4.20.0', deprecation: { reasons: ['Legacy'], alternatePackage: { id: 'Moq.Next' } } }, { id: 'Serilog', version: '3.0.0' }] }));

        const badge = within(screen.getByTestId('package-row-moq')).getByTestId('row-deprecation');
        expect(badge).toHaveTextContent('Deprecated');
        expect(badge.querySelectorAll('svg')).toHaveLength(0);
        expect(optionOf('Moq')).toHaveAccessibleDescription(/This version is deprecated: it is legacy and no longer maintained\. Use Moq\.Next instead\./);
        expect(screen.getByTestId('package-row-serilog').querySelector('[data-testid="row-deprecation"]')).toBeNull();
    });

    describe('the vulnerability badge (UX-P5.1b)', () => {
        const advisory = (severity: 'Low' | 'Moderate' | 'High' | 'Critical', n: number) => ({ severity, advisoryUrl: `https://github.com/advisories/${severity}-${n}` });
        async function badgeOf(vulnerabilities: Array<ReturnType<typeof advisory>>): Promise<HTMLElement> {
            const host = await mountWith();
            await hostSays(() => host.respond(host.requests('transitive/metadata')[0], { metadata: [{ id: 'Moq', version: '4.20.0', vulnerabilities }, { id: 'Serilog', version: '3.0.0', vulnerabilities: [] }, { id: 'Newtonsoft.Json', version: '13.0.1', vulnerabilities: [] }] }));
            return within(screen.getByTestId('package-row-moq')).getByTestId('row-vulnerability');
        }

        it.each([
            ['Critical', 'error'],
            ['High', 'error'],
            ['Moderate', 'warning'],
            ['Low', 'info'],
        ] as const)('a %s advisory reads its word with the %s glyph and border', async (severity, level) => {
            const badge = await badgeOf([advisory(severity, 1)]);
            expect(badge).toHaveClass(`nuiget-badge--severity-${level}`);
            expect(badge.querySelectorAll('svg')).toHaveLength(1);
            expect(badge.querySelector('svg')).toHaveAttribute('data-codicon', level);
            expect(badge.querySelector('[aria-hidden="true"]')?.textContent).toBe(severity);
            expect(optionOf('Moq')).toHaveAccessibleDescription(new RegExp(`1 known vulnerability, ${severity} severity`));
        });

        it('several advisories show the highest with their count, said in full for assistive technology, and the row has no axe violation', async () => {
            const badge = await badgeOf([advisory('Low', 1), advisory('Critical', 2), advisory('Moderate', 3)]);
            expect(badge).toHaveClass('nuiget-badge--severity-error');
            expect(badge.querySelector('[aria-hidden="true"]')?.textContent).toBe('Critical (3)');
            expect(optionOf('Moq')).toHaveAccessibleDescription(/3 known vulnerabilities, highest severity Critical/);
            expect(screen.queryByTestId('package-row-serilog')?.querySelector('[data-testid="row-vulnerability"]')).toBeFalsy();
            const results = await axe(screen.getByTestId('installed-list'));
            expect(results).toHaveNoViolations();
        });

        it('a deprecated transitive row carries the Deprecated label badge as a direct row does (UX-P5.2b)', async () => {
            const { host } = await mountVulnerable();
            await hostSays(() => host.respond(host.requests('transitive/metadata')[0], { metadata: clearDirect }));
            await hostSays(() => host.respond(host.requests('transitive/metadata')[1], { metadata: [{ id: 'X', version: '1.0.0', vulnerabilities: [advisory('Low', 1)], deprecation: { reasons: ['CriticalBugs'] } }] }));
            const [row] = transitiveRows();
            expect(within(row).getByTestId('row-deprecation')).toHaveTextContent('Deprecated');
            expect(row).toHaveAccessibleDescription(/This version is deprecated: it has critical bugs\./);
        });

        it('a vulnerable transitive row carries the same badge as a direct row', async () => {
            const { host } = await mountVulnerable();
            await hostSays(() => host.respond(host.requests('transitive/metadata')[0], { metadata: clearDirect }));
            await hostSays(() => host.respond(host.requests('transitive/metadata')[1], { metadata: [{ id: 'X', version: '1.0.0', vulnerabilities: [advisory('Moderate', 1)] }] }));
            const [row] = transitiveRows();
            const badge = within(row).getByTestId('row-vulnerability');
            expect(badge).toHaveClass('nuiget-badge--severity-warning');
            expect(badge.querySelector('svg')).toHaveAttribute('data-codicon', 'warning');
            expect(row).toHaveAccessibleDescription(/1 known vulnerability, Moderate severity/);
        });
    });

    it("has no axe violations with the dialog open, with All Projects group rows and an errored project's banner", async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        await user.click(screen.getByTestId('select-all-button'));
        await user.click(uninstallSelected());
        let results = await axe(document.body);
        expect(results).toHaveNoViolations();
        expect(['aria-dialog-name', 'nested-interactive', 'aria-allowed-attr'].map(rule => axeRuleOutcome(results, rule))).toEqual(['passes', 'passes', 'passes']);
        await user.keyboard('{Escape}');
        expectFocusAfterClose('installed-axe-dialog-escape');
        await hostSays(() => host.event('session/changed', snapshot(2, ALL_PROJECTS)));
        const request = host.requests('allProjects/installed')[0];
        await hostSays(() => host.chunk(request, { kind: 'project', chunk: { projectPath: A, projectName: 'App', result: installed(A, [pkg('Serilog')]) } }));
        await hostSays(() => host.chunk(request, { kind: 'project', chunk: { projectPath: B, projectName: 'Lib', error: 'assets file unreadable' } }));
        results = await axe(document.body);
        expect(results).toHaveNoViolations();
        expect(screen.getByRole('alert')).toHaveTextContent('The installed packages of Lib could not be loaded: assets file unreadable');
        // The tree holds no control: its rows' actions are hidden siblings, and the errored project's Retry is above it.
        const tree = screen.getByTestId('installed-list');
        expect(tree.contains(screen.getByRole('alert'))).toBe(false);
        expect(within(tree).getAllByRole('treeitem').filter(item => item.querySelector('button, a[href], input, select, textarea, [tabindex]') !== null)).toEqual([]);
        await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Retry' }));
        expect(host.requests('allProjects/installed').length).toBeGreaterThan(1);
        expect(['aria-allowed-attr', 'aria-required-children', 'aria-required-parent', 'nested-interactive'].map(rule => axeRuleOutcome(results, rule))).toEqual(['passes', 'passes', 'passes', 'passes']);
    });

    it('installed row shows icon, authors and verified', async () => {
        const host = await mountWith();
        await hostSays(() => host.respond(host.requests('transitive/metadata')[0], { metadata: [
            { id: 'Serilog', version: '3.0.0', iconUrl: 'data:image/png;base64,AAAA', authors: 'Serilog Contributors', verified: true, description: 'Logging' },
            { id: 'Moq', version: '4.20.0' },
        ] }));
        const icon = (id: string): string | null | undefined => screen.getByTestId(`package-row-${id.toLowerCase()}`).querySelector('.nuiget-row-icon img')?.getAttribute('src');
        expect(icon('Serilog')).toBe('data:image/png;base64,AAAA');
        expect(icon('Moq')).toBe(DEFAULT_ICON);
        expect(optionOf('Serilog')).toHaveAccessibleDescription(/Verified: the package id prefix is reserved by its owner/);
        expect(optionOf('Serilog')).toHaveTextContent('Serilog Contributors');
        expect(optionOf('Moq')).not.toHaveAccessibleDescription(/Verified/);
        // No description on an Installed row (D14).
        expect(screen.queryByText('Logging')).toBeNull();
    });

    it('the Direct packages group row shows k of N while filtering', async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        const box = (): HTMLElement => screen.getByTestId('section-box-direct');
        const counted = (): void => {
            expect(box().querySelector('.nuiget-badge--count')).toHaveTextContent('3');
            expect(box().querySelector('.nuiget-section-count-text')).toBeNull();
        };
        const filtered = (): void => {
            expect(box().querySelector('.nuiget-section-count-text')).toHaveTextContent('1 of 3');
            expect(box().querySelector('.nuiget-badge--count')).toBeNull();
        };
        expect(screen.getByTestId('section-header-direct')).toHaveTextContent(/^Direct Packages$/);
        counted();
        await user.type(screen.getByTestId('search-input'), '@installed ser');
        filtered();
        await user.clear(screen.getByTestId('search-input'));
        counted();
        // Without vulnerability data `@vulnerable` counts nothing.
        await user.type(screen.getByTestId('search-input'), '@vulnerable');
        counted();
        expect(screen.getByText('Vulnerability data is not available for this project yet.')).toBeInTheDocument();
        // `k of N` once the view has first settled, the direct and the transitive asks both (UX-P5.1a design follow-up 4):
        // Moq vulnerable, the other two clear; the transitive list holds no package.
        await hostSays(() => host.respond(host.requests('transitive/metadata')[0], { metadata: [
            { id: 'Moq', version: '4.20.0', vulnerabilities: [{ severity: 'High', advisoryUrl: 'https://github.com/advisories/x' }] },
            { id: 'Serilog', version: '3.0.0', vulnerabilities: [] },
            { id: 'Newtonsoft.Json', version: '13.0.1', vulnerabilities: [] },
        ] }));
        counted();
        // This mount asks the transitive list when its group opens.
        await user.click(screen.getByTestId('section-header-transitive'));
        await hostSays(() => host.respond(host.requests('transitive/get')[0], { projectPath: A, dataSourceAvailable: true, frameworks: [] }, 1));
        filtered();
    });

    /** Mounts with the transitive list answered and its group collapsed again, so `@vulnerable` alone decides the opening. */
    async function mountVulnerable(transitive: TransitiveResult = { projectPath: A, dataSourceAvailable: true, frameworks: [{ targetFramework: 'net10.0', packages: [{ id: 'X', version: '1.0.0', requiredByChain: ['Moq'] }] }] }) {
        const user = userEvent.setup();
        const host = await mountWith();
        await user.click(screen.getByTestId('section-header-transitive'));
        await hostSays(() => host.respond(host.requests('transitive/get')[0], transitive, 1));
        await user.click(screen.getByTestId('section-header-transitive'));
        expect(groupItem('transitive')).toHaveAttribute('aria-expanded', 'false');
        await user.type(screen.getByTestId('search-input'), '@vulnerable');
        return { user, host };
    }
    const advisory = [{ severity: 'High' as const, advisoryUrl: 'https://github.com/advisories/x' }];
    const clearDirect = [{ id: 'Serilog', version: '3.0.0', vulnerabilities: [] }, { id: 'Moq', version: '4.20.0', vulnerabilities: [] }, { id: 'Newtonsoft.Json', version: '13.0.1', vulnerabilities: [] }];
    const banner = (): HTMLElement | null => screen.queryByTestId('installed-vulnerable-unavailable-banner');

    it('under @vulnerable: not available until both slices settle, then one banner for an unknown part and never "No vulnerable packages." (UX-P5.1a)', async () => {
        const { host } = await mountVulnerable();
        expect(screen.getByTestId('installed-empty')).toHaveTextContent('Vulnerability data is not available for this project yet.');
        expect(banner()).toBeNull();
        await hostSays(() => host.respond(host.requests('transitive/metadata')[0], { metadata: clearDirect }));
        // The transitive ask still runs: still not available, no banner while an ask runs.
        expect(screen.getByTestId('installed-empty')).toHaveTextContent('Vulnerability data is not available for this project yet.');
        expect(banner()).toBeNull();
        // X answered without the field: its data is unknown.
        await hostSays(() => host.respond(host.requests('transitive/metadata')[1], { metadata: [{ id: 'X', version: '1.0.0' }] }));
        expect(banner()).toHaveTextContent('Some packages could not be checked for vulnerabilities.');
        expect(screen.queryByTestId('installed-empty')).toBeNull();
        expect(screen.queryByText('No vulnerable packages.')).toBeNull();
        // Settled: every group reads `k of N`, the Transitive group too although its one row is unknown; the banner says that
        // (UX-P5.1a design follow-up 4).
        expect(screen.getByTestId('section-box-direct').querySelector('.nuiget-section-count-text')).toHaveTextContent('0 of 3');
        expect(screen.getByTestId('section-box-transitive').querySelector('.nuiget-section-count-text')).toHaveTextContent('0 of 1');
        expect(screen.getByTestId('section-box-transitive').querySelector('.nuiget-badge--count')).toBeNull();
        const results = await axe(document.body);
        expect(results).toHaveNoViolations();
    });

    it('under @vulnerable: a fully known project without a vulnerable row says "No vulnerable packages." and shows no banner (UX-P5.1a)', async () => {
        const { host } = await mountVulnerable();
        await hostSays(() => host.respond(host.requests('transitive/metadata')[0], { metadata: clearDirect }));
        await hostSays(() => host.respond(host.requests('transitive/metadata')[1], { metadata: [{ id: 'X', version: '1.0.0', vulnerabilities: [] }] }));
        expect(screen.getByTestId('installed-empty')).toHaveTextContent('No vulnerable packages.');
        expect(banner()).toBeNull();
        // Every transitive row known: `0 of 1`.
        expect(screen.getByTestId('section-box-transitive').querySelector('.nuiget-section-count-text')).toHaveTextContent('0 of 1');
        // A re-ask after the first settle shows neither sentence until its own answer.
        await hostSays(() => host.invalidate([[resourceKeys.transitive(A), 2]]));
        await hostSays(() => host.respond(host.requests('transitive/get')[1], { projectPath: A, dataSourceAvailable: true, frameworks: [{ targetFramework: 'net10.0', packages: [{ id: 'X', version: '1.0.0', requiredByChain: ['Moq'] }, { id: 'Y', version: '1.0.0', requiredByChain: ['Moq'] }] }] }, 2));
        expect(screen.queryByText('Vulnerability data is not available for this project yet.')).toBeNull();
        expect(screen.queryByTestId('installed-empty')).toBeNull();
        expect(banner()).toBeNull();
    });

    it('under @vulnerable every group counts k of N once the view has settled, whatever is unknown: a partly known Direct group and a framework group with an unknown row (UX-P5.1a)', async () => {
        const net = (targetFramework: string, ids: string[]) => ({ targetFramework, packages: ids.map(id => ({ id, version: '1.0.0', requiredByChain: ['Moq'] })) });
        const { host } = await mountVulnerable({ projectPath: A, dataSourceAvailable: true, frameworks: [net('net8.0', ['X']), net('net10.0', ['X', 'Y'])] });
        // Newtonsoft.Json is not answered: unknown.
        await hostSays(() => host.respond(host.requests('transitive/metadata')[0], { metadata: clearDirect.slice(0, 2) }));
        await hostSays(() => host.respond(host.requests('transitive/metadata')[1], { metadata: [{ id: 'X', version: '1.0.0', vulnerabilities: advisory }] }));
        expect(screen.getByTestId('section-box-direct').querySelector('.nuiget-section-count-text')).toHaveTextContent('0 of 3');
        expect(screen.getByTestId('section-box-direct').querySelector('.nuiget-badge--count')).toBeNull();
        // The group opened (a vulnerable transitive row is known): net8.0 is fully known, net10.0 holds the unknown Y; both k of N.
        expect(screen.getByTestId('section-box-transitive-net8.0').querySelector('.nuiget-section-count-text')).toHaveTextContent('1 of 1');
        expect(screen.getByTestId('section-box-transitive-net10.0').querySelector('.nuiget-section-count-text')).toHaveTextContent('1 of 2');
        expect(screen.getByTestId('section-box-transitive-net10.0').querySelector('.nuiget-badge--count')).toBeNull();
        expect(banner()).toHaveTextContent('Some packages could not be checked for vulnerabilities.');
    });

    it('under @vulnerable the Transitive group opens while a vulnerable transitive row is known, the user may collapse it, and leaving the filter shows it as it was, with one tab stop throughout (UX-P5.1a)', async () => {
        const { user, host } = await mountVulnerable();
        await hostSays(() => host.respond(host.requests('transitive/metadata')[0], { metadata: clearDirect }));
        await hostSays(() => host.respond(host.requests('transitive/metadata')[1], { metadata: [{ id: 'X', version: '1.0.0', vulnerabilities: advisory }] }));
        const tabStops = (): number => screen.getByTestId('installed-list').querySelectorAll('[tabindex="0"]').length;
        expect(groupItem('transitive')).toHaveAttribute('aria-expanded', 'true');
        expect(transitiveRows().map(row => row.querySelector('.nuiget-row-name')?.textContent)).toEqual(['X']);
        expect(screen.queryByTestId('installed-empty')).toBeNull();
        expect(tabStops()).toBe(1);
        expect(screen.getByTestId('search-input')).toHaveFocus();
        await user.click(screen.getByTestId('section-header-transitive'));
        expect(groupItem('transitive')).toHaveAttribute('aria-expanded', 'false');
        expect(tabStops()).toBe(1);
        await user.clear(screen.getByTestId('search-input'));
        // The group was collapsed before the filter: it shows collapsed again, nothing persisted.
        expect(groupItem('transitive')).toHaveAttribute('aria-expanded', 'false');
        expect(tabStops()).toBe(1);
        await user.type(screen.getByTestId('search-input'), '@vulnerable');
        expect(groupItem('transitive')).toHaveAttribute('aria-expanded', 'true');
        expect(tabStops()).toBe(1);
    });

    it('SDK and props rows carry their badge and a muted check mark, and Space says why', async () => {
        const user = userEvent.setup();
        await mountWith([pkg('Microsoft.NET.ILLink.Tasks', { isImplicit: true }), pkg('Shared', { declaration: 'props' }), pkg('Serilog', { version: '3.0.0' })]);
        expect(optionOf('Microsoft.NET.ILLink.Tasks')).toHaveAccessibleDescription(/Added by the .NET SDK/);
        expect(optionOf('Shared')).toHaveAccessibleDescription(/imported props file/);
        for (const id of ['Microsoft.NET.ILLink.Tasks', 'Shared']) {
            expect(optionOf(id).querySelector('.nuiget-row-check')).toHaveClass('nuiget-row-check--off');
            expect(within(screen.getByTestId(`package-row-${id.toLowerCase()}`)).queryByTestId('row-action-uninstall')).toBeNull();
        }
        expect(optionOf('Serilog').querySelector('.nuiget-row-check')).not.toHaveClass('nuiget-row-check--off');

        optionOf('Microsoft.NET.ILLink.Tasks').focus();
        await user.keyboard(' ');
        expect(optionOf('Microsoft.NET.ILLink.Tasks')).toHaveAttribute('aria-selected', 'false');
        await waitFor(() => expect(said()).toBe('Microsoft.NET.ILLink.Tasks is added by the .NET SDK and cannot be uninstalled'));
        // Enter still shows its details.
        await user.keyboard('{Enter}');
        expect(optionOf('Microsoft.NET.ILLink.Tasks')).toHaveAttribute('aria-current', 'true');
    });

    it('floating and range rows show the declared pattern with the resolved version and a badge', async () => {
        await mountWith([pkg('Pattern', { version: '10.*', versionType: 'floating', resolvedVersion: '10.2.0' }), pkg('Ranged', { version: '[1,2)', versionType: 'range' })]);
        expect(screen.getByRole('treeitem', { name: 'Pattern 10.* (10.2.0)' })).toHaveAccessibleDescription(/Floating version pattern/);
        expect(screen.getByRole('treeitem', { name: 'Ranged [1,2) (run restore)' })).toHaveAccessibleDescription(/Version range/);
    });

    it('a transitive row under its framework group opens its details with Required by and an Install, and is current, not selected', async () => {
        const user = userEvent.setup();
        const host = await mountWith(THREE, true);
        await user.click(screen.getByTestId('section-header-transitive'));
        const result: TransitiveResult = { projectPath: A, dataSourceAvailable: true, frameworks: [{ targetFramework: 'net8.0', packages: [{ id: 'Microsoft.Extensions.Logging', version: '9.0.0', requiredByChain: ['Serilog'] }] }] };
        await hostSays(() => host.respond(host.requests('transitive/get')[0], result, 1));
        const header = screen.getByTestId('section-header-transitive');
        expect(header).toHaveTextContent(/^Transitive Packages$/);
        expect(screen.getByTestId('section-box-transitive').querySelector('.nuiget-badge--count')).toHaveTextContent('1');
        expect(header.closest('.nuiget-section-header')).toHaveTextContent('net8.0');
        // The installed rows ask their own metadata too: answer the ask of the transitive rows.
        const ask = host.requests('transitive/metadata').find(request => request.payload.packages.some(entry => entry.id === 'Microsoft.Extensions.Logging'))!;
        await hostSays(() => host.respond(ask, { metadata: [{ id: 'Microsoft.Extensions.Logging', version: '9.0.0', iconUrl: 'data:image/png;base64,AAAA', authors: 'Microsoft', verified: true }] }));
        const row = screen.getByTestId('package-row-microsoft.extensions.logging');
        const option = (): HTMLElement => within(screen.getByTestId('package-row-microsoft.extensions.logging')).getByRole('treeitem');
        expect(transitiveRows()).toEqual([option()]);
        expect(row.querySelector('.nuiget-row-icon img')).toHaveAttribute('src', 'data:image/png;base64,AAAA');
        expect(option()).toHaveTextContent('Microsoft');
        expect(option()).toHaveAccessibleDescription(/Verified: the package id prefix/);
        expect(option()).not.toHaveAccessibleDescription(/Required by/);
        expect(option().querySelector('.nuiget-row-check')).toHaveClass('nuiget-row-check--off');

        await user.click(option());
        expect(option()).toHaveAttribute('aria-current', 'true');
        expect(option()).toHaveAttribute('aria-selected', 'false');
        expect(optionOf('Serilog')).not.toHaveAttribute('aria-current');
        const details = screen.getByTestId('transitive-details');
        for (const text of ['Transitive', '9.0.0', 'Microsoft', 'Required by', 'Serilog']) {
            expect(details).toHaveTextContent(text);
        }
        // The facts are a property list with no colons (DS-COPY-2), the caption a heading of its own (DS-TYPE-9).
        expect([...details.querySelectorAll('dt')].map(term => term.textContent)).toEqual(['Version', 'Authors']);
        // The facts sit in the header under the one-line title, whose name carries the full id as its tooltip (UX-P3.3b).
        const detailsHeader = within(details).getByTestId('details-header');
        expect([...detailsHeader.querySelectorAll('dt')]).toHaveLength(2);
        expect(detailsHeader).toHaveTextContent('Transitive');
        // The heading's name keeps a space between the id and the badge's description (never "…IdInstalled through …").
        const heading = within(detailsHeader).getByRole('heading', { level: 2 });
        const name = heading.querySelector('.nuiget-details-name')?.textContent ?? '';
        expect(heading).toHaveAccessibleName(`${name} Installed through another package's dependencies`);
        expect(detailsHeader.querySelector('.nuiget-details-name')).toHaveAttribute('title', detailsHeader.querySelector('.nuiget-details-name')?.textContent ?? '');
        expect(within(details).getByRole('heading', { level: 3, name: 'Required by' })).toHaveClass('nuiget-group-caption');
        // UX-P5.6: one Install in the header, no version selector; still nothing asked of the feeds.
        expect(within(detailsHeader).getByTestId('install-update-button')).toHaveTextContent('Install');
        expect(within(details).queryByTestId('version-selector')).toBeNull();
        expect(host.requests('package/versions')).toHaveLength(0);
        expect(host.requests('package/metadata')).toHaveLength(0);

        // A direct row made current takes the details back.
        await user.click(optionOf('Serilog'));
        expect(option()).not.toHaveAttribute('aria-current');
        expect(screen.getByTestId('install-update-button')).toBeInTheDocument();
    });

    it('several target frameworks: a level-2 group row per framework under Transitive, expanded by default, with its count and framework badge', async () => {
        const user = userEvent.setup();
        const host = await mountWith();
        await user.click(screen.getByTestId('section-header-transitive'));
        const entry = (id: string) => ({ id, version: '1.0.0', requiredByChain: ['Serilog'] });
        await hostSays(() => host.respond(host.requests('transitive/get')[0], { projectPath: A, dataSourceAvailable: true, frameworks: [
            { targetFramework: 'net8.0', packages: [entry('A.Core')] },
            { targetFramework: 'net6.0', packages: [entry('B.Core')] },
        ] }, 1));
        expect(screen.getByTestId('section-header-transitive')).toHaveTextContent(/^Transitive Packages$/);
        for (const tfm of ['net8.0', 'net6.0']) {
            const header = screen.getByTestId(`section-header-transitive-${tfm}`);
            expect(header).toHaveTextContent(/^Transitive Packages$/);
            expect(screen.getByTestId(`section-box-transitive-${tfm}`).querySelector('.nuiget-badge--count')).toHaveTextContent('1');
            expect(header.closest('.nuiget-section-header')).toHaveTextContent(tfm);
            expect(groupItem(`transitive-${tfm}`)).toHaveAttribute('aria-level', '2');
            expect(groupItem(`transitive-${tfm}`)).toHaveAttribute('aria-expanded', 'true');
        }
        expect(within(screen.getByTestId('package-row-a.core')).getByRole('treeitem')).toHaveAttribute('aria-level', '3');
        await user.click(screen.getByTestId('section-header-transitive-net8.0'));
        expect(screen.queryByTestId('package-row-a.core')).toBeNull();
        expect(screen.getByTestId('package-row-b.core')).toBeInTheDocument();
    });
    it('a row whose operation waits behind a running one reads Queued, with aria-busy (UX-P4.7, X77)', async () => {
        const host = await mountWith();
        await hostSays(() => host.event('ops/progress', { opId: 'op-run', status: 'running', kind: 'remove', projectPaths: [A], packageIds: ['Serilog'] }));
        await hostSays(() => host.event('ops/progress', { opId: 'op-wait', status: 'queued', kind: 'update', projectPaths: [A], packageIds: ['Moq'] }));
        expect(optionOf('Serilog')).toHaveAccessibleDescription(/Uninstalling/);
        expect(optionOf('Moq')).toHaveAttribute('aria-busy', 'true');
        expect(optionOf('Moq')).toHaveAccessibleDescription(/Queued/);
    });
    it('the row reads Finishing with its spinner until the list answers; its action is not offered (X31, UX-P4.8c)', async () => {
        const host = await mountWith();
        const row = (): HTMLElement => screen.getByTestId('package-row-serilog');
        expect(within(row()).getByTestId('row-action-uninstall')).toBeInTheDocument();
        await hostSays(() => host.event('ops/completed', { opId: 'op-1', kind: 'update', status: 'completed', projectPath: A, packageId: 'Serilog', edit: { ok: true } }));
        expect(optionOf('Serilog')).toHaveAttribute('aria-busy', 'true');
        expect(optionOf('Serilog')).toHaveAccessibleDescription(/Finishing/);
        expect(row().querySelector('.nuiget-spinner')).not.toBeNull();
        expect(within(row()).queryByTestId('row-action-uninstall')).toBeNull();
        // The listing names the list: the row waits for its answer, not for the listing.
        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
        expect(optionOf('Serilog')).toHaveAccessibleDescription(/Finishing/);
        await hostSays(() => host.respond(host.requests('installed/get')[1], installed(A, THREE), 2));
        expect(optionOf('Serilog')).not.toHaveAttribute('aria-busy');
        expect(within(row()).getByTestId('row-action-uninstall')).toBeInTheDocument();
    });

    describe('a first load is said in the live region (a11y-first-load-announced, UX-P4.6)', () => {
        /** The panel with the Installed tab's own announcements recorded, passed on to the panel's live region. */
        function mountHeard(): { host: FakeHost; heard: string[] } {
            const host = createFakeHost();
            const heard: string[] = [];
            render(<StoreProvider bus={host.bus}><MainShell installed={view => <InstalledTab {...view} announce={message => { heard.push(message); view.announce(message); }} />} updates={() => null} /></StoreProvider>);
            return { host, heard };
        }

        it('a provisional first list is said once (X78)', async () => {
            const { host, heard } = mountHeard();
            await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
            await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }] }, 1));
            const [request] = host.requests('installed/get');
            await hostSays(() => host.chunk(request, { kind: 'provisional', result: { ...installed(A, THREE), fidelity: 'provisional' } }));
            await hostSays(() => host.respond(request, installed(A, THREE), 1));
            expect(heard).toEqual(['Loading installed packages']);
        });

        it('once on a first load, not on a revalidation, not for a list the store holds, and again for another project', async () => {
            const user = userEvent.setup();
            const { host, heard } = mountHeard();
            await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
            await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }, 1));
            expect(heard).toEqual(['Loading installed packages']);
            // The region empties and takes the sentence on the next frame (LiveStatus).
            await waitFor(() => expect(said()).toBe('Loading installed packages'));
            await hostSays(() => host.respond(host.requests('installed/get')[0], installed(A, THREE), 1));
            await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
            expect(screen.getByTestId('installed-progress')).toHaveAccessibleName('Refreshing installed packages');
            await hostSays(() => host.respond(host.requests('installed/get').at(-1)!, installed(A, THREE), 2));
            // The tab shown again over the list the store holds: no first load.
            await user.click(screen.getByTestId('updates-tab'));
            await user.click(screen.getByTestId('installed-tab'));
            expect(names()).toHaveLength(3);
            expect(heard).toEqual(['Loading installed packages']);
            await hostSays(() => host.event('session/changed', snapshot(2, B)));
            expect(heard).toEqual(['Loading installed packages', 'Loading installed packages']);
        });

        it('All Projects: once while the fan-out has no answer', async () => {
            const { host, heard } = mountHeard();
            await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1, ALL_PROJECTS)));
            await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }, 1));
            const request = host.requests('allProjects/installed')[0];
            await hostSays(() => host.chunk(request, { kind: 'start', projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }));
            await hostSays(() => host.chunk(request, { kind: 'project', chunk: { projectPath: A, projectName: 'App', result: installed(A, [pkg('Serilog')]) } }));
            expect(heard).toEqual(['Loading installed packages']);
            await hostSays(() => host.respond(request, { projectPaths: [A, B], errored: [] }));
            expect(heard).toEqual(['Loading installed packages']);
        });
    });
});

describe('main panel: Install on a transitive package (UX-P5.6, G6)', () => {
    let removeLayout: () => void;

    beforeEach(() => {
        removeLayout = installFakeLayout({ viewport: 400, row: 44 });
    });

    afterEach(() => {
        removeLayout();
    });

    const LOGGING: TransitiveResult = { projectPath: A, dataSourceAvailable: true, frameworks: [{ targetFramework: 'net8.0', packages: [{ id: 'Microsoft.Extensions.Logging', version: '9.0.0', requiredByChain: ['Serilog'] }] }] };

    /** The single project A with a transitive Microsoft.Extensions.Logging made current; `changes` reshape A's installed answer. */
    async function transitiveSelected(changes: Partial<InstalledResult> = {}, transitive: TransitiveResult = LOGGING): Promise<{ host: FakeHost; button: () => HTMLElement }> {
        const user = userEvent.setup();
        const host = mount(true);
        await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
        await hostSays(() => host.respond(host.requests('projects/list')[0], { projects: [{ name: 'App', path: A }, { name: 'Lib', path: B }] }, 1));
        await hostSays(() => host.respond(host.requests('installed/get')[0], { ...installed(A, THREE), ...changes }, 1));
        await user.click(screen.getByTestId('section-header-transitive'));
        await hostSays(() => host.respond(host.requests('transitive/get')[0], transitive, 1));
        // The row under Transitive (a package also direct has a row under Direct too).
        await user.click(transitiveRows()[0]);
        return { host, button: () => within(screen.getByTestId('transitive-details')).getByTestId('install-update-button') };
    }

    it('a press installs the row\'s own version into the project, with no source and through the pane\'s one install path; axe finds nothing', async () => {
        const user = userEvent.setup();
        const { host, button } = await transitiveSelected();
        expect(button()).toHaveTextContent('Install');
        expect(button()).toBeEnabled();
        expect(button()).toHaveAttribute('title', 'Install this version as a direct reference of the project.');
        expect(within(screen.getByTestId('transitive-details')).queryByTestId('version-selector')).toBeNull();
        await user.click(button());
        expect(host.requests('ops/install').map(request => request.payload)).toEqual([{ projectPath: A, packageId: 'Microsoft.Extensions.Logging', version: '9.0.0' }]);
        // No source: the project's own restore resolved this version across its sources (architecture-advisor ruling, DO 11).
        expect(host.requests('ops/install')[0].payload.sourceUrl).toBeUndefined();
        expect(host.requests('package/versions')).toHaveLength(0);
        expect(await axe(screen.getByTestId('transitive-details'))).toHaveNoViolations();
    });

    it('into a CPM project it asks the central preview first, and an entry opens the one central dialog instead of installing', async () => {
        const user = userEvent.setup();
        const { host, button } = await transitiveSelected({ isCpm: true });
        await user.click(button());
        // While the preview is asked every install control waits, this one too; the pressed one keeps the focus (UX-P5.fix-20).
        expectFocusKept(button(), 'transitive Install asking the preview');
        await user.click(button());
        expect(host.requests('cpm/preview').map(request => request.payload)).toEqual([{ projectPath: A, packageId: 'Microsoft.Extensions.Logging', version: '9.0.0' }]);
        expect(host.requests('ops/install')).toHaveLength(0);
        const preview = { centralPropsPath: '/w/Directory.Packages.props', packageId: 'Microsoft.Extensions.Logging', fromVersion: '8.0.0', toVersion: '9.0.0', affectedProjects: [A] };
        await hostSays(() => host.respond(host.requests('cpm/preview')[0], { preview }));
        expect(screen.getByTestId('cpm-preview-dialog')).toBeInTheDocument();
        expect(host.requests('ops/install')).toHaveLength(0);
    });

    it('a pressed Install keeps the focus while ops/install is unanswered, and a second press asks nothing (UX-P5.fix-20, A6)', async () => {
        const user = userEvent.setup();
        const { host, button } = await transitiveSelected();
        await user.click(button());
        expectFocusKept(button(), 'transitive Install while ops/install runs');
        await user.click(button());
        expect(host.requests('ops/install')).toHaveLength(1);
    });

    it('after the install settles the pressed Install keeps the focus, described as a direct reference now (UX-P5.fix-20, A6)', async () => {
        const user = userEvent.setup();
        const { host, button } = await transitiveSelected();
        await user.click(button());
        const done: OperationOutcome = { opId: 'op-1', kind: 'install', status: 'completed', projectPath: A, packageId: 'Microsoft.Extensions.Logging', version: '9.0.0', edit: { ok: true } };
        await hostSays(() => host.respond(host.requests('ops/install')[0], done));
        await hostSays(() => host.event('ops/completed', done));
        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
        await hostSays(() => host.respond(host.requests('installed/get').at(-1)!, { ...installed(A, THREE), packages: [...THREE, pkg('Microsoft.Extensions.Logging', { version: '9.0.0' })] }, 2));
        expect(button()).toHaveAccessibleDescription('Already a direct reference of this project.');
        expectFocusKept(button(), 'transitive Install after it settled');
        await user.click(button());
        expect(host.requests('ops/install')).toHaveLength(1);
    });

    it('while the central preview is asked the pressed Install says why (DS-STATE-7, UX-P5.fix-20)', async () => {
        const user = userEvent.setup();
        const { button } = await transitiveSelected({ isCpm: true });
        await user.click(button());
        expect(button()).toHaveAttribute('title', 'The central version is being checked.');
    });

    it('a package already a direct reference says so at the disabled button', async () => {
        const { button } = await transitiveSelected({ packages: [...THREE, pkg('Microsoft.Extensions.Logging', { version: '9.0.0' })] });
        expect(button()).toBeDisabled();
        expect(button()).toHaveAccessibleDescription('Already a direct reference of this project.');
    });

    it('an unsupported project says why at the disabled button', async () => {
        const { button } = await transitiveSelected({ unsupported: { reason: 'packages-config', message: 'uses packages.config.' } });
        expect(button()).toBeDisabled();
        expect(button()).toHaveAccessibleDescription('Unsupported project: uses packages.config.');
    });

    it('a busy package reads its busy word and says an operation is running', async () => {
        const { host, button } = await transitiveSelected();
        await hostSays(() => host.event('ops/progress', { opId: 'x', status: 'running', kind: 'install', projectPaths: [A], packageIds: ['Microsoft.Extensions.Logging'] }));
        expect(button()).toBeDisabled();
        expect(button()).toHaveTextContent('Installing');
        expect(button()).toHaveAttribute('title', 'An operation on this package is running.');
    });

    it('after the row leaves the transitive list the button stays, disabled, described by the one "No longer listed" sentence', async () => {
        const { host, button } = await transitiveSelected();
        await hostSays(() => host.invalidate([[resourceKeys.transitive(A), 2]]));
        await waitFor(() => expect(host.requests('transitive/get').length).toBeGreaterThan(1));
        await hostSays(() => host.respond(host.requests('transitive/get').at(-1)!, { ...LOGGING, frameworks: [{ targetFramework: 'net8.0', packages: [] }] }, 2));
        expect(button()).toBeDisabled();
        expect(button()).toHaveAccessibleDescription('No longer listed as a transitive package.');
        expect(screen.getAllByText('No longer listed as a transitive package.')).toHaveLength(1);
    });

    it('a stale selection says the selected project is being checked', async () => {
        const { host, button } = await transitiveSelected();
        await hostSays(() => host.event('session/changed', snapshot(2, B)));
        expect(button()).toBeDisabled();
        expect(button()).toHaveAccessibleDescription('Checking the selected project.');
    });
});
