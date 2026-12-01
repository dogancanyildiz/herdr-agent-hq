import { div } from "gpui-kit";
import { agents, checking, exec, focused, home, notify, run, setShared, shared, spaces, window } from "herdr";

// Recording uses ffmpeg avfoundation: macOS only. Elsewhere the buttons are not drawn.
const voiceAvailable = () => checking() || window()?.platform === "macos";
import { P } from "./kit.js";
import { t, lang } from "./i18n/index.js";

// <pure>
export function voicePrompt(spaceNames = [], agentNames = []) {
  const fixed = ["commit", "push", "merge", "branch", "worktree", "pull request", "deploy", "Codex", "Claude", "Cursor", "Herdr", "entegrasyon", "dalga", "brief"];
  const names = [...spaceNames, ...agentNames].map((s) => String(s).trim().split(/\s+/).slice(0, 3).join(" ")).filter(Boolean);
  return [...new Set(fixed.concat(names))].join(", ").slice(0, 500);
}

// What whisper says over silence or noise (Turkish YouTube captions it learned from): not speech.
const HALLUCINATIONS = [/^izlediğiniz için teşekkür ederim\.?$/i, /^abone olmayı unutmayın\.?$/i, /^altyazı[\s:]/i,
  /^thank you( for watching)?\.?$/i, /^teşekkürler\.?$/i];

export function cleanTranscript(text) {
  const out = cleanRaw(text);
  const low = out.toLocaleLowerCase("tr");
  return HALLUCINATIONS.some((re) => re.test(low)) ? "" : out;
}

function cleanRaw(text) {
  return String(text ?? "").replace(/\[BLANK_AUDIO\]/gi, " ")
    .replace(/[[(](?:müzik|music|alkış|applause|gülüşme|laughter|konuşma|inaudible|unclear)[)\]]/gi, " ")
    .replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
}

export function staleVoice(state, now, process) {
  if (!state) return true;
  if (state.status === "transcribing" && now - (state.since ?? state.started) > 200000) return true; // past whisper's 180 s timeout
  if (state.status === "starting") return state.pid ? !validFfmpeg(process, state.wav) : now - state.started > 10000;
  if (state.status === "recording") return !validFfmpeg(process, state.wav);
  return state.status !== "transcribing";
}
export function validFfmpeg(process, wav) {
  const [comm, command] = String(process ?? "").split("\n");
  return comm?.trim().split("/").at(-1) === "ffmpeg" && Boolean(command?.includes(wav));
}
export const ffmpegArgs = (wav) => ["-nostdin", "-hide_banner", "-loglevel", "error", "-f", "avfoundation", "-i", ":default", "-ac", "1", "-ar", "16000", "-t", "120", wav];
export const stopPlan = (alive, attempt) => !alive ? "done" : attempt === 39 ? "kill" : "wait";
export const restoreClipboard = (old) => old !== undefined;
export const focusDecision = (terminal, focusedTerminal) => terminal === focusedTerminal;
export const voiceDecision = (current, terminal, isChecking) => isChecking || !terminal || current?.status === "transcribing" || current?.status === "starting" ? "ignore" : current?.status === "recording" ? current.terminal === terminal ? "stop" : "busy" : "start";
// </pure>

const state = () => shared("hq.voice");
const save = (value) => setShared("hq.voice", value);
const error = (message) => notify({ title: t("voice.title"), body: message, level: "warning" });

async function processInfo(pid) {
  try {
    const [comm, command] = await Promise.all([
      exec("ps", ["-p", String(pid), "-o", "comm="]),
      exec("ps", ["-p", String(pid), "-o", "command="]),
    ]);
    return `${comm.stdout.trim()}\n${command.stdout.trim()}`;
  } catch { return null; } // couldn't ask: unknown, not dead
}

async function clearOrphan(current) {
  if (current?.pid) {
    const cmd = await processInfo(current.pid);
    if (validFfmpeg(cmd, current.wav)) {
      await exec("kill", ["-INT", String(current.pid)]).catch(() => {});
      await exec("sh", ["-c", 'sleep 6; kill -0 "$1" 2>/dev/null && kill -KILL "$1" 2>/dev/null || true', "hq-voice", String(current.pid)], { timeout: 7000 }).catch(() => {});
    }
  }
  if (current?.wav) await exec("rm", ["-f", current.wav]).catch(() => {});
  save(null);
}

async function reconcile() {
  const current = state();
  if (!current) return;
  const cmd = current.pid ? await processInfo(current.pid) : "";
  if (cmd === null) return;
  if (staleVoice(current, Date.now(), cmd)) await clearOrphan(current);
}
export const reconcileVoice = reconcile;

/**
 * Nav start (also after a reload): a "transcribing"/"stopping" state found now has lost its task (it died with
 * the old build). If the recording is on disk, transcribe it again rather than drop what was said.
 */
export async function resumeVoice(cx) {
  const current = state();
  if (!current || !["transcribing", "stopping"].includes(current.status)) return reconcile();
  const file = current.wav ? await exec("test", ["-f", current.wav]).catch(() => ({ code: 1 })) : { code: 1 };
  if (file.code || current.status === "stopping") return clearOrphan(current);
  stopRecording(current, cx, true, true);
}

export async function voiceTick(cx) {
  const current = state();
  if (current?.status !== "recording") return;
  if ((Date.now() - current.started) / 1000 >= 119) return stopRecording(current, cx);
  const info = await processInfo(current.pid);
  if (info !== null && !validFfmpeg(info, current.wav)) {
    await clearOrphan(current);
    error(t("voice.micError"));
  }
}

function startRecording(terminal, cx) {
  const started = Date.now(), wav = `${home()}/.cache/hq/voice/${started}.wav`;
  save({ terminal, started, wav, status: "starting" });
  cx.spawn(async (cx) => {
    try {
      const dir = await exec("mkdir", ["-p", `${home()}/.cache/hq/voice`]);
      if (dir.code) throw new Error();
      const result = await exec("sh", ["-c", 'f=/opt/homebrew/bin/ffmpeg; test -x "$f" || f=$(command -v ffmpeg) || exit 127; "$f" "$@" >/dev/null 2>&1 & echo $!', "hq-voice", ...ffmpegArgs(wav)], { timeout: 8000 });
      const pid = result.stdout.trim();
      if (result.code || !/^\d+$/.test(pid)) throw new Error();
      if (state()?.started !== started) { // the pane closed (or a reset) while ffmpeg was starting
        await exec("sh", ["-c", 'kill -INT "$1" 2>/dev/null; (sleep 6; kill -0 "$1" 2>/dev/null && kill -KILL "$1" 2>/dev/null) >/dev/null 2>&1 &', "hq-voice", pid]).catch(() => {});
        await exec("rm", ["-f", wav]).catch(() => {});
        return;
      }
      save({ terminal, started, wav, pid, status: "starting" });
      await cx.sleep(300);
      const cmd = await processInfo(pid);
      if (!validFfmpeg(cmd, wav)) throw new Error();
      if (state()?.started !== started) {
        await exec("kill", ["-INT", pid]).catch(() => {});
        await exec("sh", ["-c", 'sleep 6; kill -0 "$1" 2>/dev/null && kill -KILL "$1" 2>/dev/null || true', "hq-voice", pid], { timeout: 7000 }).catch(() => {});
        await exec("rm", ["-f", wav]).catch(() => {});
        return;
      }
      save({ terminal, started, wav, pid, status: "recording" });
    } catch {
      await exec("rm", ["-f", wav]).catch(() => {});
      if (state()?.started === started) { save(null); error(t("voice.micError")); }
    }
  });
}

function stopRecording(current, cx, transcribe = true, resumed = false) {
  const { terminal, pid, wav, started } = current;
  save({ ...current, status: transcribe ? "transcribing" : "stopping", since: Date.now() });
  cx.spawn(async (cx) => {
    try {
      const cmd = await processInfo(pid);
      if (validFfmpeg(cmd, wav)) {
        await exec("kill", ["-INT", String(pid)]);
        for (let i = 0; i < 40; i += 1) {
          await cx.sleep(150);
          const alive = await exec("kill", ["-0", String(pid)]).catch(() => ({ code: 1 }));
          const plan = stopPlan(alive.code === 0, i);
          if (plan === "done") break;
          if (plan === "kill") { await exec("kill", ["-KILL", String(pid)]).catch(() => {}); break; }
        }
      } else if (!resumed && Date.now() - started < 120000) {
        throw new Error(t("voice.recordingMissing"));
      }
      if (!transcribe) return;
      const file = await exec("test", ["-f", wav]);
      if (file.code) throw new Error(t("voice.fileMissing"));
      const model = `${home()}/.cache/whisper/ggml-large-v3-turbo.bin`;
      const prompt = voicePrompt(spaces().map((s) => s.name), agents().map((a) => a.title));
      // Speech language follows the UI language; whisper-cli from Homebrew, else PATH.
      const speech = lang() ?? "en";
      const result = await exec("sh", ["-c", 'w=/opt/homebrew/bin/whisper-cli; test -x "$w" || w=$(command -v whisper-cli) || exit 127; exec "$w" "$@"', "hq-voice",
        "-m", model, "-l", speech, "-nt", "-np", "-f", wav, "--prompt", prompt], { timeout: 180000 });
      if (result.code) throw new Error(t("voice.whisperFailed"));
      const text = cleanTranscript(result.stdout);
      if (!text) { error(t("voice.noSpeech")); return; }
      run("pane.focus", { terminal });
      for (let i = 0; i < 10 && !focusDecision(terminal, focused()?.terminal); i += 1) await cx.sleep(50);
      if (!focusDecision(terminal, focused()?.terminal)) {
        cx.write_to_clipboard(text);
        error(t("voice.clipboard"));
        return;
      }
      const old = cx.read_from_clipboard();
      cx.write_to_clipboard(text);
      run("terminal.paste");
      if (restoreClipboard(old)) cx.timer.after(400, (cx) => cx.write_to_clipboard(old));
    } catch (e) { error(e?.message === t("voice.fileMissing") ? e.message : t("voice.whisperFailed")); }
    finally {
      await exec("rm", ["-f", wav]).catch(() => {});
      if (state()?.started === started) save(null);
    }
  });
}

export function toggleVoice(terminal, cx) {
  const current = state(), action = voiceDecision(current, terminal, checking());
  if (action === "ignore") return;
  if (action === "busy") { error(t("voice.busy")); return; }
  if (action === "stop") return stopRecording(current, cx);
  startRecording(terminal, cx);
}

export async function voiceCommand(cx, req) {
  if (!voiceAvailable()) return; // key binding on a non-macOS machine: nothing to record with
  if (shared("hq.demo") === true) return;
  await reconcile();
  const request = req ?? { terminal: focused()?.terminal };
  if (req && shared("hq.voiceReq")?.at === req.at) setShared("hq.voiceReq", null);
  if (agents().some((a) => a.address === request.terminal)) toggleVoice(request.terminal, cx);
}

export function voiceButton(terminal, pane) {
  if (!voiceAvailable()) return div();
  const current = state(), active = current?.terminal === terminal;
  const recording = active && current.status === "recording";
  const label = recording ? `● ${Math.floor((Date.now() - current.started) / 1000)}s` : active ? "…" : "🎤";
  return div().id(`ph-voice-${pane}`).px(5).cursor_pointer().tooltip(recording ? t("voice.stop") : t("voice.write"))
    .text_color(recording ? P.red : P.mut).hover((s) => s.text_color(P.accent).bg(P.raised))
    .on_click((_e, cx) => { cx.stop_propagation(); setShared("hq.voiceReq", { terminal, at: Date.now() }); }).child(label);
}

export async function closeVoice(terminal, cx) {
  const current = state();
  if (current?.terminal === terminal && ["recording", "starting"].includes(current.status)) {
    const pid = current.pid;
    if (pid && validFfmpeg(await processInfo(pid), current.wav)) {
      await exec("sh", ["-c", 'kill -INT "$1" 2>/dev/null || exit; (sleep 6; kill -0 "$1" 2>/dev/null && kill -KILL "$1" 2>/dev/null) >/dev/null 2>&1 &', "hq-voice", String(pid)]).catch(() => {});
    }
    await exec("rm", ["-f", current.wav]).catch(() => {});
    if (state()?.started === current.started) save(null);
  }
}

/** The agent a status bar click speaks to: the focused one, else the one Herdr last focused. */
export const targetAgent = () => {
  const list = agents(), f = focused()?.terminal;
  return (list.find((a) => a.address === f) ?? list.find((a) => a.focused))?.address ?? null;
};

/** Status bar: always there. Idle voice records for the focused agent; while recording it shows the time
 *  and stops on click, whatever screen or tab is shown. */
export function voiceStatusButton() {
  if (!voiceAvailable()) return div();
  const current = state();
  const rec = current && ["recording", "starting"].includes(current.status);
  const busy = current?.status === "transcribing" || current?.status === "stopping";
  const secs = rec && current.status === "recording" ? ` ${Math.floor((Date.now() - current.started) / 1000)}s` : "";
  const label = rec ? `● ${t("voice.recording")}${secs}` : busy ? `… ${t("voice.transcribingShort")}` : `🎤 ${t("voice.label")}`;
  return div().id("st-voice").flex_none().px(8).h(20).flex().items_center().cursor_pointer().font_semibold()
    .text_color(rec ? P.red : busy ? P.mut : P.fg).border(1).border_color(rec ? P.red : P.line2)
    .hover((s) => s.border_color(P.accent))
    .tooltip(rec ? t("voice.stop") : busy ? t("voice.transcribing") : t("voice.statusTooltip"))
    .on_click((_e, cx) => {
      cx.stop_propagation();
      if (busy) return;
      const terminal = rec ? current.terminal : targetAgent();
      if (!terminal) { notify({ title: t("voice.title"), body: t("voice.selectAgent"), level: "warning" }); return; }
      setShared("hq.voiceReq", { terminal, at: Date.now() });
    })
    .child(label);
}
