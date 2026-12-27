import { test } from "node:test";
import assert from "node:assert/strict";
import { alertMessage, dayVerdict, jobWhen, scheduledJobsEmpty, scheduledJobsLoading } from "./opsview.js";

test("a day is as bad as its worst mark; unmeasured time is not called healthy", () => {
  assert.equal(dayVerdict(["ok", "warn", "down", "gap"]), "outage");
  assert.equal(dayVerdict(["ok", "gap", "warn"]), "warning");
  assert.equal(dayVerdict(["ok", "gap"]), "gap");
  assert.equal(dayVerdict(["ok"]), "ok");
  assert.deepEqual([dayVerdict([]), dayVerdict(undefined)], [null, null]);
});

test("a job says when it runs, or how often when the next run is unknown", () => {
  assert.deepEqual(jobWhen({ in_hours: 3.25 }), ["ops.inHours", 3]);
  assert.deepEqual(jobWhen({ in_hours: 0.5 }), ["ops.inMinutes", 30]);
  assert.deepEqual(jobWhen({ in_hours: 0.999 }), ["ops.inHours", 1]);
  assert.deepEqual(jobWhen({ interval_hours: 6 }), ["ops.everyHours", 6]);
  assert.deepEqual(jobWhen({ interval_hours: 0.25 }), ["ops.everyMinutes", 15]);
});

test("legacy disk alert text becomes a locale key; coded alerts keep parameters", () => {
  const calls = [];
  const t = (key, params) => (calls.push([key, params]), key);
  assert.equal(alertMessage({ text: "disk %81, eşik %80" }, t), "ops.alert.diskThreshold");
  assert.deepEqual(calls.pop(), ["ops.alert.diskThreshold", { value: "81", threshold: "80" }]);
  assert.equal(alertMessage({ code: "machineUnreachable" }, t), "ops.alert.machineUnreachable");
});

test("scheduled jobs distinguish an empty list from upcoming jobs", () => {
  assert.equal(scheduledJobsEmpty([]), true);
  assert.equal(scheduledJobsEmpty(undefined), false);
  assert.equal(scheduledJobsLoading(undefined), true);
  assert.equal(scheduledJobsLoading([]), false);
  assert.equal(scheduledJobsEmpty([{ name: "Backup", in_hours: 1 }]), false);
});
