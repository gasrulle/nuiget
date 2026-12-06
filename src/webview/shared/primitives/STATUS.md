# STATUS — src/webview/shared/primitives (UX-P7.fix-4)   commit 98f1106b (the change push is staged on it)   2026-12-06T03:31:35+01:00

Item: UX-P7.fix-4 "⚑-design An unselected tab's own bottom border under forced colours paints a line in the selected tab's indicator colour",
tracker row `docs/plans/STATUS-ux.md`. Its one source change is `primitives.css` here (the capture suite, docs and the README pool are the
UI files of plan §2.1), so the note lives here (plan §2.5); it replaces UX-P3.fix-13's closing record, which is in git history (16002046).

git status --porcelain --untracked-files=all (before staging the change push):

```text
 M docs/plans/STATUS-ux.md
 M resources/readme/manifest.json
 M src/test/ui/v2/capture/capture.ui.test.ts
 M src/webview/shared/primitives/STATUS.md
 M src/webview/shared/primitives/primitives.css
```

## Verified by running

Baseline on 98f1106b, before editing: `npx tsc --noEmit` → exit 0; `npm run check-types` → exit 0; `npx eslint src` → 0; `npx vitest run` →
`Test Files  194 passed (194)`, `Tests  3337 passed | 9 skipped (3346)`, `[axe-coverage] 81 files, 42 rules passed somewhere, 0 missing`.

Change push:

- `npx tsc --noEmit` → exit 0; `npm run check-types` → exit 0; `npx eslint src` → 0 errors, 0 warnings
- `grep -c 'forced-colors: active' src/webview/shared/primitives/primitives.css` → 1; `grep -c 'nuiget-tab-line-end' …` → 2
- `npx vitest run --project backend src/test/lint` → green but for `readme-images.test.ts` before the `--await` (the stale screens it names, below);
  after it, green inside `npm test`
- `node scripts/check-css-baseline.mjs --item UX-P7.fix-4` → `check-css-baseline: 0 entries for P7.fix-4`
- `node scripts/check-readme-images.mjs` (bare, before) → `screen main: src/webview/shared/primitives/primitives.css` and `screen sidebar:
  src/webview/shared/primitives/primitives.css` stale (DO 1: both groups); `--await main UX-P7.fix-4` → `screen main awaits UX-P7.fix-4`;
  `--await sidebar UX-P7.fix-4` → `screen sidebar awaits UX-P7.fix-4`; bare → `0 finding(s)`
- `npm test` → exit 0, `Test Files  194 passed (194)`, `Tests  3337 passed | 9 skipped (3346)`, `[axe-coverage] 81 files, 42 rules passed somewhere, 0 missing`
  (`Tabs.test.tsx` unchanged and green)
- `npm run bench` → exit 0
- precommit-review (`{ "range": "--cached", "item": "UX-P7.fix-4" }`, run wf_242f1030-e0c) → `blocking` 0, `nonBlocking` 0, refuted 0, 3 reviewers answered
- `node esbuild.mjs --production --analyze` → exit 0: extension 311,629, webview 630,565, sidebar 375,441 (unchanged: the change is CSS, `dist/*.css`)

## Visual evidence (UI items)

The change push's run: to be pasted (DO 7), then the `tier=B` dispatch (DO 8).

## Done (tested)

## Done (untested)

- `primitives.css`: the `::before` box's `inset` reads its block-end edge from `--nuiget-tab-line-end` (0 outside forced colours); one rule
  inside `@media (forced-colors: active)` for `.nuiget-tab:not([aria-selected="true"])`: `--nuiget-tab-line-end` and `padding-block-end` the
  line width, `border-block-end-style: none`. No token, no other rule.
- The capture probe's `tab-line` line in the ruled wording (`drawn`, `reserve … = selected line … yes|no`, `level yes|no (label Δtop, height Δ,
  box end)`, the pixel printed), `(pending P7.fix-4)`.

## Not started

- The `tier=B` dispatch; the closing commit (the flip to `(hard)`, DS-HC-1 and DS-GRID-1 words in `design-system.md` in a commit of their own,
  DECISIONS, the gotcha row, the matrix row, CHANGELOG, the README pool re-adopted and re-pinned).

## Deviations from contract/ADR/decision

None so far.

## Advisor decisions

### design-advisor, opening ruling, 2026-12-06 (verbatim)

> DECISION: A better form than options 1 to 3 as written: option 1's swap (style `none`, the stroke kept as block-end padding), but only inside `@media (forced-colors: active)` in `primitives.css`, on one new selector `.nuiget-tab:not([aria-selected="true"])`, with the `::before` box's block-end edge pinned by a carrier. Never unconditional. The `tab-line` line becomes hard as `none 0px drawn no` plus a same-document geometry clause. The judge is waived on conditions. Sequence: change push with the line pending, `tier=B` dispatch, closing commit with the flip.
>
> WHY:
> - The unconditional forms of options 1 and 2 are red on a hard rule. DS-GRID-1 reads every computed `padding-bottom` and `margin-bottom` under the root against the ramp {0, 2, 4, …} at tolerance 0.5 (`src/test/ui/v2/measure.ts:1950-2000`, `TOLERANCES.gapMembership`). A 1 px reserve on an unselected tab is off the ramp in every regular cell. The brief's "identical pixels outside forced colours" is true, but its computed values are not identical.
> - The spec pins both tabs at `padding: "0px 10px 0px 10px"` (`docs/design/artboards/main-installed-single.spec.json:146,165`). The regular computed values must not move at all.
> - A colour-token form (transparent at rest, Canvas when forced) is closed. In `:root` a colour token must be a `var(--vscode-…)` alias (`src/test/lint/webview-tokens.test.ts:58-62`) and no workbench key has that role.
> - Option 3 removes the border and so moves the label centre by 0.5 px, unless the same off-ramp reserve is added (DS-HEIGHT-4, DS-HEIGHT-5).
> - `forced-color-adjust: none` stays excluded by the DECISIONS row of 2026-12-05. I checked the reason and it holds: `body.vscode-high-contrast` re-values `--nuiget-color-focus` to a theme colour (`src/webview/shared/tokens.css:296-300`), which the ring would then paint.
> - Scoped to the media query, no regular computed value changes, so `[diff]`, SPEC, DS-GRID-1 and DS-COLOR-4 cannot move. Both stylesheet lints already admit a forced-colours rule in a primitive stylesheet (`css-audit.test.ts:176`, `webview-stylesheets.test.ts:437`). `duplicateSelector` skips at-rule rules, and the selector is (0,2,0).
> - The forced describe runs only its own probes (`READ_FORCED`, `shootForced`), never the DS-GRID-1 collector. The reserve is therefore unmeasured there and DS-GRID-1's text must carry the exception.
>
> DO:
> 1. Baseline gates green. Then `node scripts/check-readme-images.mjs --await main UX-P7.fix-4` in the change commit. `primitives.css` is under `src/webview/shared/**`, which is in both groups of `SCREENS` (`scripts/check-readme-images.mjs:30-33`). Run the bare check after the edit; if it names the sidebar group stale, also run `--await sidebar UX-P7.fix-4`. The tracker row names main only, so paste the check's output in the note either way.
> 2. In `src/webview/shared/primitives/primitives.css`, change the `::before` rule's `inset: 0;` to `inset: 0 0 var(--nuiget-tab-line-end, 0);`. The regular computed value stays 0 on all four sides.
> 3. After the `.nuiget-tab[aria-selected="true"]` rule, add this one rule and no other:
>    ```css
>    /* Forced colours paint a transparent border (DS-HC-1, UX-P7.fix-4): no line at rest, its stroke kept as padding; the ::before box ends where it did. */
>    @media (forced-colors: active) {
>        .nuiget-tab:not([aria-selected="true"]) {
>            --nuiget-tab-line-end: var(--nuiget-line-width);
>            padding-block-end: var(--nuiget-line-width);
>            border-block-end-style: none;
>        }
>    }
>    ```
>    Leave the base rule's `border-block-end: … solid transparent`, the selected rule and the hover rule untouched. Touch no token, `tokens.css`, `tokens.json` or `Tabs.tsx`.
> 4. Extend the probe at `src/test/ui/v2/capture/capture.ui.test.ts:5747-5758`. In the same page script also read:
>    - the unselected tab's computed `paddingBottom` and rect height;
>    - the first `.nuiget-tab[aria-selected="true"]`: its `borderBottomWidth` and rect height;
>    - the `.nuiget-tab-label` rect top of each;
>    - the unselected tab's `::before` computed `bottom`.
> 5. Print the line in this wording:
>    `[forced-render] <theme> main tab-line: <style> <width> <colour> drawn <yes|no> | reserve <paddingBottom> = selected line <borderBottomWidth> <yes|no> | level <yes|no> (label Δtop <n>, height Δ <n>, box end <bottom>) | pixel <x>,<y> <rgb> (pending P7.fix-4)`
>    - `drawn no` is style `none` and width `0px`.
>    - `reserve yes` is exact string equality of the two lengths.
>    - `level yes` is label Δtop 0, height Δ 0 and the `::before` bottom equal to the selected line's width, all exact.
>    - The pixel is printed and never asserted.
>    - No unselected tab, selected tab or label prints `not measurable` and counts as a failure once hard.
> 6. Lints and local gates:
>    - `npx vitest run --project backend src/test/lint` green with no baseline entry.
>    - `node scripts/check-css-baseline.mjs --item UX-P7.fix-4` → `0 entries`.
>    - Any `duplicateSelector`, `specificity`, `pxSpacing` or `override` hit is a stop-and-ask, never a baseline entry.
>    - `Tabs.test.tsx` unchanged and green; `npm test`; `npm run bench`.
>    - `node esbuild.mjs --production --analyze` with the three sizes pasted.
> 7. Change push. On its `ui` run paste:
>    - the `[diff]` summary, required 0 px in every compared cell in both looks;
>    - the count of `[aria] … differs`, required 0;
>    - `hard measurement red` 0;
>    - the DS-GRID-1, SPEC and DS-COLOR-4 lines of `main-installed-single`, unchanged from run 47594819889;
>    - the dark-modern `tab-line` line, expected `none 0px … drawn no | reserve 1px = selected line 1px yes | level yes (label Δtop 0, height Δ 0, box end 1px)`.
>    Any other reading is a stop-and-ask with the line pasted (design trigger 1). Never change the clause.
> 8. Dispatch `tier=B` on the change push's SHA. Download `ui-log-dark-high-contrast-2` into its own folder and paste its `tab-line` line with the same expected reading. Paste the `tab-box … drawn no (hard)` and `restored` lines of both cells, unchanged.
> 9. Judge waiver (RUN-ux.md:202): the design-judge step is waived for UX-P7.fix-4 on these conditions:
>    - the change push's `ui` run shows 0 px in every compared `[diff]` cell in both looks;
>    - it shows 0 `[aria] … differs`;
>    - no named state is added.
>    Paste the two lines under this waiver in the note before the closing commit. If a condition fails the waiver is void: stop and come back.
> 10. Closing commit, after both readings are green: flip `(pending P7.fix-4)` to `(hard)` and push the failure into `failures` as `tab-box` does. `grep -rc 'pending P7.fix-4' src` → 0.
> 11. `docs/design/design-system.md`:
>     - DS-HC-1 Rule: after "tabs draw no box" add "and an unselected tab no line of its own: under forced colours, which paint a transparent border, its bottom border has style `none` and its stroke is kept as padding, so the strip and the labels do not move".
>     - DS-HC-1 Measurement: append "under forced colours `tab-line … drawn no`, `reserve … yes`, `level yes`".
>     - DS-GRID-1: after "inline code" add "and, under forced colours only, on an unselected tab's block-end padding, the stroke its transparent border held (DS-HC-1)".
>     - Lines 325-327: move `tab-line` from the informational list to the hard list, beside `tab-box`.
>     - The planning session refreshes the artifact; say so in the report.
> 12. `docs/design/DECISIONS.md`:
>     - Amend the 2026-12-05 row's "Still unmet under forced colours" sentence to say it was met by UX-P7.fix-4.
>     - Add a row for this ruling holding: the form and why not unconditional (DS-GRID-1's ramp and the spec's padding strings); why no token (no workbench key for the alias); the DS-GRID-1 exception; the `::before` edge pinned by `--nuiget-tab-line-end`; the hard line's wording; both run ids.
> 13. Other docs:
>     - The gotcha row "Forced colours emulated from a suite": add `tab-line` to the hard lines (`drawn no`, `reserve`, `level`; never the pixel), and say a red line is fixed in the primitive.
>     - The matrix row.
>     - CHANGELOG `### Fixed`, one headline in user words, for example "**Unselected tabs no longer show an underline in Windows contrast themes**".
> 14. Closing: re-adopt the README pool and hero from the green run, re-pin the README URLs, write `STATUS.md`. Run the shortstat and call `precommit-review` above 400 lines.
>
> DO NOT:
> - Apply the swap outside the media query, or reserve the pixel by margin, `block-size` or a transform.
> - Add a second `.nuiget-tab` rule, a rule in `main.css` or `sidebar.css`, `forced-color-adjust`, a system-colour keyword in `primitives.css`, or any token.
> - Assert the pixel, an rgb or the palette, or relax `reserve` or `level` to a tolerance.
> - Edit a spec, a golden, `measure.ts`, `a11y.ts` or DS-GRID-1's helper. No golden or ARIA snapshot is adopted in this item except the README pool.
> - Flip the line before the dispatch has read the dark-high-contrast cell, or rerun a red forced line.
>
> CONTRACT CHANGE: none. The files are `primitives.css`, `capture.ui.test.ts`, `design-system.md`, `DECISIONS.md`, `copilot-instructions.md`, the matrix, CHANGELOG, and the README pool, manifest and README pins. The planning session refreshes the Design System artifact.
>
> VERIFY:
> - `grep -c 'forced-colors: active' src/webview/shared/primitives/primitives.css` → 1.
> - `grep -c 'nuiget-tab-line-end' src/webview/shared/primitives/primitives.css` → 2.
> - `git diff 98f1106b -- src/webview/shared/tokens.css docs/design/tokens.json src/test/ui/v2/measure.ts src/test/ui/v2/golden src/test/ui/v2/aria docs/design/artboards` → empty.
> - `npx vitest run --project backend src/test/lint` green; `node scripts/check-css-baseline.mjs --item UX-P7.fix-4` → `0 entries`.
> - In the closing run's `ui-output.txt` and the dispatch's `ui-log-dark-high-contrast-2/ui-output.txt`: `grep -c 'main tab-line: none 0px .* drawn no | reserve 1px = selected line 1px yes | level yes .*(hard)'` → 1 each.
> - `grep -c 'hard measurement red'` → 0; `grep -rc 'pending P7.fix-4' src` → 0 in every file.
> - `[diff]` summary 0 px in both looks and 0 `[aria] … differs`, pasted under the waiver.
> - `node scripts/check-readme-images.mjs`, `node scripts/check-readme.mjs`, `npm run docs:check` and `node scripts/check-changelog.mjs` green.
>
> DEFECTS:
> - captures/47459315061/ui-screenshots/forced/main-installed-focus.dark-modern.1200.png 145,111,103,1 DS-HC-1 minor: a 1 px line under the unselected UPDATES tab in the selected tab's indicator colour, compared with "other tabs have no border". Fixed by DO 2 and 3, measured by DO 5. I opened this PNG; it predates UX-P7.0b's tab-box fix, and the line cannot be told from the strip's divider by eye at this size. The readings are the evidence.
> - NEW (hover, forced colours, no capture): with the swap alone a hovered unselected tab's dashed `::before` box would end 1 px lower than the selected tab's box. Rule: the `::before` computed `bottom` of an unselected tab equals the selected line's width. Measured by the `box end` part of `level` (DO 5), prevented by DO 2. Minor.
>
> Verified:
> - Both `tab-line` lines in `/Users/mattias/github/nuiget/captures/47505663418/ui-log/ui-output.txt:8616` and `/Users/mattias/github/nuiget/captures/47505663418/ui-log-dark-high-contrast-2/ui-output.txt:7872`: `solid 1px rgb(0, 0, 0) | pixel 196,111 rgb(0, 0, 0)`.
> - DS-COLOR-4's tab clause already admits `lineWidth === 0` (`measure.ts:4217`); it is untouched here anyway.
>
> Not verified:
> - Run 47591609295 and run 47594819889 are not on disk, so the brief's `tab-box` and `tab-line` lines from the former and the CI-green claim are taken as given.
> - That Chromium keeps the label level under the swap. The arithmetic says yes (35 px box, 34 px content either way); the `level` clause is the proof.
> - Whether the sidebar README group is stale after the edit (DO 1 reads it).
> - The plan's §1 and the judge rubric beyond greps.

## Exact next step

UX-P7.fix-4: push the change, wait for the run, paste the DO 7 lines; dispatch `tier=B` and paste the dark-high-contrast part 2 line (DO 8).
