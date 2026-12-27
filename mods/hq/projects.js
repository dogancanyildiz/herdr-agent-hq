// PROJECTS board: every local repository as a hexagon of six corners, and why each corner stands where it does.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { shared, setShared } from "herdr";
import { P, data, empty, num, pct } from "./kit.js";
import { board, says, box, beside, line, strong, muted } from "./panel.js";
import { columns, corner, hexagon } from "./figures.js";
import { AXES, BAD, WEAK, budgetRatio, neediest, orderParts, scoreProject, waitsOf } from "./projectscore.js";
import { t, lang } from "./i18n/index.js";

const W = 380, H = 300, R = 104; // the big hexagon's box and radius
const tone = (v, good) => (v == null ? P.mut : v < BAD ? P.red : v < WEAK ? P.yellow : good);
const axis = (i) => t(`projects.axis.${AXES[i]}`);
const decimal = (n) => { const s = String(Math.round(n * 10) / 10); return lang() === "tr" ? s.replace(".", ",") : s; };

// 380 min -> "6 h 20 m"; two days and more in days.
export function span(ms) {
  const m = Math.max(0, Math.round(ms / 60e3)), h = Math.floor(m / 60);
  if (h >= 48) return t("projects.days", { n: Math.round(h / 24) });
  const minutes = `${m % 60} ${t("units.minute")}`;
  return h ? `${h} ${t("units.hour")}${m % 60 ? ` ${minutes}` : ""}` : minutes;
}

const missing = (why, none) => t("projects.noData", { why: t(why ? `projects.why.${why}` : `projects.none.${none}`) });

// One sentence per corner, in AXES order: the raw numbers behind the score, or why there is none.
export function reasons(p, waits) {
  const w = waitsOf(p, waits), ratio = budgetRatio(p.tokens), why = p.why ?? {};
  const order = p.order && [...orderParts(p.order).map((o) => t(`projects.order.${o.key}`, { n: o.n })), p.order.prs == null && t("projects.order.noPrs")].filter(Boolean);
  return [
    !p.ci?.done ? missing(why.ci, "ci") : t(p.ci.ok === p.ci.done ? "projects.ciGreen" : "projects.ciRed", { n: p.ci.done, red: p.ci.done - p.ci.ok }),
    p.speed_h == null ? missing(why.prs, "prs") : t("projects.speed", { time: span(p.speed_h * 3600e3) }),
    !p.merged?.total ? missing(why.prs ?? (p.merged ? null : why.git), "prs") : t(p.merged.fixed ? "projects.fixed" : "projects.noFix", { n: p.merged.total, fixed: p.merged.fixed }),
    !w ? missing(null, p.mixed ? "mixed" : "waits") : t("projects.waited", { share: pct((100 * w.blocked) / (w.working + w.blocked)), time: span(w.blocked) }),
    ratio == null ? missing(null, "tokens") : t(ratio < 1.05 ? "projects.budgetOk" : "projects.budgetOver", { x: decimal(ratio) }),
    !order ? missing(why.git ?? "git") : order.length ? order.join(", ") : t("projects.clean"),
  ];
}

function bigHexagon(s) {
  const size = 2 * (R + 3), cx = W / 2, cy = H / 2;
  return div().relative().w(W).h(H).flex_none()
    .child(div().absolute().left(cx - size / 2).top(cy - size / 2).child(hexagon(s.scores, { size, rings: 4, width: 2.4 })))
    .children(s.scores.map((v, i) => {
      if (v == null) return null; // not measured: no dot
      const [x, y] = corner(cx, cy, (R * v) / 100, i);
      return div().absolute().left(x - 5).top(y - 5).w(10).h(10).rounded(5).border(2).border_color(P.chrome).bg(tone(v, P.accent));
    }).filter(Boolean))
    .children(s.scores.map((v, i) => {
      const [x, y] = corner(cx, cy, R + 18, i), side = i === 2 || i === 5, rightward = i >= 1 && i <= 3;
      return v_flex().absolute().top(y + (i < 2 ? -24 : side ? -18 : -6)).line_height("17px").whitespace_nowrap()
        .when(rightward, (el) => el.left(x + (side ? -6 : -14)))
        .when(!rightward, (el) => el.right(W - x + (side ? -6 : -14)).items_end())
        .child(div().text_color(P.mut).child(axis(i)))
        .child(v == null ? muted(t("projects.noValue")) : div().text_size(16).font_semibold().text_color(tone(v, P.fg)).child(String(v)));
    }));
}

function listRow(p, s, i, on) {
  const low = s.low == null ? null : s.scores[s.low];
  const state = p.error ? t("projects.unread") : s.low == null ? t("projects.noValue") : s.weak ? t("projects.weak", { n: s.weak }) : s.scores.some((v) => v == null) ? t("projects.partly", { n: s.scores.filter((v) => v != null).length }) : t("projects.fine");
  return h_flex().id(`project-${i}`).w_full().px(10).py(8).gap(12).items_center().rounded(6).cursor_pointer()
    .when(on, (el) => el.bg(P.raised)).hover((el) => el.bg(P.raised)).on_click(() => setShared("hq.projectPick", p.id))
    .child(hexagon(s.scores, { size: 44, color: tone(low, P.accent) }))
    .child(v_flex().flex_1().min_w(0).child(strong(p.name)).child(muted(state)))
    .when(low != null, (el) => el.child(v_flex().flex_none().items_end().child(muted(axis(s.low))).child(strong(String(low), tone(low, P.fg)))));
}

function detail(p, s, waits, at) {
  if (p.error) return box({ title: p.name }, muted(t("projects.unreadLong", { why: p.error })));
  const why = reasons(p, waits);
  const order = AXES.map((_, i) => i).sort((a, b) => (s.scores[a] ?? 101) - (s.scores[b] ?? 101)); // unmeasured last
  return box({ title: s.low == null ? p.name : t("projects.weakest", { name: p.name, axis: axis(s.low).toLowerCase() }), right: t("projects.scale") },
    h_flex().flex_wrap().gap(14).items_center().child(bigHexagon(s))
      .child(v_flex().flex_1().min_w(260).children(order.map((i) => line({ w: 78, child: strong(axis(i), tone(s.scores[i], P.fg)) }, { child: muted(why[i]) })))),
    p.kept_at != null && muted(t("projects.kept", { time: span(at - p.kept_at) })));
}

function shipped(p) {
  const n = p.weeks?.length ?? 0, name = (i, key) => (i === n - 1 ? t("projects.lastWeek") : t(key, { n: n - 1 - i }));
  return box({ title: t("projects.shipped"), right: t("projects.eightWeeks") }, !p.weeks ? muted(missing(p.why?.prs, "prs"))
    : columns({ id: "project-week", values: p.weeks, names: p.weeks.map((_, i) => name(i, "projects.weeksAgo")), ticks: p.weeks.map((_, i) => name(i, "projects.weekTick")), format: decimal, average: t("projects.average") }));
}

function others(p, waits, at) {
  const w = waitsOf(p, waits), none = t("projects.noValue"), row = (key, value) => line({ child: muted(t(key)) }, { w: 130, right: true, child: strong(value) });
  return box({ title: t("projects.others"), right: t("projects.twoWeeks") },
    row("projects.perPr", p.tokens?.per_pr == null ? none : num(p.tokens.per_pr)),
    row("projects.waitTotal", w ? span(w.blocked) : none),
    row("projects.waitLongest", w ? span(w.longest) : none),
    row("projects.release", p.released_at ? t("projects.ago", { time: span(at - p.released_at) }) : t(p.order ? "projects.noRelease" : "projects.noValue")),
    row("projects.unreleased", p.order?.unreleased == null ? none : String(p.order.unreleased)));
}

function sentence(list, scored, top) {
  if (top == null) return says(t(scored.some((s) => s.low != null) ? "projects.allFine" : "projects.nothingYet"), t("projects.span"));
  const most = Math.max(0, ...scored.filter((_, i) => i !== top).map((s) => s.weak));
  const rest = list.length < 2 ? "" : `${most ? t("projects.othersWeak", { n: most }) : t("projects.othersFine")} `;
  return says(t("projects.needs", { name: list[top].name, n: scored[top].weak }), rest + t("projects.span"));
}

export default class Projects {
  render() {
    const got = data("hq.projects"), waits = data("hq.waits");
    if (!got) return board(empty(t("projects.loading")));
    if (got.error) return board(empty(t("projects.failed", { why: got.error })));
    const list = got.projects ?? [];
    if (!list.length) return board(empty(t("projects.noProjects")));
    const scored = list.map((p) => scoreProject(p, waits)), top = neediest(scored);
    const picked = list.findIndex((p) => p.id === shared("hq.projectPick")), at = picked >= 0 ? picked : top ?? 0, p = list[at];
    return board(sentence(list, scored, top),
      beside([1, 2.6], box({ title: t("projects.title"), right: t("projects.lowest") }, ...list.map((x, i) => listRow(x, scored[i], i, i === at)),
        got.skipped > 0 && muted(t("projects.skipped", { n: got.skipped }))), detail(p, scored[at], waits, got.at)),
      !p.error && beside([1, 1], shipped(p), others(p, waits, got.at)));
  }
}
