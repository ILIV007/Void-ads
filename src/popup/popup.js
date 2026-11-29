(function () {
  const { api } = globalThis.VoidApi;
  const M = globalThis.VoidMsg;

  const $ = (id) => document.getElementById(id);
  const send = async (type, payload) => {
    const reply = await api.runtime.sendMessage({ type, payload: payload || {} });
    if (!reply) throw new Error('no reply');
    if (!reply.ok) throw new Error(reply.error || 'failed');
    return reply.data;
  };
  const flash = (text) => {
    $('status').textContent = text;
    clearTimeout(flash.timer);
    flash.timer = setTimeout(() => { $('status').textContent = ''; }, 2600);
  };

  let state = null;

  function renderIdentities() {
    const list = $('identity-list');
    list.textContent = '';
    for (const identity of state.identities) {
      const li = document.createElement('li');
      li.className = 'row-item' + (identity.id === state.activeIdentityId ? ' active' : '');

      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = identity.colorHex || '#2F2926';

      const wrap = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'name';
      name.textContent = identity.name;
      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.textContent = state.mode === 'container'
        ? (identity.containerId ? 'container ready' : 'container pending')
        : `${identity.cookies || 0} cookies · ${identity.switches || 0} switches`;
      wrap.append(name, meta);

      const use = document.createElement('button');
      use.textContent = identity.id === state.activeIdentityId ? 'Active' : 'Use';
      use.disabled = identity.id === state.activeIdentityId;
      use.addEventListener('click', async () => {
        use.disabled = true;
        try {
          const res = await send(M.SWITCH, { id: identity.id });
          flash(`${res.identity} · ${res.mode}`);
          await load();
          if (res.mode === 'cookiejar') window.close();
        } catch (err) { flash(String(err.message || err)); use.disabled = false; }
      });

      li.append(dot, wrap, use);
      if (state.identities.length > 1) {
        const del = document.createElement('button');
        del.className = 'ghost';
        del.textContent = '×';
        del.title = 'Delete identity';
        del.addEventListener('click', async () => {
          if (!confirm(`Delete "${identity.name}"? Its saved cookies go with it.`)) return;
          await send(M.DELETE, { id: identity.id });
          await load();
        });
        li.append(del);
      }
      list.append(li);
    }
    $('identity-count').textContent = `${state.identities.length} · ${state.mode}`;
  }

  function renderSwitches() {
    $('toggle-block').checked = !!state.settings.blockAds;
    $('toggle-cosmetic').checked = !!state.settings.cosmetic;
    $('toggle-bridge').checked = !!state.settings.bridge;
    $('toggle-autoconsent').checked = !!state.settings.autoconsent;
    $('toggle-scriptlets').checked = !!state.settings.scriptlets;
    $('block-state').textContent = state.settings.blockAds ? 'on' : 'off';
    $('cosmetic-state').textContent = state.settings.cosmetic ? 'on' : 'off';
    if (state.canContainers) {
      $('row-containers').hidden = false;
      $('toggle-containers').checked = !!state.settings.useContainers;
    }
    $('mode').textContent = state.mode === 'container'
      ? 'containers · live tabs'
      : 'cookie-jar swap';
  }

  async function renderStats() {
    try {
      const [tab] = await api.tabs.query({ active: true, lastFocusedWindow: true });
      if (!tab || !tab.id) return;
      const stats = await send(M.STATS, { tabId: tab.id });
      if (!stats || !stats.supported) return;
      $('stats-block').hidden = false;
      $('blocked-count').textContent = String(stats.count || 0);
      $('blocked-domains').textContent = (stats.domains || []).join(' · ');
    } catch (_) { /* Firefox MV3 has no matched-rule query */ }
  }

  async function load() {
    state = await send(M.STATE);
    renderIdentities();
    renderSwitches();
    await renderStats();
  }

  document.addEventListener('DOMContentLoaded', async () => {
    try { await load(); } catch (err) { flash(String(err.message || err)); }

    $('create-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const input = $('new-identity');
      const name = input.value.trim();
      if (!name) return;
      await send(M.CREATE, { name });
      input.value = '';
      await load();
      flash('added');
    });

    for (const [id, key] of [
      ['toggle-block', 'blockAds'],
      ['toggle-cosmetic', 'cosmetic'],
      ['toggle-bridge', 'bridge'],
      ['toggle-autoconsent', 'autoconsent'],
      ['toggle-scriptlets', 'scriptlets'],
      ['toggle-containers', 'useContainers']
    ]) {
      $(id).addEventListener('change', async (event) => {
        await send(M.TOGGLE, { key, value: event.target.checked });
        await load();
      });
    }

    $('open-options').addEventListener('click', () => api.runtime.openOptionsPage());

    $('allow-site').addEventListener('click', async () => {
      const [tab] = await api.tabs.query({ active: true, lastFocusedWindow: true });
      if (!tab || !tab.url) return flash('no site');
      let host = '';
      try { host = new URL(tab.url).hostname; } catch (_) { return flash('unsupported page'); }
      if (!host) return flash('unsupported page');
      await send(M.ALLOW_ADD, { domain: host });
      flash(`allowed ${host}`);
    });
  });
})();
