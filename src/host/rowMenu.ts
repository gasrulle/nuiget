/**
 * The row's actions, on the host: what the commands of VS Code's `webview/context` menu run on both surfaces (ADR-013
 * Decision 4, UX-P2.9a), the one route of a row's actions since the sidebar's QuickPick menu was retired (UX-P4.1).
 * A context object is webview input: a command takes it through `isRowMenuContext`, never as it comes.
 */

import * as path from 'path';
import * as vscode from 'vscode';
import { redact } from '../core/logging';
import { ALL_PROJECTS, type OperationKind, type Surface } from '../protocol';
import { CentralPreviewError, confirmCentralChange as confirmWithModal } from './centralChange';
import { operations, sourceDirectory, submitFromHost } from './handlers';
import { MainPanelHost } from './MainPanelHost';
import { SidebarHost } from './SidebarHost';
import { pickProjectsForInstall, pickSingleProject, pickVersion } from './pickers';
import type { HostServices } from './services';

type RowSection = 'installedRow' | 'updateRow' | 'browseRow' | 'transitiveRow';

/** The actions of the row menu, one per command of `COMMANDS`. */
export type RowAction = 'install-latest' | 'install-version' | 'uninstall' | 'change-version' | 'update-latest' | 'update-version' | 'copy-id' | 'view-details';

/** What an action runs on: the row's ids and versions, and the list the row is in. */
export interface RowActionRequest {
    packageId: string;
    installedVersion?: string;
    latestVersion?: string;
    context: 'browse' | 'installed' | 'updates';
    projectPath: string;
    versionType?: string;
    sourceUrl?: string;
    installedProjects?: Array<{ projectPath: string; projectName: string; version: string }>;
    partiallyInstalled?: boolean;
    /** The surface whose menu ran the action, from the `webview` key VS Code adds to the argument; its live region says the outcome (UX-P4.fix-11). */
    surface?: Surface;
}

/** What a row's `data-vscode-context` carries: the request's fields, the section and the facts the `when` clauses read. */
export interface RowMenuContext extends Omit<RowActionRequest, 'context'> {
    webviewSection: RowSection;
    'nuiget.installed'?: boolean;
    'nuiget.partial'?: boolean;
    'nuiget.floating'?: boolean;
    'nuiget.central'?: boolean;
    /** The row cannot be written here (SDK, props, unresolved, a read-only project): its write items hide, and a command refuses it. */
    'nuiget.readOnly'?: boolean;
    preventDefaultContextMenuItems?: boolean;
    webview?: string;
}

const SECTION_CONTEXT: Record<RowSection, RowActionRequest['context']> = { installedRow: 'installed', transitiveRow: 'installed', updateRow: 'updates', browseRow: 'browse' };

const isOptional = (value: unknown, type: 'string' | 'boolean'): boolean => value === undefined || typeof value === type;

export function isRowMenuContext(arg: unknown): arg is RowMenuContext {
    if (typeof arg !== 'object' || arg === null) {
        return false;
    }
    const context = arg as Record<string, unknown>;
    const projects = context.installedProjects;
    return typeof context.webviewSection === 'string' && Object.hasOwn(SECTION_CONTEXT, context.webviewSection)
        && typeof context.packageId === 'string' && context.packageId !== ''
        && typeof context.projectPath === 'string'
        && ['installedVersion', 'latestVersion', 'versionType', 'sourceUrl', 'webview'].every(key => isOptional(context[key], 'string'))
        && ['partiallyInstalled', 'nuiget.installed', 'nuiget.partial', 'nuiget.floating', 'nuiget.central', 'nuiget.readOnly'].every(key => isOptional(context[key], 'boolean'))
        && (projects === undefined || (Array.isArray(projects) && projects.every(project => typeof project === 'object' && project !== null
            && typeof (project as Record<string, unknown>).projectPath === 'string'
            && typeof (project as Record<string, unknown>).projectName === 'string'
            && typeof (project as Record<string, unknown>).version === 'string')));
}

/** Runs one of the row's actions; true when it went through. */
export async function runRowAction(services: HostServices, action: RowAction, request: RowActionRequest): Promise<boolean> {
    switch (action) {
        case 'copy-id':
            await vscode.env.clipboard.writeText(request.packageId);
            vscode.window.setStatusBarMessage(`nUIget: Copied "${request.packageId}" to the clipboard.`, 2000);
            return true;
        case 'view-details':
            MainPanelHost.navigateToPackage(services, request.packageId, request.latestVersion ?? request.installedVersion);
            return true;
        default:
            break;
    }

    // After copying and showing, which need no project: a transitive row under All Projects has none.
    const isAllProjectsBrowse = (!request.projectPath || request.projectPath === ALL_PROJECTS) && request.context === 'browse';
    if ((!request.projectPath || request.projectPath === ALL_PROJECTS) && !isAllProjectsBrowse) {
        void vscode.window.showWarningMessage('nUIget: Select a specific project for this action.');
        return false;
    }

    // An install without a version writes a floating `*` (gotcha "A webview install without a version").
    if (action === 'install-latest' && !request.latestVersion) {
        void vscode.window.showWarningMessage(`nUIget: No latest version of ${request.packageId} is known.`);
        return false;
    }

    const facts = (kind: OperationKind, projectPaths: string[]) => ({ kind, projectPaths, packageIds: [request.packageId] });
    const snapshot = services.session.snapshot;
    const sourceUrl = request.sourceUrl ?? (snapshot.selectedSource === 'all' ? undefined : snapshot.selectedSource);
    const versionFor = async (fallback?: string) => {
        if (action === 'install-version' || action === 'change-version' || action === 'update-version') {
            const { versions, sourcesUnavailable } = await services.catalog.versions(sourceDirectory(services), request.packageId, sourceUrl, snapshot.includePrerelease, new AbortController().signal);
            // Empty is not unknown: with no source reached, there is nothing to pick and nothing is submitted.
            if (versions.length === 0 && sourcesUnavailable) {
                void vscode.window.showWarningMessage('nUIget: No package source could be reached for this package.');
                return undefined;
            }
            return pickVersion(request.packageId, versions, request.installedVersion);
        }
        return fallback;
    };

    if (isAllProjectsBrowse) {
        const { value: projects } = await services.catalog.projects();
        const installedIn = new Map((request.installedProjects ?? []).map(p => [p.projectPath, p.version]));
        if (action === 'install-latest' || action === 'install-version') {
            const version = await versionFor(request.latestVersion);
            if (action === 'install-version' && !version) {
                return false;
            }
            const picked = await pickProjectsForInstall(request.packageId, projects, installedIn);
            if (!picked) {
                return false;
            }
            const targets = picked.length > 1 ? await withoutCentralEntries(services, picked, projects, request.packageId, version) : picked;
            if (targets.length === 0) {
                return true;
            }
            if (targets.length === 1) {
                if (!await confirmCentralChange(services, targets[0], request.packageId, version)) {
                    return false;
                }
                await submitFromHost(services, operations.install(services, { projectPath: targets[0], packageId: request.packageId, version, sourceUrl }), facts('install', [targets[0]]), request.surface);
            } else {
                await submitFromHost(services, operations.bulkInstall(services, { projectPaths: targets, packageId: request.packageId, version }), facts('install', targets), request.surface);
            }
            return true;
        }
        const candidates = (request.installedProjects ?? []).map(p => ({ projectPath: p.projectPath, projectName: p.projectName, version: p.version }));
        const target = await pickSingleProject(`nUIget — ${request.packageId}`, action === 'uninstall' ? 'Select the project to uninstall from' : 'Select the project to change the version in', candidates);
        if (!target) {
            return false;
        }
        if (action === 'uninstall') {
            await submitFromHost(services, operations.remove(services, { projectPath: target, packageId: request.packageId }), facts('remove', [target]), request.surface);
            return true;
        }
        const version = await versionFor();
        if (!version || !await confirmCentralChange(services, target, request.packageId, version)) {
            return false;
        }
        await submitFromHost(services, operations.install(services, { projectPath: target, packageId: request.packageId, version, sourceUrl }), facts('install', [target]), request.surface);
        return true;
    }

    const projectPath = request.projectPath;
    switch (action) {
        case 'install-latest':
            if (!await confirmCentralChange(services, projectPath, request.packageId, request.latestVersion)) {
                return false;
            }
            await submitFromHost(services, operations.install(services, { projectPath, packageId: request.packageId, version: request.latestVersion, sourceUrl }), facts('install', [projectPath]), request.surface);
            return true;
        case 'update-latest':
            if (!request.latestVersion || !await confirmCentralChange(services, projectPath, request.packageId, request.latestVersion)) {
                return false;
            }
            await submitFromHost(services, operations.update(services, { projectPath, packageId: request.packageId, version: request.latestVersion, sourceUrl }), facts('update', [projectPath]), request.surface);
            return true;
        case 'install-version':
        case 'change-version':
        case 'update-version': {
            const version = await versionFor();
            if (!version || !await confirmCentralChange(services, projectPath, request.packageId, version)) {
                return false;
            }
            if (action === 'update-version') {
                await submitFromHost(services, operations.update(services, { projectPath, packageId: request.packageId, version, sourceUrl }), facts('update', [projectPath]), request.surface);
            } else {
                await submitFromHost(services, operations.install(services, { projectPath, packageId: request.packageId, version, sourceUrl }), facts('install', [projectPath]), request.surface);
            }
            return true;
        }
        case 'uninstall':
            await submitFromHost(services, operations.remove(services, { projectPath, packageId: request.packageId }), facts('remove', [projectPath]), request.surface);
            return true;
        default:
            return false;
    }
}

/**
 * A change of a centrally managed version reaches every project that uses the central entry (ADR-004 tier 3): the
 * user confirms it in the host's modal (`centralChange.ts`, shared with `cpm/confirm`) before anything is submitted.
 * No preview (not CPM, no central entry yet) needs no confirmation; the gate of the operation decides. A preview that
 * fails is said by the host and nothing is submitted (UX-P6.fix-1).
 */
async function confirmCentralChange(services: HostServices, projectPath: string, packageId: string, version: string | undefined): Promise<boolean> {
    if (version === undefined) {
        return true;
    }
    try {
        return await confirmWithModal(services, projectPath, packageId, version);
    } catch (error) {
        if (!(error instanceof CentralPreviewError)) {
            throw error;
        }
        return false;
    }
}

/**
 * A bulk install shows no preview, so it leaves out every target where the package has a central entry, or where
 * the preview could not be taken, and says which and why (N76, UX-P6.fix-5): installing there changes the central version
 * for every project that uses it, which the single install from that project shows first. Without a version the mutator
 * refuses each CPM target on its own.
 */
async function withoutCentralEntries(services: HostServices, targets: string[], projects: ReadonlyArray<{ name: string; path: string }>, packageId: string, version: string | undefined): Promise<string[]> {
    if (version === undefined) {
        return targets;
    }
    const kept: string[] = [];
    const central: string[] = [];
    // A target whose preview failed is left out for that reason, never said to have a central entry (UX-P6.fix-5): one warning per
    // distinct reason, naming its projects, in UX-P6.fix-1's sentence.
    const failed = new Map<string, string[]>();
    for (const target of targets) {
        try {
            const preview = await services.mutator.previewCpmImpact(await services.contextFor(target), packageId, version);
            (preview === undefined ? kept : central).push(target);
        } catch (error) {
            const reason = redact(error instanceof Error ? error.message : String(error));
            services.logger.warn(`Central Package Management preview of ${packageId} failed: ${reason}`);
            const key = reason.trim().replace(/\.+$/, '');
            failed.set(key, [...failed.get(key) ?? [], target]);
        }
    }
    const nameOf = (target: string): string => projects.find(project => project.path === target)?.name ?? path.basename(target);
    if (central.length > 0) {
        void vscode.window.showInformationMessage(`nUIget: Not installed in ${central.map(nameOf).join(', ')}: ${packageId} has a central entry there. Install it from the project to see the preview.`);
    }
    for (const [reason, left] of failed) {
        void vscode.window.showWarningMessage(reason === ''
            ? `nUIget: Not installed in ${left.map(nameOf).join(', ')}. The projects that use the central version of ${packageId} could not be listed.`
            : `nUIget: Not installed in ${left.map(nameOf).join(', ')}. The projects that use the central version of ${packageId} could not be listed: ${reason}.`);
    }
    return kept;
}

const COMMANDS: ReadonlyArray<readonly [string, RowAction]> = [
    ['nuiget.row.installLatest', 'install-latest'],
    ['nuiget.row.installVersion', 'install-version'],
    ['nuiget.row.uninstall', 'uninstall'],
    ['nuiget.row.changeVersion', 'change-version'],
    ['nuiget.row.updateLatest', 'update-latest'],
    ['nuiget.row.updateVersion', 'update-version'],
    ['nuiget.row.copyId', 'copy-id'],
    ['nuiget.row.viewDetails', 'view-details'],
];

/** The surface of a menu's webview id; an absent or unknown id is no origin (UX-P4.fix-11). */
function surfaceOf(webview: string | undefined): Surface | undefined {
    return webview === MainPanelHost.viewType ? 'main' : webview === SidebarHost.viewType ? 'sidebar' : undefined;
}

/** What a read-only row admits: it copies and shows, and nothing else reaches it, whatever the argument says. */
const READ_ONLY: readonly RowAction[] = ['copy-id', 'view-details'];

/** Binds the hidden commands of the `webview/context` menu; VS Code hands each the row's context object as its first argument. */
export function registerRowMenuCommands(services: HostServices, register: (command: string, handler: (...args: unknown[]) => unknown) => void): void {
    for (const [command, action] of COMMANDS) {
        register(command, async (arg: unknown) => {
            if (!isRowMenuContext(arg)) {
                services.logger.warn(`${command}: the row's context is malformed`);
                return;
            }
            if ((arg.webviewSection === 'transitiveRow' || arg['nuiget.readOnly'] === true) && !READ_ONLY.includes(action)) {
                services.logger.warn(`${command}: the row is read-only`);
                return;
            }
            if (action === 'view-details') {
                // The row's own tab, from the section the menu was opened on, never from the context's list (a transitive
                // row maps to "installed" there) (UX-P4.2b, architecture-advisor ruling of 2026-11-17, DO 3).
                const tab = arg.webviewSection === 'installedRow' ? 'installed' : arg.webviewSection === 'updateRow' ? 'updates' : undefined;
                const version = arg.latestVersion ?? arg.installedVersion;
                if (tab === undefined) {
                    MainPanelHost.navigateToPackage(services, arg.packageId, version);
                } else {
                    await MainPanelHost.showPackage(services, { packageId: arg.packageId, version, projectPath: arg.projectPath, tab });
                }
                return;
            }
            await runRowAction(services, action, {
                packageId: arg.packageId,
                projectPath: arg.projectPath,
                installedVersion: arg.installedVersion,
                latestVersion: arg.latestVersion,
                versionType: arg.versionType,
                sourceUrl: arg.sourceUrl,
                installedProjects: arg.installedProjects,
                partiallyInstalled: arg.partiallyInstalled,
                context: SECTION_CONTEXT[arg.webviewSection],
                surface: surfaceOf(arg.webview),
            });
        });
    }
}
