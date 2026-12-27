# Cookie Watch

> **Research project.** Cookie Watch is a research tool, not a finished product. Its findings are evidence to look into, not legal proof, and it is not published on the Chrome Web Store.

A Chrome extension that shows which companies track you on each website, **whatever you answered on the cookie banner**.

## Purpose

Cookie banners promise a choice, but a "Reject all" click often changes nothing. An audit of 40,215 sites (OpenDingo, Nov–Dec 2026, reported by [vieprivee.org](https://vieprivee.org/blog/reject-all-cookies-still-tracking)) found that 42% of the sites that accepted a refusal still loaded trackers. Cookie Watch exists to make that gap visible: it shows what a site actually does after you refuse, records the evidence, and helps you turn it into a complaint to a privacy regulator.

## What it does

- **Badge**: how many companies are tracking you on the current site (red), or may be (orange).
- **Popup**: a plain-language verdict ("3 companies are tracking you on this site") with the evidence for each company. It says when it could not watch everything, and lets you note your choice on the cookie banner.
- **History**: the visits where something was seen, grouped by site and filterable by company. Sites where nothing was seen are not recorded. Kept 90 days, only on your computer.
- **Complaint kit**: a letter per site plus an evidence appendix (PDF and JSON), for EU GDPR (CNIL), Québec Law 25 (CAI) or Canada PIPEDA (OPC), in French or English.

A company is **tracking you** (red) when there is proof it can recognize you: an identifier cookie that was written or sent to it, an identifier in a request (Google Analytics client id, Meta `fbp`...), a consent signal saying you agreed (Google Consent Mode, IAB TCF), or fingerprinting (canvas, WebGL, audio, fonts). A request alone, such as loading an ad or analytics script, only shows the company was contacted: it **may be tracking you** (orange). So does a tracking cookie that is only stored, or that a company tried to set without confirmation. Requests stopped by an ad blocker were never sent, so they are not recorded. Cookie banners themselves (Didomi, OneTrust, Cookiebot...), CDNs, payments and logins are ignored.

It never blocks anything and never sends data anywhere; the tracker list is bundled. It does not try to detect your banner choice ([ADR 0001](docs/adr/0001-no-refusal-detection.md)): when you build a complaint, you say whether there was a banner, what you chose and when, and the letter separates what was clearly seen before and after your choice. What is too close to tell is not placed.

## Try it

Download `cookie-watch-<version>.zip` from [Releases](../../releases), unzip it, open `chrome://extensions`, turn on developer mode and choose **Load unpacked**. Or build it yourself:

```sh
pnpm install
pnpm build         # → dist/, load it with "Load unpacked"
pnpm test          # unit tests
pnpm e2e           # end-to-end in Chromium against local fake sites (after pnpm build)
                   # CHROMIUM_PATH=/Applications/Helium.app/Contents/MacOS/Helium to use another browser
pnpm data          # refresh the bundled tracker data from DuckDuckGo
```

Commits follow [Conventional Commits](https://www.conventionalcommits.org/). Vocabulary: [GLOSSARY.md](GLOSSARY.md). Decisions: [docs/adr](docs/adr).

## Releasing

Bump `version` in both `package.json` and `manifest.json`, merge to `main`, then push a matching tag:

```sh
git tag v0.2.0 && git push origin v0.2.0
```

The release workflow checks that the versions match the tag, runs the tests, and publishes the zip to a GitHub Release.

## Licence

Code: MIT. Tracker data: DuckDuckGo Tracker Radar, CC BY-NC-SA 4.0 (non-commercial), see [src/data/NOTICE.md](src/data/NOTICE.md).
