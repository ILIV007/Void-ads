/* Pure adblock-AST -> declarativeNetRequest conversion.
   Input nodes come from @adguard/agtree (MIT) parsed at build time. No imports,
   no I/O, no console: the parser stays a build dependency and never ships.

   Why not the matcher engines: they are built to *match* requests, so they
   silently drop anything they cannot evaluate (`$domain=a,b`, `$denyallow`).
   A compiler must either convert a rule or report it as skipped. Every branch
   below either emits a rule or records a reason. */

/* uBO/AdGuard modifier alias -> declarativeNetRequest resource type. */
const RESOURCE_TYPES = {
  document: 'main_frame',
  doc: 'main_frame',
  subdocument: 'sub_frame',
  frame: 'sub_frame',
  stylesheet: 'stylesheet',
  css: 'stylesheet',
  script: 'script',
  image: 'image',
  font: 'font',
  object: 'object',
  xmlhttprequest: 'xmlhttprequest',
  xhr: 'xmlhttprequest',
  ping: 'ping',
  beacon: 'ping',
  media: 'media',
  websocket: 'websocket',
  other: 'other'
};

/* Modifiers that carry behaviour the declarative engine cannot express.
   Named explicitly so the skip report reads as a decision, not a failure. */
const UNSUPPORTED_MODIFIERS = new Set([
  'csp', 'redirect', 'redirect-rule', 'removeparam', 'queryprune', 'replace',
  'header', 'cookie', 'permissions', 'method', 'urltransform', 'urlblock',
  'popup', 'empty', 'mp4', 'webfilter', 'webrtc', 'genericblock', 'generichide',
  'elemhide', 'specifichide', 'jsinject', 'content', 'badfilter', 'inline-script',
  'inline-font', 'stealth', 'extension', 'app'
]);

const ALL_TYPES = [
  'main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font',
  'object', 'xmlhttprequest', 'ping', 'media', 'websocket', 'other'
];

const MAX_RULES = 29000;
const MAX_FILTER_LENGTH = 2048;
const MAX_SELECTOR_LENGTH = 300;

/* RE2, which DNR compiles with, has no lookaround and no backreferences. */
const RE2_UNSAFE = [/\(\?[=!<]/, /\\[1-9]/, /\\k</, /\\C/];

const isRe2Safe = (pattern) => !RE2_UNSAFE.some((rx) => rx.test(pattern));

function modifiersOf(rule) {
  const list = rule && rule.modifiers && rule.modifiers.children;
  return Array.isArray(list) ? list : [];
}

const modifierName = (modifier) => (modifier && modifier.name && modifier.name.value) || '';
const modifierValue = (modifier) => (modifier && modifier.value && modifier.value.value) || null;

/* 'a.example,~b.example|c.example' -> { include: [a,c], exclude: [b] } */
function splitDomains(raw) {
  const include = [];
  const exclude = [];
  if (!raw) return { include, exclude };
  for (const chunk of String(raw).split(/[|,]/)) {
    const entry = chunk.trim();
    if (!entry) continue;
    if (entry.startsWith('~')) {
      const clean = entry.slice(1).trim();
      if (clean) exclude.push(clean);
    } else {
      include.push(entry);
    }
  }
  return { include, exclude };
}

function priorityFor(isException, isImportant) {
  if (isException) return isImportant ? 4 : 3;
  return isImportant ? 2 : 1;
}

function describe(rule) {
  return (rule && rule.raws && rule.raws.text) || '';
}

/* A pattern is a regex when agtree hands back '/.../' rather than a url filter. */
function asRegex(pattern) {
  if (pattern.length < 3 || !pattern.startsWith('/') || !pattern.endsWith('/')) return null;
  const body = pattern.slice(1, -1);
  if (!body || body.length > MAX_FILTER_LENGTH || !isRe2Safe(body)) return null;
  return body;
}

export function compileNetworkRules(networkRules, options = {}) {
  const rules = [];
  const skipped = [];
  const stats = {
    total: 0, emitted: 0, allow: 0, block: 0, regex: 0,
    skipped: 0, truncated: false
  };
  const list = Array.isArray(networkRules) ? networkRules : [];

  for (const rule of list) {
    stats.total++;
    if (rules.length >= MAX_RULES) { stats.truncated = true; break; }

    const line = describe(rule);
    const pattern = (rule && rule.pattern && rule.pattern.value) || '';
    if (!pattern) {
      stats.skipped++;
      skipped.push({ line, reason: 'no pattern' });
      continue;
    }

    const isException = rule.exception === true;
    if (isException && options.allowExceptions === false) {
      stats.skipped++;
      skipped.push({ line, reason: 'exceptions disabled by config' });
      continue;
    }

    /* One pass over modifiers: an unknown or unrepresentable one kills the rule
       instead of being dropped, which is what a matcher engine would do. */
    const condition = {};
    let isImportant = false;
    let domainType = null;
    const resourceTypes = [];
    let unsupported = null;

    for (const modifier of modifiersOf(rule)) {
      const name = modifierName(modifier);
      const value = modifierValue(modifier);
      const negated = modifier.exception === true;

      if (name === 'important') { isImportant = true; continue; }

      if (name === 'third-party' || name === '3p') {
        domainType = negated ? 'firstParty' : 'thirdParty';
        continue;
      }
      if (name === 'first-party' || name === '1p') {
        domainType = negated ? 'thirdParty' : 'firstParty';
        continue;
      }

      if (name === 'domain') {
        /* `$~domain=x` negates the whole list, while `$domain=~x` negates one
           entry. Both mean "do not apply on these initiators". */
        const scopes = splitDomains(value);
        if (negated) {
          const all = [...scopes.include, ...scopes.exclude];
          if (all.length) condition.excludedInitiatorDomains = all;
        } else {
          if (scopes.include.length) condition.initiatorDomains = scopes.include;
          if (scopes.exclude.length) condition.excludedInitiatorDomains = scopes.exclude;
        }
        continue;
      }

      if (name === 'denyallow') {
        const scopes = splitDomains(value);
        const all = [...scopes.include, ...scopes.exclude];
        if (all.length) condition.excludedRequestDomains = all;
        continue;
      }

      const resourceType = RESOURCE_TYPES[name.toLowerCase()];
      if (resourceType) { resourceTypes.push(resourceType); continue; }

      if (UNSUPPORTED_MODIFIERS.has(name.toLowerCase())) { unsupported = name; break; }
      unsupported = name || 'unnamed modifier';
      break;
    }

    if (unsupported) {
      stats.skipped++;
      skipped.push({ line, reason: `unsupported modifier: ${unsupported}` });
      continue;
    }

    if (resourceTypes.length && resourceTypes.length < ALL_TYPES.length) {
      condition.resourceTypes = resourceTypes;
    }
    if (domainType) condition.domainType = domainType;

    let isRegexRule = false;
    if (pattern.length > MAX_FILTER_LENGTH) {
      stats.skipped++;
      skipped.push({ line, reason: 'pattern too long' });
      continue;
    }

    const regexBody = asRegex(pattern);
    if (regexBody) {
      if (options.allowRegex === false) {
        stats.skipped++;
        skipped.push({ line, reason: 'regex disabled by config' });
        continue;
      }
      if (!isRe2Safe(regexBody)) {
        stats.skipped++;
        skipped.push({ line, reason: 'regex not RE2-safe' });
        continue;
      }
      condition.regexFilter = regexBody;
      isRegexRule = true;
    } else {
      condition.urlFilter = pattern;
    }

    rules.push({
      id: rules.length + 1,
      priority: priorityFor(isException, isImportant),
      action: { type: isException ? 'allow' : 'block' },
      condition
    });

    stats.emitted++;
    if (isException) stats.allow++; else stats.block++;
    if (isRegexRule) stats.regex++;
  }

  if (stats.truncated) skipped.push({ line: '', reason: `truncated at ${MAX_RULES} rules` });
  return { rules, skipped, stats };
}

export function compileCosmetics(cosmeticRules) {
  const generic = [];
  const map = {};
  const seenGeneric = new Set();
  const seenDomain = new Map();
  const list = Array.isArray(cosmeticRules) ? cosmeticRules : [];

  for (const rule of list) {
    /* Scriptlets, style injection and extended syntax are not CSS hiding:
       they ship as code paths we deliberately do not generate. */
    if (!rule || rule.type !== 'ElementHidingRule') continue;

    const selector = (rule.body && rule.body.selectorList && rule.body.selectorList.value) || '';
    const clean = String(selector).trim();
    if (!clean || clean.length > MAX_SELECTOR_LENGTH) continue;

    const entries = (rule.domains && rule.domains.children) || [];
    const included = entries.filter((entry) => entry && entry.exception !== true && entry.value);
    if (included.length === 0) {
      if (seenGeneric.has(clean)) continue;
      seenGeneric.add(clean);
      generic.push(clean);
      continue;
    }

    for (const entry of included) {
      const domain = String(entry.value).trim().toLowerCase();
      if (!domain) continue;
      if (!seenDomain.has(domain)) seenDomain.set(domain, new Set());
      const bucket = seenDomain.get(domain);
      if (bucket.has(clean)) continue;
      bucket.add(clean);
      if (!map[domain]) map[domain] = [];
      map[domain].push(clean);
    }
  }

  return { generic, map };
}
