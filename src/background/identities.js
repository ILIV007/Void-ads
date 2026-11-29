/* Identity layer.
   Firefox: real containers (contextualIdentities) — non-destructive, a tab per identity.
   Chrome: cookie-jar swap — the only isolation the extension surface allows.
   Borrowed from AdsPower Assistant: cookie read/write for profile switching. */
(function () {
  const { api, hasContainers, getState, setState, uid } = globalThis.VoidApi;
  const FIELDS = ['name', 'value', 'domain', 'path', 'secure', 'httpOnly', 'sameSite', 'expirationDate', 'hostOnly', 'storeId', 'partitionKey'];
  const COLORS = { toolbar: '#8E8E93', blue: '#3B82F6', turquoise: '#06B6D4', green: '#22C55E', yellow: '#EAB308', orange: '#F97316', red: '#EF4444', pink: '#EC4899', purple: '#A855F7' };

  const cookieUrl = (c) => `${c.secure ? 'https' : 'http'}://${String(c.domain || '').replace(/^\./, '')}${c.path || '/'}`;

  async function captureJar() {
    const list = await api.cookies.getAll({});
    return list.map((c) => {
      const o = {};
      for (const f of FIELDS) if (c[f] !== undefined) o[f] = c[f];
      return o;
    });
  }

  async function applyJar(jar, scope) {
    const wanted = new Set(jar.map((c) => c.domain));
    const clear = scope && scope.size ? scope : wanted;
    const current = await api.cookies.getAll({});
    let removed = 0;
    for (const c of current) {
      if (!clear.has(c.domain)) continue;
      /* Chrome takes ONE object. Passing (url, detail) silently throws and the
         whole clear step becomes a no-op, which leaks the previous identity. */
      const detail = { url: cookieUrl(c), name: c.name };
      if (c.storeId) detail.storeId = c.storeId;
      if (c.partitionKey) detail.partitionKey = c.partitionKey;
      try { await api.cookies.remove(detail); removed++; } catch (_) { /* host-only / partitioned mismatch */ }
    }
    const nowSeconds = Math.floor(Date.now() / 1000);
    let restored = 0, failed = 0, expired = 0;
    for (const c of jar) {
      /* Setting a cookie whose expirationDate is already past DELETES it. */
      if (c.expirationDate && c.expirationDate < nowSeconds) { expired++; continue; }
      const detail = { url: cookieUrl(c), name: c.name, value: c.value, path: c.path || '/', secure: !!c.secure, httpOnly: !!c.httpOnly };
      /* Omitting domain turns a .example.com cookie into a host-only one and
         silently loses every subdomain scope. */
      if (!c.hostOnly && c.domain) detail.domain = c.domain;
      if (c.expirationDate) detail.expirationDate = c.expirationDate;
      if (c.storeId) detail.storeId = c.storeId;
      if (c.partitionKey) detail.partitionKey = c.partitionKey;
      if (['no_restriction', 'lax', 'strict', 'unspecified'].includes(c.sameSite)) detail.sameSite = c.sameSite;
      try { await api.cookies.set(detail); restored++; } catch (_) { failed++; }
    }
    return { restored, failed, removed, expired };
  }

  async function ensureContainer(name) {
    if (!hasContainers) return null;
    const existing = await api.contextualIdentities.query({});
    const hit = existing.find((c) => c.name === name);
    if (hit) return hit.cookieStoreId;
    const created = await api.contextualIdentities.create({ name, color: 'toolbar', icon: 'circle' });
    return created.cookieStoreId;
  }

  async function badge() {
    const st = await getState();
    const active = st.identities.find((i) => i.id === st.activeIdentityId);
    const text = active ? active.name.trim().slice(0, 2).toUpperCase() : '';
    await api.action.setBadgeText({ text });
    if (active) await api.action.setBadgeBackgroundColor({ color: active.colorHex || '#2F2926' });
  }

  async function listIdentities() {
    const st = await getState();
    return { identities: st.identities, activeIdentityId: st.activeIdentityId, canContainers: hasContainers };
  }

  async function createIdentity(name, colorKey) {
    const st = await getState();
    const clean = String(name || '').trim().slice(0, 24) || `Identity ${st.identities.length + 1}`;
    const color = COLORS[colorKey] ? colorKey : 'toolbar';
    const identity = {
      id: uid(), name: clean, color, colorHex: COLORS[color],
      containerId: null, jar: [], createdAt: Date.now(), stats: { switches: 0 }
    };
    if (hasContainers && st.settings.useContainers) identity.containerId = await ensureContainer(clean);
    const identities = [...st.identities, identity];
    await setState({ identities, activeIdentityId: st.activeIdentityId || identity.id });
    await badge();
    return identity;
  }

  /* Every domain any identity has ever stored. Switching clears these and restores
     the target jar, so identity A's cookies cannot survive into identity B. Sites that
     no identity has touched are left alone. */
  function jarScope(identities) {
    const scope = new Set();
    for (const identity of identities) {
      for (const cookie of identity.jar || []) if (cookie.domain) scope.add(cookie.domain);
    }
    return scope;
  }

  async function switchTo(id, opts) {
    const st = await getState();
    const idx = st.identities.findIndex((i) => i.id === id);
    if (idx < 0) throw new Error('unknown identity');
    const target = st.identities[idx];
    const previous = st.identities.find((i) => i.id === st.activeIdentityId);

    if (hasContainers && st.settings.useContainers) {
      const storeId = target.containerId || await ensureContainer(target.name);
      target.containerId = storeId;
      target.stats = target.stats || { switches: 0 };
      target.stats.switches++;
      target.lastUsedAt = Date.now();
      st.identities[idx] = target;
      await setState({ identities: st.identities, activeIdentityId: id });
      await badge();
      const url = (opts && opts.url) || 'about:blank';
      try { await api.tabs.create({ url, cookieStoreId: storeId }); }
      catch (_) { await api.tabs.create({ url }); }
      return { mode: 'container', identity: target.name };
    }

    if (previous) {
      previous.jar = await captureJar();
      const pIdx = st.identities.findIndex((i) => i.id === previous.id);
      if (pIdx >= 0) st.identities[pIdx] = previous;
    }
    const result = await applyJar(target.jar || [], jarScope(st.identities));
    target.stats = target.stats || { switches: 0 };
    target.stats.switches++;
    target.lastUsedAt = Date.now();
    st.identities[idx] = target;
    await setState({ identities: st.identities, activeIdentityId: id });
    await badge();
    return { mode: 'cookiejar', identity: target.name, ...result };
  }

  async function saveActiveJar() {
    const st = await getState();
    const idx = st.identities.findIndex((i) => i.id === st.activeIdentityId);
    if (idx < 0 || (hasContainers && st.settings.useContainers)) return null;
    const jar = await captureJar();
    /* Never overwrite a good snapshot with an empty browser. */
    if (!jar.length && (st.identities[idx].jar || []).length) return 0;
    st.identities[idx].jar = jar;
    st.identities[idx].savedAt = Date.now();
    await setState({ identities: st.identities });
    return st.identities[idx].jar.length;
  }

  async function renameIdentity(id, name) {
    const st = await getState();
    const identity = st.identities.find((i) => i.id === id);
    if (!identity) return null;
    identity.name = String(name || identity.name).trim().slice(0, 24) || identity.name;
    if (identity.containerId && hasContainers) {
      try { await api.contextualIdentities.update(identity.containerId, { name: identity.name }); } catch (_) {}
    }
    await setState({ identities: st.identities });
    await badge();
    return identity;
  }

  async function deleteIdentity(id) {
    const st = await getState();
    const identity = st.identities.find((i) => i.id === id);
    if (!identity) return null;
    if (identity.containerId && hasContainers) {
      try { await api.contextualIdentities.remove(identity.containerId); } catch (_) {}
    }
    const identities = st.identities.filter((i) => i.id !== id);
    const activeIdentityId = st.activeIdentityId === id ? (identities[0] ? identities[0].id : null) : st.activeIdentityId;
    await setState({ identities, activeIdentityId });
    await badge();
    return { removed: id };
  }

  async function nextIdentity() {
    const st = await getState();
    if (st.identities.length < 2) return null;
    const i = st.identities.findIndex((x) => x.id === st.activeIdentityId);
    const next = st.identities[(i + 1) % st.identities.length];
    return switchTo(next.id, {});
  }

  globalThis.VoidIdentity = {
    listIdentities, createIdentity, switchTo, saveActiveJar,
    renameIdentity, deleteIdentity, nextIdentity, badge, captureJar, applyJar
  };
})();
