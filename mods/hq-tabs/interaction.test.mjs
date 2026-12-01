import { test } from "node:test";
import assert from "node:assert/strict";
import { closeTabClick } from "./interaction.js";

test("close click stops bubbling before closing the tab", () => {
  const events = [];
  closeTabClick({ stop_propagation: () => events.push("stop") }, () => events.push("close"));
  assert.deepEqual(events, ["stop", "close"]);
});
