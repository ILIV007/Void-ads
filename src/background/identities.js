/* Identity layer.
   Firefox: real containers (contextualIdentities) — non-destructive, a tab per identity.
   Chromium and Firefox for Android: cookie-jar swap — capture, clear, restore.
   The jar is the only isolation the extension surface allows there. */
(function () {
  const { api, hasContainers, getState, setState, uid } = globalThis.VoidApi;
  const FIELDS = ['name', 'value', 'domain', 'path', 'secure', 'httpOnly', 'sameSite', 'expirationDate', 'hostOnly', 'storeId', 'partitionKey'];
  /* Monochrome by design: an identity is told apart by weight, not by hue. Old
     keys are kept so existing profiles keep their swatch after an update. */
  const COLORS = {
    toolbar: '#A3A3A3', ink: '#FFFFFF', ash: '#E5E5E5', mist: '#D4D4D4',
    slate: '#8A8A8A', graphite: '#737373', steel: '#5C5C5C', coal: '#474747',
    blue: '#D4D4D4', turquoise: '#E5E5E5', green: '#BFBFBF', yellow: '#FFFFFF',
    orange: '#8A8A8A', red: '#5C5C5C', pink: '#E5E5E5', purple: '#737373'
  };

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

  /* The toolbar icon carries no text: the active identity is read in the popup,
     and the icon itself is reserved for the on/off state of protection. */
  async function badge() {
    try { await api.action.setBadgeText({ text: '' }); } catch (_) { /* no action api */ }
  }

  /* The glyph is a name from the drawn set (src/shared/glyphs.js). An old or imported
     profile without one falls back to "person" in the UI, not here. */
  const ICONS = ['person', 'briefcase', 'shopping-bag', 'globe', 'gamepad', 'flask', 'frame', 'shield'];
  const iconOr = (key) => (ICONS.includes(key) ? key : 'person');

  /* Two identities called "Main" are impossible to tell apart in the popup list and in the
     delete confirmation, so a clash gets a numeric suffix instead of a second "Main". */
  function uniqueName(identities, wanted, excludeId) {
    const base = String(wanted || '').trim().slice(0, 24) || 'Identity';
    const taken = new Set(identities
      .filter((i) => i.id !== excludeId)
      .map((i) => String(i.name || '').trim().toLowerCase()));
    if (!taken.has(base.toLowerCase())) return base;
    for (let n = 2; n < 100; n++) {
      const candidate = `${base.slice(0, 24 - String(n).length - 1)} ${n}`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
    return base;
  }

  async function createIdentity(name, colorKey, iconKey) {
    const st = await getState();
    const clean = uniqueName(st.identities, name || `Identity ${st.identities.length + 1}`);
    const color = COLORS[colorKey] ? colorKey : 'toolbar';
    const identity = {
      id: uid(), name: clean, color, colorHex: COLORS[color], icon: iconOr(iconKey),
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

  /* Every entry point that reads or writes the live cookie jar runs through this queue in call order.
     Two fast switches used to interleave captureJar/applyJar/setState, so one of them restored from a
     stale snapshot and the cookies of the identity you just left landed under the one you picked. */
  let jarQueue = Promise.resolve();
  function serialised(task) {
    const run = jarQueue.then(task, task);
    /* Keep the chain alive after a rejection so the next caller still gets its turn. */
    jarQueue = run.then(() => {}, () => {});
    return run;
  }

  async function switchToUnlocked(id, opts) {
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

  function switchTo(id, opts) {
    return serialised(() => switchToUnlocked(id, opts));
  }

  async function saveActiveJarUnlocked() {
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

  function saveActiveJar() {
    return serialised(() => saveActiveJarUnlocked());
  }

  async function renameIdentity(id, name) {
    const st = await getState();
    const identity = st.identities.find((i) => i.id === id);
    if (!identity) return null;
    identity.name = uniqueName(st.identities, String(name || identity.name).trim().slice(0, 24) || identity.name, id);
    if (identity.containerId && hasContainers) {
      try { await api.contextualIdentities.update(identity.containerId, { name: identity.name }); } catch (_) {}
    }
    await setState({ identities: st.identities });
    await badge();
    return identity;
  }

  async function setIcon(id, iconKey) {
    const st = await getState();
    const identity = st.identities.find((x) => x.id === id);
    if (!identity) return null;
    identity.icon = iconOr(iconKey);
    await setState({ identities: st.identities });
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
    createIdentity, switchTo, saveActiveJar,
    renameIdentity, setIcon, deleteIdentity, nextIdentity, badge, captureJar, applyJar
  };
})();
