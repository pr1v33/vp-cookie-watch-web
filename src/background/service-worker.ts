/**
 * Observes what each tab's Site does and keeps Findings per Visit, in memory and in history.
 * Observe-only: nothing is blocked. The extension itself makes no network requests.
 */
import rawData from '../data/trackers.json';
import type { TrackerData } from '../core/tracker-data';
import { classifyRequest, classifySetCookie, classifyCookieHeader, classifyFirstPartyCookie, classifyDataLayer, classifyTcf } from '../core/classify';
import { classifyProbe } from '../core/fingerprint';
import { lastMinuteWindow, minuteWindow } from '../core/choice';
import { CookieAttempts } from '../core/cookie-attempts';
import { addSiteCookie, mergeFindings, recordOnVisit } from '../core/findings';
import { siteOf } from '../core/site';
import { verdict } from '../core/verdict';
import { VisitTracker, type LiveVisit, type TrackerState } from '../core/visits';
import type { Finding, NotedChoice, Observation, SiteCookie, Versions, Visit } from '../core/types';
import { SAVE_FAILED_KEY, closeUnfinishedVisits, cookiesKey, eraseLegacy, isKept, keysOf, prune, visitKey } from '../storage/history';
import type { ContentMessage, PageMessage, TabSnapshot } from './messages';

const data = rawData as unknown as TrackerData;

// ---------------------------------------------------------------------------------------------
// State. The service worker can be stopped at any time, so open Visits are mirrored in
// chrome.storage.session. Every listener waits for `ready`, which keeps events in order.

const versions: Versions = {
  extension: chrome.runtime.getManifest().version,
  trackerList: data.source.builtAt ?? '?',
  browser: /Chrome\/[\d.]+/.exec(navigator.userAgent)?.[0].replace('/', ' ') ?? '?',
};
const tracker = new VisitTracker(() => ({ ...versions }));
const attempts = new CookieAttempts();
/** Cookies not tied to a Visit, for the Sites open since the service worker started. */
const siteCookies = new Map<string, Promise<SiteCookie[]>>();
/** The page a request came from, for later steps of the same request that no longer name it. */
const requestPages = new Map<string, string>();

const LIVE = 'live:';
/** Cookies whose save failed, in session storage until it works. */
const UNSAVED_COOKIES = 'unsaved-cookies:';
const DAY = 24 * 60 * 60 * 1000;
const dirtyVisits = new Set<string>();
const dirtySites = new Set<string>();
let failed = false;
let prunedAt = 0;

const ready: Promise<void> = boot().catch((err) => console.error('Cookie Watch could not restore its state', err));

async function boot() {
  const session = await chrome.storage.session.get(null);
  const visits = Object.entries(session).filter(([k]) => k.startsWith(LIVE)).map(([, v]) => v as LiveVisit);
  tracker.load({ tabs: session.tabs as TrackerState['tabs'], docs: session.docs as TrackerState['docs'], visits });
  prunedAt = (session.prunedAt as number | undefined) ?? 0;
  failed = session[SAVE_FAILED_KEY] === true;
  if (failed) {
    // Evidence that could not be saved before the service worker stopped.
    for (const v of visits) dirtyVisits.add(v.id);
    for (const [key, cookies] of Object.entries(session)) {
      if (!key.startsWith(UNSAVED_COOKIES)) continue;
      const site = key.slice(UNSAVED_COOKIES.length);
      siteCookies.set(site, Promise.resolve(cookies as SiteCookie[]));
      dirtySites.add(site);
    }
    schedule();
  }
  if (session.started) return;

  // First run since the browser, or a new version of the extension, started.
  await versionOfBrowser();
  await chrome.storage.session.set({ started: true });
  await eraseLegacy().catch(console.error);
  await closeUnfinishedVisits().catch(console.error);
  const open = await chrome.tabs.query({});
  await Promise.all(open.map((t) => (t.id !== undefined && !t.discarded && t.status !== 'unloaded' ? adopt(t.id) : undefined)));
}

/** The full version: the user agent only carries the major one. */
async function versionOfBrowser() {
  type UaData = { getHighEntropyValues(hints: string[]): Promise<{ fullVersionList?: { brand: string; version: string }[] }> };
  const ua = (navigator as unknown as { userAgentData?: UaData }).userAgentData;
  const list = (await ua?.getHighEntropyValues(['fullVersionList']).catch(() => null))?.fullVersionList ?? [];
  const brand = list.find((b) => b.brand !== 'Chromium' && !/not.*brand/i.test(b.brand)) ?? list.find((b) => b.brand === 'Chromium');
  if (brand) versions.browser = `${brand.brand} ${brand.version}`;
}

/** Starts a Partly Observed Visit for a page that was already open. */
async function adopt(tabId: number) {
  if (tracker.current(tabId)) return;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab?.url || !/^https?:/.test(tab.url)) return;
  const frames = (await chrome.webNavigation.getAllFrames({ tabId }).catch(() => null)) ?? [];
  const now = Date.now();
  const top = frames.find((f) => f.parentFrameId === -1 && f.documentLifecycle === 'active');
  if (tracker.current(tabId)) return;
  tracker.adopt(tabId, tab.url, top?.documentId, now);
  for (const f of frames) if (f.documentId && f.parentDocumentId) tracker.frame(f.documentId, f.parentDocumentId, now);
  touch(tracker.current(tabId));
}

// ---------------------------------------------------------------------------------------------
// Saving: open Visits to session storage, evidence to the history.

let nextFlush: { at: number; timer: ReturnType<typeof setTimeout> } | null = null;
let flushing: Promise<void> = Promise.resolve();

function schedule(delay = 400) {
  const at = Date.now() + delay;
  if (nextFlush && nextFlush.at <= at) return;
  // New evidence does not wait for a later retry.
  if (nextFlush) clearTimeout(nextFlush.timer);
  const timer = setTimeout(() => {
    nextFlush = null;
    flushing = flushing.then(flush, flush);
  }, delay);
  nextFlush = { at, timer };
}

function touch(visit: LiveVisit | null) {
  if (visit) dirtyVisits.add(visit.id);
  schedule();
}

async function flush() {
  const now = Date.now();
  const gone = failed ? [] : tracker.sweep(now);
  const visits = [...dirtyVisits].flatMap((id) => tracker.visits.get(id) ?? []);
  const sites = [...dirtySites];
  dirtyVisits.clear();
  dirtySites.clear();

  const live: Record<string, unknown> = { tabs: tracker.dumpTabs(), docs: tracker.dumpDocs() };
  const kept: Record<string, unknown> = {};
  const emptied: string[] = [];
  for (const v of visits) {
    live[LIVE + v.id] = v;
    if (isKept(v)) kept[visitKey(v)] = forHistory(v);
    else emptied.push(visitKey(v));
  }
  for (const site of sites) kept[cookiesKey(site)] = await cookiesOf(site);

  await chrome.storage.session.set(live).catch(console.error);
  if (gone.length) await chrome.storage.session.remove(gone.map((id) => LIVE + id));
  try {
    if (Object.keys(kept).length) await chrome.storage.local.set(kept);
    if (emptied.length) await chrome.storage.local.remove(emptied);
    if (failed && sites.length) await chrome.storage.session.remove(sites.map((s) => UNSAVED_COOKIES + s));
    await setFailed(false);
  } catch (err) {
    // Nothing older is deleted to make room: keep everything, tell the user, and try again.
    if (!failed) console.error('Cookie Watch could not save evidence', err);
    for (const v of visits) dirtyVisits.add(v.id);
    for (const site of sites) {
      dirtySites.add(site);
      await chrome.storage.session.set({ [UNSAVED_COOKIES + site]: kept[cookiesKey(site)] }).catch(console.error);
    }
    await setFailed(true);
    schedule(20_000);
  }
  for (const v of visits) void updateBadge(v);
  if (tracker.isWaiting()) schedule(5_000);

  if (now - prunedAt > DAY) {
    prunedAt = now;
    await prune(now).catch(console.error);
    siteCookies.clear();
    await chrome.storage.session.set({ prunedAt });
  }
}

async function setFailed(value: boolean) {
  if (failed === value) return;
  failed = value;
  await chrome.storage.session.set({ [SAVE_FAILED_KEY]: value }).catch(console.error);
}

/** The warning about Unattributed Activity only concerns the Visit in progress. */
function forHistory({ unattributed: _, ...visit }: LiveVisit): Visit {
  return visit;
}

// ---------------------------------------------------------------------------------------------
// Cookies not tied to a Visit.

function cookiesOf(site: string): Promise<SiteCookie[]> {
  let p = siteCookies.get(site);
  if (!p) {
    p = chrome.storage.local.get(cookiesKey(site)).then((r) => (r[cookiesKey(site)] as SiteCookie[] | undefined) ?? []);
    siteCookies.set(site, p);
  }
  return p;
}

function recordSiteCookies(site: string, observations: Observation[], at: number): Promise<SiteCookie[]> {
  const next = cookiesOf(site).then((cookies) => observations.reduce((all, o) => addSiteCookie(all, o, at), cookies));
  siteCookies.set(site, next);
  dirtySites.add(site);
  for (const v of tracker.open(site)) dirtyVisits.add(v.id); // for the badge
  schedule();
  return next;
}

/** The evidence shown for a Visit: its own, and the Site's cookies seen since it started. */
async function findingsOf(visit: LiveVisit): Promise<Finding[]> {
  const cookies = (await cookiesOf(visit.site)).filter((c) => c.lastSeen >= visit.startedAt);
  return mergeFindings(visit.findings, cookies.map(({ day: _, ...c }) => c));
}

chrome.cookies.onChanged.addListener(({ cookie, removed }) => {
  if (removed) return;
  const at = Date.now();
  void ready.then(() => {
    const { name, value, domain } = cookie;
    for (const { visit, observation } of attempts.confirmWrite({ name, value, domain, at })) {
      recordOnVisit(visit, observation, at);
      touch(tracker.visits.get(visit.id) ?? null);
    }
    const observation = classifyFirstPartyCookie(name, value, 'written-cookie');
    const site = siteOf(domain.replace(/^\./, ''));
    // Chrome does not say which page wrote it, so it only counts while the Site is open.
    if (observation && site && tracker.open(site).length > 0) void recordSiteCookies(site, [observation], at);
  });
});

/** Tracking cookies present on the Site. Those written during this Visit are already recorded as such. */
async function scanSiteCookies(visit: LiveVisit) {
  const present = await chrome.cookies.getAll({ domain: visit.site });
  const known = await cookiesOf(visit.site);
  const writtenNow = new Set(known.filter((c) => c.kind === 'written-cookie' && c.lastSeen >= visit.startedAt).map((c) => c.detail));
  const observations = present
    .filter((c) => !writtenNow.has(c.name))
    .map((c) => classifyFirstPartyCookie(c.name, c.value, 'stored-cookie'))
    .filter((o): o is Observation => o !== null);
  if (observations.length) await recordSiteCookies(visit.site, observations, Date.now());
}

// ---------------------------------------------------------------------------------------------
// Badge: number of distinct red Tracking Companies on the tab's Site.

const COLORS = { red: '#c62828', orange: '#ef6c00', green: '#2e7d32' } as const;
const GREY = '#6e7781';

async function updateBadge(visit: LiveVisit) {
  const tabId = tracker.tabOf(visit.id);
  if (tabId === null) return;
  const v = verdict(await findingsOf(visit));
  const count = v.level === 'red' ? v.red.length : v.level === 'orange' ? v.orange.length : 0;
  // Nothing seen, but not everything was watched: "?" instead of an empty, reassuring badge.
  const unsure = v.level === 'green' && (visit.partlyObserved || visit.unattributed);
  const text = unsure ? '?' : v.level === 'green' ? '' : count > 0 ? String(count) : '!';
  const title = unsure ? 'badgeUnsure' : v.level === 'green' ? 'badgeNone' : 'badgeCompanies';
  try {
    await chrome.action.setBadgeText({ tabId, text });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: unsure ? GREY : COLORS[v.level] });
    await chrome.action.setTitle({ tabId, title: chrome.i18n.getMessage(title, [String(count)]) });
  } catch {
    // Tab closed in the meantime.
  }
}

// ---------------------------------------------------------------------------------------------
// Navigation: when Visits start and end, and which page each document belongs to.

chrome.webNavigation.onCommitted.addListener((d) => {
  void ready.then(() => {
    if (d.parentDocumentId) return tracker.frame(d.documentId, d.parentDocumentId, d.timeStamp);
    if (d.frameType !== 'outermost_frame') return;
    const hidden = d.documentLifecycle === 'prerender';
    const before = tracker.current(d.tabId);
    tracker.commit({ tabId: d.tabId, documentId: d.documentId, url: d.url, hidden, reload: d.transitionType === 'reload', at: d.timeStamp });
    touch(before);
    touch(tracker.current(d.tabId));
  });
});

// A download, a 204 or a cancelled navigation leaves the page in place. Other errors replace it with an error page.
chrome.webNavigation.onErrorOccurred.addListener((d) => {
  if (d.frameType !== 'outermost_frame' || d.documentLifecycle === 'prerender' || d.error === 'net::ERR_ABORTED') return;
  void ready.then(() => leave(d.tabId, d.timeStamp));
});

chrome.tabs.onRemoved.addListener((tabId) => {
  const at = Date.now();
  void ready.then(() => leave(tabId, at));
});

function leave(tabId: number, at: number) {
  const visit = tracker.current(tabId);
  tracker.leave(tabId, at);
  touch(visit);
}

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status !== 'complete') return;
  void ready.then(() => {
    const visit = tracker.current(tabId);
    if (visit) return scanSiteCookies(visit);
  });
});

// ---------------------------------------------------------------------------------------------
// Network: tracker requests, Consent Mode parameters, cookies sent and received.

interface Source {
  requestId?: string;
  tabId: number;
  documentId?: string;
  parentDocumentId?: string;
  at: number;
}

/** Runs `use` with the Visit whose page made this request, or `giveUp` when Chrome does not name the page. */
function forVisit(s: Source, use: (visit: LiveVisit) => void, giveUp: () => void = () => {}) {
  if (s.documentId && s.parentDocumentId) tracker.frame(s.documentId, s.parentDocumentId, s.at);
  // The request that loads a frame has no document yet, but names the page that contains the frame.
  const page = (s.requestId && requestPages.get(s.requestId)) || s.documentId || s.parentDocumentId;
  if (!page) return giveUp();
  if (s.requestId) requestPages.set(s.requestId, page);
  const known = tracker.knows(page);
  tracker.withVisit(page, s.at, (visit) => {
    use(visit);
    touch(tracker.visits.get(visit.id) ?? null);
  }, giveUp);
  if (!known) {
    schedule(5_000);
    if (s.tabId >= 0) void learnFrames(s.tabId, s.at);
  }
}

/** Frames without a navigation of their own (about:blank) are only listed on request. */
async function learnFrames(tabId: number, at: number) {
  const frames = (await chrome.webNavigation.getAllFrames({ tabId }).catch(() => null)) ?? [];
  for (const f of frames) if (f.documentId && f.parentDocumentId) tracker.frame(f.documentId, f.parentDocumentId, at);
}

const sourceOf = (d: { requestId: string; tabId: number; documentId?: string; parentDocumentId?: string; timeStamp: number }): Source => ({
  requestId: d.requestId,
  tabId: d.tabId,
  documentId: d.documentId,
  parentDocumentId: d.parentDocumentId,
  at: d.timeStamp,
});

function recordAll(visit: LiveVisit, observations: Observation[], at: number) {
  for (const o of observations) recordOnVisit(visit, o, at);
}

/** Unattributed Activity: never recorded, only a warning on the Site it may come from, if that Site is open. */
function warnUnattributed(url: string, initiator: string | undefined) {
  const site = initiator && /^https?:/.test(initiator) ? siteOf(initiator + '/') : null;
  if (!site || classifyRequest(data, url, { site }).observations.length === 0) return;
  for (const visit of tracker.open(site)) {
    visit.unattributed = true;
    touch(visit);
  }
}

const ALL = { urls: ['<all_urls>'] };

// Only remembers the page: a blocker, or another extension, can still stop the request.
chrome.webRequest.onBeforeRequest.addListener((d) => {
  if (d.type === 'main_frame') return;
  const page = d.documentId ?? d.parentDocumentId;
  if (page) void ready.then(() => void (requestPages.has(d.requestId) || requestPages.set(d.requestId, page)));
}, ALL);

// The request is on its way, with its final headers. What was blocked never gets here, and is no evidence.
chrome.webRequest.onSendHeaders.addListener(
  (d) => {
    if (d.type === 'main_frame') return;
    const header = d.requestHeaders?.find((h) => h.name.toLowerCase() === 'cookie')?.value;
    void ready.then(() =>
      forVisit(
        sourceOf(d),
        (visit) => {
          const request = classifyRequest(data, d.url, { site: visit.site });
          recordAll(visit, request.observations, d.timeStamp);
          if (!header) return;
          // Identifier cookies sent to a tracker, whenever they were stored.
          const host = new URL(d.url).hostname;
          for (const c of classifyCookieHeader(header, request, host)) {
            attempts.confirmSent(visit, c.name, c.value, host);
            recordOnVisit(visit, c.observation, d.timeStamp);
          }
        },
        () => warnUnattributed(d.url, d.initiator),
      ),
    );
  },
  ALL,
  ['requestHeaders', 'extraHeaders'],
);

chrome.webRequest.onHeadersReceived.addListener(
  (d) => {
    if (d.type === 'main_frame') return;
    const headers = (d.responseHeaders ?? []).filter((h) => h.name.toLowerCase() === 'set-cookie' && h.value).flatMap((h) => h.value!.split('\n'));
    if (headers.length === 0) return;
    void ready.then(() =>
      forVisit(sourceOf(d), (visit) => {
        const request = classifyRequest(data, d.url, { site: visit.site });
        for (const header of headers) {
          const attempt = classifySetCookie(header, request, new URL(d.url).hostname, d.timeStamp);
          if (!attempt) continue;
          const seen = attempts.attempted(visit, attempt, d.timeStamp);
          recordOnVisit(visit, seen.observation, seen.at);
        }
      }),
    );
  },
  ALL,
  ['responseHeaders', 'extraHeaders'],
);

const forgetRequest = (d: { requestId: string }) => void ready.then(() => requestPages.delete(d.requestId));
chrome.webRequest.onCompleted.addListener(forgetRequest, ALL);
chrome.webRequest.onErrorOccurred.addListener(forgetRequest, ALL);

// ---------------------------------------------------------------------------------------------
// Messages from content scripts (fingerprinting, page-declared consent) and extension pages.

chrome.runtime.onMessage.addListener((message: ContentMessage | PageMessage, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;
  const at = Date.now();
  switch (message.type) {
    case 'probe':
    case 'datalayer':
    case 'tcf': {
      if (!sender.documentId) return;
      void ready.then(() =>
        forVisit({ tabId: sender.tab?.id ?? -1, documentId: sender.documentId, at }, (visit) => {
          const o =
            message.type === 'probe' ? classifyProbe(data, message.probe, visit.site) : message.type === 'datalayer' ? classifyDataLayer(message.entries) : classifyTcf(message.tcf);
          if (o) recordOnVisit(visit, o, at);
        }),
      );
      return;
    }
    default:
      // Only the extension's own pages may read or change the history.
      if (!sender.url?.startsWith(chrome.runtime.getURL(''))) return;
      void ready.then(() => handlePage(message, at)).then(sendResponse, (err) => {
        console.error(err);
        sendResponse(undefined);
      });
      return true; // async response
  }
});

async function handlePage(message: PageMessage, now: number): Promise<TabSnapshot | boolean> {
  if (message.type === 'erase') {
    await erase(message.sites, now);
    return true;
  }
  const { tabId } = message;
  if (message.type === 'getTab') await adopt(tabId);
  const visit = tracker.current(tabId);
  if (message.type === 'getTab') {
    if (!visit) return { site: null, url: tracker.url(tabId), startedAt: now, partlyObserved: false, evidenceDropped: false, unattributed: false, findings: [], choices: [] };
    await scanSiteCookies(visit);
    const { site, startedAt, partlyObserved, evidenceDropped, unattributed, choices } = visit;
    return { site, url: tracker.url(tabId), startedAt, partlyObserved, evidenceDropped, unattributed, choices, findings: await findingsOf(visit) };
  }
  if (!visit) return false;
  if (message.type === 'removeChoice') {
    visit.choices = visit.choices.filter((c) => c.id !== message.id);
  } else {
    const window = message.minute === null ? lastMinuteWindow(now) : minuteWindow(message.minute);
    if (window.from > now || window.to < visit.startedAt) return false;
    const noted: NotedChoice = {
      id: message.id ?? crypto.randomUUID(),
      choice: message.choice,
      window,
      source: message.minute === null ? 'on-the-spot' : 'later',
      notedAt: now,
    };
    visit.choices = [...visit.choices.filter((c) => c.id !== noted.id), noted].sort((a, b) => a.window.from - b.window.from);
    visit.lastActiveAt = Math.max(visit.lastActiveAt, now);
  }
  touch(visit);
  return true;
}

async function erase(sites: string[] | undefined, now: number) {
  const erased = tracker.erase(now, sites);
  for (const id of erased) dirtyVisits.delete(id);
  for (const site of sites ?? [...siteCookies.keys()]) {
    siteCookies.set(site, Promise.resolve([]));
    dirtySites.delete(site);
  }
  // After any save already under way, so that it cannot bring the evidence back.
  flushing = flushing.then(async () => {
    await chrome.storage.local.remove(await keysOf(sites));
    await chrome.storage.session.remove(erased.map((id) => LIVE + id));
    if (failed) await chrome.storage.session.remove((sites ?? [...siteCookies.keys()]).map((s) => UNSAVED_COOKIES + s));
  });
  await flushing;
  for (const visit of tracker.visits.values()) if (visit.endedAt === null) touch(visit);
}
