import { afterEach, describe, expect, it } from 'vitest';
import { cookiesKey, eraseLegacy, expired, groupBySite, isKept, keysOf, legacyNotice, siteVerdict, visitKey } from '../src/storage/history';
import type { Finding, SiteCookie, Visit } from '../src/core/types';

const finding = (level: 'red' | 'orange', at = 1): Finding => ({ kind: 'request', company: 'G', level, detail: 'x', firstSeen: at, lastSeen: at, count: 1 });
const visit = (site: string, id: string, startedAt: number, extra: Partial<Visit> = {}): Visit => ({
  id, site, startedAt, endedAt: startedAt + 5, lastActiveAt: startedAt + 5, partlyObserved: false, evidenceDropped: false, findings: [finding('red', startedAt)], choices: [],
  observedBy: { extension: '', trackerList: '', browser: '' }, ...extra,
});
const cookie = (at: number): SiteCookie => ({ kind: 'stored-cookie', company: 'G', level: 'orange', detail: '_ga', firstSeen: at, lastSeen: at, count: 1, day: 'd' });
const store = (...visits: Visit[]) => Object.fromEntries(visits.map((v) => [visitKey(v), v]));

describe('history', () => {
  it('does not keep Visits where nothing was seen, unless the user noted a choice', () => {
    const empty = visit('a.com', '1', 0, { findings: [] });
    expect(isKept(empty)).toBe(false);
    expect(isKept({ ...empty, choices: [{ id: 'c', choice: 'refused-all', window: { from: 0, to: 1 }, source: 'on-the-spot', notedAt: 1 }] })).toBe(true);
  });

  it('groups Visits and cookies by Site, latest Site first', () => {
    const sites = groupBySite({ ...store(visit('a.com', '2', 200), visit('a.com', '1', 100), visit('b.com', '3', 150)), [cookiesKey('b.com')]: [cookie(900)], settings: {} });
    expect(sites.map((s) => [s.site, s.firstSeen, s.lastSeen, s.visits.length, s.cookies.length])).toEqual([['b.com', 150, 900, 1, 1], ['a.com', 100, 205, 2, 0]]);
    expect(sites[1].visits.map((v) => v.id)).toEqual(['1', '2']);
  });

  it('gives a Site its worst Verdict', () => {
    const [site] = groupBySite(store(visit('a.com', '1', 1), visit('a.com', '2', 20, { findings: [finding('orange')] })));
    expect(siteVerdict(site)).toMatchObject({ level: 'red', orange: [] });
    const [leftover] = groupBySite({ [cookiesKey('c.com')]: [cookie(1)] });
    expect(siteVerdict(leftover).level).toBe('orange');
  });

  it('removes whole Visits, by their last activity', () => {
    const old = visit('a.com', '1', 10);
    const long = visit('a.com', '2', 10, { lastActiveAt: 500 });
    const { remove, update } = expired({ ...store(old, long), [cookiesKey('a.com')]: [cookie(10), cookie(500)], [cookiesKey('b.com')]: [cookie(10)], settings: {} }, 100);
    expect(remove).toEqual([visitKey(old), cookiesKey('b.com')]);
    expect(update).toEqual({ [cookiesKey('a.com')]: [cookie(500)] });
  });
});

describe('stored keys', () => {
  afterEach(() => void delete (globalThis as { chrome?: unknown }).chrome);
  const fake = (data: Record<string, unknown>) => {
    const local = {
      get: async (k: string | null) => (k === null ? { ...data } : k in data ? { [k]: data[k] } : {}),
      set: async (x: object) => void Object.assign(data, x),
      remove: async (ks: string[]) => ks.forEach((k) => delete data[k]),
    };
    (globalThis as { chrome?: unknown }).chrome = { storage: { local } };
    return data;
  };

  it('finds everything about a Site, and nothing else', async () => {
    const a = visit('a.com', '1', 1);
    fake({ ...store(a, visit('b.a.com', '2', 1)), [cookiesKey('a.com')]: [], settings: {} });
    expect(await keysOf(['a.com'])).toEqual([visitKey(a), cookiesKey('a.com')]);
    expect(await keysOf()).toHaveLength(3);
  });

  it('erases history from before Visits, keeps settings, and leaves a notice', async () => {
    const data = fake({ 'site:a.com': { findings: [] }, settings: { jurisdiction: 'qc-loi25' } });
    await eraseLegacy();
    expect(Object.keys(data)).toEqual(['settings', 'legacyErased']);
    expect(await legacyNotice()).toBe(true);
  });

  it('shows no notice when there was nothing to erase', async () => {
    fake({ settings: {} });
    await eraseLegacy();
    expect(await legacyNotice()).toBe(false);
  });
});
