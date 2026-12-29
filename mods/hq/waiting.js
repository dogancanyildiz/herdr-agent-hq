// Who waits for you: blocked agents, and finished ones whose last words are a question. The asks popup's reader and
// its guarded replies (asks.js) with those finished agents added. Nothing here answers by itself.
import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { agents, hc, window } from "herdr";
import { P } from "./kit.js";
import { FIXTURES } from "./fixtures.js";
import { Asks, HINT, aboveMenu, askCards, screenLines } from "./asks.js";
import { orgSources } from "./org.js";
import { closingQuestion } from "./question.js";
import { lines, muted, strong } from "./panel.js";
import { activeScreen } from "./nav.js";
import { demo, errText } from "./gitpop.js";
import { span } from "./projects.js";
import { t } from "./i18n/index.js";

const RECENT = 24 * 3600e3; // an older finished agent is history, not something waiting
const SETTLE = 3000; // the last lines of an answer arrive just after the state changes
const resting = (s) => s === "idle" || s === "done";

const LABEL = /^\s*(?:[❯>›]\s*)?(\d{1,2})[.)]\s+(\S.*)$/;
/** Each option with the lines it runs on over: "Yes, and don't ask again for" says little without them. */
export const optionLabels = (lines, menu) => (menu?.numbered ? menu.options.map((n) => {
  const at = lines.findLastIndex((l) => LABEL.exec(l)?.[1] === n), rest = lines.slice(at + 1), end = rest.findIndex((l) => !l.trim() || LABEL.test(l));
  return { n, text: at < 0 ? "" : [lines[at].replace(LABEL, "$2"), ...(end < 0 ? rest : rest.slice(0, end))].map((l) => l.trim()).join(" ") };
}) : []);

export class Waiting extends Asks {
  init(p, cx) {
    this.above = {}; // address -> what stands above the menu of its last read, null without a numbered one
    this.asked = new Map(); // finished agent's address -> { since, q }: read once per finish
    this.tried = new Map(); // address -> last read of a finish, so unreadable ones do not hold the queue
    this.moved = new Set(); // addresses whose field holds text written for something else than what is drawn now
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
    if (activeScreen() !== "map" || window()?.visible === false) return;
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

  // Numbered lists and quoted prompts in an answer look like menus. An agent that is not blocked shows one only with a
  // highlighted number, or with the keys to press named in its last lines.
  async tail(address) {
    const read = await super.tail(address);
    if (!read?.menu || read.menu.selected || agents().find((a) => a.address === address)?.status === "blocked") return read;
    return screenLines(read.raw).filter((l) => l.trim()).slice(-6).some((l) => HINT.test(l)) ? read : { ...read, menu: null };
  }

  // The five-second read of a card that is on screen: its question can be gone (answered, cleared) or new.
  keep(address, read) {
    super.keep(address, read);
    this.above[address] = read?.menu?.numbered ? aboveMenu(read.raw, read.menu) : null;
    const old = this.asked.get(address);
    if (old && read?.raw != null) this.asked.set(address, { ...old, q: closingQuestion(read.raw) });
  }

  // What it asks: its closing question, the lines above its menu, or its last ones. Null while it was not read.
  questionOf(c) {
    const q = this.asked.get(c.address)?.q, lines = this.text[c.address];
    return c.kind === "rest" ? q?.text ?? null : lines ? (this.above[c.address]?.lines ?? lines.filter((l) => l.trim()).slice(-3).map((l) => l.trim())).join(" ") || null : null;
  }

  // That question on a card. Above a menu every line of it: the buttons under it run what it names.
  asking(c) {
    const above = this.above[c.address], text = this.questionOf(c);
    if (above) return v_flex().gap(2).children([...(above.cut ? [div().text_color(P.yellow).child(t("map.cut"))] : []), ...above.lines.map((l) => div().child(l))]);
    return text ? lines(text, 4) : muted(t(this.text[c.address] === null ? "asks.unreadable" : "asks.reading"));
  }

  // Notes what is drawn for an agent: a question, or `null` for a plain message field. Text written before that changed
  // was meant for the old one, so the first Enter after a change only says so.
  show(address, question) {
    const old = this.drawn[address], next = question ?? { want: "message", since: null };
    if (!this.inputs.get(address)?.value().trim()) this.moved.delete(address);
    this.drawn[address] = next;
    if (!old || (old.want === next.want && old.since === next.since)) return;
    if (this.inputs.get(address)?.value().trim()) this.moved.add(address);
    if (question && ["sent", "late"].includes(this.notes[address]?.key)) delete this.notes[address]; // said about the one before
  }

  send(cx, address, given = null) {
    if (given == null && this.notes[address]?.key !== "sending" && this.inputs.get(address)?.value().trim() && this.moved.delete(address)) { this.notes[address] = { key: "moved" }; return cx.notify(); }
    if (given == null && this.drawn[address]?.want === "message") return this.say(cx, address);
    super.send(cx, address, given);
  }

  // A plain message. Without --force hc refuses to type into a program that waits for a choice; --if stops it when a
  // working agent finished since the check here. A finished one gets no --if: hc knows "idle" but not "done".
  say(cx, address) {
    const field = this.inputs.get(address), text = field?.value() ?? "";
    if (!text.trim() || this.notes[address]?.key === "sending") return;
    const live = () => agents().find((a) => a.address === address);
    this.notes[address] = { key: demo() ? "demo" : live() ? "sending" : "gone" };
    cx.notify();
    if (this.notes[address].key !== "sending") return;
    cx.spawn(async (cx) => {
      const note = (key, detail = "") => { this.notes[address] = { key, detail }; cx.notify(); };
      const now = await this.tail(address), a = live(), from = Date.now();
      if (!a) return note("gone");
      if (!now) return note("failed", t("asks.unreadable"));
      if (a.status === "blocked" || now.menu) return note("changed");
      if (now.draft && !this.overDraft("rest", JSON.stringify([address, "message", text, now.draft]))) return note("draftAgain", now.draft.slice(0, 80));
      const r = await hc(["send", ...(a.status === "working" ? ["--if", "working"] : []), "--", address, text]).catch((e) => ({ code: -1, stderr: String(e?.message ?? e) }));
      if (r?.code !== 0) return note("failed", errText(r, t("pr.hcFailed")));
      field.set_value("");
      note(Date.now() - from > 3000 ? "late" : "sent");
    });
  }

  note(address) {
    const n = this.notes[address];
    return n ? div().text_size(12).text_color(n.key === "sent" ? P.green : n.key === "failed" ? P.red : P.yellow).child(t(`asks.note.${n.key}`, { detail: n.detail ?? "" })) : null;
  }

  // The buttons that answer, and the field.
  answers(c) {
    this.show(c.address, this.snap(c.address));
    const menu = this.menus[c.address], labels = this.above[c.address]?.cut ? [] : optionLabels(this.text[c.address] ?? [], menu), options = labels.every((o) => o.text) ? labels : [], q = c.kind === "rest" ? this.asked.get(c.address)?.q : null;
    const field = this.inputs.get(c.address), busy = this.notes[c.address]?.key === "sending", id = c.address;
    const pick = (name, label, act, tip) => div().id(`wait-${name}-${id}`).flex_none().max_w_full().px(9).py(3).border(1).border_color(P.line2).rounded(5).bg(P.panel).cursor_pointer()
      .hover((s) => s.border_color(P.accent)).when(Boolean(tip), (el) => el.tooltip(tip)).on_click(act).child(label);
    return v_flex().gap(6)
      .when(!busy && (options.length > 0 || Boolean(q?.yes)), (el) => el.child(h_flex().flex_wrap().gap(6)
        .children(options.slice(0, 6).map((o) => pick(`pick-${o.n}`, `${o.n}. ${o.text}`, (_e, cx) => this.send(cx, id, o.n), o.text)))
        .children(q?.yes ? [pick("yes", q.yes, (_e, cx) => this.send(cx, id, q.yes))] : [])))
      .when(Boolean(menu) && !options.length && !this.above[c.address]?.cut, (el) => el.child(muted(t("asks.menuHint"))))
      .when(!menu && Boolean(field), (el) => el.child(h_flex().gap(6)
        .child(div().flex_1().min_w(0).h(28).px(8).border(1).border_color(P.line2).rounded(5).bg(P.bg).child(Input.new(field).h_full().text_color(P.fg)))
        .child(pick("send", t("asks.send"), (_e, cx) => this.send(cx, id)))))
      .children([this.note(id)].filter(Boolean));
  }

  waitingCard(c, name, open) {
    const q = c.kind === "rest" ? this.asked.get(c.address)?.q : null;
    return v_flex().flex_none().gap(6).p(10).bg(P.panel).border(1).border_color(P.yellow).rounded(6)
      .child(h_flex().id(`wait-open-${c.address}`).gap(8).cursor_pointer().on_click(open).child(div().flex_1().min_w(0).child(strong(name))).child(div().flex_none().child(muted(c.waitMs < 60e3 ? t("map.now") : span(c.waitMs)))))
      .child(this.asking(c))
      .when(q?.count > 1, (el) => el.child(muted(t("map.many", { n: q.count }))))
      .child(this.answers(c));
  }
}
