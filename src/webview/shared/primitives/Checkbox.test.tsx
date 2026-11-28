import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { readFileSync } from 'node:fs';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Checkbox } from './Checkbox';
import { axeRuleOutcome, expectFocusKept } from './testSupport';

describe('Checkbox', () => {
    it('is a native check box: role, name from its label, checked and disabled state, Space toggles it', async () => {
        const onChange = vi.fn();
        const { container, rerender } = render(<label>Restore <Checkbox checked={false} onChange={onChange} /></label>);
        const box = screen.getByRole('checkbox', { name: 'Restore' });
        expect(box).not.toBeChecked();
        box.focus();
        await userEvent.keyboard(' ');
        expect(onChange).toHaveBeenCalledWith(true);
        const results = await axe(container);
        expect(results).toHaveNoViolations();
        expect(axeRuleOutcome(results, 'label')).toBe('passes');
        rerender(<label>Restore <Checkbox checked disabled onChange={onChange} /></label>);
        expect(box).toBeChecked();
        // UX-P5.fix-20: the box pressed with Space holds the focus, so it is disabled as aria-disabled until the focus leaves.
        expectFocusKept(box, 'Checkbox disabled after Space');
        act(() => box.blur());
        expect(box).toBeDisabled();
    });

    it('shows the glyph only when checked and the glyph is hidden from assistive technology', () => {
        const { container, rerender } = render(<Checkbox aria-label="Restore" checked={false} onChange={() => undefined} />);
        expect(container.querySelector('.nuiget-checkbox-mark')).toBeNull();
        rerender(<Checkbox aria-label="Restore" checked onChange={() => undefined} />);
        expect(container.querySelector('.nuiget-checkbox-mark')).toHaveAttribute('aria-hidden', 'true');
    });

    it('the glyph colour and the box come from the stylesheet', () => {
        const stylesheet = readFileSync('src/webview/shared/primitives/primitives.css', 'utf8');
        const input = /(?:^|\n)\.nuiget-checkbox-input \{([^}]*)\}/.exec(stylesheet)?.[1] ?? '';
        expect(input).toContain('appearance: none;');
        expect(input).toContain('background: var(--nuiget-color-checkbox-bg);');
        const mark = /(?:^|\n)\.nuiget-checkbox-mark \{([^}]*)\}/.exec(stylesheet)?.[1] ?? '';
        expect(mark).toContain('color: var(--nuiget-color-checkbox-fg);');
    });

    it('carries an accessible description', async () => {
        const { container } = render(<div><Checkbox checked={false} onChange={() => undefined} aria-label="nuget.org" aria-describedby="u f" /><span id="u">https://api.nuget.org/v3/index.json</span><span id="f">Workspace: dense-workspace</span></div>);
        expect(screen.getByRole('checkbox', { name: 'nuget.org' })).toHaveAccessibleDescription('https://api.nuget.org/v3/index.json Workspace: dense-workspace');
        const results = await axe(container);
        expect(axeRuleOutcome(results, 'aria-valid-attr-value')).toBe('passes');
    });
    describe('a check box disabled while it holds the focus keeps it (UX-P5.fix-20, A6)', () => {
        /** Disables itself on its first toggle, as a source row's box does while its write runs. */
        function SelfDisabling({ onChange }: { onChange: (checked: boolean) => void }): React.JSX.Element {
            const [busy, setBusy] = useState(false);
            return <><Checkbox aria-label="nuget.org" data-testid="box" checked={false} disabled={busy} onChange={checked => { onChange(checked); setBusy(true); }} /><button type="button">Other</button></>;
        }

        it('toggled and then disabled, it keeps the focus as aria-disabled and ignores a second toggle', async () => {
            const onChange = vi.fn();
            render(<SelfDisabling onChange={onChange} />);
            const box = screen.getByTestId('box');
            await userEvent.click(box);
            expectFocusKept(box, 'Checkbox toggled');
            await userEvent.click(box);
            await userEvent.keyboard(' ');
            expect(onChange).toHaveBeenCalledTimes(1);
            expect(box).not.toBeChecked();
        });

        it('once the focus moves on, it is natively disabled', async () => {
            render(<SelfDisabling onChange={() => undefined} />);
            const box = screen.getByTestId('box');
            await userEvent.click(box);
            act(() => screen.getByRole('button', { name: 'Other' }).focus());
            expect(box).toBeDisabled();
            expect(box).not.toHaveAttribute('aria-disabled');
        });

        it('disabled while another element holds the focus, it is natively disabled at once', () => {
            const { rerender } = render(<Checkbox aria-label="nuget.org" data-testid="box" checked={false} onChange={() => undefined} />);
            rerender(<Checkbox aria-label="nuget.org" data-testid="box" checked={false} disabled onChange={() => undefined} />);
            expect(screen.getByTestId('box')).toBeDisabled();
            expect(screen.getByTestId('box')).not.toHaveAttribute('aria-disabled');
        });

        it('a blur without a focus move, such as the window losing the focus, keeps the hold', async () => {
            render(<SelfDisabling onChange={() => undefined} />);
            const box = screen.getByTestId('box');
            await userEvent.click(box);
            fireEvent.blur(box);
            expectFocusKept(box, 'Checkbox after a window blur');
        });

        it('the stylesheet gives the held form the disabled look, the box and a dialog option\'s label, in the same rules', () => {
            const stylesheet = readFileSync('src/webview/shared/primitives/primitives.css', 'utf8');
            expect(stylesheet).toMatch(/\n\.nuiget-checkbox-input:disabled,\r?\n\.nuiget-checkbox-input\[aria-disabled="true"\] \{/);
            // Design-advisor follow-up 1, DO 5: one prelude, so the soft form cannot drop out of the label rule silently.
            expect(stylesheet).toContain('\n.nuiget-dialog-option:has(:disabled, [aria-disabled="true"]) {');
        });
    });
});
