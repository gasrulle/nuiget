import { focusList, focusListRow } from '../../../shared/primitives';
import { restoreFocus } from '../../../shared/primitives/layers';
import { useLeaveFocus } from '../../useLeaveFocus';

const BANNER = '[data-testid="transitive-restore-banner"]';

/**
 * When the transitive restore banner leaves (its projects restored) with the focus on it, the focus goes to the Transitive
 * group row of `listId`; when that row is not in the document, to the list's active row; else by `restoreFocus`'s order; never
 * `<body>` (UX-P4.fix-16, A6; design-advisor opening ruling of 2026-11-19). The conditions are `useLeaveFocus`'s (UX-P5.fix-34).
 */
export function useRestoreBannerFocus(listId: string): void {
    useLeaveFocus(BANNER, () => {
        if (!focusListRow(listId, 'group-row-transitive') && !focusList(listId)) {
            restoreFocus(null);
        }
    });
}
