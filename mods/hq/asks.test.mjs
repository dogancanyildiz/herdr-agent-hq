// The asks popup: the terminal-tail cleaner, the reply guard, and the status-bar pill that opens it,
// with Herdr and gpui replaced by recording doubles (test-stubs/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { cleanAsk, askCards, sendBlock, choiceOptions, looksLikeMenu, menuOf, replyPlan, draftOf, Asks } = await import("./asks.js");
const { Status } = await import("./chrome.js");
const { FIXTURES } = await import("./fixtures.js");
const { walk } = await import("./test-stubs/gpui.mjs");

const cx = () => ({ notify() {}, stop_propagation() {}, timer: { every() {}, after() {} }, spawn(fn) { return fn(this); }, sleep: async () => {} });
const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r)); };
const byId = (tree, id) => [...walk(tree)].find((n) => n.props.id === id);
const sends = () => H.calls.filter((c) => c[0] === "hc" && c[1][0] === "send");
const noBlankRuns = (lines) => lines.every((l, i) => l.trim() || (i > 0 && lines[i - 1].trim()));

test("cleanAsk keeps a Claude permission dialog's question and options, without ANSI, box lines or footer", () => {
  const raw = cleanAsk(FIXTURES["hq.demoAsks"]["demo:claude-code:demo-mobile-app"]);
  const text = raw.join("\n"), lines = raw.map((l) => l.trim());
  assert.equal(raw[0], "⏺ Bash(npm install --save-dev detox)");
  assert.ok(lines.includes("Do you want to proceed?"));
  assert.ok(lines.includes("❯ 1. Yes"), "the selected option keeps its marker");
  assert.ok(lines.some((l) => l.startsWith("3. No, and tell Claude")));
  assert.doesNotMatch(text, /\x1b|[╭╮╰╯│─]/);
  assert.doesNotMatch(text, /Esc to cancel/);
  assert.ok(lines.length <= 12 + 2);
});

test("cleanAsk drops Claude's empty input line and the status lines under it, and collapses blank runs", () => {
  const lines = cleanAsk(FIXTURES["hq.demoAsks"]["demo:cursor:demo-web-shop"]);
  assert.equal(lines.at(-1), "or keep both pages until the next release?");
  assert.ok(!lines.some((l) => /❯|auto-accept/.test(l)));
  assert.ok(noBlankRuns(lines));
  assert.equal(lines[0], "I found two checkout flows: the old /cart/pay page and the new /checkout wizard.");
});

test("cleanAsk drops a Copilot footer, hc's notes, and keeps only the last 12 meaningful lines", () => {
  const copilot = cleanAsk(FIXTURES["hq.demoAsks"]["demo:copilot:demo-brand-kit"]);
  assert.equal(copilot.at(-1), "  3. No, and tell Copilot what to do differently (Esc)");
  assert.ok(copilot.includes("  Allow Copilot to run this command?"));
  const long = Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n") + "\n\n[hc] only its screen: it is working\n";
  const kept = cleanAsk(long);
  assert.equal(kept.length, 12);
  assert.equal(kept[0], "line 18");
  assert.equal(kept.at(-1), "line 29");
  assert.deepEqual(cleanAsk(""), []);
  assert.deepEqual(cleanAsk("\x1b[2J\x1b]0;title\x07  hello\r\n  world  \n"), ["hello", "world"]);
});

test("askCards puts the oldest wait first and reads the wait from `since` when no fixture wait is given", () => {
  const needs = [{ address: "a" }, { address: "b" }, { address: "c" }];
  const cards = askCards(needs, [{ address: "a", since: 9_000 }, { address: "b", status_wait_ms: 5_000 }, { address: "c" }], 10_000);
  assert.deepEqual(cards.map((c) => [c.address, c.waitMs]), [["b", 5_000], ["a", 1_000], ["c", 0]]);
});

test("sendBlock: demo, empty and not-blocked replies never go out", () => {
  assert.equal(sendBlock({ demo: true, text: "1", status: "blocked" }), "demo");
  assert.equal(sendBlock({ demo: false, text: "  ", status: "blocked" }), "empty");
  assert.equal(sendBlock({ demo: false, text: "1", status: "working" }), "notBlocked");
  assert.equal(sendBlock({ demo: false, text: "1", status: undefined }), "notBlocked");
  assert.equal(sendBlock({ demo: false, text: "1", status: "blocked" }), null);
});

// `screen` is what `hc read` returns: a string, or a function of how many reads came before.
async function popup({ demo = false, status = "blocked", reply = "2", screen = "", others = [] } = {}) {
  H.checking = false; H.calls = []; H.props = { role: "asks", overlay: "ov" }; H.window = null;
  H.shared = demo ? { "hq.demo": true } : {};
  const address = demo ? "demo:claude-code:demo-mobile-app" : "pi/t3";
  let reads = 0;
  H.hc = (args) => args[0] === "read" ? { code: 0, stdout: typeof screen === "function" ? screen(reads++) : screen } : null;
  // In demo the live list also says "blocked", so only the demo guard stands between the reply and a send.
  H.agents = [...others, { address, app: "claude-code", space_name: "acme", status, since: Date.now() - 60_000 }];
  H.terminals = H.agents.map((a) => ({ address: a.address, parent: null, labels: {} }));
  const v = new Asks(); v.init({}, cx());
  let value = reply;
  v.inputs.set(address, { value: () => value, set_value: (s) => { value = s; }, on() {} });
  await flush(); // the first read lands, as it does before anyone can type
  return { v, address, value: () => value };
}

test("Send types exactly the reply and Enter into a still-blocked agent, then clears the field", async () => {
  const { v, address, value } = await popup({ reply: "-1 and run the tests" });
  assert.ok(H.calls.some((c) => c[0] === "hc" && c[1].join(" ") === "read pi/t3 --lines 40"), "the tail was read on open");
  byId(v.render(cx()), "asks-send-0").handlers.on_click[0]({}, cx());
  await flush();
  assert.deepEqual(sends().map((c) => c[1]), [["send", "--force", "--", address, "-1 and run the tests"]]);
  assert.equal(value(), "");
  assert.equal(v.notes[address].key, "sent");
});

test("Send does nothing when the agent is no longer blocked, and says so on the card", async () => {
  const { v, address } = await popup({ status: "working" });
  v.send(cx(), address);
  await flush();
  assert.equal(sends().length, 0);
  assert.equal(v.notes[address].key, "notBlocked");
});

test("Send does nothing for an empty reply", async () => {
  const { v, address } = await popup({ reply: "" });
  v.send(cx(), address);
  await flush();
  assert.equal(sends().length, 0);
  assert.equal(v.notes[address], undefined);
});

test("demo mode draws the fixture cards, reads nothing and sends nothing", async () => {
  const { v, address } = await popup({ demo: true });
  const tree = v.render(cx());
  assert.equal(v.cards().length, 3);
  assert.equal(v.cards()[0].address, address, "the longest wait comes first");
  assert.ok(byId(tree, "asks-send-2"));
  v.send(cx(), address);
  await flush();
  assert.equal(H.calls.filter((c) => c[0] === "hc").length, 0);
  assert.equal(v.notes[address].key, "demo");
});

// A real Claude Code permission dialog as `hc read` gave it (trimmed widths), and the screen after an answer.
const CLAUDE_MENU = [
  "⏺ Creating hq-verify-ran file and echo marker",
  "  ⎿  $ touch hq-verify-ran && echo hq-verify",
  "────────────────────────────────────────",
  " Bash command",
  " touch hq-verify-ran && echo hq-verify",
  " Do you want to proceed?",
  " ❯ 1. Yes",
  "   2. Yes, and always allow access to asks-verify from this project",
  "   3. Yes, and switch to auto mode · auto mode handles these prompts for you",
  "   4. No",
  " tab to amend · ctrl+x r to report unwanted prompt · esc to cancel",
  "[hc] only its screen: it is blocked; history is not scrolled in this state",
].join("\n");
const highlighted = (n) => CLAUDE_MENU.replace(" ❯ 1. Yes", "   1. Yes").replace(`   ${n}. `, ` ❯ ${n}. `);
const AFTER = "  Did not run 1 call\n  ⎿  Interrupted · What should Claude do instead?\n";
const keyCalls = () => H.calls.filter((c) => c[0] === "hc" && c[1][0] === "keys").map((c) => c[1]);

test("choiceOptions finds a numbered menu and its highlight, and nothing in plain text", () => {
  assert.deepEqual(choiceOptions(cleanAsk(CLAUDE_MENU)), { options: ["1", "2", "3", "4"], selected: "1" });
  const copilot = FIXTURES["hq.demoAsks"]["demo:copilot:demo-brand-kit"];
  assert.deepEqual(choiceOptions(cleanAsk(copilot)), { options: ["1", "2", "3"], selected: "1" });
  assert.deepEqual(choiceOptions(cleanAsk(copilot.replace("❯", " "))), { options: ["1", "2", "3"], selected: null });
  assert.deepEqual(choiceOptions(cleanAsk(highlighted(3))).selected, "3");
  assert.equal(choiceOptions(cleanAsk(FIXTURES["hq.demoAsks"]["demo:cursor:demo-web-shop"])), null);
  assert.equal(choiceOptions(["1. only one"]), null);
  assert.equal(choiceOptions(["2. Yes", "3. No"]), null, "a run must start at 1");
  assert.equal(choiceOptions(null), null);
});

test("replyPlan: a menu takes only one of its numbers, as a key; free text goes out only without a menu", () => {
  const menu = menuOf(CLAUDE_MENU);
  assert.deepEqual(replyPlan({ demo: false, text: " 4 ", status: "blocked", menu }), { key: "4" });
  assert.deepEqual(replyPlan({ demo: false, text: "no", status: "blocked", menu }), { block: "choice", options: ["1", "2", "3", "4"] });
  assert.deepEqual(replyPlan({ demo: false, text: "9", status: "blocked", menu }).block, "choice");
  assert.deepEqual(replyPlan({ demo: false, text: "no", status: "blocked", menu: menuOf("Which page?") }), { text: "no" });
  assert.deepEqual(replyPlan({ demo: false, text: "no", status: "blocked", menu: menuOf(UNNUMBERED) }), { block: "menu" });
  assert.deepEqual(replyPlan({ demo: false, text: "1", status: "blocked", menu: menuOf(UNNUMBERED) }), { block: "menu" });
  assert.deepEqual(replyPlan({ demo: false, text: "4", status: "working", menu }), { block: "notBlocked" });
});

// A select menu without numbers, and a long numbered menu whose option 1 is above the card's 12 lines.
const UNNUMBERED = "Allow the edit to src/app.ts?\n\n ❯ Allow once\n   Allow for this session\n   Deny\n";
const LONG_MENU = ["Pick how to proceed:", ...[1, 2, 3, 4].flatMap((n) => [` ${n === 1 ? "❯" : " "} ${n}. Option ${n}`, "     first detail", "     second detail", "     third detail"])].join("\n");

test("looksLikeMenu sees menus without numbers, and not plain questions or Claude's input box", () => {
  assert.ok(looksLikeMenu(UNNUMBERED), "highlight with sibling options");
  assert.ok(looksLikeMenu("Delete the branch?\n↑/↓ to navigate · Enter to select"), "footer hint");
  assert.ok(looksLikeMenu("Overwrite config.json? (y/N)"), "(y/n)");
  assert.ok(looksLikeMenu("Continue?\n  Yes\n  No\n"), "Yes / No lines");
  assert.ok(looksLikeMenu("Proceed?\n Esc to cancel"), "esc to cancel");
  assert.ok(!looksLikeMenu("Should I keep both pages until the next release?"));
  assert.ok(!looksLikeMenu("Reply to the quote below?\n>\nkeep this line"), "a lone > is not a highlight");
  assert.ok(!looksLikeMenu("Which page?\n────────\n❯ my draft\n────────\n  ? for shortcuts"), "the input box with a draft");
  assert.ok(!looksLikeMenu(AFTER));
});

test("menuOf judges the whole tail: a numbered menu whose option 1 left the card's lines is still a menu", () => {
  assert.equal(choiceOptions(cleanAsk(LONG_MENU)), null, "the card's 12 lines do not show option 1");
  assert.deepEqual(menuOf(LONG_MENU), { numbered: true, options: ["1", "2", "3", "4"], selected: "1" });
  assert.deepEqual(menuOf(UNNUMBERED), { numbered: false });
  assert.equal(menuOf("Which page?"), null);
  assert.equal(menuOf(null), null);
});

test("a menu without numbers takes no reply at all: answer it in the terminal", async () => {
  const { v, address } = await popup({ screen: UNNUMBERED, reply: "Deny" });
  v.send(cx(), address);
  await flush();
  assert.equal(sends().length + keyCalls().length, 0);
  assert.equal(v.notes[address].key, "menu");
});

test("free text is refused when the fresh read before sending shows a menu the card did not", async () => {
  const { v, address } = await popup({ screen: (n) => (n < 1 ? "Which page?" : "Which page?\n↑/↓ to navigate · enter to select"), reply: "the first" });
  v.send(cx(), address);
  await flush();
  assert.equal(sends().length + keyCalls().length, 0);
  assert.equal(v.notes[address].key, "menu");
});

test("no Enter when the menu still highlights another option after the digit (slow Claude): says it is still open", async () => {
  const { v, address } = await popup({ screen: CLAUDE_MENU, reply: "4" });
  v.send(cx(), address);
  await flush();
  assert.deepEqual(keyCalls(), [["keys", "--", address, "4"]]);
  assert.equal(v.notes[address].key, "pressed");
});

test("no Enter when the highlight moved but the menu itself changed: says to check the terminal", async () => {
  const redrawn = highlighted(3).replace("touch hq-verify-ran", "rm -rf build");
  const { v, address } = await popup({ screen: (n) => (n < 2 ? CLAUDE_MENU : redrawn), reply: "3" });
  v.send(cx(), address);
  await flush();
  assert.deepEqual(keyCalls(), [["keys", "--", address, "3"]]);
  assert.equal(v.notes[address].key, "check");
});

test("choice mode refuses free text: nothing is pasted or pressed", async () => {
  const { v, address } = await popup({ screen: CLAUDE_MENU, reply: "no" });
  v.send(cx(), address);
  await flush();
  assert.equal(sends().length + keyCalls().length, 0);
  assert.equal(v.notes[address].key, "choice");
});

test("choice mode presses the digit as a key, no paste and no Enter, when the menu answers on the digit (Claude)", async () => {
  const { v, address, value } = await popup({ screen: (n) => (n < 2 ? CLAUDE_MENU : AFTER), reply: "4" });
  v.send(cx(), address);
  await flush();
  assert.deepEqual(keyCalls(), [["keys", "--", address, "4"]]);
  assert.equal(sends().length, 0);
  assert.equal(v.notes[address].key, "sent");
  assert.equal(value(), "");
});

test("choice mode adds Enter only when the same menu now highlights that option (Copilot)", async () => {
  const { v, address } = await popup({ screen: (n) => (n < 2 ? CLAUDE_MENU : highlighted(3)), reply: "3" });
  v.send(cx(), address);
  await flush();
  assert.deepEqual(keyCalls(), [["keys", "--", address, "3"], ["keys", "--", address, "enter"]]);
});

test("Send refuses when the screen no longer shows the question the card showed, and refreshes the card", async () => {
  const other = CLAUDE_MENU.replace("touch hq-verify-ran", "rm -rf build");
  const { v, address } = await popup({ screen: (n) => (n < 1 ? CLAUDE_MENU : other), reply: "1" });
  v.send(cx(), address);
  await flush();
  assert.equal(sends().length + keyCalls().length, 0);
  assert.equal(v.notes[address].key, "changed");
  assert.ok(v.text[address].some((l) => l.includes("rm -rf build")), "the card now shows the new question");
});

test("Send refuses when the highlight moved since the card's read: same text, another selection", async () => {
  const { v, address } = await popup({ screen: (n) => (n < 1 ? CLAUDE_MENU : highlighted(2)), reply: "4" });
  v.send(cx(), address);
  await flush();
  assert.equal(sends().length + keyCalls().length, 0);
  assert.equal(v.notes[address].key, "changed");
});

// A 12-option arrow menu like the fake one checked live (`hc keys -- t 10` is refused: "unknown key").
const BIG = (sel) => ["Pick an option:", ...Array.from({ length: 12 }, (_, i) => ` ${i + 1 === sel ? "❯" : " "} ${i + 1}. Option ${i + 1}`), " ↑/↓ to navigate · enter to select"].join("\n");
const downs = (n) => Array(n).fill("down");

test("replyPlan: option 10 and up moves the highlight with arrows from the current one, or is refused without one", () => {
  const plan = (text, sel) => replyPlan({ demo: false, text, status: "blocked", menu: menuOf(BIG(sel)) });
  assert.deepEqual(plan("11", 1), { key: "11", press: downs(10) });
  assert.deepEqual(plan("10", 12), { key: "10", press: ["up", "up"] });
  assert.deepEqual(plan("10", 10), { key: "10", press: [] });
  assert.deepEqual(plan("3", 1), { key: "3" }, "one digit stays a key press");
  assert.deepEqual(plan("11", 0), { block: "far" });
});

test("option 11 of 12: arrows, then Enter only once the screen shows 11 selected", async () => {
  const { v, address } = await popup({ screen: (n) => (n < 2 ? BIG(1) : BIG(11)), reply: "11" });
  v.send(cx(), address);
  await flush();
  assert.deepEqual(keyCalls(), [["keys", "--", address, ...downs(10)], ["keys", "--", address, "enter"]]);
  assert.equal(v.notes[address].key, "sent");
});

test("option 11 of 12: no Enter when the highlight did not land on 11", async () => {
  const { v, address } = await popup({ screen: (n) => (n < 2 ? BIG(1) : BIG(9)), reply: "11" });
  v.send(cx(), address);
  await flush();
  assert.deepEqual(keyCalls(), [["keys", "--", address, ...downs(10)]]);
  assert.deepEqual(v.notes[address], { key: "pressed", detail: "↓×10" });
});

test("option 10 of 12 already highlighted: no arrow, only the Enter", async () => {
  const { v, address } = await popup({ screen: BIG(10), reply: "10" });
  v.send(cx(), address);
  await flush();
  assert.deepEqual(keyCalls(), [["keys", "--", address, "enter"]]);
});

test("option 11 of 12 without a highlight: nothing is pressed", async () => {
  const { v, address } = await popup({ screen: BIG(0), reply: "11" });
  v.send(cx(), address);
  await flush();
  assert.equal(sends().length + keyCalls().length, 0);
  assert.equal(v.notes[address].key, "far");
});

const DRAFT = "Which page?\n────────\n❯ my half-typed note\n────────\n  ? for shortcuts";

test("draftOf finds text left in the ruled input box, and nothing in an empty box or a question", () => {
  assert.equal(draftOf(DRAFT), "my half-typed note");
  assert.equal(draftOf(FIXTURES["hq.demoAsks"]["demo:cursor:demo-web-shop"]), null, "Claude's empty input box");
  assert.equal(draftOf("Reply to the quote below?\n> keep this\nend"), null, "a quote without a rule above");
  assert.equal(draftOf("────────\n> quoted under a rule\none\ntwo\nthree\nfour\nfive"), null, "too far from the bottom for the input box");
  assert.equal(draftOf(CLAUDE_MENU), null);
  assert.equal(draftOf(null), null);
  const rule = "─".repeat(40);
  assert.equal(draftOf(`${rule}\n❯ Try "create a util logging.py that…"\n${rule}\n  Haiku 5.5 · 0% context`), null, "Claude's grey suggestion");
  assert.equal(draftOf(`${rule}\n❯ Try this instead\n${rule}`), "Try this instead", "typed text that starts like it");
  assert.equal(draftOf("Which file?\n\n› fix the login bug\n\n  ⏎ send   ⌃J newline   ⌃C quit"), "fix the login bug", "Codex draft, no rule");
  assert.equal(draftOf("Which file?\n\n› Ask Codex to do anything\n\n  ⏎ send   ⌃J newline   ⌃C quit"), null, "Codex's empty box");
  assert.equal(draftOf("Which?\n› 1. Yes\n  2. No\none\ntwo\nthree\nfour\nfive"), null, "a highlight far from the bottom");
});

test("free text is refused while a person's draft shows in the input box: hc send would wait on it", async () => {
  const { v, address } = await popup({ screen: DRAFT, reply: "the new one" });
  v.send(cx(), address);
  await flush();
  assert.equal(sends().length + keyCalls().length, 0);
  assert.equal(v.notes[address].key, "draft");
});

test("Send refuses when the agent blocked again (a new since) on identical text", async () => {
  const { v, address } = await popup({ screen: CLAUDE_MENU, reply: "1" });
  H.agents.at(-1).since += 5_000;
  v.send(cx(), address);
  await flush();
  assert.equal(sends().length + keyCalls().length, 0);
  assert.equal(v.notes[address].key, "changed");
});

test("Send checks the status of this card's agent, not another blocked one", async () => {
  const { v, address } = await popup({ status: "working", others: [{ address: "pi/t9", app: "codex", space_name: "x", status: "blocked", since: 1 }] });
  v.send(cx(), address);
  await flush();
  assert.equal(sends().length, 0);
  assert.equal(v.notes[address].key, "notBlocked");
});

test("a second Send while the first is on its way sends nothing more", async () => {
  const { v, address } = await popup({ reply: "go on" });
  v.send(cx(), address);
  v.send(cx(), address);
  await flush();
  assert.equal(sends().length, 1);
});

test("nothing is read while the window is hidden", async () => {
  H.window = { visible: false };
  H.calls = []; H.shared = {}; H.checking = false;
  H.agents = [{ address: "pi/t3", app: "claude-code", space_name: "acme", status: "blocked", since: 1 }];
  H.terminals = [{ address: "pi/t3", parent: null, labels: {} }];
  const v = new Asks(); v.init({}, cx());
  await flush();
  assert.equal(H.calls.filter((c) => c[0] === "hc").length, 0);
  H.window = null;
});

test("a new block of the same agent drops the old note on the next read", async () => {
  const { v, address } = await popup({ screen: "Which page?" });
  v.notes[address] = { key: "sent" };
  v.read(cx()); await flush();
  assert.equal(v.notes[address].key, "sent", "same block: the note stays");
  H.agents.at(-1).since += 5_000;
  v.read(cx()); await flush();
  assert.equal(v.notes[address], undefined);
});

test("cleanAsk keeps a lone '>' line inside a question; only the ruled input box is cut", () => {
  assert.deepEqual(cleanAsk("Reply to the quote below?\n>\nkeep this line"), ["Reply to the quote below?", ">", "keep this line"]);
});

test("askCards falls back to when this popup first saw an agent without `since`", () => {
  const cards = askCards([{ address: "m/t1" }], [{ address: "m/t1", since: null }], 10_000, new Map([["m/t1", 4_000]]));
  assert.equal(cards[0].waitMs, 6_000);
});

function statusBar(agentStatus) {
  H.checking = false; H.calls = []; H.shared = {}; H.props = null;
  H.agents = agentStatus ? [{ address: "t1", app: "claude-code", space_name: "acme", status: agentStatus }] : [];
  H.terminals = [];
  const s = new Status(); s.init({}, cx());
  return s.render();
}

test("the status bar's blocked pill opens the asks popup only when an agent is blocked", () => {
  assert.equal(byId(statusBar("working"), "st-blocked"), undefined);
  assert.equal(byId(statusBar(null), "st-blocked"), undefined);
  const pill = byId(statusBar("blocked"), "st-blocked");
  assert.ok(pill, "the pill is clickable with one blocked agent");
  pill.handlers.on_click[0]({}, cx());
  const open = H.calls.find((c) => c[0] === "openOverlay");
  assert.equal(open?.[1].props.role, "asks");
});
