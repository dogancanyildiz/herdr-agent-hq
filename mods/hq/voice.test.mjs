import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const src = fs.readFileSync(new URL("./voice.js", import.meta.url), "utf8");
const start = src.indexOf("// <pure>");
const end = src.indexOf("// </pure>");
assert.ok(start >= 0 && end > start, "pure helpers markers missing in voice.js");
const tmp = path.join(os.tmpdir(), `hq-voice-pure-${process.pid}.mjs`);
fs.writeFileSync(tmp, src.slice(start + "// <pure>".length, end));
const pure = await import(pathToFileURL(tmp).href);
try { fs.unlinkSync(tmp); } catch {}

test("voice prompt keeps fixed terms first and bounds names", () => {
  const prompt = pure.voicePrompt(["SampleApp", "SampleApp"], ["Fix the bug in long agent name", "Codex"]);
  assert.match(prompt, /^commit, push/);
  assert.match(prompt, /SampleApp/);
  assert.match(prompt, /SampleApp, Fix the bug/);
  assert.equal(prompt.split("Codex").length - 1, 1);
  assert.ok(prompt.length <= 500);
});

test("transcript removes labels and normalizes whitespace without adding Enter", () => {
  assert.equal(pure.cleanTranscript("  [BLANK_AUDIO]\n Merhaba  (müzik)\n dünya "), "Merhaba dünya");
  assert.equal(pure.cleanTranscript("[BLANK_AUDIO] (applause)\n"), "");
  assert.equal(pure.cleanTranscript(null), "");
  assert.ok(!pure.cleanTranscript("hello\nworld").includes("\n"));
});

test("persisted status validation checks process identity and transcription age", () => {
  const recording = { status: "recording", started: 1000, wav: "/tmp/a.wav" };
  assert.equal(pure.staleVoice(recording, 2000, "ffmpeg\n/opt/homebrew/bin/ffmpeg -i :default /tmp/a.wav"), false);
  assert.equal(pure.staleVoice(recording, 2000, "ffmpeg\n/opt/homebrew/bin/ffmpeg -i :default /tmp/b.wav"), true);
  assert.equal(pure.staleVoice(recording, 2000, "node\nnode app.js /tmp/a.wav"), true);
  assert.equal(pure.staleVoice({ status: "transcribing", started: 1000 }, 201001, ""), true);
  assert.equal(pure.staleVoice({ status: "transcribing", started: 1000 }, 201000, ""), false);
});

test("ffmpeg args enforce the two minute recording cap", () => {
  const args = pure.ffmpegArgs("/tmp/a.wav");
  assert.equal(args[args.indexOf("-t") + 1], "120");
});

test("stop waits after INT and chooses KILL only at the deadline", () => {
  assert.equal(pure.stopPlan(true, 0), "wait");
  assert.equal(pure.stopPlan(false, 0), "done");
  assert.equal(pure.stopPlan(true, 39), "kill");
});

test("clipboard restoration preserves non-text contents", () => {
  assert.equal(pure.restoreClipboard(undefined), false);
  assert.equal(pure.restoreClipboard("old text"), true);
});

test("pasting requires the target terminal to be focused", () => {
  assert.equal(pure.focusDecision("t1", "t1"), true);
  assert.equal(pure.focusDecision("t1", "t2"), false);
});

test("single recording and checking guards keep start decisions safe", () => {
  assert.equal(pure.voiceDecision(null, "t1", false), "start");
  assert.equal(pure.voiceDecision({ status: "recording", terminal: "t1" }, "t2", false), "busy");
  assert.equal(pure.voiceDecision({ status: "recording", terminal: "t1" }, "t1", false), "stop");
  assert.equal(pure.voiceDecision(null, "t1", true), "ignore");
  assert.equal(pure.voiceDecision({ status: "starting" }, "t1", false), "ignore");
  assert.equal(pure.voiceDecision({ status: "transcribing" }, "t1", false), "ignore");
});

test("whisper's silence phrases count as no speech", () => {
  for (const t of ["İzlediğiniz için teşekkür ederim.", " izlediğiniz için teşekkür ederim ", "Abone olmayı unutmayın.", "Altyazı M.K.", "Thank you for watching."]) {
    assert.equal(pure.cleanTranscript(t), "", t);
  }
  assert.equal(pure.cleanTranscript("Testleri çalıştır, sonra teşekkür ederim de."), "Testleri çalıştır, sonra teşekkür ederim de.");
});
