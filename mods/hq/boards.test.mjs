import { describe, it } from "node:test";
import en from "./i18n/en.js";
import tr from "./i18n/tr.js";
import assert from "node:assert/strict";
import {
  forecastTone,
  forecastTitle,
  paceSubline,
  paceNote,
  sliceShares,
  cumulativeLayers,
  resetLabel,
  topTwoCommandsLine,
  weekDayLabels,
  shortProviderName,
  rateTone,
  coverageLabel,
  periodWords,
  quotaLabel,
  usageProviders,
  providerWeek,
} from "./boards.js";

const HOUR_MS = 3600e3;
const DAY_MS = 864e5;
const WEEK_MS = 7 * DAY_MS;
const translate = (locale, key, params = {}) => String(locale.strings[key]).replace(/\{([^}]+)\}/g, (_, k) => params[k] ?? `{${k}}`);
const englishWords = (limit) => en.fmt.periodWords(limit);
const turkishWords = (limit) => tr.fmt.periodWords(limit);
const enT = (key, params) => translate(en, key, params);
const trT = (key, params) => translate(tr, key, params);
const localeFmt = (locale, key, ...args) => (locale.fmt?.[key] ?? en.fmt?.[key] ?? ((value) => value))(...args);

describe("forecastTone", () => {
  it("bands by threshold", () => {
    assert.equal(forecastTone(0), "green");
    assert.equal(forecastTone(58), "green");
    assert.equal(forecastTone(90), "yellow");
    assert.equal(forecastTone(94), "yellow");
    assert.equal(forecastTone(100), "red");
    assert.equal(forecastTone(120), "red");
  });
});

describe("periodWords and localized board copy", () => {
  it("keeps period math language-neutral and formats in both locales", () => {
    assert.equal(periodWords({ duration_ms: WEEK_MS }).days, 7);
    assert.equal(en.fmt.periodWords({ duration_ms: WEEK_MS }).this, "this week");
    assert.equal(tr.fmt.periodWords({ duration_ms: WEEK_MS }).this, "bu hafta");
    assert.equal(tr.fmt.periodWords({ duration_ms: 30 * DAY_MS, days: 30 }).accusative, "30 günlük pencereyi");
    assert.equal(tr.fmt.periodWords({ label: "30 günlük" }).days, 30);
    assert.equal(tr.fmt.periodWords({ label: "Diğer modeller · 30 günlük" }).short, "30 günlük");
    assert.equal(periodWords({ days: 30 }, turkishWords).days, 30);
  });
  it("composes neutral quota fields per locale and keeps cached labels readable", () => {
    const et = enT, tt = trT;
    const limit = { id: "win_43200", role: "weekly", days: 30, duration_ms: 30 * DAY_MS };
    assert.equal(quotaLabel(limit, et), "30-day");
    assert.equal(quotaLabel(limit, tt), "30 günlük");
    assert.equal(quotaLabel({ id: "weekly_model", role: "model", scope: "Fable" }, et), "Claude · Fable · Weekly");
    assert.equal(quotaLabel({ id: "weekly_model", role: "model", scope: "Fable" }, tt), "Claude · Fable · Haftalık");
    assert.equal(quotaLabel({ role: "weekly", scope: "other_models" }, et), "Other models · Weekly");
    assert.equal(quotaLabel({ label: "30 günlük" }, et), "30 günlük");
  });
  it("composes forecast headlines in English and Turkish", () => {
    const w = turkishWords({ duration_ms: WEEK_MS });
    assert.equal(forecastTitle("Claude", 94, w, trT, (n) => localeFmt(tr, "turkishPercentDative", n)), "Claude haftayı %94 ile kapatacak.");
    const month = turkishWords({ duration_ms: 30 * DAY_MS, days: 30, label: "30 günlük" });
    assert.equal(forecastTitle("Codex", 120, month, trT, (n) => localeFmt(tr, "turkishPercentDative", n)), "Codex 30 günlük pencereyi %120 ile kapatacak.");
    assert.equal(forecastTitle("Codex", 120, englishWords({ duration_ms: 30 * DAY_MS, days: 30 }), enT), "Codex will finish the 30-day window at 120%.");
    assert.match(paceSubline(20, 10, 95, month, trT, (n) => localeFmt(tr, "turkishPercentDative", n)), /Günde %7.*%3'e kadar/);
    assert.match(paceSubline(20, 10, 95, month, enT), /7% per day.*3% would be enough/);
    assert.equal(forecastTitle("Codex", 58, w, trT, (n) => localeFmt(tr, "turkishPercentDative", n)), "Codex %58'e gidiyor.");
    const ew = englishWords({ duration_ms: WEEK_MS });
    assert.equal(forecastTitle("Claude", 94, ew, enT, (n) => localeFmt(en, "turkishPercentDative", n)), "Claude will finish the week at 94%.");
  });
  it("composes pace notes and headlines in both locales", () => {
    const w = turkishWords({ duration_ms: WEEK_MS });
    const et = enT, tt = trT;
    assert.match(paceSubline(59, 62, 94, w, tt, (n) => localeFmt(tr, "turkishPercentDative", n)), /Günde %\d+/);
    assert.match(paceSubline(59, 62, 94, w, et, (n) => localeFmt(en, "turkishPercentDative", n)), /using \d+% per day/);
    assert.equal(paceNote(59,62,tt), "hızın 3 puan altında");
    assert.equal(paceNote(59,62,et), "3 points below pace");
  });
});

describe("usageProviders / providerWeek", () => {
  it("orders claude, codex, agy then the rest; skips no-weekly", () => {
    const quota = {
      providers: [
        { id: "agy", ok: true, limits: [{ role: "weekly" }] },
        { id: "cursor", ok: false, limits: [{ role: "weekly" }] },
        { id: "other", ok: true, limits: [{ role: "weekly" }] },
        { id: "codex", ok: true, limits: [{ role: "weekly" }] },
        { id: "claude", ok: true, limits: [{ role: "weekly" }] },
        { id: "session-only", ok: true, limits: [{ role: "session" }] },
      ],
    };
    assert.deepEqual(usageProviders(quota).map((p) => p.id), ["claude", "codex", "agy", "other"]);
    const withCopilot = { providers: [{ id: "other", ok: true, limits: [{ role: "weekly" }] }, { id: "copilot", ok: true, limits: [{ role: "weekly" }] }, { id: "agy", ok: true, limits: [{ role: "weekly" }] }] };
    assert.deepEqual(usageProviders(withCopilot).map((p) => p.id), ["agy", "copilot", "other"]);
  });
  it("selects tokens.weekly by provider id", () => {
    const tokens = { weekly: { claude: { start: 1 }, codex: { start: 2 } } };
    assert.deepEqual(providerWeek(tokens, "claude"), { start: 1 });
    assert.equal(providerWeek(tokens, "agy"), null);
    assert.equal(providerWeek(null, "claude"), null);
  });
});

describe("sliceShares", () => {
  it("scales bucket totals to used and sums to used", () => {
    const buckets = [
      [29, 8, 7, 6, 5, 4],
      [29, 8, 7, 6, 5, 4],
      null,
    ];
    const shares = sliceShares(buckets, 59);
    assert.equal(shares.reduce((a, b) => a + b, 0), 59);
    assert.deepEqual(shares, [29, 8, 7, 6, 5, 4]);
  });

  it("returns empty for no data; zeros when used is 0", () => {
    assert.deepEqual(sliceShares([], 59), []);
    assert.deepEqual(sliceShares([null, null], 59), []);
    assert.deepEqual(sliceShares([[1, 2]], 0), [0, 0]);
  });

  it("single project bucket", () => {
    assert.deepEqual(sliceShares([[10], [10]], 20), [20]);
  });
});

describe("cumulativeLayers", () => {
  it("builds stacked percent series ending at usedPct", () => {
    const buckets = [
      [10, 0],
      [10, 10],
      null,
    ];
    const { series, filled, n, nowFrac } = cumulativeLayers(buckets, 40);
    assert.equal(filled, 2);
    assert.equal(n, 3);
    assert.equal(nowFrac, 2 / 3);
    assert.equal(series.length, 2);
    // origin + 2 steps
    assert.equal(series[0].length, 3);
    const lastTotal = series[0].at(-1) + series[1].at(-1);
    assert.equal(lastTotal, 40);
    // after bucket0: running [10,0], grand at end = 30 → 10/30*40
    assert.equal(series[0][1], (10 / 30) * 40);
    assert.equal(series[1][1], 0);
  });

  it("empty / all-null buckets", () => {
    assert.deepEqual(cumulativeLayers([], 40), { series: [], filled: 0, n: 0, nowFrac: 0 });
    assert.deepEqual(cumulativeLayers([null, null], 40), { series: [], filled: 0, n: 2, nowFrac: 0 });
  });
});

describe("locale-specific Turkish grammar", () => {
  it("keeps all prior accusative and percent dative cases", () => {
    assert.equal(tr.fmt.turkishAccusative("kapak"), "kapağı");
    assert.equal(tr.fmt.turkishAccusative("pencere"), "pencereyi");
    assert.equal(tr.fmt.turkishAccusative("hafta"), "haftayı");
    assert.equal(tr.fmt.turkishAccusative("30"), "30'u");
    for (const [n, suffix] of [[0,"a"],[7,"ye"],[40,"a"],[60,"a"],[94,"e"],[58,"e"]])
      assert.equal(tr.fmt.turkishPercentDative(n), suffix);
    assert.equal(en.fmt.turkishAccusative("window"), "window");
    assert.equal(en.fmt.turkishPercentDative(58), "");
  });
  it("retains Turkish 30-day pencere wording alongside English", () => {
    const limit = { duration_ms: 30 * DAY_MS, days: 30, label: "30 günlük" };
    const w = tr.fmt.periodWords(limit);
    assert.equal(w.noun, "30 günlük pencere");
    assert.equal(w.accusative, "30 günlük pencereyi");
    assert.equal(w.this, "bu pencere");
    assert.equal(w.of, "pencerenin");
    assert.equal(w.short, "30 günlük");
    const ew = en.fmt.periodWords({ duration_ms: 30 * DAY_MS, days: 30 });
    assert.equal(ew.noun, "30-day window");
    assert.equal(ew.this, "this 30-day window");
  });
});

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

describe("topTwoCommandsLine", () => {
  const cmds = [{ cmd: "rtk read", saved: 100 }, { cmd: "rtk lint eslint", saved: 5100 }, { cmd: "rtk grep", saved: 1900 }];
  it("localizes one, two, and no command savings", () => {
    assert.equal(topTwoCommandsLine(cmds, trT), "lint ve grep toplam kazancın büyük kısmını getiriyor.");
    assert.equal(topTwoCommandsLine([{ cmd: "rtk lint", saved: 10 }], trT), "lint toplam kazancın büyük kısmını getiriyor.");
    assert.equal(topTwoCommandsLine([], trT), "Henüz komut kazancı yok.");
    assert.equal(topTwoCommandsLine(cmds, enT), "lint and grep account for most of the savings.");
    assert.equal(topTwoCommandsLine(null, enT), "No command savings yet.");
  });
});

describe("weekDayLabels / shortProviderName / rateTone / coverageLabel", () => {
  it("returns neutral weekday ids and localizes user-facing labels", () => {
    const thu = new Date(2026, 10, 26, 12, 0, 0);
    assert.deepEqual(weekDayLabels(thu.getTime()).slice(0, 3), ["thu", "fri", "sat"]);
    assert.deepEqual(weekDayLabels(thu.getTime(), { durationMs: WEEK_MS, bucketCount: 56 }).slice(0, 3), ["thu", "fri", "sat"]);
    assert.deepEqual(weekDayLabels(thu.getTime(), { durationMs: 30 * DAY_MS, bucketCount: 56 }), ["26", "30", "5", "9", "13", "17", "22", "26"]);
    assert.deepEqual(["thu","fri","sat"].map((day) => trT(`usage.day.${day}`)), ["Per","Cum","Cmt"]);
    assert.deepEqual(["thu","fri","sat"].map((day) => enT(`usage.day.${day}`)), ["Thu","Fri","Sat"]);
    assert.equal(shortProviderName("Claude Code"), "Claude");
    assert.equal(shortProviderName("Codex"), "Codex");
    assert.equal(shortProviderName(""), "");
    assert.equal(rateTone(99), "green"); assert.equal(rateTone(80), "yellow");
    assert.equal(rateTone(40), "yellow"); assert.equal(rateTone(30), "peach"); assert.equal(rateTone(10), "peach");
    assert.equal(coverageLabel("full", trT), "tam");
    assert.equal(coverageLabel("partial", trT), "kısmi");
    assert.equal(coverageLabel("none", trT), "yok");
    assert.equal(coverageLabel("full", enT), "full");
    assert.equal(coverageLabel("partial", enT), "partial");
    assert.equal(coverageLabel("none", enT), "none");
    assert.equal(coverageLabel(null, trT), "—");
  });
});
