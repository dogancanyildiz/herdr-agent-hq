#!/bin/sh
# Copies the mod and the layout into the Herdr home. Herdr reloads both on write.
set -eu
HOME_DIR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
SRC="$(cd "$(dirname "$0")" && pwd)"
# Empty when this tree is not a git clone (describe fails); the mod then shows no update chip.
VER="$(git -C "$SRC" describe --tags --always 2>/dev/null || true)"
# First what stands outside the mod: if it fails, install.json still names the old version and the update chip stays.
mkdir -p "$HOME/.local/bin"
rm -f "$HOME/.local/bin/hq-send" # never write through a symlink left there
cp "$SRC/bin/hq-send" "$HOME/.local/bin/hq-send"
chmod +x "$HOME/.local/bin/hq-send"
mkdir -p "$HOME_DIR/themes" && cp "$SRC"/themes/agent-hq-*.json "$HOME_DIR/themes/"
mkdir -p "$HOME_DIR/mods/hq"
rsync -a --delete --delete-excluded --exclude '__pycache__' --exclude 'test-stubs' "$SRC/mods/hq/" "$HOME_DIR/mods/hq/"
# After the rsync: --delete would remove a file that is not in the source tree.
python3 -I - "$HOME_DIR/mods/hq/install.json" "$VER" "$SRC" <<'PY'
import json, sys
path, version, source = sys.argv[1], sys.argv[2], sys.argv[3]
with open(path, "w", encoding="utf-8") as fh:
    json.dump({"version": version, "source": source}, fh, ensure_ascii=False)
    fh.write("\n")
PY
for mod in hq-tabs hq-toast hq-graph hq-issues; do
  mkdir -p "$HOME_DIR/mods/$mod"
  rsync -a --delete "$SRC/mods/$mod/" "$HOME_DIR/mods/$mod/"
done
mkdir -p "$HOME_DIR/layouts"
cp "$SRC/layouts/agent-hq.json" "$SRC/layouts/agent-hq.png" "$HOME_DIR/layouts/"
# Older installs used the name "hq"; drop those so settings doesn't list the layout twice.
rm -f "$HOME_DIR/layouts/hq.json" "$HOME_DIR/themes/hq.json"
rm -f "$HOME_DIR/themes/agent-hq.json" # the one theme of v0.4 and earlier
# Key bindings are opt-in: editing keys.json makes it yours, and Herdr then stops adding its own new defaults.
if [ "${1:-}" = "--keys" ]; then
  python3 -I - "$SRC/keys.json" "$HOME_DIR/keys.json" <<'PY'
import json, os, sys
ours, path = json.load(open(sys.argv[1])), sys.argv[2]
mine = json.load(open(path)) if os.path.exists(path) else {}
added, kept = [], []
for section, binds in ours.items():
    have = mine.setdefault(section, {})
    for key, action in binds.items():
        if key not in have:
            have[key] = action; added.append(f"{section} {key} -> {action}")
        elif have[key] != action:
            kept.append(f"{section} {key} is already {have[key]} (not replaced)")
if added:
    json.dump(mine, open(path, "w"), indent=2, ensure_ascii=False); open(path, "a").write("\n")
for line in added: print("added:", line)
for line in kept: print("kept:", line)
if not added and not kept: print("key bindings already present")
PY
else
  echo "key bindings: run ./install.sh --keys to add ctrl-shift-m (voice) for this layout"
fi
echo "installed into $HOME_DIR"
