# Herdr Agent HQ

Herdr Agent HQ is a Herdr desktop app mod in `mods/hq`, with its layout in `layouts/agent-hq.json`.
The approved UI reference is `design/index.html`; the data contract is `docs/CONTRACT.md` and
sample data is in `mods/hq/fixtures.js`.

## Read first

1. Herdr's `AGENTS.md` for mod language rules (no HTML/CSS; use gpui-kit).
2. Herdr's `herdr.d.ts` and, when needed, `gpui-kit.d.ts` (about 22,000 lines: search it, do not read it whole).
3. `mods/hq/kit.js`, `mods/hq/charts.js`, and `mods/hq/nav.js` for shared patterns.
4. `docs/CONTRACT.md`.

## Architecture

- `main.js` routes each copy by `props().role`. Each view is a plain class with `init(props, cx)` and `render(cx)`; it does not extend `View`.
- Views read data through `data(key)` from `kit.js`. Program execution (`exec`, `hc`) belongs in `data.js` and `helpers/`, except one-shot button actions such as opening or syncing an agent.
- Use `kit.js` for colors, type, and small components, and `charts.js` for charts. Put new shared components in a separate file; do not edit those shared files without a task that calls for it.

## Rules

- UI text is English via i18n `t()`; Turkish and other languages live in `mods/hq/i18n/<code>.js`. Code and comments are English.
- Change only files named in the task. Coordinate ownership of shared files before editing them.
- Do not write under `~/.config/herdr-app`, run `install.sh`, or use `herdr-app do` to change the running window.
- Agents commit on their own branch and may push it and open a pull request; the orchestrator verifies and merges.
- After changes, `herdr-app check mods/hq` must pass. It draws each role once with sample data; do not finish without seeing “check passed”. If it prints “interrupted” (a busy machine), run it again. It may rewrite `mods/hq/gpui-kit.d.ts`; restore that file and do not commit it.
- Python scripts use only the standard library, run with `python3 -I`, write one JSON object to stdout, and return `{"error": "..."}` on failure.

## Herdr language traps

- QuickJS rejects `a ?? b || c`; use parentheses.
- There is no `setTimeout` or `setInterval`; use `cx.timer.every(ms, (cx) => ...)`. There is no top-level `await`; use `cx.spawn(async (cx) => ...)`. Do not keep a `cx` for later; each callback receives its own.
- Do not call `setShared` or `notify` from `render`; redraws can loop.
- Use `.loop(...)`, `.frames(...)`, or `.transition(...)` for animation, not timers.
- `exec` defaults to a 30-second timeout. Do not query while the window is hidden: check `window()?.visible`.
- `on_size_change` reports window pixels; divide by `settings().zoom` before mixing with logical dimensions.
- Every clickable element needs a unique `.id("...")`; `on_click` does not work without an id.
- For paths with percentage coordinates, see `charts.js` and `globalThis.window.paint_path`.
- `run("hq.<command>")` and key bindings to `hq.<command>` reach only ONE copy of the mod, not necessarily the one that
  does the work. Button and key requests therefore go through shared state with a timestamp (`hq.voiceReq`,
  `hq.move`, `hq.demoReq`); `main.js` turns key commands into such requests and `nav.js` runs them.
- A mod reload ends running tasks. Long work (recording, transcription) must survive it: persist state in shared
  state and resume or clean up on the next start.
