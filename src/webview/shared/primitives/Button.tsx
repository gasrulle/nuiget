import type React from 'react';
import { useFocusHold } from './focusHold';
import './primitives.css';

export interface ButtonProps {
    variant?: 'primary' | 'secondary';
    type?: 'button' | 'submit';
    disabled?: boolean;
    onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
    children: React.ReactNode;
    /** A glyph the button shows alone in a narrow bulk toolbar: at a pane of 250 px or less, a secondary button at 300 px or less (§8); the label stays the name and the text of a wide button. */
    icon?: React.ReactNode;
    title?: string;
    'aria-pressed'?: boolean;
    'aria-expanded'?: boolean;
    'aria-describedby'?: string;
    'data-testid'?: string;
    ref?: React.Ref<HTMLButtonElement>;
}

/**
 * The text button: 26 px, a 12 px label, primary or secondary (DS-HEIGHT-6). A feature places it, and never styles it. A button
 * disabled while it holds the focus stays focusable as `aria-disabled` and ignores activation until the focus leaves, then it
 * is natively `disabled` (A6, UX-P5.fix-20).
 */
export function Button({ variant = 'primary', type = 'button', children, icon, disabled, onClick, ...rest }: ButtonProps): React.JSX.Element {
    const hold = useFocusHold<HTMLButtonElement>();
    const off = disabled === true;
    return (
        <button
            type={type}
            className={variant === 'secondary' ? 'nuiget-button nuiget-button--secondary' : 'nuiget-button'}
            {...rest}
            disabled={off && !hold.held}
            aria-disabled={(off && hold.held) || undefined}
            onClick={off ? undefined : onClick}
            onFocus={hold.onFocus}
            onBlur={hold.onBlur}
        >
            {icon === undefined ? children : <><span className="nuiget-button-icon" aria-hidden="true">{icon}</span><span className="nuiget-button-label">{children}</span></>}
        </button>
    );
}
