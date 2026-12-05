/* Store listing shots: frames that put one real UI capture next to one line of copy.

   Two sizes are written, because the stores disagree: 2560×1600 (2× of 1280×800) for AMO, which
   takes up to 2560 wide, and a literal 1280×800 for Edge and Chrome, which reject anything else.

   Evidence, not marketing: every frame contains a screenshot of the built extension (docs/shots),
   rendered at 2× so the store thumbnail stays sharp. Chrome does the compositing, so there is no
   image library in the dependency tree.

   node scripts/store-shots.mjs [outDir]        (default store/screenshots) */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const outDir = path.resolve(process.argv[2] || path.join(root, 'store', 'screenshots'));
const CHROME = process.env.CHROME_PATH || (process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : '/usr/bin/google-chrome');

const shots = [
  {
    file: '01-popup-dark.png',
    mode: 'side',
    title: 'What it stopped, on the site you are on',
    sub: 'Per-tab count, the hosts behind it, and a one-tap pause that does not touch your settings.',
    image: 'docs/shots/popup-dark.png',
    css: 'height:640px;box-shadow:0 40px 90px rgba(0,0,0,.85)'
  },
  {
    file: '02-popup-light.png',
    mode: 'side',
    title: 'Light or dark, and nothing in colour',
    sub: 'The whole interface is black, white and grey. Identities are told apart by a drawn glyph, not a hue.',
    image: 'docs/shots/popup-light.png',
    css: 'height:640px;box-shadow:0 40px 90px rgba(0,0,0,.6)'
  },
  {
    file: '03-settings.png',
    mode: 'bleed',
    title: 'Five switches, no dashboard',
    sub: 'Blocking, cosmetic filtering, cookie banners, scriptlets and containers. Identities, an allowlist, JSON export.',
    image: 'docs/shots/options-dark.png',
    css: 'width:844px;display:block'
  }
];

const head = `<!doctype html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box;margin:0;padding:0}
  html,body{width:1280px;height:800px;overflow:hidden;background:#000;color:#fff;
    font-family:"Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
  .grid{position:absolute;inset:0;
    background-image:linear-gradient(#101010 1px,transparent 1px),linear-gradient(90deg,#101010 1px,transparent 1px);
    background-size:64px 64px}
  h1{font-size:38px;line-height:1.15;font-weight:650;letter-spacing:-.012em;margin-bottom:18px;max-width:22ch}
  p.sub{font-size:17px;line-height:1.55;color:#9a9a9a;max-width:40ch}
  .rule{width:56px;height:2px;background:#fff;margin-bottom:26px}
  .badge{position:absolute;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#6d6d6d}
  .side{position:relative;display:grid;grid-template-columns:1fr 480px;height:100%;align-items:center;padding:0 72px;gap:56px}
  .side .card{border-radius:16px;overflow:hidden;border:1px solid #262626;display:flex;align-items:center;justify-content:center;justify-self:end}
  .side .badge{left:72px;bottom:52px}
  .bleed{position:absolute;inset:0}
  .bleed .copy{position:absolute;left:72px;top:236px;width:344px}
  .bleed .panel{position:absolute;left:452px;top:104px;right:0;bottom:0;overflow:hidden;background:#050505;
    border-top:1px solid #2a2a2a;border-left:1px solid #2a2a2a;border-top-left-radius:14px}
  .bleed .panel img{display:block;margin-left:-14px}
  .bleed .fade{position:absolute;left:452px;right:0;bottom:0;height:170px;
    background:linear-gradient(to bottom,rgba(0,0,0,0),#000 84%)}
  .bleed .badge{left:72px;bottom:52px}
</style></head><body><div class="grid"></div>`;

const side = (s) => `
  <div class="side">
    <div><div class="rule"></div><h1>${s.title}</h1><p class="sub">${s.sub}</p></div>
    <div class="card"><img src="${fileUrl(s.image)}" style="${s.css}"></div>
  </div>
  <div class="badge">Void Ads · local only · no account</div>`;

const bleed = (s) => `
  <div class="bleed">
    <div class="copy"><div class="rule"></div><h1 style="font-size:32px">${s.title}</h1><p class="sub">${s.sub}</p></div>
    <div class="panel"><img src="${fileUrl(s.image)}" style="${s.css}"></div>
    <div class="fade"></div>
    <div class="badge">Void Ads · local only · no account</div>
  </div>`;

function fileUrl(rel) {
  return 'file:///' + path.join(root, rel).split(path.sep).join('/');
}

if (!fs.existsSync(CHROME)) {
  console.log(`SKIP  chrome not found at ${CHROME}`);
  process.exit(0);
}
for (const s of shots) {
  if (!fs.existsSync(path.join(root, s.image))) {
    console.log(`SKIP  ${s.image} is missing — run npm run shots first`);
    process.exit(1);
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'void-store-shots-'));
fs.mkdirSync(outDir, { recursive: true });

for (const s of shots) {
  const html = path.join(tmp, s.file.replace('.png', '.html'));
  fs.writeFileSync(html, head + (s.mode === 'side' ? side(s) : bleed(s)) + '</body></html>');
  for (const [scale, name] of [[2, s.file], [1, s.file.replace('.png', '-1280.png')]]) {
    const out = path.join(outDir, name);
    await new Promise((resolve, reject) => {
      const p = spawn(CHROME, [
        '--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files',
        `--force-device-scale-factor=${scale}`, '--window-size=1280,800',
        `--screenshot=${out}`, 'file:///' + html.split(path.sep).join('/')
      ], { stdio: 'ignore' });
      p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`chrome exited ${code}`))));
    });
    const b = fs.readFileSync(out);
    console.log(`${name}  ${b.readUInt32BE(16)}x${b.readUInt32BE(20)}  ${Math.round(b.length / 1024)} KB`);
  }
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`store shots written to ${outDir}`);
