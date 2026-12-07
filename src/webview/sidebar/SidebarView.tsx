import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import { UninstallConfirmDialog, useUninstallConfirm } from '../shared/installed/uninstallConfirm';
import { Banner, cssVars, focusList, LiveStatus, Sash } from '../shared/primitives';
import { failure, sentence } from '../shared/updates/sentence';
import { parseSearchQuery } from '../shared/search/parseSearchQuery';
import { SearchBox } from '../shared/search/SearchBox';
import { useConfig } from '../shared/store/config';
import { useInstalled } from '../shared/store/installed';
import { useSearch } from '../shared/store/search';
import { useSession } from '../shared/store/session';
import { useSources } from '../shared/store/sources';
import { BrowseResults } from './BrowseResults';
import { InstalledSection } from './InstalledSection';
import { SettleMark } from './SettleMark';
import { UpdatesSection } from './UpdatesSection';
import { FirstUsefulRenderMark, useShellChrome } from '../shared/shellChrome';
import { useRowMenuFocus } from '../shared/useRowMenuFocus';
import type { ViewStateStore } from '../shared/viewState';

/** What the view keeps across reloads in the webview's own state (`getState`/`setState`). */
export interface SidebarLayout {
    /** The Installed section's share of the height in percent while both sections are open. */
    split: number;
    installedExpanded: boolean;
    updatesExpanded: boolean;
}

export type { ViewStateStore };

const SPLIT = { min: 20, max: 80, initial: 50 };
const DEFAULT_LAYOUT: SidebarLayout = { split: SPLIT.initial, installedExpanded: true, updatesExpanded: true };

/** The layout kept in the view's state, or the default when there is none or it is not one. */
export function readLayout(store: ViewStateStore | undefined): SidebarLayout {
    let kept: unknown;
    try {
        kept = store?.getState();
    } catch {
        kept = undefined;
    }
    const layout = (kept as { layout?: Partial<SidebarLayout> } | undefined)?.layout;
    if (layout === undefined || typeof layout !== 'object') {
        return DEFAULT_LAYOUT;
    }
    const split = typeof layout.split === 'number' ? Math.min(SPLIT.max, Math.max(SPLIT.min, layout.split)) : SPLIT.initial;
    return { split, installedExpanded: layout.installedExpanded !== false, updatesExpanded: layout.updatesExpanded !== false };
}

/** The filter prefixes of the sidebar: `@vulnerable` is the main panel's alone (interaction model §2). */
const PREFIXES = ['@installed', '@updates'] as const;

/** How long the sidebar waits after the last key before it searches, and the least text it searches for unasked. */
export const BROWSE_DEBOUNCE_MS = 300;
const BROWSE_MIN_LENGTH = 2;

/**
 * The 2.0 sidebar: the search box, the Installed section and the Updates section (the draggable split between the
 * sections is P5.10's). `@installed <text>` and `@updates <text>` show that section alone, filtered; any other text
 * is a browse search, run 300 ms after the last key from two characters on, or at once on Enter, whose flat results
 * take the place of the sections. What is said to a screen reader goes through the one live region here: that a list
 * is loading, what a search found, and how every operation ended, on whichever surface it started.
 */
export function SidebarView({ viewState }: { viewState?: ViewStateStore } = {}): React.JSX.Element {
    const installed = useInstalled();
    // `workbench.tree.indent` indents the All Projects levels; the settings come once asked (the config slice is lazy).
    const { config, enable: enableConfig } = useConfig();
    useEffect(() => enableConfig(), [enableConfig]);
    // The header line names the active source (X15, UX-P3.7b): the sources slice is lazy, enabled here.
    const { session } = useSession();
    const { sources, enable: enableSources } = useSources();
    useEffect(() => enableSources(), [enableSources]);
    const { search: runSearch, clear: clearSearch } = useSearch();
    const [query, setQuery] = useState('');
    const { announce, live, searchRef } = useShellChrome();
    // The view's one Delete confirmation (ADR-013 Decision 3, UX-P4.2b): every list asks here; the row buttons do not.
    const uninstall = useUninstallConfirm(announce);
    // The box and the lists are one keyboard path (ADR-013 Decision 6, UX-P4.3).
    const focusSearch = useCallback((): void => { searchRef.current?.focus(); }, [searchRef]);
    // SB14 (UX-P3.8, every gain since UX-P4.fix-4): the search box claims the focus when the side bar's own document has the
    // focus and nothing in it holds it, at mount and on every later focus gain of the document, as the Extensions view
    // focuses its box whenever the view takes the focus. A gain that a pointer press in the document caused claims nothing:
    // a press on a blank spot of the Extensions view leaves its box alone. A mount while the user types in an editor leaves
    // the editor focused; under StrictMode the second run finds the box focused and does nothing.
    // A row's actions menu comes first (UX-P7.fix-3; design-advisor and architecture-advisor opening rulings of 2026-12-06): while
    // its debt is owed, a focus gain gives that row back (`useRowMenuFocus`, mounted below) and the box claims nothing. The claim reads
    // the debt through `menuOwed`, so the read decides, whichever window `focus` listener runs first (this one is registered first).
    const menuOwed = useRef<() => boolean>(() => false);
    useEffect(() => {
        let pressed = false;
        const claim = (): void => {
            const active = document.activeElement;
            if (document.hasFocus() && (active === null || active === document.body)) {
                searchRef.current?.focus();
            }
        };
        const onFocus = (): void => {
            if (!pressed && !menuOwed.current()) {
                claim();
            }
        };
        const onPointerDown = (): void => { pressed = true; };
        const onBlur = (): void => { pressed = false; };
        claim();
        window.addEventListener('focus', onFocus);
        window.addEventListener('blur', onBlur);
        document.addEventListener('pointerdown', onPointerDown, true);
        return () => {
            window.removeEventListener('focus', onFocus);
            window.removeEventListener('blur', onBlur);
            document.removeEventListener('pointerdown', onPointerDown, true);
        };
    }, [searchRef]);
    menuOwed.current = useRowMenuFocus();
    const debounce = useRef<ReturnType<typeof setTimeout>>(undefined);
    const [layout, setLayout] = useState<SidebarLayout>(() => readLayout(viewState));

    // Kept when a change ends (a toggle, a key on the sash, the end of a drag): `setState` posts to VS Code, and a drag
    // would otherwise post once per pointer step.
    const keepLayout = (next: SidebarLayout): void => {
        try {
            const kept = viewState?.getState();
            viewState?.setState({ ...(typeof kept === 'object' && kept !== null ? kept : {}), layout: next });
        } catch {
            // A view without its state store keeps the layout for this page only.
        }
    };
    const changeLayout = (next: SidebarLayout): void => {
        setLayout(next);
        keepLayout(next);
    };

    const parsed = parseSearchQuery(query);
    // `@vulnerable` is no mode here: the text is searched for like any other.
    const mode = parsed.mode === 'vulnerable' ? 'browse' : parsed.mode;
    const browseText = mode === 'browse' ? query.trim() : '';
    // A filter mode opens its section whatever the kept layout says, and never writes the layout (SB2, UX-P3.7b).
    // Keyed by the mode, so entering a filter mode opens its section in the same render.
    const [filterState, setFilterState] = useState<{ mode: string; open: boolean }>({ mode: 'default', open: true });
    const filterOpen = filterState.mode === mode ? filterState.open : true;
    const setFilterOpen = (toggle: (open: boolean) => boolean): void => setFilterState({ mode, open: toggle(filterOpen) });
    useEffect(() => {
        if (browseText.length === 0) {
            clearSearch();
            return undefined;
        }
        if (browseText.length < BROWSE_MIN_LENGTH) {
            return undefined;
        }
        debounce.current = setTimeout(() => runSearch(browseText), BROWSE_DEBOUNCE_MS);
        return () => clearTimeout(debounce.current);
    }, [browseText, runSearch, clearSearch]);

    const unsupported = installed.result?.unsupported;
    // The sash stands between the two sections while both are shown and open.
    const bothOpen = mode === 'default' && layout.installedExpanded && layout.updatesExpanded;
    const selectedSource = session?.selectedSource ?? 'all';
    const sourceName = selectedSource === 'all' ? undefined : (sources?.find(source => source.url === selectedSource)?.name ?? selectedSource);
    return (
        <main className="nuiget-sidebar" data-testid="nuiget-sidebar" style={cssVars({ '--nuiget-tree-indent': `${config?.treeIndent ?? 8}px` })}>
            <FirstUsefulRenderMark />
            <SettleMark />
            <div className="nuiget-sidebar-header">
                {sourceName === undefined
                    ? <p className="nuiget-sidebar-context" data-testid="sidebar-source">All Sources</p>
                    : (
                        <p className="nuiget-sidebar-context" data-testid="sidebar-source" title={selectedSource}>
                            <span className="nuiget-visually-hidden">Package source </span>
                            {sourceName}
                        </p>
                    )}
                <div className="nuiget-sidebar-search" role="search">
                    <SearchBox
                        inputRef={searchRef}
                        testId="sidebar-search-input"
                        hint="When no list is open under the box, Ctrl+Down (Cmd+Down) moves to the package list."
                        onFocusList={() => { if (mode === 'browse') { focusList('sidebar-browse-list'); } else if (!focusList('sidebar-installed-list')) { focusList('sidebar-updates-list'); } }}
                        label="Search packages, or filter with @installed or @updates"
                        placeholder="Search or @"
                        prefixes={PREFIXES}
                        value={query}
                        onChange={setQuery}
                        onSubmit={() => {
                            // Enter does not wait: the pending search for the same text is not sent as well.
                            clearTimeout(debounce.current);
                            if (browseText.length > 0) {
                                runSearch(browseText);
                            }
                        }}
                    />
                </div>
            </div>
            {mode === 'browse' ? <BrowseResults announce={announce} ask={uninstall.ask} focusSearch={focusSearch} /> : (
                <>
                    {/* The Updates pane alone says it with its own banner (UX-P3.10): one message per fact. */}
                    {unsupported && mode !== 'updates' ? <Banner severity="warning" data-testid="sidebar-unsupported">{`Unsupported project: ${sentence(unsupported.message)}`}</Banner> : null}
                    {installed.error && mode !== 'updates'
                        ? <Banner severity="error" data-testid="sidebar-installed-error" action={{ label: 'Retry', onClick: installed.refresh }}>{failure('The installed packages', 'loaded', installed.error.message)}</Banner>
                        : null}
                    {mode !== 'updates' ? (
                        <InstalledSection
                            filter={mode === 'installed' ? parsed.filterText : ''}
                            announce={announce}
                            ask={uninstall.ask}
                            focusSearch={focusSearch}
                            expanded={mode === 'installed' ? filterOpen : layout.installedExpanded}
                            onToggle={mode === 'installed' ? () => setFilterOpen(open => !open) : () => changeLayout({ ...layout, installedExpanded: !layout.installedExpanded })}
                            share={bothOpen ? layout.split : undefined}
                        />
                    ) : null}
                    {bothOpen ? (
                        <Sash
                            orientation="horizontal"
                            label="Resize the Installed and Updates sections"
                            value={layout.split}
                            min={SPLIT.min}
                            max={SPLIT.max}
                            defaultValue={SPLIT.initial}
                            onChange={split => setLayout(previous => ({ ...previous, split }))}
                            onChangeEnd={split => keepLayout({ ...layout, split })}
                        />
                    ) : null}
                    {mode !== 'installed' ? (
                        <UpdatesSection
                            filter={mode === 'updates' ? parsed.filterText : ''}
                            announce={announce}
                            ask={uninstall.ask}
                            focusSearch={focusSearch}
                            expanded={mode === 'updates' ? filterOpen : layout.updatesExpanded}
                            onToggle={mode === 'updates' ? () => setFilterOpen(open => !open) : () => changeLayout({ ...layout, updatesExpanded: !layout.updatesExpanded })}
                            share={bothOpen ? 100 - layout.split : undefined}
                            showUnsupported={mode === 'updates'}
                        />
                    ) : null}
                </>
            )}
            <UninstallConfirmDialog request={uninstall.request} onClose={uninstall.close} onConfirm={uninstall.confirm} />
            <LiveStatus message={live.message} repeat={live.repeat} />
        </main>
    );
}
