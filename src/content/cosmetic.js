/* Cosmetic layer + element picker.
   Selectors are compiled at BUILD TIME by scripts/build-filters.mjs; this file
   applies the compiled selectors and the user's own per-host picks.

   Hiding is CSS only. MAIN-world patching of page globals is deliberately absent:
   it is what breaks sites, and it needs a curated, per-site list to be safe. */
(function () {
  const { api, getState } = globalThis.VoidApi;
  const STYLE_ID = 'void-ads-cosmetic';
  const HIDDEN_ID = 'void-ads-hidden';
  const COMPILED = globalThis.VoidCosmetics || { generic: [], map: {} };
  let cosmeticOn = true;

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

  /* The stylesheet lives in the page's DOM: a page that replaces <head>, calls
     document.open() or hydrates over the document drops it without notice. Re-add it. */
  let watching = false;
  function watchDocument() {
    if (watching || typeof MutationObserver !== 'function') return;
    watching = true;
    let queued = false;
    const repair = () => {
      if (queued || !cosmeticOn) return;
      queued = true;
      setTimeout(() => {
        queued = false;
        if (cosmeticOn && !document.getElementById(STYLE_ID)) paint();
      }, 150);
    };
    new MutationObserver(repair).observe(document, { childList: true });
    new MutationObserver(repair).observe(document.documentElement, { childList: true });
    window.addEventListener('pageshow', repair);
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

  /* ---------- interactive picker ----------
     Right-click only captures the element that happens to be under the cursor;
     this mode lets the user aim.
     It runs entirely in the page: hover highlights, click saves, Esc cancels. */
  let picking = false;
  let hovered = null;
  let previousOutline = '';
  let previousCursor = '';

  function clearHighlight() {
    if (!hovered) return;
    try { hovered.style.outline = previousOutline; } catch (_) { /* gone */ }
    hovered = null;
  }

  function highlight(element) {
    if (element === hovered) return;
    clearHighlight();
    if (!element || element.nodeType !== 1) return;
    if (!selectorFor(element)) return;
    previousOutline = element.style.outline;
    element.style.outline = '2px solid #FF6B4A';
    hovered = element;
  }

  async function commitPick(element) {
    const selector = selectorFor(element);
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

  function stopPicker() {
    if (!picking) return;
    picking = false;
    clearHighlight();
    try { document.body.style.cursor = previousCursor; } catch (_) {}
    document.removeEventListener('mousemove', onPickMove, true);
    document.removeEventListener('click', onPickClick, true);
    document.removeEventListener('keydown', onPickKey, true);
  }

  function onPickMove(event) { highlight(event.target); }

  function onPickKey(event) {
    if (event.key === 'Escape') { event.preventDefault(); stopPicker(); }
  }

  function onPickClick(event) {
    if (!picking) return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.target;
    stopPicker();
    commitPick(target).catch(() => {});
  }

  function startPicker() {
    if (picking) return { ok: true, already: true };
    picking = true;
    try { previousCursor = document.body.style.cursor; document.body.style.cursor = 'crosshair'; } catch (_) {}
    document.addEventListener('mousemove', onPickMove, true);
    document.addEventListener('click', onPickClick, true);
    document.addEventListener('keydown', onPickKey, true);
    return { ok: true };
  }

  /* The MAIN-world script runs from a static manifest entry and cannot read
     storage, so this script publishes the switch on the document element and the
     MAIN world reads it. Without this the "scriptlets" toggle did nothing. */
  function publishFlags(settings) {
    try {
      document.documentElement.dataset.voidScriptlets = settings && settings.scriptlets ? '1' : '0';
    } catch (_) { /* detached document */ }
  }

  async function init() {
    try {
      const { settings } = await getState();
      publishFlags(settings);
      cosmeticOn = !!settings.cosmetic;
      if (cosmeticOn) paint(); else clear();
      const stored = await api.storage.local.get(['hidden']);
      paintHidden((stored.hidden || {})[location.hostname] || []);
    } catch (_) { /* extension context gone after reload */ }
  }

  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message) return false;
    if (message.type === 'va:hide-element') {
      hideLastTarget()
        .then((result) => sendResponse(result))
        .catch((err) => sendResponse({ ok: false, reason: String(err && err.message || err) }));
      return true;
    }
    if (message.type === 'va:start-picker') {
      sendResponse(startPicker());
      return false;
    }
    return false;
  });

  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.settings) {
      const next = changes.settings.newValue || {};
      publishFlags(next);
      cosmeticOn = !!next.cosmetic;
      if (cosmeticOn) paint(); else clear();
    }
    if (changes.hidden) {
      const next = changes.hidden.newValue || {};
      paintHidden(next[location.hostname] || []);
    }
  });

  /* Paint as soon as the script runs (document_start). Waiting for DOMContentLoaded means
     losing the injection entirely on pages that replace the document before it fires. */
  init();
  watchDocument();
  document.addEventListener('DOMContentLoaded', () => { if (cosmeticOn) paint(); }, { once: true });
})();
