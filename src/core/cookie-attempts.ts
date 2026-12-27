/**
 * A Set-Cookie header only shows that a company tried to store a cookie. This remembers recent attempts,
 * in memory, so they can be confirmed when the browser reports the same cookie written, or sends it.
 */
import { siteOf } from './site';
import { findingKey } from './findings';
import type { Finding, Observation, Visit } from './types';

export interface CookieAttempt {
  /** The Attempted Cookie. */
  observation: Observation;
  /** Level once confirmed: red for a tracker, orange for embedded content. */
  confirmedLevel: Observation['level'];
  name: string;
  value: string;
  /** Host the cookie is for. */
  host: string;
}

interface Write {
  name: string;
  value: string;
  domain: string;
  at: number;
}

const RECENT = 5_000;
const MAX = 500;
const sameCookie = (a: { name: string; value: string }, host: string, w: Write) =>
  a.name === w.name && a.value === w.value && siteOf(host) === siteOf(w.domain.replace(/^\./, ''));

export class CookieAttempts {
  private pending: { visit: Visit; attempt: CookieAttempt }[] = [];
  private writes: Write[] = [];

  /** Chrome does not say which comes first, the header or the cookie change: check both ways round. */
  attempted(visit: Visit, attempt: CookieAttempt, at: number): { observation: Observation; at: number } {
    const write = this.writes.find((w) => Math.abs(at - w.at) < RECENT && sameCookie(attempt, attempt.host, w));
    if (write) return { observation: written(attempt), at: write.at };
    this.pending = [...this.pending.slice(1 - MAX), { visit, attempt }];
    return { observation: attempt.observation, at };
  }

  /** The browser reported a cookie written: returns the attempts this confirms, taken off their Visit. */
  confirmWrite(w: Write): { visit: Visit; observation: Observation }[] {
    this.writes = [...this.writes.filter((x) => w.at - x.at < RECENT), w];
    return this.take((p) => sameCookie(p.attempt, p.attempt.host, w)).map((p) => ({ visit: p.visit, observation: written(p.attempt) }));
  }

  /** A request of this Visit carried a cookie: an attempt to set that same cookie is now a Sent Cookie. */
  confirmSent(visit: Visit, name: string, value: string, host: string): void {
    this.take((p) => p.visit.id === visit.id && sameCookie(p.attempt, p.attempt.host, { name, value, domain: host, at: 0 }));
  }

  private take(match: (p: { visit: Visit; attempt: CookieAttempt }) => boolean) {
    const taken = this.pending.filter(match);
    this.pending = this.pending.filter((p) => !taken.includes(p));
    for (const { visit, attempt } of taken) visit.findings = withoutOne(visit.findings, attempt.observation);
    return taken;
  }
}

const written = (a: CookieAttempt): Observation => ({ ...a.observation, kind: 'written-cookie', level: a.confirmedLevel });

/** Removes one occurrence. Other, unconfirmed attempts at the same cookie stay. */
function withoutOne(findings: Finding[], o: Observation): Finding[] {
  const key = findingKey(o);
  return findings.flatMap((f) => (findingKey(f) !== key ? [f] : f.count > 1 ? [{ ...f, count: f.count - 1 }] : []));
}
