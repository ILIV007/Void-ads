# Void Ads

**Ad blocking, consent rejection and identity isolation, in one lightweight extension.**

Void Ads combines the two extensions its author actually ran: Ghostery's
blocking architecture and AdsPower's session-control plane — then removes
everything the WebExtension surface cannot honestly do.

- **Chrome 116+** (MV3 service worker) and **Firefox 128+** (MV3 event page)
- **~134 KB** installed, 46 KB of JS, 20 files
- No account, no server, no telemetry, no remote code

## Install

```bash
npm install          # once — pulls the build-time filter engine
node scripts/build-filters.mjs   # compile filter lists -> DNR rules + cosmetics
node scripts/build.mjs           # emit dist/chrome and dist/firefox
```

- **Chrome**: `chrome://extensions` → Developer mode → Load unpacked → `dist/chrome`
- **Firefox**: `about:debugging` → This Firefox → Load Temporary Add-on → `dist/firefox/manifest.json`

## What it does

### Blocking (from Ghostery's architecture)

| Layer | Mechanism |
|---|---|
| Network | `declarativeNetRequest` static ruleset — 104 rules compiled from adblock filter syntax |
| Cosmetic | Compiled CSS selectors injected at `document_start` (generic + per-domain) |
| Allowlist | Dynamic `allow` rules (priority 10) per site |
| Element picker | Right-click → "hide this element on this site", persisted per host |
| Consent banners | Curated "reject all" selectors, clicked once per host, stored locally |
| Adblock walls | One curated `world: "MAIN"` scriptlet removes explicit wall overlays |
| Per-tab count | Reads Chrome's own `getMatchedRules()` log; hidden where unsupported |

The `@ghostery/adblocker` engine (MPL-2.0) runs **at build time**, not in the
extension: `scripts/build-filters.mjs` parses filter lists and emits DNR rules
plus a cosmetic selector map. The shipped extension carries only the compiled
output. This is why Void Ads is ~134 KB while Ghostery ships ~12 MB of JS.

Custom sources can be compiled in: `node scripts/build-filters.mjs ./my-list.txt`
or pass a URL. Nothing is fetched at runtime.

### Identity isolation (from AdsPower's extension)

| Browser | Mechanism |
|---|---|
| Firefox | Real `contextualIdentities` containers — non-destructive, multiple identities live at once |
| Chrome | Cookie-jar swap — capture, clear, restore per identity |

Plus: per-identity clipboard slots (Ctrl+Shift+4 copy / Ctrl+Shift+5 paste /
Ctrl+Shift+3 cycle identity), badge showing the active identity, and a
settings page with JSON export/import.

## What it deliberately does NOT do

| Capability | Why not |
|---|---|
| Fingerprint spoofing | Lives in AdsPower's Chromium build, not its extension. REA analysis of the shipped artifact confirmed this. No WebExtension can do it reliably. |
| Per-tab proxy | No per-tab proxy API on Chrome; global override on Firefox. Store-rejection magnet. |
| Full scriptlet library | Only explicit adblock-wall overlays are handled. Site-specific patches would recreate Ghostery's size. |
| Remote filter-list updates | Lists are compiled at build time. A pinned, checksummed refresh path is deferred: a remote list is a remote code surface. |
| Network-proxy escape | Containers isolate cookies, not network identity. No proxy is bundled. |

## Architecture

```
scripts/
  build-filters.mjs    build-time engine: filter syntax -> DNR + cosmetics
  build.mjs            emits dist/chrome and dist/firefox from src/
src/
  shared/
    api.js             cross-browser chrome.*/browser.* wrapper
    messages.js        typed message protocol
    theme.css          design tokens (from the author's "Smoke" Firefox theme)
  background/
    sw.js              Chrome MV3 service worker entry (importScripts)
    main.js            router + boot (single ready promise)
    identities.js      cookie-jar / container switching
    blocker.js         DNR ruleset + allowlist management
    bridge.js          clipboard commands + context menus
    tracker.js         per-tab blocked count via getMatchedRules()
  content/
    generated-cosmetics.js  compiled selector map (auto-generated)
    cosmetic.js        applies selectors + element picker
    autoconsent.js     rejects curated cookie banners once per host
    scriptlets.js      MAIN-world adblock-wall removal
  popup/               toolbar panel
  options/             identity manager + allowlist + export/import
rules/
  void-ads.json        compiled DNR ruleset
test/
  smoke.mjs            27-case logic test (mocked API, no browser)
  chrome-e2e.mjs       26-check end-to-end test (real Chrome 158 via CDP)
docs/
  rea-findings.md      REA evidence from the two source extensions
  feature-parity.md    honest parity matrix vs AdsPower + Ghostery
```

## Tests

```bash
node test/smoke.mjs         # logic, no browser needed
node test/chrome-e2e.mjs    # real Chrome via CDP (auto-installs the extension)
```

The e2e suite uses `Extensions.loadUnpacked` over CDP (`--load-extension` was
removed in Chrome 158) and verifies: extension load, service worker boot, DNR
ruleset activation, real network blocking (4/4 ad requests blocked, control
untouched), cosmetic CSS injection, element picker, identity switching with
cookie clear/restore, popup rendering, consent rejection, MAIN-world wall
removal, and the tracker-count API.

## License

MIT. The build-time dependency `@ghostery/adblocker` is MPL-2.0 (Ghostery).
No code from AdsPower, SandVPN, or any closed-source extension is included.

## Credits

- [Ghostery](https://github.com/ghostery/ghostery-extension) — blocking
  architecture and the `@ghostery/adblocker` engine (MPL-2.0)
- AdsPower Assistant — the session/clipboard control-plane pattern
  (architecture only; the shipped extension is closed-source)
- The "Smoke" Firefox theme — the design tokens
