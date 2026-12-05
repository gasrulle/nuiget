# STATUS — src/core/feeds   commit 9994f98f (UX-P7.1's fix lands on it)   2026-12-05T12:19:11+01:00

Item: UX-P7.1 "⚑ Icon breaker (DP3; X2, V31), pre-release blocker", tracker row `docs/plans/STATUS-ux.md`. Its source change is
`src/core/feeds/icons.ts` alone, so this directory's note is the item's handoff note (plan §2.5); it no longer points at
`docs/plans/handoff/P4.9.md`.

git status --porcelain --untracked-files=all (before staging the fix):

```text
 M ARCHITECTURE.md
 M CHANGELOG.md
 M docs/plans/STATUS-ux.md
 M docs/plans/handoff/P7.0b.md
 M src/core/feeds/icons.test.ts
 M src/core/feeds/icons.ts
```

## Verified by running

Baseline (the tree of 9994f98f, UX-P7.0b's closing gates): `npx tsc --noEmit` 0, `npm run check-types` 0, `npx eslint src` 0, `npm test` →
`Test Files  194 passed (194)`, `Tests  3315 passed | 9 skipped (3324)`; `npm run bench` exit 0; bundles extension 310,963, webview 629,980,
sidebar 374,413.

The fix (architecture-advisor opening ruling, DO 1 to 13):

- `npx vitest run --project backend src/core/feeds/icons.test.ts -t "breaker expires" --reporter=verbose` → `✓ |backend| src/core/feeds/icons.test.ts >
  DefaultIconResolver > breaker expires`, `Tests  1 passed | 27 skipped (28)`.
- `npx vitest run --project backend src/core/feeds/icons.test.ts -t "breaker never silences a source that answered found" --reporter=verbose` → `✓ |backend|
  src/core/feeds/icons.test.ts > DefaultIconResolver > breaker never silences a source that answered found`, `Tests  1 passed | 27 skipped (28)`.
- The same file against HEAD's `icons.ts` (the new tests on the old code): `Tests  3 failed | 25 passed (28)`, the failing titles `breaker resets on success:
  an icon or any answer other than "not found" clears the count (P9.1)`, `breaker expires`, `breaker never silences a source that answered found`.
- `npx vitest run --project backend src/core/feeds` → `Test Files  17 passed (17)`, `Tests  214 passed | 1 skipped (215)`.
- `npx tsc --noEmit` 0; `npm run check-types` 0; `npx eslint src` 0; `npm run lint` 0.
- `npm test` → `Test Files  194 passed (194)`, `Tests  3317 passed | 9 skipped (3326)`, `[axe-coverage] 81 files, 42 rules passed somewhere, 0 missing`;
  `npm run bench` → exit 0 (no bench added, no `bench:save`).
- `npm run test:coverage` → exit 0, `All files          |   96.81 |    92.06 |   95.76 |   97.14 |`.
- `node esbuild.mjs --production --analyze` → byte sizes extension 311,629 (+666, ceiling 326,720), webview 629,980, sidebar 374,413 (unchanged).
- `npm run package:vsix` → exit 0, ` DONE  Packaged: nuiget-v2.0.0.vsix (17 files, 631.15 KB)`; `npm run check:vsix` → `check:vsix: OK`.
- `npm run docs:check` → 0; `npm run check:matrix` → `check:matrix — 489 rows: 483 covered, 3 gap, 3 manual-credentials; 0 finding(s).`;
  `node scripts/check-changelog.mjs` (after `git fetch origin main`) → `check-changelog: 0 finding(s)`.
- `grep -n "until reset()" src/core/feeds/icons.ts` → no line.
- precommit-review (`{ "range": "--cached", "item": "UX-P7.1" }`, run wf_1ace82a8-af1) → `blocking` 1, `nonBlocking` 2, refuted 0, 3 reviewers: (blocking)
  in `breaker resets on success …` A delivers an icon before the `Unusable` and `NotAnImage` segments, so with the delivered set those assertions no longer
  prove that a non-miss answer clears the count, and the new "an unusable answer lifts an open window" branch was untested; (non-blocking) this commit also
  carries UX-P7.0b's note and tracker row on its closing run, said in the commit body; this placeholder line. Fixed: the test's tail gains a block on B, a
  source that never delivered an icon (an unusable answer and a body that is no image each clear its count, a late unusable answer lifts an open window,
  then the threshold proof and `reset()`); every earlier assertion kept. Mutation checks on a scratch copy of `icons.ts`, restored after: the `else` branch
  with neither delete → `Tests  1 failed | 27 passed (28)` (`breaker resets on success …`); without the window delete alone → `Tests  1 failed | 27 passed
  (28)` (the same test); restored → `Tests  28 passed (28)`.

## Visual evidence (UI items)

Not a UI item (ruling DECISION h): no judge, measurement, golden or ARIA step. The fix's push run 47514141752 on 253b3fa8 is green on every job: `ui-log`
`ui-output.txt` sha256 3083dd0c386fce1ca61954da39340e347723a9988b975cd3349168520e8e5c6e, `56 passing (3m)`, `164 passing (17m)`; `[diff] summary: 147 compared,
147 at 0 px, 0 above tolerance, 0 without a golden, 0 refused`.

DO 15: `node scripts/check-readme-images.mjs --adopt captures/47514141752/ui-screenshots/marketing` → `check-readme-images: adopted 12 images and hero.gif (main
run 47514141752 at 253b3fa83219712689ba8a6727ca8c77632eb055; sidebar run 47514141752 at 253b3fa83219712689ba8a6727ca8c77632eb055)`; five PNGs changed bytes
(`main-marketing-browse.dark-modern`, `-installed.light-modern`, `-readme.dark-modern`, `-readme.light-modern`, `-updates.light-modern`), the hero did not
(sha256 373d02f5478eeac555a56da3f1d033f533d348aa673b33dd1226c7cdd8659a1b, 263,949 B; its DECISIONS row names the run); `node scripts/check-readme-images.mjs` →
`check-readme-images: 0 finding(s)`; `node scripts/check-readme.mjs` → `check-readme: 0 finding(s)`. The re-pin follows in its own commit.

## Done (tested)

- `icons.ts`: `ICON_SOURCE_SUPPRESS_MS` (10 min) from the miss that reaches the threshold, compared lazily against an injected clock (`now`, a fourth
  optional constructor parameter, `Date.now` by default; `feedClients.ts` and `policy.test.ts` unchanged); the count starts over after the window; a
  source that delivered an icon, a cached one included, is never counted or suppressed, and a late icon lifts a window; a miss during a window does not
  extend it; `failed` and unusable answers unchanged; `reset()` clears the counts, the windows and the delivered set.
- `icons.test.ts`: `breaker expires` and `breaker never silences a source that answered found` added; the tail of `breaker resets on success: an icon or any
  answer other than "not found" clears the count (P9.1)` rewritten in place at its tail (ruling DO 8: its last block expected the source that had
  answered an icon to be suppressed after five misses, which the item's rule forbids; it now asserts A is not suppressed and runs the P9.1 clears, a late
  unusable answer lifting an open window and the threshold proof on B, a source that never delivered one; title and earlier assertions kept); `suppresses a source after consecutive misses until reset(), and a hit clears the counter` unchanged (its
  title is cited by `docs/plans/parity-audit-2026-10-16.md:1212`, so it keeps it, DO 9).
- ARCHITECTURE.md's breaker clause; CHANGELOG `[Unreleased]` `### Fixed` headline.

## Done (untested)

- Nothing. The closing push's run 47516480104 on ffcf45fe is green on every job (recorded in UX-P7.fix-1's first commit).

## Not started

- Nothing in this row. The re-pin (the third commit): the five README image URLs move from f842a805 to c75f7c80, the adopting commit; each file read with
  `git show c75f7c80:resources/readme/<file>` and hashed against the manifest: `hero.gif 373d02f5478e`, `main-marketing-browse.dark-modern.png 17aeed0326da`,
  `main-marketing-readme.dark-modern.png eb11df0b6044`, `sidebar-marketing-sections.dark-modern.png fca028afc8a7`, `main-marketing-consolidate.dark-modern.png
  f80f252148a2`, all `match`; `node scripts/check-readme.mjs` and `node scripts/check-readme-images.mjs` → 0 finding(s).

## Deviations from contract/ADR/decision (file:line each)

- None.

## Advisor decisions (date, item, question, answer verbatim)

- 2026-12-05, architecture-advisor (opening ruling; brief: the row, `icons.ts`, the breaker tests, options 1 to 5). Answer verbatim:

> The brief is wrong on one point, and it changes the DO list: the existing test at `/Users/mattias/github/nuiget/src/core/feeds/icons.test.ts:347` does not survive the plan's rule. In it source A answers `found` at line 359, yet line 375 expects `isSourceSuppressed(A)` to be `true` after five further misses. Under "a source that ever answered `found` is never suppressed" that assertion goes red. The rest of the brief matches the tree (9994f98f, clean).
>
> ```text
> DECISION: Option 1 + 2 + 3 combined, with these values. Not a UI item.
>   a) Bound: ICON_SOURCE_SUPPRESS_MS = 10 * 60_000, a new exported constant in icons.ts, measured from the miss
>      that reaches the threshold. Compared lazily against the clock; no timer.
>   b) Count after expiry: restarts at 0. Five new consecutive misses are needed to suppress again.
>   c) Sticky flag: a per-resolver Set of source URLs, set when the source delivers a usable icon
>      (dataUri !== undefined), and also when icon() returns a cached string for that source (icons.ts:155-156).
>      Never set by a `found` whose body is no image. A marked source is never counted and never suppressed.
>      reset() clears the misses, the windows and the flag.
>   d) Late answers: an icon that arrives while the source is suppressed lifts the suppression at once.
>      A miss that arrives while it is suppressed does not extend the window.
>   e) Clock: a fourth optional constructor parameter `now: () => number = Date.now`. No change at feedClients.ts:163
>      or policy.test.ts:82. Tests inject a clock; no fake timers.
>   f) Tests: two new tests with the plan's exact titles; :347 rewritten in place at its tail; :224 unchanged in
>      its assertions.
>   g) No new bench, no bench:save. Docs: CHANGELOG Fixed headline, ARCHITECTURE.md:85 clause, the icons.ts:23-26
>      comment, the note in src/core/feeds/STATUS.md. No gotcha row.
>   h) No G-UI gate (no judge, measurement flip, golden or ARIA adoption). The only UI-side duty is the README pool
>      and hero re-adoption and the re-pin the tracker row names.
>
> WHY: Plan line 605 names both properties and both test titles, and research V31 words the flag as "a source that
> has served an icon this session", so the flag follows a delivered icon, not the `found` kind (a login page served
> with 200 proves nothing about icons, icons.ts:216-217). FeedContexts.clear() calls icons.reset() and then drops
> every context (feedContexts.ts:136-142), so the resolver dies at each sources or workspace invalidation and "kept
> across reset()" has no production meaning without new shared state. That is also why the cached hit must mark the
> source: found icons persist and are never fetched again, so a fresh resolver in a warm session would otherwise let
> five private ids silence nuget.org for the whole window. Each miss is already cached for 24 h per version
> (icons.ts:227) and a suppressed skip caches nothing (the `continue` at :199 precedes cache.set), so restarting at 0
> costs at most five requests per source per window, while restarting at threshold-1 would let one miss silence a
> source that has not yet had its chance to answer. 10 min is the lifetime after which the feeds module already
> re-asks a source that answered (SERVICE_INDEX_SUCCESS_TTL_MS, serviceIndex.ts:16); 24 h repeats the defect. The
> injected clock is the same file's own precedent (MemoryIconCache, icons.ts:44). The tracker row (STATUS-ux.md:271)
> says the row changes no screen file and re-judges nothing.
>
> DO:
> 1. In src/core/feeds/icons.ts add ICON_SOURCE_SUPPRESS_MS and the `now` parameter, and keep per source: the
>    consecutive-miss count, the instant its suppression ends, and membership in the delivered-an-icon set.
> 2. isSourceSuppressed(url) stays a pure read: true only when the source is not in the set and now() is before its
>    end instant.
> 3. In resolveFromSources: a bare `missing` from a marked source counts nothing. From an unmarked source it
>    increments; when the count reaches the threshold and the source is not already suppressed, set the end instant.
>    A miss recorded after the end instant has passed starts the count again at 1. A delivered icon adds the source
>    to the set and deletes its count and window. Any other non-failed answer deletes the count and window as today.
>    `failed` stays untouched: no count, no cache entry.
> 4. In icon(): where a cached string is returned (:155-156), add that source to the set and delete its count and
>    window before returning.
> 5. reset() clears all three. Update the comments at :23-26 and :182 ("until reset()" is stale).
> 6. Add `it('breaker expires', …)`: five misses suppress and a sixth ask makes no fetch; advance the injected clock
>    to one millisecond before the bound, still no fetch; at the bound the source is fetched again and
>    isSourceSuppressed is false; four more misses do not suppress, the fifth does; assert the suppressed skip left
>    no cache entry for its package.
> 7. Add `it('breaker never silences a source that answered found', …)` covering: (i) an icon, then more than the
>    threshold of misses, never suppressed and every ask fetched; (ii) a fresh resolver on a cache that holds a found
>    icon for A: one cached hit, then the misses, never suppressed; (iii) a suppressed source whose in-flight icon
>    arrives is no longer suppressed (hold one fetch, trip the threshold with others, release it as an icon);
>    (iv) a `found` with a non-image body does not confer immunity: five misses after it still suppress.
> 8. Rewrite the tail of :347 in place (lines 373-377 only): prove "without an answer in between, the threshold
>    still skips the source" on a source that never delivered an icon (B, or a fresh resolver), and assert A is not
>    suppressed. Keep its title and every earlier assertion. Name the title in the note under plan §2.1 ("Tests the
>    item names by title may be rewritten"; this one is rewritten because the item's own rule contradicts it) and in
>    the commit body.
> 9. Leave :224's assertions as they are. Its title may gain "or the bound" only if `grep -rn "until reset()" docs
>    src` shows no other citation of it; otherwise leave the title.
> 10. ARCHITECTURE.md:85, replace the clause "a source skipped after five consecutive 404/410 answers until a
>     `sources` or `workspace` invalidation" with the new rule: skipped for 10 minutes, or until such an
>     invalidation, and never once it delivered an icon, a cached one included. Run `npm run docs:check`.
> 11. CHANGELOG.md `[Unreleased]` → `### Fixed`, headline only, no internal name, promising no more than the code
>     does (icons return on a later load of the list, not live). For example:
>     `- **Package icons no longer stay missing after several packages without an icon**`.
>     Run `node scripts/check-changelog.mjs` after `git fetch origin main`.
> 12. Rewrite src/core/feeds/STATUS.md from the §2.5 template as UX-P7.1's note (one source directory; it stops
>     pointing at docs/plans/handoff/P4.9.md). Paste this ruling verbatim.
> 13. Gates: `npx tsc --noEmit`, `npm run check-types`, `npx eslint src`, `npm run lint`, `npm test`,
>     `npm run bench`, `npm run test:coverage`, `node esbuild.mjs --production --analyze` with the three sizes
>     pasted (the extension must stay at or under 326,720; webview and sidebar unchanged at 629,980 and 374,413),
>     and `npm run package:vsix`. A test elsewhere that goes red because it counted on suppression is a
>     stop-and-ask with its title, not an edit.
> 14. Run precommit-review with item "UX-P7.1" before the commit; commit; push; watch the run to green.
> 15. From that green run follow UX-P7.0b's sequence (docs/plans/handoff/P7.0b.md:92-104): download
>     `ui-screenshots` by name; `node scripts/check-readme-images.mjs --adopt captures/<run-id>/…/marketing`;
>     the bare check and `node scripts/check-readme.mjs` at 0 findings; hash resources/readme/hero.gif and write the
>     hero DECISIONS row's run, and its sha256 and bytes if they moved; closing commit; then a re-pin commit moving
>     every README image URL to the adopting commit, each file hashed from `git show <sha>:resources/readme/<file>`
>     against the manifest; push; green; tracker row to `done`.
>
> DO NOT:
> - Do not delete, skip or loosen :347, or drop its threshold proof; rewrite the tail as in step 8.
> - Do not cache a miss for a source that was skipped while suppressed, and do not count `failed` or `unusable`.
> - Do not use setTimeout, fake timers, or a clock in the IconResolver interface (types.ts:218 stays as it is).
> - Do not add shared state to feedClients.ts, FeedContexts or the icon cache to carry the flag across reset().
> - Do not reuse ICON_MISS_TTL_MS for the bound, and do not import the service index constant for it.
> - Do not edit LIVE_ICONS or its reason string in src/test/ui/v2/states.ts: every golden sidecar carries it.
>   The stale "(X2, V31; P7.1)" wording there goes to the planning session as a row.
> - Do not adopt a golden or an ARIA snapshot, run design-judge, or call `--await` (no screen is stale; it refuses).
> - Do not run bench:save; do not add icons.bench.ts.
> - Do not add a gotcha row to .github/copilot-instructions.md in this item.
>
> CONTRACT CHANGE: none. src/protocol/**, src/core/contracts.ts and docs/adr/** are untouched; no sentinel.
>
> VERIFY:
> - `npx vitest run --project backend src/core/feeds/icons.test.ts -t "breaker expires" --reporter=verbose` → 1 passed.
> - `npx vitest run --project backend src/core/feeds/icons.test.ts -t "breaker never silences a source that answered found" --reporter=verbose` → 1 passed.
> - `npx vitest run --project backend src/core/feeds` → all passed, exit 0.
> - `npm test` → 194 files passed, 3317 passed | 9 skipped, exit 0.
> - `git diff --stat 9994f98f -- src/core/catalog src/core/feeds/types.ts src/core/contracts.ts src/protocol src/webview src/test/ui` → empty for the fix commit.
> - `grep -n "until reset()" src/core/feeds/icons.ts` → no line.
> - After the re-pin: `node scripts/check-readme-images.mjs` and `node scripts/check-readme.mjs` → 0 finding(s).
>
> Not verified:
> - Plan §1, §2.2 to §2.4, §3 and §4 were not re-read for this brief (read: line 605, §2.1, §2.5, the tracker row,
>   the research rows X2 and V31). Whether §2.2 lists `npm run package:vsix` as a per-item gate was not checked;
>   the repository instructions require it for a src/core change, so step 13 includes it.
> - No test was run. Whether a test outside icons.test.ts (enricher tests, the harness, extension.test.ts) counts
>   requests that depend on suppression is unknown; the grep shows only that none reads isSourceSuppressed or the
>   threshold. Step 13's `npm test` settles it.
> - Whether UX-P7.0b already rewrote the hero DECISIONS row: check with
>   `grep -n "373d02f5" docs/design/DECISIONS.md`.
> - docs/adr/006-icons-and-csp.md was grepped for skip and suppress wording (no hit), not read whole.
> - How often the defect occurs in the field remains unmeasured (V31: mechanism verified, frequency unknown).
> ```

## Rows awaiting placement (for the planning session)

- (ruling DO NOT) `src/test/ui/v2/states.ts`'s `LIVE_ICONS` reason still names "(X2, V31; P7.1)"; every golden sidecar carries it, so its wording is
  stale after this row and is not edited here.

## Exact next step (one item ID)

UX-P7.fix-1, the tracker's next open row, after the closing push's run is green.
