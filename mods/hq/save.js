// TASARRUF: rtk savings totals, daily curve, command rates, agent coverage.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  data, P, page, card, headline, empty, cap, num, pct,
} from "./kit.js";
import { plot, line, area, grid } from "./charts.js";
import { rateTone, topTwoCommandsLine, coverageLabel } from "./boards.js";
import { t, lang } from "./i18n/index.js";

const TONE = { green: P.green, yellow: P.yellow, peach: P.peach };

export default class Save {
  init() {}

  render() {
    const rtk = data("hq.rtk");
    if (!rtk || rtk.error) return page(empty(rtk?.error || t("save.noData")));

    const s = rtk.summary || {};
    const cmds = rtk.commands || [];
    const head1 = headline(
      P.green,
      t("save.totalSaved", { amount: formatMillions(s.total_saved) }),
      t("save.outputReduced", { count: formatCount(s.total_commands), pct: pct(s.avg_savings_pct, 1) }),
    );
    const head2 = headline(P.blue, t("save.topTwo"), topTwoCommandsLine(cmds, t));

    return page(
      h_flex().gap(16).children([head1, head2]),
      this.stackCard(s),
      h_flex().gap(12).items_start()
        .child(div().flex_1().min_w(0).child(this.dailyCard(rtk)))
        .child(div().flex_1().min_w(0).child(this.ratesCard(cmds))),
      h_flex().gap(12).items_start()
        .child(div().flex_1().min_w(0).child(this.cmdsCard(cmds)))
        .child(div().flex_1().min_w(0).child(this.coverageCard(rtk.coverage || []))),
    );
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

  dailyCard(rtk) {
    const daily = rtk.daily || [];
    if (!daily.length) return card(t("save.dailySavings"), null, empty(t("save.noDailySeries")));
    const vals = daily.map((d) => d.saved || 0);
    const max = Math.max(...vals, 1);
    const pts = vals.map((v, i) => [vals.length > 1 ? i / (vals.length - 1) : 0, v / max]);
    return card(t("save.dailySavings"), t("save.lastDays", { n: daily.length }),
      plot(200,
        ...grid([0, 0.5, 1]),
        area(pts, P.green, { opacity: 0.28 }),
        line(pts, P.green, { width: 2 }),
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

  cmdsCard(cmds) {
    if (!cmds.length) return card(t("save.topCommands"), t("save.token"), empty(t("save.noCommands")));
    const max = Math.max(...cmds.map((c) => c.saved || 0), 1);
    const rows = cmds.map((c) => {
      const w = (100 * (c.saved || 0)) / max;
      return h_flex().items_center().gap(10).py(4)
        .child(div().w(150).overflow_hidden().text_ellipsis().child(c.cmd))
        .child(
          div().flex_1().h(14).bg(P.bg).border(1).border_color(P.line)
            .child(div().h_full().w(`${w}%`).bg(P.green)),
        )
        .child(div().w(64).text_right().font_semibold().child(num(c.saved)))
        .child(div().w(54).text_right().text_color(P.mut).child(pct(c.pct, 1)));
    });
    return card(t("save.topCommands"), t("save.token"), ...rows);
  }

  coverageCard(coverage) {
    if (!coverage.length) return card(t("save.agentCoverage"), null, empty(t("save.noCoverage")));
    const gridHead = h_flex().gap(8).mb(6).items_center()
      .child(div().flex_1())
      .child(div().flex_1().flex().justify_center().child(cap("rtk")))
      .child(div().flex_1().flex().justify_center().child(cap("ponytail")));

    const cell = (v) => {
      const label = coverageLabel(v, t);
      const color = v === "full" ? P.green : v === "partial" ? P.yellow : P.dim;
      const bg = v === "full" ? "#a6e3a122" : v === "partial" ? "#f9e2af1c" : P.chrome;
      const border = v === "full" ? "#a6e3a166" : v === "partial" ? "#f9e2af66" : P.line;
      return div().flex_1().h(20).border(1).border_color(border).bg(bg)
        .flex().items_center().justify_center()
        .text_size(10).text_color(color).child(label);
    };

    const rows = coverage.map((r) =>
      h_flex().gap(8).items_center().mb(6)
        .child(div().flex_1().child(r.agent))
        .child(cell(r.rtk))
        .child(cell(r.ponytail)),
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


function formatCount(n) {
  if (n == null) return "—";
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, lang() === "tr" ? "." : ",");
}
