// The screen switcher. The stage is a layout stack ("stage"); a button selects its child.
// On the right: where the shown tab stands in git (repo ▾ opens the history panel, branch ▾ the
// branch switcher, ⇅ the sync menu, uncommitted changes), its GitHub PR and CI when the remote is
// on GitHub, then the boards' headline numbers. Narrow bars drop whole chips, never half of one.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, run, notify, shared, setShared, checking, spaces, panes, exec, window, openOverlay, settings } from "herdr";
import { P, live, num, pct, data, weeklyOf } from "./kit.js";
import { FIXTURES } from "./fixtures.js";
import { gitInfo } from "./git.js";
import { ghInfo, parsePr, parseRuns, ciVerdict } from "./gh.js";
import { openBranches, openSync } from "./gitpop.js";
import { openPr } from "./prpop.js";
import { performMove } from "./agentmenu.js";
import { reconcileVoice, resumeVoice, voiceCommand, voiceTick } from "./voice.js";
import { setMode, syncContrast } from "./appearance.js";
import { openThemes } from "./thememenu.js";
import { t, lang } from "./i18n/index.js";

export const SCREENS = [
  ["today", "nav.today"], ["map", "nav.map"], ["workview", "nav.workview"], ["usage", "nav.usage"], ["projects", "nav.projects"],
  ["save", "nav.save"], ["skills", "nav.skills"], ["ops", "nav.ops"],
];
let languagePrompted = false;

export const find = (node, id) => {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const c of node.children ?? []) { const hit = find(c, id); if (hit) return hit; }
  return null;
};
export const activeScreen = () => find(layout(), "stage")?.active ?? "workview";
export const show = (child) => run("layout.select", { stack: "stage", child });

// Files / Changes live in the work screen's side panel: go there, then open or close it.
export function togglePanel(id) {
  const root = layout(), panel = find(root, "panel"), body = find(root, "panel-body");
  const open = activeScreen() === "workview" && panel && !panel.hidden && body?.active === id;
  if (open) return run("layout.hide", { id: "panel" });
  show("workview");
  run("layout.select", { stack: "panel-body", child: id });
  run("layout.show", { id: "panel" });
}

// The folder the shown tab's first terminal is in, the machine it is on and the space.
function shownFolder() {
  const space = spaces().find((s) => s.active);
  const tab = space?.tabs.find((t) => t.active);
  const pane = panes().find((p) => p.tab === tab?.id && p.cwd);
  return { cwd: pane?.cwd ?? null, machine: space?.machine ?? null, space: space?.id ?? null };
}

// The repo chip opens the git history panel (`graph`); a layout without one gets Changes.
export const historyPanel = (root) => (find(find(root, "panel-body"), "graph") ? "graph" : "changes");

// How many chip groups a bar of `avail` px drops, in this order: 1 quota/rtk, 2 CI, 3 the "repo"/"branch"
// labels, 4 the PR chip. `parts` holds each group's estimated width; `fixed` is what always stays.
export function barLevel(avail, parts) {
  const cut = [parts.quota, parts.ci, parts.labels, parts.pr].map((w) => w ?? 0);
  let need = (parts.fixed ?? 0) + cut.reduce((a, b) => a + b, 0);
  for (let level = 0; level < 4; level += 1) {
    if (need <= avail) return level;
    need -= cut[level];
  }
  return 4;
}

// shortcut: width from character count (11 px UI font ≈ 6.6 px a character); measure chips if it misjudges.
const textW = (s) => String(s ?? "").length * 6.6;
const VALUE_MAX = 160; // repo and branch names are cut with an ellipsis past this
const CHECK = { ok: "✓", fail: "✗", run: "●", none: "—" }, TONE = live({ ok: "green", fail: "red", run: "yellow", none: "dim" });

const THEME_W = 60; // the light/dark button and its ▾, always shown

const chip = (label, value, color = P.fg, caret = false) =>
  h_flex().gap(6).items_center().px(8).h(24).flex_none().border(1).border_color(P.line).text_color(P.mut)
    .when(Boolean(label), (el) => el.child(label))
    .child(div().max_w(VALUE_MAX).truncate().text_color(color).font_semibold().child(value))
    .when(caret, (el) => el.child(div().text_size(9).text_color(P.dim).child("▾")));
const chipW = (label, value, caret = false) => 18 + (label ? textW(label) + 6 : 0) + Math.min(VALUE_MAX, textW(value)) + (caret ? 12 : 0);
const clickable = (el, id, onClick, tip = null) =>
  el.id(id).cursor_pointer().hover((s) => s.border_color(P.accent)).when(Boolean(tip), (e) => e.tooltip(tip))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => onClick(cx));

export default class Nav {
  init(_props, cx) {
    this.git = undefined; // undefined: not read yet, null: not a repository
    this.key = null;
    this.readAt = 0;
    // A mod reload ends running tasks but can keep this object: a read cut off mid-way would leave its
    // in-flight flag set and no read would ever start again (the bar then shows no git chips at all).
    this.busy = false; this.voiceBusy = false; this.handling = {};
    this.dark = undefined; this.contrastBusy = false; this.contrastRetry = 0;
    if (checking()) return;
    if (!lang() && !shared("hq.langPromptDismissed") && !languagePrompted) {
      languagePrompted = true;
      setShared("hq.langPromptDismissed", true);
      openOverlay({ mod: "hq", kind: "dialog", width: 340, height: 280, props: { role: "lang" } });
    }
    // `herdr-app do hq.demo` flips demo mode: every board then draws the fixtures.
    cx.spawn(async (cx) => {
      try { await resumeVoice(cx); } catch (e) { notify({ title: t("voice.title"), body: t("voice.startup", { message: e?.message ?? e }), level: "error" }); }
    });
    // Button requests (voice, agent move) arrive through shared state, not nextCommand: Herdr hands a
    // `hq.<command>` to only one copy of the mod, and that is not reliably this one. Requests older
    // than a few seconds are stale (left from before a reload) and are dropped, never run.
    // Key commands reach this nav the same way: main.js turns them into stamped requests (hq.demoReq).
    this.seen = { voice: shared("hq.voiceReq")?.at ?? 0, move: shared("hq.move")?.at ?? 0, demo: shared("hq.demoReq")?.at ?? 0 };
    const flipDemo = async () => setShared("hq.demo", shared("hq.demo") !== true);
    cx.timer.every(200, (cx) => {
      for (const [kind, key, runIt] of [["voice", "hq.voiceReq", voiceCommand], ["move", "hq.move", performMove], ["demo", "hq.demoReq", flipDemo]]) {
        const req = shared(key);
        if (!req?.at || req.at === this.seen[kind] || this.handling?.[kind]) continue;
        this.seen[kind] = req.at;
        if (Date.now() - req.at > 5000) continue;
        this.handling = { ...this.handling, [kind]: true };
        cx.spawn(async (cx) => {
          try { await runIt(cx, req); } catch (e) { notify({ title: t("nav.error", { kind }), body: String(e?.message ?? e), level: "error" }); }
          finally { this.handling = { ...this.handling, [kind]: false }; cx.notify(); }
        });
      }
    });
    cx.timer.every(1000, (cx) => {
      const dark = Boolean(settings()?.dark);
      if (dark !== this.dark && !this.contrastBusy && Date.now() >= this.contrastRetry) {
        this.contrastBusy = true;
        cx.spawn(async () => {
          try { if (await syncContrast(dark)) this.dark = dark; else this.contrastRetry = Date.now() + 60e3; } finally { this.contrastBusy = false; }
        });
      }
      const st = shared("hq.voice")?.status;
      if (this.voiceBusy || !st) return;
      this.voiceBusy = true;
      // Recording: watch ffmpeg and the 120 s cap. Anything else: drop it once it is stale.
      cx.spawn(async (cx) => { try { await (st === "recording" ? voiceTick(cx) : reconcileVoice()); } finally { this.voiceBusy = false; } });
    });
    // Git: when the shown folder changes, else every 10 s. GitHub: when the branch changes, else every
    // 60 s. Both at once after a popup's action stamps hq.gitReq. While hidden only the first read, never in demo mode.
    this.reqSeen = shared("hq.gitReq")?.at ?? 0;
    const tick = (cx) => {
      if (shared("hq.demo") === true) {
        if (this.key !== "demo") {
          this.git = FIXTURES["hq.demoGit"];
          this.gh = { status: "ok", pr: parsePr(FIXTURES["hq.demoPr"]), runs: parseRuns(FIXTURES["hq.demoRuns"]) };
          this.machine = null; this.space = null; this.key = "demo"; this.readAt = Date.now(); cx.notify();
        }
        return;
      }
      // A hidden window stops refreshes, not the first read: a reload behind another window starts with no chips at all.
      if (this.busy || (window()?.visible === false && this.git !== undefined)) return;
      const { cwd, machine, space } = shownFolder(), key = `${machine ?? ""}:${cwd ?? ""}`;
      const req = shared("hq.gitReq")?.at ?? 0, forced = req !== this.reqSeen;
      if (!forced && key === this.key && Date.now() - this.readAt < 10000) return;
      this.reqSeen = req;
      this.busy = true;
      cx.spawn(async (cx) => {
        try {
          let g = null;
          try { g = await gitInfo(exec, cwd, machine); } catch {}
          const ghKey = g?.github && g.branch && g.branch !== "detached" ? `${key}:${g.branch}` : null;
          if (!ghKey) this.gh = null;
          else if (forced || ghKey !== this.ghKey || Date.now() - (this.ghAt ?? 0) >= 60000) {
            try { this.gh = await ghInfo(exec, g.root, g.branch, machine); } catch (e) { this.gh = { status: "error", why: String(e?.message ?? e) }; }
            this.ghAt = Date.now();
          }
          this.ghKey = ghKey;
          this.git = g; this.machine = machine; this.space = space;
          this.key = key; this.readAt = Date.now();
        } finally { this.busy = false; }
        cx.notify();
      });
    };
    cx.timer.every(2000, tick);
    tick(cx);
  }

  // What the popups need to act on the shown repo: its folder and machine, and the bar's last read.
  popupProps() {
    const g = this.git ?? {};
    return { root: g.root, machine: this.machine ?? null, space: this.space ?? null, repo: g.repo, branch: g.branch, upstream: g.upstream,
      ahead: g.ahead ?? 0, behind: g.behind ?? 0, changes: g.changes ?? 0 };
  }

  // The git and GitHub chips as { group, w, el }: group "fixed" always stays, "ci" and "pr" can drop.
  gitParts(labels) {
    const g = this.git;
    if (g === undefined) return [];
    if (g === null) return [{ group: "fixed", w: chipW("git", t("nav.noRepo")), el: chip("git", t("nav.noRepo"), P.dim) }];
    const out = [], add = (group, w, el) => out.push({ group, w, el });
    const repoLabel = labels ? t("nav.repo") : null, branchLabel = labels ? t("nav.branch") : null;
    add("fixed", chipW(repoLabel, g.repo, true), clickable(chip(repoLabel, g.repo, P.fg, true), "nav-repo", () => togglePanel(historyPanel(layout())), t("nav.repoTip")));
    const branch = g.branch === "detached" ? t("git.detached") : (g.branch ?? "—");
    add("fixed", chipW(branchLabel, branch, true), clickable(chip(branchLabel, branch, P.accent, true), "nav-branch", () => openBranches(this.popupProps())));
    if (g.upstream) {
      add("fixed", 18 + textW(`⇅ ↑${g.ahead} ↓${g.behind}`) + 24, clickable(
        h_flex().gap(6).items_center().px(8).h(24).flex_none().border(1).border_color(P.line).text_color(P.mut).child("⇅")
          .child(div().font_semibold().text_color(g.ahead ? P.blue : P.dim).child(`↑${g.ahead}`))
          .child(div().font_semibold().text_color(g.behind ? P.yellow : P.dim).child(`↓${g.behind}`))
          .child(div().text_size(9).text_color(P.dim).child("▾")),
        "nav-sync", () => openSync(this.popupProps()), t("nav.syncTip", { upstream: g.upstream })));
    } else if (g.remoteUrl && g.branch !== "detached") {
      add("fixed", chipW(null, t("nav.publish")), clickable(chip(null, t("nav.publish"), P.yellow), "nav-publish", () => openSync({ ...this.popupProps(), publish: true }), t("nav.publishTip")));
    } else add("fixed", chipW(t("nav.remote"), t("nav.none")), chip(t("nav.remote"), t("nav.none"), P.dim));
    add("fixed", chipW(t("nav.changes"), String(g.changes)), clickable(chip(t("nav.changes"), String(g.changes), g.changes ? P.yellow : P.dim), "nav-changes", () => togglePanel("changes")));
    const gh = g.github ? this.gh : null;
    if (gh && gh.status !== "ok") {
      add("pr", chipW("gh", "—"), chip("gh", "—", P.dim).id("nav-gh").tooltip(t(`nav.gh.${gh.status}`, { why: gh.why ?? "" })));
    } else if (gh) {
      const pr = gh.pr, openIt = () => openPr({ ...this.popupProps(), pr, runs: gh.runs });
      if (!pr) add("pr", chipW(null, t("nav.newPr")), clickable(chip(null, t("nav.newPr"), P.mauve), "nav-pr", openIt, t("nav.newPrTip")));
      else {
        const sum = pr.total ? `${CHECK[pr.verdict]} ${pr.passed}/${pr.total}` : "";
        add("pr", chipW("PR", `#${pr.number} ${sum}`) + 6, clickable(
          h_flex().gap(6).items_center().px(8).h(24).flex_none().border(1).border_color(P.line).text_color(P.mut).child("PR")
            .child(div().font_semibold().text_color(pr.state === "open" ? P.mauve : P.dim).child(`#${pr.number}`))
            .when(Boolean(sum), (el) => el.child(div().font_semibold().text_color(TONE[pr.verdict]).child(sum))),
          "nav-pr", openIt, `${pr.title} · ${t(`pr.state.${pr.state}`)}`));
      }
      const ci = ciVerdict(pr, gh.runs), word = `● ${t(`nav.ci.${ci}`)}`;
      add("ci", chipW("CI", word), clickable(chip("CI", word, TONE[ci]), "nav-ci", openIt));
    }
    return out;
  }

  themeButton() {
    const dark = Boolean(settings()?.dark);
    return h_flex().flex_none().gap(2)
      .child(clickable(div().px(8).h(24).flex().items_center().border(1).border_color(P.line).text_color(P.fg).child(dark ? "☀" : "☾"),
        "nav-theme", (cx) => cx.spawn(() => setMode(dark ? "light" : "dark")), t(dark ? "theme.toLight" : "theme.toDark")))
      .child(clickable(div().px(4).h(24).flex().items_center().border(1).border_color(P.line).text_size(9).text_color(P.dim).child("▾"), "nav-themes", () => openThemes(), t("theme.menu")));
  }

  render() {
    const on = activeScreen();
    const quota = data("hq.quota"), rtk = data("hq.rtk");
    // Of several accounts the one with the most left: that is what can still be used.
    const weekly = (id) => (quota?.providers ?? []).filter((p) => p.id.split(":")[0] === id).map((p) => weeklyOf(p)?.used).filter((u) => u != null).sort((a, b) => a - b)[0];
    const quotaChips = [weekly("claude") != null && ["Claude", pct(weekly("claude"))], weekly("codex") != null && ["Codex", pct(weekly("codex"))],
      weekly("copilot") != null && ["Copilot", pct(weekly("copilot"))],
      rtk?.summary?.total_saved != null && ["rtk", num(rtk.summary.total_saved)]].filter(Boolean);
    const withLabels = this.gitParts(true), bare = this.gitParts(false);
    const sum = (list, group) => list.filter((p) => p.group === group).reduce((a, p) => a + p.w + 4, 0);
    const level = barLevel((this.width ?? Infinity) - 12, {
      fixed: SCREENS.reduce((a, [, label]) => a + 28 + textW(t(label)), 0) + sum(bare, "fixed") + THEME_W,
      quota: quotaChips.reduce((a, [l, v]) => a + chipW(l, v) + 4, 12),
      ci: sum(bare, "ci"), labels: sum(withLabels, "fixed") - sum(bare, "fixed"), pr: sum(bare, "pr"),
    });
    const parts = (level >= 3 ? bare : withLabels).filter((p) => !(p.group === "ci" && level >= 2) && !(p.group === "pr" && level >= 4));
    return h_flex().id("nav-bar").size_full().items_center().gap(4).px(6).bg(P.chrome).border(1).border_color(P.line).text_size(11).overflow_hidden()
      .on_size_change((size, cx) => {
        // Event sizes are window px; chips are laid out in logical px.
        const zoom = Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1, w = size?.width ? size.width / zoom : 0;
        if (w && Math.abs(w - (this.width ?? 0)) > 2) { this.width = w; cx.notify(); }
      })
      .children(SCREENS.map(([id, label]) =>
        div().id(`nav-${id}`).px(12).h(28).flex().flex_none().items_center()
          .text_color(on === id ? P.bg : P.mut).when(on === id, (el) => el.bg(P.accent).font_semibold())
          .hover((s) => (on === id ? s : s.text_color(P.fg)))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => show(id)).child(t(label))))
      .child(div().flex_1())
      .children(parts.map((p) => p.el))
      .when(level < 1, (el) => el.child(div().w(8).flex_none()).children(quotaChips.map(([l, v]) => chip(l, v))))
      .child(this.themeButton());
  }
}
