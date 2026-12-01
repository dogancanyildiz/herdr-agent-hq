# Translating Herdr Agent HQ

1. Copy `mods/hq/i18n/en.js` to `mods/hq/i18n/<code>.js`.
2. Set the locale's `code`, English `name`, native `native` name and translate each value in `strings`.
3. Keep the same flat dotted keys as English. Add any new UI keys to both English and Turkish too.
4. Add one import and one entry to `mods/hq/i18n/locales.js`.
5. Run `node --test 'mods/**/*.test.mjs'`, then open the HQ UI and check the translated screens.
6. Open a pull request with the locale file and the locale-list change.

Plural strings may be objects with `one` and `other` forms. Provide a `plural(n)` function when the language's plural rules need more than English's singular-if-one rule. `fmt` contains helpers for grammar that cannot be expressed as plain strings; English uses simple helpers, while Turkish supplies its case suffix helpers. Add matching helper implementations for your locale only when HQ uses them.
