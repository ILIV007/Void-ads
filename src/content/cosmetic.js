/* Cosmetic layer.
   Ghostery splits this in two: ISOLATED-world CSS (element hiding) and MAIN-world patching
   for anti-adblock circumvention. Void Ads v0.1 ships only the safe half: injected CSS.
   MAIN-world patching is deliberately absent — it can break sites and needs a curated list. */
(function () {
  const { api, getState } = globalThis.VoidApi;
  const STYLE_ID = 'void-ads-cosmetic';
  const CSS = `
    .adsbygoogle, ins.adsbygoogle,
    [id^="google_ads_iframe"], [id^="div-gpt-ad"], [id*="google_ads"],
    [class*="advertisement"], [id*="advertisement"],
    [data-ad-slot], [data-ad-unit], [data-google-query-id],
    iframe[src*="doubleclick.net"], iframe[src*="googlesyndication.com"],
    [class*="sponsored-content"], [class*="native-ad"],
    [id^="taboola"], [class*="taboola"], [id^="outbrain"], [class*="outbrain"],
    [class*="ad-slot"], [class*="ad-banner"], [class*="ads-container"],
    .ad-placeholder, .ad-wrapper, .ad-container, .ad-unit,
    #ad_top, #ad-right, #ad_left, #banner-ad, .banner-ads {
      display: none !important;
    }
    html { --void-ads: on; }
  `;

  function paint() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  function clear() {
    const node = document.getElementById(STYLE_ID);
    if (node) node.remove();
  }

  async function init() {
    try {
      const { settings } = await getState();
      if (settings.cosmetic) paint(); else clear();
    } catch (_) { /* extension reloaded */ }
  }

  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.settings) return;
    const next = changes.settings.newValue || {};
    if (next.cosmetic) paint(); else clear();
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
