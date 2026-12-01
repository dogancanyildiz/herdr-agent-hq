# Contributing

Thanks for helping improve Herdr Agent HQ. Contributions to code and translations are welcome.

## Setup and checks

Install the Herdr desktop app and Python 3, clone the repository, and run `./install.sh` to install the mod locally. For development, Herdr reloads mod files as they change.

Before opening a pull request, run:

```sh
node --test 'mods/**/*.test.mjs'
(cd mods/hq/helpers && python3 -I -m unittest)
herdr-app check mods/hq
```

Every pull request runs the same unit tests and syntax checks in GitHub Actions (`.github/workflows/test.yml`).
`herdr-app check` needs the desktop app, so run it locally before opening a PR.

## Code and translations

- Keep the existing structure and avoid dependencies. Python helpers use only the standard library and run with `python3 -I`.
- Mod JavaScript runs in QuickJS: parenthesize mixed `??` and `||`; use `cx.timer.every` instead of `setTimeout`/`setInterval`; start async work with `cx.spawn`; never retain a callback's `cx` for later.
- Do not call `setShared` or `notify` in `render`. Use native `.loop(...)`, `.frames(...)`, or `.transition(...)` for animation.
- Give every clickable element a unique `.id(...)`. Check `window()?.visible` before polling or collecting data.
- UI text goes through i18n `t()`; add or update translations in `mods/hq/i18n/<code>.js`. See [docs/TRANSLATING.md](docs/TRANSLATING.md).

## Privacy

Do not read, store, or expose credentials, keychain entries, session tokens, or other secrets. Do not call undocumented endpoints. Keep sample data anonymous and use neutral project and machine names.

## Pull requests

Before submitting, confirm:

- [ ] The three checks above pass.
- [ ] User-facing text uses `t()` and relevant translations are included.
- [ ] No credentials, personal paths, or private project names were added.
- [ ] The change description explains the behavior and any known limitation.

## Bug reports

Use the bug report template. Include the Herdr and OS versions, steps to reproduce, expected and actual behavior, and relevant logs with secrets removed. Attach a screenshot when it helps explain a UI issue.
