/* Per-tab blocking stats, read straight from Chrome's own DNR match log.
   No webRequest observer, no extra host access, no background traffic log:
   getMatchedRules() is a read-only query over rules Chrome already applied.

   Firefox MV3 does not implement getMatchedRules, so the UI hides the panel
   there rather than showing a made-up number. */
(function () {
  const { api } = globalThis.VoidApi;
  const DNR = api.declarativeNetRequest;
  /* Only compiled static rules block; dynamic allow and remote rules carry their own ranges
     (shared/ranges.js) and must not be counted as blocked requests. */
  const STATIC_MAX = (globalThis.VoidRanges && globalThis.VoidRanges.STATIC_MAX) || 29999;

  async function countForTab(tabId) {
    if (!DNR || !DNR.getMatchedRules) return { supported: false, count: 0, domains: [], top: [] };
    try {
      const result = await DNR.getMatchedRules({
        tabId: Number(tabId),
        minTimeStamp: Date.now() - (24 * 60 * 60 * 1000)
      });
      const info = (result && result.rulesMatchedInfo) || [];
      /* Only compiled static rules block; dynamic allow and remote rules carry their own ranges
         (shared/ranges.js) and must not be counted as blocked requests. */
      const blocked = info.filter((entry) => {
        const rule = entry.rule || {};
        const id = Number(rule.ruleId != null ? rule.ruleId : entry.ruleId);
        return Number.isFinite(id) && id > 0 && id <= STATIC_MAX;
      });
      /* Group by hostname so the popup can show what was stopped, not just how
         many requests. Ordered by weight, capped for a 360px column. */
      const counts = new Map();
      for (const entry of blocked) {
        const url = entry.requestUrl || (entry.request && entry.request.url) || '';
        try {
          const host = new URL(url).hostname;
          if (!host) continue;
          counts.set(host, (counts.get(host) || 0) + 1);
        } catch (_) { /* opaque URL */ }
      }
      const top = [...counts.entries()]
        .map(([domain, count]) => ({ domain, count }))
        .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain))
        .slice(0, 5);
      return {
        supported: true,
        count: blocked.length,
        domains: top.map((row) => row.domain),
        top
      };
    } catch (_) {
      return { supported: false, count: 0, domains: [], top: [] };
    }
  }

  globalThis.VoidTracker = { countForTab };
})();
