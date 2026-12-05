import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { openRowMenu } from '../../../shared/primitives/rowMenu';
import { expectFocusOnListTabStop } from '../../../shared/primitives/testSupport';
import { useCentralChangeFocus } from './useCentralChangeFocus';

/**
 * The Updates list with the central row (its wrapper carries the row menu's context, as `Row` renders it), the details pane's
 * button and one more control; `asking` is the central ask's state, `rowGone` takes the row out of the list (the list's tab stop moves on).
 */
function Harness({ asking, disabled = false, rowGone = false }: { asking: boolean; disabled?: boolean; rowGone?: boolean }): React.JSX.Element {
    useCentralChangeFocus(asking);
    return (
        <>
            <p data-testid="text">Text</p>
            <div role="tree" aria-label="Updates" data-testid="updates-list">
                {!rowGone && (
                    <div role="presentation" className="nuiget-row" data-vscode-context="{}" data-testid="package-row-newtonsoft.json">
                        <div role="treeitem" aria-selected="false" tabIndex={0} data-testid="row-option"><span data-testid="row-name">Newtonsoft.Json</span></div>
                    </div>
                )}
                <div role="presentation" data-testid="package-row-serilog">
                    <div role="treeitem" aria-selected="false" tabIndex={rowGone ? 0 : -1} data-testid="other-option">Serilog</div>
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

    /** A right-click on the row's name: the row takes the focus, then the `contextmenu` the webview's host reads as the menu's open. */
    const rightClick = (): void => {
        act(() => {
            screen.getByTestId('row-option').focus();
            fireEvent.contextMenu(screen.getByTestId('row-name'));
        });
    };

    it('the actions menu by a right-click: the menu\'s row at the next window focus (UX-P7.fix-1)', () => {
        render(<Harness asking={false} />);
        rightClick();
        frameLoses(hasFocus);
        frameGains(hasFocus);
        expect(screen.getByTestId('row-option')).toHaveFocus();
    });

    it('the actions menu by Shift+F10 through openRowMenu: the same row (UX-P7.fix-1)', () => {
        render(<Harness asking={false} />);
        act(() => {
            screen.getByTestId('row-option').focus();
            openRowMenu(document.activeElement);
        });
        frameLoses(hasFocus);
        frameGains(hasFocus);
        expect(screen.getByTestId('row-option')).toHaveFocus();
    });

    it('two focused moments after the menu (a picker, then the central modal): the row each time (UX-P7.fix-1)', () => {
        render(<Harness asking={false} />);
        rightClick();
        frameLoses(hasFocus);
        frameGains(hasFocus);
        expect(screen.getByTestId('row-option')).toHaveFocus();
        frameLoses(hasFocus);
        frameGains(hasFocus);
        expect(screen.getByTestId('row-option')).toHaveFocus();
    });

    it('the document without the focus: no focus() until the window\'s focus (UX-P7.fix-1)', () => {
        render(<Harness asking={false} />);
        rightClick();
        frameLoses(hasFocus);
        const focus = vi.spyOn(HTMLElement.prototype, 'focus');
        act(() => {
            window.dispatchEvent(new FocusEvent('focus'));
        });
        expect(focus).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(document.body);
        frameGains(hasFocus);
        expect(screen.getByTestId('row-option')).toHaveFocus();
    });

    it('a pointer press after the menu: nothing moves (UX-P7.fix-1)', () => {
        render(<Harness asking={false} />);
        rightClick();
        frameLoses(hasFocus);
        fireEvent.pointerDown(screen.getByTestId('text'));
        frameGains(hasFocus);
        expect(document.activeElement).toBe(document.body);
    });

    it('a key press after the menu: nothing moves (UX-P7.fix-1)', () => {
        render(<Harness asking={false} />);
        rightClick();
        frameLoses(hasFocus);
        fireEvent.keyDown(document.body, { key: 'a' });
        frameGains(hasFocus);
        expect(document.activeElement).toBe(document.body);
    });

    it('the focus on another element at the settle: nothing moves and nothing is owed after (UX-P7.fix-1)', () => {
        render(<Harness asking={false} />);
        rightClick();
        frameLoses(hasFocus);
        act(() => screen.getByTestId('elsewhere').focus());
        frameGains(hasFocus);
        expect(screen.getByTestId('elsewhere')).toHaveFocus();
        frameLoses(hasFocus);
        frameGains(hasFocus);
        expect(document.activeElement).toBe(document.body);
    });

    it('a contextmenu outside a row: nothing is owed (UX-P7.fix-1)', () => {
        render(<Harness asking={false} />);
        act(() => {
            screen.getByTestId('elsewhere').focus();
            fireEvent.contextMenu(screen.getByTestId('text'));
        });
        frameLoses(hasFocus);
        frameGains(hasFocus);
        expect(document.activeElement).toBe(document.body);
    });

    it('the menu\'s row gone before the focused moment: the list\'s tab stop, never <body> (UX-P7.fix-1)', () => {
        const { rerender } = render(<Harness asking={false} />);
        rightClick();
        frameLoses(hasFocus);
        rerender(<Harness asking={false} rowGone />);
        frameGains(hasFocus);
        expect(document.activeElement).not.toBe(document.body);
        expect(screen.getByTestId('other-option')).toHaveFocus();
    });
});
