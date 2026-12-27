/** Turns raw browser observations into Observations (Findings without timestamps). Pure. */
import { siteOf } from './site';
import { findTracker, companyOfHost, hostSuffixes, type TrackerData, type TrackerEntry } from './tracker-data';
import { consentFromUrl, consentFromDataLayer, describeConsent, isAllDenied, isAnyGranted } from './consent';
import { firstPartyCookieCompany } from './first-party-cookies';
import type { CookieAttempt } from './cookie-attempts';
import type { Observation } from './types';

/** Company key used for consent claims made through the IAB TCF (not one company, but every ad vendor). */
export const TCF_COMPANY = 'tcf:IAB TCF';

/** Categories that, on their own, are not tracking: CDNs, payments, logins, badges. */
const NEUTRAL_CATEGORIES = new Set(['Content Delivery', 'Online Payment', 'Federated Login', 'SSO', 'Badge']);

/**
 * Consent management platforms: the cookie banner itself. Loading one is how a Site asks for consent,
 * so it is never evidence of tracking (Tracker Radar lists some of them without a category).
 */
const CONSENT_PLATFORM_HOSTS = new Set([
  'privacy-center.org', // Didomi
  'didomi.io',
  'cookielaw.org', // OneTrust
  'onetrust.com',
  'cookiebot.com',
  'cookiebot.eu',
  'usercentrics.eu',
  'consentmanager.net',
  'privacy-mgmt.com', // Sourcepoint
  'sp-prod.net',
  'cmp.quantcast.com',
  'consent.trustarc.com',
  'consensu.org', // IAB TCF CMP domains
  'axept.io',
  'termly.io',
  'cookieyes.com',
  'cdn-cookieyes.com',
  'osano.com',
  'cookie-script.com',
  'cookiehub.net',
  'iubenda.com',
]);

export function isConsentPlatform(host: string): boolean {
  return hostSuffixes(host).some((s) => CONSENT_PLATFORM_HOSTS.has(s));
}

/** Query parameters that carry a per-person identifier (GA client id, Meta browser/click ids, user ids). */
const IDENTIFIER_PARAMS = ['cid', 'uid', 'user_id', '_gid', 'fbp', '_fbp', 'fbc', '_fbc'];

/** Cookies that store a consent choice or anti-abuse token, not an identity. */
const NON_IDENTIFIER_COOKIES =
  /^(euconsent(-v2)?|addtl_consent|usprivacy|didomi_.*|OptanonConsent|OptanonAlertBoxClosed|CookieConsent|__cmpconsent.*|__cmpcc.*|SOCS|CONSENT|AEC|GCLB|AMP_TEST)$/i;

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
  if (isConsentPlatform(url.hostname) || isConsentPlatform(match.domain)) return { observations: [], action: 'ignore', company: match.entry.e };
  // Not a third party when the Site belongs to the same company (Google Analytics on google.com).
  if (!match.cloaked && siteOf(url.hostname) === ctx.site) return NONE;
  const siteCompany = companyOfHost(data, ctx.site);
  if (siteCompany && siteCompany === match.entry.e) return NONE;

  // A disguised subdomain is judged by what it points to: a tracker is tracking, a CDN or login host is not.
  const targetHost = match.cloaked ? (data.cnames[url.hostname.toLowerCase()] ?? match.domain) : url.hostname;
  const target = targetHost + url.pathname + url.search;
  const judged = actionFor(match.entry, target);
  const action = match.cloaked && judged === 'embed' ? 'track' : judged;
  if (action === 'ignore') return { observations: [], action, company: match.entry.e };

  const company = match.entry.e;
  const detail = (match.cloaked ? `${url.hostname} → ${match.domain} (disguised) ` : '') + shortPath(url);
  const observations: Observation[] = [];

  if (action === 'embed') {
    observations.push({ kind: 'embed', company, level: 'orange', detail });
    return { observations, action, company };
  }

  // A request on its own (a script or pixel download) only shows the company was contacted: orange.
  // It is red when it carries an identifier for the person.
  const consent = consentFromUrl(url);
  const idParams = IDENTIFIER_PARAMS.filter((p) => isIdentifierValue(url.searchParams.get(p) ?? ''));
  if (consent && isAllDenied(consent)) {
    observations.push({ kind: 'cookieless-ping', company, level: 'orange', detail: `${detail} [${describeConsent(consent)}]` });
  } else if (idParams.length > 0) {
    observations.push({ kind: 'request', company, level: 'red', detail: `${detail} [identifier: ${idParams.join(', ')}]` });
  } else {
    observations.push({ kind: 'request', company, level: 'orange', detail });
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

function isIdentifierCookie(name: string, value: string): boolean {
  return !NON_IDENTIFIER_COOKIES.test(name) && isIdentifierValue(value);
}

function cookieLevel(request: RequestClassification): Observation['level'] | null {
  if (!request.company) return null;
  if (request.action === 'track') return 'red';
  if (request.action === 'embed') return 'orange';
  return null;
}

/**
 * A Set-Cookie response header on a request already classified by classifyRequest: an Attempted Cookie,
 * since the browser may refuse to keep it.
 * Returns null for deletions, non-identifier values, and requests that are not tracking or embeds.
 */
export function classifySetCookie(header: string, request: RequestClassification, host: string, now: number): CookieAttempt | null {
  const level = cookieLevel(request);
  if (!level) return null;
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
  if (!isIdentifierCookie(name, value)) return null;
  const domain = attrs.map((a) => a.trim()).find((a) => /^domain=/i.test(a))?.slice(7).replace(/^\./, '');
  return {
    observation: { kind: 'attempted-cookie', company: request.company!, level: 'orange', detail: `${name} (${domain || host})` },
    confirmedLevel: level,
    name,
    value,
    host: domain || host,
  };
}

/**
 * The Cookie request header the browser sends with a request already classified by classifyRequest:
 * Sent Cookies that let the company recognize the person.
 */
export function classifyCookieHeader(
  header: string,
  request: RequestClassification,
  host: string,
): { observation: Observation; name: string; value: string }[] {
  const level = cookieLevel(request);
  if (!level) return [];
  const out: { observation: Observation; name: string; value: string }[] = [];
  for (const pair of header.split(';')) {
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (!isIdentifierCookie(name, value)) continue;
    out.push({ observation: { kind: 'sent-cookie', company: request.company!, level, detail: `${name} (sent to ${host})` }, name, value });
  }
  return out;
}

/** A known tracking cookie on the Site's own domain: just present (orange), or reported written (red). */
export function classifyFirstPartyCookie(name: string, value: string, kind: 'stored-cookie' | 'written-cookie'): Observation | null {
  const company = firstPartyCookieCompany(name);
  if (!company || !isIdentifierCookie(name, value)) return null;
  return { kind, company, level: kind === 'written-cookie' ? 'red' : 'orange', detail: name };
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
