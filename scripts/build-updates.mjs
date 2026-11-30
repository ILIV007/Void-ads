/* Void Ads — build the refreshable filter artifact.

   The extension never parses filter syntax at runtime. This script compiles a
   supplement list into a *data* artifact (declarative rule objects) and prints
   its sha256 so the pin in src/shared/updates.js can be set after hosting it.

   Anything already covered by the static ruleset is dropped, so the artifact is
   a true delta: it applies on top of the shipped ruleset instead of duplicating
   it. Dynamic rules have a much lower budget than static ones.

   Usage: node scripts/build-updates.mjs [--pin] */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { RuleParser } from '@adguard/agtree';
import { compileNetworkRules, compileCosmetics } from './lib/filter-compiler.mjs';

const root = path.resolve(import.meta.dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'filters.config.json'), 'utf8'));

const SCHEMA = 1;
const MAX_ARTIFACT_RULES = config.limits.maxRemoteRules || 3000;

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

/* Same normalisation as the static build: `#` starts cosmetics, not a comment. */
const PREPROCESSOR = /^#(if|else|endif|include|exclude)\b/;
const KNOWN_MODIFIERS = new Set([
  'domain', 'denyallow', 'important', 'third-party', '3p', 'first-party', '1p',
  'document', 'doc', 'subdocument', 'frame', 'stylesheet', 'css', 'script',
  'image', 'font', 'object', 'xmlhttprequest', 'xhr', 'ping', 'beacon', 'media',
  'websocket', 'other', 'csp', 'redirect', 'redirect-rule', 'removeparam'
]);
const modifierKey = (token) =>
  (token.includes('=') ? token.slice(0, token.indexOf('=')) : token).replace(/^~/, '').trim().toLowerCase();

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
        if (KNOWN_MODIFIERS.has(modifierKey(next))) break;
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

function parseFile(text) {
  const network = [];
  const cosmetic = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('!') || line.startsWith('[') || PREPROCESSOR.test(line)) continue;
    let tree;
    try { tree = RuleParser.parse(normalizeLine(line)); } catch (_) { continue; }
    if (!tree) continue;
    if (tree.category === 'Network') network.push(tree);
    else if (tree.category === 'Cosmetic') cosmetic.push(tree);
  }
  return { network, cosmetic };
}

function main() {
  const staticRules = JSON.parse(read(config.outputs.rules));
  const covered = new Set();
  for (const rule of staticRules) {
    if (rule.condition && rule.condition.urlFilter) covered.add(rule.condition.urlFilter);
  }

  const remotePath = path.join(root, 'filters', 'remote.txt');
  const source = fs.existsSync(remotePath) ? fs.readFileSync(remotePath, 'utf8') : '';
  const { network, cosmetic } = parseFile(source);

  const compiled = compileNetworkRules(network, { allowExceptions: true, allowRegex: true });
  const delta = compiled.rules.filter((rule) => !covered.has(rule.condition.urlFilter));
  const duplicateCount = compiled.rules.length - delta.length;

  if (delta.length > MAX_ARTIFACT_RULES) {
    throw new Error(`artifact would carry ${delta.length} rules, cap is ${MAX_ARTIFACT_RULES}`);
  }

  const cosmetics = compileCosmetics(cosmetic);

  /* Ids are assigned by the extension at apply time; the artifact only carries
     the rule body, so a stale id can never collide with a local rule. */
  const rules = delta.map(({ priority, action, condition }) => ({ priority, action, condition }));

  const artifact = {
    schema: SCHEMA,
    kind: 'void-ads-filter-delta',
    generatedAt: new Date().toISOString(),
    count: rules.length,
    rules
  };
  if (cosmetics.generic.length) artifact.cosmetics = cosmetics.generic;
  if (Object.keys(cosmetics.map).length) artifact.domainCosmetics = cosmetics.map;

  const json = JSON.stringify(artifact);
  const outDir = path.join(root, 'remote');
  fs.mkdirSync(outDir, { recursive: true });
  const fileName = `void-ads-filters-s${SCHEMA}.json`;
  const outPath = path.join(outDir, fileName);
  fs.writeFileSync(outPath, json);

  const hash = sha256(json);
  console.log(`network rules: ${compiled.rules.length} compiled, ${duplicateCount} already in the static set`);
  console.log(`artifact: ${rules.length} rules, ${cosmetics.generic.length} generic + ${Object.keys(cosmetics.map).length} domain selectors`);
  console.log(`wrote remote/${fileName} (${Buffer.byteLength(json)} bytes)`);
  console.log(`sha256: ${hash}`);
  const skipped = compiled.skipped.length;
  if (skipped) {
    const reasons = {};
    for (const entry of compiled.skipped) reasons[entry.reason] = (reasons[entry.reason] || 0) + 1;
    console.log(`skipped ${skipped}: ${JSON.stringify(reasons)}`);
  }

  /* --pin writes the hash into the extension so a fetched artifact is only
     accepted when it matches this exact build. */
  if (process.argv.includes('--pin')) {
    const updatesPath = path.join(root, 'src', 'shared', 'updates.js');
    const current = fs.readFileSync(updatesPath, 'utf8');
    const pinned = current.replace(
      /pin:\s*'[0-9a-f]*'/,
      `pin: '${hash}'`
    );
    if (pinned === current) throw new Error('could not find a `pin:` field in src/shared/updates.js');
    fs.writeFileSync(updatesPath, pinned);
    console.log('pinned the sha256 into src/shared/updates.js');
  } else {
    console.log('(run with --pin to write this hash into src/shared/updates.js)');
  }
}

main();
