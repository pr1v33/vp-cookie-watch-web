/** Shared domain types. Vocabulary follows GLOSSARY.md. */

/** Traffic-light level. Ordered: 'green' < 'orange' < 'red'. */
export type Level = 'green' | 'orange' | 'red';

export type FindingKind =
  | 'request' // a request to a Tracking Company's servers
  | 'embed' // embedded content (video, social widget, chat) that may track
  | 'stored-cookie' // present in the browser; nothing shows when it was last used
  | 'written-cookie' // the browser reported it created or rewritten
  | 'sent-cookie' // carried by a request to a Tracking Company
  | 'attempted-cookie' // a Tracking Company asked to store it; not confirmed
  | 'consent-claim' // the Site tells a company the user consented
  | 'cookieless-ping' // a request sent while the Site's own claim says "denied"
  | 'fingerprinting'; // device-characteristics probing

/** One observed piece of evidence. Times are epoch milliseconds. */
export interface Finding {
  kind: FindingKind;
  /** Company key (TDS entity name, e.g. "Google LLC"), or "host:<hostname>" for unknown parties. */
  company: string;
  level: Exclude<Level, 'green'>;
  /** Human-readable evidence: host+path, cookie name, consent fields, APIs used. Never a full URL with query. */
  detail: string;
  firstSeen: number;
  lastSeen: number;
  count: number;
}

/** A Finding before it has been timestamped and counted. */
export type Observation = Omit<Finding, 'firstSeen' | 'lastSeen' | 'count'>;

/** What observed a Visit. Recorded with it because each can change while the history is kept. */
export interface Versions {
  extension: string;
  trackerList: string;
  browser: string;
}

export type BannerChoice = 'refused-all' | 'refused-some' | 'accepted' | 'ignored';

/** The period in which the user says they made their choice. Both ends are included. */
export interface ChoiceWindow {
  from: number;
  to: number;
}

/** A choice the user noted in the popup. */
export interface NotedChoice {
  id: string;
  choice: BannerChoice;
  window: ChoiceWindow;
  /** Noted within a minute of choosing, or a minute picked afterwards. */
  source: 'on-the-spot' | 'later';
  notedAt: number;
}

/** One continuous stay on a Site in one tab. */
export interface Visit {
  id: string;
  site: string;
  startedAt: number;
  /** When the tab left the Site or closed; null while it is open. */
  endedAt: number | null;
  lastActiveAt: number;
  /** Not watched from its start: it can show tracking happened, never that it did not. */
  partlyObserved: boolean;
  /** Some evidence was seen but could not be kept. */
  evidenceDropped: boolean;
  findings: Finding[];
  choices: NotedChoice[];
  observedBy: Versions;
}

/** A Stored or Written Cookie not tied to a Visit: one entry per cookie and per day. */
export interface SiteCookie extends Finding {
  /** Local calendar day, YYYY-MM-DD. */
  day: string;
}

export type ConsentPurpose = 'ad_storage' | 'analytics_storage' | 'ad_user_data' | 'ad_personalization';
export type ConsentValue = 'granted' | 'denied';
export type ConsentState = Partial<Record<ConsentPurpose, ConsentValue>>;
