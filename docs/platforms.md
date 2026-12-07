# Supported platforms

One source tree, eight release artifacts. `dist/` is generated; `npm run build` emits every row
below, `npm run package` zips them into `release/`.

| Target | Build | Engine | Install |
|---|---|---|---|
| Chrome, Chromium | `dist/chrome` | MV3 service worker | `chrome://extensions` → Developer mode → Load unpacked |
| Microsoft Edge | `dist/edge` | MV3 service worker | `edge://extensions` → Load unpacked |
| Brave | `dist/brave` | MV3 service worker | `brave://extensions` → Load unpacked |
| Opera | `dist/opera` | MV3 service worker | `opera://extensions` → Load unpacked |
| Vivaldi | `dist/vivaldi` | MV3 service worker | `vivaldi://extensions` → Load unpacked |
| Firefox 128+ | `dist/firefox` | MV3 event page | `about:debugging` → Load Temporary Add-on → `manifest.json` |
| Safari 16.4+ (macOS) | `dist/safari` | WebKit, converted | `safari-web-extension-converter dist/safari` in Xcode |
| Anything above | `dist/universal` | both background forms | one package that loads in Chromium *and* Firefox |

The five Chromium builds are the same payload with a different `minimum_chrome_version`, which is
the only field each store actually validates. Opera gets `102` because that is the first Opera on
Chromium 116; Chrome, Edge, Brave, Vivaldi and Safari get `116`.

## The universal build

`dist/universal/manifest.json` declares **both** background forms:

```json
"background": { "service_worker": "background/sw.js", "scripts": ["shared/api.js", "..."] }
```

Chromium uses `service_worker` and ignores `scripts`. Firefox uses `scripts` and ignores
`service_worker`. Both were verified, not assumed:

- **Chrome 158**: installed over `Extensions.loadUnpacked`, service worker registered,
  `getEnabledRulesets()` → `["void-ads"]`, message router answered.
- **Firefox validator** (`web-ext lint`, addons-linter): `0 errors`, one expected warning —
  `"/background/service_worker" is not supported`. Firefox ignores it.

The universal manifest also carries `browser_specific_settings.gecko` (id, `strict_min_version`,
`data_collection_permissions`) and the Firefox-only `contextualIdentities` permission.
Chromium ignores unknown permissions with a manifest warning.

Lint status of the two Firefox-capable builds:

```
dist/firefox    errors 0  warnings 0  notices 0
dist/universal  errors 0  warnings 1  notices 0   (service_worker unsupported — expected)
```

## Operating systems

| OS | Chromium family | Firefox | Notes |
|---|---|---|---|
| Windows 10/11 | yes | yes | tested on Windows 11, Chrome 158 |
| macOS 12+ | yes | yes | Chrome/Edge/Brave/Opera/Vivaldi all ship MV3 |
| Linux (x86-64, arm64) | yes | yes | Firefox on Linux keeps the full container path |
| ChromeOS | yes | — | Chromium extensions install normally |
| Android | **no** | **yes, reduced** | see below |
| iOS / iPadOS | **no** | **no** | Safari extensions only, or Orion |

### Android

- **Chromium for Android does not support extensions.** Not a Manifest V3 limitation — the browser
  has no extension runtime at all. Edge Canary can sideload a few extensions behind a flag, but
  there is no store path and no `declarativeNetRequest` guarantee, so Void Ads does not target it.
- **Firefox for Android** (128+, MV3 supported) runs Void Ads with a reduced surface:
  - blocking: full — `declarativeNetRequest` static ruleset works;
  - consent banners: full;
  - identity isolation: **cookie-jar only** — `contextualIdentities` is not implemented on Android,
    so `mode` resolves to `cookiejar`;
  - keyboard shortcuts: unavailable (no `commands` API on Android) — the clipboard bridge silently
    does not register, and the rest of the worker boots normally;
  - context menus: unavailable (no `contextMenus` API) — the element picker is reachable from the
    popup instead;
  - per-tab blocked count: hidden, because `getMatchedRules()` is Chromium-only.

  These are guarded at runtime: the worker checks for `commands` and `contextMenus` before binding
  them, so a missing API cannot break the boot.

### iOS / iPadOS

No Safari WebExtension can be produced on Windows; it requires Xcode and an Apple developer account.
Two paths exist:

1. **Safari**: `safari-web-extension-converter dist/safari` on macOS, then build the generated
   Xcode project. Blocking works; `contextualIdentities` does not exist in Safari, so identities
   fall back to cookie-jar mode.
2. **Orion** (Kagi) on iOS/iPadOS/macOS loads Chrome and Firefox WebExtensions natively. The
   universal build is the right artifact for it.

## Store publishing

| Store | Artifact | Notes |
|---|---|---|
| Chrome Web Store | `void-ads-chrome.zip` | MV3, `declarativeNetRequest`, `<all_urls>` host access needs justification |
| Edge Add-ons | `void-ads-edge.zip` | accepts the Chrome package; `npm run store:edge` stages the zip, the 300×300 logo, three 1280×800 shots and the filled form in `release/edge/` — Partner Center is the only interactive step |
| Firefox AMO | `void-ads-firefox.zip` | listed and public: 0.7.4 signed by Mozilla, one-click install at addons.mozilla.org; gecko id `void-ads@iliv007`; `data_collection_permissions: none` declared |
| Opera Add-ons | `void-ads-opera.zip` | Chrome package, `minimum_chrome_version` lowered to 102 |
| Safari App Store | `dist/safari` | conversion + Xcode signing on macOS |

`scripts/verify.mjs` checks the artifacts that go into these zips: manifest version, exact
permission set, both icon states, compiled ruleset byte-parity, no parser import, no source maps,
size budget, and that each target declares the background form its engine supports.

## What is verified, and what is not

| Claim | Evidence |
|---|---|
| Loads, blocks and hides in Chrome 158 | `npm run test:e2e` — 62 checks over CDP. The 30-site run in `docs/field-report.md` reports every site *not reachable* from this network, so it proves nothing either way and is not counted as evidence |
| Cosmetic injection on heavy/rewriting pages | fixed in 0.7.1 after 5 sites failed a field run; the local probe pages in `test/chrome-e2e.mjs` cover the same shapes, the live-site re-run does not |
| Survives SPA navigation, iframes, `chrome://` pages | `node test/field.mjs` conditions block |
| Blocking survives a killed service worker | `node test/field.mjs` conditions block |
| Pause lets requests through, resume blocks again | `node test/field.mjs` + e2e |
| Loads and blocks in Edge/Brave/Opera/Vivaldi | identical payload to Chrome, different `minimum_chrome_version`; not launched individually — **not verified** |
| Firefox accepts and enables the build | `npm run test:firefox` — temporary install over WebDriver BiDi |
| Firefox blocking and cosmetic injection at runtime | `npm run test:firefox` on Firefox 161: the cosmetic sheet is injected, the ad container is hidden, and the ad hosts never reach a recording proxy while the control host does (9 checks) |
| Universal loads in both engines | Chrome: verified end to end. Firefox: install, blocking and cosmetics verified at runtime |
| Firefox containers | code path exists and is unit-tested against a mock; **not verified against a live Firefox** |
| Firefox for Android | guarded for missing APIs; **not verified on a device** |
| Safari conversion | documented; **not built here** (needs macOS/Xcode) |

Anything marked *not verified* is honest scope, not a bug report. The e2e suite is the place to
close each gap as the browser automation becomes available.
