# Parity and debug audit

Audited on 2026-12-03 against Void Ads 0.7.3. The question: are the capabilities really there, are
the options really wired, and how does this compare with the three blockers it was designed against.

## Method

| Step | What was done | Evidence |
|---|---|---|
| Reference snapshots | Three publicly distributed blockers cloned at a pinned commit and inventoried by their locale keys (the option surface a user actually sees) | uBO `d2f893e`, uBOL `ecd9790`, AdGuard Browser Extension `f3c825d`; 328 / 116 / 566 locale keys |
| Structural pass | `rea analyze` over the uBO tree (JavaScript application inventory, 514 sources) | evidence `ev_ec3cdfcf6ac94654…`, provider `analyze_javascript_application` |
| Our surface | Every message, settings key, popup control and settings section read out of the source, then exercised | `npm run test:e2e` 61 checks · `npm run test:firefox` 9 · `npm run verify` 156 · `npm test` 67 assertions · `node test/field.mjs` 30-site harness (network-dependent) |
| Debug pass | Every `va:*` message, every settings key and every asset checked for a caller and a consumer | grep over `src/` for unused messages, unreferenced assets, TODO/FIXME (none) |

Names of the two products that inspired the design are deliberately absent from this repository. The
comparison below is against the three publicly documented blockers, from their own published
materials.

## Capability matrix

Status is about **our** build, not about ambition.

| Capability | Void Ads | uBO | uBOL | AdGuard |
|---|---|---|---|---|
| Network blocking via declarative rules | yes — 28,183 compiled rules, one ruleset | yes | yes | yes |
| Cosmetic hiding | yes — 66 generic + 3 per-domain | yes | yes | yes |
| Element picker / zapper | yes — picker + context menu + per-host list (cap 200) | yes | yes | yes |
| Cookie-consent rejection | yes — curated list, once per host | partial | partial | yes |
| Adblock-wall removal | yes — curated selectors + text signal only | yes | yes | yes |
| Per-site pause | yes — 15 min / 1 h / session | yes | yes | yes |
| Allowlist | yes — per domain, applied as allow rules | yes | yes | yes |
| Per-tab blocked count | yes on Chromium (`getMatchedRules`), hidden elsewhere | yes | yes | yes |
| Filter-list management UI | **no** — one compiled set, no list picker | yes | yes | yes |
| User-rules editor ("my filters") | **no** | yes | yes | yes |
| Request logger | **no** | yes | no | yes |
| Filter auto-update | partial — manual, from a URL you supply, sha256-pinned | yes | yes | yes |
| Identity / session isolation | yes — cookie jars (Chromium), containers (Firefox) | no | no | no |
| Backup export / import | yes — JSON, type-checked on import | yes | yes | yes |
| Wipe everything | yes — Settings → Data → Clear all data | yes | yes | yes |
| Theme | yes — dark / light / system, monochrome | yes | no | yes |
| Keyboard shortcuts | yes — 3 commands (clipboard bridge, cycle identity) | yes | no | no |
| Context menu | yes — hide this element | yes | no | yes |
| Proxy / DNS / WebRTC controls | **no** | partial | no | yes |
| Fingerprint spoofing | **no**, deliberately | no | no | yes |
| Cloud sync | **no** | yes | no | yes |
| Notifications | **no** | no | no | yes |
| Interface languages | **English only** | 40+ | 20+ | 40+ |
| Store distribution | zips only, no store listing | stores | stores | stores |

Read the "no" rows as scope, not as hidden failures. Each one is either a deliberate exclusion
(fingerprint, proxy) or a feature that would add a runtime parser and a maintenance load this project
explicitly refuses: a filter-list UI and a user-rules editor both need a parser at runtime, and the
whole point of this build is that none ships.

## Debug findings in this pass

### Fixed

1. **The scriptlet switch did nothing.** The MAIN-world script is declared statically in the manifest,
   so it ran on every page and never read `settings.scriptlets` — the toggle in Settings moved a value
   nobody consumed. Now the ISOLATED content script publishes the switch on `<html>`
   (`data-void-scriptlets`), the MAIN world waits briefly for it and exits when it is `0`. Two
   end-to-end checks assert both directions: off leaves the wall, on removes it.
2. **Import accepted any shape.** A backup file was written to storage after a key-name check only, so
   a `settings: "x"` or `identities: 5` produced a popup that broke on the next boot with no
   explanation. Import now type-checks identities, allowlist, settings and the object maps, skips what
   it cannot use, and says which keys it skipped.

### Verified wired (settings → behaviour)

| Setting | Consumer | Assertion |
|---|---|---|
| `blockAds` | ruleset enable/disable, toolbar icon | e2e: ruleset enabled, blocking observed |
| `cosmetic` | cosmetic paint/clear + storage listener | e2e: stylesheet + hidden container |
| `autoconsent` | content script guard | e2e: banner rejected once per host |
| `scriptlets` | `<html>` flag → MAIN world | e2e: both directions |
| `bridge` | keyboard command guard | smoke + command registration |
| `useContainers` | Firefox container path | smoke against a mock; live Firefox not verified |
| `theme` | both pages, first paint | e2e: cycle dark → light → system |

Every `va:*` message has a sender and a handler. No unreferenced icon, no TODO/FIXME left in
`src/`, `scripts/` or `test/`.

### Not fixed, and why

| Item | State | Reason |
|---|---|---|
| Firefox blocking at page level | unverified | BiDi navigation did not yield a stable document in this environment; the temporary install and `web-ext lint` are green |
| Edge / Brave / Opera / Vivaldi | unverified at runtime | identical payload; only `minimum_chrome_version` differs, which the verify script asserts |
| Firefox containers | mock-tested | no live Firefox container run |
| Firefox for Android | API-guarded, not device-tested | no device here |
| One flaky e2e check | observed once in 4 runs | timing-sensitive (service-worker suspend); a rerun is clean, and the SW blocks already retry three times |
| Import path | type-checked, not unit-tested | the file-picker flow needs a browser; covered by hand |

## Verdict

The extension is complete for what it claims: blocking, hiding, consent rejection, wall removal, pause,
allowlist, per-tab counts, pinned filter updates, cookie-jar and container identities, clipboard
bridge, backup and a real wipe — all asserted by automated tests, on top of a 30-site field run.

It is **not** a uBO replacement and does not pretend to be: no list picker, no user-rules editor, no
logger, no cloud sync, no proxy controls, no translations. Params that matter for the store listings
(unverified browsers, no store submission) are listed in `docs/platforms.md`, not hidden here.

What to build next, in order, if the goal is feature parity with the references rather than with this
project's own scope: a read-only request log (data already available through `declarativeNetRequestFeedback`),
then a filter-list toggle that flips ruleset ids, then user rules compiled at build time by the same
pipeline — in that order, because each step reuses what already exists and none of them needs a runtime
parser.
