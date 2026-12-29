// KULLANIM: every limit in one list, where the chosen one is heading, banked resets, and where the tokens went.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, setShared, shared } from "herdr";
import { t } from "./i18n/index.js";
import { data, P, empty, num, pct } from "./kit.js";
import { board, says, box, beside, line, strong, muted, meter, button, choice } from "./panel.js";
import { columns, runway } from "./figures.js";
import { resetLabel, shortProviderName } from "./boards.js";
import { claimReset, creditRows, limitRows, parseCredits, parseLog, riskiest, useCredit, verdict } from "./limits.js";

const DAY = 864e5, DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const RANGES = ["24h", "7d", "30d", "all"].map((id) => ({ id, key: `usage.range${id === "all" ? "All" : id}` }));
const QUIET = [null, { from: 0, to: 8 }, { from: 23, to: 7 }, { from: 1, to: 9 }, { from: 2, to: 10 }];
const PROVIDERS = [["claude", "Claude"], ["codex", "Codex"], ["agy", "Antigravity"], ["copilot", "Copilot"]];
const KINDS = ["session", "weekly", "model", "full"];
const ok = (d) => d != null && !d.error;
const live = () => !checking() && shared("hq.demo") !== true;

const two = (n) => String(n).padStart(2, "0");
const clock = (ms) => { const d = new Date(ms); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
export const dateText = (ms) => { const d = new Date(ms); return t("save.date", { d: d.getDate(), m: t("save.months").split(" ")[d.getMonth()] }); };
// A weekday name says nothing once the reset is over a week away.
const resetText = (ms, now) => (ms - now > 6 * DAY ? dateText(ms) : resetLabel(ms, now, t));
const weekday = (ms) => t(`boards.weekday.${DAYS[new Date(ms).getDay()]}`);

// "agy:agy2" is the account behind the alias agy2.
export const providerName = (id) => { const [base, account] = String(id).split(":"), name = PROVIDERS.find(([p]) => p === base)?.[1] ?? base; return account ? `${name} · ${account}` : name; };
const scopeName = (scope) => (scope === "other_models" ? t("quota.otherModels") : scope === "gemini" ? "Gemini" : scope);
export function periodName({ days, scope }) {
  const span = days == null ? t("limits.period") : days < 1 ? t("limits.hours", { n: Math.round(days * 24) }) : Math.abs(days - 7) < 1 ? t("limits.week") : days >= 28 ? t("limits.month") : t("quota.days", { days: Math.round(days) });
  return scope ? `${scopeName(scope)} · ${span}` : span;
}
const limitName = (row) => `${shortProviderName(row.name)} · ${periodName(row)}`;
const tone = (row) => ({ out: P.red, over: P.red, edge: P.yellow })[verdict(row)] ?? P.blue;
const moment = (row, ms) => (row.days <= 1 ? clock(ms) : row.days <= 8 ? weekday(ms) : dateText(ms));

// "claude-opus-5-5" -> "Opus 5.5"; other names pass through.
function modelName(raw) {
  const s = String(raw), m = /^claude-([a-z]+)-(\d+)-(\d+)/.exec(s);
  return s === "agy" ? "Antigravity" : m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}.${m[3]}` : s;
}

// Evenly spread names under a limit's chart: the hours, the days, or a few dates.
export function ticks({ start, resets_at, days }) {
  if (start == null) return [];
  const n = days <= 1 ? Math.max(1, Math.round(days * 24)) : days <= 8 ? Math.round(days) : 6;
  return Array.from({ length: n + 1 }, (_, i) => { const ms = start + (i * (resets_at - start)) / n; return days <= 1 ? clock(ms) : days <= 8 ? t(`usage.day.${DAYS[new Date(ms).getDay()]}`) : dateText(ms); });
}

export function sentence(rows, now) {
  const spent = rows.filter((r) => verdict(r) === "out"), worst = riskiest(rows), state = worst && verdict(worst);
  const rest = rows.filter((r) => r !== worst && ["over", "edge"].includes(verdict(r))).map(limitName);
  const also = rest.length ? t("limits.also", { names: rest.join(", ") }) : null;
  if (spent.length) return [t("limits.spent", { name: limitName(spent[0]), when: resetText(spent[0].resets_at, now) }), [...spent.slice(1), ...rows.filter((r) => ["over", "edge"].includes(verdict(r)))].map(limitName).join(", ")].map((s, i) => (i && s ? t("limits.also", { names: s }) : s));
  if (state === "over") return [t("limits.over", { name: limitName(worst), value: pct(worst.forecast) }), also];
  if (state === "edge") return [t("limits.edge", { name: limitName(worst), value: pct(worst.forecast) }), also];
  return [t("limits.fine"), worst ? t("limits.fastest", { name: limitName(worst), value: pct(worst.forecast) }) : t("limits.early")];
}

export default class Usage {
  init() { this.picked = null; this.form = null; }

  render() {
    const quota = data("hq.quota"), tokens = data("hq.tokens"), now = quota?.at ?? Date.now(); // the moment the numbers are from
    if (!ok(quota) && !ok(tokens)) return board(empty(quota?.error || tokens?.error || t("usage.noData")));
    const log = parseLog(data("hq.quotaLog")), quiet = shared("hq.quietHours") ?? null;
    const rows = ok(quota) ? limitRows(quota, { now, quiet, log }) : [];
    const current = rows.find((r) => r.key === this.picked) ?? riskiest(rows) ?? rows[0] ?? null;
    const [title, sub] = rows.length ? sentence(rows, now) : [quota?.error || t("usage.noQuota"), null];
    return board(
      says(title, sub),
      rows.length > 0 && this.limits(quota, rows, current, quiet, now),
      current ? beside([2, 1], this.chart(current, now), this.burning(tokens)) : this.burning(tokens),
      beside([1, 1], this.credits(quota, now), this.history(log)),
      ...this.spent(tokens),
    );
  }

  limits(quota, rows, current, quiet, now) {
    const next = QUIET[(QUIET.findIndex((q) => q?.from === quiet?.from && q?.to === quiet?.to) + 1) % QUIET.length];
    const unread = (quota.providers ?? []).filter((p) => !p.ok && p.reason !== "off");
    return box({ title: t("limits.title"), note: t("limits.how"), right: button("usage-quiet", quiet ? t("limits.quiet", { from: two(quiet.from), to: two(quiet.to) }) : t("limits.quietOff"), () => setShared("hq.quietHours", next), { tip: t("limits.quietTip") }) },
      ...rows.map((row, i) => {
        const state = verdict(row), ink = { out: P.red, over: P.red, edge: P.yellow, fine: P.green }[state] ?? P.mut;
        return line(
          { w: rows.some((r) => r.provider.includes(":")) ? 160 : 104, child: strong(rows[i - 1]?.provider === row.provider ? "" : shortProviderName(row.name)).truncate() },
          { w: 190, child: muted(periodName(row)).truncate() },
          { child: meter(row.used, tone(row), row.due) },
          { w: 52, right: true, child: strong(pct(row.used)) },
          { w: 230, child: v_flex().child(div().text_color(ink).truncate().child(t(`limits.state.${state}`, { value: pct(row.forecast ?? 0) })))
            .when(row.resets_at != null, (el) => el.child(div().text_size(12).child(muted(t("limits.resets", { when: resetText(row.resets_at, now) }))))) },
        ).id(`limit-${row.key}`).px(6).cursor_pointer().when(row === current, (el) => el.bg(P.raised)).on_click((_e, cx) => { this.picked = row.key; cx.notify(); });
      }),
      unread.length > 0 && div().mt(8).child(muted(t("limits.unread", { names: unread.map((p) => `${shortProviderName(p.name)} (${p.reason || "—"})`).join(", ") }))),
    );
  }

  chart(row, now) {
    const state = verdict(row), when = row.outAt == null ? null : moment(row, row.outAt);
    const title = state === "out" ? t("limits.isOut") : when ? t("limits.runsOut", { when }) : state === "edge" ? t("limits.justEnough") : state === "unused" ? t("limits.state.unused") : state === "new" ? t("limits.tooEarly") : t("limits.enough");
    return box({ title: `${limitName(row)}: ${title}`, right: row.resets_at == null ? null : t("limits.resets", { when: resetText(row.resets_at, now) }) },
      row.start == null ? muted(t(state === "unused" ? "limits.starts" : "limits.noWindow")) : runway({
        used: Math.min(100, row.used), elapsed: row.elapsed, forecast: row.forecast, points: row.points, ticks: ticks(row), color: tone(row),
        out: row.outAt == null ? null : (100 * (row.outAt - row.start)) / (row.resets_at - row.start),
        words: { limit: t("limits.limit"), now: t("limits.now", { value: pct(row.used) }), end: when ? t("limits.runsOut", { when }) : t("limits.end", { value: pct(row.forecast ?? row.used) }), gone: t("limits.gone") },
      }));
  }

  burning(tokens) {
    const list = Object.entries(tokens?.weekly ?? {}).flatMap(([id, w]) => (w?.burn ?? []).map((b) => ({ id, name: projectName(tokens.projects?.[b.project]), tokens: b.tokens })))
      .sort((a, b) => b.tokens - a.tokens).slice(0, 7);
    return box({ title: t("usage.burnNow") }, ...(list.length ? list.map((b) => line(
      { child: h_flex().gap(8).child(strong(b.name)).child(muted(providerName(b.id))) }, { w: 72, right: true, child: div().child(num(b.tokens)) })) : [muted(t("usage.burnNone"))]));
  }

  // Reads what is saved now, not what was drawn: the collector writes the same two values.
  change(act) {
    if (!live()) return;
    const next = act(parseCredits(shared("hq.resetCredits")), parseLog(shared("hq.quotaLog")));
    if (next.credits) setShared("hq.resetCredits", next.credits);
    if (next.log) setShared("hq.quotaLog", next.log);
  }

  credits(quota, now) {
    const rows = creditRows(parseCredits(data("hq.resetCredits")).filter((c) => c.expires > now), quota);
    const add = button("credit-add", t("credits.add"), (_e, cx) => { this.form = this.form ? null : { provider: "claude", kind: "weekly", count: 1, days: 30 }; cx.notify(); });
    return box({ title: t("credits.title"), right: add },
      this.form && this.creditForm(Date.now()),
      ...(rows.length ? rows.map((c) => {
        const left = c.expires == null ? null : Math.ceil((c.expires - now) / DAY);
        return line(
          { child: h_flex().gap(8).child(strong(providerName(c.provider))).child(muted(t(`credits.kind.${c.kind}`))) },
          { w: 34, right: true, child: strong(String(c.count)) },
          { w: 170, child: v_flex().child(div().text_color(left != null && left <= 7 ? P.yellow : P.fg).child(left == null ? t("credits.noDate") : t("credits.until", { date: dateText(c.expires), n: left })))
            .child(div().text_size(12).child(muted(t(c.auto ? "credits.auto" : "credits.own")))) },
          { w: 96, right: true, child: c.auto ? div() : h_flex().justify_end().child(button(`credit-use-${c.id}`, t("credits.use"), () => this.change((credits, log) => useCredit(credits, log, c.id, Date.now())))) },
        );
      }) : [muted(t("credits.none"))]));
  }

  creditForm(now) {
    const f = this.form, set = (part) => (_e, cx) => { Object.assign(f, part); cx.notify(); };
    const pick = (key) => (id, cx) => { f[key] = id; cx.notify(); };
    const step = (id, text, part) => button(`credit-${id}`, text, set(part));
    const expires = new Date(now + f.days * DAY); expires.setHours(23, 59, 0, 0);
    const save = (_e, cx) => { this.change((credits) => ({ credits: [...credits, { id: `c${Date.now()}`, provider: f.provider, kind: f.kind, count: f.count, expires: expires.getTime() }] })); this.form = null; cx.notify(); };
    const days = (n) => ({ days: Math.max(0, Math.min(365, f.days + n)) });
    return v_flex().gap(8).mb(10).p(10).rounded(6).bg(P.panel)
      .child(h_flex().flex_wrap().gap(8).child(choice("credit-provider", PROVIDERS.map(([id, text]) => ({ id, text })), f.provider, pick("provider"))).child(choice("credit-kind", KINDS.map((id) => ({ id, text: t(`credits.kind.${id}`) })), f.kind, pick("kind"))))
      .child(h_flex().flex_wrap().gap(8).items_center()
        .child(step("less", "−", { count: Math.max(1, f.count - 1) })).child(strong(t("credits.count", { n: f.count }))).child(step("more", "+", { count: Math.min(20, f.count + 1) })).child(div().w(12))
        .child(step("week-back", "−7", days(-7))).child(step("day-back", "−1", days(-1))).child(strong(t("credits.until", { date: dateText(expires.getTime()), n: f.days }))).child(step("day-on", "+1", days(1))).child(step("week-on", "+7", days(7))))
      .child(h_flex().gap(8).child(button("credit-save", t("credits.save"), save)).child(button("credit-cancel", t("credits.cancel"), (_e, cx) => { this.form = null; cx.notify(); })));
  }

  history(log) {
    return box({ title: t("resets.title"), right: t("resets.span") }, ...(log.events.length ? log.events.slice(0, 8).map((e, i) => {
      const claim = (by) => button(`reset-${by}-${i}`, t(`resets.ask.${by}`), () => this.change((credits, now) => claimReset(credits, now, e.at, e.provider, by)));
      return line(
        { w: 58, child: muted(dateText(e.at)) },
        { child: h_flex().gap(8).flex_wrap().child(strong(providerName(e.provider))).child(div().child(eventText(e))) },
        e.type === "reset" && e.by == null
          ? h_flex().flex_none().gap(6).items_center().child(claim("me")).child(claim("all"))
          : { w: 110, right: true, child: div().text_color(e.type === "expired" ? P.red : P.mut).child(t(e.type === "expired" ? "resets.wasted" : `resets.by.${e.by}`)) },
      );
    }) : [muted(t("resets.none"))]));
  }

  spent(tokens) {
    if (!ok(tokens)) return [box({ title: t("usage.where") }, muted(tokens?.error || t("usage.noTokens")))];
    const range = shared("hq.range") ?? tokens.range ?? "7d", total = tokens.totals ?? {}, projects = tokens.projects ?? [];
    const daily = tokens.daily ?? [], names = daily.map((d) => t(`usage.day.${d.day}`));
    const models = (tokens.models ?? []).filter((m) => m.share > 0 && !String(m.name).startsWith("<"));
    const most = Math.max(1, ...projects.map((p) => p.share ?? 0)), top = Math.max(1, ...models.map((m) => m.share));
    const cost = (p) => (!(p.cost > 0) && p.unpriced_tokens > 0 ? t("usage.noPrice") : `$${num(p.cost)}${p.unpriced_tokens > 0 ? "+" : ""}`);
    return [
      box({ title: t("usage.perDay"), right: t("usage.token") }, daily.length ? columns({ id: "usage-day", values: daily.map((d) => (d.by ?? []).reduce((a, b) => a + b, 0)), names, ticks: names.map((n, i) => (i === names.length - 1 && daily[i].day === DAYS[new Date().getDay()] ? t("save.today") : n)), format: num, average: t("save.average") }) : muted(t("save.noDailySeries"))),
      box({ title: t("usage.where"), note: t("usage.costLine", { tokens: num(total.tokens), cost: num(total.cost) }), right: choice("usage-range", RANGES.map((r) => ({ id: r.id, text: t(r.key) })), range, (id) => setShared("hq.range", id)) },
        beside([3, 2],
          v_flex().children(projects.map((p) => line({ w: 130, child: strong(projectName(p)) }, { child: meter((100 * p.share) / most) }, { w: 62, right: true, child: div().child(num(p.tokens)) }, { w: 76, right: true, child: muted(cost(p)) }, { w: 44, right: true, child: div().child(pct(p.share)) }))),
          v_flex().children(models.map((m) => line({ w: 130, child: strong(modelName(m.name)) }, { child: meter((100 * m.share) / top, P.mauve) }, { w: 44, right: true, child: div().child(pct(m.share)) })))),
        div().mt(10).text_size(12).child(muted(t("usage.costNote")))),
    ];
  }
}

const projectName = (p) => (!p || p.id === "other" || p.name === "other" ? t("tokens.other") : p.name);

function eventText(e) {
  if (e.type === "expired") return t("resets.expired", { n: e.count });
  if (e.type === "used") return t("resets.used", { n: e.count });
  const deepest = [...(e.limits ?? [])].sort((a, b) => b.from - b.to - (a.from - a.to))[0];
  const names = (e.limits ?? []).map((l) => periodName({ days: l.id === "session" ? 5 / 24 : l.id === "monthly" ? 30 : 7, scope: l.scope }));
  return t("resets.early", { names: names.join(" + "), from: pct(deepest?.from), to: pct(deepest?.to) });
}
