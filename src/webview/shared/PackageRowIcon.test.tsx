import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PackageRowIcon } from './PackageRowIcon';

const ICON = 'data:image/png;base64,AAAA';

describe('PackageRowIcon (DS-ICON-3, UX-P7.4d)', () => {
    it('shows a package\'s own data: icon as an img with that src, and no tile', () => {
        const { container } = render(<PackageRowIcon iconUrl={ICON} />);
        const images = container.querySelectorAll('img');
        expect(images).toHaveLength(1);
        expect(images[0].getAttribute('src')).toBe(ICON);
        expect(images[0].getAttribute('alt')).toBe('');
        expect(container.querySelector('.nuiget-row-icon-tile')).toBeNull();
    });

    it.each([
        ['no icon', undefined],
        ['an empty icon', ''],
        ['a URL the CSP blocks', 'https://api.nuget.org/v3-flatcontainer/serilog/3.1.1/icon'],
    ])('shows the package codicon on the tile for %s, and no img', (_label, iconUrl) => {
        const { container } = render(<PackageRowIcon iconUrl={iconUrl} />);
        expect(container.querySelector('img')).toBeNull();
        expect(container.children).toHaveLength(1);
        const tile = container.firstElementChild as HTMLElement;
        expect(tile.classList.contains('nuiget-row-icon-tile')).toBe(true);
        expect(tile.children).toHaveLength(1);
        expect(tile.querySelectorAll('svg[data-codicon="package"]')).toHaveLength(1);
        // Decoration inside an aria-hidden slot: no name, no title, nothing focusable.
        expect(tile.querySelector('title')).toBeNull();
        expect(tile.textContent).toBe('');
        expect(tile.getAttribute('tabindex')).toBeNull();
        expect(tile.getAttribute('style')).toBeNull();
    });
});
