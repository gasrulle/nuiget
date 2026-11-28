import type React from 'react';
import { useFocusHold } from './focusHold';
import { CheckIcon } from './icons';
import './primitives.css';

export interface CheckboxProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
    disabled?: boolean;
    id?: string;
    'aria-label'?: string;
    /** The ids of the text that describes the box, such as a source's URL and file (UX-P3.6). */
    'aria-describedby'?: string;
    'data-testid'?: string;
}

/**
 * The workbench's 18 px check box (DS-HEIGHT-9): a native input in the check-box colours, so its role, keys and label stay
 * the browser's; the label is the caller's, a wrapping `<label>` or `htmlFor`. The glyph is rendered when checked. A box
 * disabled while it holds the focus stays focusable as `aria-disabled` and ignores a toggle until the focus leaves, then it is
 * natively `disabled` (A6, UX-P5.fix-20).
 */
export function Checkbox({ checked, onChange, disabled, ...rest }: CheckboxProps): React.JSX.Element {
    const hold = useFocusHold<HTMLInputElement>();
    const off = disabled === true;
    return (
        <span className="nuiget-checkbox">
            <input
                type="checkbox"
                className="nuiget-checkbox-input"
                checked={checked}
                onChange={event => {
                    if (!off) {
                        onChange(event.target.checked);
                    }
                }}
                {...rest}
                disabled={off && !hold.held}
                aria-disabled={(off && hold.held) || undefined}
                onFocus={hold.onFocus}
                onBlur={hold.onBlur}
            />
            {checked ? <span className="nuiget-checkbox-mark" aria-hidden="true"><CheckIcon size={16} /></span> : null}
        </span>
    );
}
