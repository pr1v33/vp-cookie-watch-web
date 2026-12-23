import type { Finding, Observation } from './types';

export function findingKey(o: Observation): string {
  return `${o.kind}|${o.company}|${o.detail}`;
}

/** Adds an observation to a list of Findings, merging repeats. Returns a new array. */
export function addObservation(findings: Finding[], o: Observation, now: number, max = 300): Finding[] {
  const key = findingKey(o);
  const i = findings.findIndex((f) => findingKey(f) === key);
  if (i >= 0) {
    const f = findings[i];
    const next = findings.slice();
    next[i] = { ...f, lastSeen: Math.max(f.lastSeen, now), count: f.count + 1 };
    return next;
  }
  const next = [...findings, { ...o, firstSeen: now, lastSeen: now, count: 1 }];
  // Keep the evidence list bounded: drop the oldest orange findings first, then the oldest overall.
  while (next.length > max) {
    const orange = next.findIndex((f) => f.level === 'orange');
    next.splice(orange >= 0 ? orange : 0, 1);
  }
  return next;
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
