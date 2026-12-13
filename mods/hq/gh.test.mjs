// Pure GitHub parsers behind the PR and CI chips and the PR popup, and the one gh read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkState, parsePr, parseRuns, ciVerdict, mergeReadiness, mergeMethods, failedRunId, stripAnsi, logTail, ghInfo } from "./gh.js";

const run = (name, conclusion, status = "COMPLETED", extra = {}) => ({ __typename: "CheckRun", name, workflowName: "ci", status, conclusion, detailsUrl: null, ...extra });
const ctx = (context, state) => ({ __typename: "StatusContext", context, state, targetUrl: null });
const raw = (extra = {}) => ({
  number: 7, title: "Add x", state: "OPEN", isDraft: false, headRefName: "feat/x", baseRefName: "main", additions: 3, deletions: 1, changedFiles: 2,
  reviewDecision: "", mergeStateStatus: "CLEAN", mergeable: "MERGEABLE", url: "https://github.com/a/b/pull/7", statusCheckRollup: [], ...extra,
});

test("check states: check runs and commit statuses", () => {
  assert.equal(checkState(run("a", "SUCCESS")), "ok");
  assert.equal(checkState(run("a", "FAILURE")), "fail");
  assert.equal(checkState(run("a", "TIMED_OUT")), "fail");
  assert.equal(checkState(run("a", "CANCELLED")), "fail");
  assert.equal(checkState(run("a", "SKIPPED")), "skip");
  assert.equal(checkState(run("a", "NEUTRAL")), "skip");
  assert.equal(checkState(run("a", "", "IN_PROGRESS")), "run");
  assert.equal(checkState(run("a", "", "QUEUED")), "run");
  assert.equal(checkState(ctx("ci-local", "SUCCESS")), "ok");
  assert.equal(checkState(ctx("ci-local", "PENDING")), "run");
  assert.equal(checkState(ctx("ci-local", "ERROR")), "fail");
  assert.equal(checkState({ context: "legacy", state: "FAILURE" }), "fail", "a status without __typename");
});

test("PR chip model: passed/total skip skipped checks; verdict and state", () => {
  const pr = parsePr(raw({ statusCheckRollup: [run("unit", "SUCCESS"), run("lint", "FAILURE"), run("docs", "SKIPPED"), ctx("ci-local", "SUCCESS")] }));
  assert.deepEqual([pr.passed, pr.failed, pr.pending, pr.total, pr.verdict, pr.state], [2, 1, 0, 3, "fail", "open"]);
  assert.equal(parsePr(raw({ statusCheckRollup: [run("unit", "SUCCESS"), run("e2e", "", "IN_PROGRESS")] })).verdict, "run");
  assert.equal(parsePr(raw({ statusCheckRollup: [run("unit", "SUCCESS")] })).verdict, "ok");
  assert.equal(parsePr(raw()).verdict, "none");
  assert.equal(parsePr(raw({ isDraft: true })).state, "draft");
  assert.equal(parsePr(raw({ state: "MERGED" })).state, "merged");
  assert.equal(parsePr(raw({ state: "CLOSED", isDraft: true })).state, "closed");
  assert.equal(parsePr(raw({ reviewDecision: "" })).review, null);
  assert.equal(parsePr({}), null);
  assert.equal(parsePr(null), null);
});

test("merge readiness: the first reason it cannot merge, in priority order", () => {
  const why = (extra) => mergeReadiness(parsePr(raw(extra)));
  assert.deepEqual(why({}), { ok: true, key: "readyNoChecks", detail: "" }, "no checks is said, not hidden");
  assert.deepEqual(why({ statusCheckRollup: [run("unit", "SUCCESS")] }), { ok: true, key: "ready", detail: "" });
  assert.equal(why({ isDraft: true, statusCheckRollup: [run("unit", "FAILURE")] }).key, "draft");
  assert.equal(why({ state: "MERGED" }).key, "merged");
  assert.equal(why({ mergeable: "CONFLICTING", statusCheckRollup: [run("unit", "FAILURE")] }).key, "conflicts");
  assert.deepEqual(why({ statusCheckRollup: [run("unit", "FAILURE"), run("lint", "FAILURE"), run("e2e", "", "QUEUED")] }), { ok: false, key: "checksFailed", detail: "unit, lint" });
  assert.deepEqual(why({ statusCheckRollup: [run("e2e", "", "QUEUED")] }), { ok: false, key: "checksPending", detail: "1" });
  assert.equal(why({ reviewDecision: "CHANGES_REQUESTED" }).key, "changesRequested");
  assert.equal(why({ reviewDecision: "REVIEW_REQUIRED", mergeStateStatus: "BLOCKED" }).key, "reviewRequired");
  assert.deepEqual(why({ mergeStateStatus: "BEHIND" }), { ok: false, key: "behind", detail: "main" });
  assert.equal(why({ mergeStateStatus: "BLOCKED" }).key, "blocked");
  assert.equal(why({ mergeable: "UNKNOWN" }).key, "unknown");
  assert.equal(mergeReadiness(null).ok, false);
});

test("merge methods: only those the repo allows, in a fixed order", () => {
  assert.deepEqual(mergeMethods({ mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: true }), ["merge", "squash", "rebase"]);
  assert.deepEqual(mergeMethods({ mergeCommitAllowed: false, squashMergeAllowed: true, rebaseMergeAllowed: false }), ["squash"]);
  assert.deepEqual(mergeMethods({}), []);
  assert.deepEqual(mergeMethods(null), []);
});

test("runs, CI verdict and the run to re-run or report", () => {
  const runs = parseRuns(JSON.stringify([
    { databaseId: 3, status: "in_progress", conclusion: "", name: "test", event: "push", headSha: "abcdef123", createdAt: "2026-12-14T10:00:00Z" },
    { databaseId: 2, status: "completed", conclusion: "failure", name: "test", event: "push", headSha: "1234567aa", createdAt: "2026-12-14T09:00:00Z" },
    { databaseId: 1, status: "completed", conclusion: "success", name: "test", event: "push", headSha: "0000000", createdAt: "bad" },
  ]));
  assert.deepEqual(runs.map((r) => [r.id, r.state, r.sha]), [[3, "run", "abcdef1"], [2, "fail", "1234567"], [1, "ok", "0000000"]]);
  assert.equal(runs[0].at, Date.parse("2026-12-14T10:00:00Z"));
  assert.equal(runs[2].at, null);
  assert.deepEqual(parseRuns("not json"), []);
  assert.equal(ciVerdict(null, runs), "run", "no PR: the newest run");
  assert.equal(ciVerdict(parsePr(raw({ statusCheckRollup: [run("unit", "SUCCESS")] })), runs), "ok", "a PR with checks: its checks");
  assert.equal(ciVerdict(parsePr(raw()), []), "none");
  assert.equal(failedRunId(null, runs), 2);
  const pr = parsePr(raw({ statusCheckRollup: [run("unit", "FAILURE", "COMPLETED", { detailsUrl: "https://github.com/a/b/actions/runs/99/job/5" })] }));
  assert.equal(failedRunId(pr, []), 99, "else the run a failed check links to");
  assert.equal(failedRunId(parsePr(raw()), runs.filter((r) => r.state !== "fail")), null);
});

test("log tail: ANSI stripped, CRLF folded, trailing blanks dropped, last n lines", () => {
  assert.equal(stripAnsi("\x1b[31mred\x1b[0m \x1b]8;;http://x\x07link\x1b]8;;\x07\r\n"), "red link\n");
  const log = Array.from({ length: 100 }, (_, i) => `\x1b[1mline ${i}\x1b[0m`).join("\r\n") + "\n\n  \n";
  const tail = logTail(log, 60).split("\n");
  assert.equal(tail.length, 60);
  assert.equal(tail[0], "line 40");
  assert.equal(tail.at(-1), "line 99");
  assert.equal(logTail("", 60), "");
});

test("ghInfo: missing gh, logged out, no PR, a PR with runs; always on the machine, in the repo", async () => {
  const seen = [];
  const make = (view, list = { code: 0, stdout: "[]" }) => async (cmd, args, opts) => {
    seen.push([cmd, args[0], args[1], opts.cwd, opts.on]);
    if (view instanceof Error) throw view;
    return args[0] === "pr" ? view : list;
  };
  assert.equal((await ghInfo(make(new Error("spawn gh ENOENT")), "/r", "x")).status, "missing");
  assert.equal((await ghInfo(make({ code: 4, stdout: "", stderr: "To get started with GitHub CLI, please run:  gh auth login" }), "/r", "x")).status, "auth");
  assert.deepEqual(await ghInfo(make({ code: 1, stdout: "", stderr: 'no pull requests found for branch "x"' }), "/r", "x"), { status: "ok", pr: null, runs: [] });
  assert.equal((await ghInfo(make({ code: 1, stdout: "", stderr: "HTTP 502" }), "/r", "x")).status, "error");
  const ok = await ghInfo(make({ code: 0, stdout: JSON.stringify(raw()) }, { code: 0, stdout: JSON.stringify([{ databaseId: 1, status: "completed", conclusion: "success" }]) }), "/r", "feat/x", "pi");
  assert.equal(ok.pr.number, 7);
  assert.equal(ok.runs[0].state, "ok");
  assert.deepEqual(seen.at(-1), ["gh", "run", "list", "/r", "pi"]);
  assert.deepEqual(seen.at(-2), ["gh", "pr", "view", "/r", "pi"]);
});
