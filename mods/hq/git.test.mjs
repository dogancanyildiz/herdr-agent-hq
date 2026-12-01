import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStatus, countWorktrees } from "./git.js";

test("branch, upstream, ahead/behind and change counts", () => {
  const s = parseStatus(["# branch.oid abc", "# branch.head feat/x", "# branch.upstream origin/feat/x", "# branch.ab +2 -1",
    "1 .M N... 100644 100644 100644 a b src/a.js", "2 R. N... 100644 100644 100644 a b R100 new\told", "u UU N... 1 2 3 4 a b c conflict.js", "? notes.txt", "! ignored.log"].join("\n"));
  assert.deepEqual(s, { branch: "feat/x", upstream: "origin/feat/x", ahead: 2, behind: 1, changes: 4, untracked: 1 });
});

test("no upstream leaves it null and counts stay zero", () => {
  const s = parseStatus("# branch.oid abc\n# branch.head main\n");
  assert.equal(s.upstream, null);
  assert.equal(s.ahead + s.behind + s.changes, 0);
});

test("detached head is named, worktrees are counted", () => {
  assert.equal(parseStatus("# branch.head (detached)").branch, "detached");
  assert.equal(countWorktrees("worktree /a\nHEAD 1\nbranch refs/heads/main\n\nworktree /b\nHEAD 2\n"), 2);
  assert.equal(countWorktrees(""), 0);
});
