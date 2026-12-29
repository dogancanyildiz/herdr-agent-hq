// Who waits for you, on the map board and the test double: what counts as a question, who is listed, and where a reply goes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { default: MapBoard } = await import("./map.js");
const { closingQuestion } = await import("./question.js");
const { bindOrg } = await import("./org.js");
const herdr = await import("./test-stubs/herdr.mjs");
const { walk, div } = await import("./test-stubs/gpui.mjs");
globalThis.window = { paint_path: () => div() };
bindOrg({ spaces: herdr.spaces, agents: herdr.agents, terminals: herdr.terminals, shared: herdr.shared });
const cx = () => ({ notify() {}, sleep: async () => {}, spawn: (fn) => { fn(cx()); }, stop_propagation() {}, timer: { every() {}, after() {} } });
const flush = async () => { for (let i = 0; i < 12; i += 1) await new Promise((r) => setImmediate(r)); };
const words = (tree) => [...walk(tree)].flatMap((n) => n.kids ?? []).filter((k) => typeof k === "string");
const byId = (tree, id) => [...walk(tree)].find((n) => n.props.id === id);
const hc = (verb) => H.calls.filter((c) => c[0] === "hc" && c[1][0] === verb).map((c) => c[1]);
const RULE = "─".repeat(60);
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
async function board({ status = "idle", ago = 60e3, screen = ASK, parent = null, on = "map" } = {}) {
  H.checking = false; H.calls = []; H.window = null; H.props = {}; H.shared = { "hq.lang": "tr" };
  H.layout = { id: "root", children: [{ id: "stage", type: "stack", active: on, children: [] }] };
  H.spaces = [{ id: "s", name: "acme", folder: "/x", tabs: [] }];
  H.agents = [{ address: "t1", app: "claude-code", space: "s", space_name: "acme", status, since: Date.now() - ago }];
  H.terminals = [{ address: "t1", parent, labels: {} }];
  H.screen = screen; H.hc = (a) => (a[0] === "read" ? { code: 0, stdout: H.screen } : null);
  const v = new MapBoard(); v.init({}, cx()); await flush();
  let value = ""; v.inputs.set("t1", { value: () => value, set_value: (s) => { value = s; }, on() {} });
  return v;
}

test("a finished agent with a question is listed, and yes goes to that agent as typed text", async () => {
  const v = await board(), tree = v.render(cx());
  assert.ok(words(tree).includes("Etiketi keseyim mi?"));
  byId(tree, "wait-yes-t1").handlers.on_click[0]({}, cx()); await flush();
  assert.deepEqual(hc("send"), [["send", "--", "t1", "Evet"]]); assert.equal(hc("keys").length, 0);
});

test("no reply goes out once the agent works again, or its screen changed", async () => {
  for (const change of [() => { H.agents[0].status = "working"; }, () => { H.screen = `⏺ Silinsin mi?${BOX()}`; }, () => { H.agents[0].since += 1; }]) {
    const v = await board(), yes = byId(v.render(cx()), "wait-yes-t1"); change();
    yes.handlers.on_click[0]({}, cx()); await flush();
    assert.equal(hc("send").length, 0, String(change));
  }
});

test("text in the input box is shown first; the same press again sends", async () => {
  const v = await board({ screen: ASK.replace("❯ \n", "❯ evet, kes\n") });
  const yes = async () => { byId(v.render(cx()), "wait-yes-t1").handlers.on_click[0]({}, cx()); await flush(); };
  await yes(); assert.equal(hc("send").length, 0); assert.ok(words(v.render(cx())).some((w) => w.includes("“evet, kes”")));
  H.screen = ASK.replace("❯ \n", "❯ dur\n"); await yes(); assert.equal(hc("send").length, 0, "another text");
  await yes(); assert.equal(hc("send").length, 0, "the new text is shown first too");
  await yes(); assert.equal(hc("send").length, 1);
});

test("the box is found under many status lines, and the next question asks about its text again", async () => {
  const under = (q, text) => `⏺ ${q}\n\n────────\n❯ ${text}\n────────\n  Opus\n  auto mode\n  ⏺ main\n  ◯ helper one\n  ◯ helper two\n  ◯ helper three`;
  const v = await board({ screen: under("Keseyim mi?", "devam et") });
  const yes = async () => { byId(v.render(cx()), "wait-yes-t1").handlers.on_click[0]({}, cx()); await flush(); };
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
  byId(v.render(cx()), "wait-yes-t1").handlers.on_click[0]({}, cx()); await flush();
  assert.deepEqual(keys, ["t1"]);
});

test("a press answers the drawn question, not one that was read since", async () => {
  const menu = (cmd) => `${RULE}\n Bash command\n ${cmd}\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n`;
  const v = await board({ status: "blocked", screen: menu("npm test") }), pick = byId(v.render(cx()), "wait-pick-1-t1");
  H.screen = menu("rm -rf data"); v.read(cx()); await flush();
  assert.ok(v.text.t1.some((l) => l.includes("rm -rf"))); // read, not drawn yet
  pick.handlers.on_click[0]({}, cx()); await flush();
  assert.equal(hc("keys").length, 0); assert.equal(v.notes.t1.key, "changed");
});

test("the popup's card is answered as drawn too", async () => {
  const menu = (cmd) => `${RULE}\n Bash command\n ${cmd}\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n`;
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
      byId(tree, "wait-yes-t1").handlers.on_click[0]({}, cx()); await flush();
      assert.equal(hc("send").length, text ? 0 : 1, timer + text);
      if (!text) continue;
      v.send(cx(), "t1", "Yes"); await flush(); assert.equal(hc("send").length, 0, "another answer asks again");
    }
  }
});

test("agents that cannot be read do not hold the queue", async () => {
  const v = await board({ on: "usage" }); H.layout.children[0].active = "map";
  H.agents = Array.from({ length: 9 }, (_, i) => ({ ...H.agents[0], address: `t${i}` })); H.terminals = [];
  H.hc = (a) => (a[0] === "read" ? { code: 1 } : null);
  v.read(cx()); await flush(); v.read(cx()); await flush();
  assert.equal(new Set(hc("read").map((c) => c[1])).size, 9);
});

test("a button leaves a half-written reply in its field", async () => {
  const v = await board(); v.inputs.get("t1").set_value("yarım");
  byId(v.render(cx()), "wait-yes-t1").handlers.on_click[0]({}, cx()); await flush();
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

test("who is not listed: no question, a day old, a helper, still working; nothing is read on another screen", async () => {
  for (const o of [{ screen: `⏺ Bitti.${BOX()}` }, { ago: 25 * 3600e3 }, { parent: "t0" }, { status: "working" }]) assert.equal((await board(o)).cards().length, 0, JSON.stringify(o));
  await board({ on: "usage" }); assert.equal(hc("read").length, 0);
});

test("a finished agent is read once, not on every tick", async () => {
  const v = await board({ screen: `⏺ Bitti.${BOX()}` }); v.read(cx()); await flush(); v.read(cx()); await flush();
  assert.equal(hc("read").length, 1);
  H.agents[0].since += 1000; H.screen = ASK; v.read(cx()); await flush();
  assert.equal(v.cards().length, 1);
});

test("a menu offers its own numbers, pressed as a key; no free text", async () => {
  const v = await board({ status: "blocked", screen: `${RULE}\n Bash command\n npm install detox\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n` }), tree = v.render(cx());
  assert.equal(byId(tree, "wait-write-t1"), undefined); assert.equal(byId(tree, "wait-yes-t1"), undefined);
  byId(tree, "wait-pick-2-t1").handlers.on_click[0]({}, cx()); await flush();
  assert.deepEqual(hc("keys")[0], ["keys", "--", "t1", "2"]); assert.equal(hc("send").length, 0);
});

const MENU = " Do you want to proceed?\n ❯ 1. Yes\n   2. Yes, always\n   3. No\n";
test("buttons come only with the whole question: the command above them is on the card", async () => {
  const dialog = (cmd) => `⏺ Earlier words\n${RULE}\n Bash command\n\n${cmd}\n   Clean up and publish\n\n This command requires approval\n${MENU}`;
  let v = await board({ status: "blocked", screen: dialog("   rm -rf data && git push --force") }), tree = v.render(cx());
  assert.ok(words(tree).includes("rm -rf data && git push --force")); assert.ok(!words(tree).includes("⏺ Earlier words")); assert.ok(byId(tree, "wait-pick-1-t1"));
  v.pick(v.keyOf("t1"), cx()); assert.ok(words(v.render(cx())).includes("rm -rf data && git push --force"), "beside the map too");
  tree = (await board({ status: "blocked", screen: dialog(`   rm -rf data\n   ${RULE}\n   echo ok`) })).render(cx());
  assert.ok(words(tree).includes("rm -rf data"), "a rule inside the command does not start the dialog");
  // Longer than the card, without the rule it starts with, without a question, or only a list above another prompt.
  const long = Array.from({ length: 14 }, (_, i) => `   step ${i}`).join("\n");
  for (const screen of [dialog(long), ` approve\n it\n${MENU}`, `${RULE}\n${MENU}`, `${RULE}\n Steps:\n 1. build\n 2. deploy\n\n Run this command?\n rm -rf data\n Continue? (y/n)`]) {
    v = await board({ status: "blocked", screen }); tree = v.render(cx());
    assert.equal(byId(tree, "wait-pick-1-t1"), undefined); assert.ok(words(tree).some((w) => w.includes("terminalde oku ve orada")));
  }
});

test("a long menu keeps its question and every label", async () => {
  const options = [1, 2, 3, 4].map((n) => ` ${n === 1 ? "❯" : " "} ${n}. Choice ${n}\n      first line about it\n      second line about it`).join("\n");
  const v = await board({ status: "blocked", screen: `${RULE}\n ☐ Choice\n Which one?\n\n${options}\n   5. Type something.\n   6. Chat about this\n` }), tree = v.render(cx()), all = words(tree);
  assert.ok(all.includes("Which one?")); assert.ok(all.includes("1. Choice 1 first line about it second line about it")); assert.ok(!all.some((w) => /^\d+\. $/.test(w)));
});

test("a real Claude Code dialog keeps its buttons", async () => {
  const v = await board({ status: "blocked", screen: `⏺ Creating hq-verify-ran\n  ⎿  $ touch hq-verify-ran\n${RULE}\n Bash command\n touch hq-verify-ran\n${MENU} tab to amend · esc to cancel\n` }), tree = v.render(cx());
  assert.ok(words(tree).includes("touch hq-verify-ran")); assert.ok(byId(tree, "wait-pick-3-t1")); assert.ok(words(tree).includes("3. No"));
});

for (const lang of ["en", "tr"]) test(`sample data draws every word in ${lang} and sends nothing`, () => {
  H.calls = []; H.shared = { "hq.demo": true, "hq.lang": lang };
  const v = new MapBoard(); v.init({}, cx()); const tree = v.render(cx()), all = words(tree);
  assert.deepEqual(all.filter((w) => /(today|asks|measured|canvas)\.|\{|undefined|NaN|null/.test(w)), []);
  assert.equal(v.cards().length, 4);
  byId(tree, `wait-yes-${v.cards().find((c) => c.kind === "rest").address}`).handlers.on_click[0]({}, cx());
  assert.equal(H.calls.filter((c) => c[0] === "hc" || c[0] === "exec").length, 0);
});

