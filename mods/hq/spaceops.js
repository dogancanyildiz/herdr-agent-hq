// One-shot actions behind sidebar and menu buttons: open a space for a department or project,
// and move a running terminal into another space (its tab moves; its folder can't).
// Both take an AsyncContext (from cx.spawn) and are awaited.

import { spaces, terminals, run, exec, home, shared, setShared } from "herdr";
import { moveSpace } from "./orgstore.js";
import { naturalDept } from "./org.js";

// <pure>
/** Path separators and leading dots can't make a folder name. */
export function folderName(name) {
  return String(name ?? "").trim().replace(/[/\\]+/g, "-").replace(/^\.+/, "").trim();
}
// </pure>

export const devRoot = () => `${home()}/Development`;

/**
 * Opens a Herdr space `name` starting in `folder` (made first when `mkdir`) and files it under
 * `dept`. Returns the new space id, or null. run() returns nothing, so the space is found by its
 * id not being there before. `machine` (a name from machines()) opens it there: `folder` is then a
 * folder on that machine, or none for its home.
 */
export async function openSpace(cx, { name, folder, dept, mkdir = false, focus = true, machine = null }) {
  if (mkdir) {
    const r = await exec("mkdir", ["-p", folder]);
    if (r?.code !== 0) return null;
  }
  if (machine && folder?.startsWith("~")) {
    // shortcut: "~" is expanded through sh, so not on a Windows machine; ask its shell when one is added.
    const r = await exec("sh", ["-c", 'printf %s "$HOME"'], { on: machine, timeout: 8000 }).catch(() => null);
    const there = r?.code === 0 ? String(r.stdout).trim() : "";
    if (!there) return null;
    folder = there + folder.slice(1);
  }
  const before = new Set(spaces().map((s) => s.id));
  // machine "": this computer, whatever is shown. No folder: that machine's home.
  run("space.new", { name, focus, machine: machine ?? "", ...(folder ? { folder } : {}) });
  // Another machine answers over ssh, so its space gets longer to show up.
  for (let i = 0; i < (machine ? 50 : 15); i++) {
    const sp = spaces().find((s) => !before.has(s.id) && s.name === name && (s.machine ?? null) === machine);
    if (sp) {
      setShared("hq.org", moveSpace(shared("hq.org"), sp.id, dept, naturalDept(sp)));
      return sp.id;
    }
    await cx.sleep(200);
  }
  return null;
}

const labelOf = (address) => terminals().find((x) => x.address === address);

/**
 * Moves a running local terminal into space `spaceId` as a new tab: park it (applies async),
 * wait until its herdr.space label is gone, show the target space, keep it there, then wait for
 * the label to name the target. Returns an error message, or null.
 */
export async function moveTerminal(cx, address, spaceId) {
  run("terminal.park", { terminal: address });
  // A park can't be cancelled: wait long (local parks land in well under a second) rather than
  // give up and leave a parked terminal with no tab.
  let parked = false;
  for (let i = 0; i < 400 && !parked; i++) {
    await cx.sleep(150);
    const t = labelOf(address);
    if (!t || t.state === "exited" || t.state === "ended") return "terminal_closed";
    parked = !t.labels?.["herdr.space"];
  }
  if (!parked) return "terminal_park_failed";
  run("space.select", { id: spaceId });
  run("terminal.keep", { terminal: address, place: "tab" });
  for (let i = 0; i < 20; i++) {
    await cx.sleep(150);
    const at = labelOf(address)?.labels?.["herdr.space"];
    if (at === spaceId) return null;
    if (at) return "terminal_moved_elsewhere";
  }
  return "terminal_open_failed";
}
