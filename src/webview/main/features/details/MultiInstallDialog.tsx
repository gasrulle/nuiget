import { useEffect, useId, useReducer, useRef, useState } from 'react';
import type React from 'react';
import { ProtocolRequestError } from '../../../../protocol';
import { useMessageBus } from '../../../shared/bus/useMessageBus';
import { Button, Checkbox, Dialog } from '../../../shared/primitives';
import { allProjectsReducer, EMPTY_ALL_PROJECTS, useAllProjects } from '../../../shared/store/allProjects';
import { useProjects } from '../../../shared/store/projects';
import { useSourceMapping } from './useSourceMapping';

export interface MultiInstallDialogProps {
    open: boolean;
    packageId: string;
    version: string;
    onClose: () => void;
    /** Install into these projects; the dialog closes. */
    onInstall: (projectPaths: string[]) => void;
}

/** Why a Central Package Management project is left out: its central entry, or a preview that could not be taken. */
type CentralBlock = 'central' | 'failed';

/**
 * The project picker of Install in All Projects (interaction model §3): every project with a checkbox and the version
 * already installed there; a project that has the chosen version cannot be picked. Plain checkboxes, not a listbox:
 * an option may hold no control (`nested-interactive`). A bulk install shows no preview, so a Central Package
 * Management project where the package has a central entry (or whose preview fails) cannot be picked either (N76):
 * installing there changes the central version for every project that uses it, which the single install shows first.
 * A project whose installed list has not arrived, or carries an error, cannot be picked either (P7 phase review).
 * Under All Projects it reads the slice's lists; from a single project (Install in Projects..., P9.8) it streams
 * `allProjects/installed` itself while it is open, with the slice's reducer, and never activates the slice.
 * A project whose package source mapping leaves the package no enabled source is described and stays pickable (UX-P5.10b).
 */
export function MultiInstallDialog({ open, packageId, version, onClose, onInstall }: MultiInstallDialogProps): React.JSX.Element | null {
    const all = useAllProjects();
    const bus = useMessageBus();
    const listedProjects = useProjects().projects;
    const [own, dispatch] = useReducer(allProjectsReducer, EMPTY_ALL_PROJECTS);
    const ownSeq = useRef(0);
    const source = all.active ? all : own;
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
    const [central, setCentral] = useState<ReadonlyMap<string, CentralBlock>>(new Map());
    /** The CPM targets whose previews have all answered; the dialog is busy until it equals `cpmKey` (UX-P3.5). */
    const [answeredKey, setAnsweredKey] = useState('');
    const baseId = useId();

    // Outside All Projects the slice is idle: the dialog lists the projects itself while it is open.
    useEffect(() => {
        if (!open) {
            dispatch({ type: 'reset' });
            return undefined;
        }
        if (all.active) {
            return undefined;
        }
        const seq = ++ownSeq.current;
        const controller = new AbortController();
        dispatch({ type: 'requested', seq });
        bus.request('allProjects/installed', {}, { signal: controller.signal, onChunk: chunk => dispatch({ type: 'chunk', seq, chunk }) }).then(
            answer => dispatch({ type: 'answered', seq, result: answer.result }),
            (error: unknown) => {
                if (!controller.signal.aborted) {
                    dispatch({ type: 'failed', seq, error: error instanceof ProtocolRequestError ? error : new ProtocolRequestError('failed', error instanceof Error ? error.message : String(error)) });
                }
            },
        );
        return () => controller.abort();
    }, [open, all.active, bus]);

    const projects = source.projects ?? listedProjects ?? [...source.chunks.values()].map(chunk => ({ name: chunk.projectName, path: chunk.projectPath }));
    const installedIn = (projectPath: string): string | undefined => {
        const entry = source.chunks.get(projectPath)?.result?.packages.find(candidate => candidate.id.toLowerCase() === packageId.toLowerCase());
        return entry === undefined ? undefined : (entry.resolvedVersion ?? entry.version);
    };
    const unsupported = (projectPath: string): boolean => source.chunks.get(projectPath)?.result?.unsupported !== undefined;
    /** The project's installed list has arrived; without it nothing says whether the package has a central entry there. */
    const listed = (projectPath: string): boolean => source.chunks.get(projectPath)?.result !== undefined;
    const cpmTargets = open
        ? projects.filter(project => source.chunks.get(project.path)?.result?.isCpm === true && !unsupported(project.path) && installedIn(project.path) !== version).map(project => project.path)
        : [];
    const cpmKey = cpmTargets.join('\n');
    // One mapping ask per pickable target while open; it describes and never blocks or holds Install (UX-P5.10b, design DO 7).
    const mappings = useSourceMapping(open ? packageId : undefined, projects.filter(project => listed(project.path) && !unsupported(project.path) && installedIn(project.path) !== version).map(project => project.path));

    useEffect(() => {
        if (open) {
            setPicked(new Set());
            setAnsweredKey('');
        }
    }, [open]);

    // One preview per CPM target when the dialog opens, one after the other; closing or unmounting aborts the rest.
    useEffect(() => {
        setCentral(new Map());
        if (cpmKey === '') {
            setAnsweredKey('');
            return undefined;
        }
        const controller = new AbortController();
        void (async () => {
            const blocked = new Map<string, CentralBlock>();
            for (const projectPath of cpmKey.split('\n')) {
                try {
                    const { result } = await bus.request('cpm/preview', { projectPath, packageId, version }, { signal: controller.signal });
                    if (result.preview !== null) {
                        blocked.set(projectPath, 'central');
                    }
                } catch {
                    if (controller.signal.aborted) {
                        return;
                    }
                    blocked.set(projectPath, 'failed');
                }
            }
            if (!controller.signal.aborted) {
                setCentral(blocked);
                setPicked(previous => new Set([...previous].filter(projectPath => !blocked.has(projectPath))));
                setAnsweredKey(cpmKey);
            }
        })();
        return () => controller.abort();
    }, [bus, cpmKey, packageId, version]);
    // Busy, derived in render so no committed frame reads settled early: a project still unlisted (no list and no error),
    // or previews not yet answered for the CPM targets this render computes (UX-P3.5, design-advisor follow-up 2).
    // Install waits for the previews only: a listed project that is not CPM waits for nobody (P7 phase review).
    const previewing = cpmKey !== answeredKey;
    const busy = previewing || projects.some(project => !listed(project.path) && source.chunks.get(project.path)?.error === undefined);
    const toggle = (projectPath: string): void => setPicked(previous => {
        const next = new Set(previous);
        if (!next.delete(projectPath)) {
            next.add(projectPath);
        }
        return next;
    });

    return (
        <Dialog
            open={open}
            onClose={onClose}
            title={`Install ${packageId} ${version}`}
            description="Choose the projects to install it into."
            data-testid="multi-install-dialog"
            footer={(
                <>
                    <Button variant="secondary" onClick={onClose}>Cancel</Button>
                    <Button disabled={picked.size === 0 || previewing} onClick={() => onInstall([...picked])}>{`Install in ${picked.size} ${picked.size === 1 ? 'Project' : 'Projects'}`}</Button>
                </>
            )}
        >
            <ul className="nuiget-multi-install" aria-label="Projects" aria-busy={busy}>
                {projects.map((project, index) => {
                    const current = installedIn(project.path);
                    const centralBlock = central.get(project.path);
                    const blocked = current === version || unsupported(project.path) || centralBlock !== undefined || !listed(project.path);
                    const id = `${baseId}-${project.path}`;
                    let note = '';
                    if (unsupported(project.path)) {
                        note = 'Unsupported project';
                    } else if (!listed(project.path)) {
                        note = source.chunks.get(project.path)?.error !== undefined ? 'Could not be read' : 'Not listed yet';
                    } else if (centralBlock === 'central') {
                        note = 'Centrally managed: install it from the project to see the preview';
                    } else if (centralBlock === 'failed') {
                        note = 'Could not be previewed';
                    } else if (current === version) {
                        note = 'This version is installed';
                    } else if (mappings.get(project.path)?.mapped === true && mappings.get(project.path)?.sources.length === 0) {
                        note = 'No package source is mapped';
                    } else if (current !== undefined) {
                        note = `Installed: ${current}`;
                    }
                    // The note is the check box's description, by an id of the row's index: a path holds spaces, which split an IDREF
                    // list (UX-P4.6, A20; design-advisor ruling of 2026-11-18, DO 5).
                    const noteId = `${baseId}-note-${index}`;
                    return (
                        <li key={project.path} className={blocked ? 'nuiget-multi-install-row nuiget-multi-install-row--blocked' : 'nuiget-multi-install-row'}>
                            <Checkbox id={id} checked={picked.has(project.path)} disabled={blocked} aria-describedby={note ? noteId : undefined} onChange={() => toggle(project.path)} />
                            <label htmlFor={id} title={project.path}>{project.name}</label>
                            {note ? <span id={noteId} className="nuiget-multi-install-note">{note}</span> : null}
                        </li>
                    );
                })}
            </ul>
        </Dialog>
    );
}
