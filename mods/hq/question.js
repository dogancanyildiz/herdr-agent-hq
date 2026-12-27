// The question an agent ended its turn with, read from its terminal tail. Pure: no gpui, no herdr.
import { cleanAsk, inputBox, screenLines } from "./asks.js";

const INPUT = /^\s*[❯>›](?:\s|$)/;
const TIMER = /^\s*[✻✽✢✳✶]\s+\S+.*\b\d+[hms]\b/; // "✻ Baked for 2m 3s" under a finished answer
// A sentence ends at a mark with a space or a closing sign after it: "v1.4" and "notes.md" do not end one.
const SENTENCE = /(?<=[.!?])(?=[\s)"'”’*_`])/;
const YES_TR = /(?:^|\s)m[iıuü](?:y[iıuü]m|y[iıuü]z|s[iı]n(?:[iı]z)?)?\?$/iu, YES_EN = /^(?:should|shall|may|can|do you want|would you like|want me|ok to|okay to)\b/i;
// "yes" does not say which: a second "mi" is a choice, and a negated verb turns the answer around.
const MI = /(?:^|\s)m[iıuü](?:y[iıuü]m|y[iıuü]z|s[iı]n(?:[iı]z)?)?(?=[\s,?])/giu, NOT_TR = /(?:m[ae]y[ae]|m[ae]s[iı]n|m[ae]z|m[ae]d[iı]|m[iıuü]yor|değil)\S*\s+m[iıuü]\S*\?$/iu;

/** { text, count, yes } for the message at the end of a raw tail: its last question, how many it asks, and the
 *  word that says yes when it asks one plain yes/no question (else null). Null when it does not end in one. */
export function closingQuestion(raw) {
  let src = screenLines(raw);
  const box = inputBox(src); // may hold text (a suggested or half-typed prompt): not part of the message
  if (box) src = src.slice(0, box.top);
  let lines = cleanAsk(src.join("\n"), Infinity);
  // Under the timer come a recap and the person's status line ("● full … new task?"): not the answer.
  const end = lines.findLastIndex((l) => TIMER.test(l));
  if (end >= 0 && !lines.slice(end).some((l) => /^\s*⏺\s/.test(l))) lines = lines.slice(0, end);
  const own = lines.findLastIndex((l) => INPUT.test(l) && l.trim().length > 1); // what the person typed before this answer
  lines = lines.slice(own + 1);
  const start = lines.findLastIndex((l) => /^\s*[⏺●]\s/.test(l));
  if (start >= 0) lines = lines.slice(start).map((l, i) => (i ? l : l.replace(/^\s*[⏺●]\s/, "")));
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  if (!lines.slice(-6).some((l) => /\?(?:$|[\s)"'”’*_`])/.test(l))) return null;
  const parts = lines.join("\n").split(/\n\s*\n|\n(?=\s*(?:\d+[.)]|[-*•])\s)/).map((p) => p.replace(/\s+/g, " ").trim());
  const all = parts.flatMap((p) => p.split(SENTENCE)).filter((q) => q.endsWith("?")).map((q) => q.replace(/^[\s)"'”’]*(?:\d+[.)]|[-*•])?\s*/, "").replace(/[*_`]/g, "").trim()).filter((q) => q.length > 3);
  if (!all.length) return null;
  const text = all.at(-1), either = /\b(?:or|yoksa|veya|ya da)\b/i.test(text) || (text.match(MI) ?? []).length > 1 || NOT_TR.test(text);
  return { text, count: all.length, yes: all.length > 1 || either ? null : YES_TR.test(text) ? "Evet" : YES_EN.test(text) ? "Yes" : null };
}
