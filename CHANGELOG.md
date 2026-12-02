# Changelog

All notable changes are recorded here. Versions follow the release zips published under
[Releases](https://github.com/ILIV007/Void-ads/releases).

## 0.7.1 — cosmetic injection survives document rewrites

- **Fix:** the cosmetic stylesheet was injected only after `DOMContentLoaded`. On pages that replace
  their document before that (WIRED, AliExpress, Hürriyet, SCMP, Cloudflare interstitials) the
  listener died with the old document and no stylesheet was ever applied — blocking worked, hiding
  silently did not. Injection now happens immediately at `document_start`, is repeated on
  `DOMContentLoaded`, and a MutationObserver re-adds it if the page wipes it.
- **New:** `test/field.mjs` — 30 real sites across categories, regions and scripts plus edge
  conditions (SPA navigation, iframes, `chrome://`, a killed service worker, pause), with
  `--json` and `--report` output.
- **New:** `test/firefox.mjs` — Firefox accepts the built add-on as a temporary extension over
  WebDriver BiDi. Page-level Firefox assertions remain open; see `docs/platforms.md`.
- **New:** checksums and provenance in every release (`SHA256SUMS.txt`, `build-info.txt`), a CI
  workflow, and `docs/agents.md` + `AGENTS.md` for machine-driven use.
- **Docs:** `docs/ecosystem.md` records how comparable projects package and release, and which of
  those practices this repo now follows.

## 0.7.0 — universal release

**Release engineering**

- `dist/` now emits **eight targets** from one source tree: `chrome`, `edge`, `brave`, `opera`,
  `vivaldi`, `safari`, `firefox`, `universal`.
- New **universal build**: one manifest declaring both `background.service_worker` (Chromium) and
  `background.scripts` (Firefox). Verified by loading it in Chrome 158 (service worker registered,
  ruleset enabled, router answering) and by `web-ext lint` (0 errors, 1 expected warning).
- `minimum_chrome_version` is per target — Opera 102, the rest 116 — which is the only field each
  Chromium store actually validates.
- `scripts/package.mjs` zips every target with stable names; `scripts/verify.mjs` now checks every
  target, including "no source maps", "no build tooling", and the background form each engine needs.
- Firefox manifest declares `data_collection_permissions: none` and the add-on id `void-ads@iliv007`;
  `web-ext lint` is clean (0 errors, 0 warnings, 0 notices).
- Safari ships as converter input (`dist/safari`); building it needs macOS and Xcode.

**Platform support**

- Documented in `docs/platforms.md`: Windows, macOS, Linux, ChromeOS, Android, iOS — with an honest
  verified / not-verified column. Firefox for Android works with a reduced surface; Chromium for
  Android has no extension runtime at all.
- Mobile guards: the worker no longer assumes `commands`, `contextMenus`, `action` or
  `getMatchedRules()` exist, so browsers that omit them still boot.

**Repository**

- README is now a short front page (install table, three facts, screenshots, doc links) with the
  engineering detail moved to `docs/architecture.md`.
- `docs/capabilities.md` replaces the old parity document; `docs/rea-findings.md` removed.
- The tooling no longer names the products it learned from, anywhere in shipped code, UI or docs.
- Telegram channel for releases and support: <https://t.me/ILIVIR3>.

## 0.6.0

- Pause with durations (15 min, 1 h, until restart), dark-first theme, two-state toolbar icon,
  published docs site.

## 0.5.0

- Verifiable filter updates without a runtime parser: sha256-pinned delta, staged apply,
  schema-checked rules.

## 0.4.0

- Real filter compiler (agtree AST), build-time cosmetics, artifact verification.

## 0.3.0

- Consent-banner rejection, curated scriptlets, per-tab stats, fewer permissions.

## 0.2.0

- Build-time filter engine, compiled cosmetics, full documentation.

## 0.1.0

- Identity isolation (cookie jars, Firefox containers) and a static declarative ruleset.
