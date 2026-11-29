/* Void Ads v0.2 — build-time filter engine.
   The @ghostery/adblocker engine (MPL-2.0) runs HERE, at build time, not in the
   extension. It parses filter lists and emits:
     1. rules/void-ads.json  — declarativeNetRequest rules (the blocking core)
     2. src/content/generated-cosmetics.js — per-domain cosmetic selectors
   The shipped extension carries only the compiled output: no parser, no
   list-fetching, no engine code. This is why Void Ads stays ~130 KB while
   Ghostery ships 12 MB of JS.

   Usage: node scripts/build-filters.mjs [list-url-or-file ...]
   Defaults to a curated built-in list when no arguments are given. */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { FiltersEngine, Request } = require('@ghostery/adblocker');

const root = path.resolve(import.meta.dirname, '..');

/* ---------- curated filter list ----------
   A compact EasyList-style set covering the major ad/tracker networks.
   Format is standard adblock filter syntax; the engine understands
   network filters (||domain^), exceptions (@@), and cosmetics (##selector). */
const BUILTIN_FILTERS = `
||doubleclick.net^
||googlesyndication.com^
||googleadservices.com^
||google-analytics.com^
||googletagmanager.com^
||googletagservices.com^
||adservice.google.com^
||2mdn.net^
||pagead2.googlesyndication.com^
||ads.youtube.com^
||adnxs.com^
||criteo.com^
||criteo.net^
||taboola.com^
||outbrain.com^
||adroll.com^
||rubiconproject.com^
||pubmatic.com^
||openx.net^
||casalemedia.com^
||smartadserver.com^
||teads.tv^
||triplelift.com^
||sharethrough.com^
||yieldmo.com^
||media.net^
||amazon-adsystem.com^
||scorecardresearch.com^
||quantserve.com^
||quantcount.com^
||moatads.com^
||adsrvr.org^
||advertising.com^
||serving-sys.com^
||flashtalking.com^
||adform.net^
||bidswitch.net^
||33across.com^
||contextweb.com^
||mathtag.com^
||bluekai.com^
||demdex.net^
||everesttech.net^
||krxd.net^
||exelator.com^
||agkn.com^
||tapad.com^
||liveramp.com^
||rlcdn.com^
||crwdcntrl.net^
||adsymptotic.com^
||simpli.fi^
||hotjar.com^
||mixpanel.com^
||segment.com^
||segment.io^
||amplitude.com^
||fullstory.com^
||mouseflow.com^
||luckyorange.com^
||inspectlet.com^
||smartlook.com^
||clarity.ms^
||heapanalytics.com^
||branch.io^
||appsflyer.com^
||adjust.com^
||kochava.com^
||connect.facebook.net^
||analytics.tiktok.com^
||ads.linkedin.com^
||snap.licdn.com^
||static.ads-twitter.com^
||bat.bing.com^
||mc.yandex.ru^
||an.yandex.ru^
||top-fwz1.mail.ru^
||propellerads.com^
||popads.net^
||adcash.com^
||exoclick.com^
||adsterra.com^
||hilltopads.net^
||clickadu.com^
||zedo.com^
||undertone.com^
||sovrn.com^
||gumgum.com^
||districtm.io^
||indexww.com^
||turn.com^
||adcolony.com^
||unityads.unity3d.com^
||applovin.com^
||ironsrc.com^
||vungle.com^
||inmobi.com^
||mobfox.com^
||chartboost.com^
||revcontent.com^
||mgid.com^
||zedo.com^
||buysellads.com^
||adspyglass.com^
##.adsbygoogle
##ins.adsbygoogle
##[id^="google_ads_iframe"]
##[id^="div-gpt-ad"]
##[id*="google_ads"]
##[class*="advertisement"]
##[id*="advertisement"]
##[data-ad-slot]
##[data-ad-unit]
##[data-google-query-id]
##iframe[src*="doubleclick.net"]
##iframe[src*="googlesyndication.com"]
##[class*="sponsored-content"]
##[class*="native-ad"]
##[id^="taboola"]
##[class*="taboola"]
##[id^="outbrain"]
##[class*="outbrain"]
##[class*="ad-slot"]
##[class*="ad-banner"]
##[class*="ads-container"]
##.ad-placeholder
##.ad-wrapper
##.ad-container
##.ad-unit
##.ad-label
##.ad-title
##.ad-text
##.ad-description
##.ad-badge
##.ad-notice
##[id^="ad_"]
##[class^="ad_"]
##.textads
##.banner-ads
##.banner-ad
##.ad-frame
##.ad-region
##.ad-zone
##.ad-space
##.ad-panel
##.ad-block
##.ad-box
##.ad-item
##.ad-slot
##.ad-slot-container
##.ad-banner-container
##.ad-container
##.ad-wrapper
##.ad-unit
##.ad-widget
##.ad-module
##.ad-section
##.ad-area
##.ad-region
##.ad-layout
##.ad-grid
##.ad-flex
##.ad-flex-banner
##.ad-leaderboard
##.ad-skyscraper
##.ad-rectangle
##.ad-square
##.ad-halfpage
##.ad-large
##.ad-medium
##.ad-small
##.ad-wide
##.ad-tall
##.ad-vertical
##.ad-horizontal
`;

async function loadLists(sources) {
  if (!sources.length) return BUILTIN_FILTERS;
  const parts = [];
  for (const source of sources) {
    if (source.startsWith('http')) {
      const res = await fetch(source);
      if (!res.ok) throw new Error(`fetch ${source}: ${res.status}`);
      parts.push(await res.text());
    } else {
      parts.push(fs.readFileSync(source, 'utf8'));
    }
  }
  return parts.join('\n');
}

/* ---------- network filters -> DNR rules ---------- */
function toDnrRules(engine) {
  const rules = [];
  let id = 1;
  const RESOURCE_TYPES = ['main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket', 'other'];

  const filters = engine.getFilters().networkFilters;
  for (const filter of filters) {
    if (!filter.isNetworkFilter()) continue;
    const str = filter.toString();

    /* Only plain domain-block filters convert to DNR cleanly.
       Regex, $redirect, $csp, $removeparam, and exception filters need
       runtime logic the declarative engine does not have. */
    const domainMatch = str.match(/^\|\|([a-z0-9.-]+\.[a-z]{2,})\^?/);
    if (!domainMatch) continue;
    const domain = domainMatch[1];
    if (domain.length < 4 || domain.includes('*')) continue;

    rules.push({
      id: id++,
      priority: 1,
      action: { type: 'block' },
      condition: {
        urlFilter: `||${domain}^`,
        resourceTypes: RESOURCE_TYPES
      }
    });
    if (rules.length >= 29500) break; /* Chrome static cap: 30k */
  }
  return rules;
}

/* ---------- cosmetic filters -> per-domain selector map ---------- */
function toCosmeticMap(engine) {
  /* The engine's cosmetic index is keyed by domain; we walk the raw filters
     and build a compact { domain: [selectors] } map. Generic selectors
     (no domain prefix) apply everywhere. */
  const map = {};
  const generic = [];

  const cosmeticFilters = engine.getFilters().cosmeticFilters;
  for (const filter of cosmeticFilters) {
    if (!filter.isCosmeticFilter()) continue;
    const str = filter.toString();
    /* format: [domain1,domain2##]selector  or  ##selector */
    const parts = str.split('##');
    const selector = parts[parts.length - 1].trim();
    if (!selector || selector.length > 300) continue;
    const domainPart = parts.length > 1 ? parts[0].replace(/^~/g, '') : '';
    if (!domainPart) {
      generic.push(selector);
    } else {
      for (const domain of domainPart.split(',')) {
        const clean = domain.trim().replace(/^~/g, '');
        if (!clean) continue;
        if (!map[clean]) map[clean] = [];
        if (!map[clean].includes(selector)) map[clean].push(selector);
      }
    }
  }
  return { generic, map };
}

async function main() {
  const sources = process.argv.slice(2);
  console.log(`parsing ${sources.length || 'built-in'} filter source(s)…`);
  const text = await loadLists(sources);

  const engine = FiltersEngine.parse(text, { debug: false });
  const counts = {
    network: engine.getFilters().networkFilters.length,
    cosmetic: engine.getFilters().cosmeticFilters.length
  };
  console.log(`parsed: ${counts.network} network filters, ${counts.cosmetic} cosmetic filters`);

  /* DNR rules */
  const rules = toDnrRules(engine);
  const rulesPath = path.join(root, 'rules', 'void-ads.json');
  fs.mkdirSync(path.dirname(rulesPath), { recursive: true });
  fs.writeFileSync(rulesPath, JSON.stringify(rules));
  console.log(`wrote ${rules.length} DNR rules → ${path.relative(root, rulesPath)} (${(fs.statSync(rulesPath).size / 1024).toFixed(1)} KB)`);

  /* cosmetic selectors */
  const { generic, map } = toCosmeticMap(engine);
  const domains = Object.keys(map).length;
  const cosmeticModule = `/* AUTO-GENERATED by scripts/build-filters.mjs — do not edit.
   ${generic.length} generic selectors, ${domains} domain-specific entries.
   Regenerate with: node scripts/build-filters.mjs */
globalThis.VoidCosmetics = ${JSON.stringify({ generic, map })};
`;
  const cosmeticPath = path.join(root, 'src', 'content', 'generated-cosmetics.js');
  fs.writeFileSync(cosmeticPath, cosmeticModule);
  console.log(`wrote ${generic.length} generic + ${domains} domain selectors → ${path.relative(root, cosmeticPath)} (${(fs.statSync(cosmeticPath).size / 1024).toFixed(1)} KB)`);

  console.log('done.');
}

main().catch((err) => { console.error(err); process.exit(1); });
