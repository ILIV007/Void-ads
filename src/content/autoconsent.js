/* Cookie-banner autoconsent — ISOLATED world.
   Ghostery's autoconsent is a full CMP state machine. This is the deliberately
   small version: a curated selector list plus a text fallback for "reject all"
   buttons. It clicks at most once per host, remembers the host, and never
   accepts anything. No network, no remote CMP list. */
(function () {
  const { api, getState } = globalThis.VoidApi;

  const CMP_SELECTORS = [
    '#onetrust-reject-all-handler',
    '#onetrust-pc-btn-handler + button',
    '.cc-btn.cc-dismiss',
    '.cc-reject-all-link',
    '#CybotCookiebotDialogBodyLevelButtonLevelOptoutAllowAll',
    '.qm-cookie-consent__btn--reject',
    '.osano-cm-reject',
    '.wt-cck-banner__btn--reject',
    '[data-cmp="reject"]',
    '[data-action="reject"]',
    '[data-testid="cookie-banner-reject"]'
  ];
  const REJECT_TEXT = /^(reject all|reject|decline all|decline|deny|only necessary|necessary only|no thanks|essential only)$/i;
  const CONSENT_CONTEXT = /cookie|privacy|gdpr|consent/i;

  const normalize = (node) => (node && (node.innerText || node.textContent) || '').trim().replace(/\s+/g, ' ').slice(0, 120);

  function findRejectButton() {
    for (const selector of CMP_SELECTORS) {
      let found = null;
      try { found = document.querySelector(selector); } catch (_) { continue; }
      if (found && !found.disabled) return found;
    }
    const nodes = document.querySelectorAll('button, a[role="button"], input[type="button"]');
    for (const node of nodes) {
      if (node.disabled || normalize(node) === '') continue;
      if (!REJECT_TEXT.test(normalize(node))) continue;
      const parent = node.parentElement || document.body;
      if (CONSENT_CONTEXT.test(normalize(parent).slice(0, 400))) return node;
    }
    return null;
  }

  async function run() {
    let st;
    try { st = await getState(); } catch (_) { return; }
    if (!st.settings.autoconsent) return;
    let hosts;
    try {
      const stored = await api.storage.local.get(['consentedHosts']);
      hosts = stored.consentedHosts || {};
    } catch (_) { return; }
    const host = location.hostname;
    if (!host || hosts[host]) return;

    const button = findRejectButton();
    if (!button) return;
    try { button.click(); } catch (_) { return; }
    hosts[host] = Date.now();
    try { await api.storage.local.set({ consentedHosts: hosts }); } catch (_) { /* best effort */ }
  }

  let attempts = 0;
  let observer = null;
  function schedule() {
    if (attempts++ >= 8) { if (observer) observer.disconnect(); return; }
    setTimeout(() => { run(); schedule(); }, attempts <= 2 ? 400 : 1200);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { run(); schedule(); }, { once: true });
  } else {
    run(); schedule();
  }
  try {
    observer = new MutationObserver(() => { run(); });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => { try { observer.disconnect(); } catch (_) {} }, 15000);
  } catch (_) { /* no DOM yet, the retry loop still covers it */ }

  api.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) schedule();
  });
})();
