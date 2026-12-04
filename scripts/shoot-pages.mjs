/* Screenshot every extension page so the design can be reviewed, not assumed.
   Launches a throwaway Chrome, loads dist/chrome over CDP, and captures the
   popup and the settings page in light and dark.

   Usage: node scripts/shoot-pages.mjs [outDir] */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH || (process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : '/usr/bin/google-chrome');
const root = path.resolve(import.meta.dirname, '..');
const extDir = path.join(root, 'dist', 'chrome');
const outDir = path.resolve(process.argv[2] || path.join(root, '.shots'));
const PORT = 9455;
const BS = process.platform === 'win32' ? String.fromCharCode(92) : '/';

if (!fs.existsSync(path.join(extDir, 'manifest.json'))) {
  console.error('build first: npm run build');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'void-ads-shots-'));

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('ws failed')); });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (raw) => {
    const msg = JSON.parse(raw.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    }
  };
  return {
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

async function waitFor(fn, ms = 25000, every = 250) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v; } catch (_) {}
    await sleep(every);
  }
  return null;
}

const getJson = async (p) => (await fetch(`http://127.0.0.1:${PORT}${p}`)).json();
const putJson = async (p) => (await fetch(`http://127.0.0.1:${PORT}${p}`, { method: 'PUT' })).json();

/* Both pages apply the theme they find in storage on load, so media emulation alone
   is not enough (the explicit choice wins) and setting dataset after load races the
   page. Write the preference itself, then reload. */
async function forceTheme(tab, scheme) {
  await tab.send('Runtime.evaluate', {
    expression: `chrome.storage.local.get(['settings']).then((s) =>
      chrome.storage.local.set({ settings: Object.assign({}, s.settings, { theme: '${scheme}' }) }))`,
    awaitPromise: true
  });
}

async function shoot(extId, page, file, scheme, width, height) {
  const target = await putJson(`/json/new?chrome-extension://${extId}/${page}`);
  const tab = await connect(target.webSocketDebuggerUrl);
  await tab.send('Runtime.enable');
  await tab.send('Page.enable');
  await tab.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 2, mobile: false
  });
  await tab.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: scheme }]
  });
  await forceTheme(tab, scheme);
  await tab.send('Page.reload', { ignoreCache: true });
  await sleep(1800);
  const themeNow = await tab.send('Runtime.evaluate', {
    expression: `document.documentElement.dataset.theme + ' | ' + getComputedStyle(document.body).backgroundColor`,
    returnByValue: true
  });
  console.log(`  ${path.basename(file)} theme=${themeNow.result.value}`);
  const shot = await tab.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
  fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
  tab.close();
  console.log(`${path.basename(file)} (${width * 2}x${height * 2}, ${scheme})`);
}

let chrome;
try {
  fs.mkdirSync(outDir, { recursive: true });
  chrome = spawn(CHROME, [
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${PORT}`,
    '--enable-unsafe-extension-debugging',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    'about:blank'
  ], { stdio: 'ignore' });

  const version = await waitFor(() => getJson('/json/version'), 30000);
  if (!version) throw new Error('no CDP');
  const browser = await connect(version.webSocketDebuggerUrl);
  const loaded = await browser.send('Extensions.loadUnpacked', { path: extDir.replaceAll('/', BS) });
  const extId = loaded.id;
  browser.close();
  console.log(`extension ${extId}`);
  await sleep(1500);

  /* The popup reads the ACTIVE tab, so it has to be screenshotted from a
     background tab while a real page owns the foreground. Otherwise every shot
     says "This page" and the per-site controls render disabled. */
  async function shootPopup(file, scheme) {
    const siteTarget = await putJson('/json/new?https://example.com');
    const site = await connect(siteTarget.webSocketDebuggerUrl);
    await site.send('Page.enable');
    await sleep(1200);

    const target = await putJson(`/json/new?chrome-extension://${extId}/popup/popup.html`);
    const tab = await connect(target.webSocketDebuggerUrl);
    await tab.send('Runtime.enable');
    await tab.send('Page.enable');

    await fetch(`http://127.0.0.1:${PORT}/json/activate/${siteTarget.id}`);
    await sleep(400);
    await forceTheme(tab, scheme);
    await tab.send('Page.reload', { ignoreCache: true });
    await sleep(1600);

    await tab.send('Emulation.setDeviceMetricsOverride', {
      width: 380, height: 480, deviceScaleFactor: 2, mobile: false
    });
    await tab.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: scheme }]
    });

    async function waitForSiteLine(expected, tries = 40) {
      for (let i = 0; i < tries; i++) {
        const probe = await tab.send('Runtime.evaluate', {
          expression: `(document.getElementById('site') || {}).textContent || ''`,
          returnByValue: true
        });
        const value = probe.result && probe.result.value;
        if (value === expected) return true;
        await sleep(150);
      }
      return false;
    }
    const painted = await waitForSiteLine('example.com');
    if (!painted) console.warn('popup did not settle on the site line');

    /* Design-review data: a clean profile matches no trackers, which would leave
       the counter and the stopped list empty in every screenshot. */
    await tab.send('Runtime.evaluate', {
      expression: `(() => {
        const rows = [['doubleclick.net', 9], ['googletagmanager.com', 6], ['criteo.com', 4]];
        const list = document.getElementById('stopped-list');
        list.textContent = '';
        for (const [domain, n] of rows) {
          const li = document.createElement('li');
          const dot = document.createElement('span'); dot.className = 'stopped-dot';
          const name = document.createElement('span'); name.className = 'domain'; name.textContent = domain;
          const count = document.createElement('span'); count.className = 'n'; count.textContent = String(n);
          li.append(dot, name, count); list.append(li);
        }
        document.getElementById('stopped').hidden = false;
        document.getElementById('stopped-total').textContent = '24 total';
        document.getElementById('count').textContent = '24';
        document.getElementById('ring').style.strokeDashoffset = String(327 * (1 - 0.48));
        document.getElementById('sub').textContent = '24 requests stopped before loading.';
      })()`
    });
    await sleep(300);

    await tab.send('Page.bringToFront');
    await sleep(400);
    const shot = await tab.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 380, height: 480, scale: 1 } });
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    tab.close();
    site.close();
    console.log(`${path.basename(file)} (380x480, ${scheme}, demo state)`);
  }

  await shootPopup(path.join(outDir, 'popup-light.png'), 'light');
  await shootPopup(path.join(outDir, 'popup-dark.png'), 'dark');
  await shoot(extId, 'options/options.html', path.join(outDir, 'options-light.png'), 'light', 940, 1500);
  await shoot(extId, 'options/options.html', path.join(outDir, 'options-dark.png'), 'dark', 940, 1500);
} catch (error) {
  console.error('ERROR ' + error.message);
  process.exitCode = 1;
} finally {
  if (chrome) { try { chrome.kill(); } catch (_) {} }
  await sleep(800);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
}
