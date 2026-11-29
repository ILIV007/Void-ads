# REA findings behind Void Ads

Two targets, analysed with `rea analyze-javascript-application` (rea 6.4.0), read-only.
Coverage is **partial** on both: REA recovers inert syntax, not runtime behaviour. Everything
below is observation from shipped artifacts unless marked *inference*.

---

## Target 1 — AdsPower Assistant 1.0.10 (Chrome, MV3)

```
evidence_id       ev_348fddf2dc0a0fa363a638f9d8571d8a3b6355731745e004240aec61507bb639
root_artifact_sha 6702a69034b33153…
files 12 · js parsed 5 · findings 88 · coverage partial
```

Observed:

- **Five JavaScript modules only.** The whole extension is a thin client. `dist/background/index.mjs`
  is the ES-module service worker; `dist/contentScripts/index.global.js` is the page-side half.
- Manifest surface: `storage`, `cookies`, `scripting`, `webNavigation`, `contextMenus`, `activeTab`,
  host `*://*/*`, content script at `document_start`, `all_frames`, `match_origin_as_fallback`.
- Commands: `copy` (Ctrl+Shift+4), `paste` (Ctrl+Shift+5), `paste_auto`.
- Network: `browserext.adspower.net` (phishing-site check endpoint), `start.adspower.net`,
  `adspower.com` / `adspower.net`. The runtime coordination with the desktop app happens over a
  local agent, not over these hosts.
- The literal `fingerprint_id` appears in the bundle; the canvas/WebGL/timezone/UA spoofing code
  does **not**.

Conclusion that shaped the product: **the anti-detect engine lives in the AdsPower Chromium
build, not in its extension.** Copying "AdsPower's fingerprinting" is impossible from this
artifact. What is genuinely in the extension, and reusable, is the *session and clipboard
control plane*: cookie access for profile switching, and commands → `executeScript` → clipboard.

---

## Target 2 — Ghostery AdBlocker 10.6.14 (Firefox, MV2)

```
evidence_id       ev_054627e4b726b7a9ad7ffc13296d8fa8c5286fdce351ff59a4e59847561304da
root_artifact_sha fb2942ddd109801d…
files 1240 · js parsed 1199 · modules 402 · findings 4636 · coverage partial
```

Observed module distribution (files per package):

| files | package |
|---|---|
| 133 | `@adguard/agtree` — adblock filter syntax tree |
| 123 | `linkedom` — DOM in the background for cosmetic filtering |
| 100 | `@sentry/core` — error reporting |
| 95 | `@whotracksme/reporting` — tracker telemetry |
| 63 | `@adguard/dnr-converter` — **filters → declarativeNetRequest** |
| 43 | `@ghostery/adblocker` — matching engine |
| 28 | `hybrids` — web-component UI framework |
| 19 | `@remusao/small` — selector hashing |
| 12 | `tldts-core` — eTLD+1 |

Also present: `@ghostery/urlfilter2dnr`, `@ghostery/config`, `@ghostery/scriptlets`,
`@adguard/scriptlets`, `@duckduckgo/autoconsent`, `@remusao/smaz` (list compression),
`htmlparser2`, `css-select`, `apexsankey`, `plotly`.

Three findings matter for a new build:

1. **Ghostery already carries its MV3 path.** `@adguard/dnr-converter` + `@ghostery/urlfilter2dnr`
   are the off-the-shelf filter→DNR compilers. Any new blocker should start there instead of
   writing a converter.
2. The blocking engine (`@ghostery/adblocker*`) and the converters are **MPL-2.0**, so they are
   usable as dependencies. Their *extension* code is not what you need; the packages are.
3. Cosmetic filtering is split: injected CSS from an ISOLATED-world content script, plus
   MAIN-world patching for anti-adblock circumvention. The second half is the part that breaks
   sites and needs a curated list — Void Ads v0.1 ships only the CSS half on purpose.

Manifest: MV2, `persistent: false`, `background.type: "module"`, `webRequestBlocking`,
`strict_min_version: 128.0`. **Not MV3-ready today**, despite owning MV3 building blocks.

---

## What Void Ads took from each

| from | taken | left behind |
|---|---|---|
| AdsPower | cookie-jar read/write for identity switching; commands→clipboard bridge with the same Ctrl+Shift+4/5; `match_origin_as_fallback` | the fingerprint claims (they are the browser's, not the extension's), the adspower.net endpoints |
| Ghostery | declarative blocking as the primary path; cosmetic CSS in an isolated world; the knowledge that `@adguard/dnr-converter` exists for v0.2 | the 12 MB engine + Sentry + whoTracks.me telemetry, `webRequestBlocking`, MAIN-world patching |

## Stated limits of v0.1

- Chrome: identity switching moves **cookies**; localStorage, IndexedDB and cache are untouched.
  This is a session swap, not a profile.
- Firefox: identities become **containers**, so nothing is destroyed and two identities can be
  open at once. This is strictly better, and it is why the Firefox path is the real one.
- Blocking is a 127-rule static declarative set, not a filter-list engine. Expect it to catch
  the big networks and miss site-specific ad slots.
- No fingerprint spoofing, no help with anti-bot detection, and the extension says so in its own
  settings page.
