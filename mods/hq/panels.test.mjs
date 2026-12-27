import { describe, it } from "node:test";
import assert from "node:assert/strict";
import en from "./i18n/en.js";
const trn = (key, params = {}) => String(en.strings[key]).replace(/\{([^}]+)\}/g, (_, k) => params[k] ?? `{${k}}`);
import {
  compareVersions, equalitySentence, contextBarRatios, pickAlert, hoursAgo, shortVersion, versionHeadline,
  alertValue, clock, distributionSubline,
} from "./panels.js";

describe("compareVersions", () => {
  it("orders dotted parts numerically", () => {
    assert.equal(compareVersions("0.33.0", "0.35.0"), -1);
    assert.equal(compareVersions("0.35.0", "0.33.0"), 1);
    assert.equal(compareVersions("0.9", "0.10"), -1);
    assert.equal(compareVersions("0.10", "0.10.0"), 0);
  });
  it("null / empty → 0 base", () => {
    assert.equal(compareVersions(null, "0"), 0);
    assert.equal(compareVersions("", "0.0"), 0);
  });
});

describe("equalitySentence", () => {
  it("all synced", () => {
    assert.equal(equalitySentence([{ synced: true }, { synced: true }], trn), "2 targets are all in sync.");
  });
  it("some unsynced", () => {
    assert.equal(equalitySentence([{ synced: true }, { synced: false }, { synced: false }], trn), "2 targets out of sync.");
  });
  it("empty list", () => {
    assert.equal(equalitySentence([], trn), "0 targets are all in sync.");
    assert.equal(equalitySentence(null, trn), "0 targets are all in sync.");
  });
});

describe("contextBarRatios", () => {
  it("scales to the largest tokens", () => {
    assert.deepEqual(contextBarRatios([{ tokens: 2700 }, { tokens: 65500 }, { tokens: 223 }]), [
      (100 * 2700) / 65500, 100, (100 * 223) / 65500,
    ]);
  });
  it("empty is empty; single item 100; all-zero stays 0", () => {
    assert.deepEqual(contextBarRatios([]), []);
    assert.deepEqual(contextBarRatios([{ tokens: 42 }]), [100]);
    assert.deepEqual(contextBarRatios([{ tokens: 0 }, { tokens: 0 }]), [0, 0]);
  });
});

describe("pickAlert", () => {
  it("prefers down over warn", () => {
    assert.equal(pickAlert([
      { level: "warn", text: "disk %90" },
      { level: "down", text: "ssh down" },
    ]).level, "down");
  });
  it("an unreachable machine comes before a full disk", () => {
    assert.equal(pickAlert([{ level: "warn", code: "diskThreshold", value: 95 }, { level: "warn", code: "machineUnreachable" }]).code, "machineUnreachable");
  });
  it("same level picks highest value", () => {
    assert.equal(pickAlert([
      { level: "warn", text: "disk %70" },
      { level: "warn", text: "disk %81" },
      { level: "warn", value: 50, text: "cpu" },
    ]).text, "disk %81");
  });
  it("empty → null", () => {
    assert.equal(pickAlert([]), null);
    assert.equal(pickAlert(null), null);
  });
  it("single alert returns that alert", () => {
    const a = { level: "warn", text: "disk %10" };
    assert.equal(pickAlert([a]), a);
  });
});

describe("alertValue", () => {
  it("reads value or parses percent from text; missing → 0", () => {
    assert.equal(alertValue({ value: 81 }), 81);
    assert.equal(alertValue({ text: "disk %90" }), 90);
    assert.equal(alertValue({ text: "cpu %12,5" }), 12.5);
    assert.equal(alertValue({ text: "ssh down" }), 0);
    assert.equal(alertValue(null), 0);
  });
});

describe("hoursAgo", () => {
  const t = 1_000_000_000_000;
  it("formats", () => {
    assert.equal(hoursAgo(t, t, trn), "just now");
    assert.equal(hoursAgo(t, t + 3600e3, trn), "1 hour ago");
    assert.equal(hoursAgo(t, t + 9.5 * 3600e3, trn), "9 hours ago");
  });
  it("future then clamps to az önce", () => {
    assert.equal(hoursAgo(t + 3600e3, t, trn), "just now");
  });
});

describe("versionHeadline", () => {
  it("ready when latest > cli", () => {
    const h = versionHeadline({ cli: "0.33.0", latest: "0.35.0" }, trn);
    assert.equal(h.ready, true);
    assert.equal(h.title, "Skillshare 0.35 is ready.");
    assert.match(h.sub, /0\.33/);
  });
  it("current otherwise", () => {
    assert.equal(versionHeadline({ cli: "0.35.0", latest: "0.35.0" }, trn).ready, false);
  });
  it("missing versions", () => {
    const h = versionHeadline({}, trn);
    assert.equal(h.ready, false);
    assert.equal(h.title, "Skillshare — is up to date.");
  });
});

describe("shortVersion", () => {
  it("trims trailing .0", () => {
    assert.equal(shortVersion("0.35.0"), "0.35");
    assert.equal(shortVersion(null), "");
  });
});

describe("clock", () => {
  it("pads local hours and minutes", () => {
    const d = new Date(2026, 0, 1, 9, 5, 0);
    assert.equal(clock(d.getTime()), "09:05");
  });
});

describe("distributionSubline", () => {
  it("skips Son eşitleme when lastSync is null", () => {
    assert.equal(
      distributionSubline({ skills: 13, plugins: 2 }, null, Date.now(), trn),
      "13 skills and 2 plugins distributed from one source.",
    );
    assert.ok(!distributionSubline({ skills: 0, plugins: 0 }, undefined, Date.now(), trn).includes("Last synced"));
  });
  it("appends Son eşitleme when known", () => {
    const t = 1_000_000_000_000;
    assert.equal(
      distributionSubline({ skills: 13, plugins: 2 }, 1_000_000_000_000, 1_000_000_000_000 + 9.5 * 3600e3, trn),
      "13 skills and 2 plugins distributed from one source. Last synced 9 hours ago.",
    );
  });
});
