/* Backup import validation.

   A backup is an untrusted file: it may come from an older version, a different fork, or the wrong
   file entirely. Everything that reaches storage from it is type-checked and normalised here, so the
   options page stays a view and the rules can be tested in Node without a browser.

   The allowlist rule is the same one blocker.addAllow applies (see src/background/blocker.js). A host
   that cannot match a request is dropped and counted, instead of becoming a chip that does nothing. */
(() => {
  const BOOLEAN_KEYS = ['blockAds', 'cosmetic', 'useContainers', 'bridge', 'autoconsent', 'scriptlets'];
  const THEMES = ['dark', 'light'];
  const OBJECT_KEYS = ['scratch', 'hidden', 'consentedHosts', 'updates'];
  const HOST_RE = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)+$/;

  const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const normalizeHost = (host) => String(host || '').trim().toLowerCase()
    .replace(/^\*\./, '').replace(/^\./, '').replace(/^https?:\/\//, '')
    .split('/')[0];

  /* Settings arrive as an object of unknown shape. Only known keys with the right type survive;
     a boolean field that is not a boolean would be read as truthy forever, and an unknown theme
     leaves the page on its default while the button shows nothing. */
  function sanitizeSettings(raw, dropped) {
    const out = {};
    for (const key of BOOLEAN_KEYS) {
      if (key in raw) {
        if (typeof raw[key] === 'boolean') out[key] = raw[key];
        else dropped.push(`settings.${key}`);
      }
    }
    if ('theme' in raw) {
      if (THEMES.includes(raw.theme)) out.theme = raw.theme;
      else dropped.push('settings.theme');
    }
    return out;
  }

  function sanitize(parsed) {
    if (!isObject(parsed)) throw new Error('this file is not a Void Ads backup');
    const clean = {};
    const dropped = [];

    if (Array.isArray(parsed.identities) && parsed.identities.every(
      (v) => isObject(v) && typeof v.id === 'string' && typeof v.name === 'string'
    )) {
      if (!parsed.identities.length) dropped.push('identities');
      else clean.identities = parsed.identities;
    } else if ('identities' in parsed) dropped.push('identities');

    if (Array.isArray(parsed.allowlist)
      && parsed.allowlist.every((h) => typeof h === 'string')) {
      const normalized = parsed.allowlist.map(normalizeHost);
      const valid = normalized.filter((h) => HOST_RE.test(h));
      const hosts = [...new Set(valid)];
      /* Two different problems, counted apart: an entry that cannot ever match, and an entry that
         collapses onto another one. Reporting a duplicate as "unmatched" would be a lie. */
      const unmatched = normalized.length - valid.length;
      const duplicates = valid.length - hosts.length;
      if (unmatched > 0) dropped.push(`${unmatched} unmatched allowlist ${unmatched === 1 ? 'entry' : 'entries'}`);
      if (duplicates > 0) dropped.push(`${duplicates} duplicate allowlist ${duplicates === 1 ? 'entry' : 'entries'}`);
      clean.allowlist = hosts;
    } else if ('allowlist' in parsed) dropped.push('allowlist');

    if (typeof parsed.activeIdentityId === 'string') clean.activeIdentityId = parsed.activeIdentityId;
    else if ('activeIdentityId' in parsed) dropped.push('activeIdentityId');

    if (isObject(parsed.settings)) {
      const settings = sanitizeSettings(parsed.settings, dropped);
      if (Object.keys(settings).length) clean.settings = settings;
    } else if ('settings' in parsed) dropped.push('settings');

    for (const key of OBJECT_KEYS) {
      if (isObject(parsed[key])) clean[key] = parsed[key];
      else if (key in parsed) dropped.push(key);
    }

    /* An active identity that is not among the imported ones would leave the popup with nothing
       selected, which reads as "blocking is off" rather than "this file was inconsistent". */
    if (clean.activeIdentityId && clean.identities
      && !clean.identities.some((i) => i.id === clean.activeIdentityId)) {
      delete clean.activeIdentityId;
      dropped.push('activeIdentityId (not in the file)');
    }

    if (!Object.keys(clean).length) {
      throw new Error(dropped.length
        ? `nothing usable in this file (${dropped.join(', ')})`
        : 'nothing recognisable in this file');
    }
    return { clean, dropped };
  }

  globalThis.VoidBackup = { sanitize, normalizeHost, HOST_RE, THEMES, BOOLEAN_KEYS };
})();
