import { describe, it } from "node:test";
import en from "./i18n/en.js";
import tr from "./i18n/tr.js";
import assert from "node:assert/strict";
import { resetLabel, dailySeries, setupGaps, shortProviderName } from "./boards.js";

const HOUR_MS = 3600e3;
const DAY_MS = 864e5;
const translate = (locale, key, params = {}) => String(locale.strings[key]).replace(/\{([^}]+)\}/g, (_, k) => params[k] ?? `{${k}}`);
const enT = (key, params) => translate(en, key, params);
const trT = (key, params) => translate(tr, key, params);

describe("resetLabel", () => {
  it("localizes countdown and weekday clock", () => {
    const now = 1_000_000_000_000;
    assert.equal(resetLabel(now + 2.4 * HOUR_MS, now, trT), "2 sa 24 dk");
    assert.equal(resetLabel(now + 45 * 60_000, now, trT), "45 dk");
    assert.equal(resetLabel(now, now, trT), "şimdi");
    assert.equal(resetLabel(now - 1, now, trT), "şimdi");
    assert.equal(resetLabel(now + 2.4 * HOUR_MS, now, enT), "2h 24m");
    const local = new Date(2026, 11, 3, 10, 0, 0);
    assert.equal(resetLabel(local.getTime(), local.getTime() - 3 * DAY_MS, trT), "Perşembe 10:00");
    assert.equal(resetLabel(local.getTime(), local.getTime() - 3 * DAY_MS, enT), "Thursday 10:00");
  });
});

describe("dailySeries", () => {
  const at = new Date(2026, 11, 2, 9).getTime();
  it("fills quiet days with zero up to today, across a month's end", () => {
    const days = dailySeries([{ date: "2026-11-29", saved: 5 }, { date: "2026-12-01", saved: 7 }], at);
    assert.deepEqual(days.map((x) => [x.day.getDate(), x.saved]), [[29, 5], [30, 0], [1, 7], [2, 0]]);
  });
  it("keeps the last n days; no data gives no days", () => {
    assert.deepEqual(dailySeries([{ date: "2026-01-01", saved: 5 }, { date: "2026-12-02", saved: 1 }], at, 3).map((x) => x.saved), [0, 0, 1]);
    assert.deepEqual([dailySeries([], at), dailySeries(null, at)], [[], []]);
  });
});

describe("setupGaps", () => {
  it("names partial and missing tools, leaves out agents with none of them", () => {
    assert.deepEqual(setupGaps([
      { agent: "Claude Code", rtk: "full", ponytail: "full", ctx: "full" }, { agent: "Cursor", rtk: "full", ponytail: "partial", ctx: "none" },
      { agent: "opencode", rtk: "none", ponytail: "none", ctx: "none" }, { agent: "Codex", rtk: "full", ponytail: "full", ctx: undefined },
    ]), [{ agent: "Cursor", missing: [["ponytail", "partial"], ["ctx", "none"]] }]);
    assert.deepEqual(setupGaps(null), []);
  });
});

describe("shortProviderName", () => {
  it("keeps the first word", () => {
    assert.deepEqual(["Claude Code", "Codex", ""].map(shortProviderName), ["Claude", "Codex", ""]);
  });
});
