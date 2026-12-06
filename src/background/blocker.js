/* Blocking core.
   Filter syntax is converted to declarative rules at BUILD TIME (scripts/lib/filter-compiler.mjs);
   the extension itself only loads the compiled static ruleset plus dynamic allow rules.
   Nothing here parses, downloads or evaluates a filter at runtime. */
(function () {
  const { api, getState, setState } = globalThis.VoidApi;
  const RULESET = 'void-ads';
  const R = globalThis.VoidRanges || { ALLOW_BASE: 40000, ALLOW_MAX: 48000, MAX_HOSTS: 4000 };
  const ALLOW_IDS = { base: R.ALLOW_BASE, max: R.ALLOW_MAX, hosts: R.MAX_HOSTS };

  /* Two icon sets: the active mark, and a drained one with the slash removed.
     The toolbar therefore answers "is this page protected?" without a badge. */
  const ICONS = {
    on: { 16: 'icons/icon16.png', 32: 'icons/icon32.png', 48: 'icons/icon48.png', 128: 'icons/icon128.png' },
    off: {
      16: 'icons/icon16-off.png', 32: 'icons/icon32-off.png',
      48: 'icons/icon48-off.png', 128: 'icons/icon128-off.png'
    }
  };

  const hostOf = (url) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
      return parsed.hostname || '';
    } catch (_) { return ''; }
  };

  function iconSet(active) {
    return active ? ICONS.on : ICONS.off;
  }

  /* Global icon: only the master switch matters. */
  async function paintIcon() {
    try {
      const st = await getState();
      await api.action.setIcon({ path: iconSet(!!st.settings.blockAds) });
    } catch (_) { /* no action api on this build */ }
  }

  /* Per-tab icon: off when the site is on the allowlist, otherwise inherit the
     global state. Called when a tab is activated or finishes loading. */
  async function paintTabIcon(tabId) {
    if (tabId == null) return;
    try {
      const st = await getState();
      let tab = null;
      try { tab = await api.tabs.get(tabId); } catch (_) { tab = null; }
      const host = tab && tab.url ? hostOf(tab.url) : '';
      const pauses = await prunePauses();
      const allowed = !!host && (st.allowlist.includes(host) || Object.hasOwn(pauses, host));
      const active = !!st.settings.blockAds && !allowed;
      await api.action.setIcon({ path: iconSet(active), tabId });
    } catch (_) { /* tab closed mid-flight */ }
  }

  const PAUSE_KEY = 'pauses';
  const normalizeHost = (host) => String(host || '').trim().toLowerCase()
    .replace(/^\*\./, '').replace(/^\./, '').replace(/^https?:\/\//, '')
    .split('/')[0];

  /* Pauses are plain timestamps in storage.local. 0 means "until the browser
     restarts". Expiry is pruned lazily (boot, tab activation, popup open) so the
     extension needs no alarms permission and no timer keeping the worker alive. */
  let pruneChanged = false;

  function tookPruneChange() {
    const changed = pruneChanged;
    pruneChanged = false;
    return changed;
  }

  async function prunePauses() {
    const stored = await api.storage.local.get([PAUSE_KEY]);
    const raw = stored[PAUSE_KEY] && typeof stored[PAUSE_KEY] === 'object' ? stored[PAUSE_KEY] : {};
    const now = Date.now();
    const kept = {};
    let changed = false;
    for (const [host, until] of Object.entries(raw)) {
      if (until === 0 || (typeof until === 'number' && until > now)) kept[host] = until;
      else changed = true;
    }
    if (changed) {
      await api.storage.local.set({ [PAUSE_KEY]: kept });
      pruneChanged = true;
    }
    return kept;
  }

  async function pauseFor(host, minutes) {
    const clean = normalizeHost(host);
    const pauses = await prunePauses();
    if (!clean) return pauses;
    pauses[clean] = minutes > 0 ? Date.now() + minutes * 60000 : 0;
    await api.storage.local.set({ [PAUSE_KEY]: pauses });
    await syncAllowlist();
    return pauses;
  }

  async function resume(host) {
    const clean = normalizeHost(host);
    const pauses = await prunePauses();
    if (clean && Object.hasOwn(pauses, clean)) {
      delete pauses[clean];
      await api.storage.local.set({ [PAUSE_KEY]: pauses });
      await syncAllowlist();
    }
    return pauses;
  }

  async function syncRuleset() {
    const st = await getState();
    await api.declarativeNetRequest.updateEnabledRulesets(
      st.settings.blockAds ? { enableRulesetIds: [RULESET] } : { disableRulesetIds: [RULESET] }
    );
    await paintIcon();
    return st.settings.blockAds;
  }

  async function syncAllowlist() {
    const st = await getState();
    const pauses = await prunePauses();
    const existing = await api.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existing
      .filter((r) => r.id >= ALLOW_IDS.base && r.id <= ALLOW_IDS.max)
      .map((r) => r.id);
    const sources = [...st.allowlist, ...Object.keys(pauses)];
    const domains = [...new Set(sources
      .map((d) => String(d || '').trim().toLowerCase()
        .replace(/^\*\./, '').replace(/^\./, '').replace(/^https?:\/\//, '')
        .split('/')[0])
      .filter((d) => d && d.includes('.') && !d.includes('*')))]
      .slice(0, ALLOW_IDS.hosts);
    const addRules = [];
    domains.forEach((domain, i) => {
      const id = ALLOW_IDS.base + i * 2;
      addRules.push({
        id,
        priority: 10,
        action: { type: 'allow' },
        condition: { requestDomains: [domain] }
      });
      addRules.push({
        id: id + 1,
        priority: 10,
        action: { type: 'allow' },
        condition: { initiatorDomains: [domain] }
      });
    });
    await api.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
    await paintIcon();
    return domains.length;
  }

  async function addAllow(domain) {
    const st = await getState();
    const clean = normalizeHost(domain);
    /* A bare word, a full URL or a host with a space can never match a request, so it would sit in
       the list doing nothing. Refuse it with the reason instead of storing it. */
    if (!/^[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)+$/.test(clean)) {
      throw new Error('Enter a host like example.com');
    }
    if (st.allowlist.includes(clean)) return st.allowlist;
    const allowlist = [...st.allowlist, clean];
    await setState({ allowlist });
    await syncAllowlist();
    return allowlist;
  }

  async function removeAllow(domain) {
    const st = await getState();
    const clean = normalizeHost(domain);
    const allowlist = st.allowlist.filter((d) => d !== domain && d !== clean);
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

  globalThis.VoidBlocker = {
    syncRuleset, syncAllowlist, addAllow, removeAllow, status,
    paintIcon, paintTabIcon, prunePauses, tookPruneChange, pauseFor, resume
  };
})();
