import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (name) => readFileSync(new URL(name, import.meta.url), "utf8");

describe("demo mode actions", () => {
  it("returns before move, voice, hire, and pane edit dispatches", () => {
    assert.match(source("agentmenu.js"), /export async function performMove\(cx, req\) \{\s*if \(shared\("hq\.demo"\) === true\) return;/);
    assert.match(source("voice.js"), /export async function voiceCommand\(cx, req\) \{\s*if \(shared\("hq\.demo"\) === true\) return;/);
    assert.match(source("tree.js"), /on_mouse_down\("left", \(e, cx\) => \{ if \(demo\) return;/);
    assert.match(source("hire.js"), /start\(name, argv, cx\) \{\s*if \(this\.busy \|\| !this\.space \|\| shared\("hq\.demo"\) === true\) return;/);
    assert.match(source("chrome.js"), /commit\(cx\) \{\s*if \(shared\("hq\.demo"\) === true\) return;/);
  });
});
