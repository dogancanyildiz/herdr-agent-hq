// Git facts for the folder the shown tab works in, for the nav bar and its popups. One porcelain
// call gives branch, upstream, ahead/behind and the change count; cheap ones add the repo name,
// the worktree count and whether the remote is on GitHub. Pure parsing is exported for tests.

export function parseStatus(text) {
  const info = { branch: null, upstream: null, ahead: 0, behind: 0, changes: 0, untracked: 0 };
  for (const line of String(text ?? "").split("\n")) {
    if (line.startsWith("# branch.head ")) info.branch = line.slice(14).trim();
    else if (line.startsWith("# branch.upstream ")) info.upstream = line.slice(18).trim();
    else if (line.startsWith("# branch.ab ")) {
      const m = /\+(\d+) -(\d+)/.exec(line);
      if (m) { info.ahead = Number(m[1]); info.behind = Number(m[2]); }
    } else if (line.startsWith("? ")) { info.untracked += 1; info.changes += 1; }
    else if (/^[12u] /.test(line)) info.changes += 1;
  }
  if (info.branch === "(detached)") info.branch = "detached";
  return info;
}

export const countWorktrees = (text) => String(text ?? "").split("\n").filter((l) => l.startsWith("worktree ")).length;

// github.com over https or ssh; Enterprise hosts are not recognised.
export const isGithubUrl = (url) => /(^|[@/])github\.com[:/]/i.test(String(url ?? ""));

// Resolves to null when `cwd` is not inside a repository (or git is missing).
export async function gitInfo(exec, cwd, machine = null) {
  if (!cwd) return null;
  const git = (args) => exec("git", ["-C", cwd, ...args], { on: machine, timeout: 6000 }).catch(() => null);
  const top = await git(["rev-parse", "--show-toplevel"]);
  if (!top || top.code !== 0) return null;
  const [status, trees] = [await git(["status", "--porcelain=v2", "--branch"]), await git(["worktree", "list", "--porcelain"])];
  if (!status || status.code !== 0) return null;
  const root = top.stdout.trim(), info = parseStatus(status.stdout);
  const url = await git(["remote", "get-url", (info.upstream ?? "").split("/")[0] || "origin"]);
  const remoteUrl = url?.code === 0 ? url.stdout.trim() : null;
  return { ...info, repo: root.split("/").pop(), root, worktrees: countWorktrees(trees?.stdout), remoteUrl, github: isGithubUrl(remoteUrl) };
}

// --- branch switcher ---

// One line per ref, tab-separated: git refuses control characters in ref names.
export const BRANCH_FORMAT = ["%(refname)", "%(upstream:short)", "%(upstream:track)", "%(committerdate:unix)", "%(HEAD)"].join("\t");

// "[ahead 1, behind 2]", "[ahead 1]", "[gone]" or "".
export function parseTrack(track) {
  const s = String(track ?? "");
  return { ahead: Number(/ahead (\d+)/.exec(s)?.[1] ?? 0), behind: Number(/behind (\d+)/.exec(s)?.[1] ?? 0), gone: /\bgone\b/.test(s) };
}

// Local branches (current first, then newest) and remote branches that no local branch tracks or names.
export function parseBranches(text) {
  const local = [], remotes = [];
  for (const line of String(text ?? "").split("\n")) {
    const [ref, upstream, track, date, head] = line.split("\t");
    if (!ref) continue;
    const at = Number(date) > 0 ? Number(date) * 1000 : null;
    if (ref.startsWith("refs/heads/")) local.push({ name: ref.slice(11), current: head === "*", upstream: upstream || null, ...parseTrack(track), at });
    else if (ref.startsWith("refs/remotes/")) {
      const name = ref.slice(13), slash = name.indexOf("/");
      if (slash > 0 && !name.endsWith("/HEAD")) remotes.push({ name, remote: name.slice(0, slash), branch: name.slice(slash + 1), at });
    }
  }
  const tracked = new Set(local.map((b) => b.upstream)), names = new Set(local.map((b) => b.name));
  const newest = (a, b) => (b.at ?? 0) - (a.at ?? 0);
  local.sort((a, b) => (Number(b.current) - Number(a.current)) || newest(a, b));
  return { local, remote: remotes.filter((r) => !tracked.has(r.name) && !names.has(r.branch)).sort(newest) };
}

// `git worktree list --porcelain` -> { branch: path } for every checked-out branch.
export function worktreeBranches(text) {
  const map = {};
  let path = null;
  for (const line of String(text ?? "").split("\n")) {
    if (line.startsWith("worktree ")) path = line.slice(9);
    else if (line.startsWith("branch refs/heads/") && path) map[line.slice(18)] = path;
  }
  return map;
}

// git refused a switch (result `r`) because local changes (tracked or untracked) would be overwritten.
// git's text is localised, so exit code 1 with a dirty tree counts too: a bad ref or a branch busy
// in another worktree is fatal (128).
export const blockedByChanges = (r, changes = 0) =>
  /would be overwritten by (checkout|switch)|commit your changes or stash them|untracked working tree files would be/i.test(String(r?.stderr ?? ""))
  || (r?.code === 1 && changes > 0);

// A name git would read as an option is never passed on.
export const okBranchName = (name) => Boolean(name) && !/^-|\s/.test(name);

// "now", minutes, hours, days or weeks since `at`; the view words it with t(`git.age.<unit>`).
export function age(at, now = Date.now()) {
  const s = Math.max(0, (now - at) / 1000);
  if (s < 60) return { unit: "now", n: 0 };
  if (s < 3600) return { unit: "m", n: Math.floor(s / 60) };
  if (s < 86400) return { unit: "h", n: Math.floor(s / 3600) };
  if (s < 604800) return { unit: "d", n: Math.floor(s / 86400) };
  return { unit: "w", n: Math.floor(s / 604800) };
}

// --- who works where ---

export const under = (cwd, path) => Boolean(cwd && path) && (cwd === path || cwd.startsWith(path.endsWith("/") ? path : `${path}/`));
// Remote pane and space ids carry a "machine/" prefix; local ones have none.
const onMachine = (id, machine) => (machine ? String(id ?? "").startsWith(`${machine}/`) : !String(id ?? "").includes("/"));

// The agent whose pane works under `path` (and on `branch`, when given) on that machine, or null.
export function agentIn(paneList, agentList, { path, branch = null, machine = null }) {
  for (const p of paneList ?? []) {
    if (!p.terminal || !under(p.cwd, path) || !onMachine(p.pane, machine) || (branch && p.branch !== branch)) continue;
    const a = (agentList ?? []).find((x) => x.address === p.terminal);
    if (a) return a;
  }
  return null;
}

// The space showing `path` on that machine: one of its panes works there, else its folder is there.
export function spaceFor(path, spaceList, paneList, machine = null) {
  const mine = (spaceList ?? []).filter((s) => (s.machine ?? null) === (machine ?? null));
  return mine.find((s) => (paneList ?? []).some((p) => (s.tabs ?? []).some((tab) => tab.id === p.tab) && under(p.cwd, path)))
    ?? mine.find((s) => under(s.folder, path)) ?? null;
}
