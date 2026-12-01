<p align="center">
  <img src="src/icons/logo.svg" width="112" height="112" alt="Void Ads">
</p>

<h1 align="center">Void Ads</h1>

<p align="center"><strong>Ad blocking, consent rejection and identity isolation in one lightweight extension.</strong></p>

<p align="center">
  <a href="https://iliv007.github.io/Void-ads/">Website</a> ·
  <a href="https://iliv007.github.io/Void-ads/docs.html">Documentation</a> ·
  <a href="https://iliv007.github.io/Void-ads/privacy.html">Privacy</a> ·
  <a href="https://iliv007.github.io/Void-ads/terms.html">Terms</a> ·
  <a href="https://github.com/ILIV007/Void-ads/releases/latest">Download</a>
</p>

Void Ads combines the two extensions its author actually ran — Ghostery's blocking
architecture and AdsPower Assistant's session control plane — then removes everything
the WebExtension surface cannot honestly do.

- **Chrome 116+** (MV3 service worker) and **Firefox 128+** (MV3 event page)
- **~154 KB** installed on both browsers · 81 KB of JS · 31 files
- No account, no server, no telemetry, no remote code

## The two icon states

The toolbar icon is the mark, and the mark carries the state — no badge letters:

| Icon | State | Meaning |
|---|---|---|
| <img src="src/icons/icon128.png" width="42" alt="on"> | **On** | The ring with the shield: this page is protected |
| <img src="src/icons/icon128-off.png" width="42" alt="off"> | **Off** | The same ring with the shield removed: protection is paused, allowed here, or switched off |

The header mark inside the popup and the settings page follows the same rule, so the
page and the toolbar never disagree.

## Screenshots

| Popup, dark (default) | Popup, light |
|---|---|
| <img src="docs/shots/popup-dark.png" width="300" alt="Popup, dark theme"> | <img src="docs/shots/popup-light.png" width="300" alt="Popup, light theme"> |

<img src="docs/shots/options-dark.png" width="640" alt="Settings page">

## Install

**Site with the full guide and direct download links:** https://iliv007.github.io/Void-ads/

```bash
npm install                      # dev dependency: the build-time parser
npm run build                    # compile filters, then emit dist/chrome + dist/firefox
```

- **Chrome** — `chrome://extensions` → Developer mode → Load unpacked → `dist/chrome`
- **Firefox** — `about:debugging` → This Firefox → Load Temporary Add-on → `dist/firefox/manifest.json`

If you load the unpacked directory, Chrome writes `_metadata/` into it. Rerun
`npm run build` before packaging so it is not included.

## The popup

Five zones, weight descending, so the number you came for is the first thing you read:

1. **The count.** One number in a ring: how many requests were stopped before this page
   finished loading.
2. **Pause on this site.** 15 minutes, one hour, or until the browser restarts. While a
   pause is active the same card counts down and offers Resume.
3. **Stopped here.** The five busiest hostnames on this page and how many requests each
   one lost.
4. **Identity.** The active session, with a one-tap switcher and an inline create form.
5. **Protection on this site.** A small switch at the bottom: on = block here, off =
   this site joins the allowlist.

Plus two header buttons (theme, settings) and one action worth a button: *Block an
element…*, which puts the page in picker mode — hover highlights, click hides, Esc
cancels — and stores the selector per host.

### Theme

Dark ships as the default. The header button cycles **dark → light → system** and the
settings page carries the same three-way control; both write one key, so they can never
disagree. No theme attribute, no flash of the wrong palette: the dark tokens sit on
`:root` and light is the override.

## What it does

### Blocking (Ghostery's architecture)

| Layer | Mechanism |
|---|---|
| Network | `declarativeNetRequest` static ruleset — 112 rules compiled from adblock syntax |
| Cosmetic | 66 generic + 3 per-domain CSS selectors injected at `document_start` |
| Allowlist | Two dynamic `allow` rules per site: its own requests, and requests it starts |
| Temporary pause | The same allow rules, with a timestamp; pruned without an alarm |
| Element picker | Hover, click, done — right-click also works, and Esc cancels |
| Consent banners | Curated "reject all" selectors, clicked once per host, stored locally |
| Adblock walls | One curated `world: "MAIN"` scriptlet, only for overlays with explicit adblock text |
| Per-tab count | Reads Chrome's own `getMatchedRules()` log; hidden where unsupported |
| Filter updates | Fetch a compiled delta, verify its sha256, apply as dynamic rules |

The filter engine runs **at build time**, never in the browser. Everything ships
pre-compiled, which is why the extension is a few dozen kilobytes while Ghostery ships
~12 MB of JS.

### Identity isolation (AdsPower's control plane)

| Browser | Mechanism |
|---|---|
| Firefox | Real `contextualIdentities` containers — non-destructive, identities live at once |
| Chrome | Cookie-jar swap — capture, clear, restore per identity |

Plus per-identity clipboard slots (Ctrl+Shift+4 copy, Ctrl+Shift+5 paste,
Ctrl+Shift+3 cycle identity) and a settings page with JSON export/import.

## Filters

`filters/core.txt` is plain adblock syntax. `filters.config.json` declares which
sources to compile and where the output goes.

```bash
npm run build:filters            # recompile from filters.config.json
node scripts/build-filters.mjs   # same thing
```

Every source can be a local file, a URL, or an inline block, and may carry a
`sha256` that must match. Sources marked `"required": false` are skipped with a
warning instead of failing the build.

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

Skipped, with the reason recorded in `rules/build-info.json`: `$csp`, `$redirect`,
`$removeparam`, `$replace`, `$header`, `$cookie`, `$removeheader`, scriptlets,
`$badfilter`, and any modifier the declarative engine cannot express. There is no
runtime parser, so an unsupported rule cannot sneak in later.

## Filter updates

Compile a supplement list and publish the artifact:

```bash
npm run build:remote        # writes remote/void-ads-filters-s1.json and prints its sha256
npm run build:remote:pin    # also writes that sha256 into src/shared/updates.js
```

Then host the file anywhere over https and paste the URL in Settings → Filter updates.

The artifact is **data, never code**: a JSON array of declarative rule objects. The
extension fetches it, hashes it, validates every rule against a strict schema, and only
then applies it with `updateDynamicRules` in a reserved id range. No parser and no
`eval` exists in the shipped bundle.

| Situation | Behaviour |
|---|---|
| `pin` set, hash matches | Applied immediately |
| `pin` set, hash differs | Refused, reported as a checksum mismatch |
| no `pin`, artifact valid | **Staged**; the settings page lists the domains it would add and waits for Apply |
| unknown condition key, `redirect`, non block/allow action | Whole payload refused, all or none |
| over the rule cap | Refused |
| plain `http://` endpoint | Refused, except a loopback host |

Applying a delta never touches the static ruleset or the allowlist, and "Discard"
removes every remote rule again. The endpoint is empty by default: out of the box,
nothing is fetched.

## Architecture

```
filters.config.json    build recipe: sources, outputs, limits
filters/core.txt       static filter source (adblock syntax)
filters/remote.txt     supplement compiled into the refreshable delta
remote/                published artifact (generated)
rules/
  void-ads.json        compiled ruleset (generated)
  build-info.json      provenance: source hashes, counts, skip reasons (generated)
scripts/
  build-filters.mjs    orchestrator: load -> parse -> compile -> write
  lib/filter-compiler.mjs   pure AST -> DNR / cosmetics conversion
  build.mjs            emit dist/chrome and dist/firefox
  build-updates.mjs    compile the refreshable delta artifact
  make-icons.mjs       render every icon and logo from the design geometry
  shoot-pages.mjs      screenshot the real popup and settings pages in both themes
  verify.mjs           assert the built artifacts are correct
src/
  shared/api.js        cross-browser chrome.*/browser.* wrapper
  shared/messages.js   typed message protocol
  shared/theme.css     design tokens, dark by default
  shared/updates.js    endpoint, sha256 pin, rule cap
  background/sw.js     Chrome MV3 entry (importScripts)
  background/main.js   router + boot on a single ready promise
  background/identities.js  cookie-jar / container switching
  background/blocker.js     ruleset, allowlist, pause window, icon state
  background/bridge.js      clipboard commands + context menus
  background/tracker.js     per-tab blocked count, grouped by hostname
  background/updater.js     fetch, verify, validate and apply the delta
  content/cosmetic.js       compiled selectors, picker mode, persisted hides
  content/autoconsent.js    curated cookie-banner rejection
  content/scriptlets.js     MAIN-world adblock-wall removal
  content/generated-cosmetics.js  compiled selector map (generated)
  icons/                icon{16,32,48,128,256,512}[-off].png + logo.svg (generated)
  popup/                three-weight panel: count, pause, identity
  options/              identity manager, allowlist, updates, export/import, theme
test/
  smoke.mjs            51 assertions, mocked API, no browser
  chrome-e2e.mjs       45 checks against real Chrome via CDP
docs/
  feature-parity.md    capability matrix against AdsPower Assistant and Ghostery
  rea-findings.md      what reverse engineering the shipped artifacts actually showed
  shots/               the screenshots referenced above
```

`@adguard/agtree` (MIT) is a **dev dependency only**. The parser never enters
`dist/`: `npm run verify` fails the build if a parser import appears in shipped code.

## Tests

```bash
npm test                # 51 assertions, no browser
npm run test:e2e        # 45 checks, real Chrome 158 via CDP
npm run verify          # artifact checks: schema, parity, permissions, size
```

`scripts/verify.mjs` deliberately checks the **built output**, not the source tree:
rule schema and id contiguity, manifest permission set, both icon states present,
`dist/` byte-parity with the compiled rules and cosmetics, build-info checksums, that
Firefox carries no service worker, and that no parser import leaked into the bundle.

The e2e suite installs the extension with `Extensions.loadUnpacked` over CDP,
because `--load-extension` no longer loads unpacked extensions in Chrome 158. It
verifies load, boot, ruleset activation, real network blocking, cosmetic injection,
the element picker, consent rejection, MAIN-world wall removal, the tracker-count
API, identity switching with cookie clear/restore, the popup's five zones and its
theme cycle, the pause control, and that the toolbar icon carries no badge text.

`scripts/shoot-pages.mjs` is how the screenshots above were made: a throwaway Chrome,
the built extension loaded over CDP, and each page captured in both themes.

## What it deliberately does NOT do

| Capability | Why not |
|---|---|
| Fingerprint spoofing | Lives in AdsPower's Chromium build, not its extension — confirmed by REA on the shipped artifact. No WebExtension can do it reliably. |
| Per-tab proxy | No per-tab proxy API on Chrome; a global override on Firefox. Store-rejection magnet. |
| Native messaging bridge | Requires shipping and signing a native binary outside the extension surface. |
| Remote *code* updates | The refresh path only accepts declarative rule data. A scriptlet or bootstrap payload is never applied. |
| Full scriptlet library | Only explicit adblock-wall overlays are handled. Site-specific patches are what made Ghostery 12 MB. |

## License

MIT. Installing or using the extension means you accept the [terms](https://iliv007.github.io/Void-ads/terms.html); what is stored on your device is listed in the [privacy policy](https://iliv007.github.io/Void-ads/privacy.html). The build-time parser `@adguard/agtree` is MIT. No code from AdsPower or any
closed-source extension is included.

## Credits

- [Ghostery](https://github.com/ghostery/ghostery-extension) — blocking architecture
- [AdGuard agtree](https://github.com/AdguardTeam/tsurlfilter) — the filter parser (MIT)
- AdsPower Assistant — the session/clipboard control-plane pattern (architecture only)
- The "Smoke" Firefox theme — the design tokens
