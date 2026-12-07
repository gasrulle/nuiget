import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ALL_PROJECTS, type InstalledPackage, type SessionSnapshot } from '../../../../protocol';
import { createFakeHost, type FakeHost } from '../../../shared/bus/testSupport';
import { expectFocusAfterClose, expectFocusKept, installFakeLayout } from '../../../shared/primitives/testSupport';
import { StoreProvider } from '../../../shared/store/StoreProvider';
import { MainShell } from '../../MainShell';
import { InstalledTab } from '../installed/InstalledTab';
import { BrowseList } from '../search/BrowseList';
import { UpdatesTab } from '../updates/UpdatesTab';
import { DetailsPane } from './DetailsPane';

const A = '/w/App/App.csproj';
const B = '/w/Lib/Lib.csproj';
const C = '/w/Web/Web.csproj';
const FEED = 'https://feed.example/v3/index.json';
const snapshot = (rev: number, selectedProject = A): SessionSnapshot => ({ rev, selectedProject, selectedSource: 'all', includePrerelease: false, restoreEnabled: true, origin: 'host' });
const pkg = (id: string, version: string): InstalledPackage => ({ id, version, versionType: 'standard', declaration: 'project' });
const preview = { centralPropsPath: '/w/Directory.Packages.props', packageId: 'Polly', fromVersion: '8.4.1', toVersion: '8.4.2', affectedProjects: [B] };

const hostSays = (say: () => void): Promise<void> => act(async () => {
    say();
    await Promise.resolve();
});

/** The main panel under All Projects with App (not CPM), Lib and Web (both CPM), the Polly browse row made current. */
async function openPicker(web: 'listed' | 'withheld' | 'errored' = 'listed', appPackages: InstalledPackage[] = []): Promise<FakeHost> {
    const user = userEvent.setup();
    const host = createFakeHost();
    render(
        <StoreProvider bus={host.bus}>
            <MainShell
                installed={view => <InstalledTab {...view} />}
                updates={view => <UpdatesTab {...view} />}
                browse={view => <BrowseList {...view} />}
                details={view => <DetailsPane {...view} />}
            />
        </StoreProvider>,
    );
    const projects = [{ name: 'App', path: A }, { name: 'Lib', path: B }, { name: 'Web', path: C }];
    await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
    await hostSays(() => host.respond(host.requests('projects/list')[0], { projects }, 1));
    await hostSays(() => host.respond(host.requests('installed/get')[0], { projectPath: A, fidelity: 'authoritative', isCpm: false, packages: [] }, 1));
    await hostSays(() => host.respond(host.requests('sources/list')[0], { sources: [{ name: 'feed', url: FEED, enabled: true }], failed: [] }, 1));
    await hostSays(() => host.event('session/changed', snapshot(2, ALL_PROJECTS)));
    const stream = host.requests('allProjects/installed')[0];
    await hostSays(() => host.chunk(stream, { kind: 'start', projects }));
    await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: A, projectName: 'App', result: { projectPath: A, fidelity: 'authoritative', isCpm: false, packages: appPackages } } }));
    await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: B, projectName: 'Lib', result: { projectPath: B, fidelity: 'authoritative', isCpm: true, packages: [pkg('Serilog', '4.0.0')] } } }));
    if (web === 'listed') {
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: C, projectName: 'Web', result: { projectPath: C, fidelity: 'authoritative', isCpm: true, packages: [] } } }));
        await hostSays(() => host.respond(stream, { projectPaths: [A, B, C], errored: [] }));
    } else if (web === 'errored') {
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: C, projectName: 'Web', error: 'boom' } }));
        await hostSays(() => host.respond(stream, { projectPaths: [A, B, C], errored: [{ projectPath: C, error: 'boom' }] }));
    }
    await user.type(screen.getByTestId('search-input'), 'polly{Enter}');
    await hostSays(() => host.respond(host.requests('search/query')[0], { query: 'polly', results: [{ id: 'Polly', version: '8.4.2', description: '', authors: '', versions: ['8.4.2'], sourceUrl: FEED }] }));
    await user.click(within(within(screen.getByTestId('browse-list')).getByTestId('package-row-polly')).getByRole('option'));
    await user.click(screen.getByTestId('install-update-button'));
    return host;
}

describe('main panel: Install in All Projects', () => {
    let removeLayout: () => void;

    beforeEach(() => {
        removeLayout = installFakeLayout({ viewport: 440, row: 44 });
    });

    afterEach(() => {
        removeLayout();
    });

    it('a project where the package has a central entry is listed but cannot be picked, and the bulk install leaves it out', async () => {
        const user = userEvent.setup();
        const host = await openPicker();
        const dialog = screen.getByTestId('multi-install-dialog');

        // Only the CPM projects are asked, one after the other; the Install button waits for the answers.
        expect(host.requests('cpm/preview').map(request => request.payload)).toEqual([{ projectPath: B, packageId: 'Polly', version: '8.4.2' }]);
        // UX-P3.5: the list is busy while a preview is unanswered, which a capture reach waits on.
        expect(within(dialog).getByRole('list', { name: 'Projects' })).toHaveAttribute('aria-busy', 'true');
        await user.click(within(dialog).getByRole('checkbox', { name: 'App' }));
        expect(within(dialog).getByRole('button', { name: 'Install in 1 Project' })).toBeDisabled();
        await hostSays(() => host.respond(host.requests('cpm/preview')[0], { preview }));
        await waitFor(() => expect(host.requests('cpm/preview')).toHaveLength(2));
        expect(host.requests('cpm/preview')[1].payload).toEqual({ projectPath: C, packageId: 'Polly', version: '8.4.2' });
        await hostSays(() => host.respond(host.requests('cpm/preview')[1], { preview: null }));

        await waitFor(() => expect(within(dialog).getByRole('checkbox', { name: 'Lib' })).toBeDisabled());
        expect(dialog).toHaveTextContent('Centrally managed: install it from the project to see the preview');
        expect(within(dialog).getByRole('list', { name: 'Projects' })).toHaveAttribute('aria-busy', 'false');
        // UX-P3.5 (design-advisor follow-up 3): a project that cannot be picked reads disabled, a pickable one does not.
        expect(within(dialog).getByRole('checkbox', { name: 'Lib' }).closest('li')).toHaveClass('nuiget-multi-install-row--blocked');
        expect(within(dialog).getByRole('checkbox', { name: 'Web' }).closest('li')).not.toHaveClass('nuiget-multi-install-row--blocked');
        expect(within(dialog).getByRole('checkbox', { name: 'Web' })).toBeEnabled();
        // UX-P4.6 (A20): a blocked project's reason is its check box's description; a row without a note has none.
        expect(within(dialog).getByRole('checkbox', { name: 'Lib' })).toHaveAccessibleDescription('Centrally managed: install it from the project to see the preview');
        expect(within(dialog).getByRole('checkbox', { name: 'Web' })).not.toHaveAttribute('aria-describedby');
        await user.click(within(dialog).getByRole('checkbox', { name: 'Web' }));
        await user.click(within(dialog).getByRole('button', { name: 'Install in 2 Projects' }));
        expectFocusAfterClose('multi-install-two-projects');

        expect(host.requests('ops/bulkInstall').map(request => request.payload)).toEqual([{ projectPaths: [A, C], packageId: 'Polly', version: '8.4.2' }]);
    });

    it('a failed preview blocks the project rather than installing blind', async () => {
        const user = userEvent.setup();
        const host = await openPicker();
        const dialog = screen.getByTestId('multi-install-dialog');

        await hostSays(() => host.fail(host.requests('cpm/preview')[0], 'failed', 'no context'));
        await waitFor(() => expect(host.requests('cpm/preview')).toHaveLength(2));
        await hostSays(() => host.respond(host.requests('cpm/preview')[1], { preview: null }));

        await waitFor(() => expect(within(dialog).getByRole('checkbox', { name: 'Lib' })).toBeDisabled());
        expect(dialog).toHaveTextContent('Could not be previewed');
        await user.click(within(dialog).getByRole('checkbox', { name: 'App' }));
        await user.click(within(dialog).getByRole('button', { name: 'Install in 1 Project' }));
        expectFocusAfterClose('multi-install-one-project');

        expect(host.requests('ops/bulkInstall')).toHaveLength(1);
        expect(host.requests('ops/bulkInstall')[0].payload).toEqual({ projectPaths: [A], packageId: 'Polly', version: '8.4.2' });
    });

    it('a project whose installed list has not arrived cannot be picked; its late chunk is previewed before Install goes on', async () => {
        const user = userEvent.setup();
        const host = await openPicker('withheld');
        const dialog = screen.getByTestId('multi-install-dialog');
        expect(within(dialog).getByRole('checkbox', { name: 'Web' })).toBeDisabled();
        expect(dialog).toHaveTextContent('Not listed yet');
        await hostSays(() => host.respond(host.requests('cpm/preview')[0], { preview }));
        await user.click(within(dialog).getByRole('checkbox', { name: 'App' }));
        // A listed project that is not CPM waits for nobody.
        await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Install in 1 Project' })).toBeEnabled());
        expect(host.requests('cpm/preview').map(request => request.payload.projectPath)).toEqual([B]);

        const stream = host.requests('allProjects/installed')[0];
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: C, projectName: 'Web', result: { projectPath: C, fidelity: 'authoritative', isCpm: true, packages: [] } } }));
        await hostSays(() => host.respond(stream, { projectPaths: [A, B, C], errored: [] }));
        // The late chunk changes the set of CPM targets: the previews are asked again, one after the other, and Install
        // waits for them.
        await waitFor(() => expect(host.requests('cpm/preview').filter(request => request.payload.projectPath === B)).toHaveLength(2));
        expect(within(dialog).getByRole('button', { name: 'Install in 1 Project' })).toBeDisabled();
        await hostSays(() => host.respond(host.requests('cpm/preview').filter(request => request.payload.projectPath === B)[1], { preview: null }));
        await waitFor(() => expect(host.requests('cpm/preview').some(request => request.payload.projectPath === C)).toBe(true));
        await hostSays(() => host.respond(host.requests('cpm/preview').filter(request => request.payload.projectPath === C)[0], { preview: null }));
        await waitFor(() => expect(within(dialog).getByRole('checkbox', { name: 'Web' })).toBeEnabled());
        await user.click(within(dialog).getByRole('checkbox', { name: 'Web' }));
        await user.click(within(dialog).getByRole('button', { name: 'Install in 2 Projects' }));
        expectFocusAfterClose('multi-install-after-retry');
        expect(host.requests('ops/bulkInstall').map(request => request.payload.projectPaths)).toEqual([[A, C]]);
    });

    it('a focused Install that the preview of a late chunk disables keeps the focus, and a press then installs nothing (UX-P5.fix-20, A6)', async () => {
        const user = userEvent.setup();
        const host = await openPicker('withheld');
        const dialog = screen.getByTestId('multi-install-dialog');
        await hostSays(() => host.respond(host.requests('cpm/preview')[0], { preview }));
        await user.click(within(dialog).getByRole('checkbox', { name: 'App' }));
        const install = within(dialog).getByRole('button', { name: 'Install in 1 Project' });
        await waitFor(() => expect(install).toBeEnabled());
        install.focus();
        const stream = host.requests('allProjects/installed')[0];
        await hostSays(() => host.chunk(stream, { kind: 'project', chunk: { projectPath: C, projectName: 'Web', result: { projectPath: C, fidelity: 'authoritative', isCpm: true, packages: [] } } }));
        await hostSays(() => host.respond(stream, { projectPaths: [A, B, C], errored: [] }));
        await waitFor(() => expect(host.requests('cpm/preview').filter(request => request.payload.projectPath === B)).toHaveLength(2));
        expectFocusKept(install, 'multi-install Install while the previews are asked again');
        await user.click(install);
        expect(host.requests('ops/bulkInstall')).toHaveLength(0);
        expect(screen.getByTestId('multi-install-dialog')).toBeInTheDocument();
    });

    describe('package source mapping (UX-P5.10b, G8)', () => {
        /** The picker's own asks: each names its project; the details pane's ask names none. */
        const pickerAsks = (host: FakeHost) => host.requests('package/sourceMapping').filter(request => request.payload.projectPath !== undefined);
        const answerPreviews = async (host: FakeHost): Promise<void> => {
            await hostSays(() => host.respond(host.requests('cpm/preview')[0], { preview: null }));
            await waitFor(() => expect(host.requests('cpm/preview')).toHaveLength(2));
            await hostSays(() => host.respond(host.requests('cpm/preview')[1], { preview: null }));
        };
        const NOWHERE = { mapped: true, pattern: 'Contoso.*', sources: [] };

        it('one mapping ask per pickable target, with its project path', async () => {
            const host = await openPicker();
            expect(pickerAsks(host).map(request => request.payload)).toEqual([
                { packageId: 'Polly', projectPath: A },
                { packageId: 'Polly', projectPath: B },
                { packageId: 'Polly', projectPath: C },
            ]);
        });

        it('a target whose mapping leaves no source is described and stays pickable', async () => {
            const user = userEvent.setup();
            const host = await openPicker();
            const dialog = screen.getByTestId('multi-install-dialog');
            await answerPreviews(host);
            const ask = (projectPath: string) => pickerAsks(host).find(request => request.payload.projectPath === projectPath);
            await hostSays(() => host.respond(ask(A)!, { mapping: NOWHERE }));
            await hostSays(() => host.respond(ask(C)!, { mapping: { mapped: true, pattern: 'Polly', sources: [{ name: 'feed', url: FEED }] } }));
            const app = within(dialog).getByRole('checkbox', { name: 'App' });
            expect(app).toBeEnabled();
            expect(app).toHaveAccessibleDescription('No package source is mapped');
            expect(app.closest('li')).not.toHaveClass('nuiget-multi-install-row--blocked');
            // A target mapped with sources adds nothing (no "From feed").
            expect(within(dialog).getByRole('checkbox', { name: 'Web' })).not.toHaveAttribute('aria-describedby');
            await user.click(app);
            await user.click(within(dialog).getByRole('button', { name: 'Install in 1 Project' }));
            expectFocusAfterClose('multi-install-mapped-nowhere');
            expect(host.requests('ops/bulkInstall').map(request => request.payload.projectPaths)).toEqual([[A]]);
        });

        it('the mapping note ranks after This version is installed and before Installed: <v>', async () => {
            const older = await openPicker('listed', [pkg('Polly', '8.4.1')]);
            let dialog = screen.getByTestId('multi-install-dialog');
            await answerPreviews(older);
            expect(within(dialog).getByRole('checkbox', { name: 'App' })).toHaveAccessibleDescription('Installed: 8.4.1');
            await hostSays(() => older.respond(pickerAsks(older).find(request => request.payload.projectPath === A)!, { mapping: NOWHERE }));
            expect(within(dialog).getByRole('checkbox', { name: 'App' })).toHaveAccessibleDescription('No package source is mapped');
            cleanup();

            // The chosen version installed: not a target, so it is not asked and keeps its own note.
            const same = await openPicker('listed', [pkg('Polly', '8.4.2')]);
            dialog = screen.getByTestId('multi-install-dialog');
            expect(pickerAsks(same).map(request => request.payload.projectPath)).toEqual([B, C]);
            expect(within(dialog).getByRole('checkbox', { name: 'App' })).toHaveAccessibleDescription('This version is installed');
        });

        it('a rejected mapping ask describes nothing and never holds Install', async () => {
            const user = userEvent.setup();
            const host = await openPicker();
            const dialog = screen.getByTestId('multi-install-dialog');
            await answerPreviews(host);
            // Unanswered: Install goes on once the previews answered.
            await user.click(within(dialog).getByRole('checkbox', { name: 'App' }));
            expect(within(dialog).getByRole('button', { name: 'Install in 1 Project' })).toBeEnabled();
            expect(within(dialog).getByRole('list', { name: 'Projects' })).toHaveAttribute('aria-busy', 'false');
            await hostSays(() => host.fail(pickerAsks(host).find(request => request.payload.projectPath === A)!, 'failed', 'the config could not be read'));
            expect(within(dialog).getByRole('checkbox', { name: 'App' })).not.toHaveAttribute('aria-describedby');
            expect(within(dialog).getByRole('button', { name: 'Install in 1 Project' })).toBeEnabled();
        });
    });

    it('a project whose installed list could not be read cannot be picked', async () => {
        const user = userEvent.setup();
        const host = await openPicker('errored');
        const dialog = screen.getByTestId('multi-install-dialog');
        await hostSays(() => host.respond(host.requests('cpm/preview')[0], { preview }));
        expect(within(dialog).getByRole('checkbox', { name: 'Web' })).toBeDisabled();
        expect(dialog).toHaveTextContent('Could not be read');
        expect(host.requests('cpm/preview').filter(request => request.payload.projectPath === C)).toHaveLength(0);
        await user.click(within(dialog).getByRole('checkbox', { name: 'App' }));
        await user.click(within(dialog).getByRole('button', { name: 'Install in 1 Project' }));
        expectFocusAfterClose('multi-install-errored-project');
        expect(host.requests('ops/bulkInstall').map(request => request.payload.projectPaths)).toEqual([[A]]);
    });
});
