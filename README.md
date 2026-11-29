# Void Ads

Advert-blocking + identity isolation, combined from two extensions the user runs:
Ghostery (blocking engine architecture) and AdsPower Assistant (session/identity control).

## What is honestly borrowed

**From Ghostery (REA evidence, 1240 files / 1199 JS modules):**
- filter syntax -> DNR conversion path (`@adguard/dnr-converter`, `@ghostery/urlfilter2dnr`)
- static ruleset partitioning + `updateEnabledRulesets` management
- cosmetic filtering as injected CSS (ISOLATED world) + MAIN-world patching for anti-circumvention
- the engine packages are MPL-2.0 (`@ghostery/adblocker*`) so they may be used as dependencies

**From AdsPower Assistant (REA evidence, 5 modules / 459 functions):**
- the `commands` -> clipboard-bridge pattern (Ctrl+Shift+4 / Ctrl+Shift+5)
- cookie-jar read/write for profile switches (`chrome.cookies`)
- `match_origin_as_fallback` on the document_start content script

**NOT borrowed, because it does not exist in the extension:** AdsPower's fingerprint
spoofing lives in the AdsPower Chromium build, not in its extension. No extension can
replicate canvas/WebGL/timezone spoofing reliably from the WebExtension surface.
Void Ads therefore isolates *sessions* (cookies, and real containers on Firefox),
not fingerprints. This is stated in the UI.

## Build

    node scripts/build.mjs

Then load `dist/chrome` (chrome://extensions -> Load unpacked) or
`dist/firefox` (about:debugging -> Load Temporary Add-on -> manifest.json).

## Layout

    rules/void-ads.json        static DNR ruleset (blocking core)
    src/shared/                cross-browser api wrapper, message protocol, theme
    src/background/            service worker: blocker, identities, bridge
    src/content/cosmetic.js    cosmetic CSS + clipboard bridge helper
    src/popup/                 toolbar panel
    src/options/               identity manager
