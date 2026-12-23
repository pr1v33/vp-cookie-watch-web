/**
 * Cookies that tracker scripts write on the Site's OWN domain (so a "third-party only" check misses them).
 * Curated by hand: each pattern is credited to the company whose script sets it. Company keys are TDS
 * entity names so they share display names with network findings.
 */
interface CookiePattern {
  /** Exact name, or a prefix when it ends with '*'. */
  name: string;
  company: string;
}

const PATTERNS: CookiePattern[] = [
  // Google Analytics / Ads
  { name: '_ga', company: 'Google LLC' },
  { name: '_ga_*', company: 'Google LLC' },
  { name: '_gid', company: 'Google LLC' },
  { name: '_gat*', company: 'Google LLC' },
  { name: '_gcl_*', company: 'Google LLC' },
  { name: '__utm*', company: 'Google LLC' },
  { name: '__gads', company: 'Google LLC' },
  { name: '__gpi', company: 'Google LLC' },
  { name: '__eoi', company: 'Google LLC' },
  { name: 'FCNEC', company: 'Google LLC' },
  // Meta
  { name: '_fbp', company: 'Facebook, Inc.' },
  { name: '_fbc', company: 'Facebook, Inc.' },
  // Microsoft (Clarity, Bing Ads)
  { name: '_clck', company: 'Microsoft Corporation' },
  { name: '_clsk', company: 'Microsoft Corporation' },
  { name: '_uetsid', company: 'Microsoft Corporation' },
  { name: '_uetvid', company: 'Microsoft Corporation' },
  // HubSpot
  { name: 'hubspotutk', company: 'HubSpot, Inc.' },
  { name: '__hstc', company: 'HubSpot, Inc.' },
  { name: '__hssc', company: 'HubSpot, Inc.' },
  { name: '__hssrc', company: 'HubSpot, Inc.' },
  // Hotjar
  { name: '_hjSessionUser_*', company: 'Hotjar Ltd' },
  { name: '_hjSession_*', company: 'Hotjar Ltd' },
  { name: '_hjid', company: 'Hotjar Ltd' },
  // TikTok
  { name: '_ttp', company: 'ByteDance Ltd.' },
  { name: '_tt_enable_cookie', company: 'ByteDance Ltd.' },
  { name: 'ttcsid*', company: 'ByteDance Ltd.' },
  // LinkedIn
  { name: 'li_fat_id', company: 'Microsoft Corporation' },
  { name: '_lfa', company: 'Microsoft Corporation' },
  // Pinterest, Snap, Reddit, X
  { name: '_pin_unauth', company: 'Pinterest, Inc.' },
  { name: '_pinterest_ct_ua', company: 'Pinterest, Inc.' },
  { name: '_scid', company: 'Snap Inc.' },
  { name: '_rdt_uuid', company: 'Reddit Inc.' },
  { name: 'personalization_id', company: 'Twitter, Inc.' },
  // Yandex Metrica
  { name: '_ym_uid', company: 'Yandex LLC' },
  { name: '_ym_d', company: 'Yandex LLC' },
  // Criteo
  { name: 'cto_bundle', company: 'Criteo SA' },
  { name: 'cto_bidid', company: 'Criteo SA' },
  // Adobe Analytics / Experience Cloud
  { name: 'AMCV_*', company: 'Adobe Inc.' },
  { name: 's_ecid', company: 'Adobe Inc.' },
  // Quantcast, Segment, Mixpanel, Amplitude, Intercom
  { name: '__qca', company: 'Quantcast Corporation' },
  { name: 'ajs_anonymous_id', company: 'Segment.io, Inc.' },
  { name: 'mp_*_mixpanel', company: 'Mixpanel, Inc.' },
  { name: 'AMP_*', company: 'Amplitude' },
  { name: 'intercom-id-*', company: 'Intercom' },
];

function matches(pattern: string, name: string): boolean {
  if (pattern === name) return true;
  if (!pattern.includes('*')) return false;
  const re = new RegExp('^' + pattern.split('*').map(escapeRe).join('.+') + '$');
  return re.test(name);
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The company that sets a known first-party tracking cookie, or null. */
export function firstPartyCookieCompany(name: string): string | null {
  for (const p of PATTERNS) if (matches(p.name, name)) return p.company;
  return null;
}

export const FIRST_PARTY_COOKIE_COMPANIES = [...new Set(PATTERNS.map((p) => p.company))];
