import { useCallback, useEffect, useRef } from 'react';
import { restoreFocus } from './primitives/layers';

/** No element holds the focus: `<body>`, `<html>` or none. */
export const nowhere = (active: Element | null): boolean => active === null || active === document.body || active === document.documentElement;

/** What a caller adds to the hook's own listeners: after each window `focus`, and on a pointer press in the document. */
export interface RowMenuFocusCallers {
    afterFocus?: () => void;
    onPress?: () => void;
}

/**
 * The one owner of a row's actions-menu debt, for both surfaces (A6; UX-P7.fix-1, UX-P7.fix-3; architecture-advisor and
 * design-advisor opening rulings of 2026-12-05 and 2026-12-06). A `contextmenu` whose target lies inside a row's
 * `.nuiget-row[data-vscode-context]` (a right-click, or Shift+F10 and Ctrl+Enter through `openRowMenu`) keeps that target; at every
 * window `focus` that finds the focus nowhere while the document has the focus, `restoreFocus` gives the row back (the element,
 * else the nearest list's tab stop, never `<body>`), whatever the menu's item opened and however often the workbench took the focus
 * in between. The debt survives a restore and ends on the user's next pointer press or key press in the document (capture), or at a
 * window `focus` that finds the focus on another element than the row. No timer, retry or observer, and no `focus()` while the
 * document lacks the focus (UX-P3.8).
 *
 * The hook holds the listeners of the menu debt and of the main panel's central ask (`useCentralChangeFocus`, which runs its settle
 * through `afterFocus` and drops its kept control through `onPress`). It returns a predicate, true while a debt is owed, which the
 * side bar's search box claim (SB14) reads, so that a focus gain with a debt owed gives the row and never the box, whichever window
 * `focus` listener runs first.
 */
export function useRowMenuFocus(callers: RowMenuFocusCallers = {}): () => boolean {
    const latest = useRef(callers);
    latest.current = callers;
    const menu = useRef<Element | null>(null);

    useEffect(() => {
        let restored: Element | null = null;
        const onFocus = (): void => {
            const owed = menu.current;
            const active = document.activeElement;
            if (owed !== null) {
                if (!nowhere(active)) {
                    if (active !== restored && !owed.closest('.nuiget-row')?.contains(active)) {
                        menu.current = null;
                    }
                } else if (document.hasFocus()) {
                    restoreFocus(owed);
                    restored = document.activeElement;
                }
            }
            latest.current.afterFocus?.();
        };
        const onKey = (): void => {
            menu.current = null;
        };
        const onPress = (): void => {
            latest.current.onPress?.();
            onKey();
        };
        const onMenu = (event: Event): void => {
            const target = event.target as Element;
            if (target.closest?.('.nuiget-row[data-vscode-context]')) {
                menu.current = target;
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

    return useCallback(() => menu.current !== null, []);
}
