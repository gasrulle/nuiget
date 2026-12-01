import * as path from 'path';
import * as vscode from 'vscode';
import type { HostServices } from './services';

/** The modal's one button, compared with the choice it returns. */
const UPDATE_CENTRAL_VERSION = 'Update Central Version';

/** The preview of a central change could not be taken; any other rejection (the modal's own) is not one. */
export class CentralPreviewError extends Error {}

/**
 * The one confirmation of a change that sets a centrally managed version (ADR-004 tier 3, ADR-013 Decision 4): the host
 * takes the preview and asks in its modal, which lists every project the central entry reaches. No preview (not CPM, no
 * central entry, a `VersionOverride`) needs no confirmation and answers true. A preview that fails rejects with a
 * `CentralPreviewError`: the caller decides (the actions menu lets the gate of the operation decide; `cpm/confirm` answers an
 * error and nothing is sent). A request aborted before the modal opens answers false without one (UX-P5.11a).
 */
export async function confirmCentralChange(services: HostServices, projectPath: string, packageId: string, version: string, signal?: AbortSignal): Promise<boolean> {
    let preview;
    try {
        preview = await services.mutator.previewCpmImpact(await services.contextFor(projectPath), packageId, version);
    } catch (error) {
        throw new CentralPreviewError(error instanceof Error ? error.message : String(error));
    }
    if (preview === undefined) {
        return true;
    }
    const projects = await services.catalog.projects().then(listed => listed.value, () => []);
    if (signal?.aborted) {
        return false;
    }
    const names = preview.affectedProjects.map(affected => projects.find(project => project.path === affected)?.name ?? path.basename(affected));
    const choice = await vscode.window.showWarningMessage(
        `Update the central version of ${packageId}?`,
        { modal: true, detail: `${preview.fromVersion ?? '(none)'} → ${version} in ${path.basename(preview.centralPropsPath)} applies to: ${names.join(', ')}` },
        UPDATE_CENTRAL_VERSION,
    );
    return choice === UPDATE_CENTRAL_VERSION;
}
