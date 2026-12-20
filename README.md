# nUIget

Manage the NuGet packages of your .NET projects without leaving VS Code.

[![Version](https://vsmarketplacebadges.dev/version/gasrulle.nuiget.svg)](https://marketplace.visualstudio.com/items?itemName=gasrulle.nuiget) [![Installs](https://vsmarketplacebadges.dev/installs/gasrulle.nuiget.svg)](https://marketplace.visualstudio.com/items?itemName=gasrulle.nuiget) [![Rating](https://vsmarketplacebadges.dev/rating-star/gasrulle.nuiget.svg)](https://marketplace.visualstudio.com/items?itemName=gasrulle.nuiget)

[![Open VSX Version](https://img.shields.io/open-vsx/v/Gasrulle/nuiget?label=Open%20VSX)](https://open-vsx.org/extension/Gasrulle/nuiget) [![Open VSX Downloads](https://img.shields.io/open-vsx/dt/Gasrulle/nuiget)](https://open-vsx.org/extension/Gasrulle/nuiget) [![Open VSX Rating](https://img.shields.io/open-vsx/stars/Gasrulle/nuiget)](https://open-vsx.org/extension/Gasrulle/nuiget)

![nUIget in VS Code: the sidebar and the main panel show a project's installed packages, one of them vulnerable; a package is searched for and installed, and Update All brings every package up to date](https://raw.githubusercontent.com/gasrulle/nuiget/bcfae655629939ffb40d66b3d357c64d873f6e42/resources/readme/hero.gif)

## Search and Install

Find a package on any of your sources and add it in a few keys.

![Search results for a package beside the details of the selected result, with its version list and Install button](https://raw.githubusercontent.com/gasrulle/nuiget/bcfae655629939ffb40d66b3d357c64d873f6e42/resources/readme/main-marketing-browse.dark-modern.png)

- Suggestions appear as you type in the main panel's search box, and Enter searches every enabled source.
- `@installed`, `@updates` and `@vulnerable` filter the lists instead of searching.
- The version list shows the newest 50 versions, and Show All lists every other one.
- Ctrl+Enter (Cmd+Enter on macOS) installs a search result into the selected project.

## Know What You Install

See what a package is, what it brings in and whether it is safe before you add it.

![The details of a package with its rendered README beside the Installed list](https://raw.githubusercontent.com/gasrulle/nuiget/bcfae655629939ffb40d66b3d357c64d873f6e42/resources/readme/main-marketing-readme.dark-modern.png)

- The details show the description, authors, license, downloads, size and dependencies by framework, and a README tab renders the package's own README.
- Vulnerable and deprecated versions are marked in the lists, and the details say why and suggest an alternative.
- A verified badge shows where the feed marks a package as verified.
- The Installed tab lists the transitive packages of each target framework with the packages that require them.

## Keep Packages Up to Date

See updates at a glance in the sidebar and apply them one at a time or all together.

![The nUIget sidebar with its Installed and Updates sections](https://raw.githubusercontent.com/gasrulle/nuiget/bcfae655629939ffb40d66b3d357c64d873f6e42/resources/readme/sidebar-marketing-sections.dark-modern.png)

- The sidebar shows the selected project's installed packages and their updates in two sections.
- Update All lists exactly the packages it will change and asks before it starts.
- Right-click, Shift+F10 or the Menu key on any package opens its actions: update, pick a version, uninstall or copy the ID.
- Enter on a sidebar package opens it in the main panel, on its own tab.

## Manage Every Project Together

Work across every project of the workspace from one view.

![The Consolidate tab listing packages referenced at different versions, beside the projects of the selected package](https://raw.githubusercontent.com/gasrulle/nuiget/bcfae655629939ffb40d66b3d357c64d873f6e42/resources/readme/main-marketing-consolidate.dark-modern.png)

- All Projects shows the packages and updates of every project in one tree, a row per project.
- Consolidate lists the packages your projects reference at different versions and brings each to one version.
- With Central Package Management, a CPM badge marks centrally managed packages, and a change of a central version first lists every project it reaches.
- Install in Projects... installs a package into several projects at once.

## Also Included

- The sources dialog enables, disables, adds and removes package sources, and tells you when a source cannot be reached instead of showing an empty list.
- Feed requests use VS Code's proxy support, so `http.proxy` and `http.proxySupport` apply.
- Restore After Operations is on by default, and you can turn it off in the main panel header or the sidebar's title bar.
- Changes to project files, `Directory.Packages.props`, `nuget.config` and the restore output refresh the lists.
- The installed list appears at once, marked Provisional until nUIget has confirmed it.
- One operation runs at a time, and the others wait, marked Queued.
- The main panel and the sidebar share the selected project, source, prerelease and restore choices.
- Every action has a key, screen readers hear what happens, colours follow the theme, and motion stops when the system or VS Code asks.

## Requirements

- Visual Studio Code 1.90 or newer (VS Code 1.85 to 1.89 keep nUIget 1.18.9).
- .NET SDK 10 or newer, with `dotnet` on PATH or in `DOTNET_ROOT`. A project whose directory resolves an older SDK is shown read-only.
- SDK-style .NET projects (`.csproj`, `.fsproj` or `.vbproj`).
- A trusted workspace on disk.

## Getting Started

1. Open a folder that contains `.csproj`, `.fsproj` or `.vbproj` files.
2. Run `nUIget: Manage NuGet Packages` from the Command Palette (`Ctrl+Shift+P`, `Cmd+Shift+P` on macOS), or press `Ctrl+Shift+Alt+P` (`Cmd+Shift+Alt+P` on macOS).
3. Search for a package and press Enter, select it, choose a version in the details pane and click Install.

Other ways in:

- Right-click a project file in the Explorer and choose Manage NuGet Packages to open the panel with that project selected.
- In C# Dev Kit's Solution Explorer, right-click a project for the same command.
- Click the nUIget icon in the editor title bar when a project file is open.
- Use the nUIget icon in the Activity Bar for installed packages and updates at a glance.

## Settings

| Setting | Default | Description |
|---------|---------|-------------|
| `nuiget.searchDebounceMode` | `quicksearch` | What typing in the main panel's search box does: `quicksearch` shows suggestions, `full` runs the full search as you type, `off` searches only on Enter. The sidebar searches as you type in every mode. |
| `nuiget.quickSearchResultsPerSource` | `5` | Suggestions per source in the main panel's quick search (1-10). |
| `nuiget.searchResultLimit` | `20` | Maximum number of packages a full search returns (1-100). |
| `nuiget.confirmUninstall` | `true` | Whether the Delete key asks for confirmation before it uninstalls a package. |
| `nuiget.enablePerformanceLogging` | `false` | Writes the timing of the two views (ready, first content) to the nUIget output channel at Info level. Keep it off in normal use. |

## Commands

| Command | Description |
|---------|-------------|
| `nUIget: Manage NuGet Packages` | Open the main panel. From a project file's menu, the panel opens with that project selected. |
| `nUIget: Install Package...` | Install a package by its exact ID: pick its version, and under All Projects the projects to install it into. |
| `nUIget: Check for Package Updates` | Check the selected project's packages for updates again, or every project's under All Projects, and open the main panel on the Updates tab. In a workspace without a project the panel keeps the tab it shows, or opens on Installed when it was closed. |
| `nUIget: Update All Packages` | Update every package of one project that can be updated together, after a confirmation that lists them. Centrally managed packages are left out: update them one by one. |
| `nUIget: Restore Packages` | Restore the selected project, or every project under All Projects. |
| `nUIget: Refresh Packages` | Read the projects and their packages again. |
| `nUIget: Clear NuGet HTTP Cache` | Run `dotnet nuget locals http-cache --clear`, drop the feed data nUIget cached and reload the lists. Use it when packages or versions look stale. |
| `nUIget: Clear SDK Version Cache` | Forget the .NET SDK versions detected per directory and detect them again, for example after installing a new SDK. |

## Keyboard

### Anywhere in VS Code

| Key | Action |
|-----|--------|
| `Ctrl+Shift+Alt+P` (`Cmd+Shift+Alt+P` on macOS) | Open the main panel (Manage NuGet Packages); change it in the Keyboard Shortcuts editor |

### Search Box

| Key | Action |
|-----|--------|
| `@` | Open the list of filter prefixes |
| `↑` / `↓` | Move through the prefixes, the quick-search suggestions or, after `→`, the versions |
| `→` | Main panel: list the five newest versions of the highlighted suggestion; on the row "The suggestions could not be loaded. Press → to retry.", ask again |
| `←` | Back to the suggestions |
| `Enter` | Take the highlighted prefix, suggestion or version (a suggestion or version shows the package's details); with none highlighted, search for the text in the box |
| `Ctrl+Enter` (`Cmd+Enter` on macOS) | Main panel: install the highlighted suggestion's newest version, or the highlighted version, into the selected project |
| `Tab` | Take the highlighted prefix or suggestion |
| `Escape` | Close the list; with the list closed, clear the box; in an empty box, leave it |

### Package Lists

| Key | Action |
|-----|--------|
| `↑` / `↓` | Move to the previous or next row |
| `Home` / `End` | Jump to the first or last row |
| `Page Up` / `Page Down` | Move a page of rows |
| Typing | Jump to the next package or group whose name starts with the typed text |
| `Ctrl+↓` (`Cmd+↓` on macOS) in the search box | Move to the package list |
| `Ctrl+↑` (`Cmd+↑` on macOS) in a list | Return to the search box |
| `Enter` | Main panel: show the package's details; sidebar: open the package in the main panel, on its own tab; on a group row: expand or collapse it |
| `→` | On a collapsed group row: expand it; on an expanded one: move to its first row |
| `←` | On an expanded group row: collapse it; on a package row or a collapsed group row: move to its group row |
| `Ctrl+Enter` (`Cmd+Enter` on macOS) | Install the search result into the selected project, or update the package (Updates); a centrally managed change first lists the projects it reaches (main panel) or opens the actions menu (sidebar) |
| `Delete` (`Cmd+Backspace` on macOS) | Uninstall the package, after a confirmation with "Do not ask me again" (`nuiget.confirmUninstall`); under All Projects a search result says to use the actions menu |
| `Space` | Main panel: select the row for a bulk action, or clear it |
| `Shift+F10` / Menu key | Open the row's actions menu |

## Package Sources and Private Feeds

### NuGet Sources

nUIget asks the dotnet CLI for the sources (`dotnet nuget list source`) in the selected project's directory, or in the first workspace folder when All Projects or no project is selected. The CLI applies the same `nuget.config` files it uses for that directory, including `<clear />` and disabled sources, so each project sees its own sources.

When the configuration has a `<packageSourceMapping>`, a request that names a package goes only to the enabled sources whose winning pattern matches that package.

A package's details then show a Source mapping fact: the sources the package may come from and the pattern that chose them. When the mapping leaves the package no enabled source, the details say so.

Install in Projects... notes "No package source is mapped" on such a project while still letting you pick it, since the dotnet CLI enforces the mapping. nUIget shows the mapping and never edits it; when the mapping cannot be read, nothing is shown.

Add Source... in the sources dialog writes to the file you choose:

- User: `~/.nuget/NuGet/NuGet.Config` (macOS and Linux) or `%APPDATA%\NuGet\NuGet.Config` (Windows).
- Workspace: the `nuget.config` of the first workspace folder, created when it does not exist.

An `http:` source needs the Allow an insecure (HTTP) connection option, which .NET SDK 10 requires.

```xml
<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <packageSources>
    <add key="nuget.org" value="https://api.nuget.org/v3/index.json" />
    <add key="MyPrivateFeed" value="https://nuget.example.com/myfeed/v3/index.json" />
  </packageSources>
</configuration>
```

### How Credentials Are Resolved

For an `http:` or `https:` source, nUIget looks for credentials in three places, in this order, and uses the first it finds:

1. Environment variables.
   - `ARTIFACTS_CREDENTIALPROVIDER_EXTERNAL_FEED_ENDPOINTS` (or `VSS_NUGET_EXTERNAL_FEED_ENDPOINTS`): JSON with an `endpointCredentials` list. The first entry with a password whose `endpoint` is the source URL, or a path above or below it, is used.
   - `ARTIFACTS_CREDENTIALPROVIDER_ACCESSTOKEN` (or `VSS_NUGET_ACCESSTOKEN`): a token, used for Azure Artifacts sources only.
2. `nuget.config`. The `<packageSourceCredentials>` entry named after the source:
   - `ClearTextPassword`: `%VARIABLE%` placeholders in it and in `Username` are replaced from the environment. When a variable is not set, the entry is skipped.
   - `Password`: the encrypted form. On Windows nUIget decrypts it with DPAPI for the current user. Elsewhere, or when decryption fails, nUIget goes on to the next step.
3. Azure Artifacts Credential Provider. Only for Azure Artifacts sources and for hosts listed, separated by semicolons, in `ARTIFACTS_CREDENTIALPROVIDER_HOSTS` (or `NUGET_CREDENTIALPROVIDER_VSTS_HOSTS`).
   - nUIget uses the cross-platform plugin `CredentialProvider.Microsoft.dll`: the first one found in `NUGET_NETCORE_PLUGIN_PATHS` (or `NUGET_PLUGIN_PATHS`), else `~/.nuget/plugins/netcore/CredentialProvider.Microsoft/CredentialProvider.Microsoft.dll`.
   - It runs through `dotnet`, non-interactively, for at most 10 seconds.

Azure Artifacts sources are recognized by address: `pkgs.dev.azure.com`, `*.pkgs.visualstudio.com`, or a path that contains `/_packaging/`. Any other feed works with a user name and password (or token) in `nuget.config` or in the external feed endpoints variable.

Credentials found are kept for 30 minutes, and "no credentials" for 5 minutes. nUIget never writes a password, token or the credential provider's output to the log.

### Credential Storage

When you add a source with credentials in the sources dialog:

| Method | Notes |
|--------|-------|
| Encrypted (DPAPI) | Windows only, and the default there. Encrypted for the current user. |
| Environment variable | Type `%MY_PASSWORD%` as the password and store it in clear text: the file holds the placeholder, and nUIget reads the variable (the dialog switches encryption off for such a value). |
| Clear text | The only choice outside Windows. Stored unencrypted in `nuget.config`. |

```xml
<packageSourceCredentials>
  <MyPrivateFeed>
    <add key="Username" value="myuser" />
    <add key="ClearTextPassword" value="%NUGET_FEED_PASSWORD%" />
  </MyPrivateFeed>
</packageSourceCredentials>
```

See [Microsoft's security best practices](https://learn.microsoft.com/en-us/nuget/consume-packages/consuming-packages-authenticated-feeds#security-best-practices-for-managing-credentials) for more details.

## Troubleshooting

| Issue | Solution |
|-------|----------|
| Something failed and the message is not enough | Open View → Output → nUIget. The channel lists every dotnet command nUIget ran, with its exit code, duration and output. |
| A banner says "Some package sources could not be checked" (or searched) | A source did not answer. Check the network or VPN, and the source's URL and credentials in the sources dialog, then click Retry. nUIget also re-checks unreachable sources in the background. |
| Packages or versions look stale | Run `nUIget: Clear NuGet HTTP Cache`. |
| A private feed returns nothing | Add credentials for it (see Package Sources and Private Feeds). |
| An error starts with "Could not start" | Install the .NET SDK and make `dotnet` available on PATH, or point `DOTNET_ROOT` at the installation directory. |
| A project shows "requires .NET SDK 10 or newer" and is read-only | The SDK its directory resolves (for example through `global.json`) is older than 10. Install SDK 10 or change `global.json`; after installing an SDK, run `nUIget: Clear SDK Version Cache`. |
| A project shows "Unsupported project" and no packages | nUIget manages SDK-style projects with `PackageReference`. `packages.config` and non-SDK-style projects are listed as unsupported. |
| An install or update is refused because of unsaved changes | Save or close the project file or `Directory.Packages.props` in the editor. |
| A version shows "unresolved" | nUIget could not determine the version from the project files. Edit that reference by hand. |
| Transitive packages are missing | Expand Transitive Packages and click Restore in the banner above the list; the project has not been restored. |
| Sidebar not showing | It appears only when the workspace contains a `.csproj`, `.fsproj` or `.vbproj` file. |
| Nothing happens at all | nUIget does not run in Restricted Mode or in a virtual workspace. Trust the workspace and open it from disk. |

## Known Limitations

- `packages.config` and non-SDK-style projects are unsupported.
- Restricted Mode and virtual workspaces are unsupported.
- Remote development (Remote-SSH, WSL, Dev Containers, Codespaces) runs nUIget on the remote, where `dotnet`, the projects and the feed connections are; it has not been verified.
- Centrally managed packages are left out of Update All: update them one by one.
- A package whose version nUIget cannot determine ("unresolved") is never changed.
- On a .NET SDK newer than 11, adding or updating a centrally managed package is refused until nUIget has verified that SDK.

## Upgrading from 1.x

- nUIget 2.0 needs VS Code 1.90 or newer; VS Code 1.85 to 1.89 keep nUIget 1.18.9.
- It needs the .NET SDK 10 or newer; a project that resolves an older SDK is shown read-only.
- Enter on a package now shows its details or opens it in the main panel; Ctrl+Enter (Cmd+Enter on macOS) installs or updates it.

The [changelog](CHANGELOG.md) lists every change.

## Privacy

nUIget collects no telemetry and turns off the dotnet CLI's telemetry for the commands it runs. Its network requests go to the package sources of your NuGet configuration and, for a README you open, to the images that README shows; the views themselves open no connection.

## Support

The nUIget output channel (View → Output → nUIget) logs every dotnet command with its exit code and duration, with credentials removed, and opens by itself when an operation fails. Report a problem or ask a question at [github.com/gasrulle/nuiget/issues](https://github.com/gasrulle/nuiget/issues).

If nUIget saves you time, [rate it on the Marketplace](https://marketplace.visualstudio.com/items?itemName=gasrulle.nuiget&ssr=false#review-details).

## Source and License

The source is at [github.com/gasrulle/nuiget](https://github.com/gasrulle/nuiget); building and testing it are described in the [contribution guide](.github/CONTRIBUTING.md). [MIT](LICENSE). Icons: [Visual Studio Code Codicons](https://github.com/microsoft/vscode-codicons), CC-BY-4.0.
