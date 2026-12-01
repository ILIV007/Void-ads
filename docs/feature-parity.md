# Void Ads — Feature Parity Matrix

Honest comparison of what each extension actually ships, versus what Void Ads v0.6 does.
Statuses: `yes` / `partial` / `no` / `n/a`.

## Matrix

| Capability | AdsPower Assistant | Ghostery 10.6.14 | Void Ads v0.6 |
|---|---|---|---|
| Ad/tracker request blocking | no | yes | partial |
| Cosmetic element hiding | no | yes | partial |
| Per-site allowlist | no | yes | yes |
| Cookie/session isolation | partial | no | yes |
| Multi-identity switching | yes | no | yes |
| Clipboard commands (Ctrl+Shift+4/5) | yes | no | yes |
| Context-menu actions | yes | no | yes |
| Element picker | no | yes | partial |
| Filter-list engine (build time) | no | yes | yes |
| Scriptlet injection | no | yes | partial |
| Anti-adblock circumvention (MAIN world) | no | yes | partial |
| Cookie-banner autoconsent | no | yes | partial |
| Tracker blocked-count panel | no | yes | yes |
| Per-tracker breakdown on the popup | no | yes | yes |
| Temporary pause, with durations | no | yes | yes |
| Light / dark / system theme | no | yes | yes |
| Toolbar icon reflects on/off state | partial | yes | yes |
| Badge text on the toolbar icon | no | yes | no |
| Fingerprint spoofing | partial | no | no |
| Per-tab proxy | yes | no | no |
| Native messaging | yes | no | no |
| DevTools panel | no | yes | no |
| Sync across devices | no | partial | no |
| Verifiable filter updates | no | yes | yes |

### What changed in v0.6

- **Pause with durations.** 15 minutes, one hour, or until the browser restarts. A pause
  is a timestamp in `storage.local`, not a rule edit: the paused host joins the allow
  rules while it lasts and is pruned lazily (boot, tab activation, popup open), so the
  extension still needs no `alarms` permission and no timer.
- **Theme.** Dark is the default; the popup cycles dark → light → system and the settings
  page carries the same three-way control. One key in settings, so both pages agree.
- **The toolbar icon carries state.** ON is the ring with the shield; OFF is the same ring
  with the shield removed. No badge letters on the icon any more — the active identity is
  read in the popup, where there is room to name it.
- **The shield inside the header mark follows the page**, so the popup header and the
  toolbar agree at a glance.

### Notes on the cells

- **Ad/tracker request blocking** — Void Ads: 112 static DNR rules (110 block, 2 allow, 1 regex) compiled from adblock syntax at build time. Ghostery parses its subscriptions inside the extension at runtime. Void Ads ships the compiled result and refreshes nothing from the network.
- **Cosmetic element hiding** — Void Ads: 66 generic selectors plus 3 domain-scoped entries, compiled from the same source, plus a right-click picker persisted per host. Ghostery generates selectors at runtime from its subscriptions.
- **Filter-list engine** — present in Void Ads as a build-time compile step (`@adguard/agtree`, MIT), not a runtime parser. Sources are declared in `filters.config.json`; each may be a file, a URL, or inline text, optionally pinned with a `sha256`.
- **Scriptlet injection / anti-adblock** — Void Ads ships one curated MAIN-world scriptlet that removes explicit adblock-wall overlays. Ghostery ships a full scriptlet library with many site-specific patches.
- **Cookie-banner autoconsent** — Void Ads clicks a curated set of "reject all" buttons once per host, locally. Ghostery runs a full CMP state machine with remote rules.
- **Tracker panel** — Void Ads reads Chrome's own `getMatchedRules()` log to show a per-tab blocked count. No telemetry is collected or sent.
- **Element picker** — Void Ads ships a right-click "hide this element" picker (selectorFor + per-host storage, capped at 200). Ghostery's picker is filter-aware; Void Ads's is manual.
- **Cookie/session isolation** — AdsPower "partial" because it isolates via its Chromium build's profile machinery, not the extension surface. Void Ads: cookie-jar swap on Chrome, real `contextualIdentities` on Firefox.
- **Multi-identity switching** — Void Ads matches AdsPower's extension-level capability (create/rename/delete/switch/badge). AdsPower's richer profile management lives in its native app, not the extension.
- **Fingerprint spoofing** — AdsPower "partial" only because its spoofing lives in the AdsPower Chromium build, never in the extension (confirmed by REA). No WebExtension can do this reliably. Void Ads honestly does not attempt it.
- **Per-tab proxy** — AdsPower exposes this through its native app/native messaging, not the extension API. Unbuildable from the WebExtension surface.
- **Sync across devices** — Ghostery "partial" via its account sync of settings. Void Ads has no sync; storage is local only.

## The gaps that remain — ranked by user value per line of code

1. **List curation, not plumbing.** The refresh path exists and is verified, but the shipped delta is 57 rules. What is left is editorial: deciding what belongs in `filters/remote.txt`, not building more machinery.
2. **Full scriptlet library.** Void Ads handles explicit adblock-wall overlays with one curated MAIN-world scriptlet. Ghostery carries site-specific patches for much more elaborate cases. Expanding this means shipping and maintaining a scriptlet corpus, which is what made Ghostery 12 MB.
3. **Full CMP autoconsent state machine.** Void Ads rejects a curated set of banners once per host. Ghostery tracks consent state, preference dialogs and re-prompts across a much larger CMP catalogue.
4. **Per-tab counts on Firefox.** Chrome exposes `declarativeNetRequest.getMatchedRules()`; Firefox MV3 does not. The panel is hidden on Firefox rather than showing a fabricated number.

### How the update path differs from Ghostery’s

Ghostery downloads filter subscriptions and parses them inside the extension. Void Ads never
parses at runtime: the delta is compiled at build time into declarative rule objects, pinned by
sha256, schema-validated, and applied as dynamic rules in a reserved id range. That trades
freshness, since a new list needs a rebuild or a new pin, for a bundle that stays a fraction of
the size and a runtime that cannot execute a downloaded payload.

## The 3 things that must NEVER be added

1. **Fingerprint spoofing** (canvas/WebGL/timezone/audio/font spoofing). REA established AdsPower's spoofing lives in its Chromium build, not its extension. The WebExtension surface cannot intercept these APIs reliably; any attempt is theater that breaks sites and invites store rejection for "misleading functionality."
2. **Per-tab / per-identity HTTP proxy.** Requires `proxy` permission plus per-request `onAuthRequired` credential handling, and on Chrome there is no per-tab proxy API at all — only a single global `chrome.proxy.settings`. AdsPower does this through native messaging to its app. From the extension surface it is either impossible (Chrome) or a global override that fights every other proxy (Firefox). Store-rejection magnet: extensions that route traffic through user-supplied proxies are heavily scrutinized.
3. **Native messaging bridge to a local anti-detect app.** AdsPower's native binary integration is the one thing that makes its fingerprinting real. Shipping a native-messaging host means distributing and signing a native binary, which WebExtension stores reject without a separate review path, and which cannot be built from the extension surface alone. It is unbuildable here.

## Weight statement

Void Ads v0.5 ships **~61 KB of JS + ~12 KB of compiled rules, about 86 KB installed**, versus Ghostery's ~12 MB of JS and the ABP reference at ~329 MB — roughly **1/140th of Ghostery and 1/3800th of ABP**. The parser is a dev dependency and never enters `dist/`; `npm run verify` fails if it does.
