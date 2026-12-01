/* Void Ads — cross-browser surface.
   Firefox exposes promise-based browser.*; Chrome exposes callback chrome.*.
   One wrapper, no per-browser forks in feature code. */
(function () {
  const g = globalThis;
  const promiseRoot = (g.browser && g.browser.runtime && g.browser.runtime.id) ? g.browser : null;
  const root = promiseRoot || g.chrome;
  const EVENTS = new Set(['addListener', 'removeListener', 'hasListener']);

  function wrap(real) {
    return new Proxy(real, {
      get(target, prop) {
        const value = target[prop];
        if (typeof value === 'function') {
          return (...args) => {
            if (EVENTS.has(prop) || promiseRoot) return value.apply(target, args);
            return new Promise((resolve, reject) => {
              value.apply(target, [...args, (result) => {
                const err = root.runtime && root.runtime.lastError;
                if (err) reject(new Error(err.message)); else resolve(result);
              }]);
            });
          };
        }
        if (value && typeof value === 'object') return wrap(value);
        return value;
      },
      set(target, prop, v) { target[prop] = v; return true; }
    });
  }

  const api = wrap(root);

  const DEFAULTS = {
    identities: [],
    activeIdentityId: null,
    allowlist: [],
    scratch: {},
    settings: {
      blockAds: true, cosmetic: true, useContainers: true, bridge: true,
      autoconsent: true, scriptlets: true, theme: 'dark'
    }
  };

  async function getState() {
    const store = await api.storage.local.get(['identities', 'activeIdentityId', 'allowlist', 'settings']);
    return {
      identities: store.identities || [],
      activeIdentityId: store.activeIdentityId || null,
      allowlist: store.allowlist || [],
      settings: Object.assign({}, DEFAULTS.settings, store.settings || {})
    };
  }

  async function setState(patch) {
    await api.storage.local.set(patch);
  }

  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

  g.VoidApi = { api, promiseRoot, hasContainers: !!(root.contextualIdentities), getState, setState, uid, DEFAULTS };
})();
