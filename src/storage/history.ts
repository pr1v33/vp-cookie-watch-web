/** History of Sites: what each Site did, kept locally (chrome.storage.local) and erasable. */
import { mergeFindings } from '../core/findings';
import type { Finding } from '../core/types';

export interface SiteRecord {
  site: string;
  firstSeen: number;
  lastSeen: number;
  findings: Finding[];
}

export type JurisdictionId = 'eu-gdpr' | 'qc-loi25' | 'ca-pipeda';

export interface Settings {
  jurisdiction: JurisdictionId;
  letterLang: 'fr' | 'en';
  retentionDays: number;
}

const SITE_PREFIX = 'site:';
const SETTINGS_KEY = 'settings';
const DAY = 24 * 60 * 60 * 1000;

export const DEFAULT_SETTINGS: Settings = {
  jurisdiction: 'eu-gdpr',
  letterLang: chrome.i18n?.getUILanguage?.().startsWith('fr') ? 'fr' : 'en',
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

export async function getSite(site: string): Promise<SiteRecord | null> {
  const key = SITE_PREFIX + site;
  const { [key]: rec } = await chrome.storage.local.get(key);
  return (rec as SiteRecord | undefined) ?? null;
}

export async function listSites(): Promise<SiteRecord[]> {
  const all = await chrome.storage.local.get(null);
  return Object.entries(all)
    .filter(([k]) => k.startsWith(SITE_PREFIX))
    .map(([, v]) => v as SiteRecord)
    .sort((a, b) => b.lastSeen - a.lastSeen);
}

/** Merges new Findings into the stored record of each Site. */
export async function recordFindings(batch: Map<string, Finding[]>): Promise<void> {
  if (batch.size === 0) return;
  const keys = [...batch.keys()].map((s) => SITE_PREFIX + s);
  const stored = await chrome.storage.local.get(keys);
  const updates: Record<string, SiteRecord> = {};
  for (const [site, findings] of batch) {
    if (findings.length === 0) continue;
    const prev = stored[SITE_PREFIX + site] as SiteRecord | undefined;
    const merged = mergeFindings(prev?.findings ?? [], findings);
    updates[SITE_PREFIX + site] = {
      site,
      firstSeen: Math.min(prev?.firstSeen ?? Infinity, ...findings.map((f) => f.firstSeen)),
      lastSeen: Math.max(prev?.lastSeen ?? 0, ...findings.map((f) => f.lastSeen)),
      findings: merged.slice(-500),
    };
  }
  await chrome.storage.local.set(updates);
}

export async function eraseSites(sites?: string[]): Promise<void> {
  const keys = sites ? sites.map((s) => SITE_PREFIX + s) : (await listSites()).map((r) => SITE_PREFIX + r.site);
  await chrome.storage.local.remove(keys);
}

/** Drops Sites not seen within the retention period, and old Findings within kept Sites. */
export async function prune(now = Date.now()): Promise<void> {
  const { retentionDays } = await getSettings();
  const cutoff = now - retentionDays * DAY;
  const sites = await listSites();
  const remove: string[] = [];
  const update: Record<string, SiteRecord> = {};
  for (const rec of sites) {
    if (rec.lastSeen < cutoff) remove.push(SITE_PREFIX + rec.site);
    else if (rec.findings.some((f) => f.lastSeen < cutoff)) {
      update[SITE_PREFIX + rec.site] = { ...rec, findings: rec.findings.filter((f) => f.lastSeen >= cutoff) };
    }
  }
  if (remove.length) await chrome.storage.local.remove(remove);
  if (Object.keys(update).length) await chrome.storage.local.set(update);
}
