# The faster flow: the advisors' rulings (RUN-ux §10, UX-P7.16b, UX-P7.16c)

Written by the research thread "Speed up the development workflow", acting as a planning thread on the coordinator's
brief (the 56th entry of `docs/plans/STATUS-ux.md`), 2026-12-19, in a cloud session. The owner approved steps 1 to 3
of that thread's report with "fixa alla tre" (2026-12-19 16:52Z) and ruled out every change that costs protection
("gör inte det som kostar skydd", 16:53Z). This file holds the two briefs and the two answers, each verbatim. Both
answers were applied in full to RUN-ux §10, row P7.16b and row P7.16c; where they touch the same text, the stricter
reading was taken (§10.3.1 excludes `src/host/**` as a whole, so the design-advisor's "`src/host/**` rendering"
scope of DO 1 never applies to a small change). They are the opening ⚑ consultation of UX-P7.16c and amend the
P7.16b row's (`docs/plans/handoff/P7.16-rulings.md`).

## §0 The briefs

### §0.1 The architecture-advisor's brief

Repository: /home/user/nuiget, branch labs/plans-faster-flow (from origin/main 345f5af1), uncommitted working tree. Read-only consultation.

ITEM: Placement of the owner's "faster flow" (a planning-thread change: RUN-ux §10 text, row UX-P7.16b released, new row UX-P7.16c, project-instruction text)          GATE STATUS: nothing run yet; docs/plans only
OBSERVED: Measured on rows UX-P7.13a to UX-P7.14a (PRs 74-90): ~90 min per row; work 32 %, CI on code 28 %, CI again on the closing commit 17 %, planning thread + record PR 23 %; gaps between threads < 30 s. 6 of 7 closing commits changed only docs/plans/STATUS-ux.md and a handoff note, yet re-ran full UI (15-28 min), e.g. push run 50464162749 on f8fe2d5 ran its three UI shards, because scripts/ci-changes.mjs diffs from the merge base with origin/main. Push + pull_request double runs: the PR run finished 3-4 min after the push run on every one of the four latest rows. The owner (2026-12-19 16:52Z, verbatim) "fixa alla tre" on a report whose steps were: step 1 "ingen extra CI-körning på den sista anteckningscommiten, en körning per push i stället för två, tracker-raden i samma PR som ändringen, och en lättare start för trådarna"; step 2 "ett snabbspår för små ändringar, och flera små rader i samma PR"; step 3 "oberoende rader körs samtidigt". Then 16:53Z "gör inte det som kostar skydd" and "spara det till senare" (the protection-costing items are not placed). Timing constraint from the coordinator: UX-P7.14c is running now and release P7.15 follows; nothing may change what they depend on; text takes effect for rows started after P7.15 is done; CI rows land after 2.0.3 is published.
FILES:
- docs/plans/RUN-ux.md: the new §10 at the end of the file (lines ~372-446, the draft under review). Please read it whole.
- docs/plans/STATUS-ux.md line 314 (row P7.16b as placed) — the draft releases its owner-answer hold by adding to its Notes: "**Released 2026-12-19 by the 56th entry:** the owner's answer, verbatim: "fixa alla tre" (2026-12-19 16:52Z), on a report whose step 1 read "en körning per push i stället för två"; quoted here as RUN-ux §3 asks, so the row is no longer passed over."
- scripts/ci-changes.mjs, .github/workflows/ci.yml lines 1-35 and 225-260, src/test/lint/ci-changes.test.ts, src/test/lint/ci-workflow.test.ts, docs/plans/handoff/P7.16-rulings.md (your earlier rulings for P7.16/16a/16b).
- Draft row UX-P7.16c, to be placed right after P7.16b (before P7.fix-12):
"""
$(cat would not work here)
"""
(The full draft row text is pasted below.)

DRAFT ROW P7.16c ITEM CELL: ⚑ A commit that changes only `docs/plans/**` after a fully tested commit of its branch skips the E2E and UI work (the owner's words of 2026-12-19, Notes; RUN-ux §10.2): on a branch push, `scripts/ci-changes.mjs` finds the newest commit of `git rev-list --first-parent <merge base with origin/main>..HEAD^` whose `CI` push run on that branch concluded `success` on its latest attempt and ran its UI work (the aggregate `UI` job's merge step concluded `success`, not `skipped`), read through the REST API with the job's `GITHUB_TOKEN`; when `git diff --name-only --no-renames <that commit> HEAD` is non-empty and every path starts with exactly `docs/plans/`, it prints `docs_only=true` with a reason naming that commit and its run. Every other case leaves the decision to UX-P7.16's merge-base rule, which stays as it is: no such commit or run, a run of another workflow, event or branch, a run still in progress, an API or git error, an empty list. It fails closed: an error is never `true`. `product_code` (UX-P7.13c S1) keeps its merge-base diff. The `changes` job alone gains `permissions: { contents: read, actions: read }`; the workflow's `permissions` stay `contents: read`. Tests: ci-changes.test.ts (each fail-closed case, a rename out of docs/plans/, a tested ancestor two commits back, a red latest attempt over a green first one, a run whose UI work was skipped), ci-workflow.test.ts (the changes job's permissions exactly those two, no other job's changed, no paths filter, no job-level if: other than ${{ !cancelled() }}); the gotcha row "A required job skipped"; RUN-ux §4.1's docs-only sentence unchanged in meaning; ARCHITECTURE.md where it names the rule; note docs/plans/handoff/P7.16c.md. Never a prefix wider than docs/plans/, a paths filter, a cache of the decision across runs, a read of a pull_request or workflow_dispatch run, or an edit of ruleset 12524593 or 14504177.
DRAFT NOTES (abridged): placed after the owner's words; "after P7.16b" hold (every run read is a push run). Gate: baseline gates; the two lint tests; npm test, check-types, docs:check; precommit-review; a negative proof first (a note-only commit pushed while the work commit's run is in progress: cancel-in-progress cancels it, the note commit prints docs_only=false with the merge-base reason and runs everything), then the positive proof (after the work commit's run is green, a note-only commit prints docs_only=true naming the work commit and run; E2E/UI report success with "not run"; Build & Package runs). After the merge: RUN-ux §10.2.2 in force.

- Draft project-instruction text (the coordinator applies it; not in the repo): roles gain a "Small-change thread" under RUN-ux §10.3; the planning thread's record becomes a commit on the implementing branch once P7.16c is done; it does not wait for main's run after a merge; "One implementation thread at a time" becomes "At most two implementation threads at once, and two only for a pair a planning thread named as parallel under RUN-ux §10.4 once UX-P7.16b is done; otherwise one. Never two threads on the same row or the same files. ⚑ rows, contract and sentinel rows, releases and phase boundaries run alone, and never beside a Tier B dispatch."

CONTRACT/ADR/DECISION IN PLAY: your P7.16 rulings (fail-closed changes job; prefix exactly docs/plans/; never a job-level if on a required name; sidecars keep the branch commit); RUN-ux §3.3 "Never run two items at once"; RUN-ux §5.3 waiting rules; UX-P7.13c S1 (product_code by merge base); ruleset 12524593 strict=false, squash-only.
OPTIONS I SEE: 1) place as drafted; 2) place with changes you name; 3) leave a part out as costing protection (the owner ruled those out).
QUESTION: Does each part of the draft (RUN-ux §10.1 to §10.4, the P7.16b release, row P7.16c, the instruction text) keep today's protection and the P7.16 rulings, and what must change before it is committed? Answer with DO / DO NOT lists and, for §10.4 and P7.16c, any precondition or test I have missed (for example: does cancel-in-progress, a rerun of one shard, the update-branch merge commit, or a force-push break the "newest fully tested ancestor" rule; is reading run data with GITHUB_TOKEN inside the changes job acceptable; does skipping the baseline gates under §10.1 lose anything).

### §0.2 The design-advisor's brief

Repository: /home/user/nuiget, branch labs/plans-faster-flow (from origin/main 345f5af1), uncommitted working tree. Read-only consultation.

ITEM: Placement of the owner's "faster flow": the new RUN-ux §10 (docs/plans/RUN-ux.md, at the end of the file, lines ~372-446; please read it whole)          GATE STATUS: nothing run; docs/plans only
OBSERVED: The owner approved (2026-12-19 16:52Z, verbatim "fixa alla tre") three steps to make the workflow faster: step 1 no extra CI on the docs-only closing commit, one run per push, the record in the same PR, a lighter thread start; step 2 a fast lane for small changes and several small rows in one PR; step 3 independent rows in parallel. At 16:53Z: "gör inte det som kostar skydd" (do nothing that costs protection) and "spara det till senare" for those items (not placed: auto-merge without a planning thread, no CI run after a golden adoption, more UI shard splits, coarser rows/shorter rulings, path-scoped split of the instructions file). His motivating example: two tiny CSS changes on two rows take ~3 hours today. Nothing changes for UX-P7.14c (running) or the release P7.15; §10 applies to rows started after P7.15 is done.
FILES: docs/plans/RUN-ux.md §4.1 (evidence), §4.3 (judge step, waiver "pasted into the item's note before the closing commit, never after it"), §4.4, §10 (draft). docs/plans/2026-10-23-nuiget-ux-execution-plan.md §2.3 (design stop-and-ask triggers) and §2.8 (G-UI). CLAUDE.md "Design stop-and-ask triggers". .github/copilot-instructions.md rows "A golden replaced", "A README image made stale", "An axe violation or an ARIA change in a capture".
CONTRACT/ADR/DECISION IN PLAY: G-UI steps (CSS lint baseline, hard measurements, self-regression diff, design-judge, axe + keyboard path, Tier A captures); golden and aria adoption only from a green CI run with a ruling where required; README pool adoption from one run; "one run, one commit" for the pool; design triggers 1-6.
OPTIONS I SEE: 1) commit §10 as drafted; 2) commit with the changes you name; 3) take a part out as costing design protection.
QUESTION: Do §10.3 (small changes: a thread places its own row; up to three small rows in one PR with one design-judge call holding several rows' states) and §10.4 (two rows in parallel; at most one re-adopting goldens, aria snapshots or the README pool; the second branch updated with main by a merge and re-run before its merge) keep every design protection of G-UI, the adoption rules and the triggers, and what must change before it is committed? In particular: is a ⚑-design mark for every change under src/webview/** right for the fast lane, must the fast lane require the design-advisor's opening ruling before a visual edit, and can a golden/aria adoption for two rows in one PR stay "one run, one commit"? Answer with DO / DO NOT lists.

## §1 The design-advisor's ruling (2026-12-19)

DECISION: Option 2. Commit §10 with the changes listed under DO. Nothing in §10.3 or §10.4 has to come out. As drafted, though, §10.3.4 and §10.4.1 lose three protections:
- tying each moved cell to the row that moved it;
- the "one run, one commit" source of the README pool and the hero;
- the design-advisor's ruling on re-adopting an `approved` golden.
On your three questions:
- (a) Yes, mark every fast-lane row ⚑-design when it changes something that can be drawn (scope in DO 1). Write it as a rule of §10 itself: the plan does not say this, although §10.3.3's parenthesis claims it does.
- (b) Yes, require the design-advisor's opening ruling, and get it before the first edit of any product file of the row, not only before "the visual edit".
- (c) Yes, a golden or `aria/` adoption for two or three rows in one pull request stays "one run, one commit", but only as one adopting commit from the batch's one green run (DO 6 to 9).

WHY: Moving placement into the implementing thread is the one protection §10.3 removes. Today the planning thread reads the change before it is made and sets its marks; in the fast lane the opening ⚑-design ruling has to do that job. The tracker shows the gap. P7.fix-9 was a two-line CSS fix, placed without ⚑-design, with the design-advisor unavailable. Its first run, 48118665488, went red on `DS-GRID-1@main-browse-multi-install-dialog: 2 off-ramp (… padding-left 3px; … margin-left -3px)` and was fixed forward by bc9cc388. Choosing a ramp step is exactly what an opening ruling decides before the edit.

The README pool is missing from §10.3.1. `resources/readme/manifest.json` gives the `main` group the globs `src/webview/main/**` and `src/webview/shared/**`, and the `sidebar` group `src/webview/sidebar/**` and `src/webview/shared/**`. So every product change under `src/webview/**` makes at least one group stale and must re-adopt the pool from its own green run. After UX-P7.14c the hero is part of the pool, names both groups, and must come from the same run as the pool (P7.14 rulings §1 DO 30; the design-advisor accepted a hero made only by dispatch). P7.fix-9 shows what this costs: 9352f2c0 re-adopted the pool and a closing commit re-pinned the README URLs to it.

On golden status: `src/test/ui/v2/golden/index.json` holds 143 `approved` and 4 `baseline`. `compare-goldens.mjs --adopt` takes one `--status` per call and copies every crop in the folder. A moved `approved` cell therefore needs a GOLDEN ruling. Re-adopting it as `baseline` would quietly lower its status.

On the awaiting mark: `setAwaiting` in `scripts/check-readme-images.mjs` (lines 109-129) keeps one item per group and overwrites it without refusing. A batch works only if the mark is written in a set order.

On attribution: a cloud capture is evidence for nothing (gotcha "A cloud session without the toolchain"). The "bisected locally" fallback in §10.3.4 cannot tie a UI reading to a commit.

On §10.4: two rows that both change a screen file both make the pool stale. So "at most one re-adopts the pool" in practice means at most one row of a pair may run G-UI. Say that outright.

On §10.3.5: "stops the thread as §7 says" has no target, because §7 does not list design triggers.

DO:
1. In §10.3.3, replace the parenthesis with §10's own rule. A fast-lane row is ⚑-design and runs G-UI (plan §2.8) when it changes any of these:
   - a file under `src/webview/**` other than `*.test.ts(x)` and `testSupport.ts`;
   - `src/host/**` rendering (webview HTML, menu or picker text);
   - a file a README screen group covers.
   A row that changes only tests needs no mark.
2. In §10.3.2, the opening design-advisor consultation comes before the first edit of a product file. Its brief carries:
   - the owner's words and the drafted row (files, Gate);
   - the named states the change is expected to move;
   - the output of `node scripts/check-rule-coverage.mjs --states <list>`, which settles trigger 6 before the edit.
   The ruling confirms that the row qualifies (no token, no `*Props`, no override of a primitive's declaration, a ramp step for any spacing) and lists the cells it expects to move. A batch may send one brief for all its rows, with one question per row; the answer is pasted verbatim into each row's note.
3. In §10.3.1, make every criterion decidable:
   - "at most 50 changed lines by `git diff --shortstat` with §4.4's exclusions", checked again before each commit; a row over the limit stops and goes to a planning thread;
   - also excluded: `docs/design/**` (except a `DECISIONS.md` row that the ruling orders), `docs/ux/interaction-model.md` behaviour sections, `README.md` text, and `src/test/ui/v2/{states,measure,a11y,contrast,artboards}.ts` and `src/test/ui/v2/capture/**`. This means no new named state, no `KEYS_EXPECTED`, `AXE_*` or `CONTRAST_*` entry, and no change to a reach;
   - nothing added to `css-audit-baseline.json` (removing an entry is allowed);
   - "golden status unchanged" means a re-adopted `approved` cell is adopted `--status approved` under a pasted GOLDEN ruling, and a `baseline` cell stays `baseline`.
4. In §10.3.1, name the pool duty. Every row that changes a screen file runs `check-readme-images.mjs --await` and re-adopts the pool and, after UX-P7.14c, the hero from one run, as the gotcha row "A README image made stale" says. Before §10.3 is first used, write down which run supplies the hero after UX-P7.14c (a push run, or a `hero=true` dispatch). Say whether such a dispatch counts as the "Tier B dispatch" of §10.4.1.
5. In §10.3.5, make one precise line. Design triggers 1, 4 and 6 are consultations, and the row continues only if the ruling needs no change outside §10.3.1. Triggers 2, 3 and 5, a universal trigger, or a ruling that needs such a change stop the thread, and a planning thread places the rest.
6. In §10.3.4, after the batch's one green run on the last push, make one adopting commit. It takes every moved golden, every `aria/` snapshot and the README pool (with the hero) from that run, by artifact id, and nothing from an intermediate push or a second run. The README re-pin comes in the closing commit after it. Each row's work commit stays separate. Never write one adopting commit per row.
7. Adopt only the cells the batch moved. Copy those crops and sidecars into their own folder before `--adopt`, so the run ids in `index.json` do not change for cells that did not move.
8. Make attribution a rule. Each row's note lists its cells with the reason. Every cell with a non-zero `[diff]` in the batch run is claimed by at least one row, and a cell claimed by two rows has a reason that names both. A moved cell that no row claims stops the batch. So does any hard red, axe, `[aria] … differs` or `[keys]` reading that more than one row's diff can reach: split the batch into pull requests of one row each. Never attribute a reading by a local capture.
9. Write the awaiting mark in order. Each row that changes a file of a group runs `--await <group> UX-<its id>` in its own commit, so the mark always names an open row of the batch and every commit stays green on Lint. Rows are set `done` only in the closing commit, after `--adopt` has cleared the mark.
10. Judge (§10.3.4): "at most six states per call, as many calls as the touched states need; never fewer states judged than touched". The call's `item` label may name the batch, since the workflow uses it in labels and crop file names only. Write one `docs/plans/judge-log/<ID>.json` per row, holding its own states; a state two rows claim appears in both logs, and each log's `note` names the shared call. An `incomplete` state is re-run.
11. After the batch's run, make one design-advisor consultation for the batch. It covers the GOLDEN approvals, the `aria/` rulings, the judge dispositions and any §4.3 waiver, and is pasted before the adopting commit.
12. §4.4 order: `precommit-review` with `--cached` before each row's commit, since each webview row is ⚑-design. The 400-line limit counts the whole batch. A review of the range afterwards does not replace it.
13. In §10.4.1, say "at most one row of the pair runs G-UI or changes a file a README screen group covers". That implies the golden, `aria/` and pool clause.
14. In §10.4.3, merge the G-UI row first when both are ready. If it is merged second, its update run must show `[diff]` within tolerance (0 px outside masks) for every judged cell, no `[aria] … differs` and no hard red. Then the judge result and the adoption from the earlier run stand. Any moved cell is a stop, and the row is re-run alone.
15. Add a line to §10.4: a §10.3 thread never runs beside another implementing thread. Its row is not in the table when a pair is checked.

DO NOT:
- Do not let the implementing thread decide by itself that a webview change needs no ⚑-design or no G-UI.
- Do not adopt moved `approved` goldens as `baseline`, or adopt any cell without a pasted ruling where G-UI step 3 or 5 requires one.
- Do not adopt goldens, `aria/` snapshots, the pool or the hero from two runs, from an intermediate push, from a shard artifact, or in one commit per row.
- Do not read "at most six" as a cap on the states judged.
- Do not use local captures or a local bisect to tie a UI reading to a row.
- Do not pair two rows that both run G-UI, or two rows that both change a README screen group.
- Do not defer the pool or hero re-adoption to a later "refresh" row. That would leave a group stale on `main` between releases and loosen the screen-file check, which costs protection and is outside §10.
- Do not say that plan §2.8 makes every `src/webview/**` change ⚑-design. It does not.

CONTRACT CHANGE: none. `docs/plans/RUN-ux.md` only. These parts are the architecture-advisor's: §10.1, §10.2, the per-row versus range `precommit-review` (DO 12), and §10.4.3's update-branch and its "a conflict other than the tracker is a stop". That last one will fire on routine `CHANGELOG.md` `[Unreleased]` conflicts, as on P7.fix-9's ec235e71.

VERIFY: after the edit, `git diff docs/plans/RUN-ux.md` shows §10 containing:
- the ⚑-design scope of DO 1 and the opening-ruling timing of DO 2;
- the pool and hero duty, with the hero's run source named (DO 4);
- "one adopting commit … from that run" (DO 6) and the claim rule (DO 8);
- "as many calls as the touched states need" (DO 10);
- "at most one row of the pair runs G-UI" (DO 13).
`npm run docs:check` → green.

DEFECTS: none. The brief cites no capture, so I opened no PNG.

Checked: `docs/plans/RUN-ux.md` (whole), plan §2.1 to §2.9, the tracker rows for P7.fix-9, P7.14c, P7.15, P7.16b and the P6/P7 fix rows (for their marks), `docs/plans/handoff/P7.14-rulings.md` (§1 DO 30, Q10 and the hero's dependence on both screen groups), `scripts/check-readme-images.mjs`, `scripts/compare-goldens.mjs`, the golden `index.json` status counts, the globs in `resources/readme/manifest.json`, and the `item` and `range` arguments of `.claude/workflows/design-judge.js` and `precommit-review.js`. The brief is accurate on the tree: §10 is at lines 373-446 and the waiver text matches §4.3. No memory was read or used.

## §2 The architecture-advisor's ruling (2026-12-19)

DECISION: Option 2. Place the faster flow with the changes below. The UX-P7.16b release does NOT go in as drafted. P7.16b stays held until the owner has answered the precise consequence sentence. Once the up-to-date rule below is in place, step 1 actually keeps today's protection, so that sentence is easy to answer.

WHY:
I checked the brief against the tree and it holds.
- f8fe2d56 changes only `docs/plans/STATUS-ux.md` and `docs/plans/handoff/P7.13b.md`.
- `scripts/ci-changes.mjs` diffs a branch push from `git merge-base origin/main HEAD`.
- `ci.yml:27-30` cancels in progress per ref and event, `main` included.
- The `ui` job already has `permissions: contents: read, actions: read` (`ci.yml:403-405`, held by `ci-workflow.test.ts:203`).

There are four defects.
1. **The P7.16b release.** My ruling (`P7.16-rulings.md:190-191` and §3 DO 7 at line 364) required the owner's answer to one sentence: "fork pull requests get no CI and cannot be merged, and the merge ref is no longer tested". The report he answered called step 1 "samma skydd som i dag". With `strict_required_status_checks_policy: false`, dropping the pull_request run means the merged result is first tested by `main`'s push run. That is a protection cost unless it is replaced. His 16:53Z "gör inte det som kostar skydd" therefore rules out P7.16b as written. Quoting "fixa alla tre" does not answer the sentence.
2. **§10.4.3 cannot run.** The guard denies every `gh api` call other than GET (`scripts/hooks/guard.mjs:300-326`), so `PUT …/update-branch` fails. It also clashes with §10.2.2 ("never pushes a change outside docs/plans/**"). The tracker conflicts of a pair are near-certain: rows next to each other in the table, and entries appended at the end of the file. The API cannot resolve them.
3. **The baseline gates are a plan rule.** Plan §2.2 step 3 (plan:157-159) requires them, and red-before-editing is a stop. §10's introduction says it amends only RUN-ux §1, §3 and §5, and says nothing but "what is run twice" changes. Both are inaccurate: §10.1.2 amends plan §2.2.3 and RUN-ux §4, §10.3 changes who places a row, and §10.4 amends §3.3.
4. **P7.16c is sound.** Its decision rests on content, not on history: X's push run fully tested X's tree, and `diff X..HEAD` lies under `docs/plans/`, which no E2E or UI code reads. A grep of `src/test/ui`, `src/test/e2e` and the UI scripts finds comments only. So cancel-in-progress, a one-shard rerun, an update-branch merge commit or a rewritten history can at worst lose the saving, never the protection, provided every unknown reads false. Two things are missing: tests and wiring that make that true, and a corrected live proof.

DO:

**P7.16b (row text and the RUN-ux text for the time after it)**
1. Do not add the "Released … fixa alla tre" note to `STATUS-ux.md:314`. The planning thread puts one sentence to the owner and quotes his answer verbatim. Suggested sentence: "En körning per push betyder: (a) PR-körningen som i dag testar ändringen ihop med main försvinner; den ersätts av regeln att grenen alltid uppdateras mot main och testas igen före merge, så skyddet blir detsamma eller bättre; (b) PR från forkar får ingen CI och kan inte mergas. OK?" The row is placed after P7.15, so the hold blocks nothing. P7.16c and §10.4 inherit it.
2. Add the up-to-date rule to §10.2, in force once P7.16b is `done`:
   - Before any squash merge, the planning thread pastes `git merge-base --is-ancestor origin/main <head>` with exit 0.
   - Otherwise it runs `git merge --no-edit origin/main` on the branch locally. Conflict resolutions are allowed only in `docs/plans/**`. It pushes the merge and waits for that merge's push run, and the item is verified on that run.
   - After the merge it pastes `git rev-parse origin/main^{tree}` equal to `git rev-parse <head>^{tree}`.
3. Add to P7.16b's row: `concurrency.cancel-in-progress: ${{ github.ref != 'refs/heads/main' }}`, with a ci-workflow test for it. If the trees ever differ, `main`'s run is then the merged result's test, and a later merge must not cancel it.

**§10 introduction**
4. Say it amends RUN-ux §1, §3 (§3.3 included), §4 (the baseline gates) and §5. In the same pull request, add to plan §2.2 step 3: "(or as RUN-ux §10.1.2 allows)". Replace "only what is run twice, and where the record is written, changes" with an accurate list.

**§10.1**
5. Reading the tracker in part (§10.1.1) also needs:
   - `grep -n '<ID>' docs/plans/STATUS-ux.md`, with each hit's paragraph read (later entries amend rows that do not name them back);
   - the current phase's `## Phase gates` entry and its "Rows awaiting placement" (RUN-ux §3.2).
6. The baseline skip (§10.1.2) is acceptable with these conditions:
   - `git rev-parse HEAD` equals `origin/main` after `git fetch`, pasted.
   - `main`'s run is `completed` and `success` on its latest attempt.
   - `npm ci` runs first when `node_modules/.package-lock.json` differs from `package-lock.json`.
   - A gate that is red after the edit and also red on the clean tree is plan §2.2.3's "red before you touched anything": stop and ask. It is never fixed in the item.
   - The clean-tree output is pasted.
   - What is lost is only the early proof of the local environment; the stash rerun recovers who is responsible for a red.

**§10.2**
7. §10.2.2:
   - The planning thread pushes its record only after the branch head's run has ended green. A push during that run cancels it, and the record commit then runs everything.
   - Reword the planning thread's push rule: "never pushes a change outside `docs/plans/**` onto an implementing branch, except a merge of `origin/main` whose conflict resolutions lie only in `docs/plans/**`".
   - Before merging, the planning thread reads the job summary of the run the skip names, looking for `[retry] … on a product-code commit` lines. A skipped head carries none, and RUN-ux §5.3 still applies to them.
8. §10.2.3 applies only when the tree equality of DO 2 is pasted; otherwise the thread waits for `main`'s run. Name who reads `main`'s run when the planning thread does not wait: the next implementing thread at its start (§10.1.2), and the next planning thread before its next merge. A run that is red or cancelled stops the chain.

**§10.3 (small changes)**
9. Replace "about 50" with an exact rule: at most 50 changed lines under `src/**`, outside `src/test/ui/v2/golden/**` and `src/test/ui/v2/aria/**`, counted with §4.4's command.
10. Extend the exclusions:
    - `src/core/**`, `src/host/**`, `src/extension.ts`;
    - `scripts/**`, `.github/**` as a whole, `.claude/**`, `CLAUDE.md`;
    - `package.json` as a whole, `esbuild.mjs`, `eslint.config.mjs`, `vitest.config.mts`, `tsconfig*.json`, `.vscodeignore`;
    - `src/test/lint/**`, `src/test/harness/**`, and `src/test/ui/v2/**` except adoptions from CI;
    - `docs/design/**`, `docs/ux/**`, and `docs/plans/**` except the row and its note;
    - no edit of an existing test's assertion.

    A screen-file change also re-adopts the README pool, through `--await` and `--adopt`, as the gotcha row says.
11. A small-change thread counts as an implementing thread. It starts only when none is running, or as a §10.4 pair named by a planning thread. The owner's words are quoted verbatim in the row with the message link; a coordinator's paraphrase is not enough.
12. Batches (§10.3.4):
    - Each row's note cites the batch's run, with its own states' lines.
    - A state touched by two rows is judged once, with both rows named.
    - A red that cannot be tied to one commit splits the batch, as drafted.

**§10.4 (two rows at once)**
13. Add these preconditions:
    - Each thread runs on its own cloud instance, never two worktrees or sessions on one machine. They would share `/tmp/nuiget-ui`, `captures/`, the xvfb display and the serve ports, and a session started from another is refused writes under `.claude/`.
    - No `workflow_dispatch` of any kind runs beside them: `tier=B`, `hero=true` or `negative_sha`.
    - Neither row changes a screen-file group the other changes.
    - The file lists include the docs-duty files: `CHANGELOG.md`, `ARCHITECTURE.md`, `.github/copilot-instructions.md`, `README.md`, `docs/plans/regression-matrix.md`, `golden/index.json`, `css-audit-baseline.json`, `benchmarks/baseline.json`, `esbuild.mjs` ceilings and `axe-rule-coverage.json`.
14. §10.4.3: replace the API call with DO 2's local merge. Tracker conflicts are resolved by keeping both sides. Any other conflict is a stop, as drafted. The merge commit's full run is the second row's run of record: its `[measure]`, `[diff]` and `[axe]` lines are re-pasted from it. A red there is fixed in that row's own thread, never merged.
15. §10.4.4 reads: "Never more than two implementing threads, small-change threads included."

**P7.16c**
16. The run it reads must match all of these:
    - `event=push`, `head_branch` equal to `GITHUB_REF_NAME` (with `GITHUB_REF` starting `refs/heads/`), `head_sha` exactly X;
    - `path` `.github/workflows/ci.yml` and `head_repository.full_name` equal to `GITHUB_REPOSITORY`;
    - `status=completed` and `conclusion=success`.

    Jobs are read with `…/runs/<id>/jobs?filter=latest&per_page=100`, all pages. It requires these steps to have concluded `success`, never `skipped`:
    - the `UI` aggregate's merge step;
    - the test step of `E2E (stable)` and `E2E (1.90.0)`;
    - the capture step of `UI shard (A)`, `UI shard (B)` and `UI shard (C)`.

    Any job or step missing reads false. The walk covers at most 20 commits. Each API call times out at 10 s. A missing token, a non-2xx answer or bad JSON reads false. The script always exits 0. It takes an injected `api` beside `git`, so the tests never touch the network.
17. The script exports the job and step names it checks as constants. `ci-workflow.test.ts` asserts that they exist in `ci.yml` and that the set of jobs guarded by `docs_only` equals the set the script checks. Without this, renaming a step silently makes the rule false (harmless), and adding a skippable job silently makes it unsafe.
18. Add outputs `tested_sha` and `tested_run`. The E2E and UI skip summaries keep the exact `SUMMARY` prefix (`ci-workflow.test.ts:26`) and append "since <sha> (run <id>)". RUN-ux §4.1 adds: "a skip under UX-P7.16c cites that run".
19. Tests to add to `ci-changes.test.ts`:
    - a run on the same SHA on another branch;
    - a dispatch run on the same SHA;
    - an attempt still in progress over a green first attempt;
    - the UI job on page 2;
    - an API timeout, a 4xx answer, a missing token, the walk limit;
    - a fully tested update merge commit followed by a note → true;
    - a note after an untested merge → false.

    The changes job's `GITHUB_TOKEN: ${{ github.token }}` goes in the env of the one script step only. Keep `persist-credentials: false`. Extend the test at `ci-workflow.test.ts:206-225` with job-level `permissions` exactly `contents: read` and `actions: read`.
20. Fix the live proof's expectation. After the negative proof, the newest fully tested commit is the negative-proof note commit, whose run ran everything. So the positive note must print true naming that commit and its run, not the work commit. Alternatively, run the positive proof first.

**Project-instruction text**
21. Change it to match: two threads only for a pair the planning thread names under §10.4, on separate cloud instances, small-change threads counted, never beside any dispatch. "Does not wait for main's run" applies only with the tree equality of DO 8.

DO NOT:
- Quote "fixa alla tre" as the owner's answer to the P7.16b consequence, or set P7.16b `open` on that quote.
- Use `gh api -X PUT …/update-branch` or `gh pr update-branch --rebase`, or rebase an implementing branch.
- Turn on, or ask a session to turn on, the strict setting of ruleset 12524593 or edit 14504177. That stays the owner's own option.
- Let ci-changes read a `pull_request` or `workflow_dispatch` run, a run of another branch or repository, or a run whose UI or E2E steps were skipped.
- Cache the decision across runs, widen the prefix beyond `docs/plans/`, add a `paths` filter, or add a job-level `if:` other than `${{ !cancelled() }}`.
- Let an API or git failure exit non-zero. A failed changes job turns E2E and UI red, which is not a full run.
- Run two threads in one folder or on one machine, or a pair beside any dispatch.
- Leave "about 50 lines" or a partial-file exclusion list in §10.3.
- Charge a clean-tree red to the item, or fix it inside the item.

CONTRACT CHANGE: none. No frozen contract file and no ADR. `.github/workflows/ci.yml`, `scripts/ci-changes.mjs` and the two lint tests change only in rows P7.16b (triggers, `cancel-in-progress` on `main`) and P7.16c (the tested-ancestor path, the changes job's permissions), each after its own opening ⚑ consultation. The placing pull request changes only `docs/plans/**`. Its one plan edit is the clause in §2.2 step 3, which lives under `docs/plans/` too.

VERIFY:
- Placing PR: `npm run docs:check` → 0 (RUN-ux paths), `npm run check:matrix` → 0.
- `git diff --name-only origin/main` lists only `docs/plans/**`.
- `grep -n "Released 2026-12-19" docs/plans/STATUS-ux.md` → no hit, until the owner's answer to DO 1's sentence is quoted.
- P7.16b gate adds:
  - `gh run list --commit <sha> --json event` → exactly one entry, `push`;
  - the ci-workflow test for `cancel-in-progress` reading `${{ github.ref != 'refs/heads/main' }}`;
  - on the first merge under it, the pasted `merge-base --is-ancestor` exit 0 and the equal `^{tree}` pair.
- P7.16c gate:
  - `npx vitest run src/test/lint/ci-changes.test.ts src/test/lint/ci-workflow.test.ts` → 0 failures, with every case of DO 19;
  - negative proof: the note pushed during the work commit's run prints `docs_only=false` with the merge-base reason and runs everything;
  - positive proof: a later note prints `docs_only=true tested_sha=<negative-proof note sha> tested_run=<its run id>`, E2E and UI summaries read `not run: the change touches only docs/plans/** since …`, and Build & Package runs.

Notes for the caller (not part of the ruling):
- Files I checked: `/home/user/nuiget/docs/plans/RUN-ux.md` (lines 373-446, the draft §10), `/home/user/nuiget/docs/plans/STATUS-ux.md` (line 314), `/home/user/nuiget/scripts/ci-changes.mjs`, `/home/user/nuiget/.github/workflows/ci.yml` (lines 1-35, 227-260, 395-425), `/home/user/nuiget/src/test/lint/ci-workflow.test.ts` (lines 26, 195-225), `/home/user/nuiget/scripts/hooks/guard.mjs` (lines 300-326), `/home/user/nuiget/docs/plans/handoff/P7.16-rulings.md` (lines 186-240, 360-386), `/home/user/nuiget/docs/plans/2026-10-23-nuiget-ux-execution-plan.md` (§2.2, lines 149-175).
- Not verified: the parent order of GitHub's update-branch merge commit. It affects only whether the saving happens, not safety, because the decision rests on the diff. I did not read the full draft text of row P7.16c's Notes; only the abridged version was in the brief.
- Memory was not read or used; nothing to save.

## §3 The architecture-advisor's follow-up on pull requests from forks (2026-12-19)

The owner chose "En körning per push" on the consequence card (17:32Z) and asked at once "hur hanterar vi forkar då?".
The coordinator asked whether `pull_request` could stay for forks only. Brief and answer verbatim.

### §3.1 The brief

Repository: /home/user/nuiget, branch labs/plans-faster-flow (PR 96, head c4351d6f plus an uncommitted STATUS-ux.md edit releasing P7.16b). Read-only consultation, follow-up to your ruling of today in docs/plans/handoff/faster-flow-rulings.md §2.

ITEM: UX-P7.16b (CI runs once per push; row at docs/plans/STATUS-ux.md, the `| P7.16b |` line)          GATE STATUS: not started; row being released
OBSERVED: The owner answered your DO 1 sentence on a card at 17:32Z by choosing "En körning per push" (card text included the cost "en pull request från en fork får ingen CI och kan inte mergas"). Seconds later he asked: "hur hanterar vi forkar då?" The coordinator asks whether P7.16b can keep the `pull_request` trigger but make it do work only for fork pull requests (e.g. gated on `github.event.pull_request.head.repo.full_name != github.repository`), so own branches run once and forks still get CI, with required check names still reporting. My concern: on an own-branch PR the pull_request run's required jobs (Lint, Build & Package, Test (ubuntu-latest), Test (windows-latest), E2E (stable), E2E (1.90.0), UI; ruleset 12524593, strict false) would report skipped/success on the same head SHA as the push run, so a red push run could be masked or the merge gate could read the PR run's green; this is the "job-level if: on a required name" pattern the gotcha row "A required job skipped" forbids, and a steps-skip pattern would report success without testing. Alternative I see: a fork PR's commits are read by the planning thread (or the owner) and pushed unchanged to a repository branch (e.g. labs/fork-<n>), whose push run attaches the checks to the same commit SHA, so the fork PR becomes mergeable on a real run; secrets: ci.yml permissions contents: read. Unverified: how GitHub evaluates two check runs of the same name on one SHA (latest wins?), and whether checks from a push run on another branch satisfy a fork PR's required checks (they attach by SHA). The repo has had no fork PRs so far (verify if you can: gh api 'repos/gasrulle/nuiget/pulls?state=all&per_page=100' --jq '[.[]|select(.head.repo.full_name!="gasrulle/nuiget")]|length').
FILES: .github/workflows/ci.yml, scripts/ci-changes.mjs, src/test/lint/ci-workflow.test.ts, .github/copilot-instructions.md (row "A required job skipped"), docs/plans/handoff/P7.16-rulings.md, docs/plans/handoff/faster-flow-rulings.md.
CONTRACT: none (no frozen file; ci.yml changes only in row P7.16b).
OPTIONS: (1) keep pull_request, gate its work on fork only (how, without a skipped or step-skipped required check masking the push run on own PRs); (2) drop pull_request as the row says, and add a fork procedure: the planning thread reads the fork PR's diff, pushes its head unchanged to a repository branch, verifies on that push run, merges; a fork PR touching .github/** or scripts/** is the owner's; (3) other.
QUESTION: Which option goes into row P7.16b, with exact wording for the row's scope and, for (2), RUN-ux text (and where), and what does the row's gate add to prove it? Answer in the plan §2.4 format: DECISION / WHY / DO / DO NOT / CONTRACT CHANGE / VERIFY. Keep it under 900 words.

### §3.2 The ruling

DECISION: Option 2. Row P7.16b keeps its scope: `pull_request` is removed, and `on:` has exactly `push` with `branches: [ "**" ]` plus `workflow_dispatch`. Pull requests from forks get a written procedure: the fork's commits are brought onto a repository branch `labs/fork-<n>`, and they land through the repository's own pull request on that branch's push run. Option 1 is rejected.

WHY:
- **Option 1 fails for two reasons, whichever way it is built.**
  - No trigger filter can tell a fork's head from our own. So on our own pull requests the run would still start, and its required names would report on the same head SHA as the push run. With a job-level `if:` they report skipped, which counts as passing. With steps skipped they report success without testing anything. This is the H2 hazard and the pattern the gotcha row "A required job skipped" forbids (`P7.16-rulings.md:115`, `:209`).
  - Whether GitHub then reads the newest check run of a name is unverified. The decision does not depend on it: under either reading, a quick skip run can stand beside a red push run under the same required name.
- **Removing the trigger fails closed.** A fork pull request without CI cannot merge, because the required checks are missing.
- **Why a repository branch, and not a check run attached to the fork's SHA.** The procedure lands through our own pull request, so it does not rely on the unverified claim that a push run on another branch satisfies the fork pull request's required checks.
- **The security cost, which the brief understated.** A `pull_request` run from a fork runs with a read-only token, no secrets and the contributor-approval gate. A push run of the same commits on a repository branch has none of that:
  - The workflow files in the pushed head decide the token's `permissions`.
  - The `publish.yml` Trusted Publishing policy names only this repository and that file name. A fork that adds a `push` trigger to `publish.yml` would mint a token for it that matches the policy.
  - So the paths that matter are a wider set than `.github/**` or `scripts/**`, and the whole diff is read before anything is pushed.
- **One consequence the cards did not mention.** `push: "**"` also covers `dependabot/**` branches; today they get CI only through `pull_request`. `dependabot-auto-merge.yml` arms auto-merge, and that path never passes through RUN-ux §10.2.3's up-to-date rule. Dependabot's merge of the merged result is therefore first tested by `main`'s push run, which `cancel-in-progress` on `main` now protects. Today's pull request run tests the merge ref only as it was when the pull request last changed, so the loss is small, but it is not zero. The row states it; it does not hide it.

DO:
1. In P7.16b's scope, after "`on.pull_request` removed", insert exactly:
   "; `ci-workflow.test.ts` also holds that no workflow under `.github/workflows/` other than `dependabot-auto-merge.yml` names `pull_request` or `pull_request_target`; RUN-ux §0 gains the bullet 'Pull requests from forks' (DO 2); the row's note records that Dependabot pull requests are then tested by their own branch's push run only, and their merged result first by `main`'s run (auto-merge does not pass through §10.2.3)".
2. Add this bullet to RUN-ux §0, after the "`main` is protected" bullet:
   "- **Pull requests from forks** get no CI run and cannot merge as they are (UX-P7.16b). The planning thread places a row for each one (`UX-fork-<n>`). An implementing thread, on a cloud instance, does the rest in this order:
     1. Fetches `refs/pull/<n>/head` without pushing anything.
     2. Pastes `git diff --name-only $(git merge-base origin/main FETCH_HEAD) FETCH_HEAD`.
     3. Reads every changed line before any push. The commits run on our runners with this repository's token.
     4. If the list names `.github/**`, `.claude/**`, `CLAUDE.md`, `.mcp.json`, `scripts/**`, `package.json`, `package-lock.json`, `.vscode-test.mjs`, `esbuild.mjs` or `eslint.config.mjs`, the row is the owner's and the thread stops without pushing. A frozen path (D6) needs a row that names it.
     5. Otherwise it creates `labs/fork-<n>` at the fork's head, with no rebase and no change to the fork's commits.
     6. Merges `origin/main` under §10.2.3, runs the per-item order of §4 (baseline gates and docs duties included), pushes, and opens a pull request from `labs/fork-<n>`. That pull request's push run is the run of record.
     7. The squash commit carries `Co-authored-by:` with each author of the fork's commits.
     The fork pull request is closed by the owner, with a link; a session never closes it. A suspicious diff, a secret or network access in a test, or a new dependency is a stop-and-ask."
3. Before placing the text, paste `gh api 'repos/gasrulle/nuiget/pulls?state=all&per_page=100' --paginate --jq '[.[]|select(.head.repo.full_name!="gasrulle/nuiget")]|length'` into the row's Notes. I did not run it; it is outside my inspection commands. Put to the owner as a statement, not a new card: "Forkar: en tråd läser ändringen, kör den på en egen gren och mergar den med upphovspersonen krediterad; ändringar i CI-filer, skript eller beroenden granskar du själv." The owner's 17:32Z answer stands. This only tells him how the cost he accepted is handled.
4. P7.16b's note quotes his question "hur hanterar vi forkar då?" verbatim and points to the new §0 bullet.

DO NOT:
- Keep `pull_request` with a fork condition (`head.repo.full_name != github.repository`), whether at job level, at step level, in a second workflow file or with fork-only job names.
- Use `pull_request_target` anywhere for CI. It runs base-repository code with write permission against fork input.
- Push a fork's commits that touch any DO 2 path, or push before the whole diff has been read.
- Rebase, amend or re-author the fork's commits. Edit them only through new commits on `labs/fork-<n>`, under the row.
- Rely on check runs attaching across pull requests by SHA, or use `--admin` to merge a fork pull request.
- Edit ruleset 12524593 or 14504177, or `dependabot-auto-merge.yml`.

CONTRACT CHANGE: none. `.github/workflows/ci.yml`, `scripts/ci-changes.mjs`, `src/test/lint/ci-workflow.test.ts` and `src/test/lint/ci-changes.test.ts` change in row P7.16b only. The placing edit (the row text and the RUN-ux §0 bullet) lies under `docs/plans/**`.

VERIFY:
- Placing pull request: `npm run docs:check` and `npm run check:matrix` exit 0. `git diff --name-only origin/main` lists only `docs/plans/**`. `grep -n "Pull requests from forks" docs/plans/RUN-ux.md` gives one hit in §0.
- P7.16b gate, in addition to what the row already has:
  - `npx vitest run src/test/lint/ci-workflow.test.ts src/test/lint/ci-changes.test.ts` gives 0 failures, including the new case that no workflow except `dependabot-auto-merge.yml` names `pull_request` or `pull_request_target`, and the `on:`-exactly case.
  - `gh run list --commit <sha> --json event` gives exactly `[{"event":"push"}]`.
  - `grep -c pull_request .github/workflows/ci.yml` gives 0.
- After the merge (planning thread): the first Dependabot pull request's head SHA has one `push` run, and `gh pr view <n> --json mergeStateStatus` reads `CLEAN` on it, both pasted.
- Not provable until a real fork pull request arrives. The first `UX-fork-<n>` row pastes the step 2 path list, the branch head equal to the fork's head before the merge of `origin/main` (`git rev-parse`), and its pull request's run, which has `event=push`.

Notes for the caller (not part of the ruling):
- Files checked:
  - `/home/user/nuiget/.github/workflows/ci.yml` (lines 1-33, and a grep for `secrets.`, `permissions:` and `write`)
  - `/home/user/nuiget/.github/workflows/dependabot-auto-merge.yml` (`on: pull_request`, `contents: write`, the job gated on the Dependabot actor)
  - `/home/user/nuiget/docs/plans/STATUS-ux.md:314`
  - `/home/user/nuiget/docs/plans/handoff/faster-flow-rulings.md` §2
  - `/home/user/nuiget/docs/plans/handoff/P7.16-rulings.md` §1 (lines 92-239)
  - `/home/user/nuiget/docs/plans/RUN-ux.md` §0 (lines 37-53) and §5
- Unverified, and not relied on: the newest-check-run-wins rule, attachment of check runs across pull requests by SHA, and the fork count.
- Memory was not read or used; nothing to save.

