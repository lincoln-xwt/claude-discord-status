#!/usr/bin/env bash
# Runs claude-discord-status in the background, now and after every restart.
# Run it as the same user you run Claude Code as:
#   ./install.sh [application id]   set up, and link Discord if it isn't yet
#   ./install.sh remove             undo
set -euo pipefail
name=claude-discord-status
unit=/etc/systemd/system/$name.service
# Logged in as root there may be no sudo, and none is needed.
if [ "$(id -u)" -eq 0 ]; then sudo() { "$@"; }; fi

if [ "${1:-}" = remove ]; then
  sudo systemctl disable --now $name || true
  sudo rm -f "$unit"
  sudo systemctl daemon-reload
  echo "Removed. To disconnect Discord too: node src/cli.mjs unlink"
  exit
fi

command -v systemctl >/dev/null || { echo "This installer needs Linux with systemd. Elsewhere, use: node src/cli.mjs link, then node src/cli.mjs run" >&2; exit 1; }
[ -z "${SUDO_USER:-}" ] || { echo "Run this without sudo. It asks for your password when it needs to." >&2; exit 1; }
dir=$(cd "$(dirname "$0")" && pwd)
node=$(command -v node) || { echo "Node.js 22 or newer is needed." >&2; exit 1; }
"$node" -e 'process.exit(parseInt(process.versions.node) < 22 ? 1 : 0)' || { echo "Node.js 22 or newer is needed; this is $("$node" -v)." >&2; exit 1; }
(cd "$dir" && npm ci --omit=dev --no-fund --no-audit --loglevel=error) || echo "Couldn't install the part that draws Claude Wrapped. Everything else will work." >&2
config=$HOME/.config/$name
mkdir -p -m 700 "$config"

if [ -n "${1:-}" ] || [ ! -f "$config/auth.json" ]; then
  CONFIG_DIR=$config "$node" "$dir/src/cli.mjs" link "$@"
fi

sudo tee "$unit" >/dev/null <<UNIT
[Unit]
Description=Shows Claude Code activity on your Discord profile
Wants=network-online.target
After=network-online.target

[Service]
User=$(id -un)
Environment="HOME=$HOME" "CONFIG_DIR=$config"
ExecStart="$node" "$dir/src/cli.mjs" run
Restart=always
RestartSec=10
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=read-only
ReadWritePaths="$config"
PrivateTmp=true
MemoryMax=400M

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable $name
sudo systemctl restart $name
echo "Running. Check it any time with: node src/cli.mjs status"
