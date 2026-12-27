import { beforeEach, describe, expect, it } from 'vitest';
import { LATE_WAIT, UNKNOWN_DOCUMENT_WAIT, VisitTracker, type Commit, type LiveVisit } from '../src/core/visits';

const versions = { extension: '1', trackerList: 'l', browser: 'b' };
let t: VisitTracker;
let n = 0;
const make = () => new VisitTracker(() => versions, () => `v${++n}`);
const go = (documentId: string, url: string, extra: Partial<Commit> = {}) =>
  t.commit({ tabId: 1, documentId, url, hidden: false, reload: false, at: 1000, ...extra });

/** The Site an observation from this document is recorded on: 'gave up', or null while (or if) nothing happens. */
function siteFor(documentId: string, at = 1000) {
  const out: { site: string | null } = { site: null };
  t.withVisit(documentId, at, (v: LiveVisit) => (out.site = v.site), () => (out.site = 'gave up'));
  return out;
}

beforeEach(() => {
  t = make();
  n = 0;
});

describe('Visits', () => {
  it('stay the same on reload and between pages of the Site', () => {
    go('a', 'https://www.shop.com/');
    const first = t.current(1)!;
    go('b', 'https://www.shop.com/', { reload: true });
    go('c', 'https://pay.shop.com/cart');
    expect(t.current(1)).toBe(first);
    expect(first.partlyObserved).toBe(false);
  });

  it('end when leaving, and coming back starts a new one', () => {
    go('a', 'https://shop.com/');
    const first = t.current(1)!;
    go('b', 'https://news.com/', { at: 2000 });
    expect(first.endedAt).toBe(2000);
    go('c', 'https://shop.com/', { at: 3000 });
    expect(t.current(1)!.id).not.toBe(first.id);
  });

  it('are separate for each tab', () => {
    go('a', 'https://shop.com/');
    go('b', 'https://shop.com/', { tabId: 2 });
    expect(t.open('shop.com')).toHaveLength(2);
    t.leave(1, 5000);
    expect(t.open('shop.com').map((v) => v.id)).toEqual([t.current(2)!.id]);
  });

  it('end on a page that is not a website', () => {
    go('a', 'https://shop.com/');
    go('b', 'chrome://newtab/');
    expect(t.current(1)).toBeNull();
    expect(t.open('shop.com')).toEqual([]);
  });

  it('are partly observed for a page already open, until it is reloaded', () => {
    t.adopt(1, 'https://shop.com/', 'a', 1000);
    const partial = t.current(1)!;
    expect(partial.partlyObserved).toBe(true);
    go('b', 'https://shop.com/other');
    expect(t.current(1)).toBe(partial);
    go('c', 'https://shop.com/other', { reload: true });
    expect(t.current(1)!.id).not.toBe(partial.id);
    expect(t.current(1)!.partlyObserved).toBe(false);
  });

  it('are fully observed when the page was only just opening as we started', () => {
    t.adopt(1, 'https://shop.com/', 'a', 1000);
    go('a', 'https://shop.com/');
    expect(t.current(1)!.partlyObserved).toBe(false);
  });
});

describe('the Site of an observation', () => {
  it('is the page that caused it, even after leaving', () => {
    go('a', 'https://shop.com/');
    go('b', 'https://news.com/');
    expect(siteFor('a').site).toBe('shop.com');
    expect(siteFor('b').site).toBe('news.com');
  });

  it('is the page that contains the frame', () => {
    go('a', 'https://shop.com/');
    t.frame('f1', 'a', 1000);
    t.frame('f2', 'f1', 1000);
    expect(siteFor('f2').site).toBe('shop.com');
  });

  it('waits for the page to be known', () => {
    const early = siteFor('a');
    expect(early.site).toBeNull();
    go('a', 'https://shop.com/');
    expect(early.site).toBe('shop.com');
  });

  it('is given up when the page never becomes known', () => {
    const lost = siteFor('x', 1000);
    t.sweep(1000 + UNKNOWN_DOCUMENT_WAIT - 1);
    expect(lost.site).toBeNull();
    t.sweep(1000 + UNKNOWN_DOCUMENT_WAIT);
    expect(lost.site).toBe('gave up');
  });

  it('follows a page restored from the back/forward cache into the new Visit', () => {
    go('a', 'https://shop.com/');
    const first = t.current(1)!.id;
    go('b', 'https://news.com/');
    go('a', 'https://shop.com/');
    let id = '';
    t.withVisit('a', 1, (v) => (id = v.id), () => {});
    expect(id).toBe(t.current(1)!.id);
    expect(id).not.toBe(first);
  });

  it('survives a restart of the service worker', () => {
    go('a', 'https://shop.com/');
    const saved = JSON.parse(JSON.stringify({ tabs: t.dumpTabs(), docs: t.dumpDocs(), visits: [...t.visits.values()] }));
    t = make();
    t.load(saved);
    expect(siteFor('a').site).toBe('shop.com');
    expect(t.current(1)!.site).toBe('shop.com');
  });
});

describe('pages loaded in advance', () => {
  it('count only once shown', () => {
    go('a', 'https://news.com/');
    go('p', 'https://shop.com/', { hidden: true });
    expect(t.current(1)!.site).toBe('news.com');
    t.frame('pf', 'p', 1000);
    const seen = siteFor('pf');
    expect(seen.site).toBeNull();
    go('p', 'https://shop.com/');
    expect(seen.site).toBe('shop.com');
    expect(t.current(1)!.evidenceDropped).toBe(false);
  });

  it('leave nothing behind when never shown', () => {
    go('p', 'https://shop.com/', { hidden: true });
    const seen = siteFor('p');
    t.sweep(1000 + LATE_WAIT);
    expect(seen.site).toBeNull();
    expect(t.visits.size).toBe(0);
  });

  it('say that evidence was lost if the service worker stopped in between', () => {
    go('p', 'https://shop.com/', { hidden: true });
    const docs = t.dumpDocs();
    t = make();
    t.load({ docs });
    siteFor('p'); // a request seen after the restart does not hide the loss
    go('p', 'https://shop.com/');
    expect(t.current(1)!.evidenceDropped).toBe(true);
  });
});

describe('erasing during a Visit', () => {
  it('starts a new, partly observed Visit that the open page belongs to', () => {
    go('a', 'https://shop.com/');
    go('b', 'https://news.com/', { tabId: 2 });
    const old = t.current(1)!;
    expect(t.erase(9000, ['shop.com'])).toEqual([old.id]);
    expect(t.current(1)).toMatchObject({ startedAt: 9000, partlyObserved: true, findings: [] });
    expect(t.visits.has(old.id)).toBe(false);
    expect(siteFor('a').site).toBe('shop.com');
    expect(t.current(2)!.partlyObserved).toBe(false);
  });

  it('ignores late requests of an erased, finished Visit', () => {
    go('a', 'https://shop.com/');
    go('b', 'https://news.com/');
    t.erase(9000, ['shop.com']);
    expect(siteFor('a').site).toBeNull();
    t.sweep(9000 + UNKNOWN_DOCUMENT_WAIT);
    expect(siteFor('a').site).toBeNull();
  });
});
