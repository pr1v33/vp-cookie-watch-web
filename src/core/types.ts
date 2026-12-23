/** Shared domain types. Vocabulary follows GLOSSARY.md. */

/** Traffic-light level. Ordered: 'green' < 'orange' < 'red'. */
export type Level = 'green' | 'orange' | 'red';

export type FindingKind =
  | 'request' // a request to a Tracking Company's servers
  | 'embed' // embedded content (video, social widget, chat) that may track
  | 'cookie' // a tracking cookie (first- or third-party)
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

export type ConsentPurpose = 'ad_storage' | 'analytics_storage' | 'ad_user_data' | 'ad_personalization';
export type ConsentValue = 'granted' | 'denied';
export type ConsentState = Partial<Record<ConsentPurpose, ConsentValue>>;
