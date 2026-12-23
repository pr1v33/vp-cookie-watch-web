# Tracker data notice

`trackers.json` is derived from DuckDuckGo's Tracker Data Set
(https://github.com/duckduckgo/tracker-blocklists), which is built from DuckDuckGo Tracker Radar
(https://github.com/duckduckgo/tracker-radar).

Copyright Duck Duck Go, Inc. Licensed under CC BY-NC-SA 4.0
(https://creativecommons.org/licenses/by-nc-sa/4.0/).

Changes: trimmed to the fields Cookie Watch uses (company, categories, fingerprinting score,
default action, URL rules, domain owners, CNAME cloaks), and sub-companies rolled up to their parent.
This derived file is shared under the same licence. It may not be used commercially.
The build source is recorded in the file's `source` field. Rebuild with `npm run data`.
