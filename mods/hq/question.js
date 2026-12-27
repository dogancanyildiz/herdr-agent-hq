// The question an agent ended its turn with, read from its terminal tail. Pure: no gpui, no herdr.
import { cleanAsk } from "./asks.js";

const RULE = /^[\s─-▟]+$/, INPUT = /^\s*[❯>›](?:\s|$)/;
const TIMER = /^\s*[✻✽✢✳✶·*]\s+\S+.*\b\d+\s*[hms]\b/; // "✻ Baked for 2m 3s" under a finished answer
const ASKED = /[^.!?]*\?(?=$|[\s)"'”’*_`])/g;
const YES_TR = /(?:^|\s)m[iıuü](?:y[iıuü]m|y[iıuü]z|s[iı]n(?:[iı]z)?)?\?$/iu, YES_EN = /^(?:should|shall|may|can|do you want|would you like|want me|ok to|okay to)\b/i;

/** { text, count, yes } for the message at the end of a raw tail: its last question, how many it asks, and the
 *  word that says yes when it asks one plain yes/no question (else null). Null when it does not end in one. */
export function closingQuestion(raw) {
  let src = String(raw ?? "").replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").replace(/\r/g, "").split("\n");
  // The input box may hold text (a suggested or half-typed prompt): it is not part of the message.
  for (let i = src.length - 1; i > 0; i -= 1) {
    if (INPUT.test(src[i]) && src[i - 1].trim() && RULE.test(src[i - 1])) { if (src.slice(i + 1).filter((l) => l.trim() && !RULE.test(l)).length <= 12) src = src.slice(0, i); break; }
  }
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
  const all = parts.flatMap((p) => p.match(ASKED) ?? []).map((q) => q.replace(/^\s*(?:\d+[.)]|[-*•])?\s*/, "").replace(/[*_`]/g, "").trim()).filter((q) => q.length > 3);
  if (!all.length) return null;
  const text = all.at(-1), either = /\b(?:or|yoksa)\b/i.test(text);
  return { text, count: all.length, yes: all.length > 1 || either ? null : YES_TR.test(text) ? "Evet" : YES_EN.test(text) ? "Yes" : null };
}
