import { describe, expect, it } from 'vitest';
import { buildLetter, filingGuide, letterLocale, situationOf, type Block, type LetterInput, type VisitStatement } from '../src/ui/complaint/letters';

const input: LetterInput = {
  site: 'shop.example',
  statement: { banner: 'yes', choice: 'refused-all', refuseOption: 'easy', choiceAt: 'Le 23 décembre 2026 à 08 h 59' },
  name: 'Alex Martin',
  email: 'alex@example.org',
  companies: ['Google (cookie de pistage)'],
  firstSeen: '23 décembre 2026',
  lastSeen: '23 décembre 2026',
  today: '23 décembre 2026',
};

const said = (statement: VisitStatement, extra: Partial<LetterInput> = {}) => ({ ...input, statement, ...extra });
const text = (body: Block[]) => body.filter((b): b is string => typeof b === 'string').join(' ');
const lists = (body: Block[]) => body.filter((b): b is string[] => Array.isArray(b));

describe('situationOf', () => {
  it('reads the Visit Statement', () => {
    expect(situationOf({ banner: 'no' })).toBe('no-banner');
    expect(situationOf({ banner: 'unknown', choice: 'accepted' })).toBe('unknown');
    expect(situationOf({ banner: 'yes', choice: 'refused-some' })).toBe('refused');
    expect(situationOf({ banner: 'yes', choice: 'ignored' })).toBe('ignored');
    expect(situationOf({ banner: 'yes' })).toBe('banner');
  });
});

describe('letters', () => {
  it('states the refusal only when the user said they refused', () => {
    expect(text(buildLetter('eu-gdpr', 'en', input).body)).toContain('I refused all cookies and other trackers');
    const unknown = buildLetter('eu-gdpr', 'en', said({ banner: 'unknown' }));
    expect(text(unknown.body)).not.toContain('refused');
    expect(unknown.subject).not.toContain('despite');
  });

  it('says "despite my refusal" only when something was clearly seen after it', () => {
    const after = said(input.statement, { split: { before: [], after: ['X'] } });
    expect(buildLetter('eu-gdpr', 'en', after).subject).toBe('Trackers on shop.example despite my refusal: access and erasure request');
    expect(text(buildLetter('ca-pipeda', 'en', after).body)).toContain('after I refused');
    for (const i of [input, said(input.statement, { split: { before: ['X'], after: [] } }), said(input.statement, { split: { before: [], after: [] } })]) {
      const l = buildLetter('ca-pipeda', 'en', i);
      expect(l.subject).toBe('Tracking on shop.example: access request under PIPEDA');
      expect(text(l.body)).not.toMatch(/nevertheless|After my refusal|after I refused/);
      expect(text(l.body)).toContain('I refused all cookies');
    }
  });

  it('says no choice was offered when there was no banner, with Québec section 8.1', () => {
    const qc = buildLetter('qc-loi25', 'fr', said({ banner: 'no' }));
    expect(qc.subject).toBe("Objet : technologies de suivi sur shop.example sans possibilité de choix – demande d'accès");
    expect(text(qc.body)).toContain('aucun bandeau, avis ni paramètre');
    expect(text(qc.body)).toContain("L'article 8.1");
    expect(text(qc.body)).not.toContain('dès mon arrivée');
    const ca = text(buildLetter('ca-pipeda', 'en', said({ banner: 'no' })).body);
    expect(ca).toContain('online behavioural advertising');
    expect(ca).not.toContain('after I refused');
  });

  it('treats a banner closed without choosing as no consent', () => {
    const eu = buildLetter('eu-gdpr', 'fr', said({ banner: 'yes', choice: 'ignored' }));
    expect(eu.subject).toContain('sans mon consentement');
    expect(text(eu.body)).toContain('considérant 32 du RGPD');
  });

  it('turns an acceptance into a withdrawal of consent', () => {
    const eu = buildLetter('eu-gdpr', 'en', said({ banner: 'yes', choice: 'accepted' }));
    expect(eu.subject).toBe('Trackers on shop.example: withdrawal of consent, access and erasure request');
    expect(text(eu.body)).toContain('I am now withdrawing that consent');
    expect(text(eu.body)).toContain('Article 7(3)');
    expect(text(eu.body)).toContain('1. to take note that I withdraw my consent');
    expect(text(eu.body)).not.toContain('nevertheless');
  });

  it('describes a banner where refusing was harder than accepting', () => {
    const settings = text(buildLetter('eu-gdpr', 'en', said({ ...input.statement, refuseOption: 'settings-only' })).body);
    expect(settings).toContain('no equally simple way to refuse');
    expect(settings).toContain('EDPB Cookie Banner Taskforce');
    expect(text(buildLetter('ca-pipeda', 'fr', said({ ...input.statement, refuseOption: 'none' })).body)).toContain("n'offrait aucun moyen de refuser");
    expect(text(buildLetter('eu-gdpr', 'en', input).body)).not.toContain('EDPB');
  });

  it('separates companies seen before and after the refusal', () => {
    const split = { before: ['Google (tracking cookie)', 'Meta (data sent)'], after: ['Google (tracking cookie)'] };
    const body = buildLetter('eu-gdpr', 'en', said(input.statement, { split })).body;
    expect(text(body)).toContain('Before I had made any choice');
    expect(text(body)).toContain('After my refusal, my browser nevertheless recorded');
    expect(lists(body)).toEqual([split.before, split.after]);
    const onlyAfter = buildLetter('eu-gdpr', 'en', said(input.statement, { split: { before: [], after: ['X'] } })).body;
    expect(text(onlyAfter)).not.toContain('Before I had made');
  });

  it('shows tracking seen before an acceptance, then everything the withdrawal covers', () => {
    const accepted: VisitStatement = { banner: 'yes', choice: 'accepted' };
    const l = buildLetter('eu-gdpr', 'en', said(accepted, { split: { before: ['A'], after: ['B'] } }));
    expect(lists(l.body)).toEqual([['A'], input.companies]);
    expect(text(l.body)).toContain('Before I had made any choice');
    expect(lists(buildLetter('eu-gdpr', 'en', said(accepted)).body)).toEqual([input.companies]);
  });

  it('cites the law of each Jurisdiction', () => {
    expect(text(buildLetter('eu-gdpr', 'fr', input).body)).toContain('article 82 de la loi Informatique et Libertés');
    expect(text(buildLetter('qc-loi25', 'fr', input).body)).toContain('P-39.1');
    expect(text(buildLetter('ca-pipeda', 'en', input).body)).toContain('Principle 4.3');
  });

  it('uses Canadian French for Québec and Canada', () => {
    expect(text(buildLetter('qc-loi25', 'fr', input).body)).toContain('témoins');
    expect(letterLocale('qc-loi25', 'fr')).toBe('fr-CA');
    expect(letterLocale('ca-pipeda', 'fr')).toBe('fr-CA');
    expect(letterLocale('eu-gdpr', 'fr')).toBe('fr-FR');
  });

  it('says "on <day>" rather than a period when all evidence is from one day', () => {
    const unknown: VisitStatement = { banner: 'unknown' };
    const one = buildLetter('eu-gdpr', 'en', said(unknown, { firstSeen: '1 May', lastSeen: '1 May' })).body[1] as string;
    expect(one.startsWith('On 1 May,')).toBe(true);
    const range = buildLetter('eu-gdpr', 'en', said(unknown, { firstSeen: '1 May', lastSeen: '3 May' })).body[1] as string;
    expect(range.startsWith('Between 1 May and 3 May,')).toBe(true);
  });

  it('signs with the name and email, and points to the right authority', () => {
    expect(buildLetter('ca-pipeda', 'fr', input).closing.slice(-2)).toEqual(['Alex Martin', 'alex@example.org']);
    expect(filingGuide('qc-loi25', 'fr').url).toBe('https://www.cai.gouv.qc.ca/');
    expect(filingGuide('eu-gdpr', 'fr').url).toBe('https://www.cnil.fr/fr/plaintes');
  });

  it('never leaves an empty or undefined sentence, in any combination', () => {
    const statements: VisitStatement[] = [
      { banner: 'no' },
      { banner: 'unknown' },
      { banner: 'yes' },
      ...(['refused-all', 'refused-some', 'ignored', 'accepted'] as const).flatMap((choice) =>
        (['easy', 'settings-only', 'none', undefined] as const).map((refuseOption) => ({ banner: 'yes' as const, choice, refuseOption })),
      ),
    ];
    for (const j of ['eu-gdpr', 'qc-loi25', 'ca-pipeda'] as const)
      for (const lang of ['fr', 'en'] as const)
        for (const statement of statements) {
          const l = buildLetter(j, lang, said(statement));
          const all = [l.subject, text(l.body)].join(' ');
          expect(all, `${j} ${lang} ${JSON.stringify(statement)}`).not.toMatch(/undefined|null|false|\s{2}/);
        }
  });
});
