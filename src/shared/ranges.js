/* One place for every declarativeNetRequest id range.

   Static rules and dynamic rules live in separate namespaces, but Chrome refuses a dynamic rule whose
   id already exists in an enabled static ruleset, so the ranges must not overlap on paper either:
   debugging "why did syncAllowlist stop updating" is not a good use of anyone's evening.

     static   1 .. 29,999    compiled at build time (verify enforces the ceiling)
     remote   30,000 .. 31,999  the optional filter delta, at most 2,000 rules
     allow    40,000 .. 48,000  two ids per allowlisted or paused host, so 4,000 hosts

   Keep all three in this file; nothing else may hard-code them. */
(() => {
  globalThis.VoidRanges = {
    STATIC_MAX: 29999,
    REMOTE_BASE: 30000,
    REMOTE_SPAN: 2000,
    REMOTE_MAX: 30000 + 2000,
    ALLOW_BASE: 40000,
    ALLOW_SPAN: 8000,
    ALLOW_MAX: 40000 + 8000,
    /* Two dynamic rules per host: one for the request, one for the initiator. */
    MAX_HOSTS: 4000
  };
})();
