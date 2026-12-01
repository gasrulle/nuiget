import { useEffect, useId, useRef, useState } from 'react';
import type React from 'react';
import { ALL_PROJECTS } from '../../../../protocol';
import { busyEntry, busyText, isCentral, whyNotRemovable } from '../../../shared/installed/rules';
import { Banner, Button, EmptyState, Select, Tabs, type TabItem } from '../../../shared/primitives';
import { useAllProjects } from '../../../shared/store/allProjects';
import { useDetails, useDetailsActions } from '../../../shared/store/details';
import { useInstalled } from '../../../shared/store/installed';
import { useOps, useOpsActions } from '../../../shared/store/ops';
import { useProjects } from '../../../shared/store/projects';
import { useSession } from '../../../shared/store/session';
import { useSources } from '../../../shared/store/sources';
import { ConsolidateAction, ConsolidateProjects, consolidateWhy, isInUse, useConsolidation } from './ConsolidateDetails';
import { DetailsInfo } from './DetailsInfo';
import { MultiInstallDialog } from './MultiInstallDialog';
import { ReadmeView } from './ReadmeView';
import type { DetailsView } from '../../MainShell';
import { TransitiveDetails } from './TransitiveDetails';
import { useSourceMapping } from './useSourceMapping';
import { useUninstallFocus } from './useUninstallFocus';
import { failure } from '../../../shared/updates/sentence';

type DetailsTab = 'details' | 'readme';

const TABS: ReadonlyArray<TabItem<DetailsTab>> = [
    { id: 'details', label: 'Details', 'data-testid': 'details-tab-details' },
    { id: 'readme', label: 'README', 'data-testid': 'details-tab-readme' },
];

/** The shell's details view: the live region, the panel's one install action and its central-change ask. */
export type DetailsPaneProps = DetailsView;

const NOTHING_TO_CANCEL = (): void => undefined;

/**
 * What the primary button does with the chosen version: Install when the package is not installed, Update for a
 * newer version, Downgrade for an older one. The host lists versions newest first, so their order decides; a version
 * missing from the list (a prerelease installed while prereleases are hidden) cannot be compared and says Update.
 */
export function primaryAction(installedVersion: string | undefined, chosen: string, versions: readonly string[]): 'Install' | 'Update' | 'Downgrade' {
    if (installedVersion === undefined) {
        return 'Install';
    }
    const chosenIndex = versions.indexOf(chosen);
    const installedIndex = versions.indexOf(installedVersion);
    return chosenIndex >= 0 && installedIndex >= 0 && chosenIndex > installedIndex ? 'Downgrade' : 'Update';
}

/**
 * A version option's text (UX-P5.2b, design DO 5): one trailing parenthetical, "(installed)", "(vulnerable)" or "(installed,
 * vulnerable)"; in a Consolidate pane "(in use)" and "(in use, vulnerable)" (UX-P5.3c). A version is marked vulnerable only when
 * the host named it; an unknown list marks nothing and claims nothing.
 */
export function versionOption(version: string, mark: 'installed' | 'in use' | undefined, vulnerable: readonly string[] | undefined): string {
    const marks = [mark, vulnerable?.includes(version) ? 'vulnerable' : undefined].filter(word => word !== undefined);
    return marks.length === 0 ? version : `${version} (${marks.join(', ')})`;
}

/** The newest versions the select lists before Show All Versions: the actions menu's version pick takes as many (UX-P5.fix-42, DS-OVERFLOW-8). */
export const VERSION_BOUND = 50;

/**
 * The versions the select lists (UX-P5.fix-42, MB16): every one with `all` or a list of at most `VERSION_BOUND`; else the newest
 * `VERSION_BOUND` and, in list order, each pinned one beyond them (installed, chosen, in use). Render only: every rule reads the full list.
 */
export function boundedVersions(list: readonly string[], pinned: ReadonlySet<string>, all: boolean): readonly string[] {
    return all || list.length <= VERSION_BOUND ? list : list.filter((version, index) => index < VERSION_BOUND || pinned.has(version));
}

/**
 * The details pane of the main panel (interaction model §7): the selected package with its installed version and
 * Uninstall, the version selector with Install, Update or Downgrade, and the Details and README tabs. Without a single
 * project nothing is changed from here; a stale selection is shown read-only with the project it belongs to.
 */
export function DetailsPane({ announce, install, central, find }: DetailsPaneProps): React.JSX.Element {
    const details = useDetails();
    const { chooseVersion, showReadme, retryVersions } = useDetailsActions();
    const installed = useInstalled();
    const all = useAllProjects();
    const allMode = useSession().committed?.selectedProject === ALL_PROJECTS;
    const [picking, setPicking] = useState(false);
    const { projects } = useProjects();
    const { sources } = useSources();
    const ops = useOps();
    const { isPackageBusy } = ops;
    const { run } = useOpsActions();
    const [tab, setTab] = useState<DetailsTab>('details');
    // Show All Versions holds for the shown selection; another one starts bounded (UX-P5.fix-42).
    const [allVersions, setAllVersions] = useState(false);
    const { asking } = install;
    // The cancel of the preview this pane asked; a Browse row's or the search box's ask is not the pane's to stop.
    const ownAsk = useRef(NOTHING_TO_CANCEL);
    const noteId = useId();
    // The Consolidate part (UX-P5.3c): undefined for any other selection.
    const consolidation = useConsolidation();

    // Another package or version starts on the Details tab; the same one made current again, or confirmed for another
    // project, keeps the tab.
    const shownKey = details.selection === null ? null : `${details.selection.packageId.toLowerCase()}@${details.selection.version}`;
    const [shownFor, setShownFor] = useState(shownKey);
    if (shownFor !== shownKey) {
        setShownFor(shownKey);
        setTab('details');
        setAllVersions(false);
    }
    // Another package, or the pane going away, cancels the pane's own preview that is still being asked.
    useEffect(() => () => {
        ownAsk.current();
        ownAsk.current = NOTHING_TO_CANCEL;
    }, [shownKey]);
    // A new selection asks no README until it is shown: on the README tab it is shown already.
    const readmeIdle = details.readme.status === 'idle';
    useEffect(() => {
        if (tab === 'readme' && readmeIdle) {
            showReadme();
        }
    }, [tab, readmeIdle, showReadme]);
    // An Uninstall that leaves the document with the focus on it hands the focus on (UX-P5.fix-34, A6).
    useUninstallFocus();
    // The shown package's source mapping, for the directory the pane's own reads use; a transitive row asks none (UX-P5.10b).
    const mapping = useSourceMapping(details.selection === null || details.selection.origin === 'transitive' ? undefined : details.selection.packageId).get('');
    // A mapping that leaves no enabled source says so in the header, in place of the versions note (UX-P5.10b, design DO 4).
    const nowhere = mapping?.mapped === true && mapping.sources.length === 0;

    const { selection, version, versions, vulnerableVersions, stale } = details;
    if (selection === null) {
        return <EmptyState data-testid="details-empty" message="Select a package to see its details." />;
    }
    if (selection.origin === 'transitive') {
        // UX-P5.6: the pane's one install path; its own ask is cancelled with the selection, as any install it starts.
        return <TransitiveDetails selection={selection} asking={asking} onInstall={() => { ownAsk.current = install.install({ packageId: selection.packageId, version: selection.version }); }} />;
    }

    const committedProject = installed.projectPath;
    // A row found by a search goes to the committed project (in All Projects, to the projects picked for it); an
    // installed or update row to its own project, also in All Projects (interaction model §3).
    const target = selection.origin === 'browse' || consolidation !== undefined ? committedProject : selection.projectPath;
    const pickProjects = allMode && selection.origin === 'browse' && !stale;
    const canChange = !stale && target !== null && (target === committedProject || allMode);
    const ownResult = target !== null && target !== committedProject ? all.chunks.get(target)?.result : installed.result;
    const entry = canChange ? ownResult?.packages.find(candidate => candidate.id.toLowerCase() === selection.packageId.toLowerCase()) : undefined;
    const installedVersion = entry === undefined ? undefined : (entry.resolvedVersion ?? entry.version);
    const list = versions.value ?? [];
    const chosen = version ?? selection.version;
    const consolidationEntry = consolidation?.entry;
    const pinned = new Set([chosen, ...(installedVersion === undefined ? [] : [installedVersion]), ...(consolidationEntry === undefined ? [] : list.filter(candidate => isInUse(consolidationEntry, candidate)))]);
    const shownVersions = boundedVersions(list, pinned, allVersions);
    const action = primaryAction(installedVersion, chosen, list);
    const busy = target !== null && isPackageBusy(target, selection.packageId);
    const fixedVersion = entry !== undefined && (entry.versionType === 'floating' || entry.versionType === 'range');
    const removalBlocked = entry !== undefined && ownResult !== undefined ? whyNotRemovable(entry, ownResult) : undefined;
    const ownerName = projects?.find(project => project.path === selection.projectPath)?.name ?? selection.projectPath ?? '';
    // A search result not installed in the single project can also go to several projects of the workspace (MB4).
    const offerPicker = !allMode && selection.origin === 'browse' && !stale && entry === undefined && (projects?.length ?? 0) > 1;

    let primaryWhy: string | undefined;
    // A Consolidate selection has its own reasons (consolidateWhy); the chain below is not reached for it.
    const listedVersions = { status: versions.status, listed: list.length > 0, failed: versions.error !== undefined && versions.value === undefined };
    const consolidateReason = consolidation === undefined ? undefined : consolidateWhy(consolidation, chosen, listedVersions);
    if (consolidation !== undefined || pickProjects) {
        primaryWhy = undefined;
    } else if (!canChange) {
        primaryWhy = stale ? 'Checking the selected project' : 'Select a single project to install or change this package';
    } else if (ownResult?.unsupported !== undefined) {
        // A read-only project (D13): the reason at the disabled control, one full stop (UX-P3.10, design-advisor follow-up 3).
        primaryWhy = `Unsupported project: ${ownResult.unsupported.message.replace(/\.+$/, '')}`;
    } else if (fixedVersion) {
        primaryWhy = 'A floating or ranged version is changed in the project file';
    } else if (entry?.declaration === 'unresolved') {
        primaryWhy = 'Its reference could not be resolved';
    } else if (installedVersion === chosen) {
        primaryWhy = 'This version is installed';
    }

    // A disabled button says why: the visible note when it shows, the tooltip when it does not (DS-STATE-7).
    const noteShown = primaryWhy !== undefined && primaryWhy !== 'This version is installed';
    const busyWhy = busy ? 'An operation on this package is running.' : undefined;
    // The button of the action in progress reads its -ing word, or Queued (DS-STATE-6, UX-P4.7); the other keeps its label.
    const busyWord = busy && target !== null ? busyText(ops, target, selection.packageId) : undefined;
    const removing = busy && target !== null && busyEntry(ops, target, selection.packageId)?.kind === 'remove';

    const fail = (what: string) => (error: unknown): void => announce(`${what} of ${selection.packageId} failed: ${error instanceof Error ? error.message : String(error)}`);
    const changeVersion = (): void => {
        if (pickProjects) {
            setPicking(true);
            return;
        }
        if (target === null || busy || asking || primaryWhy !== undefined) {
            return;
        }
        if (entry === undefined) {
            // The one install path of the main panel: the CPM preview, the listed-list and busy rules (N77).
            ownAsk.current = install.install({ packageId: selection.packageId, version: chosen, sourceUrl: selection.sourceUrl });
        } else if (isCentral(entry)) {
            ownAsk.current = central.ask({ kind: 'update', projectPath: target, packageId: selection.packageId, fromVersion: installedVersion ?? entry.version, toVersion: chosen, sourceUrl: selection.sourceUrl });
        } else {
            run('ops/update', { projectPath: target, packageId: selection.packageId, version: chosen, sourceUrl: selection.sourceUrl }).catch(fail(action === 'Downgrade' ? 'Downgrade' : 'Update'));
        }
    };
    const uninstall = (): void => {
        if (target === null || busy || entry === undefined || removalBlocked !== undefined) {
            return;
        }
        run('ops/remove', { projectPath: target, packageId: selection.packageId }).catch(fail('Uninstall'));
    };

    const selectTab = (next: DetailsTab): void => {
        setTab(next);
        if (next === 'readme') {
            showReadme();
        }
    };

    return (
        <div className="nuiget-details">
            <div className="nuiget-details-header" data-testid="details-header">
                <h2 className="nuiget-details-title"><span className="nuiget-details-name" title={selection.packageId}>{selection.packageId}</span></h2>
                {stale && consolidation === undefined ? <Banner severity="info" data-testid="details-readonly">{`Showing ${selection.packageId} of ${ownerName} until the packages of the selected project are listed.`}</Banner> : null}
                {/* One grid for the installed and the version rows: label, value, action (P9.fix-5). */}
                <div className="nuiget-details-actions">
                    {entry !== undefined && consolidation === undefined ? (
                        <>
                            <span className="nuiget-details-label">Installed</span>
                            <span className="nuiget-details-value">{fixedVersion ? `${entry.version} → ${installedVersion}` : installedVersion}</span>
                            <Button
                                variant="secondary"
                                data-testid="uninstall-button"
                                disabled={busy || removalBlocked !== undefined}
                                title={busyWhy ?? removalBlocked}
                                onClick={uninstall}
                            >
                                {removing ? busyWord : 'Uninstall'}
                            </Button>
                        </>
                    ) : null}
                    <label className="nuiget-details-label" htmlFor="nuiget-details-version">Version</label>
                    <Select
                        id="nuiget-details-version"
                        data-testid="version-selector"
                        value={chosen}
                        disabled={(versions.status === 'loading' && list.length === 0) || consolidation?.read === false}
                        onChange={next => {
                            // Show All Versions is no version: it widens the list, and the chosen version stays (UX-P5.fix-42, design DO 4).
                            if (next === '') {
                                setAllVersions(true);
                                announce('All versions are listed.');
                            } else {
                                chooseVersion(next);
                            }
                        }}
                    >
                        {/* Until the projects are read a Consolidate pane shows its start version alone (design follow-up 1, DO 3). */}
                        {list.includes(chosen) && consolidation?.read !== false ? null : <option value={chosen}>{versions.status === 'loading' || consolidation?.read === false ? `${chosen} (loading versions...)` : chosen}</option>}
                        {consolidation?.read === false ? null : shownVersions.map(candidate => <option key={candidate} value={candidate}>{versionOption(candidate, consolidation?.entry !== undefined ? (isInUse(consolidation.entry, candidate) ? 'in use' : undefined) : candidate === installedVersion ? 'installed' : undefined, vulnerableVersions)}</option>)}
                        {consolidation?.read === false || shownVersions.length === list.length ? null : <option value="">Show All Versions</option>}
                    </Select>
                    {consolidation !== undefined ? <ConsolidateAction consolidation={consolidation} chosen={chosen} why={consolidateReason} noteId={noteId} announce={announce} /> : <Button
                        data-testid="install-update-button"
                        disabled={busy || asking || primaryWhy !== undefined}
                        title={asking ? 'The central version is being checked.' : busyWhy ?? (noteShown ? undefined : primaryWhy)}
                        aria-describedby={noteShown ? noteId : undefined}
                        onClick={changeVersion}
                    >
                        {busy && !removing ? busyWord : pickProjects ? 'Install...' : action}
                    </Button>}
                    {offerPicker ? (
                        <Button
                            variant="secondary"
                            data-testid="multi-install-button"
                            disabled={busy || asking}
                            title={asking ? 'The central version is being checked.' : busyWhy ?? 'Install this version into several projects.'}
                            onClick={() => setPicking(true)}
                        >
                            Install in Projects...
                        </Button>
                    ) : null}
                </div>
                {consolidateReason?.note !== undefined ? <p className="nuiget-details-note" id={noteId} data-testid={consolidateReason.note === 'empty' ? 'consolidate-details-empty' : undefined}>{consolidateReason.text}</p> : null}
                {noteShown ? <p className="nuiget-details-note" id={noteId} data-testid={canChange && ownResult?.unsupported !== undefined ? 'details-readonly' : undefined}>{`${primaryWhy}.`}</p> : null}
                {entry !== undefined && consolidation === undefined && isCentral(entry) ? (
                    <p className="nuiget-details-note">Its version is set centrally in Directory.Packages.props: updating changes it for every project that uses it; uninstalling removes it from this project only.</p>
                ) : null}
                {nowhere ? (
                    <p className="nuiget-details-note">{`Package source mapping leaves no enabled source for this package${mapping?.pattern === undefined ? '' : ` (pattern ${mapping.pattern})`}.`}</p>
                ) : versions.status === 'ready' && list.length === 0 ? (
                    <p className="nuiget-details-note">
                        {sources?.find(source => source.url === selection.sourceUrl)?.isLocal === true
                            ? 'Versions of a local source cannot be listed.'
                            : 'No versions were found on the package sources.'}
                    </p>
                ) : null}
                {versions.error ? <Banner severity="error" action={{ label: 'Retry', onClick: retryVersions }}>{failure('The versions', 'listed', versions.error.message)}</Banner> : null}
            </div>
            <Tabs tabs={TABS} selected={tab} onSelect={selectTab} label="Details sections" data-testid="details-tab-bar">
                {tab === 'details' ? <DetailsInfo key={shownKey} announce={announce} shownKey={shownKey} find={find} mapping={mapping} lead={consolidation?.entry === undefined ? undefined : <ConsolidateProjects entry={consolidation.entry} />} /> : <ReadmeView announce={announce} shownKey={shownKey} />}
            </Tabs>
            <MultiInstallDialog
                open={picking}
                packageId={selection.packageId}
                version={chosen}
                onClose={() => setPicking(false)}
                onInstall={projectPaths => {
                    setPicking(false);
                    run('ops/bulkInstall', { projectPaths, packageId: selection.packageId, version: chosen }).catch(fail('Install'));
                }}
            />
        </div>
    );
}
