/** Typed access to the bundled tracker data (built by scripts/build-tracker-data.ts). */

export interface TrackerRule {
  /** Regex source, matched against "host/path". */
  p: string;
  /** Absent = tracking; "ignore" = allowed; "block-ctl-*" = click-to-load embed. */
  a?: string;
}

export interface TrackerEntry {
  /** Company key. */
  e: string;
  /** TDS categories. */
  c: string[];
  /** Fingerprinting score 0–3. */
  f: number;
  /** Default action when no rule matches. */
  d: 'block' | 'ignore';
  r: TrackerRule[];
}

export interface TrackerData {
  source: Record<string, string>;
  entities: Record<string, string>;
  trackers: Record<string, TrackerEntry>;
  /** Domain → company key, for domains that are not themselves trackers. */
  domains: Record<string, string>;
  /** Cloaked first-party host → tracker host it CNAMEs to. */
  cnames: Record<string, string>;
}

/** Hostname suffixes from most to least specific: a.b.example.com → [a.b.example.com, b.example.com, example.com]. */
export function hostSuffixes(host: string): string[] {
  const labels = host.toLowerCase().replace(/\.$/, '').split('.');
  const out: string[] = [];
  for (let i = 0; i < labels.length - 1; i++) out.push(labels.slice(i).join('.'));
  return out;
}

export interface TrackerMatch {
  domain: string;
  entry: TrackerEntry;
  /** True when found through a CNAME cloak (tracker disguised as a first-party subdomain). */
  cloaked: boolean;
}

export function findTracker(data: TrackerData, host: string): TrackerMatch | null {
  const direct = lookup(data, host);
  if (direct) return { ...direct, cloaked: false };
  const target = data.cnames[host.toLowerCase()];
  if (target) {
    const viaCname = lookup(data, target);
    if (viaCname) return { ...viaCname, cloaked: true };
  }
  return null;
}

function lookup(data: TrackerData, host: string): Omit<TrackerMatch, 'cloaked'> | null {
  for (const s of hostSuffixes(host)) {
    const entry = data.trackers[s];
    if (entry) return { domain: s, entry };
  }
  return null;
}

/** The company owning a domain (tracker or not), or null. */
export function companyOfHost(data: TrackerData, host: string): string | null {
  for (const s of hostSuffixes(host)) {
    const t = data.trackers[s];
    if (t) return t.e;
    const d = data.domains[s];
    if (d) return d;
  }
  return null;
}

export function companyName(data: TrackerData, company: string): string {
  if (company.startsWith('host:')) return company.slice(5);
  return data.entities[company] ?? company;
}
