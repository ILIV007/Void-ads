# Architecture

One source tree, compiled once, shipped to eight targets. This document is the technical detail
that does not belong on the front page.

```
filters.config.json    build recipe: sources, outputs, limits
filters/core.txt       static filter source (adblock syntax)
filters/remote.txt     supplement compiled into the refreshable delta
remote/                published artifact (generated)
rules/
  void-ads.json        compiled ruleset (generated)
  build-info.json      provenance: source hashes, counts, skip reasons (generated)
scripts/
  build-filters.mjs         orchestrator: load -> parse -> compile -> write
  lib/filter-compiler.mjs   pure AST -> DNR / cosmetics conversion
  build.mjs                 emit every dist target
  build-updates.mjs         compile the refreshable delta artifact
  make-icons.mjs            render every icon and logo from the design geometry
  shoot-pages.mjs           screenshot the real popup and settings pages in both themes
  verify.mjs                assert the built artifacts are correct
  package.mjs               zip every target with stable release names
src/
  shared/api.js             cross-browser chrome.*/browser.* wrapper
  shared/messages.js        typed message protocol
  shared/backup.js          import validation: type-checked, normalised, testable without a browser
  shared/theme.css          design tokens, dark by default
  shared/updates.js         endpoint, sha256 pin, rule cap
  background/sw.js          Chromium MV3 entry (importScripts)
  background/main.js        router + boot on a single ready promise
  background/identities.js  cookie-jar / container switching
  background/blocker.js     ruleset, allowlist, pause window, icon state
  background/bridge.js      clipboard commands + context menus
  background/tracker.js     per-tab blocked count, grouped by hostname
  background/updater.js     fetch, verify, validate and apply the delta
  content/cosmetic.js       compiled selectors, picker mode, persisted hides
  content/autoconsent.js    curated cookie-banner rejection
  content/scriptlets.js     MAIN-world adblock-wall removal
  content/generated-cosmetics.js  compiled selector map (generated)
  icons/                    icon{16,32,48,128,256,512}[-off].png + logo.svg (generated)
  popup/                    three-weight panel: count, pause, identity
  options/                  identity manager, allowlist, updates, export/import, theme
test/
  smoke.mjs                 67 assertions, mocked API, no browser
  chrome-e2e.mjs            61 checks against real Chrome via CDP
  firefox.mjs               9 checks against real Firefox via WebDriver BiDi
```

## Blocking

| Layer | Mechanism |
|---|---|
| Network | `declarativeNetRequest` static ruleset — 28,183 rules compiled from adblock syntax |
| Cosmetic | 66 generic + 3 per-domain CSS selectors injected at `document_start` |
| Allowlist | Two dynamic `allow` rules per site: its own requests, and requests it starts |
| Temporary pause | The same allow rules, with a timestamp; pruned without an alarm |
| Element picker | Hover, click, done — right-click also works, and Esc cancels |
| Consent banners | Curated "reject all" selectors, clicked once per host, stored locally |
| Adblock walls | One curated `world: "MAIN"` scriptlet, only for overlays with explicit adblock text |
| Per-tab count | Reads Chrome's own `getMatchedRules()` log; hidden where unsupported |
| Filter updates | Fetch a compiled delta, verify its sha256, apply as dynamic rules |

The filter engine runs **at build time**, never in the browser. Everything ships pre-compiled, which
is why the extension is a few dozen kilobytes while general-purpose blockers ship megabytes of JS.

### Identity isolation

| Browser | Mechanism |
|---|---|
| Firefox | Real `contextualIdentities` containers — non-destructive, identities live at once |
| Chromium | Cookie-jar swap — capture, clear, restore per identity |
| Firefox for Android | Cookie-jar swap (containers absent), same code path as Chromium |

Plus per-identity clipboard slots (Ctrl+Shift+4 copy, Ctrl+Shift+5 paste, Ctrl+Shift+3 cycle
identity) and a settings page with JSON export/import.

## Filters

`filters/core.txt` is plain adblock syntax. `filters.config.json` declares which sources to compile
and where the output goes.

```bash
npm run build:filters            # recompile from filters.config.json
```

Every source can be a local file, a URL, or an inline block, and may carry a `sha256` that must
match. Sources marked `"required": false` are skipped with a warning instead of failing the build.

### What compiles, and what does not

The compiler converts a rule or reports it as skipped — it never drops one silently.
Supported modifiers:

| Modifier | Becomes |
|---|---|
| `$script`, `$image`, `$xhr`, … | `condition.resourceTypes` |
| `$third-party` / `$first-party` | `condition.domainType` |
| `$domain=a.com,b.com` | `condition.initiatorDomains` |
| `$domain=~a.com` / `$~domain=a.com` | `condition.excludedInitiatorDomains` |
| `$denyallow=a.com` | `condition.excludedRequestDomains` |
| `$important` | `priority: 2` (blocks) or `4` (exceptions) |
| `@@` | `action: allow`, `priority: 3` |
| `/regex/` | `condition.regexFilter`, rejected if not RE2-safe |

Skipped, with the reason recorded in `rules/build-info.json`: `$csp`, `$redirect`, `$removeparam`,
`$replace`, `$header`, `$cookie`, `$removeheader`, scriptlets, `$badfilter`, and any modifier the
declarative engine cannot express. There is no runtime parser, so an unsupported rule cannot sneak
in later.

## Filter updates

```bash
npm run build:remote        # writes remote/void-ads-filters-s1.json and prints its sha256
npm run build:remote:pin    # also writes that sha256 into src/shared/updates.js
```

Then host the file anywhere over https and paste the URL in Settings → Filter updates.

The artifact is **data, never code**: a JSON array of declarative rule objects. The extension
fetches it, hashes it, validates every rule against a strict schema, and only then applies it with
`updateDynamicRules` in a reserved id range. No parser and no `eval` exists in the shipped bundle.

| Situation | Behaviour |
|---|---|
| `pin` set, hash matches | Applied immediately |
| `pin` set, hash differs | Refused, reported as a checksum mismatch |
| no `pin`, artifact valid | **Staged**; the settings page lists the domains it would add and waits for Apply |
| unknown condition key, `redirect`, non block/allow action | Whole payload refused, all or none |
| over the rule cap | Refused |
| plain `http://` endpoint | Refused, except a loopback host |

Applying a delta never touches the static ruleset or the allowlist, and "Discard" removes every
remote rule again. The endpoint is empty by default: out of the box, nothing is fetched.

## Permission budget

Seven permissions, and each one is used:

| Permission | Used for |
|---|---|
| `storage` | identities, allowlist, pauses, settings, staged delta |
| `cookies` | cookie-jar capture, clear and restore |
| `scripting` | clipboard bridge, element picker injection |
| `tabs` | per-tab icon state and blocked count |
| `declarativeNetRequest` | the blocking engine and allowlist rules |
| `declarativeNetRequestFeedback` | `getMatchedRules()` for the per-tab count |
| `contextMenus` | clipboard and element-picker menu items |
| `<all_urls>` host access | rules apply on any site the user visits |

`activeTab` was dropped: `<all_urls>` already covers the bridge, so the extra grant bought nothing
and widened the install prompt. Firefox adds `contextualIdentities`, which is what makes its
identity model non-destructive.

## Build and test

```bash
npm run build     # filters, then all eight dist targets
npm test          # 67 assertions, no browser
npm run test:e2e  # 61 checks, real Chrome 158 via CDP
npm run test:firefox  # 9 checks, real Firefox 161 via WebDriver BiDi
npm run verify    # artifact checks: schema, parity, permissions, size
npm run release   # build + all eight release zips
```

`scripts/verify.mjs` deliberately checks the **built output**, not the source tree: rule schema and
id contiguity, manifest permission set, both icon states, `dist/` byte-parity with the compiled
rules and cosmetics, build-info checksums, that the Firefox build carries no service worker, that
the universal build carries both background forms, and that no parser import leaked into the
bundle.

The e2e suite installs the extension with `Extensions.loadUnpacked` over CDP, because
`--load-extension` no longer loads unpacked extensions in Chrome 158. It verifies load, boot,
ruleset activation, real network blocking, cosmetic injection, the element picker, consent
rejection, MAIN-world wall removal, the tracker-count API, identity switching with cookie
clear/restore, the popup's five zones and its theme cycle, the pause control, and that the toolbar
icon carries no badge text.
