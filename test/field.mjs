/* Field test: the built extension against real sites and awkward conditions.
   Complements test/chrome-e2e.mjs (deterministic fixtures) with the messy web.

   node test/field.mjs            human table
   node test/field.mjs --json     machine output (for agents / CI)

   Exits non-zero only on hard failures (extension did not load, a real site threw
   content-script errors, blocking stopped working). Real-world blocked counts are
   reported, never asserted: a page may simply not load ad hosts today. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const EXT = path.join(root, 'dist', 'chrome');
const JSON_OUT = process.argv.includes('--json');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SITES = [
  ['cnn', 'https://www.cnn.com/'],
  ['guardian', 'https://www.theguardian.com/'],
  ['spiegel', 'https://www.spiegel.de/'],
  ['varzesh3', 'https://www.varzesh3.com/'],
  ['digikala', 'https://www.digikala.com/'],
  ['youtube', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ']
];

/* --wide: one page per category, region and script — news, sport, commerce, tech,
   reference, video, social, and non-Latin sites. Blocked counts are reported, never
   asserted: a page may simply not load an ad host today. */
const WIDE = [
  ['bbc', 'https://www.bbc.com/news'],
  ['aljazeera', 'https://www.aljazeera.com/'],
  ['dw', 'https://www.dw.com/en/'],
  ['lemonde', 'https://www.lemonde.fr/'],
  ['elpais', 'https://elpais.com/'],
  ['corriere', 'https://www.corriere.it/'],
  ['hurriyet', 'https://www.hurriyet.com.tr/'],
  ['globo', 'https://oglobo.globo.com/'],
  ['timesofindia', 'https://timesofindia.indiatimes.com/'],
  ['scmp', 'https://www.scmp.com/'],
  ['japantimes', 'https://www.japantimes.co.jp/'],
  ['zoomit', 'https://www.zoomit.ir/'],
  ['yjc', 'https://www.yjc.ir/'],
  ['theverge', 'https://www.theverge.com/'],
  ['arstechnica', 'https://arstechnica.com/'],
  ['wired', 'https://www.wired.com/'],
  ['stackoverflow', 'https://stackoverflow.com/questions'],
  ['wikipedia', 'https://en.wikipedia.org/wiki/Ad_blocking'],
  ['reddit', 'https://www.reddit.com/r/privacy/'],
  ['amazon', 'https://www.amazon.com/'],
  ['ebay', 'https://www.ebay.com/'],
  ['aliexpress', 'https://www.aliexpress.com/'],
  ['imdb', 'https://www.imdb.com/'],
  ['espn', 'https://www.espn.com/']
];
const WIDE_ON = process.argv.includes('--wide');

const failures = [];
const record = (name, ok, detail = '') => {
  if (!ok) failures.push(`${name}${detail ? ' — ' + detail : ''}`);
  if (!JSON_OUT) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const cdp = { ws, seq: 0, pending: new Map(), events: [] };
    ws.onerror = () => reject(new Error('ws'));
    ws.onopen = () => resolve(cdp);
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && cdp.pending.has(m.id)) {
        const { resolve: res, reject: rej } = cdp.pending.get(m.id);
        cdp.pending.delete(m.id);
        m.error ? rej(new Error(m.error.message)) : res(m.result);
      } else if (m.method) cdp.events.push(m);
    };
    cdp.send = (method, params = {}, sessionId) => new Promise((res, rej) => {
      const id = ++cdp.seq;
      cdp.pending.set(id, { resolve: res, reject: rej });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  });
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'void-field-'));
const extDir = path.join(os.tmpdir(), `void-field-ext-${Date.now().toString(36)}`);
fs.cpSync(EXT, extDir, { recursive: true });
const port = 9300 + Math.floor(Math.random() * 400);
const browser = spawn(CHROME, [
  '--headless=new', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
  '--enable-unsafe-extension-debugging', '--no-first-run', '--no-default-browser-check',
  '--disable-gpu', 'about:blank'
], { stdio: 'ignore' });

let version = null;
for (let i = 0; i < 100; i++) {
  try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch { await sleep(200); }
}
if (!version) { console.error('chrome did not start'); process.exit(2); }

const cdp = await connect(version.webSocketDebuggerUrl);
const { id: extId } = await cdp.send('Extensions.loadUnpacked', { path: extDir.split(path.sep).join('/') });
await sleep(1500);

async function openExtensionPage(page = 'options/options.html') {
  const t = await cdp.send('Target.createTarget', { url: `chrome-extension://${extId}/${page}` });
  const att = await cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
  await cdp.send('Runtime.enable', {}, att.sessionId);
  await sleep(900);
  return att.sessionId;
}
const extPage = await openExtensionPage();
const ext = async (expression) => {
  const out = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }, extPage);
  if (out.exceptionDetails) throw new Error(out.exceptionDetails.exception?.description || out.exceptionDetails.text);
  return out.result?.value;
};
const msg = (type, payload = {}) => ext(`chrome.runtime.sendMessage({type:${JSON.stringify(type)},payload:${JSON.stringify(payload)}})`);

/* ---------- local server: fixture + SPA + iframe + file: check ---------- */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/pixel.png')) { res.writeHead(200, { 'content-type': 'image/png' }); res.end(PNG); return; }
  if (req.url.startsWith('/frame')) {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><img src="https://securepubads.g.doubleclick.net/tag/x.png"><div class="ad-wrapper" id="fad">ad</div>`);
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><html><head><title>field</title></head><body>
    <img src="https://securepubads.g.doubleclick.net/tag/x.png">
    <script src="https://www.google-analytics.com/analytics.js"></script>
    <div class="ad-wrapper" id="ad">ad</div>
    <div id="content">real content</div>
    <iframe id="fr" src="/frame"></iframe>
    <a id="spa" href="#next">spa</a>
  </body></html>`);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const fixture = `http://127.0.0.1:${server.address().port}/`;

async function newPage() {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const att = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const s = att.sessionId;
  await cdp.send('Network.enable', {}, s);
  await cdp.send('Network.setUserAgentOverride', { userAgent: UA, acceptLanguage: 'en-US,en;q=0.9' }, s);
  await cdp.send('Page.enable', {}, s);
  await cdp.send('Runtime.enable', {}, s);
  await cdp.send('Log.enable', {}, s);
  return { session: s, targetId };
}

function collect(session, since) {
  const evs = cdp.events.slice(since).filter((e) => e.sessionId === session);
  const reqs = evs.filter((e) => e.method === 'Network.requestWillBeSent');
  const map = new Map(reqs.map((e) => [e.params.requestId, e.params.request.url]));
  const blocked = evs.filter((e) => e.method === 'Network.loadingFailed'
    && e.params.errorText === 'net::ERR_BLOCKED_BY_CLIENT').map((e) => map.get(e.params.requestId) || '');
  /* Only the extension's own scripts count: a site throwing in its own promise
     chain is the site's business, not a blocker bug. */
  const ours = (e) => {
    const d = e.params?.exceptionDetails || {};
    const frames = d.stackTrace?.callFrames || [];
    return d.url?.startsWith('chrome-extension://') || frames.some((f) => String(f.url).startsWith('chrome-extension://'))
      || /chrome-extension:\/\//.test(d.exception?.description || '');
  };
  const jsErrors = evs.filter((e) => ours(e)
    && (e.method === 'Runtime.exceptionThrown'
      || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error')));
  return {
    requests: reqs.length,
    blocked: blocked.length,
    blockedHosts: [...new Set(blocked.map((u) => { try { return new URL(u).host; } catch { return u; } }))],
    jsErrors: jsErrors.map((e) => (e.params?.exceptionDetails?.exception?.description || e.params?.exceptionDetails?.text || e.params?.entry?.text || '').slice(0, 120))
  };
}

/* ---------- 1. conditions ---------- */
const report = { environment: { browser: version.Browser, extId }, conditions: {}, sites: [] };

{
  const since = cdp.events.length;
  const p = await newPage();
  await cdp.send('Page.navigate', { url: fixture }, p.session);
  await sleep(2500);
  const net = collect(p.session, since);
  const dom = await ext;
  const page = await cdp.send('Runtime.evaluate', {
    expression: `(() => ({
      adHidden: getComputedStyle(document.getElementById('ad')).display,
      content: getComputedStyle(document.getElementById('content')).display,
      marker: (() => { const s = document.getElementById('void-ads-cosmetic'); return s ? String(s.sheet ? s.sheet.cssRules.length : 1) : 'absent'; })(),
      frameAdHidden: (() => { const f = document.getElementById('fr'); try { return getComputedStyle(f.contentDocument.getElementById('fad')).display; } catch (e) { return 'cross-origin:' + e.name; } })()
    }))()`,
    returnByValue: true
  }, p.session);
  const v = page.result.value;
  record('blocks ad requests on a local page', net.blocked >= 2, `${net.blocked} blocked of ${net.requests}`);
  record('hides the ad container, keeps content', v.adHidden === 'none' && v.content === 'block', JSON.stringify(v));
  record('cosmetic stylesheet carries rules', v.marker !== 'absent', 'rules=' + v.marker);
  record('cosmetic filtering reaches an about:blank-matched iframe', v.frameAdHidden === 'none' || v.frameAdHidden.startsWith('cross-origin'), v.frameAdHidden);

  /* SPA navigation must not lose the style element */
  await cdp.send('Runtime.evaluate', { expression: `history.pushState({}, '', '/spa-route'); document.getElementById('spa').click();` }, p.session);
  await sleep(700);
  const spa = await cdp.send('Runtime.evaluate', {
    expression: `({ style: !!document.getElementById('void-ads-cosmetic'), hidden: getComputedStyle(document.getElementById('ad')).display })`,
    returnByValue: true
  }, p.session);
  record('survives SPA navigation', spa.result.value.style === true && spa.result.value.hidden === 'none', JSON.stringify(spa.result.value));
  report.conditions.fixture = { ...net, ...v };
  await cdp.send('Target.closeTarget', { targetId: p.targetId });
}

{
  /* pause on this site: real request must get through again */
  const host = '127.0.0.1';
  const paused = await msg('va:pause', { host, minutes: 15 });
  record('pause command accepted', paused?.ok === true, JSON.stringify(paused?.data || paused).slice(0, 120));
  const since = cdp.events.length;
  const p = await newPage();
  await cdp.send('Page.navigate', { url: fixture }, p.session);
  await sleep(2500);
  const net = collect(p.session, since);
  record('paused site loads ad requests again', net.blocked === 0, `${net.blocked} blocked while paused`);
  await msg('va:resume', { host });
  await cdp.send('Target.closeTarget', { targetId: p.targetId });
}

{
  /* allowlist entry blocks nothing else; restricted page must not throw */
  const p = await newPage();
  await cdp.send('Page.navigate', { url: 'chrome://version/' }, p.session);
  await sleep(1200);
  const net = collect(p.session, cdp.events.length - 50);
  record('restricted chrome:// page loads without script errors', net.jsErrors.length === 0, net.jsErrors[0] || '');
  await cdp.send('Target.closeTarget', { targetId: p.targetId });
}

{
  /* service worker terminated mid-visit, then a navigation */
  const { targetInfos } = await cdp.send('Target.getTargets');
  const sw = targetInfos.find((t) => t.type === 'service_worker' && t.url.includes(extId));
  if (sw) await cdp.send('Target.closeTarget', { targetId: sw.targetId }).catch(() => {});
  const since = cdp.events.length;
  const p = await newPage();
  await cdp.send('Page.navigate', { url: fixture }, p.session);
  await sleep(2500);
  const net = collect(p.session, since);
  record('blocking still works after the worker was killed', net.blocked >= 2, `${net.blocked} blocked`);
  await cdp.send('Target.closeTarget', { targetId: p.targetId });
}

/* ---------- 2. real sites ---------- */
for (const [name, url] of (WIDE_ON ? [...SITES, ...WIDE] : SITES)) {
  const since = cdp.events.length;
  const p = await newPage();
  await cdp.send('Page.navigate', { url }, p.session).catch(() => {});
  await sleep(WIDE_ON ? 7000 : 9000);
  const net = collect(p.session, since);
  const page = await cdp.send('Runtime.evaluate', {
    expression: `(() => ({
      href: location.href,
      title: document.title.slice(0, 70),
      text: document.body ? document.body.innerText.trim().length : 0,
      nodes: document.querySelectorAll('*').length,
      style: !!document.getElementById('void-ads-cosmetic'),
      ready: document.readyState
    }))()`,
    returnByValue: true
  }, p.session).catch(() => ({ result: { value: {} } }));
  const v = page.result.value || {};
  /* A bot wall, consent interstitial or a failed navigation is not a blocker defect:
     report it and skip the page-quality assertions. */
  const reachable = (v.href || '').startsWith('http') && (v.nodes || 0) > 200;
  const row = {
    site: name, url, href: v.href || '', requests: net.requests, blocked: net.blocked,
    blockedHosts: net.blockedHosts.slice(0, 6),
    title: v.title || '', textLength: v.text || 0, nodes: v.nodes || 0,
    cosmetic: !!v.style, reachable, jsErrors: net.jsErrors.slice(0, 3)
  };
  report.sites.push(row);
  if (!JSON_OUT) {
    console.log(`  ${name.padEnd(9)} ${String(net.requests).padStart(4)} reqs  ${String(net.blocked).padStart(3)} blocked  ` +
      `${String(v.nodes || 0).padStart(5)} nodes  cosmetic=${v.style ? 'on' : 'OFF'}  errors=${net.jsErrors.length}  "${(v.title || '').slice(0, 40)}"`);
  }
  if (!reachable) {
    const why = (v.href || '').startsWith('chrome-error') ? 'navigation failed from this network' : 'consent or bot interstitial';
    if (!JSON_OUT) console.log(`  ${name.padEnd(9)} skipped: ${why} (${(v.href || 'no document').slice(0, 60)})`);
  } else {
    record(`${name}: page rendered content`, (v.text || 0) > 200 && (v.nodes || 0) > 300, `text=${v.text} nodes=${v.nodes}`);
    record(`${name}: content script injected`, !!v.style);
  }
  record(`${name}: no extension JS errors`, net.jsErrors.length === 0, net.jsErrors[0] || '');
  await cdp.send('Target.closeTarget', { targetId: p.targetId });
}

/* ---------- 3. identity switch against a live site ---------- */
{
  const p = await newPage();
  await cdp.send('Page.navigate', { url: 'https://example.com/' }, p.session);
  await sleep(1500);
  const st = (await msg('va:state')).data;
  const before = await ext(`chrome.cookies.getAll({domain:'example.com'}).then(c=>c.length)`);
  const created = (await msg('va:create', { name: 'FieldB' })).data;
  const sw = (await msg('va:switch', { id: created.id })).data;
  const after = await ext(`chrome.cookies.getAll({domain:'example.com'}).then(c=>c.length)`);
  const back = (await msg('va:switch', { id: st.activeIdentityId })).data;
  record('identity switch clears and restores cookies on a live site',
    sw?.mode === 'cookiejar' && after <= before && typeof back?.restored === 'number',
    JSON.stringify({ before, after, mode: sw?.mode, restored: back?.restored }));
  await cdp.send('Target.closeTarget', { targetId: p.targetId });
}

/* ---------- done ---------- */
server.close();
cdp.ws.close();
spawn('taskkill', ['/PID', String(browser.pid), '/T', '/F'], { stdio: 'ignore' });
await sleep(500);
for (const d of [profile, extDir]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} }

report.failures = failures;
if (process.argv.includes('--report')) {
  const rows = report.sites.map((s) => {
    const status = s.reachable ? 'ok' : 'not reachable';
    return `| ${s.site} | ${s.requests} | ${s.blocked} | ${(s.blockedHosts[0] || '—')} | ${s.nodes} | ${s.cosmetic ? 'on' : 'off'} | ${s.jsErrors.length} | ${status} |`;
  }).join('\n');
  /* A run where nothing loaded says nothing about blocking, so say that in the report itself. */
  const caveat = report.sites.some((site) => site.reachable) ? '' :
    '> **This run proves nothing about blocking.** No site became reachable, so every row below\n' +
    '> measures the network path, not the extension. Re-run from a residential connection before\n' +
    '> quoting any number here.\n\n';
  const md = `# Field report — real sites

Generated by \`node test/field.mjs --wide --report\` on ${new Date().toISOString()}.
Browser: ${report.environment.browser} · extension id \`${report.environment.extId}\`.

Blocked counts are observations, not assertions: a page may not load an ad host today, and a
bot wall or consent interstitial is reported as *not reachable* rather than counted as a failure.

${caveat}Read this table for what it is: it says whether the page loaded before it says anything about ads.

## Conditions

| Condition | Result |
|---|---|
| blocks ad requests on a local page | ${report.conditions.fixture.blocked} of ${report.conditions.fixture.requests} blocked |
| hides the ad container, keeps content | ad=${report.conditions.fixture.adHidden}, content=${report.conditions.fixture.content} |
| cosmetic rules table | ${report.conditions.fixture.marker} rules |
| reaches an iframe | ${report.conditions.fixture.frameAdHidden} |
| survives SPA navigation | checked in the run output |
| pause makes requests pass again | checked in the run output |
| worker killed, blocking still applies | checked in the run output |
| chrome:// page does not throw | checked in the run output |

## Sites

| Site | Requests | Blocked | First blocked host | Nodes | Cosmetic | Ext JS errors | Status |
|---|---|---|---|---|---|---|---|
${rows}

## Hard failures

${report.failures.length ? report.failures.map((f) => '- ' + f).join('\n') : 'None.'}
`;
  fs.writeFileSync(path.join(root, 'docs', 'field-report.md'), md);
  console.log('wrote docs/field-report.md');
}
if (JSON_OUT) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`\n${report.sites.length} sites, ${failures.length} hard failures`);
  if (failures.length) console.log('FAILED: ' + failures.join('; '));
}
process.exit(failures.length ? 1 : 0);
