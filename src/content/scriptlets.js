/* Minimal anti-adblock wall handler — MAIN world.
   Ghostery ships a full scriptlet library. This is a curated, conservative
   subset: it removes ONLY elements matching known wall selectors AND carrying
   explicit adblock language. A plain ad banner is never touched by this file.

   MAIN world is required because several walls delete the ad containers from
   the page before an ISOLATED world script can see them. */
(function () {
  if (globalThis.__voidAdsScriptlets) return;
  globalThis.__voidAdsScriptlets = true;

  const WALL_SELECTORS = [
    '#adblock-wall', '.adblock-wall', '[class*="adblock-wall"]',
    '[id*="adblock-notice"]', '[class*="adblock-notice"]',
    '[id*="anti-adblock"]', '[class*="anti-adblock"]',
    '[class*="adblock-overlay"]', '[id*="adblock-overlay"]',
    '.adblock-notice', '#adblockNotice', '.adb-overlay'
  ];
  const SIGNAL = /ad[\s-]?block|disable (?:your )?ad|whitelist (?:this|our)|disable adblock|ad blocker/i;
  const removed = [];

  function sweep() {
    let selector = '';
    try { selector = WALL_SELECTORS.join(','); } catch (_) { return; }
    let nodes;
    try { nodes = document.querySelectorAll(selector); } catch (_) { return; }
    for (const node of nodes) {
      if (!node || !node.parentNode) continue;
      const text = (node.innerText || node.textContent || '').slice(0, 500);
      if (!SIGNAL.test(text)) continue;
      try {
        node.parentNode.removeChild(node);
        removed.push(text.slice(0, 60));
      } catch (_) { /* detached between query and removal */ }
    }
  }

  function start() {
    sweep();
    /* Walls are often injected a beat after DOMContentLoaded by the site's own JS. */
    const timer = setInterval(() => {
      sweep();
      if (removed.length >= 5) clearInterval(timer);
    }, 700);
    setTimeout(() => clearInterval(timer), 12000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
