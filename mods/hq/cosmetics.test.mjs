import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { floorWaitMs } from "./floor-wait.js";

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");

describe("cosmetics", () => {
  it("selects figure moods at the existing wait thresholds", () => {
    const pets = readFileSync(new URL("./pets.js", import.meta.url), "utf8");
    const source = pets.match(/export const BLOCKED_SCOWL[\s\S]*?\n}\n/)[0].replaceAll("export ", "");
    const { mood, BLOCKED_SCOWL, IDLE_SNOOZE, IDLE_URGE } = new Function(`${source}; return { mood, BLOCKED_SCOWL, IDLE_SNOOZE, IDLE_URGE };`)();
    assert.equal(mood("idle", IDLE_SNOOZE - 1), "content");
    assert.equal(mood("idle", IDLE_SNOOZE), "snooze");
    assert.equal(mood("idle", IDLE_URGE - 1), "snooze");
    assert.equal(mood("idle", IDLE_URGE), "urge");
    assert.equal(mood("blocked", BLOCKED_SCOWL - 1), "angry");
    assert.equal(mood("blocked", BLOCKED_SCOWL), "scowl");
    assert.equal(mood("working", 1_000_000), "stab");
    assert.equal(mood("done", 1_000_000), "happy");
  });

  it("starts null changed_at wait from this view's first sight", () => {
    assert.equal(floorWaitMs(null, 1200, 1000), 200);
    assert.equal(floorWaitMs(500, 1200, 1000), 700);
    assert.equal(floorWaitMs(null, 800, 1000), 0);
  });

  it("uses a 16px close hit target and native working animation", () => {
    const tabs = read("../hq-tabs/main.js");
    assert.ok(Number(tabs.match(/CLOSE_HIT_SIZE = (\d+)/)?.[1]) >= 16);
    assert.match(tabs, /status\("◌", t\.working\)\.loop\(/);
  });

});
