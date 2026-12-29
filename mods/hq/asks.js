// Popup "asks" (role asks): what every waiting agent asks, in one place. One card per top-level blocked
// agent, oldest wait first: program · space · role · wait, the cleaned tail of its terminal (`hc read`,
// on open and every 5 s while the window is visible), Go / Peek, and a reply field. A reply goes out only
// while the agent is still blocked on the question the card shows: to a numbered menu only an option number,
// pressed with `hc keys` (option 10 and up: arrows from the highlight; Enter only if the menu then highlights
// it); to a menu without numbers nothing (use Go); otherwise the typed text plus Enter (`hc send`), unless a
// person's draft shows in the agent's input box. No model calls and no buttons that answer by
// themselves. Demo mode and `herdr-app check` draw fixtures and read or send nothing.

import { div } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { props, hc, agents, run, window, openOverlay, closeOverlay } from "herdr";
import { P } from "./kit.js";
import { FIXTURES } from "./fixtures.js";
import { org, orgSources } from "./org.js";
import { show } from "./nav.js";
import { roleLabel } from "./agentmenu.js";
import { demo, errText, ageText, btn, frame, note } from "./gitpop.js";
import { t } from "./i18n/index.js";

// <pure>
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]/g;
const BOX = /[─-▟]/g;
const FOOTER = /^\s*(?:\? for shortcuts|⏵⏵)|\b(?:esc to (?:cancel|interrupt)|shift\+tab|enter to select|ctrl\+[a-z] to)\b/i;

/** The question in a terminal tail: no ANSI, box drawing, `[hc]` notes, input box or footer; blank runs
 *  collapsed; the last `max` non-blank lines, common indent removed. */
export function cleanAsk(raw, max = 12) {
  let src = screenLines(raw);
  // An empty input box and the status lines under it are not the question.
  const box = inputBox(src);
  if (box && box.text == null) src = src.slice(0, box.top);
  let lines = src.map((l) => l.replace(BOX, " ").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").trimEnd());
  while (lines.length && (!lines[lines.length - 1].trim() || FOOTER.test(lines[lines.length - 1]))) lines.pop();
  lines = lines.filter((l, i) => l.trim() || (i > 0 && lines[i - 1].trim()));
  let start = lines.length;
  for (let n = 0; start > 0 && n < max;) { start -= 1; if (lines[start].trim()) n += 1; }
  lines = lines.slice(start);
  while (lines.length && !lines[0].trim()) lines.shift();
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
  return Number.isFinite(indent) && indent > 0 ? lines.map((l) => l.slice(indent)) : lines;
}

/** The org model's needs with how long each has waited, oldest first. `seen` (address -> first time this
 *  popup saw it) stands in when an agent reports no `since` (older remote cores). */
export function askCards(needs, agentList, now = Date.now(), seen = null) {
  const byAddress = new Map((agentList ?? []).map((a) => [a.address, a]));
  return (needs ?? []).map((n) => {
    const a = byAddress.get(n.address), from = a?.since ?? seen?.get(n.address) ?? null;
    return { ...n, since: a?.since ?? null, waitMs: a?.status_wait_ms ?? (from ? Math.max(0, now - from) : 0) };
  }).sort((a, b) => b.waitMs - a.waitMs);
}

const OPTION = /^\s*(?:([❯>›])\s*)?(\d{1,2})[.)]\s+\S/;
/** A numbered choice menu in cleaned lines (Claude Code, Copilot CLI permission dialogs): the last run
 *  "1.", "2.", ... of at least two options, and the highlighted one. Null when there is none. */
export function choiceOptions(lines) {
  let run = null, best = null;
  for (const l of lines ?? []) {
    const m = OPTION.exec(l);
    if (!m) continue;
    const n = Number(m[2]);
    if (n === 1) run = { options: [], selected: null };
    else if (!run || n !== run.options.length + 1) { run = null; continue; }
    run.options.push(String(n));
    if (m[1]) run.selected = String(n);
    if (run.options.length >= 2) best = run;
  }
  return best;
}

// "blocked" while a question holds the agent, "rest" once it finished; a reply waits for the state its card shows.
export const stateOf = (status) => (status === "idle" || status === "done" ? "rest" : status);
/** Why a reply must not go out ("demo", "empty", "notBlocked"), or null when it may. */
export function sendBlock({ demo, text, status, want = "blocked" }) {
  if (demo) return "demo";
  if (!String(text ?? "").trim()) return "empty";
  if (stateOf(status) !== want) return "notBlocked";
  return null;
}

export const HINT = /enter to (?:select|confirm)|↑\s*\/?\s*↓|esc to cancel|[([]y\/n[)\]]/i;
const MARKED = /^(\s*)[❯›>]\s+\S/;
const indentOf = (l) => l.length - l.trimStart().length;
/** A select menu without numbers in a raw terminal tail: a footer hint (enter to select, ↑/↓, esc to cancel,
 *  (y/n)), Yes and No lines, or a highlighted line with a sibling option line right above or below it. */
export function looksLikeMenu(raw) {
  const lines = String(raw ?? "").replace(ANSI, "").replace(/\r/g, "").split("\n")
    .filter((l) => !l.startsWith("[hc]")).map((l) => l.replace(BOX, " ").trimEnd());
  if (lines.some((l) => HINT.test(l))) return true;
  const plain = lines.map((l) => l.replace(/^\s*[❯›>]?\s*/, "").toLowerCase());
  if (plain.some((l) => /^yes\b/.test(l)) && plain.some((l) => /^no\b/.test(l))) return true;
  return lines.some((l, i) => {
    const m = MARKED.exec(l);
    return Boolean(m) && [lines[i - 1], lines[i + 1]].some((s) => s?.trim() && [1, 2].includes(indentOf(s) - m[1].length));
  });
}

/** The menu a raw tail shows, judged on the whole tail (option 1 may have scrolled out of the card's lines):
 *  { numbered: true, options, selected }, { numbered: false } for a menu without numbers, or null. */
export function menuOf(raw) {
  if (raw == null) return null;
  const numbered = choiceOptions(cleanAsk(raw, Infinity));
  return numbered ? { numbered: true, ...numbered } : looksLikeMenu(raw) ? { numbered: false } : null;
}

/** How a reply goes out. Pasted text and Enter would confirm a menu's highlighted option (usually "Yes"), so
 *  a numbered menu takes only one of its numbers, as a key press ({ key }); a menu without numbers takes
 *  nothing here (answer it in the terminal). Free text ({ text }) only when no menu shows. Option 10 and up is
 *  no single key (`hc keys` refuses "10"): the highlight is moved there with arrows ({ key, press }), which
 *  needs a highlight to count from. */
export function replyPlan({ demo, text, status, menu, want }) {
  const why = sendBlock({ demo, text, status, want });
  if (why) return { block: why };
  if (!menu) return { text };
  if (!menu.numbered) return { block: "menu" };
  const n = String(text).trim();
  if (!menu.options.includes(n)) return { block: "choice", options: menu.options };
  if (n.length === 1) return { key: n };
  if (!menu.selected) return { block: "far" };
  const d = Number(n) - Number(menu.selected);
  return { key: n, press: Array(Math.abs(d)).fill(d > 0 ? "down" : "up") };
}

// What an empty input box shows in grey (hc read drops the colour): Claude Code's `Try "…"` and Codex's own line.
const PLACEHOLDER = /^(?:Try ".*"|Ask Codex to do anything)$/;
/** Text a person left in the agent's input box, or null: Claude Code's `❯`/`>` line right under a ruled line, or
 *  Codex's `›` line (no rule above it), near the bottom. `hc send` holds a reply while such a draft is unsent, up to
 *  a minute, and hc shows no draft state, so this screen is the only sign of it.
 *  shortcut: the Codex form is taken from its binary's placeholder text, not a live screen (no Codex plan here);
 *  check it on a real Codex screen when one is available. */
export function draftOf(raw) {
  const text = inputBox(screenLines(raw))?.text;
  return !text || PLACEHOLDER.test(text.trim()) ? null : text;
}
export const screenLines = (raw) => String(raw ?? "").replace(ANSI, "").replace(/\r/g, "").split("\n").filter((l) => !l.startsWith("[hc]"));
const ruleAt = (l) => Boolean(l?.trim()) && !l.replace(BOX, "").trim();
// The box's upper rule can carry the session's name: "──────── Ops ─".
const topRule = (l) => ruleAt(l) || /^\s*[─━╭].*[─━╮]\s*$/.test(l ?? "");
/** The agent's input box in screenLines(): { top: its first line, text: what stands in it or null }, or null. Between two
 *  rules it is the box whatever status lines and helpers are listed below; without the lower rule only near the end. */
export function inputBox(src) {
  for (let i = src.length - 1; i > 0; i -= 1) {
    const m = /^\s*([❯>›])(?:\s+(\S.*))?$/.exec(src[i].replace(BOX, " ").trimEnd()), ruled = topRule(src[i - 1]);
    if (!m || !(ruled || (m[1] === "›" && m[2]))) continue;
    const below = src.slice(i + 1), close = ruled ? below.findIndex(ruleAt) : -1;
    if (below.slice(close + 1).filter((l) => l.trim()).length <= (close < 0 ? 4 : 30)) return { top: ruled ? i - 1 : i, text: m[2] ?? null };
  }
  return null;
}

const FIRST = /^\s*(?:[❯>›]\s*)?1[.)]\s+\S/, SOLID = /^[─━╭┌].*[─━]{6}/; // a rule inside the question is indented or dashed
/** What stands above a numbered menu: { lines, cut }, from the rule its dialog starts with. cut: it is not certain that `lines` hold the whole question (no rule, too long, or no highlighted option, so
 *  perhaps only a list in an answer): nothing may be answered from them alone. */
export function aboveMenu(raw, menu, max = 12) {
  const src = screenLines(raw), first = src.findLastIndex((l) => FIRST.test(l.replace(BOX, " ")));
  const above = src.slice(0, Math.max(0, first)), rule = above.findLastIndex((l) => SOLID.test(l));
  const lines = above.slice(rule + 1).map((l) => l.replace(BOX, " ").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").trim()).filter(Boolean);
  return { lines: lines.slice(-max), cut: first < 0 || rule < 0 || !menu.selected || lines.length < 2 || lines.length > max };
}

// The same menu with the same highlight: what the user saw is what a key press or an arrow count starts from.
export const sameMenu = (a, b) => (a?.numbered ?? null) === (b?.numbered ?? null) && String(a?.options) === String(b?.options) && (a?.selected ?? null) === (b?.selected ?? null);

// Lines without a menu's highlight marker, so moving the highlight is not a different question.
export const unmark = (lines) => Array.isArray(lines) ? lines.map((l) => l.replace(/^\s*[❯>›]?\s*/, "")) : lines;
export const sameLines = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((l, i) => l === b[i]);
// </pure>

const TAIL = 40; // every line read: a shorter text would hide option 1 or the command above it
const readTail = (raw) => ({ raw, lines: cleanAsk(raw, TAIL), menu: menuOf(raw), draft: draftOf(raw) });
let demoCards = null;

export function openAsks() {
  openOverlay({ mod: "hq", kind: "popup", width: 460, height: 520, props: { role: "asks" } });
}

export class Asks {
  init(p, cx) {
    this.p = props() ?? p ?? {};
    this.text = {};          // address -> cleaned lines; null when the read failed
    this.menus = {};         // address -> menuOf(that read's whole tail)
    this.inputs = new Map(); // address -> InputState
    this.notes = {};         // address -> { key, detail? }
    this.since = {};         // address -> the agent's `since` when its text was read
    this.seen = new Map();   // address -> first read here, the wait for agents without `since`
    this.drawn = {};         // address -> snap() at the last draw: what the person answers
    this.reading = false;
    this.read(cx);
    cx.timer.every(5000, (cx) => this.read(cx));
  }

  wants() { return "blocked"; } // the state a card's agent must still be in when a reply goes out
  overDraft() { return false; } // whether a reply may go out although the input box shows text
  close() { if (this.p.overlay) closeOverlay(this.p.overlay); }

  cards() {
    if (!demo()) return askCards(org().needs, orgSources().agents, Date.now(), this.seen);
    // The fixtures' pane name is the role; no org model, which is too slow for `herdr-app check`'s budget.
    const all = FIXTURES["hq.demoOrg"].agents;
    return (demoCards ??= askCards(all.filter((a) => a.status === "blocked").map((a) => ({ address: a.address, space: a.space_name, role: a.pane_name, who: a.app })), all));
  }

  // Also makes each card's reply field: InputState cannot be created during render, so a card that appears
  // between reads gets its field with its first text.
  read(cx) {
    for (const c of this.cards()) { this.input(c.address); if (!this.seen.has(c.address)) this.seen.set(c.address, Date.now()); }
    if (demo()) {
      for (const [address, raw] of Object.entries(FIXTURES["hq.demoAsks"])) if (!(address in this.text)) this.keep(address, readTail(raw));
      return;
    }
    if (this.reading || window()?.visible === false) return;
    this.reading = true;
    cx.spawn(async (cx) => {
      try {
        for (const c of this.cards()) {
          if (this.notes[c.address]?.key === "sending") continue; // send() reads and decides on its own
          const read = await this.tail(c.address);
          // Blocked again since the last read (a new `since`): the old note and text belong to the old question.
          if (c.address in this.since && this.since[c.address] !== c.since) delete this.notes[c.address];
          this.since[c.address] = c.since;
          this.keep(c.address, read);
        }
      } finally { this.reading = false; cx.notify(); }
    });
  }

  input(address) {
    let s = this.inputs.get(address);
    if (!s) {
      s = InputState.new({ placeholder: t("asks.reply") });
      s.on("submit", (_e, cx) => this.send(cx, address));
      this.inputs.set(address, s);
    }
    return s;
  }

  // One read: the card's lines and the menu judged on the whole tail; null when the read failed.
  async tail(address) {
    const r = await hc(["read", address, "--lines", String(TAIL)]).catch(() => null);
    return r?.code === 0 ? readTail(r.stdout) : null;
  }

  keep(address, read) { this.text[address] = read?.lines ?? null; this.menus[address] = read?.menu ?? null; }

  // What a card shows. A read can bring a new question before the next draw; a press then still means the drawn one.
  snap(address) { return { lines: this.text[address], menu: this.menus[address], since: this.since[address] ?? null, want: this.wants(address) }; }

  // Answers only the question the card shows, only while the agent is still blocked on it. A menu gets an
  // option number as a key press; anything else is refused there (see replyPlan).
  // `given` is a button's answer; without it the reply field is sent, and only then emptied.
  send(cx, address, given = null) {
    if (this.notes[address]?.key === "sending") return;
    const s = this.inputs.get(address), text = given ?? s?.value() ?? "", drawn = this.drawn[address] ?? this.snap(address), want = drawn.want;
    const clear = () => { if (given == null) s?.set_value(""); };
    const live = () => agents().find((a) => a.address === address);
    const plan = replyPlan({ demo: demo(), text, status: live()?.status, want, menu: drawn.menu });
    if (plan.block === "empty") return;
    if (plan.block) { this.notes[address] = { key: plan.block, detail: (plan.options ?? []).join(", ") }; cx.notify(); return; }
    const { lines: shown, menu: shownMenu, since } = drawn;
    this.notes[address] = { key: "sending" };
    cx.notify();
    cx.spawn(async (cx) => {
      const note = (key, detail = "") => { this.notes[address] = { key, detail }; cx.notify(); };
      const failed = (r) => note("failed", errText(r, t("pr.hcFailed")));
      const caught = (e) => ({ code: -1, stderr: String(e?.message ?? e) });
      // Same agent, same question: the screen must still show what the card showed.
      const unchanged = (lines, a) => stateOf(a?.status) === want && (a.since ?? null) === since && sameLines(unmark(lines), unmark(shown));
      const now = await this.tail(address), a = live();
      if (stateOf(a?.status) !== want) return note("notBlocked");
      if (!unchanged(now?.lines, a)) { this.keep(address, now); this.since[address] = a.since ?? null; return note("changed"); }
      // The menu judged on this fresh read: free text never goes into a menu, even one the card missed.
      if (plan.text != null && now.menu) { this.keep(address, now); return note(now.menu.numbered ? "choice" : "menu", (now.menu.options ?? []).join(", ")); }
      if (plan.text != null && now.draft && !this.overDraft(want, JSON.stringify([address, since, text, now.draft]))) { this.keep(address, now); return note(want === "rest" ? "draftAgain" : "draft", now.draft.slice(0, 80)); }
      // A moved highlight is a different screen too: the key (or the arrow count) was chosen against the old one.
      // shortcut: one hc round trip between this read and the key stays unchecked; hc has no compare-and-press.
      if (plan.key && !sameMenu(now.menu, shownMenu)) { this.keep(address, now); return note("changed"); }
      const pressed = plan.press?.length ? `${plan.press[0] === "up" ? "↑" : "↓"}×${plan.press.length}` : plan.key;
      if (plan.key) {
        // A key press: no paste and no Enter, and no wait for a draft. Already on the option: nothing to press.
        const r = plan.press && !plan.press.length ? { code: 0 } : await hc(["keys", "--", address, ...(plan.press ?? [plan.key])]).catch(caught);
        if (r?.code !== 0) return failed(r);
        // Claude Code picks the option on the digit; Copilot CLI only moves the highlight there. Enter only
        // when the same menu still shows with that option highlighted.
        await cx.sleep(700);
        const after = await this.tail(address), same = unchanged(after?.lines, live());
        if (after?.menu?.selected === plan.key && same) {
          const e = await hc(["keys", "--", address, "enter"]).catch(caught);
          if (e?.code !== 0) return failed(e);
        } else {
          // Not confirmed here. Only a menu that closed on the key counts as answered.
          clear();
          if (same) return note("pressed", pressed);
          if (after && !after.menu) return note("sent");
          return note("check", pressed);
        }
      } else {
        // --force: hc refuses to type into a blocked program otherwise; `--` keeps a reply like "-1" a reply.
        // hc waits (draft_wait, no per-call switch) while a person's draft sits in that terminal. A visible draft
        // was refused above; for one the screen did not show, say so when the send was slow.
        const started = Date.now();
        const r = await hc(["send", ...(want === "blocked" ? ["--force"] : []), "--", address, text]).catch(caught);
        if (r?.code !== 0) return failed(r);
        if (Date.now() - started > 3000) { clear(); return note("late"); }
      }
      clear();
      note("sent");
    });
  }

  card(c, i, now) {
    this.drawn[c.address] = this.snap(c.address);
    const lines = this.text[c.address], n = this.notes[c.address], field = this.inputs.get(c.address);
    const tone = n?.key === "sent" ? P.green : n?.key === "failed" ? P.red : P.yellow, menu = this.menus[c.address];
    const hint = !menu ? null : menu.numbered ? t("asks.choiceHint", { options: menu.options.join(", ") }) : t("asks.menuHint");
    const body = lines === undefined ? [div().text_color(P.dim).child(t("asks.reading"))]
      : lines === null ? [div().text_color(P.red).child(t("asks.unreadable"))]
        : lines.length ? lines.map((l) => div().child(l || " ")) : [div().text_color(P.dim).child(t("asks.blank"))];
    return v_flex().flex_none().mx(10).my(6).border(1).border_color(P.line2).bg(P.bg)
      .child(h_flex().px(8).py(6).gap(8).items_center().border_b(1).border_color(P.line)
        .child(div().size(7).flex_none().bg(P.yellow))
        .child(div().flex_1().min_w(0).truncate().child(`${c.who} · ${c.space} · ${roleLabel(c.role, t)}`))
        .child(div().flex_none().text_size(10).text_color(P.yellow).child(t("asks.waiting", { age: ageText(now - c.waitMs) }))))
      .child(v_flex().px(8).py(6).text_size(11).text_color(P.mut).children(body))
      .when(Boolean(hint), (el) => el.child(div().px(8).pb(4).text_size(10).text_color(P.dim).child(hint)))
      .when(Boolean(n), (el) => el.child(note(t(`asks.note.${n.key}`, { detail: n.detail ?? "" }), tone)))
      .child(h_flex().px(8).py(6).gap(6).items_center().border_t(1).border_color(P.line)
        .child(div().flex_1().min_w(0).h(24).px(6).border(1).border_color(P.line2)
          .when(Boolean(field), (el) => el.child(Input.new(field).h_full().text_size(11).text_color(P.fg))))
        .child(btn(`asks-send-${i}`, t("asks.send"), (cx) => this.send(cx, c.address), { primary: true, disabled: !field }))
        .child(btn(`asks-go-${i}`, t("asks.go"), () => { if (demo()) return; show("workview"); run("agent.focus", { terminal: c.address }); this.close(); }))
        .child(btn(`asks-peek-${i}`, t("floor.peek"), () => { if (!demo()) run("terminal.peek", { terminal: c.address }); })));
  }

  render() {
    const cards = this.cards(), now = Date.now();
    return frame(t("asks.title", { n: cards.length }), null,
      cards.length
        ? v_flex().id("asks-list").flex_1().min_h(0).overflow_y_scrollbar().children(cards.map((c, i) => this.card(c, i, now)))
        : div().flex_none().px(10).py(12).text_color(P.dim).child(t("asks.none")));
  }
}
