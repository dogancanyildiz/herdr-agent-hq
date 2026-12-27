// KULLANIM: weekly quota forecasts, project slices, cumulative burn, token breakdown.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { setShared, shared } from "herdr";
import { t, fmt } from "./i18n/index.js";
import {
  data, P, live, SERIES, page, card, headline, empty, cap, row, swatch, num, pct, bar,
  weeklyOf,
} from "./kit.js";
import { plot, line, stackedAreas, grid, hatch, stackedBars, spark } from "./charts.js";
import {
  forecastTone, forecastTitle, paceSubline, paceNote, shortProviderName,
  sliceShares, cumulativeLayers, weekDayLabels, resetLabel, periodWords,
  usageProviders, providerWeek, quotaLabel,
} from "./boards.js";

const TONE = live({ green: "green", yellow: "yellow", red: "red" });
const RANGES = [
  { id: "24h", key: "usage.range24h" },
  { id: "7d", key: "usage.range7d" },
  { id: "30d", key: "usage.range30d" },
  { id: "all", key: "usage.rangeAll" },
];
const MODEL_COLORS = live(["peach", "mauve", "blue", "green", "teal"]);

const weeklyLimit = weeklyOf;
// A model-scoped weekly window, shown on its own row.
const modelLimit = (p) => (p.limits || []).find((l) => l?.role === "model" && l.used != null) ?? null;
const scopeName = (l) => l.scope === "other_models" ? t("quota.otherModels") : l.scope || (l.label?.includes("·") ? l.label.split("·").pop().trim() : null) || t("usage.model");
const projectName = (p) => p.id === "other" || p.name === "other" ? t("tokens.other") : p.name;
const dayName = (day) => t(`usage.day.${day}`);

// "claude-opus-5-5" -> "Opus 5.5"; agy raw → Antigravity; other names pass through.
function modelName(raw) {
  const s = String(raw);
  if (s === "agy") return "Antigravity";
  const m = /^claude-([a-z]+)-(\d+)-(\d+)/.exec(s);
  return m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}.${m[3]}` : s;
}

export default class Usage {
  init() {}

  render() {
    const quota = data("hq.quota");
    const tokens = data("hq.tokens");
    if ((!quota || quota.error) && (!tokens || tokens.error)) {
      return page(empty(quota?.error || tokens?.error || t("usage.noData")));
    }

    return page(
      this.heads(quota),
      this.weeks(quota, tokens),
      this.legend(tokens),
      this.cumCards(quota, tokens),
      this.breakdown(quota, tokens),
      div().text_size(11).text_color(P.dim).mt(4)
        .child(t("usage.costNote")),
    );
  }

  heads(quota) {
    if (!quota || quota.error) return empty(quota?.error || t("usage.noQuota"));
    const head = (w, title) => {
      if (!w || w.forecast == null) return null;
      const words = periodWords(w, (limit) => fmt("periodWords", limit));
      return div().flex_1().min_w(0).child(
        headline(TONE[forecastTone(w.forecast)], forecastTitle(title, w.forecast, words, t, (n) => fmt("turkishPercentDative", n)), paceSubline(w.used, w.elapsed, w.forecast, words, t, (n) => fmt("turkishPercentDative", n))),
      );
    };
    const heads = usageProviders(quota).flatMap((p) => {
      const short = shortProviderName(p.name), m = modelLimit(p);
      return [head(weeklyLimit(p), short), m ? head(m, `${short} ${scopeName(m)}`) : null];
    }).filter(Boolean);
    if (!heads.length) return empty(t("usage.noWeeklyQuota"));
    return h_flex().gap(16).flex_wrap().children(heads);
  }

  weeks(quota, tokens) {
    if (!quota || quota.error) return empty(quota?.error || t("usage.noQuota"));
    if (!tokens || tokens.error) return empty(tokens?.error || t("usage.noTokens"));
    const rows = usageProviders(quota).flatMap((p) => [this.weekRow(quota, tokens, p), this.modelRow(quota, p)]).filter(Boolean);
    if (!rows.length) return empty(t("usage.noWeeklyWindow"));
    return v_flex().children(rows);
  }

  // The model-scoped weekly window: same bar as the provider's, filled in one colour (tokens
  // carry no per-model project split for it).
  modelRow(quota, p) {
    const w = modelLimit(p);
    if (!w) return null;
    const words = periodWords(w, (limit) => fmt("periodWords", limit));
    const fc = Math.max(w.forecast ?? w.used, w.used);
    const hatchW = Math.max(0, Math.min(100, fc) - Math.min(100, w.used));
    const reset = resetLabel(w.resets_at, quota.at ?? Date.now(), t);
    return v_flex().gap(5).mb(4)
      .child(
        h_flex().gap(12).items_baseline()
          .child(div().font_semibold().text_size(13).child(t("usage.modelScoped", { provider: shortProviderName(p.name), scope: scopeName(w), period: words.short })))
          .child(div().flex_1())
          .when(w.elapsed != null, (el) => el.child(div().text_color(P.mut).child(paceNote(w.used, w.elapsed, t))))
          .child(div().text_size(18).font_bold().child(pct(w.used)))
          .when(w.forecast != null, (el) => el.child(div().text_color(P.mut).child(t("usage.forecast", { value: pct(w.forecast), reset })))),
      )
      .child(
        div().relative().h(14).w_full().bg(P.bg).border(1).border_color(P.line).flex()
          .child(div().h_full().flex_none().w(`${Math.min(100, w.used)}%`).bg(P.accent))
          .when(hatchW > 0, (el) => el.child(div().relative().h_full().flex_none().w(`${hatchW}%`).overflow_hidden().child(hatch(P.yellow))))
          .when(w.elapsed != null, (el) => el.child(div().absolute().top(-4).bottom(-4).w(2).bg(P.fg).left(`${w.elapsed}%`))),
      );
  }

  weekRow(quota, tokens, p) {
    {
      const w = weeklyLimit(p);
      const week = providerWeek(tokens, p.id);
      if (!w || !week) return null;
      const words = periodWords(w, (limit) => fmt("periodWords", limit));
      const shares = sliceShares(week.buckets, w.used);
      const projects = tokens.projects || [];
      const fc = Math.max(w.forecast ?? w.used, w.used);
      const hatchW = Math.max(0, fc - w.used);
      const durationMs = w.duration_ms || (week.end != null && week.start != null ? week.end - week.start : null);
      const days = weekDayLabels(week.start, {
        durationMs, buckets: week.buckets, bucketMs: week.bucket_ms,
      });
      const reset = resetLabel(w.resets_at, quota.at ?? Date.now(), t);

      const slices = shares.map((s, i) => {
        if (s <= 0) return null;
        const label = s > 6 ? `${projects[i] ? projectName(projects[i]) : t("usage.unknownProject", { index: i })} ${s}` : "";
        return div().h_full().flex_none().w(`${s}%`).bg(SERIES[i % SERIES.length]).overflow_hidden()
          .text_size(10).text_color(P.bg).pl(6)
          .child(label);
      }).filter(Boolean);

      return v_flex().gap(5).mb(4)
        .child(
          h_flex().gap(12).items_baseline()
            .child(div().font_semibold().text_size(13).child(t("usage.window", { name: shortProviderName(p.name), period: quotaLabel(w, t) })))
            .child(cap(p.plan || ""))
            .child(div().flex_1())
            .child(div().text_color(P.mut).child(paceNote(w.used, w.elapsed, t)))
            .child(div().text_size(18).font_bold().child(pct(w.used)))
            .child(div().text_color(P.mut).child(t("usage.forecast", { value: pct(w.forecast), reset }))),
        )
        .child(
          div().relative().h(30).w_full().bg(P.bg).border(1).border_color(P.line).flex()
            .children(slices)
            .when(hatchW > 0, (el) => el.child(
              div().relative().h_full().flex_none().w(`${hatchW}%`).overflow_hidden()
                .child(hatch(P.yellow)),
            ))
            .child(div().absolute().top(-5).bottom(-5).w(2).bg(P.fg).left(`${w.elapsed}%`)),
        )
        .child(
          h_flex().justify_between().text_size(10).text_color(P.dim)
            .children(days.map((d) => div().child(/^[a-z]{3}$/.test(d) ? dayName(d) : d))),
        );
    }
  }

  legend(tokens) {
    if (!tokens || tokens.error) return null;
    const projects = tokens.projects || [];
    return h_flex().flex_wrap().gap(14).mb(2).text_size(11).text_color(P.mut)
      .children(projects.map((p, i) =>
        h_flex().gap(6).items_center()
          .child(swatch(SERIES[i % SERIES.length]))
          .child(div().child(projectName(p)))));
  }

  cumCards(quota, tokens) {
    if (!tokens || tokens.error) return empty(tokens?.error || t("usage.noTokens"));
    const cards = usageProviders(quota).map((p) => {
      const w = weeklyLimit(p);
      const week = providerWeek(tokens, p.id);
      if (!week || !w) return null;
      const words = periodWords(w, (limit) => fmt("periodWords", limit));
      const { series, nowFrac: bucketFrac } = cumulativeLayers(week.buckets, w.used);
      const nowFrac = (w.elapsed ?? bucketFrac * 100) / 100;
      const fc = w.forecast ?? w.used;
      const tone = TONE[forecastTone(fc)];
      const layers = series.map((values, i) => ({ color: SERIES[i % SERIES.length], values }));
      const chart = plot(180,
        ...grid([0, 0.5, 1]),
        ...stackedAreas(layers, 100, { x0: 0, x1: nowFrac }),
        line([[0, 0], [1, 1]], P.line2, { width: 1 }),
        line([[nowFrac, w.used / 100], [1, fc / 100]], tone, { width: 1.5, dash: [5, 4] }),
        line([[nowFrac, 0], [nowFrac, 1]], P.mut, { width: 1 }),
      );
      const projects = tokens.projects || [];
      const burnRows = (week.burn || []).map((b) => {
        const name = projects[b.project] ? projectName(projects[b.project]) : t("usage.unknownProject", { index: b.project });
        const color = SERIES[b.project % SERIES.length];
        return row(
          h_flex().gap(6).items_center().child(swatch(color)).child(div().child(name)),
          h_flex().gap(10).items_center()
            .child(div().child(num(b.tokens)))
            .child(div().font_semibold().child(`${pct(b.rate, 1)}${t("units.perHour")}`)),
        );
      });
      return card(`${shortProviderName(p.name)} · ${words.this}`, t("usage.burn"),
        chart,
        cap(t("usage.burnNow")).mt(10).mb(4),
        ...burnRows,
      );
    }).filter(Boolean);
    if (!cards.length) return empty(t("usage.noCumulative"));
    return h_flex().gap(12).items_start().children(cards.map((c) => div().flex_1().min_w(0).child(c)));
  }

  breakdown(quota, tokens) {
    if (!tokens || tokens.error) return empty(tokens?.error || t("usage.noTokens"));
    const range = shared("hq.range") ?? tokens.range ?? "7d";
    const seg = h_flex().border(1).border_color(P.line).children(
      RANGES.map((r) =>
        div().id(`hq-range-${r.id}`).px(10).py(4)
          .text_color(range === r.id ? P.fg : P.mut)
          .when(range === r.id, (el) => el.bg(P.raised))
          .on_click(() => setShared("hq.range", r.id))
          .child(t(r.key))),
    );
    const tot = tokens.totals || {};
    const unpriced = Number(tot.unpriced_tokens) || 0;
    const costLine = unpriced > 0
      ? t("usage.costUnpriced", { tokens: num(tot.tokens), cost: num(tot.cost), unpriced: num(unpriced) })
      : t("usage.costLine", { tokens: num(tot.tokens), cost: num(tot.cost) });
    const totalRight = h_flex().gap(8).items_center()
      .child(seg)
      .child(div().text_size(13).text_color(P.fg).child(costLine));

    const projects = tokens.projects || [];
    const projRows = projects.map((p, i) => {
      const pu = Number(p.unpriced_tokens) || 0;
      const costLabel = pu > 0 && !(p.cost > 0) ? t("usage.noPrice") : (pu > 0 ? `$${num(p.cost)}+` : `$${num(p.cost)}`);
      return h_flex().items_center().gap(8).py(4).border_b(1).border_color(P.line)
        .child(h_flex().flex_1().gap(6).items_center().min_w(0)
          .child(swatch(SERIES[i % SERIES.length]))
          .child(div().child(projectName(p))))
        .child(spark(p.trend || [], SERIES[i % SERIES.length]))
        .child(div().w(54).text_right().child(num(p.tokens)))
        .child(div().w(48).text_right().text_color(P.mut).child(costLabel))
        .child(div().w(34).text_right().child(pct(p.share)));
    });

    const daily = tokens.daily || [];
    const dayMax = Math.max(1, ...daily.map((d) => (d.by || []).reduce((a, b) => a + b, 0)));
    const bars = stackedBars(
      daily.map((d) => ({
        label: dayName(d.day),
        parts: (d.by || []).map((v, i) => ({ color: SERIES[i % SERIES.length], value: v })),
      })),
      dayMax,
      150,
    );
    const dayLabels = h_flex().justify_between().mt(4).text_size(10).text_color(P.dim)
      .children(daily.map((d) => div().child(dayName(d.day))));

    const models = (tokens.models || []).filter((m) => m.share > 0 && !String(m.name).startsWith("<"));
    const modelRows = models.map((m, i) =>
      h_flex().gap(8).items_center().py(3)
        .child(div().w(96).flex_none().truncate().child(modelName(m.name)))
        .child(div().flex_1().child(bar(m.share, MODEL_COLORS[i % MODEL_COLORS.length], { h: 8 })))
        .child(div().w(34).text_right().child(pct(m.share))),
    );

    const offline = (quota?.providers || []).filter((p) => p.ok === false);
    const offlineBlock = offline.length
      ? v_flex().mt(8)
        .child(cap(t("usage.quotaUnavailable")).mb(6))
        .children(offline.map((p) => row(p.name, div().text_color(P.dim).child(p.reason === "off" ? t("usage.off") : (p.reason || "—")))))
      : null;

    return card(null, null,
      h_flex().justify_between().items_center().mb(10).child(totalRight),
      h_flex().gap(12).items_start()
        .child(v_flex().flex_1().min_w(0).child(cap(t("usage.projects")).mb(6)).children(projRows))
        .child(v_flex().flex_1().min_w(0).child(cap(t("usage.dailyProjects")).mb(6)).child(bars).child(dayLabels))
        .child(v_flex().flex_1().min_w(0).child(cap(t("usage.byModel")).mb(6)).children(modelRows).child(offlineBlock)),
    );
  }
}
