import { restoreFocus } from '../../../shared/primitives/layers';
import { useLeaveFocus } from '../../useLeaveFocus';

const BUTTON = '[data-testid="uninstall-button"]';
const PANE = '.nuiget-main-details';

/**
 * When the details pane's Uninstall leaves the document with the focus on it (the list answered without the package), the
 * focus goes by `restoreFocus`'s order from the details pane: the active row of the nearest list, else the page's first
 * tabbable; never `<body>` (UX-P5.fix-34, A6; design-advisor opening ruling of 2026-11-30). The conditions are `useLeaveFocus`'s.
 */
export function useUninstallFocus(): void {
    useLeaveFocus(BUTTON, () => {
        restoreFocus(document.querySelector(PANE));
    });
}
