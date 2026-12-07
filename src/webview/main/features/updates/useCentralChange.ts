import { useCallback, useEffect, useRef, useState } from 'react';
import { useMessageBus } from '../../../shared/bus/useMessageBus';
import { useOpsActions } from '../../../shared/store/ops';
import { useSession } from '../../../shared/store/session';
import { failure } from '../../../shared/updates/sentence';

/** A change that sets a central version: a central row's update, or an install the project's central file already has (N77). */
export interface CentralUpdateRequest {
    kind: 'install' | 'update';
    projectPath: string;
    packageId: string;
    /** The central version before the change, when known. */
    fromVersion?: string;
    toVersion: string;
    sourceUrl?: string;
}

/** The main panel's one central change: VS Code's confirmation through `cpm/confirm`, then the operation. */
export interface CentralChange {
    /** A `cpm/confirm` is open: every install control waits, and a second `ask` is ignored. */
    asking: boolean;
    /** Asks VS Code's confirmation and, on *Update Central Version* or when no central entry needs one, runs the change; returns this ask's cancel. */
    ask: (request: CentralUpdateRequest) => () => void;
    /** Stops whatever ask is open, whoever asked it. */
    cancel: () => void;
}

const NOTHING_TO_CANCEL = (): void => undefined;

/**
 * The owner of the main panel's central change (N77, ADR-013 Decision 4, UX-P5.11b): every list and the details pane ask
 * here, and the host shows its modal, the one the actions menu shows. Confirmed, the change runs through the ops slice, so the
 * row is busy from the call on and never while the modal is open; declined, nothing is sent or said; a preview that could not
 * be taken is said in the live region and nothing is sent. One ask at a time; a change of the committed project aborts it.
 */
export function useCentralChange(announce: (message: string) => void): CentralChange {
    const bus = useMessageBus();
    const { run } = useOpsActions();
    const [asking, setAsking] = useState(false);
    const open = useRef<AbortController | null>(null);
    const committedProject = useSession().committed?.selectedProject;

    const cancel = useCallback((): void => {
        open.current?.abort();
        open.current = null;
        setAsking(false);
    }, []);
    useEffect(() => cancel, [committedProject, cancel]);

    const ask = useCallback((request: CentralUpdateRequest): (() => void) => {
        if (open.current !== null) {
            return NOTHING_TO_CANCEL;
        }
        const asked = new AbortController();
        open.current = asked;
        setAsking(true);
        const { kind, projectPath, packageId, toVersion: version, sourceUrl } = request;
        bus.request('cpm/confirm', { projectPath, packageId, version }, { signal: asked.signal }).then(
            ({ result }) => {
                if (!result.confirmed) {
                    return;
                }
                const failed = (error: unknown): void => {
                    announce(`${kind === 'install' ? 'Install' : 'Update'} of ${packageId} failed: ${error instanceof Error ? error.message : String(error)}`);
                };
                (kind === 'install' ? run('ops/install', { projectPath, packageId, version, sourceUrl }) : run('ops/update', { projectPath, packageId, version, sourceUrl })).catch(failed);
            },
            (error: unknown) => {
                if (!asked.signal.aborted) {
                    announce(failure('The projects this change reaches', 'listed', error instanceof Error ? error.message : String(error)));
                }
            },
        ).finally(() => {
            if (open.current === asked) {
                open.current = null;
                setAsking(false);
            }
        });
        return () => {
            if (open.current === asked) {
                cancel();
            }
        };
    }, [bus, run, announce, cancel]);

    return { asking, ask, cancel };
}
