(function () {
  const { api } = globalThis.VoidApi;
  const M = globalThis.VoidMsg;

  const $ = (id) => document.getElementById(id);
  const RING_LENGTH = 327;

  const send = async (type, payload) => {
    const reply = await api.runtime.sendMessage({ type, payload: payload || {} });
    if (!reply) throw new Error('no reply from the background worker');
    if (!reply.ok) throw new Error(reply.error || 'request failed');
    return reply.data;
  };

  const flash = (text) => {
    $('status').textContent = text;
    clearTimeout(flash.timer);
    flash.timer = setTimeout(() => { $('status').textContent = ''; }, 3600);
  };


  /* One pass for icons written as markup: <span class="glyph" data-glyph="frame">. */
  function hydrateGlyphs(root) {
    if (!globalThis.VoidGlyphs) return;
    for (const node of (root || document).querySelectorAll('[data-glyph]')) {
      const name = node.getAttribute('data-glyph');
      if (name && globalThis.VoidGlyphs.has(name)) node.innerHTML = globalThis.VoidGlyphs.html(name);
    }
  }

  const initial = (name) => (String(name || '?').trim()[0] || '?').toUpperCase();
  /* Profiles are told apart by glyph, not by hue: the set is monochrome. */
  const glyph = (identity) => (globalThis.VoidGlyphs
    ? globalThis.VoidGlyphs.html((identity && identity.icon) || 'person')
    : initial(identity && identity.name));

  /* Only real web pages can be filtered. A chrome:// page, the new tab page or
     this popup opened in a tab has no site, and showing its raw URL would be
     nonsense in the UI. */
  const hostOf = (url) => {
    if (!url) return '';
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
      return parsed.hostname || '';
    } catch (_) { return ''; }
  };

  /* ---------- theme ----------
     Dark is the shipped default. The header button cycles dark -> light ->
     system, and the choice is persisted like any other setting. */
  const THEME_ORDER = ['dark', 'light', 'system'];
  const THEME_TITLE = {
    dark: 'Theme: dark',
    light: 'Theme: light',
    system: 'Theme: follow system'
  };

  function applyTheme(mode) {
    const theme = THEME_ORDER.includes(mode) ? mode : 'dark';
    document.documentElement.dataset.theme = theme;
    const button = $('theme');
    if (!button) return;
    button.dataset.mode = theme;
    button.title = THEME_TITLE[theme];
    button.setAttribute('aria-label', THEME_TITLE[theme]);
  }

  let state = null;
  let host = '';
  let browserTab = null;
  let ticker = 0;

  const pausedUntil = () => {
    if (!state || !host) return null;
    const until = (state.pauses || {})[host];
    return typeof until === 'number' ? until : null;
  };

  function remaining(until) {
    if (until === 0) return { label: 'until you restart the browser', extra: 'session pause' };
    const ms = until - Date.now();
    if (ms <= 0) return { label: 'expired', extra: '' };
    const minutes = Math.ceil(ms / 60000);
    if (minutes < 60) return { label: `${minutes} min left`, extra: 'blocking is off here' };
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return {
      label: rest ? `${hours} h ${rest} min left` : `${hours} h left`,
      extra: 'blocking is off here'
    };
  }

  function paintHero(count, supported) {
    $('count').textContent = supported ? (count > 999 ? '999+' : String(count)) : '—';

    const ratio = supported ? Math.min(count / 50, 1) : 0;
    $('ring').style.strokeDashoffset = String(RING_LENGTH * (1 - ratio));

    const sub = $('sub');
    if (!supported) {
      sub.textContent = 'Per-page counts are not available in this browser.';
      return;
    }
    if (!count) {
      sub.textContent = 'Nothing matched on this page.';
      return;
    }
    sub.textContent = `${count} request${count === 1 ? '' : 's'} stopped before loading.`;
  }

  function paintStopped(rows, total) {
    const section = $('stopped');
    const list = $('stopped-list');
    list.textContent = '';

    if (!rows || !rows.length) { section.hidden = true; return; }
    section.hidden = false;
    $('stopped-total').textContent = rows.length < total ? `${total} total` : `top ${rows.length}`;

    for (const row of rows.slice(0, 5)) {
      const item = document.createElement('li');
      const dot = document.createElement('span');
      dot.className = 'stopped-dot';
      const domain = document.createElement('span');
      domain.className = 'domain';
      domain.textContent = row.domain;
      domain.title = row.domain;
      const n = document.createElement('span');
      n.className = 'n';
      n.textContent = String(row.count);
      item.append(dot, domain, n);
      list.append(item);
    }
  }

  function paintSite() {
    const label = $('site');
    if (!host) {
      label.textContent = browserTab ? 'This page' : 'No page';
      label.title = '';
      return;
    }
    label.textContent = host;
    label.title = host;
  }

  /* ---------- pause ---------- */
  function paintPause() {
    const chips = $('pause-chips');
    const live = $('pause-live');
    const hint = $('pause-hint');
    const until = pausedUntil();

    if (until === null) {
      chips.hidden = false;
      live.hidden = true;
      hint.textContent = '';
      for (const button of chips.querySelectorAll('.chip-btn')) {
        button.disabled = !host || !state.settings.blockAds;
      }
      return;
    }

    const info = remaining(until);
    chips.hidden = true;
    live.hidden = false;
    hint.textContent = 'off';
    $('pause-left').textContent = info.label;
    $('pause-left').title = info.extra;
  }

  /* ---------- the per-site switch, now in the footer ---------- */
  function paintProtection() {
    const toggle = $('site-toggle');
    const sub = $('switch-sub');
    const globalOn = !!(state && state.settings.blockAds);
    const paused = pausedUntil() !== null;
    const allowed = !!(state && host && state.allowlist.includes(host));

    if (!host) {
      toggle.checked = false;
      toggle.disabled = true;
      sub.textContent = 'no site on this tab';
      document.documentElement.dataset.protection = globalOn ? 'on' : 'off';
      return;
    }

    toggle.checked = globalOn && !allowed && !paused;
    /* the header mark mirrors the toolbar icon: shield shown only while this page
       is actually protected */
    document.documentElement.dataset.protection = toggle.checked ? 'on' : 'off';

    if (!globalOn) {
      toggle.disabled = true;
      sub.textContent = 'off everywhere';
      return;
    }
    if (paused) {
      toggle.disabled = true;
      sub.textContent = 'paused above';
      return;
    }

    toggle.disabled = false;
    sub.textContent = allowed ? 'allowed here' : 'on';
  }

  function paintIdentity() {
    const active = state.identities.find((i) => i.id === state.activeIdentityId) || state.identities[0];
    if (!active) {
      $('id-name').textContent = 'No identity';
      $('id-sub').textContent = 'Create one below';
      $('avatar').textContent = '?';
      return;
    }
    $('id-name').textContent = active.name;
    $('avatar').innerHTML = glyph(active);
    $('id-sub').textContent = state.mode === 'container'
      ? (active.containerId ? 'container' : 'container pending')
      : `${active.cookies || 0} cookies saved`;
  }

  function paintIdentityList() {
    const list = $('id-list');
    list.textContent = '';

    /* Five rows keep the popup under the 600px a browser window allows, so the list never needs
       its own scrollbar. The rest are one click away in Settings. */
    const MAX_ROWS = 5;
    for (const identity of state.identities.slice(0, MAX_ROWS)) {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'id-option';
      if (identity.id === state.activeIdentityId) option.setAttribute('aria-current', 'true');

      const avatar = document.createElement('span');
      avatar.className = 'avatar';
      avatar.innerHTML = glyph(identity);
      avatar.setAttribute('aria-hidden', 'true');

      const name = document.createElement('span');
      name.className = 'id-option-name';
      name.textContent = identity.name;

      const meta = document.createElement('small');
      meta.textContent = identity.id === state.activeIdentityId
        ? 'active'
        : (state.mode === 'container' ? 'container' : `${identity.cookies || 0}`);

      option.append(avatar, name, meta);
      option.addEventListener('click', async () => {
        if (identity.id === state.activeIdentityId) return;
        option.disabled = true;
        try {
          const result = await send(M.SWITCH, { id: identity.id });
          await load();
          flash(`Now using ${result.identity}`);
          if (result.mode === 'cookiejar') window.close();
        } catch (error) {
          flash(String(error.message || error));
          option.disabled = false;
        }
      });
      list.append(option);
    }

    if (state.identities.length > MAX_ROWS) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'id-more';
      more.textContent = `${state.identities.length - MAX_ROWS} more in Settings`;
      more.addEventListener('click', () => api.runtime.openOptionsPage());
      list.append(more);
    }

    /* The create form lives outside the list, so a long profile list can never push it out of reach. */
    const form = $('new-id');
    if (!form.dataset.bound) {
      const input = $('new-id-name');
      const add = form.querySelector('button');
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const name = input.value.trim();
        if (!name) return;
        add.disabled = true;
        try {
          const created = await send(M.CREATE, { name });
          input.value = '';
          await load();
          flash(`Created ${created.name}`);
        } catch (error) {
          flash(String(error.message || error));
        } finally {
          add.disabled = false;
        }
      });
      form.dataset.bound = '1';
    }
  }

  function setExpanded(open) {
    $('id-list').hidden = !open;
    $('new-id').hidden = !open;
    /* Choosing a profile hides the report panels instead of stretching the popup past the window. */
    if (open) document.documentElement.dataset.mode = 'switching';
    else delete document.documentElement.dataset.mode;
    $('id-current').setAttribute('aria-expanded', open ? 'true' : 'false');
    const expand = $('expand');
    expand.setAttribute('aria-expanded', open ? 'true' : 'false');
    expand.textContent = open ? 'Close' : 'Switch';
    if (open && state) paintIdentityList();
  }

  async function refreshStats() {
    if (!browserTab || !browserTab.id) {
      paintHero(0, true);
      paintStopped([], 0);
      return;
    }
    try {
      const stats = await send(M.STATS, { tabId: browserTab.id });
      paintHero(stats.count || 0, stats.supported !== false);
      paintStopped(stats.top || [], stats.count || 0);
    } catch (_) {
      paintHero(0, false);
      paintStopped([], 0);
    }
  }

  async function load() {
    state = await send(M.STATE);
    applyTheme(state.settings.theme);

    const [tab] = await api.tabs.query({ active: true, lastFocusedWindow: true });
    browserTab = tab || null;
    host = browserTab && browserTab.url ? hostOf(browserTab.url) : '';

    paintSite();
    paintPause();
    paintProtection();
    paintIdentity();
    await refreshStats();
    if (!$('id-list').hidden) paintIdentityList();
  }

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      await load();
    } catch (error) {
      /* Nothing in the popup works without the background: no state, no counts, no switches. Say
         what happened and what to do, instead of a three-second flash over an empty shell. */
      $('dead').hidden = false;
      for (const id of ['hero', 'stopped', 'pause-card', 'id-picker', 'protection-row']) {
        const node = $(id);
        if (node) node.hidden = true;
      }
      $('dead-options').addEventListener('click', () => api.runtime.openOptionsPage());
      flash(String(error.message || error));
      return;
    }

    $('open-options').addEventListener('click', () => api.runtime.openOptionsPage());
    $('advanced').addEventListener('click', () => api.runtime.openOptionsPage());

    $('theme').addEventListener('click', async () => {
      const current = (state && state.settings.theme) || 'dark';
      const next = THEME_ORDER[(THEME_ORDER.indexOf(current) + 1) % THEME_ORDER.length];
      applyTheme(next);
      try {
        await send(M.TOGGLE, { key: 'theme', value: next });
        if (state) state.settings.theme = next;
        flash(THEME_TITLE[next]);
      } catch (error) {
        flash(String(error.message || error));
      }
    });

    $('pause-chips').addEventListener('click', async (event) => {
      const button = event.target.closest('.chip-btn');
      if (!button || button.disabled) return;
      if (!host) return flash('No site to pause');
      const minutes = Number(button.dataset.minutes) || 0;
      for (const chip of document.querySelectorAll('.chip-btn')) chip.disabled = true;
      try {
        const result = await send(M.PAUSE, { host, minutes });
        state.pauses = result.pauses;
        paintPause();
        paintProtection();
        flash(minutes ? `Paused for ${minutes} min` : 'Paused until restart');
      } catch (error) {
        flash(String(error.message || error));
        paintPause();
      }
    });

    $('resume').addEventListener('click', async () => {
      if (!host) return;
      try {
        const result = await send(M.RESUME, { host });
        state.pauses = result.pauses;
        paintPause();
        paintProtection();
        flash('Protection resumed');
        await refreshStats();
      } catch (error) {
        flash(String(error.message || error));
      }
    });

    $('site-toggle').addEventListener('change', async (event) => {
      if (!host) return;
      const enable = event.target.checked;
      try {
        const list = enable
          ? await send(M.ALLOW_REMOVE, { domain: host })
          : await send(M.ALLOW_ADD, { domain: host });
        state.allowlist = list;
        paintProtection();
        flash(enable ? 'Protection on here' : 'Allowed here');
        await refreshStats();
      } catch (error) {
        flash(String(error.message || error));
        paintProtection();
      }
    });

    const toggleList = () => setExpanded($('id-list').hidden);
    $('expand').addEventListener('click', toggleList);
    $('id-current').addEventListener('click', toggleList);

    /* "Block an element": hand the page into picker mode, then get out of the way
       so the user can click. Esc in the page cancels. */
    $('pick').addEventListener('click', async () => {
      if (!browserTab || !browserTab.id || !host) return flash('No page to pick from');
      try {
        await api.tabs.sendMessage(browserTab.id, { type: 'va:start-picker' });
        window.close();
      } catch (_) {
        flash('This page cannot be edited');
      }
    });

    /* Keep the pause countdown honest while the popup is open. */
    ticker = setInterval(() => {
      if (pausedUntil() !== null) paintPause();
    }, 20000);
    window.addEventListener('unload', () => clearInterval(ticker));
  });
  hydrateGlyphs();

})();
