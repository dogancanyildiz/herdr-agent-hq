// TODAY board: what waits for you, what stands between each project and its users, the runners, the last day.
// The waiting list is the asks popup's own reader and its guarded replies (asks.js), plus agents that finished
// with a question. Nothing here answers by itself, and nothing publishes, restarts or deletes.
import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { shared, window } from "herdr";
import { P, data } from "./kit.js";
import { FIXTURES } from "./fixtures.js";
import { Asks, askCards } from "./asks.js";
import { orgSources } from "./org.js";
import { closingQuestion } from "./question.js";
import { board, says, box, beside, line, strong, muted, button } from "./panel.js";
import { activeScreen } from "./nav.js";
import { goToTab } from "./termwin.js";
import { openUrl } from "./prpop.js";
import { demo } from "./gitpop.js";
import { span } from "./projects.js";
import { dayKey } from "./waits.js";
import { measured } from "./measured.js";
import { t } from "./i18n/index.js";

const RECENT = 24 * 3600e3; // an older finished agent is history, not something waiting
const SETTLE = 3000; // the last lines of an answer arrive just after the state changes
const STUCK = 10 * 60e3; // a queued job this old, with a free runner, is not being taken
const TODAY_EVERY = 3 * 60e3, ORBIT_EVERY = 10 * 60e3;
const resting = (s) => s === "idle" || s === "done";
const nowOf = (d) => (demo() ? d?.at ?? Date.now() : Date.now());

// The lines above a numbered menu, else the last ones: what the card is about.
const LABEL = /^\s*(?:[❯>›]\s*)?(\d{1,2})[.)]\s+(\S.*)$/;
export function askText(lines, menu) {
  const first = menu?.numbered ? lines.findLastIndex((l) => LABEL.exec(l)?.[1] === "1") : -1;
  return (first >= 0 ? lines.slice(0, first) : lines).filter((l) => l.trim()).slice(-3).map((l) => l.trim());
}
export const optionLabels = (lines, menu) => (menu?.numbered ? menu.options.map((n) => ({ n, text: lines.findLast((l) => LABEL.exec(l)?.[1] === n)?.replace(LABEL, "$2").trim() ?? "" })) : []);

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

export default class Today extends Asks {
  init(p, cx) {
    this.asked = new Map(); // finished agent's address -> { since, q }: read once per finish
    this.tried = new Map(); // address -> last read of a finish, so unreadable ones do not hold the queue
    this.writing = null;
    super.init(p, cx);
  }

  close() {}
  wants(address) { return this.kinds?.get(address) ?? "blocked"; }

  // A finished Claude Code shows its suggested next prompt in the box, and hc read cannot tell it from typed text.
  // So the first press says what stands there, and a second one on the same text sends.
  // `key` names the agent, its question, the answer and that text: the next question asks again.
  overDraft(want, key) {
    if (want !== "rest") return false;
    const again = this.shownDraft === key;
    this.shownDraft = again ? null : key;
    return again;
  }

  cards() {
    const list = demo() ? FIXTURES["hq.demoOrg"].agents : orgSources().agents;
    const rest = this.finished(list).filter((a) => this.asked.get(a.address)?.since === (a.since ?? null) && this.asked.get(a.address).q);
    const cards = [...super.cards().map((c) => ({ ...c, kind: "blocked" })),
      ...askCards(rest.map((a) => ({ address: a.address, space: a.space_name, who: a.program?.name ?? a.app })), list, Date.now(), this.seen).map((c) => ({ ...c, kind: "rest" }))]
      .sort((a, b) => b.waitMs - a.waitMs);
    this.kinds = new Map(cards.map((c) => [c.address, c.kind]));
    return cards;
  }

  // Finished within the day and nobody's helper: a helper's question goes to the agent that started it.
  finished(list) {
    const helpers = new Set(demo() ? [] : orgSources().terminals.filter((x) => x.parent).map((x) => x.address));
    return list.filter((a) => resting(a.status) && !helpers.has(a.address) && (demo() || (a.since != null && Date.now() - a.since < RECENT)));
  }

  read(cx) {
    if (demo()) {
      for (const a of this.finished(FIXTURES["hq.demoOrg"].agents)) this.asked.set(a.address, { since: a.since ?? null, q: closingQuestion(FIXTURES["hq.demoAsks"][a.address]) });
      return super.read(cx);
    }
    if (activeScreen() !== "today" || window()?.visible === false) return;
    super.read(cx);
    if (this.scanning) return;
    const due = this.finished(orgSources().agents).filter((a) => this.asked.get(a.address)?.since !== a.since && Date.now() - a.since > SETTLE)
      .sort((a, b) => (this.tried.get(a.address) ?? 0) - (this.tried.get(b.address) ?? 0)).slice(0, 8);
    if (!due.length) return;
    this.scanning = true;
    cx.spawn(async (cx) => {
      try {
        await Promise.all(due.map(async (a) => {
          this.tried.set(a.address, Date.now());
          const got = await this.tail(a.address);
          if (!got) return;
          if (this.since[a.address] !== a.since) delete this.notes[a.address];
          this.asked.set(a.address, { since: a.since, q: null }); this.since[a.address] = a.since; this.input(a.address);
          this.keep(a.address, got); // the card can be answered from its first draw
        }));
      } finally { this.scanning = false; cx.notify(); }
    });
  }

  // The five-second read of a card that is on screen: its question can be gone (answered, cleared) or new.
  keep(address, read) {
    super.keep(address, read);
    const old = this.asked.get(address);
    if (old && read?.raw != null) this.asked.set(address, { ...old, q: closingQuestion(read.raw) });
  }

  answer(cx, address, text) { this.send(cx, address, text); }

  waitingRow(c, i) {
    this.drawn[c.address] = this.snap(c.address);
    const lines = this.text[c.address] ?? [], menu = this.menus[c.address], q = c.kind === "rest" ? this.asked.get(c.address)?.q : null, note = this.notes[c.address];
    const options = optionLabels(lines, menu), body = q ? [q.text] : askText(lines, menu);
    const detail = q ? t(q.count > 1 ? "today.many" : "today.finished", { n: q.count }) : options.length ? options.map((o) => `${o.n}. ${o.text}`).join("  ") : t(menu ? "asks.menuHint" : "today.blocked");
    const field = this.inputs.get(c.address), writable = !menu, busy = note?.key === "sending";
    return v_flex().child(line(
      { w: 130, child: v_flex().child(strong(c.space)).child(muted(span(c.waitMs))) },
      { child: v_flex().children(body.length ? body.map((l) => div().truncate().child(l)) : [muted(t(this.text[c.address] === null ? "asks.unreadable" : "asks.reading"))]).child(div().truncate().text_size(12).child(muted(detail)))
        .when(Boolean(note), (el) => el.child(div().text_size(12).text_color(note.key === "sent" ? P.green : note.key === "failed" ? P.red : P.yellow).child(t(`asks.note.${note.key}`, { detail: note.detail ?? "" })))) },
      { w: 300, right: true, child: h_flex().justify_end().gap(6)
        .children(busy ? [] : options.slice(0, 4).map((o) => button(`today-pick-${i}-${o.n}`, o.n, (_e, cx) => this.answer(cx, c.address, o.n), { tip: o.text })))
        .when(!busy && Boolean(q?.yes), (el) => el.child(button(`today-yes-${i}`, q.yes, (_e, cx) => this.answer(cx, c.address, q.yes))))
        .when(writable, (el) => el.child(button(`today-write-${i}`, t("today.write"), (_e, cx) => { this.writing = this.writing === c.address ? null : c.address; cx.notify(); })))
        .child(button(`today-go-${i}`, t("canvas.goToTab"), () => goToTab({ address: c.address, agent: true }))) }))
      .when(writable && this.writing === c.address && Boolean(field), (el) => el.child(h_flex().pb(8).gap(8)
        .child(div().flex_1().min_w(0).h(30).px(8).border(1).border_color(P.line2).rounded(6).child(Input.new(field).h_full().text_color(P.fg)))
        .child(button(`today-send-${i}`, t("asks.send"), (_e, cx) => this.send(cx, c.address)))));
  }

  orbitRow(x, i, day) {
    return line({ w: 130, child: v_flex().child(strong("Orbit")).child(x.due < day ? div().text_color(P.yellow).child(t("today.late")) : muted(t("today.dueToday"))) },
      { child: v_flex().child(div().truncate().child(x.title)).child(muted(x.id)) },
      { w: 300, right: true, child: h_flex().justify_end().child(button(`today-orbit-${i}`, t("today.open"), () => { if (!demo()) openUrl(x.url); })) });
  }

  render() {
    const cards = this.cards(), today = data("hq.today"), orbit = data("hq.orbit"), projects = data("hq.projects"), now = nowOf(today);
    const due = orbit?.tasks ?? [], fresh = measured(today?.at, TODAY_EVERY, now), rows = pipeline(today?.repos, projects?.projects), red = rows.filter((r) => r.ci?.state === "fail");
    const n = cards.length + due.length, tone = (c) => (fresh.stale ? P.mut : c);
    const sub = fresh.stale || !today?.repos ? null : red.length ? t("today.red", { names: red.map((r) => r.name).join(", ") }) : rows.some((r) => r.ci) && !rows.some((r) => r.error) ? t("today.green") : null;
    return board(
      says(!n ? t(orbit?.error ? "today.noAgents" : "today.none") : cards.length ? t("today.waiting", { n, name: cards[0].space, time: span(cards[0].waitMs) }) : t("today.onlyOrbit", { n }), sub),
      (n > 0 || orbit?.error) && box({ title: t("today.yours"), right: t("today.oldest") }, ...cards.map((c, i) => this.waitingRow(c, i)), ...due.map((x, i) => this.orbitRow(x, i, dayKey(now))),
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
