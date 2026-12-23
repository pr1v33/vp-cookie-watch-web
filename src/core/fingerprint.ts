/** Decides whether a script's API use amounts to Fingerprinting. Pure. */
import { findTracker, companyOfHost, type TrackerData } from './tracker-data';
import type { Observation } from './types';

/** API families probed by the page-world hooks. */
export type ProbeFamily = 'canvas' | 'webgl' | 'audio' | 'fonts';

export interface Probe {
  /** URL of the script that made the calls ("" when unknown). */
  scriptUrl: string;
  /** Calls per family. "fonts" counts distinct font families measured. */
  calls: Partial<Record<ProbeFamily, number>>;
}

/** Below this many distinct fonts, measuring text is normal layout work. */
const FONT_PROBE_MIN = 20;

export function classifyProbe(data: TrackerData, probe: Probe, site: string): Observation | null {
  const families = (Object.entries(probe.calls) as [ProbeFamily, number][])
    .filter(([family, n]) => (family === 'fonts' ? n >= FONT_PROBE_MIN : n > 0))
    .map(([family]) => family)
    .sort();
  if (families.length === 0) return null;

  let host = '';
  try {
    host = new URL(probe.scriptUrl).hostname;
  } catch {
    /* inline or unknown script */
  }
  const tracker = host ? findTracker(data, host) : null;
  const knownFingerprinter = (tracker?.entry.f ?? 0) >= 2;
  if (families.length < 2 && !knownFingerprinter) return null;

  const company = tracker?.entry.e ?? (host ? companyOfHost(data, host) : null) ?? `host:${host || site}`;
  return {
    kind: 'fingerprinting',
    company,
    level: 'red',
    detail: `${families.join(' + ')}${host ? ` by ${host}` : ' by an inline script'}`,
  };
}
