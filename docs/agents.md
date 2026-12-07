# Using Void Ads from an agent

Everything here is verified against the shipped build: every claim below is either a checked test
or a measured browser behaviour. Copy-paste snippets assume Node 22+ (native `WebSocket`/`fetch`).

## 1. Load the extension — the only path that still works

`--load-extension` no longer loads unpacked extensions in Chrome 137+. Use the CDP `Extensions`
domain (this is what `test/chrome-e2e.mjs` does):

```js
const { id } = await cdp('Extensions.loadUnpacked', { path: '/abs/path/to/dist/chrome' });
```

Two gotchas, both hit during development:

- **The path must be loadable by the browser process.** A mapped drive (`V:`) fails with
  `File path cannot be resolved`. Copy the build to a local temp dir first.
- Chrome must run with `--enable-unsafe-extension-debugging`, or `Extensions.*` is unavailable.

Firefox (release builds) refuses unsigned add-ons on disk. The supported path is a temporary
install over WebDriver BiDi — what `web-ext run` does:

```js
await bidi('webExtension.install', { extensionData: { type: 'path', path: '/abs/path/dist/firefox' } });
```

`test/firefox.mjs` runs exactly this and asserts the add-on reports itself enabled.

## 2. Drive it — the message protocol

The service worker exposes one flat request/response API. Both the popup and the settings page use
it; an agent can too, from any extension page context:

```js
const reply = await chrome.runtime.sendMessage({ type: 'va:status', payload: {} });
// { ok: true, data: { blockAds: true, cosmetic: true, allowlist: [], dynamicRuleCount: 0 } }
// { ok: false, error: "..." }   — never a thrown exception
```

| Type | Payload | Returns |
|---|---|---|
| `va:state` | — | identities, activeIdentityId, settings, allowlist, pauses, mode |
| `va:status` | — | blockAds, cosmetic, allowlist, dynamicRuleCount |
| `va:stats` | `{ tabId }` | `{ supported, count, domains, top }` — Chromium only |
| `va:toggle` | `{ key, value }` | settings after the change (`blockAds`, `cosmetic`, `bridge`, `useContainers`) |
| `va:allow-add` / `va:allow-remove` | `{ domain }` | allowlist |
| `va:pause` / `va:resume` | `{ host, minutes? }` | `{ pauses }` — `0` minutes means "until restart" |
| `va:create` / `va:rename` / `va:delete` | `{ name? , id?, color? }` | identity |
| `va:switch` | `{ id, url? }` | `{ mode: 'cookiejar' \| 'container', identity, restored, failed }` |
| `va:save-jar` | — | number of cookies captured |
| `va:update-status` / `va:update-check` / `va:update-apply` / `va:update-clear` | `{ endpoint, pin }` | staged filter delta state |

Called from a page (not an extension page) there is no `chrome.runtime`; use a Puppeteer/Playwright
extension-page target, or drive the UI. The e2e suite opens `chrome-extension://<id>/options/options.html`
and evaluates there.

## 3. State layout

`chrome.storage.local` (single namespace, no per-site keys):

| Key | Shape |
|---|---|
| `identities` | `[{ id, name, color, colorHex, containerId, jar[], stats, createdAt }]` |
| `activeIdentityId` | string |
| `allowlist` | `string[]` of sites |
| `pauses` | `{ [host]: expiryTimestamp }` |
| `settings` | `{ blockAds, cosmetic, bridge, useContainers }` |
| `hidden` | `{ [host]: selector[] }` — element-picker results |
| `updateConfig` | `{ endpoint, pin, staged }` |

Declarative rule id ranges (never overlap — one table in `src/shared/ranges.js`):

| Range | Owner |
|---|---|
| `1 … 29999` | static compiled ruleset (`rules/void-ads.json`, 28,183 today) |
| `30000 … 31999` | remote filter delta applied from a verified artifact |
| `40000 … 48000` | dynamic allow list and pauses (2 ids per host, 4,000 hosts) |

Chrome rejects a dynamic rule whose id already exists in an enabled static ruleset, so a static list
that grows past `STATIC_MAX` would silently stop allowlist updates. `verify` enforces the ceiling.

## 4. Asserting that blocking actually happened

Do not read internal state: watch the network. A blocked request fails with
`net::ERR_BLOCKED_BY_CLIENT`, which is the only unambiguous signal:

```js
await cdp('Network.enable', {}, session);
const blocked = events
  .filter((e) => e.method === 'Network.loadingFailed')
  .filter((e) => e.params.errorText === 'net::ERR_BLOCKED_BY_CLIENT')
  .map((e) => urlOf(e.params.requestId));
```

`Network.requestWillBeSent` fires for blocked requests too, so count from `loadingFailed`, not from
requests. `declarativeNetRequest.testMatchOutcome({url, type})` answers "would this URL be blocked"
without a page — cheaper, but it ignores `initiatorDomains`, so it cannot prove site-scoped
allowlist behaviour.

## 5. Test surfaces, in order of cost

| Command | What it proves | Needs |
|---|---|---|
| `npm test` | 67 assertions on the pure logic | node only |
| `npm run verify` | the built artifacts are correct (156 checks) | a build |
| `npm run test:e2e` | 62 checks in real Chrome over CDP | Chrome |
| `npm run test:firefox` | 9 checks in real Firefox over WebDriver BiDi | Firefox |
| `node test/field.mjs --wide --json` | 30 real sites, machine-readable | network |
| `npm run test:firefox` | Firefox accepts and enables the build | Firefox |

`test/field.mjs --json` is the one to script: it emits conditions, per-site blocked counts,
cosmetic state, extension JS errors, and a `failures` array.

## 6. Agent-specific behaviour to expect

- **Blocking does not depend on the worker.** Static rules live in the browser; killing the service
  worker mid-session does not stop them. `Collection`/`pause` state does need the worker.
- **Pauses expire on wall clock**, pruned lazily on the next tab activation. Do not cache `pauses`.
- **`va:stats` is Chromium-only** (`getMatchedRules`); on Firefox it returns `supported: false`.
  Never treat that as "nothing was blocked".
- **Consent rejection is once per host**, stored in `hidden`-adjacent state; a second run on the same
  host legitimately does nothing.
- **The element picker and the clipboard bridge need a real user gesture** (`commands`,
  `contextMenus`). Headless agents cannot trigger them; call the underlying storage keys instead.
- **No network at runtime except the optional filter delta.** Default endpoint is empty, so a
  sandboxed agent gets zero egress.
