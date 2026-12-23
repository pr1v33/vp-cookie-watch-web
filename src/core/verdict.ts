/** The traffic light for a Site, derived from its Findings. Pure. */
import { TCF_COMPANY } from './classify';
import type { Finding, FindingKind, Level } from './types';

export interface CompanySummary {
  company: string;
  level: Exclude<Level, 'green'>;
  kinds: FindingKind[];
  findings: Finding[];
}

export interface Verdict {
  level: Level;
  /** Companies tracking the user (red), most evidence first. Excludes the TCF pseudo-company. */
  red: CompanySummary[];
  /** Companies that may be tracking the user (orange). */
  orange: CompanySummary[];
  /** Whether the Site claims the user consented (Consent Claim found). */
  claimsConsent: boolean;
}

export function verdict(findings: Finding[]): Verdict {
  const byCompany = new Map<string, Finding[]>();
  for (const f of findings) byCompany.set(f.company, [...(byCompany.get(f.company) ?? []), f]);

  const red: CompanySummary[] = [];
  const orange: CompanySummary[] = [];
  for (const [company, list] of byCompany) {
    const hasCookie = list.some((f) => f.kind === 'cookie');
    // An embed alone is not evidence of tracking; with identifier cookies it may be.
    const counted = list.filter((f) => f.kind !== 'embed' || hasCookie);
    if (counted.length === 0) continue;
    const isRed = counted.some((f) => f.level === 'red');
    const summary: CompanySummary = {
      company,
      level: isRed ? 'red' : 'orange',
      kinds: [...new Set(counted.map((f) => f.kind))],
      findings: counted.sort((a, b) => a.firstSeen - b.firstSeen),
    };
    if (company === TCF_COMPANY) continue;
    (isRed ? red : orange).push(summary);
  }
  const byEvidence = (a: CompanySummary, b: CompanySummary) => b.findings.length - a.findings.length;
  red.sort(byEvidence);
  orange.sort(byEvidence);

  const claimsConsent = findings.some((f) => f.kind === 'consent-claim');
  const level: Level = red.length > 0 || claimsConsent ? 'red' : orange.length > 0 ? 'orange' : 'green';
  return { level, red, orange, claimsConsent };
}
