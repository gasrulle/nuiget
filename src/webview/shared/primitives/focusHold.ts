import { useState } from 'react';
import type React from 'react';

export interface FocusHold<E extends HTMLElement> {
    /** True while the element holds the focus, a window blur included: a disabled control then stays focusable (A6). */
    held: boolean;
    onFocus: () => void;
    onBlur: (event: React.FocusEvent<E>) => void;
}

/**
 * UX-P5.fix-20 (design-advisor opening ruling DO 2): whether a control holds the focus. A blur that leaves the element the
 * document's active element (the window lost the focus) keeps the hold; a focus move inside the document releases it.
 * Chromium drops the focus to `<body>` when a focused control turns `disabled`, so `Button` and `Checkbox` read this to stay
 * `aria-disabled` until the focus leaves. A workbench modal does not always count as a window blur here: VS Code's central
 * change modal first moved the focus to `<body>` inside the document and only then blurred the window (UX-P6.fix-7's recorder,
 * its entries 953 and 954), so the hold is released then and `useCentralChangeFocus` gives the control back (UX-P7.3). No
 * effect, no timer and no `focus()` call.
 */
export function useFocusHold<E extends HTMLElement>(): FocusHold<E> {
    const [held, setHeld] = useState(false);
    return {
        held,
        onFocus: () => setHeld(true),
        onBlur: event => setHeld(event.currentTarget.ownerDocument.activeElement === event.currentTarget),
    };
}
