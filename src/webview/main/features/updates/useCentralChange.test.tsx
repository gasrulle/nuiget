import { act, renderHook } from '@testing-library/react';
import type React from 'react';
import { describe, expect, it } from 'vitest';
import type { SessionSnapshot } from '../../../../protocol';
import { createFakeHost, type FakeHost } from '../../../shared/bus/testSupport';
import { StoreProvider } from '../../../shared/store/StoreProvider';
import { useCentralChange, type CentralUpdateRequest } from './useCentralChange';

const A = '/w/App/App.csproj';
const B = '/w/Lib/Lib.csproj';
const FEED = 'https://feed.example/v3/index.json';
const snapshot = (rev: number, selectedProject = A): SessionSnapshot => ({ rev, selectedProject, selectedSource: 'all', includePrerelease: false, restoreEnabled: true, origin: 'host' });
const UPDATE: CentralUpdateRequest = { kind: 'update', projectPath: A, packageId: 'Newtonsoft.Json', fromVersion: '13.0.1', toVersion: '13.0.3', sourceUrl: FEED };
const INSTALL: CentralUpdateRequest = { kind: 'install', projectPath: A, packageId: 'Polly', fromVersion: '8.0.0', toVersion: '8.4.2', sourceUrl: FEED };

const hostSays = (say: () => void): Promise<void> => act(async () => {
    say();
    await Promise.resolve();
});

/** The hook under the store, its session committed on project A. */
async function mountReady() {
    const host: FakeHost = createFakeHost();
    const said: string[] = [];
    const wrapper = ({ children }: { children: React.ReactNode }): React.JSX.Element => <StoreProvider bus={host.bus}>{children}</StoreProvider>;
    const hook = renderHook(() => useCentralChange(message => said.push(message)), { wrapper });
    await hostSays(() => host.respond(host.requests('session/get')[0], snapshot(1)));
    return { host, hook, said };
}

describe('useCentralChange (UX-P5.11b: VS Code confirms through cpm/confirm)', () => {
    const confirms = (host: FakeHost) => host.requests('cpm/confirm');

    it('ask sends cpm/confirm, and confirmed true runs ops/update for an update and ops/install for an install, each with the request\'s version', async () => {
        const { host, hook, said } = await mountReady();
        expect(hook.result.current.asking).toBe(false);

        act(() => { hook.result.current.ask(UPDATE); });
        expect(confirms(host).map(request => request.payload)).toEqual([{ projectPath: A, packageId: 'Newtonsoft.Json', version: '13.0.3' }]);
        expect(hook.result.current.asking).toBe(true);
        // The row is busy from run() only: nothing is sent while VS Code asks.
        expect(host.requests('ops/update')).toHaveLength(0);
        await hostSays(() => host.respond(confirms(host)[0], { confirmed: true }));
        expect(hook.result.current.asking).toBe(false);
        expect(host.requests('ops/update').map(request => request.payload)).toEqual([{ projectPath: A, packageId: 'Newtonsoft.Json', version: '13.0.3', sourceUrl: FEED }]);
        expect(host.requests('ops/install')).toHaveLength(0);

        act(() => { hook.result.current.ask(INSTALL); });
        await hostSays(() => host.respond(confirms(host)[1], { confirmed: true }));
        expect(host.requests('ops/install').map(request => request.payload)).toEqual([{ projectPath: A, packageId: 'Polly', version: '8.4.2', sourceUrl: FEED }]);
        expect(host.requests('ops/update')).toHaveLength(1);

        // A request that got no answer is said in the live region, in the words of its kind.
        await hostSays(() => host.fail(host.requests('ops/update')[0], 'failed', 'no context'));
        await hostSays(() => host.fail(host.requests('ops/install')[0], 'failed', 'no context'));
        expect(said).toEqual(['Update of Newtonsoft.Json failed: no context', 'Install of Polly failed: no context']);
    });

    it('confirmed false sends nothing and says nothing', async () => {
        const { host, hook, said } = await mountReady();
        act(() => { hook.result.current.ask(UPDATE); });
        await hostSays(() => host.respond(confirms(host)[0], { confirmed: false }));
        expect(hook.result.current.asking).toBe(false);
        expect(host.requests('ops/update')).toHaveLength(0);
        expect(host.requests('ops/install')).toHaveLength(0);
        expect(said).toEqual([]);
    });

    it('a rejected ask says the projects could not be listed and sends nothing', async () => {
        const { host, hook, said } = await mountReady();
        act(() => { hook.result.current.ask(INSTALL); });
        await hostSays(() => host.fail(confirms(host)[0], 'failed', 'the props file could not be read'));
        expect(said).toEqual(['The projects this change reaches could not be listed: the props file could not be read.']);
        expect(hook.result.current.asking).toBe(false);
        expect(host.requests('ops/install')).toHaveLength(0);
    });

    it('a change of the committed project aborts the ask, and its late answer sends nothing', async () => {
        const { host, hook, said } = await mountReady();
        act(() => { hook.result.current.ask(INSTALL); });
        // Another flag of the same project keeps it.
        await hostSays(() => host.event('session/changed', { ...snapshot(2), includePrerelease: true }));
        expect(hook.result.current.asking).toBe(true);
        expect(host.cancelled()).not.toContain(confirms(host)[0].id);
        await hostSays(() => host.event('session/changed', snapshot(3, B)));
        expect(hook.result.current.asking).toBe(false);
        expect(host.cancelled()).toContain(confirms(host)[0].id);
        await hostSays(() => host.respond(confirms(host)[0], { confirmed: true }));
        expect(host.requests('ops/install')).toHaveLength(0);
        expect(said).toEqual([]);
    });

    it('a second ask while one is open is ignored', async () => {
        const { host, hook, said } = await mountReady();
        act(() => { hook.result.current.ask(UPDATE); });
        let second: () => void = () => undefined;
        act(() => { second = hook.result.current.ask(INSTALL); });
        expect(confirms(host)).toHaveLength(1);
        // The ignored ask's cancel leaves the open one alone.
        act(() => second());
        expect(hook.result.current.asking).toBe(true);
        await hostSays(() => host.respond(confirms(host)[0], { confirmed: true }));
        expect(host.requests('ops/update')).toHaveLength(1);
        expect(host.requests('ops/install')).toHaveLength(0);
        expect(said).toEqual([]);
    });

    it('after a rejected ask the same ask is sent again', async () => {
        const { host, hook } = await mountReady();
        act(() => { hook.result.current.ask(UPDATE); });
        await hostSays(() => host.fail(confirms(host)[0], 'failed', 'timeout'));
        act(() => { hook.result.current.ask(UPDATE); });
        expect(confirms(host)).toHaveLength(2);
        expect(confirms(host)[1].payload).toEqual(confirms(host)[0].payload);
        await hostSays(() => host.respond(confirms(host)[1], { confirmed: true }));
        expect(host.requests('ops/update')).toHaveLength(1);
    });
});
