// Sample data in the exact shapes of docs/CONTRACT.md. Views get it from `data(key)` in
// kit.js while `herdr-app check` runs or shared("hq.demo") is true, so every board can be
// drawn and compared with design/index.html before the fetcher exists.

const HOUR = 3600e3, DAY = 24 * HOUR;
import { dayKey } from "./waits.js";
const now = 1796070000000, today = dayKey(now); // fixed, so the fixtures never change between renders

const wave = (n, seed, base = 1) => Array.from({ length: n }, (_, i) => Math.max(0, base * (0.6 + 0.4 * Math.sin(i * seed) + (i % 8 < 3 ? -0.5 : 0))));
// 56 buckets spanning the provider window; tokens per project index; empty after `upto`.
const BUCKET_MS = 3 * HOUR;
const buckets = (shares, upto, seed) => Array.from({ length: 56 }, (_, i) => (i < upto ? shares.map((s, k) => Math.round(1e6 * s * (0.5 + 0.5 * Math.abs(Math.sin(i * seed + k))) * (i % 8 < 3 ? 0.1 : 1))) : null));

const demoAgents = [
  ["claude-code", "working", "Lead", "Development", "demo-development"], ["codex", "working", "Backend", "acme-api", "demo-acme-api"],
  ["cursor", "blocked", "Frontend", "web-shop", "demo-web-shop"], ["antigravity", "idle", "Docs", "docs-site", "demo-docs-site"],
  ["claude-code", "working", "Lead", "Ops", "demo-ops"], ["codex", "working", "Monitor", "Ops", "demo-ops-build"],
  ["cursor", "working", "Lead", "Design", "demo-design", null, 960_000], ["antigravity", "done", "Review", "Lounge", "demo-development"],
  ["claude-code", "working", "Helper", "acme-api", "demo-acme-api", "demo-codex-acme"],
  ["claude-code", "blocked", "Backend", "mobile-app", "demo-mobile-app", null, 420_000], ["copilot", "blocked", "Docs", "brand-kit", "demo-brand-kit", null, 30_000],
].map(([app, status, role, space_name, space, address, wait]) => ({ app, status, status_wait_ms: wait ?? (status === "idle" ? 180_000 : status === "blocked" ? 90_000 : 0), tab_name: app, pane_name: role, title: role, space_name, space, address: `demo:${address ?? `${app}:${space}`}` }));
// What each blocked demo agent's terminal shows (`hc read` text, ANSI and box lines included), for the asks popup.
const ESC = "\x1b";
const demoAsks = {
  "demo:antigravity:demo-docs-site": "⏺ The 1.4 release notes are ready and CI is green.\n\n  Should I cut the tag?\n\n✻ Baked for 2m 3s",
  "demo:claude-code:demo-mobile-app": [
    `${ESC}[1m⏺${ESC}[0m Bash(npm install --save-dev detox)`,
    "╭──────────────────────────────────────────────────────────────╮",
    "│ Bash command                                                 │",
    "│                                                              │",
    "│   npm install --save-dev detox                               │",
    "│   Add Detox for the end-to-end tests                         │",
    "│                                                              │",
    "│ Do you want to proceed?                                      │",
    `│ ${ESC}[36m❯ 1. Yes${ESC}[0m                                                     │`,
    "│   2. Yes, and don't ask again for npm install commands       │",
    "│   3. No, and tell Claude what to do differently (esc)        │",
    "╰──────────────────────────────────────────────────────────────╯",
    `${ESC}[2m  Esc to cancel · Tab to amend · ctrl+e to explain${ESC}[0m`,
  ].join("\n"),
  "demo:cursor:demo-web-shop": [
    "I found two checkout flows: the old /cart/pay page and the new /checkout wizard.",
    "",
    "",
    "Should I move the coupon field into the new wizard and delete /cart/pay,",
    "or keep both pages until the next release?",
    "",
    "────────────────────────────────────────",
    "❯ ",
    "────────────────────────────────────────",
    "  ⏵⏵ auto-accept edits on (shift+tab to cycle)",
  ].join("\n"),
  "demo:copilot:demo-brand-kit": [
    "● Update the colour tokens in tokens/brand.json",
    "",
    "────────────────────────────────────────",
    "  Allow Copilot to run this command?",
    "  $ node scripts/build-tokens.mjs --write",
    "",
    "❯ 1. Yes",
    "  2. Yes, and approve node for the rest of this session",
    "  3. No, and tell Copilot what to do differently (Esc)",
    "",
    "  ↑↓ to navigate · Enter to select · Esc to cancel",
  ].join("\n"),
};
const demoTerminals = demoAgents.map((a) => ({ address: a.address, parent: a.pane_name === "Helper" ? "demo:codex:demo-acme-api" : null, labels: { "org.role": a.pane_name, "hq.msg.from": "demo:codex:demo-acme-api", "hq.msg.at": -120_000 } }));

export const FIXTURES = {
  "hq.demoOrg": {
    spaces: [
      { id: "demo-development", name: "Development", folder: "~/Development", active: true },
      ...["acme-api", "web-shop", "mobile-app", "docs-site"].map((name) => ({ id: `demo-${name}`, name, folder: `~/Development/${name}` })),
      { id: "demo-ops", name: "Ops", machine: "ops-room" }, { id: "demo-ops-build", name: "build-01", machine: "build-01" },
      { id: "demo-design", name: "Design" }, { id: "demo-brand-kit", name: "brand-kit", folder: "~/Development/brand-kit" },
    ],
    agents: demoAgents,
    terminals: demoTerminals,
  },
  "hq.demoAsks": demoAsks,
  // helpers/talk.py's reply for the map; `at` and `last` are ms from now.
  "hq.demoTalk": {
    messages: [
      ["demo-ops", "demo-acme-api", 49, "The build takes 7 seconds, under the limit."], ["demo-development", "demo-ops", 31, "Should certificate dates go into the file?", true],
      ["demo-ops", "demo-development", 27, "Done, it is refreshed every 6 hours."], ["demo-design", "demo-ops", 18, "The new version is out, can you check the live site?", true],
      ["demo-acme-api", "demo-ops", 3, "Deployed. Can you look at the health check?", true],
    ].map(([from, to, min, text, asks = false]) => { const at = (space) => demoAgents.find((a) => a.space === space && a.status === "working" && a.pane_name !== "Helper").address; return { from: at(from), to: at(to), at: -min * 60e3, text, asks }; }),
    agents: {
      "demo:codex:demo-acme-api": { last: -30e3, helpers: [{ name: "review", done: false, at: -30e3 }, { name: "engine", done: true, at: -12 * 60e3 }] },
      "demo:cursor:demo-design": { last: -14 * 60e3, helpers: [] },
    },
    labels: Object.fromEntries(demoAgents.map((a, i) => [a.address, { "agent.context": String([44, 71, 35, 20, 78, 52, 88, 30, 25, 61, 40][i]) }])),
  },
  "hq.today": {
    at: 1796070000000,
    repos: [
      { id: "p1", name: "web-shop", url: "https://github.com/acme/web-shop", ci: { state: "fail", check: "test" }, ready: 0, merged: 3, releases: 0 },
      { id: "p2", name: "acme-api", url: "https://github.com/acme/acme-api", ci: { state: "ok", check: null }, ready: 1, merged: 4, releases: 2 },
      { id: "p3", name: "docs-site", url: "https://github.com/acme/docs-site", ci: { state: "run", check: null }, ready: 0, merged: 0, releases: 0 },
    ],
    runners: [{ repo: "acme-api", list: [{ name: "runner-1", state: "idle" }, { name: "runner-2", state: "busy" }], queued: 0, queued_since: null },
      { repo: "web-shop", list: [{ name: "runner-3", state: "off" }], queued: 2, queued_since: 1796070000000 - 12 * 60e3 }],
  },
  "hq.orbit": { at: 1796070000000, tasks: [{ id: "SOC-12", title: "Post the launch story", due: today, url: "https://example.com" }] },
  "hq.facts": [
    { name: "Mail backup", kind: "backup", ok: true, at: 1796070000000 - 3 * 3600e3, expires: null, note: null, fresh_h: 26 },
    { name: "Shop database backup", kind: "backup", ok: true, at: 1796070000000 - 50 * 3600e3, expires: null, note: null, fresh_h: 26 },
    { name: "acme.example", kind: "cert", ok: true, at: 1796070000000 - 3600e3, expires: 1796070000000 + 41 * 864e5, note: null, fresh_h: 26 },
  ],
  "hq.quota": {
    at: now,
    providers: [
      { id: "claude", name: "Claude Code", plan: "Max 20x", ok: true, limits: [
        { id: "session", role: "session", duration_ms: 5 * HOUR, used: 38, elapsed: 52, resets_at: now + 2.4 * HOUR },
        { id: "weekly", role: "weekly", duration_ms: 7 * DAY, used: 59, elapsed: 62, resets_at: now + 2.66 * DAY, forecast: 94 },
        { id: "weekly_model", role: "model", scope: "Fable", duration_ms: 7 * DAY, used: 74, elapsed: 62, resets_at: now + 2.66 * DAY },
      ] },
      { id: "codex", name: "Codex", plan: "Plus", ok: true, reset_credits: { available: 1, expires_at: [now + 4 * DAY] }, limits: [
        { id: "session", role: "session", duration_ms: 5 * HOUR, used: 12, elapsed: 30, resets_at: now + 3.5 * HOUR },
        { id: "weekly", role: "weekly", duration_ms: 7 * DAY, used: 32, elapsed: 55, resets_at: now + 3.15 * DAY, forecast: 58 },
      ] },
      { id: "agy", name: "Antigravity", plan: "Pro", ok: true, limits: [
        { id: "session", role: "session", scope: "gemini", used: 8, elapsed: 20, resets_at: now + 4 * HOUR, duration_ms: 5 * HOUR },
        { id: "weekly", role: "weekly", scope: "gemini", used: 27, elapsed: 48, resets_at: now + 3.6 * DAY, forecast: 55, duration_ms: 7 * DAY },
        { id: "weekly_model", role: "model", scope: "other_models", used: 11, elapsed: 48, resets_at: now + 3.6 * DAY, forecast: 23, duration_ms: 7 * DAY },
      ] },
      { id: "copilot", name: "Copilot CLI", plan: "individual", ok: true, limits: [
        { id: "monthly", role: "weekly", days: 30, used: 38, elapsed: 50, resets_at: now + 15 * DAY, forecast: 76, duration_ms: 30 * DAY },
      ] },
      { id: "cursor", name: "Cursor", ok: false, reason: "off" },
    ],
  },

  "hq.quotaLog": {
    at: now,
    samples: Object.fromEntries([["claude:session:", 5 * HOUR, 2.4 * HOUR, 38], ["claude:weekly:", 7 * DAY, 2.66 * DAY, 59], ["claude:weekly:Fable", 7 * DAY, 2.66 * DAY, 74], ["codex:weekly:", 7 * DAY, 3.15 * DAY, 32]]
      .map(([key, span, left, used]) => [key, { used, resets_at: now + left, points: [0.04, 0.2, 0.35, 0.42, 0.6, 0.68, 0.9, 1].map((share, i) => [now - (span - left) * (1 - i / 7), Math.round(used * share)]) }])),
    events: [
      { at: now - 5 * DAY, provider: "claude", type: "reset", limits: [{ id: "weekly", scope: null, from: 81, to: 0 }], by: "me" },
      { at: now - 18 * DAY, provider: "claude", type: "reset", limits: [{ id: "weekly", scope: null, from: 64, to: 0 }], by: null },
      { at: now - 33 * DAY, provider: "codex", type: "expired", count: 1, by: null },
    ],
  },
  "hq.resetCredits": [{ id: "sample", provider: "claude", kind: "model", count: 2, expires: now + 71 * DAY }],

  "hq.tokens": {
    at: now,
    range: "7d",
    totals: { tokens: 1.2e9, input: 13e6, output: 11e6, cache_write: 31e6, cache_read: 1.1e9, cost: 1268, unpriced_tokens: 12e6 },
    projects: [
      { name: "acme-api", tokens: 374e6, cost: 465, unpriced_tokens: 0, share: 32, trend: wave(14, 1.3) },
      { name: "web-shop", tokens: 272e6, cost: 347, unpriced_tokens: 0, share: 23, trend: wave(14, 2.1) },
      { name: "General", tokens: 144e6, cost: 115, unpriced_tokens: 4e6, share: 12, trend: wave(14, 0.7) },
      { name: "Ops", tokens: 131e6, cost: 70, unpriced_tokens: 0, share: 11, trend: wave(14, 1.9) },
      { name: "party-game", tokens: 127e6, cost: 131, unpriced_tokens: 0, share: 11, trend: wave(14, 2.6) },
      { id: "other", tokens: 124e6, cost: 0, unpriced_tokens: 8e6, share: 11, trend: wave(14, 0.4) },
    ],
    daily: ["thu", "fri", "sat", "sun", "mon", "tue", "wed"].map((day, i) => ({ day, by: [32, 23, 12, 11, 11, 11].map((s, k) => Math.round(1e6 * s * (0.5 + 0.6 * Math.abs(Math.sin(i * 1.9 + k))))) })),
    models: [
      { name: "Fable 5.2", share: 58 }, { name: "Opus 5.5", share: 17 }, { name: "Sonnet 5.5", share: 14 },
      { name: "Codex", share: 9 }, { name: "Antigravity", share: 2 },
    ],
    // Per provider, the current weekly window split by project (indexes match `projects`).
    weekly: {
      claude: { start: now - 4.34 * DAY, end: now + 2.66 * DAY, bucket_ms: BUCKET_MS, buckets: buckets([29, 8, 7, 6, 5, 4], 35, 1.7),
        burn: [{ project: 0, tokens: 8.0e6, rate: 0.5 }, { project: 1, tokens: 4.1e6, rate: 0.4 }, { project: 2, tokens: 3.6e6, rate: 0.4 }] },
      codex: { start: now - 3.85 * DAY, end: now + 3.15 * DAY, bucket_ms: BUCKET_MS, buckets: buckets([20, 6, 3, 3, 0, 0], 31, 1.1),
        burn: [{ project: 0, tokens: 6.1e6, rate: 0.5 }, { project: 1, tokens: 571e3, rate: 0.1 }] },
      agy: { start: now - 3.4 * DAY, end: now + 3.6 * DAY, bucket_ms: BUCKET_MS, buckets: buckets([12, 5, 4, 3, 2, 1], 28, 0.9),
        burn: [{ project: 0, tokens: 2.2e6, rate: 0.3 }, { project: 1, tokens: 900e3, rate: 0.1 }] },
    },
  },

  "hq.rtk": {
    at: now,
    summary: { total_commands: 38199, total_input: 12888402, total_output: 9958143, total_saved: 2934953, avg_savings_pct: 22.77, avg_time_ms: 1425, oversized_excluded: 529 },
    commands: [
      { cmd: "rtk lint eslint", count: 138, saved: 5.1e6, pct: 99.9 }, { cmd: "rtk grep", count: 10858, saved: 1.9e6, pct: 39.5 },
      { cmd: "rtk read", count: 5255, saved: 676600, pct: 14.7 }, { cmd: "rtk dotnet build", count: 1, saved: 438900, pct: 99.9 },
      { cmd: "rtk rg", count: 388, saved: 185700, pct: 47.4 }, { cmd: "rtk git diff", count: 1, saved: 96300, pct: 93.7 },
    ],
    daily: Array.from({ length: 30 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, saved: Math.round(1e3 * Math.max(2, 30 + 45 * Math.abs(Math.sin(i * 0.55)) + 18 * Math.sin(i * 1.9) + (i % 7 > 4 ? -25 : 0))) })),
    coverage: [
      { agent: "Claude Code", rtk: "full", ponytail: "full", ctx: "full" }, { agent: "Codex", rtk: "full", ponytail: "full", ctx: "full" },
      { agent: "Copilot CLI", rtk: "full", ponytail: "full", ctx: "full" }, { agent: "Cursor", rtk: "full", ponytail: "partial", ctx: "none" },
      { agent: "Antigravity", rtk: "full", ponytail: "partial", ctx: "full" }, { agent: "opencode", rtk: "none", ponytail: "none", ctx: "none" },
    ],
  },

  "hq.ctx": {
    at: now,
    summary: { calls: 2140, produced: 48.6e6, returned: 6.9e6, saved: 41.7e6, pct: 85.8, projects: 7, skipped: 0 },
    daily: Array.from({ length: 30 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, saved: Math.round(1e4 * Math.max(5, 120 + 90 * Math.abs(Math.cos(i * 0.4)) + (i % 7 > 4 ? -80 : 0))) })),
    tools: [
      { tool: "ctx_execute", count: 610, saved: 18.2e6, pct: 96.1 }, { tool: "Bash", count: 1180, saved: 9.4e6, pct: 61.3 },
      { tool: "mcp:orbit:get_doc", count: 42, saved: 6.1e6, pct: 98.3 }, { tool: "Read", count: 260, saved: 5.3e6, pct: 88.4 },
      { tool: "ctx_index + search", count: 48, saved: 2.7e6, pct: 54.0 },
    ],
  },

  "hq.skills": {
    at: now,
    version: { cli: "0.33.0", latest: "0.35.0" },
    source: { skills: 2, plugins: 1 },
    last_sync: now - 9.5 * HOUR,
    targets: ["claude", "codex", "cursor", "copilot", "antigravity-cli", "antigravity", "opencode", "gemini", "grok", "devin", "kimi-code", "universal", "xcode-claude"].map((name) => ({ name, synced: true, skills: 2 })),
    matrix: [
      { agent: "Claude Code", skills: "full", ponytail: "full", rtk: "full", hooks: "full" },
      { agent: "Codex", skills: "full", ponytail: "full", rtk: "full", hooks: "full" },
      { agent: "Copilot CLI", skills: "full", ponytail: "full", rtk: "full", hooks: "full" },
      { agent: "Cursor", skills: "full", ponytail: "partial", rtk: "full", hooks: "partial" },
      { agent: "Antigravity", skills: "full", ponytail: "partial", rtk: "full", hooks: "none" },
      { agent: "opencode", skills: "full", ponytail: "none", rtk: "none", hooks: "none" },
    ],
    context: [
      { provider: "claude", loading: "always", tokens: 2700 }, { provider: "claude", loading: "on_demand", tokens: 65500 },
      { provider: "other", loading: "always", tokens: 223 }, { provider: "other", loading: "on_demand", tokens: 15600 },
    ],
    library: [
      { name: "skillshare", kind: "skill", source: "github", reach_count: 13, reach_type: "targets" }, { name: "graphify", kind: "skill", source: "local", reach_count: 13, reach_type: "targets" },
      { name: "ponytail 5.3.3", kind: "plugin", source: "github", reach_count: 4, reach_type: "targets" }, { name: "rtk 1.2.1", kind: "hook", source: "external", reach_count: 5, reach_type: "agents" },
    ],
    log: [
      { at: now - 9.5 * HOUR, text: "13 skills removed, 13 targets synced", kind: "sync" },
      { at: now - 10.6 * HOUR, text: "ponytail installed as a plugin for 4 agents", kind: "plugin" },
    ],
    trash: { count: 13, days: 7 },
  },

  "hq.ops": {
    at: now,
    machines: [
      { name: "thisComputer", role: "local", online: true, cpu: 31, mem: 58, disk: 64, cpu_series: wave(60, 0.37, 31),
        facts: [["load", "2,1"], ["uptime", "6d"], ["agents", "13"], ["terminals", "14"]], history: Array(48).fill("ok") },
      { name: "build-01", role: "sshConnected", online: true, cpu: 9, mem: 42, disk: 81, cpu_series: wave(60, 0.23, 9),
        facts: [["load", "0,4"], ["uptime", "41d"], ["agents", "0"]],
        history: Array.from({ length: 48 }, (_, i) => ((i >= 30 && i <= 32) || i >= 44 ? "warn" : "ok")) },
    ],
    alerts: [{ machine: "build-01", level: "warn", code: "diskThreshold", value: 81, threshold: 80 }],
    jobs: [{ name: "daily-backup", in_hours: 3.25, source: "launchagent" }, { name: "workspace-cleanup", in_hours: 9, source: "cron" }, { name: "system-maintenance.timer", in_hours: 14.5, source: "systemd" }],
  },

  // PROJECTS: raw numbers; projectscore.js turns them into corners. The last one has corners nobody could measure.
  "hq.projects": {
    at: now, skipped: 0,
    projects: [
      { id: "p1", name: "web-shop", spaces: ["web-shop"], why: {}, ci: { ok: 21, done: 31 }, speed_h: 9, merged: { total: 21, fixed: 4 }, weeks: [5, 7, 6, 9, 8, 6, 4, 3],
        tokens: { week: 154e6, average: 110e6, span: 386e6, per_pr: 18.4e6 }, order: { branches: 2, prs: 1, unreleased: 23, dirty: false }, released_at: now - 12 * DAY },
      { id: "p2", name: "acme-api", spaces: ["acme-api"], why: {}, ci: { ok: 62, done: 64 }, speed_h: 3, merged: { total: 38, fixed: 3 }, weeks: [8, 11, 9, 14, 12, 15, 13, 9],
        tokens: { week: 210e6, average: 175e6, span: 372e6, per_pr: 9.8e6 }, order: { branches: 1, prs: 0, unreleased: 4, dirty: false }, released_at: now - 3 * DAY },
      { id: "p3", name: "docs-site", spaces: ["docs-site"], why: {}, ci: { ok: 12, done: 12 }, speed_h: 1, merged: { total: 9, fixed: 0 }, weeks: [2, 3, 1, 4, 3, 2, 5, 3],
        tokens: { week: 14e6, average: 14e6, span: 28e6, per_pr: 3.1e6 }, order: { branches: 4, prs: 0, unreleased: 11, dirty: false }, released_at: now - 41 * DAY },
      { id: "p4", name: "notes", spaces: ["notes"], why: { ci: "noGithub", prs: "noGithub" }, ci: null, speed_h: null, merged: null, weeks: null,
        tokens: { week: 3e6, average: null, span: 3e6 }, order: { branches: 0, prs: null, unreleased: null, dirty: true }, released_at: null },
    ],
  },
  "hq.waits": {
    at: now, open: {},
    days: { [today]: {
      "web-shop": { working: 6.6 * HOUR, blocked: 6.3 * HOUR, longest: 1.8 * HOUR }, "acme-api": { working: 14.8 * HOUR, blocked: 4.2 * HOUR, longest: 35 * 60e3 },
      "docs-site": { working: 3 * HOUR, blocked: 25 * 60e3, longest: 9 * 60e3 },
    } },
  },

  "hq.update": { at: now, current: "v0.2.0", latest: "v0.3.0", newer: true, source: "/tmp/herdr-agent-hq" },

  // The top bar's git and GitHub part. Not published by the collector: nav and its popups read these
  // in demo mode and in `herdr-app check` instead of running git and gh. Raw command output, so the
  // real parsers draw it.
  "hq.demoGit": {
    repo: "acme-api", root: "/demo/acme-api", branch: "feat/remote-project", upstream: "origin/feat/remote-project",
    ahead: 2, behind: 0, changes: 3, untracked: 1, worktrees: 2, remoteUrl: "git@github.com:acme/acme-api.git", github: true,
  },
  "hq.demoBranches": [
    ["refs/heads/feat/remote-project", "origin/feat/remote-project", "[ahead 2]", 2 * 60, "*"],
    ["refs/heads/integration", "origin/integration", "[ahead 1]", 4 * 86400, ""],
    ["refs/heads/main", "origin/main", "", 4 * 86400 + 300, ""],
    ["refs/heads/feat/git-design", "origin/feat/git-design", "[ahead 3, behind 1]", 20, ""],
    ["refs/heads/old/spike", "origin/old/spike", "[gone]", 40 * 86400, ""],
    ["refs/remotes/origin/HEAD", "", "", 0, ""],
    ["refs/remotes/origin/main", "", "", 4 * 86400 + 300, ""],
    ["refs/remotes/origin/fix/ui", "", "", 9 * 86400, ""],
  ].map(([ref, up, track, ago, head]) => [ref, up, track, Math.floor(Date.now() / 1000) - ago, head].join("\t")).join("\n"),
  "hq.demoKnownAgents": [{ key: "claude", name: "Claude Code", run: ["claude"], installed: true }, { key: "codex", name: "Codex", run: ["codex"], installed: true }],
  "hq.demoWorktrees": "worktree /demo/acme-api\nHEAD 1\nbranch refs/heads/feat/remote-project\n\nworktree /demo/wt/git-design\nHEAD 2\nbranch refs/heads/feat/git-design\n",
  "hq.demoPr": {
    number: 10, title: "New project can open on another connected machine", state: "OPEN", isDraft: false,
    headRefName: "feat/remote-project", headRefOid: "a2fdfe5aa", baseRefName: "main", additions: 139, deletions: 25, changedFiles: 8,
    reviewDecision: "", mergeStateStatus: "BLOCKED", mergeable: "MERGEABLE", url: "https://github.com/acme/acme-api/pull/10",
    statusCheckRollup: [
      { __typename: "CheckRun", name: "Unit tests (JavaScript)", workflowName: "test", status: "COMPLETED", conclusion: "FAILURE", detailsUrl: "https://github.com/acme/acme-api/actions/runs/4242/job/1" },
      { __typename: "StatusContext", context: "ci-local", state: "SUCCESS", targetUrl: null },
    ],
  },
  "hq.demoRuns": [
    { databaseId: 4242, status: "completed", conclusion: "failure", name: "test", event: "pull_request", headSha: "a2fdfe5aa", createdAt: new Date(Date.now() - 180e3).toISOString() },
    { databaseId: 4241, status: "completed", conclusion: "success", name: "test", event: "pull_request", headSha: "dacf418bb", createdAt: new Date(Date.now() - HOUR).toISOString() },
  ],
};
