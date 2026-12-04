import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { expectFocusOnListTabStop } from '../../../shared/primitives/testSupport';
import { useCentralChangeFocus } from './useCentralChangeFocus';

/** The Updates list with the central row, the details pane's button and one more control; `asking` is the central ask's state. */
function Harness({ asking, disabled = false }: { asking: boolean; disabled?: boolean }): React.JSX.Element {
    useCentralChangeFocus(asking);
    return (
        <>
            <p data-testid="text">Text</p>
            <div role="tree" aria-label="Updates" data-testid="updates-list">
                <div role="presentation" data-testid="package-row-newtonsoft.json">
                    <div role="treeitem" aria-selected="false" tabIndex={0} data-testid="row-option">Newtonsoft.Json</div>
                </div>
            </div>
            <div className="nuiget-main-details">
                <button type="button" data-testid="install-update-button" disabled={disabled}>Update</button>
            </div>
            <button type="button" data-testid="elsewhere">Elsewhere</button>
        </>
    );
}

/** The workbench's modal takes the focus: the webview's focused element goes to `<body>` and the document loses the focus. */
const frameLoses = (hasFocus: MockInstance<() => boolean>): void => {
    act(() => {
        (document.activeElement as HTMLElement | null)?.blur();
        hasFocus.mockReturnValue(false);
    });
};

/** The frame has the focus again: the window's `focus` event. */
const frameGains = (hasFocus: MockInstance<() => boolean>): void => {
    act(() => {
        hasFocus.mockReturnValue(true);
        window.dispatchEvent(new FocusEvent('focus'));
    });
};

describe('useCentralChangeFocus (UX-P6.fix-7)', () => {
    let hasFocus: MockInstance<() => boolean>;

    beforeEach(() => {
        hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    });

    afterEach(() => {
        cleanup();
        hasFocus.mockRestore();
        vi.restoreAllMocks();
    });

    /** Presses `testId` (it takes the focus) and opens the ask. */
    const pressAndAsk = (testId: string): ((props: { asking: boolean; disabled?: boolean }) => void) => {
        const { rerender } = render(<Harness asking={false} />);
        act(() => screen.getByTestId(testId).focus());
        rerender(<Harness asking />);
        return props => rerender(<Harness {...props} />);
    };

    it('declined, the answer before the window focus: the focus goes back to the details button once the frame has the focus', () => {
        const update = pressAndAsk('install-update-button');
        frameLoses(hasFocus);
        const focus = vi.spyOn(HTMLElement.prototype, 'focus');
        update({ asking: false });
        // The document lacks the focus: no focus() until the window's focus (UX-P3.8).
        expect(focus).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(document.body);
        frameGains(hasFocus);
        expect(screen.getByTestId('install-update-button')).toHaveFocus();
    });

    it('declined, the window focus before the answer: nothing moves while the ask is open, then the details button', () => {
        const update = pressAndAsk('install-update-button');
        frameLoses(hasFocus);
        frameGains(hasFocus);
        expect(document.activeElement).toBe(document.body);
        update({ asking: false });
        expect(screen.getByTestId('install-update-button')).toHaveFocus();
    });

    it('a preview that could not be taken (no modal, the frame keeps the focus): the button keeps it and nothing is owed', () => {
        const update = pressAndAsk('install-update-button');
        update({ asking: false });
        expect(screen.getByTestId('install-update-button')).toHaveFocus();
        // The debt was dropped at the settle (the focus was on the button): a later loss and gain move nothing.
        frameLoses(hasFocus);
        frameGains(hasFocus);
        expect(document.activeElement).toBe(document.body);
    });

    it('the row opener: the pressed row, the list\'s tab stop', () => {
        const update = pressAndAsk('row-option');
        frameLoses(hasFocus);
        update({ asking: false });
        frameGains(hasFocus);
        expectFocusOnListTabStop('updates-list');
    });

    it('confirmed, the button now disabled by the running operation: the list\'s tab stop, never <body>', () => {
        const update = pressAndAsk('install-update-button');
        frameLoses(hasFocus);
        frameGains(hasFocus);
        update({ asking: false, disabled: true });
        expectFocusOnListTabStop('updates-list');
    });

    it('a pointer press before the window focus: nothing moves', () => {
        const update = pressAndAsk('install-update-button');
        frameLoses(hasFocus);
        update({ asking: false });
        fireEvent.pointerDown(screen.getByTestId('text'));
        frameGains(hasFocus);
        expect(document.activeElement).toBe(document.body);
    });

    it('the focus already elsewhere at the settle: nothing moves', () => {
        const update = pressAndAsk('install-update-button');
        frameLoses(hasFocus);
        act(() => screen.getByTestId('elsewhere').focus());
        frameGains(hasFocus);
        update({ asking: false });
        expect(screen.getByTestId('elsewhere')).toHaveFocus();
    });

    it('nothing focused when the ask opens: nothing is owed', () => {
        const { rerender } = render(<Harness asking={false} />);
        rerender(<Harness asking />);
        const focus = vi.spyOn(HTMLElement.prototype, 'focus');
        rerender(<Harness asking={false} />);
        frameGains(hasFocus);
        expect(focus).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(document.body);
    });
});
