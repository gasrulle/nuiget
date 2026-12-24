# Release checklist — nUIget 2.0.0

UX plan items P7.4c and P7.5 (`docs/plans/2026-10-23-nuiget-ux-execution-plan.md`), decisions D20, D41 and D54, and
ADR-000 D9 as amended on 2026-12-05 (for 2.0.0), on 2026-12-19 (UX-P7.13a, for every release from 2.0.1 on) and on 2026-12-19 (UX-P7.17a, for every release after 2.0.3): each release is a regular release, with no pre-release first. CI builds the VSIX (artifact
`vsix`); `.github/workflows/publish.yml` publishes it from the release tag through the Marketplace's Trusted Publishing
policy (`vsce publish --oidc`), then to Open VSX through its trusted publisher (`ovsx publish --trusted-publishing`,
since UX-P7.13); a dry run skips both publish steps. Since UX-P7.17 two more workflows, dispatched on `main`, make the
tag (`.github/workflows/release-tag.yml`) and the GitHub release (`.github/workflows/github-release.yml`), so a cloud
release thread runs every step. The release steps below are the planning session's, on the owner's instruction and
under his permission prompt for each command; implementing sessions never publish, tag, merge, dispatch a release
workflow or close the release pull request, and nobody creates or asks for a publishing token.

## Filled by the session

Filled in the release commit (P7.5), from that commit's gates and its CI run (gates run 2026-12-07 on the tree of the release
commit; the rows on the pull request were filled in UX-P7.5's closing commit, once its run was green).

| Check | Result |
|---|---|
| Version | `2.0.0` in `package.json` and `package-lock.json` (`version` and `packages[""].version`): all three read `2.0.0` |
| CHANGELOG | `## [2.0.0] - 2026-12-07`; `[Unreleased]` folded into it (two Changed and four Fixed entries) and its heading removed, so `[2.0.0]` stands alone above the 1.x releases |
| Release commit | `07a71e88` on `labs/ux` (UX-P7.5); push run 47779622508 green; its SHA and the runs in `docs/plans/STATUS-ux.md` (row P7.5) |
| `npx tsc --noEmit`, `npm run check-types`, `npx eslint src`, `npm run lint` | exit 0, exit 0, exit 0, exit 0 |
| `npm test`, `npm run bench` | exit 0: `Test Files  197 passed (197)`, `Tests  3360 passed \| 9 skipped (3369)`, `[axe-coverage] 82 files, 42 rules passed somewhere, 0 missing`; exit 0: `Duration  80.10s` |
| `npm run docs:check`, `npm run check:matrix`, `node scripts/check-changelog.mjs`, `node scripts/check-readme.mjs`, `node scripts/check-readme-images.mjs` | exit 0 each: `docs/protocol.md is up to date`; `498 rows: 495 covered, 0 gap, 3 manual-credentials; 0 finding(s)`; `check-changelog: 0 finding(s)`; `check-readme: 0 finding(s)`; `check-readme-images: 0 finding(s)` |
| `node esbuild.mjs --production --analyze` | `dist/extension.js 311528 / 320512`, `dist/webview.js 631687 / 638976`, `dist/sidebar.js 375441 / 382976` (bytes / ceiling) |
| `npm run package:vsix`, `npm run check:vsix` | exit 0 (`Packaged: nuiget-v2.0.0.vsix (16 files, 467.58 KB)`, local build, not the release asset) and `check:vsix: OK` |
| CI on the release pull request | run 47785252127 (`pull_request`, 07a71e88) green on every job it runs (`Lint`, both `Test` jobs, `E2E (1.90.0)`, `E2E (stable)`, `UI`, `Build & Package` among them; the Tier B lanes and the negative control skipped, as on every non-dispatch run); its `vsix` artifact id 16044966578, 478,131 B, archive digest sha256:5b4a7dc8e03280a93b28211b28d6fa948ba41c8515d3fd324f639a0b2f0a40f7. The release asset is `publish.yml`'s own build from the tag (step 7). The pull request reads `BLOCKED` until the ruleset requires `E2E (1.90.0)` instead of `E2E (1.85.0)` (step 1) |
| README images | every image URL pinned to the adopting commit's full SHA (`node scripts/check-readme.mjs` → 0): five URLs on `01515be4444281ebd43087541bd0284122bc7dca`, contained in the pushed tag `labs/ux-P7-done` |
| Release pull request | `labs/ux` → `main`: https://github.com/gasrulle/nuiget/pull/39 |

## Manual checks before publishing — the only ones

Everything else is automated (`docs/plans/regression-matrix.md`) and run by CI on every push. These two checks need a
real credentialed source, or the native dialog style and the native macOS menus, which CI cannot give. Before the
publish, run `node scripts/release-manual-scope.mjs --to <the bump's merge commit>`: it compares that commit with the
last release tag and prints one line per check. A check is needed only when its line says `needed`; the release record
pastes both lines, and a line that reads `not touched since v<x>` stands in the record instead of a waiver. A needed
check stays the owner's to run or waive.

| Check | How |
|---|---|
| R532 (the matrix's `manual-credentials` row) | An Azure Artifacts feed through Microsoft's credential provider with a real sign-in. Open a project that uses the source: search, the version list, the details, the icon and an install whose restore authenticates through dotnet's own plugin call work with no authentication error in the nUIget output channel. The clear-text, encrypted and plugin paths of R166, R167 and R168 run on every push against a local feed (`src/extension.credentials.test.ts`). Needed only when the script prints `azure: needed`. |
| The focus after the central version modal | Under the native dialog style (VS Code's default) and, on macOS, the native menus, which CI cannot read (its UI tests run with `window.dialogStyle: custom`): by keyboard, one opener that asks from a control (the details button), one through the main panel's actions menu (Shift+F10, Update to Latest Version) and one through the side bar's menu (Shift+F10 on a central Updates row, Update to Latest Version); decline each with Escape; note where the focus is. Needed only when `node scripts/release-manual-scope.mjs --to <the bump's merge commit>` prints `focus: needed` (the focus owners' files or the UI tests' VS Code pin changed since the last release); otherwise the release record pastes its `focus: not touched since …` line. |

## Release steps

The planning session runs these on the owner's instruction (ADR-000 D9 as amended by UX-P7.4c, UX-P7.13a and UX-P7.17a). Each command raises its
own permission prompt, which is the owner's consent for that command; no allow rule is added for any of them. A cloud
release thread runs every step: a cloud session cannot push a tag, so `release-tag.yml` creates it (step 4), and
`github-release.yml` reads both stores back and creates the GitHub release (step 7) (UX-P7.17). Where a session raises
no prompt for a command, the consent for each step is the owner's word in the release thread. The order of a release:
the bump pull request; its merge; `main`'s `CI` push run on the merge commit green; `release-tag.yml` on `main`;
`publish.yml` on the tag, a dry run and then the real run; `github-release.yml` on `main` with the real run's id; the
record. Until UX-P7.17a and UX-P7.17b are `done`, the release path stays 2.0.3's (the architecture-advisor's ruling of
2026-12-19, `docs/plans/handoff/P7.17-rulings.md`): steps 4 to 7 on the owner's machine, as written in
`git show c9997e1a:docs/release-checklist.md` and recorded for 2.0.3 below. There the tag is pushed by hand
(`git fetch origin main`, `git tag v<version> origin/main`, `git push origin v<version>`), Open VSX is read back from that
machine (`https://open-vsx.org/api/Gasrulle/nuiget/<version>` shows the version, `verified: true` and
`publishedWithTrustedPublishing: true`, and the file it links for download has the sha256 of the run's summary), and the
GitHub release is made by hand with the CHANGELOG section as its body and the run's `vsix` as its asset.

Failure rules (the same ruling, DO 7):

- `release-tag.yml` red before `Create the tag`: nothing was written. Fix the cause (a red `CI` run, or `main` moved on)
  and dispatch it again on the owner's word. Red at or after `Create the tag`: the owner's.
- `publish.yml` red: the owner's, never rerun (step 6), the Open VSX fallback by upload included.
- `github-release.yml` red before `Create the release` (for example the Marketplace not listing the version within its
  20 minutes): dispatch it again on the owner's word, never `gh run rerun`. Red at or after `Create the release`: the
  owner's.
- `Publish to Open VSX` red and the owner uploaded by hand: `github-release.yml` refuses that run (its conclusion is not
  success), so the GitHub release is the owner's to make in the web UI, or a new architecture-advisor consultation.
- No workflow and no session moves, edits or deletes a tag or a release.

### 1. Replace the required E2E check (first)

The `main` ruleset (id 12524593, read 2026-12-05) requires the checks `Lint`, `Build & Package`, `Test (ubuntu-latest)`,
`Test (windows-latest)`, `E2E (1.85.0)`, `E2E (stable)` and `UI`. Since the floor moved to VS Code 1.90.0 (D54) the job is
`E2E (1.90.0)`, so `E2E (1.85.0)` never reports and the release pull request cannot merge until it is replaced.
GitHub → Settings → Rules → Rulesets → `main` → Require status checks to pass: remove `E2E (1.85.0)`, add
`E2E (1.90.0)`, save. The owner does it in GitHub's web UI, or the planning session in the browser pane on his
instruction; never through `gh api` (the guard denies every request other than a read).

### 2. Keep the adopting commit reachable (before the merge)

The repository deletes a pull request's head branch on merge (`delete_branch_on_merge: true`, read 2026-12-06), so the
squash merge deletes `labs/ux` by itself. The README's images are pinned to the full SHA of the `labs/ux` commit that
adopted the image pool (D41 as amended on 2026-12-05), and a squash merge puts no `labs/ux` commit on `main`: after the
merge that commit stays reachable only through a `labs/ux-*-done` tag. Before merging, re-read the pinned commit from
`README.md` and check that a `labs/ux-*` tag on `origin` (the P7 phase tag `labs/ux-P7-done`) contains it and `742442a9`,
the UX-P7.3 adoption commit. `git tag --contains` reads local tags, so fetch the remote's tags first:

```bash
git fetch --tags origin
```

```bash
git tag --contains 742442a9
```

```bash
git tag --contains "$(grep -o 'raw.githubusercontent.com/gasrulle/nuiget/[0-9a-f]\{40\}' README.md | head -n 1 | cut -d/ -f4)"
```

Both must list a `labs/ux-*` tag that `git ls-remote --tags origin 'labs/ux-*'` also lists; otherwise do not merge. The owner may instead turn the repository setting off (his).
A pin to `v2.0.0` is never written before the tag exists: the capture suite's README preview reads it as broken
(`[listing] … broken 0` red). The optional re-pin to the tag is step 8's, after publishing.

### 3. Merge the release pull request

- The planning session squash-merges it on the owner's instruction (his answer of 2026-12-06; D43 as amended), or the
  owner clicks Squash and merge himself:

```bash
gh pr merge --squash
```

- `main` allows squash merges only (ruleset `main`), so the whole UX overhaul lands as one commit; it also requires
  review threads to be resolved and dismisses stale reviews on push.
- Branch later work from `main` after the merge, never from `labs/ux`, or its pull request shows every UX commit again.

### 4. Tag the merged commit

Tag the squash commit on `main` `v<version>` before publishing (D41). First wait for `main`'s `CI` push run on the
merge commit to end green; then dispatch the tag workflow on `main` and watch it to green:

```bash
gh workflow run release-tag.yml --ref main
```

`release-tag.yml` refuses a ref other than `main`, a commit other than `main`'s tip, a CHANGELOG without the version's
dated section, a commit whose `CI` push run on `main` is not green, and a version that is already tagged or not above
every `v*` tag; only then does it create the lightweight tag `v<version>` at that commit with its own run's token
(`contents: write`) and read it back (its summary reads `v<version> at <sha>`). Every check runs before the write, so a
refusal leaves nothing behind. Nothing restricts tag creation any more: the owner deleted the `tags` ruleset (id
12525027) on 2026-12-19. A `tags` ruleset created again must let GitHub Actions bypass it, or the step `Create the tag`
fails.

### 5. Dry run of the publishing workflow

`publish.yml` runs on the tag only: it checks that the tag names `package.json`'s version and lies on `main`'s history,
then builds, checks the VSIX contents and the bundle ceilings, packages `nuiget-v2.0.0.vsix`, writes its sha256 into the
run's summary and uploads it as the artifact `vsix`. A dry run stops there: it skips both publish steps, `Publish` and
`Publish to Open VSX`.

```bash
gh workflow run publish.yml --ref v2.0.0 -f dry_run=true
```

Watch the run to green and note its id and the VSIX's sha256 in the tracker's P7.5 row.

### 6. Publish

The same workflow with `dry_run` false publishes the package it built and checked (`vsce publish --oidc --packagePath`)
under the Marketplace's Trusted Publishing policy "Release workflow" (publisher Gasrulle, repository `gasrulle/nuiget`,
workflow `publish.yml`, no environment), then, in the step `Publish to Open VSX`, the same file to Open VSX through its
trusted publisher (`ovsx publish --trusted-publishing`: GitHub, `gasrulle`/`nuiget`, `publish.yml`, no environment;
namespace `Gasrulle`).

Once, before the first real run with the Open VSX step: the owner, signed in at open-vsx.org, confirms the trusted
publisher (GitHub, `gasrulle`/`nuiget`, `publish.yml`, no environment) and the release record notes it with the date.

```bash
gh workflow run publish.yml --ref v2.0.0 -f dry_run=false
```

A failed run is the owner's to resolve: it is never read as environmental and never rerun by a session.

- `Publish` red: nothing reached Open VSX (the step after it is skipped). His fallback is the Marketplace's publisher
  management page: upload the `vsix` artifact of the green dry run as an update of nUIget; never a token.
- `Publish` green and `Publish to Open VSX` red: the Marketplace release stands, and the run is never rerun (it would
  fail at the version the Marketplace already has). The owner uploads that run's `vsix` artifact at open-vsx.org,
  signed in (Publish extension), as for 2.0.2; never a token. `github-release.yml` then refuses that run (its
  conclusion is not success), so the GitHub release is the owner's to make in the web UI, or a new architecture-advisor
  consultation (the failure rules above).

Both stores are read back by step 7's workflow, before it creates the GitHub release: the cloud container does not
reach open-vsx.org, and the workflow's runner does. The Open VSX step is proven: 2.0.3's real run 50525337204 published
to Open VSX with no token, and its read-back of 2026-12-19 shows `publishedWithTrustedPublishing: true` (row P7.15,
UX-P7.15a). Every release still reads it back.

The next release needs a higher version (2.0.1 or later), through a `bump-version` pull request branched
from `main`.

### 7. GitHub release

Dispatch the release workflow on `main` with the id of the green real publishing run of step 6, and watch it to green:

```bash
gh workflow run github-release.yml --ref main -f run_id=<the real run's id>
```

`github-release.yml` checks that run (`publish.yml`, dispatched by hand, its first attempt, green with both `Publish` and
`Publish to Open VSX` green, on a `v<x.y.z>` tag that names its commit on `main`'s history), downloads its `vsix`
artifact, writes the notes from that commit's CHANGELOG section (`node scripts/release-notes.mjs`), and reads both stores
back for up to 20 minutes (`node scripts/release-readback.mjs stores`): the Marketplace lists the version and serves a
file of the run's sha256, and Open VSX reads it `verified` and `publishedWithTrustedPublishing` and serves the same file.
Only then does it create the release `nUIget <version>`, neither a draft nor a pre-release, with the section as its body
and the VSIX as its one asset, and read it back (its summary names the release, the run id and the sha256); record those
in the release's row. A run red before `Create the release` wrote nothing and may be dispatched again on the owner's word.
The release's author is `github-actions[bot]`.

### 8. After publishing

- Optional: re-pin the README's image URLs from the adopting commit's SHA to `v2.0.0` on `main`, only once the tag
  exists, in a change of its own; the published listing keeps the SHA-pinned images until the next release.
- The `## [2.0.0]` CHANGELOG section is published and frozen. UX-P7.6 (pull request 44) moves the boundary of
  `scripts/check-changelog.mjs` to it: the script holds `[2.0.0]` and the 1.x sections byte-identical to `origin/main`
  and stops its content rules at the published heading (`PUBLISHED`); above it the check admits `[Unreleased]` and then
  releases newer than 2.0.0 from the newest down, so the heading a version bump writes passes.
- After each later release is published its section freezes too: the planning session places the row that moves
  `PUBLISHED` to that version, with its test, the gotcha row "A CHANGELOG line written for the repository",
  the CHANGELOG rules of `.github/copilot-instructions.md` and matrix row R484. The comment above the step `Check the
  docs` in `.github/workflows/ci.yml` names no version since UX-P7.8 (2.0.1's row) and stays as it is. A planning
  row, not an owner action.
- Released CHANGELOG history has older inconsistencies, left as released: 1.15.0 is listed above 1.15.1, 1.12.0 and
  1.11.0 have no date, 1.13.0 is dated 2025-03-12.

## Release record — 2.0.0 (2026-12-07)

Run by the planning session on the owner's "Go, release today"; the full record is UX-P7.5's row in
`docs/plans/STATUS-ux.md` (the 30th entry).

| Step | Result |
|---|---|
| 1 | `E2E (1.85.0)` replaced by `E2E (1.90.0)` in the `main` ruleset (web UI, the owner signed in) |
| 2 | `labs/ux-P7-done` (f638fcf4) contains 742442a9 and the README's pin 01515be4 |
| 3 | Pull request 39 squash-merged as de97754d with an explicit subject and body (1,019 commits otherwise) |
| 4 | Tag `v2.0.0` first at de97754d; moved to c33d930e after pull request 41 (`@vscode/vsce` 4.1.1), on the owner's "Bump vsce, move tag" |
| 5 | Dry runs 47809211022 (de97754d) and 47819530338 (c33d930e), both green |
| 6 | Run 47809533397 red (vsce 4.0.0, 400 `No api-version was supplied`), not rerun; run 47819818616 green, "Published Gasrulle.nuiget v2.0.0.", Marketplace 2.0.0 validated 12:36:38Z |
| 7 | GitHub release v2.0.0, not a pre-release, body `## [2.0.0]`, asset the VSIX of run 47819818616, sha256 7628109c52ad14c7848dabc604af72ac1888ccffb5f46461b3e0edb105e942f6 |
| 8 | The README re-pin left optional; the CHANGELOG boundary move is UX-P7.6 |
| Manual checks | waived by the owner ("Waive (Recommended)") |

## Release record — 2.0.1 (2026-12-08)

Run by a release thread on the owner's release go and his answer for each step; the full record is UX-P7.7's row in
`docs/plans/STATUS-ux.md`.

| Step | Result |
|---|---|
| Bump | Pull request 52, `bump-version` from `main`: 2.0.1, `## [2.0.1] - 2026-12-08`; CI run 48154192069 green |
| 1, 2 | Not needed: the ruleset already requires `E2E (1.90.0)`; no `labs/ux` merge. The README's pin 9352f2c0 is reachable through `refs/pull/50/head` only (its five URLs read HTTP 200 with the tree's sha256) |
| 3 | Pull request 52 squash-merged as ce2255ec |
| 4 | Tag `v2.0.1` at ce2255ec |
| 5 | Dry run 48159353714 green |
| 6 | Run 48164906121 green, "Published Gasrulle.nuiget v2.0.1."; Marketplace 2.0.1 validated 21:33:26Z |
| 7 | GitHub release v2.0.1, not a pre-release, body `## [2.0.1]`, asset the VSIX of run 48164906121, sha256 b1c3cc0007509ee3f02f7cae79be551f4562a980f575c1eba6fcededd0d48210 |
| 8 | The boundary move to `[2.0.1]` (with the `ci.yml` comment) is UX-P7.8 |
| Manual checks | waived by the owner ("yes, waive") |

## Release record — 2.0.2 (2026-12-18)

Run by the planning thread on the owner's release go and his word for each step; the full record is P7.11's row in
`docs/plans/STATUS-ux.md`. A cloud thread may not create a tag or download an artifact zip, so steps 4 to 7 ran on
the owner's machine through Remote Control; the commands there raised no permission prompt, and the consent for
each step is the owner's word in the release thread.

| Step | Result |
|---|---|
| Bump | Pull request 62, `bump-version` from `main`: 2.0.2, `## [2.0.2] - 2026-12-18`; CI run 50212105151 green |
| 1, 2 | Not needed: the ruleset already requires `E2E (1.90.0)`; no `labs/ux` merge. The README's pin 9352f2c0 is unchanged (the bump run's `UI` job read 8 of 8 images) |
| 3 | Pull request 62 squash-merged as 9a80ee44 |
| 4 | Tag `v2.0.2` at 9a80ee44 |
| 5 | Dry run 50262213362 green |
| 6 | Run 50263085448 green, "Published Gasrulle.nuiget v2.0.2."; Marketplace 2.0.2 validated 09:15:00Z, with the name, description and 9 tags of UX-P7.9 read back |
| 7 | GitHub release v2.0.2, not a pre-release, body `## [2.0.2]`, asset the VSIX of run 50263085448, sha256 c1d3c3187bb4e67c2d0675e5f2cfa4b756b539f1c89bd8a03c907c76fcbc66f8 (equal to the Marketplace's copy) |
| 8 | The boundary move to `[2.0.2]` is P7.11a |
| Open VSX | 2026-12-18: uploaded by the owner through the open-vsx.org web UI, signed in, 486,063 B; not trusted publishing (`publishedWithTrustedPublishing` false) |
| Manual checks | waived by the owner ("avstå och publicera"), with the dependency group of pull request 57 named to him |

## Release record — 2.0.3 (2026-12-19)

Run by the release thread (a planning thread) on the owner's release go of 2026-12-18 20:04Z and his word of 2026-12-19
18:29Z in the release thread; the full record is P7.15's row in `docs/plans/STATUS-ux.md` (the 58th entry). Steps 4 to 7
ran on the owner's machine through Remote Control; the commands there raised no permission prompt, and the consent for
each step is his word.

| Step | Result |
|---|---|
| Bump | Pull request 98, `bump-version` from `main`: 2.0.3, `## [2.0.3] - 2026-12-19` (the `### Added` entry of UX-P7.13b and one `### Changed` headline); CI run 50521920131 green |
| 1, 2 | Not needed: the ruleset already requires `E2E (1.90.0)`; no `labs/ux` merge. The README's pin 0e5f0fbe is reachable through `refs/pull/95/head` (ae1f831); `hero.gif` there hashes to the manifest's 819eaac5…c160; the bump run's `UI` job read `images 11/11, broken 0` in both themes |
| 3 | Pull request 98 squash-merged as c5dc3a41 (its tree equal to the tested head's) |
| 4 | Tag `v2.0.3` at c5dc3a41, after `main`'s run 50523464145 on it was green |
| 5 | Dry run 50524979296 green, `Publish` and `Publish to Open VSX` skipped |
| 6 | Run 50525337204 green: `Publish` "Published Gasrulle.nuiget v2.0.3." (Marketplace 2.0.3 validated, last updated 18:49:38Z) and `Publish to Open VSX` "Published Gasrulle.nuiget v2.0.3" (Open VSX 2.0.3, `verified: true`, `publishedWithTrustedPublishing: true`, 18:45:32Z): the Open VSX step's first proof |
| 7 | GitHub release `nUIget 2.0.3`, not a pre-release, body `## [2.0.3]`, asset the VSIX of run 50525337204, 486,328 B, sha256 664cf853f4a2a0bca54128f9fc8900acdf2b45321a5af0c4ec7d51426d39a497, equal to the Marketplace's and Open VSX's copies |
| 8 | The boundary move to `[2.0.3]` is P7.15a |
| Open VSX trusted publisher | registered by the owner at open-vsx.org on 2026-12-18 (GitHub, `gasrulle`/`nuiget`, `publish.yml`, no environment); proven by this run's read-back |
| Manual checks | waived by the owner ("Hoppa över de manuella kontrollerna."); no product source changed since 2.0.2 |

## Release record — 2.0.4 (2026-12-20)

Run by the release thread (a planning thread) on the owner's release go of 2026-12-20 ("Släpp 2.0.4"); the full record is
P7.18's row in `docs/plans/STATUS-ux.md` (the 70th entry). The first release through the flow in CI: every step ran
from the cloud, none on the owner's machine.

| Step | Result |
|---|---|
| Bump | Pull request 116, `bump-version` from `main`: 2.0.4, `## [2.0.4] - 2026-12-20` (the two `### Fixed` headlines of UX-P7.fix-12 and UX-P7.fix-13); CI run 50637339353 green |
| 1, 2 | Not needed: the ruleset already requires `E2E (1.90.0)`; no `labs/ux` merge. The README's pins are unchanged (the bump run's `UI` read `images 11/11, broken 0` in both themes) |
| 3 | Pull request 116 squash-merged as c56a8d8c (its tree equal to the tested head's); `main`'s run 50638947838 on it green |
| 4 | `release-tag.yml` run 50640774667 green: tag `v2.0.4` at c56a8d8c |
| 5 | Dry run 50640853324 green, `Publish` and `Publish to Open VSX` skipped |
| 6 | Run 50641066508 green: `Publish` "Published Gasrulle.nuiget v2.0.4." and `Publish to Open VSX` "Published Gasrulle.nuiget v2.0.4" (trusted publishing) |
| 7 | `github-release.yml` run 50641265488 green: both stores read back serving sha256 47255d44b3536836d5fd118f50a495fc5a7873697d2179cb941df29f4a311d2e (Open VSX `verified` and `publishedWithTrustedPublishing`); GitHub release `nUIget 2.0.4` by `github-actions[bot]`, not a pre-release, body `## [2.0.4]`, asset the VSIX of run 50641066508, 486,804 B |
| 8 | The boundary move to `[2.0.4]` is P7.18a |
| Manual checks | waived by the owner ("Skip them and publish"); the only product change since 2.0.3 is the row layout of UX-P7.fix-12 and UX-P7.fix-13 |

## Release record — 2.0.5 (2026-12-24)

Run by the release thread (a planning thread) on the owner's release go of 2026-12-24; the full record is P7.20's row in
`docs/plans/STATUS-ux.md` (the 76th entry). Every step ran from the cloud. A patch without a product change.

| Step | Result |
|---|---|
| Bump | Pull request 2, `bump-version` from `main`: 2.0.5, `## [2.0.5] - 2026-12-24` (one `### Fixed` headline); CI run 51470694237 green |
| 1, 2 | Not needed: the ruleset already requires `E2E (1.90.0)`; no `labs/ux` merge. The README's images are pinned to the tag `v2.0.4` and equal the tree's files (the bump run's `UI` read `images 11/11, broken 0` in both themes) |
| 3 | Pull request 2 squash-merged as 82f84292 (its tree equal to the tested head's); `main`'s run 51473214403 on it green |
| 4 | `release-tag.yml` run 51476122865 green: tag `v2.0.5` at 82f84292 |
| 5 | Dry run 51476245700 green, `Publish` and `Publish to Open VSX` skipped |
| 6 | Run 51476452035 green: `Publish` "Published Gasrulle.nuiget v2.0.5." and `Publish to Open VSX` "Published Gasrulle.nuiget v2.0.5" (trusted publishing) |
| 7 | `github-release.yml` run 51476656347 green: both stores read back serving sha256 01685567c5b1f283a2022795f2e637eb1af10f58ae072a14d589ab0e71a99a62 (Open VSX `verified` and `publishedWithTrustedPublishing`); GitHub release `nUIget 2.0.5` by `github-actions[bot]`, not a pre-release, body `## [2.0.5]`, asset the VSIX of run 51476452035, 486,808 B |
| 8 | The boundary move to `[2.0.5]` is P7.20a |
| Trusted publishers | in place in both stores by the owner's word of 2026-12-24, proven by run 51476452035 |
| Manual checks | `focus: not touched since v2.0.4 (pin 1.140.0)`; `azure: needed (3 files: src/core/credentials/STATUS.md, src/core/http/STATUS.md, src/core/sources/STATUS.md)`: Markdown notes only, no shipped file, so R532 was not run |

## Release record — 2.0.6 (2026-12-24)

Run by the release thread (a planning thread) on the owner's release go of 2026-12-24; the full record is P7.22's row in
`docs/plans/STATUS-ux.md` (the 83rd entry). Every step ran from the cloud. A patch whose one change is the extension's
homepage (P7.21).

| Step | Result |
|---|---|
| Bump | Pull request 10, `bump-version` from `main`: 2.0.6, `## [2.0.6] - 2026-12-24` (one `### Changed` headline); CI run 51551482278 green |
| 1, 2 | Not needed: the ruleset already requires `E2E (1.90.0)`; no `labs/ux` merge. The README's images are pinned to the tag `v2.0.4` (the bump run's `UI` read `images 11/11, broken 0` in both themes) |
| 3 | Pull request 10 squash-merged as e4562223 (its tree equal to the tested head's); `main`'s run 51554384700 on it green |
| 4 | `release-tag.yml` run 51557338405 green: tag `v2.0.6` at e4562223 |
| 5 | Dry run 51557445336 green, `Publish` and `Publish to Open VSX` skipped |
| 6 | Run 51557770119 green: `Publish` "Published Gasrulle.nuiget v2.0.6." and `Publish to Open VSX` "Published Gasrulle.nuiget v2.0.6" (trusted publishing) |
| 7 | `github-release.yml` run 51558062688 green: both stores read back serving sha256 4ad34156859ae1e37b9b85b7861c61da688793258afcb91c352b6f0176e0cabb (Open VSX `verified` and `publishedWithTrustedPublishing`); GitHub release `nUIget 2.0.6` by `github-actions[bot]`, not a pre-release, body `## [2.0.6]`, asset the VSIX of run 51557770119, 486,835 B |
| 8 | The boundary move to `[2.0.6]` is P7.22a |
| Homepage | `https://gasrulle.dev/nuiget` read back from both stores after the release |
| Manual checks | `azure: not touched since v2.0.5`; `focus: not touched since v2.0.5 (pin 1.140.0)` |

## Before the next release

- **A development or pre-release VSIX never carries the version number the Marketplace will publish next.** Every
  VSIX takes its version from `package.json`: `npm run package:vsix` writes `nuiget-v<version>.vsix`, and CI's
  `Build & Package` job uploads `nuiget-v<version>.vsix` (artifact `vsix`) and `nuiget-v<version>-pre-release.vsix`
  (artifact `vsix-pre-release`). So a build made while the tree already names the coming release is a build under that
  release's version: `labs/ux` carried `2.0.0` through the UX plan (read at `labs/ux-P0-done` and at the release),
  and after a `bump-version` pull request merges, `main` carries the next version until it is published.
- **Why:** on 2026-12-07 a development build named 2.0.0 sat in VS Code's download cache on the owner's machine,
  `~/Library/Application Support/Code/CachedExtensionVSIXs/gasrulle.nuiget-2.0.0`, and every install of the real 2.0.0
  from the Marketplace reused that file instead of the published package (the owner's observation of that day; no
  session reproduced it or read how VS Code fills that folder).
- **The fix was deleting that file.** If a development build under a release's version was installed anyway, delete
  `gasrulle.nuiget-<version>` from that folder on every machine that installed it, before the real run of step 6 or
  at the latest before installing the release from the Marketplace.
