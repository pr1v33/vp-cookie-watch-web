/**
 * Observes what each tab's Site does and keeps Findings per tab (current page) and per Site (history).
 * Observe-only: nothing is blocked. The extension itself makes no network requests.
 */
import rawData from '../data/trackers.json';
import type { TrackerData } from '../core/tracker-data';
import { classifyRequest, classifySetCookie, classifyCookieHeader, classifyFirstPartyCookie, classifyDataLayer, classifyTcf } from '../core/classify';
import { classifyProbe } from '../core/fingerprint';
import { addObservation } from '../core/findings';
import { siteOf } from '../core/site';
import { verdict } from '../core/verdict';
import type { Finding, Observation } from '../core/types';
import { recordFindings, prune } from '../storage/history';
import type { ContentMessage, PageMessage, TabSnapshot } from './messages';

const data = rawData as unknown as TrackerData;

// ---------------------------------------------------------------------------------------------
// Per-tab state. The service worker can be stopped at any time, so state is mirrored in
// chrome.storage.session and reloaded on demand.

interface TabState {
  site: string | null;
  url: string | null;
  findings: Finding[];
}

const tabs = new Map<number, TabState>();
const loading = new Map<number, Promise<TabState>>();
const tabKey = (tabId: number) => `tab:${tabId}`;

async function getTab(tabId: number): Promise<TabState> {
  const cached = tabs.get(tabId);
  if (cached) return cached;
  let p = loading.get(tabId);
  if (!p) {
    p = chrome.storage.session.get(tabKey(tabId)).then((res) => {
      const state = (res[tabKey(tabId)] as TabState | undefined) ?? { site: null, url: null, findings: [] };
      if (!tabs.has(tabId)) tabs.set(tabId, state);
      loading.delete(tabId);
      return tabs.get(tabId)!;
    });
    loading.set(tabId, p);
  }
  return p;
}

function resetTab(tabId: number, url: string) {
  tabs.set(tabId, { site: siteOf(url), url, findings: [] });
  loading.delete(tabId);
  schedule(tabId);
}

// Pending writes: tab snapshots to session storage, new Findings to the Site history.
const dirtyTabs = new Set<number>();
const pendingHistory = new Map<string, Finding[]>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function schedule(tabId: number) {
  dirtyTabs.add(tabId);
  flushTimer ??= setTimeout(flush, 400);
}

async function flush() {
  flushTimer = null;
  const session: Record<string, TabState> = {};
  for (const tabId of dirtyTabs) {
    const state = tabs.get(tabId);
    if (!state) continue;
    session[tabKey(tabId)] = state;
    void updateBadge(tabId, state);
  }
  dirtyTabs.clear();
  const history = new Map(pendingHistory);
  pendingHistory.clear();
  await Promise.all([chrome.storage.session.set(session), recordFindings(history)]);
}

async function observe(tabId: number, observations: Observation[]) {
  if (observations.length === 0 || tabId < 0) return;
  const state = await getTab(tabId);
  if (!state.site) return;
  const now = Date.now();
  for (const o of observations) {
    state.findings = addObservation(state.findings, o, now);
    const pending = pendingHistory.get(state.site) ?? [];
    pendingHistory.set(state.site, addObservation(pending, o, now));
  }
  schedule(tabId);
}

// ---------------------------------------------------------------------------------------------
// Badge: number of distinct red Tracking Companies on the tab's Site.

const COLORS = { red: '#c62828', orange: '#ef6c00', green: '#2e7d32' } as const;

async function updateBadge(tabId: number, state: TabState) {
  const v = verdict(state.findings);
  const count = v.level === 'red' ? v.red.length : v.level === 'orange' ? v.orange.length : 0;
  const text = v.level === 'green' ? '' : count > 0 ? String(count) : '!';
  try {
    await chrome.action.setBadgeText({ tabId, text });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: COLORS[v.level] });
    await chrome.action.setTitle({
      tabId,
      title:
        v.level === 'green'
          ? chrome.i18n.getMessage('badgeNone')
          : chrome.i18n.getMessage('badgeCompanies', [String(count)]),
    });
  } catch {
    // Tab closed in the meantime.
  }
}

// ---------------------------------------------------------------------------------------------
// Network: tracker requests, Consent Mode parameters, third-party cookies from responses.

chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (details.tabId < 0) return;
    if (details.type === 'main_frame') {
      resetTab(details.tabId, details.url);
      return;
    }
    void (async () => {
      const state = await getTab(details.tabId);
      if (!state.site) return;
      const { observations } = classifyRequest(data, details.url, { site: state.site });
      await observe(details.tabId, observations);
    })();
  },
  { urls: ['<all_urls>'] },
);

// Identifier cookies stored earlier (e.g. on other sites) that the browser sends to a tracker.
chrome.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    if (details.tabId < 0 || details.type === 'main_frame') return;
    const cookie = details.requestHeaders?.find((h) => h.name.toLowerCase() === 'cookie')?.value;
    if (!cookie) return;
    void (async () => {
      const state = await getTab(details.tabId);
      if (!state.site) return;
      const request = classifyRequest(data, details.url, { site: state.site });
      await observe(details.tabId, classifyCookieHeader(cookie, request, new URL(details.url).hostname));
    })();
  },
  { urls: ['<all_urls>'] },
  ['requestHeaders', 'extraHeaders'],
);

chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (details.tabId < 0 || details.type === 'main_frame') return;
    const setCookies = (details.responseHeaders ?? []).filter((h) => h.name.toLowerCase() === 'set-cookie' && h.value);
    if (setCookies.length === 0) return;
    void (async () => {
      const state = await getTab(details.tabId);
      if (!state.site) return;
      const request = classifyRequest(data, details.url, { site: state.site });
      const now = Date.now();
      const observations = setCookies
        .flatMap((h) => h.value!.split('\n'))
        .map((header) => classifySetCookie(header, request, now))
        .filter((o): o is Observation => o !== null);
      await observe(details.tabId, observations);
    })();
  },
  { urls: ['<all_urls>'] },
  ['responseHeaders', 'extraHeaders'],
);

// ---------------------------------------------------------------------------------------------
// First-party tracking cookies (written by tracker scripts on the Site's own domain).

async function tabsOnSite(site: string): Promise<number[]> {
  const open = await chrome.tabs.query({});
  const ids: number[] = [];
  for (const t of open) {
    if (t.id === undefined) continue;
    const state = await getTab(t.id);
    if (state.site === site) ids.push(t.id);
  }
  return ids;
}

chrome.cookies.onChanged.addListener(({ cookie, removed }) => {
  if (removed) return;
  const observation = classifyFirstPartyCookie(cookie.name, cookie.value);
  if (!observation) return;
  const site = siteOf(cookie.domain.replace(/^\./, ''));
  if (!site) return;
  void tabsOnSite(site).then((ids) => Promise.all(ids.map((id) => observe(id, [observation]))));
});

/** Cookies already present (e.g. from a previous visit) count too: they are still sent. */
async function scanSiteCookies(tabId: number) {
  const state = await getTab(tabId);
  if (!state.site) return;
  const cookies = await chrome.cookies.getAll({ domain: state.site });
  const observations = cookies
    .map((c) => classifyFirstPartyCookie(c.name, c.value))
    .filter((o): o is Observation => o !== null);
  await observe(tabId, observations);
}

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === 'complete') void scanSiteCookies(tabId);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabs.delete(tabId);
  dirtyTabs.delete(tabId);
  void chrome.storage.session.remove(tabKey(tabId));
});

// ---------------------------------------------------------------------------------------------
// Messages from content scripts (fingerprinting, page-declared consent) and extension pages.

chrome.runtime.onMessage.addListener((message: ContentMessage | PageMessage, sender, sendResponse) => {
  if (message.type === 'getTab') {
    void (async () => {
      // Tabs opened before the extension was installed or reloaded: take the Site from the tab's URL.
      const known = await getTab(message.tabId);
      if (!known.site) {
        const url = (await chrome.tabs.get(message.tabId).catch(() => null))?.url;
        if (url && /^https?:/.test(url)) resetTab(message.tabId, url);
      }
      await scanSiteCookies(message.tabId);
      const state = await getTab(message.tabId);
      const snapshot: TabSnapshot = { site: state.site, url: state.url, findings: state.findings };
      sendResponse(snapshot);
    })();
    return true; // async response
  }

  const tabId = sender.tab?.id;
  if (tabId === undefined || sender.id !== chrome.runtime.id) return;
  void (async () => {
    const state = await getTab(tabId);
    if (!state.site) return;
    let observation: Observation | null = null;
    if (message.type === 'probe') observation = classifyProbe(data, message.probe, state.site);
    else if (message.type === 'datalayer') observation = classifyDataLayer(message.entries);
    else if (message.type === 'tcf') observation = classifyTcf(message.tcf);
    if (observation) await observe(tabId, [observation]);
  })();
});

// ---------------------------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(() => void prune());
chrome.runtime.onStartup.addListener(() => void prune());
