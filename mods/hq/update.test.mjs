// Status-bar update chip: drawn only for a newer release outside demo; click pulls, then starts install.sh.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";

const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
registerHooks({ resolve: (spec, ctx, next) => stubs[spec] ? { url: new URL(`./test-stubs/${stubs[spec]}`, import.meta.url).href, shortCircuit: true } : next(spec, ctx) });
const H = (globalThis.__herdr = { shared: {}, spaces: [], agents: [], terminals: [], settings: { zoom: 1 }, calls: [] });
const { updateChip, watchUpdate } = await import("./update.js");
const { P } = await import("./kit.js");
const { Status } = await import("./chrome.js");
const { walk } = await import("./test-stubs/gpui.mjs");

const INFO = { newer: true, current: "v0.2.0", latest: "v0.3.0", source: "/repo" };
const PULL = "GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND=\"ssh -o BatchMode=yes\" exec git -C \"$1\" pull --ff-only";
const INSTALL = "HERDR_APP_HOME=\"$2\" nohup sh -c 'sh \"$1/install.sh\" >\"$HOME/.cache/hq/update.log\" 2>&1; echo $? >\"$HOME/.cache/hq/update.status\"' sh \"$1\" >/dev/null 2>&1 &";
const HOME = "/herdr-home";

function setup(shared) {
  H.checking = false;
  H.appHome = HOME;
  H.readTextFile = null;
  H.shared = shared;
  H.calls = [];
  H.exec = null;
}
const cx = () => ({ notify() {}, stop_propagation() {}, spawn(fn) { return fn(this); } });
const execs = () => H.calls.filter((c) => c[0] === "exec");
const note = () => H.calls.find((c) => c[0] === "notify");

async function click() {
  const chip = updateChip();
  assert.ok(chip, "chip is drawn");
  await chip.handlers.on_click[0]({}, cx());
}

test("chip shows the version step only when a newer release exists and demo is off", () => {
  setup({ "hq.update": INFO });
  const chip = updateChip();
  assert.equal(chip.props.id, "st-update");
  assert.equal(chip.props.tooltip, "New release — click to update");
  assert.equal(chip.props.border_color, P.accent);
  assert.ok(chip.kids.includes("v0.2.0 → v0.3.0"));

  setup({ "hq.update": { ...INFO, newer: false } });
  assert.equal(updateChip(), null, "same version: no chip");
  setup({});
  assert.equal(updateChip(), null, "no data: no chip");
  setup({ "hq.demo": true, "hq.update": INFO });
  assert.equal(updateChip(), null, "demo: no chip");
});

test("click while a voice recording is in progress does not run git", async () => {
  setup({ "hq.voice": { status: "recording", terminal: "t1" }, "hq.update": INFO });
  await click();
  assert.equal(execs().length, 0);
  assert.equal(note()[1].body, "Stop the voice recording before updating");
  assert.equal(note()[1].level, "warning");
  assert.equal(H.shared["hq.updateRun"], undefined);
});

test("click pulls with a prompt guard, then installs only if HEAD contains the tag", async () => {
  setup({ "hq.update": INFO });
  await click();
  assert.deepEqual(execs().map((c) => [c[1], c[2], c[3]]), [
    ["rm", ["-f", "/tmp/.cache/hq/update.status"], undefined],
    ["sh", ["-c", PULL, "sh", "/repo"], { timeout: 120000 }],
    ["git", ["-C", "/repo", "merge-base", "--is-ancestor", "refs/tags/v0.3.0", "HEAD"], undefined],
    ["mkdir", ["-p", "/tmp/.cache/hq"], undefined],
    ["sh", ["-c", INSTALL, "sh", "/repo", HOME], undefined],
  ]);
  assert.equal(INSTALL.includes(HOME), false, "Herdr home stays an argument");
  assert.equal(updateChip().kids[0], "Updating…");
});

test("a failed pull shows the git error and does not start install.sh", async () => {
  setup({ "hq.update": INFO });
  H.exec = async (bin, args) => (bin === "sh" && String(args?.[1]).includes("pull --ff-only")
    ? { code: 1, stderr: "fatal: Not possible to fast-forward\n" }
    : { code: 0, stdout: "", stderr: "" });
  await click();
  assert.deepEqual(execs().map((c) => c[1]), ["rm", "sh"]);
  assert.equal(note()[1].body, "fatal: Not possible to fast-forward");
  assert.equal(note()[1].level, "error");
  assert.equal(updateChip().kids[0], "v0.2.0 → v0.3.0");
  assert.equal(H.shared["hq.updateRun"], null);
});

test("a tag that is not in HEAD does not start install.sh", async () => {
  setup({ "hq.update": INFO });
  H.exec = async (bin, args) => (args?.includes("--is-ancestor") ? { code: 1, stderr: "no" } : { code: 0, stdout: "", stderr: "" });
  await click();
  assert.equal(execs().some((c) => String(c[2]?.[1] || "").includes("install.sh")), false);
  assert.equal(note()[1].body, "v0.3.0 is not on this clone's branch. Switch the clone to the branch that contains it (usually main).");
  assert.equal(H.shared["hq.updateRun"], null);
  assert.equal(updateChip().kids[0], "v0.2.0 → v0.3.0");
});

test("a second click does not start a second install", async () => {
  setup({ "hq.update": INFO });
  const chip = updateChip();
  const c = cx();
  const first = chip.handlers.on_click[0]({}, c);
  const second = chip.handlers.on_click[0]({}, c);
  await first;
  await second;
  const pulls = execs().filter((c) => String(c[2]?.[1] || "").includes("pull --ff-only"));
  assert.equal(pulls.length, 1);
});

test("mkdir and install-start failures are shown and the chip unlocks", async () => {
  setup({ "hq.update": INFO });
  H.exec = async (bin) => (bin === "mkdir" ? { code: 1, stderr: "mkdir failed" } : { code: 0, stdout: "", stderr: "" });
  await click();
  assert.equal(execs().some((c) => String(c[2]?.[1] || "").includes("install.sh")), false);
  assert.equal(note()[1].level, "error");
  assert.equal(note()[1].body, "mkdir failed");
  assert.equal(H.shared["hq.updateRun"], null);

  setup({ "hq.update": INFO });
  H.exec = async (bin, args) => (bin === "sh" && String(args?.[1]).includes("install.sh") ? { code: 1, stderr: "could not start" } : { code: 0, stdout: "", stderr: "" });
  await click();
  assert.equal(note()[1].body, "could not start");
  assert.equal(note()[1].level, "error");
  assert.equal(H.shared["hq.updateRun"], null);
  assert.equal(updateChip().kids[0], "v0.2.0 → v0.3.0");
});

test("a click with no clone path does not run git", async () => {
  setup({ "hq.update": { newer: true, current: "v0.2.0", latest: "v0.3.0" } });
  await click();
  assert.equal(execs().length, 0);
  assert.equal(H.shared["hq.updateRun"], null);
});

test("a non-zero installer status brings the version chip back", async () => {
  setup({ "hq.update": INFO, "hq.updateRun": Date.now() });
  assert.equal(updateChip().kids[0], "Updating…");
  H.readTextFile = async (path) => {
    assert.equal(path, "/tmp/.cache/hq/update.status");
    return "1\n";
  };
  await watchUpdate(cx());
  assert.equal(H.shared["hq.updateRun"], null);
  assert.equal(note()[1].body, "Update failed — ~/.cache/hq/update.log");
  assert.equal(updateChip().kids[0], "v0.2.0 → v0.3.0");
});

test("an install still running after 5 minutes is cleared", async () => {
  setup({ "hq.update": INFO, "hq.updateRun": Date.now() - 5 * 60 * 1000 - 5 });
  await watchUpdate(cx());
  assert.equal(H.shared["hq.updateRun"], null);
  assert.equal(note()[1].body, "Update failed — ~/.cache/hq/update.log");
  assert.equal(H.calls.some((c) => c[0] === "readTextFile"), false);
});

test("another copy's lock shows Updating and refuses a second install", async () => {
  setup({ "hq.update": INFO, "hq.updateRun": Date.now() });
  assert.equal(updateChip().kids[0], "Updating…");
  await click();
  assert.equal(execs().length, 0);
});

test("the status bar draws the chip before the voice button", () => {
  setup({ "hq.update": INFO, "hq.voice": null });
  const ticks = [];
  const status = new Status();
  const timer = {
    notify() {},
    stop_propagation() {},
    timer: { every(ms, fn) { if (ms === 1000) ticks.push(fn); } },
    spawn(fn) { return fn(this); },
  };
  status.init({}, timer);
  const tree = status.render();
  const chip = [...walk(tree)].find((n) => n.props.id === "st-update");
  const voice = [...walk(tree)].find((n) => n.props.id === "st-voice");
  assert.ok(chip, "st-update is a child of the status bar");
  assert.ok(chip.kids.includes("v0.2.0 → v0.3.0"));
  if (voice) {
    const ids = [...walk(tree)].map((n) => n.props.id).filter(Boolean);
    assert.ok(ids.indexOf("st-update") < ids.indexOf("st-voice"));
  }
  assert.equal(ticks.length, 1);
});

test("the status timer clears a finished install", async () => {
  setup({ "hq.update": INFO, "hq.updateRun": Date.now() });
  const ticks = [];
  const pending = [];
  const status = new Status();
  const timer = {
    notify() {},
    stop_propagation() {},
    timer: { every(ms, fn) { if (ms === 1000) ticks.push(fn); } },
    spawn(fn) { const job = fn(this); pending.push(job); return job; },
  };
  status.init({}, timer);
  H.calls = [];
  pending.length = 0;
  H.readTextFile = async () => "3\n";
  H.shared["hq.updateRun"] = Date.now();
  ticks[0](timer);
  await Promise.all(pending);
  assert.equal(H.shared["hq.updateRun"], null);
  assert.equal(note()[1].body, "Update failed — ~/.cache/hq/update.log");
});

test("data.js schedules the update job", () => {
  const data = fs.readFileSync(new URL("./data.js", import.meta.url), "utf8");
  assert.match(data, /key: "update", script: "update\.py"/);
});

test("exit code 0 clears the lock and does not notify", async () => {
  setup({ "hq.update": INFO, "hq.updateRun": Date.now() });
  H.readTextFile = async () => "0\n";
  await watchUpdate(cx());
  assert.equal(H.shared["hq.updateRun"], null);
  assert.equal(note(), undefined);
  assert.equal(updateChip().kids[0], "v0.2.0 → v0.3.0");
});

test("the old status file is removed before the lock", async () => {
  setup({ "hq.update": INFO });
  await click();
  const rm = H.calls.findIndex((c) => c[0] === "exec" && c[1] === "rm");
  const lock = H.calls.findIndex((c) => c[0] === "setShared" && c[1] === "hq.updateRun");
  assert.ok(rm >= 0 && lock >= 0 && rm < lock);
});

test("updateAt is cleared before install.sh starts", async () => {
  setup({ "hq.update": INFO, "hq.updateAt": 50 });
  await click();
  const cleared = H.calls.findIndex((c) => c[0] === "setShared" && c[1] === "hq.updateAt" && c[2] === null);
  const install = H.calls.findIndex((c) => c[0] === "exec" && String(c[2]?.[1] || "").includes("install.sh"));
  assert.ok(cleared >= 0 && install >= 0 && cleared < install);
  assert.equal(H.shared["hq.updateAt"], null);
});

test("two overlapping status reads notify once", async () => {
  setup({ "hq.update": INFO, "hq.updateRun": Date.now() });
  let open = 0;
  let release;
  const gate = new Promise((done) => { release = done; });
  H.readTextFile = () => {
    open += 1;
    return gate.then(() => "1\n");
  };
  const c = cx();
  const first = watchUpdate(c);
  const second = watchUpdate(c);
  assert.equal(open, 2);
  release();
  await first;
  await second;
  assert.equal(H.calls.filter((c) => c[0] === "notify").length, 1);
  assert.equal(H.shared["hq.updateRun"], null);
});

test("a lock older than 5 minutes can start again", async () => {
  setup({ "hq.update": INFO, "hq.updateRun": Date.now() - 5 * 60 * 1000 + 1000 });
  await click();
  assert.equal(execs().some((c) => String(c[2]?.[1] || "").includes("pull --ff-only")), false);
  setup({ "hq.update": INFO, "hq.updateRun": Date.now() - 5 * 60 * 1000 - 1000 });
  await click();
  assert.equal(execs().some((c) => String(c[2]?.[1] || "").includes("pull --ff-only")), true);
});

test("Updating stays up when the release is no longer newer", () => {
  setup({ "hq.update": { ...INFO, newer: false }, "hq.updateRun": Date.now() });
  assert.equal(updateChip().kids[0], "Updating…");
});

test("a click during herdr-app check does not run git", async () => {
  setup({ "hq.update": INFO });
  H.checking = true;
  await click();
  assert.equal(execs().length, 0);
});
