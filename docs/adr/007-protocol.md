# ADR-007: Typed envelope protocol for webview ↔ host

Status: accepted · Date: 2026-10-10 · Amended: 2026-10-12 (plan item P1.1b: the `readme/image` request, generation on responses, naming rule for sources) · Amended: 2026-10-15 (plan item P6.4a: the cpm/preview request) · Amended: 2026-10-17 (plan item P9.9: the ui/reportError request) · Amended: 2026-11-17 (UX plan item UX-P4.1: `ui/contextMenu` removed, the config/doNotConfirmUninstall request, fields on `ui/viewPackage` and `ui/selectProject`, look and confirmation fields in `ExtensionConfig`) · Amended: 2026-12-01 (UX plan item UX-P5.10a: the package/sourceMapping request) · Amended: 2026-12-01 (UX plan item UX-P5.11a: the cpm/confirm request)

## Context

The webview edge used `{ type: string } & Record<string, any>`; the host had two partially typed
unions; the same concept had different field names per surface; some handlers never answered on
failure; legacy handlers were kept for a client that ships with its server.

The amendment of 2026-10-12 records the contract changes of plan item P1.1b and plan decisions D7 and
D13 (`docs/plans/2026-10-11-nuiget-2.0-execution-plan.md`, §1).

## Decision

- `src/protocol/` is the single contract shared by host and both webviews: `domain.ts` (types),
  `messages.ts` (`RequestMap`, `EventMap`), `envelope.ts` (request / cancel / stream / response /
  event), `guards.ts` (runtime validation both directions).
- Every request has an `id`; the host sends **exactly one** terminal response (ok or error) per
  id, optionally preceded by `stream` chunks. `WebviewHost` enforces this: handler throw → error
  response; queue rejection → `rejected` outcome; webview dispose → `disposed` error; cancel →
  `cancelled`.
- Events are uncorrelated host → webview notifications.
- Both surfaces use the same request/event types; surface-specific requests return `unsupported`
  on the wrong surface.
- A generated protocol reference (`docs/protocol.md`, produced by `scripts/gen-protocol-docs.mjs`
  from `messages.ts`) is checked in CI for drift.
- `readme/image` is the 43rd request: it fetches one README image host-side (ADR-006).
- `cpm/preview` is the 44th request: the mutator's affected-projects preview (`ProjectMutator.previewCpmImpact`) for the surfaces that show or ask it before a central change (interaction model §5). The preview carries every project that has a `central` row for the entry (`previewCpmImpact`); the asking project is among them when it has such a row, and absent when it installs the package or overrides the version; an outcome's `affectedProjects` lists the other projects restored. The edit itself still goes through `ops/update` or `ops/install`, whose gate decides.
- `ui/reportError` is the 45th request: a webview's ErrorBoundary reports a rendering error; the host logs it (redacted, each field capped) and answers `{}`; a malformed payload is coerced, never answered with an error.
- `ui/contextMenu` is removed (unsent since UX-P2.9a; the row menu is VS Code's `webview/context`, ADR-013 Decision 4) and `config/doNotConfirmUninstall` is added, so the map stays at 45 requests. It takes no payload, writes `nuiget.confirmUninstall` to false in the user settings and answers `{}`; the value reaches both surfaces as `config/changed`. A webview can turn that confirmation off and nothing else: no request writes a setting by name.
- `package/sourceMapping` is the 46th request (UX plan item UX-P5.10a): which sources a package id may come from under package source mapping, for the nuget.config chain of `projectPath`, or without it for the directory `package/versions` reads. The answer says whether a mapping is configured, the winning pattern and the enabled sources the mapping leaves; a configured mapping that leaves none is its own state and never reads as "not mapped". It is read from configuration (ADR-009 d.5), contacts no source and carries no generation. No request writes a mapping, and the `ops/*` payloads are unchanged.
- `cpm/confirm` is the 47th request (UX plan item UX-P5.11a; ADR-013 Decision 4): the host takes the preview of `cpm/preview` for the payload and asks the user in its modal, the one the actions menu shows, listing the projects the central version reaches. It answers `confirmed: true` for *Update Central Version* and, without a modal, when there is no preview; `confirmed: false` when the user dismissed the modal; an error response when the preview could not be taken. It writes nothing and submits nothing: the asking webview sends `ops/update` or `ops/install` afterwards, through its own operations route, and the `ops/*` payloads are unchanged. A cancelled or disposed request is answered as such whatever the user chose. The request is a confirmation, not an enforcement: the gate of the operation still decides.
- An ok response may carry `generation`, the generation of the resource its result was computed for
  (ADR-002). Only the ok variant of the response envelope has the field; result types and stream
  envelopes do not. A webview drops a stale result by generation and a late chunk by request id.
- Naming rule for sources. A string or string-array field that holds a source URL is `sourceUrl` /
  `sourceUrls`; a field that holds a source name is `sourceName`; a field holding `NuGetSource` or
  `{ name; url }` objects is `sources`; `SessionSnapshot.selectedSource` keeps its name because its
  value is a selection (`'all'` or a URL). Its consequences: the payloads of `package/versions`,
  `package/metadata` and `package/readme` take `sourceUrl?`, `search/query` takes `sourceUrls?`,
  and the `versions` and `metadata` builders of `resourceKeys` take `sourceUrl`.

## Consequences

- No `any` at the boundary; exhaustive switches on `type`.
- Old message names are deleted, not aliased.
