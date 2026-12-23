/** Messages between content scripts, pages and the service worker. */
import type { Probe } from '../core/fingerprint';
import type { TcfData } from '../core/classify';
import type { Finding } from '../core/types';

export type ContentMessage =
  | { type: 'probe'; probe: Probe }
  | { type: 'datalayer'; entries: unknown[] }
  | { type: 'tcf'; tcf: TcfData };

export type PageMessage = { type: 'getTab'; tabId: number };

export interface TabSnapshot {
  site: string | null;
  url: string | null;
  findings: Finding[];
}

/** Marker on window.postMessage payloads from the page-world script to the bridge. */
export const PAGE_CHANNEL = '__cookieWatch_v1';
