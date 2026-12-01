import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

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

  it("keeps org colours aligned with kit Ayu values", () => {
    const org = read("./org.js"), kit = read("./kit.js");
    for (const key of ["blue", "peach", "teal", "mauve", "pink", "yellow"]) {
      const value = org.match(new RegExp(`${key}: "(#[0-9a-f]+)"`))?.[1];
      assert.ok(value, `org palette contains ${key}`);
      assert.ok(kit.includes(`${key}: "${value}"`), `${key} matches kit palette`);
    }
  });

  it("uses a 16px close hit target and native working animation", () => {
    const tabs = read("../hq-tabs/main.js");
    assert.ok(Number(tabs.match(/CLOSE_HIT_SIZE = (\d+)/)?.[1]) >= 16);
    assert.match(tabs, /status\("◌", t\.working\)\.loop\(/);
  });

  it("uses tab change time live and fixture wait time in demo", () => {
    const floor = read("./floor.js");
    assert.match(floor, /a\.status_wait_ms \?\? 0/);
    assert.match(floor, /tabsById\.get\(a\.tab\)\?\.changed_at/);
  });
});
