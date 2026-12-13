# Third-party notices

## herdr-git-graph (`mods/hq-graph`)

- Source: https://github.com/rabeeh-ta/herdr-git-graph, folder `mods/git-graph`, commit
  `285dc20788e5e0a0d4383d758bfff80e9286f738`.
- License: MIT, Copyright (c) 2026 Rabeeh T A. Full text: [mods/hq-graph/LICENSE](mods/hq-graph/LICENSE).
- Changes: renamed to `hq-graph` (icon paths, shared-state keys, overlay names), self-update check removed,
  text follows HQ's language through a Turkish table (`i18n.js`, `i18n-tr.js`), tests moved into the mod
  folder and run git in the C locale.

## herdr-issues (`mods/hq-issues`)

- Source: https://github.com/jankeesvw/herdr-issues, folder `mods/issues`, commit
  `15ffaad00d37efe17ef952109a3198fe299ecb67`.
- License: MIT, Copyright (c) 2026 Jankees van Woezik. Full text: [mods/hq-issues/LICENSE](mods/hq-issues/LICENSE).
- Changes:
  - Renamed to `hq-issues`: overlay mod names, the mod checked in `panel-body`, the data folder
    (`data/hq-issues/`) and shared-state keys (`hq-issues.sort`, `hq-issues.changed`).
  - The button copy no longer adds `issues` to shared `workspace.panels`; `hq-tabs` draws the Issues button
    from the layout's `issues` child.
  - Links open with `open` (macOS), `xdg-open` (Linux) or `rundll32 url.dll,FileProtocolHandler` (Windows),
    the url as one argument and only for http(s) (`links.js`); the old `sh -c 'xdg-open … &'` exited 0 on macOS
    without opening anything. Clicking an image opens its web address instead of the downloaded file.
  - Body images are fetched only from `github.com`, `*.githubusercontent.com` and
    `github-production-user-asset-*.s3.amazonaws.com` over https; an image on any other host stays a link in
    the text and is never fetched.
  - Tests added in `mods/hq-issues/tests`.
  - Its own text is still English only (only the tab-bar button is translated, in `hq-tabs`).

## Lucide icons (`mods/hq-graph/icons`)

- Most icons in that folder, and the icons inlined in `mods/hq-issues/icons.js`, are drawn after Lucide (https://lucide.dev).
- License: ISC (portions MIT, from Feather). Full text: [mods/hq-graph/icons/LICENSE-lucide.txt](mods/hq-graph/icons/LICENSE-lucide.txt).
