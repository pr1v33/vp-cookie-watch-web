/**
 * Which Visit an observation belongs to. A Site is certain only when Chrome names the page (document)
 * that caused it; everything else is given up rather than guessed. No browser APIs: the service worker
 * feeds it navigation events and saves its state.
 */
import { siteOf } from './site';
import type { Versions, Visit } from './types';

/** How long to wait for Chrome to tell us about a document we have only seen a request from. */
export const UNKNOWN_DOCUMENT_WAIT = 10_000;
/** How long a finished Visit can still receive late requests, and a page loaded in advance can wait to be shown. */
export const LATE_WAIT = 30 * 60_000;
const MAX_DOCUMENTS = 3000;

/** A document of a Visit, a frame inside another document, or a page loaded in advance and not shown yet. */
interface Doc {
  parent?: string;
  /** Null when the page is not on a Site, or when its evidence was erased. */
  visitId?: string | null;
  hidden?: true;
  /** What a hidden page did was held in memory, and the service worker stopped since. */
  lost?: true;
  at: number;
}

interface Tab {
  visitId: string | null;
  url: string;
  /** Page already open when we started watching; its own commit event may still arrive. */
  adoptedDoc?: string;
}

/** A Visit in progress. The warning is never saved to history. */
export interface LiveVisit extends Visit {
  /** Unattributed Activity was seen that may come from this Site. */
  unattributed: boolean;
}

export interface TrackerState {
  tabs: [number, Tab][];
  docs: [string, Doc][];
  visits: LiveVisit[];
}

interface Held {
  since: number;
  waiting: { use: (visit: LiveVisit) => void; giveUp: () => void }[];
}

export interface Commit {
  tabId: number;
  documentId: string;
  url: string;
  /** Loaded in advance (prerendered): the user has not seen it. */
  hidden: boolean;
  reload: boolean;
  at: number;
}

const webSite = (url: string) => (/^https?:/.test(url) ? siteOf(url) : null);

export class VisitTracker {
  readonly visits = new Map<string, LiveVisit>();
  private tabs = new Map<number, Tab>();
  private docs = new Map<string, Doc>();
  private held = new Map<string, Held>();
  private readonly versions: () => Versions;
  private readonly newId: () => string;

  constructor(versions: () => Versions, newId: () => string = () => crypto.randomUUID()) {
    this.versions = versions;
    this.newId = newId;
  }

  load(state: Partial<TrackerState>) {
    for (const [id, tab] of state.tabs ?? []) this.tabs.set(id, tab);
    for (const [id, doc] of state.docs ?? []) this.docs.set(id, doc.hidden ? { ...doc, lost: true } : doc);
    for (const visit of state.visits ?? []) this.visits.set(visit.id, visit);
  }

  dumpTabs = () => [...this.tabs];
  dumpDocs = () => [...this.docs];

  /** The open Visit of a tab. */
  current(tabId: number): LiveVisit | null {
    const id = this.tabs.get(tabId)?.visitId;
    return (id && this.visits.get(id)) || null;
  }

  url = (tabId: number): string | null => this.tabs.get(tabId)?.url ?? null;

  tabOf(visitId: string): number | null {
    for (const [tabId, tab] of this.tabs) if (tab.visitId === visitId) return tabId;
    return null;
  }

  /** Open Visits to a Site. */
  open(site: string): LiveVisit[] {
    return [...this.visits.values()].filter((v) => v.site === site && v.endedAt === null);
  }

  /** The tab now shows a new page (or a page loaded in advance is ready, when hidden). */
  commit(e: Commit): void {
    if (e.hidden) {
      this.setDoc(e.documentId, { hidden: true, at: e.at });
      const early = this.held.get(e.documentId);
      this.held.set(e.documentId, { since: e.at, waiting: early?.waiting ?? [] });
      return;
    }
    const lost = this.docs.get(e.documentId)?.lost;
    const site = webSite(e.url);
    const tab = this.tabs.get(e.tabId);
    let visit = this.current(e.tabId);

    if (visit && visit.site === site) {
      // We started between the page opening and its commit event: nothing was missed after all.
      if (visit.partlyObserved && tab?.adoptedDoc === e.documentId) visit.partlyObserved = false;
      else if (visit.partlyObserved && e.reload) visit = this.replace(visit, e.at, false);
    } else {
      if (visit) this.end(visit, e.at);
      visit = site ? this.start(site, e.at, false) : null;
    }
    this.tabs.set(e.tabId, { visitId: visit?.id ?? null, url: e.url });
    this.setDoc(e.documentId, { visitId: visit?.id ?? null, at: e.at });
    // What the page did before being shown was held in memory; if that is gone, say so.
    if (visit && lost) visit.evidenceDropped = true;
    this.release(e.documentId);
  }

  /** A frame inside a page. */
  frame(documentId: string, parentDocumentId: string, at: number): void {
    if (documentId === parentDocumentId || this.docs.get(documentId)?.parent === parentDocumentId) return;
    this.setDoc(documentId, { parent: parentDocumentId, at });
    this.release(documentId);
  }

  /** A page that was already open when we started watching. */
  adopt(tabId: number, url: string, documentId: string | undefined, at: number): void {
    const site = webSite(url);
    if (!site || this.current(tabId)) return;
    const visit = this.start(site, at, true);
    this.tabs.set(tabId, { visitId: visit.id, url, adoptedDoc: documentId });
    if (documentId) {
      this.setDoc(documentId, { visitId: visit.id, at });
      this.release(documentId);
    }
  }

  /** The tab closed, or no longer shows a page of a Site. */
  leave(tabId: number, at: number): void {
    const visit = this.current(tabId);
    if (visit) this.end(visit, at);
    this.tabs.delete(tabId);
  }

  /** Runs `use` with the Visit whose page is `documentId`: now, once Chrome tells us about it, or never. */
  withVisit(documentId: string, at: number, use: (visit: LiveVisit) => void, giveUp: () => void): void {
    const root = this.rootOf(documentId);
    const doc = this.docs.get(root);
    if (doc && !doc.hidden) {
      const visit = doc.visitId ? this.visits.get(doc.visitId) : undefined;
      if (visit) use(visit);
      return;
    }
    const held = this.held.get(root) ?? { since: at, waiting: [] };
    held.waiting.push({ use, giveUp });
    this.held.set(root, held);
  }

  /** Whether Chrome has told us about this document. */
  knows = (documentId: string): boolean => this.docs.has(this.rootOf(documentId));

  /** Whether some observations still wait for their document. */
  isWaiting = (): boolean => [...this.held.keys()].some((id) => !this.docs.get(id)?.hidden);

  /** Drops what waited too long, and finished Visits that can no longer receive anything. Returns the ids dropped. */
  sweep(now: number): string[] {
    for (const [id, held] of this.held) {
      const hidden = this.docs.get(id)?.hidden;
      if (now - held.since < (hidden ? LATE_WAIT : UNKNOWN_DOCUMENT_WAIT)) continue;
      this.held.delete(id);
      // A page never shown is no Visit, so there is nothing to report about it.
      if (hidden) this.docs.delete(id);
      else for (const w of held.waiting) w.giveUp();
    }
    const gone: string[] = [];
    for (const v of this.visits.values()) if (v.endedAt !== null && now - v.endedAt > LATE_WAIT) gone.push(v.id);
    for (const id of gone) this.visits.delete(id);
    if (gone.length) {
      const dead = [...this.docs.keys()].filter((id) => {
        const visitId = this.docs.get(this.rootOf(id))?.visitId;
        return visitId && !this.visits.has(visitId);
      });
      for (const id of dead) this.docs.delete(id);
    }
    return gone;
  }

  /** Forgets the evidence of Sites (all of them by default). A stay still in progress starts again, partly observed. */
  erase(at: number, sites?: string[]): string[] {
    const erased: string[] = [];
    for (const visit of [...this.visits.values()]) {
      if (sites && !sites.includes(visit.site)) continue;
      erased.push(visit.id);
      if (visit.endedAt === null) this.replace(visit, at, true);
      this.visits.delete(visit.id);
      for (const doc of this.docs.values()) if (doc.visitId === visit.id) doc.visitId = null;
    }
    return erased;
  }

  private start(site: string, at: number, partlyObserved: boolean): LiveVisit {
    const visit: LiveVisit = {
      id: this.newId(),
      site,
      startedAt: at,
      endedAt: null,
      lastActiveAt: at,
      partlyObserved,
      evidenceDropped: false,
      findings: [],
      choices: [],
      observedBy: this.versions(),
      unattributed: false,
    };
    this.visits.set(visit.id, visit);
    return visit;
  }

  private end(visit: LiveVisit, at: number) {
    visit.endedAt = at;
  }

  /** Ends a Visit and starts another in its place. When erasing, pages still open belong to the new one. */
  private replace(old: LiveVisit, at: number, erasing: boolean): LiveVisit {
    const next = this.start(old.site, at, erasing);
    this.end(old, at);
    const tabId = this.tabOf(old.id);
    if (tabId !== null) this.tabs.get(tabId)!.visitId = next.id;
    if (erasing) for (const doc of this.docs.values()) if (doc.visitId === old.id) doc.visitId = next.id;
    return next;
  }

  private rootOf(documentId: string): string {
    let id = documentId;
    for (let depth = 0; depth < 50; depth++) {
      const parent = this.docs.get(id)?.parent;
      if (!parent) return id;
      id = parent;
    }
    return id;
  }

  private setDoc(id: string, doc: Doc) {
    this.docs.delete(id); // keep the most recent last
    this.docs.set(id, doc);
    if (this.docs.size <= MAX_DOCUMENTS) return;
    // Frames go first: losing a page would lose everything inside it.
    const oldestFrame = [...this.docs].find(([key, d]) => d.parent && key !== id)?.[0];
    this.docs.delete(oldestFrame ?? this.docs.keys().next().value!);
  }

  private release(documentId: string) {
    const held = this.held.get(documentId);
    if (!held) return;
    this.held.delete(documentId);
    for (const w of held.waiting) this.withVisit(documentId, held.since, w.use, w.giveUp);
  }
}
