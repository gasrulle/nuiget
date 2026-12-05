# Release checklist — nUIget 2.0.0 pre-release

UX plan items P7.2 and P7.5 (`docs/plans/2026-10-23-nuiget-ux-execution-plan.md`), decisions D41 and D54: CI builds the
VSIX twice, as the regular package (artifact `vsix`) and as a pre-release (artifact `vsix-pre-release`); the owner merges
the release pull request, tags it and publishes by hand. Sessions and agents never publish, tag, merge or close the
release pull request, and never create or ask for a publishing token.

## Filled by the session

Filled in the release commit (P7.5), from that commit's gates and its CI run; empty until then.

| Check | Result |
|---|---|
| Version | `2.0.0` in `package.json` and `package-lock.json` (`version` and `packages[""].version`) |
| CHANGELOG | `## [2.0.0] - <date>`; `[Unreleased]` folded into it and left empty |
| Release commit | the P7.5 commit on `labs/ux`, its SHA and CI run in `docs/plans/STATUS-ux.md` (row P7.5) |
| `npx tsc --noEmit`, `npm run check-types`, `npx eslint src`, `npm run lint` | exit 0 |
| `npm test`, `npm run bench` | exit 0, with the counts |
| `npm run docs:check`, `npm run check:matrix`, `node scripts/check-changelog.mjs`, `node scripts/check-readme.mjs`, `node scripts/check-readme-images.mjs` | exit 0 |
| `node esbuild.mjs --production --analyze` | the three sizes against their ceilings |
| `npm run package:vsix`, `npm run check:vsix` | exit 0 and OK |
| CI on the release pull request | green; its `vsix` and `vsix-pre-release` artifacts listed |
| README images | every image URL pinned to the adopting commit's full SHA (`node scripts/check-readme.mjs` → 0) |
| Release pull request | `labs/ux` → `main`, its link |

## Manual checks before publishing — the only ones

Everything else is automated (`docs/plans/regression-matrix.md`) and run by CI on every push. These checks need a real
credentialed source, the real quick pick, or the real workbench's focus, which CI cannot give.

| Check | How |
|---|---|
| R166, R167, R168 (the matrix's `manual-credentials` rows) | A private feed with a clear-text `nuget.config` credential; a Windows `nuget.config` password encrypted by `dotnet nuget add source --password` (DPAPI); an Azure Artifacts feed through the credential provider plugin. For each, open a project that uses the source: search, the version list, the details, the icon and an install work with no authentication error in the nUIget output channel. |
| Show All in the actions menu's version pick (UX-P6.fix-4) | On an Installed row: the actions menu, Update to Version..., type part of a version, then Show All: the typed filter is kept and the active item is scrolled into view. jsdom and the `vscode` mock cannot show the real quick pick, and no UI test may pick (it writes); cancel the pick. |
| The focus after the central version modal, on every opener | In a workspace with Central Package Management, by keyboard: the details button, an Updates row's action, the actions menu (Shift+F10), the side bar's menu, Ctrl+Enter on an Updates row, a Browse row's install and the search box's install; each time decline the modal with Escape and note where the focus is. The main panel should land on the control or row that asked; VS Code leaves the panel's document unfocused after its own modal on about 3 of 7 CI runs (UX-P7.3 (o)), and this check says whether a user sees that. The side bar's menu path is not fixed (UX-P7.fix-1). |
| Optional: the twelve "kept: unsure if 1.x had it" `### Fixed` entries | `docs/plans/handoff/P6.6-changelog-map.md` lists them; strike any that 1.18.9 already had. Nothing to do if unsure. |

## Owner

### 1. Replace the required E2E check (first)

The `main` ruleset (id 12524593, read 2026-12-05) requires the checks `Lint`, `Build & Package`, `Test (ubuntu-latest)`,
`Test (windows-latest)`, `E2E (1.85.0)`, `E2E (stable)` and `UI`. Since the floor moved to VS Code 1.90.0 (D54) the job is
`E2E (1.90.0)`, so `E2E (1.85.0)` never reports and the release pull request cannot merge until it is replaced.
GitHub → Settings → Rules → Rulesets → `main` → Require status checks to pass: remove `E2E (1.85.0)`, add
`E2E (1.90.0)`, save.

### 2. Merge the release pull request

- `main` allows squash merges only (ruleset `main`), so the whole UX overhaul lands as one commit; it also requires
  review threads to be resolved and dismisses stale reviews on push. Keep `labs/ux` and its `labs/ux-*-done` tags.
- Branch later work from `main` after the merge, never from `labs/ux`, or its pull request shows every UX commit again.

### 3. README images stay on the adopting commit

The release pull request keeps the README's images pinned to the full SHA of the `labs/ux` commit that adopted the image
pool (D41 as amended on 2026-12-05). A squash merge puts no `labs/ux` commit on `main`, so that commit stays reachable
only through the kept `labs/ux` branch and its `labs/ux-*-done` tags: keep both after the merge (do not delete the
branch when GitHub offers it). A pin to `v2.0.0` is never written before the tag exists: the capture suite's README
preview reads it as broken (`[listing] … broken 0` red). The optional re-pin to the tag is step 8's, after publishing.

### 4. Tag the merged commit

Tag the squash commit on `main` `v2.0.0` before publishing (D41). The `tags` ruleset (id 12525027) restricts tag
creation; the repository admin role bypasses it.

```bash
git fetch origin main
```

```bash
git tag v2.0.0 origin/main
```

```bash
git push origin v2.0.0
```

### 5. Get the pre-release VSIX

From the CI run of the merged `main` commit (Actions → CI → the run → Artifacts), download `vsix-pre-release`
(`nuiget-v2.0.0-pre-release.vsix`). The `vsix` artifact (`nuiget-v2.0.0.vsix`) is the same build without the
pre-release flag; `vsce publish --pre-release` refuses a package that was not packaged as a pre-release.

### 6. Publish the pre-release: pick one route

Personal access tokens for the Marketplace retired on 2026-12-01; these remain:

- **Microsoft Entra ID** (`--azure-credential`), signed in with the Azure CLI (`az login`) as an account with access to
  the publisher:

```bash
npx vsce publish --pre-release --packagePath nuiget-v2.0.0-pre-release.vsix --azure-credential
```

- **OIDC from GitHub Actions** (`vsce publish --oidc`): needs a publishing workflow and its federated credential, which
  this repository does not have; setting one up is the owner's.
- **The Marketplace's publisher management page**: upload the file as an update of nUIget; the VSIX carries the
  pre-release flag.

`--azure-credential` and `--oidc` exclude each other. A regular release after the pre-release needs a higher version
(2.0.1 or later), through a `bump-version` pull request branched from `main`.

### 7. GitHub release

Create the GitHub release for `v2.0.0`, marked as a pre-release, with the CHANGELOG's `## [2.0.0]` section.
`docs/images/nuiget.gif` stays in the repository: the 1.18.9 README that VS Code 1.85 to 1.89 users still install links
it.

### 8. After publishing

- Optional: re-pin the README's image URLs from the adopting commit's SHA to `v2.0.0` on `main`, only once the tag
  exists, in a change of its own; the published listing keeps the SHA-pinned images until the next release.
- The `## [2.0.0]` CHANGELOG section is published and freezes. `scripts/check-changelog.mjs` holds the 1.x sections
  byte-identical to `origin/main` and stops its content rules at the first `## [1.` heading (`firstLegacy`); after the
  publication that boundary moves to the published `## [2.0.0]` heading, together with the gotcha row "A CHANGELOG
  line written for the repository" and plan line 594. A planning row, not an owner action.
- Released CHANGELOG history has older inconsistencies, left as released: 1.15.0 is listed above 1.15.1, 1.12.0 and
  1.11.0 have no date, 1.13.0 is dated 2025-03-12.
