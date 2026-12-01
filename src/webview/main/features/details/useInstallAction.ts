import { useCallback } from 'react';
import { useInstalled } from '../../../shared/store/installed';
import { useOps, useOpsActions } from '../../../shared/store/ops';
import type { CentralChange } from '../updates/useCentralChange';

/** A package version to install into the committed project. */
export interface InstallRequest {
    packageId: string;
    /** Always named: `dotnet package add` without a version writes a floating `*`. */
    version: string;
    sourceUrl?: string;
}

export interface InstallAction {
    /** Starts the install; returns the cancel of the `cpm/confirm` it asks (a no-op when it asked none, another ask was open, or once that settled). */
    install: (request: InstallRequest) => () => void;
    /** False, and the live region says why, when an install of the package cannot start now (before asking its version). */
    check: (packageId: string) => boolean;
    /** A central change is being asked (`cpm/confirm`, the shell's one owner): every install control of the panel waits (one ask at a time). */
    asking: boolean;
    /** Stops whatever central change is still being asked, whoever asked it. */
    cancel: () => void;
}

const NOTHING_TO_CANCEL = (): void => undefined;

const sameId = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/**
 * The one way the main panel installs a package into the committed single project (the details pane's Install, the
 * Browse row's and the search box's Ctrl+Enter). It refuses, and says why, without a single project, while the
 * project's packages are not listed yet (whether it is a Central Package Management project is not known), when the
 * package is installed already, or while an operation on it runs. Into a CPM project it hands the install to the shell's
 * central-change owner, which asks VS Code's confirmation when the package has a central entry and installs at once when
 * it has none (N77, UX-P5.11b). The shell holds the one owner, so one ask is open at a time (X53).
 */
export function useInstallAction(announce: (message: string) => void, central: CentralChange): InstallAction {
    const installed = useInstalled();
    const { isPackageBusy } = useOps();
    const { run } = useOpsActions();
    const { asking, cancel } = central;

    const fail = useCallback((packageId: string) => (error: unknown): void => {
        announce(`Install of ${packageId} failed: ${error instanceof Error ? error.message : String(error)}`);
    }, [announce]);

    const target = installed.projectPath;
    const result = installed.result;
    const check = (packageId: string): boolean => {
        if (target === null) {
            announce('Select a single project to install into.');
            return false;
        }
        if (result === undefined) {
            announce('The packages of the selected project are not listed yet.');
            return false;
        }
        const entry = result.packages.find(candidate => sameId(candidate.id, packageId));
        if (entry !== undefined) {
            announce(`${packageId} is already installed (${entry.resolvedVersion ?? entry.version}).`);
            return false;
        }
        return !isPackageBusy(target, packageId) && !asking;
    };

    const install = (request: InstallRequest): (() => void) => {
        const { packageId, version, sourceUrl } = request;
        if (!check(packageId) || target === null || result === undefined) {
            return NOTHING_TO_CANCEL;
        }
        if (result.isCpm !== true) {
            run('ops/install', { projectPath: target, packageId, version, sourceUrl }).catch(fail(packageId));
            return NOTHING_TO_CANCEL;
        }
        // An install into a CPM project sets the central version when the package has a central entry already: VS Code's
        // confirmation lists the projects it reaches first (ADR-004 tier 3); without an entry it installs at once. A preview that
        // could not be taken installs nothing (N77, UX-P5.11b).
        return central.ask({ kind: 'install', projectPath: target, packageId, toVersion: version, sourceUrl });
    };

    return { install, check, asking, cancel };
}
