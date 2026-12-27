import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { default: Projects, reasons, span } = await import("./projects.js");
const { scoreProject } = await import("./projectscore.js");
const { walk, div } = await import("./test-stubs/gpui.mjs");
globalThis.window = { paint_path: () => div() };
const draw = (shared) => { H.shared = shared; H.calls = []; const tree = new Projects().render(); assert.deepEqual(H.calls, [], "render must not write"); return tree; };
const words = (tree) => [...walk(tree)].flatMap((n) => n.kids ?? []).filter((k) => typeof k === "string");
const byId = (tree, id) => [...walk(tree)].find((n) => n.props.id === id);
const said = (tree, text) => assert.ok(words(tree).some((w) => w.includes(text)), `"${text}" not in ${JSON.stringify(words(tree))}`);

for (const lang of ["en", "tr"]) test(`sample data draws every word in ${lang}`, () => {
  const all = words(draw({ "hq.demo": true, "hq.lang": lang }));
  assert.deepEqual(all.filter((w) => /projects\.|\{|undefined|NaN|null/.test(w)), []);
});

test("the sentence names the project that needs you, and it is the one shown", () => {
  const tree = draw({ "hq.demo": true, "hq.lang": "tr" });
  said(tree, "web-shop ilgi istiyor: 4 köşesi zayıf.");
  said(tree, "web-shop: en zayıf yeri özerklik");
  said(tree, "31 CI koşusu, 10 kırmızı");
});

test("a click picks the project; what could not be measured says so and is not the weakest", () => {
  byId(draw({ "hq.demo": true, "hq.lang": "en" }), "project-3").handlers.on_click[0]();
  assert.equal(H.shared["hq.projectPick"], "p4");
  const tree = draw({ ...H.shared });
  said(tree, "notes: weakest at order");
  said(tree, "no data: the project is not on GitHub");
  said(tree, "no data: no tokens from earlier weeks");
});

test("good news, no news, nothing yet, a failure and one broken project", () => {
  const fine = { id: "a", name: "a", spaces: [], why: {}, order: { branches: 0, prs: 0, unreleased: 0, dirty: false } };
  said(draw({ "hq.projects": { at: 1, projects: [fine] } }), "No weak corner");
  said(draw({ "hq.projects": { at: 1, projects: [{ id: "a", name: "a", spaces: [] }] } }), "Nothing measured yet");
  said(draw({}), "Reading projects");
  said(draw({ "hq.projects": { at: 1, projects: [] } }), "No git project");
  said(draw({ "hq.projects": { at: 1, error: "boom" } }), "boom");
  const broken = draw({ "hq.projectPick": "b", "hq.projects": { at: 1, projects: [fine, { id: "b", name: "b", spaces: [], error: "OSError" }], skipped: 2 } });
  said(broken, "This project could not be read (OSError)");
  said(broken, "2 more projects not shown");
});

test("reasons: one per corner, in the hexagon's order", () => {
  H.shared = { "hq.lang": "en" };
  const r = reasons({ spaces: ["a"], why: { prs: "timeout" }, ci: { ok: 1, done: 1 }, tokens: { week: 14, average: 10 }, order: { branches: 1, prs: null, unreleased: 2, dirty: true } },
    { days: { d: { a: { working: 60 * 60e3, blocked: 20 * 60e3, longest: 1 } } } });
  assert.deepEqual(r, ["1 CI run, green", "no data: the read took too long", "no data: the read took too long", "waited for you 25% of the time (20 m)",
    "1.4 times its own average tokens", "1 old branch, 2 unreleased commits, uncommitted changes, open PRs could not be read"]);
  assert.deepEqual([25 * 60e3, 380 * 60e3, 3600e3, 72 * 3600e3].map(span), ["25 m", "6 h 20 m", "1 h", "3 days"]);
});

test("two projects in one space share a wait nobody can split: not measured", () => {
  H.shared = { "hq.lang": "en" };
  const waits = { days: { d: { a: { working: 10, blocked: 90, longest: 90 } } } }, p = { spaces: ["a"] };
  assert.match(reasons(p, waits)[3], /90%/); assert.match(reasons({ ...p, mixed: true }, waits)[3], /more than one project/);
  assert.equal(scoreProject(p, waits).scores[3], 10); assert.equal(scoreProject({ ...p, mixed: true }, waits).scores[3], null);
});

test("numbers kept from an earlier read say how old they are", () => {
  said(draw({ "hq.lang": "en", "hq.projects": { at: 2 * 3600e3, projects: [{ id: "a", name: "a", spaces: [], why: {}, kept_at: 0 }] } }), "from 2 h ago");
});
