// SKILLSHARE board: distribution map, per-agent matrix, context / library / log.

import { div, PathBuilder } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, notify, checking } from "herdr";
import { t } from "./i18n/index.js";
import { P, live, tint, data, empty, page, card, headline, row, bar, swatch, cap, num } from "./kit.js";
import {
  equalitySentence, versionHeadline, contextBarRatios, hoursAgo, clock,
  distributionSubline,
} from "./panels.js";

const MARK = { full: "■", partial: "◧", none: "·" };
const KIND_COLOR = live({ skill: "blue", plugin: "mauve", hook: "green" });

const pctStr = (v) => `${(v * 100).toFixed(2)}%`;

function flowMap(source, targets) {
  const list = targets ?? [];
  const n = Math.max(list.length, 1);
  const sx = 0.15, sy = 0.5, tx = 0.76;
  const layers = [];
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    const ty = n === 1 ? 0.5 : 0.05 + (0.9 * i) / (n - 1);
    const color = t.synced ? P.green : P.yellow;
    const path = PathBuilder.stroke(i < 5 ? 2.4 : 1.2)
      .move_to(pctStr(sx + 0.09), pctStr(sy))
      .cubic_bezier_to(pctStr(tx), pctStr(ty), pctStr(sx + 0.32), pctStr(sy), pctStr(tx - 0.27), pctStr(ty))
      .build();
    layers.push(globalThis.window.paint_path(path, color).absolute().top(0).left(0).size_full().opacity(0.55));
    layers.push(
      div().absolute().left(pctStr(tx)).top(pctStr(ty)).mt(-5).w(10).h(10).bg(color),
      div().absolute().left(pctStr(tx)).top(pctStr(ty)).ml(18).mt(-7).text_size(11).text_color(P.fg).child(t.name),
    );
  }
  const synced = list.filter((t) => t.synced).length;
  return div().relative().w_full().h(Math.max(180, 14 + n * 22)).children([
    ...layers,
    div().absolute().left(pctStr(sx - 0.09)).top(pctStr(sy)).mt(-40)
      .w(112).h(80).bg(P.raised).border(2).border_color(P.blue).p(8)
      .child(cap(t("skills.source"), P.blue))
      .child(div().text_color(P.fg).child(t("skills.countSkills", { count: source?.skills ?? 0 })))
      .child(div().text_color(P.fg).child(t("skills.countPlugins", { count: source?.plugins ?? 0 }))),
    div().absolute().left("40%").top(pctStr(sy)).mt(-20)
      .text_size(11).text_color(P.green).child(t("skills.synced", { synced, total: list.length })),
  ]);
}

function matrixGrid(rows) {
  const col = (children) => h_flex().gap(8).items_center().children(children);
  const cell = (level) => {
    const mark = MARK[level] ?? MARK.none;
    const color = level === "full" ? P.green : level === "partial" ? P.yellow : P.dim;
    const bg = level === "full" ? tint(P.green, "22") : level === "partial" ? tint(P.yellow, "1c") : null;
    const bc = level === "full" ? tint(P.green, "66") : level === "partial" ? tint(P.yellow, "66") : P.line;
    return div().flex_1().min_w(0).h(20).border(1).border_color(bc).when(bg, (el) => el.bg(bg))
      .flex().items_center().justify_center().text_size(13).text_color(color).child(mark);
  };
  return v_flex().gap(6)
    .child(col([
      div().flex_1().min_w(0),
      ...["skill", "ponytail", "rtk", "hook"].map((h) =>
        div().flex_1().min_w(0).text_size(10).text_color(P.dim).child(t(`skills.matrix.${h}`))),
    ]))
    .children((rows ?? []).map((r) => col([
      div().flex_1().min_w(0).child(r.agent),
      cell(r.skills), cell(r.ponytail), cell(r.rtk), cell(r.hooks),
    ])));
}

function contextCard(items) {
  const ratios = contextBarRatios(items);
  const colors = [P.peach, tint(P.peach, "66"), P.blue, tint(P.blue, "66")];
  return v_flex().gap(9).children([
    ...(items ?? []).map((c, i) =>
      v_flex().gap(2)
        .child(h_flex().justify_between()
          .child(div().child(t("skills.contextLabel", { provider: t(`skills.context.provider.${c.provider}`), mode: t(`skills.context.mode.${c.loading}`) })))
          .child(div().font_semibold().child(num(c.tokens))))
        .child(bar(ratios[i], colors[i % colors.length], { h: 10 }))),
    div().text_size(11).text_color(P.dim).mt(4).child(t("skills.contextFootnote")),
  ]);
}

function libraryCard(items) {
  return v_flex().children((items ?? []).map((it) =>
    row(
      h_flex().gap(8).items_center().min_w(0)
        .child(swatch(KIND_COLOR[it.kind] ?? P.mut))
        .child(v_flex().min_w(0)
          .child(div().font_semibold().child(it.name))
          .child(div().text_size(10).text_color(P.dim).child(`${t(`skills.kind.${it.kind}`)} · ${t(`skills.source.${it.source}`)}`))),
      div().text_color(P.mut).child(it.reach_count != null
        ? t(it.reach_type === "agents" ? "skills.reachAgents" : "skills.reachTargets", { count: it.reach_count })
        : ""),
    )));
}

function logCard(entries) {
  const color = (k) => (k === "plugin" ? P.mauve : k === "sync" ? P.green : P.dim);
  return v_flex().children((entries ?? []).map((e) =>
    h_flex().gap(8).items_baseline().py(5).border_b(1).border_color(P.line)
      .child(div().w(8).h(8).flex_none().bg(color(e.kind)))
      .child(div().w(44).flex_none().text_size(10).text_color(P.dim).child(clock(e.at)))
      .child(div().flex_1().min_w(0).child(e.text))));
}

// Skillshare's own web dashboard: start (or reuse) its background server and open it as an
// app-style window. A mod cannot embed a web page, so the full UI lives beside Herdr.
function openDashboard() {
  exec("skillshare", ["ui", "start", "--app", "-g"], { timeout: 30000 })
    .then((r) => { if (r.code !== 0) notify({ title: t("skills.dashboardError"), body: (r.stderr || r.stdout || "").trim().slice(0, 200), level: "error" }); })
    .catch((e) => notify({ title: t("skills.dashboardError"), body: String(e).slice(0, 200), level: "error" }));
}
const dashBtn = () =>
  div().id("skills-dash").px(10).py(5).border(1).border_color(P.line2).bg(P.raised).text_color(P.fg).cursor_pointer()
    .hover((s) => s.border_color(P.accent)).on_click(openDashboard).child(t("skills.dashboard"));

function syncBtn(busy, onClick) {
  return div().id("skills-sync").px(10).py(5).border(1).border_color(busy ? P.line : P.line2)
    .bg(P.raised).text_color(busy ? P.dim : P.fg)
    .when(!busy, (el) => el.cursor_pointer().hover((s) => s.border_color(P.blue)).on_click(onClick))
    .child(busy ? t("skills.syncing") : t("skills.sync"));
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
    if (d == null || d.error) return page(empty(d?.error ? t("skills.error", { message: d.error }) : t("skills.missing")));

    const src = d.source ?? {};
    const eqSub = distributionSubline(src, d.last_sync, d.at ?? Date.now(), t);
    const ver = versionHeadline(d.version, t);
    const trash = d.trash;
    const verSub = trash
      ? `${ver.sub} ${t("panels.trash", { count: trash.count, days: trash.days })}`
      : ver.sub;

    return page(
      h_flex().gap(16).children([
        headline(P.green, equalitySentence(d.targets, t), eqSub),
        headline(ver.ready ? P.yellow : P.green, ver.title, verSub),
      ]),
      h_flex().gap(12).items_start().children([
        card(t("panels.distribution"), h_flex().gap(6).child(dashBtn()).child(syncBtn(this.syncing, (_e, c) => this.sync(c))), flowMap(d.source, d.targets)).flex_1().min_w(0),
        card(t("panels.perAgent"), null,
          matrixGrid(d.matrix),
          div().text_size(11).text_color(P.dim).mt(10)
            .child(t("skills.matrixHint")),
        ).flex_1().min_w(0),
      ]),
      h_flex().gap(12).items_start().children([
        card(t("skills.contextCost"), cap(t("skills.tokensPerSession"), P.mut), contextCard(d.context)).flex_1().min_w(0),
        card(t("skills.library"), null, libraryCard(d.library)).flex_1().min_w(0),
        card(t("skills.today"), null, logCard(d.log)).flex_1().min_w(0),
      ]),
    );
  }
}
