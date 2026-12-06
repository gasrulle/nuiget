/**
 * What a comfortable row's icon slot holds (DS-ICON-3, UX-P7.4d): the package's own icon as an `img` when the host sent a
 * `data:` URI (`packageIconSrc`), otherwise the `package` codicon on a neutral tile (the Extensions view's default icon,
 * artboard A; the fallback F2 of design round 4). The tile is drawn by the webview, so it follows the theme; the slot is
 * `aria-hidden` in `Row`, so neither form carries a name. The one place a row's icon is chosen: features pass this as
 * `Row`'s `icon` and never test the URI themselves.
 */
import React from 'react';
import { packageIconSrc } from './packageIcon';
import { PackageIcon } from './primitives';

export interface PackageRowIconProps {
    /** The package's icon as the host sent it; only a `data:` URI is shown. */
    iconUrl: string | undefined;
}

export function PackageRowIcon({ iconUrl }: PackageRowIconProps): React.JSX.Element {
    const src = packageIconSrc(iconUrl);
    if (src !== undefined) {
        return <img src={src} alt="" />;
    }
    return (
        <span className="nuiget-row-icon-tile">
            <PackageIcon />
        </span>
    );
}
