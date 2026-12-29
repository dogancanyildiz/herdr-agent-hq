import { test } from "node:test";
import assert from "node:assert/strict";
import { withAccounts } from "./accounts.js";
import { shortProviderName } from "./boards.js";
import { limitRows, logQuota, parseLog } from "./limits.js";

test("each account follows its agent and starts through its alias", () => {
  const list = [{ key: "antigravity", name: "Antigravity", run: ["agy"] }, { key: "claude", name: "Claude Code", run: ["claude"] }];
  const run = ["/bin/zsh", "-ic", "agy2"];
  const out = withAccounts(list, { accounts: [{ id: "agy:agy2", base: "agy", alias: "agy2", run }, { id: "codex:c2", base: "codex", alias: "c2", run }] });
  assert.deepEqual(out.map((a) => a.name), ["Antigravity", "Antigravity · agy2", "Claude Code"]);
  assert.deepEqual(out[1].run, run);
  assert.deepEqual(withAccounts(list, null), list);
});

test("the short name keeps the account", () => assert.equal(shortProviderName("Claude Code · work"), "Claude · work"));

test("accounts keep their own limits, order and banked resets", () => {
  const now = Date.now(), limits = [{ id: "weekly", used: 10, duration_ms: 7 * 864e5, resets_at: now + 864e5 }];
  const p = (id, available) => ({ id, name: id, ok: true, limits, reset_credits: { available, expires_at: [] } });
  const q = (at) => ({ at, providers: [p("copilot", 0), p("codex", 2), p("codex:c2", 0)] });
  assert.deepEqual(limitRows(q(now), { now }).map((r) => r.provider), ["codex", "codex:c2", "copilot"]);
  const log = logQuota(logQuota(parseLog(null), q(now)), q(now + 1000));
  assert.deepEqual(log.events, [], "one account's count is not compared with the other's");
  assert.deepEqual(parseLog({ held: { available: 1, expires_at: [] } }).held, { codex: { available: 1, expires_at: [] } });
});
