/* Void Ads — release verification.
   Checks the built artifacts, not the source tree: manifest permissions,
   compiled rules, generated cosmetics, size budget and build provenance.
   Run with: npm run verify */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'filters.config.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const issues = [];
const ok = (name, condition, detail = '') => {
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
  if (!condition) issues.push(name);
};

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

/* --- compiled artifacts --- */
const rulesPath = path.join(root, config.outputs.rules);
const rulesRaw = fs.readFileSync(rulesPath, 'utf8');
const rules = JSON.parse(rulesRaw);
const ids = rules.map((r) => r.id);
ok('rules parse as JSON array', Array.isArray(rules), String(rules.length));
ok('rule ids are unique', new Set(ids).size === ids.length);
ok('rule ids are contiguous from 1', ids[0] === 1 && ids[ids.length - 1] === ids.length);
ok('rules stay under the static cap', rules.length <= config.limits.maxStaticRules, String(rules.length));
ok('every rule has action and condition', rules.every((r) => r.action && r.condition));
ok('blocking rules carry a urlFilter or regexFilter',
  rules.every((r) => r.action.type === 'allow' || r.condition.urlFilter || r.condition.regexFilter));
ok('allow rules outrank block rules',
  rules.filter((r) => r.action.type === 'allow').every((r) => r.priority >= 3));

const cosmeticRaw = fs.readFileSync(path.join(root, config.outputs.cosmetics), 'utf8');
const cosmeticSandbox = { globalThis: {} };
new Function('globalThis', cosmeticRaw)(cosmeticSandbox.globalThis);
const cosmetics = cosmeticSandbox.globalThis.VoidCosmetics;
ok('cosmetic module evaluates', !!(cosmetics && cosmetics.generic && cosmetics.map));
ok('generic selectors are strings', (cosmetics?.generic || []).every((s) => typeof s === 'string' && s.length > 0));
ok('domain selectors are arrays of strings',
  Object.values(cosmetics?.map || {}).every((list) => Array.isArray(list) && list.every((s) => typeof s === 'string')));

/* --- provenance --- */
const buildInfo = JSON.parse(fs.readFileSync(path.join(root, config.outputs.buildInfo), 'utf8'));
ok('build info checksum matches rules', buildInfo.sha256.rules === sha256(rulesRaw));
ok('build info checksum matches cosmetics', buildInfo.sha256.cosmetics === sha256(cosmeticRaw));
ok('build info records all sources', buildInfo.sources.length === config.sources.length);

/* --- dist parity --- */
const expectedPermissions = [
  'storage', 'cookies', 'scripting', 'tabs',
  'declarativeNetRequest', 'declarativeNetRequestFeedback', 'contextMenus'
];
for (const target of ['chrome', 'firefox']) {
  const dir = path.join(root, 'dist', target);
  const manifestPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) { ok(`${target}: manifest exists`, false); continue; }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  ok(`${target}: manifest version matches package`,
    manifest.version === pkg.version, `${manifest.version} vs ${pkg.version}`);
  const extra = manifest.permissions.filter((p) => !expectedPermissions.includes(p) && p !== 'contextualIdentities');
  const missing = expectedPermissions.filter((p) => !manifest.permissions.includes(p));
  ok(`${target}: permission set is exact`, extra.length === 0 && missing.length === 0,
    `extra [${extra}] missing [${missing}]`);
  ok(`${target}: activeTab is gone`, !manifest.permissions.includes('activeTab'));
  ok(`${target}: ships the compiled ruleset`,
    fs.existsSync(path.join(dir, 'rules', 'void-ads.json')));
  ok(`${target}: ships compiled cosmetics`,
    fs.existsSync(path.join(dir, 'content', 'generated-cosmetics.js')));

  const files = [];
  const walk = (d, rel = '') => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name), r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(p, r); else files.push({ p, r });
    }
  };
  walk(dir);
  const bytes = files.reduce((sum, f) => sum + fs.statSync(f.p).size, 0);
  const jsBytes = files.filter((f) => f.r.endsWith('.js'))
    .reduce((sum, f) => sum + fs.statSync(f.p).size, 0);
  ok(`${target}: stays under 512 KB installed`, bytes < 512 * 1024,
    `${(bytes / 1024).toFixed(0)} KB, ${files.length} files, ${(jsBytes / 1024).toFixed(0)} KB JS`);
  ok(`${target}: no runtime filter engine`,
    !files.some((f) => /adblocker|agtree|dnr-converter|filter-compiler/.test(f.r)));
  /* Match real imports only: the docs and comments are allowed to name the parser. */
  const bundled = files.filter((f) => f.r.endsWith('.js') || f.r.endsWith('.html'))
    .map((f) => fs.readFileSync(f.p, 'utf8')).join('\n');
  ok(`${target}: no parser import in shipped code`,
    !/(?:import|require)\s*\(?\s*['\"]@(?:adguard|ghostery)\//.test(bundled));

  /* Shipped rules must be the compiled artifact, not a stale copy. */
  const distRules = path.join(dir, 'rules', 'void-ads.json');
  ok(`${target}: ruleset matches the compiled source`,
    fs.existsSync(distRules) && fs.readFileSync(distRules, 'utf8') === rulesRaw);
  const distCosmetics = path.join(dir, 'content', 'generated-cosmetics.js');
  ok(`${target}: cosmetics match the compiled source`,
    fs.existsSync(distCosmetics) && fs.readFileSync(distCosmetics, 'utf8') === cosmeticRaw);

  /* Chrome-only entry points must not be copied into the Firefox build. */
  if (target === 'firefox') {
    ok('firefox: no service worker entry shipped',
      !fs.existsSync(path.join(dir, 'background', 'sw.js')));
    ok('firefox: manifest uses background.scripts',
      !!manifest.background && Array.isArray(manifest.background.scripts));
  }
  if (target === 'chrome') {
    ok('chrome: manifest uses a service worker',
      !!(manifest.background && manifest.background.service_worker));
  }
}

console.log(issues.length ? `\nVERIFY: FAILED (${issues.length})` : '\nVERIFY: OK');
process.exitCode = issues.length ? 1 : 0;
