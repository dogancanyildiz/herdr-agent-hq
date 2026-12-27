# Herdr Agent HQ

A light or dark window for running many coding agents at once. A 232px sidebar on the left lists
departments, projects and agents with a status dot each. On the right, a row of six screen buttons
(WORK, FLOOR, USAGE, SAVINGS, SKILLSHARE, OPS) switches the big stage: the normal Herdr terminals with
role-aware pane headers, a pixel-art office where every agent is a small animal at a desk, quota and
token boards, rtk and context-mode savings, Skillshare distribution and machine health. A status bar along the bottom
counts working, blocked, done and idle agents, and holds a voice button and a Spotify strip. The
interface is in English by default, with Turkish available.

![Herdr Agent HQ](preview.png)

## Runs and reads

Tell the person this before installing. Everything is local; the mod reads files outside its own
folder and runs programs.

**Programs it runs**

| Program | Where | Why | When |
|---|---|---|---|
| `python3 -I helpers/{quota,tokens,rtk,ctxmode,skills,ops}.py` | `data.js` | fill the boards | every 5 min / 5 min / 2 min / 2 min / 1 min / 30 s, only while the window is visible |
| `python3 -I helpers/ops.py jobs` | `data.js` | local scheduled jobs | every 5 min, only while the window is visible |
| `python3 -I -c <ops.py text>` on each connected machine (`exec(..., {on: machine})`) | `data.js` | remote CPU/memory/disk | every 30 s |
| `claude -p --safe-mode --no-session-persistence --input-format stream-json ... --setting-sources ""` (a `get_usage` control request on stdin) | `quota.py` | Claude quota | 5 min |
| `codex app-server` (JSON-RPC `account/rateLimits/read`) | `quota.py` | Codex quota | 5 min |
| `agy -p /usage --output-format json` (falls back to `/quota`; also tries `~/.local/bin/agy`) | `quota.py` | Antigravity quota | 5 min |
| `gh api /copilot_internal/user` (`gh` holds the token; only the JSON is read) | `quota.py` | Copilot premium-request quota | 5 min |
| `rtk gain -f json -d`, `rtk gain` | `rtk.py` | savings | 2 min |
| `skillshare status/list --json`, `trash list`, `--version`, `log --json --tail 40 -g --no-tui`, `analyze --json -g`; `plugin list -g` only when no plugin state file | `skills.py`, `rtk.py` | Skillshare board, ponytail coverage | 1 min / 2 min |
| `skillshare sync -g` | Skillshare board, **Sync** button | writes skills to targets | on click only |
| `skillshare ui start --app -g` | Skillshare board, **Dashboard** button | opens Skillshare's own local web UI in a window | on click only |
| `ps -A -o %cpu=`, `sysctl`, `top -l 2 -s 1 -n 0`, `vm_stat`, `df -P` (macOS); `/proc/*` reads (Linux) | `ops.py` | machine metrics | 30 s |
| `git -C <cwd> rev-parse / status --porcelain=v2 --branch / worktree list --porcelain / remote get-url <remote>` (on the tab's machine) | `nav.js` / `git.js` | git chips in the nav bar; whether the remote is on github.com | when the shown folder changes, after a popup action, else every 10 s |
| `gh pr view --json …` (the checkout's PR, forks included), `gh run list --branch <branch> --limit 3 --json …` (in the repo, on the tab's machine) | `nav.js` / `gh.js` | PR and CI chips, only for a github.com remote | when the branch changes, after a popup action, else every 60 s; never hidden or in demo mode |
| `git for-each-ref`, `worktree list`; `switch <b>`, `switch -c <name> [--track <remote>/<b>]`, `stash push --include-untracked` then `switch`, `fetch --prune` | branch popup (`gitpop.js`) | list and switch branches | on open, and on click (stash asks first) |
| `git push`, `pull --rebase`, `fetch --prune`, `stash push --include-untracked`, `push -u origin <branch>` (push/pull/publish first `branch --show-current`: refused if the checkout moved); `rev-parse --git-path FETCH_HEAD` + `stat` for "last fetch" | sync popup (`gitpop.js`) | sync with the upstream | on click; all but fetch ask first (a row click only asks, the confirm runs) |
| `gh pr ready [--undo]`, `gh run rerun <id> --failed`, `gh repo view --json …MergeAllowed`, `gh pr merge <n> --merge/--squash/--rebase --match-head-commit <oid>` (the head the popup showed), `gh pr create --fill --draft --head <branch>`, `gh run view <id> --log-failed` then `hc send <agent>` | PR popup (`prpop.js`) | PR actions; the failed log's last 60 lines (control characters out, fenced) to this branch's agent; re-run and send only while the head commit's CI is red | on click; ready/draft, re-run, merge and create ask first (merge names the readiness problem) |
| `hc read <blocked agent> --lines 40` (local or `machine/t…`; ANSI, box lines, input line and footer dropped, the last ~12 lines kept in memory) | asks popup (`asks.js`) | what each waiting agent asks | on open, then every 5 s while the popup is open and the window visible; once more right before a reply |
| `hc keys -- <agent> <n>` (option 10 and up: `up`/`down` presses from the highlighted line; refused when no line is highlighted), then `hc keys -- <agent> enter` only if, 0.7 s later, the same menu shows option n highlighted (Copilot CLI moves the highlight on a digit; Claude Code picks on it) | asks popup | answer a numbered choice menu (permission dialogs) with one of its option numbers | on Enter or Send only; only while the agent is blocked with the same `since` and the screen still shows the question the card showed, with the same highlighted line; never in demo mode |
| `hc send --force -- <agent> <reply>` (exactly the typed text, then Enter; hc may hold it while a person's draft sits in that terminal, and the card then says it went out late) | asks popup | answer a waiting agent whose 40-line tail shows no menu at all | same conditions as `hc keys`; free text to any menu, numbered or not (`looksLikeMenu`), or over unsent text in the agent's input box, is refused |
| `git -C <install source> ls-remote --tags --refs origin` | `helpers/update.py` via `data.js` | whether a newer `vX.Y.Z` release exists | at most every 6 h while visible; skipped while `hq.updateAt` is younger, including on show and reload. A failed check stores `hq.updateAt` at now − 6 h + 30 min and retries about 20 min later |
| `git -C <install source> pull --ff-only`, then `merge-base --is-ancestor refs/tags/<tag> HEAD`, then detached `sh <source>/install.sh` (the script just pulled; log `~/.cache/hq/update.log`, exit code `update.status`) | status bar update chip | install that newer release, only if HEAD contains the tag | on click only |
| `osascript -e <script>` talking to the Spotify app | `spotify.js` | now playing, prev/play-pause/next | every 2 s while visible (every ~30 s after a permission denial), plus clicks |
| `sh -c` → `ffmpeg -f avfoundation -i :default -ac 1 -ar 16000 -t 120 <wav>`; `ps -p`, `kill -INT/-0/-KILL`, `test -f`, `mkdir -p`, `rm -f` | `voice.js` | voice prompt recording | only when the person presses a voice button |
| `whisper-cli` (Homebrew path, else PATH) `-m ~/.cache/whisper/ggml-large-v3-turbo.bin -l <UI language> -nt -np -f <wav> --prompt <names>` | `voice.js` | transcription | after a recording stops |
| `herdr-app do tab.new --name <role> --space <id> --argv <agent run> --focus false` | Floor, hire popup | start an agent at an empty desk | on click only |
| `hc label <terminal> org.role=… / org.dept=… / org.project=…` | pane header, hire popup, move menu | write organisation labels | on click only |
| `mkdir -p ~/Development/<name>` | sidebar | folder for a new department room | on click only |
| `hc label <receiver> hq.msg.from=… hq.msg.at=…` then `hc send` | `bin/hq-send` (agents call it, not the mod) | conversation badges | when an agent uses `hq-send` |
| `gh repo view`, `gh api user`, `gh issue list` (open up to 300, last 100 closed; then `--search updated:>=…`) | Issues panel (`mods/hq-issues`) | the focused terminal's repository and its issues | full every 6 h, changes every 30 s, only while Issues is the shown side panel |
| `hc get <focused terminal>`, then `hc read <focused terminal> --lines 300` (local terminals only; only `#123` and issue/pull links are kept, in memory) | Issues panel | "In this terminal" mentions; unknown numbers looked up once with `gh issue view` | `hc get` every 3 s while Issues is the shown side panel and the window is visible; `hc read` only when the focused terminal, the repository, or the terminal's turn, agent state or title changed since the last read, or that read is 30 s old |
| `gh repo view <repo> --json isPrivate` | Issues panel | whether a repository's issues may be cached on disk | once per repository per run |
| `gh issue view`, `gh api --paginate --slurp repos/<r>/issues/<n>/timeline`, `gh label list` | issue dialog (`mods/hq-issues`) | read one issue, its timeline and labels | on open |
| `gh issue comment / close / reopen / edit (labels, assignee)` | issue dialog | change the issue on GitHub | on click only |
| `curl -sfL --max-time 10/30` (avatars; body images only from `github.com`, `*.githubusercontent.com`, `github-production-user-asset-*.s3.amazonaws.com`; `gh auth token` piped to `curl -H @-` only for `https://github.com/` attachments) | Issues panel and dialog | avatars and issue images; an image on any other host stays a link and is not fetched | once per avatar or image |
| `open` / `xdg-open` / `rundll32 url.dll,FileProtocolHandler` with the url as one argument (http(s) only) | issue dialog | Open on GitHub, links, images | on click only |

**Files and folders it reads outside the mod**

| Path | Reader | What |
|---|---|---|
| `~/.claude/projects/**/*.jsonl` | `tokens.py` | Claude token usage (`message.usage`, `message.model`) |
| `~/.codex/sessions/**/rollout-*.jsonl` | `tokens.py`, `quota.py` (fallback `rate_limits`) | Codex tokens and quota |
| `~/.gemini/antigravity-cli/` (`brain/**/.system_generated/logs/`, conversation history) | `tokens.py` | Antigravity tokens and working folder |
| `~/.local/state/skillshare/plugins/*/state.json` | `skills.py`, `rtk.py` | ponytail and context-mode applied targets and version (undocumented internal file; `plugin list -g` is the fallback) |
| `~/.context-mode/projects/*/context.db` (SQLite, opened read-only; `events` table, undocumented schema) | `ctxmode.py` | bytes context-mode kept out of agent context, per day and tool |
| `~/.claude/settings.json`, `~/.codex/hooks.json`, `~/.cursor/hooks.json`, `~/.copilot/hooks/rtk-rewrite.json`, `~/.gemini/config/plugins/rtk`, `~/.config/opencode/{plugins/,opencode.json,config.json}` | `rtk.py`, `skills.py` | only whether the text `rtk` / `ponytail` appears (coverage) |
| `~/.cache/hq/` (read **and written**: offsets, `tokens_events.jsonl`, `claude_seen.json`, `session_meta.json`, `voice/*.wav`, `update.log`, `update.status`) | `tokens.py`, `voice.js`, status bar | incremental log offsets; temporary recordings; installer log and exit code |
| `<Herdr home>/mods/hq/install.json` | `update.py` (written by `install.sh`) | installed version and the clone path the chip updates | read on each update check (at most every 6 h) |
| `~/.cache/whisper/ggml-large-v3-turbo.bin` | `voice.js` | the speech model |
| `<Herdr home>/hq-org.json` (`~/.config/herdr-app/hq-org.json`) | `org.js` via `readTextFile` | optional department rules |
| `<Herdr home>/data/hq-issues/` (read **and written**: `repo-<owner>__<name>.json` with full issue bodies and comments in plain text, **public repositories only**: a private repository's issues stay in memory, and its old file is removed on start; `icons/`, `avatars/` (public profile pictures), `images/` for public repositories (emptied once, on the first start of this version, since it used to hold every repository's), `private-images/` for the rest, emptied on every start) | `mods/hq-issues` | issue cache, icons, downloaded avatars and images |

**Network.** The mod reaches the network only through the programs listed above: `git ls-remote --tags origin`
on the install's own clone, at most every 6 h (a check younger than that is skipped, including when the window
is shown or the mod reloads; a failed check retries about 20 min later); `gh` for the nav's PR and CI chips
on a github.com remote; `git fetch/pull/push` and `gh` actions from the git and PR popups, on click; and the
Issues panel (`mods/hq-issues`), through `gh` and `curl`, only while it is the shown side panel or its dialog
is open. The update chip appears only after `./install.sh` from a tagged git clone.
Clicking it runs `git pull --ff-only` and then the `install.sh` just pulled from origin; the tag is not
signed or otherwise verified. The Python helpers import no network module (no `urllib`, `socket`, `http`) and make no
requests themselves. The CLIs they start (`claude`, `codex`, `agy`, `gh`, `skillshare`) do their own
networking to fetch quota or sync skills; that is their behaviour, not the mod's. No credential, keychain
or OAuth token is read (`gh` keeps the Copilot token); the Cursor quota is deliberately off (`reason: "off"`).

## What you see

Root: a `row`, 8px padding and gap, background `#0b0e14`, system title bar hidden (`"titlebar": "none"`,
macOS traffic lights at `[12, 16]`), UI font JetBrains Mono, themes `agent-hq-ice` (light) and `agent-hq-night` (dark).
Colours below are named by their old dark hex; what is drawn is the theme slot (see Palette under Drawing).

| Region | Size | Look | Shows |
|---|---|---|---|
| Sidebar | 232px wide (min 44, max 480, not drag-resizable) | `#0d1017`, 1px `#1b1f29` border | brand row, tree, footer |
| ├ Brand row | 46px, drags the window | `#0d1017`; 76px left inset on macOS (not fullscreen) for the window buttons | 28×28 pixel-building mark, two editable lines "HERDR" (9.5px, `#5a6673`) over "AGENT HQ" (13px semibold, `#bfbdb6`), search and collapse icons (26px squares, 15px icons) |
| ├ Tree | fills | 12px text | department headings in their colour (Development `#89b4fa`, Ops `#fab387`, custom ones from `#d2a6ff #f29668 #aad94c #ffb454 #95e6cb`), 28px project rows (▸, 7px status square, name, agent count), 24px agent rows when opened; "+ department" and "+ project" at the bottom |
| └ Footer | 62px | two 26px buttons, `#141821` with `#2d3640` border | SETTINGS (with a 6px amber dot when an app update is ready), ADD MACHINE |
| Nav bar | 42px, drags the window | `#0d1017`, 11px text | six 28px screen buttons (active one filled `#e6b450` with dark text); on the right, git chips (`repo ▾`, `branch ▾` in amber, `⇅ ↑n ↓m` or a yellow `publish` with no upstream, changes), for a github.com remote `PR #n ✓ a/b` (or `+ PR`) and `CI ● state` (or one grey `gh —` when gh is missing or logged out), then Claude / Codex weekly % and rtk saved tokens. Narrowing drops, in order: quota/rtk, CI, the repo/branch labels, PR; repo and branch names cut at 160px |
| Stage | fills | a `stack`, one screen at a time | see below |
| Status bar | 28px | `#0d1017`, 11px `#8a9199` | "HERDR AGENT HQ" in amber, machine name (or "this computer"), four counts with 7px coloured squares, then VOICE button, Spotify strip (max 520px) and "⌘⇧P COMMANDS" (the palette key read from `keys()`) |

The six screens (all boards use a 16px-padded `#10141c` page with 1px `#1b1f29` border, cards on
`#0d1017`, 10px uppercase section captions):

| Button | Stack child | Content |
|---|---|---|
| WORK | `workview` | 42px tab strip (`hq-tabs`), then the active tab's panes (8px gap, `#10141c`, 1px `#1b1f29` border, `#e6b450` when focused, 16×14 terminal padding) and a hidden 368px Files / Changes / history panel (min 280, max 900); the history child `graph` is `hq-graph`, a renamed copy of [herdr-git-graph](https://github.com/rabeeh-ta/herdr-git-graph) (MIT) without its update check, in HQ's language; the issues child `issues` is `hq-issues`, a renamed copy of [herdr-issues](https://github.com/jankeesvw/herdr-issues) (MIT) that opens links with the platform's opener and fetches body images only from GitHub's hosts. Each pane has a 36px header (`hq` role `pane`) |
| FLOOR (default) | `floor` | pixel office: a 128px wall (`#141821`, 8px `#2d3640` skirting) with three night-city windows, a "TODAY" whiteboard (working / blocked / done·idle counts), a clock, Claude·week and Codex·week bars, a "SHIP IT" poster, an rtk whiteboard; below, department columns of boxed cards as wide as the stage: a thin meeting strip on top, the first sidebar department's column in the middle (2× wide) with the others alternating left / right, each a room card with its themed decor over its project cards, a thin lounge strip at the bottom |
| USAGE | `usage` | per provider: big forecast headline (22px semibold, green/yellow/red bar), a 30px weekly bar split by project colour with a yellow hatched forecast tail and a 2px elapsed tick, weekday labels; cumulative burn charts; a breakdown card with a 24h / 7d / 30d / all range switch, tokens and API list-price cost, per-project sparkline rows, daily stacked bars, per-model bars, unavailable providers |
| SAVINGS | `save` | rtk: total saved headline, top-two commands, a 34px output-vs-trimmed bar, daily savings area chart, trim rate per command (dots on a 0–100% line), top commands bars; context-mode (`hq.ctx`): bytes kept out of context headline, daily curve, top tools; rtk / ponytail / context-mode coverage per agent |
| SKILLSHARE | `skills` | distribution flow map (source box with curves to each target, green synced / yellow not), Dashboard and Sync buttons, agent × (skill, ponytail, rtk, hook) matrix with ■ ◧ ·, context cost bars, library, today's log |
| OPS | `ops` | machines online and alert headlines; per machine: last-hour CPU area chart and three 70px rings (CPU, memory, disk; green ≤65, yellow ≤85, red above); last 24 hours strips (48 cells of 30 min: ok green, warn yellow, down red, gap grey); duty list (agents in the space named "Ops"); scheduled jobs |

Floor details: department columns of boxed cards (`floorlayout.js`, pure and tested), as wide as the stage.
A thin meeting strip (90px) runs across the top under the wall: a long whiteboard with "leads meet here",
kanban stickies and scribbles, a long table with chairs on both sides, a small plant at each end
(`meetingRoom` in `decor.js`). Below it, one column per department in sidebar order: the first in the middle,
about twice as wide as a wing (2 units against 1); the 2nd left of it, the 3rd right, then further left,
further right. When the wings would be under 220px, departments wrap into another row of equal-width
columns, centre first; very narrow, everything is one column (no sideways scroll above 320px). A column holds
its department's room card (desks, then the department's themed decor inside the card) and, under it, that
department's project cards: two per row when the column is at least 518px wide, else one, each row as tall
as its tallest card. Gaps are 18px across and 26px down (room for the title tab). A thin lounge strip runs
across the bottom: standing figures on the left, couch, coffee table, coffee machine with steam and water
cooler at the right end. Cards: 4px border in the zone colour at `8c` alpha over a `22`-alpha fill, a
coloured title tab sticking out 14px above the top-left (name, kind, and for projects their department), a
meta tag top-right, desks in rows of 116px (138px per row). Decor themes live in `floorthemes.js` (one
keyword table, EN and TR; short keys match whole words); each item is drawn in `decor.js` in its fixed box,
without ids: Development a cafeteria (coffee machine with steam, mug table, plant); Ops a NOC sign,
monitoring wall and cable tray beside its server racks; security a vault door, a terminal wall cycling green
code (`.frames`), a CCTV pole with a blinking LED, a shield and a yellow/black restricted stripe; design an
easel, palette and mood board; sales a bell and target board; support a headset desk and ticket board; HR a
bookshelf and plant wall; data a chart wall; anything else a generic office (bookshelf, plant, printer).
Layout results are cached by zone ids, sizes, order and width. Drag a project card (4px threshold) onto
another department's column (its room card or any of its project cards): the card follows the pointer,
the target's room card lights up (`44` fill, accent border) and the drop calls `moveSpace`; Esc or a drop
outside every column cancels; demo mode never writes. The drag listeners sit on the view's root and work
from window `position` only (the press gives the floor's window origin); a window listener's
`local_position` is measured from its own element, not the floor area. The page's `ScrollHandle` offset
change since the press is added on every move and again at release, so scrolling the long centre column
while holding a card keeps the drop under the pointer. Dropped on another card of its own department, the card
reorders instead (`reorderProjects`, `hq.org.projectOrder`): before or after that card by the half the pointer is
in — left/right when the column holds several cards per row, top/bottom when one — shown by a 4px accent bar in
the gap on that side; elsewhere in its own column nothing happens. Only cards of projects with a space can be dragged. The move is the space's assignment only:
agents someone placed elsewhere by hand (`org.dept`/`org.project` labels, e.g. the lounge or another
project) stay where they are. A seated desk is 104×124px: chair `#5a6673`, monitor 36×26 with a 4px frame and
three status-coloured code lines, desk `#b08968` / top `#d4a57c` / legs `#7f5f48`, the agent figure
36px tall, a name plate (role in caps, then name), a 4px context bar under it (green/yellow/red) and up to
four 7×9 teal squares for sub-agents. Standing figures (lounge) are 70×104. Leads get a 14×6 yellow pixel
crown and a yellow plate border. Empty desks have a dashed plate reading "+ open agent". Ops gets one server rack (56×84, six blinking
LEDs) per machine among its desks.

Figures (`pets.js`, drawn from rectangles): Claude → orange crab `#D97757`, Codex → blue robot
`#5B6CF0`, OpenCode → penguin, Antigravity (`agy`) → blue/orange arch, Hermes → herald with wings,
anything else → sheep `#F1E7D3`. The same figure, 28px tall, is the avatar in agent pane headers;
non-agent panes show a 22px `>_` box.

Pane header (36px, `#10141c`, 12px): avatar, pane name (semibold, click to rename), role tag
(9.5px caps, blue or yellow for a lead), folder with `~`, branch, status tag, 🎤 voice button; on hover
⇄ move, split right, split down, zoom/unzoom, close.

Tab strip (`hq-tabs`): 32px pills, 5px radius, `#141821` with an amber border when active; program
icon, bold 11px name (max 170px, "Z" suffix when zoomed), status glyph, × on the active tab; a 28px "+"
button, Files and Changes toggles, and −/□/× window buttons where the system draws none.

Toasts (`hq-toast`): `#10141c` card, 7px radius, coloured dot and badge (ERROR red, WARNING yellow,
DONE green, INFO blue), bold title in that colour, one muted body line.

## How it behaves

**Agent statuses**

| Status | Colour | Sidebar / status bar | Floor | Pane header / tab |
|---|---|---|---|---|
| working | `#59c2ff` | blue square | bubble "…", monitor lines pulse (1.2s), figure types on a laptop | blue WORKING tag; ◌ on the tab |
| blocked | `#ffb454` | yellow square; Dock badge shows the blocked count; the brand mark's fourth window blinks amber (0.9s) | yellow "!" bubble blinking (1s), figure waves a claw; a yellow banner "n waiting" above the floor with **all questions**, **Go to terminal** and **Peek** | yellow BLOCKED tag; ! on the tab |
| done | `#aad94c` | green square | green ✓ bubble, figure celebrates; the agent also stands in the lounge strip while keeping its desk | green DONE tag; ✓ on the tab |
| idle | `#2d3640` square (`#5a6673` tag) | grey square | "z" bubble, figure on a coffee break | grey IDLE tag |

A project row's square shows its most urgent agent (blocked, then done, working, idle). The brand mark
lights one of its four windows blue per working agent (up to four).

**Clicks and keys**

- Screen buttons: `layout.select {stack: "stage", child}`. The nav "changes" chip opens or closes the
  Changes panel on WORK; `repo ▾` the history panel (`graph` in `panel-body`, else Changes).
- `branch ▾` → popup `branches` (440×500): search (Enter switches to the first match; a name nothing
  matches offers "create here"), Local and Remote-only groups with ↑/↓, age, `worktree` tag and the
  agent there. Click = `git switch`; a branch in another worktree selects that space instead; a
  remote-only one asks the local name. Refused for local changes → "Stash and switch…" (asks).
  Buttons: Switch, New branch here, Open in worktree (Herdr's `worktree` dialog with the branch), Start with
  agent… (the agents `knownAgents({ on })` finds installed on the repo's machine; the chosen one starts in a new
  tab of the worktree that has the branch, else Herdr's `worktree` dialog makes one with `{ branch, argv }`; off for
  remote-only branches).
- `⇅` / `publish` → popup `sync` (320×250): Push, Pull (rebase), Fetch, Stash; the first row is the one
  ↑/↓ suggests. `PR` / `+ PR` / `CI` → popup `pr` (470×480): title, branch → base, size, review, merge
  readiness, agent, checks, recent runs; Send failure to agent, Re-run failed, Ready/Draft, Merge….
  Each popup action stamps `hq.gitReq`; the nav then reads git and GitHub again.
- Status bar "n blocked" (clickable only when n > 0) and the floor banner's **all questions** → popup `asks`
  (460×520): one card per waiting top-level agent, oldest wait first. Header: program · space · role · how
  long it has waited; body: the cleaned last ~12 lines of its terminal (`hc read`, every 5 s); a reply field
  (Enter or **Send**; only if the agent is still blocked on the question the card shows, else the card says
  so and shows the new screen; blank sends nothing). A numbered choice menu takes only one of its option
  numbers, pressed as a key (a hint under the text lists them); other text is refused. "Sent." appears only
  when the menu closed or the Enter went out. Otherwise the card says the menu is still open or that the
  screen changed. A menu without numbers takes no reply: the card points to Go. Only when no menu shows
  is the text typed as is, then Enter. **Go** (WORK + `agent.focus`, closes the popup) and **Peek**
  (`terminal.peek`). No buttons answer by themselves. Demo mode shows three fixture questions and sends nothing.
- Sidebar: click a project → `space.select` and WORK; ▸ lists its agents; click an agent → WORK and
  `agent.focus`. Hover a project for ⇄ (or right-click) → "move to department" popup (230×300).
  Hover/right-click an agent for ⇄ → the agent move popup (250px wide, up to 620px tall): each
  department room and its projects, the Lounge, and "reset". Hover a heading for "+" (new project) and,
  on custom departments, "×". "+ department" asks a name, saves it to `hq.org` and opens a space for it
  in `~/Development/<name>`; "+ project" opens a space in `~/Development` under the chosen department.
- The sidebar's agent order is published with `setAgentOrder`, so `agent.next` / `agent.prev` follow it.
- Brand: click either line → brand menu popup (220×112): **Language…**, **Rename** (top line / name,
  max 24 chars, empty restores the default). Search → `mod.open {name: "picker"}`. Collapse icon → sidebar
  to 76px (macOS) or 44px, again → back to the saved width.
- Footer: SETTINGS → `app.settings`; ADD MACHINE → `mod.open {name: "machine-add"}`.
- Sidebar: drag a department header onto another to reorder departments (`hq.org.order`): over the upper
  half of a header it lands before it, over the lower half after it, shown by an accent edge on that side.
  Releasing off every header, Esc or a press under 4px cancels; demo mode never writes. The order drives
  the floor's columns. "Choose existing folder…" files a space already on that folder (trailing slashes
  ignored, symlinks resolved with `realpath`) under the department; a department room's folder is only
  selected (toast), and a space that never appears gives an error toast.
- Sidebar: drag a project row (4px threshold, Esc cancels, a press under it is still a click that selects the
  space). Over another project row of its own department it reorders (`hq.org.projectOrder`): upper half
  before, lower half after, shown by an accent edge on that side. Over another department's header or rows it
  moves there (`moveSpace`, the header lights up). Its own header or room row, or released off every row,
  writes nothing; demo mode never writes. The ▸, ⇄ and right click keep working.
- Project order (`hq.org.projectOrder: { [deptId]: [spaceId…] }`) is applied in `org()`, so the sidebar and
  the floor show the same order. Projects missing from a list follow in the default order (busiest first);
  unknown ids are ignored; a move drops the project from the old list and appends it to the new one (when
  that department has a list); a store without it keeps the default order.
- Floor: drag a project card onto a department's column to move it there; click a desk → WORK and `agent.focus`; right-click → the agent move popup; click an empty desk (or the "+" desk, which first asks for a role) →
  hire popup (280×320) listing installed agents (`knownAgents()`), which starts one in that space and
  labels it `org.role=<seat>`.
- Pane header: click the name to rename (`pane.rename`); click the role tag to type a role or pick one of
  seven chips (Lead, Frontend, Backend, DevOps, Test, Docs, Review), written as `org.role`. A failed write
  shows red text for 4s and a toast.
- Tabs: click selects, double-click renames, drag reorders (others slide aside, 180ms), right-click opens
  Herdr's `menu`, the wheel or a swipe steps tabs (one per notch / ~60px), × closes. Files/Changes toggles
  are remembered per space.
- Usage range switch writes `hq.range`; the collector re-reads tokens within 2s.
- Toasts: click runs the toast's action (if any) and closes it; "needs login" toasts get a COPY button
  for `hc machine login <name>`.

**Voice prompt (macOS).** 🎤 on a pane header, the status bar's VOICE (targets the focused agent) or the
`hq.voice` command start recording; the button turns red and counts seconds; a second press, or 120s,
stops it. Whisper transcribes, the text is pasted into that agent's terminal (`pane.focus` then
`terminal.paste`, clipboard restored after 400ms); if focus fails the text is left on the clipboard.
Silence and known whisper hallucinations are dropped. One recording at a time.

**Spotify strip (macOS).** Shows ♫, "track — artist", a 2px amber progress line and ⏮ ⏯ ⏭. "Spotify is
closed" when the app isn't running; "Spotify permission missing" (yellow) when Automation is denied.

**Language.** English is the default. The first time the nav starts with no language chosen, a 340×280
dialog "Choose your language / Dilini seç" offers English and Türkçe; it appears once
(`hq.langPromptDismissed`). Later: brand menu → **Language…**. Turkish switches number format too
(`2,93M`, `%42`). `hq-tabs` and `hq-toast` follow `hq.lang` with their own small string tables.

**Demo mode.** `herdr-app do hq.demo` flips `hq.demo`. Every board, the floor, sidebar and nav then draw
`fixtures.js` (nine sample agents, repo "acme-api" on "main"); the collector stops publishing and every
write (moves, hires, renames, labels, voice) is disabled. Run it again to leave.

**Organisation.** Zones come from live spaces and terminal labels. Space "Development" is the
Development room, space "Ops" (or any remote space) goes to Ops, every other space is a project under
Development. Labels `org.dept`, `org.project`, `org.role` override. `org.role=lead`, else the first
Claude agent, leads a zone. Every project shows empty desks for the Frontend, Backend and Docs roles nobody holds, then a "+" desk whose popup suggests Test, DevOps, Review and other open roles. A message sent with `hq-send`
within the last 15 minutes draws a teal "↔ name" badge on both desks, pulsing while the receiver works.

## Built from

**Files**

```
layouts/agent-hq.json   layouts/agent-hq.png (preview, 640×401)   themes/agent-hq-*.json (six)
mods/hq/        mod.json {"place":"none","title":"HQ"}; main.js routes props.role; helpers/ops.py reads machine metrics and local schedules
mods/hq-tabs/   mod.json {"place":"none","title":"Sekmeler"}; main.js, palette.js
mods/hq-toast/  mod.json {"place":"none","overlay":{"frame":"none"}}; main.js, palette.js
mods/hq-graph/  mod.json {"place":"none"}; git history panel (copy of herdr-git-graph, see THIRD_PARTY_NOTICES.md)
mods/hq-issues/ mod.json {"place":"none"}; Issues panel (copy of herdr-issues, see THIRD_PARTY_NOTICES.md)
keys.json       opt-in key binding (ctrl-shift-m → hq.voice), merged by ./install.sh --keys
bin/hq-send     installed to ~/.local/bin/hq-send
```

**Node tree** (`layouts/agent-hq.json`; root `"toast": "hq-toast"`, `"preview": "layouts/agent-hq.png"`,
`colors` accent `#e6b450`, chrome `#0d1017`, canvas `#0b0e14`, background `#10141c`, surface
`#141821`, raised `#1b1f29`, border `#ffffff14`):

```
root row (padding 8, gap 8, divider 0)
├ sidebar column 232px
│ ├ brand          block hq {role:"brand"}               46px  window_drag
│ ├ tree           block hq {role:"tree"}                weight 1
│ └ sidebar-footer block hq {role:"brand", footer:true}  62px
└ work column (gap 8)
  ├ hq-nav         block hq {role:"nav"}                 42px  window_drag
  ├ stage          stack, active "floor"
  │ ├ workview column
  │ │ ├ tabs-row row 42px → tabs block hq-tabs (window_drag)
  │ │ └ work-body row (padding 8, gap 8)
  │ │   ├ main   {tab:"active", pane:{header:{content: hq {role:"pane"}, reveal:"always", height:36, position:"top"}, gap 8, lone:true}}
  │ │   └ panel column 368px hidden → panel-body stack [files (mod files), changes (mod changes), graph (mod hq-graph), issues (mod hq-issues)]
  │ ├ floor   block hq {role:"floor"}
  │ ├ usage   block hq {role:"usage"}
  │ ├ save    block hq {role:"save"}
  │ ├ skills  block hq {role:"skills"}
  │ └ ops     block hq {role:"ops"}
  └ status-row row 28px
    ├ status   block hq {role:"status"}  weight 1
    └ hq-data  block hq {role:"data"}    0px (invisible collector)
```

**`hq` roles** (`main.js`): `nav`, `tree`, `floor`, `usage`, `save`, `skills`, `ops`, `brand`
(+`footer`), `status`, `pane` (any props with `pane`), `data`, and overlay roles `hire`, `move`,
`agent`, `brandmenu`, `lang`, `branches`, `sync`, `pr`, `asks`. Each role is a plain class with `init(props, cx)` / `render(cx)`. With no
role during `herdr-app check`, `main.js` builds every role except `pane` and renders each at 1200×800
with fixtures.

**Shipped Herdr mods it uses:** `files`, `changes`, `new-menu` (tab "+"), `menu` (tab right-click),
`picker` (search), `machine-add`.

**herdr API:** `layout`, `run`, `shared`, `setShared`, `notify`, `checking`, `spaces`, `panes`,
`agents`, `terminals`, `focused`, `machines`, `knownAgents`, `exec`, `hc`, `window`, `settings`,
`openOverlay`, `closeOverlay`, `props`, `nextCommand`, `setAgentOrder`, `setBadge`, `keys`, `updates`,
`home`, `appHome`, `readTextFile`, `pickFolder`, `localStorage`.

**Commands run:** `layout.select/show/hide/resize`, `space.select`, `space.new`, `agent.focus`,
`terminal.peek`, `terminal.park`, `terminal.keep`, `terminal.paste`, `pane.focus/rename/split/zoom/close`,
`tab.select/move/rename/close/prev/next`, `window.minimize/maximize/close`, `app.settings`,
`app.palette`, `mod.open`. Mod commands handled: `hq.demo`, `hq.voice`.

**Shared state**

| Key | Writer | Contents |
|---|---|---|
| `hq.quota`, `hq.tokens`, `hq.rtk`, `hq.ctx`, `hq.skills`, `hq.ops`, `hq.update` | `data` role only | `{at, ...}` or `{at, error}`; shapes in `docs/CONTRACT.md` and `fixtures.js` |
| `hq.org` | sidebar, move popup, floor drop | `{departments, assign, order?, projectOrder?}`; `order` (department ids) is written by dragging sidebar headers, `projectOrder` by dropping a project on another of its department |
| `hq.updateAt` | `data` role; the update chip clears it after an install | epoch ms of the last update check |
| `hq.contrastWas` | `appearance.js` | the person's `minimum_contrast`, kept while light mode raises it |
| `hq.updateRun`, `hq.gitReq` | status bar update chip; git, sync and PR popups | install in progress; "read git again" stamp |
| `hq.brand`, `hq.range`, `hq.lang`, `hq.langPromptDismissed`, `hq.demo` | UI | person's choices |
| `hq.voice` | voice | `{terminal, started, wav, pid, status}` |
| `hq.voiceReq`, `hq.demoReq`, `hq.move` | any copy | stamped requests `{..., at}` run by the nav copy |
| `sidebar.width` | brand | width before collapsing |

`localStorage`: `hq.ops.hist` (48 history marks and 60 CPU minutes per machine), `hq.lastOkAt`; in
`hq-tabs`, `panels` (Files/Changes per space).

**Collector (`data.js`).** One queue, one job at a time, skipped while `window().visible === false` or in
demo mode. A value is written only when it changed (ignoring `at`); an error does not replace good data
younger than 15 min. Helper JSON: last stdout line. `tokens.py` gets the range, live space folders and
weekly windows as arguments.

**Request pattern.** Herdr delivers `hq.<command>` to only one copy of the mod, and popups close before
long work ends. So every copy listens with `nextCommand()` and writes a stamped request
(`hq.voiceReq` / `hq.demoReq`, duplicates within 500ms ignored); buttons write `hq.voiceReq` /
`hq.move` directly. The `nav` copy polls these every 200ms, runs each new one once, and drops requests
older than 5s.

**i18n.** `mods/hq/i18n/{en,tr}.js` (the same flat dotted keys in each, plural objects `{one, other}`, `fmt`
helpers for Turkish suffixes), `locales.js` lists them, `index.js` exports `t`, `lang`, `setLang`,
`languages`. Missing keys fall back to English. See `docs/TRANSLATING.md`.

**Art.** All drawn in code with `div` rectangles and `.loop("opacity", ...)`: the office furniture,
racks, windows and crown in `floor.js`; the figures and their moods in `pets.js` (canvas 368×240 units,
scaled to height); the 7×7 building mark (4px cells) in `chrome.js`. Charts are GPUI paths in percent
coordinates (`charts.js`, `window.paint_path`). Icons: `mods/hq/icons/*.svg` (close, keyboard, plus,
search, settings, sidebar, split-down, split-right, unzoom, zoom), referenced as `mods/hq/icons/<n>.svg`.
Palette: `P` in `palette.js` reads Herdr's live `theme()`; no view keeps a hex. Slots, with the old hex this recipe
uses: canvas `#0b0e14`, chrome `#0d1017`, surface `#10141c`, raised `#141821`, border `#1b1f29`, input `#2d3640`,
foreground `#bfbdb6`, muted `#8a9199`, dim `#5a6673`, accent `#e6b450`, working `#59c2ff`, done `#aad94c`,
blocked `#ffb454`, ansi9 red, ansi3 peach, ansi13 mauve, ansi14 teal, ansi5 pink. Colour tables at module level use
`live(...)`, or they would freeze at load. Every text and status colour has 4.5 contrast (`palette.test.mjs`).

## Watch out

- **Layout name.** It is `agent-hq` (file, theme and `layout.switch` name); older installs used `hq`.
- **Commands reach one copy.** Don't put the `nextCommand` loop only in `nav`; see the request pattern.
  Don't call `setShared` or `notify` from `render` (Herdr re-renders every mod and loops).
- **No timers.** QuickJS has no `setTimeout`: use `cx.timer.every`, `cx.spawn`, and `.loop()` for motion.
  `a ?? b || c` is a syntax error. Every clickable element needs a unique `.id()`.
- **Floor width.** `on_size_change` gives window pixels; divide by `settings().zoom` before using it for
  column widths.
- **Department colours.** `org.js` and `orgstore.js` hand out stock hexes so they run under `node --test` without
  Herdr. Draw them through `ink()`: it maps those to theme slots and makes a person's own colour readable.
- **Voice is macOS only.** ffmpeg uses `avfoundation`; `whisper-cli` comes from Homebrew or PATH and
  transcribes in the UI language (`-l en`/`-l tr`). The hallucination filter lists common English and
  Turkish silence phrases. macOS asks for microphone access the first time.
- **Spotify** needs the Spotify app and Automation permission; it polls every 2s while visible.
- **Ops scheduled jobs.** Jobs come from this machine's crontab and LaunchAgents on macOS, or user
  systemd timers (then crontab) on Linux. Unsupported or malformed schedules are skipped; names omit
  command arguments. Machine snapshots refresh every 30s and jobs every 5 min.
- **Figure moods.** `scowl`, `snooze`, and `urge` exist but are never shown (wait time is always 0).
- **Assumptions.** `python3` on PATH (and on each connected machine for Ops); department rooms live in
  `~/Development/<name>`; duty means the space named exactly "Ops"; the Usage board shows at most five
  named projects plus "other"; weekly buckets are 56 per window; the agent move popup has no scroll
  box and caps at 620px.
- **Moving an agent** to a local space parks the terminal and keeps it in the target space as a new
  tab; remote terminals and the Lounge get labels only.
- **Costs** are API list-price estimates, not bills; events without a known price count as unpriced.
- **`hq-send`** must be on PATH for conversation badges; plain `hc send` draws none.
- The layout names `hq-tabs`, `hq-toast`, `hq-graph` and `hq-issues` as separate mods; install all five
  folders or the tab strip, toasts and side panels fall back or go missing. Key bindings are opt-in:
  `./install.sh --keys` adds `ctrl-shift-m` → `hq.voice` for this layout only and never replaces a key in use;
  bind `hq.demo` yourself if wanted.

## Done when

- `herdr-app check mods/hq`, `herdr-app check mods/hq-tabs` and `herdr-app check mods/hq-toast` each
  print `check passed`.
- `node --test 'mods/**/*.test.mjs'` and `(cd mods/hq/helpers && python3 -I -m unittest)` pass.
- `herdr-app do layout.switch '{"name":"agent-hq"}'` shows the sidebar, nav, FLOOR screen and status bar;
  each of the six nav buttons shows its screen and highlights in amber.
- With no `hq.lang` set, the language dialog opens once; choosing Türkçe turns the nav into
  ÇALIŞMA, ŞİRKET, ... Turkish labels and a restart does not reopen the dialog.
- `herdr-app do hq.demo` fills every board with sample data and shows repo "acme-api" in the nav; running
  it again returns to live data.
- An agent that turns blocked shows a blinking "!" on its desk, the waiting banner, a yellow status-bar
  count and a Dock badge.
- Within a few minutes of a visible window, USAGE shows each installed provider's weekly bar, SAVINGS
  shows rtk totals (if rtk is installed) and context-mode totals (if context-mode is installed), and OPS shows "this computer" with CPU, memory and disk rings.
- Clicking a desk switches to WORK and focuses that agent; clicking an empty desk lists installed agents.
- Renaming a pane role in its header adds `org.role` to the terminal (`hc get <t>` shows it) and the
  desk's plate changes.
- On macOS with ffmpeg, whisper-cli and the model installed, VOICE records, stops and pastes the
  transcript into the focused agent.
