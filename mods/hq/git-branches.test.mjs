// Pure git parsers behind the branch switcher: for-each-ref lines, upstream tracking, worktree map,
// refusal detection, ages, and who works where.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBranches, parseTrack, worktreeBranches, blockedByChanges, okBranchName, age, agentIn, spaceFor, under, isGithubUrl, gitInfo } from "./git.js";

const line = (ref, up = "", track = "", at = 0, head = "") => [ref, up, track, String(at), head].join("\t");

test("upstream track: ahead, behind, both, gone, none", () => {
  assert.deepEqual(parseTrack("[ahead 1, behind 2]"), { ahead: 1, behind: 2, gone: false });
  assert.deepEqual(parseTrack("[ahead 3]"), { ahead: 3, behind: 0, gone: false });
  assert.deepEqual(parseTrack("[behind 4]"), { ahead: 0, behind: 4, gone: false });
  assert.deepEqual(parseTrack("[gone]"), { ahead: 0, behind: 0, gone: true });
  assert.deepEqual(parseTrack(""), { ahead: 0, behind: 0, gone: false });
});

test("branch list: current first then newest; remote-only skips tracked, same-named and HEAD", () => {
  const { local, remote } = parseBranches([
    line("refs/heads/old", "origin/old", "[gone]", 100),
    line("refs/heads/main", "origin/main", "[ahead 1, behind 2]", 300),
    line("refs/heads/feat/x", "", "", 500, "*"),
    line("refs/heads/newer", "origin/newer", "", 900),
    line("refs/remotes/origin/HEAD", "", "", 0),
    line("refs/remotes/origin/main", "", "", 300),
    line("refs/remotes/origin/newer", "", "", 900),
    line("refs/remotes/origin/feat/x", "", "", 400),
    line("refs/remotes/upstream/fix/ui", "", "", 700),
    line("refs/remotes/origin/fix/old", "", "", 200),
    "",
  ].join("\n"));
  assert.deepEqual(local.map((b) => b.name), ["feat/x", "newer", "main", "old"]);
  assert.equal(local[0].current, true);
  assert.equal(local[0].upstream, null);
  assert.deepEqual({ ...local[2], at: 0 }, { name: "main", current: false, upstream: "origin/main", ahead: 1, behind: 2, gone: false, at: 0 });
  assert.equal(local[2].at, 300000, "seconds become ms");
  assert.equal(local[3].gone, true);
  // origin/feat/x: a local branch has that name even without tracking it.
  assert.deepEqual(remote.map((r) => [r.name, r.remote, r.branch]), [["upstream/fix/ui", "upstream", "fix/ui"], ["origin/fix/old", "origin", "fix/old"]]);
  assert.deepEqual(parseBranches(""), { local: [], remote: [] });
});

test("worktree list: branch -> path; detached and bare checkouts are left out", () => {
  const map = worktreeBranches([
    "worktree /r/acme", "HEAD a", "branch refs/heads/main", "",
    "worktree /r/wt/feat x", "HEAD b", "branch refs/heads/feat/x", "",
    "worktree /r/wt/det", "HEAD c", "detached", "",
    "worktree /r/bare", "bare", "",
  ].join("\n"));
  assert.deepEqual(map, { main: "/r/acme", "feat/x": "/r/wt/feat x" });
});

test("a switch refused for local changes is recognised, in English or by exit code 1 on a dirty tree; other errors are not", () => {
  assert.ok(blockedByChanges({ code: 1, stderr: "error: Your local changes to the following files would be overwritten by checkout:\n\ta.js\nPlease commit your changes or stash them before you switch branches." }));
  assert.ok(blockedByChanges({ code: 1, stderr: "error: The following untracked working tree files would be overwritten by checkout:" }));
  // A Turkish git (real output from a throwaway repo).
  const tr = { code: 1, stderr: "hata: Çıkış ile aşağıdaki dosyalardaki yerel değişikliklerin üzerine yazılacak:\n\ta.txt\nLütfen dal değiştirmeden önce değişikliklerinizi işleyin veya zulalayın.\nİptal ediliyor\n" };
  assert.ok(blockedByChanges(tr, 1));
  assert.ok(!blockedByChanges(tr, 0), "a clean tree cannot be the reason");
  assert.ok(!blockedByChanges({ code: 128, stderr: "fatal: invalid reference: nope" }, 3));
  assert.ok(!blockedByChanges({ code: 128, stderr: "fatal: 'feat' is already checked out at '/r/wt'" }, 3));
});

test("branch names that git would read as options are refused", () => {
  assert.ok(okBranchName("feat/x"));
  for (const bad of ["", "-d", "--force", "a b"]) assert.ok(!okBranchName(bad), bad);
});

test("ages: now, minutes, hours, days, weeks", () => {
  const now = 1e12;
  assert.deepEqual(age(now - 30e3, now), { unit: "now", n: 0 });
  assert.deepEqual(age(now - 5 * 60e3, now), { unit: "m", n: 5 });
  assert.deepEqual(age(now - 3 * 3600e3, now), { unit: "h", n: 3 });
  assert.deepEqual(age(now - 4 * 86400e3, now), { unit: "d", n: 4 });
  assert.deepEqual(age(now - 15 * 86400e3, now), { unit: "w", n: 2 });
  assert.deepEqual(age(now + 5000, now), { unit: "now", n: 0 }, "a clock ahead is now");
});

test("who works where: path containment, branch, machine prefix", () => {
  assert.ok(under("/r/acme", "/r/acme") && under("/r/acme/src", "/r/acme") && !under("/r/acme-api", "/r/acme") && !under(null, "/r"));
  const panes = [
    { pane: "p1", tab: "t1", terminal: "a1", cwd: "/r/acme-api", branch: "main" },
    { pane: "p2", tab: "t2", terminal: "a2", cwd: "/r/acme/src", branch: "dev" },
    { pane: "pi/p3", tab: "pi/t3", terminal: "pi/a3", cwd: "/r/acme", branch: "main" },
    { pane: "p4", tab: "t4", terminal: "sh", cwd: "/r/acme", branch: "main" },
  ];
  const agents = [{ address: "a1" }, { address: "a2" }, { address: "pi/a3" }];
  assert.equal(agentIn(panes, agents, { path: "/r/acme" })?.address, "a2");
  assert.equal(agentIn(panes, agents, { path: "/r/acme", branch: "main" }), null, "a shell is not an agent; acme-api is not under acme");
  assert.equal(agentIn(panes, agents, { path: "/r/acme", branch: "main", machine: "pi" })?.address, "pi/a3");
  const spaces = [{ id: "s1", folder: "/x", tabs: [{ id: "t2" }] }, { id: "s2", folder: "/r/wt", tabs: [] }, { id: "pi/s3", machine: "pi", folder: "/r/acme", tabs: [] }];
  assert.equal(spaceFor("/r/acme", spaces, panes)?.id, "s1", "a pane working there wins");
  assert.equal(spaceFor("/r/wt", spaces, panes)?.id, "s2", "else the space's folder");
  assert.equal(spaceFor("/r/acme", spaces, panes, "pi")?.id, "pi/s3", "only that machine's spaces");
  assert.equal(spaceFor("/nowhere", spaces, panes), null);
});

test("GitHub remotes over https and ssh; others are not", () => {
  for (const u of ["https://github.com/a/b.git", "git@github.com:a/b.git", "ssh://git@github.com/a/b"]) assert.ok(isGithubUrl(u), u);
  for (const u of ["git@gitlab.com:a/b.git", "https://notgithub.com/a/b", "", null]) assert.ok(!isGithubUrl(u), String(u));
});

test("gitInfo asks the upstream's remote for its URL, on the space's machine", async () => {
  const calls = [];
  const exec = async (cmd, args, opts) => {
    calls.push([args.slice(2).join(" "), opts.on]);
    const sub = args[2];
    if (sub === "rev-parse") return { code: 0, stdout: "/r/acme\n" };
    if (sub === "status") return { code: 0, stdout: "# branch.head main\n# branch.upstream up/main\n# branch.ab +1 -0\n" };
    if (sub === "worktree") return { code: 0, stdout: "worktree /r/acme\n" };
    if (sub === "remote") return args[4] === "up" ? { code: 0, stdout: "git@github.com:a/acme.git\n" } : { code: 2, stdout: "" };
    return { code: 1, stdout: "" };
  };
  const g = await gitInfo(exec, "/r/acme/src", "pi");
  assert.equal(g.github, true);
  assert.equal(g.remoteUrl, "git@github.com:a/acme.git");
  assert.equal(g.repo, "acme");
  assert.ok(calls.every(([, on]) => on === "pi"));
  assert.equal(await gitInfo(async () => ({ code: 128, stdout: "" }), "/tmp"), null);
});
