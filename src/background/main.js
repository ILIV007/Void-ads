/* Router + boot. Loaded last in both browsers. */
(function () {
  const { api, getState, setState } = globalThis.VoidApi;
  const M = globalThis.VoidMsg;
  const I = globalThis.VoidIdentity;
  const B = globalThis.VoidBlocker;
  const X = globalThis.VoidBridge;
  const T = globalThis.VoidTracker;
  const U = globalThis.VoidUpdater;

  async function boot() {
    if (globalThis.__voidBooted) return;
    globalThis.__voidBooted = true;

    try { await B.syncRuleset(); } catch (err) { console.warn('[void] ruleset', err); }
    try { await B.syncAllowlist(); } catch (err) { console.warn('[void] allowlist', err); }
    X.installMenus();

    const st = await getState();
    if (!st.identities.length) {
      await I.createIdentity('Main', 'toolbar');
    }
    await I.badge();
    console.info('[void] booted', (await getState()).identities.length, 'identities');
  }

  /* Boot is async; any handler that races it gets an empty state. Everything
     downstream awaits this one promise instead of scheduling on luck. */
  const ready = boot();

  const handlers = {
    [M.STATE]: async () => {
      const st = await getState();
      return {
        identities: st.identities.map((i) => ({
          id: i.id, name: i.name, color: i.color, colorHex: i.colorHex, icon: i.icon || 'person',
          cookies: (i.jar || []).length, switches: (i.stats && i.stats.switches) || 0,
          containerId: i.containerId || null
        })),
        activeIdentityId: st.activeIdentityId,
        settings: st.settings,
        allowlist: st.allowlist,
        pauses: await B.prunePauses(),
        canContainers: globalThis.VoidApi.hasContainers,
        mode: (globalThis.VoidApi.hasContainers && st.settings.useContainers) ? 'container' : 'cookiejar'
      };
    },
    [M.CREATE]: ({ name, color }) => I.createIdentity(name, color),
    [M.RENAME]: ({ id, name }) => I.renameIdentity(id, name),
    [M.SET_ICON]: ({ id, icon }) => I.setIcon(id, icon),
    [M.DELETE]: ({ id }) => I.deleteIdentity(id),
    [M.SWITCH]: ({ id, url }) => I.switchTo(id, { url }),
    [M.SAVE_JAR]: () => I.saveActiveJar(),
    [M.TOGGLE]: async ({ key, value }) => {
      const st = await getState();
      const settings = Object.assign({}, st.settings, { [key]: value });
      await setState({ settings });
      if (key === 'blockAds') await B.syncRuleset();
      return settings;
    },
    [M.ALLOW_ADD]: async ({ domain }) => {
      const list = await B.addAllow(domain);
      await B.paintIcon();
      return list;
    },
    [M.ALLOW_REMOVE]: async ({ domain }) => {
      const list = await B.removeAllow(domain);
      await B.paintIcon();
      return list;
    },
    [M.PAUSE]: async ({ host, minutes }) => {
      /* A malformed duration used to fall through to 0, which means "until the browser restarts" —
         a one-tap fifteen-minute pause became a silent session-long one. Refuse it instead. */
      const mins = Number(minutes ?? 0);
      if (!Number.isFinite(mins) || mins < 0) throw new Error('minutes must be a non-negative number');
      const pauses = await B.pauseFor(host, mins);
      await B.syncRuleset();
      return { pauses };
    },
    [M.RESUME]: async ({ host }) => {
      const pauses = await B.resume(host);
      return { pauses };
    },
    [M.STATUS]: () => B.status(),
    [M.STATS]: async ({ tabId }) => T ? T.countForTab(tabId) : { supported: false, count: 0, domains: [] },
    [M.UPDATE_STATUS]: () => U.status(),
    [M.UPDATE_CHECK]: ({ endpoint, pin }) => U.check({ endpoint, pin }),
    [M.UPDATE_APPLY]: () => U.applyStaged(),
    [M.UPDATE_CLEAR]: () => U.clear(),
    /* Full wipe. The settings page promises one control that removes everything, so it has
       to remove the dynamic rules too — storage alone would leave allow/pause rules live. */
    [M.RESET]: async () => {
      try {
        const dynamic = await api.declarativeNetRequest.getDynamicRules();
        if (dynamic.length) {
          await api.declarativeNetRequest.updateDynamicRules({ removeRuleIds: dynamic.map((r) => r.id) });
        }
      } catch (_) { /* older engine */ }
      await api.storage.local.clear();
      await I.createIdentity('Main', 'toolbar');
      await B.syncRuleset();
      await B.syncAllowlist();
      await I.badge();
      return { ok: true };
    }
  };

  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const handler = message && handlers[message.type];
    if (!handler) return false;
    ready
      .then(() => handler(message.payload || {}))
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: String(err && err.message || err) }));
    return true;
  });

  /* Mobile Firefox ships neither the commands nor the contextMenus API; guard both
     so the service worker still boots there instead of throwing on a missing object. */
  if (api.commands && api.commands.onCommand) {
    api.commands.onCommand.addListener(async (command) => {
      const st = await getState();
      if (!st.settings.bridge) return;
      if (command === 'copy-identity') await X.copyFromPage();
      else if (command === 'paste-identity') await X.pasteIntoPage();
      else if (command === 'cycle-identity') await I.nextIdentity();
    });
  }

  if (api.contextMenus && api.contextMenus.onClicked) {
    api.contextMenus.onClicked.addListener(async (info) => {
      if (info.menuItemId === 'va-copy') await X.copyFromPage(info.tabId || null);
      if (info.menuItemId === 'va-paste') await X.pasteIntoPage(info.tabId || null);
      if (info.menuItemId === 'va-hide' && info.tabId) {
        try { await api.tabs.sendMessage(info.tabId, { type: 'va:hide-element' }); } catch (_) { /* restricted page */ }
      }
    });
  }

  /* The toolbar icon follows the page: off for allowlisted sites, otherwise the
     global state. Repaint on activation and on navigation. */
  if (api.tabs.onActivated) {
    api.tabs.onActivated.addListener(({ tabId }) => {
      ready
        .then(async () => {
          await B.prunePauses();
          /* only rewrite dynamic rules when an expired pause was actually dropped */
          if (B.tookPruneChange()) await B.syncAllowlist();
          await B.paintTabIcon(tabId);
        })
        .catch(() => {});
    });
  }
  if (api.tabs.onUpdated) {
    api.tabs.onUpdated.addListener((tabId, info) => {
      if (!info || (!info.url && info.status !== 'complete')) return;
      ready.then(() => B.paintTabIcon(tabId)).catch(() => {});
    });
  }

  api.runtime.onInstalled.addListener(boot);
  /* A "session" pause is stored as 0 and pruned only by expiry, so without this it outlives the
     browser session the label promises. Clear those entries on startup. */
  api.runtime.onStartup && api.runtime.onStartup.addListener(async () => {
    try {
      const stored = await api.storage.local.get(['pauses']);
      const pauses = stored.pauses && typeof stored.pauses === 'object' ? stored.pauses : {};
      const kept = {};
      for (const [host, until] of Object.entries(pauses)) if (until !== 0) kept[host] = until;
      if (Object.keys(kept).length !== Object.keys(pauses).length) {
        await api.storage.local.set({ pauses: kept });
      }
    } catch (_) { /* storage unavailable: boot still proceeds */ }
    boot();
  });
})();
