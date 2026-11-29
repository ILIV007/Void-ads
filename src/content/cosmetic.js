/* Cosmetic layer + element picker.
   v0.2: selectors are compiled at BUILD TIME by scripts/build-filters.mjs
   (the @ghostery/adblocker engine runs in the build, not in the extension).
   This file applies the compiled selectors and the user's own per-host picks.

   Ghostery splits cosmetic work in two: ISOLATED-world CSS (element hiding)
   and MAIN-world patching for anti-adblock circumvention. Void Ads ships only
   the CSS half — the MAIN-world half breaks sites and needs a curated list. */
(function () {
  const { api, getState } = globalThis.VoidApi;
  const STYLE_ID = 'void-ads-cosmetic';
  const HIDDEN_ID = 'void-ads-hidden';
  const COMPILED = globalThis.VoidCosmetics || { generic: [], map: {} };

  function ensureStyle(id) {
    let node = document.getElementById(id);
    if (!node) {
      node = document.createElement('style');
      node.id = id;
      (document.head || document.documentElement).appendChild(node);
    }
    return node;
  }

  /* Collect the selectors that apply to THIS page: generic + domain-specific. */
  function selectorsForHost(hostname) {
    const out = [...COMPILED.generic];
    const parts = hostname.split('.');
    /* example.co.uk -> example.co.uk, co.uk, and every parent suffix */
    for (let i = 0; i < parts.length - 1; i++) {
      const domain = parts.slice(i).join('.');
      const list = COMPILED.map[domain];
      if (list) out.push(...list);
    }
    return out;
  }

  function paint() {
    const selectors = selectorsForHost(location.hostname);
    if (!selectors.length) return;
    ensureStyle(STYLE_ID).textContent = selectors.map((s) => `${s}{display:none!important}`).join('\n');
  }

  function clear() {
    const node = document.getElementById(STYLE_ID);
    if (node) node.remove();
  }

  function paintHidden(selectors) {
    const node = document.getElementById(HIDDEN_ID);
    if (!selectors || !selectors.length) { if (node) node.remove(); return; }
    ensureStyle(HIDDEN_ID).textContent = selectors.map((s) => `${s}{display:none!important}`).join('\n');
  }

  /* ---------- element picker ---------- */
  let lastTarget = null;
  document.addEventListener('contextmenu', (event) => { lastTarget = event.target; }, true);

  function selectorFor(element) {
    if (!element || element.nodeType !== 1) return null;
    if (element === document.documentElement || element === document.body) return null;
    const parts = [];
    let node = element;
    for (let depth = 0; node && node.nodeType === 1 && depth < 6; depth++) {
      if (node.id && /^[A-Za-z][\w-]*$/.test(node.id)) { parts.unshift('#' + node.id); break; }
      let part = node.tagName.toLowerCase();
      const classes = Array.from(node.classList || []).filter((c) => /^[A-Za-z][\w-]*$/.test(c)).slice(0, 2);
      if (classes.length) part += '.' + classes.join('.');
      const parent = node.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter((c) => c.tagName === node.tagName);
        if (siblings.length > 1) part += `:nth-of-type(${siblings.indexOf(node) + 1})`;
      }
      parts.unshift(part);
      const candidate = parts.join(' > ');
      try { if (document.querySelectorAll(candidate).length === 1) return candidate; } catch (_) { return null; }
      node = parent;
    }
    const fallback = parts.join(' > ');
    try { return document.querySelectorAll(fallback).length === 1 ? fallback : null; } catch (_) { return null; }
  }

  async function hideLastTarget() {
    const selector = selectorFor(lastTarget);
    if (!selector) return { ok: false, reason: 'no stable selector for that element' };
    const host = location.hostname;
    const stored = await api.storage.local.get(['hidden']);
    const hidden = stored.hidden || {};
    const list = Array.from(new Set([...(hidden[host] || []), selector])).slice(0, 200);
    hidden[host] = list;
    await api.storage.local.set({ hidden });
    paintHidden(list);
    return { ok: true, selector, total: list.length };
  }

  async function init() {
    try {
      const { settings } = await getState();
      if (settings.cosmetic) paint(); else clear();
      const stored = await api.storage.local.get(['hidden']);
      paintHidden((stored.hidden || {})[location.hostname] || []);
    } catch (_) { /* extension context gone after reload */ }
  }

  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== 'va:hide-element') return false;
    hideLastTarget()
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ ok: false, reason: String(err && err.message || err) }));
    return true;
  });

  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.settings) {
      const next = changes.settings.newValue || {};
      if (next.cosmetic) paint(); else clear();
    }
    if (changes.hidden) {
      const next = changes.hidden.newValue || {};
      paintHidden(next[location.hostname] || []);
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
