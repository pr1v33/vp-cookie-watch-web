import { describe, expect, it } from 'vitest';
import { verdict } from '../src/core/verdict';
import { addObservation } from '../src/core/findings';
import { TCF_COMPANY } from '../src/core/classify';
import type { Finding, Observation } from '../src/core/types';

const build = (...obs: Observation[]): Finding[] => obs.reduce<Finding[]>((acc, o, i) => addObservation(acc, o, 1000 + i), []);
const req = (company: string): Observation => ({ kind: 'request', company, level: 'red', detail: `${company}/x` });

describe('verdict', () => {
  it('is green with no findings', () => {
    expect(verdict([]).level).toBe('green');
  });

  it('counts distinct red companies', () => {
    const v = verdict(build(req('Google LLC'), req('Google LLC'), req('Facebook, Inc.')));
    expect(v.level).toBe('red');
    expect(v.red.map((c) => c.company).sort()).toEqual(['Facebook, Inc.', 'Google LLC']);
  });

  it('keeps plain requests orange until an identifier shows up', () => {
    const script: Observation = { kind: 'request', company: 'Amazon', level: 'orange', detail: 'aax.amazon-adsystem.com/x' };
    expect(verdict(build(script)).level).toBe('orange');
    const cookie: Observation = { kind: 'cookie', company: 'Amazon', level: 'red', detail: 'ad-id (sent to aax.amazon-adsystem.com)' };
    const v = verdict(build(script, cookie));
    expect(v.red.map((c) => [c.company, c.kinds])).toEqual([['Amazon', ['request', 'cookie']]]);
  });

  it('keeps cookieless pings orange on their own', () => {
    const v = verdict(build({ kind: 'cookieless-ping', company: 'Google LLC', level: 'orange', detail: 'g/collect' }));
    expect(v.level).toBe('orange');
    expect(v.red).toEqual([]);
  });

  it('ignores an embed without identifier cookies, but counts it orange with one', () => {
    const embed: Observation = { kind: 'embed', company: 'Google LLC', level: 'orange', detail: 'youtube.com/embed/x' };
    expect(verdict(build(embed)).level).toBe('green');
    const cookie: Observation = { kind: 'cookie', company: 'Google LLC', level: 'orange', detail: 'VISITOR_INFO1_LIVE' };
    expect(verdict(build(embed, cookie)).orange.map((c) => c.kinds)).toEqual([['embed', 'cookie']]);
  });

  it('turns red on a TCF consent claim without counting it as a company', () => {
    const v = verdict(build({ kind: 'consent-claim', company: TCF_COMPANY, level: 'red', detail: 'TCF purposes consented: 1' }));
    expect(v.level).toBe('red');
    expect(v.claimsConsent).toBe(true);
    expect(v.red).toEqual([]);
  });
});

describe('addObservation', () => {
  it('merges repeats into one finding with a count', () => {
    const f = build(req('Google LLC'), req('Google LLC'));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ count: 2, firstSeen: 1000, lastSeen: 1001 });
  });
});
