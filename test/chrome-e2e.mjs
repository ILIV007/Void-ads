/* Void Ads — end-to-end test against a real Chrome 158.
   Chrome 158 dropped --load-extension, so the extension is installed through
   CDP Extensions.loadUnpacked (needs --enable-unsafe-extension-debugging).

   Asserts: load, service worker answer, DNR ruleset, real network blocking,
   control request untouched, cosmetic CSS, identity switch, popup render. */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const BS = process.platform === 'win32' ? String.fromCharCode(92) : '/';
const CHROME = process.env.CHROME_PATH || (process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : '/usr/bin/google-chrome');
const root = path.resolve(import.meta.dirname, '..');
const extDir = path.join(root, 'dist', 'chrome');
const PORT = 9333;
const PAGE_PORT = 8899;

if (!fs.existsSync(path.join(extDir, 'manifest.json'))) {
  console.error('build first: node scripts/build.mjs');
  process.exit(1);
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'void-ads-e2e-'));
const results = [];
const check = (name, ok, extra = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const nodeSha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

/* ---------- filter artifact served to the updater ---------- */
const artifactPath = path.join(root, 'remote', 'void-ads-filters-s1.json');
if (!fs.existsSync(artifactPath)) {
  console.error('build the artifact first: node scripts/build-updates.mjs');
  process.exit(1);
}
const artifactText = fs.readFileSync(artifactPath, 'utf8');
const artifactPin = nodeSha256(artifactText);
const artifactRuleCount = JSON.parse(artifactText).rules.length;
const tamperedArtifact = (() => {
  const copy = JSON.parse(artifactText);
  copy.rules.push({ priority: 1, action: { type: 'block' }, condition: { urlFilter: '||tampered.example^' } });
  return copy;
})();

/* ---------- probe page ---------- */
const PROBE = `<!doctype html><html><head><meta charset="utf-8"><title>void-ads probe</title></head>
<body>
<h1>probe</h1>
<img src="https://doubleclick.net/pixel.gif?x=1" width="1" height="1" alt="">
<img src="https://www.google-analytics.com/collect?v=1" width="1" height="1" alt="">
<script src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js" async></script>
<script src="https://criteo.com/static/js/x.js" async></script>
<img src="https://example.com/control.png" width="1" height="1" alt="control">
<div class="adsbygoogle" id="adblock-probe" style="width:10px;height:10px;background:red">ad slot</div>
<div id="picker-target" style="width:10px;height:10px;background:blue">visible element</div>
<div id="cookie-banner"><p>We use cookies and privacy tools.</p><button id="reject-test" data-action="reject">Reject all</button></div>
<div id="adblock-wall"><p>Please disable your adblock to continue reading this site.</p></div>
</body></html>`;

const server = http.createServer((req, res) => {
  const url = req.url || '/';
  if (url.startsWith('/artifact.json') || url.startsWith('/artifact-bad.json')) {
    const body = url.startsWith('/artifact-bad')
      ? JSON.stringify(tamperedArtifact)
      : artifactText;
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(body);
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(PROBE);
});

/* ---------- CDP ---------- */
async function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('ws error')); });
  let seq = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = (raw) => {
    const msg = JSON.parse(raw.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    } else if (msg.method) events.push(msg);
  };
  return {
    events,
    send(method, params = {}) {
      const id = ++seq;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
        setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('timeout ' + method)); } }, 20000);
      });
    },
    close() { try { ws.close(); } catch (_) {} }
  };
}

const getJson = async (p) => (await fetch(`http://127.0.0.1:${PORT}${p}`)).json();
const putJson = async (p) => (await fetch(`http://127.0.0.1:${PORT}${p}`, { method: 'PUT' })).json();

/* Runtime.evaluate wrapper that tolerates a context that is still being created. */
async function evalJson(pending) {
  try { return await pending; } catch (_) { return { result: {} }; }
}

async function waitFor(fn, ms = 20000, every = 250) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v; } catch (_) {}
    await sleep(every);
  }
  return null;
}

let chrome;
try {
  await new Promise((resolve) => server.listen(PAGE_PORT, '127.0.0.1', resolve));

  /* Headless by default so CI runners without a display work; `--headed` shows it.
     Container runners also need --no-sandbox and a bigger /dev/shm. */
  const headless = process.argv.includes('--headed') ? [] : ['--headless=new'];
  const container = process.env.CI ? ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] : [];
  chrome = spawn(CHROME, [
    ...headless, ...container,
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${PORT}`,
    '--enable-unsafe-extension-debugging',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    'about:blank'
  ], { stdio: 'ignore' });

  const version = await waitFor(() => getJson('/json/version'), 30000);
  check('chrome reachable over CDP', !!version, version ? version.Browser : 'no version');
  if (!version) throw new Error('no CDP');

  /* install unpacked through the browser endpoint */
  const browser = await cdp(version.webSocketDebuggerUrl);
  let extId = null;
  try {
    const loaded = await browser.send('Extensions.loadUnpacked', { path: extDir.replaceAll('/', BS) });
    extId = loaded.id;
  } catch (err) {
    check('Extensions.loadUnpacked', false, err.message);
  }
  check('extension installed unpacked', !!extId, extId || 'not loaded');
  if (!extId) throw new Error('extension did not load');

  /* ---- service worker checks ---- */
  const getSw = () => waitFor(async () => {
    const list = await getJson('/json/list');
    return list.find((t) => t.type === 'service_worker' && (t.url || '').includes('/background/sw.js')) || null;
  }, 15000);

  /* MV3 service workers suspend; every SW block reconnects and retries. */
  const withSw = async (fn, label) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const target = await getSw();
      if (!target) { await sleep(1000); continue; }
      try {
        const sw = await cdp(target.webSocketDebuggerUrl);
        await sw.send('Runtime.enable');
        const out = await fn(sw);
        sw.close();
        return out;
      } catch (err) {
        if (attempt === 2) throw new Error(`${label}: ${err.message}`);
        await sleep(1500);
      }
    }
    throw new Error(`${label}: service worker unreachable`);
  };

  const swTarget = await getSw();
  check('service worker running', !!swTarget);

  if (swTarget) {
    const evalSw = (expression) => withSw((sw) => sw.send('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true
    }).then((out) => {
      if (out.exceptionDetails) throw new Error(out.exceptionDetails.exception && out.exceptionDetails.exception.description || out.exceptionDetails.text);
      return out.result.value;
    }), 'eval');

    const state = JSON.parse(await evalSw(`(async () => {
      for (let i = 0; i < 60; i++) {
        const s = await VoidApi.getState();
        if (s.identities.length) return JSON.stringify({ ids: s.identities.length, active: s.activeIdentityId, blockAds: s.settings.blockAds });
        await new Promise((r) => setTimeout(r, 200));
      }
      const s = await VoidApi.getState();
      return JSON.stringify({ ids: s.identities.length, active: s.activeIdentityId, blockAds: s.settings.blockAds });
    })()`));
    check('booted with default identity', state.ids >= 1, JSON.stringify(state));
    check('blocking on by default', state.blockAds === true);

    const rulesets = JSON.parse(await evalSw(`chrome.declarativeNetRequest.getEnabledRulesets().then((r) => JSON.stringify(r))`));
    check('static ruleset enabled', rulesets.includes('void-ads'), JSON.stringify(rulesets));

    const staticRules = JSON.parse(await evalSw(`chrome.declarativeNetRequest.getAvailableStaticRuleCount().then((n) => JSON.stringify(n))`).catch(() => 'null'));
    check('static rule budget reported', typeof staticRules === 'number', 'remaining ' + staticRules);

    const flow = JSON.parse(await evalSw(`(async () => {
      const seeded = await chrome.cookies.getAll({});
      if (!seeded.some((c) => c.name === 'va_probe')) {
        await chrome.cookies.set({ url: 'https://probe.example.com/', name: 'va_probe', value: 'one' });
      }
      const base = (await VoidApi.getState()).identities;
      const made = await VoidIdentity.createIdentity('E2E Probe', 'blue');
      const first = await VoidIdentity.switchTo(made.id, {});
      const cleared = (await chrome.cookies.getAll({})).filter((c) => c.name === 'va_probe').length;
      const back = await VoidIdentity.switchTo(base[0].id, {});
      const restored = (await chrome.cookies.getAll({})).filter((c) => c.name === 'va_probe').length;
      return JSON.stringify({ mode: first.mode, cleared, restored, restoreCount: back.restored });
    })()`));
    check('identity switch uses cookie-jar mode', flow.mode === 'cookiejar', JSON.stringify(flow));
    check('previous identity cookies cleared', flow.cleared === 0, 'left ' + flow.cleared);
    check('own cookies restored on return', flow.restored === 1, 'restored ' + flow.restored);

    /* allowlist round trip through the real DNR API */
    const allow = JSON.parse(await evalSw(`(async () => {
      await VoidBlocker.addAllow('probe-allowed.example');
      const rules = await chrome.declarativeNetRequest.getDynamicRules();
      const hit = rules.find((r) => (r.condition.requestDomains || []).includes('probe-allowed.example'));
      await VoidBlocker.removeAllow('probe-allowed.example');
      const after = (await chrome.declarativeNetRequest.getDynamicRules()).filter((r) => (r.condition.requestDomains || []).includes('probe-allowed.example')).length;
      return JSON.stringify({ created: !!hit, priority: hit && hit.priority, remaining: after });
    })()`));
    check('allowlist creates an allow rule', allow.created === true, JSON.stringify(allow));
    check('allowlist removal cleans up', allow.remaining === 0);

    /* popup render */
    /* popup: three zones, one number, one switch, one identity card */
    const popupTarget = await putJson(`/json/new?chrome-extension://${extId}/popup/popup.html`);
    const popup = await cdp(popupTarget.webSocketDebuggerUrl);
    await popup.send('Runtime.enable');
    await sleep(1800);

    const shape = JSON.parse((await popup.send('Runtime.evaluate', {
      expression: `JSON.stringify({
        count: (document.getElementById('count') || {}).textContent,
        site: (document.getElementById('site') || {}).textContent,
        hasRing: !!document.getElementById('ring'),
        hasSwitch: !!document.getElementById('site-toggle'),
        identityName: (document.getElementById('id-name') || {}).textContent,
        avatar: (document.getElementById('avatar') || {}).textContent,
        listHidden: (document.getElementById('id-list') || {}).hidden,
        sections: document.querySelectorAll('section').length
      })`,
      returnByValue: true
    })).result.value || '{}');
    check('popup renders the blocked count', typeof shape.count === 'string' && shape.count.length > 0, JSON.stringify(shape.count));
    check('popup renders the site line', typeof shape.site === 'string' && shape.site.length > 0, shape.site || '');
    check('popup has the site switch and the ring', shape.hasRing === true && shape.hasSwitch === true);
    check('popup shows the active identity', typeof shape.identityName === 'string' && shape.identityName.length > 0, JSON.stringify(shape.identityName));
    check('popup starts with the identity list collapsed', shape.listHidden === true);

    /* expanding the identity card is what replaces the old always-on form */
    await popup.send('Runtime.evaluate', { expression: `document.getElementById('expand').click()` });
    await sleep(600);
    const expanded = JSON.parse((await popup.send('Runtime.evaluate', {
      expression: `JSON.stringify({
        hidden: document.getElementById('id-list').hidden,
        options: document.querySelectorAll('.id-option').length,
        hasCreate: !!document.querySelector('.new-id input'),
        aria: document.getElementById('id-current').getAttribute('aria-expanded')
      })`,
      returnByValue: true
    })).result.value || '{}');
    check('identity card expands on demand', expanded.hidden === false && expanded.aria === 'true');
    check('expanded list offers every identity plus create', expanded.options >= 2 && expanded.hasCreate === true, JSON.stringify(expanded));

    /* the pause control replaced the old per-site switch at the top, and the
       switch itself moved down into the footer as a small row */
    await popup.send('Runtime.evaluate', { expression: `document.getElementById('expand').click()` });
    await sleep(300);
    const layout = JSON.parse((await popup.send('Runtime.evaluate', {
      expression: `JSON.stringify({
        chips: document.querySelectorAll('#pause-chips .chip-btn').length,
        hasResume: !!document.getElementById('resume'),
        pauseAboveProtection: !!document.getElementById('pause-card') &&
          document.getElementById('pause-card').getBoundingClientRect().top <
          document.getElementById('protection-row').getBoundingClientRect().top,
        protectionInFooter: document.getElementById('protection-row').closest('footer') !== null,
        badge: null
      })`,
      returnByValue: true
    })).result.value || '{}');
    check('pause chips', layout.chips === 3, JSON.stringify(layout.chips));
    check('pause offers a resume control', layout.hasResume === true);
    check('pause sits above the per-site switch', layout.pauseAboveProtection === true);
    check('per-site switch lives in the footer', layout.protectionInFooter === true);

    /* theme: dark ships as the default, and the button cycles through all three */
    const themes = await popup.send('Runtime.evaluate', {
      expression: `(async () => {
        const seen = [document.documentElement.dataset.theme];
        const button = document.getElementById('theme');
        for (let i = 0; i < 3; i++) { button.click(); await new Promise((r) => setTimeout(r, 260)); seen.push(document.documentElement.dataset.theme); }
        return JSON.stringify({ seen, mode: button.dataset.mode });
      })()`,
      awaitPromise: true,
      returnByValue: true
    });
    const themeRun = JSON.parse(themes.result.value || '{}');
    check('dark theme is the default', themeRun.seen && themeRun.seen[0] === 'dark', JSON.stringify(themeRun.seen));
    check('theme button cycles dark -> light -> system', JSON.stringify(themeRun.seen) === JSON.stringify(['dark', 'light', 'system', 'dark']), JSON.stringify(themeRun.seen));

    /* no letters on the toolbar icon: the identity badge text stays empty */
    const badgeText = await popup.send('Runtime.evaluate', {
      expression: `chrome.action.getBadgeText({}).then((t) => JSON.stringify(t))`,
      awaitPromise: true,
      returnByValue: true
    });
    check('toolbar icon carries no badge text', JSON.parse(badgeText.result.value || '""') === '', badgeText.result.value || '');
    popup.close();

    /* options page: the six switches moved here out of the popup */
    const optionsTarget = await putJson(`/json/new?chrome-extension://${extId}/options/options.html`);
    const optionsPage = await cdp(optionsTarget.webSocketDebuggerUrl);
    await optionsPage.send('Runtime.enable');
    await sleep(1800);
    const settingsUi = JSON.parse((await optionsPage.send('Runtime.evaluate', {
      expression: `JSON.stringify({
        version: (document.getElementById('version') || {}).textContent,
        rows: document.querySelectorAll('#identity-rows tr').length,
        toggles: ['toggle-block','toggle-cosmetic','toggle-autoconsent','toggle-scriptlets','toggle-bridge'].filter((id) => !!document.getElementById(id)).length,
        hasUpdateForm: !!document.getElementById('update-endpoint') && !!document.getElementById('update-check'),
        hasAllowlist: !!document.getElementById('allow-chips'),
        hasExport: !!document.getElementById('export'),
        importRules: typeof VoidBackup === 'object' && typeof VoidBackup.sanitize === 'function',
        importApplied: (() => {
          try {
            const out = VoidBackup.sanitize({ allowlist: ['https://Dup.Example.com/x', 'dup.example.com', 'nope'], settings: { theme: 'hue' } });
            return JSON.stringify(out.clean.allowlist) + '|' + out.dropped.length;
          } catch (err) { return 'threw:' + err.message; }
        })()
      })`,
      returnByValue: true
    })).result.value || '{}');
    check('settings page renders the version', /^v\d/.test(settingsUi.version || ''), settingsUi.version || '');
    check('settings page lists identities', settingsUi.rows >= 1, String(settingsUi.rows));
    check('settings page owns every protection switch', settingsUi.toggles === 5, JSON.stringify(settingsUi.toggles));
    check('settings page owns updates, allowlist and data',
      settingsUi.hasUpdateForm && settingsUi.hasAllowlist && settingsUi.hasExport, JSON.stringify(settingsUi));
    /* the import rules ship as their own script; if the tag or the order is wrong the page throws on
       any import, and no other assertion would notice */
    check('settings page loads the import rules', settingsUi.importRules === true, String(settingsUi.importRules));
    check('import rules run in the real page',
      settingsUi.importApplied === '["dup.example.com"]|3', settingsUi.importApplied || '');
    optionsPage.close();
  }

  /* ---- network blocking ---- */
  const pageTarget = await putJson('/json/new?about:blank');
  const page = await cdp(pageTarget.webSocketDebuggerUrl);
  await page.send('Network.enable');
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Page.navigate', { url: `http://127.0.0.1:${PAGE_PORT}/probe` });
  await sleep(6000);

  const idToUrl = new Map();
  for (const event of page.events) {
    if (event.method === 'Network.requestWillBeSent') idToUrl.set(event.params.requestId, event.params.request.url);
  }
  const blockedUrls = page.events
    .filter((e) => e.method === 'Network.loadingFailed' && /ERR_BLOCKED_BY_CLIENT/.test(e.params.errorText || ''))
    .map((e) => idToUrl.get(e.params.requestId))
    .filter(Boolean);
  const adHosts = /doubleclick|googlesyndication|google-analytics|criteo/;
  const blockedAds = blockedUrls.filter((u) => adHosts.test(u));
  const blockedControl = blockedUrls.filter((u) => /example\.com\/control\.png/.test(u));
  const attempted = [...idToUrl.values()].filter((u) => adHosts.test(u)).length;

  check('ad requests blocked by DNR', blockedAds.length >= 2,
    `${blockedAds.length}/${attempted} blocked → ${[...new Set(blockedAds.map((u) => new URL(u).host))].join(', ') || 'none'}`);
  check('control request untouched', blockedControl.length === 0);

  /* v0.3: MAIN-world scriptlet only removes an explicit adblock wall. */
  const scriptlet = JSON.parse((await page.send('Runtime.evaluate', {
    expression: `JSON.stringify({ marker: !!window.__voidAdsScriptlets, wallGone: !document.getElementById('adblock-wall') })`,    returnByValue: true
  })).result.value || '{}');
  check('MAIN-world scriptlet loaded', scriptlet.marker === true, JSON.stringify(scriptlet));
  check('adblock wall removed by scriptlet', scriptlet.wallGone === true, JSON.stringify(scriptlet));

  const cosmetic = JSON.parse((await page.send('Runtime.evaluate', {
    expression: `JSON.stringify({ style: !!document.getElementById('void-ads-cosmetic'), hidden: (() => { const el = document.getElementById('adblock-probe'); return el ? getComputedStyle(el).display === 'none' : null; })() })`,
    returnByValue: true
  })).result.value || '{}');
  /* The "scriptlets" switch was dead until it was published on <html>: the MAIN-world
     script cannot read storage. Assert both directions, not just the happy path. */
  {
    const setScriptlets = async (value) => {
      const target = await getSw();
      const sw = await cdp(target.webSocketDebuggerUrl);
      await sw.send('Runtime.evaluate', {
        expression: `(async () => { const st = await VoidApi.getState();
          await VoidApi.setState({ settings: Object.assign({}, st.settings, { scriptlets: ${value} }) }); })()`,
        awaitPromise: true
      });
      sw.close();
    };
    await setScriptlets(false);
    await page.send('Page.reload', { ignoreCache: true });
    await waitFor(async () => (await evalJson(page.send('Runtime.evaluate', {
      expression: 'document.documentElement.dataset.voidScriptlets',
      returnByValue: true
    }))).result.value === '0');
    const off = JSON.parse((await page.send('Runtime.evaluate', {
      expression: `JSON.stringify({ marker: !!window.__voidAdsScriptlets, wallThere: !!document.getElementById('adblock-wall'), flag: document.documentElement.dataset.voidScriptlets })`,
      returnByValue: true
    })).result.value || '{}');
    check('scriptlet switch off leaves the wall alone',
      off.marker === false && off.wallThere === true && off.flag === '0', JSON.stringify(off));

    await setScriptlets(true);
    await page.send('Page.reload', { ignoreCache: true });
    await waitFor(async () => (await evalJson(page.send('Runtime.evaluate', {
      expression: 'document.documentElement.dataset.voidScriptlets',
      returnByValue: true
    }))).result.value === '1');
    const back = JSON.parse((await page.send('Runtime.evaluate', {
      expression: `JSON.stringify({ marker: !!window.__voidAdsScriptlets, wallGone: !document.getElementById('adblock-wall'), flag: document.documentElement.dataset.voidScriptlets })`,
      returnByValue: true
    })).result.value || '{}');
    check('scriptlet switch on removes the wall again',
      back.marker === true && back.wallGone === true && back.flag === '1', JSON.stringify(back));
  }

  check('cosmetic CSS present', cosmetic.style === true, JSON.stringify(cosmetic));
  check('ad container hidden by cosmetic CSS', cosmetic.hidden === true);

  /* element picker: right-click an element, ask the extension to hide it */
  const pickerBefore = JSON.parse((await page.send('Runtime.evaluate', {
    expression: `(() => { const el = document.getElementById('picker-target'); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); return JSON.stringify({ display: getComputedStyle(el).display }); })()`,
    returnByValue: true
  })).result.value || '{}');
  check('picker target starts visible', pickerBefore.display !== 'none', JSON.stringify(pickerBefore));

  const swTarget2 = await getSw();
  if (swTarget2) {
    const sw2 = await cdp(swTarget2.webSocketDebuggerUrl);
    await sw2.send('Runtime.enable');
    const hideResult = await sw2.send('Runtime.evaluate', {
      expression: `(async () => {
        const tabs = await chrome.tabs.query({ url: 'http://127.0.0.1:8899/*' });
        if (!tabs.length) return JSON.stringify({ ok: false, reason: 'no tab' });
        return JSON.stringify(await chrome.tabs.sendMessage(tabs[0].id, { type: 'va:hide-element' }));
      })()`,
      awaitPromise: true,
      returnByValue: true
    });
    const hid = JSON.parse(hideResult.result.value || '{}');
    check('element picker returned a selector', hid.ok === true, JSON.stringify(hid));
    await sleep(500);
    const pickerAfter = JSON.parse((await page.send('Runtime.evaluate', {
      expression: `(() => { const el = document.getElementById('picker-target'); return JSON.stringify({ display: getComputedStyle(el).display, host: location.hostname }); })()`,
      returnByValue: true
    })).result.value || '{}');
    check('picked element is now hidden', pickerAfter.display === 'none', JSON.stringify(pickerAfter));

    const consent = JSON.parse(await sw2.send('Runtime.evaluate', {
      expression: `(async () => { const s = await chrome.storage.local.get(['consentedHosts']); return JSON.stringify(s.consentedHosts || {}); })()`,
      awaitPromise: true, returnByValue: true
    }).then((out) => out.result.value || '{}'));
    check('cookie banner was rejected once per host', Object.keys(consent).includes('127.0.0.1'), JSON.stringify(consent));

    const stats = JSON.parse(await sw2.send('Runtime.evaluate', {
      expression: `(async () => { const tabs = await chrome.tabs.query({ url: 'http://127.0.0.1:8899/*' }); return JSON.stringify(await VoidTracker.countForTab(tabs[0].id)); })()`,
      awaitPromise: true, returnByValue: true
    }).then((out) => out.result.value || '{}'));
    check('tracker stats API answers', typeof stats.supported === 'boolean' && typeof stats.count === 'number', JSON.stringify(stats));

    /* The rule-id ranges live in one file; assert the browser really loaded them, so a literal in this
       test cannot quietly drift away from the shipped constant. */
    const ranges = JSON.parse(await sw2.send('Runtime.evaluate', {
      expression: 'JSON.stringify(globalThis.VoidRanges || null)',
      returnByValue: true
    }).then((out) => out.result.value || 'null'));
    check('rule-id ranges are loaded in the worker',
      !!ranges && ranges.REMOTE_BASE === 30000 && ranges.REMOTE_MAX === 32000 && ranges.ALLOW_BASE === 40000,
      JSON.stringify(ranges));

    /* v0.5: remote refresh is data-only, pin-verified, and reversible. */
    const refresh = JSON.parse(await sw2.send('Runtime.evaluate', {
      expression: `(async () => {
        const ENDPOINT = 'http://127.0.0.1:8899/artifact.json';
        const BAD = 'http://127.0.0.1:8899/artifact-bad.json';
        const PIN = ${JSON.stringify(artifactPin)};
        const good = await VoidUpdater.check({ endpoint: ENDPOINT, pin: PIN });
        const afterGood = (await chrome.declarativeNetRequest.getDynamicRules())
          .filter((r) => r.id >= 30000 && r.id < 32000).length;
        const bad = await VoidUpdater.check({ endpoint: BAD, pin: PIN });
        const afterBad = (await chrome.declarativeNetRequest.getDynamicRules())
          .filter((r) => r.id >= 30000 && r.id < 32000).length;
        const plainHttp = await VoidUpdater.check({ endpoint: 'http://evil.example.com/x.json', pin: '' });
        const cleared = await VoidUpdater.clear();
        const afterClear = (await chrome.declarativeNetRequest.getDynamicRules())
          .filter((r) => r.id >= 30000 && r.id < 32000).length;
        return JSON.stringify({
          goodOk: good.ok, goodApplied: good.applied, afterGood,
          badOk: bad.ok, badReason: bad.reason, afterBad,
          httpReason: plainHttp.reason,
          cleared, afterClear
        });
      })()`,
      awaitPromise: true, returnByValue: true
    }).then((out) => out.result.value || '{}'));

    check('pinned artifact applies over http loopback',
      refresh.goodOk === true && refresh.goodApplied === true && refresh.afterGood === artifactRuleCount,
      `${refresh.afterGood}/${artifactRuleCount} rules`);
    check('tampered artifact is refused by the pin',
      refresh.badOk === false && /checksum/.test(refresh.badReason || '') && refresh.afterBad === refresh.afterGood,
      String(refresh.badReason));
    check('non-loopback http endpoint is refused',
      /https/.test(refresh.httpReason || ''), String(refresh.httpReason));
    check('remote rules can be removed again',
      refresh.afterClear === 0 && refresh.cleared > 0, `cleared ${refresh.cleared}`);
    sw2.close();
  }

  /* The privacy policy promises one control that erases everything, so it is asserted
     here rather than trusted: seed data, press it twice, check nothing survived.
     The page reloads itself after clearing, so the reads happen on a new connection. */
  {
    const resetUrl = `chrome-extension://${extId}/options/options.html`;
    const resetTarget = await putJson(`/json/new?${resetUrl}`);
    const armPage = await cdp(resetTarget.webSocketDebuggerUrl);
    await armPage.send('Runtime.enable');
    await sleep(1500);
    const armed = JSON.parse((await armPage.send('Runtime.evaluate', {
      expression: `(async () => {
        await chrome.storage.local.set({ allowlist: ['seed.example.com'], hidden: { 'seed.example.com': ['.ad'] } });
        const seeded = await chrome.storage.local.get(['allowlist', 'hidden']);
        const button = document.getElementById('reset');
        button.click();
        const armedLabel = button.textContent;
        button.click();
        return JSON.stringify({ hasClear: !!button, armedLabel, seededAllow: (seeded.allowlist || []).length });
      })()`,
      awaitPromise: true, returnByValue: true
    })).result.value || '{}');
    armPage.close();
    await sleep(3000);

    const reopened = await waitFor(async () => {
      const list = await getJson('/json/list');
      return list.find((t) => (t.url || '') === resetUrl) || null;
    }, 8000);
    check('settings page comes back after clearing', !!reopened);
    if (reopened) {
      const readPage = await cdp(reopened.webSocketDebuggerUrl);
      await readPage.send('Runtime.enable');
      const wipe = JSON.parse((await readPage.send('Runtime.evaluate', {
        expression: `(async () => {
          const st = await chrome.storage.local.get(null);
          const dyn = await chrome.declarativeNetRequest.getDynamicRules();
          return JSON.stringify({
            allowAfter: (st.allowlist || []).length,
            hiddenAfter: st.hidden ? Object.keys(st.hidden).length : 0,
            identitiesAfter: (st.identities || []).length,
            dynAfter: dyn.length
          });
        })()`,
        awaitPromise: true, returnByValue: true
      })).result.value || '{}');
      check('clear-all offers a two-step control', armed.hasClear === true && /again/i.test(armed.armedLabel || ''), armed.armedLabel || '');
      check('clear-all wipes storage and dynamic rules',
        armed.seededAllow === 1 && wipe.allowAfter === 0 && wipe.hiddenAfter === 0 && wipe.dynAfter === 0,
        JSON.stringify({ ...armed, ...wipe }));
      check('clear-all leaves a usable identity', wipe.identitiesAfter >= 1, String(wipe.identitiesAfter));
      readPage.close();
    }
  }
  /* Allowlist input: junk used to be stored verbatim, so the chip appeared and did nothing, and a
     pasted URL was never reduced to its host. Long hosts also pushed the card wider than the page. */
  {
    const allowUrl = `chrome-extension://${extId}/options/options.html`;
    const allowTarget = await putJson(`/json/new?${allowUrl}`);
    const allowPage = await cdp(allowTarget.webSocketDebuggerUrl);
    await allowPage.send('Runtime.enable');
    await allowPage.send('Emulation.setDeviceMetricsOverride', {
      width: 380, height: 900, deviceScaleFactor: 1, mobile: false
    });
    await sleep(1500);
    const allow = JSON.parse((await allowPage.send('Runtime.evaluate', {
      expression: `(async () => {
        const longHost = 'a-very-long-hostname-' + 'x'.repeat(36) + '.example.co.uk';
        await chrome.runtime.sendMessage({ type: 'va:allow-add', payload: { domain: longHost } });
        const junk = await chrome.runtime.sendMessage({ type: 'va:allow-add', payload: { domain: 'not a domain' } });
        document.getElementById('allow-domain').value = 'https://Example.com/some/path';
        document.getElementById('add-allow').click();
        await new Promise((r) => setTimeout(r, 1200));
        const st = await chrome.storage.local.get(['allowlist']);
        const chips = [...document.querySelectorAll('.chip')];
        const card = document.getElementById('allow-chips').closest('.card').getBoundingClientRect();
        return JSON.stringify({
          junkOk: junk.ok,
          junkError: junk.ok ? '' : junk.error,
          allowlist: st.allowlist || [],
          chipOverflow: chips.some((c) => c.getBoundingClientRect().right > card.right + 1),
          docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1
        });
      })()`,
      awaitPromise: true, returnByValue: true
    })).result.value || '{}');
    check('junk allowlist entry is refused with a reason',
      allow.junkOk === false && /host like example\.com/.test(allow.junkError || ''), allow.junkError);
    check('a pasted URL is stored as its host',
      allow.allowlist.includes('example.com') && !allow.allowlist.some((d) => /[:/\s]/.test(d)),
      JSON.stringify(allow.allowlist));
    check('long allowlist host truncates instead of widening the page',
      allow.chipOverflow === false && allow.docOverflow === false);
    allowPage.close();
  }

  /* Popup with more profiles than fit: the list scrolls, and the create form has to sit outside
     that scroller or it becomes unreachable. */
  {
    const siteTarget = await putJson('/json/new?https://example.com');
    const sitePage = await cdp(siteTarget.webSocketDebuggerUrl);
    await sitePage.send('Page.enable');
    await sleep(700);

    const popupTarget = await putJson(`/json/new?chrome-extension://${extId}/popup/popup.html`);
    const popup = await cdp(popupTarget.webSocketDebuggerUrl);
    await popup.send('Runtime.enable');
    await popup.send('Emulation.setDeviceMetricsOverride', {
      width: 380, height: 600, deviceScaleFactor: 1, mobile: false
    });
    await sleep(1200);
    await popup.send('Runtime.evaluate', {
      expression: `(async () => {
        for (let i = 0; i < 6; i++) {
          await chrome.runtime.sendMessage({ type: 'va:create', payload: { name: 'Probe ' + i } });
        }
      })()`,
      awaitPromise: true
    });
    await popup.send('Page.reload', { ignoreCache: true });
    await sleep(1400);
    const listInfo = JSON.parse((await popup.send('Runtime.evaluate', {
      expression: `(() => {
        document.getElementById('expand').click();
        const list = document.getElementById('id-list');
        const form = document.getElementById('new-id');
        return JSON.stringify({
          rows: list.querySelectorAll('.id-option').length,
          listScrolls: list.scrollHeight > list.clientHeight + 1,
          moreRow: !!list.querySelector('.id-more'),
          bodyHeight: Math.round(document.body.getBoundingClientRect().height),
          viewport: window.innerHeight,
          listHeight: Math.round(list.getBoundingClientRect().height),
          formOutsideList: !list.contains(form),
          formVisible: !form.hidden && form.getBoundingClientRect().height > 0,
          avatar: (() => { const a = list.querySelector('.id-option .avatar'); const r = a && a.getBoundingClientRect(); return r ? [Math.round(r.width), Math.round(r.height)] : [0, 0]; })(),
          rowHeight: (() => { const o = list.querySelector('.id-option'); return o ? Math.round(o.getBoundingClientRect().height) : 0; })(),
          pageOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1
        });
      })()`,
      returnByValue: true
    })).result.value || '{}');
    check('popup shows five rows and points the rest to Settings',
      listInfo.rows === 5 && listInfo.moreRow === true, JSON.stringify({ rows: listInfo.rows, more: listInfo.moreRow }));
    check('profile picker fits the popup without an inner scrollbar',
      listInfo.listScrolls === false && listInfo.bodyHeight <= listInfo.viewport,
      JSON.stringify({ h: listInfo.listHeight, body: listInfo.bodyHeight, viewport: listInfo.viewport }));
    check('create form stays outside the scrolling list',
      listInfo.formOutsideList === true && listInfo.formVisible === true);
    check('popup does not scroll sideways', listInfo.pageOverflowX === false);
    check('identity row keeps a 24px avatar and one-line height',
      listInfo.avatar[0] === 24 && listInfo.avatar[1] === 24 && listInfo.rowHeight <= 40,
      JSON.stringify({ avatar: listInfo.avatar, row: listInfo.rowHeight }));
    popup.close();
    sitePage.close();
  }

  page.close();
} catch (err) {
  console.log('ERROR ' + (err && err.message ? err.message : err));
  results.push({ name: 'harness', ok: false });
} finally {
  try { server.close(); } catch (_) {}
  if (chrome) { try { chrome.kill(); } catch (_) {} }
  await sleep(1000);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
  const failed = results.filter((r) => !r.ok).length;
  console.log(failed ? `\nE2E: ${failed} FAILED of ${results.length}` : `\nE2E: OK — ${results.length} checks`);
  process.exitCode = failed ? 1 : 0;
}
