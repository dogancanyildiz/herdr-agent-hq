// SKILLSHARE board: are the targets in sync, which agent has what, context cost, library, today's events.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { exec, notify, checking } from "herdr";
import { t } from "./i18n/index.js";
import { P, data, empty, num } from "./kit.js";
import { board, says, box, beside, line, strong, muted, meter, button, notice } from "./panel.js";
import { equalitySentence, versionHeadline, contextBarRatios, clock, distributionSubline } from "./panels.js";

// Only what is missing gets a colour.
const LEVEL = {
  full: () => muted("✓"),
  partial: () => strong(`◐ ${t("setup.partial")}`, P.yellow),
  none: () => strong(`✕ ${t("setup.none")}`, P.red),
};

function matrix(rows, ctx) {
  const tools = [["skills", t("skills.matrix.skill")], ["ponytail", "ponytail"], ["rtk", "rtk"], ["ctx", "context-mode"], ["hooks", t("skills.matrix.hook")]]
    .filter(([key]) => key !== "ctx" || ctx.size > 0);
  const cells = (first, cell) => line({ child: first }, ...tools.map((tool) => ({ w: 96, right: true, child: cell(tool) })));
  return [
    cells(muted(t("skills.agent")), ([, name]) => muted(name)),
    ...rows.map((r) => cells(strong(r.agent), ([key]) => (LEVEL[key === "ctx" ? ctx.get(r.agent) : r[key]] ?? (() => muted("—")))())),
  ];
}

const chip = (target) => div().px(10).py(3).border(1).border_color(target.synced ? P.line : P.yellow).rounded(12).bg(P.panel)
  .when(!target.synced, (el) => el.text_color(P.yellow)).child(target.synced ? target.name : `${target.name} · ${t("skills.notSynced")}`);

// Skillshare's own web dashboard: start (or reuse) its background server and open it as an
// app-style window. A mod cannot embed a web page, so the full UI lives beside Herdr.
function openDashboard() {
  exec("skillshare", ["ui", "start", "--app", "-g"], { timeout: 30000 })
    .then((r) => { if (r.code !== 0) notify({ title: t("skills.dashboardError"), body: (r.stderr || r.stdout || "").trim().slice(0, 200), level: "error" }); })
    .catch((e) => notify({ title: t("skills.dashboardError"), body: String(e).slice(0, 200), level: "error" }));
}

export default class Skills {
  init() {
    this.syncing = false;
  }

  sync(cx) {
    if (this.syncing || checking()) return;
    this.syncing = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("skillshare", ["sync", "-g"], { timeout: 120000 });
        if (r.code === 0) {
          notify({ title: t("skills.syncComplete"), body: (r.stdout || "").trim() || t("skills.targetsSynced"), level: "success" });
        } else {
          notify({ title: t("skills.syncFailed"), body: (r.stderr || r.stdout || t("skills.exitCode", { code: r.code })).trim(), level: "error" });
        }
      } catch (e) {
        notify({ title: t("skills.syncFailed"), body: String(e?.message ?? e), level: "error" });
      }
      this.syncing = false;
      cx.notify();
    });
  }

  render() {
    const d = data("hq.skills");
    if (d == null || d.error) return board(empty(d?.error ? t("skills.error", { message: d.error }) : t("skills.missing")));

    const targets = d.targets ?? [], off = targets.filter((x) => !x.synced).length;
    const context = d.context ?? [], ratios = contextBarRatios(context);
    const library = d.library ?? [], log = d.log ?? [], rows = d.matrix ?? [];
    const version = versionHeadline(d.version, t);
    // Skillshare's own rows do not carry context-mode; the savings collector reads that binding.
    const ctx = new Map((data("hq.rtk")?.coverage ?? []).filter((r) => r.ctx).map((r) => [r.agent, r.ctx]));
    const sub = distributionSubline(d.source, d.last_sync, d.at ?? Date.now(), t);
    const title = says(targets.length ? equalitySentence(targets, t) : t("skills.noTargets"), version.ready || !d.version?.cli ? sub : `${sub} ${version.title}`);
    const actions = [
      button("skills-dash", t("skills.dashboard"), openDashboard),
      button("skills-sync", this.syncing ? t("skills.syncing") : t("skills.sync"), (_e, cx) => this.sync(cx)).when(this.syncing, (el) => el.text_color(P.dim)),
    ];

    return board(
      version.ready ? title : h_flex().flex_none().items_start().gap(12).child(div().flex_1().min_w(0).child(title)).children(actions),
      version.ready && notice(t("skills.newVersion"), `${version.title} ${version.sub}`, ...actions),
      beside([1.35, 1],
        box({ title: t("skills.perAgent"), right: t("skills.onlyMissing") }, ...(rows.length ? matrix(rows, ctx) : [muted(t("skills.noAgents"))])),
        box({ title: t("skills.contextCost"), right: t("skills.tokensPerSession") },
          ...(context.length ? context.map((c, i) => line(
            { child: h_flex().gap(6).child(strong(t(`skills.context.provider.${c.provider}`))).child(muted(t(`skills.context.mode.${c.loading}`))) },
            { w: 120, child: meter(ratios[i], P.peach) },
            { w: 60, right: true, child: num(c.tokens) })) : [muted(t("skills.noContext"))]))),
      beside([1.35, 1],
        box({ title: t("skills.library") }, ...(library.length ? library.map((it) => line(
          { child: h_flex().gap(6).child(strong(it.name)).child(muted(t(`skills.kind.${it.kind}`))) },
          { w: 110, child: muted(t(`skills.source.${it.source}`)) },
          { w: 80, right: true, child: it.reach_count == null ? "—" : t(it.reach_type === "agents" ? "skills.reachAgents" : "skills.reachTargets", { count: it.reach_count }) })) : [muted(t("skills.noLibrary"))])),
        box({ title: t("skills.today"), right: d.trash?.count > 0 ? t("skills.trash", { count: d.trash.count, days: d.trash.days }) : null },
          ...(log.length ? log.map((e) => line({ w: 44, child: muted(clock(e.at)) }, { child: e.text })) : [muted(t("skills.noEvents"))]))),
      box({ title: t("skills.targets"), right: targets.length ? strong(off ? t("skills.offCount", { n: off }) : t("skills.syncedCount", { n: targets.length }), off ? P.yellow : P.green) : null },
        targets.length ? h_flex().flex_wrap().gap(6).children(targets.map(chip)) : muted(t("skills.noTargets"))),
    );
  }
}
