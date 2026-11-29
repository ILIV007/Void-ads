/* Node smoke test: exercises the identity + blocker logic against an in-memory
   Chrome-like API. Catches runtime errors without loading the extension. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');

const store = {};
const cookies = [];
const dynamicRules = [];
let enabledRulesets = [];
const calls = [];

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
      set: cbify((patch) => { Object.assign(store, patch); })
    }
  },
  cookies: {
    getAll: cbify(() => cookies.map((c) => ({ ...c }))),
    remove: cbify((url, detail) => {
      const i = cookies.findIndex((c) => (detail && c.name === detail.name) && url.includes(c.domain.replace(/^\./, '')));
      if (i >= 0) cookies.splice(i, 1);
      return true;
    }),
    set: cbify((detail) => {
      const domain = new URL(detail.url).hostname;
      cookies.push({ name: detail.name, value: detail.value, domain, path: detail.path, secure: detail.secure, httpOnly: detail.httpOnly });
      return { ...detail };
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
    })
  },
  action: { setBadgeText: cbify((o) => calls.push(['badge', o])), setBadgeBackgroundColor: cbify(() => {}) },
  tabs: { create: cbify(() => ({ id: 1 })), query: cbify(() => [{ id: 1, url: 'https://example.com/x' }]) },
  scripting: { executeScript: cbify(() => [{ result: 'text' }]) },
  contextMenus: { removeAll: cbify(() => {}), create: cbify(() => {}) },
  alarms: { create: cbify(() => {}), onAlarm: { addListener() {} } },
  commands: { onCommand: { addListener() {} } }
};

const sandbox = { chrome, console, URL, Math, Date, setTimeout, clearTimeout, Event: class {}, Promise };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

for (const file of ['src/shared/api.js', 'src/shared/messages.js', 'src/background/identities.js', 'src/background/blocker.js']) {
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

const { VoidApi, VoidIdentity, VoidBlocker } = sandbox;

await run('create A', () => VoidIdentity.createIdentity('Work', 'blue'));
await run('create B', () => VoidIdentity.createIdentity('Personal', 'green'));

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
await run('allow add bad', () => VoidBlocker.addAllow('not a domain'));
const rules = dynamicRules.map((r) => r.condition.requestDomains[0]);
assert('allow rule created for valid domain', rules.includes('news.example.com'), JSON.stringify(rules));
assert('invalid domain rejected', !rules.some((d) => d.includes(' ')), JSON.stringify(rules));

const status = await run('status', () => VoidBlocker.status());
assert('status reports blockAds', status.blockAds === true);
assert('status counts dynamic rules', status.dynamicRuleCount === 1, `got ${status.dynamicRuleCount}`);

const rules_json = JSON.parse(fs.readFileSync(path.join(root, 'rules/void-ads.json'), 'utf8'));
const ids = rules_json.map((r) => r.id);
assert('ruleset ids unique', new Set(ids).size === ids.length);
assert('ruleset ids start at 1 and contiguous', ids[0] === 1 && ids[ids.length - 1] === ids.length);
assert('ruleset under 30000 cap', rules_json.length < 30000, String(rules_json.length));
assert('every rule has a condition and action', rules_json.every((r) => r.action && r.action.type === 'block' && r.condition.urlFilter));

console.log(process.exitCode ? '\nSMOKE: FAILED' : '\nSMOKE: OK');
