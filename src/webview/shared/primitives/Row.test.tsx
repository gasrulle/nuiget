import { readFileSync } from 'node:fs';
import { fireEvent, render, screen } from '@testing-library/react';
import { axe } from 'jest-axe';
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Badge } from './Badge';
import { IconButton } from './IconButton';
import { PlusIcon, TrashIcon } from './icons';
import { Row, type RowProps } from './Row';
import { axeRuleOutcome, installFakeLayout, installStylesheet } from './testSupport';

const INLINE_STYLE = /^(--nuiget-[a-z0-9-]+: [^;]+;\s*)+$/;

/** A row where a row lives: inside a listbox. */
function renderRow(props: Partial<RowProps> = {}) {
    const row: RowProps = {
        itemId: 'Serilog', name: 'Serilog', version: '3.0.0', density: 'compact',
        index: 0, setSize: 1, active: true, selected: false, optionId: 'installed-0', offset: 48,
        ...props,
    };
    return render(<div role="listbox" aria-label="Installed packages"><Row {...row} /></div>);
}

const uninstall = (onClick?: React.MouseEventHandler<HTMLButtonElement>) => (
    <IconButton label="Uninstall Serilog" tabIndex={-1} data-testid="row-action-uninstall" onClick={onClick}><TrashIcon /></IconButton>
);

describe('Row', () => {
    let removeLayout: () => void;

    beforeEach(() => {
        removeLayout = installFakeLayout();
    });

    afterEach(() => {
        removeLayout();
    });

    it('the option is named by id and version and described by badges and status', () => {
        renderRow({ badges: <Badge label="CPM" title="Centrally managed" />, description: 'Structured logging', status: 'Updating' });
        const option = screen.getByRole('option', { name: 'Serilog 3.0.0' });
        expect(option).toHaveAccessibleDescription('Centrally managed Structured logging Updating');
        // The name is the text one sees (WCAG 2.5.3), not a label of its own.
        expect(option).not.toHaveAttribute('aria-label');
        expect(option).toHaveAttribute('aria-posinset', '1');
        expect(option).toHaveAttribute('aria-setsize', '1');
        expect(option).toHaveAttribute('aria-selected', 'false');
        expect(option).toHaveAttribute('tabindex', '0');
    });

    it('the version cell carries its title', () => {
        renderRow({ versionTitle: 'Why the version is what it is' });
        expect(screen.getByText('3.0.0')).toHaveAttribute('title', 'Why the version is what it is');
    });

    it('a row with nothing to add has no description, and an inactive row is out of the tab order', () => {
        renderRow({ active: false, selected: true });
        const option = screen.getByRole('option', { name: 'Serilog 3.0.0' });
        expect(option).not.toHaveAttribute('aria-describedby');
        expect(option).toHaveAttribute('tabindex', '-1');
        expect(option).toHaveAttribute('aria-selected', 'true');
    });

    it('the wrapper carries the menu context, with the editing items off', () => {
        renderRow({ vscodeContext: { webviewSection: 'installedRow', packageId: 'Serilog' } });
        const wrapper = screen.getByTestId('package-row-serilog');
        expect(JSON.parse(wrapper.dataset.vscodeContext ?? '{}')).toEqual({ preventDefaultContextMenuItems: true, webviewSection: 'installedRow', packageId: 'Serilog' });
    });

    it('a row without a context has no attribute', () => {
        renderRow({});
        expect(screen.getByTestId('package-row-serilog')).not.toHaveAttribute('data-vscode-context');
    });

    it('the row wrapper carries no aria attribute and no tabindex', () => {
        renderRow({ actions: uninstall(), busy: true });
        const wrapper = screen.getByTestId('package-row-serilog');
        expect(wrapper).toHaveAttribute('role', 'presentation');
        expect(wrapper).toHaveAttribute('data-index', '0');
        // Anything more would make it an owned element of the listbox that is no option (axe: aria-required-children).
        expect(wrapper.getAttributeNames().filter(name => name.startsWith('aria-') || name === 'tabindex')).toEqual([]);
    });

    it('the actions container is hidden from assistive technology and its buttons are not tabbable', () => {
        const { container } = renderRow({ actions: uninstall() });
        const actions = container.querySelector('.nuiget-row-actions');
        expect(actions).toHaveAttribute('aria-hidden', 'true');
        // Beside the option, not inside it.
        expect(actions?.parentElement).toBe(screen.getByTestId('package-row-serilog'));
        expect(screen.getByRole('option').querySelector('button, [tabindex]')).toBeNull();
        expect(screen.queryByRole('button')).toBeNull();
        expect(screen.getByTestId('row-action-uninstall')).toHaveAttribute('tabindex', '-1');
    });

    it('the actions of the current or a selected row carry the band\'s icon carrier', () => {
        const actions = (props: Partial<RowProps>): Element | null => {
            const { container, unmount } = renderRow({ actions: <button type="button" tabIndex={-1}>A</button>, ...props });
            const found = container.querySelector('.nuiget-row-actions');
            unmount();
            return found;
        };
        expect(actions({ current: true, selected: true })).toHaveClass('nuiget-row-actions--current');
        expect(actions({ selected: true })).toHaveClass('nuiget-row-actions--selected');
        expect(actions({})?.className).toBe('nuiget-row-actions');
        const remove = installStylesheet();
        const rules = [...document.styleSheets].flatMap(sheet => [...sheet.cssRules]) as CSSStyleRule[];
        for (const selector of ['.nuiget-row-actions--current', '.nuiget-row-actions--selected']) {
            expect(rules.find(entry => entry.selectorText === selector)?.style.cssText).toContain('--nuiget-icon-button-color');
        }
        remove();
    });

    it('clicking an action keeps focus on the option', () => {
        const onClick = vi.fn();
        renderRow({ actions: uninstall(onClick) });
        const button = screen.getByTestId('row-action-uninstall');
        // `false`: the default of the mousedown, which would focus the button, was prevented.
        expect(fireEvent.mouseDown(button)).toBe(false);
        expect(screen.getByRole('option')).toHaveFocus();
        fireEvent.click(button);
        expect(onClick).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('option')).toHaveFocus();
    });

    it('a busy row is aria-busy and shows a spinner instead of its actions', () => {
        const { container } = renderRow({ actions: uninstall(), busy: true, status: 'Uninstalling' });
        expect(screen.getByRole('option')).toHaveAttribute('aria-busy', 'true');
        expect(screen.getByRole('option')).toHaveAccessibleDescription('Uninstalling');
        expect(screen.getByTestId('package-row-serilog')).toHaveClass('nuiget-row--busy');
        expect(screen.queryByTestId('row-action-uninstall')).toBeNull();
        expect(container.querySelector('.nuiget-row-actions .nuiget-spinner')).not.toBeNull();
    });

    it('a click on the check mark calls onToggle and does not reach the option\'s click', async () => {
        const onToggle = vi.fn();
        const onClick = vi.fn();
        const { container } = render(<div role="listbox" aria-label="Installed packages" onClick={onClick}><Row itemId="Serilog" name="Serilog" density="compact" index={0} setSize={1} active selected={false} optionId="o" offset={0} checkable onToggle={onToggle} /></div>);
        fireEvent.click(container.querySelector('.nuiget-row-check')!);
        expect(onToggle).toHaveBeenCalledTimes(1);
        expect(onClick).not.toHaveBeenCalled();
    });

    it('in a tree the row is a treeitem with its level and its position among its siblings', () => {
        renderRow({ level: 2, posInSet: 3, setSize: 4, index: 7 });
        const item = screen.getByRole('treeitem', { hidden: true });
        expect(item).toHaveAttribute('aria-level', '2');
        expect(item).toHaveAttribute('aria-posinset', '3');
        expect(item).toHaveAttribute('aria-setsize', '4');
        expect(item.closest('[data-index]')).toHaveAttribute('data-level', '2');
    });

    it('a disabled row renders no actions', () => {
        const { container } = renderRow({ actions: uninstall(), disabled: true, status: 'Unresolved' });
        const option = screen.getByRole('option');
        expect(option).toHaveAttribute('aria-disabled', 'true');
        // Still a tab stop: one can go to it and hear why.
        expect(option).toHaveAttribute('tabindex', '0');
        expect(container.querySelector('.nuiget-row-actions')).toBeNull();
        expect(screen.queryByTestId('row-action-uninstall')).toBeNull();
    });

    it('the only inline style is the virtual offset custom property', () => {
        const { container } = renderRow({ actions: uninstall(), badges: <Badge label="2" /> });
        const styled = [...container.querySelectorAll('[style]')];
        expect(styled).toEqual([screen.getByTestId('package-row-serilog')]);
        expect(styled[0].getAttribute('style')).toBe('--nuiget-virtual-offset: 48px;');
        expect(styled[0].getAttribute('style')).toMatch(INLINE_STYLE);
    });

    it('a comfortable row shows its icon as decoration, a compact row does not show one', () => {
        const comfortable = renderRow({ density: 'comfortable', icon: <PlusIcon /> });
        expect(screen.getByTestId('package-row-serilog')).toHaveClass('nuiget-row--comfortable');
        expect(comfortable.container.querySelector('.nuiget-row-icon')).toHaveAttribute('aria-hidden', 'true');
        expect(screen.getByRole('option')).toHaveClass('nuiget-row-option--comfortable');
        comfortable.unmount();
        const compact = renderRow({ density: 'compact', icon: <PlusIcon /> });
        expect(screen.getByRole('option')).toHaveClass('nuiget-row-option--compact');
        expect(compact.container.querySelector('.nuiget-row-icon')).toBeNull();
    });

    it('the test id is the lower-cased package id', () => {
        renderRow({ itemId: 'Newtonsoft.Json', name: 'Newtonsoft.Json' });
        expect(screen.getByTestId('package-row-newtonsoft.json')).toBeInTheDocument();
    });

    it('has no axe violations', async () => {
        const { container } = renderRow({ actions: uninstall(), badges: <Badge label="CPM" title="Centrally managed" />, status: 'Updating', busy: false });
        const results = await axe(container);
        expect(results).toHaveNoViolations();
        // The rule about focus under `aria-hidden` ran: without a layout axe skips it.
        expect(axeRuleOutcome(results, 'aria-hidden-focus')).toBe('passes');
        expect(axeRuleOutcome(results, 'nested-interactive')).toBe('passes');
    });
});

describe('Row in a multi-selectable list', () => {
    let removeLayout: () => void;

    beforeEach(() => {
        removeLayout = installFakeLayout();
    });

    afterEach(() => {
        removeLayout();
    });

    it('in a multi-selectable list the option shows a decorative check mark and is aria-current when it is the current row', () => {
        const row = (props: Partial<RowProps>) => (
            <Row itemId="Serilog" name="Serilog" version="3.0.0" density="comfortable" index={0} setSize={1} active selected={false} optionId="installed-0" offset={0} checkable {...props} />
        );
        const { rerender } = render(<div role="listbox" aria-label="Installed packages" aria-multiselectable="true">{row({ selected: true, current: true })}</div>);
        const option = screen.getByRole('option', { name: 'Serilog 3.0.0' });
        expect(option).toHaveAttribute('aria-selected', 'true');
        expect(option).toHaveAttribute('aria-current', 'true');
        const mark = option.querySelector('.nuiget-row-check');
        expect(mark).toHaveAttribute('aria-hidden', 'true');
        expect(mark?.querySelector('svg')).not.toBeNull();
        // Nothing in the mark can take focus; the name stays the text.
        expect(mark?.querySelectorAll('button, input, [tabindex]')).toHaveLength(0);
        rerender(<div role="listbox" aria-label="Installed packages" aria-multiselectable="true">{row({ selected: false, current: false })}</div>);
        expect(option).toHaveAttribute('aria-selected', 'false');
        expect(option).not.toHaveAttribute('aria-current');
        expect(option.querySelector('.nuiget-row-check svg')).toBeNull();
        rerender(<div role="listbox" aria-label="Installed packages">{row({ checkable: false })}</div>);
        expect(option.querySelector('.nuiget-row-check')).toBeNull();
        // UX-P3.2: a reserved check column is an empty, aria-hidden mark that never toggles, selected or not.
        const onToggle = vi.fn();
        rerender(<div role="listbox" aria-label="Installed packages">{row({ checkable: 'reserved', selected: true, onToggle })}</div>);
        const reserved = option.querySelector('.nuiget-row-check') as HTMLElement;
        expect(reserved).toHaveClass('nuiget-row-check--reserved');
        expect(reserved).toHaveAttribute('aria-hidden', 'true');
        expect(reserved).toBeEmptyDOMElement();
        fireEvent.click(reserved);
        expect(onToggle).not.toHaveBeenCalled();
    });

    it('a row that cannot join a bulk action shows a muted check mark', async () => {
        const { container } = render(
            <div role="listbox" aria-label="Installed packages" aria-multiselectable="true">
                <Row itemId="Microsoft.NETCore.App" name="Microsoft.NETCore.App" version="8.0.0" density="comfortable" index={0} setSize={1} active selected optionId="installed-0" offset={0} checkable selectable={false} />
            </div>,
        );
        const mark = screen.getByRole('option').querySelector('.nuiget-row-check');
        expect(mark).toHaveClass('nuiget-row-check--off');
        expect(mark).toHaveAttribute('aria-hidden', 'true');
        const stylesheet = readFileSync('src/webview/shared/primitives/primitives.css', 'utf8');
        const off = /(?:^|\n)\.nuiget-row-check--off \{([^}]*)\}/.exec(stylesheet)?.[1] ?? '';
        expect(off).toContain('--nuiget-row-check-border: var(--nuiget-color-fg-disabled);');
        expect(off).not.toContain('dashed');
        for (const selector of ['aria-selected', 'aria-current']) {
            const state = new RegExp(`(?:^|\\n)\\.nuiget-row-option\\[${selector}="true"\\] \\{([^}]*)\\}`).exec(stylesheet)?.[1] ?? '';
            expect(state, selector).toContain('--nuiget-row-check-bg: var(--nuiget-color-checkbox-select-bg);');
            expect(state, selector).toContain('--nuiget-row-check-border: var(--nuiget-color-checkbox-select-border);');
        }
        // Never a mark, even when the list calls the row selected; nothing in it can take focus.
        expect(mark?.querySelector('svg')).toBeNull();
        expect(mark?.querySelectorAll('button, input, [tabindex]')).toHaveLength(0);
        const results = await axe(container);
        expect(results).toHaveNoViolations();
        expect(axeRuleOutcome(results, 'aria-hidden-focus')).toBe('passes');
    });
});

describe('Row layout (P9.2, D46)', () => {
    let removeLayout: () => void;
    let removeStylesheet: () => void;

    beforeEach(() => {
        removeLayout = installFakeLayout();
        removeStylesheet = installStylesheet();
    });

    afterEach(() => {
        removeStylesheet();
        removeLayout();
    });

    const follows = (first: Element, second: Element): boolean => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

    it('the authors span carries the class that weighs it 600 (DS-TYPE-6)', () => {
        renderRow({ density: 'comfortable', authors: 'Microsoft' });
        expect(screen.getByText('Microsoft')).toHaveClass('nuiget-row-authors');
    });

    it('a Browse row shows three lines: name and badges, the description, then version · downloads · authors', async () => {
        const { container } = renderRow({
            density: 'comfortable', meta: '2.5M downloads', authors: 'Serilog Contributors', verified: true,
            badges: <Badge label="CPM" title="Centrally managed" />, description: 'Structured logging',
        });
        const option = screen.getByRole('option', { name: 'Serilog 3.0.0' });
        const body = option.querySelector('.nuiget-row-body') as Element;
        const [first, description, third] = [...body.children];
        expect(body.children).toHaveLength(3);
        expect(first.querySelector('.nuiget-row-name')?.textContent).toBe('Serilog');
        expect(first.querySelector('.nuiget-row-badges')).not.toBeNull();
        expect(description).toHaveClass('nuiget-row-description');
        const [version, meta, authors] = ['.nuiget-row-version', '.nuiget-row-meta', '.nuiget-row-authors'].map(selector => third.querySelector(selector) as Element);
        expect(follows(version, meta) && follows(meta, authors)).toBe(true);
        expect(meta).toHaveClass('nuiget-row-sep');
        expect(authors).toHaveClass('nuiget-row-sep');
        expect(option).toHaveAccessibleDescription('Centrally managed 2.5M downloads Verified: the package id prefix is reserved by its owner Serilog Contributors Structured logging');
        // The icon column is there without an icon, so names line up.
        expect(option.querySelector('.nuiget-row-icon')).toHaveAttribute('aria-hidden', 'true');
        const results = await axe(container);
        expect(results).toHaveNoViolations();
        expect(axeRuleOutcome(results, 'aria-hidden-focus')).toBe('passes');
        expect(axeRuleOutcome(results, 'nested-interactive')).toBe('passes');
    });

    it('a comfortable row is the 72 px Extensions row: a fixed block size, border-box, no line under it', () => {
        renderRow({ density: 'comfortable', description: 'Structured logging' });
        const row = getComputedStyle(screen.getByTestId('package-row-serilog'));
        expect(row.blockSize).toBe('var(--nuiget-row-height-comfortable)');
        expect(row.boxSizing).toBe('border-box');
        expect(row.borderBottomWidth === '' || row.borderBottomWidth === '0px').toBe(true);
        expect(screen.getByRole('option')).toHaveClass('nuiget-row-option--comfortable');
    });

    it('an Installed row shows two lines: name and badges, then version · authors with the Verified mark', () => {
        renderRow({ density: 'comfortable', authors: 'Serilog Contributors', verified: true });
        const option = screen.getByRole('option', { name: 'Serilog 3.0.0' });
        const body = option.querySelector('.nuiget-row-body');
        const lines = body ? [...body.querySelectorAll(':scope > .nuiget-row-line')] : [];
        expect(lines).toHaveLength(2);
        expect(lines[1].querySelector('.nuiget-row-version')).not.toBeNull();
        expect(lines[1].querySelector('.nuiget-row-authors')).toHaveTextContent('Serilog Contributors');
        expect(lines[1].querySelector('.nuiget-row-authors')).toHaveClass('nuiget-row-sep');
        const mark = screen.getByRole('img', { name: /^Verified/, hidden: true });
        expect(mark).toHaveAttribute('data-codicon', 'verified-filled');
        expect(mark).toHaveAttribute('width', '12');
        expect(mark).toHaveClass('nuiget-verified');
        expect(option).toHaveAccessibleDescription('Verified: the package id prefix is reserved by its owner Serilog Contributors');
    });

    it('a comfortable authors part that leads with the Verified mark sets the floor\'s lead to the mark; a compact row\'s authors and an unverified part do not (DS-ROW-5, DS-ICON-4, UX-P7.fix-13)', () => {
        // jsdom resolves no var(): the declared lead is read.
        const verified = renderRow({ density: 'comfortable', version: '2.1.35', authors: 'Shay Rojansky', verified: true, status: 'Updating', busy: true });
        const authors = verified.container.querySelector('.nuiget-row-parts > .nuiget-row-authors') as HTMLElement;
        expect(authors.matches('.nuiget-row-parts > :has(> .nuiget-verified)')).toBe(true);
        expect(getComputedStyle(authors).getPropertyValue('--nuiget-row-part-lead').trim()).toBe('var(--nuiget-icon-size-sm)');
        const status = verified.container.querySelector('.nuiget-row-parts > .nuiget-row-status') as HTMLElement;
        expect(getComputedStyle(status).getPropertyValue('--nuiget-row-part-lead').trim()).toBe('');
        verified.unmount();
        const plain = renderRow({ density: 'comfortable', version: '2.1.35', authors: 'Mehdi Khalili' });
        expect(getComputedStyle(plain.container.querySelector('.nuiget-row-authors') as HTMLElement).getPropertyValue('--nuiget-row-part-lead').trim()).toBe('');
        plain.unmount();
        const compact = renderRow({ density: 'compact', authors: 'Shay Rojansky', verified: true });
        const compactAuthors = compact.container.querySelector('.nuiget-row-authors') as HTMLElement;
        expect(compactAuthors.matches('.nuiget-row-parts > :has(> .nuiget-verified)')).toBe(false);
        expect(getComputedStyle(compactAuthors).getPropertyValue('--nuiget-row-part-lead').trim()).toBe('');
    });

    it('a row with no badge gives its name the whole line: the empty badge box takes no gap (judge P2.8b)', () => {
        const stylesheet = readFileSync('src/webview/shared/primitives/primitives.css', 'utf8');
        expect(/(?:^|\n)\.nuiget-row-badges:empty \{([^}]*)\}/.exec(stylesheet)?.[1]).toContain('display: none;');
        renderRow({ density: 'comfortable', badges: <></> });
        expect(screen.getByTestId('package-row-serilog').querySelector('.nuiget-row-badges')?.childNodes).toHaveLength(0);
    });

    it('the option is the band: it paints the hover, selection and focus carriers and the comfortable actions sit over its end', () => {
        renderRow({ density: 'comfortable', actions: uninstall() });
        const stylesheet = readFileSync('src/webview/shared/primitives/primitives.css', 'utf8');
        const optionRule = /(?:^|\n)\.nuiget-row-option \{([^}]*)\}/.exec(stylesheet)?.[1] ?? '';
        expect(optionRule).toContain('background: var(--nuiget-row-band-bg, transparent);');
        // The focus layer `--nuiget-row-ring` comes first; without it the state carriers paint (DS-FOCUS-3, UX-P5.fix-10).
        expect(optionRule).toContain('outline: var(--nuiget-line-width) var(--nuiget-row-ring, var(--nuiget-row-outline-style, none) var(--nuiget-row-outline-color, transparent));');
        const actions = screen.getByTestId('package-row-serilog').querySelector('.nuiget-row-actions') as Element;
        expect(getComputedStyle(actions).position).toBe('absolute');
    });

    it('the name ellipsizes beside its badges, which keep their width', () => {
        renderRow({ density: 'comfortable', badges: <Badge label="CPM" title="Centrally managed" /> });
        const name = getComputedStyle(screen.getByRole('option').querySelector('.nuiget-row-name') as Element);
        const badges = getComputedStyle(screen.getByRole('option').querySelector('.nuiget-row-badges') as Element);
        expect(Number(name.flexShrink)).toBe(1);
        expect(name.minWidth).toBe('0px');
        expect(badges.flex === 'none' || Number(badges.flexShrink) === 0).toBe(true);
        expect(name.textOverflow).toBe('ellipsis');
    });

    it('only a part after another on its line starts with the separator', () => {
        const first = renderRow({ density: 'comfortable', version: undefined, meta: '2.5M downloads', authors: 'Ada' });
        expect(screen.getByRole('option').querySelector('.nuiget-row-meta')).not.toHaveClass('nuiget-row-sep');
        expect(screen.getByRole('option').querySelector('.nuiget-row-authors')).toHaveClass('nuiget-row-sep');
        first.unmount();
        renderRow({ density: 'comfortable', status: 'Updating' });
        expect(screen.getByRole('option').querySelector('.nuiget-row-status')).toHaveClass('nuiget-row-sep');
    });

    it('no element of the row holds a separator as its only text', () => {
        renderRow({ density: 'comfortable', meta: '2.5M downloads', authors: 'Ada', status: 'Updating', description: 'A library' });
        const row = screen.getByTestId('package-row-serilog');
        expect([...row.querySelectorAll('*')].every(element => element.textContent?.trim() !== '·')).toBe(true);
        expect(row.textContent).not.toContain('·');
    });

    it('long version never hides the name in compact density', () => {
        const version = '10.0.0-preview.7.25380.108.with.a.very.long.build.metadata.tail';
        renderRow({ density: 'compact', version, authors: 'Ada', description: 'A library' });
        const option = screen.getByRole('option', { name: `Serilog ${version}` });
        const name = option.querySelector('.nuiget-row-name') as HTMLElement;
        const shown = option.querySelector('.nuiget-row-version') as HTMLElement;
        expect(follows(name, shown)).toBe(true);
        expect(name.textContent).toBe('Serilog');
        // The version gives way first (DS-ROW-5, UX-P3.7a): its slot, the facts line, takes only the room the name leaves, at most
        // the version's width; the name grows to its content and is never capped.
        expect(getComputedStyle(name).flexGrow).toBe('0');
        expect(getComputedStyle(name).flexBasis).toBe('auto');
        expect(getComputedStyle(name).maxWidth).not.toBe('70%');
        const slot = shown.closest('.nuiget-row-facts') as HTMLElement;
        expect(getComputedStyle(slot).display).toBe('flex');
        expect(getComputedStyle(slot).flexGrow).toBe('1');
        expect(getComputedStyle(slot).flexBasis).toBe('0px');
        expect(getComputedStyle(slot).maxWidth).toBe('max-content');
        // UX-P5.fix-22: the slot cancels the body gap before it and the version carries it as a margin, so a zero-wide version pays
        // no gap of its own.
        expect(getComputedStyle(slot).marginInlineStart).toBe('calc(var(--nuiget-space-3) * -1)');
        expect(getComputedStyle(shown).marginInlineStart).toBe('var(--nuiget-space-3)');
        // UX-P5.fix-17: in the slot the version is whole, cut with its first character and ellipsis, or zero-wide, by a step on the
        // floor token and the gap the version carries (jsdom resolves no calc(): the declared value is read).
        expect(getComputedStyle(shown).minWidth).toBe('0px');
        expect(getComputedStyle(shown).maxWidth).toBe('calc((100% - var(--nuiget-row-version-floor) - var(--nuiget-space-3)) * 1000000)');
        // Authors and description are read out, not shown (D14): the visually hidden span (UX-P3.7a).
        for (const hidden of option.querySelectorAll('.nuiget-row-authors, .nuiget-row-description')) {
            expect(hidden).toHaveClass('nuiget-visually-hidden');
            expect(getComputedStyle(hidden).position).toBe('absolute');
        }
    });

    it('a comfortable row\'s separated parts share one clipped span after the version, ranked to leave meta, authors, status, each with its floor; a busy word keeps its width; a compact row has no span (DS-ROW-5, DS-STATE-6, UX-P7.fix-13)', () => {
        // jsdom resolves no var() or calc(): the declared values are read.
        const busy = renderRow({ density: 'comfortable', version: '2.1.35', meta: '2.5M downloads', authors: 'Sam Saffron', status: 'Updating', busy: true });
        const facts = busy.container.querySelector('.nuiget-row-facts') as HTMLElement;
        const parts = facts.querySelector('.nuiget-row-parts') as HTMLElement;
        // The span follows the version, holds the three parts in the document's order and carries a class only.
        expect(parts.parentElement).toBe(facts);
        expect(parts.previousElementSibling).toHaveClass('nuiget-row-version');
        expect([...parts.children].map(child => child.className.split(' ')[0])).toEqual(['nuiget-row-meta', 'nuiget-row-authors', 'nuiget-row-status']);
        expect([...parts.attributes].map(attribute => attribute.name)).toEqual(['class']);
        const span = getComputedStyle(parts);
        expect(span.display).toBe('flex');
        expect(span.flexGrow).toBe('1');
        expect(span.flexBasis).toBe('0px');
        expect(span.minWidth).toBe('0px');
        expect(span.maxWidth).toBe('max-content');
        expect(span.flexDirection).toBe('row-reverse');
        expect(span.flexWrap).toBe('wrap');
        expect(span.justifyContent).toBe('flex-end');
        expect(span.alignItems).toBe('baseline');
        expect(span.fontSize).toBe('var(--nuiget-font-size-sm)');
        expect(span.blockSize).toBe('calc(var(--nuiget-font-size-sm) * var(--nuiget-line-height))');
        expect(span.overflow).toBe('clip');
        expect(span.marginInlineStart).toBe('calc(var(--nuiget-space-3) * -1)');
        const [meta, authors, status] = [...parts.children].map(child => getComputedStyle(child));
        expect([status.order, authors.order, meta.order]).toEqual(['0', '1', '2']);
        for (const part of [meta, authors, status]) {
            expect(part.marginInlineStart).toBe('0px');
            expect(part.minInlineSize).toBe('calc(var(--nuiget-space-3) * 2 + var(--nuiget-row-part-lead, calc(var(--nuiget-space-3) * 0)) + var(--nuiget-row-version-floor))');
        }
        // The facts line no longer wraps: the span is the clip.
        expect(getComputedStyle(facts).flexWrap).not.toBe('wrap');
        // A busy word keeps its width.
        expect(status.flexGrow).toBe('0');
        expect(status.flexShrink).toBe('0');
        expect(status.flexBasis).toBe('auto');
        busy.unmount();
        // A row that is not busy: its status shares the leftover and ellipsizes down to its floor.
        const idle = renderRow({ density: 'comfortable', version: '2.1.35', authors: 'Sam Saffron', status: 'Read-only' });
        const idleStatus = getComputedStyle(idle.container.querySelector('.nuiget-row-parts > .nuiget-row-status') as HTMLElement);
        expect(idleStatus.flexGrow).toBe('1');
        expect(idleStatus.flexShrink).toBe('1');
        expect(idleStatus.flexBasis).toBe('0px');
        expect(idleStatus.maxWidth).toBe('max-content');
        expect(idleStatus.textOverflow).toBe('ellipsis');
        idle.unmount();
        // A row with no separated part renders no empty span.
        const bare = renderRow({ density: 'comfortable', version: '2.1.35' });
        expect(bare.container.querySelector('.nuiget-row-parts')).toBeNull();
        bare.unmount();
        // A busy compact row: no span, its parts direct children of the facts line, its word read out only.
        const compact = renderRow({ density: 'compact', authors: 'Sam Saffron', status: 'Uninstalling', busy: true });
        expect(compact.container.querySelector('.nuiget-row-parts')).toBeNull();
        const slot = compact.container.querySelector('.nuiget-row-facts') as HTMLElement;
        expect(compact.container.querySelector('.nuiget-row-status')?.parentElement).toBe(slot);
        expect(compact.container.querySelector('.nuiget-row-authors')?.parentElement).toBe(slot);
        expect(getComputedStyle(slot).flexGrow).toBe('1');
        expect(getComputedStyle(slot).flexBasis).toBe('0px');
        expect(getComputedStyle(slot).maxWidth).toBe('max-content');
        expect(compact.container.querySelector('.nuiget-row-status')).toHaveClass('nuiget-visually-hidden');
        // The separator's base margin stays, so a compact row's hidden spans keep today's geometry (architecture-advisor N2).
        expect(getComputedStyle(compact.container.querySelector('.nuiget-row-status') as HTMLElement).marginInlineStart).toBe('calc(var(--nuiget-space-3) * -1)');
    });

    it('a comfortable row\'s facts line is no slot: the compact step does not reach it (DS-ROW-5, UX-P5.fix-17)', () => {
        renderRow({ density: 'comfortable', version: '13.0.3', authors: 'James Newton-King' });
        const shown = screen.getByRole('option').querySelector('.nuiget-row-version') as HTMLElement;
        const line = shown.closest('.nuiget-row-facts') as HTMLElement;
        expect(getComputedStyle(line).display).toBe('flex');
        expect(getComputedStyle(line).maxWidth).not.toBe('max-content');
        expect(getComputedStyle(line).flexGrow).not.toBe('1');
        expect(getComputedStyle(shown).maxWidth).not.toContain('--nuiget-row-version-floor');
    });

    it('a comfortable row reads its meta in the description, a compact row hides it visually', () => {
        const comfortable = renderRow({ density: 'comfortable', meta: '2.5M downloads' });
        expect(screen.getByRole('option')).toHaveAccessibleDescription('2.5M downloads');
        comfortable.unmount();
        renderRow({ density: 'compact', meta: '2.5M downloads' });
        expect(getComputedStyle(screen.getByRole('option').querySelector('.nuiget-row-meta') as Element).position).toBe('absolute');
    });

    it('an update row reads old → new as text and marks the new version', () => {
        renderRow({ density: 'comfortable', nextVersion: '3.1.0' });
        const option = screen.getByRole('option', { name: 'Serilog 3.0.0 → 3.1.0' });
        expect(option.querySelector('.nuiget-row-version')).toHaveTextContent('3.0.0 → 3.1.0');
        expect(option.querySelector('.nuiget-row-version-new')).toHaveTextContent(/^3\.1\.0$/);
    });

    it('the tooltip is on the body, not on the option', () => {
        renderRow({ density: 'comfortable' });
        const option = screen.getByRole('option', { name: 'Serilog 3.0.0' });
        expect(option.querySelector('.nuiget-row-body')).toHaveAttribute('title', 'Serilog 3.0.0');
        expect(option).not.toHaveAttribute('title');
        expect(screen.getByTestId('package-row-serilog')).not.toHaveAttribute('title');
        expect(option).not.toHaveAccessibleDescription();
    });
});
