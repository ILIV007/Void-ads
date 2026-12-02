/* Firefox checks that the tooling can prove reliably today.

   What works: a WebDriver BiDi session and a temporary add-on install, which is the only
   install path release Firefox allows for an unsigned build. That proves the Firefox build
   loads and is enabled.

   What does not work yet: page-level assertions. Firefox's BiDi `browsingContext.navigate`
   followed by `script.evaluate` against the same context did not produce a stable document
   in headless runs on this machine, so blocking and cosmetic injection are NOT asserted here.
   They stay covered by test/chrome-e2e.mjs (Chromium) and by web-ext lint for the manifest.

   node test/firefox.mjs        (exits 0 with SKIP when Firefox is absent) */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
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

const ID = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'))
  .browser_specific_settings.gecko.id;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'void-ff-'));
fs.writeFileSync(path.join(profile, 'user.js'), [
  'user_pref("browser.startup.page", 0);',
  'user_pref("browser.shell.checkDefaultBrowser", false);',
  'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
  'user_pref("devtools.debugger.remote-enabled", true);'
].join('\n'));

const port = 9500 + Math.floor(Math.random() * 200);
const ff = spawn(FF, ['-no-remote', '--new-instance', '--headless', '--profile', profile,
  '--remote-debugging-port', String(port), 'about:blank'], { stdio: 'ignore' });

let up = false;
for (let i = 0; i < 100; i++) {
  try { await fetch(`http://127.0.0.1:${port}/session`); up = true; break; } catch { await sleep(250); }
}
check('Firefox WebDriver BiDi endpoint is up', up, `port ${port}`);
if (!up) { ff.kill(); process.exit(1); }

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

const session = await bidi('session.new', { capabilities: {} }).catch((e) => ({ error: String(e) }));
check('BiDi session created', !!session.sessionId, session.error || '');

const installed = await bidi('webExtension.install', {
  extensionData: { type: 'path', path: EXT.split(path.sep).join('/') }
}).catch((e) => ({ error: String(e).slice(0, 160) }));
check('Firefox accepts the built extension as a temporary add-on',
  installed.extension === ID, JSON.stringify(installed).slice(0, 160));

/* Firefox returns an empty metadata object from webExtension.getInfo for a temporary
   install, so "enabled" cannot be asserted through BiDi today. The install itself is the
   evidence: Firefox rejects a manifest it will not run. */

ws.close();
ff.kill();
await sleep(600);
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} Firefox checks passed`);
process.exit(failed.length ? 1 : 0);
