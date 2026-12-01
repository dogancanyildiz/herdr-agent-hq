import { test } from "node:test";
import assert from "node:assert/strict";
import { alertMessage, cpuSegments, metricValue, scheduledJobsEmpty, scheduledJobsLoading } from "./opsview.js";

test("unknown metrics remain unknown while numeric metrics are clamped", () => {
  assert.equal(metricValue(null), null);
  assert.equal(metricValue(undefined), null);
  assert.equal(metricValue(0), 0);
  assert.equal(metricValue(130), 100);
});

test("CPU chart leaves gaps for null samples without moving later points", () => {
  assert.deepEqual(cpuSegments([20, null, 40, 60]), [
    [[0, 0.2]],
    [[2 / 3, 0.4], [1, 0.6]],
  ]);
  assert.deepEqual(cpuSegments([null, null]), []);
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
