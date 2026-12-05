Derived filter data

`rules/void-ads.json` and the copies inside each `dist/` target are compiled from two sources:

1. `filters/core.txt` — written for this project, MIT, same licence as the code.
2. A hosts-format domain list fetched at build time:
   StevenBlack/hosts — https://github.com/StevenBlack/hosts — MIT licence, Copyright (c) 2015
   Steven Black and contributors. The build converts each host into one `||domain^` rule, capped so
   the compiled ruleset stays inside the browser's per-ruleset limit, and records the SHA-256 of the
   exact file it read in `rules/build-info.json`.

The compiled ruleset is a derived work of that list. It is distributed under the same MIT terms, with
the attribution above. The extension never downloads or parses a filter list at runtime: the rules are
compiled before packaging, and the optional update payload is a validated data artifact, not code.

If the network is unavailable during a build, the optional source is skipped with a warning and the
hand-written core list is compiled alone. A build is never silently partial: `rules/build-info.json`
lists every source it read, its byte count and its hash.
