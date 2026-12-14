// Popup "asks" (role asks): what every waiting agent asks, in one place. One card per top-level blocked
// agent, oldest wait first: program · space · role · wait, the cleaned tail of its terminal (`hc read`,
// on open and every 5 s while the window is visible), Go / Peek, and a reply field that sends exactly the
// typed text plus Enter (`hc send`). No model calls and no buttons that answer by themselves. Demo mode
// and `herdr-app check` draw fixtures and read or send nothing.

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
const PROMPT = /^\s*[❯>]\s*$/;
const FOOTER = /^\s*(?:\? for shortcuts|⏵⏵)|\b(?:esc to (?:cancel|interrupt)|shift\+tab|enter to select|ctrl\+[a-z] to)\b/i;

/** The question in a terminal tail: no ANSI, box drawing, `[hc]` notes, input box or footer; blank runs
 *  collapsed; the last `max` non-blank lines, common indent removed. */
export function cleanAsk(raw, max = 12) {
  let lines = String(raw ?? "").replace(ANSI, "").replace(/\r/g, "").split("\n")
    .filter((l) => !l.startsWith("[hc]"))
    .map((l) => l.replace(BOX, " ").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").trimEnd());
  // An empty input line near the bottom: it and the status lines under it are not the question.
  let p = lines.length - 1;
  while (p >= 0 && !PROMPT.test(lines[p])) p -= 1;
  if (p >= 0 && lines.slice(p + 1).filter((l) => l.trim()).length <= 4) lines = lines.slice(0, p);
  while (lines.length && (!lines[lines.length - 1].trim() || FOOTER.test(lines[lines.length - 1]))) lines.pop();
  lines = lines.filter((l, i) => l.trim() || (i > 0 && lines[i - 1].trim()));
  let start = lines.length;
  for (let n = 0; start > 0 && n < max;) { start -= 1; if (lines[start].trim()) n += 1; }
  lines = lines.slice(start);
  while (lines.length && !lines[0].trim()) lines.shift();
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
  return Number.isFinite(indent) && indent > 0 ? lines.map((l) => l.slice(indent)) : lines;
}

/** The org model's needs with how long each has waited, oldest first. */
export function askCards(needs, agentList, now = Date.now()) {
  const byAddress = new Map((agentList ?? []).map((a) => [a.address, a]));
  return (needs ?? []).map((n) => {
    const a = byAddress.get(n.address);
    return { ...n, waitMs: a?.status_wait_ms ?? (a?.since ? Math.max(0, now - a.since) : 0) };
  }).sort((a, b) => b.waitMs - a.waitMs);
}

/** Why a reply must not go out ("demo", "empty", "notBlocked"), or null when it may. */
export function sendBlock({ demo, text, status }) {
  if (demo) return "demo";
  if (!String(text ?? "").trim()) return "empty";
  if (status !== "blocked") return "notBlocked";
  return null;
}
// </pure>

let demoCards = null;

export function openAsks() {
  openOverlay({ mod: "hq", kind: "popup", width: 460, height: 520, props: { role: "asks" } });
}

export class Asks {
  init(p, cx) {
    this.p = props() ?? p ?? {};
    this.text = {};          // address -> cleaned lines; null when the read failed
    this.inputs = new Map(); // address -> InputState
    this.notes = {};         // address -> { key, detail? }
    this.reading = false;
    this.read(cx);
    cx.timer.every(5000, (cx) => this.read(cx));
  }

  close() { if (this.p.overlay) closeOverlay(this.p.overlay); }

  cards() {
    if (!demo()) return askCards(org().needs, orgSources().agents);
    // The fixtures' pane name is the role; no org model, which is too slow for `herdr-app check`'s budget.
    const all = FIXTURES["hq.demoOrg"].agents;
    return (demoCards ??= askCards(all.filter((a) => a.status === "blocked").map((a) => ({ address: a.address, space: a.space_name, role: a.pane_name, who: a.app })), all));
  }

  // Also makes each card's reply field: InputState cannot be created during render, so a card that appears
  // between reads gets its field with its first text.
  read(cx) {
    for (const c of this.cards()) this.input(c.address);
    if (demo()) { for (const [address, raw] of Object.entries(FIXTURES["hq.demoAsks"])) this.text[address] ??= cleanAsk(raw); return; }
    if (this.reading || window()?.visible === false) return;
    this.reading = true;
    cx.spawn(async (cx) => {
      try {
        for (const c of this.cards()) {
          const r = await hc(["read", c.address, "--lines", "40"]).catch(() => null);
          this.text[c.address] = r?.code === 0 ? cleanAsk(r.stdout) : null;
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

  // Sends the typed text and Enter, only if the agent is still blocked right now.
  send(cx, address) {
    if (this.notes[address]?.key === "sending") return;
    const s = this.inputs.get(address), text = s?.value() ?? "";
    const why = sendBlock({ demo: demo(), text, status: agents().find((a) => a.address === address)?.status });
    if (why === "empty") return;
    if (why) { this.notes[address] = { key: why }; cx.notify(); return; }
    this.notes[address] = { key: "sending" };
    cx.notify();
    cx.spawn(async (cx) => {
      // --force: hc refuses to type into a blocked program otherwise; `--` keeps a reply like "-1" a reply.
      const r = await hc(["send", "--force", "--", address, text]).catch((e) => ({ code: -1, stderr: String(e?.message ?? e) }));
      if (r?.code === 0) { s.set_value(""); this.notes[address] = { key: "sent" }; }
      else this.notes[address] = { key: "failed", detail: errText(r, t("pr.hcFailed")) };
      cx.notify();
    });
  }

  card(c, i, now) {
    const lines = this.text[c.address], n = this.notes[c.address], field = this.inputs.get(c.address);
    const tone = n?.key === "sent" ? P.green : n?.key === "failed" ? P.red : P.yellow;
    const body = lines === undefined ? [div().text_color(P.dim).child(t("asks.reading"))]
      : lines === null ? [div().text_color(P.red).child(t("asks.unreadable"))]
        : lines.length ? lines.map((l) => div().child(l || " ")) : [div().text_color(P.dim).child(t("asks.blank"))];
    return v_flex().flex_none().mx(10).my(6).border(1).border_color(P.line2).bg(P.bg)
      .child(h_flex().px(8).py(6).gap(8).items_center().border_b(1).border_color(P.line)
        .child(div().size(7).flex_none().bg(P.yellow))
        .child(div().flex_1().min_w(0).truncate().child(`${c.who} · ${c.space} · ${roleLabel(c.role, t)}`))
        .child(div().flex_none().text_size(10).text_color(P.yellow).child(t("asks.waiting", { age: ageText(now - c.waitMs) }))))
      .child(v_flex().px(8).py(6).text_size(11).text_color(P.mut).children(body))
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
