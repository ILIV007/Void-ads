/* Void Ads — build-time filter compilation orchestrator.
   Reads filters.config.json, parses every declared source with @adguard/agtree
   (MIT), and delegates conversion to scripts/lib/filter-compiler.mjs. Only the
   compiled output reaches dist/: no parser, no filter source, no network call. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { RuleParser } from '@adguard/agtree';
import { compileNetworkRules, compileCosmetics } from './lib/filter-compiler.mjs';

const root = path.resolve(import.meta.dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'filters.config.json'), 'utf8'));

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

/* Hosts-format lists (`0.0.0.0 domain`) are not filter syntax, but they are the largest
   permissively licensed source of blockable domains. Each usable host becomes one `||domain^` rule;
   the cap keeps the compiled ruleset inside Chrome's per-ruleset limit. */
function hostsToRules(text, source) {
  const limit = source.maxHosts || 25000;
  const seen = new Set();
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    const host = parts[1].toLowerCase().replace(/\.$/, '');
    if (!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(host)) continue;
    if (seen.has(host)) continue;
    seen.add(host);
    out.push(`||${host}^`);
    if (out.length >= limit) break;
  }
  return out.join('\n');
}

async function readSource(source) {
  let text;
  if (source.type === 'url') {
    const response = await fetch(source.url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`${source.id}: HTTP ${response.status}`);
    text = await response.text();
  } else if (source.type === 'inline') {
    text = source.text || '';
  } else {
    text = fs.readFileSync(path.join(root, source.path), 'utf8');
  }
  if (source.sha256 && sha256(text) !== source.sha256) {
    throw new Error(`${source.id}: checksum mismatch, expected ${source.sha256}`);
  }
  if (source.format === 'hosts') text = hostsToRules(text, source);
  return text;
}

async function loadSources(sources) {
  const parts = [];
  const fingerprints = [];
  for (const source of sources) {
    try {
      const text = await readSource(source);
      parts.push(text);
      fingerprints.push({ id: source.id, bytes: Buffer.byteLength(text), sha256: sha256(text) });
    } catch (error) {
      if (source.required) throw error;
      console.warn(`skipping optional source ${source.id}: ${error.message}`);
    }
  }
  return { text: parts.join('\n'), fingerprints };
}

/* Header lines, comments and preprocessor directives are not rules.
   `#` alone starts cosmetic rules (`##.ad`), so only the preprocessor forms
   are dropped here. */
const PREPROCESSOR = /^#(if|else|endif|include|exclude)\b/;
function ruleLines(text) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('!') || line.startsWith('[')) continue;
    if (PREPROCESSOR.test(line)) continue;
    out.push(line);
  }
  return out;
}

/* Comma is both the modifier separator and the domain-list separator, and real
   lists use `$domain=a.com,b.com`. Join the comma-separated tail of a domain
   modifier, then switch to `|` so the parser sees one unambiguous value. */
const KNOWN_MODIFIERS = new Set([
  'domain', 'denyallow', 'important', 'third-party', '3p', 'first-party', '1p',
  'document', 'doc', 'subdocument', 'frame', 'stylesheet', 'css', 'script',
  'image', 'font', 'object', 'xmlhttprequest', 'xhr', 'ping', 'beacon', 'media',
  'websocket', 'other', 'csp', 'redirect', 'redirect-rule', 'removeparam',
  'queryprune', 'replace', 'header', 'cookie', 'permissions', 'method',
  'urltransform', 'urlblock', 'popup', 'empty', 'mp4', 'webfilter', 'webrtc',
  'genericblock', 'generichide', 'elemhide', 'specifichide', 'jsinject',
  'content', 'badfilter', 'inline-script', 'inline-font', 'stealth'
]);

const modifierKey = (token) =>
  (token.includes('=') ? token.slice(0, token.indexOf('=')) : token)
    .replace(/^~/, '').trim().toLowerCase();

function normalizeOptions(optionsText) {
  const tokens = optionsText.split(',');
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i].trim();
    const equals = token.indexOf('=');
    const key = modifierKey(token);
    if ((key === 'domain' || key === 'denyallow') && equals >= 0) {
      let value = token.slice(equals + 1);
      while (i + 1 < tokens.length) {
        const next = tokens[i + 1].trim();
        if (!next) { i++; continue; }
        const nextKey = modifierKey(next);
        if (KNOWN_MODIFIERS.has(nextKey)) break;
        value += '|' + next;
        i++;
      }
      out.push(token.slice(0, equals + 1) + value);
      continue;
    }
    out.push(token);
  }
  return out.join(',');
}

function normalizeLine(line) {
  const dollar = line.indexOf('$');
  if (dollar < 0) return line;
  return line.slice(0, dollar + 1) + normalizeOptions(line.slice(dollar + 1));
}

function partition(lines) {
  const network = [];
  const cosmetic = [];
  const invalid = [];
  for (const line of lines) {
    let tree;
    try {
      tree = RuleParser.parse(normalizeLine(line));
    } catch (error) {
      invalid.push({ line, reason: `parse error: ${error.message}` });
      continue;
    }
    if (!tree) { invalid.push({ line, reason: 'unparsed' }); continue; }
    if (tree.category === 'Network') network.push(tree);
    else if (tree.category === 'Cosmetic') cosmetic.push(tree);
    else if (tree.category === 'Comment') continue;
    else invalid.push({ line, reason: `unsupported category: ${tree.category}` });
  }
  return { network, cosmetic, invalid };
}

function writeIfChanged(file, content) {
  const absolute = path.join(root, file);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  if (fs.existsSync(absolute) && fs.readFileSync(absolute, 'utf8') === content) return false;
  fs.writeFileSync(absolute, content);
  return true;
}

async function main() {
  const { text, fingerprints } = await loadSources(config.sources);
  const lines = ruleLines(text);
  console.log(`loaded ${config.sources.length} source(s), ${lines.length} rule lines`);

  const { network, cosmetic, invalid } = partition(lines);
  console.log(`parsed ${network.length} network + ${cosmetic.length} cosmetic, ${invalid.length} unparsed`);

  const { rules, skipped, stats } = compileNetworkRules(network, config.compiler);
  const capped = rules.slice(0, config.limits.maxStaticRules);

  const compiledCosmetics = compileCosmetics(cosmetic);
  const limit = config.limits.maxSelectorLength;
  const generic = compiledCosmetics.generic.filter((s) => s.length <= limit);
  const map = {};
  for (const [domain, selectors] of Object.entries(compiledCosmetics.map)) {
    const kept = selectors.filter((s) => s.length <= limit);
    if (kept.length) map[domain] = kept;
  }

  const rulesJson = JSON.stringify(capped);
  const cosmeticsJs = '/* AUTO-GENERATED by scripts/build-filters.mjs — do not edit.\n' +
    `   ${generic.length} generic selectors, ${Object.keys(map).length} domain entries.\n` +
    '   Regenerate with: npm run build:filters */\n' +
    `globalThis.VoidCosmetics = ${JSON.stringify({ generic, map })};\n`;

  const changedRules = writeIfChanged(config.outputs.rules, rulesJson);
  const changedCosmetics = writeIfChanged(config.outputs.cosmetics, cosmeticsJs);

  const skipCounts = {};
  for (const entry of [...invalid, ...skipped]) {
    const key = entry.reason;
    skipCounts[key] = (skipCounts[key] || 0) + 1;
  }

  const buildInfo = {
    generator: 'void-ads-build-filters/2',
    parser: '@adguard/agtree (MIT)',
    generatedAt: new Date().toISOString(),
    sources: fingerprints,
    counts: {
      ruleLines: lines.length,
      networkRules: network.length,
      cosmeticRules: cosmetic.length,
      unparsed: invalid.length,
      emittedRules: capped.length,
      skippedRules: skipped.length,
      genericSelectors: generic.length,
      domainEntries: Object.keys(map).length
    },
    compilerStats: stats,
    skipReasons: skipCounts,
    sha256: { rules: sha256(rulesJson), cosmetics: sha256(cosmeticsJs) }
  };
  fs.mkdirSync(path.dirname(path.join(root, config.outputs.buildInfo)), { recursive: true });
  fs.writeFileSync(path.join(root, config.outputs.buildInfo), JSON.stringify(buildInfo, null, 2) + '\n');

  console.log(`rules: ${capped.length} emitted (${stats.block} block, ${stats.allow} allow, ${stats.regex} regex), ` +
    `${skipped.length} skipped${changedRules ? '' : ' [unchanged]'}`);
  console.log(`cosmetics: ${generic.length} generic + ${Object.keys(map).length} domains${changedCosmetics ? '' : ' [unchanged]'}`);
  if (Object.keys(skipCounts).length) console.log(`skip reasons: ${JSON.stringify(skipCounts)}`);
  console.log('done.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
