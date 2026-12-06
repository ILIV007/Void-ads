/* Remote filter-list refresh.

   Trust model, stated plainly:
   - The artifact is DATA, never code: a JSON array of declarative rule objects.
   - It is validated against a strict schema; unknown condition keys, unknown
     action types and oversized patterns reject the whole payload (all or none).
   - Its sha256 must match the pinned hash from src/shared/updates.js. A mismatch
     rejects it. When no pin is set, the artifact is staged for the user to
     accept explicitly, and the preview lists the domains it would add.
   - Rules land in the dynamic ruleset inside a reserved id range, so they can
     always be removed again without touching the static ruleset or the allowlist.

   Nothing here can execute anything. The worst a hostile artifact can do is
   block domains, which the preview shows before it is applied. */
(function () {
  const { api, getState } = globalThis.VoidApi;
  const DEFAULTS = globalThis.VoidUpdates || { schema: 1, maxRules: 3000, endpoint: '', pin: '' };

  const R = globalThis.VoidRanges || { REMOTE_BASE: 30000, REMOTE_SPAN: 2000 };
  const REMOTE_BASE = R.REMOTE_BASE;
  const REMOTE_SPAN = R.REMOTE_SPAN;
  const FETCH_TIMEOUT = 20000;
  const MAX_PATTERN = 2048;

  const ACTION_TYPES = new Set(['block', 'allow']);
  const CONDITION_KEYS = new Set([
    'urlFilter', 'regexFilter', 'isUrlFilterCaseSensitive', 'resourceTypes',
    'excludedResourceTypes', 'requestDomains', 'excludedRequestDomains',
    'initiatorDomains', 'excludedInitiatorDomains', 'domainType',
    'requestMethods', 'excludedRequestMethods'
  ]);
  const RESOURCE_TYPES = new Set([
    'main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object',
    'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket', 'other'
  ]);

  const isDomainList = (value) =>
    Array.isArray(value) && value.length > 0 &&
    value.every((entry) => typeof entry === 'string' && /^[a-z0-9.*_-]{1,253}$/i.test(entry));

  /* Returns an error string, or null when the rule is acceptable. */
  function validateRule(rule, index) {
    const where = `rule ${index}`;
    if (!rule || typeof rule !== 'object') return `${where}: not an object`;
    if (!rule.action || !ACTION_TYPES.has(rule.action.type)) return `${where}: action must be block or allow`;
    const condition = rule.condition;
    if (!condition || typeof condition !== 'object') return `${where}: missing condition`;

    for (const key of Object.keys(condition)) {
      if (!CONDITION_KEYS.has(key)) return `${where}: unsupported condition key ${key}`;
    }
    if (!condition.urlFilter && !condition.regexFilter) return `${where}: needs urlFilter or regexFilter`;
    if (condition.urlFilter && (typeof condition.urlFilter !== 'string' || condition.urlFilter.length > MAX_PATTERN)) {
      return `${where}: urlFilter invalid or too long`;
    }
    if (condition.regexFilter && (typeof condition.regexFilter !== 'string' || condition.regexFilter.length > MAX_PATTERN)) {
      return `${where}: regexFilter invalid or too long`;
    }
    if (condition.resourceTypes && !condition.resourceTypes.every((t) => RESOURCE_TYPES.has(t))) {
      return `${where}: unknown resource type`;
    }
    for (const key of ['requestDomains', 'excludedRequestDomains', 'initiatorDomains', 'excludedInitiatorDomains']) {
      if (condition[key] !== undefined && !isDomainList(condition[key])) return `${where}: bad domain list ${key}`;
    }
    if (condition.domainType !== undefined && !['firstParty', 'thirdParty'].includes(condition.domainType)) {
      return `${where}: bad domainType`;
    }
    const priority = rule.priority === undefined ? 1 : rule.priority;
    if (!Number.isInteger(priority) || priority < 1 || priority > 10) return `${where}: priority out of range`;
    return null;
  }

  function validateArtifact(artifact, maxRules) {
    if (!artifact || typeof artifact !== 'object') return { error: 'artifact is not an object' };
    if (artifact.schema !== DEFAULTS.schema) return { error: `schema ${artifact.schema} is not ${DEFAULTS.schema}` };
    if (artifact.kind && artifact.kind !== 'void-ads-filter-delta') return { error: 'wrong artifact kind' };
    if (!Array.isArray(artifact.rules)) return { error: 'rules is not an array' };
    if (!artifact.rules.length) return { error: 'artifact has no rules' };
    if (artifact.rules.length > maxRules) return { error: `${artifact.rules.length} rules exceeds the ${maxRules} cap` };
    for (let i = 0; i < artifact.rules.length; i++) {
      const error = validateRule(artifact.rules[i], i);
      if (error) return { error };
    }
    if (artifact.cosmetics !== undefined && !Array.isArray(artifact.cosmetics)) return { error: 'cosmetics is not an array' };
    return { error: null };
  }

  /* Ids are assigned locally, so a hostile artifact cannot collide with the
     static ruleset or the allowlist by picking its own numbers. */
  function toDynamicRules(rules) {
    return rules.map((rule, index) => ({
      id: REMOTE_BASE + index,
      priority: rule.priority === undefined ? 1 : rule.priority,
      action: { type: rule.action.type },
      condition: rule.condition
    }));
  }

  async function settings() {
    const stored = await api.storage.local.get(['updates']);
    return Object.assign({}, DEFAULTS, stored.updates || {});
  }

  async function sha256Hex(text) {
    const bytes = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function remoteRuleIds() {
    const existing = await api.declarativeNetRequest.getDynamicRules();
    return existing
      .filter((rule) => rule.id >= REMOTE_BASE && rule.id < REMOTE_BASE + REMOTE_SPAN)
      .map((rule) => rule.id);
  }

  async function clear() {
    const removeRuleIds = await remoteRuleIds();
    if (removeRuleIds.length) {
      await api.declarativeNetRequest.updateDynamicRules({ removeRuleIds });
    }
    await api.storage.local.remove(['remoteList']);
    return removeRuleIds.length;
  }

  async function fetchArtifact(endpoint) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
    try {
      const response = await fetch(endpoint, {
        signal: controller.signal,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error'
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } finally {
      clearTimeout(timer);
    }
  }

  async function previewDomains(rules) {
    const domains = [];
    for (const rule of rules) {
      const filter = rule.condition.urlFilter || '';
      const match = /^\|\|([a-z0-9.*_-]+)/i.exec(filter);
      if (match && !domains.includes(match[1])) domains.push(match[1]);
      if (domains.length >= 20) break;
    }
    return domains;
  }

  /* https only, with one exception: a loopback host, so the refresh path can be
     exercised without certificates. Nothing else over plain http is accepted. */
  function endpointAllowed(value) {
    let url;
    try { url = new URL(value); } catch (_) { return false; }
    if (url.protocol === 'https:') return true;
    if (url.protocol !== 'http:') return false;
    return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  }

  /* check(): fetch, verify, validate. Applies only when the pin matches;
     otherwise stages the artifact and returns a preview for explicit consent. */
  async function check(overrides) {
    const config = Object.assign({}, await settings(), overrides || {});
    const endpoint = String(config.endpoint || '').trim();
    if (!endpoint) return { ok: false, reason: 'no endpoint configured' };
    if (!endpointAllowed(endpoint)) return { ok: false, reason: 'endpoint must be https (loopback may use http)' };

    let text;
    try {
      text = await fetchArtifact(endpoint);
    } catch (error) {
      return { ok: false, reason: `fetch failed: ${error.message}` };
    }

    const hash = await sha256Hex(text);
    const pin = String(config.pin || '').trim().toLowerCase();
    if (pin && hash !== pin) {
      return { ok: false, reason: 'checksum mismatch', expected: pin, actual: hash };
    }

    let artifact;
    try {
      artifact = JSON.parse(text);
    } catch (_) {
      return { ok: false, reason: 'artifact is not valid JSON' };
    }

    const maxRules = Math.min(Number(config.maxRules) || DEFAULTS.maxRules, REMOTE_SPAN);
    const verdict = validateArtifact(artifact, maxRules);
    if (verdict.error) return { ok: false, reason: verdict.error };

    const domains = await previewDomains(artifact.rules);
    const summary = {
      hash,
      count: artifact.rules.length,
      generatedAt: artifact.generatedAt || null,
      endpoint,
      domains
    };

    if (!pin) {
      await api.storage.local.set({
        stagedRemote: Object.assign({}, summary, { text })
      });
      return Object.assign({ ok: true, applied: false, staged: true }, summary);
    }

    const applied = await apply(artifact, summary);
    return Object.assign({ ok: true, applied: true, staged: false }, applied);
  }

  async function apply(artifact, summary) {
    const removeRuleIds = await remoteRuleIds();
    const addRules = toDynamicRules(artifact.rules);

    if (api.declarativeNetRequest.getAvailableDynamicRuleCount) {
      const available = await api.declarativeNetRequest.getAvailableDynamicRuleCount();
      if (addRules.length > available + removeRuleIds.length) {
        return { ok: false, reason: `needs ${addRules.length} dynamic rules, ${available} available` };
      }
    }

    await api.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });

    const record = {
      hash: summary.hash,
      count: addRules.length,
      generatedAt: summary.generatedAt || null,
      endpoint: summary.endpoint,
      domains: summary.domains,
      appliedAt: Date.now()
    };
    await api.storage.local.set({ remoteList: record });
    await api.storage.local.remove(['stagedRemote']);
    return record;
  }

  /* Accepts whatever check() staged, after the user saw the preview. */
  async function applyStaged() {
    const stored = await api.storage.local.get(['stagedRemote']);
    const staged = stored.stagedRemote;
    if (!staged || !staged.text) return { ok: false, reason: 'nothing staged' };

    let artifact;
    try {
      artifact = JSON.parse(staged.text);
    } catch (_) {
      await api.storage.local.remove(['stagedRemote']);
      return { ok: false, reason: 'staged artifact is not valid JSON' };
    }

    const config = await settings();
    const maxRules = Math.min(Number(config.maxRules) || DEFAULTS.maxRules, REMOTE_SPAN);
    const verdict = validateArtifact(artifact, maxRules);
    if (verdict.error) {
      await api.storage.local.remove(['stagedRemote']);
      return { ok: false, reason: verdict.error };
    }

    const hash = await sha256Hex(staged.text);
    if (hash !== staged.hash) {
      await api.storage.local.remove(['stagedRemote']);
      return { ok: false, reason: 'staged artifact changed after preview' };
    }

    return Object.assign({ ok: true }, await apply(artifact, staged));
  }

  async function status() {
    const config = await settings();
    const stored = await api.storage.local.get(['remoteList', 'stagedRemote']);
    const ids = await remoteRuleIds();
    return {
      enabled: !!config.endpoint,
      endpoint: config.endpoint || '',
      pinned: !!config.pin,
      applied: stored.remoteList || null,
      staged: stored.stagedRemote
        ? { hash: stored.stagedRemote.hash, count: stored.stagedRemote.count, domains: stored.stagedRemote.domains || [] }
        : null,
      activeRules: ids.length
    };
  }

  globalThis.VoidUpdater = { check, applyStaged, clear, status, validateArtifact };
})();
