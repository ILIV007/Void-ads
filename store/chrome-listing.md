# Chrome Web Store — submission sheet

Everything the Developer Dashboard asks for, in the order it asks. Facts here are read from
`dist/chrome/manifest.json` and the source, so a mismatch is a bug in this file, not a difference of
opinion.

Zip to upload: `release/void-ads-chrome.zip` (built by `npm run release`, 0.8.2).

## Store listing

| Field | Value |
|---|---|
| Name | Void Ads |
| Short description (132 max) | Blocks ads and trackers, rejects cookie banners, and keeps separate cookie jars per identity. |
| Category | Productivity → Privacy & Security |
| Language | English |
| Icon | `store/logo-128.png` (128×128) |
| Screenshots | `store/screenshots/*-1280.png` — 1280×800, three of them, in order |
| Homepage | https://iliv007.github.io/Void-ads/ |
| Support | https://github.com/ILIV007/Void-ads/issues |
| Privacy policy | https://iliv007.github.io/Void-ads/privacy.html |

Detailed description:

```
Void Ads stops ad and tracker requests before they leave the browser, removes the empty boxes they
leave behind, rejects cookie banners, and keeps several isolated cookie jars so one site cannot follow
you across identities.

WHAT IT DOES
• Blocks requests using 28,183 rules compiled into the extension at build time. No remote rule list is
  needed for it to work, and no code is fetched or evaluated at runtime.
• Hides the page elements those requests would have filled, using exact selector tokens rather than
  guessed names.
• Rejects cookie banners, then verifies the banner is actually gone and removes consent walls that
  cannot be dismissed.
• Keeps one cookie jar per identity. Switching identity really switches sessions; tabs you are not
  using keep their own state.
• Pauses protection for one site for 15 minutes, an hour, or until you restart the browser.
• Lets you hide a single element on a site with a right-click.
• Exports and imports your identities, allowlist and settings as a JSON file you own.

WHAT IT DOES NOT DO
No account, no telemetry, no analytics, no cloud sync, no remote configuration, and no remotely hosted
code. Settings live in the browser's local extension storage. Optional filter updates are signed data
only, checked against a fixed schema, and are never executed.

Black, white and grey only — identities are told apart by a drawn glyph and weight, never by colour.
Light and dark themes. Open source, MIT licensed.
```

## Permission justifications (Privacy practices tab)

| Permission | Justification |
|---|---|
| `storage` | Settings, identities, allowlist and per-site pauses are kept locally. Nothing leaves the browser. |
| `cookies` | The identity feature is a cookie jar per identity: cookies are copied between the browser and local storage, and never transmitted. |
| `scripting` | Two uses: pasting remembered text into a page you asked it to paste into, and injecting the element picker's hide rule. |
| `tabs` | Per-tab blocked counts in the popup, and applying a pause to the tab in front of you. Tab URLs are matched against local rules and never sent. |
| `declarativeNetRequest` | The blocking engine itself. Rules are static or compiled at build time. |
| `declarativeNetRequestFeedback` | Reads back which rules matched in the current tab so the popup can show a count you can verify. Read-only. |
| `contextMenus` | Three right-click entries: copy into the current identity, paste that identity's remembered text, hide the element you clicked. |
| Host permission `<all_urls>` | Blocking and element hiding only work where the extension can see the request and the document. There is no narrower scope that still blocks ads. |

## Data-use answers

- Does the item collect or use personal or sensitive user data? **No.** No network transmission of
  user data exists in the code; verify with `npm run verify` (asserts no `fetch` of user data, no
  telemetry endpoints) and `docs/security-audit.md`.
- Cookies: read and stored **locally only**, as the feature itself. Not collected in the Chrome Web
  Store sense (nothing is transmitted to the developer or a third party).
- Remote code: **No.** No `eval`, no `new Function`, no remote `<script>`. `importScripts` loads files
  shipped inside the package.

## Reviewer notes

- The extension works with no account and no setup: install, browse.
- To see blocking: open `https://adblock-tester.com/` and compare the score with the extension
  disabled. Test pages are the honest way to check — most sites serve bot walls to automated browsers.
- To see identities: open the popup, press **+**, then switch. Each identity is a separate cookie jar;
  signing in twice under two identities produces two independent sessions.
- To see cookie-banner rejection: open a site with a consent wall; the banner is dismissed and the page
  becomes scrollable without a click.
- The toolbar badge shows blocked requests for the current tab; it starts empty on a fresh tab.
- Nothing is fetched at install time. The optional filter-update channel is off until a user supplies an
  endpoint and a pin.

## Submission checklist

- [ ] `npm run build && npm run verify` — OK
- [ ] `npm test`, `npm run test:e2e`, `npm run test:firefox` — OK
- [ ] `npm run release` — zip matches the version in `package.json`
- [ ] Upload `release/void-ads-chrome.zip`, not the Firefox or Edge zip
- [ ] Screenshots are 1280×800 and show the current UI
- [ ] Privacy policy URL returns 200
- [ ] After approval: revoke the AMO API key used for testing and record the listing URL in
      `docs/platforms.md`
