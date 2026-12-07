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

/* --- privacy claims asserted, not asserted in prose --- */
const srcFiles = [];
(function walkSrc(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkSrc(full);
    else if (entry.name.endsWith('.js')) srcFiles.push(full);
  }
}(path.join(root, 'src')));

const fetchCallers = srcFiles.filter((f) => /\bfetch\s*\(/.test(fs.readFileSync(f, 'utf8')))
  .map((f) => path.relative(root, f).replaceAll('\\', '/'));
ok('the optional filter update is the only outbound request',
  fetchCallers.every((f) => f === 'src/background/updater.js'), fetchCallers.join(', '));

const TELEMETRY = /google-analytics|googletagmanager|segment\.io|amplitude\.com|mixpanel|sentry\.io|fullstory|logrocket|hotjar\.com/i;
const telemetryHits = srcFiles.filter((f) => TELEMETRY.test(fs.readFileSync(f, 'utf8')))
  .map((f) => path.relative(root, f).replaceAll('\\', '/'));
ok('no telemetry endpoint in the extension source', telemetryHits.length === 0, telemetryHits.join(', '));

/* --- compiled artifacts --- */
const rulesPath = path.join(root, config.outputs.rules);
const rulesRaw = fs.readFileSync(rulesPath, 'utf8');
const rules = JSON.parse(rulesRaw);
const ids = rules.map((r) => r.id);
ok('rules parse as JSON array', Array.isArray(rules), String(rules.length));
ok('rule ids are unique', new Set(ids).size === ids.length);
ok('rule ids are contiguous from 1', ids[0] === 1 && ids[ids.length - 1] === ids.length);
ok('rules stay under the static cap', rules.length <= config.limits.maxStaticRules, String(rules.length));
/* Chrome refuses a dynamic rule whose id already exists in an enabled static ruleset, so the static
   list must end below the dynamic allow range declared in src/shared/ranges.js. */
const rangesSrc = fs.readFileSync(path.join(root, 'src', 'shared', 'ranges.js'), 'utf8');
const numberFromRanges = (key) => {
  const hit = rangesSrc.match(new RegExp(key + "[:]\\s*(\\d+)"));
  return hit ? Number(hit[1]) : NaN;
};
const STATIC_MAX = numberFromRanges("STATIC_MAX");
const ALLOW_BASE = numberFromRanges("ALLOW_BASE");
const REMOTE_BASE = numberFromRanges("REMOTE_BASE");
ok('ranges.js declares all three id ranges',
  Number.isFinite(STATIC_MAX) && Number.isFinite(ALLOW_BASE) && Number.isFinite(REMOTE_BASE));
ok('static rule ids end below the remote range',
  Math.max(...ids) <= STATIC_MAX && STATIC_MAX < REMOTE_BASE,
  `max ${Math.max(...ids)} / cap ${STATIC_MAX}`);
ok('static rule ids cannot reach the allow range', STATIC_MAX < ALLOW_BASE);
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
const distRoot = path.join(root, 'dist');
const targets = fs.existsSync(distRoot)
  ? fs.readdirSync(distRoot).filter((d) => fs.existsSync(path.join(distRoot, d, 'manifest.json'))).sort()
  : [];
ok('every release target was built', targets.length >= 8, targets.join(','));
const CHROMIUM_FAMILY = ['chrome', 'edge', 'brave', 'opera', 'vivaldi', 'safari'];
for (const target of targets) {
  const dir = path.join(distRoot, target);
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
  /* both icon states must ship: blocker.js swaps them through action.setIcon */
  const iconStates = ['16', '32', '48', '128'].every((size) =>
    fs.existsSync(path.join(dir, 'icons', `icon${size}.png`)) &&
    fs.existsSync(path.join(dir, 'icons', `icon${size}-off.png`)));
  ok(`${target}: ships both icon states`, iconStates);
  ok(`${target}: manifest icons point at the on state`,
    !!manifest.icons && Object.values(manifest.icons).every((p) => !p.includes('-off')));

  ok(`${target}: ships the compiled ruleset`,
    fs.existsSync(path.join(dir, 'rules', 'void-ads.json')));
  ok(`${target}: ships compiled cosmetics`,
    fs.existsSync(path.join(dir, 'content', 'generated-cosmetics.js')));

  const files = [];
  const walk = (d, rel = '') => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name), r = rel ? rel + '/' + e.name : e.name;
      if (r === '_metadata' || r.startsWith('_metadata/')) continue;
      if (e.isDirectory()) walk(p, r); else files.push({ p, r });
    }
  };
  walk(dir);
  const bytes = files.reduce((sum, f) => sum + fs.statSync(f.p).size, 0);
  const jsBytes = files.filter((f) => f.r.endsWith('.js'))
    .reduce((sum, f) => sum + fs.statSync(f.p).size, 0);
  ok(`${target}: stays under 8 MB installed`, bytes < 8 * 1024 * 1024,
    `${(bytes / 1024).toFixed(0)} KB, ${files.length} files, ${(jsBytes / 1024).toFixed(0)} KB JS`);
  /* The ruleset is allowed to be large; code is not. Separate budgets so a filter update cannot hide
     code growth, which is the thing that would actually be suspicious. */
  ok(`${target}: code stays under 200 KB`, jsBytes < 200 * 1024,
    `${(jsBytes / 1024).toFixed(0)} KB JS`);
  ok(`${target}: no runtime filter engine`,
    !files.some((f) => /adblocker|agtree|dnr-converter|filter-compiler/.test(f.r)));
  /* Match real imports only: the docs and comments are allowed to name the parser. */
  const bundled = files.filter((f) => f.r.endsWith('.js') || f.r.endsWith('.html'))
    .map((f) => fs.readFileSync(f.p, 'utf8')).join('\n');
  ok(`${target}: no parser import in shipped code`,
    !/(?:import|require)\s*\(?\s*['\"]@adguard\//.test(bundled));
  ok(`${target}: ships no build tooling or source maps`,
    !files.some((f) => /\.map$|scripts\//.test(f.r)));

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
  } else if (target === 'universal') {
    ok('universal: declares both background forms',
      !!manifest.background?.service_worker && Array.isArray(manifest.background?.scripts));
    ok('universal: carries the Firefox identity and data-consent declaration',
      manifest.browser_specific_settings?.gecko?.id === 'void-ads@iliv007'
      && !!manifest.browser_specific_settings?.gecko?.data_collection_permissions);
    ok('universal: ships the service worker entry',
      fs.existsSync(path.join(dir, 'background', 'sw.js')));
  } else {
    ok(`${target}: manifest uses a service worker`,
      !!(manifest.background && manifest.background.service_worker));
    ok(`${target}: declares its minimum host version`,
      typeof manifest.minimum_chrome_version === 'string');
  }
  if (target === 'firefox' || target === 'universal') {
    ok(`${target}: declares a Firefox add-on id`, manifest.browser_specific_settings?.gecko?.id === 'void-ads@iliv007');
  }
  if (!CHROMIUM_FAMILY.includes(target) && target !== 'universal' && target !== 'firefox') {
    ok(`${target}: unknown target in dist`, false);
  }
}

/* --- remote artifact: data only, schema-checked, delta of the static set --- */
const remotePath = path.join(root, config.outputs.remote);
if (!fs.existsSync(remotePath)) {
  ok('remote artifact exists', false, 'run npm run build:remote');
} else {
  const artifact = JSON.parse(fs.readFileSync(remotePath, 'utf8'));
  ok('remote artifact schema matches config', artifact.schema === config.remote.schema, String(artifact.schema));
  ok('remote artifact carries rules', Array.isArray(artifact.rules) && artifact.rules.length > 0, String(artifact.rules?.length));
  ok('remote artifact stays under its cap',
    artifact.rules.length <= config.limits.maxRemoteRules, String(artifact.rules.length));
  ok('remote rules are block/allow data only',
    artifact.rules.every((r) => r.action && ['block', 'allow'].includes(r.action.type)));
  ok('remote rules carry no scripts or redirects',
    artifact.rules.every((r) => {
      const keys = Object.keys(r.condition || {});
      return keys.every((k) => !/redirect|scriptlet|inject|responseHeaders|requestHeaders/i.test(k));
    }));
  const staticFilters = new Set(rules.map((r) => r.condition.urlFilter).filter(Boolean));
  const overlap = artifact.rules.filter((r) => r.condition.urlFilter && staticFilters.has(r.condition.urlFilter));
  ok('remote artifact is a true delta of the static ruleset', overlap.length === 0, `${overlap.length} duplicates`);
}


/* --- shipped zips, when a release has been built --- */
{
  const releaseDir = path.join(root, 'release');
  const zips = fs.existsSync(releaseDir)
    ? fs.readdirSync(releaseDir).filter((f) => f.endsWith('.zip'))
    : [];
  if (zips.length) {
    const dirty = [];
    for (const zip of zips) {
      const buf = fs.readFileSync(path.join(releaseDir, zip));
      for (let i = 0; i < buf.length - 4; i++) {
        if (buf.readUInt32LE(i) !== 0x04034b50) continue;
        const nameLength = buf.readUInt16LE(i + 26);
        const name = buf.slice(i + 30, i + 30 + nameLength).toString();
        if (name.startsWith('_metadata/')) { dirty.push(zip); break; }
      }
    }
    ok('no shipped zip carries Chrome\'s _metadata/', dirty.length === 0, dirty.join(', '));
  }
}

console.log(issues.length ? `\nVERIFY: FAILED (${issues.length})` : '\nVERIFY: OK');
process.exitCode = issues.length ? 1 : 0;
