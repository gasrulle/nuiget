import { act, renderHook } from '@testing-library/react';
import type React from 'react';
import { describe, expect, it } from 'vitest';
import { resourceKeys, type PackageSourceMapping, type SessionSnapshot } from '../../../../protocol';
import { createFakeHost, type FakeHost } from '../../../shared/bus/testSupport';
import { StoreProvider } from '../../../shared/store/StoreProvider';
import { useSourceMapping } from './useSourceMapping';

const A = '/w/App/App.csproj';
const B = '/w/Lib/Lib.csproj';
const FEED = 'https://feed.example/v3/index.json';
const snapshot = (rev: number, selectedProject = A): SessionSnapshot => ({ rev, selectedProject, selectedSource: 'all', includePrerelease: false, restoreEnabled: true, origin: 'host' });
const MAPPED: PackageSourceMapping = { mapped: true, pattern: 'Polly*', sources: [{ name: 'feed', url: FEED }] };
const PLAIN: PackageSourceMapping = { mapped: true, sources: [{ name: 'feed', url: FEED }] };

const hostSays = (say: () => void): Promise<void> => act(async () => {
    say();
    await Promise.resolve();
});

/** The hook under the store; it is handed its package once the session is committed on project A, as the pane and the picker are. */
async function mountReady(initial: { packageId: string | undefined; projectPaths?: readonly string[] }) {
    const host: FakeHost = createFakeHost();
    const wrapper = ({ children }: { children: React.ReactNode }): React.JSX.Element => <StoreProvider bus={host.bus}>{children}</StoreProvider>;
    const hook = renderHook(({ packageId, projectPaths }: { packageId: string | undefined; projectPaths?: readonly string[] }) => useSourceMapping(packageId, projectPaths), { wrapper, initialProps: { packageId: undefined } as typeof initial });
    await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
    hook.rerender(initial);
    return { host, hook, asks: () => host.requests('package/sourceMapping') };
}

describe('useSourceMapping (UX-P5.10b)', () => {
    it('asks again on a sources invalidation and keeps the shown answer until the new one arrives', async () => {
        const { host, hook, asks } = await mountReady({ packageId: 'Polly' });
        expect(asks().map(request => request.payload)).toEqual([{ packageId: 'Polly' }]);
        await hostSays(() => host.respond(asks()[0], { mapping: MAPPED }));
        expect(hook.result.current.get('')).toEqual(MAPPED);
        // The scope `sources` asks again, as a listed `sources:` key does; another invalidation does not.
        await hostSays(() => host.event('resources/invalidated', { scope: { kind: 'sources' }, reason: 'source-changed', generation: 5, keys: [] }));
        expect(asks()).toHaveLength(2);
        await hostSays(() => host.invalidate([[resourceKeys.installed(A), 2]]));
        expect(asks()).toHaveLength(2);
        expect(hook.result.current.get('')).toEqual(MAPPED);
        await hostSays(() => host.respond(asks()[1], { mapping: PLAIN }));
        expect(hook.result.current.get('')).toEqual(PLAIN);
    });

    it('a rejected ask leaves no entry: unknown, never not mapped', async () => {
        const { host, hook, asks } = await mountReady({ packageId: 'Polly' });
        await hostSays(() => host.respond(asks()[0], { mapping: MAPPED }));
        await hostSays(() => host.invalidate([[resourceKeys.sources('/w/App'), 2]]));
        await hostSays(() => host.fail(asks()[1], 'failed', 'the config could not be read'));
        expect(hook.result.current.has('')).toBe(false);
        expect(hook.result.current.size).toBe(0);
    });

    it('a shown answer survives a growing target list, and each target is asked with its own projectPath', async () => {
        const { host, hook, asks } = await mountReady({ packageId: 'Polly', projectPaths: [A] });
        expect(asks().map(request => request.payload)).toEqual([{ packageId: 'Polly', projectPath: A }]);
        await hostSays(() => host.respond(asks()[0], { mapping: MAPPED }));
        expect(hook.result.current.get(A)).toEqual(MAPPED);
        hook.rerender({ packageId: 'Polly', projectPaths: [A, B] });
        expect(asks().slice(1).map(request => request.payload)).toEqual([{ packageId: 'Polly', projectPath: A }, { packageId: 'Polly', projectPath: B }]);
        expect(hook.result.current.get(A)).toEqual(MAPPED);
        await hostSays(() => host.respond(asks()[2], { mapping: PLAIN }));
        expect(hook.result.current.get(B)).toEqual(PLAIN);
        expect(hook.result.current.get(A)).toEqual(MAPPED);
        // Another package starts empty.
        hook.rerender({ packageId: 'Serilog', projectPaths: [A, B] });
        expect(hook.result.current.size).toBe(0);
    });

    it('asks nothing for a transitive selection or a closed picker', async () => {
        // The pane passes no id for a transitive selection, the picker none while it is closed.
        const { host, asks } = await mountReady({ packageId: undefined, projectPaths: [A, B] });
        expect(asks()).toHaveLength(0);
        await hostSays(() => host.invalidate([[resourceKeys.sources('/w/App'), 2]]));
        expect(asks()).toHaveLength(0);
    });
});
