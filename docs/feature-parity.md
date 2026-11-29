# Void Ads — Feature Parity Matrix

Honest comparison of what each extension actually ships, versus what Void Ads v0.1 does.
Statuses: `yes` / `partial` / `no` / `n/a`.

## Matrix

| Capability | AdsPower Assistant | Ghostery 10.6.14 | Void Ads v0.1 |
|---|---|---|---|
| Ad/tracker request blocking | no | yes | partial |
| Cosmetic element hiding | no | yes | partial |
| Per-site allowlist | no | yes | yes |
| Cookie/session isolation | partial | no | yes |
| Multi-identity switching | yes | no | yes |
| Clipboard commands (Ctrl+Shift+4/5) | yes | no | yes |
| Context-menu actions | yes | no | yes |
| Element picker | no | yes | partial |
| Filter-list engine | no | yes | no |
| Scriptlet injection | no | yes | no |
| Anti-adblock circumvention (MAIN world) | no | yes | no |
| Cookie-banner autoconsent | no | yes | no |
| Tracker analytics/telemetry | no | yes | no |
| Fingerprint spoofing | partial | no | no |
| Per-tab proxy | yes | no | no |
| Native messaging | yes | no | no |
| DevTools panel | no | yes | no |
| Sync across devices | no | partial | no |

### Notes on the cells

- **Ad/tracker request blocking** — Void Ads: static DNR ruleset of 127 domains, no filter-list parsing. Ghostery runs the full `@ghostery/adblocker` pipeline. Void Ads blocks the common ad/tracker domains it ships; it does not parse EasyList/uBO subscriptions.
- **Cosmetic element hiding** — Void Ads: a hand-curated CSS selector list plus a right-click picker persisted per host. Ghostery generates selectors from cosmetic filters at runtime. Void Ads has no filter-driven cosmetic engine.
- **Element picker** — Void Ads ships a right-click "hide this element" picker (selectorFor + per-host storage, capped at 200). Ghostery's picker is filter-aware; Void Ads's is manual.
- **Cookie/session isolation** — AdsPower "partial" because it isolates via its Chromium build's profile machinery, not the extension surface. Void Ads: cookie-jar swap on Chrome, real `contextualIdentities` on Firefox.
- **Multi-identity switching** — Void Ads matches AdsPower's extension-level capability (create/rename/delete/switch/badge). AdsPower's richer profile management lives in its native app, not the extension.
- **Fingerprint spoofing** — AdsPower "partial" only because its spoofing lives in the AdsPower Chromium build, never in the extension (confirmed by REA). No WebExtension can do this reliably. Void Ads honestly does not attempt it.
- **Per-tab proxy** — AdsPower exposes this through its native app/native messaging, not the extension API. Unbuildable from the WebExtension surface.
- **Sync across devices** — Ghostery "partial" via its account sync of settings. Void Ads has no sync; storage is local only.

## The 4 gaps that matter — ranked by user value per line of code

1. **Filter-list engine (parse EasyList/uBO → DNR).** Highest value: turns 127 hand-picked domains into every major subscription. The `@ghostery/adblocker` + `@adguard/dnr-converter` packages are MPL-2.0 and already proven on this exact conversion path. This is the one gap whose closure lifts every other blocking cell from `partial`/`no` toward `yes`.
2. **Scriptlet injection + anti-adblock circumvention (MAIN world).** Without it, adblock-walls and "please disable" interstitials stay unhandled on the sites users hit most. `@ghostery/adblocker` ships the scriptlet library; wiring it is a `world: 'MAIN'` scripting injection, not new research. High value, moderate code.
3. **Cookie-banner autoconsent.** A visible, daily-encountered annoyance Ghostery handles and Void Ads does not. A small rule set of CMP selectors + click-through is low code for high perceived value, though it needs a curated list.
4. **Tracker analytics/telemetry panel.** Ghostery's "who's tracking you" view is a strong trust signal. Void Ads already blocks these domains; surfacing a per-tab count from DNR `onRuleMatchedDebug` (or a counted redirect) is mostly UI work on data it already has.

## The 3 things that must NEVER be added

1. **Fingerprint spoofing** (canvas/WebGL/timezone/audio/font spoofing). REA established AdsPower's spoofing lives in its Chromium build, not its extension. The WebExtension surface cannot intercept these APIs reliably; any attempt is theater that breaks sites and invites store rejection for "misleading functionality."
2. **Per-tab / per-identity HTTP proxy.** Requires `proxy` permission plus per-request `onAuthRequired` credential handling, and on Chrome there is no per-tab proxy API at all — only a single global `chrome.proxy.settings`. AdsPower does this through native messaging to its app. From the extension surface it is either impossible (Chrome) or a global override that fights every other proxy (Firefox). Store-rejection magnet: extensions that route traffic through user-supplied proxies are heavily scrutinized.
3. **Native messaging bridge to a local anti-detect app.** AdsPower's native binary integration is the one thing that makes its fingerprinting real. Shipping a native-messaging host means distributing and signing a native binary, which WebExtension stores reject without a separate review path, and which cannot be built from the extension surface alone. It is unbuildable here.

## Weight statement

Void Ads v0.1 ships **~36 KB of JS + ~31 KB rules (127 DNR rules) ≈ 77 KB total**, versus Ghostery's ~12 MB of JS and the ABP reference at ~329 MB — roughly **1/150th of Ghostery, 1/4200th of ABP**, because it starts at the declarative end and defers the filter-parsing engine to v0.2.
