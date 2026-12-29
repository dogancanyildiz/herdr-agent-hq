# Herdr Agent HQ

[Türkçe](README.tr.md)

Herdr Agent HQ is a Herdr desktop app mod and layout for running many coding agents at once: who waits for you, a map of who works with whom, and project, quota, token, savings, skills, and machine dashboards. It works with Herdr's built-in panels; Pixel HQ is not required.

![Herdr Agent HQ: see which agent needs you](preview.png)

## Screens

![Map](docs/screens/map.png)

| Screen | What it shows |
|---|---|
| Today | The first screen: CI, PRs ready to merge and unreleased commits per project, self-hosted runners, the last 24 hours, and due Orbit tasks. |
| Work | Herdr terminals, tabs, panels, files, and changes, with agent role and status in pane headers. The side panel also holds a git history (commit graph, branch and tag labels, right-click actions) and the repository's GitHub issues. |
| Map | Every agent at its own place with its state, what it does, its context and its helper agents. Lines join the ones that wrote to each other in the last hour; a dashed line is a question nobody answered. Beside it: who waits for you, with guarded replies, and what happened lately. Drag cards to move them, pull a corner to stretch one, click one to see only its relations. |
| Projects | Six corners per project (tests, speed, lasting, autonomy, budget, order), the weakest one named, merged PRs per week. |
| Usage | Claude, Codex, Antigravity, and Copilot quota windows and forecasts, plus tokens and estimated API list-price costs by project, day, and model. |
| Savings | Tokens saved by [rtk](https://github.com/rtk-ai/rtk), by command and agent; bytes [context-mode](https://github.com/mksglu/context-mode) kept out of agent context, by day and tool; rtk, ponytail, and context-mode coverage per agent. |
| Skillshare | Skill distribution, installed skills by agent, and their context cost. |
| Ops | CPU, memory, disk and agents on connected machines, plus local scheduled jobs due in 24 hours. |

The top bar also shows the active repository's branch, remote, ahead/behind counts, working-tree changes, and worktree count. Screenshots: [today](docs/screens/today.png), [projects](docs/screens/projects.png), [usage](docs/screens/usage.png), [savings](docs/screens/savings.png), [skills](docs/screens/skillshare.png), [ops](docs/screens/ops.png).

## Install

Requirements: the Herdr desktop app and `python3`.

```sh
git clone https://github.com/dogancanyildiz/herdr-agent-hq.git
cd herdr-agent-hq
./install.sh
herdr-app do layout.switch --name agent-hq
```

The installer copies the mods (`hq`, `hq-tabs`, `hq-toast`, `hq-graph`, `hq-issues`), layout, and themes to the Herdr config directory, and the `hq-send` helper to `~/.local/bin`. Herdr reloads changed files automatically. Use `ctrl-shift-l` to cycle layouts. `herdr-app do hq.demo` switches sample data on and off.

The ☀/☾ button in the top bar switches between light and dark; ▾ beside it lists six themes (Ice, Paper, White, Night, Macchiato, Emerald) and "Follow the Mac". The switch is Herdr's own `appearance` in `settings.json`, so other layouts with a light and a dark theme follow it too. In light mode the layout also raises `minimum_contrast` to 3, so terminal programs with dark-theme colors stay readable, and puts your value back in dark mode. It can do that only while this layout is open: go back to dark before you switch to another layout or uninstall.

After `./install.sh` from a tagged git clone, a newer tag shows a status-bar chip (`v0.2.0 → v0.3.0`); click it to update. A clone with no tag (describe is only a commit hash) never shows the chip.

Choose a language on first run, or use **Brand menu → Language…** later. Translations live in `mods/hq/i18n/`; see [Translating](docs/TRANSLATING.md).

### Key bindings (optional)

`./install.sh --keys` adds `ctrl-shift-m` (voice prompt) for this layout only. It never replaces a key you already
use. It is opt-in because Herdr stops adding its own new default shortcuts to a `keys.json` you have edited.

### Platform support

| Feature | macOS | Linux / Windows |
|---|---|---|
| Today, Map, Projects, sidebar, Usage, Savings, Skillshare, Ops | yes | yes (Ops CPU uses `ps`; a machine without it shows "—") |
| Voice prompt (ffmpeg `avfoundation` + whisper.cpp) | yes | hidden |
| Spotify strip (AppleScript) | yes | hidden |
| Dock badge for blocked agents | yes | where Herdr supports it |

### Orbit tasks (optional, macOS)

Create a read-only key (`tasks:read`) in Orbit and save it in the keychain; the command asks for the key, so it does not end up in your shell history:

```sh
security add-generic-password -s hq-orbit -a https://<your-orbit>/mcp -w
```

Agent HQ sends the key only to that address and reads only the task list. To disconnect: `security delete-generic-password -s hq-orbit`.

## Organisation model

The map and the sidebar are derived from live Herdr spaces and agent terminal labels; it keeps no separate project registry. Ops areas and remote machine areas go under Ops, the Development area is its common room, and other areas become Development projects. `org.role` sets an agent's role; otherwise the tab name supplies it. An agent tagged `org.role=lead` leads its area, or the first Claude agent does. `org.dept` and `org.project` override automatic placement. The organisation sidebar can create departments, reorder them by dragging their headers, assign projects, drag project rows to reorder them within a department or move them to another, and move agents. Its shared assignments are stored as Herdr mod state; the mapping rules are described in [the data contract](docs/CONTRACT.md).

## Data and privacy

A collector reads these local sources and runs only while the window is visible:

| Data | Source |
|---|---|
| Claude quota | Claude CLI usage query |
| Codex quota | `codex app-server` rate limits |
| Antigravity quota | `agy -p /usage` |
| Other accounts of a CLI | Shell aliases such as `alias agy2='HOME=~/.agy2 agy'`, listed with `$SHELL -ic alias`; each gets its own quota row and its own entry when you start an agent |
| Copilot quota | `gh api /copilot_internal/user` |
| Tokens and costs | Local Claude, Codex, and Antigravity session logs |
| rtk | `rtk gain` and hook-file presence |
| context-mode | Its local `~/.context-mode/projects/*/context.db` files, opened read-only |
| Skillshare | `skillshare status`, `list`, `plugin list`, and `trash list` |
| Machine metrics | Short local and connected-machine probes |
| Today and Projects | `git` in the open repositories and `gh` (read only) |
| Orbit tasks (optional) | Orbit's HTTPS endpoint, only when the keychain holds an `hq-orbit` key |
| Update check | `git ls-remote --tags` on the install's clone, at most every 6 hours |

With one exception, helpers read no credentials and open no network connections themselves: if you add an `hq-orbit` key to the macOS keychain, the Orbit helper reads it and asks that address for your open tasks. The command line tools they run (`claude`, `codex`, `agy`, `gh`, `skillshare`, `git`) do their own networking. The Copilot endpoint is undocumented and is reached only through `gh`, which keeps the token. The Cursor quota is off. Token costs are estimates at API list prices, not subscription charges. The top bar, the git history panel, and the Issues panel also run `git` and `gh` in the shown repository.

Voice prompting is optional and runs locally on macOS with `ffmpeg` and `whisper.cpp`'s `whisper-cli`. Install both tools, then download the `ggml-large-v3-turbo.bin` model to the path the mod expects:

```sh
mkdir -p ~/.cache/whisper
curl -L https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin -o ~/.cache/whisper/ggml-large-v3-turbo.bin
```

Recordings are temporary and removed after transcription.

The Spotify status strip is macOS-only. It reads and controls the running Spotify app through AppleScript; it does not use account credentials or a network API. macOS may ask you to allow Herdr to automate Spotify.

Install `hq-send` with the project installer to label the receiving terminal with the sender and message time before sending. The map reads messages between Claude Code sessions from their own logs on this computer; for other programs it uses that label. The macOS Dock badge shows the number of blocked agents.

## Development

```sh
herdr-app check mods/hq
node --test 'mods/**/*.test.mjs'
(cd mods/hq/helpers && python3 -I -m unittest)
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, style, and pull request guidance.

## Credits

The character art, brand, status bar, pane header, tabs, and notification foundation come from [Pixel HQ](https://github.com/bnhan2710/pixel-hq), used under MIT; its attribution remains in [docs/LICENSE-pixel-hq](docs/LICENSE-pixel-hq). The usage dashboard was informed by [herdr-powertools](https://github.com/stefanoginella/herdr-powertools), quota sources by [herdr-usage-limits](https://github.com/nozikov/herdr-usage-limits). Theme colors were adjusted for contrast; Macchiato starts from [Catppuccin](https://github.com/catppuccin/catppuccin), Night is inspired by Palenight, White by GitHub Light and Paper by [Flexoki](https://github.com/kepano/flexoki). The git history panel (`mods/hq-graph`) is a renamed copy of [herdr-git-graph](https://github.com/rabeeh-ta/herdr-git-graph) by Rabeeh T A, and the Issues panel (`mods/hq-issues`) a renamed copy of [herdr-issues](https://github.com/jankeesvw/herdr-issues) by Jankees van Woezik, both used under MIT; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
