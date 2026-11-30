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

  let state = null;

  function renderIdentities() {
    const body = $('identity-rows');
    body.textContent = '';
    for (const identity of state.identities) {
      const tr = document.createElement('tr');

      const nameTd = document.createElement('td');
      const input = document.createElement('input');
      input.type = 'text';
      input.value = identity.name;
      input.maxLength = 24;
      input.style.cssText = 'width:100%;background:transparent;border:0;padding:2px 0;font-weight:600';
      input.addEventListener('change', async () => {
        await send(M.RENAME, { id: identity.id, name: input.value });
        await load();
      });
      nameTd.append(input);

      const modeTd = document.createElement('td');
      modeTd.textContent = state.mode === 'container'
        ? (identity.containerId ? 'container' : 'container (pending)')
        : 'cookie jar';

      const savedTd = document.createElement('td');
      savedTd.textContent = state.mode === 'container' ? '—' : String(identity.cookies || 0);

      const switchTd = document.createElement('td');
      switchTd.textContent = String(identity.switches || 0);

      const actions = document.createElement('td');
      actions.style.textAlign = 'right';
      const use = document.createElement('button');
      use.className = 'ghost';
      use.textContent = identity.id === state.activeIdentityId ? 'active' : 'use';
      use.disabled = identity.id === state.activeIdentityId;
      use.addEventListener('click', async () => {
        await send(M.SWITCH, { id: identity.id });
        await load();
      });
      const del = document.createElement('button');
      del.className = 'ghost';
      del.textContent = 'delete';
      del.style.marginInlineStart = '6px';
      del.addEventListener('click', async () => {
        if (!confirm(`Delete "${identity.name}"?`)) return;
        await send(M.DELETE, { id: identity.id });
        await load();
      });
      actions.append(use, del);

      tr.append(nameTd, modeTd, savedTd, switchTd, actions);
      body.append(tr);
    }
  }

  function renderAllowlist() {
    const chips = $('allow-chips');
    chips.textContent = '';
    if (!state.allowlist.length) {
      const empty = document.createElement('span');
      empty.className = 'limits';
      empty.textContent = 'Nothing allowed yet.';
      chips.append(empty);
      return;
    }
    for (const domain of state.allowlist) {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.append(document.createTextNode(domain));
      const remove = document.createElement('button');
      remove.textContent = '×';
      remove.title = 'Remove';
      remove.addEventListener('click', async () => {
        await send(M.ALLOW_REMOVE, { domain });
        await load();
      });
      chip.append(remove);
      chips.append(chip);
    }
  }

  function renderUpdates(status) {
    const u = status || {};
    const note = $('update-note');
    const stagedBox = $('update-staged');
    if (!u.enabled) {
      note.textContent = 'Updates are off. Enter an endpoint to enable them.';
    } else if (u.applied) {
      const when = new Date(u.applied.appliedAt || Date.now()).toLocaleString();
      note.textContent = `Applied ${u.applied.count} rules from ${u.applied.endpoint} at ${when}. ` +
        `${u.activeRules} remote rules active.`;
    } else {
      note.textContent = `No remote list applied. ${u.activeRules} remote rules active.`;
    }

    stagedBox.textContent = '';
    if (!u.staged) { stagedBox.hidden = true; return; }
    stagedBox.hidden = false;
    const label = document.createElement('span');
    label.className = 'limits';
    label.textContent = `${u.staged.count} rules are waiting for your approval:`;
    const apply = document.createElement('button');
    apply.textContent = 'Apply';
    apply.addEventListener('click', async () => {
      const result = await send(M.UPDATE_APPLY);
      if (result && result.ok === false) { note.textContent = `Refused: ${result.reason}`; return; }
      await load();
    });
    const discard = document.createElement('button');
    discard.className = 'ghost';
    discard.textContent = 'Discard';
    discard.addEventListener('click', async () => {
      await send(M.UPDATE_CLEAR);
      await load();
    });
    stagedBox.append(label, apply, discard);
    for (const domain of u.staged.domains || []) {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.textContent = domain;
      stagedBox.append(chip);
    }
  }

  async function load() {
    state = await send(M.STATE);
    renderIdentities();
    renderAllowlist();
    const status = await send(M.STATUS);
    $('export-note').textContent = `Mode: ${state.mode}. Static ruleset ${status.blockAds ? 'on' : 'off'}, ${status.dynamicRuleCount} dynamic allow rules.`;
    const updates = await send(M.UPDATE_STATUS);
    if (document.activeElement !== $('update-endpoint')) $('update-endpoint').value = updates.endpoint || '';
    renderUpdates(updates);
  }

  document.addEventListener('DOMContentLoaded', async () => {
    await load();

    $('add-identity').addEventListener('click', async () => {
      const name = $('new-name').value.trim();
      if (!name) return;
      await send(M.CREATE, { name });
      $('new-name').value = '';
      await load();
    });

    $('add-allow').addEventListener('click', async () => {
      const domain = $('allow-domain').value.trim();
      if (!domain) return;
      await send(M.ALLOW_ADD, { domain });
      $('allow-domain').value = '';
      await load();
    });

    $('update-check').addEventListener('click', async () => {
      const endpoint = $('update-endpoint').value.trim();
      const pin = $('update-pin').value.trim();
      $('update-note').textContent = 'Checking…';
      const result = await send(M.UPDATE_CHECK, { endpoint, pin });
      if (result && result.ok === false) {
        $('update-note').textContent = `Refused: ${result.reason}`;
        return;
      }
      if (result && result.applied) {
        $('update-note').textContent = `Applied ${result.count} rules (sha256 verified).`;
      }
      await load();
    });

    $('export').addEventListener('click', async () => {
      const data = await api.storage.local.get(null);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `void-ads-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(link.href);
    });

    $('import').addEventListener('click', () => $('import-file').click());
    $('import-file').addEventListener('change', async (event) => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      const text = await file.text();
      const parsed = JSON.parse(text);
      await api.storage.local.set(parsed);
      await load();
    });
  });
})();
