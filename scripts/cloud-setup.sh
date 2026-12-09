#!/usr/bin/env bash
# The setup script of the "nuiget" Claude Code cloud environment (claude.ai: Project settings, Cloud environment, the
# gear, Setup script). The environment holds a copy of this file: change both together. It runs as root when a VM is
# built fresh, from the directory that holds the checkout, before Claude starts; a run under about five minutes is
# cached for about seven days (this one takes about 2.5). Every step is idempotent. ~/.local/bin precedes the image's
# /opt/node22/bin on PATH, so the links there win. The environment also sets DOTNET_ROOT=/root/.dotnet,
# NUIGET_SDK_TESTS=1, NODE_USE_ENV_PROXY=1 (Node's fetch through the proxy: the listing's badge reads),
# DOTNET_CLI_TELEMETRY_OPTOUT=1, DOTNET_NOLOGO=1 and the Bash timeouts, and allows the hosts the UI tests read.
set -euo pipefail
BIN="$HOME/.local/bin"
mkdir -p "$BIN"
export PATH="$BIN:$PATH"

# Node 24, the major of .nvmrc (CI's setup-node reads the same file), checked against nodejs.org's SHASUMS256.txt.
NODE_DIR=/opt/node24
if ! "$NODE_DIR/bin/node" --version 2>/dev/null | grep -q '^v24\.'; then
  base=https://nodejs.org/dist/latest-v24.x
  curl -fsSL "$base/SHASUMS256.txt" -o /tmp/node-shasums.txt
  file=$(awk '/linux-x64\.tar\.xz$/ {print $2}' /tmp/node-shasums.txt)
  curl -fsSL "$base/$file" -o "/tmp/$file"
  (cd /tmp && grep " $file\$" node-shasums.txt | sha256sum -c -)
  rm -rf "$NODE_DIR" && mkdir -p "$NODE_DIR"
  tar -xJf "/tmp/$file" -C "$NODE_DIR" --strip-components=1
fi
for b in node npm npx corepack; do ln -sf "$NODE_DIR/bin/$b" "$BIN/$b"; done

# .NET SDK 10 for the product and the real-SDK tests, and 8.0.425, which the dense workspace's Unsupported project
# pins in its global.json (as CI's ui job). DOTNET_ROOT is the environment variable /root/.dotnet.
export DOTNET_ROOT="$HOME/.dotnet"
curl -fsSL https://dot.net/v1/dotnet-install.sh -o /tmp/dotnet-install.sh
bash /tmp/dotnet-install.sh --channel 10.0 --install-dir "$DOTNET_ROOT" --no-path
bash /tmp/dotnet-install.sh --version 8.0.425 --install-dir "$DOTNET_ROOT" --no-path
ln -sf "$DOTNET_ROOT/dotnet" "$BIN/dotnet"

# The VS Code Server web bundle of docs/plans/browser-loop.md (code-server 1.142.0, at the path that file names).
VSS_DIR="$HOME/github/Tools/vscode-server/unpacked"
VSS="$VSS_DIR/vscode-server-linux-x64-web"
if ! "$VSS/bin/code-server" --version 2>/dev/null | head -1 | grep -qx 1.142.0; then
  mkdir -p "$VSS_DIR"
  curl -fsSL https://update.code.visualstudio.com/1.142.0/server-linux-x64-web/stable -o /tmp/vscode-server-web.tar.gz
  rm -rf "$VSS" && tar -xzf /tmp/vscode-server-web.tar.gz -C "$VSS_DIR"
fi
ln -sf "$VSS/bin/code-server" "$BIN/code-server"

# fluxbox, the window manager of the ui-matrix and ui-floor lanes; optional, so a failed apt never stops the session.
command -v fluxbox >/dev/null || (apt-get update -qq && apt-get install -y -qq --no-install-recommends fluxbox) \
  >/dev/null 2>&1 || echo "setup: fluxbox not installed"

# Text as the ui job's runner draws it: the image prefers Inter for sans-serif and forces greyscale antialiasing, so
# the captures' SPEC widths and [fringe] host line went red. Without the two files, sans-serif is DejaVu Sans with LCD.
for f in 56-prefer-inter.conf 12-unhinted-grayscale.conf; do
  if [ -e "/etc/fonts/conf.d/$f" ]; then mkdir -p /etc/fonts/conf.disabled && mv "/etc/fonts/conf.d/$f" /etc/fonts/conf.disabled/; fi
done
fc-cache -f >/dev/null

# The checkout: dependencies, the dense workspace restored as CI's ui job does, and the UI tests' VS Code and ChromeDriver.
if [ -d nuiget ]; then
  (cd nuiget && npm ci --no-audit --no-fund)
  (cd nuiget/src/test/ui/fixtures/dense-workspace && for p in app/Gateway/Gateway.csproj app/Catalog/Catalog.csproj \
    tools/Utility/Utility.csproj tools/Empty/Empty.csproj; do dotnet restore "$p"; done \
    && cd tools/Unsupported && dotnet restore Unsupported.csproj)
  (cd nuiget && npx extest get-vscode -c 1.140.0 -s /tmp/nuiget-ui && npx extest get-chromedriver -c 1.140.0 -s /tmp/nuiget-ui) \
    >/dev/null 2>&1 && rm -f /tmp/nuiget-ui/*.tar.gz || echo "setup: VS Code 1.140.0 for the UI tests not downloaded"
fi
node --version && dotnet --list-sdks && code-server --version | head -1
