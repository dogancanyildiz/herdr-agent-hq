// hq-graph's Turkish table: every menu, dialog, validation and toast text git.js
// builds is known to it, names survive translation, and English passes through.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as G from "../git.js";
import { syncOf } from "../repos.js";
import { translate, known } from "../i18n-tr.js";

const hash = "a".repeat(40), parent = "b".repeat(40);
const ctx = { root: "/r", on: null, current: "main", head: hash, branches: ["main", "fix"], remotes: ["origin"] };
const commit = { hash, parents: [parent], subject: "s" }, other = { hash: parent, parents: [hash, hash], subject: "m" };
const status = (s) => ({ branch: "main", upstream: "origin/main", ahead: 0, behind: 0, dirty: 2, staged: 1, ...s });
const targets = [
  { kind: "uncommitted", commit, staged: true },
  { kind: "branch", name: "main", commit }, { kind: "branch", name: "fix", commit },
  { kind: "remote", name: "origin/fix", commit }, { kind: "remote", name: "origin/new", commit },
  { kind: "tag", name: "v1", commit }, { kind: "commit", commit }, { kind: "commit", commit: other },
  ...[status(), status({ behind: 2 }), status({ ahead: 1 }), status({ upstream: null })].map((st) =>
    ({ kind: "repo", path: "/r", status: st, web: "https://github.com/o/r", agents: [{ name: "Claude", run: ["claude"] }] })),
];
const texts = new Set();
const actions = [];
for (const target of targets) {
  for (const it of G.menuFor(target, ctx)) if (!it.separator) { texts.add(it.label); actions.push(it.action); }
}
const values = { name: "new", message: "m", remote: "origin", mode: "hard", upstream: true };
for (const a of actions) {
  const spec = G.dialogFor(a, ctx);
  texts.add(G.doneText(a, values));
  if (!spec) continue;
  for (const s of [spec.title, spec.detail, spec.confirm, spec.choice?.label, ...(spec.inputs ?? []).map((i) => i.label),
    ...(spec.checks ?? []).map((c) => c.label), ...(spec.choice?.options ?? []).flatMap((o) => [o.label, o.detail])]) if (s) texts.add(s);
  const empty = G.validate(a, {}, ctx), spaced = G.validate(a, { ...G.initialValues(a, ctx), name: "a b" }, ctx);
  for (const s of [empty, spaced]) if (s) texts.add(s);
}
texts.add(G.dialogFor({ type: "commit", staged: false }, { ...ctx, current: null }).detail);
texts.add(G.validate({ type: "push", name: "main" }, { remote: "nope" }, ctx));
texts.add(G.withUncommitted([], 3, hash)[0].subject);
for (const st of [undefined, status({ upstream: null, hasRemote: false }), status({ gone: true })]) texts.add(syncOf(st).text);
// Every literal the views pass to tr()/t().
const dir = dirname(fileURLToPath(import.meta.url)) + "/..";
for (const file of ["graph.js", "menu.js", "dialog.js", "settings.js", "act.js"]) {
  for (const m of readFileSync(`${dir}/${file}`, "utf8").matchAll(/\btr?\(\s*"([^"]+)"/g)) texts.add(m[1]);
}
texts.delete("…"); texts.delete("origin"); // a placeholder and a remote's own name: data, not text

const missing = [...texts].filter((s) => !known(s));
assert.deepEqual(missing, [], "untranslated: " + missing.join(" | "));
// Spot checks: names stay, English and other languages pass through.
assert.equal(translate("Merge into main…", "tr"), "main dalına merge et…");
assert.equal(translate("Merge branch fix into main?", "tr"), "fix dalı, main dalına merge edilsin mi?");
assert.equal(translate("Branch name is empty.", "tr"), "Dal adı boş.");
assert.equal(translate("Pick a remote.", "tr"), "Bir uzak seç.");
assert.equal(translate("Apply commit 1a2b3c4d on top of main? It's a merge commit: its changes against its first parent are used.", "tr"),
  "1a2b3c4d commit'i main dalının üstüne uygulansın mı? Bu bir merge commit'i: ilk ebeveynine göre değişiklikleri kullanılır.");
assert.equal(translate("This folder isn't inside a git repository, and holds none within 3 levels. Focus a terminal in one, or search deeper in settings.", "tr").startsWith("Bu klasör "), true);
assert.equal(translate("Merge into main…", "en"), "Merge into main…");
assert.equal(translate("Merge into main…", null), "Merge into main…");
assert.equal(translate("fatal: not a git repository", "tr"), "fatal: not a git repository");
console.log(`i18n ok (${texts.size} texts)`);
