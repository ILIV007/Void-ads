(function () {
  const { api } = globalThis.VoidApi;
  const M = globalThis.VoidMsg;
  const $ = (id) => document.getElementById(id);

  const send = async (type, payload) => {
    const reply = await api.runtime.sendMessage({ type, payload: payload || {} });
    if (!reply) throw new Error('no reply from the background worker');
    if (!reply.ok) throw new Error(reply.error || 'request failed');
    return reply.data;
  };

  const note = (text) => { $('import-note').textContent = text || ''; };
  const initial = (name) => (String(name || '?').trim()[0] || '?').toUpperCase();

  let state = null;

  /* Theme lives in settings, so the settings page is the honest place to change
     it. Dark is the default and the popup's button writes the same key. */
  const THEMES = ['dark', 'light', 'system'];

  function applyTheme(mode) {
    const theme = THEMES.includes(mode) ? mode : 'dark';
    document.documentElement.dataset.theme = theme;
    for (const button of document.querySelectorAll('#theme-group button')) {
      const on = button.dataset.themeValue === theme;
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function renderToggles() {
    const settings = state.settings;
    $('toggle-block').checked = !!settings.blockAds;
    $('toggle-cosmetic').checked = !!settings.cosmetic;
    $('toggle-autoconsent').checked = !!settings.autoconsent;
    $('toggle-scriptlets').checked = !!settings.scriptlets;
    $('toggle-bridge').checked = !!settings.bridge;
    $('protection-hint').textContent = settings.blockAds ? 'active' : 'paused everywhere';
    document.documentElement.dataset.protection = settings.blockAds ? 'on' : 'off';
    if (state.canContainers) {
      $('row-containers').hidden = false;
      $('toggle-containers').checked = !!settings.useContainers;
    }
    $('mode-hint').textContent = state.mode === 'container'
      ? 'Firefox containers · non-destructive'
      : 'Chrome · cookie-jar swapping';
  }


  /* One pass for icons written as markup: <span class="glyph" data-glyph="frame">. */
  function hydrateGlyphs(root) {
    if (!globalThis.VoidGlyphs) return;
    for (const node of (root || document).querySelectorAll('[data-glyph]')) {
      const name = node.getAttribute('data-glyph');
      if (name && globalThis.VoidGlyphs.has(name)) node.innerHTML = globalThis.VoidGlyphs.html(name);
    }
  }

  function renderIdentities() {
    const body = $('identity-rows');
    body.textContent = '';

    if (!state.identities.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.className = 'note';
      td.textContent = 'No identities yet.';
      tr.append(td);
      body.append(tr);
      return;
    }

    for (const identity of state.identities) {
      const tr = document.createElement('tr');
      const isActive = identity.id === state.activeIdentityId;

      /* One row per identity: a glyph square that opens the native picker, then the name.
         The select is transparent and covers the square, so the visible control is the drawing
         while the menu stays a native, keyboard-usable list. */
      const nameCell = document.createElement('td');
      nameCell.className = 'who';
      const inner = document.createElement('div');
      inner.className = 'who-inner';

      const pick = document.createElement('span');
      pick.className = 'icon-pick';
      const mark = document.createElement('span');
      mark.className = 'glyph';
      mark.setAttribute('data-glyph', identity.icon || 'person');
      mark.setAttribute('aria-hidden', 'true');

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'name-input';
      input.value = identity.name;
      input.maxLength = 24;
      input.setAttribute('aria-label', `Name for ${identity.name}`);
      input.addEventListener('change', async () => {
        const name = input.value.trim();
        if (!name) { input.value = identity.name; return; }
        try { await send(M.RENAME, { id: identity.id, name }); await load(); }
        catch (error) { note(String(error.message || error)); input.value = identity.name; }
      });

      const icon = document.createElement('select');
      icon.className = 'icon-select';
      icon.setAttribute('aria-label', `Icon for ${identity.name}`);
      for (const name of (globalThis.VoidGlyphs ? globalThis.VoidGlyphs.names : ['person'])) {
        const option = document.createElement('option');
        option.value = name;
        option.textContent = name.replace('-', ' ');
        if ((identity.icon || 'person') === name) option.selected = true;
        icon.append(option);
      }
      icon.addEventListener('change', async () => {
        mark.setAttribute('data-glyph', icon.value);
        hydrateGlyphs(pick);
        try { await send(M.SET_ICON, { id: identity.id, icon: icon.value }); await load(); }
        catch (error) { note(String(error.message || error)); }
      });
      pick.append(mark, icon);

      inner.append(pick, input);
      nameCell.append(inner);
      hydrateGlyphs(nameCell);

      const modeCell = document.createElement('td');
      modeCell.className = 'mode';
      modeCell.textContent = state.mode === 'container'
        ? (identity.containerId ? 'container' : 'container (pending)')
        : 'cookie jar';

      const savedCell = document.createElement('td');
      savedCell.className = 'num';
      savedCell.textContent = state.mode === 'container' ? '—' : String(identity.cookies || 0);

      const switchCell = document.createElement('td');
      switchCell.className = 'num';
      switchCell.textContent = String(identity.switches || 0);

      const actionCell = document.createElement('td');
      actionCell.className = 'actions';
      const actions = document.createElement('div');
      actions.className = 'actions-inner';
      if (isActive) {
        const badge = document.createElement('span');
        badge.className = 'badge active';
        badge.textContent = 'active';
        actions.append(badge);
      } else {
        const use = document.createElement('button');
        use.className = 'ghost';
        use.textContent = 'Use';
        use.addEventListener('click', async () => {
          use.disabled = true;
          try { await send(M.SWITCH, { id: identity.id }); await load(); }
          catch (error) { note(String(error.message || error)); use.disabled = false; }
        });
        actions.append(use);
      }
      const remove = document.createElement('button');
      remove.className = 'ghost';
      remove.textContent = 'Delete';
      remove.addEventListener('click', async () => {
        if (!confirm(`Delete "${identity.name}"? Its saved cookies go with it.`)) return;
        await send(M.DELETE, { id: identity.id });
        await load();
      });
      actions.append(remove);
      actionCell.append(actions);

      tr.append(nameCell, modeCell, savedCell, switchCell, actionCell);
      body.append(tr);
    }
  }

  function renderAllowlist() {
    const chips = $('allow-chips');
    chips.textContent = '';
    if (!state.allowlist.length) {
      const empty = document.createElement('span');
      empty.className = 'note';
      empty.style.margin = '0';
      empty.textContent = 'No sites allowed.';
      chips.append(empty);
      return;
    }
    for (const domain of state.allowlist) {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.title = domain;
      /* Long hosts have to truncate inside the chip instead of pushing the card wider. */
      const label = document.createElement('span');
      label.className = 'chip-label';
      label.textContent = domain;
      chip.append(label);
      const remove = document.createElement('button');
      remove.textContent = '×';
      remove.title = `Remove ${domain}`;
      remove.setAttribute('aria-label', `Remove ${domain}`);
      remove.addEventListener('click', async () => {
        await send(M.ALLOW_REMOVE, { domain });
        await load();
      });
      chip.append(remove);
      chips.append(chip);
    }
  }

  function renderUpdates(updates, pulls) {
    const status = updates || {};
    $('update-hint').textContent = status.enabled ? `${status.activeRules} remote rules active` : 'off';

    if (document.activeElement !== $('update-endpoint')) {
      $('update-endpoint').value = status.endpoint || '';
    }

    const text = $('update-note');
    if (!status.enabled) {
      text.textContent = 'Updates are off. Nothing is fetched until you enter an endpoint.';
    } else if (status.applied) {
      const when = new Date(status.applied.appliedAt || Date.now()).toLocaleString();
      text.textContent = `Applied ${status.applied.count} rules from ${status.applied.endpoint} on ${when}.`;
    } else if (pulls) {
      text.textContent = pulls;
    } else {
      text.textContent = 'No remote list applied yet.';
    }
    if (pulls && status.enabled) text.textContent = pulls;

    const box = $('update-staged');
    box.textContent = '';
    if (!status.staged) { box.hidden = true; return; }
    box.hidden = false;

    const head = document.createElement('div');
    head.className = 'staged-head';

    const label = document.createElement('span');
    label.className = 'note';
    label.style.margin = '0';
    label.textContent = `${status.staged.count} rules are waiting for approval, no pin set.`;

    const apply = document.createElement('button');
    apply.textContent = 'Apply';
    apply.addEventListener('click', async () => {
      const result = await send(M.UPDATE_APPLY);
      if (result && result.ok === false) { text.textContent = `Refused: ${result.reason}`; return; }
      await load();
    });

    const discard = document.createElement('button');
    discard.className = 'ghost';
    discard.textContent = 'Discard';
    discard.addEventListener('click', async () => {
      await send(M.UPDATE_CLEAR);
      await load();
    });

    head.append(label, apply, discard);
    box.append(head);

    if ((status.staged.domains || []).length) {
      const chips = document.createElement('div');
      chips.className = 'chips';
      chips.style.marginTop = '0';
      for (const domain of status.staged.domains) {
        const chip = document.createElement('span');
        chip.className = 'chip';
        chip.textContent = domain;
        chips.append(chip);
      }
      box.append(chips);
    }
  }

  async function load(pulls) {
    state = await send(M.STATE);
    applyTheme(state.settings.theme);
    renderToggles();
    renderIdentities();
    renderAllowlist();

    const status = await send(M.STATUS);
    $('export-note').textContent =
      `${status.blockAds ? 'blocking on' : 'blocking off'} · ${status.dynamicRuleCount} dynamic rules`;

    const updates = await send(M.UPDATE_STATUS);
    renderUpdates(updates, pulls);
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const manifest = api.runtime.getManifest ? api.runtime.getManifest() : null;
    if (manifest && manifest.version) $('version').textContent = `v${manifest.version}`;

    try { await load(); } catch (error) { note(String(error.message || error)); }

    $('theme-group').addEventListener('click', async (event) => {
      const button = event.target.closest('button[data-theme-value]');
      if (!button) return;
      const theme = button.dataset.themeValue;
      applyTheme(theme);
      try {
        await send(M.TOGGLE, { key: 'theme', value: theme });
        if (state) state.settings.theme = theme;
        note('');
      } catch (error) { note(String(error.message || error)); }
    });

    const toggles = [
      ['toggle-block', 'blockAds'],
      ['toggle-cosmetic', 'cosmetic'],
      ['toggle-autoconsent', 'autoconsent'],
      ['toggle-scriptlets', 'scriptlets'],
      ['toggle-bridge', 'bridge'],
      ['toggle-containers', 'useContainers']
    ];
    for (const [id, key] of toggles) {
      $(id).addEventListener('change', async (event) => {
        try { await send(M.TOGGLE, { key, value: event.target.checked }); await load(); }
        catch (error) { note(String(error.message || error)); }
      });
    }

    $('add-identity').addEventListener('click', async () => {
      const name = $('new-name').value.trim();
      if (!name) return;
      try {
        await send(M.CREATE, { name });
        $('new-name').value = '';
        await load();
      } catch (error) { note(String(error.message || error)); }
    });

    $('add-allow').addEventListener('click', async () => {
      const domain = $('allow-domain').value.trim();
      if (!domain) return;
      $('allow-note').textContent = '';
      try {
        await send(M.ALLOW_ADD, { domain });
        $('allow-domain').value = '';
        await load();
      } catch (error) { $('allow-note').textContent = String(error.message || error); }
    });

    $('update-check').addEventListener('click', async () => {
      const endpoint = $('update-endpoint').value.trim();
      const pin = $('update-pin').value.trim();
      const button = $('update-check');
      button.disabled = true;
      $('update-note').textContent = 'Checking…';
      try {
        const result = await send(M.UPDATE_CHECK, { endpoint, pin });
        if (result && result.ok === false) {
          await load(`Refused: ${result.reason}`);
          return;
        }
        const message = result && result.applied
          ? `Applied ${result.count} rules. sha256 verified.`
          : `Staged ${result.count} rules. Review the domains, then apply.`;
        await load(message);
      } catch (error) {
        $('update-note').textContent = String(error.message || error);
      } finally {
        button.disabled = false;
      }
    });

    $('export').addEventListener('click', async () => {
      const data = await api.storage.local.get(null);
      delete data.stagedRemote;
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `void-ads-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(link.href);
      note('Backup saved. Staged updates are excluded.');
    });

    /* Two clicks, because this is the one irreversible control here. */
    let resetArmed = false;
    $('reset').addEventListener('click', async () => {
      if (!resetArmed) {
        resetArmed = true;
        $('reset').textContent = 'Click again to erase everything';
        $('reset').classList.add('armed');
        note('This deletes identities, cookie jars, the allowlist, hidden elements, pauses and the update endpoint. Export first if you want a copy.');
        setTimeout(() => {
          resetArmed = false;
          $('reset').textContent = 'Clear all data';
          $('reset').classList.remove('armed');
        }, 6000);
        return;
      }
      $('reset').disabled = true;
      try {
        const result = await api.runtime.sendMessage({ type: 'va:reset' });
        if (!result || result.ok === false) throw new Error((result && result.error) || 'refused');
        note('Everything cleared. Reloading…');
        setTimeout(() => location.reload(), 600);
      } catch (error) {
        note(`Clear failed: ${error.message}`);
        $('reset').disabled = false;
      }
    });

    $('import').addEventListener('click', () => $('import-file').click());
    $('import-file').addEventListener('change', async (event) => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        /* A backup is user-supplied input, so every key is type-checked before it
           reaches storage: a string where a list belongs used to break the popup
           on the next boot, with no error to explain why. */
        const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
        const isIdentity = (v) => isObject(v) && typeof v.id === 'string' && typeof v.name === 'string';
        const clean = {};
        const skipped = [];
        const keep = (key, ok, value) => { if (ok) clean[key] = value; else skipped.push(key); };

        if (Array.isArray(parsed.identities) && parsed.identities.every(isIdentity)) {
          keep('identities', parsed.identities.length > 0, parsed.identities);
        } else if ('identities' in parsed) skipped.push('identities');
        if (typeof parsed.activeIdentityId === 'string') keep('activeIdentityId', true, parsed.activeIdentityId);
        if (Array.isArray(parsed.allowlist) && parsed.allowlist.every((h) => typeof h === 'string')) {
          /* Same rule as blocker.addAllow (src/background/blocker.js, the regex next to the
             "Enter a host" throw), applied here because an imported backup skips that path:
             a bare word or a URL in the file would land in the list and match nothing. */
          const hosts = [...new Set(parsed.allowlist.map((h) => String(h).trim().toLowerCase()
            .replace(/^\*\./, '').replace(/^\./, '').replace(/^https?:\/\//, '')
            .split('/')[0]))].filter((h) => /^[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)+$/.test(h));
          if (hosts.length !== parsed.allowlist.length) skipped.push(`${parsed.allowlist.length - hosts.length} unmatched allowlist entries`);
          keep('allowlist', true, hosts);
        } else if ('allowlist' in parsed) skipped.push('allowlist');
        if (isObject(parsed.settings)) keep('settings', true, parsed.settings);
        else if ('settings' in parsed) skipped.push('settings');
        for (const key of ['scratch', 'hidden', 'consentedHosts', 'updates']) {
          if (isObject(parsed[key])) clean[key] = parsed[key];
          else if (key in parsed) skipped.push(key);
        }

        if (!Object.keys(clean).length) throw new Error('nothing recognisable in this file');
        /* An activeIdentityId that is not among the imported identities would leave the popup with
           nothing selected, so it is dropped rather than trusted. */
        if (clean.activeIdentityId && clean.identities
          && !clean.identities.some((i) => i.id === clean.activeIdentityId)) {
          delete clean.activeIdentityId;
          skipped.push('activeIdentityId (not in the file)');
        }
        await api.storage.local.set(clean);
        note(skipped.length
          ? `Imported. Skipped ${skipped.join(', ')} (wrong type). Reload the page for cosmetic changes.`
          : 'Imported. Reload the page for cosmetic changes.');
        await load();
      } catch (error) {
        note(`Import failed: ${error.message}`);
      } finally {
        event.target.value = '';
      }
    });
  });
  hydrateGlyphs();

})();
