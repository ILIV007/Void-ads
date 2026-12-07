<p align="center">
  <img src="src/icons/logo.svg" width="104" height="104" alt="Void Ads">
</p>

<h1 align="center">Void Ads</h1>

<p align="center"><strong>Ad blocking, consent rejection and identity isolation in one small extension.</strong></p>

<p align="center">
  <a href="https://iliv007.github.io/Void-ads/">Website</a> ·
  <a href="https://iliv007.github.io/Void-ads/docs.html">Documentation</a> ·
  <a href="https://iliv007.github.io/Void-ads/platforms.html">Platforms</a> ·
  <a href="docs/platforms.md">Supported platforms</a> ·
  <a href="https://iliv007.github.io/Void-ads/privacy.html">Privacy</a> ·
  <a href="https://github.com/ILIV007/Void-ads/releases/latest">Download</a>
</p>

Void Ads blocks ads and trackers, removes cookie-consent walls, and keeps separate
sessions side by side — without an account, a server, or a fingerprint farm.

- **One package, every browser.** A single universal build plus a tuned build per store.
- **Nothing runs remotely.** Filters are compiled on the build machine; the extension only
  reads declarative rules. No parser, no `eval`, no remote code.
- **2.9 MB installed** (2.7 MB of it the compiled ruleset), 101 KB of JS, 34 files.
- **No telemetry, no analytics, no account.**
- **Monochrome by design.** Black, white and grey in both themes; profiles are told apart by drawn
  glyphs, not by colour.
- **A 30-site field harness**, not only fixtures: news, sport, commerce, video and reference, in Latin,
  Arabic, Persian and CJK scripts. It measures; it does not pass or fail, and pages that never load are
  reported as such — see `docs/field-report.md` for the current run and its limits.

## Install

| Browser | Download | Install |
|---|---|---|
| Chrome, Chromium | [`void-ads-chrome.zip`](https://github.com/ILIV007/Void-ads/releases/latest/download/void-ads-chrome.zip) | `chrome://extensions` → Developer mode → Load unpacked |
| Edge | [`void-ads-edge.zip`](https://github.com/ILIV007/Void-ads/releases/latest/download/void-ads-edge.zip) | `edge://extensions` → Load unpacked |
| Brave | [`void-ads-brave.zip`](https://github.com/ILIV007/Void-ads/releases/latest/download/void-ads-brave.zip) | `brave://extensions` → Load unpacked |
| Opera | [`void-ads-opera.zip`](https://github.com/ILIV007/Void-ads/releases/latest/download/void-ads-opera.zip) | `opera://extensions` → Load unpacked |
| Vivaldi | [`void-ads-vivaldi.zip`](https://github.com/ILIV007/Void-ads/releases/latest/download/void-ads-vivaldi.zip) | `vivaldi://extensions` → Load unpacked |
| Firefox 128+ | [`void-ads-firefox.zip`](https://github.com/ILIV007/Void-ads/releases/latest/download/void-ads-firefox.zip) | `about:debugging` → Load Temporary Add-on |
| Any of the above | [`void-ads-universal.zip`](https://github.com/ILIV007/Void-ads/releases/latest/download/void-ads-universal.zip) | one manifest, both background forms |
| Safari (macOS) | [`void-ads-safari.zip`](https://github.com/ILIV007/Void-ads/releases/latest/download/void-ads-safari.zip) | input for `safari-web-extension-converter` |

Firefox for Android works too, with a reduced feature set. Full matrix, including what is
verified and what is not: [`docs/platforms.md`](docs/platforms.md).

**Firefox note.** Release Firefox only keeps a *temporary* add-on until it closes. For a permanent
install, sign the build yourself (free AMO account, `npx web-ext sign`, unlisted) or use Developer
Edition with `xpinstall.signatures.required=false`. Both routes, with commands, are in the
[install guide](https://iliv007.github.io/Void-ads/docs.html#install). `npm run firefox:dev` launches a
throwaway Firefox profile with the add-on loaded and hot reload.

### After you install

1. Open the popup on a news site: the ring shows what was stopped, *Stopped here* names the hosts.
2. **15 min / 1 hour / Session** pauses blocking for that site only, without touching your settings.
3. **Switch identity** starts a separate cookie jar; signing in again in the new identity is the point.
4. **Settings** holds the five protection switches, the identity table (with a drawn icon per profile),
   the allowlist, filter updates, and export/import/clear.
5. `Ctrl+Shift+4` copies the current selection into the active identity, `Ctrl+Shift+5` pastes it,
   `Ctrl+Shift+3` cycles identity. Change them at `chrome://extensions/shortcuts`.

```bash
npm install        # one dev dependency: the build-time filter parser
npm run build      # compile filters, then emit all eight dist targets
npm run verify     # assert the built artifacts
npm test           # 67 assertions, no browser
npm run test:e2e   # 62 checks, real Chrome over CDP
npm run test:field # 30 real sites + edge conditions, writes docs/field-report.md
npm run test:firefox # 9 checks, real Firefox: install, cosmetics, blocking via a proxy
npm run release    # build + zips + SHA256SUMS.txt
```

## Security

Threat model, the findings from the self-audit, and what is explicitly out of scope:
[`SECURITY.md`](SECURITY.md) and [`docs/security-audit.md`](docs/security-audit.md). CI actions are
pinned to commits, the workflow token is read-only, and the repository holds no Actions secrets.

## Screenshots

| Popup, dark (default) | Popup, light |
|---|---|
| <img src="docs/shots/popup-dark.png" width="300" alt="Popup, dark theme"> | <img src="docs/shots/popup-light.png" width="300" alt="Popup, light theme"> |

<img src="docs/shots/options-dark.png" width="640" alt="Settings page">

## Documentation

| Document | What is in it |
|---|---|
| [`docs/architecture.md`](docs/architecture.md) | module map, build pipeline, filter compiler, permission budget |
| [`docs/platforms.md`](docs/platforms.md) | every browser and OS, install method, verification status |
| [`docs/capabilities.md`](docs/capabilities.md) | what the extension does and does not do, and why |
| [`docs/agents.md`](docs/agents.md) | driving the extension from an agent: loading, message API, rule-id ranges, test surfaces |
| [`docs/ecosystem.md`](docs/ecosystem.md) | how comparable projects package and release, and what this repo adopted |
| [iliv007.github.io/Void-ads/docs.html](https://iliv007.github.io/Void-ads/docs.html) | the same, rendered |
| [`docs/privacy.html`](docs/privacy.html) | what is stored locally, and what never leaves the device |

## License

MIT. Using the extension means you accept the [terms](https://iliv007.github.io/Void-ads/terms.html);
what is stored on your device is listed in the [privacy policy](https://iliv007.github.io/Void-ads/privacy.html).
The build-time parser `@adguard/agtree` is MIT.

---

<p align="center">
  <sub>Project updates, release notes and support:</sub><br>
  <a href="https://t.me/ILIVIR3"><strong>t.me/ILIVIR3</strong></a>
</p>
