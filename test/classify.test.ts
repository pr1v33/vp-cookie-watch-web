import { describe, expect, it } from 'vitest';
import rawData from '../src/data/trackers.json';
import {
  classifyRequest,
  classifySetCookie,
  classifyCookieHeader,
  classifyFirstPartyCookie,
  classifyDataLayer,
  classifyTcf,
  TCF_COMPANY,
} from '../src/core/classify';
import type { TrackerData } from '../src/core/tracker-data';

const data = rawData as unknown as TrackerData;
const on = (site: string) => ({ site });

describe('classifyRequest', () => {
  it('marks a plain Meta Pixel script download orange: Facebook was contacted, no identifier seen', () => {
    const r = classifyRequest(data, 'https://connect.facebook.net/en_US/fbevents.js', on('example.fr'));
    expect(r.observations).toEqual([
      { kind: 'request', company: 'Facebook, Inc.', level: 'orange', detail: 'connect.facebook.net/en_US/fbevents.js' },
    ]);
    expect(r.action).toBe('track');
  });

  it('marks Google ad and tag scripts orange on their own', () => {
    for (const url of ['https://www.googletagmanager.com/gtm.js?id=GTM-X', 'https://securepubads.g.doubleclick.net/tag/js/gpt.js']) {
      expect(classifyRequest(data, url, on('radio-canada.ca')).observations).toEqual([
        expect.objectContaining({ kind: 'request', company: 'Google LLC', level: 'orange' }),
      ]);
    }
  });

  it('flags a request carrying a person identifier red, naming the parameter but not its value', () => {
    const r = classifyRequest(data, 'https://www.facebook.com/tr?id=1&ev=PageView&fbp=fb.1.1700000000000.123456789', on('example.fr'));
    expect(r.observations).toEqual([
      { kind: 'request', company: 'Facebook, Inc.', level: 'red', detail: 'www.facebook.com/tr [identifier: fbp]' },
    ]);
    const ga = classifyRequest(data, 'https://www.google-analytics.com/g/collect?v=2&tid=G-X&cid=123456789.1700000000', on('example.fr'));
    expect(ga.observations[0]).toMatchObject({ level: 'red', detail: 'www.google-analytics.com/g/collect [identifier: cid]' });
  });

  it('does not take a short or flag value for an identifier', () => {
    const r = classifyRequest(data, 'https://www.google-analytics.com/g/collect?v=2&cid=1', on('example.fr'));
    expect(r.observations[0]).toMatchObject({ level: 'orange', detail: 'www.google-analytics.com/g/collect' });
  });

  it('flags Microsoft Clarity', () => {
    const r = classifyRequest(data, 'https://www.clarity.ms/tag/abc123', on('example.fr'));
    expect(r.observations[0]).toMatchObject({ company: 'Microsoft Corporation', kind: 'request' });
  });

  it('ignores the consent banner itself (Didomi, OneTrust, Cookiebot...)', () => {
    for (const url of [
      'https://sdk.privacy-center.org/3a915ac2/loader.js',
      'https://sdk.privacy-center.org/sdk/abc/modern/consent-string.abc.js',
      'https://cdn.cookielaw.org/scripttemplates/otSDKStub.js',
      'https://consent.cookiebot.com/uc.js',
      'https://cdn.cookie-script.com/s/abc.js',
    ]) {
      expect(classifyRequest(data, url, on('radio-canada.ca')).observations, url).toEqual([]);
    }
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
    expect(r.observations[0].level).toBe('orange');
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
    // Conversant / Epsilon (dotomi.com), an ad tracker, behind a first-party name.
    const [host] = Object.entries(data.cnames).find(([, target]) => target.endsWith('.dotomi.com')) ?? [];
    expect(host).toBeDefined();
    const site = host!.split('.').slice(-2).join('.');
    const r = classifyRequest(data, `https://${host}/b/ss/x`, on(site));
    expect(r.observations[0]?.detail).toContain('(disguised)');
  });
});

describe('disguised subdomains (CNAME)', () => {
  const cdnHost = 'login.cbc.radio-canada.ca';
  const cnameData: TrackerData = { ...data, cnames: { ...data.cnames, [cdnHost]: 'aadb2cprod-x.z01.azurefd.net', 'optable.lapresse.ca': 'lapresse.cloud.optable.co' } };

  it('ignores a subdomain that points to a CDN (login hosted on Azure Front Door)', () => {
    const r = classifyRequest(cnameData, `https://${cdnHost}/oauth2/authorize`, on('radio-canada.ca'));
    expect(r.observations).toEqual([]);
    expect(classifyCookieHeader('session=abcdef1234567890', r, cdnHost)).toEqual([]);
  });

  it('still flags a subdomain that points to a tracker, and the cookies sent to it', () => {
    const r = classifyRequest(cnameData, 'https://optable.lapresse.ca/v2/identify', on('lapresse.ca'));
    expect(r.observations[0]?.detail).toContain('(disguised)');
    expect(classifyCookieHeader('OPTABLE_VISITOR=abcdef1234567890', r, 'optable.lapresse.ca').map((c) => c.observation)).toEqual([
      { kind: 'sent-cookie', company: 'optable.co', level: 'red', detail: 'OPTABLE_VISITOR (sent to optable.lapresse.ca)' },
    ]);
  });
});

describe('classifySetCookie', () => {
  const tracking = classifyRequest(data, 'https://connect.facebook.net/en_US/fbevents.js', on('example.fr'));
  const now = Date.parse('2026-12-23T00:00:00Z');
  const HOST = 'connect.facebook.net';

  it('records an identifier cookie from a tracker response as an attempt, red once confirmed', () => {
    expect(classifySetCookie('fr=0abcDEF123456; Domain=.facebook.com; Max-Age=7776000', tracking, HOST, now)).toEqual({
      observation: { kind: 'attempted-cookie', company: 'Facebook, Inc.', level: 'orange', detail: 'fr (facebook.com)' },
      confirmedLevel: 'red',
      name: 'fr',
      value: '0abcDEF123456',
      host: 'facebook.com',
    });
  });

  it('ignores deletions and short flag values', () => {
    expect(classifySetCookie('fr=0abcDEF123456; Max-Age=0', tracking, HOST, now)).toBeNull();
    expect(classifySetCookie('fr=x; Expires=Thu, 01 Jan 1970 00:00:00 GMT', tracking, HOST, now)).toBeNull();
    expect(classifySetCookie('test=1', tracking, HOST, now)).toBeNull();
  });

  it('ignores cookies from requests that are not tracking', () => {
    const stripe = classifyRequest(data, 'https://js.stripe.com/v3/', on('shop.fr'));
    expect(classifySetCookie('__stripe_mid=abcdef123456789', stripe, HOST, now)).toBeNull();
  });

  it('ignores consent-choice cookies', () => {
    expect(classifySetCookie('euconsent-v2=CQabcdefghijklmnop; Max-Age=3600', tracking, HOST, now)).toBeNull();
  });

  it('ignores cookies set by the consent banner', () => {
    const didomi = classifyRequest(data, 'https://sdk.privacy-center.org/loader.js', on('radio-canada.ca'));
    expect(classifySetCookie('didomi_id=abcdef1234567890', didomi, HOST, now)).toBeNull();
  });

  it('marks embed cookies orange', () => {
    const yt = classifyRequest(data, 'https://www.youtube.com/embed/x', on('blog.fr'));
    expect(classifySetCookie('VISITOR_INFO1_LIVE=abcdefghijk', yt, HOST, now)?.confirmedLevel).toBe('orange');
  });
});

describe('classifyCookieHeader', () => {
  const gpt = classifyRequest(data, 'https://securepubads.g.doubleclick.net/tag/js/gpt.js', on('radio-canada.ca'));

  it('records identifier cookies the browser sends to a tracker, red', () => {
    expect(classifyCookieHeader('IDE=AHWqTUkabcdef123456; test=1', gpt, 'securepubads.g.doubleclick.net').map((c) => c.observation)).toEqual([
      { kind: 'sent-cookie', company: 'Google LLC', level: 'red', detail: 'IDE (sent to securepubads.g.doubleclick.net)' },
    ]);
  });

  it('ignores consent cookies and non-tracking requests', () => {
    expect(classifyCookieHeader('euconsent-v2=CQabcdefghijklmnop; SOCS=CAESHAgBEhJnd3NfMjAy; didomi_dcs=abcdefghijkl; GCLB=CPabcdef12345', gpt, 'x')).toEqual([]);
    const stripe = classifyRequest(data, 'https://js.stripe.com/v3/', on('shop.fr'));
    expect(classifyCookieHeader('__stripe_mid=abcdef123456789', stripe, 'js.stripe.com')).toEqual([]);
  });

  it('marks cookies sent to an embed orange', () => {
    const yt = classifyRequest(data, 'https://www.youtube.com/embed/x', on('blog.fr'));
    expect(classifyCookieHeader('VISITOR_INFO1_LIVE=abcdefghijk', yt, 'www.youtube.com')[0]?.observation.level).toBe('orange');
  });
});

describe('classifyFirstPartyCookie', () => {
  it('credits _ga to Google and _fbp to Meta', () => {
    expect(classifyFirstPartyCookie('_ga', 'GA1.1.123456789.1700000000', 'written-cookie')).toEqual({
      kind: 'written-cookie',
      company: 'Google LLC',
      level: 'red',
      detail: '_ga',
    });
    expect(classifyFirstPartyCookie('_ga_ABC123XYZ', 'GS1.1.1700000000.1.1', 'written-cookie')?.company).toBe('Google LLC');
    expect(classifyFirstPartyCookie('_fbp', 'fb.1.1700000000000.123456789', 'written-cookie')?.company).toBe('Facebook, Inc.');
    expect(classifyFirstPartyCookie('hubspotutk', '0123456789abcdef0123', 'written-cookie')?.company).toBe('HubSpot, Inc.');
  });

  it('is only orange when the cookie is merely present', () => {
    expect(classifyFirstPartyCookie('_ga', 'GA1.1.123456789.1700000000', 'stored-cookie')).toMatchObject({ kind: 'stored-cookie', level: 'orange' });
  });

  it('ignores ordinary site cookies', () => {
    expect(classifyFirstPartyCookie('PHPSESSID', 'abcdef1234567890', 'written-cookie')).toBeNull();
    expect(classifyFirstPartyCookie('cookie_consent', 'rejected-all-0001', 'written-cookie')).toBeNull();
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
