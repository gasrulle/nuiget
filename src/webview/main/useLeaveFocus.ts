import { useEffect, useLayoutEffect, useRef } from 'react';

/** No element holds the focus: `<body>`, `<html>` or none. */
export const nowhere = (active: Element | null): boolean => active === null || active === document.body || active === document.documentElement;

/**
 * When the element `selector` names leaves the document with the focus inside it, `move` hands the focus on, never leaving it on
 * `<body>` (A6; UX-P4.fix-16, UX-P5.fix-34). Only on a present-to-gone transition and only for focus that was last inside the
 * element and is now nowhere. A `focus()` in a webview pulls the workbench focus into its frame (UX-P3.8), so the move happens
 * only while the document has the focus; otherwise it is owed until the window's next focus, and dropped when the focus lands
 * elsewhere first or on a pointer press outside the element (which moves the focus away even where it lands on `<body>`).
 * `selector` is a constant of the caller. No timer, no retry, no observer, as `useHiddenDetailsFocus` (UX-P4.fix-6).
 */
export function useLeaveFocus(selector: string, move: () => void): void {
    const state = useRef({ inside: false, present: false, owed: false });
    const settle = useRef<() => void>(() => undefined);
    settle.current = () => {
        const current = state.current;
        if (!current.owed) {
            return;
        }
        if (document.querySelector(selector) !== null || !nowhere(document.activeElement)) {
            current.owed = false;
            return;
        }
        if (!document.hasFocus()) {
            return;
        }
        current.owed = false;
        move();
    };

    useEffect(() => {
        const onFocusIn = (event: FocusEvent): void => {
            const inside = event.target instanceof Element && event.target.closest(selector) !== null;
            state.current.inside = inside;
            if (!inside) {
                state.current.owed = false;
            }
        };
        const onPointerDown = (event: PointerEvent): void => {
            if (!(event.target instanceof Element && event.target.closest(selector) !== null)) {
                state.current.inside = false;
                state.current.owed = false;
            }
        };
        const onFocus = (): void => settle.current();
        document.addEventListener('focusin', onFocusIn);
        document.addEventListener('pointerdown', onPointerDown, true);
        window.addEventListener('focus', onFocus);
        return () => {
            document.removeEventListener('focusin', onFocusIn);
            document.removeEventListener('pointerdown', onPointerDown, true);
            window.removeEventListener('focus', onFocus);
        };
    }, [selector]);

    // After every commit: an element that was in the document and is not, with the focus last inside it and now nowhere, owes the move.
    useLayoutEffect(() => {
        const current = state.current;
        const present = document.querySelector(selector) !== null;
        if (current.present && !present && current.inside && nowhere(document.activeElement)) {
            current.owed = true;
        }
        current.present = present;
        settle.current();
    });
}
