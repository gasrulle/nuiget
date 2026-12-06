# STATUS — src/webview/shared/primitives (UX-P7.fix-4)   commit a3f6f0c6 (the closing commit; the re-pin is staged on it)   2026-12-06T05:22:10+01:00

Item: UX-P7.fix-4 "⚑-design An unselected tab's own bottom border under forced colours paints a line in the selected tab's indicator colour",
tracker row `docs/plans/STATUS-ux.md`. Its one source change is `primitives.css` here (the capture suite, docs and the README pool are the
UI files of plan §2.1), so the note lives here (plan §2.5); it replaces UX-P3.fix-13's closing record, which is in git history (16002046).

git status --porcelain --untracked-files=all (before staging the closing commit, on bea8761b):

```text
 M .github/copilot-instructions.md
 M CHANGELOG.md
 M docs/design/DECISIONS.md
 M docs/plans/STATUS-ux.md
 M docs/plans/regression-matrix.md
 M resources/readme/main-marketing-browse.dark-modern.png
 M resources/readme/main-marketing-browse.light-modern.png
 M resources/readme/main-marketing-consolidate.light-modern.png
 M resources/readme/main-marketing-installed.light-modern.png
 M resources/readme/main-marketing-readme.dark-modern.png
 M resources/readme/main-marketing-updates.dark-modern.png
 M resources/readme/main-marketing-updates.light-modern.png
 M resources/readme/manifest.json
 M src/test/ui/v2/capture/capture.ui.test.ts
 M src/webview/shared/primitives/STATUS.md
```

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

Closing commit (on bea8761b; the capture suite's flip, docs and the README pool, no product file):

- `npx tsc --noEmit` → exit 0; `npm run check-types` → exit 0; `npx eslint src` → 0 errors, 0 warnings
- `npm test` → exit 0, `Test Files  194 passed (194)`, `Tests  3337 passed | 9 skipped (3346)`, `[axe-coverage] 81 files, 42 rules passed somewhere, 0 missing`
- `npm run check:matrix` → `492 rows: 489 covered, 0 gap, 3 manual-credentials; 0 finding(s)`; `node scripts/check-changelog.mjs` → `0 finding(s)`;
  `npm run docs:check` → exit 0; `node scripts/check-design-tokens.mjs` → `184 tokens (0 allowed to differ), 184 spec.mjs entries, 89 rules; 0 finding(s)`
- `node scripts/check-readme-images.mjs --adopt captures/47598790040/marketing` → `adopted 12 images and hero.gif (main run 47598790040 at
  12cc6f2d6e5e3c2286196b980a5e8019a6487075; sidebar run 47598790040 at 12cc6f2d6e5e3c2286196b980a5e8019a6487075)` (7 PNGs moved by live
  content, `hero.gif` byte-identical); bare check → `0 finding(s)`; `node scripts/check-readme.mjs` → `0 finding(s)`. The pool's sha256 (first
  12) in `captures/47598790040/marketing/`: browse dark `4f82a427db3b`, browse light `e6b4bb5266d8`, consolidate dark `f80f252148a2`,
  consolidate light `96915c4b017f`, installed dark `d017542cdbbd`, installed light `23441a341a60`, readme dark `c12da2fbf11e`, readme light
  `a0dbaedaa7b7`, updates dark `53a7e9cafd9c`, updates light `bce76f8c1f0a`, sidebar dark `fca028afc8a7`, sidebar light `e985848398e2`,
  `hero.gif` `373d02f5478e`
- VERIFY: `git diff 98f1106b --stat -- src/webview/shared/tokens.css docs/design/tokens.json src/test/ui/v2/measure.ts src/test/ui/v2/golden
  src/test/ui/v2/aria docs/design/artboards` → empty; `grep -rc 'pending P7.fix-4' src --include='*.ts' --include='*.tsx' --include='*.css'`
  → 0 in every file (this note pastes the change run's lines verbatim, so its own text holds the string: the VERIFY is read on the code)
- SKIPPED: `npm run bench`, `node esbuild.mjs --production --analyze`, `npm run package:vsix` for the closing commit: no product file (the change
  push's readings stand: bench exit 0, sizes 311,629 / 630,565 / 375,441)

## Visual evidence (UI items)

### Change push: run 47598790040 on 12cc6f2d (green on every job)

`ui-log` `ui-output.txt` sha256 c766508f1b4200b2efd5ecce7f1ddf245e8836bc9b50b418aac0915132e35026 (`56 passing (4m)`, `165 passing (25m)`);
`ui-classic-output.txt` sha256 6fccc8ccd13c728593b283a836bdfda508d8d8aa02da80afc9a104405d9ff925 (`19 passing (3m)`). Verbatim (`grep -xF`):

```text
[forced-render] dark-modern main tab-box: none 0px rgb(0, 0, 0) drawn no | pixel 145,94 rgb(255, 255, 255) (hard)
[forced-render] dark-modern main tab-line: none 0px rgb(0, 0, 0) drawn no | reserve 1px = selected line 1px yes | level yes (label Δtop 0, height Δ 0, box end 1px) | pixel 196,111 rgb(255, 255, 255) (pending P7.fix-4)
[forced-render] restored: top false main false sidebar false (frames 1)
[diff] summary: 147 compared, 147 at 0 px, 0 above tolerance, 0 without a golden, 0 refused
```

`grep -cE '\[aria\].*differs'` → 0 in both looks; `grep -c 'hard measurement red'` → 0 in both. The pixel under the tab (196,111) reads white where
it read black before the change (run 47591609295: `tab-line: solid 1px rgb(0, 0, 0) | pixel 196,111 rgb(0, 0, 0)`). Against run 47594819889 (the
previous push, `ui-output.txt` downloaded to `captures/47594819889/ui-log/`): the `DS-GRID-1@main-installed-single` (8 modern, 2 classic),
`SPEC … main-installed-single` (4 and 4) and `DS-COLOR-4@main-installed-single` (8 and 2) lines equal, e.g.
`[measure] DS-GRID-1@main-installed-single: 0 off-ramp; slots [project-selector] 22 (16 + 6), [source-selector] 22 (16 + 6), [search-input] 24 (1 × 24 + 0) (hard)`
and `[measure] DS-COLOR-4@main-installed-single/tabs: selected [installed-tab]: panelTitle.activeForeground, line 1 panelTitle.activeBorder; 1 other: panelTitle.inactiveForeground, no line (hard)`.

### Tier B dispatch: run 47598796335 on 12cc6f2d

`ui-log-dark-high-contrast-2` `ui-output.txt` sha256 7ccb69ef0ed49c97e6858cac4e99a24ad1ecef290eb007b07bf7719c91d2812c, verbatim:

```text
[forced-render] dark-high-contrast main tab-box: none 0px rgb(0, 0, 0) drawn no | pixel 145,94 rgb(255, 255, 255) (hard)
[forced-render] dark-high-contrast main tab-line: none 0px rgb(0, 0, 0) drawn no | reserve 1px = selected line 1px yes | level yes (label Δtop 0, height Δ 0, box end 1px) | pixel 196,111 rgb(255, 255, 255) (pending P7.fix-4)
[forced-render] restored: top false main false sidebar false (frames 1)
```

`hard measurement red` → 0. Every matrix, floor and macOS job of the dispatch green on attempt 1. Its `UI` job (job 145922773649) ended
`cancelled` at its 45-minute limit on attempt 1: the cell `main-installed-all.dark-modern.800.png` timed out at 300 s with no line printed
(log line 7358 `1) main-installed-all.dark-modern.800.png`, 03:01:51, right after the passing `main-installed-single.dark-modern.220.png`), its
`after each` hooks at 60 s and 2 s and the root `after all` at 180 s after it (`113 passing (25m)`, `4 failing`), then `##[error]The operation
was canceled.` at 03:21:08. The gotcha's ninth signature (N97, a dead driver before a capture cell): the same cell passed on this SHA's push run
47598790040, and the commit's diff does not reach it (a rule inside `@media (forced-colors: active)` and the forced describe's probe). Handled as
the row says: `gh run rerun 47598796335 --failed` once (attempt 2), watched in the foreground, its artifacts taken by id; a second identical
hang on this SHA is `blocked`. Attempt 2 green on every job: its `ui-log` (artifact 15968662814, by id; `ui-output.txt` sha256
e313ad6f0f61ac7970fb7aea35c26c68eddd3d6e5d22c454dd27d323b79ff4e9, `56 passing (4m)`, `165 passing (23m)`; `ui-classic-output.txt` `19 passing
(3m)`) reads the cell `✔ main-installed-all.dark-modern.800.png (8938ms)`, the same `tab-line … drawn no \| reserve 1px = selected line 1px yes
\| level yes (label Δtop 0, height Δ 0, box end 1px)` and `tab-box … drawn no (hard)` lines in the dark-modern cell, `[diff] summary: 147
compared, 147 at 0 px, 0 above tolerance, 0 without a golden, 0 refused`, `[aria] … differs` 0 and `hard measurement red` 0.

precommit-review (`{ "range": "--cached", "item": "UX-P7.fix-4" }`, run wf_eaa19e30-4db) on the closing commit → `blocking` 0, `nonBlocking` 4,
refuted 0, all taken: the pipes of the pasted line escaped in the gotcha row, the tracker row and the DECISIONS row (each row keeps its table's
field count), and this paragraph pastes the dispatch's `UI` conclusion in place of a reference.

**Judge: waived** under the design-advisor's opening ruling DO 9, its conditions read from the change push's `ui` run: `[diff] summary: 147
compared, 147 at 0 px, 0 above tolerance, 0 without a golden, 0 refused` (both looks; the classic pass compares no goldens), `[aria] … differs`
0 in both looks, no named state added. No judge run, no judge log.

## Done (tested)

- The closing commit (run 47605611030 on a3f6f0c6, green: `ui-output.txt` sha256 726b64e44e424806a3871686a452b84785a76e2ab0c250f3c065e3f1afd158a6,
  `56 passing (3m)`, `165 passing (17m)`; `ui-classic-output.txt` sha256 06b3b7dbcbce658101cc16ba760275e3b51eb1fc876a5430a30189fdaf501f10,
  `19 passing (2m)`), verbatim (`grep -xF`):

  ```text
  [forced-render] dark-modern main tab-line: none 0px rgb(0, 0, 0) drawn no | reserve 1px = selected line 1px yes | level yes (label Δtop 0, height Δ 0, box end 1px) | pixel 196,111 rgb(255, 255, 255) (hard)
  ```

  `[diff] summary: 147 compared, 147 at 0 px, 0 above tolerance, 0 without a golden, 0 refused`; `[aria] … differs` 0; `hard measurement red`
  0. The dark-high-contrast cell's line is first read hard at the P7 gate's dispatch. The README re-pin follows in its own commit: the five
  image URLs move from 0ad268b8 to a3f6f0c65ae1593490272a6209273d3dd18f450a, each file at a3f6f0c6 hashing to its manifest entry;
  `node scripts/check-readme.mjs` → `0 finding(s)`.
- `primitives.css`: the `::before` box's `inset` reads its block-end edge from `--nuiget-tab-line-end` (0 outside forced colours); one rule
  inside `@media (forced-colors: active)` for `.nuiget-tab:not([aria-selected="true"])`: `--nuiget-tab-line-end` and `padding-block-end` the
  line width, `border-block-end-style: none`. No token, no other rule.
- The capture probe's `tab-line` line in the ruled wording (`drawn`, `reserve … = selected line … yes|no`, `level yes|no (label Δtop, height Δ,
  box end)`, the pixel printed), the change run's and the dispatch's readings above.

## Done (untested)

- Nothing of this row.

## Not started

- Nothing of this row.

## Deviations from contract/ADR/decision

- The ruling's VERIFY `grep -rc 'pending P7.fix-4' src` → 0 is read on the code (`*.ts`, `*.tsx`, `*.css`): this note, under `src/`, pastes the
  change run's lines verbatim with their `(pending P7.fix-4)` suffix.
- DO 1: the bare check named both README groups stale (`primitives.css` is in both globs), so `--await sidebar UX-P7.fix-4` ran too; the row
  named main only.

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

UX-P7.fix-5 (this row closed; the re-pin commit's run green first).
