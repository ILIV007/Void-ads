# Changelog

All notable changes are recorded here. Versions follow the release zips published under
[Releases](https://github.com/ILIV007/Void-ads/releases).

## 0.8.2 — 2026-12-06

The comparison harness and a second audit found these. Two of them were regressions introduced by the
0.8.1 fixes themselves, which is the useful kind of finding.

### Fixes

- **The 0.8.1 rule-id "fix" collided with the ruleset.** Moving the allowlist to `10000–30000` put it
  on top of the static ids (1–28,183). Chrome rejects a dynamic rule whose id already exists in an
  enabled static ruleset, so the first collision would have stopped allowlist and pause updates with
  nothing shown to the user. All three ranges now live in `src/shared/ranges.js`: static `1–29,999`,
  remote `30,000–31,999`, allow `40,000–48,000` (4,000 hosts — up from 200). `verify` fails the build
  if the compiled ruleset ever reaches the remote range.
- **Blocked-request stats used a hard-coded `id < 10000`.** With the new static ceiling every rule
  above 10,000 would have vanished from the popup counter. It reads `STATIC_MAX` now.
- **Two fast identity switches could restore the wrong cookie jar.** `captureJar`, `applyJar` and
  `setState` were not serialised, so an interleaved switch saved the cookies of the identity you just
  left under the one you had just picked. Both jar paths now run through one queue, in call order.
- **"Session" pause outlived the session.** It is stored as `0` in `storage.local`, so it survived a
  browser restart while the popup promised otherwise. Session pauses are cleared on startup.
- **e2e scriptlet checks raced the worker.** Fixed 2.5 s sleeps became a poll on the document flag;
  one run in six used to report the scriptlet as missing when it had simply not loaded yet.

### Measured

"Blocks ads" is now a number instead of an adjective. 126 sites — news in several languages, shops,
video, finance, travel, reference, gaming and heavy-ad pages — measured in a throwaway headless Chrome
with the extension disabled and enabled: same list, same 7 s window, one browser at a time.

| | extension off | Void Ads on |
|---|---|---|
| requests over 126 sites | 5,008 | 4,658 |
| requests blocked | 0 | 258 |
| pages with at least one block | 0 | 43 |
| share of baseline requests blocked (pages that loaded) | 0% | 5.3% |

On the page people actually check, adblock-tester.com (34 test requests, 20 s window): **13 blocked**,
against none with the extension off. The "15" claimed for 0.8.0 came from a different harness with a
longer window; 13 is what this build does, and the harness lives in `bench/` so it can be argued with.

### Docs

- The Edge Add-ons sheet was factually wrong in five places: the rules file name, the number of
  context-menu entries, the `scripting` justification, the keyboard shortcuts, and the pause durations.
  Corrected before submission.
- `store/chrome-listing.md` is new: the exact permission justifications, data-use answers and reviewer
  notes the Chrome Web Store questionnaire asks for.
- README size claim was stale by three filter generations: 2.9 MB installed, 101 KB of JS, 34 files —
  not 143 KB / 85 KB / 31.
- `docs/agents.md` documents the three rule-id ranges and why they may not overlap.
- `docs/field-report.md` now says in the report itself that a run where nothing loaded proves nothing,
  instead of leaving the reader to infer it from a column of "not reachable".

### Suites

- `npm test` 67 assertions · `npm run test:e2e` 62 Chrome checks · `npm run test:firefox` 9 checks ·
  `npm run verify` 156 artifact checks.

## 0.8.1 — 2026-12-05

Fixes found by an independent audit and the head-to-head comparison, not by a failing test.

### Fixes

- **autoconsent checked the prototype chain.** `hosts[host]` returned true for a host named
  `constructor` or `toString`, so the banner was treated as already dismissed. `Object.hasOwn` now.
- **Pause and allowlist were capped at 200 hosts.** The dynamic rule range was `10000–10400` with two
  slots per host, so a 201st entry was stored and shown as a chip with no rule behind it. The range
  is now `10000–30000`.
- **Scriptlets gave up after 1.5 s.** The flag arrived whenever `getState()` resolved, which on a cold
  worker could be longer. They now also watch the attribute and wait up to 8 s.

### Build

- `_metadata/` is no longer counted in the size budget (it is Chrome's own, stripped by package.mjs).
- The installed-size budget is 8 MB with a separate 200 KB code budget.

## 0.8.0 — 2026-12-05

The filter list was the product's weakest part and nobody had measured it. Measured now, against a
reference MV3 blocker on two public test pages, and fixed.

### What the measurement showed

| Page | no blocker | this build, before | reference blocker |
| --- | --- | --- | --- |
| `adblock-tester.com` | 0 blocked | 10 | 22 |
| `canyoublockit.com/extreme-test` | 0 blocked | 1 | 9 |

Not a cosmetic difference: 112 hand-written rules cover the demo sites and almost nothing else, which
is exactly how a working extension feels dead.

### What changed

- **28,183 rules instead of 112.** A hosts-format domain list (MIT, StevenBlack/hosts) is fetched at
  build time and compiled into `||domain^` rules, capped below the per-ruleset limit. The build
  records every source with its byte count and SHA-256 in `rules/build-info.json`; a network failure
  skips the optional source with a warning instead of failing or shipping a partial list silently.
  Attribution is in `filters/NOTICE.md`.
- **The measured gap closed by category.** The reference stopped `sentry`, `sentry-cdn`, `hotjar` and
  `yandex-metrika` on that page; domain lists of adware miss analytics and error tracking, so those
  families are now in `filters/core.txt` by name, next to exchanges, video ad stacks and the consent
  loaders.
- Same run after the change: 15 blocked on `adblock-tester.com` (from 10) and 4 on `extreme-test`
  (from 1). Still behind the reference on those two pages; the remaining difference is path-level and
  third-party rules, which a domain list cannot express.

### A dead install now says so

Chrome ignores `background.scripts`, Firefox ignores `background.service_worker`, so installing the
wrong package produces an extension with no background at all: the popup opens, every control is
inert, and the only feedback was a three-second status line. The popup now detects that the
background never answered, hides the controls that cannot work, and names the package to install.

### Budgets

- The installed-size budget moved from 512 KB to 4 MB, because the ruleset is now 2.8 MB, and a
  separate 200 KB budget was added for code so a filter update cannot hide code growth.

## 0.7.7 — 2026-12-05

The import path was the last thing that could only be tested by hand. It now has its own module and
eleven assertions, and the validation it gained is real.

### Fixes

- **Import accepted any settings object.** A backup containing `{"settings":{"scriptlets":"yes"}}`
  stored a string where a boolean belongs; a string is truthy forever, so the switch could not be
  turned off. Only known keys with the right type are kept now, an unknown `theme` is dropped instead
  of leaving the page on its default with no button selected, and every dropped field is named.
- **A duplicate allowlist entry was reported as "unmatched".** Two different problems — an entry that
  can never match, and an entry that collapses onto another — are counted apart now, because the
  message is shown to the user.

### Structure

- `src/shared/backup.js`: the import rules, out of the options page and into a pure function that
  Node can run. The page keeps the file reading and the note; it no longer keeps the rules.

### Tests

- 67 smoke assertions (11 new for import): normalisation, dedupe, the two drop counts, type-checked
  settings, a dangling `activeIdentityId`, and both refusals.

## 0.7.6 — 2026-12-05

Three defects found by reading the code rather than by a failing test. All three are silent: they
make the interface lie instead of throwing.

### Fixes

- **A site called `constructor` read as paused.** The blocked-state check used `host in pauses` and
  `host in pauses` walks the prototype chain, so a host matching any `Object` key (`constructor`,
  `toString`, `valueOf`) was treated as an active pause. Such a host does not resolve, so this was
  not reachable from a page — but it is the wrong predicate, and `Object.hasOwn` is the right one.
- **A malformed pause duration became a session-long pause.** The router coerced with
  `Number(minutes) || 0`, and `0` means "until the browser restarts". A one-tap fifteen-minute pause
  with a garbled value would therefore have disabled blocking for the rest of the session. The
  router now refuses a non-finite or negative value and says so.
- **Import trusted the file's allowlist.** `addAllow` normalises and validates, the import path
  wrote the array verbatim, so a backup containing a URL or a bare word produced chips that matched
  nothing. Import applies the same rule, dedupes, and reports how many entries it dropped; an
  `activeIdentityId` that is not in the imported identities is dropped too instead of leaving the
  popup with nothing selected.

### Tests

- Two smoke assertions for the prototype-chain case (60 assertions now).

## 0.7.5 — 2026-12-04

The close-out release: the Firefox build is verified at runtime, the popup and the settings page were
audited box by box, and every count in the documentation was re-derived from the suites.

### Verification

- `npm run test:firefox` now runs 9 checks against a live Firefox 161: the temporary add-on installs,
  the content script injects its cosmetic sheet, the ad container is hidden, the page still works, and
  a request to a known ad host never reaches a recording proxy while a control host does. That proxy
  is the oracle — Firefox refuses BiDi navigation to `moz-extension://` pages, so the add-on cannot be
  asked directly.
- Firefox is no longer listed as unverified for blocking or cosmetic injection.

### Fixes

- Popup profile row: `.id-option span` also matched the avatar, so the 24px square stretched across the
  row. The name has its own class; the avatar is pinned.
- Popup profile switcher: 778px of content in a 600px window meant a scrollbar inside a scrollbar. It
  lists five profiles, offers "N more in Settings", and hides the hero, the stopped hosts and the
  picker button while open: 581px, no scroll.
- Allowlist: a bare word, a URL or a host with a space used to be stored verbatim, so a chip appeared
  and matched nothing. Entries are normalised, validated and refused with a reason under the field;
  long hosts truncate inside the chip.
- Identity names are unique on create and rename; the "frame" glyph was missing from the background
  allowlist and silently fell back to "person".
- Settings at 380px: the masthead wraps instead of one word per row, the Mode column drops, and the
  actions stop being clipped.
- Settings → Identities: the icon picker was a text combobox, the name wrapped under it, and the
  active chip sat flush against Delete.

### Tests

- 58 smoke assertions, 59 Chrome checks, 9 Firefox checks, 143 artifact checks.
- CI runs the Firefox suite too; it skips (does not pass) where a headless Firefox cannot start.

## 0.7.4 — 2026-12-04

First Mozilla-signed build. Same code as 0.7.3; this release exists so the add-on has a
`web-ext sign` signature that Firefox Release keeps across restarts.

### Docs

- Install guide rewritten for every target: per-browser extension URLs, Firefox temporary vs signed
  vs Developer Edition (with the sign command), Firefox for Android debug menu, and a five-step
  "first run" checklist so a fresh install can be verified in a minute.
- `npm run firefox:dev` for a throwaway profile with hot reload.

### Fixes

- Popup, profile row: `.id-option span` also matched the avatar, so the 24px square stretched into a
  full-width box. The name has its own class and the avatar is pinned.
- Popup, profile switcher: 778px of content inside a 600px window meant a scrollbar inside a scrollbar.
  It lists five profiles, offers "N more in Settings", and hides the hero, the stopped hosts and the
  picker button while it is open: 581px, no scroll.
- Allowlist: a bare word, a URL or a host with a space used to be stored verbatim, so a chip appeared
  and matched nothing. Entries are normalised to a host, validated, and refused with a reason under
  the field; long hosts truncate inside the chip instead of widening the card.
- Identity names are unique: a second "Main" becomes "Main 2", on create and on rename. The "frame"
  glyph was missing from the background allowlist, so picking it fell back to "person".
- Settings at phone width (380px): the masthead wraps instead of squeezing the lede into one word per
  row, and the table drops the Mode column so the actions are not clipped.
- Settings -> Identities: the icon picker showed a text combobox, the name wrapped under it, and the
  active chip sat flush against Delete. One row now reads left to right — glyph square (native picker
  behind it, caret on hover), name, mode, saved, switches, then the actions with a 10px gap. Columns
  are fixed-width with tabular numerals so headers and values line up.
- `npm run shots` wrote to `.shots/` while the site reads `docs/shots/`, so the published
  screenshots had been frozen at v0.7.2. The script now writes the documented place, at 2x.
- Store frames: `npm run store:shots` composes `store/screenshots/` (1280x800, rendered at 2x) from
  those captures, with no image library in the dependency tree.

### Packaging

- `release/void-ads-0.7.4-signed.xpi` — signed by addons.mozilla.org, installs permanently via
  `about:addons` then gear icon then "Install Add-on From File...".

## 0.7.3 — 2026-12-03

### Security

- CI actions pinned to commit SHAs, workflow token reduced to `contents: read`, `persist-credentials: false`, and Dependabot added for actions and npm.
- Secret scanning, push protection and Dependabot security updates enabled on the repository.
- `SECURITY.md` (reporting path, in-scope, out-of-scope, accepted risks) and `docs/security-audit.md` (findings, killed hypotheses with evidence, residuals).

### Fixed

- **The scriptlets switch did nothing.** The MAIN-world script is declared statically, so it ran
  everywhere and never read `settings.scriptlets`. The ISOLATED content script now publishes the
  switch on `<html>` and the MAIN world exits when it is off. Two end-to-end checks assert both
  directions.
- **Import accepted any shape.** A backup was written to storage after a key-name check only, so a
  malformed file produced a popup that broke on the next boot. Every key is type-checked now, unusable
  keys are skipped and named in the notice.

### Docs

- Install guide rewritten for every target: per-browser extension URLs, Firefox *temporary* vs *signed*
  vs Developer Edition (with the `web-ext sign` command), Firefox for Android's debug menu, and a
  five-step "first run" checklist so a new install can be verified in a minute.
- `npm run firefox:dev` for a throwaway profile with hot reload.

### Added

- `docs/parity-audit.md`: capability matrix against three public blockers, the debug findings, each
  setting traced to its consumer and its assertion, and the ordered list of what parity would take.
- Two end-to-end checks for the scriptlet switch (51 checks total).

## 0.7.2 — 2026-12-02

### Added

- **Clear all data** in Settings → Data, with a second confirming click. It wipes extension storage,
  removes *every* dynamic rule (allowlist, pauses, fetched filter deltas), re-enables the static ruleset
  and leaves one usable identity. The privacy policy has promised this control since 0.6; now it exists.
- `va:reset` message, and four end-to-end checks that assert the wipe rather than trusting it.
- `docs/policy-audit.md`: the pre-launch audit, its evidence, and the items that belong to a lawyer.
- `platforms.html` on the site: every artifact, the universal build explained, OS and store status, and
  an explicit verified / unverified table.

### Changed

- **Monochrome, everywhere.** The extension's tokens, the identity palette and the site are black,
  white and neutral grey — no hue anywhere, light and dark both. Identities are told apart by a drawn
  glyph and weight of ink, not by colour.
- **A drawn icon set** (`src/icons/ui`, sources + built SVGs, linted by the draw-icons rules):
  shield, person, briefcase, shopping-bag, globe, gamepad, flask and a picker frame. Profiles in the
  popup now show their glyph instead of a letter, and Settings lets you pick one per identity.
  The "Block an element" row uses the new picker frame instead of the old cursor arrow.
- `src/shared/glyphs.js` is generated from the icon set at build time and inlined, so icons draw in
  `currentColor` without a runtime fetch.
- Site restyled: pure monochrome in light and dark, keyboard-visible focus rings, mobile nav that keeps
  every link reachable, an evidence section linking the field report and release checksums, and a
  platforms page.
- Privacy policy: version tag moved to 0.7.1+, new "This website" section (no cookies, no analytics, no
  third-party requests), deletion wording now names the real control.
- Terms: backup bullet names both Export and Clear.
- Claims corrected to measured values (143 KB installed, 85 KB JS, 49 e2e checks).
- Mobile nav no longer hides every link behind the footer.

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
