/** Turns raw browser observations into Observations (Findings without timestamps). Pure. */
import { siteOf } from './site';
import { findTracker, companyOfHost, type TrackerData, type TrackerEntry } from './tracker-data';
import { consentFromUrl, consentFromDataLayer, describeConsent, isAllDenied, isAnyGranted } from './consent';
import { firstPartyCookieCompany } from './first-party-cookies';
import type { Observation } from './types';

/** Company key used for consent claims made through the IAB TCF (not one company, but every ad vendor). */
export const TCF_COMPANY = 'tcf:IAB TCF';

/** Categories that, on their own, are not tracking: CDNs, payments, logins, badges. */
const NEUTRAL_CATEGORIES = new Set(['Content Delivery', 'Online Payment', 'Federated Login', 'SSO', 'Badge']);

type Action = 'track' | 'embed' | 'ignore';

const regexCache = new Map<string, RegExp>();
function ruleRegex(source: string): RegExp {
  let re = regexCache.get(source);
  if (!re) regexCache.set(source, (re = new RegExp(source)));
  return re;
}

function actionFor(entry: TrackerEntry, target: string): Action {
  for (const rule of entry.r) {
    if (ruleRegex(rule.p).test(target)) {
      if (!rule.a) return 'track';
      if (rule.a.startsWith('block-ctl')) return 'embed';
      return 'ignore';
    }
  }
  if (entry.d === 'ignore') return 'ignore';
  if (entry.c.length > 0 && entry.c.every((c) => NEUTRAL_CATEGORIES.has(c))) return 'ignore';
  return 'track';
}

function shortPath(url: URL): string {
  const path = url.pathname.length > 80 ? url.pathname.slice(0, 77) + '...' : url.pathname;
  return url.hostname + path;
}

export interface RequestContext {
  /** The Site shown in the tab's address bar. */
  site: string;
}

export interface RequestClassification {
  observations: Observation[];
  /** How the request was judged, so a response with cookies can be judged the same way. */
  action: Action | null;
  company: string | null;
}

const NONE: RequestClassification = { observations: [], action: null, company: null };

export function classifyRequest(data: TrackerData, rawUrl: string, ctx: RequestContext): RequestClassification {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return NONE;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return NONE;

  const match = findTracker(data, url.hostname);
  if (!match) return NONE;
  // Not a third party when the Site belongs to the same company (Google Analytics on google.com).
  if (!match.cloaked && siteOf(url.hostname) === ctx.site) return NONE;
  const siteCompany = companyOfHost(data, ctx.site);
  if (siteCompany && siteCompany === match.entry.e) return NONE;

  const target = url.hostname + url.pathname + url.search;
  const action = match.cloaked ? 'track' : actionFor(match.entry, target);
  if (action === 'ignore') return { observations: [], action, company: match.entry.e };

  const company = match.entry.e;
  const detail = (match.cloaked ? `${url.hostname} → ${match.domain} (disguised) ` : '') + shortPath(url);
  const observations: Observation[] = [];

  if (action === 'embed') {
    observations.push({ kind: 'embed', company, level: 'orange', detail });
    return { observations, action, company };
  }

  const consent = consentFromUrl(url);
  if (consent && isAllDenied(consent)) {
    observations.push({ kind: 'cookieless-ping', company, level: 'orange', detail: `${detail} [${describeConsent(consent)}]` });
  } else {
    observations.push({ kind: 'request', company, level: 'red', detail });
  }
  if (consent && isAnyGranted(consent)) {
    observations.push({ kind: 'consent-claim', company, level: 'red', detail: describeConsent(consent) });
  }
  return { observations, action, company };
}

/** A cookie value looks like an identifier: long enough to single out a person. */
function isIdentifierValue(value: string): boolean {
  return value.length >= 8 && !/^(true|false|null|undefined|\d{1,7})$/i.test(value);
}

/**
 * A Set-Cookie response header on a request already classified by classifyRequest.
 * Returns null for deletions, non-identifier values, and requests that are not tracking or embeds.
 */
export function classifySetCookie(header: string, request: RequestClassification, now: number): Observation | null {
  if (!request.company || (request.action !== 'track' && request.action !== 'embed')) return null;
  const [pair, ...attrs] = header.split(';');
  const eq = pair.indexOf('=');
  if (eq <= 0) return null;
  const name = pair.slice(0, eq).trim();
  const value = pair.slice(eq + 1).trim();
  for (const attr of attrs) {
    const [k, v = ''] = attr.split('=').map((s) => s.trim());
    if (/^max-age$/i.test(k) && Number(v) <= 0) return null;
    if (/^expires$/i.test(k) && Date.parse(v) < now) return null;
  }
  if (!isIdentifierValue(value)) return null;
  const domain = attrs.map((a) => a.trim()).find((a) => /^domain=/i.test(a))?.slice(7);
  return {
    kind: 'cookie',
    company: request.company,
    level: request.action === 'track' ? 'red' : 'orange',
    detail: `${name}${domain ? ` (${domain.replace(/^\./, '')})` : ''}`,
  };
}

/** A cookie stored on the Site's own domain, written by a known tracker script. */
export function classifyFirstPartyCookie(name: string, value: string): Observation | null {
  const company = firstPartyCookieCompany(name);
  if (!company || !isIdentifierValue(value)) return null;
  return { kind: 'cookie', company, level: 'red', detail: name };
}

/** Consent declared by the page itself through gtag()/dataLayer. Only a "granted" claim is a Finding. */
export function classifyDataLayer(entries: unknown[]): Observation | null {
  const state = consentFromDataLayer(entries);
  if (!state || !isAnyGranted(state)) return null;
  return { kind: 'consent-claim', company: 'Google LLC', level: 'red', detail: `gtag consent: ${describeConsent(state)}` };
}

export interface TcfData {
  gdprApplies?: boolean;
  purposeConsents: Record<string, boolean>;
  cmpId?: number;
}

/** Consent declared through the IAB TCF API. Only consented purposes make a Finding. */
export function classifyTcf(tcf: TcfData): Observation | null {
  const granted = Object.entries(tcf.purposeConsents)
    .filter(([, v]) => v)
    .map(([k]) => k)
    .sort((a, b) => Number(a) - Number(b));
  if (granted.length === 0) return null;
  return {
    kind: 'consent-claim',
    company: TCF_COMPANY,
    level: 'red',
    detail: `TCF purposes consented: ${granted.join(', ')}${tcf.cmpId ? ` (CMP #${tcf.cmpId})` : ''}`,
  };
}
