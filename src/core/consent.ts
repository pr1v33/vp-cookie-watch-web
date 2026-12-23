/**
 * Google Consent Mode parameters found on Google tag requests.
 *  - gcs=G1xy: x = ad_storage, y = analytics_storage (1 granted, 0 denied, '-' not set).
 *  - gcd=13a3b3c3d...: after the "1" prefix, every second character is a state letter for
 *    ad_storage, analytics_storage, ad_user_data, ad_personalization (in that order).
 */
import type { ConsentState, ConsentValue, ConsentPurpose } from './types';

const GCD_PURPOSES: ConsentPurpose[] = ['ad_storage', 'analytics_storage', 'ad_user_data', 'ad_personalization'];

/** Final state per letter (after any "update" command). l = not set. */
const GCD_LETTER: Record<string, ConsentValue | undefined> = {
  p: 'denied', // denied by default, no update
  q: 'denied', // denied by default and update
  m: 'denied', // denied by update only
  u: 'denied', // granted by default, denied by update
  t: 'granted', // granted by default, no update
  r: 'granted', // denied by default, granted by update
  n: 'granted', // granted by update only
  v: 'granted', // granted by default and update
};

export function parseGcs(gcs: string): ConsentState | null {
  const m = /^G1([01-])([01-])$/.exec(gcs);
  if (!m) return null;
  const state: ConsentState = {};
  const v = (c: string): ConsentValue | undefined => (c === '1' ? 'granted' : c === '0' ? 'denied' : undefined);
  if (v(m[1])) state.ad_storage = v(m[1]);
  if (v(m[2])) state.analytics_storage = v(m[2]);
  return state;
}

export function parseGcd(gcd: string): ConsentState | null {
  if (!/^1[0-9a-z]{8,}$/i.test(gcd)) return null;
  const state: ConsentState = {};
  GCD_PURPOSES.forEach((purpose, i) => {
    const value = GCD_LETTER[gcd[2 + i * 2]?.toLowerCase()];
    if (value) state[purpose] = value;
  });
  return state;
}

/** Consent Mode state carried by a request URL, or null when the URL carries none. */
export function consentFromUrl(url: URL): ConsentState | null {
  const gcs = url.searchParams.get('gcs');
  const gcd = url.searchParams.get('gcd');
  const fromGcs = gcs ? parseGcs(gcs) : null;
  const fromGcd = gcd ? parseGcd(gcd) : null;
  if (!fromGcs && !fromGcd) return null;
  // gcd carries more purposes; gcs is authoritative for the two it carries.
  const merged = { ...fromGcd, ...fromGcs };
  return Object.keys(merged).length ? merged : null;
}

export function isAnyGranted(state: ConsentState): boolean {
  return Object.values(state).includes('granted');
}

export function isAllDenied(state: ConsentState): boolean {
  const values = Object.values(state);
  return values.length > 0 && values.every((v) => v === 'denied');
}

export function describeConsent(state: ConsentState): string {
  return (Object.entries(state) as [ConsentPurpose, ConsentValue][]).map(([k, v]) => `${k}=${v}`).join(', ');
}

/**
 * Consent passed in a dataLayer / gtag call: gtag('consent', 'default'|'update', {...}).
 * Returns the state described by the most recent call, or null.
 */
export function consentFromDataLayer(entries: unknown[]): ConsentState | null {
  let state: ConsentState | null = null;
  for (const entry of entries) {
    const args = Array.isArray(entry) ? entry : isArgumentsLike(entry) ? Array.from(entry as ArrayLike<unknown>) : null;
    if (!args || args[0] !== 'consent' || typeof args[2] !== 'object' || args[2] === null) continue;
    const next: ConsentState = { ...(state ?? {}) };
    for (const purpose of GCD_PURPOSES) {
      const v = (args[2] as Record<string, unknown>)[purpose];
      if (v === 'granted' || v === 'denied') next[purpose] = v;
    }
    state = next;
  }
  return state && Object.keys(state).length ? state : null;
}

function isArgumentsLike(x: unknown): boolean {
  return typeof x === 'object' && x !== null && typeof (x as { length?: unknown }).length === 'number' && 0 in (x as object);
}
