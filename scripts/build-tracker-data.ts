/**
 * Builds src/data/trackers.json from DuckDuckGo's Tracker Data Set (derived from Tracker Radar).
 * First-party cookie names are curated by hand in src/core/first-party-cookies.ts: Tracker Radar's
 * per-script cookie data credits shared cookies to whichever script set them (e.g. Yandex cookies
 * to jsDelivr) and is too noisy to use as is.
 *
 * Data licence: CC BY-NC-SA 4.0 (DuckDuckGo). See src/data/NOTICE.md.
 * Run: npm run data   (needs network; run once per release, never at runtime)
 */
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TDS_URL =
  'https://raw.githubusercontent.com/duckduckgo/tracker-blocklists/main/web/v6/extension-tds.json';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'trackers.json');

interface TdsRule {
  rule: string;
  action?: string;
}
interface TdsTracker {
  domain: string;
  owner: { name: string; displayName?: string; ownedBy?: string };
  prevalence: number;
  fingerprinting: number;
  categories?: string[];
  default: 'block' | 'ignore';
  rules?: TdsRule[];
}
interface Tds {
  _builtWith: Record<string, string>;
  trackers: Record<string, TdsTracker>;
  entities: Record<string, { displayName: string; domains: string[] }>;
  domains: Record<string, string>;
  cnames: Record<string, string>;
}

async function getJson<T>(url: string): Promise<T | null> {
  const res = await fetch(url);
  if (!res.ok) return null;
  return (await res.json()) as T;
}

async function main() {
  const tds = await getJson<Tds>(TDS_URL);
  if (!tds) throw new Error('Could not download the Tracker Data Set');

  // Company keys: TDS entity names. Display names come from entities.
  const entityKeys = new Set<string>();
  const entityOf = (t: TdsTracker) => t.owner.ownedBy ?? t.owner.name;

  const trackers: Record<string, unknown> = {};
  for (const [domain, t] of Object.entries(tds.trackers)) {
    const entity = entityOf(t);
    entityKeys.add(entity);
    trackers[domain] = {
      e: entity,
      c: t.categories ?? [],
      f: t.fingerprinting,
      d: t.default,
      r: (t.rules ?? []).map((r) => (r.action ? { p: r.rule, a: r.action } : { p: r.rule })),
    };
  }
  // Sub-entities ("Google Ads", "Youtube") roll up to their parent company ("Google LLC").
  const parentOf: Record<string, string> = {};
  for (const t of Object.values(tds.trackers)) {
    if (t.owner.ownedBy) parentOf[t.owner.name] = t.owner.ownedBy;
  }
  const domains: Record<string, string> = {};
  for (const [domain, e] of Object.entries(tds.domains)) {
    domains[domain] = parentOf[e] ?? e;
    entityKeys.add(domains[domain]);
  }

  const entities: Record<string, string> = {};
  for (const key of entityKeys) entities[key] = tds.entities[key]?.displayName ?? key;

  const out = {
    source: { ...tds._builtWith, builtAt: new Date().toISOString().slice(0, 10) },
    entities,
    trackers,
    domains,
    cnames: tds.cnames,
  };
  await mkdir(dirname(OUT), { recursive: true });
  const json = JSON.stringify(out);
  await writeFile(OUT, json);
  console.log(
    `Wrote ${OUT}: ${Object.keys(trackers).length} trackers, ${Object.keys(entities).length} companies, ` +
      `${(json.length / 1024).toFixed(0)} KiB`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
