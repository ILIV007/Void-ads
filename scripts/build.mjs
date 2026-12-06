/* Emit every release target from one source tree.

   dist/
     chrome  edge  brave  opera  vivaldi  safari   Chromium payload (MV3 service worker)
     firefox                                       MV3 event page (background.scripts)
     universal                                     one package, both background forms

   The Chromium family shares a payload; only minimum_chrome_version differs, which is
   what each store actually validates. `universal` declares both a service worker
   (Chromium uses it) and background.scripts (Firefox uses it) — Chrome loads it and
   ignores `scripts`, Firefox 128+ warns about `service_worker` and ignores it.
   Both behaviours were verified, not assumed.

   Usage: node scripts/build.mjs [target...] */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

/* The drawn set is compiled into src/shared/glyphs.js before anything is copied,
   so dist always matches the sources it was built from. */
execFileSync(process.execPath, [path.join(import.meta.dirname, 'make-glyphs.mjs')], { stdio: 'inherit' });
const src = path.join(root, 'src');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const chromiumPermissions = [
  'storage', 'cookies', 'scripting', 'tabs',
  'declarativeNetRequest', 'declarativeNetRequestFeedback', 'contextMenus'
];

const base = {
  name: 'Void Ads',
  version: pkg.version,
  description: 'Blocks ads, removes consent banners, and switches isolated identities.',
  manifest_version: 3,
  host_permissions: ['<all_urls>'],
  content_scripts: [
    {
      matches: ['<all_urls>'],
      js: ['shared/api.js', 'shared/messages.js', 'content/generated-cosmetics.js', 'content/cosmetic.js'],
      run_at: 'document_start',
      all_frames: true,
      match_about_blank: true
    },
    {
      matches: ['<all_urls>'],
      js: ['shared/api.js', 'shared/messages.js', 'content/autoconsent.js'],
      run_at: 'document_start'
    },
    {
      matches: ['<all_urls>'],
      js: ['content/scriptlets.js'],
      run_at: 'document_idle',
      world: 'MAIN'
    }
  ],
  icons: {
    16: 'icons/icon16.png',
    32: 'icons/icon32.png',
    48: 'icons/icon48.png',
    128: 'icons/icon128.png'
  },
  action: {
    default_popup: 'popup/popup.html',
    default_title: 'Void Ads',
    default_icon: {
      16: 'icons/icon16.png',
      32: 'icons/icon32.png',
      48: 'icons/icon48.png',
      128: 'icons/icon128.png'
    }
  },
  options_ui: { page: 'options/options.html', open_in_tab: true },
  declarative_net_request: {
    rule_resources: [{ id: 'void-ads', enabled: true, path: 'rules/void-ads.json' }]
  },
  commands: {
    'copy-identity': {
      suggested_key: { default: 'Ctrl+Shift+4', mac: 'Command+Shift+4' },
      description: 'Copy the selection and remember it for the active identity'
    },
    'paste-identity': {
      suggested_key: { default: 'Ctrl+Shift+5', mac: 'Command+Shift+5' },
      description: 'Paste the remembered text into the focused field'
    },
    'cycle-identity': {
      suggested_key: { default: 'Ctrl+Shift+3', mac: 'Command+Shift+3' },
      description: 'Switch to the next identity'
    }
  }
};

const FIREFOX_BACKGROUND = [
  'shared/api.js',
  'shared/messages.js',
  'shared/ranges.js',
  'shared/updates.js',
  'background/identities.js',
  'background/blocker.js',
  'background/bridge.js',
  'background/tracker.js',
  'background/updater.js',
  'background/main.js'
];

const gecko = {
  id: 'void-ads@iliv007',
  strict_min_version: '128.0',
  /* Firefox 140+ asks for a data-consent declaration; nothing leaves the device. */
  data_collection_permissions: { required: ['none'] }
};

const chromium = (version = '116') => ({
  ...base,
  permissions: chromiumPermissions,
  background: { service_worker: 'background/sw.js' },
  minimum_chrome_version: version
});

const firefox = {
  ...base,
  permissions: [...chromiumPermissions, 'contextualIdentities'],
  background: { scripts: FIREFOX_BACKGROUND },
  browser_specific_settings: { gecko }
};

/* Both background forms in one manifest. Chromium picks service_worker, Firefox
   picks scripts. contextualIdentities is unknown to Chromium, which ignores it
   with a manifest warning — verified by loading this exact manifest in Chrome 158
   and by web-ext lint (WARNING, not ERROR, on /background/service_worker). */
const universal = {
  ...base,
  permissions: [...chromiumPermissions, 'contextualIdentities'],
  background: { service_worker: 'background/sw.js', scripts: FIREFOX_BACKGROUND },
  minimum_chrome_version: '116',
  browser_specific_settings: { gecko }
};

const TARGETS = {
  chrome: chromium('116'),
  edge: chromium('116'),
  brave: chromium('116'),
  opera: chromium('102'),
  vivaldi: chromium('116'),
  safari: chromium('116'), // input for safari-web-extension-converter on macOS
  firefox,
  universal
};

const copyTree = (from, to, skip = []) => {
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (skip.includes(e.name)) continue;
    if (e.isDirectory()) { fs.mkdirSync(b, { recursive: true }); copyTree(a, b, skip); }
    else fs.copyFileSync(a, b);
  }
};

const rules = path.join(root, 'rules', 'void-ads.json');
if (!fs.existsSync(rules)) {
  console.error('rules/void-ads.json missing — run npm run build:filters first');
  process.exit(1);
}

const wanted = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const names = wanted.length ? wanted : Object.keys(TARGETS);
for (const name of names) {
  const manifest = TARGETS[name];
  if (!manifest) { console.error('unknown target', name, '— one of', Object.keys(TARGETS).join(', ')); process.exit(1); }
  const out = path.join(root, 'dist', name);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  /* icon256/512 and logo.svg are store and site art, not extension payload.
     sw.js is the Chromium entry point only; Firefox and universal load the
     module list instead, and shipping an unused entry point is dead weight. */
  const skip = ['icon256.png', 'icon512.png', 'icon256-off.png', 'icon512-off.png', 'logo.svg', 'logo-off.svg', 'ui'];
  if (name === 'firefox') skip.push('sw.js');
  copyTree(src, out, skip);
  fs.mkdirSync(path.join(out, 'rules'), { recursive: true });
  fs.copyFileSync(rules, path.join(out, 'rules', 'void-ads.json'));
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
  const kb = (fs.readdirSync(path.join(out, 'rules')) && fs.statSync(path.join(out, 'rules', 'void-ads.json')).size / 1024).toFixed(0);
  console.log(`built dist/${name.padEnd(9)} v${manifest.version}  rules ${kb} KB  ${manifest.background.service_worker ? 'service worker' : 'event page'}${manifest.background.scripts && manifest.background.service_worker ? ' + event page' : ''}`);
}
