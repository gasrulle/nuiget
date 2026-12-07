/**
 * A scripted NuGet V3 feed for the harness: the service index, the search service (`packageid:` lookups), the registration
 * and the flat container of `SHARED_FEED` and `PRIVATE_FEED`, answered from what a scenario `publish`es. Search rows are
 * Verified, and the flat container serves one PNG icon (`FAKE_ICON`) for every published package. While `down` is true
 * every request fails with a network error. Requests are recorded by URL. Nothing here reaches the network. A scenario may
 * deprecate a published version, and with `holdLeaves` the registration leaves wait until `leaves.release()` while the feed
 * counts them in flight (UX-P5.fix-13); without the option every leaf answers at once, as before. With `vulnerabilities` the
 * service index also lists a `VulnerabilityInfo` resource (an index of one page) whose page answers, fails or holds as
 * `vulnerabilityPage` says; without it the index is unchanged (UX-P5.fix-13). With `textQuery` the search service also answers a
 * text query with the published ids that contain the text, and with `holdIcons` the icons wait until `icons.release()`
 * (UX-P5.9a); without them a text query answers no row and every icon answers at once, as before.
 */

import type { TransportRequest, TransportResult } from '../../core/contracts';
import { fail, json, ok, type FakeHandler } from '../../core/feeds/testSupport';
import { normalizeId, sortDescending } from '../../core/versioning';

/** The icon the flat container serves: the PNG signature and nothing else, enough for a content type and a data URI. */
export const FAKE_ICON = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
export const FAKE_ICON_DATA_URI = `data:image/png;base64,${FAKE_ICON.toString('base64')}`;

const FEED_INDEX = /^(https:\/\/[^/]+)\/v3\/index\.json$/;

export interface FakeFeed {
    handler: FakeHandler;
    /** Make `versions` of `id` known to every feed; the newest is the latest. */
    publish(id: string, versions: string[]): void;
    /** While true, every request fails with a network error. */
    down: boolean;
    readonly requests: string[];
    /** Give `version` of `id` a deprecation in its registration leaf's catalog entry. */
    deprecate(id: string, version: string, reasons: string[]): void;
    /** The registration leaves in flight and their peak; `release()` answers the held ones and stops holding. */
    readonly leaves: { inFlight: number; peak: number; release(): void };
    /** How the vulnerability page answers when `vulnerabilities` is given: the advisories, a 500, or held until released. */
    vulnerabilityPage: 'answer' | 'fail' | 'hold';
    /** Answer the held vulnerability pages with the advisories. */
    releaseVulnerabilityPage(): void;
    /** The icon requests held by `holdIcons`; `release()` answers them and stops holding (UX-P5.9a). */
    readonly icons: { held: number; release(): void };
}

export interface FakeFeedOptions {
    /** Hold every registration leaf until `leaves.release()` (UX-P5.fix-13). */
    holdLeaves?: boolean;
    /** Advisories per package id for a `VulnerabilityInfo` resource on every feed (UX-P5.fix-13); absent, the feeds offer none. */
    vulnerabilities?: Record<string, Array<{ severity: number; url: string; versions: string }>>;
    /** Answer a text search query with the published ids that contain the text, Verified with authors and a description (UX-P5.9a). */
    textQuery?: boolean;
    /** Hold every icon request until `icons.release()` (UX-P5.9a). */
    holdIcons?: boolean;
}

export function createFakeFeed(options: FakeFeedOptions = {}): FakeFeed {
    const published = new Map<string, { id: string; versions: string[] }>();
    const deprecated = new Map<string, string[]>();
    let holding = options.holdLeaves === true;
    const held: Array<() => void> = [];
    const leaves = {
        inFlight: 0,
        peak: 0,
        release(): void {
            holding = false;
            for (const answer of held.splice(0)) {
                answer();
            }
        },
    };
    const heldPages: Array<() => void> = [];
    let holdingIcons = options.holdIcons === true;
    const heldIcons: Array<() => void> = [];
    const icons = {
        held: 0,
        release(): void {
            holdingIcons = false;
            for (const answer of heldIcons.splice(0)) {
                answer();
            }
        },
    };
    const feed: FakeFeed = {
        icons,
        down: false,
        requests: [],
        leaves,
        vulnerabilityPage: 'answer',
        releaseVulnerabilityPage(): void {
            for (const answer of heldPages.splice(0)) {
                answer();
            }
        },
        publish(id, versions) {
            published.set(normalizeId(id), { id, versions: [...versions] });
        },
        deprecate(id, version, reasons) {
            deprecated.set(`${normalizeId(id)}@${version.toLowerCase()}`, [...reasons]);
        },
        handler: (request: TransportRequest): TransportResult | Promise<TransportResult> => {
            feed.requests.push(request.url);
            if (feed.down) {
                return fail('network');
            }
            const url = new URL(request.url);
            const segments = url.pathname.split('/').filter(Boolean);
            const isLeaf = segments[0] === 'registration' && segments.length === 3 && segments[2] !== 'index.json';
            if (options.vulnerabilities && url.pathname === '/vulnerability/base.json' && feed.vulnerabilityPage !== 'answer') {
                return feed.vulnerabilityPage === 'fail'
                    ? fail('http-error', 500)
                    : new Promise<TransportResult>(resolve => heldPages.push(() => resolve(answer(url, request.url))));
            }
            if (holdingIcons && segments[0] === 'flat' && segments.length === 4 && segments[3] === 'icon') {
                icons.held++;
                return new Promise<TransportResult>(resolve => heldIcons.push(() => resolve(answer(url, request.url))));
            }
            if (!isLeaf || !holding) {
                return answer(url, request.url);
            }
            leaves.inFlight++;
            leaves.peak = Math.max(leaves.peak, leaves.inFlight);
            return new Promise<TransportResult>(resolve => held.push(() => {
                leaves.inFlight--;
                resolve(answer(url, request.url));
            }));
        },
    };

    const answer = (url: URL, raw: string): TransportResult => {
        const index = FEED_INDEX.exec(raw);
        if (index) {
            const base = index[1];
            return json({
                version: '3.0.0',
                resources: [
                    { '@id': `${base}/query`, '@type': 'SearchQueryService' },
                    { '@id': `${base}/registration/`, '@type': 'RegistrationsBaseUrl/3.6.0' },
                    { '@id': `${base}/flat/`, '@type': 'PackageBaseAddress/3.0.0' },
                    ...(options.vulnerabilities ? [{ '@id': `${base}/vulnerability/index.json`, '@type': 'VulnerabilityInfo/6.7.0' }] : []),
                ],
            });
        }
        if (options.vulnerabilities && url.pathname === '/vulnerability/index.json') {
            return json([{ '@name': 'base', '@id': `${url.origin}/vulnerability/base.json`, '@updated': '2026-10-01T00:00:00Z' }]);
        }
        if (options.vulnerabilities && url.pathname === '/vulnerability/base.json') {
            return json(options.vulnerabilities);
        }
        const segments = url.pathname.split('/').filter(Boolean);
        if (url.pathname === '/query') {
            const q = url.searchParams.get('q') ?? '';
            const row = (entry: { id: string; versions: string[] }) => {
                const versions = sortDescending(entry.versions);
                return { id: entry.id, version: versions[0], versions: versions.map(version => ({ version })), description: `${entry.id} package`, authors: ['Harness'], verified: true };
            };
            if (options.textQuery && q.length > 0 && !q.toLowerCase().startsWith('packageid:')) {
                return json({ data: [...published.values()].filter(entry => entry.id.toLowerCase().includes(q.toLowerCase())).map(row) });
            }
            const known = q.toLowerCase().startsWith('packageid:') ? published.get(normalizeId(q.slice('packageid:'.length))) : undefined;
            if (!known) {
                return json({ data: [] });
            }
            return json({ data: [row(known)] });
        }
        if (segments[0] === 'flat' && segments.length === 4 && segments[3] === 'icon') {
            return published.get(normalizeId(segments[1])) ? ok(FAKE_ICON, { 'content-type': 'image/png' }) : fail('http-error', 404);
        }
        if (segments[0] === 'flat' && segments.length === 3 && segments[2] === 'index.json') {
            const known = published.get(normalizeId(segments[1]));
            return known ? json({ versions: known.versions }) : fail('http-error', 404);
        }
        if (segments[0] === 'registration' && segments.length === 3) {
            const known = published.get(normalizeId(segments[1]));
            if (!known) {
                return fail('http-error', 404);
            }
            const entries = known.versions.map(version => {
                const reasons = deprecated.get(`${normalizeId(known.id)}@${version.toLowerCase()}`);
                return { catalogEntry: { id: known.id, version, description: `${known.id} package`, authors: 'Harness', ...(reasons ? { deprecation: { reasons } } : {}) } };
            });
            if (segments[2] === 'index.json') {
                return json({ items: [{ items: entries }] });
            }
            const version = segments[2].replace(/\.json$/, '');
            const leaf = entries.find(entry => entry.catalogEntry.version.toLowerCase() === version);
            return leaf ? json(leaf) : fail('http-error', 404);
        }
        return fail('http-error', 404);
    };
    return feed;
}
