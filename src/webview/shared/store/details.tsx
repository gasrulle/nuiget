import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { ALL_PROJECTS, ProtocolRequestError, type PackageMetadata, type RequestResult } from '../../../protocol';
import { useMessageBus } from '../bus/useMessageBus';
import { useInstalled } from './installed';
import { useSession } from './session';

/** The package whose details are shown, as the list that selected it knew it. */
export interface DetailsSelection {
    packageId: string;
    /** The version to show first: the installed (resolved) version, the latest of an update, or the version found. */
    version: string;
    /** The source the row came from; absent for an installed package (every allowed source is asked). */
    sourceUrl?: string;
    /**
     * Where it came from: an installed or update row belongs to its project and leaves when that project no longer has
     * it. A transitive row (`projectPath` `null` for the All Projects aggregate) asks nothing of the feeds: its view reads
     * the transitive slices, and in a single project offers Install at the row's own version (UX-P5.6).
     */
    origin: 'installed' | 'updates' | 'browse' | 'transitive' | 'consolidate';
    /** The project the row belongs to (its section's in All Projects); `null` for a row found by a search. */
    projectPath: string | null;
    /** What the row that selected the package knew and the registration does not say; for a Browse selection the Details tab reads the search slice's row first and this is the fallback (UX-P5.fix-43). */
    known?: { verified?: boolean; totalDownloads?: number };
}

export interface Loadable<T> {
    status: 'idle' | 'loading' | 'ready' | 'error';
    value: T | undefined;
    error: ProtocolRequestError | undefined;
}

export interface DetailsState {
    selection: DetailsSelection | null;
    /**
     * The version shown in the version selector: the one the user chose; else, for a Consolidate selection (UX-P5.3c), the default
     * its pane offered once (the first offer for a selection object is kept), or the selection's version when the versions failed
     * or answered none or the pane offered `null` (no default will come: the entry ended, UX-P5.fix-15), and `null` until then; for
     * any other selection, the selection's version until the user picks another.
     */
    version: string | null;
    /** Every version of the package on its source (or the allowed sources), newest first. */
    versions: Loadable<readonly string[]>;
    /**
     * The versions of that answer an advisory covers (UX-P5.2b): `undefined` while the vulnerability data is unknown (not loaded
     * when the host answered), `[]` when none is known; never asked again when the data arrives (ADR-009 d.1).
     */
    vulnerableVersions: readonly string[] | undefined;
    /** The details of the chosen version; `null` when no source knows it. */
    metadata: Loadable<PackageMetadata | null>;
    /** The README of the chosen version, asked once `showReadme()` was called for the selection; `null` without one. */
    readme: Loadable<string | null>;
    /**
     * The committed project changed under an installed or update selection and its new installed list has not
     * answered yet: the content stays, read-only, until that list confirms the package (or the selection goes).
     */
    stale: boolean;
    /**
     * A row another surface asked to show (the sidebar's Enter or View Package Details, UX-P4.2b): the list of `tab`
     * makes it current from its own data, as a click does, and clears it; `null` when none is pending.
     */
    reveal: DetailsReveal | null;
}

/** The row a list is asked to make current: its tab, its project as the host listed it, and its package. */
export interface DetailsReveal {
    tab: 'installed' | 'updates';
    projectPath: string;
    packageId: string;
}

/**
 * The views of the main panel that keep a selection of their own: the Installed tab (transitive rows too), Updates, Browse, and
 * Consolidate under All Projects (UX-P5.3b; its selections, origin `consolidate`, since UX-P5.3c).
 */
export type DetailsView = 'installed' | 'updates' | 'browse' | 'consolidate';

export interface DetailsActions {
    /** Selects in the view of the selection's origin and shows that view; `null` clears the shown view's selection. */
    select: (selection: DetailsSelection | null) => void;
    /** The shell shows another view: its own selection comes back; Browse always starts without one. Never changes identity. */
    showView: (view: DetailsView) => void;
    chooseVersion: (version: string) => void;
    /**
     * A Consolidate pane offers its default target for `selection` (UX-P5.3c): kept as the shown version until the user chooses,
     * and only the first offer for that selection object counts (the default is applied once). `null` says no default will come
     * (the entry ended or the projects could not be read, UX-P5.fix-15): the selection's own version shows, and a later default
     * still replaces it once.
     */
    offerVersion: (selection: DetailsSelection, version: string | null) => void;
    /** The README tab is shown: from now on the README of the chosen version is asked for. */
    showReadme: () => void;
    /** Asks the list of `reveal.tab` to make the row current; a later reveal replaces it, `null` clears it. */
    setReveal: (reveal: DetailsReveal | null) => void;
    retryVersions: () => void;
    retryMetadata: () => void;
    retryReadme: () => void;
}

const DetailsContext = createContext<DetailsState | null>(null);
const DetailsActionsContext = createContext<DetailsActions | null>(null);

const IDLE: Loadable<never> = { status: 'idle', value: undefined, error: undefined };

const asRequestError = (error: unknown): ProtocolRequestError =>
    error instanceof ProtocolRequestError ? error : new ProtocolRequestError('failed', error instanceof Error ? error.message : String(error));

const singleProject = (selected: string | undefined): string | null =>
    selected === undefined || selected === '' || selected === ALL_PROJECTS ? null : selected;

const sameId = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

const viewOf = (origin: DetailsSelection['origin']): DetailsView => (origin === 'browse' ? 'browse' : origin === 'updates' ? 'updates' : origin === 'consolidate' ? 'consolidate' : 'installed');

/** The version a selection starts with: none chosen for a Consolidate selection, whose pane offers its default (UX-P5.3c). */
const startVersion = (selection: DetailsSelection | null | undefined): string | null => (selection === null || selection === undefined || selection.origin === 'consolidate' ? null : selection.version);

/** A view's selection and the committed project selection when it was made (a path, ALL_PROJECTS or empty). */
interface Remembered {
    selection: DetailsSelection;
    selectedUnder: string | undefined;
}

interface Views {
    view: DetailsView;
    remembered: ReadonlyMap<DetailsView, Remembered>;
}

/**
 * Asks `request` whenever `key` changes or `attempt` goes up, and keeps the answer only while it is still the one
 * asked for: the request before is cancelled, and `accept` checks the answer against what was asked (the gate
 * "response for other package ignored"). What is shown stays while the same key is asked again.
 */
function useLoadable<T>(key: string | null, attempt: number, request: (signal: AbortSignal) => Promise<T>, accept: (value: T) => boolean): Loadable<T> {
    const [stored, setStored] = useState<{ key: string | null } & Loadable<T>>({ key: null, ...IDLE });
    useEffect(() => {
        if (key === null) {
            setStored({ key: null, ...IDLE });
            return undefined;
        }
        const controller = new AbortController();
        setStored(previous => (previous.key === key && previous.value !== undefined
            ? { ...previous, error: undefined }
            : { key, status: 'loading', value: undefined, error: undefined }));
        request(controller.signal).then(
            value => {
                if (!controller.signal.aborted && accept(value)) {
                    setStored({ key, status: 'ready', value, error: undefined });
                }
            },
            (error: unknown) => {
                if (!controller.signal.aborted) {
                    setStored(previous => ({ key, status: previous.key === key && previous.value !== undefined ? 'ready' : 'error', value: previous.key === key ? previous.value : undefined, error: asRequestError(error) }));
                }
            },
        );
        return () => controller.abort();
        // `request` and `accept` belong to `key`; a new attempt asks again.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, attempt]);
    // One object while nothing is asked, so the state above it keeps its identity.
    return stored.key === key ? stored : IDLE;
}

/**
 * The details slice (interaction model §7): the package selected in a list of the main panel, the version chosen
 * for it, and its versions, details and README. Each is asked per selection; an answer for another package or
 * version is never shown. `package/versions` and `package/metadata` carry no generation (N70): they are asked again
 * when an invalidation names a `versions:<id>|` or `metadata:<id>@` key of the package. When the committed project
 * changes under an installed or update selection, the selection becomes stale until the new project's installed
 * list answers: it stays when the package is there and goes when it is not. Each view of the main panel (Installed,
 * Updates, Browse) keeps its own selection; `showView` shows the one of the active view, and its versions and details
 * are asked again (the host answers them from its cache). Browse starts without a selection each time.
 */
export function DetailsProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
    const bus = useMessageBus();
    const committed = useSession().committed;
    const installed = useInstalled();
    const [views, setViews] = useState<Views>({ view: 'installed', remembered: new Map() });
    const shown = views.remembered.get(views.view);
    const selection = shown?.selection ?? null;
    const selectedUnder = shown?.selectedUnder;
    // The views as last written, read by `showView` and `offerVersion` so that neither changes. Every write goes through
    // `writeViews`, which updates the ref at once: a `showView` in the same commit as a `select` (a reveal that also switches
    // the tab, UX-P4.2b) then sees the new selection and never writes back the views from before it.
    const latestViews = useRef(views);
    const writeViews = useCallback((update: (previous: Views) => Views): void => {
        const next = update(latestViews.current);
        latestViews.current = next;
        setViews(next);
    }, []);
    const [version, setVersion] = useState<string | null>(null);
    const [offer, setOffer] = useState<{ selection: DetailsSelection; version: string | null } | null>(null);
    const [readmeWanted, setReadmeWanted] = useState(false);
    const [reveal, setReveal] = useState<DetailsReveal | null>(null);
    const [attempts, setAttempts] = useState({ versions: 0, metadata: 0, readme: 0 });

    const includePrerelease = committed?.includePrerelease ?? false;
    const committedProject = singleProject(committed?.selectedProject);

    const committedSelection = committed?.selectedProject;
    // Read through a ref, so that `select`, and with it the actions context, never changes.
    const latestCommitted = useRef(committedSelection);
    latestCommitted.current = committedSelection;
    const select = useCallback((next: DetailsSelection | null): void => {
        writeViews(previous => {
            const remembered = new Map(previous.remembered);
            if (next === null) {
                remembered.delete(previous.view);
                return { ...previous, remembered };
            }
            const view = viewOf(next.origin);
            remembered.set(view, { selection: next, selectedUnder: latestCommitted.current });
            return { view, remembered };
        });
        setVersion(startVersion(next));
        setReadmeWanted(false);
    }, [writeViews]);
    const showView = useCallback((next: DetailsView): void => {
        const current = latestViews.current;
        if (current.view === next) {
            return;
        }
        const remembered = new Map(current.remembered);
        if (next === 'browse') {
            // The shell clears the search when Browse ends: there is nothing to come back to.
            remembered.delete('browse');
        }
        writeViews(() => ({ view: next, remembered }));
        setVersion(startVersion(remembered.get(next)?.selection));
        setReadmeWanted(false);
    }, [writeViews]);

    // Stale selection: an installed or update row of another project is kept read-only until the new list says.
    const stale = selection !== null && selection.origin !== 'browse' && selection.origin !== 'consolidate' && selectedUnder !== committedSelection;
    useEffect(() => {
        if (!stale || selection === null) {
            return;
        }
        // All Projects or no project: no single installed list can confirm the package.
        if (committedProject === null) {
            select(null);
            return;
        }
        if (installed.status !== 'ready' || installed.projectPath !== committedProject || installed.result === undefined) {
            return;
        }
        const entry = installed.result.packages.find(candidate => sameId(candidate.id, selection.packageId));
        if (entry === undefined) {
            select(null);
        } else {
            writeViews(previous => ({ ...previous, remembered: new Map(previous.remembered).set(previous.view, { selection: { ...selection, projectPath: committedProject }, selectedUnder: committedSelection }) }));
        }
    }, [stale, selection, committedProject, committedSelection, installed.status, installed.projectPath, installed.result, select, writeViews]);

    const packageId = selection?.packageId;
    const sourceUrl = selection?.sourceUrl;
    // A transitive selection shows what the transitive slices know: no versions, details or README are asked.
    const asksFeeds = selection !== null && selection.origin !== 'transitive';
    useEffect(() => {
        if (packageId === undefined) {
            return undefined;
        }
        const id = packageId.toLowerCase();
        return bus.onEvent('resources/invalidated', event => {
            const keys = event.keys.map(entry => entry.key);
            const versions = keys.some(key => key.startsWith(`versions:${id}|`));
            const metadata = keys.some(key => key.startsWith(`metadata:${id}@`));
            if (versions || metadata) {
                setAttempts(previous => ({ ...previous, versions: previous.versions + (versions ? 1 : 0), metadata: previous.metadata + (metadata ? 1 : 0), readme: previous.readme }));
            }
        });
    }, [bus, packageId]);

    const versionsKey = packageId === undefined || !asksFeeds ? null : `${packageId.toLowerCase()}|${sourceUrl ?? 'all'}|${includePrerelease}`;
    const listed = useLoadable<RequestResult<'package/versions'>>(
        versionsKey,
        attempts.versions,
        async signal => (await bus.request('package/versions', { packageId: packageId as string, sourceUrl, includePrerelease }, { signal })).result,
        value => sameId(value.packageId, packageId as string),
    );
    const versions = useMemo<Loadable<readonly string[]>>(() => ({ ...listed, value: listed.value?.versions }), [listed]);
    // MB16 (UX-P5.9b): a Browse selection that showed the newest version follows the newest of a list asked under the other
    // prerelease flag; an older chosen version, an answer under the same flag and the other origins never move. Read on a new
    // answer only, so the render that changes the key, still holding the earlier list, records nothing.
    const newest = useRef<{ key: string | null; first: string | undefined }>({ key: null, first: undefined });
    useEffect(() => {
        if (listed.value === undefined) {
            return;
        }
        const before = newest.current;
        const first = listed.value.versions[0];
        newest.current = { key: versionsKey, first };
        const otherFlag = before.key !== null && versionsKey !== null && before.key !== versionsKey && before.key.slice(0, before.key.lastIndexOf('|')) === versionsKey.slice(0, versionsKey.lastIndexOf('|'));
        if (otherFlag && selection?.origin === 'browse' && first !== undefined && shownVersion === before.first) {
            setVersion(first);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [listed.value]);
    const vulnerableVersions = listed.value?.vulnerableVersions;

    // The shown version (UX-P5.3c): chosen, else a Consolidate pane's offer for this very selection, else, for a Consolidate
    // selection whose versions failed or answered none, or whose pane offered `null` (UX-P5.fix-15), its own version.
    const ownOffer = offer !== null && offer.selection === selection ? offer : null;
    const offered = ownOffer?.version ?? null;
    const unlisted = (listed.error !== undefined && listed.value === undefined) || (listed.status === 'ready' && listed.value?.versions.length === 0);
    const fallback = selection?.origin === 'consolidate' && (unlisted || (ownOffer !== null && ownOffer.version === null)) ? selection.version : null;
    const shownVersion = version ?? offered ?? fallback;

    const metadataKey = packageId === undefined || shownVersion === null || !asksFeeds ? null : `${packageId.toLowerCase()}@${shownVersion.toLowerCase()}|${sourceUrl ?? 'all'}`;
    const metadata = useLoadable<PackageMetadata | null>(
        metadataKey,
        attempts.metadata,
        async signal => (await bus.request('package/metadata', { packageId: packageId as string, version: shownVersion as string, sourceUrl }, { signal })).result.metadata,
        value => value === null || (sameId(value.id, packageId as string) && value.version.toLowerCase() === (shownVersion as string).toLowerCase()),
    );

    const readme = useLoadable<string | null>(
        readmeWanted ? metadataKey : null,
        attempts.readme,
        async signal => (await bus.request('package/readme', { packageId: packageId as string, version: shownVersion as string, sourceUrl }, { signal })).result.readme,
        () => true,
    );

    const actions = useMemo<DetailsActions>(() => ({
        select,
        showView,
        chooseVersion: next => setVersion(next),
        // The latch: the first offer for the shown selection object stands; an offer for any other selection is ignored (UX-P5.3c,
        // architecture-advisor follow-up 1).
        offerVersion: (offeredFor, next) => {
            const current = latestViews.current;
            if (current.remembered.get(current.view)?.selection !== offeredFor) {
                return;
            }
            // A default replaces a `null` offer once; a `null` never replaces a default (UX-P5.fix-15).
            setOffer(previous => (previous !== null && previous.selection === offeredFor && (previous.version !== null || next === null) ? previous : { selection: offeredFor, version: next }));
        },
        showReadme: () => setReadmeWanted(true),
        retryVersions: () => setAttempts(previous => ({ ...previous, versions: previous.versions + 1 })),
        retryMetadata: () => setAttempts(previous => ({ ...previous, metadata: previous.metadata + 1 })),
        retryReadme: () => setAttempts(previous => ({ ...previous, readme: previous.readme + 1 })),
        setReveal,
    }), [select, showView]);

    const state = useMemo<DetailsState>(
        () => ({ selection, version: shownVersion, versions, vulnerableVersions, metadata, readme, stale, reveal }),
        [selection, shownVersion, versions, vulnerableVersions, metadata, readme, stale, reveal],
    );

    return (
        <DetailsActionsContext.Provider value={actions}>
            <DetailsContext.Provider value={state}>{children}</DetailsContext.Provider>
        </DetailsActionsContext.Provider>
    );
}

export function useDetails(): DetailsState {
    const state = useContext(DetailsContext);
    if (state === null) {
        throw new Error('useDetails needs a DetailsProvider above it');
    }
    return state;
}

export function useDetailsActions(): DetailsActions {
    const actions = useContext(DetailsActionsContext);
    if (actions === null) {
        throw new Error('useDetailsActions needs a DetailsProvider above it');
    }
    return actions;
}
