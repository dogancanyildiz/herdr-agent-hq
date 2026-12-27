// The TODAY board on the test double: what counts as a question, who is listed, and where a reply goes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { default: Today, pipeline, queueState, waitedToday } = await import("./today.js");
const { closingQuestion } = await import("./question.js");
const { parseFacts, factState } = await import("./opsview.js");
const { bindOrg } = await import("./org.js");
const herdr = await import("./test-stubs/herdr.mjs");
const { walk } = await import("./test-stubs/gpui.mjs");
bindOrg({ spaces: herdr.spaces, agents: herdr.agents, terminals: herdr.terminals, shared: herdr.shared });
const cx = () => ({ notify() {}, sleep: async () => {}, spawn: (fn) => { fn(cx()); }, timer: { every() {} } });
const flush = async () => { for (let i = 0; i < 12; i += 1) await new Promise((r) => setImmediate(r)); };
const words = (tree) => [...walk(tree)].flatMap((n) => n.kids ?? []).filter((k) => typeof k === "string");
const byId = (tree, id) => [...walk(tree)].find((n) => n.props.id === id);
const hc = (verb) => H.calls.filter((c) => c[0] === "hc" && c[1][0] === verb).map((c) => c[1]);
const BOX = (text = "") => `\n────────────\n❯ ${text}\n────────────\n  Opus · 67% context`;

test("the question an answer ends with", () => {
  const q = (s) => closingQuestion(s);
  assert.deepEqual(q(`❯ sürüm?\n\n⏺ Testler geçti.\n\n  Etiketi keseyim mi?\n\n✻ Baked for 2m 3s\n${BOX("evet, kes")}`), { text: "Etiketi keseyim mi?", count: 1, yes: "Evet" });
  assert.deepEqual(q(`⏺ Done. Should I cut\n  the tag?${BOX()}`), { text: "Should I cut the tag?", count: 1, yes: "Yes" });
  const two = q(`⏺ Kararlar:\n\n1. Başlık kalsın mı? (Önerim: evet.)\n2. Yayın günü değişsin mi?${BOX()}`);
  assert.equal(two.count, 2); assert.equal(two.yes, null); assert.equal(two.text, "Yayın günü değişsin mi?");
  assert.equal(q(`⏺ Eskisi mi, yoksa yenisi mi?${BOX()}`).yes, null); assert.equal(q(`⏺ Hangi gün olsun?${BOX()}`).yes, null);
  assert.equal(q(`❯ bitti mi?\n\n⏺ Evet, birleşti.${BOX()}`), null, "your own question");
  assert.equal(q(`⏺ Bitti.\n\n✻ Worked for 32s · done 13:31\n\n※ recap: soru?\n● full  $49.96  27m 33s   new task?${BOX()}`), null, "a status line");
  assert.equal(q(`⏺ Neden? Çünkü öyle.\n\n  a\n  b\n  c\n  d\n  e\n  Bitti.${BOX()}`), null, "asked and answered higher up");
  assert.equal(q(`⏺ Bak: https://x.y/a?b=1 hazır.${BOX()}`), null); assert.equal(q(null), null);
});

const ASK = `⏺ Hazır.\n\n  Etiketi keseyim mi?${BOX()}`;
async function board({ status = "idle", ago = 60e3, screen = ASK, parent = null, on = "today" } = {}) {
  H.checking = false; H.calls = []; H.window = null; H.props = {}; H.shared = { "hq.lang": "tr" };
  H.layout = { id: "root", children: [{ id: "stage", type: "stack", active: on, children: [] }] };
  H.spaces = [{ id: "s", name: "acme", folder: "/x", tabs: [] }];
  H.agents = [{ address: "t1", app: "claude-code", space: "s", space_name: "acme", status, since: Date.now() - ago }];
  H.terminals = [{ address: "t1", parent, labels: {} }];
  H.screen = screen; H.hc = (a) => (a[0] === "read" ? { code: 0, stdout: H.screen } : null);
  const v = new Today(); v.init({}, cx()); await flush();
  let value = ""; v.inputs.set("t1", { value: () => value, set_value: (s) => { value = s; }, on() {} });
  return v;
}

test("a finished agent with a question is listed, and yes goes to that agent as typed text", async () => {
  const v = await board(), tree = v.render(cx());
  assert.ok(words(tree).includes("Etiketi keseyim mi?"));
  byId(tree, "today-yes-0").handlers.on_click[0]({}, cx()); await flush();
  assert.deepEqual(hc("send"), [["send", "--", "t1", "Evet"]]); assert.equal(hc("keys").length, 0);
});

test("no reply goes out once the agent works again, or its screen changed", async () => {
  for (const change of [() => { H.agents[0].status = "working"; }, () => { H.screen = `⏺ Silinsin mi?${BOX()}`; }, () => { H.agents[0].since += 1; }]) {
    const v = await board(), yes = byId(v.render(cx()), "today-yes-0"); change();
    yes.handlers.on_click[0]({}, cx()); await flush();
    assert.equal(hc("send").length, 0, String(change));
  }
});

test("text in the input box is shown first; the same press again sends", async () => {
  const v = await board({ screen: ASK.replace("❯ \n", "❯ evet, kes\n") });
  const yes = async () => { byId(v.render(cx()), "today-yes-0").handlers.on_click[0]({}, cx()); await flush(); };
  await yes(); assert.equal(hc("send").length, 0); assert.ok(words(v.render(cx())).some((w) => w.includes("“evet, kes”")));
  H.screen = ASK.replace("❯ \n", "❯ dur\n"); await yes(); assert.equal(hc("send").length, 0, "another text");
  await yes(); assert.equal(hc("send").length, 0, "the new text is shown first too");
  await yes(); assert.equal(hc("send").length, 1);
});

test("the box is found under many status lines, and the next question asks about its text again", async () => {
  const under = (q, text) => `⏺ ${q}\n\n────────\n❯ ${text}\n────────\n  Opus\n  auto mode\n  ⏺ main\n  ◯ helper one\n  ◯ helper two\n  ◯ helper three`;
  const v = await board({ screen: under("Keseyim mi?", "devam et") });
  const yes = async () => { byId(v.render(cx()), "today-yes-0").handlers.on_click[0]({}, cx()); await flush(); };
  await yes(); assert.equal(hc("send").length, 0, "the text is shown first");
  H.agents[0].since += 1000; H.screen = under("Silinsin mi?", "devam et"); v.read(cx()); await flush();
  H.agents[0].since -= 9000; v.read(cx()); await flush();
  await yes(); assert.equal(hc("send").length, 0, "another question, same text");
  await yes(); assert.equal(hc("send").length, 1);
});

test("a confirmed text counts for that agent only, and never for a blocked one", async () => {
  const v = await board({ screen: ASK.replace("❯ \n", "❯ dur\n") });
  assert.equal(v.overDraft("rest", "t1"), false); assert.equal(v.overDraft("rest", "t2"), false); assert.equal(v.overDraft("rest", "t2"), true);
  assert.equal(v.overDraft("blocked", "x"), false); assert.equal(v.overDraft("blocked", "x"), false);
  const keys = []; v.overDraft = (_w, k) => { keys.push(JSON.parse(k)[0]); return false; };
  byId(v.render(cx()), "today-yes-0").handlers.on_click[0]({}, cx()); await flush();
  assert.deepEqual(keys, ["t1"]);
});

test("a press answers the drawn question, not one that was read since", async () => {
  const menu = (cmd) => ` Bash command\n ${cmd}\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n`;
  const v = await board({ status: "blocked", screen: menu("npm test") }), pick = byId(v.render(cx()), "today-pick-0-1");
  H.screen = menu("rm -rf data"); v.read(cx()); await flush();
  assert.ok(v.text.t1.some((l) => l.includes("rm -rf"))); // read, not drawn yet
  pick.handlers.on_click[0]({}, cx()); await flush();
  assert.equal(hc("keys").length, 0); assert.equal(v.notes.t1.key, "changed");
});

test("the popup's card is answered as drawn too", async () => {
  const menu = (cmd) => ` Bash command\n ${cmd}\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n`;
  const v = await board({ status: "blocked", screen: menu("npm test") }); v.card(v.cards()[0], 0, Date.now());
  H.screen = menu("rm -rf data"); v.read(cx()); await flush();
  v.inputs.get("t1").set_value("1"); v.send(cx(), "t1"); await flush();
  assert.equal(hc("keys").length, 0); assert.equal(v.notes.t1.key, "changed");
});

test("a box with the session's name on its upper rule", async () => {
  for (const timer of ["", "✻ Baked for 2m 3s\n\n"]) {
    const screen = (text) => `⏺ Hazır.\n\n  Keseyim mi?\n\n${timer}──────────── Ops oturumu ─\n❯ ${text}\n────────────\n  Opus`;
    for (const text of ["", "benim taslağım"]) {
      const v = await board({ screen: screen(text) }), tree = v.render(cx());
      assert.ok(words(tree).includes("Keseyim mi?"), timer + text); assert.ok(!v.text.t1.includes("Ops oturumu") || text);
      byId(tree, "today-yes-0").handlers.on_click[0]({}, cx()); await flush();
      assert.equal(hc("send").length, text ? 0 : 1, timer + text);
      if (!text) continue;
      v.answer(cx(), "t1", "Yes"); await flush(); assert.equal(hc("send").length, 0, "another answer asks again");
    }
  }
});

test("agents that cannot be read do not hold the queue", async () => {
  const v = await board({ on: "canvas" }); H.layout.children[0].active = "today";
  H.agents = Array.from({ length: 9 }, (_, i) => ({ ...H.agents[0], address: `t${i}` })); H.terminals = [];
  H.hc = (a) => (a[0] === "read" ? { code: 1 } : null);
  v.read(cx()); await flush(); v.read(cx()); await flush();
  assert.equal(new Set(hc("read").map((c) => c[1])).size, 9);
});

test("a button leaves a half-written reply in its field", async () => {
  const v = await board(); v.inputs.get("t1").set_value("yarım");
  byId(v.render(cx()), "today-yes-0").handlers.on_click[0]({}, cx()); await flush();
  assert.equal(hc("send")[0].at(-1), "Evet"); assert.equal(v.inputs.get("t1").value(), "yarım");
});

test("names with a dot, choices and negated questions", () => {
  const q = (s) => { const r = closingQuestion(`⏺ ${s}${BOX()}`); return r && [r.text, r.yes]; };
  for (const [s, yes] of [["Should I cut v1.4?", "Yes"], ["v1.4.2 etiketini keseyim mi?", "Evet"], ["notlar.md dosyasını sileyim mi?", "Evet"],
    ["Etiketi keseyim mi, bekleyeyim mi?", null], ["Eskisini mi silelim, yenisini mi?", null], ["Bugün ya da yarın keseyim mi?", null], ["A veya B'yi kurayım mı?", null], ["Silmeyeyim mi?", null], ["Bu doğru değil mi?", null]]) assert.deepEqual(q(s), [s, yes]);
  assert.deepEqual(q("(Önerim: evet.) Keseyim mi?"), ["Keseyim mi?", "Evet"]);
  const from = performance.now(); assert.equal(q("a?b".repeat(20000) + "\n\nKeseyim mi?")[0], "Keseyim mi?"); q("a".repeat(60000) + "\n\nKeseyim mi?");
  assert.ok(performance.now() - from < 1000, "long text without sentence ends");
  assert.deepEqual(q("Bitti. Keseyim mi?"), ["Keseyim mi?", "Evet"]);
  assert.equal(q("Durum:\n\n* Derleme 32 s sürüyor\n\nBekleyeyim mi?")[0], "Bekleyeyim mi?");
});

test("an answer still arriving and a hidden window are not read", async () => {
  await board({ ago: 1000 }); assert.equal(hc("read").length, 0);
  const v = await board({ screen: `⏺ Bitti.${BOX()}` }), n = hc("read").length; H.agents[0].since += 1000; H.window = { visible: false };
  v.read(cx()); await flush(); assert.equal(hc("read").length, n); H.window = null;
});

test("nothing is called green or quiet that could not be read", () => {
  const all = (repos, orbit) => { H.agents = []; H.shared = { "hq.lang": "en", "hq.today": { at: Date.now(), repos, runners: [] }, "hq.orbit": orbit }; const v = new Today(); v.init({}, cx()); return words(v.render(cx())).join("|"); };
  const ok = { id: "a", name: "a", ci: { state: "ok" } };
  assert.match(all([ok], null), /Every CI is green/); assert.match(all([ok], null), /Nothing waits/);
  assert.doesNotMatch(all([ok, { id: "b", name: "b", error: "unread" }], null), /Every CI/); assert.doesNotMatch(all([{ id: "b", name: "b", ci: null }], null), /Every CI/);
  assert.doesNotMatch(all([ok], { error: "auth" }), /Nothing waits/);
});

test("who is not listed: no question, a day old, a helper, still working; nothing is read on another screen", async () => {
  for (const o of [{ screen: `⏺ Bitti.${BOX()}` }, { ago: 25 * 3600e3 }, { parent: "t0" }, { status: "working" }]) assert.equal((await board(o)).cards().length, 0, JSON.stringify(o));
  await board({ on: "canvas" }); assert.equal(hc("read").length, 0);
});

test("a finished agent is read once, not on every tick", async () => {
  const v = await board({ screen: `⏺ Bitti.${BOX()}` }); v.read(cx()); await flush(); v.read(cx()); await flush();
  assert.equal(hc("read").length, 1);
  H.agents[0].since += 1000; H.screen = ASK; v.read(cx()); await flush();
  assert.equal(v.cards().length, 1);
});

test("a menu offers its own numbers, pressed as a key; no free text", async () => {
  const v = await board({ status: "blocked", screen: " Bash command\n npm install detox\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n" }), tree = v.render(cx());
  assert.equal(byId(tree, "today-write-0"), undefined); assert.equal(byId(tree, "today-yes-0"), undefined);
  byId(tree, "today-pick-0-2").handlers.on_click[0]({}, cx()); await flush();
  assert.deepEqual(hc("keys")[0], ["keys", "--", "t1", "2"]); assert.equal(hc("send").length, 0);
});

for (const lang of ["en", "tr"]) test(`sample data draws every word in ${lang} and sends nothing`, () => {
  H.calls = []; H.shared = { "hq.demo": true, "hq.lang": lang };
  const v = new Today(); v.init({}, cx()); const tree = v.render(cx()), all = words(tree);
  assert.deepEqual(all.filter((w) => /(today|asks|measured|canvas)\.|\{|undefined|NaN|null/.test(w)), []);
  assert.equal(v.cards().length, 4); assert.ok(all.includes("runner-3"));
  byId(tree, `today-yes-${v.cards().findIndex((c) => c.kind === "rest")}`).handlers.on_click[0]({}, cx());
  assert.equal(H.calls.filter((c) => c[0] === "hc" || c[0] === "exec").length, 0);
});

test("old GitHub numbers say so and lose their colour", () => {
  H.shared = { "hq.lang": "en", "hq.today": { at: Date.now() - 3600e3, repos: [{ id: "a", name: "a", ci: { state: "fail" } }], runners: [] } }; H.agents = [];
  const v = new Today(); v.init({}, cx()); const all = words(v.render(cx()));
  assert.ok(all.some((w) => /^stale, 1 h old$/.test(w))); assert.ok(!all.some((w) => /CI is red/.test(w)));
});

test("order of the pipeline, a runner's queue and today's wait", () => {
  const rows = pipeline([{ id: "a" }, { id: "b", ready: 1 }, { id: "c", ci: { state: "fail" } }, { id: "d" }], [{ id: "d", order: { unreleased: 9 } }]);
  assert.deepEqual(rows.map((r) => r.id), ["c", "b", "d", "a"]);
  const m = (state, queued, ago) => queueState({ list: [{ state }], queued, queued_since: 1 }, ago)?.key;
  assert.deepEqual([m("idle", 0, 1), m("idle", 1, 60e3), m("idle", 1, 3600e3), m("busy", 1, 3600e3), m("off", 1, 1)], [undefined, "today.queue", "today.queueStuck", "today.queue", "today.queueOff"]);
  const now = new Date(2026, 11, 27, 12).getTime();
  assert.equal(waitedToday({ days: { "2026-12-27": { a: { blocked: 2 }, b: { blocked: 3 } }, "2026-12-26": { a: { blocked: 9 } } } }, now), 5);
});

test("server facts: broken files are nothing, an old good result is stale, a failure stays a failure", () => {
  assert.deepEqual(["{", null, "[]", '{"items":[{"name":"x"},3]}'].map(parseFacts), [[], [], [], []]);
  const [f] = parseFacts('{"items":[{"name":"db","kind":"backup","ok":true,"at":"2026-12-27T00:00:00Z"}]}'), H1 = 3600e3;
  assert.deepEqual([f.at + H1, f.at + 27 * H1].map((now) => factState(f, now)), ["ok", "stale"]);
  assert.equal(factState({ ...f, ok: false }, f.at + 99 * H1), "bad");
  assert.deepEqual([20, 22].map((d) => factState({ ...f, expires: f.at + d * 24 * H1 }, f.at)), ["soon", "ok"]); assert.equal(factState({ ...f, expires: f.at }, f.at + 1), "bad");
});
