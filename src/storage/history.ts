/**
 * History, kept locally (chrome.storage.local) and erasable: Visits with Findings or a noted choice, one
 * key each, and per Site the cookies not tied to a Visit. Only the service worker writes it.
 */
import { mergeFindings } from '../core/findings';
import { verdict, worstVerdict, type Verdict } from '../core/verdict';
import type { Finding, SiteCookie, Visit } from '../core/types';

/** Everything kept about one Site. */
export interface SiteRecord {
  site: string;
  firstSeen: number;
  lastSeen: number;
  /** Oldest first. */
  visits: Visit[];
  cookies: SiteCookie[];
}

export type JurisdictionId = 'eu-gdpr' | 'qc-loi25' | 'ca-pipeda';

export interface Settings {
  jurisdiction: JurisdictionId;
  letterLang: 'fr' | 'en';
  retentionDays: number;
}

const VISIT = 'visit:';
const COOKIES = 'cookies:';
/** Records from before Visits were kept: they cannot be trusted as evidence. */
const LEGACY = 'site:';
const SETTINGS_KEY = 'settings';
const LEGACY_NOTICE_KEY = 'legacyErased';
/** In chrome.storage.session: true while evidence is waiting for a save that failed. */
export const SAVE_FAILED_KEY = 'saveFailed';
const DAY = 24 * 60 * 60 * 1000;

export const visitKey = (v: { site: string; id: string }) => `${VISIT}${v.site}:${v.id}`;
export const cookiesKey = (site: string) => COOKIES + site;

export const DEFAULT_SETTINGS: Settings = {
  jurisdiction: 'eu-gdpr',
  letterLang: globalThis.chrome?.i18n?.getUILanguage?.().startsWith('fr') ? 'fr' : 'en',
  retentionDays: 90,
};

export async function getSettings(): Promise<Settings> {
  const { [SETTINGS_KEY]: s } = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...(s as Partial<Settings> | undefined) };
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

/** Whether a Visit belongs in history: Visits where nothing was seen are not recorded. */
export const isKept = (v: Visit) => v.findings.length > 0 || v.choices.length > 0;

/** Groups stored entries by Site, most recently seen first. Exported for tests. */
export function groupBySite(stored: Record<string, unknown>): SiteRecord[] {
  const sites = new Map<string, SiteRecord>();
  const record = (site: string) => {
    let r = sites.get(site);
    if (!r) sites.set(site, (r = { site, firstSeen: Infinity, lastSeen: 0, visits: [], cookies: [] }));
    return r;
  };
  const seen = (r: SiteRecord, first: number, last: number) => {
    r.firstSeen = Math.min(r.firstSeen, first);
    r.lastSeen = Math.max(r.lastSeen, last);
  };
  for (const [key, value] of Object.entries(stored)) {
    if (key.startsWith(VISIT)) {
      const visit = value as Visit;
      const r = record(visit.site);
      r.visits.push(visit);
      seen(r, visit.startedAt, visit.lastActiveAt);
    } else if (key.startsWith(COOKIES)) {
      const cookies = value as SiteCookie[];
      if (cookies.length === 0) continue;
      const r = record(key.slice(COOKIES.length));
      r.cookies = cookies.slice().sort((a, b) => a.firstSeen - b.firstSeen);
      for (const c of cookies) seen(r, c.firstSeen, c.lastSeen);
    }
  }
  for (const r of sites.values()) r.visits.sort((a, b) => a.startedAt - b.startedAt);
  return [...sites.values()].sort((a, b) => b.lastSeen - a.lastSeen);
}

export async function listSites(): Promise<SiteRecord[]> {
  return groupBySite(await chrome.storage.local.get(null));
}

/** Every Finding about a Site, repeats across Visits merged. */
export function allFindings(r: SiteRecord): Finding[] {
  return [...r.visits.map((v) => v.findings), r.cookies].reduce<Finding[]>((all, list) => mergeFindings(all, list), []);
}

/** The worst Verdict among the Visits and cookies kept for a Site. */
export function siteVerdict(r: SiteRecord): Verdict {
  return worstVerdict([...r.visits.map((v) => verdict(v.findings)), verdict(r.cookies)]);
}

/** Keys of everything stored about some Sites (all of them by default). */
export async function keysOf(sites?: string[]): Promise<string[]> {
  const siteOfKey = (k: string) =>
    k.startsWith(COOKIES) ? k.slice(COOKIES.length) : k.startsWith(VISIT) ? k.slice(VISIT.length, k.lastIndexOf(':')) : null;
  return Object.keys(await chrome.storage.local.get(null)).filter((k) => {
    const site = siteOfKey(k);
    return site !== null && (!sites || sites.includes(site));
  });
}

/** What to remove and change so that nothing is kept past the retention period. Visits go as a whole. */
export function expired(stored: Record<string, unknown>, cutoff: number): { remove: string[]; update: Record<string, SiteCookie[]> } {
  const remove: string[] = [];
  const update: Record<string, SiteCookie[]> = {};
  for (const [key, value] of Object.entries(stored)) {
    if (key.startsWith(VISIT)) {
      if ((value as Visit).lastActiveAt < cutoff) remove.push(key);
    } else if (key.startsWith(COOKIES)) {
      const cookies = value as SiteCookie[];
      const kept = cookies.filter((c) => c.lastSeen >= cutoff);
      if (kept.length === 0) remove.push(key);
      else if (kept.length < cookies.length) update[key] = kept;
    }
  }
  return { remove, update };
}

export async function prune(now = Date.now()): Promise<void> {
  const { retentionDays } = await getSettings();
  const { remove, update } = expired(await chrome.storage.local.get(null), now - retentionDays * DAY);
  if (remove.length) await chrome.storage.local.remove(remove);
  if (Object.keys(update).length) await chrome.storage.local.set(update);
}

/** Visits left open when the browser closed end at their last activity. */
export async function closeUnfinishedVisits(): Promise<void> {
  const update: Record<string, Visit> = {};
  for (const [key, value] of Object.entries(await chrome.storage.local.get(null))) {
    if (key.startsWith(VISIT) && (value as Visit).endedAt === null) update[key] = { ...(value as Visit), endedAt: (value as Visit).lastActiveAt };
  }
  if (Object.keys(update).length) await chrome.storage.local.set(update);
}

/** Erases history from before Visits were kept, and remembers to tell the user once. */
export async function eraseLegacy(): Promise<void> {
  const keys = Object.keys(await chrome.storage.local.get(null)).filter((k) => k.startsWith(LEGACY));
  if (keys.length === 0) return;
  await chrome.storage.local.remove(keys);
  await chrome.storage.local.set({ [LEGACY_NOTICE_KEY]: true });
}

export async function legacyNotice(): Promise<boolean> {
  return (await chrome.storage.local.get(LEGACY_NOTICE_KEY))[LEGACY_NOTICE_KEY] === true;
}

export async function dismissLegacyNotice(): Promise<void> {
  await chrome.storage.local.remove(LEGACY_NOTICE_KEY);
}

export async function saveFailed(): Promise<boolean> {
  return (await chrome.storage.session.get(SAVE_FAILED_KEY))[SAVE_FAILED_KEY] === true;
}
