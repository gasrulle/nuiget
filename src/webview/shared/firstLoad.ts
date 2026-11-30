import { useEffect, useRef } from 'react';

// The words of a first load in either webview: the name of its progress bar and the sentence of the live region, one
// constant for both (a11y-first-load-announced; the main panel UX-P4.6, the sidebar's panes UX-P4.fix-9, Browse UX-P5.9b).
export const LOADING_INSTALLED = 'Loading installed packages';
export const LOADING_UPDATES = 'Loading updates';
export const LOADING_DETAILS = 'Loading details';
export const LOADING_README = 'Loading the README';
export const SEARCHING = 'Searching';

/**
 * Says "Searching" when a Browse search starts with no answer shown for its text: the bar alone, or the last text's rows kept
 * (UX-P5.9b, MB19). A same-text re-ask ("Searching again") says nothing; the same text searched after a clear, an emptied box
 * or a failure is said again, since the search stopped in between.
 */
export function useSearchingAnnouncement(announce: (message: string) => void, query: string, searching: boolean): void {
    const said = useRef<string | null>(null);
    useEffect(() => {
        if (!searching) {
            said.current = null;
        } else if (said.current !== query) {
            said.current = query;
            announce(SEARCHING);
        }
    }, [announce, query, searching]);
}

/**
 * Says `text` through the live region when a first load of `key` starts: nothing is shown for the key yet. A
 * revalidation and an answer the store already holds are no first load and say nothing. The key last said is kept, so
 * an effect that runs again (StrictMode, a new `announce`) never says it twice; another key is said again. A `null`
 * key, before the selection is known, says nothing.
 */
export function useFirstLoadAnnouncement(announce: (message: string) => void, text: string, key: string | null, firstLoad: boolean): void {
    const said = useRef<string | null>(null);
    useEffect(() => {
        if (firstLoad && key !== null && said.current !== key) {
            said.current = key;
            announce(text);
        }
    }, [announce, text, key, firstLoad]);
}
