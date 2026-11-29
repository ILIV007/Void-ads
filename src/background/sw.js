/* Chrome only: MV3 service worker entry. Firefox loads the same files via manifest.background.scripts. */
importScripts(
  '../shared/api.js',
  '../shared/messages.js',
  'identities.js',
  'blocker.js',
  'bridge.js',
  'tracker.js',
  'main.js'
);
