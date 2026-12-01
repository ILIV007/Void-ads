import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const src = path.join(root, 'src');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const base = {
  name: 'Void Ads',
  version: pkg.version,
  description: 'Blocks ads, removes consent banners, and switches isolated identities.',
  manifest_version: 3,
  /* activeTab was dropped: <all_urls> host access already covers the clipboard
     bridge, so the extra grant bought nothing and widened the install prompt. */
  permissions: [
    'storage', 'cookies', 'scripting', 'tabs',
    'declarativeNetRequest', 'declarativeNetRequestFeedback', 'contextMenus'
  ],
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

const chrome = {
  ...base,
  background: { service_worker: 'background/sw.js' },
  minimum_chrome_version: '116'
};

const firefox = {
  ...base,
  permissions: [...base.permissions, 'contextualIdentities'],
  background: {
    scripts: [
      'shared/api.js',
      'shared/messages.js',
      'shared/updates.js',
      'background/identities.js',
      'background/blocker.js',
      'background/bridge.js',
      'background/tracker.js',
      'background/updater.js',
      'background/main.js'
    ]
  },
  browser_specific_settings: {
    gecko: { id: 'void-ads@local', strict_min_version: '128.0' }
  }
};

const copyTree = (from, to, skip = []) => {
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (skip.includes(e.name)) continue;
    if (e.isDirectory()) { fs.mkdirSync(b, { recursive: true }); copyTree(a, b, skip); }
    else fs.copyFileSync(a, b);
  }
};

for (const [name, manifest] of Object.entries({ chrome, firefox })) {
  const out = path.join(root, 'dist', name);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  /* background/sw.js is the Chrome MV3 entry point; Firefox loads the same
     modules through manifest.background.scripts. */
  /* icon256 and icon512 are store and README art, not extension payload. */
  const skip = [
    'icon256.png', 'icon512.png', 'icon256-off.png', 'icon512-off.png',
    /* the header marks are inline SVG, so the standalone logo files are repo art */
    'logo.svg', 'logo-off.svg'
  ];
  if (name !== 'chrome') skip.push('sw.js');
  copyTree(src, out, skip);
  fs.mkdirSync(path.join(out, 'rules'), { recursive: true });
  fs.copyFileSync(path.join(root, 'rules', 'void-ads.json'), path.join(out, 'rules', 'void-ads.json'));
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log('built', path.relative(root, out), 'v' + manifest.version);
}
