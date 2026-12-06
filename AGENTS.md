# AGENTS.md

Instructions for coding agents working in this repository. Human-facing docs are in `README.md`
and `docs/`.

## Commands

```bash
npm ci                 # one dev dependency (build-time parser)
npm run build          # filters -> rules/, then all eight dist targets
npm run verify         # 156 checks over the built artifacts
npm test               # 67 assertions, no browser
npm run test:e2e       # 45 checks in real Chrome over CDP  (CHROME_PATH overrides the binary)
npm run test:field     # 30 real sites + edge conditions, writes docs/field-report.md
npm run test:firefox   # Firefox accepts and enables the build (WebDriver BiDi)
npm run release        # build + zips + SHA256SUMS.txt + build-info.txt
```

## Invariants — do not break these

1. **No parser and no filter engine in `dist/`.** Filters are compiled by
   `scripts/build-filters.mjs`; `scripts/verify.mjs` fails the build if a parser import appears in
   shipped code. `@adguard/agtree` is a dev dependency only.
2. **No remote code.** The filter-update path accepts declarative rule data, hashed and schema
   checked. Never add `eval`, `new Function`, or a fetched script.
3. **Permission set is exact.** Seven permissions, checked by `verify.mjs`. Adding one needs a
   justification in `docs/architecture.md` and a matching check.
4. **`dist/` is generated.** Never edit it by hand; `rules/void-ads.json` and
   `src/content/generated-cosmetics.js` come from the build too.
5. **Both background forms must stay valid.** `dist/firefox` has no service worker;
   `dist/universal` declares both. `web-ext lint` must stay at 0 errors.
6. **No product names from prior work** anywhere in code, UI, docs or comments.
7. **Mobile-safe API use.** `commands`, `contextMenus`, `getMatchedRules` and `action` are optional;
   guard before use (Firefox for Android lacks several).

## Conventions

- Plain ES2020 IIFEs attaching to `globalThis`, no bundler for extension code.
- `chrome.*` via the promise wrapper in `src/shared/api.js`; never call `chrome.*` directly.
- Message types live in `src/shared/messages.js`; a new one must be added there and to the router in
  `src/background/main.js`.
- Comments explain *why*, in one or two lines. No decorative banners.
- Tests assert outcomes, not implementation details. `test/field.mjs` reports real-world counts and
  only fails on hard breakage — keep it that way.
- British spelling in docs, plain sentences, no marketing tone.

## Where to look first

| Question | File |
|---|---|
| How does blocking work? | `src/background/blocker.js`, `filters/core.txt` |
| How are filters compiled? | `scripts/lib/filter-compiler.mjs` |
| How is a build assembled? | `scripts/build.mjs` |
| How do identities switch? | `src/background/identities.js` |
| How do agents drive it? | `docs/agents.md` |
| What is verified, what is not? | `docs/platforms.md` |
