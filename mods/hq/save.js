// TASARRUF: rtk savings totals, daily curve, command rates, agent coverage; context-mode bytes kept out.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  data, P, live, tint, page, card, headline, empty, cap, num, pct,
} from "./kit.js";
import { plot, line, area, grid } from "./charts.js";
import { rateTone, topTwoCommandsLine, coverageLabel } from "./boards.js";
import { t, lang } from "./i18n/index.js";

const TONE = live({ green: "green", yellow: "yellow", peach: "peach" });

export default class Save {
  init() {}

  render() {
    const rtk = data("hq.rtk");
    const ctx = data("hq.ctx");
    if ((!rtk || rtk.error) && (!ctx || ctx.error)) return page(empty(rtk?.error || t("save.noData")));
    return page(...this.rtkSection(rtk), ...this.ctxSection(ctx));
  }

  rtkSection(rtk) {
    if (!rtk || rtk.error) return [card("rtk", null, div().h(60).child(empty(rtk?.error || t("save.noData"))))];
    const s = rtk.summary || {};
    const cmds = rtk.commands || [];
    const head1 = headline(
      P.green,
      t("save.totalSaved", { amount: formatMillions(s.total_saved) }),
      t("save.outputReduced", { count: formatCount(s.total_commands), pct: pct(s.avg_savings_pct, 1) }),
    );
    const head2 = headline(P.blue, t("save.topTwo"), topTwoCommandsLine(cmds, t));

    return [
      h_flex().gap(16).children([head1, head2]),
      this.stackCard(s),
      h_flex().gap(12).items_start()
        .child(div().flex_1().min_w(0).child(this.dailyCard(rtk.daily || [], P.green)))
        .child(div().flex_1().min_w(0).child(this.ratesCard(cmds))),
      h_flex().gap(12).items_start()
        .child(div().flex_1().min_w(0).child(this.cmdsCard(cmds, t("save.topCommands"), t("save.token"), num)))
        .child(div().flex_1().min_w(0).child(this.coverageCard(rtk.coverage || []))),
    ];
  }

  // context-mode: bytes kept out of agent context (sandboxed runs, indexed reads).
  ctxSection(ctx) {
    if (!ctx || ctx.error) return [card("context-mode", null, div().h(60).child(empty(ctx?.error || t("save.ctxNoData"))))];
    const s = ctx.summary || {};
    const tools = (ctx.tools || []).map((x) => ({ cmd: x.tool, saved: x.saved, pct: x.pct }));
    return [
      h_flex().mt(8).child(headline(P.mauve,
        t("save.ctxSaved", { amount: bytes(s.saved) }),
        t("save.ctxSub", { count: formatCount(s.calls), pct: pct(s.pct, 1), sent: bytes(s.returned) }))),
      h_flex().gap(12).items_start()
        .child(div().flex_1().min_w(0).child(this.dailyCard(ctx.daily || [], P.mauve, t("save.ctxDaily"))))
        .child(div().flex_1().min_w(0).child(this.cmdsCard(tools, t("save.ctxTopTools"), t("save.bytes"), bytes, P.mauve))),
    ];
  }

  stackCard(s) {
    const out = Number(s.total_output) || 0;
    const saved = Number(s.total_saved) || 0;
    const raw = out + saved;
    const outPct = raw > 0 ? (100 * out) / raw : 50;
    const savedPct = raw > 0 ? (100 * saved) / raw : 50;
    return card(t("save.commandOutput"), t("save.rawOutput", { amount: num(s.total_input) }),
      div().relative().h(34).w_full().bg(P.bg).border(1).border_color(P.line).flex()
        .child(
          div().h_full().flex_none().w(`${outPct}%`).bg(P.blue).overflow_hidden()
            .text_size(11).text_color(P.bg).pl(8)
            .child(t("save.sentToAgent", { amount: num(out) })),
        )
        .child(
          div().h_full().flex_none().w(`${savedPct}%`).bg(P.green).overflow_hidden()
            .text_size(11).text_color(P.bg).pl(8)
            .child(t("save.trimmed", { amount: num(saved) })),
        ),
    );
  }

  dailyCard(daily, color, title = t("save.dailySavings")) {
    if (!daily.length) return card(title, null, empty(t("save.noDailySeries")));
    const vals = daily.map((d) => d.saved || 0);
    const max = Math.max(...vals, 1);
    const pts = vals.map((v, i) => [vals.length > 1 ? i / (vals.length - 1) : 0, v / max]);
    return card(title, t("save.lastDays", { n: daily.length }),
      plot(200,
        ...grid([0, 0.5, 1]),
        area(pts, color, { opacity: 0.28 }),
        line(pts, color, { width: 2 }),
      ),
    );
  }

  ratesCard(cmds) {
    if (!cmds.length) return card(t("save.trimRateByCommand"), null, empty(t("save.noCommands")));
    const rows = cmds.map((c) => {
      const name = String(c.cmd || "").replace(/^rtk\s+/i, "");
      const tone = TONE[rateTone(c.pct)];
      const x = Math.max(0, Math.min(100, c.pct ?? 0));
      return h_flex().items_center().gap(8).py(4).h(28)
        .child(div().w(90).text_size(11).overflow_hidden().text_ellipsis().child(name))
        .child(
          div().relative().flex_1().h(2).bg(P.line)
            .child(div().absolute().w(10).h(10).top(-4).left(`${x}%`).bg(tone)),
        );
    });
    return card(t("save.trimRateByCommand"), null,
      v_flex().children(rows),
      h_flex().justify_between().mt(6).text_size(10).text_color(P.dim)
        .child(div().child(pct(0)))
        .child(div().child(pct(100))),
    );
  }

  cmdsCard(cmds, title, unit, fmt, color = P.green) {
    if (!cmds.length) return card(title, unit, empty(t("save.noCommands")));
    const max = Math.max(...cmds.map((c) => c.saved || 0), 1);
    const rows = cmds.map((c) => {
      const w = (100 * (c.saved || 0)) / max;
      return h_flex().items_center().gap(10).py(4)
        .child(div().w(150).overflow_hidden().text_ellipsis().child(c.cmd))
        .child(
          div().flex_1().h(14).bg(P.bg).border(1).border_color(P.line)
            .child(div().h_full().w(`${w}%`).bg(color)),
        )
        .child(div().w(64).text_right().font_semibold().child(fmt(c.saved)))
        .child(div().w(54).text_right().text_color(P.mut).child(pct(c.pct, 1)));
    });
    return card(title, unit, ...rows);
  }

  coverageCard(coverage) {
    if (!coverage.length) return card(t("save.agentCoverage"), null, empty(t("save.noCoverage")));
    const gridHead = h_flex().gap(8).mb(6).items_center()
      .child(div().flex_1())
      .child(div().flex_1().flex().justify_center().child(cap("rtk")))
      .child(div().flex_1().flex().justify_center().child(cap("ponytail")))
      .child(div().flex_1().flex().justify_center().child(cap("context-mode")));

    const cell = (v) => {
      const label = coverageLabel(v, t);
      const color = v === "full" ? P.green : v === "partial" ? P.yellow : P.dim;
      const bg = v === "full" ? tint(P.green, "22") : v === "partial" ? tint(P.yellow, "1c") : P.chrome;
      const border = v === "full" ? tint(P.green, "66") : v === "partial" ? tint(P.yellow, "66") : P.line;
      return div().flex_1().h(20).border(1).border_color(border).bg(bg)
        .flex().items_center().justify_center()
        .text_size(10).text_color(color).child(label);
    };

    const rows = coverage.map((r) =>
      h_flex().gap(8).items_center().mb(6)
        .child(div().flex_1().child(r.agent))
        .child(cell(r.rtk))
        .child(cell(r.ponytail))
        .child(cell(r.ctx)),
    );

    return card(t("save.agentCoverage"), null,
      gridHead,
      ...rows,
      div().text_size(11).text_color(P.dim).mt(8)
        .child(t("save.coverageHint")),
    );
  }
}

function formatMillions(n) {
  if (n == null) return "—";
  if (n >= 1e6) return `${(n / 1e6).toFixed(2).replace(".", lang() === "tr" ? "," : ".")} ${t("save.million")}`;
  return num(n);
}


// shortcut: decimal K/M/B suffix on bytes ("204.5KB"), switch to KiB units if exact sizes matter.
const bytes = (n) => (n == null ? "—" : `${num(n)}B`);

function formatCount(n) {
  if (n == null) return "—";
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, lang() === "tr" ? "." : ",");
}
