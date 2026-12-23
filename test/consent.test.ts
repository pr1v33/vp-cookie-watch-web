import { describe, expect, it } from 'vitest';
import { parseGcs, parseGcd, consentFromUrl } from '../src/core/consent';

describe('Consent Mode parsing', () => {
  it('parses gcs', () => {
    expect(parseGcs('G100')).toEqual({ ad_storage: 'denied', analytics_storage: 'denied' });
    expect(parseGcs('G101')).toEqual({ ad_storage: 'denied', analytics_storage: 'granted' });
    expect(parseGcs('G1--')).toEqual({});
    expect(parseGcs('nonsense')).toBeNull();
  });

  it('parses gcd letters into final states', () => {
    // ad_storage q (denied), analytics_storage r (denied → granted by update), ad_user_data l (unset), ad_personalization v
    expect(parseGcd('13q3r3l3v5')).toEqual({ ad_storage: 'denied', analytics_storage: 'granted', ad_personalization: 'granted' });
    expect(parseGcd('11p1p1p1p5')).toEqual({
      ad_storage: 'denied',
      analytics_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    });
  });

  it('prefers gcs over gcd for the purposes both carry', () => {
    expect(consentFromUrl(new URL('https://x.test/?gcs=G100&gcd=13v3v3v3v5'))).toEqual({
      ad_storage: 'denied',
      analytics_storage: 'denied',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
    });
    expect(consentFromUrl(new URL('https://x.test/collect'))).toBeNull();
  });
});
