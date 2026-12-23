import { describe, expect, it } from 'vitest';
import { buildLetter, filingGuide, letterLocale, type LetterInput } from '../src/ui/complaint/letters';

const input: LetterInput = {
  site: 'shop.example',
  refused: true,
  refusedAt: '23 déc. 2026, 08 h 59',
  name: 'Alex Martin',
  email: 'alex@example.org',
  companies: ['Google (cookie de pistage)'],
  firstSeen: '23 décembre 2026',
  lastSeen: '23 décembre 2026',
  today: '23 décembre 2026',
};

describe('letters', () => {
  it('states the refusal only when the user made a Refusal Statement', () => {
    expect(buildLetter('eu-gdpr', 'en', { ...input, refused: true }).paragraphs.join(' ')).toContain('I refused cookies');
    expect(buildLetter('eu-gdpr', 'en', { ...input, refused: null }).paragraphs.join(' ')).not.toContain('refused');
    expect(buildLetter('eu-gdpr', 'en', { ...input, refused: false }).subject).not.toContain('despite');
  });

  it('cites the law of each Jurisdiction', () => {
    expect(buildLetter('eu-gdpr', 'fr', input).paragraphs.join(' ')).toContain('article 82 de la loi Informatique et Libertés');
    expect(buildLetter('qc-loi25', 'fr', input).paragraphs.join(' ')).toContain('P-39.1');
    expect(buildLetter('ca-pipeda', 'en', input).paragraphs.join(' ')).toContain('Principle 4.3');
  });

  it('uses Canadian French for Québec and Canada', () => {
    const qc = buildLetter('qc-loi25', 'fr', input).paragraphs.join(' ');
    expect(qc).toContain('témoins');
    expect(letterLocale('qc-loi25', 'fr')).toBe('fr-CA');
    expect(letterLocale('ca-pipeda', 'fr')).toBe('fr-CA');
    expect(letterLocale('eu-gdpr', 'fr')).toBe('fr-FR');
  });

  it('says "on <day>" rather than a period when all evidence is from one day', () => {
    const text = buildLetter('eu-gdpr', 'en', { ...input, refused: null, firstSeen: '1 May', lastSeen: '1 May' }).paragraphs[1];
    expect(text.startsWith('On 1 May,')).toBe(true);
    const range = buildLetter('eu-gdpr', 'en', { ...input, refused: null, firstSeen: '1 May', lastSeen: '3 May' }).paragraphs[1];
    expect(range.startsWith('Between 1 May and 3 May,')).toBe(true);
  });

  it('signs with the name and email, and points to the right authority', () => {
    expect(buildLetter('ca-pipeda', 'fr', input).closing.slice(-2)).toEqual(['Alex Martin', 'alex@example.org']);
    expect(filingGuide('qc-loi25', 'fr').url).toBe('https://www.cai.gouv.qc.ca/');
    expect(filingGuide('eu-gdpr', 'fr').url).toBe('https://www.cnil.fr/fr/plaintes');
  });
});
