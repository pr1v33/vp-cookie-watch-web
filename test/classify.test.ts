import { describe, expect, it } from 'vitest';
import rawData from '../src/data/trackers.json';
import {
  classifyRequest,
  classifySetCookie,
  classifyFirstPartyCookie,
  classifyDataLayer,
  classifyTcf,
  TCF_COMPANY,
} from '../src/core/classify';
import type { TrackerData } from '../src/core/tracker-data';

const data = rawData as unknown as TrackerData;
const on = (site: string) => ({ site });

describe('classifyRequest', () => {
  it('flags the Meta Pixel as a red request from Facebook', () => {
    const r = classifyRequest(data, 'https://connect.facebook.net/en_US/fbevents.js', on('example.fr'));
    expect(r.observations).toEqual([
      { kind: 'request', company: 'Facebook, Inc.', level: 'red', detail: 'connect.facebook.net/en_US/fbevents.js' },
    ]);
  });

  it('flags Google Analytics collection', () => {
    const r = classifyRequest(data, 'https://www.google-analytics.com/g/collect?v=2&tid=G-X', on('example.fr'));
    expect(r.observations[0]).toMatchObject({ kind: 'request', company: 'Google LLC', level: 'red' });
    expect(r.observations[0].detail).toBe('www.google-analytics.com/g/collect');
  });

  it('flags Microsoft Clarity', () => {
    const r = classifyRequest(data, 'https://www.clarity.ms/tag/abc123', on('example.fr'));
    expect(r.observations[0]).toMatchObject({ company: 'Microsoft Corporation', level: 'red' });
  });

  it('ignores Stripe checkout', () => {
    expect(classifyRequest(data, 'https://js.stripe.com/v3/', on('shop.fr')).observations).toEqual([]);
  });

  it('ignores CDNs', () => {
    expect(classifyRequest(data, 'https://cdn.jsdelivr.net/npm/x.js', on('shop.fr')).observations).toEqual([]);
  });

  it('marks a YouTube embed orange, not red', () => {
    const r = classifyRequest(data, 'https://www.youtube.com/embed/dQw4w9WgXcQ', on('blog.fr'));
    expect(r.observations).toEqual([
      { kind: 'embed', company: 'Google LLC', level: 'orange', detail: 'www.youtube.com/embed/dQw4w9WgXcQ' },
    ]);
  });

  it('turns a Consent Mode request with everything denied into an orange cookieless ping', () => {
    const r = classifyRequest(data, 'https://www.google-analytics.com/g/collect?gcs=G100&v=2', on('example.fr'));
    expect(r.observations).toEqual([
      expect.objectContaining({ kind: 'cookieless-ping', level: 'orange', company: 'Google LLC' }),
    ]);
    expect(r.observations[0].detail).toContain('ad_storage=denied, analytics_storage=denied');
  });

  it('reports a Consent Claim when the Site tells Google consent was granted', () => {
    const r = classifyRequest(data, 'https://www.google-analytics.com/g/collect?gcs=G111', on('example.fr'));
    expect(r.observations.map((o) => o.kind)).toEqual(['request', 'consent-claim']);
    expect(r.observations[1]).toMatchObject({ level: 'red', detail: 'ad_storage=granted, analytics_storage=granted' });
  });

  it('does not flag a company on its own Site', () => {
    expect(classifyRequest(data, 'https://www.google-analytics.com/g/collect', on('youtube.com')).observations).toEqual([]);
  });

  it('ignores unknown hosts and non-http URLs', () => {
    expect(classifyRequest(data, 'https://static.example.fr/app.js', on('example.fr')).observations).toEqual([]);
    expect(classifyRequest(data, 'chrome-extension://abc/x.js', on('example.fr')).observations).toEqual([]);
  });

  it('catches a tracker disguised as a first-party subdomain (CNAME cloak)', () => {
    const [host] = Object.keys(data.cnames);
    const site = host.split('.').slice(-2).join('.');
    const r = classifyRequest(data, `https://${host}/b/ss/x`, on(site));
    expect(r.observations[0]?.detail).toContain('(disguised)');
  });
});

describe('classifySetCookie', () => {
  const tracking = classifyRequest(data, 'https://connect.facebook.net/en_US/fbevents.js', on('example.fr'));
  const now = Date.parse('2026-12-23T00:00:00Z');

  it('records an identifier cookie from a tracker response', () => {
    expect(classifySetCookie('fr=0abcDEF123456; Domain=.facebook.com; Max-Age=7776000', tracking, now)).toEqual({
      kind: 'cookie',
      company: 'Facebook, Inc.',
      level: 'red',
      detail: 'fr (facebook.com)',
    });
  });

  it('ignores deletions and short flag values', () => {
    expect(classifySetCookie('fr=0abcDEF123456; Max-Age=0', tracking, now)).toBeNull();
    expect(classifySetCookie('fr=x; Expires=Thu, 01 Jan 1970 00:00:00 GMT', tracking, now)).toBeNull();
    expect(classifySetCookie('test=1', tracking, now)).toBeNull();
  });

  it('ignores cookies from requests that are not tracking', () => {
    const stripe = classifyRequest(data, 'https://js.stripe.com/v3/', on('shop.fr'));
    expect(classifySetCookie('__stripe_mid=abcdef123456789', stripe, now)).toBeNull();
  });

  it('marks embed cookies orange', () => {
    const yt = classifyRequest(data, 'https://www.youtube.com/embed/x', on('blog.fr'));
    expect(classifySetCookie('VISITOR_INFO1_LIVE=abcdefghijk', yt, now)?.level).toBe('orange');
  });
});

describe('classifyFirstPartyCookie', () => {
  it('credits _ga to Google and _fbp to Meta', () => {
    expect(classifyFirstPartyCookie('_ga', 'GA1.1.123456789.1700000000')).toEqual({
      kind: 'cookie',
      company: 'Google LLC',
      level: 'red',
      detail: '_ga',
    });
    expect(classifyFirstPartyCookie('_ga_ABC123XYZ', 'GS1.1.1700000000.1.1')?.company).toBe('Google LLC');
    expect(classifyFirstPartyCookie('_fbp', 'fb.1.1700000000000.123456789')?.company).toBe('Facebook, Inc.');
    expect(classifyFirstPartyCookie('hubspotutk', '0123456789abcdef0123')?.company).toBe('HubSpot, Inc.');
  });

  it('ignores ordinary site cookies', () => {
    expect(classifyFirstPartyCookie('PHPSESSID', 'abcdef1234567890')).toBeNull();
    expect(classifyFirstPartyCookie('cookie_consent', 'rejected-all-0001')).toBeNull();
  });
});

describe('page-declared consent', () => {
  it('reports a gtag consent update to granted', () => {
    const dl = [['consent', 'default', { ad_storage: 'denied' }], ['consent', 'update', { ad_storage: 'granted' }]];
    expect(classifyDataLayer(dl)?.detail).toBe('gtag consent: ad_storage=granted');
  });

  it('says nothing when the page keeps consent denied', () => {
    expect(classifyDataLayer([['consent', 'default', { ad_storage: 'denied', analytics_storage: 'denied' }]])).toBeNull();
    expect(classifyDataLayer([{ event: 'gtm.js' }])).toBeNull();
  });

  it('reports TCF purposes the CMP says were consented', () => {
    expect(classifyTcf({ purposeConsents: { '1': true, '2': false, '10': true, '3': true }, cmpId: 7 })).toEqual({
      kind: 'consent-claim',
      company: TCF_COMPANY,
      level: 'red',
      detail: 'TCF purposes consented: 1, 3, 10 (CMP #7)',
    });
    expect(classifyTcf({ purposeConsents: { '1': false } })).toBeNull();
  });
});
