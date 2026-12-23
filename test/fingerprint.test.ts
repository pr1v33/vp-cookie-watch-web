import { describe, expect, it } from 'vitest';
import rawData from '../src/data/trackers.json';
import { classifyProbe } from '../src/core/fingerprint';
import type { TrackerData } from '../src/core/tracker-data';

const data = rawData as unknown as TrackerData;

describe('classifyProbe', () => {
  it('flags an unknown script using two probe families', () => {
    expect(classifyProbe(data, { scriptUrl: 'https://fp.example.net/a.js', calls: { canvas: 2, webgl: 1 } }, 'shop.fr')).toEqual({
      kind: 'fingerprinting',
      company: 'host:fp.example.net',
      level: 'red',
      detail: 'canvas + webgl by fp.example.net',
    });
  });

  it('ignores a single canvas readback from an unknown script (charts, image editors)', () => {
    expect(classifyProbe(data, { scriptUrl: 'https://shop.fr/chart.js', calls: { canvas: 3 } }, 'shop.fr')).toBeNull();
  });

  it('flags a single family from a known fingerprinter (score ≥ 2)', () => {
    const r = classifyProbe(data, { scriptUrl: 'https://www.clarity.ms/s/0.7/clarity.js', calls: { canvas: 1 } }, 'shop.fr');
    expect(r?.company).toBe('Microsoft Corporation');
  });

  it('needs many fonts before font measuring counts', () => {
    expect(classifyProbe(data, { scriptUrl: 'https://x.test/a.js', calls: { fonts: 5, canvas: 1 } }, 'x.test')).toBeNull();
    expect(classifyProbe(data, { scriptUrl: 'https://x.test/a.js', calls: { fonts: 40, canvas: 1 } }, 'x.test')).not.toBeNull();
  });
});
