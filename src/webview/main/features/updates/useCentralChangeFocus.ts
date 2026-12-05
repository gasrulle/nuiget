import { useEffect, useLayoutEffect, useRef } from 'react';
import { restoreFocus } from '../../../shared/primitives/layers';
import { nowhere } from '../../useLeaveFocus';


/**
 * Hands the focus back after VS Code's own UI took it from the main panel (A6; DECISIONS 2026-12-01 "Central change confirmation"
 * and 2026-12-04). Two debts, settled only once the document has the focus and with the focus nowhere, through `restoreFocus`
 * (the element, else the nearest list's active row, never `<body>`); no timer, retry or observer, and no `focus()` while the
 * document lacks the focus (UX-P3.8).
 *
 * - The central ask (UX-P6.fix-7): the control active when `asking` turns true is kept, and given back once the ask has ended and
 *   the document has the focus, in either order; dropped when the focus lands elsewhere first or on a pointer press.
 * - A row's actions menu (UX-P7.fix-1; architecture-advisor and design-advisor opening rulings of 2026-12-05): a `contextmenu` on a
 *   row (a right-click, or Shift+F10 through `openRowMenu`) keeps its target; at every window `focus` with the focus nowhere the row
 *   is given back, whatever the menu's item opened (a picker, the central modal) and however often the workbench took the focus in
 *   between. The debt ends on the user's next pointer press or key press in the document, or at a window `focus` that finds the
 *   focus on another element than the row.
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

    useEffect(() => {
        let menu: Element | null = null;
        let restored: Element | null = null;
        const onFocus = (): void => {
            const active = document.activeElement;
            if (menu !== null) {
                if (!nowhere(active)) {
                    if (active !== restored && !menu.closest('.nuiget-row')?.contains(active)) {
                        menu = null;
                    }
                } else if (document.hasFocus()) {
                    restoreFocus(menu);
                    restored = document.activeElement;
                }
            }
            settle.current();
        };
        const onKey = (): void => {
            menu = null;
        };
        const onPress = (): void => {
            kept.current = null;
            onKey();
        };
        const onMenu = (event: Event): void => {
            const target = event.target as Element;
            if (target.closest?.('.nuiget-row[data-vscode-context]')) {
                menu = target;
                restored = null;
            }
        };
        window.addEventListener('focus', onFocus);
        document.addEventListener('pointerdown', onPress, true);
        document.addEventListener('keydown', onKey, true);
        document.addEventListener('contextmenu', onMenu, true);
        return () => {
            window.removeEventListener('focus', onFocus);
            document.removeEventListener('pointerdown', onPress, true);
            document.removeEventListener('keydown', onKey, true);
            document.removeEventListener('contextmenu', onMenu, true);
        };
    }, []);
}
