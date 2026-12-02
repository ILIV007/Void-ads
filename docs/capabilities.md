# Capabilities

What Void Ads does, what it deliberately does not, and how it compares with the two categories of
tool it is usually put next to. Statuses: `yes` / `partial` / `no`.

## Feature matrix

| Capability | Void Ads | General-purpose ad blockers | Anti-detect browsers |
|---|---|---|---|
| Ad/tracker request blocking | yes | yes | no |
| Cosmetic element hiding | yes | yes | no |
| Per-site allowlist | yes | yes | no |
| Filter lists, compiled offline | yes | yes (in-browser engine) | no |
| Consent-banner rejection | yes | partial | no |
| Anti-adblock wall removal | partial (curated) | yes | no |
| Scriptlet injection | no (curated walls only) | yes | no |
| Per-tab blocked count | yes (Chromium) | yes | no |
| Temporary pause with durations | yes | yes | no |
| Cookie/session isolation | yes | no | yes |
| Multi-identity switching | yes | no | yes |
| Real containers (Firefox) | yes | no | no |
| Clipboard slots per identity | yes | no | yes |
| Element picker | yes | partial | no |
| Light / dark / system theme | yes | yes | partial |
| Fingerprint spoofing | **no** | no | yes |
| Per-tab proxy | **no** | no | yes |
| Native messaging bridge | **no** | no | yes |
| Remote code updates | **no** | partial | partial |
| Telemetry | **no** | often | often |

## Why the three "shared" gaps exist

| Capability | Why not |
|---|---|
| Fingerprint spoofing | It lives in a patched browser build, not in an extension. Canvas, WebGL, timezone and font surfaces are read by the page before any extension script can lie about them reliably. Claiming it would be dishonest; the settings page says so in plain words. |
| Per-tab proxy | Chromium exposes one global proxy settings object and no per-tab routing; Firefox routes per container but not per tab. A store-rejection magnet for a marginal gain. |
| Native messaging | It requires shipping, signing and updating a native binary outside the extension surface. That is a second product, not a feature. |

## What "partial" means here

- **Anti-adblock wall removal**: only overlays whose markup carries explicit adblock language are
  removed. A page that merely hides content behind a paywall is never touched. Site-specific
  patches are what make general-purpose blockers megabytes large.
- **Scriptlets**: no library. One curated MAIN-world file, three wall selectors, no page-global
  patching.
- **Element picker**: aim-and-click plus right-click capture; it does not generate a broad
  selector family from one click.
