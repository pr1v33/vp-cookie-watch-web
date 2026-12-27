import { describe, expect, it } from 'vitest';
import { addObservation, addSiteCookie, dayOf } from '../src/core/findings';
import { CookieAttempts, type CookieAttempt } from '../src/core/cookie-attempts';
import { recordOnVisit } from '../src/core/findings';
import type { Finding, Observation, SiteCookie, Visit } from '../src/core/types';

const o = (detail: string, level: 'red' | 'orange' = 'red'): Observation => ({ kind: 'request', company: 'X', level, detail });
const add = (list: Finding[], obs: Observation, at = 1, max = 2) => addObservation(list, obs, at, max);

describe('addObservation', () => {
  it('merges repeats into one finding with a count', () => {
    const { findings } = add(add([], o('a'), 1000).findings, o('a'), 1001);
    expect(findings).toEqual([{ ...o('a'), firstSeen: 1000, lastSeen: 1001, count: 2 }]);
  });

  it('makes room for red evidence by dropping orange, and says so', () => {
    const full = add(add([], o('a', 'orange')).findings, o('b')).findings;
    const red = add(full, o('c'));
    expect(red.findings.map((f) => f.detail)).toEqual(['b', 'c']);
    expect(red.dropped).toBe(true);
    const orange = add(full, o('d', 'orange'));
    expect(orange).toEqual({ findings: full, dropped: true });
  });

  it('keeps what it has when everything is red, but still counts repeats', () => {
    const full = add(add([], o('a')).findings, o('b')).findings;
    expect(add(full, o('c'))).toEqual({ findings: full, dropped: true });
    const again = add(full, o('a'), 9);
    expect(again.dropped).toBe(false);
    expect(again.findings[0]).toMatchObject({ count: 2, lastSeen: 9 });
  });
});

describe('addSiteCookie', () => {
  it('keeps one entry per cookie per day', () => {
    const day1 = new Date(2026, 11, 3, 10).getTime();
    const day2 = new Date(2026, 11, 4, 9).getTime();
    const cookie: Observation = { kind: 'stored-cookie', company: 'G', level: 'orange', detail: '_ga' };
    const all = [day1, day1 + 5, day2].reduce<SiteCookie[]>((list, at) => addSiteCookie(list, cookie, at), []);
    expect(all.map((c) => [c.day, c.count, c.lastSeen])).toEqual([['2026-12-03', 2, day1 + 5], ['2026-12-04', 1, day2]]);
    expect(dayOf(day1)).toBe('2026-12-03');
  });
});

describe('Attempted Cookies', () => {
  const visit = (id = 'v'): Visit => ({ id, site: 'shop.com', startedAt: 0, endedAt: null, lastActiveAt: 0, partlyObserved: false, evidenceDropped: false, findings: [], choices: [], observedBy: { extension: '', trackerList: '', browser: '' } });
  const attempt: CookieAttempt = { observation: { kind: 'attempted-cookie', company: 'Meta', level: 'orange', detail: 'fr (facebook.com)' }, confirmedLevel: 'red', name: 'fr', value: 'abcdef123', host: 'facebook.com' };
  const write = { name: 'fr', value: 'abcdef123', domain: '.facebook.com', at: 100 };
  const tryToSet = (a: CookieAttempts, v: Visit, at: number) => {
    const seen = a.attempted(v, attempt, at);
    recordOnVisit(v, seen.observation, seen.at);
  };

  it('stay orange until confirmed', () => {
    const v = visit();
    tryToSet(new CookieAttempts(), v, 90);
    expect(v.findings).toMatchObject([{ kind: 'attempted-cookie', level: 'orange' }]);
  });

  it('become written once the browser reports that same cookie', () => {
    const [a, v] = [new CookieAttempts(), visit()];
    tryToSet(a, v, 90);
    expect(a.confirmWrite({ ...write, value: 'another-value' })).toEqual([]);
    for (const c of a.confirmWrite(write)) recordOnVisit(c.visit, c.observation, write.at);
    expect(v.findings).toMatchObject([{ kind: 'written-cookie', level: 'red', firstSeen: 100 }]);
  });

  it('are written straight away when the browser reported it first', () => {
    const [a, v] = [new CookieAttempts(), visit()];
    a.confirmWrite(write);
    tryToSet(a, v, 101);
    expect(v.findings).toMatchObject([{ kind: 'written-cookie', firstSeen: 100 }]);
  });

  it('make way for the Sent Cookie, in the same Visit only', () => {
    const [a, v, w] = [new CookieAttempts(), visit('v'), visit('w')];
    tryToSet(a, v, 90);
    a.confirmSent(w, 'fr', 'abcdef123', 'www.facebook.com');
    expect(v.findings).toHaveLength(1);
    a.confirmSent(v, 'fr', 'abcdef123', 'www.facebook.com');
    expect(v.findings).toEqual([]);
  });

  it('keep the attempts that were not confirmed', () => {
    const [a, v] = [new CookieAttempts(), visit()];
    recordOnVisit(v, attempt.observation, 80); // an earlier attempt, with another value
    tryToSet(a, v, 90);
    a.confirmWrite(write);
    expect(v.findings).toMatchObject([{ kind: 'attempted-cookie', count: 1 }]);
  });
});
