# Security audit

Self-assessment of the extension, the release artifacts and the repository, run on 2026-12-03 against
0.7.3. Method follows the bug-bounty discipline: a finding needs a working path to real harm for a
real user, or it is not a finding. Anything that failed that bar is listed with the reason it was
killed, not quietly dropped.

Re-checked on 2026-12-05 at 0.7.5 after the interface pass and the Firefox test harness. What
changed and was re-read: `identities.js` (unique names, icon allowlist), `blocker.js` (allowlist
validation — the only new rejection path, and it refuses input rather than widening it), the popup
and options DOM writes (still no page-controlled HTML: every new node is built with `textContent`),
and `test/firefox.mjs` (localhost only, no credentials, temp profile removed afterwards). No new
finding.

This is not a third-party pentest. No bounty program exists for this project.

## Scope

| Surface | What was examined |
|---|---|
| Extension runtime | every content script, the service worker, all messages, the MAIN-world script, the picker, the clipboard bridge |
| Remote filter updates | schema, transport, pinning, id allocation, removal |
| Permissions and manifest | built manifests for all eight targets |
| Release artifacts | zip contents, checksums, what ships vs what does not |
| Repository and CI | workflow triggers, token permissions, action pinning, secrets, repo security features |
| Documentation site | static files, no scripts, no forms, no cookies |

## Findings

### Fixed

| # | Finding | Severity | Impact if left | Fix |
|---|---|---|---|---|
| 1 | CI used movable action tags (`@v4`) and no `permissions:` block | Low | A force-pushed tag or a compromised action could run arbitrary code with the workflow token. No secrets exist in this repo, so the blast radius today is the artifact produced for that run — a supply-chain window for anyone downloading it. | Actions pinned to commit SHAs, `permissions: contents: read`, `persist-credentials: false`, `if-no-files-found: error`, Dependabot for both ecosystems (`.github/dependabot.yml`) |
| 2 | Repository security features disabled on a public repo | Low | A leaked token in a future commit would not have been caught. Nothing leaked so far: 17 commits scanned for provider token patterns, none found. | Enabled secret scanning, push protection and Dependabot security updates via the API; state confirmed |

### Tested and killed

Each of these was a hypothesis worth checking. None survived the bar: no path to harm without unusual
user action.

| Hypothesis | Why it is not a vulnerability | Evidence |
|---|---|---|
| A web page can message the extension and drive it | No `externally_connectable`, no `web_accessible_resources` in any of the eight built manifests; the extension has no `window.postMessage` listener | `dist/*/manifest.json`, `grep "addEventListener('message'"` returns nothing |
| Page-controlled HTML reaches a DOM sink | The only `innerHTML` writes are the static glyph map, keyed by a name passed through an allowlist (`has(name)`) | `popup.js:27,218,236`, `options.js:55`, `identities.js` `iconOr()` |
| The element picker can be made to inject CSS or HTML | The selector is built from regex-validated identifiers, validated with `querySelectorAll`, and written with `textContent` into a `<style>` node — never HTML | `cosmetic.js:78-100`, `paintHidden()` |
| A hostile filter artifact can execute code | Artifact actions are restricted to `block`/`allow`, condition keys are a fixed allowlist, `regexFilter`/`urlFilter` are length-capped, ids are assigned locally from 20000, oversized payloads rejected whole | `updater.js:25-105`, e2e "tampered artifact is refused by the pin" |
| The filter updater is an SSRF primitive | `https` only (plain `http` allowed for loopback so it can be tested), `redirect: 'error'`, `credentials: 'omit'`, 20 s abort. The endpoint is typed by the user, so there is no attacker-controlled input | `updater.js:125-165`, e2e "non-loopback http endpoint is refused" |
| The MAIN-world script lets a page do something it could not do itself | It only removes nodes matching wall selectors **and** carrying explicit adblock language, and it is now gated by the user's switch | `scriptlets.js`, e2e both directions |
| Identity switching can be aimed at another host | Cookie URLs are built from cookie domains the browser itself normalised; `cookies.remove`/`set` reject anything else and the failure is counted, not thrown | `identities.js:17,28-58`; e2e "previous identity cookies cleared", "own cookies restored" |
| `va:reset` can be triggered by a page | Handlers run in the service worker behind `runtime.onMessage`, which only extension contexts can call | `main.js:87-95` |
| Unvalidated import can persist a break | Fixed in 0.7.3: every key is type-checked, unusable keys are skipped and named | `options.js` import handler |
| Dependencies carry known CVEs | One dependency, build-time only, not shipped | `npm audit --omit=dev` → 0 vulnerabilities |
| The build ships something it should not | 32 entries in the chrome zip: no source maps, no `_metadata`, no tests, no `node_modules`, no `.env` | zip listing |
| The extension ships an auto-update URL or an injection surface | `update_url` absent, default MV3 CSP, no `web_accessible_resources` | built manifest |
| The workflow leaks secrets to fork PRs | The fork PR path runs with a read-only token and the repository has **zero** Actions secrets | `GET /actions/secrets` → `total_count: 0` |

## Accepted risks

| Risk | Why it stays | Where it is disclosed |
|---|---|---|
| `<all_urls>`, `cookies`, `tabs` | Without them there is no blocking, no session isolation and no per-site UI | privacy policy §5, README |
| Cookie jars in plaintext | A local attacker with the profile already has the cookies themselves | privacy policy §1, §8 |
| Import can restore cookies for any domain in the file | Importing a backup is the documented purpose; the file type and key shapes are validated | SECURITY.md |
| Clipboard bridge keeps copied page text per identity | The feature itself; the slot is local and per identity | privacy policy §4 |
| Unsigned builds, developer-mode loading | No store account; the caveat is stated on every install path | terms §5, docs/platforms.md |

## Verification commands

```bash
npm run build && npm run verify      # 156 artifact checks, 8 targets
npm test && npm run test:e2e         # 67 assertions, 61 checks in real Chrome
npm audit --omit=dev                 # 0 vulnerabilities
node test/field.mjs                  # 6 real sites, 0 hard failures
```

Manifest and repository checks used the GitHub API and the built output; results are quoted inline
above rather than re-generated by the test suite, because they depend on the hosted repository state.

## What this audit does not cover

- A third-party review, fuzzing of the filter compiler, or a browser-level exploit study.
- Firefox at page level (unverified in this environment), other Chromium browsers launched
  individually, Android on a device, Safari without macOS — the same honesty as `docs/platforms.md`.
- The security of GitHub itself, of Telegram (support channel), or of any site the user chooses to
  point the filter updater at.
