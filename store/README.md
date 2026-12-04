# Store listing assets

Everything the shops need, kept next to the code that generates it. No secrets live here: signing
reads `AMO_KEY` / `AMO_SECRET` from the environment.

| File | What it is |
| --- | --- |
| `amo-metadata.json` | Mozilla Add-ons submission metadata: summary, category, MIT license, homepage, support URL, privacy policy, description with permission justifications, release notes. |
| `screenshots/*.png` | Three 2560×1600 frames (2× of a 1280×800 canvas), each one real UI capture plus one line of copy. |
| `screenshots` source | `docs/shots/*.png`, produced by `npm run shots`. |

## Regenerate the frames

```bash
npm run shots        # popup and settings captures, 2x, into docs/shots
npm run store:shots  # composes store/screenshots/01..03 at 1280x800, rendered at 2x
```

`scripts/store-shots.mjs` drives headless Chrome for the compositing, so there is no image library
in the dependency tree. `CHROME_PATH` overrides the binary.

## Submit

```bash
export AMO_KEY=user:XXXXXXX:YYY      # never commit these
export AMO_SECRET=...
npm run sign:amo                     # builds, validates, uploads 0.7.4 to the listed channel
```

`npm run sign:amo:unlisted` signs without listing — that is the file to hand out before review.

## Editing a live listing over the API

The endpoints and the two traps, so nobody has to rediscover them:

| Task | Call |
| --- | --- |
| Screenshots (create) | `POST /api/v5/addons/addon/{id}/previews/`, multipart with `image` and `caption[en-US]` |
| Screenshot (replace) | `PATCH /api/v5/addons/addon/{id}/previews/{preview_id}/`, multipart with `image` only |
| Screenshot caption | `PATCH` the same URL with JSON `{"caption":{"en-US":"..."}}` |
| Add-on icon | `PATCH /api/v5/addons/addon/{id}/` multipart with `icon` (PNG, up to 512 px) |
| Summary, category, license, links | `PATCH /api/v5/addons/addon/{id}/` JSON |

Traps, both hit for real:

1. **JWT lifetime.** `exp` more than ~300 s ahead is rejected with `JWT exp (expiration) is too long`.
   Mint short-lived tokens (`iat + 60`).
2. **Localized form fields.** Multipart needs `caption[en-US]`; a JSON-string `caption` is rejected
   with *"You must provide an object of {lang-code:value}"*, and `homepage` / `support_url` take a
   plain locale map `{"en-US": "https://..."}` while `privacy_policy` takes `{"url": {...}}`.

## Chromium family

Chrome, Edge, Brave, Opera and Vivaldi have no submission yet; the zips in `release/` are the manual
install path. When they do, the same three frames fit a 1280×800 slot unchanged.
