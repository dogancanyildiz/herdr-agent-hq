// The asks popup: the terminal-tail cleaner, the reply guard, and the status-bar pill that opens it,
// with Herdr and gpui replaced by recording doubles (test-stubs/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { cleanAsk, askCards, sendBlock, Asks } = await import("./asks.js");
const { Status } = await import("./chrome.js");
const { FIXTURES } = await import("./fixtures.js");
const { walk } = await import("./test-stubs/gpui.mjs");

const cx = () => ({ notify() {}, stop_propagation() {}, timer: { every() {}, after() {} }, spawn(fn) { return fn(this); } });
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

function popup({ demo = false, status = "blocked", reply = "2" } = {}) {
  H.checking = false; H.calls = []; H.props = { role: "asks", overlay: "ov" };
  H.shared = demo ? { "hq.demo": true } : {};
  const address = demo ? "demo:claude-code:demo-mobile-app" : "pi/t3";
  // In demo the live list also says "blocked", so only the demo guard stands between the reply and a send.
  H.agents = [{ address, app: "claude-code", space_name: "acme", status, since: Date.now() - 60_000 }];
  H.terminals = [{ address, parent: null, labels: {} }];
  const v = new Asks(); v.init({}, cx());
  let value = reply;
  v.inputs.set(address, { value: () => value, set_value: (s) => { value = s; }, on() {} });
  return { v, address, value: () => value };
}

test("Send types exactly the reply and Enter into a still-blocked agent, then clears the field", async () => {
  const { v, address, value } = popup({ reply: "-1 and run the tests" });
  assert.ok(H.calls.some((c) => c[0] === "hc" && c[1].join(" ") === "read pi/t3 --lines 40"), "the tail was read on open");
  byId(v.render(cx()), "asks-send-0").handlers.on_click[0]({}, cx());
  await flush();
  assert.deepEqual(sends().map((c) => c[1]), [["send", "--force", "--", address, "-1 and run the tests"]]);
  assert.equal(value(), "");
  assert.equal(v.notes[address].key, "sent");
});

test("Send does nothing when the agent is no longer blocked, and says so on the card", async () => {
  const { v, address } = popup({ status: "working" });
  v.send(cx(), address);
  await flush();
  assert.equal(sends().length, 0);
  assert.equal(v.notes[address].key, "notBlocked");
});

test("Send does nothing for an empty reply", async () => {
  const { v, address } = popup({ reply: "" });
  v.send(cx(), address);
  await flush();
  assert.equal(sends().length, 0);
  assert.equal(v.notes[address], undefined);
});

test("demo mode draws the fixture cards, reads nothing and sends nothing", async () => {
  const { v, address } = popup({ demo: true });
  const tree = v.render(cx());
  assert.equal(v.cards().length, 3);
  assert.equal(v.cards()[0].address, address, "the longest wait comes first");
  assert.ok(byId(tree, "asks-send-2"));
  v.send(cx(), address);
  await flush();
  assert.equal(H.calls.filter((c) => c[0] === "hc").length, 0);
  assert.equal(v.notes[address].key, "demo");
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
