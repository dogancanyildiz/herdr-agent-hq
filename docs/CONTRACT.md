# Data contract

The single collector (`data.js`, role `data`) publishes the following shared values. Views read them with `data(key)`. Exact sample shapes live in `mods/hq/fixtures.js`. The collector publishes a value only when its contents change.

Every value starts with `{ at: <epoch milliseconds>, ... }`, except `hq.update` when `install.json` is absent: that value is `{}` and has no `at`. A collection failure is represented by `null` or `{ at, error: "<short reason>" }`; views show an empty state rather than inventing zero values.

| Key | Contents | Source | Interval |
|---|---|---|---|
| `hq.quota` | Quota windows per provider | Local provider CLIs | 5 min |
| `hq.tokens` | Tokens, API-equivalent cost, project/day/model breakdown, weekly buckets | Local session logs | 5 min |
| `hq.rtk` | RTK savings, commands, daily series, agent coverage (`rtk`, `ponytail`, `ctx` = context-mode Skillshare binding) | `rtk gain -f json` and derived data | 2 min |
| `hq.ctx` | context-mode bytes kept out of agent context: `summary { calls, produced, returned, saved, pct, projects, skipped }`, `daily[] { date, saved }` (last 30 days), `tools[] { tool, count, saved, pct }` (top 8, saved > 0). `saved = max(0, produced − returned)` clamped per (session, agent, subagent) group for the total, per group and local day for `daily`, per tool for `tools`; the total matches `ctx_stats`, whose week chart differs (UTC days, hook redirects). `daily` lists days with activity only. Units are bytes, not tokens. If every db fails to read, the value is `{ at, error }`. | `~/.context-mode/projects/*/context.db` `events` table, opened read-only (undocumented schema) | 2 min |
| `hq.skills` | Skillshare status | `skillshare ... --json` | 1 min while visible |
| `hq.ops` | Machines, 24-hour history (30-minute marks: `ok`, `warn`, `down`, `gap`), alerts, local scheduled jobs in the next 24 hours | `exec(..., { on: machine })`; local `ops.py jobs` | 30 sec machines, 5 min jobs |
| `hq.today` | `{ at, repos: [{ id, name, url, ci: { state: "ok" \| "fail" \| "run", check }, ready, merged, releases }], runners: [{ repo, list: [{ name, state: "idle" \| "busy" \| "off" }], queued, queued_since }] }`; `id` as in `hq.projects`, `merged` and `releases` in the last 24 h | `gh` (one GraphQL call, runners per repository), read only | 3 min |
| `hq.orbit` | Open Orbit tasks due today or earlier: `{ at, tasks: [{ id, title, due, url }] }`, or `{ at, off: true }` without a key. No descriptions | Orbit's MCP endpoint, `list_tasks` only; key and address from the macOS keychain item `hq-orbit` | 10 min |
| `hq.facts` | Backups, certificates and the like: `[{ name, kind, ok, at, expires, note, fresh_h }]` | `hq-facts.json` in the app folder, written by whoever keeps the servers | 1 min |
| `hq.projects` | Raw numbers per local git repository for the PROJECTS board (see below) | `git` and `gh`, read only (no fetch); the token event cache | 30 min |
| `hq.waits` | How long agents worked and waited for you, per local day and space: `{ at, days: { ["YYYY-MM-DD"]: { [space]: { working, blocked, longest } } }, open }` in ms | Herdr's live agent states (`waits.js`) | 30 s |
| `hq.update` | Installed release vs the newest `vX.Y.Z` tag on the install's clone: `{ current, latest, newer, source }`. `{}` (no `at`) when `install.json` is absent. A failed check is `{ current, newer: false, error }` from the helper; the collector stores `{ at, error }` and does not publish `newer: true` for that failure. An older `newer: true` can remain for up to 15 min while a later error is held. `hq.updateAt` is the epoch ms of the last successful check; another check waits until that is 6 h old (a check up to 10 min early still runs). A failed check stores `now − 6 h + 30 min`, so the next try waits about 20 min (the 10 min early window) instead of running on every window show. | `helpers/update.py` (`git ls-remote --tags --refs origin`) | 6 h, skipped while `hq.updateAt` is younger |

## Quota data

Credentials are never read directly. Claude Code uses `claude -p` with the `get_usage` control request (stream-json); its status-line tags are a fallback. Codex uses `codex app-server` JSON-RPC `account/rateLimits/read`, falling back to the latest `rate_limits` from `~/.codex/sessions/**/*.jsonl`. Antigravity uses `agy -p /usage --output-format json` (or `/quota` on older versions); every model group keeps its own windows, told apart by `scope` (`gemini`, `other_models`), and the group that is not the provider's weekly one gets id `weekly_model`. Copilot uses `gh api /copilot_internal/user` (`gh` keeps the token; only the JSON is read): the `premium_interactions` snapshot becomes one limit `monthly` (`used` = 100 - `percent_remaining`, reset at `quota_reset_date_utc`, window = previous calendar month) with `role: "weekly"` so it fills the single long-window slot; `unlimited` snapshots are not limits. If `gh` is missing, not logged in, has no Copilot, or answers non-JSON, Copilot reports `ok: false` with a reason. Cursor is disabled and reported with `ok: false, reason: "off"`. No keychain or OAuth token is read; the Copilot endpoint is undocumented and is reached only through `gh`.

### Accounts

A shell alias that starts `claude`, `codex`, `agy` or `copilot` with another home or config folder (the variables in `OWN` of `helpers/accounts.py`, e.g. `alias agy2='HOME=~/.agy2 agy'`) is a second account. `helpers/accounts.py` reads them with an interactive `$SHELL`; functions, wrapper scripts and `$(...)` values are not seen. The account is one more provider with id `<cli>:<alias>` and name `<CLI> · <alias>`, read in its own environment; one that cannot be read is `ok: false` and does not affect the others. `hq.quota.accounts[]` is `{ id, base, alias, run }`, where `run` starts it through the alias. Variable values are never published. A Copilot account needs a `gh` sign-in of its own (`HOME`, `XDG_CONFIG_HOME`, `GH_CONFIG_DIR` or a token variable), otherwise its quota is not read. Token events carry the same id as `provider`; history copied along with a home folder is counted once.

A provider limit has `id`, `role`, `used`, `duration_ms`, and optional `elapsed`, `resets_at`, and `forecast`. `role` is `session`, `weekly`, or `model`. At most one limit per provider has role `weekly`; when no weekly window is supplied, the longest window takes that role. `duration_ms` is the window length. Model-scoped limits include a neutral `scope` string. Non-weekly day windows may include `days`. These are data fields; views compose localized labels. For one release, views also render a legacy cached `label` when present.

`elapsed` is the percentage of the window that has passed. `forecast` is null during the first 10% of the window; otherwise it is the projected ending percentage (`used / elapsed * 100`), capped at 999.

Codex also reports banked limit resets: `reset_credits: { available, expires_at[] }` (epoch ms, soonest first). It is read only; the mod never redeems one. Claude reports no such count, so those are entered by hand.

### Limit history and resets

The usage board computes its own forecasts in `limits.js`, because they leave out the quiet hours. Three shared values belong to it; none has `at`-based publishing.

| Key | Contents | Written by |
|---|---|---|
| `hq.quotaLog` | `{ at, samples, events, held }`. `samples["<provider>:<limit id>:<scope>"] = { used, resets_at, points: [[ms, used]] }`, the current window only and only where `used` changed. `events[]` (60 days, at most 50): `{ at, provider, type: "reset" \| "used" \| "expired", limits?, kind?, count?, by: "me" \| "all" \| null }`. A fall of 5 points or more while the reset is over 10 minutes away is an early reset. `held` is the last `reset_credits` seen per provider id. | collector; the board, when a reset is claimed or a credit used |
| `hq.resetCredits` | Resets entered by hand: `[{ id, provider, kind: "session" \| "weekly" \| "model" \| "full", count, expires, warned? }]`. The collector warns once in the last three days and moves lapsed ones to the history. | the board; collector |
| `hq.quietHours` | `null` or `{ from, to }`, local hours, may pass midnight. Left out of forecasts for windows longer than a day. | the board |

## Token data

Claude usage comes from `~/.claude/projects/<encoded-cwd>/*.jsonl` (`message.usage` and `message.model`). Codex usage comes from `~/.codex/sessions/**/rollout-*.jsonl` (`event_msg` / `token_count`). Antigravity usage comes from its local transcript logs under `~/.gemini/antigravity-cli/brain/**/.system_generated/logs/`; the working folder is resolved through local conversation history.

Project names are matched to live Herdr spaces using `org.js` rules. A git worktree counts as its main repository. Unmatched sessions use the neutral project id `other`; views translate that id. At most five named projects plus `other` are returned. API list-price cost is not a subscription bill. Events without known prices do not contribute to `cost`; their token counts are included in `totals.unpriced_tokens` and each project's `unpriced_tokens`.

`hq.tokens.weekly[provider]` contains the provider's current weekly window as `[start, end)`, divided into 56 buckets. `bucket_ms = (end - start) // 56`. Each bucket is an array of project token counts, or `null` for a future or unavailable bucket. Project array indices match `projects`. `daily[].day` is a neutral weekday id (`sun` through `sat`); the view localizes it.

Incremental read offsets are stored under `~/.cache/hq/`; logs are not reread from the beginning on every collection.

## Ops and Skillshare data

Helpers emit neutral codes; views translate them. The local machine name is `thisComputer`.

- `hq.ops` machine `facts` are `[key, value]` pairs with keys `load`, `uptime`, `agents`, `terminals`, `status`.
- `hq.ops.jobs[]` items are `{ name, in_hours, source }` for local cron, LaunchAgent, or systemd jobs; names exclude command arguments.
  Machine `role` is `local`, `sshConnected` or `sshClosed`. Alerts carry `code` with optional `value` and `threshold`
  instead of a localized `text`. Views still read older Turkish keys/values from a cached snapshot for one release.
- `hq.skills.context[]` items are `{ provider: "claude" | "other", loading: "always" | "on_demand", tokens }`.
  `hq.skills.library[].source` is `local` or `github`; `reach_count` with `reach_type` (`targets` or `agents`).
- Seat roles in the org model are stable codes: `lead`, `review`, `agent`, `helper`, `monitor`, `generalLead`, `onCall`, `break`, `Frontend`, `Backend`, `DevOps`, `Test`, and `Docs`; views translate them. Zone metadata may be `people:<n>`, `machines:<n>`, `remote:<machine>`, `generalWork`, `serverRoom`, `breakReview`, or `empty`.

## Projects data

`helpers/projects.py` takes the local spaces' folders as JSON and returns `{ at, projects[], skipped }`. Worktrees of one
repository are one project; at most 12 are read, `skipped` counts the rest. Paths are not published.

- `projects[]`: `{ id, name, spaces[], why, ci: { ok, done }, speed_h, merged: { total, fixed }, weeks[8], tokens: { week, average, span, per_pr }, order: { branches, prs, unreleased, dirty }, released_at }`, or with `error` when that project failed.
- What could not be read is null and `why` holds the reason code: `why.ci`, `why.prs`, `why.git` = `missing`, `auth`, `offline`, `timeout`, `github`, `noGithub` or `git`.
- `speed_h` is the median from the first commit's author date to the merge. `merged.fixed` counts PRs whose files a `fix` or `revert` touched within 3 days: an estimate from commit subjects and PR titles.
- `tokens.average` is the weekly average of the four weeks before the last 7 days (fewer for a younger project), null without earlier use.
- `projectscore.js` turns these into six 0-100 corners (`AXES` order). A corner without data is null: it is not 0 and is never the weakest. There is no combined score.
- `hq.map` (written by `map.js` only): `{ size: "s" | "m" | "l", places: { [space id/tab id]: { x, y, w?, h? } } }`, shape at the top of `maplayout.js`.
- `helpers/talk.py '{"<terminal>": "<Claude session id>"}'` (run by `map.js`, not by the collector): `{ at, messages: [{ from, to, at, text, asks }], agents: { [terminal]: { last, helpers: [{ name, done, at }] } } }` for the last hour, from `~/.claude/projects` on this computer, read only. It carries message text (160 characters at most), so its reply must not go into shared state.
- `hq-facts.json`: `{ "items": [{ "name", "kind": "backup" \| "cert" \| "other", "ok": bool, "at": when it was measured, "expires"?: end of a certificate, "note"?, "fresh_h"?: hours until the measurement is stale (26) }] }`. Times are ISO 8601 or epoch ms. For a backup `at` is when the job ended, so `fresh_h` must cover the backup interval plus the time between two writes of the file. `ok` says only that the job ended without an error. An old good result is shown as stale, never as fine. No secrets, addresses or log lines.
- `hq.projects[].mixed`: its space holds more than one repository, so waiting time is not attributed. `kept_at`: CI and PR numbers are from that earlier read because GitHub was unreachable (a day at most). PRs opened from `main`, `master`, `dev` or `develop` are release PRs and not counted.
- `~/.cache/hq/roots.json` maps a session folder to its main repository, so a deleted worktree's tokens stay with the project. Folders deleted before it existed stay unattributed.
- `hq.quota.providers[].stale`: read from an old Codex session log; shown, but not used as evidence of a reset.
- `hq.waits` keeps 14 days. An interval over 90 s between samples (sleep, closed app) is not counted, nor is demo mode. `open` holds the running wait per agent address. Terminal text is never stored.

## Organization (`org.js`)

`org()` derives live zones from `spaces()`, `agents()`, and `terminals()`:

```js
{
  zones: [{ id, name, kind: "dept" | "project" | "shared", dept, color, meta, space,
    seats: [{ role, lead, agent: { address, name, app, status, ctx, subs } | null }],
    racks: [{ name, note, level }] }],
  needs: [{ address, space, role, who }],
  counts: { working, blocked, done, idle },
  departments: [{ id, name, color, builtin }]
}
```

Terminal labels (`org.dept`, `org.project`, `org.role`) are authoritative. Without labels, department and project are inferred from space/folder rules, and role from the tab name. `org.dept=<department>` with no project label puts an agent in that department room; `org.project=<name>` puts it in that project's room. `org.dept=shared` selects the shared room. Clearing labels returns to inference.

Defaults place Ops and remote spaces in Ops, Development in its general room, and other spaces as projects under Development. User assignments in `~/.config/herdr-app/hq-org.json` can add departments or match spaces by folder, machine, or space id. The editable sidebar state is in `shared("hq.org")` and is merged with that file; malformed configuration is ignored. `org()` lists zones as Development, shared, Ops, custom departments, then projects. `hq.org.order` (optional array of department ids, written when a sidebar header is dragged) sets the department order for the sidebar and the Company floor (first = centre); ids it lacks follow in that default order, unknown ids are ignored, and a store without it keeps the default. `hq.org.projectOrder` (optional `{ [deptId]: [spaceId, …] }`, written when a project row or card is dropped on another of its own department) orders each department's projects in `org()`, so the sidebar and the floor agree; projects it lacks follow in the default order (busiest first, stable), unknown ids are ignored, `moveSpace` drops a space from the other lists and appends it to its new department's list when that list exists, and removing a department drops its list.

Blocked agents appear in `needs`. Completed agents and reviewers are drawn in the shared room without being removed from their project. Project zones are keyed `project:<space name>`; when two spaces share a name each gets its own zone, keyed `project:<name>#<space id>`, and an `org.project` label names the first space of that name. Moving a project (a floor or sidebar drop, or the move popup) writes only `hq.org.assign` (and `projectOrder`, when saved); agents' `org.dept`/`org.project` labels are never rewritten, so an agent placed elsewhere by hand stays there. Empty desks: a department room with agents gets one (`helper`, or `monitor` in Ops). Every project with a space, whatever its agent count, gets an empty desk for each of Frontend, Backend and Docs that no agent holds, then one `more` desk (`plus: true`) whose `suggest` lists Test, DevOps, review and any other standard role not yet held; clicking it opens the hire popup with that role choice first. A project without a space (label only) gets no empty desks.

## User state

The collector does not write these values.

| Key | Contents | Writer |
|---|---|---|
| `hq.org` | Custom departments, project assignments, department order and project order | Sidebar (`tree.js`, `orgstore.js`) |
| `hq.brand` | The two top-left brand lines (`{ top?, name? }`) | Brand header (`chrome.js`) |
| `hq.range` | Usage range: `24h`, `7d`, `30d`, or `all` | Usage view |
| `hq.lang`, `hq.langPromptDismissed` | UI language code; the first-run language dialog was shown | Language dialog (`chrome.js`); nav |
| `hq.demo` | Draw sample data without collector writes | Nav, on `herdr-app do hq.demo` |
| `hq.voice` | Voice recording state `{ terminal, started, wav, pid?, status, since? }` | `voice.js` |
| `hq.voiceReq`, `hq.move`, `hq.demoReq` | Stamped requests `{ ..., at }`; the nav copy runs each once | Buttons, agent menu, and `main.js` for key commands |
| `hq.updateRun` | Epoch ms while an install is in progress; ignored after 5 min. Cleared with no notification when `update.status` is `0`. | Status bar update chip |
| `hq.projectPick` | `id` of the project shown on the PROJECTS board | `projects.js` |
| `hq.contrastWas` | `{ value }` while light mode has raised `minimum_contrast` in `settings.json`, else null; `value` null means the key was absent | `appearance.js`, run by the nav |
| `hq.gitReq` | `{ at }`: a git or gh command just ran; the nav reads git and GitHub again on its next 2 s tick | Branch, sync and PR popups |

## Top bar git and GitHub

Not published: the nav copy reads git (`git.js`, every 10 s or when the shown folder changes) and,
for a github.com remote, `gh` (`gh.js`, every 60 s or when the branch changes), on the shown space's
machine; while hidden only the first read (so a reload there keeps the chips). Popups get the nav's last read as props (`root`, `machine`, `space`,
`repo`, `branch`, `upstream`, `ahead`, `behind`, `changes`; the PR popup also `pr` and `runs` as
parsed by `parsePr` / `parseRuns`). In demo mode and in `herdr-app check` they draw `hq.demoGit`,
`hq.demoBranches`, `hq.demoWorktrees`, `hq.demoPr`, `hq.demoRuns` from `fixtures.js` (raw command
output, so the real parsers run) and run nothing.

## Waiting agents' questions

Not published, and no shared key: the `asks` popup (`asks.js`) takes the org model's `needs` (top-level
blocked agents), adds each one's wait (`now - since`, or a fixture's `status_wait_ms`) and sorts the
oldest first. It reads each terminal's tail itself with `hc read <address> --lines 40` on open and every
5 s while the window is visible, and keeps only the cleaned lines (`cleanAsk`) in memory. A reply goes out
only when the text is not blank, `agents()` still reports that agent `blocked` with the `since` of the last
read, and a fresh read still shows the lines the card showed (`replyPlan`). The menu is
judged on the whole 40-line tail (`menuOf`). For a numbered menu (`choiceOptions`), the reply must be one of
its numbers, and the fresh read must show the same menu with the same highlighted line (`sameMenu`). Options 1-9
go out as `hc keys -- <address> <n>`; option 10 and up as up/down presses from the highlighted line (a menu with no
visible highlight is refused). Either way `enter` follows only if the same menu then highlights n. One hc round
trip between that read and the key stays unchecked: hc has no conditional key. The card says "Sent." only when that Enter went out or the menu closed on the key. For a menu without
numbers (`looksLikeMenu`: a highlighted option line with sibling lines, Yes/No lines, or a footer hint such
as enter to select, ↑/↓, esc to cancel, (y/n)), no reply goes out and the card points to Go. Only when the
tail shows no menu at all does the reply go out as `hc send --force -- <address> <text>`, and not while the
fresh read shows unsent text in the agent's input box (`draftOf`). In demo mode and in `herdr-app check` it draws the blocked agents of `hq.demoOrg` with
the terminal text in `hq.demoAsks` (raw, with ANSI and box lines, so the real cleaner runs), and reads and
sends nothing.
