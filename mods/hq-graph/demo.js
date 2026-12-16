// Sample history for HQ's demo mode: the panel shows it and runs no git there.
// Repository and branch match hq.demoGit in mods/hq/fixtures.js (the top bar).
import { shared } from "herdr";

export const isDemo = () => shared("hq.demo") === true;

const HOUR = 3600, DAY = 24 * HOUR;
const BRANCH = "feat/remote-project", ROOT = "/demo/acme-api";
const IDS = ["3f9a1c7e", "b07d52e4", "81c4f9a0", "5e2ab716", "d94061fc", "42f8c35b", "8b1e7d29", "16a5e0c8", "e4730b9d", "3ac6182f", "9c05da63", "61be4f17"];
const id = (i) => IDS[i - 1].repeat(5);
const branch = (name, head = false) => ({ kind: "branch", name, head });
const remote = (name) => ({ kind: "remote", name: `origin/${name}` });
// [parents, author, age in seconds, subject, refs, files as [status, path, added, removed]]
const HISTORY = [
  [[2], "Alex", 20 * 60, "Open a new project on a connected machine", [branch(BRANCH, true)], [["M", "src/projects/open.ts", 48, 9], ["A", "src/projects/machine.ts", 61, 0]]],
  [[3], "Alex", 2 * HOUR, "Pick the machine in the new project dialog", [], [["M", "src/ui/new-project.tsx", 37, 4]]],
  [[4], "Sam", 5 * HOUR, "Cover machine picking with tests", [remote(BRANCH)], [["A", "tests/machine.test.ts", 74, 0]]],
  [[8], "Alex", DAY, "List connected machines over the API", [], [["M", "src/api/machines.ts", 29, 2]]],
  [[6], "Sam", DAY + 3 * HOUR, "Changelog for 0.3.0", [branch("main"), remote("main"), { kind: "tag", name: "v0.3.0" }], [["M", "CHANGELOG.md", 14, 0]]],
  [[8, 7], "Sam", DAY + 4 * HOUR, "Merge pull request #9 from acme/fix/retry", [], [["M", "src/net/client.ts", 22, 6]]],
  [[9], "Robin", 2 * DAY, "Retry a dropped connection once", [], [["M", "src/net/client.ts", 22, 6]]],
  [[9], "Alex", 2 * DAY + 2 * HOUR, "Keep the last open project per machine", [], [["M", "src/projects/store.ts", 18, 3]]],
  [[10], "Robin", 3 * DAY, "Show each machine's status in the sidebar", [], [["M", "src/ui/sidebar.tsx", 41, 12]]],
  [[11], "Sam", 4 * DAY, "Add the machine registry", [], [["A", "src/machines/registry.ts", 96, 0]]],
  [[12], "Alex", 6 * DAY, "Set up continuous integration", [], [["A", ".github/workflows/test.yml", 32, 0]]],
  [[], "Alex", 8 * DAY, "Initial commit", [], [["A", "README.md", 12, 0]]],
];
const CHANGES = [["M", "src/projects/open.ts", 12, 3], ["M", "src/ui/new-project.tsx", 5, 1], ["A", "src/projects/recent.ts", 0, 0]];

// What graph.js reads from a folder. all: false keeps only HEAD's history, as Current does.
export function demoFolder({ all }, now = Date.now() / 1000) {
  let base = HISTORY.map(([parents, author, age, subject, refs], i) => ({ hash: id(i + 1), parents: parents.map(id), author,
    email: `${author.toLowerCase()}@acme.example`, time: Math.floor(now - age), refs, subject, head: refs.some((r) => r.head) }));
  if (!all) {
    const reached = new Set([base[0].hash]);
    base = base.filter((c) => reached.has(c.hash) && c.parents.map((p) => reached.add(p)));
  }
  return { root: ROOT, on: null, cwd: ROOT, base, limit: base.length, hasMore: false, head: id(1), current: BRANCH,
    branches: [BRANCH, "main"], remoteNames: ["origin"],
    files: CHANGES.map(([status, path], i) => ({ path, status, untracked: i === 2, staged: false })) };
}

export function demoDetails(commit) {
  const files = (list) => list.map(([status, path, add, del]) => ({ status, path, add, del }));
  if (commit.uncommitted) return { files: files(CHANGES), more: 0 };
  const i = HISTORY.findIndex((_c, k) => id(k + 1) === commit.hash), [, author, , subject, , changed] = HISTORY[i];
  return { author, email: `${author.toLowerCase()}@acme.example`, committer: author, message: subject, files: files(changed), more: 0 };
}
