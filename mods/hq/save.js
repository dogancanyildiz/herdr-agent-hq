// SAVINGS board: what rtk and context-mode kept out of the agents' context, day by day and by command.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { settings } from "herdr";
import { data, P, empty, num, pct } from "./kit.js";
import { board, says, box, beside, line, strong, muted, meter, button, notice } from "./panel.js";
import { columns } from "./figures.js";
import { dailySeries, setupGaps } from "./boards.js";
import { show } from "./nav.js";
import { t, lang } from "./i18n/index.js";

const TOOL = { ctx: "context-mode" };
const ok = (d) => d != null && !d.error;

export default class Save {
  render() {
    const rtk = data("hq.rtk"), ctx = data("hq.ctx");
    if (!ok(rtk) && !ok(ctx)) return board(empty(rtk?.error || ctx?.error || t("save.noData")));
    const tokens = ok(rtk) ? t("save.tokens", { amount: num(rtk.summary?.total_saved) }) : null;
    const kept = ok(ctx) ? bytes(ctx.summary?.saved) : null;
    const amount = tokens && kept ? t("save.both", { tokens, bytes: kept }) : tokens ?? kept;
    const gaps = ok(rtk) ? setupGaps(rtk.coverage) : [];
    return board(
      says(gaps.length ? t("save.keptGaps", { amount, n: gaps.length }) : t("save.kept", { amount }), t("save.how")),
      gaps.length > 0 && notice(t("save.incomplete"), gaps.map(gapText).join(" · "), button("save-skills", t("save.seeSkills"), () => show("skills"))),
      beside([1, 1],
        source({ id: "rtk", title: "rtk", d: rtk, missing: t("save.noData"), color: P.green, format: num, unit: t("save.unitCut", { pct: pct(rtk?.summary?.avg_savings_pct, 1) }),
          right: t("save.commandCount", { count: count(rtk?.summary?.total_commands) }), rows: (rtk?.commands ?? []).map((c) => [String(c.cmd ?? "").replace(/^rtk\s+/i, ""), c.saved]) }),
        source({ id: "ctx", title: "context-mode", d: ctx, missing: t("save.ctxNoData"), color: P.mauve, format: bytes, unit: t("save.ctxKept", { pct: pct(ctx?.summary?.pct, 1) }),
          right: t("save.callCount", { count: count(ctx?.summary?.calls) }), rows: (ctx?.tools ?? []).map((x) => [x.tool, x.saved]) })),
    );
  }
}

// "Cursor: ponytail partial, context-mode missing"
const gapText = ({ agent, missing }) => `${agent}: ${missing.map(([tool, level]) => `${TOOL[tool] ?? tool} ${t(`setup.${level}`)}`).join(", ")}`;

function source({ id, title, d, missing, color, format, unit, right, rows }) {
  if (!ok(d)) return box({ title }, div().h(60).child(empty(d?.error || missing)));
  const days = dailySeries(d.daily, d.at ?? Date.now()), months = t("save.months").split(" ");
  const names = days.map(({ day }) => t("save.date", { d: day.getDate(), m: months[day.getMonth()] }));
  const top = rows.slice(0, 5), most = Math.max(...top.map(([, saved]) => saved || 0), 1);
  return box({ title, right },
    h_flex().items_baseline().gap(8).child(div().text_size(28).font_semibold().child(format(d.summary?.saved ?? d.summary?.total_saved))).child(muted(unit)),
    div().mt(12).mb(6).child(muted(days.length ? t("save.byDay", { n: days.length }) : t("save.noDailySeries"))),
    days.length > 0 && columns({ id: `save-${id}`, values: days.map((x) => x.saved), names, format, color, average: t("save.average"),
      ticks: names.map((name, i) => (i === names.length - 1 ? t("save.today") : i % 7 === 0 && i < names.length - 3 ? name : "")) }),
    div().h(10),
    ...(top.length ? top.map(([name, saved]) => line(
      div().flex_1().min_w(0).truncate().font_family(String(settings()?.font_family ?? "JetBrains Mono")).child(name),
      { child: meter((100 * (saved || 0)) / most, color) },
      { w: 72, right: true, child: strong(format(saved)) })) : [muted(t("save.noCommands"))]));
}

function bytes(n) {
  if (n == null) return "—";
  const [size, unit] = n >= 1e9 ? [1e9, "GB"] : n >= 1e6 ? [1e6, "MB"] : [1e3, "KB"];
  return `${(n / size).toFixed(1).replace(".", lang() === "tr" ? "," : ".")} ${unit}`;
}

const count = (n) => (n == null ? "—" : String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, lang() === "tr" ? "." : ","));
