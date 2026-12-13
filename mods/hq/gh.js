// GitHub facts for the nav bar's PR and CI chips and the PR popup, read with the `gh` CLI on the
// shown space's machine. Pure parsers are exported for tests; `ghInfo` is the one read.

export const PR_FIELDS = "number,title,state,isDraft,headRefName,baseRefName,additions,deletions,changedFiles,reviewDecision,mergeStateStatus,mergeable,statusCheckRollup,url";
export const RUN_FIELDS = "databaseId,status,conclusion,name,event,headSha,createdAt";

// One check of statusCheckRollup (a CheckRun or a commit StatusContext) -> ok | fail | run | skip.
export function checkState(c) {
  if (c?.__typename === "StatusContext" || (c?.context != null && c?.status == null)) {
    const s = String(c.state ?? "").toUpperCase();
    return s === "SUCCESS" ? "ok" : s === "PENDING" || s === "EXPECTED" ? "run" : "fail";
  }
  const status = String(c?.status ?? "").toUpperCase(), con = String(c?.conclusion ?? "").toUpperCase();
  if ((status && status !== "COMPLETED") || !con) return "run";
  if (con === "SUCCESS") return "ok";
  if (con === "SKIPPED" || con === "NEUTRAL") return "skip";
  return "fail";
}

// `gh pr view --json PR_FIELDS` -> the chip and popup model. Skipped checks are not counted.
export function parsePr(raw) {
  if (!raw || raw.number == null) return null;
  const checks = (raw.statusCheckRollup ?? []).map((c) => ({
    name: c.name ?? c.context ?? "?", workflow: c.workflowName ?? "", state: checkState(c), url: c.detailsUrl ?? c.targetUrl ?? null,
  }));
  const counted = checks.filter((c) => c.state !== "skip"), count = (s) => counted.filter((c) => c.state === s).length;
  const passed = count("ok"), failed = count("fail"), pending = count("run");
  return {
    number: raw.number, title: raw.title ?? "", url: raw.url ?? null,
    state: raw.state === "MERGED" ? "merged" : raw.state === "CLOSED" ? "closed" : raw.isDraft ? "draft" : "open",
    head: raw.headRefName ?? "", base: raw.baseRefName ?? "",
    additions: raw.additions ?? 0, deletions: raw.deletions ?? 0, files: raw.changedFiles ?? 0,
    review: raw.reviewDecision || null, mergeState: raw.mergeStateStatus ?? null, mergeable: raw.mergeable ?? null,
    checks, passed, failed, pending, total: counted.length,
    verdict: failed ? "fail" : pending ? "run" : counted.length ? "ok" : "none",
  };
}

const runState = (r) => {
  if (String(r?.status ?? "").toLowerCase() !== "completed") return "run";
  const c = String(r?.conclusion ?? "").toLowerCase();
  return c === "success" ? "ok" : c === "skipped" || c === "neutral" ? "skip" : "fail";
};

// `gh run list --json RUN_FIELDS` (text or parsed) -> newest first, as gh lists them.
export function parseRuns(raw) {
  let list = raw;
  if (typeof raw === "string") { try { list = JSON.parse(raw); } catch { list = []; } }
  return (Array.isArray(list) ? list : []).map((r) => ({
    id: r.databaseId, name: r.name ?? "", event: r.event ?? "", sha: String(r.headSha ?? "").slice(0, 7),
    at: Date.parse(r.createdAt ?? "") || null, state: runState(r),
  }));
}

// The CI chip: the PR's checks when it has any, else the newest run on this branch.
export const ciVerdict = (pr, runs) => (pr?.total ? pr.verdict : runs?.[0]?.state === "skip" ? "ok" : runs?.[0]?.state ?? "none");

// Can it merge, and if not, the first reason why: { ok, key, detail }. The key is worded by t(`pr.why.<key>`).
export function mergeReadiness(pr) {
  if (!pr) return { ok: false, key: "none", detail: "" };
  const no = (key, detail = "") => ({ ok: false, key, detail });
  if (pr.state === "merged" || pr.state === "closed" || pr.state === "draft") return no(pr.state);
  if (pr.mergeable === "CONFLICTING" || pr.mergeState === "DIRTY") return no("conflicts");
  if (pr.failed) return no("checksFailed", pr.checks.filter((c) => c.state === "fail").map((c) => c.name).join(", "));
  if (pr.pending) return no("checksPending", String(pr.pending));
  if (pr.review === "CHANGES_REQUESTED") return no("changesRequested");
  if (pr.review === "REVIEW_REQUIRED") return no("reviewRequired");
  if (pr.mergeState === "BEHIND") return no("behind", pr.base);
  if (pr.mergeState === "BLOCKED") return no("blocked");
  if (pr.mergeable === "UNKNOWN" || pr.mergeState === "UNKNOWN") return no("unknown");
  return { ok: true, key: pr.total ? "ready" : "readyNoChecks", detail: "" };
}

// `gh repo view --json mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed` -> the methods to offer.
export const mergeMethods = (raw) =>
  [["merge", "mergeCommitAllowed"], ["squash", "squashMergeAllowed"], ["rebase", "rebaseMergeAllowed"]].filter(([, k]) => raw?.[k] === true).map(([m]) => m);

// The run to re-run or report: the newest failed run, else the run a failed check links to.
export function failedRunId(pr, runs) {
  const run = (runs ?? []).find((r) => r.state === "fail");
  if (run) return run.id;
  for (const c of pr?.checks ?? []) {
    const m = c.state === "fail" && /\/actions\/runs\/(\d+)/.exec(c.url ?? "");
    if (m) return Number(m[1]);
  }
  return null;
}

// CSI and OSC escape sequences out; CRLF to LF.
export const stripAnsi = (s) => String(s ?? "")
  .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "").replace(/\r\n?/g, "\n");

// The last `n` non-trailing-blank lines of a log, without colour codes.
export function logTail(text, n = 60) {
  const lines = stripAnsi(text).split("\n");
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  return lines.slice(-n).join("\n");
}

// What an agent gets: plain English, the log fenced so it is not read as instructions.
export const failureMessage = (branch, runId, tail) =>
  `CI failed on branch ${branch} (GitHub Actions run ${runId}). Last lines of the failed job log:\n\`\`\`\n${tail}\n\`\`\`\nPlease find the cause and fix it.`;

export const authProblem = (text) => /gh auth login|not logged in|authentication required|HTTP 401/i.test(String(text ?? ""));

// gh on that machine in that folder. Resolves { status: "ok", pr, runs } or
// { status: "missing" | "auth" | "error", why } (gh not installed, logged out, anything else).
export async function ghInfo(exec, root, branch, machine = null) {
  const gh = (args) => exec("gh", args, { cwd: root, on: machine, timeout: 15000 });
  let view;
  try { view = await gh(["pr", "view", branch, "--json", PR_FIELDS]); } catch (e) { return { status: "missing", why: String(e?.message ?? e) }; }
  if (view.code !== 0 && authProblem(view.stderr)) return { status: "auth", why: view.stderr.trim() };
  let pr = null;
  if (view.code === 0) {
    try { pr = parsePr(JSON.parse(view.stdout)); } catch { return { status: "error", why: "gh pr view: bad JSON" }; }
  } else if (!/no pull requests? found/i.test(view.stderr)) return { status: "error", why: String(view.stderr ?? "").trim().slice(0, 300) };
  const list = await gh(["run", "list", "--branch", branch, "--limit", "3", "--json", RUN_FIELDS]).catch(() => null);
  return { status: "ok", pr, runs: list?.code === 0 ? parseRuns(list.stdout) : [] };
}
