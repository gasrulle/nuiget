import { useLayoutEffect, useRef } from 'react';
import { restoreFocus } from '../../../shared/primitives/layers';
import { nowhere, useRowMenuFocus } from '../../../shared/useRowMenuFocus';


/**
 * Hands the focus back after VS Code's own UI took it from the main panel (A6; DECISIONS 2026-12-01 "Central change confirmation"
 * and 2026-12-04). Two debts, settled only once the document has the focus and with the focus nowhere, through `restoreFocus`
 * (the element, else the nearest list's active row, never `<body>`); no timer, retry or observer, and no `focus()` while the
 * document lacks the focus (UX-P3.8).
 *
 * - The central ask (UX-P6.fix-7): the control active when `asking` turns true is kept, and given back once the ask has ended and
 *   the document has the focus, in either order; dropped when the focus lands elsewhere first or on a pointer press.
 * - A row's actions menu (UX-P7.fix-1): `useRowMenuFocus`, the one owner of the menu debt and of the listeners for both surfaces
 *   since UX-P7.fix-3 (architecture-advisor opening ruling of 2026-12-06), which runs this hook's settle after each window `focus`
 *   and drops its kept control on a pointer press.
 */
export function useCentralChangeFocus(asking: boolean): void {
    const kept = useRef<Element | null>(null);
    const open = useRef(asking);
    const settle = useRef<() => void>(() => undefined);
    settle.current = () => {
        const pressed = kept.current;
        if (pressed === null || open.current) {
            return;
        }
        if (!nowhere(document.activeElement)) {
            kept.current = null;
            return;
        }
        if (!document.hasFocus()) {
            return;
        }
        kept.current = null;
        restoreFocus(pressed);
    };

    useLayoutEffect(() => {
        open.current = asking;
        if (asking) {
            const active = document.activeElement;
            kept.current = nowhere(active) ? null : active;
        } else {
            settle.current();
        }
    }, [asking]);

    // The window `focus` and the pointer press reach the ask through the one owner of the listeners (UX-P7.fix-3).
    useRowMenuFocus({
        afterFocus: () => settle.current(),
        onPress: () => {
            kept.current = null;
        },
    });
}
