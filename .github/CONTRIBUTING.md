# Contributing to nUIget

This page is for developers of the extension. The [README](../README.md) is the Marketplace page and stays written for
users.

## Build and test

Development uses Node.js 24 (see `.nvmrc`; 24.15.0 or newer) and npm 10 or newer.
Run `npm install`, `npm run compile`, and `npm run package:vsix` to install,
build, and package the extension. Validate with `npm test`, `npm run test:coverage`,
`npm run bench`, `npm run test:e2e`, and `npm run test:ui`. The UI tests download
a test copy of VS Code and ChromeDriver and require a graphical desktop and
the .NET SDK. On macOS, use a short temporary download path if the IPC socket
path would be too long: `npm run test:ui -- --storage /tmp/nuiget-ui`.

The full list of build, test and check commands, and the gates every change passes, are in
[the repository instructions](copilot-instructions.md) ("Build and Run", "Testing", "MANDATORY: Tests").

## Architecture

Start with [the repository instructions](copilot-instructions.md) and
[ARCHITECTURE.md](../ARCHITECTURE.md). Scoped instructions in [`.github/instructions/`](instructions/)
describe the actual TypeScript build, React webviews, accessibility, and validation
requirements. The decisions behind the architecture are the ADRs in [`docs/adr/`](../docs/adr/).

## Plans and gotchas

- The UX overhaul runs on the `labs/ux` branch from [its execution plan](../docs/plans/2026-10-23-nuiget-ux-execution-plan.md),
  with [the run protocol](../docs/plans/RUN-ux.md) and [the tracker](../docs/plans/STATUS-ux.md). The Design System is
  [`docs/design/design-system.md`](../docs/design/design-system.md).
- The known traps of the codebase, each with its fix, are the "Gotchas & Pitfalls" tables of
  [the repository instructions](copilot-instructions.md).

## Agent resources

The repository includes focused [GitHub Actions efficiency](skills/github-actions-efficiency/SKILL.md)
and [hardening](skills/github-actions-hardening/SKILL.md) skills, a
[Technical Writer agent](agents/se-technical-writer.agent.md), and the
[git-commit skill](skills/git-commit/SKILL.md) for Conventional Commits.
Commit, push, and publish actions still require explicit authorization. Claude Code reads the same resources through
[`CLAUDE.md`](../CLAUDE.md) and `.claude/`.
