# Security policy

## Reporting

Open a private report through GitHub: **Security → Report a vulnerability** on
<https://github.com/ILIV007/Void-ads/security/advisories/new>. If that is not available to you,
open a regular issue that says only "security" and wait for a reply before posting details.

Please do not publish a working exploit before there is a fix.

What helps: the version (Settings → the version line), the browser, the exact steps, and what the
attacker gains. A crash with no path to harm is a bug report, not a vulnerability — that is fine, but
send it as a normal issue.

## What this project treats as a vulnerability

- The extension doing something on a page the user did not ask for: injecting script into page
  context beyond the curated wall handler, hiding or altering content outside its own cosmetic rules.
- A web page reaching extension APIs. Pages cannot message this extension: there is no
  `externally_connectable` and no `web_accessible_resources`, so anything that achieves this counts.
- Reading or transmitting data that the privacy policy says stays local: cookie jars, browsed hosts,
  clipboard slots, the settings file.
- Remote filter updates that do more than block or allow a request. The artifact is data only; action
  types are restricted to `block` and `allow`, unknown condition keys reject the whole payload, ids are
  assigned locally, and `https` (or loopback) is enforced. A payload that escapes those bounds is a
  vulnerability, not a feature request.
- Anything in the release pipeline that lets a third party change what a user downloads: a mutable
  artifact, a poisoned build, a leaked token.

## What is out of scope

- The permission set itself. `<all_urls>`, `cookies`, `tabs` and the rest are documented in
  `docs/privacy.html` §5 and are required for the features that exist. "It asks for a lot" is not a
  finding; a specific misuse of one of those permissions is.
- Data at rest on a machine an attacker can already read. Cookie jars are stored in extension storage
  in plain text, by design and by disclosure; with filesystem access there is nothing to protect.
- Blocking quality: a site that breaks, an ad that slips through, a consent banner that is not
  recognised. Those are bugs, not security findings.
- The documentation site. It is static HTML and CSS with no scripts, no forms and no cookies.
- Filter lists and third-party content behind them.

## What is already known and accepted

| Item | Why it stays |
|---|---|
| Cookie jars are plaintext in extension storage | The alternative is a key the extension itself would have to hold; the threat model is a local attacker who already has the profile. Disclosed in the privacy policy. |
| Import can restore cookies for any domain in the file | Importing a backup is the documented purpose. It is a user-supplied file; the file type is checked, but its contents are the user's own decision. |
| Clipboard bridge stores copied page text per identity | That is the feature. It happens only on the keyboard shortcut, and the slot is local. |
| Broad host permissions | No narrower set can block requests and hide elements on whatever site the user visits. |

## Supported versions

The latest published release, and `main` between releases. Older zips are not patched; they carry the
same unsigned-build caveat as their release notes.
