import { useEffect, useLayoutEffect, useRef } from 'react';
import { restoreFocus } from '../../../shared/primitives/layers';

/** No element holds the focus: `<body>`, `<html>` or none. */
const nowhere = (active: Element | null): boolean => active === null || active === document.body || active === document.documentElement;

/**
 * Hands the focus back to the control that started a central ask once VS Code's modal is gone (UX-P6.fix-7, A6; DECISIONS
 * 2026-12-01 "Central change confirmation"; architecture-advisor and design-advisor follow-up 1 of 2026-12-04). The webview loses
 * its focused element to `<body>` when the workbench's modal takes the focus, and nothing returns it; the control stays in the
 * document, so `useLeaveFocus` never owes a move. The control active when `asking` turns true is kept; once the ask has ended
 * and the document has the focus, in either order, with the focus nowhere, `restoreFocus` gives it back: the control, else the
 * nearest list's active row (a natively disabled button after a confirmed change), never `<body>`. Dropped when the focus lands
 * elsewhere first or on a pointer press. No timer, retry or observer, and no `focus()` while the ask is open or the document
 * lacks the focus (UX-P3.8).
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
        const onFocus = (): void => settle.current();
        const onPointerDown = (): void => {
            kept.current = null;
        };
        window.addEventListener('focus', onFocus);
        document.addEventListener('pointerdown', onPointerDown, true);
        return () => {
            window.removeEventListener('focus', onFocus);
            document.removeEventListener('pointerdown', onPointerDown, true);
        };
    }, []);
}
