/* Firefox checks against a live browser, not against a manifest.

   Install: the temporary add-on is the only unsigned install release Firefox allows, so "Firefox
   accepts the built manifest and runs it" is the assertion.

   Page level: a real page is loaded with the add-on installed and three things are observed.
     1. the cosmetic sheet the content script injects, and the ad container it hides;
     2. the page's own same-origin request still loads (the page is not broken);
     3. a request to a known ad host never reaches the proxy the browser is configured to use,
        while a request to an ordinary host does. A blocked request is cancelled in the browser,
        so it cannot appear in the proxy log — that is network-level evidence of blocking.

   Why a proxy: Firefox refuses BiDi navigation to moz-extension:// pages ("unsupported operation"),
   so the add-on's own API cannot be queried from the outside. The proxy observes the browser
   instead of asking it.

   node test/firefox.mjs        (exits 0 with SKIP when Firefox is absent) */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const EXT = path.join(root, 'dist', 'firefox');
const FF = process.env.FIREFOX_PATH || (process.platform === 'win32'
  ? 'C:/Program Files/Mozilla Firefox/firefox.exe'
  : '/usr/bin/firefox');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

if (!fs.existsSync(EXT)) { console.log('SKIP  run npm run build first'); process.exit(0); }
if (!fs.existsSync(FF)) { console.log('SKIP  firefox is not installed'); process.exit(0); }

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64'
);

/* ---------- the page under test ---------- */
const PAGE_PORT = 8891;
const page = http.createServer((req, res) => {
  if (req.url === '/control.png') {
    res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': PIXEL.length });
    res.end(PIXEL);
    return;
  }
  if (req.url === '/probe.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><meta charset="utf-8"><title>probe</title>
<style>.ad-banner{width:60px;height:20px;background:#ccc}</style></head><body>
<h1>probe</h1>
<div class="ad-banner" id="ad-slot">ad</div>
<img src="https://doubleclick.net/pixel.gif?x=1" width="1" height="1" alt="">
<script src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js" async></script>
<img src="https://example.org/ctl.png" width="1" height="1" alt="https control">
<img src="http://127.0.0.1:${PAGE_PORT}/control.png" width="1" height="1" alt="local control">
</body></html>`);
    return;
  }
  res.writeHead(404); res.end('no');
});
page.on('error', (err) => {
  console.log(`SKIP  probe page server could not listen on ${PAGE_PORT}: ${err.message}`);
  process.exit(0);
});
await new Promise((r) => page.listen(PAGE_PORT, '127.0.0.1', r));

/* ---------- the proxy that records where the browser actually went ---------- */
const PROXY_PORT = 8892;
const proxyLog = [];
const proxy = http.createServer((req, res) => {
  proxyLog.push(`http ${req.url}`);
  res.writeHead(204); res.end();
});
proxy.on('connect', (req, socket) => {
  proxyLog.push(`connect ${req.url}`);
  socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
});
proxy.on('error', (err) => {
  console.log(`SKIP  proxy could not listen on ${PROXY_PORT}: ${err.message}`);
  process.exit(0);
});
await new Promise((r) => proxy.listen(PROXY_PORT, '127.0.0.1', r));

const ID = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'))
  .browser_specific_settings.gecko.id;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'void-ff-'));
fs.writeFileSync(path.join(profile, 'user.js'), [
  'user_pref("browser.startup.page", 0);',
  'user_pref("browser.shell.checkDefaultBrowser", false);',
  'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
  'user_pref("devtools.debugger.remote-enabled", true);',
  'user_pref("devtools.debugger.prompt-connection", false);',
  'user_pref("network.proxy.type", 1);',
  `user_pref("network.proxy.http", "127.0.0.1");`,
  `user_pref("network.proxy.http_port", ${PROXY_PORT});`,
  `user_pref("network.proxy.ssl", "127.0.0.1");`,
  `user_pref("network.proxy.ssl_port", ${PROXY_PORT});`,
  'user_pref("network.proxy.no_proxies_on", "127.0.0.1,localhost");',
  'user_pref("network.proxy.failover_direct", false);'
].join('\n'));

const port = 9500 + Math.floor(Math.random() * 200);
const ff = spawn(FF, ['-no-remote', '--new-instance', '--headless', '--profile', profile,
  '--remote-debugging-port', String(port), 'about:blank'], { stdio: 'ignore' });

/* A closed loopback port costs a connect timeout per fetch on Windows, so give each attempt a
   short deadline instead of the fetch default. */
let up = false;
for (let i = 0; i < 120 && !up; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/session`, { signal: AbortSignal.timeout(500) });
    if (r.status) up = true;
  } catch { await sleep(250); }
}
check('Firefox WebDriver BiDi endpoint is up', up, `port ${port}`);
if (!up) {
  /* The browser never started: an environment problem (container, snap wrapper), not a result. */
  console.log('SKIP  Firefox did not expose a BiDi endpoint; headless launch is not usable here');
  ff.kill(); page.close(); proxy.close();
  process.exit(0);
}

const ws = new WebSocket(`ws://127.0.0.1:${port}/session`);
let seq = 0;
const pend = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    const { resolve, reject } = pend.get(m.id);
    pend.delete(m.id);
    m.type === 'error' ? reject(new Error(m.error + ': ' + m.message)) : resolve(m.result);
  }
};
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
const bidi = (method, params = {}) => new Promise((res, rej) => {
  const id = ++seq;
  pend.set(id, { resolve: res, reject: rej });
  ws.send(JSON.stringify({ id, method, params }));
});

/* Firefox serialises BiDi values as [key, value] pairs, so whatever is read is JSON text. */
const evaluate = async (context, expression) => {
  const out = await bidi('script.evaluate', {
    expression, target: { context }, awaitPromise: true, resultOwnership: 'none'
  }).catch((e) => ({ error: String(e) }));
  if (out && out.error) return { error: out.error };
  const value = out && out.result ? out.result.value : undefined;
  if (value === undefined) return { error: 'no result from the page' };
  try { return JSON.parse(value); } catch { return { raw: value }; }
};

const session = await bidi('session.new', { capabilities: {} }).catch((e) => ({ error: String(e) }));
check('BiDi session created', !!session.sessionId, session.error || '');

const installed = await bidi('webExtension.install', {
  extensionData: { type: 'path', path: EXT.split(path.sep).join('/') }
}).catch((e) => ({ error: String(e).slice(0, 160) }));
check('Firefox accepts the built extension as a temporary add-on',
  installed.extension === ID, JSON.stringify(installed).slice(0, 160));

const tab = await bidi('browsingContext.create', { type: 'tab' }).catch((e) => ({ error: String(e) }));
check('a tab can be opened', !!tab.context, tab.context || tab.error);

await bidi('browsingContext.navigate', {
  context: tab.context, url: `http://127.0.0.1:${PAGE_PORT}/probe.html`, wait: 'complete'
}).catch(() => {});
await sleep(3500);

const state = await evaluate(tab.context, `JSON.stringify({
  cosmetic: !!document.getElementById('void-ads-cosmetic'),
  selectors: ((document.getElementById('void-ads-cosmetic') || {}).textContent || '').slice(0, 80),
  adHidden: getComputedStyle(document.getElementById('ad-slot')).display === 'none',
  localControl: [...document.images].some((i) => i.src.includes('/control.png') && i.naturalWidth > 0)
})`);
check('the content script injected its cosmetic sheet', state.cosmetic === true, state.selectors || '');
check('the ad container is hidden by that sheet', state.adHidden === true);
check('the page itself still works', state.localControl === true);

const sawAd = proxyLog.some((line) => /doubleclick\.net|googlesyndication\.com/.test(line));
const sawControl = proxyLog.some((line) => /example\.org/.test(line));
check('the browser reached the control host through the proxy', sawControl === true,
  proxyLog.filter((l) => l.includes('example.org')).slice(0, 1).join(''));
check('no request to the ad hosts left the browser', sawAd === false,
  proxyLog.filter((l) => /doubleclick|googlesyndication/.test(l)).slice(0, 2).join(' | '));

ws.close();
ff.kill();
page.close();
proxy.close();
await sleep(500);
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} Firefox checks passed`);
process.exit(failed.length ? 1 : 0);
