# DuckDuckGo Tracker Radar as the tracker knowledge base, bundled per release

We classify domains and cookies with DuckDuckGo Tracker Radar instead of a hand-curated list or EasyPrivacy, because it maps domains to owning companies, categories and fingerprinting scores, which is exactly what the Verdict needs. Its CC BY-NC-SA 4.0 licence commits the project to being free and non-commercial, with the derived data shared under the same licence. The trimmed data is bundled and rebuilt each release; the extension makes no network calls of its own, so a privacy tool never phones home.

## Considered Options

- Curated list + Open Cookie Database: clean licence, but small coverage and ongoing curation work.
- EasyPrivacy: broad, but ad-block rule syntax without company names.
- Fetching updates at runtime: fresher data, rejected because it breaks the zero-network promise.
