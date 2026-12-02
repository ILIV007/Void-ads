# How comparable projects ship

Measured on 2026-12-02 from each project's own release feed (GitHub API), so this reflects what
users actually download today rather than what a README claims.

| Project | Latest release | Assets in that release | CI |
|---|---|---|---|
| uBlock Origin | `1.77.5b5` | `*.chromium.crx`, `*.chromium.zip`, `*.firefox.signed.xpi` | `main.yml` |
| uBlock Origin Lite (MV3) | `2026.1127.1828` | `*.chromium.zip`, `*.edge.zip`, `*.firefox.signed.xpi`, `*.safari.zip` | `create_release.yml`, `create_beta.yml` |
| AdGuard Browser Extension | `v5.6.2` | 8 assets: `chrome-mv2.zip`, `chrome-mv3.zip`, `edge-mv2/mv3.zip`, `firefox.zip`, `build.txt` | 9 workflows incl. `e2e.yml`, `publish-release.yml`, `verify-cws.yml` |
| Ghostery | `v10.6.15` | 9 assets: per-browser zips **plus `ghostery-automation-*.zip`** and `.asc` signatures | `release-v3.yml`, `test.yml` |
| DuckDuckGo Privacy Essentials | `2026.11.27` | date-versioned chromium zip + embedded build | 12 workflows incl. `codeql-analysis.yml` |
| EasyList | no releases (rolling list) | — | `lint.yml`, `domain-checker.yml`, monitoring |

## What they agree on

1. **One artifact per engine, named after the engine.** Chromium zip, Edge zip, signed Firefox xpi,
   Safari zip. A fourth naming scheme for a "universal" package does not exist in any of them.
2. **Version in the filename** (`uBlock0_1.77.5b5.chromium.zip`) or a stable alias; never both
   without a reason.
3. **Provenance travels with the build**: `build.txt`, `.asc` signatures, or both.
4. **CI builds and tests before publishing** — every project above runs at least lint + build in CI,
   and the larger ones run an e2e suite.
5. **Firefox needs signing** for anything outside temporary installs. Ours ships unsigned; the
   temporary-install path is documented, and AMO signing is the release blocker for a store listing.
6. **Versions are either semantic** (`v5.6.2`) **or date-based** (`2026.1127.1828`). Nobody mixes.
7. **License is GPL-3.0 or MPL-2.0** for the blockers; ours is MIT, which is more permissive and
   stated in `LICENSE`.

## What Void Ads now does the same way

| Practice | Before | Now |
|---|---|---|
| Per-engine artifacts | chrome + firefox | chrome, edge, brave, opera, vivaldi, safari, firefox, universal |
| Stable download names for the site | yes | kept — the site links depend on them |
| Checksums with the release | none | `SHA256SUMS.txt` next to the zips |
| Build provenance | none | `build-info.txt` (version, node, targets, rule count) |
| CI | none | `.github/workflows/ci.yml`: build → verify → test → e2e → package → artifacts |
| Agent-facing docs | none | `docs/agents.md` + `AGENTS.md` |
| Firefox installer | copy into profile (fails on release builds) | temporary install over WebDriver BiDi, tested |

## What we deliberately do not copy

- **Signed Firefox xpi.** Requires an AMO account and a signing step we cannot run here. Documented
  as the remaining release blocker instead of faked.
- **`.asc` GPG signatures.** `SHA256SUMS.txt` gives the same integrity guarantee for the download;
  a signing key is a project decision, not a build step.
- **Separate "automation" build.** Some projects ship a stripped build for Selenium. Ours has no
  first-run wizard, promos or telemetry to strip, so the normal build is already automation-safe —
  verified by `test/chrome-e2e.mjs`, which loads it exactly the way an agent would.
- **Date-based versions.** Semantic versions stay, because the site and the changelog are keyed to
  them.

## Gaps that remain

| Gap | Honest status |
|---|---|
| Store listings (Chrome Web Store, Edge Add-ons, AMO, Opera) | none; all installs are unpacked. A store listing needs review, screenshots at store sizes, and for Firefox a signed build |
| Signed/notarised Safari app | needs macOS + Xcode; `dist/safari` is only the converter input |
| Translation pipeline | English only; the larger projects ship 30+ locales |
| Telemetry-free crash reporting | absent by design, not by omission |
