import { useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { ALL_PROJECTS, type InstalledPackage, type PackageSearchResult } from '../../../../protocol';
import { packageIconSrc } from '../../../shared/packageIcon';
import { SEARCHING, useSearchingAnnouncement } from '../../../shared/firstLoad';
import { allProjectsBrowseContext, browseRowContext, installedProjectsOf, whyNotRemovable } from '../../../shared/installed/rules';
import { Badge, Banner, EmptyState, IconButton, Listbox, openRowMenu, PlusIcon, ProgressBar, Row, TrashIcon } from '../../../shared/primitives';
import { useAllProjects } from '../../../shared/store/allProjects';
import { useDetailsActions } from '../../../shared/store/details';
import { useInstalled } from '../../../shared/store/installed';
import { useOps, useOpsActions } from '../../../shared/store/ops';
import { useProjects } from '../../../shared/store/projects';
import { useSearch } from '../../../shared/store/search';
import { useSession } from '../../../shared/store/session';
import type { BrowseView } from '../../MainShell';
import { failure } from '../../../shared/updates/sentence';
import { DeprecationBadge } from '../../../shared/installed/DeprecationBadge';

interface Item {
    id: string;
    result: PackageSearchResult;
}

const HINT = 'Enter shows the package\'s details; Ctrl+Enter (Cmd+Enter) installs it into the selected project. Delete (Cmd+Backspace) uninstalls an installed package from the selected project. Shift+F10 opens the actions menu. Ctrl+Up (Cmd+Up) returns to the search box.';

/** The 2 px bar over the list area's top edge while the search runs or runs again (DS-STATE-2, UX-P3.2). */
const bar = (label: string): React.JSX.Element => <div className="nuiget-installed-progress"><ProgressBar label={label} data-testid="browse-progress" /></div>;

/**
 * A Browse row's download count (UX-P5.fix-44, DS-ROW-5): truncated, never rounded, to at most three digits before its unit
 * (K, M, B), one decimal only for M and B and none when it is zero; the details pane keeps the full number.
 */
const formatDownloads = (count: number | undefined): string | undefined => {
    if (count === undefined) {
        return undefined;
    }
    if (count >= 1_000_000_000) {
        return `${Math.floor(count / 100_000_000) / 10}B downloads`;
    }
    if (count >= 1_000_000) {
        return `${Math.floor(count / 100_000) / 10}M downloads`;
    }
    if (count >= 1_000) {
        return `${Math.floor(count / 1_000)}K downloads`;
    }
    return count === 1 ? '1 download' : `${count} downloads`;
};

/**
 * The browse results of the main panel (interaction model §2): what the search slice found for the text the user
 * submitted: the 1.x card with icon, downloads, authors and Verified mark, and the description. A click or Enter makes a
 * row current and selects it for the details pane; after a navigation to a package (an exact search) the package found is
 * current at once, and a new text whose results lack the current row clears the pane (a browse selection is never
 * stale). Ctrl+Enter installs the row's version into the selected project through the panel's one install action
 * (`install`, the shell's `useInstallAction`). A source that could not be searched is a banner over the list, never "no results".
 * The list keeps the check column's space, so its icons and names line up with the Installed and Updates rows (DS-ROW-2,
 * V58); a first search shows the bar alone, then its rows under the same "Searching" bar until the answer, which is announced
 * once and makes a navigation's package current (D56, UX-P5.9a) (UX-P3.2).
 */
export function BrowseList({ text, announce, install, uninstall, focusSearch }: BrowseView): React.JSX.Element {
    const search = useSearch();
    const installed = useInstalled();
    const [currentId, setCurrentId] = useState<string | null>(null);
    const { select } = useDetailsActions();
    const { isPackageBusy } = useOps();
    const { run } = useOpsActions();
    const { projects } = useProjects();
    const allMode = useSession().committed?.selectedProject === ALL_PROJECTS;
    const all = useAllProjects();
    const whereInstalled = useMemo(() => installedProjectsOf(all.chunks.values()), [all.chunks]);
    // The details pane follows the row made current by the user or by a navigation.
    const makeCurrent = (result: PackageSearchResult, version = result.version): void => {
        setCurrentId(result.id);
        select({ packageId: result.id, version, sourceUrl: result.sourceUrl, origin: 'browse', projectPath: null, known: { verified: result.verified, totalDownloads: result.totalDownloads } });
    };

    const items = useMemo<Item[]>(() => search.results.map(result => ({ id: result.id, result })), [search.results]);
    const installedEntries = useMemo(
        () => new Map<string, InstalledPackage>((installed.result?.packages ?? []).map(entry => [entry.id.toLowerCase(), entry])),
        [installed.result],
    );

    // UX-P5.fix-43 (design-advisor opening ruling DO 1, DO 2): the row's one action and the Delete key, the side bar's forms.
    const projectPath = installed.projectPath;
    const listedCount = all.chunks.size;
    /** Under All Projects the row's action opens its actions menu, which asks for the projects (the side bar's form). */
    const openMenuOf = (result: PackageSearchResult): void => {
        const row = document.querySelector(`[data-testid="browse-list"] [data-testid="package-row-${result.id.toLowerCase()}"]`);
        if (row !== null) {
            openRowMenu(row);
        }
    };
    /** An installed entry the selected project can remove, or undefined (unknown, not installed, read-only). */
    const removable = (result: PackageSearchResult): InstalledPackage | undefined => {
        const entry = installedEntries.get(result.id.toLowerCase());
        return entry !== undefined && installed.result !== undefined && whyNotRemovable(entry, installed.result) === undefined ? entry : undefined;
    };
    /** The row's one action button: in the `aria-hidden` actions container, out of the tab order (DS-ROW-4). */
    const actionButton = (label: string, testId: 'row-action-install' | 'row-action-uninstall', onClick: () => void): React.ReactNode =>
        <IconButton label={label} tabIndex={-1} data-testid={testId} onClick={onClick}>{testId === 'row-action-install' ? <PlusIcon /> : <TrashIcon />}</IconButton>;
    const rowAction = (result: PackageSearchResult): React.ReactNode => {
        if (allMode) {
            const where = whereInstalled.get(result.id.toLowerCase()) ?? [];
            return where.length > 0 && where.length === listedCount
                ? actionButton(`Uninstall ${result.id}...`, 'row-action-uninstall', () => openMenuOf(result))
                : actionButton(`Install ${result.id} ${result.version}...`, 'row-action-install', () => openMenuOf(result));
        }
        // Unknown is not "not installed": nothing before the project's list answered, nothing on an unsupported project.
        if (projectPath === null || installed.result === undefined || installed.result.unsupported !== undefined) {
            return undefined;
        }
        if (installedEntries.has(result.id.toLowerCase())) {
            const entry = removable(result);
            // The row button names the action and uninstalls at once; the Delete key asks first (as the Installed rows).
            return entry === undefined ? undefined : actionButton(`Uninstall ${result.id}`, 'row-action-uninstall', () => {
                run('ops/remove', { projectPath, packageId: entry.id }).catch((error: unknown) => announce(`Uninstall of ${entry.id} failed: ${error instanceof Error ? error.message : String(error)}`));
            });
        }
        return actionButton(`Install ${result.id} ${result.version}`, 'row-action-install', () => install.install({ packageId: result.id, version: result.version, sourceUrl: result.sourceUrl }));
    };
    const askUninstall = (result: PackageSearchResult): void => {
        if (allMode) {
            if ((whereInstalled.get(result.id.toLowerCase()) ?? []).length > 0) {
                announce(`Uninstall ${result.id} from the actions menu (Shift+F10), which asks for the projects.`);
            }
            return;
        }
        const entry = removable(result);
        if (entry !== undefined && projectPath !== null && !isPackageBusy(projectPath, entry.id)) {
            uninstall.ask({ projectPath, projectName: projects?.find(project => project.path === projectPath)?.name ?? projectPath, packageId: entry.id });
        }
    };

    // A new text starts without a current row, except the package a navigation asked for; the same text asked again
    // (another source or prerelease flag, Retry) keeps the current row while the package is still found.
    const { status, query, exactMatch, version, results, sourcesUnavailable, provisional } = search;
    // The last text's rows kept under the bar while this one is asked (UX-P5.9b): no answer for it yet, so no bookkeeping.
    const kept = search.resultsQuery !== query;
    const busy = provisional || kept || search.revalidating;
    useSearchingAnnouncement(announce, query, status === 'loading' || kept);
    const answeredQuery = useRef<string | null>(null);
    useEffect(() => {
        if (status !== 'ready' || kept) {
            return;
        }
        const sameText = answeredQuery.current === query;
        answeredQuery.current = query;
        // First rows keep the text's bookkeeping; the navigation's package and the count wait for the answer (UX-P5.9a).
        const wanted = exactMatch && !provisional ? results.find(result => result.id.toLowerCase() === query.toLowerCase()) : undefined;
        if (wanted !== undefined) {
            // A navigation that names a version (View details of a sidebar row) shows that version.
            makeCurrent(wanted, version ?? wanted.version);
        } else {
            const kept = sameText && currentId !== null && results.some(result => result.id === currentId);
            if (!kept) {
                if (currentId !== null) {
                    // The row the pane shows is gone with the new text: the pane goes back to its empty state.
                    select(null);
                }
                setCurrentId(null);
            }
        }
        if (!provisional) {
            announce(results.length === 0 ? `No results for "${query}"` : `${results.length} ${results.length === 1 ? 'package' : 'packages'} found for "${query}"`);
        }
        // One announcement per answer: `results` changes with each, the rest belongs to it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [results, status, provisional, kept]);

    if (status === 'idle') {
        return <EmptyState message={`Press Enter to search for "${text.trim()}".`} />;
    }
    if (status === 'loading') {
        return <div className="nuiget-browse">{bar(SEARCHING)}</div>;
    }
    if (status === 'error') {
        return <div className="nuiget-browse"><Banner severity="error" data-testid="browse-error" action={{ label: 'Retry', onClick: search.retry }}>{failure('The packages', 'searched', search.error?.message)}</Banner></div>;
    }
    return (
        <div className="nuiget-browse">
            {busy ? bar(search.revalidating ? 'Searching again' : SEARCHING) : null}
            {sourcesUnavailable
                ? <Banner severity="warning" data-testid="browse-unavailable-banner" action={{ label: 'Retry', onClick: search.retry }}>Some package sources could not be searched.</Banner>
                : null}
            {search.error ? <Banner severity="error" data-testid="browse-error" action={{ label: 'Retry', onClick: search.retry }}>{failure('The packages', 'searched', search.error.message)}</Banner> : null}
            <Listbox
                items={items}
                label={`Search results for ${search.resultsQuery}`}
                hint={HINT}
                onExitUp={focusSearch}
                typeaheadLabel={item => item.result.id}
                testId="browse-list"
                density="comfortable"
                checkColumn="reserved"
                busy={busy}
                selectedId={currentId}
                onSelect={item => makeCurrent(item.result)}
                onActivate={item => makeCurrent(item.result)}
                onSecondaryActivate={item => {
                    makeCurrent(item.result);
                    if (allMode) {
                        announce('Under All Projects, Install... in the details picks the projects.');
                        return;
                    }
                    install.install({ packageId: item.result.id, version: item.result.version, sourceUrl: item.result.sourceUrl });
                }}
                onDelete={item => askUninstall(item.result)}
                empty={<EmptyState message={sourcesUnavailable ? `No package source could be searched for "${query}".` : `No results for "${query}".`} data-testid={sourcesUnavailable ? undefined : 'browse-empty'} />}
                renderRow={(item, placement) => {
                    const { result } = item;
                    const entry = installedEntries.get(result.id.toLowerCase());
                    const installedVersion = entry === undefined ? undefined : entry.resolvedVersion ?? entry.version;
                    // An entry the project cannot remove (SDK-implicit, from props) is read-only in the row menu (UX-P4.1).
                    const readOnly = entry !== undefined && installed.result !== undefined && whyNotRemovable(entry, installed.result) !== undefined;
                    const src = packageIconSrc(result.iconUrl);
                    return (
                        <Row
                            {...placement}
                            vscodeContext={allMode ? allProjectsBrowseContext(result, whereInstalled.get(result.id.toLowerCase()) ?? [], all.chunks.size) : installed.projectPath === null ? undefined : browseRowContext(result, installed.projectPath, installedVersion, readOnly)}
                            itemId={result.id}
                            name={result.id}
                            version={result.version}
                            meta={formatDownloads(result.totalDownloads)}
                            authors={result.authors || undefined}
                            verified={result.verified}
                            description={result.description || undefined}
                            icon={src === undefined ? undefined : <img src={src} alt="" />}
                            busy={installed.projectPath !== null && isPackageBusy(installed.projectPath, result.id)}
                            badges={installedVersion === undefined && result.deprecation === undefined ? undefined : <>
                                {installedVersion !== undefined ? <Badge label="Installed" title={`Installed: ${installedVersion}`} /> : null}
                                <DeprecationBadge deprecation={result.deprecation} />
                            </>}
                            actions={rowAction(result)}
                        />
                    );
                }}
            />
        </div>
    );
}
