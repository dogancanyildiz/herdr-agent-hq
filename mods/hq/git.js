// Git facts for the folder the shown tab works in, for the nav bar. One porcelain call
// gives branch, upstream, ahead/behind and the change count; two cheap ones add the repo
// name and the worktree count. Pure parsing is exported for tests.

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

// Resolves to null when `cwd` is not inside a repository (or git is missing).
export async function gitInfo(exec, cwd, machine = null) {
  if (!cwd) return null;
  const git = (args) => exec("git", ["-C", cwd, ...args], { on: machine, timeout: 6000 }).catch(() => null);
  const top = await git(["rev-parse", "--show-toplevel"]);
  if (!top || top.code !== 0) return null;
  const [status, trees] = [await git(["status", "--porcelain=v2", "--branch"]), await git(["worktree", "list", "--porcelain"])];
  if (!status || status.code !== 0) return null;
  const root = top.stdout.trim();
  return { ...parseStatus(status.stdout), repo: root.split("/").pop(), root, worktrees: countWorktrees(trees?.stdout) };
}
