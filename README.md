# Cookie Watch

A Chrome extension that shows which companies track you on each website, **whatever you answered on the cookie banner**. When a site keeps tracking you after you clicked "Reject all", you see it, with evidence, and can send a complaint.

Why: an audit of 40,215 sites (OpenDingo, Nov–Dec 2026, reported by [vieprivee.org](https://vieprivee.org/blog/reject-all-cookies-still-tracking)) found that 42% of sites that accepted a "Reject all" click still loaded trackers.

## What it does

- **Badge**: number of companies tracking you on the current site (red), or that may be (orange).
- **Popup**: plain-language verdict ("3 companies are tracking you on this site") and the evidence for each company.
- **History**: every site with the companies seen there, filterable by company ("which sites send data to Meta?"). Kept 90 days, only on your computer, erasable.
- **Complaint kit**: one letter per site plus an evidence appendix, printable to PDF, with a JSON evidence file. Covers EU GDPR (CNIL), Québec Law 25 (CAI) and Canada PIPEDA (OPC), in French or English.

It never blocks anything, and never sends anything anywhere: the tracker list is bundled.

### What counts as evidence

| Finding | Level |
|---|---|
| Request to a tracking company (advertising, analytics, session replay, pixels…) | red |
| Tracking cookie: third-party, or a known first-party one like `_ga`, `_fbp`, `_clck` | red |
| The site tells a company you consented (Google Consent Mode `gcs`/`gcd`, gtag, IAB TCF) | red |
| Fingerprinting: canvas, WebGL, audio and font probing | red |
| Google "cookieless ping" sent while consent is denied | orange |
| Embedded content (YouTube, social widgets, chat) that sets identifier cookies | orange |

CDNs, payments (Stripe, PayPal) and logins are ignored. The extension does not try to detect your banner choice (see [ADR 0001](docs/adr/0001-no-refusal-detection.md)): it shows what the site does, and you state whether you refused when building a complaint.

## Develop

The project uses **pnpm** (pinned in `package.json`; `npm install` and `yarn` are refused).

```sh
pnpm install
pnpm build         # → dist/, load it in chrome://extensions ("Load unpacked", developer mode on)
pnpm dev           # rebuild on change
pnpm test          # unit tests (pure logic in src/core)
pnpm e2e           # end-to-end in Chromium against a local fake shop; needs `pnpm build` first
pnpm data          # refresh src/data/trackers.json from DuckDuckGo (once per release)
```

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat(ui): …`, `fix(core): …`), checked by commitlint in a git hook. The pre-commit hook runs the type check and unit tests.

`pnpm e2e` uses Playwright's Chromium (`pnpm exec playwright install chromium`), or the browser in `CHROMIUM_PATH`. `SCREENSHOTS=<dir>` saves screenshots of the popup, history and complaint kit. `JURISDICTION=qc-loi25 LETTER_LANG=fr` changes the letter it builds.

Layout: `src/core` (pure classification and verdict, unit-tested), `src/background` (service worker), `src/content` (page hooks), `src/storage`, `src/ui/{popup,dashboard,complaint}`. Vocabulary: [GLOSSARY.md](GLOSSARY.md). Decisions: [docs/adr](docs/adr).

## Licence

Code: MIT. Tracker data: DuckDuckGo Tracker Radar, CC BY-NC-SA 4.0 (non-commercial), see [src/data/NOTICE.md](src/data/NOTICE.md).
