# RUN-ux — autonomous execution protocol for the nUIget UX plan

This file is the complete instruction set for a Claude Code session that implements the UX plan without a human in
the loop. It is written for Claude Opus 5.5 running with Claude Opus 5.5 as `/advisor` (the latest Opus for both; no session,
advisor, subagent or workflow selects Fable: the owner alone chooses it, by hand). The owner starts a session,
pastes one line, and the session works through open items until it reaches a stop condition. A new session re-reads
this file and the tracker and continues where the last one stopped; nothing from a previous session's conversation is
needed, because all state is in the repository. It is `docs/plans/RUN.md` (the 2.0 protocol, history) with every
fixed value made a parameter and the rules of the UX plan added.

The one-line prompt the owner uses:

```text
Read docs/plans/RUN-ux.md and follow it exactly until a stop condition is reached.
```

## Parameters

| Name | Value |
|---|---|
| PLAN | `docs/plans/2026-10-23-nuiget-ux-execution-plan.md` ("the plan") |
| TRACKER | `docs/plans/STATUS-ux.md` |
| BRANCH | `labs/ux`, created from `origin/main` (never from `labs/2.0`) |
| BASE | `origin/main`, merged into BRANCH at every session start |
| REVIEW RANGE | `origin/main..HEAD` for P0; `labs/ux-<previous phase>-done..HEAD` afterwards |
| TAGS | `labs/ux-<phase>-done` (`labs/ux-P0-done`, …, `labs/ux-P5.3-done` for a feature mini-phase) |
| ITEM ID IN TEXT | `UX-<ID>` in commit messages, ledger rows and handoff notes (plan D57) |
| HANDOFF NOTE | the `STATUS.md` of the item's one source directory, else `docs/plans/handoff/<ITEM>.md` (plan §2.5) |
| CAPTURES | `captures/<run-id>/` inside the repository (gitignored, excluded from the VSIX); cited by run id and sha256 |
| VS CODE PIN | `1.140.0` (`--code_version`, plan D35) |
| UI STORAGE | `/tmp/nuiget-ui` (`--storage /tmp/nuiget-ui`; `--extensions_dir /tmp/nuiget-ui/extensions` is added by P0.7, until then ExTester uses `~/.vscode/extensions`) |
| ADVISORS | `architecture-advisor` (⚑, contracts, universal triggers), `design-advisor` (⚑-design, design triggers) |
| SENTINELS | `.claude/.contract-change` (frozen contracts, plan D6), `.claude/.test-retire` (test retirement, plan D29) |
| SAVED WORKFLOWS | `design-judge`, `precommit-review`, `phase-review` (`.claude/workflows/`) |
| OWNER-ONLY FILES | `.claude/settings.json`, `.claude/settings.local.json`, `.claude/launch.json`, `.mcp.json` |

## 0. Landing model

- Until the 2.0.0 release (P7.5) all UX work happened on **one long-lived branch, BRANCH**, and each phase boundary was
  tagged with TAGS. Since then every row runs on its own short branch `labs/<row id in lower case>` from `origin/main`
  (for example `labs/ux-p7-16b`) and lands through a pull request against `main`, squash-merged by the planning thread
  as the project instructions say; where this file names BRANCH or `labs/ux`, read the row's branch. Items are committed
  and pushed one at a time. CI runs once per push, on every branch: a pull request's checks are its head's push run, and
  no run is made for the pull request itself (UX-P7.16b).
- `main` is protected. A session never pushes to `main`, never merges or closes a pull request, never enables
  auto-merge, never uses `--admin`, `--force` or `--no-verify`. Until the 2.0.0 release the only pull request was the
  release one at the end (plan P7.5), which the owner squash-merged and published (2026-12-05: the merge is his click
  or the planning session's on his instruction, the publish the planning session's `publish.yml` run; ADR-000 D9 as
  amended by UX-P7.4c; a worker still opens the pull request and stops).
- **Pull requests from forks** get no CI run and cannot merge as they are (UX-P7.16b). The planning thread places a
  row for each one (`UX-fork-<n>`). An implementing thread, on a cloud instance, does the rest in this order:
  1. Fetches `refs/pull/<n>/head` without pushing anything.
  2. Pastes `git diff --name-only $(git merge-base origin/main FETCH_HEAD) FETCH_HEAD`.
  3. Reads every changed line before any push. The commits run on our runners with this repository's token.
  4. If the list names `.github/**`, `.claude/**`, `CLAUDE.md`, `.mcp.json`, `scripts/**`, `package.json`,
     `package-lock.json`, `.vscode-test.mjs`, `esbuild.mjs` or `eslint.config.mjs`, the row is the owner's and the
     thread stops without pushing. A frozen path (D6) needs a row that names it.
  5. Otherwise it creates `labs/fork-<n>` at the fork's head, with no rebase and no change to the fork's commits.
  6. Merges `origin/main` under §10.2.3, runs the per-item order of §4 (baseline gates and docs duties included),
     pushes, and opens a pull request from `labs/fork-<n>`. That pull request's push run is the run of record.
  7. The squash commit carries `Co-authored-by:` with each author of the fork's commits.
  The fork pull request is closed by the owner, with a link; a session never closes it. A suspicious diff, a secret or
  network access in a test, or a new dependency is a stop-and-ask. Never `pull_request_target`, never a fork condition
  on a `pull_request` trigger, never a rebase or re-authoring of the fork's commits, never `--admin`
  (`docs/plans/handoff/faster-flow-rulings.md` §3).
- `main` keeps moving (Dependabot): the session merges BASE into BRANCH at its start (§2); conflicts are resolved as
  part of the current item and verified by the full gate list.
- The owner has opted in to the session running exactly the SAVED WORKFLOWS by name, with the arguments of §4, without
  asking. They are the only multi-agent steps; never author another workflow (ultracode is off). The saved workflows are the
  owner's files: a session never edits one, and a correction a session or the planning session finds goes to the owner as a patch
  under `patches/`, as a settings file does (c3648660 of 2026-11-29, the planning session's correction of two version numbers in
  `phase-review.js` and `precommit-review.js`, is reported in the tracker's P5.9 gate entry and stands).

## 1. Preconditions (check all; stop and report if any fails)

1. `git fetch origin` succeeds, and `git status --porcelain --untracked-files=all` (never plain `--short`, which hides
   untracked files in tracked directories) is one of:
   - empty;
   - changes within the files of the tracker's `in-progress` row (resume it, §3);
   - exactly ` M .claude/settings.json` and `?? .claude/launch.json` while row P0.0 is `owner action`: the owner applied
     the settings patch. Commit them first, as row P0.0, together with the tracker row set to `done` and its Notes and
     nothing else: `git add .claude/settings.json .claude/launch.json docs/plans/STATUS-ux.md`, then the `git-commit`
     skill with `chore(claude): apply the owner's settings patch (UX-P0.0)`; push. Until that commit never run
     `git stash`, `git reset` or `git checkout -- .`: they would revert the owner's change.
   Anything else is a stop: report the paths.
2. `node --version` → v24.x; `npm --version` → 11.x; `dotnet --list-sdks` lists a 10.0.x SDK; `gh --version` → 2.x.
   Then `code-server --version` → `1.142.0` (needed only for the optional browser pass and P0.28; a failure is
   recorded in the report, not a stop, unless the next item is P0.28).
3. `node_modules` exists; otherwise run `npm ci`.
4. Read TRACKER fully. Read the plan's §1 (decisions), §2 (execution model), §3 (branch model) and §4 (environment)
   **every session**; they are binding. Until plan item P0.3 lands (it runs right after P0.1, before P0.2),
   `CLAUDE.md` still carries the section "2.0 execution protocol", which loads as overriding instructions: this file
   and the plan supersede it, and nothing in it (`labs/2.0`, `RUN.md`, `docs/plans/STATUS.md`) is followed.
5. Assume the advisor is configured by the owner. If the transcript never shows an `Advising` line, continue anyway:
   the plan's L1 mechanism (the ADVISORS subagents) does not depend on it.

## 2. Get onto the work branch

1. If `origin/labs/ux` exists: `git switch labs/ux && git pull --ff-only` (or `git switch -c labs/ux origin/labs/ux`
   when it does not exist locally). Otherwise create it: `git switch -c labs/ux origin/main` and
   `git push -u origin labs/ux`.
2. If `git log --oneline labs/ux..origin/main` is not empty: `git merge --no-edit origin/main`. If the merge
   conflicts, resolve, run the full gate list (plan §2.2 step 5), commit the merge and push before starting any item.
   If the merge touches an OWNER-ONLY FILE, `scripts/hooks/**` or `.claude/skills/**` and the guard or the sandbox
   refuses to write it, stop and ask the owner to merge `main` into BRANCH.
3. If the branch's last CI run is red (`gh run list --branch labs/ux --limit 1`), fix that first as part of the item
   that caused it (the last `done` row); never start a new item on a red branch.

## 3. Pick the next item

1. **Resume first.** If a row is `in-progress`, that is the item. Read the item's HANDOFF NOTE;
   a note is valid only with a commit SHA and pasted gate output. Verify its claims against the tree (`ls`, `grep`,
   `git diff --stat`), run the baseline gates (plan §2.2 step 3) on the tree as it is, and continue the item from the
   note's "Exact next step". Never discard uncommitted work of the item; never trust a note you have not verified.
2. Otherwise the next item is the **first row whose status is `open`**, in table order, passing over:
   - rows whose status is `owner action`, `skipped`, `done`;
   - rows whose Notes say `after <ID>` while row `<ID>` is not `done` (P0.28 `after P0.0`); they do not block later
     rows;
   - rows a gate entry's "Rows awaiting placement" says must wait for a row the planning session has not placed yet
     (§6 step 2); the report names them.
3. Never start an item while another row is `in-progress` or while an earlier row (other than a passed-over one) is
   `blocked`. Never run two items at once.
4. Set the row to `in-progress` with today's date; commit that change together with the item's work, never separately.
5. Read the item's full row in the plan's §5, the ADRs and decisions it names (ADR-010–013 for UI items), the rule ids
   it cites in `docs/design/design-system.md`, the artboards and `<state>.spec.json` files of its states under
   `docs/design/artboards/`, and the §8.1 rows of `docs/ux/interaction-model.md` it will render.

## 4. Execute the item

Follow the plan's §2.2 ritual literally: baseline gates before editing, only the item's files (plan §2.1), gates after
editing in the stated order, docs duties, the HANDOFF NOTE rewritten from the plan's §2.5 template, then commit. The
item's own **Gate** column is the acceptance test; for every item that changes `src/webview/**`, host rendering or a
capture state it includes **G-UI** (plan §2.8). During P0 a G-UI step whose tool a later P0 item provides is written
`SKIPPED: <tool> lands in <item>` (plan §2.8 lists them). The item is not done until every gate command produces the
stated result.

Rules that override anything you would otherwise do:

- A missing neighbour module is **never stubbed**. If the item cannot compile without a module a later item creates,
  mark it `blocked` with the reason and stop.
- **Frozen contracts** (`src/protocol/**`, `src/core/contracts.ts`, `docs/adr/**`) change only in items that name
  them: the advisor's approval pasted into the HANDOFF NOTE; create `.claude/.contract-change` (content `UX-<ID>`); edit with
  the Edit or Write tool only (a shell redirect or here-document goes around the guard); for a protocol change run
  `npm run docs:protocol` and add the keys to the records of `src/protocol/guards.ts`; delete the sentinel; then
  commit. Any other need to touch them is a stop-and-ask. A session started from another session (it shares the
  folder) is refused every write under `.claude/`, both sentinels included (UX-P7.3, 2026-12-05): an item that needs one
  runs in a session the owner starts on the repository folder; when the refusal comes mid-item, land what is green, leave
  the row `in-progress` with the next step named, and report it as the owner action.
- **OWNER-ONLY FILES** are never edited. When a gate needs a new allow rule or launch entry: write the unified diff
  to `patches/<name>.patch`, add an `owner action` row after the current one naming the one apply command, record it in
  the report, and continue with work that does not need it (or stop if the item does).
- **Tests** are never deleted, skipped or weakened except where the item names them by title (rewrite in place) or
  through `.claude/.test-retire`: after a pasted design-advisor ruling, write the exact paths the item names, one per
  line; delete or rename exactly those; delete the sentinel; then commit (`git commit` is denied while it exists).
- **Consultation.** Every ⚑ item and every universal trigger (plan §2.3) → `architecture-advisor`; every ⚑-design item
  and every design trigger (plan §2.3, triggers 1–6) → `design-advisor`. Launch the subagent with the plan's §2.4 brief
  (a design brief adds RULES, ARTBOARD, CAPTURES, MEASUREMENTS, JUDGE), in the background (a consultation can exceed
  ten minutes), paste its answer verbatim into the HANDOFF NOTE, then act on it. `OWNER MUST DECIDE` → mark
  the item `blocked` and stop. The subagents cannot read outside the repository: paste the excerpts they rely on and
  cite captures under CAPTURES.
- If a gate is still red after two fix attempts, park the work and stop: `git stash push --include-untracked -m
  'UX-<ID> wip'`, then `git stash show -p --include-untracked 'stash@{0}' > captures/wip/<ID>.patch` (gitignored WIP,
  never evidence); set the row to `blocked` with the pasted output and the patch path in its Notes; commit that tracker
  change alone and push. The next session re-applies the work (`git stash pop`, or `git apply captures/wip/<ID>.patch`
  when the stash is gone) once the blocker is resolved.
- `gh api` is used for GET requests only (until P0.2 lands no permission rule enforces it; after it the guard does).
- Bundle sizes: after any change under `src/core/**`, `src/host/**`, `src/extension.ts` or a webview, run
  `node esbuild.mjs --production --analyze` and paste the three sizes; a crossing is a stop-and-ask with the delta.

### 4.1 Evidence: numbers, never impressions

This replaces `RUN.md`'s visual-evidence rule. **A session never certifies a capture by looking at it.** A `UI` job
whose steps were skipped because the change touches only `docs/plans/**` (UX-P7.16) is no capture run and no rerun
candidate: its green is evidence for nothing visual, so no golden, `aria/` snapshot, README pool, hero, `docs/design/`
copy, "Visual evidence" or gate proof cites it, and a row set `done` in a docs-only pull request cites the run of the
commit that carried its code; a skip under UX-P7.16c cites that run (the `since <sha> (run <id>)` of its summaries).
After CI is green on the item's push:

1. `gh run download <run-id> -n ui-screenshots -D captures/<run-id>` and `gh run download <run-id> -n ui-log -D
   captures/<run-id>` (and the `ui-screenshots-<theme>-<part>`, `ui-screenshots-floor` and `ui-screenshots-macos-<look>` artifacts at a phase gate).
   Since UX-P7.16a both come from the aggregate `UI`, which merges the shard jobs `UI shard (A)`, `(B)` and `(C)`: never
   download a shard's own `ui-screenshots-<shard>` for evidence. The merged `ui-screenshots` holds `provenance.json`
   (each shard's job id, attempt, artifact ids and zip sha256, runner image, versions and bundle hash): paste it, with
   its sha256, beside the artifact names. The `ui-log` holds `ui-output.A.txt`, `ui-output.B.txt` and `ui-output.C.txt`
   (A and B the Modern capture pass, C the v2 suites), `ui-classic-output.txt`, `ui-merge.txt` and `ui-diff.txt`.
2. `shasum -a 256 captures/<run-id>/*.png` → keep the hashes; every PNG a decision cites is named with its run id and
   sha256. A local capture (macOS, DPR 2) is never evidence for pixels and never updates a golden.
3. Paste into the HANDOFF NOTE under "Visual evidence": the `[measure]` lines of the item's states (hard and
   flipped rules), the `[diff]` lines with the reason for any state above tolerance, the `[axe]` and `[keys]` lines,
   and the `design-judge` result (§4.3).
4. A golden is updated only from CAPTURES of a green CI run, in the item's commit, with the reason in the HANDOFF NOTE; a
   golden changed to make a diff pass without a CSS reason is design trigger 1.

### 4.2 The `hard`/`pending` flip rule

Every rule in `src/test/ui/v2/measure.ts` is, per state group, `hard` or `pending: <ID>`. Only the item named in a
`pending` status flips it to `hard`, in the commit that makes it green, and updates its row in the tracker's "Pending
measurement rules" table. Never flip a rule in another item, never set a `hard` rule back to `pending`, never change a
tolerance (written once in the helper) to go green: each is design trigger 1. The run's `ui-output.txt` prints the
pending list at its end; G-UI step 2 greps it for the item's ID (expected 0). Since UX-P7.16a each shard's log prints its
own list and `ui-merge.txt` prints them with their union: grep the entries printed after `[merge] pending list,
union of the shards: <n> lines` for the item's ID (expected none), not only the count line, and compare pending lists entry
by entry, never by count, since the union removes duplicates (design-advisor, 2026-12-19, ratified by the 48th entry).

### 4.3 The judge step (G-UI step 4)

Call the `Workflow` tool by name `design-judge` with `args`:

```json
{ "item": "<ID>", "runId": "<run-id>", "rubric": "docs/design/judge-rubric.md",
  "measurements": "captures/<run-id>/ui-output.<shard>.txt",
  "states": [ { "name": "<state>", "png": "captures/<run-id>/<state>.<theme>.<width>.png",
                "artboardPng": "docs/design/artboards/<state>.<theme>.<width>.png",
                "spec": "docs/design/artboards/<state>.spec.json", "sha256": "<hex>" } ] }
```

- `measurements` is the log of the shard that holds the states (UX-P7.16a: `uiShard` in `src/test/ui/v2/states.ts`; the
  classic cells' lines are in `ui-classic-output.txt`); states of two shards take one call per shard. The shard is chosen per
  cell, not per state name, by `uiShard(state, capture)` with the cell's theme, width and look (a state's Dark Modern
  default-width cell is in A, its other Modern cells in B; classic cells read `ui-classic-output.txt`, listing mode
  `ui-output.B.txt`); one call never mixes cells of two shards, and `measurements` is never `ui-merge.txt` or a
  concatenation of shard logs (design-advisor, 2026-12-19, ratified by the 48th entry).
- One entry per state the item touched (theme and width of its Tier A capture); at most 6 states per call (4 agents per
  state, ≤ 25 agents per run); more states → several calls, results merged. The README listing item (P6.5) passes
  `"mode": "listing"` with `artboardPng` and `spec` null. The P0.19 negative-control run uses screen mode with the
  committed artboards of the five states the ledger names (`main-installed-single`, `main-installed-all`,
  `main-transitive-expanded`, `main-updates`, `main-installed-details`). Only `main-installed-single` has one at
  P0 (round 1's composition A, corrected, rendered and specified by P0.27a as
  `main-installed-single.dark-modern.932.png` and `main-installed-single.dark-modern-classic.932.png` with
  `main-installed-single.spec.json`, the same file names as their captures); the others are
  recorded `pending artboard` and judged by the first item that commits their artboard. A state with no artboard of its own
  is judged in screen mode against the reference its earlier judge logs used (grep the state name in `docs/plans/judge-log/`;
  `main-installed-provisional` and `main-installed-revalidating` against `main-installed-all`, `main-updates-revalidating` against
  `main-updates`, the Consolidate list cells against `main-installed-all` and the Consolidate pane and dialog cells against
  `main-installed-details`), one look per call, the pairing written into the log's
  `note`; a provisional list's missing tab count is no finding (rubric §6).
- The result is `{ standing, refuted, singleJudge, incomplete, perState, counts }`. **An `incomplete` state is re-run,
  never clean.** Zero `incomplete` states is required; zero `standing` findings of severity `blocking` is required once
  the plan's D37 date is recorded in the tracker; before that every `standing` finding is fixed or carries a pasted
  design-advisor ruling. `singleJudge` findings are informational.
- The design-advisor may waive the judge step for an item that touched no named state (no cell moved, none added); its
  waiver is pasted into the item's note before the closing commit, never after it (UX-P5.fix-10 closed first and asked after).
- Write `docs/plans/judge-log/<ID>.json` in the format of `docs/design/judge-rubric.md` §9: every standing finding with
  a disposition (`fixed`, `refuted-by-measurement`, `accepted-as-design` with the ruling). Never edit the rubric.
- If P0.1 recorded that the workflow does not resolve, use the fallback of plan §2.9: one `design-advisor`
  consultation per batch of at most six states with the same paths and the rubric, answering in the judge's JSON shape;
  the judge log records the panel as `fallback`; never stop for it.

### 4.4 Pre-commit review

Before the commit of every ⚑, ⚑-design or contract item, and of any item whose staged diff exceeds 400 changed lines
counted without handoff notes, the tracker, docs and deleted drafts
(`git diff --cached --shortstat -- . ':(exclude)*.md' ':(exclude)docs/*' ':(exclude)*.draft'`), call
`precommit-review` with `args` `{ "range": "--cached", "item": "<ID>" }`. Fix every `blocking` finding before
committing, or consult the advisor the item names and paste the ruling; an `incomplete` review is re-run, never
committed on. **Fallback** when P0.1 recorded no `Workflow` tool: one `architecture-advisor` consultation with
`git diff --cached` pasted and the question "review this staged change for correctness against the item row and the
rules, test integrity and documentation duties; list blocking findings with file and line"; its blocking findings are
handled the same way. Never stop for the missing tool.

### 4.5 The optional browser pass

Only when the item's named states cannot show the behaviour (hover, drag, motion, a dialog sequence) or when the judge
and the measurements disagree: follow `docs/plans/browser-loop.md` (`node scripts/browser-loop.mjs` with its steps `prepare`, `wait`, `theme` and
`stop`, the `nuiget-web` launch entry, `code-server` 1.142.0). It is informational: it never certifies anything, the
ExTester captures are the gate of record, and the session records the judge's output, never its own impression. Until
the loop's probe step 9 proves a way to save a pane screenshot as a file, the judge scores ExTester captures only and
the pass yields notes for a new named state, not evidence.

### 4.6 Docs duties specific to the UX plan

- CHANGELOG under the audience rule (plan D40): a change the user cannot notice gets no entry; harness items add none.
- Every hook an item starts rendering moves from interaction model §8.1 into the §8 tables in the same change.
- Gotcha rows that backtick a path land only once the path exists (`npm run docs:check`).

## 5. Land the item

1. Commit with the `git-commit` skill: Conventional Commits; the body cites `UX-<ID>`, finding, rule and ADR IDs
   (example: `feat(webview/primitives): Toolbar end slot and symmetric insets (UX-P2.5, V2, V41, DS-INSET-2,
   ADR-010)`); trailer `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`, with the version of the model that
   ran. The commit includes the tracker row set to `done`, the HANDOFF NOTE, CHANGELOG and ARCHITECTURE changes. Put the
   commit's own SHA in the row's Commit column in the **next** item's commit. Before committing check `git status
   --porcelain --untracked-files=all` and add files by explicit path.
2. `git push -u origin <branch>`, the row's `labs/<row>` branch (§0; never `--force`).
3. Wait for CI on that push, the branch's push run (since UX-P7.16b the one run a push makes; a pull request adds none):
   `gh run list --branch <branch> --event push --limit 1 --json databaseId,headSha,status` until a run for the pushed SHA
   appears, then `gh run watch <id> --exit-status --interval 60`, in the foreground, in calls of at most
   ten minutes repeated until the run ends; never `run_in_background` and never a `sleep` loop: a turn that ends while
   a run is in progress releases the app's keep-awake hold and the owner's Mac idle-sleeps (2026-11-06, the P2.fix-8
   session lost a night this way). Green → §4.1 for UI items, then the next item.
   Red → `gh run view <id> --log-failed`; the known environmental failures of the gotcha table ("A red CI run is not
   always a code failure") are handled as it says (since UX-P7.16a a `UI` failure is read in its shard job, reruns and
   "a second identical failure on the same SHA" count per shard job, and `gh run rerun <id> --failed` reruns the red
   shard and the aggregate `UI`); otherwise fix forward in a new commit citing the same item, push,
   wait again; after two red runs mark the item `blocked` and stop. Never start the next item on a red branch.
   A green run whose job summary lists a `[retry]` line (the capture suite recovered one lost nuget.org answer from a
   fresh panel, UX-P7.13c) is pasted into the item's note with the cell's other log lines and attempt 1's screenshot
   (`retries/<file>.attempt1.png` in `ui-screenshots`, by artifact id, with its sha256 when it can be downloaded); it
   is never rerun, and nothing is adopted from that cell. A line labelled ` on a product-code commit` (the push or
   merge-base diff changes a file under `src/` outside `src/test/`, S1 of `docs/plans/handoff/P7.13c-rulings.md`) makes
   the run not green for the item: the next item does not start and its pull request does not merge until the note
   holds that evidence and the architecture-advisor's ruling that the lost answer is not the commit's own defect; a
   ruling that it may be is a fix in the same item, never a rerun. A second recovery in one run's `UI` shards together
   is a stop-and-ask with the lines pasted.

## 6. Phase boundaries

When the last row of a phase (or of a P5.x feature mini-phase: its plan rows `P5.x`, or `P5.xa` and `P5.xb`, with the fix rows
placed before its last one; a feature of one row is a boundary too, as UX-P5.4 and UX-P5.6 were) is `done` and CI is green,
before §3 picks the next item:

1. Run the plan's bold **P# gate** line. At every phase boundary P0–P7 (not after a P5.x mini-phase) also dispatch
   the full matrix, the 1.90.0 floor lane and the macOS lane:
   `gh workflow run ci.yml --ref labs/ux -f tier=B`, wait for it (`gh run watch <id> --exit-status --interval 60`, in the foreground as §5 step 3 waits) and download its
   artifacts into CAPTURES. The P0 gate also needs the UI job green twice on one SHA (`gh run rerun <id>` once, the
   flake budget) with identical `[measure]` output. Paste the results into the tracker under `## Phase gates`.
2. Call `phase-review` with `args` `{ "phase": "<phase>", "range": "<REVIEW RANGE>", "gateOutput": "<pasted gate
   output>" }`. Paste `advisors.architecture.answer` and `advisors.design.answer` verbatim and the
   `judgeDispositionRate` under `## Phase gates`; turn every `blocking` entry into a row `<phase>.fix-n` appended after
   the phase's last row; `INCOMPLETE` is re-run, never a pass. The non-blocking items are the planning session's: write them
   under the entry as "Rows awaiting placement"; an open row the review says must wait for a row ("placed before UX-P5.fix-43")
   is not started until the planning session has placed or dispositioned it, so §3 takes the next open row that does not wait
   and the report names the one skipped. If P0.1 recorded that the workflows do not resolve,
   launch both advisors directly with the brief `PHASE REVIEW <phase>`, the commit list and the gate output.
3. Fix the `fix-n` rows, re-run the gate, commit, push, wait for green CI, then tag: `git tag labs/ux-<phase>-done &&
   git push origin labs/ux-<phase>-done`.
4. The planning session, not the worker, refreshes the Design System artifact from the tagged commit and adds its row
   to `docs/design/artifacts.md` (the procedure is there); the worker's report names the tag so it can.
5. Continue with the next phase's first open row.

## 7. Stop conditions (end the turn with a report)

Stop, write the report in §8, and end the turn when any of these holds:

- An item became `blocked` (reason in its row), including an advisor's `OWNER MUST DECIDE`.
- **A before/after page awaits an answer:** P2.10 (`slice-1`) or P7.4 (`release`) was just committed. Since 2026-11-20 the
  planning session answers "better" or "not better" per state under the owner's delegation of every product and
  user-experience decision (the owner may overrule by a message); a "not better" becomes a failing harness rule, then a fix
  row.
- **A design decision awaits a pick:** a design-advisor ruling names a fork for a round. Since 2026-11-20 the planning
  session picks under the owner's delegation and records the pick in `docs/design/DECISIONS.md` as delegated (rounds 1
  and 2 precede the plan; nothing else asks the owner for taste). Publishing, merging, `main`, the rulesets, the settings
  files and money stay the owner's (2026-12-05: for the 2.0.0 release he delegated the publish, the tag and the GitHub
  release to the planning session, and the merge to it or his own click, ADR-000 D9 as amended by UX-P7.4c; the rulesets,
  the settings files and money stay his; a worker never does any of them).
- **The next row the work depends on is an owner-action row** (a row added for a patch the session wrote).
  P0.0 does not stop the session: rows that do not need it continue, and P0.28 waits.
- P2.11 re-based the plan above 150 % of its total: the owner cuts features.
- The release pull request is open (P7.5): the owner replaces the `main` ruleset's required check `E2E (1.85.0)` with
  `E2E (1.90.0)` (the floor raise, plan D54), then merges and publishes (2026-12-05: the swap is his, or the planning
  session's in the browser pane on his instruction; the merge his click or the planning session's; the publish the
  planning session's `publish.yml` run; ADR-000 D9 as amended by UX-P7.4c; the worker stops here either way).
- A permission prompt was denied, a toolchain check failed, or a `main` merge needs the owner (§2.2).
- The session's context was compacted twice (re-read this file and the tracker after each compaction; after the
  second, finish the current item, land it, and stop so a fresh session continues).

Otherwise continue to the next item. Do not pause to ask whether to continue.

## 8. Report format (last message of the session)

```text
Branch: labs/ux @ <sha>
Items closed this session: <IDs with SHAs>
Items in progress/blocked: <ID: one-line reason>
Gates run: <command → result, one per line; SKIPPED entries with reasons>
CI: <run ids and conclusions>
Captures cited: <captures/<run-id>/… with sha256, or none>
Rules flipped to hard: <rule@state-group: item, or none>
Judge: <item: standing/refuted/incomplete counts, or none>
Advisor consultations: <item: question → decision>
Tools: code-server --version → <result>
Next open item: <ID>   Start the next session at effort: <High|xhigh>   Owner action needed: <none | …>
```

The effort is `xhigh` while the next open item is a P0 row, `High` otherwise. "Owner action needed" names the exact
action: the patch to apply with its command, the before/after page to answer with its path, the decision with its
alternatives, or the release PR to merge.

## 9. Owner-side setup (once) and routine

- Once: `/model claude-opus-5-5`, then `/advisor claude-opus-5-5`, the latest Opus (the advisor choice persists in
  `~/.claude/settings.json`). Apply `patches/settings-and-launch.patch` on `labs/ux` before the first session
  (`git -C ~/github/nuiget apply patches/settings-and-launch.patch`).
- Each session: a new session on the repository folder, worktree unchecked, Opus 5.5, permission mode Auto, ultracode
  **off**; effort as the last report's final line says (`xhigh` for P0, `High` afterwards). Paste the one-line prompt
  and leave it. When it stops, read the last line of its report; if it names an action, do it; then start a new
  session and paste the same line.
- The owner has opted in to the session running the saved workflows `design-judge`, `precommit-review` and
  `phase-review` by name without asking; the session never runs any other workflow and never edits one (the owner's files; a
  correction goes to the owner as a patch).
- Progress is visible at any time in `docs/plans/STATUS-ux.md` on `labs/ux`. Publishing, force-push, pushes to
  `main`, merging and closing pull requests stay with the owner (2026-12-05: for the 2.0.0 release the publish, the tag
  and the GitHub release are the planning session's on his instruction, ADR-000 D9 as amended by UX-P7.4c; never a worker's).

## 10. The faster flow (from the first row started after P7.15 is `done`)

The owner approved steps 1 to 3 of the research thread "Speed up the development workflow" on 2026-12-19 ("fixa alla
tre", 16:52Z; "eller fixa allt i rapporten menar jag", 16:53Z) and ruled out every change that costs protection ("gör
inte det som kostar skydd", "spara det till senare", 16:53Z). Both advisors ruled on this section on 2026-12-19
(verbatim in `docs/plans/handoff/faster-flow-rulings.md`). It applies to every row started after P7.15 is `done`;
before that the earlier sections apply as written. Where it and an earlier section disagree, this section wins.

It amends: §1 (what the start reads), §3 (§3.2 and §3.3: a row a §10.4 start line names, a row a §10.3 thread places
itself, two implementing threads at once), §4 (the baseline gates, with plan §2.2 step 3), §5 (where the closing
evidence and the planning thread's record are written, and when a merge waits for `main`'s run), and who places a
row (§10.3). Every other gate, consultation, stop condition and evidence rule of §4, §4.1 to §4.4 and §7 stays as
written.

### 10.1 Start

1. §1.4's reading of the tracker is done in part (the file is over 1.5 MB and is never read whole): the table; the
   row with its Notes; every entry and note the row names; `grep -n 'UX-<ID>' docs/plans/STATUS-ux.md` with the
   paragraph of each hit read (a later entry can amend a row that does not name it back); the current phase's
   `## Phase gates` entry with its "Rows awaiting placement" (§3.2); and the newest entry. The plan's §1 to §4 as
   before.
2. The baseline gates (plan §2.2 step 3) are not run before the edit when all of these hold, each pasted into the
   note: `git rev-parse HEAD` equals `git rev-parse origin/main` after `git fetch`; `main`'s push run for that SHA is
   `completed` with conclusion `success` on its latest attempt (`gh run list --branch main --commit <sha> --json
   databaseId,status,conclusion,attempt`); and `npm ci` has run first when `node_modules/.package-lock.json` differs
   from `package-lock.json`. They are run as before when any of these fails and when the item resumes an
   `in-progress` row (§3.1). When a gate is red after the edit, that gate runs once on the clean tree (`git stash push
   --include-untracked`, the gate, `git stash pop`) before any fix, and its output is pasted. A gate red on the clean
   tree is plan §2.2 step 3's "red before you touched anything": stop and ask; it is never charged to the item and
   never fixed in it. What the skip gives up is only the early proof of the local environment.

### 10.2 The closing commit, the record and the merge

1. Until UX-P7.16c is `done`, the closing commit (the evidence, the judge log, the row's Commit column) and the
   planning thread's record in a docs(plans) pull request of its own run as §5 and §6 say.
2. Once UX-P7.16c is `done`, a commit that changes only `docs/plans/**` after a fully tested commit of the same
   branch runs Lint, Test and Build & Package and skips the E2E and UI work, and its summaries name the run it rests
   on. The planning thread then writes its record as a commit on the implementing branch (only `docs/plans/**`),
   pushed only after the branch head's run has ended green (a push during that run cancels it, and the record commit
   then runs everything); it waits for that push's run and squash-merges the one pull request; there is no second
   pull request. The entry names the pull request; the squash SHA is read from `main` and written by the next entry
   that touches the row. Before the merge it reads the job summary of the run the skip names for `[retry] … on a
   product-code commit` lines (a skipped head prints none; §5.3 still applies to them). A record that finds a defect
   sends it back as today (the implementing thread, a fix row or a stop). The planning thread never pushes a change
   outside `docs/plans/**` onto an implementing branch, except a merge of `origin/main` under step 3 whose conflict
   resolutions lie only in `docs/plans/**`.
3. **Up to date before every merge** (once UX-P7.16b is `done`). Before any squash merge the planning thread pastes
   `git merge-base --is-ancestor origin/main <head>` with exit 0. Otherwise it runs `git merge --no-edit
   origin/main` on the branch locally (never a rebase, never GitHub's update-branch call: the guard refuses it),
   resolves conflicts only in `docs/plans/**` (a tracker conflict keeps both sides; any other conflict sends the
   branch back to its implementing thread), pushes the merge, waits for that merge's push run and verifies the item
   on that run. After the merge it pastes `git rev-parse origin/main^{tree}` equal to `git rev-parse <head>^{tree}`.
4. The planning thread hands back without waiting for `main`'s run only when step 3's tree equality is pasted
   (`main`'s tree is then the one the branch's run tested); otherwise it waits for `main`'s run as before. When it
   does not wait, `main`'s run is read by the next implementing thread at its start (§10.1.2) and by the next
   planning thread before its next merge; a red or cancelled `main` run stops the chain.

### 10.3 Small changes

A small change goes from the owner's words to a pull request in one thread, with no placing pull request before it.

1. **It qualifies** when all of these hold, checked before the first edit and again before each commit:
   - at most 50 changed lines under `src/**` outside `src/test/ui/v2/golden/**` and `src/test/ui/v2/aria/**`, counted
     with §4.4's command (`git diff --shortstat` with its exclusions);
   - no file under `src/core/**`, `src/host/**`, `src/extension.ts`, `src/protocol/**`, `src/core/contracts.ts`, `docs/adr/**`, `scripts/**`, `.github/**`,
     `.claude/**`, `CLAUDE.md`, `package.json`, `package-lock.json`, `esbuild.mjs`, `eslint.config.mjs`,
     `vitest.config.mts`, `tsconfig*.json`, `.vscodeignore`, `src/test/lint/**`, `src/test/harness/**`, `docs/ux/**`,
     `docs/design/**` (except a `DECISIONS.md` row the opening ruling orders), `README.md` text, or `docs/plans/**`
     (except the row and its note); under `src/test/ui/v2/**` only goldens and `aria/` snapshots adopted from CI
     (so no new named state, no `KEYS_EXPECTED`, `AXE_*` or `CONTRAST_*` entry and no change to a reach);
   - no edit of an existing test's assertion;
   - no token added, renamed or re-valued (design trigger 2), no exported `*Props` of a primitive changed (trigger
     5), no override of a primitive's declaration, nothing added to `css-audit-baseline.json` (removing an entry is
     allowed), no measurement status, tolerance, rule text or judge rubric changed; golden status unchanged (a moved
     `approved` cell is re-adopted `--status approved` under a pasted GOLDEN ruling, a `baseline` cell stays
     `baseline`);
   - no sentinel, no release.
   A row over any limit stops and goes to a planning thread. A row that changes a screen file (a README screen group,
   `resources/readme/manifest.json`) runs `check-readme-images.mjs --await` in its work commit and re-adopts the
   pool and, once UX-P7.14c is `done`, the hero from one run, as the gotcha row "A README image made stale" says:
   since UX-P7.14b no push run writes the hero, so that run is one `hero=true` dispatch on the last push, whose
   `ui-screenshots` and `hero` artifacts are both taken by id (rulings `docs/plans/handoff/P7.14-rulings.md` §1 DO
   30). Such a dispatch counts as a dispatch under §10.4.1.
2. **The start and the opening ruling.** The coordinator starts the thread with the owner's message attached and the
   line "Read docs/plans/RUN-ux.md §10.3 and make this small change; the row runs on a branch from origin/main
   through a pull request, as the project instructions say." A small-change thread is an implementing thread: it
   starts only when no implementing thread runs (§10.4.4). It reads §10.1's files and checks the criteria; when one
   fails it stops and reports, and a planning thread places the row as usual. A row marked ⚑-design (step 3) asks the
   design-advisor for its opening ruling before the first edit of any product file; the brief carries the owner's
   words, the drafted row (files, Gate), the named states the change is expected to move and the output of `node
   scripts/check-rule-coverage.mjs --states <list>` (trigger 6 settled before the edit). The ruling confirms that the
   row qualifies (no token, no `*Props`, no override of a primitive's declaration, a ramp step for any spacing) and
   lists the cells it expects to move. A batch may send one brief with one question per row; the answer is pasted
   verbatim into each row's note. Every other consultation §4 asks for is made before the edit it concerns.
3. **The row.** The thread writes the row itself, after the table's last row, in the work commit: the owner's words
   verbatim with their date and time in UTC (a coordinator's paraphrase is not enough; never a link to a chat), the
   files, the Gate, the marks, and the Notes line "Placed by the implementing thread under RUN-ux §10.3 on the owner's
   words of <date and time>". A row is ⚑-design and runs G-UI (plan §2.8) when it changes a file under `src/webview/**`
   other than `*.test.ts(x)` and `testSupport.ts`, or a file a README screen group covers (host rendering is excluded by
   step 1); this is a rule of this section, not of plan §2.8. A row that changes only tests needs no mark.
4. **Several at once.** Up to three small changes may share one branch and one pull request when they touch the same
   surface or area: one row and one work commit each, and at most 400 changed lines for the whole batch (§4.4's
   count). `precommit-review` runs with `--cached` before each row's commit; a review of the range afterwards does
   not replace it. Each row that changes a file of a screen group runs `--await <group> UX-<its id>` in its own
   commit, so the mark always names an open row of the batch; rows are set `done` only in the closing commit, after
   `--adopt` has cleared the mark. One CI run on the last push is the batch's run (with the `hero=true` dispatch of
   step 1 when a screen file changed); each row's note cites it with its own states' lines.
   - **Judge:** at most six states per `design-judge` call, as many calls as the touched states need, never fewer
     states judged than touched; the call's `item` may name the batch. One `docs/plans/judge-log/<ID>.json` per row
     with its own states; a state two rows claim is judged once, appears in both logs, and each log's `note` names
     the shared call. An `incomplete` state is re-run.
   - **Attribution:** each row's note lists its cells with the reason. Every cell with a non-zero `[diff]` in the
     batch's run is claimed by at least one row, and a cell claimed by two rows has a reason naming both. A moved
     cell no row claims stops the batch; so does any hard red, axe, `[aria] … differs` or `[keys]` reading that more
     than one row's diff can reach: the batch is split into pull requests of one row each, never merged red. A
     reading is never attributed by a local capture or a local bisect.
   - **Adoption:** after the batch's run is green, one design-advisor consultation for the batch (the GOLDEN
     approvals, the `aria/` rulings, the judge dispositions, any §4.3 waiver), pasted before the adopting commit.
     Then one adopting commit takes every moved golden, every `aria/` snapshot and the README pool (with the hero)
     from that one run by artifact id, never from an intermediate push, a second run or a shard artifact, and never
     one adopting commit per row. Only the moved cells are adopted: their crops and sidecars are copied into their
     own folder before `--adopt`, so the run ids in `index.json` stay for the cells that did not move. The README
     re-pin follows in the closing commit.
   - A merged batch is one squash commit on `main`: reverting one row is a new pull request.
5. **Triggers.** Design triggers 1, 4 and 6 are consultations; the row continues only when the ruling needs no change
   outside step 1's criteria. Triggers 2, 3 and 5, a universal stop-and-ask trigger (plan §2.3), or a ruling that
   needs such a change stop the thread with a §8 report, and a planning thread places the rest. The planning thread
   verifies and merges as §10.2 says.

### 10.4 Two rows at once (once UX-P7.16b is `done`)

1. The planning thread may name two open rows as a parallel pair in its hand-back ("next: <row> and <row>,
   parallel"), and the coordinator then starts two implementing threads. A pair qualifies only when all of these hold:
   neither row is ⚑, a contract or sentinel item, a release or a phase boundary; neither waits for the other; their
   file lists do not overlap, each one's own tracker row and note aside and the docs-duty files counted (`CHANGELOG.md`,
   `ARCHITECTURE.md`, `.github/copilot-instructions.md`, `README.md`, `docs/plans/regression-matrix.md`,
   `src/test/ui/v2/golden/index.json`, `css-audit-baseline.json`, `benchmarks/baseline.json`, the ceilings in
   `esbuild.mjs`, `axe-rule-coverage.json`); at most one row of the pair runs G-UI or changes a file a README screen
   group covers; each thread runs on its own cloud instance, never two worktrees or sessions on one machine (they
   would share `/tmp/nuiget-ui`, `captures/`, the display and the ports); and no `workflow_dispatch` of any kind
   (`tier=B`, `hero=true`, `negative_sha`) runs while both threads run: a row's `hero=true` dispatch waits until the
   other thread has stopped.
2. Each thread is started with its row in the start line ("… take row UX-<ID> …") and takes that row, not §3.2's
   first open row; it writes only its own row line and its own note in the tracker.
3. The planning thread verifies and merges one at a time, the G-UI row first when both are ready. Before it merges
   the second it brings that branch up to date by §10.2.3's local merge; tracker conflicts keep both sides, any other
   conflict is a stop and the second row is re-run alone. The merge commit's full run is the second row's run of
   record: its `[measure]`, `[diff]` and `[axe]` lines are re-pasted from it, and a red there is fixed in that row's
   own thread, never merged. When the G-UI row is merged second, its update run must show `[diff]` within tolerance
   (0 px outside masks) for every judged cell, no `[aria] … differs` and no hard red; then its judge result and
   adoption from the earlier run stand, and any moved cell is a stop and the row is re-run alone.
4. Never more than two implementing threads, small-change threads included. A §10.3 thread never runs beside another
   implementing thread, and its row is never one of a pair.
