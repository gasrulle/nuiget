import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button, type ButtonProps } from './Button';
import { expectFocusKept } from './testSupport';

describe('Button', () => {
    it('renders a primary button with the nuiget-button class and a secondary one with its modifier', () => {
        render(<><Button>Save</Button><Button variant="secondary">Cancel</Button></>);
        expect(screen.getByRole('button', { name: 'Save' }).className).toBe('nuiget-button');
        expect(screen.getByRole('button', { name: 'Cancel' }).className).toBe('nuiget-button nuiget-button--secondary');
        expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('type', 'button');
    });

    it('forwards disabled, type, title, aria-pressed and the ref; a disabled button does not fire onClick', async () => {
        const onClick = vi.fn();
        const ref = createRef<HTMLButtonElement>();
        render(<Button ref={ref} type="submit" disabled title="Why not" aria-pressed data-testid="the-button" onClick={onClick}>Add</Button>);
        const button = screen.getByTestId('the-button');
        expect(ref.current).toBe(button);
        expect(button).toBeDisabled();
        expect(button).toHaveAttribute('type', 'submit');
        expect(button).toHaveAttribute('title', 'Why not');
        expect(button).toHaveAttribute('aria-pressed', 'true');
        await userEvent.click(button);
        expect(onClick).not.toHaveBeenCalled();
    });

    it('has no className or style prop', () => {
        // @ts-expect-error A feature places a button and never styles it (ADR-010).
        const styled: ButtonProps = { children: 'B', style: {} };
        expect(styled.children).toBe('B');
        // @ts-expect-error A feature places a button and never styles it (ADR-010).
        render(<Button className="x">A</Button>);
        expect(screen.getByRole('button', { name: 'A' })).toBeInTheDocument();
    });

    it('a button with an icon keeps its label as its name and shows the glyph only in a narrow toolbar', () => {
        render(<Button icon={<span data-testid="glyph" />} data-testid="b">Select all</Button>);
        expect(screen.getByRole('button', { name: 'Select all' })).toBe(screen.getByTestId('b'));
        const icon = screen.getByTestId('glyph').parentElement as HTMLElement;
        expect(icon).toHaveClass('nuiget-button-icon');
        expect(icon).toHaveAttribute('aria-hidden', 'true');
        expect(icon.nextElementSibling).toHaveClass('nuiget-button-label');
        const css = readFileSync('src/webview/shared/primitives/primitives.css', 'utf8').replace(/\r\n/g, '\n');
        // A query rule follows the base rule it narrows: at equal specificity the later rule wins (UX-P3.fix-12).
        const base = css.search(/^\.nuiget-button-icon \{\n\s+display: none;/m);
        expect(base).toBeGreaterThanOrEqual(0);
        expect(base).toBeLessThan(css.indexOf('@container (max-width: 250px)'));
        const narrow = css.slice(css.indexOf('@container (max-width: 250px)'));
        expect(narrow).toMatch(/\.nuiget-button-icon \{\n\s+display: inline-flex;/);
        expect(narrow).toMatch(/\.nuiget-button-icon \+ \.nuiget-button-label \{[^}]*clip-path: inset\(50%\)/);
        // The tab badges leave the strip by the clip form and stay in the tab's name; never `display: none` (UX-P3.fix-13).
        expect(narrow).toMatch(/\.nuiget-tab-count,\n\s+\.nuiget-tab-badge,\n\s+\.nuiget-button-icon \+ \.nuiget-button-label \{[^}]*clip-path: inset\(50%\)/);
        expect(css).not.toMatch(/\.nuiget-tab-(count|badge)[^{]*\{[^}]*display: none/);
        // UX-P5.8 (design-advisor follow-up 2): at a pane of 300 or less a secondary button (Select All) collapses first; the rule
        // follows the base rule and the 250 query, and clips the label rather than removing it.
        const staged = css.indexOf('@container (max-width: 300px)');
        expect(staged).toBeGreaterThan(css.indexOf('@container (max-width: 250px)'));
        const secondary = css.slice(staged);
        expect(secondary).toMatch(/^@container \(max-width: 300px\) \{\n\s+\.nuiget-button--secondary \.nuiget-button-icon \{\n\s+display: inline-flex;/);
        expect(secondary).toMatch(/\.nuiget-button--secondary \.nuiget-button-label \{[^}]*clip-path: inset\(50%\)/);
        expect(secondary.slice(0, secondary.indexOf('\n}\n'))).not.toContain('display: none');
    });

    it('a button without an icon renders its children alone', () => {
        render(<Button data-testid="b">Plain</Button>);
        expect(screen.getByTestId('b').children).toHaveLength(0);
    });
    describe('a button disabled while it holds the focus keeps it (UX-P5.fix-20, A6)', () => {
        /** Disables itself on its first press, as a details primary does while its operation runs. */
        function SelfDisabling({ onClick }: { onClick: () => void }): React.JSX.Element {
            const [busy, setBusy] = useState(false);
            return <><Button data-testid="go" disabled={busy} onClick={() => { onClick(); setBusy(true); }}>Install</Button><Button data-testid="other">Other</Button></>;
        }

        it('pressed and then disabled, it keeps the focus as aria-disabled and ignores a second press', async () => {
            const onClick = vi.fn();
            render(<SelfDisabling onClick={onClick} />);
            const button = screen.getByTestId('go');
            await userEvent.click(button);
            expectFocusKept(button, 'Button pressed');
            await userEvent.click(button);
            await userEvent.keyboard('{Enter}');
            expect(onClick).toHaveBeenCalledTimes(1);
        });

        it('once the focus moves on, it is natively disabled', async () => {
            render(<SelfDisabling onClick={() => undefined} />);
            const button = screen.getByTestId('go');
            await userEvent.click(button);
            act(() => screen.getByTestId('other').focus());
            expect(button).toBeDisabled();
            expect(button).not.toHaveAttribute('aria-disabled');
        });

        it('disabled while another element holds the focus, it is natively disabled at once', () => {
            const { rerender } = render(<Button data-testid="go">Install</Button>);
            rerender(<Button data-testid="go" disabled>Install</Button>);
            expect(screen.getByTestId('go')).toBeDisabled();
            expect(screen.getByTestId('go')).not.toHaveAttribute('aria-disabled');
        });

        it('a blur without a focus move, such as the window losing the focus, keeps the hold', async () => {
            const onClick = vi.fn();
            render(<SelfDisabling onClick={onClick} />);
            const button = screen.getByTestId('go');
            await userEvent.click(button);
            fireEvent.blur(button);
            expectFocusKept(button, 'Button after a window blur');
        });

        it('the stylesheet gives the held form the disabled look in the same rule', () => {
            const stylesheet = readFileSync('src/webview/shared/primitives/primitives.css', 'utf8');
            expect(stylesheet).toMatch(/\n\.nuiget-button:disabled,\r?\n\.nuiget-button\[aria-disabled="true"\] \{/);
        });
    });
});
