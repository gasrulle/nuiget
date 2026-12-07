/**
 * The image a package row shows (ADR-006, P9.1): the host's `data:` URI of the package's own icon, or nothing. Only
 * `data:` URIs pass: the webview's CSP allows no other image origin than its own resources. A package without its own
 * icon shows the `package` codicon on a neutral tile instead (`PackageRowIcon`, UX-P7.4d), drawn by the webview.
 */

/** `iconUrl` when it is a `data:` URI, `undefined` otherwise. */
export function packageIconSrc(iconUrl: string | undefined): string | undefined {
    return iconUrl?.startsWith('data:') ? iconUrl : undefined;
}
