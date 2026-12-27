import { test } from "node:test";
import assert from "node:assert/strict";
import { STUCK, around, mapModel } from "./mapmodel.js";

const now = 1_796_070_000_000, MIN = 60e3;
const agent = (address, space, status = "working", o = {}) => ({ address, space, space_name: space, status, since: now - 5 * MIN, app: "claude-code", tab: `tab-${address}`, ...o });
const msg = (from, to, min, asks = false, text = "x") => ({ from, to, at: now - min * MIN, text, asks });
const run = (o) => mapModel({ agents: [], terminals: [], now, ...o });
const by = (m) => Object.fromEntries([...m.nodes, ...m.rest].map((n) => [n.address, n]));

test("one line per pair with its count; open only while the last word is an unanswered question", () => {
  const agents = [agent("a", "one"), agent("b", "two")], talk = (...messages) => ({ messages, agents: {} });
  const l = run({ agents, talk: talk(msg("a", "b", 30, true), msg("b", "a", 20), msg("a", "b", 9, true)) }).links;
  assert.equal(l.length, 1); assert.deepEqual([l[0].n, l[0].open, l[0].from, l[0].at], [3, true, "one/tab-a", now - 9 * MIN]);
  assert.equal(run({ agents, talk: talk(msg("a", "b", 30, true), msg("b", "a", 20)) }).links[0].open, false);
  assert.equal(run({ agents, talk: talk(msg("a", "b", 61, true), msg("a", "zz", 1)) }).links.length, 0);
});

test("states: you before stuck before the other agent; asking while working is still working", () => {
  const talk = { messages: [msg("p", "x", 8, true), msg("w", "x", 8, true)], agents: { s: { last: now - STUCK - MIN, helpers: [] }, q: { last: now - STUCK - MIN, helpers: [] }, w: { last: now, helpers: [] } } };
  const old = { since: now - 60 * MIN };
  const n = by(run({ talk, agents: [agent("b", "1", "blocked"), agent("q", "2", "idle"), agent("s", "3", "working", old), agent("p", "4", "idle"), agent("w", "5", "working", old), agent("x", "6", "done"), agent("n", "7", "working", old)], questions: new Map([["b", null], ["q", "Keseyim mi?"]]) }));
  assert.deepEqual(Object.fromEntries(Object.entries(n).map(([k, v]) => [k, v.state])), { b: "you", q: "you", s: "stuck", p: "peer", w: "working", x: "done", n: "working" });
  assert.equal(n.q.what, "Keseyim mi?"); assert.equal(n.s.since, now - STUCK - MIN);
});

test("an agent that began to work a moment ago is not stuck, however old its log", () => {
  assert.equal(by(run({ agents: [agent("a", "1", "working", { since: now - MIN })], talk: { messages: [], agents: { a: { last: now - 50 * MIN, helpers: [] } } } })).a.state, "working");
});

test("a read that failed for long makes nobody stuck", () => {
  const talk = { at: now - 30 * MIN, messages: [], agents: { a: { last: now - 31 * MIN, helpers: [] } } };
  assert.equal(by(run({ agents: [agent("a", "1", "working", { since: now - 60 * MIN })], talk })).a.state, "working");
});

test("resting: idle for long, no line, no running helper, not stretched", () => {
  const idle = (a, s) => agent(a, s, "idle", { since: now - 90 * MIN });
  const m = run({ agents: [idle("a", "1"), idle("b", "2"), idle("c", "3"), idle("d", "4"), agent("e", "5", "idle"), agent("f", "6")], places: { "4/tab-d": { x: 0, y: 0, w: 2 } },
    talk: { messages: [msg("b", "f", 40)], agents: { c: { last: now, helpers: [{ name: "h", done: false, at: now }] } } } });
  assert.deepEqual(m.rest.map((n) => n.address), ["a"]); assert.equal(m.nodes.length, 5);
});

test("a helper terminal has no card: its messages and its run belong to the one that started it", () => {
  const terminals = [{ address: "a", labels: {} }, { address: "h", parent: "a", labels: { "org.role": "review" } }, { address: "b", labels: {} }];
  const m = run({ agents: [agent("a", "1"), agent("h", "1"), agent("b", "2")], terminals, talk: { messages: [msg("b", "h", 3), msg("a", "h", 2)], agents: {} } });
  assert.equal(m.nodes.length, 2); assert.deepEqual(by(m).a.helpers.map((h) => [h.name, h.done]), [["review", false]]);
  assert.deepEqual(m.links.map((l) => [l.from, l.to, l.n]), [["2/tab-b", "1/tab-a", 1]]);
});

test("hq-send's label stands in where no log is read, and never counts a logged message twice", () => {
  const agents = [agent("a", "1"), agent("b", "2")], terminals = [{ address: "b", labels: { "hq.msg.from": "a", "hq.msg.at": String(now - 5 * MIN) } }];
  const m = run({ agents, terminals }); assert.equal(m.links[0].n, 1); assert.equal(m.log[0].text, null);
  const l = run({ agents, terminals, talk: { messages: [msg("a", "b", 9, true)], agents: { b: { last: now, helpers: [] } } } }).links[0]; assert.deepEqual([l.n, l.open], [1, true]);
});

test("two agents of one project are told apart, and two in one tab too", () => {
  const m = run({ agents: [agent("a", "1", "working", { tab: "t", tab_name: "Lead" }), agent("b", "1", "working", { tab: "t", tab_name: "Test" }), agent("c", "2")] });
  assert.equal(new Set(m.nodes.map((n) => n.key)).size, 3); assert.deepEqual(m.nodes.map((n) => n.name), ["1 · Lead", "1 · Test", "2"]);
});

test("titles: the spinner goes, a bare program name says nothing", () => {
  const what = (title) => run({ agents: [agent("a", "acme", "working", { title })] }).nodes[0].what;
  assert.deepEqual([what("✳ Fix the map"), what("⠂ Claude Code"), what("acme"), what("")], ["Fix the map", null, null, null]);
});

test("the log is newest first and within the hour; the lit ones are the picked and its partners", () => {
  const m = run({ agents: [agent("a", "1", "done", { since: now - 4 * MIN }), agent("b", "2", "idle", { since: now - 99 * MIN }), agent("c", "3")], talk: { messages: [msg("a", "b", 2)], agents: { c: { last: now, helpers: [{ name: "h", done: true, at: now - 3 * MIN }] } } } });
  assert.deepEqual(m.log.map((e) => e.type), ["message", "helper", "finished"]);
  assert.deepEqual([...around(m.links, "1/tab-a")].sort(), ["1/tab-a", "2/tab-b"]); assert.deepEqual([...around(m.links, "3/tab-c")], ["3/tab-c"]);
});
