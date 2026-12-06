import { describe, expect, it } from 'vitest';
import { packageIconSrc } from './packageIcon';

const ICON = 'data:image/png;base64,AAAA';

describe('packageIconSrc', () => {
    it('returns the data: URI of a package\'s own icon, and undefined for anything else', () => {
        expect(packageIconSrc(ICON)).toBe(ICON);
        expect(packageIconSrc(undefined)).toBeUndefined();
        expect(packageIconSrc('')).toBeUndefined();
        // A URL the CSP would block is no icon of its own: the row shows the fallback tile instead (UX-P7.4d).
        expect(packageIconSrc('https://api.nuget.org/v3-flatcontainer/serilog/3.1.1/icon')).toBeUndefined();
    });
});
