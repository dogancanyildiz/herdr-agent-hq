// TODAY board: what stands between each project and its users, the runners, the last day, what is due in Orbit.
// Who waits for an answer is on the map (map.js). Nothing here publishes, restarts or deletes.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { P, data } from "./kit.js";
import { board, says, box, beside, line, strong, muted, button } from "./panel.js";
import { openUrl } from "./prpop.js";
import { demo } from "./gitpop.js";
import { span } from "./projects.js";
import { dayKey } from "./waits.js";
import { measured } from "./measured.js";
import { t } from "./i18n/index.js";

const STUCK = 10 * 60e3; // a queued job this old, with a free runner, is not being taken
const TODAY_EVERY = 3 * 60e3, ORBIT_EVERY = 10 * 60e3;
const nowOf = (d) => (demo() ? d?.at ?? Date.now() : Date.now());

/** Runner line: { key, n, ms, tone }. "off" is a choice, not a fault; "stuck" is a queue nobody takes. */
export function queueState(m, now) {
  if (!m.queued) return null;
  const ms = m.queued_since ? now - m.queued_since : 0, free = m.list.some((r) => r.state === "idle"), up = m.list.some((r) => r.state !== "off");
  return { key: !up ? "today.queueOff" : free && ms > STUCK ? "today.queueStuck" : "today.queue", n: m.queued, ms, tone: !up || (free && ms > STUCK) ? P.yellow : P.mut };
}

/** Repositories with something to say first: red CI, then a PR to merge, then the most unreleased work. */
export function pipeline(repos, projects) {
  const by = new Map((projects ?? []).map((p) => [p.id, p]));
  const rank = (r) => (r.ci?.state === "fail" ? 0 : r.ready ? 1 : 2);
  return (repos ?? []).map((r) => ({ ...r, behind: by.get(r.id)?.order?.unreleased ?? null }))
    .sort((a, b) => rank(a) - rank(b) || (b.behind ?? 0) - (a.behind ?? 0));
}

export const waitedToday = (waits, now) => Object.values(waits?.days?.[dayKey(now)] ?? {}).reduce((a, s) => a + s.blocked, 0);

export default class Today {
  orbitRow(x, i, day) {
    return line({ w: 130, child: v_flex().child(strong("Orbit")).child(x.due < day ? div().text_color(P.yellow).child(t("today.late")) : muted(t("today.dueToday"))) },
      { child: v_flex().child(div().truncate().child(x.title)).child(muted(x.id)) },
      { w: 300, right: true, child: h_flex().justify_end().child(button(`today-orbit-${i}`, t("today.open"), () => { if (!demo()) openUrl(x.url); })) });
  }

  render() {
    const today = data("hq.today"), orbit = data("hq.orbit"), projects = data("hq.projects"), now = nowOf(today);
    const due = orbit?.tasks ?? [], fresh = measured(today?.at, TODAY_EVERY, now), rows = pipeline(today?.repos, projects?.projects), red = rows.filter((r) => r.ci?.state === "fail");
    const n = due.length, tone = (c) => (fresh.stale ? P.mut : c);
    const sub = fresh.stale || !today?.repos ? null : red.length ? t("today.red", { names: red.map((r) => r.name).join(", ") }) : rows.some((r) => r.ci) && !rows.some((r) => r.error) ? t("today.green") : null;
    return board(
      (n > 0 || sub) && says(n ? t("today.onlyOrbit", { n }) : sub, n ? sub : null),
      (n > 0 || orbit?.error) && box({ title: t("today.yours") }, ...due.map((x, i) => this.orbitRow(x, i, dayKey(now))),
        orbit?.error && muted(t(orbit.error === "auth" ? "today.orbitAuth" : "today.orbitFailed", { why: orbit.error })), !orbit?.error && due.length > 0 && measured(orbit.at, ORBIT_EVERY, now).stale && measured(orbit.at, ORBIT_EVERY, now).el()),
      beside([2, 1],
        box({ title: t("today.pipeline"), note: t("today.pipelineNote"), right: fresh.el() }, ...(!today ? [muted(t("today.loading"))] : today.error ? [muted(t("today.failed", { why: today.error }))] : !rows.length ? [muted(t("today.noRepos"))] : [
          line({ child: muted(t("today.project")) }, { child: muted("CI") }, { w: 90, child: muted(t("today.ready")) }, { w: 170, right: true, child: muted(t("today.live")) }),
          ...rows.map((r, i) => line({ child: div().id(`today-repo-${i}`).cursor_pointer().on_click(() => { if (!demo()) openUrl(r.url); }).child(strong(r.name)) },
            { child: r.error ? muted(t("today.unread")) : !r.ci ? muted("–") : div().truncate().text_color(tone({ fail: P.red, run: P.yellow }[r.ci.state] ?? P.mut)).child(t(`today.ci.${r.ci.state}`) + (r.ci.check ? ` · ${r.ci.check}` : "")) },
            { w: 90, child: r.ready ? strong(String(r.ready), tone(P.accent)) : muted("–") },
            { w: 170, right: true, child: r.behind == null ? muted(t("today.noRelease")) : r.behind ? div().child(t("today.behind", { n: r.behind })) : muted(t("today.current")) })),
        ])),
        v_flex().gap(16)
          .when(Boolean(today?.runners?.length), (el) => el.child(box({ title: t("today.runners"), right: fresh.el() }, ...today.runners.flatMap((m) => {
            const q = queueState(m, now);
            return [...m.list.map((r) => line({ child: v_flex().child(div().truncate().child(strong(r.name))).child(muted(m.repo)) }, { w: 90, right: true, child: r.state === "busy" ? div().text_color(tone(P.blue)).child(t("today.runner.busy")) : muted(t(`today.runner.${r.state}`)) })),
              q && line({ child: div().text_color(tone(q.tone)).child(t(q.key, { n: q.n, time: span(q.ms), name: m.repo })) })].filter(Boolean);
          }))))
          .child(box({ title: t("today.since"), right: t("today.day") },
            line({ child: muted(t("today.merged")) }, { w: 110, right: true, child: strong(today?.repos ? String(rows.reduce((a, r) => a + (r.merged ?? 0), 0)) : "–") }),
            line({ child: muted(t("today.releases")) }, { w: 110, right: true, child: strong(today?.repos ? String(rows.reduce((a, r) => a + (r.releases ?? 0), 0)) : "–") }),
            line({ child: muted(t("today.waited")) }, { w: 110, right: true, child: strong(span(waitedToday(data("hq.waits"), now))) })))),
    );
  }
}
