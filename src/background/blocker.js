/* Blocking core.
   Ghostery's real architecture (REA: 1240 files; @adguard/dnr-converter + @ghostery/urlfilter2dnr)
   converts filter syntax into declarative rules. Void Ads v0.1 starts at the declarative end:
   one static ruleset + dynamic allow rules. Filter-list parsing lands in v0.2 as an optional
   @ghostery/adblocker dependency (MPL-2.0). */
(function () {
  const { api, getState, setState } = globalThis.VoidApi;
  const RULESET = 'void-ads';
  const ALLOW_IDS = { base: 10000, max: 10400 };

  async function syncRuleset() {
    const st = await getState();
    await api.declarativeNetRequest.updateEnabledRulesets(
      st.settings.blockAds ? { enableRulesetIds: [RULESET] } : { disableRulesetIds: [RULESET] }
    );
    return st.settings.blockAds;
  }

  async function syncAllowlist() {
    const st = await getState();
    const existing = await api.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existing
      .filter((r) => r.id >= ALLOW_IDS.base && r.id <= ALLOW_IDS.max)
      .map((r) => r.id);
    const domains = st.allowlist
      .map((d) => String(d || '').trim().toLowerCase()
        .replace(/^\*\./, '').replace(/^\./, '').replace(/^https?:\/\//, '')
        .split('/')[0])
      .filter((d) => d && d.includes('.') && !d.includes('*'))
      .slice(0, ALLOW_IDS.max - ALLOW_IDS.base);
    const addRules = domains.map((domain, i) => ({
      id: ALLOW_IDS.base + i,
      priority: 10,
      action: { type: 'allow' },
      condition: { requestDomains: [domain] }
    }));
    await api.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
    return domains.length;
  }

  async function addAllow(domain) {
    const st = await getState();
    const clean = String(domain || '').trim().toLowerCase();
    if (!clean || st.allowlist.includes(clean)) return st.allowlist;
    const allowlist = [...st.allowlist, clean];
    await setState({ allowlist });
    await syncAllowlist();
    return allowlist;
  }

  async function removeAllow(domain) {
    const st = await getState();
    const allowlist = st.allowlist.filter((d) => d !== domain);
    await setState({ allowlist });
    await syncAllowlist();
    return allowlist;
  }

  async function status() {
    const st = await getState();
    let dynamicRuleCount = 0;
    try {
      const dynamic = await api.declarativeNetRequest.getDynamicRules();
      dynamicRuleCount = dynamic.length;
    } catch (_) { /* older engine */ }
    return {
      blockAds: st.settings.blockAds,
      cosmetic: st.settings.cosmetic,
      allowlist: st.allowlist,
      dynamicRuleCount
    };
  }

  globalThis.VoidBlocker = { syncRuleset, syncAllowlist, addAllow, removeAllow, status };
})();
