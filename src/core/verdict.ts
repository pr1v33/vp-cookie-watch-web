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

const isCookie = (kind: FindingKind) => kind.endsWith('-cookie');

export function verdict(findings: Finding[]): Verdict {
  const byCompany = new Map<string, Finding[]>();
  for (const f of findings) byCompany.set(f.company, [...(byCompany.get(f.company) ?? []), f]);

  const companies: CompanySummary[] = [];
  for (const [company, list] of byCompany) {
    if (company === TCF_COMPANY) continue;
    // An embed alone is not evidence of tracking; with identifier cookies it may be.
    const hasCookie = list.some((f) => isCookie(f.kind));
    const counted = list.filter((f) => f.kind !== 'embed' || hasCookie);
    if (counted.length > 0) companies.push(summarize(company, counted));
  }
  return fromCompanies(companies, findings.some((f) => f.kind === 'consent-claim'));
}

/** The worst Verdict among several Visits: a company is as red as it was in its worst one. */
export function worstVerdict(verdicts: Verdict[]): Verdict {
  const byCompany = new Map<string, Finding[]>();
  for (const c of verdicts.flatMap((v) => [...v.red, ...v.orange])) {
    byCompany.set(c.company, [...(byCompany.get(c.company) ?? []), ...c.findings]);
  }
  return fromCompanies(
    [...byCompany].map(([company, list]) => summarize(company, list)),
    verdicts.some((v) => v.claimsConsent),
  );
}

function summarize(company: string, findings: Finding[]): CompanySummary {
  return {
    company,
    level: findings.some((f) => f.level === 'red') ? 'red' : 'orange',
    kinds: [...new Set(findings.map((f) => f.kind))],
    findings: findings.slice().sort((a, b) => a.firstSeen - b.firstSeen),
  };
}

function fromCompanies(companies: CompanySummary[], claimsConsent: boolean): Verdict {
  const byEvidence = (a: CompanySummary, b: CompanySummary) => b.findings.length - a.findings.length;
  const red = companies.filter((c) => c.level === 'red').sort(byEvidence);
  const orange = companies.filter((c) => c.level === 'orange').sort(byEvidence);
  const level: Level = red.length > 0 || claimsConsent ? 'red' : orange.length > 0 ? 'orange' : 'green';
  return { level, red, orange, claimsConsent };
}
