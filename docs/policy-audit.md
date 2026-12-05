# Policy and launch audit

Audit run on 2026-12-02 against the shipped extension (0.7.2), the documentation site in `docs/`,
and the release pipeline. Checklist items come from a standard pre-launch pass: policies that match
reality, consent and data discipline, honesty in marketing, accessibility basics, business identity,
and asset rights.

This is not legal advice. Anything that depends on jurisdiction or interpretation is listed at the
end as **take to a lawyer**, not decided here.

## Result

| # | Item | State | Evidence |
|---|---|---|---|
| 1 | Privacy policy exists and matches what is stored | done | `docs/privacy.html` §1 lists all nine storage keys; verified against `src/shared/api.js`, `src/background/*` |
| 2 | Privacy policy matches what is transmitted | done | exactly one `fetch` path (`src/background/updater.js`), off by default, URL entered by the user |
| 3 | Terms exist and describe the real offer | done | `docs/terms.html` §2: free software, nothing sold, therefore no refunds |
| 4 | Every policy page is reachable from the product | done | nav + footer on all five site pages; popup and settings link to the site |
| 5 | Deletion actually deletes, from inside the product | **fixed this pass** | privacy §9 promised "Settings → Data → Clear"; no such control existed. Added `Clear all data` with a second confirming click, plus `va:reset` in the worker which also removes dynamic allow/pause/fetched rules. Asserted by `npm run test:e2e` (4 checks) |
| 6 | Data export | done | Settings → Data → Export JSON; `va:reset` documented as irreversible, export first |
| 7 | Cookie disclosure | done | privacy §2: what is read, when it is written, that the cookie permission is required for isolation |
| 8 | Website cookies and trackers | done | static files, no scripts, no fonts, no analytics, no cookies; stated in privacy §7 |
| 9 | Third parties named | done | privacy §8: none inside the extension; GitHub for hosting; the filter host only if the user configures one |
| 10 | Children / age gate | doesn't apply | no accounts, no data collection; stated in privacy §8 |
| 11 | Refunds | doesn't apply | nothing is sold (terms §2) |
| 12 | Prices, trials, subscriptions, dark patterns | doesn't apply | no checkout, no trial, no account, no pre-ticked boxes |
| 13 | Marketing claims are backed by evidence | **fixed this pass** | README said 141 KB / 84 KB JS / 45 e2e checks; actual 143 KB / 85 KB / 49. Corrected. Site stat strip uses the real counts (28,183 compiled rules, 66 selectors) |
| 14 | No fake reviews, ratings or user counts | done | none anywhere on the site or README |
| 15 | Operator identity and contact route | done | individual author, MIT, GitHub issues as the only channel; stated in privacy §12 and terms |
| 16 | Asset licensing recorded | done | icons and screenshots produced for this project; system font stack, no webfonts; `@adguard/agtree` is a build-time MIT dependency, disclosed in terms §7 and `docs/ecosystem.md` |
| 17 | Trademark sanity check | open | "Void Ads" not searched in registers. Low commercial risk for a free tool, but a lawyer question if it is ever monetised |
| 18 | Accessibility: alt text | done | every image has descriptive alt or an explicit icon label; decorative SVGs are `aria-hidden` |
| 19 | Accessibility: contrast | done | body text ~8:1 on dark, ~7:1 on light; both themes are token-driven, see `docs/site.css` |
| 20 | Accessibility: keyboard and focus | done | `:focus-visible` ring on links, buttons and `.btn`; no focus traps; `prefers-reduced-motion` honoured |
| 21 | Accessibility: semantics | done | one `h1` per page, ordered headings, `lang="en"`, tables with `<thead>` |
| 22 | Honesty about limits | done | "What it deliberately does not do" on the home page, unverified rows in `docs/platforms.md` and on the platforms page |
| 23 | Store-rule exposure | noted | `<all_urls>` and `cookies` need justification text if submitted to a store; drafts live in `docs/platforms.md` |

## What changed in this pass

1. **A deletion control that the policy already promised.** `va:reset` in the router wipes
   `storage.local`, removes *every* dynamic rule (allowlist, pauses, fetched deltas), re-enables the
   static ruleset, and recreates one identity so the popup is not left empty. In the settings page it
   arms on the first click and deletes on the second, because there is no undo.
2. **Privacy policy**: version tag moved to 0.7.1+, §7 "This website" added, §9 wording now names the
   real control and says it is irreversible, sections renumbered.
3. **Terms**: version tag moved, backup bullet now names both Export and Clear.
4. **Claims corrected** to measured values (README sizes and check counts).
5. **Site rebuilt**: light and dark from one token set, keyboard-visible focus, a platforms page,
   an evidence section that links the field report and the checksums.

## Take to a lawyer

- **Jurisdiction.** The author publishes as an individual; nothing here states a governing law or a
  liability cap by territory. Terms §4 says what it intends, but enforceability varies.
- **Consumer rights override.** Terms say "no warranty", while some jurisdictions give non-waivable
  rights even for free software. The wording already defers to mandatory rights; a lawyer should
  confirm that is enough where the author and users live.
- **Trademark.** "Void Ads" and the mark were not searched against registers.
- **Ad blocking and site terms.** Terms §6 puts the conflict between the user and the site. Whether
  that holds in a given market is a legal question, not a documentation one.

## Re-running this audit

```bash
npm run build && npm run verify      # artifacts match the manifests
npm test && npm run test:e2e && npm run test:firefox
                                     # 67 assertions, 61 checks in Chrome, 9 in Firefox
npm run test:field                   # what real sites actually see
node --test test/                    # nothing else is generated in dist/
```

The audit is only true for the commit it was run on. Privacy and terms carry a date; the git history
shows the code change next to each policy change.
