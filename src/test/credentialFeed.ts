/**
 * A NuGet v3 feed on 127.0.0.1 that demands Basic auth on every path (UX-P7.19). It serves one package from `.nupkg`
 * files the caller packed: the service index, search, the registration index and leaves, and the flat container with
 * its version index, the `.nupkg`, the `.nuspec` (read from the package itself) and the embedded icon. A request
 * without the expected credential is answered 401 with `WWW-Authenticate: Basic`, the index included; nothing redirects.
 * The ledger records each request's path, status and whether its credential matched, never the credential itself.
 */

import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as zlib from 'node:zlib';

export interface FeedPackageVersion {
    version: string;
    /** The bytes of the packed `.nupkg`. */
    nupkg: Buffer;
}

export interface CredentialFeedOptions {
    packageId: string;
    description: string;
    authors: string;
    versions: FeedPackageVersion[];
    /** The icon file inside each package, as its nuspec's `<icon>` names it. */
    iconPath: string;
}

export interface LedgerEntry {
    method: string;
    path: string;
    status: number;
    /** The request carried the expected credential. */
    matched: boolean;
}

export interface CredentialFeed {
    /** The service index URL: the source URL a `nuget.config` names. */
    readonly indexUrl: string;
    readonly ledger: LedgerEntry[];
    /** The credential the feed accepts from now on. */
    expect(username: string, password: string): void;
    close(): Promise<void>;
}

/** One entry of a zip archive (a `.nupkg`), read through its central directory. Stored and deflated entries only. */
export function readZipEntry(archive: Buffer, name: string): Buffer | undefined {
    const endOfDirectory = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (endOfDirectory < 0) {
        return undefined;
    }
    const count = archive.readUInt16LE(endOfDirectory + 10);
    let offset = archive.readUInt32LE(endOfDirectory + 16);
    for (let index = 0; index < count; index++) {
        const method = archive.readUInt16LE(offset + 10);
        const compressedSize = archive.readUInt32LE(offset + 20);
        const nameLength = archive.readUInt16LE(offset + 28);
        const extraLength = archive.readUInt16LE(offset + 30);
        const commentLength = archive.readUInt16LE(offset + 32);
        const localHeader = archive.readUInt32LE(offset + 42);
        const entryName = archive.toString('utf8', offset + 46, offset + 46 + nameLength);
        if (entryName.toLowerCase() === name.toLowerCase()) {
            const dataStart = localHeader + 30 + archive.readUInt16LE(localHeader + 26) + archive.readUInt16LE(localHeader + 28);
            const data = archive.subarray(dataStart, dataStart + compressedSize);
            return method === 0 ? Buffer.from(data) : zlib.inflateRawSync(data);
        }
        offset += 46 + nameLength + extraLength + commentLength;
    }
    return undefined;
}

/** Starts the feed on an ephemeral port of 127.0.0.1, HTTP/1.1. */
export async function startCredentialFeed(options: CredentialFeedOptions): Promise<CredentialFeed> {
    const ledger: LedgerEntry[] = [];
    let expected: string | undefined;
    const lowerId = options.packageId.toLowerCase();
    const versions = options.versions.map(entry => ({
        ...entry,
        nuspec: readZipEntry(entry.nupkg, `${options.packageId}.nuspec`),
        icon: readZipEntry(entry.nupkg, options.iconPath),
    }));
    let base = '';

    const catalogEntry = (version: string) => ({
        '@id': `${base}/registration/${lowerId}/${version}.json#catalogEntry`,
        '@type': 'PackageDetails',
        id: options.packageId,
        version,
        description: options.description,
        authors: options.authors,
        listed: true,
        published: '2026-12-20T00:00:00+00:00',
        dependencyGroups: [],
        packageContent: `${base}/flat/${lowerId}/${version}/${lowerId}.${version}.nupkg`,
    });
    const leaf = (version: string) => ({
        '@id': `${base}/registration/${lowerId}/${version}.json`,
        '@type': 'Package',
        catalogEntry: catalogEntry(version),
        listed: true,
        published: '2026-12-20T00:00:00+00:00',
        packageContent: `${base}/flat/${lowerId}/${version}/${lowerId}.${version}.nupkg`,
        registration: `${base}/registration/${lowerId}/index.json`,
    });
    const newest = versions.at(-1)!.version;

    /** The body of a GET to `path`, or `undefined` for a path the feed does not serve. */
    const route = (path: string, query: URLSearchParams): { type: string; body: Buffer } | undefined => {
        const jsonBody = (value: unknown) => ({ type: 'application/json', body: Buffer.from(JSON.stringify(value)) });
        if (path === '/v3/index.json') {
            return jsonBody({
                version: '3.0.0',
                resources: [
                    { '@id': `${base}/query`, '@type': 'SearchQueryService' },
                    { '@id': `${base}/registration/`, '@type': 'RegistrationsBaseUrl/3.6.0' },
                    { '@id': `${base}/flat/`, '@type': 'PackageBaseAddress/3.0.0' },
                ],
            });
        }
        if (path === '/query') {
            const q = (query.get('q') ?? '').toLowerCase().replace(/^packageid:/, '');
            const hit = q === '' || lowerId.includes(q);
            return jsonBody({
                totalHits: hit ? 1 : 0,
                data: hit ? [{
                    '@id': `${base}/registration/${lowerId}/index.json`,
                    '@type': 'Package',
                    registration: `${base}/registration/${lowerId}/index.json`,
                    id: options.packageId,
                    version: newest,
                    description: options.description,
                    authors: [options.authors],
                    totalDownloads: 42,
                    verified: false,
                    versions: versions.map(entry => ({ version: entry.version, downloads: 21, '@id': `${base}/registration/${lowerId}/${entry.version}.json` })),
                }] : [],
            });
        }
        if (path === `/registration/${lowerId}/index.json`) {
            return jsonBody({
                count: 1,
                items: [{
                    '@id': `${base}/registration/${lowerId}/index.json#page/${versions[0].version}/${newest}`,
                    count: versions.length,
                    lower: versions[0].version,
                    upper: newest,
                    items: versions.map(entry => leaf(entry.version)),
                }],
            });
        }
        if (path === `/flat/${lowerId}/index.json`) {
            return jsonBody({ versions: versions.map(entry => entry.version) });
        }
        for (const entry of versions) {
            if (path === `/registration/${lowerId}/${entry.version}.json`) {
                return jsonBody(leaf(entry.version));
            }
            const folder = `/flat/${lowerId}/${entry.version}`;
            if (path === `${folder}/${lowerId}.${entry.version}.nupkg`) {
                return { type: 'application/octet-stream', body: entry.nupkg };
            }
            if (path === `${folder}/${lowerId}.nuspec` && entry.nuspec) {
                return { type: 'application/xml', body: entry.nuspec };
            }
            if (path === `${folder}/icon` && entry.icon) {
                return { type: 'image/png', body: entry.icon };
            }
        }
        return undefined;
    };

    const server = http.createServer((request, response) => {
        const url = new URL(request.url ?? '/', base);
        const matched = expected !== undefined && request.headers.authorization === expected;
        const answer = (status: number, headers: Record<string, string>, body?: Buffer) => {
            ledger.push({ method: request.method ?? '', path: url.pathname, status, matched });
            response.writeHead(status, headers);
            response.end(request.method === 'HEAD' ? undefined : body);
        };
        if (!matched) {
            answer(401, { 'WWW-Authenticate': 'Basic realm="nuiget-credential-feed"', 'Content-Type': 'text/plain' }, Buffer.from('Unauthorized'));
            return;
        }
        const routed = request.method === 'GET' || request.method === 'HEAD' ? route(url.pathname, url.searchParams) : undefined;
        if (routed === undefined) {
            answer(404, { 'Content-Type': 'text/plain' }, Buffer.from('Not found'));
            return;
        }
        answer(200, { 'Content-Type': routed.type, 'Content-Length': String(routed.body.length) }, routed.body);
    });
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => resolve());
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    return {
        indexUrl: `${base}/v3/index.json`,
        ledger,
        expect(username, password) {
            expected = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
        },
        close: () => new Promise<void>(resolve => {
            server.closeAllConnections();
            server.close(() => resolve());
        }),
    };
}
