import { test } from "node:test";
import assert from "node:assert/strict";
import { addDepartment, emptyStore } from "./orgstore.js";
import { addedDepartment, departmentZones, visibleAgentSeats } from "./treehelpers.js";

test("department rows include projects, real-space rooms and occupied rooms", () => {
  const occupied = { agent: { address: "a1" }, stand: false };
  const zones = [
    { id: "hidden", kind: "dept", dept: "dev", space: null, seats: [] },
    { id: "occupied", kind: "dept", dept: "dev", space: null, seats: [occupied] },
    { id: "space", kind: "dept", dept: "dev", space: "s1", seats: [] },
    { id: "project", kind: "project", dept: "dev", space: null, seats: [] },
    { id: "shared", kind: "shared", dept: "dev", space: "s2", seats: [] },
    { id: "other", kind: "project", dept: "ops", space: "s3", seats: [] },
  ];
  assert.deepEqual(departmentZones(zones, "dev").map((z) => z.id), ["occupied", "space", "project"]);
});

test("expanded rows show occupied agent seats, never stands", () => {
  const occupied = { agent: { address: "a1" }, stand: false };
  assert.deepEqual(visibleAgentSeats([
    { agent: null, stand: false },
    { agent: { address: "a2" }, stand: true },
    occupied,
  ]), [occupied]);
});

test("rejected department names cannot open a department room", () => {
  const prior = addDepartment(emptyStore(), "Tasarım");
  for (const name of ["DEV", "development", "OPS", "Ortak Alan", "TasarıM"]) {
    const next = addDepartment(prior, name);
    assert.equal(addedDepartment(prior, next), null, name);
  }
});
