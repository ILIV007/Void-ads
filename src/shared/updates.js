/* Remote list settings.

   `endpoint` is empty by default: nothing is fetched, ever, until someone points
   it at a hosted artifact. `pin` is the sha256 the artifact must match. Both can
   be overridden from the settings page and are read at check time.

   Why this is not "remote code": the artifact is a JSON array of declarative
   rule objects. It is validated against a strict schema before use, it cannot
   contain scripts, and the only effect it can have is to block or allow requests
   that match a pattern. See src/background/updater.js. */
(function () {
  globalThis.VoidUpdates = {
    schema: 1,
    endpoint: '',
    pin: 'cb7f65131fc97aca9282455b89065be845c4e45d73af352b5356ab456f5ca829',
    /* Dynamic rules share a much smaller budget than static ones. */
    maxRules: 3000
  };
})();
