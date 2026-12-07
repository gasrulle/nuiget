<!--
  Pull request template for nUIget 2.0. A reviewer, human or agent, reads each section before the diff.
  ARCHITECTURE.md describes the tree; .github/copilot-instructions.md lists the gotchas and the gates.
-->

## Type

<!-- Check exactly one box. -->

- [ ] Feature
- [ ] Bug fix
- [ ] Refactor
- [ ] Performance
- [ ] Documentation
- [ ] Dependencies / version bumps

## Description

<!-- What changed and why. Be specific: the reviewer has no prior context. -->



## Related issue

<!-- Closes #123, Fixes #456, Related to #789; "None" when there is no issue. -->

None

## Change manifest

<!-- Every area touched, with its files. Delete the rows the change does not touch. -->

| Area | Files | Summary |
|------|-------|---------|
| Composition root | `src/extension.ts` | |
| Core (CLI runner, project model, sources, feeds, catalog, operations) | `src/core/**` | |
| Protocol (frozen contract) | `src/protocol/**` | |
| Host (main panel and sidebar hosts, menus, pickers, feedback) | `src/host/**` | |
| Shared webview code (tokens, primitives, bus, store) | `src/webview/shared/**` | |
| Main panel | `src/webview/main/**` | |
| Sidebar | `src/webview/sidebar/**` | |
| Tests and harness | `src/test/**`, `*.test.ts(x)`, `*.bench.ts` | |
| Build and packaging | `esbuild.mjs`, `package.json`, `.vscodeignore`, `scripts/**` | |
| CI | `.github/workflows/**` | |
| Documentation | `README.md`, `CHANGELOG.md`, `ARCHITECTURE.md`, `docs/**` | |

## Verification

<!-- Every box is checked before merge; paste a failing command's output instead of checking it. -->

- [ ] `npx tsc --noEmit` and `npm run check-types` exit 0
- [ ] `npx eslint src` reports no error and no warning
- [ ] `npm test` and `npm run bench` pass
- [ ] `npm run package:vsix` and `npm run check:vsix` succeed
- [ ] `npm run docs:check`, `npm run check:matrix` and `node scripts/check-changelog.mjs` exit 0
- [ ] CI green, the `UI` job included (it runs `npm run test:ui`)
- [ ] `CHANGELOG.md` updated under `## [Unreleased]` for a change a user can notice, written for the user
- [ ] `ARCHITECTURE.md` updated for a new message, state pattern, service or data flow
- [ ] `README.md` updated for a user-facing change, a new setting or a new command

## Manual testing steps

<!-- Numbered steps a reviewer can follow in the Extension Host (F5) on a folder with .csproj, .fsproj or .vbproj files. -->

1. Open a workspace with a .NET project in the Extension Host.
2. Run `nUIget: Manage NuGet Packages` from the Command Palette, or open the nUIget view in the activity bar.
3. <!-- Your steps. -->

## Screenshots

<!-- For a UI change, cite the CI run and its `ui-screenshots` artifact; "N/A, no UI change" otherwise. -->

N/A, no UI change

## Security

<!-- Check every box that applies; explain any box left unchecked. -->

- [ ] Input from a webview is validated before use (package ids, versions, paths; see the gotcha rows on ids in paths)
- [ ] No credential reaches a log, a toast or persisted state (redaction of CLI output and argv)
- [ ] `dotnet` runs through the CLI module with argv, never through a shell
- [ ] HTTP goes through the core transport; no new agent, `fetch` or `rejectUnauthorized`
- [ ] The webview Content-Security-Policy is unchanged, or the change is explained below
- [ ] No new `innerHTML` or `dangerouslySetInnerHTML` outside the sanitized README pipeline

## Performance

<!-- The impact and how it was measured: bundle sizes from `node esbuild.mjs --production --analyze`, a bench, or "none". -->



## Additional context

<!-- Design decisions, trade-offs, alternatives, ADRs or plan items it follows. -->


