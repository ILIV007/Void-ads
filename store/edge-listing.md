# Microsoft Edge Add-ons — submission sheet

Everything the Partner Center form asks for, in the order it asks. Copy each block; do not rewrite it,
so the store card, the site and the manifest cannot disagree.

Product: **Void Ads** · package `release/void-ads-edge.zip` (Manifest V3, `minimum_chrome_version` 116)
Assets: `store/logo-300.png` (300×300) · `store/screenshots/*-1280.png` (1280×800, three of them)

---

## Properties

| Field | Value |
| --- | --- |
| Display name | `Void Ads` |
| Short description (≤ 132 characters) | `Blocks ads and trackers, rejects cookie banners, and keeps each identity in its own cookie jar. No account, no telemetry.` |
| Category | `Productivity` |
| Language | `English (United States)` |
| Privacy policy URL | `https://iliv007.github.io/Void-ads/privacy.html` |
| Website URL | `https://iliv007.github.io/Void-ads/` |
| Support URL | `https://github.com/ILIV007/Void-ads/issues` |
| Mature content | No |
| In-app purchases | No |
| Free | Yes |

## Detailed description

```
Void Ads blocks ads and trackers, removes cookie consent banners, clears site walls, and keeps separate
identities in separate cookie jars — in one extension, with no account.

WHAT IT DOES

• Network blocking. 28,183 rules compile at build time into declarativeNetRequest, so the browser filters
  before a request leaves the machine. Nothing is parsed or evaluated at runtime.
• Cosmetic filtering. 66 selectors, injected at document_start, so placeholders do not flash before
  they disappear. Works through SPA navigation and inside iframes.
• Cookie banners. The common consent frameworks are answered the way you would answer them, and the
  banner is dismissed rather than fought with.
• Paywall and sign-in walls. Detected and lifted where the wall is client-side.
• Identities. Each identity is a separate cookie jar. Switch between them per site; the tabs you are
  not using keep their own state. No profiles, no fingerprints, no proxy.
• Pause per site. One tap pauses blocking for the current host for 15 minutes, an hour, or until you
  restart the browser, without touching your settings.
• Allowlist. Hosts you add are normalised and validated, then matched exactly once.
• Filter updates. Downloaded payloads are data only: a list of blocks and allows, checked against a
  fixed schema, pinned by SHA-256, fetched over HTTPS with credentials omitted and a 20 second cap.
• Export and import. Your identities, allowlist and settings, as a JSON file you own.

WHAT IT DOES NOT DO

No account, no cloud sync, no telemetry, no analytics, no crash reporting, no advertising, no affiliate
links. No remote code: the extension never fetches or evaluates a script. No fingerprint resistance
claims: identities isolate cookies, they are not an anti-fingerprinting browser.

PRIVACY

Nothing leaves the device. The extension stores your identities, allowlist, pause windows and settings
in the browser's own storage. Uninstalling removes them.

INTERFACE

Black, white and grey only. Identities are told apart by a drawn glyph and weight, never by colour.
Light and dark themes. Keyboard: Ctrl+Shift+3 pauses this site, Ctrl+Shift+4 copies with the current
identity, Ctrl+Shift+5 pastes it back.

Open source, MIT licensed: https://github.com/ILIV007/Void-ads
```

## Permission justifications

Paste one line per permission into the "Notes for certification" box.

```
storage — keeps identities, the allowlist, pause windows and settings on the device. Nothing is synced.

cookies — reads and restores cookies for an identity when you switch, and clears them when you ask.
Cookie values never leave the browser; the extension has no network endpoint of its own.

scripting — two uses. It writes the element you picked into the page so the element you right-clicked
gets hidden, and it pastes text your identity remembered into a field you asked it to fill. Nothing is
injected into a tab you did not act on.

tabs — shows the per-tab blocked count in the toolbar popup and knows which site the popup is describing.
Tab URLs are matched against local rules and never transmitted.

declarativeNetRequest — the ad and tracker blocking itself. Rules are compiled at build time from
filters/core.txt into rules/void-ads.json and shipped inside the package.

declarativeNetRequestFeedback — reads back which rules matched in the current tab so the popup can show a
count you can verify. Read-only; it does not alter rules.

contextMenus — three right-click entries: copy the selection into the current identity, paste text
remembered by that identity, and hide the element you clicked on this site. None of them changes the
allowlist.
```

## Reviewer notes

```
No remote code. The package contains no eval, no new Function, no dynamic import of a URL, and no
downloaded script. Filter updates carry data only: an array of {block, allow} entries, validated against
a fixed key allowlist, SHA-256 pinned, fetched over HTTPS with redirects refused and credentials omitted.

No account and no server. The extension has no backend; every feature is local.

To exercise blocking: open any news site, click the toolbar icon, and read the count. To exercise
identities: open the popup, pick a different identity from the list, then check that a site which
remembered you has forgotten you. To exercise pause: open the settings page, Identities, and use the
pause control, or add a host to the allowlist and reload the page.

The monetisation field is empty on purpose: there is none.
```

## Publishing checklist

1. Register at `https://partner.microsoft.com/dashboard/microsoftedge/overview` (Microsoft account,
   individual or company; verification of a company account can take days).
2. **New extension → Packages**: upload `release/void-ads-edge.zip`.
3. **Store listing**: display name, short description, detailed description, category, language.
4. **Store logos**: `store/logo-300.png`.
5. **Screenshots**: the three `*-1280.png` files, in order 01, 02, 03.
6. **Properties**: privacy policy, website, support URLs from the table above.
7. **Notes for certification**: the two blocks above.
8. Submit. Edge review is typically 1–7 days; a rejection quotes the guideline, and the fix goes in a
   new version number.

## Why this is not automated

There is no public Edge publishing API for new extensions; Partner Center is the only door and it is
interactive. Once the extension exists, Partner Center exposes an API key per product, and later
versions can be uploaded with `POST https://api.addons.microsoftedge.microsoft.com/v1/products/{id}/submissions/draft/package`.
`npm run store:edge` stages everything that API needs, so the only manual step left is the first
submission.
