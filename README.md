# Void Ads

**Ad blocking, consent rejection and identity isolation in one lightweight extension.**

Void Ads combines the two extensions its author actually ran — Ghostery's blocking
architecture and AdsPower Assistant's session control plane — then removes everything
the WebExtension surface cannot honestly do.

- **Chrome 116+** (MV3 service worker) and **Firefox 128+** (MV3 event page)
- **~81 KB** installed on Chrome, **~69 KB** on Firefox · 46 KB of JS · 20 files
- No account, no server, no telemetry, no remote code

## Install

```bash
npm install                      # dev dependency: the build-time parser
npm run build                    # compile filters, then emit dist/chrome + dist/firefox
```

- **Chrome** — `chrome://extensions` → Developer mode → Load unpacked → `dist/chrome`
- **Firefox** — `about:debugging` → This Firefox → Load Temporary Add-on → `dist/firefox/manifest.json`

If you load the unpacked directory, Chrome writes `_metadata/` into it. Rerun
`npm run build` before packaging so it is not included.

## What it does

### Blocking (Ghostery's architecture)

| Layer | Mechanism |
|---|---|
| Network | `declarativeNetRequest` static ruleset — 112 rules compiled from adblock syntax |
| Cosmetic | 66 generic + 3 per-domain CSS selectors injected at `document_start` |
| Allowlist | Dynamic `allow` rule at priority 10 per site |
| Element picker | Right-click → "hide this element on this site", persisted per host |
| Consent banners | Curated "reject all" selectors, clicked once per host, stored locally |
| Adblock walls | One curated `world: "MAIN"` scriptlet, only for overlays with explicit adblock text |
| Per-tab count | Reads Chrome's own `getMatchedRules()` log; hidden where unsupported |

The filter engine runs **at build time**, never in the browser. Everything ships
pre-compiled, which is why the extension is 81 KB while Ghostery ships ~12 MB of JS.

### Identity isolation (AdsPower's control plane)

| Browser | Mechanism |
|---|---|
| Firefox | Real `contextualIdentities` containers — non-destructive, identities live at once |
| Chrome | Cookie-jar swap — capture, clear, restore per identity |

Plus per-identity clipboard slots (Ctrl+Shift+4 copy, Ctrl+Shift+5 paste,
Ctrl+Shift+3 cycle identity), a toolbar badge for the active identity, and a
settings page with JSON export/import.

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

## Architecture

```
filters.config.json    build recipe: sources, outputs, limits
filters/core.txt       filter source (adblock syntax)
rules/
  void-ads.json        compiled ruleset (generated)
  build-info.json      provenance: source hashes, counts, skip reasons (generated)
scripts/
  build-filters.mjs    orchestrator: load -> parse -> compile -> write
  lib/filter-compiler.mjs   pure AST -> DNR / cosmetics conversion
  build.mjs            emit dist/chrome and dist/firefox
  verify.mjs           assert the built artifacts are correct
src/
  shared/api.js        cross-browser chrome.*/browser.* wrapper
  shared/messages.js   typed message protocol
  shared/theme.css     design tokens
  background/sw.js     Chrome MV3 entry (importScripts)
  background/main.js   router + boot on a single ready promise
  background/identities.js  cookie-jar / container switching
  background/blocker.js     ruleset + allowlist management
  background/bridge.js      clipboard commands + context menus
  background/tracker.js     per-tab blocked count
  content/cosmetic.js       compiled selectors + element picker
  content/autoconsent.js    curated cookie-banner rejection
  content/scriptlets.js     MAIN-world adblock-wall removal
  content/generated-cosmetics.js  compiled selector map (generated)
  popup/               toolbar panel
  options/             identity manager, allowlist, export/import
test/
  smoke.mjs            30 assertions, mocked API, no browser
  chrome-e2e.mjs       26 checks against real Chrome via CDP
```

`@adguard/agtree` (MIT) is a **dev dependency only**. The parser never enters
`dist/`: `npm run verify` fails the build if a parser import appears in shipped code.

## Tests

```bash
npm test                # 30 assertions, no browser
npm run test:e2e        # 26 checks, real Chrome 158 via CDP
npm run verify          # artifact checks: schema, parity, permissions, size
```

`scripts/verify.mjs` deliberately checks the **built output**, not the source tree:
rule schema and id contiguity, manifest permission set, `dist/` byte-parity with the
compiled rules and cosmetics, build-info checksums, that Firefox carries no service
worker, and that no parser import leaked into the bundle.

The e2e suite installs the extension with `Extensions.loadUnpacked` over CDP,
because `--load-extension` no longer loads unpacked extensions in Chrome 158. It
verifies load, boot, ruleset activation, real network blocking, cosmetic injection,
the element picker, consent rejection, MAIN-world wall removal, the tracker-count
API, identity switching with cookie clear/restore, and popup rendering.

## What it deliberately does NOT do

| Capability | Why not |
|---|---|
| Fingerprint spoofing | Lives in AdsPower's Chromium build, not its extension — confirmed by REA on the shipped artifact. No WebExtension can do it reliably. |
| Per-tab proxy | No per-tab proxy API on Chrome; a global override on Firefox. Store-rejection magnet. |
| Native messaging bridge | Requires shipping and signing a native binary outside the extension surface. |
| Remote filter-list refresh | Lists compile at build time. A remote list is a remote code surface; a pinned, checksummed refresh path is deferred. |
| Full scriptlet library | Only explicit adblock-wall overlays are handled. Site-specific patches are what made Ghostery 12 MB. |

## License

MIT. The build-time parser `@adguard/agtree` is MIT. No code from AdsPower,
SandVPN or any closed-source extension is included.

## Credits

- [Ghostery](https://github.com/ghostery/ghostery-extension) — blocking architecture
- [AdGuard agtree](https://github.com/AdguardTeam/tsurlfilter) — the filter parser (MIT)
- AdsPower Assistant — the session/clipboard control-plane pattern (architecture only)
- The "Smoke" Firefox theme — the design tokens
