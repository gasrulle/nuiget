import * as path from 'path';
import * as vscode from 'vscode';
import { redact } from '../core/logging';
import type { HostServices } from './services';

/** The modal's one button, compared with the choice it returns. */
const UPDATE_CENTRAL_VERSION = 'Update Central Version';

/** The preview of a central change could not be taken; any other rejection (the modal's own) is not one. */
export class CentralPreviewError extends Error {}

/** A reason that ends a sentence of its own: its trailing periods go, as `feedback.ts` does for its toasts. */
const bare = (reason: string): string => reason.trim().replace(/\.+$/, '');

/**
 * The one confirmation of a change that sets a centrally managed version (ADR-004 tier 3, ADR-013 Decision 4): the host
 * takes the preview and asks in its modal, which lists every project the central entry reaches. No preview (not CPM, no
 * central entry, a `VersionOverride`) needs no confirmation and answers true. A preview that fails is logged, said in one
 * warning unless the request was aborted, and rejects with a `CentralPreviewError` whose reason is redacted: every caller writes
 * nothing (the actions menu submits nothing; `cpm/confirm` answers an error, which the main panel's live region says too)
 * (UX-P6.fix-1). A request aborted before the modal opens answers false without one (UX-P5.11a).
 */
export async function confirmCentralChange(services: HostServices, projectPath: string, packageId: string, version: string, signal?: AbortSignal): Promise<boolean> {
    let preview;
    try {
        preview = await services.mutator.previewCpmImpact(await services.contextFor(projectPath), packageId, version);
    } catch (error) {
        const reason = redact(error instanceof Error ? error.message : String(error));
        services.logger.warn(`Central Package Management preview of ${packageId} failed: ${reason}`);
        if (!signal?.aborted) {
            // Not awaited: a notification's promise settles only when it is dismissed, and the caller must not wait for that.
            void vscode.window.showWarningMessage(bare(reason) === ''
                ? `nUIget: The projects that use the central version of ${packageId} could not be listed.`
                : `nUIget: The projects that use the central version of ${packageId} could not be listed: ${bare(reason)}.`);
        }
        throw new CentralPreviewError(reason);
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
