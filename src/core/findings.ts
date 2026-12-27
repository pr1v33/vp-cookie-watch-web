import type { Finding, Observation, SiteCookie, Visit } from './types';

/** Most Findings kept for one Visit. */
export const MAX_FINDINGS = 500;

export function findingKey(o: Observation): string {
  return `${o.kind}|${o.company}|${o.detail}`;
}

/**
 * Adds an observation to a list of Findings, merging repeats. When the list is full, a new red Finding
 * takes the place of the oldest orange one; anything else is not added. `dropped` tells whether evidence was lost.
 */
export function addObservation(findings: Finding[], o: Observation, at: number, max = MAX_FINDINGS): { findings: Finding[]; dropped: boolean } {
  const key = findingKey(o);
  const i = findings.findIndex((f) => findingKey(f) === key);
  if (i >= 0) {
    const f = findings[i];
    const next = findings.slice();
    next[i] = { ...f, firstSeen: Math.min(f.firstSeen, at), lastSeen: Math.max(f.lastSeen, at), count: f.count + 1 };
    return { findings: next, dropped: false };
  }
  const added: Finding = { ...o, firstSeen: at, lastSeen: at, count: 1 };
  if (findings.length < max) return { findings: [...findings, added], dropped: false };
  const orange = o.level === 'red' ? findings.findIndex((f) => f.level === 'orange') : -1;
  if (orange < 0) return { findings, dropped: true };
  return { findings: [...findings.slice(0, orange), ...findings.slice(orange + 1), added], dropped: true };
}

/** Records an observation on a Visit. */
export function recordOnVisit(visit: Visit, o: Observation, at: number): void {
  const { findings, dropped } = addObservation(visit.findings, o, at);
  visit.findings = findings;
  visit.lastActiveAt = Math.max(visit.lastActiveAt, at);
  if (dropped) visit.evidenceDropped = true;
}

/** Local calendar day of a time, YYYY-MM-DD. */
export function dayOf(at: number): string {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** Records a cookie not tied to a Visit: repeats merge within one day only. */
export function addSiteCookie(cookies: SiteCookie[], o: Observation, at: number): SiteCookie[] {
  const day = dayOf(at);
  const same = cookies.filter((c) => c.day === day);
  const { findings } = addObservation(same, o, at, Infinity);
  return [...cookies.filter((c) => c.day !== day), ...findings.map((f) => ({ ...f, day }))];
}

export function mergeFindings(a: Finding[], b: Finding[]): Finding[] {
  const byKey = new Map<string, Finding>();
  for (const f of [...a, ...b]) {
    const key = findingKey(f);
    const prev = byKey.get(key);
    byKey.set(
      key,
      prev
        ? { ...prev, firstSeen: Math.min(prev.firstSeen, f.firstSeen), lastSeen: Math.max(prev.lastSeen, f.lastSeen), count: prev.count + f.count }
        : f,
    );
  }
  return [...byKey.values()];
}
