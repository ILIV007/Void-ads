/* Node smoke test: exercises the identity + blocker logic against an in-memory
   Chrome-like API. Catches runtime errors without loading the extension. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');

const store = {};
const cookies = [];
const dynamicRules = [];
const matchedRules = [];
let enabledRulesets = [];
const calls = [];
const canary = { removes: [], sets: [] };

const cbify = (fn) => (...args) => {
  const cb = typeof args[args.length - 1] === 'function' ? args.pop() : null;
  const out = fn(...args);
  if (cb) cb(out);
  return out;
};

const chrome = {
  runtime: { lastError: undefined, onMessage: { addListener() {} } },
  storage: {
    local: {
      get: cbify((keys) => {
        if (keys == null) return { ...store };
        const list = Array.isArray(keys) ? keys : [keys];
        const out = {};
        for (const k of list) if (k in store) out[k] = store[k];
        return out;
      }),
      set: cbify((patch) => { Object.assign(store, patch); }),
      remove: cbify((keys) => {
        for (const key of (Array.isArray(keys) ? keys : [keys])) delete store[key];
      })
    }
  },
  cookies: {
    getAll: cbify(() => cookies.map((c) => ({ ...c }))),
    remove: cbify((details) => {
      /* Chrome's signature is a single object. The mock enforces it so a wrong
         call site fails here instead of silently passing and shipping. */
      if (!details || typeof details !== 'object') throw new Error('cookies.remove expects one object');
      canary.removes.push(details);
      const host = String(details.url || '').replace(/^https?:\/\//, '').split('/')[0];
      const i = cookies.findIndex((c) => c.name === details.name && (c.domain.replace(/^\./, '') === host || c.domain === details.domain));
      if (i >= 0) cookies.splice(i, 1);
      return { name: details.name };
    }),
    set: cbify((detail) => {
      if (!detail || typeof detail !== 'object' || !detail.url) throw new Error('cookies.set expects a detail object with url');
      if (detail.expirationDate && detail.expirationDate < Date.now() / 1000) {
        throw new Error('refusing to set an already-expired cookie');
      }
      canary.sets.push(detail);
      const host = new URL(detail.url).hostname;
      const domain = detail.domain || host;
      const existing = cookies.findIndex((c) => c.name === detail.name && c.domain === domain && c.path === detail.path);
      const row = { name: detail.name, value: detail.value, domain, path: detail.path, secure: detail.secure, httpOnly: detail.httpOnly, hostOnly: !detail.domain };
      if (existing >= 0) cookies[existing] = row; else cookies.push(row);
      return row;
    })
  },
  declarativeNetRequest: {
    updateEnabledRulesets: cbify((opt) => {
      if (opt.enableRulesetIds) enabledRulesets = [...new Set([...enabledRulesets, ...opt.enableRulesetIds])];
      if (opt.disableRulesetIds) enabledRulesets = enabledRulesets.filter((id) => !opt.disableRulesetIds.includes(id));
    }),
    getDynamicRules: cbify(() => dynamicRules.map((r) => ({ ...r }))),
    updateDynamicRules: cbify((opt) => {
      for (const id of opt.removeRuleIds || []) {
        const i = dynamicRules.findIndex((r) => r.id === id);
        if (i >= 0) dynamicRules.splice(i, 1);
      }
      for (const rule of opt.addRules || []) dynamicRules.push(rule);
    }),
    getMatchedRules: cbify((opt) => ({
      rulesMatchedInfo: matchedRules.filter((r) => r.tabId === opt.tabId)
    })),
    getAvailableDynamicRuleCount: cbify(() => 4000)
  },
  action: { setBadgeText: cbify((o) => calls.push(['badge', o])), setBadgeBackgroundColor: cbify(() => {}) },
  tabs: { create: cbify(() => ({ id: 1 })), query: cbify(() => [{ id: 1, url: 'https://example.com/x' }]) },
  scripting: { executeScript: cbify(() => [{ result: 'text' }]) },
  contextMenus: { removeAll: cbify(() => {}), create: cbify(() => {}) },
  alarms: { create: cbify(() => {}), onAlarm: { addListener() {} } },
  commands: { onCommand: { addListener() {} } }
};

/* Controllable fetch: the updater is the only consumer. */
let fetchBody = '';
let fetchStatus = 200;
const fetchMock = async () => ({ ok: fetchStatus === 200, status: fetchStatus, text: async () => fetchBody });

const sandbox = {
  chrome, console, URL, Math, Date, setTimeout, clearTimeout, Event: class {}, Promise,
  fetch: fetchMock, crypto: globalThis.crypto, TextEncoder, AbortController
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

for (const file of ['src/shared/api.js', 'src/shared/backup.js', 'src/shared/messages.js', 'src/shared/ranges.js', 'src/shared/updates.js', 'src/background/identities.js', 'src/background/blocker.js', 'src/background/tracker.js', 'src/background/updater.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), sandbox, { filename: file });
}

const assert = (name, cond, extra = '') => {
  const line = `${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`;
  console.log(line);
  if (!cond) process.exitCode = 1;
};

const run = async (label, fn) => {
  try { return await fn(); } catch (err) { console.log(`ERROR ${label}: ${err.message}`); process.exitCode = 1; return null; }
};

const { VoidApi, VoidIdentity, VoidBlocker, VoidTracker, VoidMsg, VoidUpdater, VoidBackup } = sandbox;

assert('new feature defaults are on',
  VoidApi.DEFAULTS.settings.autoconsent === true && VoidApi.DEFAULTS.settings.scriptlets === true);
assert('stats message type is registered', VoidMsg.STATS === 'va:stats');

await run('create A', () => VoidIdentity.createIdentity('Work', 'blue'));
await run('create B', () => VoidIdentity.createIdentity('Personal', 'green'));

/* Two profiles with the same label are impossible to tell apart in the popup list and in the
   delete confirmation, so the second one gets a suffix instead of a duplicate. */
const dupA = await run('create duplicate', () => VoidIdentity.createIdentity('work'));
assert('duplicate identity name is suffixed', dupA && dupA.name === 'work 2', dupA && dupA.name);
const renamed = await run('rename onto a taken name', () => VoidIdentity.renameIdentity(dupA.id, 'Work'));
assert('rename onto a taken name is suffixed too', renamed && /^Work \d+$/.test(renamed.name), renamed && renamed.name);
const named = await run('create unnamed', () => VoidIdentity.createIdentity(''));
assert('unnamed identity still gets a label', !!(named && named.name), named && named.name);
await run('drop the duplicates', async () => {
  await VoidIdentity.deleteIdentity(dupA.id);
  await VoidIdentity.deleteIdentity(named.id);
});

let st = await Promise.resolve(VoidApi.getState());
assert('two identities created', st.identities.length === 2, `got ${st.identities.length}`);
assert('first is active', st.activeIdentityId === st.identities[0].id);

cookies.push({ name: 'sid', value: 'work-1', domain: '.example.com', path: '/', secure: true, httpOnly: true });

const saved = await run('save jar', () => VoidIdentity.saveActiveJar());
assert('saveActiveJar captured 1 cookie', saved === 1, `got ${saved}`);

const other = st.identities[1].id;
const sw = await run('switch', () => VoidIdentity.switchTo(other, {}));
assert('switch used cookiejar mode', sw && sw.mode === 'cookiejar', JSON.stringify(sw));
assert('cookies cleared on switch', cookies.length === 0, `left ${cookies.length}`);
assert('previous jar stored', (await Promise.resolve(VoidApi.getState())).identities[0].jar.length === 1);

cookies.push({ name: 'sid', value: 'personal-1', domain: '.example.com', path: '/' });
const back = await run('switch back', () => VoidIdentity.switchTo(st.identities[0].id, {}));
assert('restored 1 cookie', back && back.restored === 1, JSON.stringify(back));
assert('restored value correct', cookies.some((c) => c.value === 'work-1'), JSON.stringify(cookies));

const on = await run('ruleset on', () => VoidBlocker.syncRuleset());
assert('ruleset enabled', on === true && enabledRulesets.includes('void-ads'));

await run('allow add', () => VoidBlocker.addAllow('news.example.com'));

/* Junk used to be stored verbatim: the chip appeared and did nothing. It has to be refused
   with a reason, and a URL has to be reduced to the host it names. */
let junkError = '';
try { await VoidBlocker.addAllow('not a domain'); } catch (err) { junkError = err.message; }
assert('junk allowlist entry is refused with a reason', /host like/.test(junkError), junkError);
const afterJunk = await Promise.resolve(VoidApi.getState());
assert('junk never reaches storage', !afterJunk.allowlist.includes('not a domain'), JSON.stringify(afterJunk.allowlist));
const fromUrl = await run('allow add url', () => VoidBlocker.addAllow('https://News.Example.com/some/path'));
assert('a pasted URL becomes its host', fromUrl.includes('news.example.com'), JSON.stringify(fromUrl));
assert('allowlist stays free of protocol and path', !fromUrl.some((d) => /[:/]/.test(d)), JSON.stringify(fromUrl));

const rules = dynamicRules.flatMap((r) => [
  ...(r.condition.requestDomains || []),
  ...(r.condition.initiatorDomains || [])
]);
assert('allow rule created for valid domain', rules.includes('news.example.com'), JSON.stringify(rules));
assert('invalid domain rejected', !rules.some((d) => d.includes(' ')), JSON.stringify(rules));

/* An allowlisted site must be left alone while browsing it, not only when a
   request targets its own domain. */
assert('allow rule also covers initiators', dynamicRules.some(
  (r) => (r.condition.initiatorDomains || []).includes('news.example.com')
), JSON.stringify(dynamicRules.map((r) => r.condition)));

const status = await run('status', () => VoidBlocker.status());
assert('status reports blockAds', status.blockAds === true);
assert('status counts dynamic rules', status.dynamicRuleCount === 2, `got ${status.dynamicRuleCount}`);

/* ---------- pause ---------- */
const paused = await run('pause 15', () => VoidBlocker.pauseFor('ads.example.com', 15));
assert('pause recorded', typeof paused['ads.example.com'] === 'number' && paused['ads.example.com'] > Date.now(), JSON.stringify(paused));

const pausedRules = await run('pause rules', async () => {
  await VoidBlocker.syncAllowlist();
  return VoidApi.api.declarativeNetRequest.getDynamicRules();
});
assert('pause emits allow rules for the paused host', pausedRules.some(
  (r) => (r.condition.initiatorDomains || []).includes('ads.example.com')
), 'no initiator rule for the paused host');
assert('dynamic ids stay inside the reserved range', pausedRules.every(
  (r) => r.id >= 40000 && r.id <= 48000
), 'dynamic id outside the reserved range');

const resumed = await run('resume', () => VoidBlocker.resume('ads.example.com'));
assert('resume clears the pause', resumed['ads.example.com'] === undefined, JSON.stringify(resumed));

const afterResume = await run('resume rules', async () => {
  await VoidBlocker.syncAllowlist();
  return VoidApi.api.declarativeNetRequest.getDynamicRules();
});
assert('resume removes the paused allow rules', !afterResume.some(
  (r) => (r.condition.initiatorDomains || []).includes('ads.example.com')
), JSON.stringify(afterResume.map((r) => r.condition)));

/* An expired pause must be pruned and must not keep the site allowlisted. */
await run('stale pause', () => VoidApi.api.storage.local.set({
  pauses: { 'stale.example.com': Date.now() - 1000 }
}));
const pruned = await run('prune', () => VoidBlocker.prunePauses());
assert('expired pause pruned', pruned['stale.example.com'] === undefined, JSON.stringify(pruned));

/* A session pause uses 0 for "until restart" and must survive pruning. */
await run('session pause', () => VoidBlocker.pauseFor('session.example.com', 0));
const keptSession = await run('prune session', () => VoidBlocker.prunePauses());
assert('session pause survives pruning', keptSession['session.example.com'] === 0, JSON.stringify(keptSession));

/* regression: `host in pauses` walks the prototype chain, so a host literally named
   "constructor" or "toString" read as paused and the icon claimed blocking was off. */
const protoPause = await run('prototype pause', () => VoidBlocker.resume('constructor'));
assert('a prototype key is not a pause', !Object.hasOwn(protoPause, 'constructor'), JSON.stringify(protoPause));
const protoAfter = await run('prototype resume', () => VoidBlocker.prunePauses());
assert('resuming a prototype key writes nothing', !Object.hasOwn(protoAfter, 'constructor'), JSON.stringify(protoAfter));

/* regression: the wrong cookies.remove signature (url, detail) made the clear step a
   silent no-op, which leaked identity A's cookies into identity B. */
assert('cookies.remove received an object', canary.removes.length > 0 && canary.removes.every((r) => r && typeof r === 'object' && r.url), `${canary.removes.length} calls`);

/* regression: domain cookies must keep subdomain scope on restore */
cookies.length = 0;
const applied = await run('apply domain jar', () => VoidIdentity.applyJar([
  { name: 'd', value: '1', domain: '.example.com', path: '/', secure: true, httpOnly: false, hostOnly: false }
]));
assert('domain cookie restored with its scope', cookies.some((c) => c.name === 'd' && c.domain === '.example.com' && c.hostOnly === false), JSON.stringify(cookies));
assert('set() carried the domain field', canary.sets.some((s) => s.name === 'd' && s.domain === '.example.com'));
assert('applyJar reports counts', applied && applied.restored === 1, JSON.stringify(applied));

/* regression: an expired cookie must be skipped, not restored (set() would delete) */
const expiredRun = await run('apply expired jar', () => VoidIdentity.applyJar([
  { name: 'e', value: '1', domain: 'example.com', path: '/', expirationDate: 1000 }
]));
assert('expired cookie skipped', expiredRun && expiredRun.expired === 1 && !cookies.some((c) => c.name === 'e'), JSON.stringify(expiredRun));

const rules_json = JSON.parse(fs.readFileSync(path.join(root, 'rules/void-ads.json'), 'utf8'));const ids = rules_json.map((r) => r.id);
assert('ruleset ids unique', new Set(ids).size === ids.length);
assert('ruleset ids start at 1 and contiguous', ids[0] === 1 && ids[ids.length - 1] === ids.length);
assert('ruleset under 30000 cap', rules_json.length < 30000, String(rules_json.length));
assert('every rule has a condition and action', rules_json.every((r) => r.action && r.condition));
assert('every rule is expressible', rules_json.every((r) =>
  r.action.type === 'allow' || r.condition.urlFilter || r.condition.regexFilter));
assert('allow rules outrank block rules',
  rules_json.filter((r) => r.action.type === 'allow').every((r) => r.priority >= 3));
assert('rule priority spread is sane',
  rules_json.every((r) => r.priority >= 1 && r.priority <= 4));

/* tracker stats: only static blocking rule ids count; dynamic allow rules must not */
matchedRules.push(
  { tabId: 1, rule: { ruleId: 12 }, requestUrl: 'https://doubleclick.net/a.gif' },
  { tabId: 1, rule: { ruleId: 44 }, requestUrl: 'https://criteo.com/b.js' },
  { tabId: 1, rule: { ruleId: 40000 }, requestUrl: 'https://allowed.example/x' },
  { tabId: 2, rule: { ruleId: 7 }, requestUrl: 'https://other.example/y' }
);
const stats = await run('tracker stats', () => VoidTracker.countForTab(1));
assert('stats counts only blocked rules', stats && stats.count === 2, JSON.stringify(stats));
assert('stats lists blocked domains', stats && stats.domains.includes('doubleclick.net'), JSON.stringify(stats && stats.domains));
const unsupported = await run('stats without tab', () => VoidTracker.countForTab(99));
assert('stats scopes to the requested tab', unsupported && unsupported.count === 0, JSON.stringify(unsupported));

/* ---- remote list refresh: data-only artifacts, schema-checked, pin-verified ---- */
const artifactPath = path.join(root, 'remote/void-ads-filters-s1.json');
if (fs.existsSync(artifactPath)) {
  const artifactText = fs.readFileSync(artifactPath, 'utf8');
  const artifact = JSON.parse(artifactText);
  const ENDPOINT = 'https://updates.example.com/void-ads-filters-s1.json';

  fetchBody = artifactText;
  fetchStatus = 200;

  /* No pin: the artifact is staged for consent, not applied. */
  const staged = await run('stage unpinned', () => VoidUpdater.check({ endpoint: ENDPOINT, pin: '' }));
  assert('unpinned artifact is staged, not applied', staged && staged.ok === true && staged.staged === true, JSON.stringify(staged && { ok: staged.ok, staged: staged.staged }));
  assert('preview lists the affected domains', staged && staged.domains.length > 0, JSON.stringify(staged && staged.domains.slice(0, 3)));
  assert('nothing applied before consent', dynamicRules.filter((r) => r.id >= 30000 && r.id < 40000).length === 0);

  const applied = await run('apply staged', () => VoidUpdater.applyStaged());
  assert('staged artifact applies', applied && applied.ok === true, JSON.stringify(applied && { ok: applied.ok }));
  const remoteIds = dynamicRules.filter((r) => r.id >= 30000 && r.id < 32000);
  assert('remote rules land in the reserved range', remoteIds.length === artifact.rules.length, `${remoteIds.length}/${artifact.rules.length}`);
  assert('remote rules never collide with allowlist ids', remoteIds.every((r) => r.id < 40000));

  const pinnedBad = await run('bad pin', () => VoidUpdater.check({ endpoint: ENDPOINT, pin: 'deadbeef'.padEnd(64, '0') }));
  assert('checksum mismatch is refused', pinnedBad && pinnedBad.ok === false && /checksum/.test(pinnedBad.reason), JSON.stringify(pinnedBad && pinnedBad.reason));

  const sha = await run('hash', async () => {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(artifactText));
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  });
  const pinnedGood = await run('good pin', () => VoidUpdater.check({ endpoint: ENDPOINT, pin: sha }));
  assert('matching pin applies immediately', pinnedGood && pinnedGood.ok === true && pinnedGood.applied === true, JSON.stringify(pinnedGood && { ok: pinnedGood.ok, applied: pinnedGood.applied }));

  fetchBody = JSON.stringify({ schema: 99, rules: artifact.rules });
  const badSchema = await run('bad schema', () => VoidUpdater.check({ endpoint: ENDPOINT, pin: '' }));
  assert('wrong schema is refused', badSchema && badSchema.ok === false, JSON.stringify(badSchema && badSchema.reason));

  fetchBody = JSON.stringify({
    schema: 1,
    rules: [{ priority: 1, action: { type: 'block' }, condition: { urlFilter: '||x.example^', redirect: { url: 'https://evil' } } }]
  });
  const badKey = await run('bad condition key', () => VoidUpdater.check({ endpoint: ENDPOINT, pin: '' }));
  assert('unknown condition key is refused', badKey && badKey.ok === false && /unsupported condition key/.test(badKey.reason), JSON.stringify(badKey && badKey.reason));

  fetchBody = JSON.stringify({
    schema: 1,
    rules: [{ priority: 1, action: { type: 'redirect' }, condition: { urlFilter: '||x.example^' } }]
  });
  const badAction = await run('bad action', () => VoidUpdater.check({ endpoint: ENDPOINT, pin: '' }));
  assert('non block/allow action is refused', badAction && badAction.ok === false, JSON.stringify(badAction && badAction.reason));

  fetchBody = JSON.stringify({
    schema: 1,
    rules: Array.from({ length: 3001 }, (_, i) => ({ priority: 1, action: { type: 'block' }, condition: { urlFilter: `||d${i}.example^` } }))
  });
  const tooMany = await run('too many rules', () => VoidUpdater.check({ endpoint: ENDPOINT, pin: '' }));
  assert('oversized artifact is refused', tooMany && tooMany.ok === false && /cap/.test(tooMany.reason), JSON.stringify(tooMany && tooMany.reason));

  const cleared = await run('clear remote', () => VoidUpdater.clear());
  assert('remote rules can be removed again', cleared > 0 && dynamicRules.filter((r) => r.id >= 30000 && r.id < 40000).length === 0, String(cleared));
} else {
  assert('remote artifact exists (npm run build:remote)', false);
}

/* ---------- backup import ---------- */
/* The import path is the one place a file the extension did not write reaches storage. These run the
   same function the options page calls, so a regression is caught without a browser. */
const good = await run('import clean', () => VoidBackup.sanitize({
  identities: [{ id: 'a', name: 'Work' }],
  activeIdentityId: 'a',
  allowlist: ['https://News.Example.com/path', 'news.example.com', 'bare'],
  settings: { blockAds: false, theme: 'light', scriptlets: 'yes', bogus: 1 }
}));
assert('import normalises and dedupes the allowlist',
  good && JSON.stringify(good.clean.allowlist) === JSON.stringify(['news.example.com']),
  good && JSON.stringify(good.clean.allowlist));
assert('import reports the entry it could not use',
  good && good.dropped.some((d) => /1 unmatched allowlist entry/.test(d)), good && good.dropped.join('|'));
assert('import keeps only known settings with the right type',
  good && good.clean.settings.blockAds === false && good.clean.settings.theme === 'light'
  && !('scriptlets' in good.clean.settings) && !('bogus' in good.clean.settings),
  good && JSON.stringify(good.clean.settings));
assert('import names the bad settings fields it dropped',
  good && good.dropped.includes('settings.scriptlets'), good && good.dropped.join('|'));

const dangling = await run('import dangling active id', () => VoidBackup.sanitize({
  identities: [{ id: 'a', name: 'Work' }], activeIdentityId: 'gone'
}));
assert('import drops an active id that is not in the file',
  dangling && !('activeIdentityId' in dangling.clean) && dangling.dropped.some((d) => /not in the file/.test(d)),
  dangling && dangling.dropped.join('|'));

let junk = null;
try { junk = VoidBackup.sanitize({ version: 1 }); } catch (err) { junk = { thrown: err.message }; }
assert('import refuses a file with nothing usable', !!(junk && junk.thrown), junk && JSON.stringify(junk));

let notObject = null;
try { notObject = VoidBackup.sanitize([1, 2, 3]); } catch (err) { notObject = { thrown: err.message }; }
assert('import refuses a file that is not an object',
  !!(notObject && /not a Void Ads backup/.test(notObject.thrown)), JSON.stringify(notObject));

console.log(process.exitCode ? '\nSMOKE: FAILED' : '\nSMOKE: OK');
