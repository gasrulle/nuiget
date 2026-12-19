# ADR-000: Release and compatibility policy

Status: accepted · Date: 2026-10-10 · Amended: 2026-10-12 (plan item P0.9: decisions D2, D4, D9, D10, D11, D13) · Amended: 2026-10-23 (UX plan item UX-P0.5b: D25, D54; ADR-011 Decision 6) · Amended: 2026-12-05 (UX plan item UX-P7.4c: D9 for the 2.0.0 release; D20 and D41 as amended 2026-12-05) · Amended: 2026-12-19 (UX plan item UX-P7.13a: D9 for every release from 2.0.1 on) · Amended: 2026-12-19 (UX plan item UX-P7.17a: D9's tag, read-back and GitHub release by workflows)

## Context

The 1.x line accumulated incremental fixes on an architecture that was never redesigned for
two surfaces, all-projects mode, streaming and cross-panel sync (see
`docs/plans/2026-10-10-audit-and-modernization-plan.md`). The owner has stated that breaking
changes are acceptable and no backward compatibility is required.

The amendments of 2026-10-12 record owner decisions taken in
`docs/plans/2026-10-11-nuiget-2.0-execution-plan.md` (§1). That plan supersedes the execution
sections of the audit plan named above.

## Decision

- 2.0.0 is a clean break. The webview ↔ host protocol, persisted storage keys and internal module
  layout are replaced without migration shims. Legacy handlers, the `nuiget.noRestore` migration
  and compatibility aliases are deleted rather than kept.
- Persisted state moves from `nuget.*` to `nuiget.*` keys. Users re-select project/source once.
- `engines.vscode` is `^1.90.0` (raised from `^1.85.0` on 2026-10-23 by the owner's pick D54, recorded in
  ADR-011 Decision 6: one Chromium generation, `scrollbar-color` for V15); `@types/vscode` is pinned to the same
  minimum. Raising the floor further requires a concrete API need recorded in an ADR.
- **.NET SDK floor is 10 (D13).** 2.0 uses the noun-first CLI only (`dotnet package add/remove/list
  --project`); verb-first syntax and per-SDK capability detection are removed. The gate is the SDK
  that **each project resolves**, so a `global.json` pin wins over the newest installed SDK. A project
  that resolves an SDK below 10 is shown as `unsupported` with the message "requires .NET SDK 10 or
  newer" and is read-only; browsing and searching still work. .NET 8 and 9 leave Microsoft support on
  2026-11-10, before 2.0 ships.
- **Extension-host baseline is VS Code 1.90: Node 20.9 and Chromium 122 (D10, amended by D25).** The main
  program (`tsconfig.json`) type-checks against Node 20 declarations: the dev dependency `@types-host/node`
  is an npm alias of `@types/node@20.19.43`, pinned exactly, and `typeRoots` lists
  `node_modules/@types-host` before `node_modules/@types`. The alias folder is named `node` on purpose,
  so that `types: ["node"]` and every transitive `/// <reference types="node" />` resolve to it and no
  Node 24 declaration enters the main program. Tests (`tsconfig.test.json`) and tooling type-check
  against `@types/node@24`. `engines.node` in `package.json` is the development-toolchain floor and
  says nothing about the host. Known residual: the 20.19 declarations also describe APIs added in
  Node 20.10 to 20.19 (the 20.9 declarations, `@types/node@20.9.5`, predate TypeScript 5.7's generic
  typed arrays and do not compile under TypeScript 6: `Buffer` is not assignable to `Uint8Array`); the
  end-to-end run on VS Code 1.90.0 covers that gap at runtime. Bundles target `node20` and `chrome122`.
- **"All Projects" means the discovered projects grouped by workspace folder (D2).** 2.0 does not
  parse solution files.
- **The 2.0 user interface is English only (D11).** `vscode.l10n` is deferred.
- Unsupported project formats (`packages.config`, non-SDK-style) are detected and shown as
  unsupported instead of rendering an empty list.
- Install reproducibility: CI and `package:vsix` use `npm ci`.
- **Release procedure (D9).** CI builds the VSIX and uploads it as an artifact; the owner publishes it
  manually, as a pre-release first. Automated sessions and agents never publish, tag a release or
  merge the release pull request.

  **Amended 2026-12-05, for the 2.0.0 release only** (the owner's instruction of 2026-12-05, quoted in `docs/plans/STATUS-ux.md` row P7.4c; UX plan D20 and D41 as amended the same day): 2.0.0 ships as a regular release, with no pre-release first. For this release the owner delegated the release steps of `docs/release-checklist.md` to the planning session, which acts on his instruction and under his permission prompt for each command: it merges the release pull request (or the owner merges it), tags `v2.0.0` on the merged commit, publishes by dispatching `.github/workflows/publish.yml` on that tag (`vsce publish --oidc` under the Marketplace's Trusted Publishing policy for this repository; no publishing token is created) and creates the GitHub release. Implementing sessions still never publish, tag or merge: the worker opens the release pull request (UX-P7.5) and stops. A failed publish run is the owner's to resolve. The rule above stands for every later release until amended again.

  **Amended 2026-12-19, for every release from 2.0.1 on** (the owner's standing instruction for releases, quoted in `docs/plans/handoff/P7.13a.md`, and his words of 2026-12-08, 2026-12-17 and 2026-12-18, quoted in `docs/plans/STATUS-ux.md` rows P7.7, P7.11 and P7.13): every release is a regular release, with no pre-release first, and is the owner's decision (the go, the version and the date), given in the release thread that runs it. That thread, never an implementing session, follows the release steps of `docs/release-checklist.md` on the owner's word for each step, and under his permission prompt for each command where its session raises one: the version bump's pull request, branched from `main`, its merge (the owner's click, or the release thread's on his word), the tag on the merged commit, a dry run and then the real run of `.github/workflows/publish.yml` dispatched on that tag, the read-back of the published version from each store, and the GitHub release with the published VSIX and its sha256. The workflow publishes the one VSIX it built and checked to the Visual Studio Marketplace (`vsce publish --oidc` under its Trusted Publishing policy) and then, only once that step is green, to Open VSX (`ovsx publish --trusted-publishing` through its trusted publisher), each registered for this repository and that workflow file; no publishing token exists for either store, and none is created, stored or asked for. 2.0.1 and 2.0.2 ran so to the Marketplace; Open VSX joined with UX-P7.13: 2.0.2 reached it by the owner's upload at open-vsx.org, and the workflow publishes there from the release after 2.0.2 on. A red publishing run is the owner's to resolve and is never rerun by a session; when the Marketplace step is green and the Open VSX step red, the Marketplace release stands and the owner uploads that run's VSIX at open-vsx.org. The workflow changes only on the owner's request, under an architecture-advisor ruling, and the stores' trusted-publishing registrations are the owner's alone. For these releases this paragraph replaces the rule above; it stands for every later release until amended again.

  **Amended 2026-12-19, for every release after 2.0.3** (the owner's request of 2026-12-19, quoted in `docs/plans/STATUS-ux.md` row P7.17: the whole release flow in CI, with no step on his own machine): the release thread runs every release step of `docs/release-checklist.md` by dispatching workflows, on the owner's word for each step and under his permission prompt for each command where its session raises one; the go for a release, its version and its date stay his, given in that thread. After the version bump's merge and a green `CI` push run on that commit, `.github/workflows/release-tag.yml`, dispatched on `main`, creates the lightweight tag `v<version>` on `main`'s tip with its own run's `GITHUB_TOKEN` (`contents: write`), and refuses a commit that is not `main`'s tip, a CHANGELOG without the version's dated section, a commit whose `CI` push run is not green, and a version that is already tagged or not above every release tag. `.github/workflows/publish.yml` is then dispatched on that tag, a dry run and then the real run, unchanged: the same trigger, permissions, steps and trusted-publishing registrations as in the paragraph above. `.github/workflows/github-release.yml`, dispatched on `main` with the real run's id, checks that run (that workflow file, on that tag, its first attempt, both publish steps green), reads the published version back from each store (the file each store serves has the sha256 of that run's VSIX; Open VSX reports it verified and published with trusted publishing) and only then creates the GitHub release `nUIget <version>`, neither a draft nor a pre-release, with the CHANGELOG's section for that version as its body and that run's VSIX as its one asset, with its own run's `GITHUB_TOKEN` (`contents: write`). No workflow that requests an OIDC token holds a write permission, and neither of the two workflows installs a package or requests an OIDC token; no publishing token or personal access token exists, and none is created, stored or asked for. No workflow and no session moves, edits or deletes a release tag or a GitHub release. A red run of `release-tag.yml` or `github-release.yml` that stopped before its write may be dispatched again on the owner's word; one that stopped at or after its write, like every red publishing run, is the owner's to resolve and is never rerun. The three workflows change only on the owner's request, under an architecture-advisor ruling. For these releases this paragraph replaces, in the paragraph above, the steps the release thread ran by hand (the tag, the read-back from each store and the GitHub release); the rest of that paragraph stands, and this one stands for every later release until amended again.

## Consequences

- No dual-protocol period: the 2.0 webviews and host speak only the 2.0 protocol, and no shim, alias
  or legacy handler bridges 1.x messages or storage. Until the flip (D4), 1.x and 2.0 coexist in the
  tree as separate build entries (`node esbuild.mjs --v2` selects 2.0; the default selects legacy),
  a 2.0 feature never replaces a legacy route in place, and the legacy code is deleted in one step
  after both 2.0 webviews are complete (plan items P8.1 and P8.2).
- CHANGELOG 2.0.0 carries a "Breaking changes" section (storage reset, removed setting migration).
- Until that section is assembled at release, a breaking change is recorded under `## [Unreleased]`
  `### Changed` as a headline that starts with `**Breaking:**`.
- Users whose projects resolve .NET SDK 8 or 9 can browse but not modify packages in 2.0; they stay
  on 1.18.x or install SDK 10.
- A Node API newer than 20.9 fails type-checking in the main program unless it exists in the 20.19
  declarations; reviewers check such additions against the Node 20.9 documentation.
- 2.0.0 reaches every user on VS Code 1.90 or newer as a regular update, with no pre-release soak: the storage reset and the SDK 10 floor above apply to them at once; users below 1.90 keep 1.18.9. CI's `vsix-pre-release` artifact (UX-P7.2) is still built and is not published.
