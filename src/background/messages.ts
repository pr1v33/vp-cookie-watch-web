/** Messages between content scripts, pages and the service worker. */
import type { Probe } from '../core/fingerprint';
import type { TcfData } from '../core/classify';
import type { BannerChoice, Finding, NotedChoice } from '../core/types';

export type ContentMessage =
  | { type: 'probe'; probe: Probe }
  | { type: 'datalayer'; entries: unknown[] }
  | { type: 'tcf'; tcf: TcfData };

export type PageMessage =
  | { type: 'getTab'; tabId: number }
  /** Notes a choice, or corrects the one with the same id. `minute` is any time within the minute picked, null for "in the last minute". */
  | { type: 'noteChoice'; tabId: number; id?: string; choice: BannerChoice; minute: number | null }
  | { type: 'removeChoice'; tabId: number; id: string }
  /** Erases these Sites, or the whole history. */
  | { type: 'erase'; sites?: string[] };

export interface TabSnapshot {
  site: string | null;
  url: string | null;
  startedAt: number;
  partlyObserved: boolean;
  evidenceDropped: boolean;
  /** Unattributed Activity may come from this Site. */
  unattributed: boolean;
  findings: Finding[];
  choices: NotedChoice[];
}

/** Marker on window.postMessage payloads from the page-world script to the bridge. */
export const PAGE_CHANNEL = '__cookieWatch_v1';
