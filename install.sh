#!/bin/sh
# Copies the mod and the layout into the Herdr home. Herdr reloads both on write.
set -eu
HOME_DIR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
SRC="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$HOME_DIR/mods/hq"
rsync -a --delete --exclude '__pycache__' "$SRC/mods/hq/" "$HOME_DIR/mods/hq/"
for mod in hq-tabs hq-toast; do
  mkdir -p "$HOME_DIR/mods/$mod"
  rsync -a --delete "$SRC/mods/$mod/" "$HOME_DIR/mods/$mod/"
done
mkdir -p "$HOME_DIR/layouts"
cp "$SRC/layouts/agent-hq.json" "$SRC/layouts/agent-hq.png" "$HOME_DIR/layouts/"
# Older installs used the name "hq"; drop those so settings doesn't list the layout twice.
rm -f "$HOME_DIR/layouts/hq.json" "$HOME_DIR/themes/hq.json"
mkdir -p "$HOME/.local/bin"
rm -f "$HOME/.local/bin/hq-send" # never write through a symlink left there
cp "$SRC/bin/hq-send" "$HOME/.local/bin/hq-send"
chmod +x "$HOME/.local/bin/hq-send"
mkdir -p "$HOME_DIR/themes" && cp "$SRC/themes/agent-hq.json" "$HOME_DIR/themes/agent-hq.json"
echo "installed into $HOME_DIR"
