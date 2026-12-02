// Status-bar chip: a newer vX.Y.Z tag on the clone install.sh recorded.
import { div } from "gpui-kit";
import { appHome, checking, exec, home, notify, readTextFile, setShared, shared } from "herdr";
import { data, P } from "./kit.js";
import { t } from "./i18n/index.js";

export const UPDATE_STALE_MS = 5 * 60 * 1000;
const PULL = "GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND=\"ssh -o BatchMode=yes\" exec git -C \"$1\" pull --ff-only";
// $1 clone, $2 Herdr home. Exit code lands in update.status after install.sh, including on failure.
const INSTALL = "HERDR_APP_HOME=\"$2\" nohup sh -c 'sh \"$1/install.sh\" >\"$HOME/.cache/hq/update.log\" 2>&1; echo $? >\"$HOME/.cache/hq/update.status\"' sh \"$1\" >/dev/null 2>&1 &";

export function updateActive(stamp, now, stale = UPDATE_STALE_MS) {
  return typeof stamp === "number" && now - stamp < stale;
}

/** "ok" on update.status 0, "failed" on a non-zero code, "stale" after 5 min, otherwise still running. */
export function updateVerdict(statusText, stamp, now, stale = UPDATE_STALE_MS) {
  if (typeof stamp !== "number") return null;
  const text = statusText == null ? "" : String(statusText).trim();
  if (text === "0") return "ok";
  if (now - stamp >= stale) return "stale";
  if (!/^[0-9]+$/.test(text)) return null;
  return "failed";
}

function fail(message, cx) {
  setShared("hq.updateRun", null);
  notify({ title: t("update.title"), body: String(message || t("update.failed")).slice(0, 200), level: "error" });
  if (cx) cx.notify();
}

export function watchUpdate(cx) {
  if (checking() || shared("hq.demo") === true) return;
  const stamp = shared("hq.updateRun");
  if (updateVerdict(null, stamp, Date.now()) === "stale") {
    if (shared("hq.updateRun") === stamp) fail(t("update.failedLog"), cx);
    return;
  }
  if (!updateActive(stamp, Date.now())) return;
  return cx.spawn(async (cx2) => {
    let text = null;
    try { text = await readTextFile(`${home()}/.cache/hq/update.status`); }
    catch { text = null; }
    if (shared("hq.updateRun") !== stamp) return;
    const verdict = updateVerdict(text, stamp, Date.now());
    if (verdict === "ok") {
      setShared("hq.updateRun", null);
      cx2.notify();
    } else if (verdict === "failed") fail(t("update.failedLog"), cx2);
  });
}

export function applyUpdate(info, cx) {
  if (checking()) return;
  // install.sh reloads the mod and would drop a recording that is still in hq.voice.
  if (shared("hq.voice")) {
    notify({ title: t("update.title"), body: t("update.voiceBusy"), level: "warning" });
    return;
  }
  // One install across copies. A stamp older than 5 min is a crashed run, not a lock.
  if (updateActive(shared("hq.updateRun"), Date.now())) return;
  const source = info?.source;
  if (!source) return fail(t("update.failed"), cx);
  const started = Date.now();
  return cx.spawn(async (cx2) => {
    try {
      // Drop a previous exit code before the lock, or the 1s timer fails this run and a second click starts another.
      await exec("rm", ["-f", `${home()}/.cache/hq/update.status`]);
      if (updateActive(shared("hq.updateRun"), Date.now())) return;
      setShared("hq.updateRun", started);
      cx2.notify();
      const pull = await exec("sh", ["-c", PULL, "sh", source], { timeout: 120000 });
      if (pull?.code) {
        const detail = (pull.stderr || pull.stdout || "").trim();
        return fail(detail || t("update.failed"), cx2);
      }
      const latest = info?.latest;
      const anc = await exec("git", ["-C", source, "merge-base", "--is-ancestor", `refs/tags/${latest}`, "HEAD"]);
      if (anc?.code) return fail(t("update.notInHead", { version: latest || "" }), cx2);
      const dir = await exec("mkdir", ["-p", `${home()}/.cache/hq`]);
      if (dir?.code) return fail((dir.stderr || dir.stdout || "").trim() || t("update.failed"), cx2);
      setShared("hq.updateAt", null);
      const child = await exec("sh", ["-c", INSTALL, "sh", source, appHome()]);
      if (child?.code) return fail((child.stderr || child.stdout || "").trim() || t("update.failed"), cx2);
    } catch (e) {
      if (shared("hq.updateRun") === started) fail(e?.message || e, cx2);
    }
  });
}

export function updateChip() {
  if (shared("hq.demo") === true) return null;
  const info = data("hq.update");
  const running = updateActive(shared("hq.updateRun"), Date.now());
  if (!info?.newer && !running) return null;
  const label = running ? t("update.running") : `${info.current} → ${info.latest}`;
  return div().id("st-update").flex_none().px(8).h(20).flex().items_center().cursor_pointer()
    .border(1).border_color(P.accent).tooltip(t("update.tooltip"))
    .on_click((_e, cx) => { cx.stop_propagation(); return applyUpdate(info, cx); })
    .child(label);
}
