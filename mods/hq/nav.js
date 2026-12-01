// The screen switcher. The stage is a layout stack ("stage"); a button selects its child.
// On the right: where the shown tab stands in git (repo, branch, upstream, what is waiting
// to be pushed or pulled, uncommitted changes, worktrees), then the boards' headline numbers.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, run, notify, shared, setShared, checking, spaces, panes, exec, window, openOverlay } from "herdr";
import { P, num, pct, data, weeklyOf } from "./kit.js";
import { gitInfo } from "./git.js";
import { performMove, clearOrgLabels } from "./agentmenu.js";
import { reconcileVoice, resumeVoice, voiceCommand, voiceTick } from "./voice.js";
import { t, lang } from "./i18n/index.js";

export const SCREENS = [
  ["workview", "nav.workview"], ["floor", "nav.floor"], ["usage", "nav.usage"],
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

// The folder the shown tab's first terminal is in, and the machine it is on.
function shownFolder() {
  const space = spaces().find((s) => s.active);
  const tab = space?.tabs.find((t) => t.active);
  const pane = panes().find((p) => p.tab === tab?.id && p.cwd);
  return { cwd: pane?.cwd ?? null, machine: space?.machine ?? null };
}

const chip = (label, value, color = P.fg) =>
  h_flex().gap(6).items_center().px(8).h(24).flex_none().border(1).border_color(P.line).text_color(P.mut)
    .child(label).child(div().text_color(color).font_semibold().child(value));

export default class Nav {
  init(_props, cx) {
    this.git = undefined; // undefined: not read yet, null: not a repository
    this.key = null;
    this.readAt = 0;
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
    this.seen = { voice: shared("hq.voiceReq")?.at ?? 0, move: shared("hq.move")?.at ?? 0, demo: shared("hq.demoReq")?.at ?? 0, relabel: shared("hq.relabel")?.at ?? 0 };
    const flipDemo = async () => setShared("hq.demo", shared("hq.demo") !== true);
    cx.timer.every(200, (cx) => {
      for (const [kind, key, runIt] of [["voice", "hq.voiceReq", voiceCommand], ["move", "hq.move", performMove], ["demo", "hq.demoReq", flipDemo], ["relabel", "hq.relabel", clearOrgLabels]]) {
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
      const st = shared("hq.voice")?.status;
      if (this.voiceBusy || !st) return;
      this.voiceBusy = true;
      // Recording: watch ffmpeg and the 120 s cap. Anything else: drop it once it is stale.
      cx.spawn(async (cx) => { try { await (st === "recording" ? voiceTick(cx) : reconcileVoice()); } finally { this.voiceBusy = false; } });
    });
    // Re-read when the shown folder changes, else every 10 s; never while hidden.
    const tick = (cx) => {
      if (shared("hq.demo") === true) {
        if (this.key !== "demo" || Date.now() - this.readAt >= 10000) {
          this.git = { repo: "acme-api", branch: "main", upstream: "origin/main", ahead: 0, behind: 0, changes: 0, worktrees: 1 };
          this.key = "demo"; this.readAt = Date.now(); cx.notify();
        }
        return;
      }
      if (window()?.visible === false || this.busy) return;
      const { cwd, machine } = shownFolder(), key = `${machine ?? ""}:${cwd ?? ""}`;
      if (key === this.key && Date.now() - this.readAt < 10000) return;
      this.busy = true;
      cx.spawn(async (cx) => {
        try { this.git = await gitInfo(exec, cwd, machine); } catch { this.git = null; }
        this.key = key; this.readAt = Date.now(); this.busy = false;
        cx.notify();
      });
    };
    cx.timer.every(2000, tick);
    tick(cx);
  }

  gitChips() {
    if (shared("hq.demo") === true) return [chip(t("nav.repo"), "acme-api"), chip(t("nav.branch"), "main", P.accent)];
    const g = this.git;
    if (g === undefined) return [];
    if (g === null) return [chip("git", t("nav.noRepo"), P.dim)];
    const out = [chip(t("nav.repo"), g.repo), chip(t("nav.branch"), g.branch === "detached" ? t("git.detached") : (g.branch ?? "—"), P.accent)];
    out.push(g.upstream ? chip(t("nav.remote"), g.upstream) : chip(t("nav.remote"), t("nav.none"), P.yellow));
    if (g.upstream) {
      out.push(chip(t("nav.push"), `↑ ${g.ahead}`, g.ahead ? P.blue : P.dim));
      out.push(chip(t("nav.pull"), `↓ ${g.behind}`, g.behind ? P.yellow : P.dim));
    }
    out.push(chip(t("nav.changes"), String(g.changes), g.changes ? P.yellow : P.dim)
      .id("nav-changes").cursor_pointer().hover((s) => s.border_color(P.accent))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => togglePanel("changes")));
    if (g.worktrees > 1) out.push(chip(t("nav.worktree"), String(g.worktrees)));
    return out;
  }

  render() {
    const on = activeScreen();
    const quota = data("hq.quota"), rtk = data("hq.rtk");
    const weekly = (id) => weeklyOf(quota?.providers?.find((p) => p.id === id))?.used;
    return h_flex().size_full().items_center().gap(4).px(6).bg(P.chrome).border(1).border_color(P.line).text_size(11).overflow_hidden()
      .children(SCREENS.map(([id, label]) =>
        div().id(`nav-${id}`).px(12).h(28).flex().flex_none().items_center()
          .text_color(on === id ? P.bg : P.mut).when(on === id, (el) => el.bg(P.accent).font_semibold())
          .hover((s) => (on === id ? s : s.text_color(P.fg)))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => show(id)).child(t(label))))
      .child(div().flex_1())
      .children(this.gitChips())
      .child(div().w(8).flex_none())
      .when(weekly("claude") != null, (el) => el.child(chip("Claude", pct(weekly("claude")))))
      .when(weekly("codex") != null, (el) => el.child(chip("Codex", pct(weekly("codex")))))
      .when(rtk?.summary?.total_saved != null, (el) => el.child(chip("rtk", num(rtk.summary.total_saved))));
  }
}
