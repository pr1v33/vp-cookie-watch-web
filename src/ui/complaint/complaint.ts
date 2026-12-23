import { verdict } from '../../core/verdict';
import { getSite, getSettings, saveSettings, type JurisdictionId, type SiteRecord } from '../../storage/history';
import type { Finding, FindingKind } from '../../core/types';
import { buildLetter, filingGuide, letterLocale, type LetterLang } from './letters';
import { el, t, displayCompany, localizePage, data } from '../shared/ui';

/** The appendix follows the letter's language, not the browser's. */
const APPENDIX: Record<LetterLang, Record<string, string>> = {
  fr: {
    title: 'Annexe – preuves enregistrées pour',
    intro:
      'Relevé automatique effectué par l’extension de navigateur Cookie Watch sur mon propre ordinateur. Les heures sont celles de mon appareil.',
    company: 'Entreprise',
    what: 'Nature',
    detail: 'Détail',
    first: 'Première fois',
    last: 'Dernière fois',
    count: 'Nombre',
    request: 'Données envoyées à ses serveurs',
    embed: 'Contenu intégré',
    cookie: 'Cookie de pistage',
    'consent-claim': 'Consentement déclaré par le site',
    'cookieless-ping': 'Contact sans cookie (Consent Mode)',
    fingerprinting: 'Prise d’empreinte de l’appareil',
    refusal: 'Déclaration de refus',
  },
  en: {
    title: 'Appendix – evidence recorded for',
    intro: 'Recorded automatically by the Cookie Watch browser extension on my own computer. Times are my device’s local time.',
    company: 'Company',
    what: 'What',
    detail: 'Detail',
    first: 'First seen',
    last: 'Last seen',
    count: 'Count',
    request: 'Data sent to its servers',
    embed: 'Embedded content',
    cookie: 'Tracking cookie',
    'consent-claim': 'Consent declared by the site',
    'cookieless-ping': 'Contacted without cookies (Consent Mode)',
    fingerprinting: 'Device fingerprinting',
    refusal: 'Refusal statement',
  },
};

interface Refusal {
  refused: boolean | null;
  at: string; // datetime-local value
}

const sites = (new URLSearchParams(location.search).get('sites') ?? '').split(',').filter(Boolean);
const refusals = new Map<string, Refusal>();
let records: SiteRecord[] = [];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const jurisdictionSel = $<HTMLSelectElement>('jurisdiction');
const langSel = $<HTMLSelectElement>('lang');
const nameInput = $<HTMLInputElement>('name');
const emailInput = $<HTMLInputElement>('email');

function toLocalInput(ms: number): string {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

function renderRefusals() {
  $('refusals').replaceChildren(
    ...records.map((r) => {
      const state = refusals.get(r.site)!;
      const radio = (value: boolean, label: string) => {
        const input = el('input', { type: 'radio', name: `refused-${r.site}`, checked: state.refused === value });
        input.onchange = () => {
          state.refused = value;
          renderRefusals();
          renderLetters();
        };
        return el('label', {}, input, ` ${label}`);
      };
      const at = el('input', { type: 'datetime-local', value: state.at });
      at.onchange = () => {
        state.at = at.value;
        renderLetters();
      };
      return el(
        'div',
        { class: 'refusal' },
        el('fieldset', {}, el('legend', {}, t('refusedQuestion', r.site)), radio(true, t('yes')), radio(false, t('no'))),
        state.refused === true && el('label', {}, t('refusedAt'), at),
      );
    }),
  );
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function companyLines(r: SiteRecord, lang: LetterLang): string[] {
  const v = verdict(r.findings);
  return [...v.red, ...v.orange].map(
    (c) => `${displayCompany(c.company)} (${c.kinds.map((k) => lowerFirst(APPENDIX[lang][k])).join(', ')})`,
  );
}

function renderLetters() {
  const jurisdiction = jurisdictionSel.value as JurisdictionId;
  const lang = langSel.value as LetterLang;
  const locale = letterLocale(jurisdiction, lang);
  const date = (ms: number) => new Date(ms).toLocaleDateString(locale, { dateStyle: 'long' });
  const dateTime = (ms: number) => new Date(ms).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const a = APPENDIX[lang];

  const nodes: HTMLElement[] = [];
  for (const r of records) {
    const refusal = refusals.get(r.site)!;
    const refusedMs = refusal.at ? new Date(refusal.at).getTime() : NaN;
    const letter = buildLetter(jurisdiction, lang, {
      site: r.site,
      refused: refusal.refused,
      refusedAt: Number.isFinite(refusedMs) ? dateTime(refusedMs) : undefined,
      name: nameInput.value.trim(),
      email: emailInput.value.trim(),
      companies: companyLines(r, lang),
      firstSeen: date(r.firstSeen),
      lastSeen: date(r.lastSeen),
      today: date(Date.now()),
    });
    nodes.push(
      el(
        'article',
        { class: 'letter', lang: locale },
        el('div', { class: 'meta' }, date(Date.now())),
        el('p', { class: 'recipient' }, letter.recipient),
        el('p', { class: 'subject' }, letter.subject),
        ...letter.paragraphs.flatMap((p, i): HTMLElement[] =>
          i === letter.listAfter
            ? [el('p', {}, p), el('ul', {}, ...letter.list.map((c) => el('li', {}, c)))]
            : [el('p', {}, p)],
        ),
        el('div', { class: 'closing' }, ...letter.closing.map((line) => el('p', {}, line))),
      ),
      appendix(r, a, dateTime, refusal.refused && Number.isFinite(refusedMs) ? dateTime(refusedMs) : null, locale),
    );
  }
  $('letters').replaceChildren(...nodes);

  const guide = filingGuide(jurisdiction, lang);
  $('guide').replaceChildren(
    el('h2', {}, `${t('howToFile')}: ${guide.authority}`),
    el('ol', {}, ...guide.steps.map((s) => el('li', {}, s))),
    el('p', {}, el('a', { href: guide.url, target: '_blank', rel: 'noopener noreferrer' }, guide.url)),
  );
}

function appendix(
  r: SiteRecord,
  a: Record<string, string>,
  dateTime: (ms: number) => string,
  refusedAt: string | null,
  locale: string,
): HTMLElement {
  const findings = [...r.findings].sort((x, y) => x.firstSeen - y.firstSeen);
  return el(
    'section',
    { class: 'appendix', lang: locale },
    el('h2', {}, `${a.title} ${r.site}`),
    el('p', {}, a.intro),
    refusedAt && el('p', {}, el('strong', {}, `${a.refusal}: `), refusedAt),
    el(
      'table',
      {},
      el('thead', {}, el('tr', {}, ...[a.company, a.what, a.detail, a.first, a.last, a.count].map((h) => el('th', {}, h)))),
      el(
        'tbody',
        {},
        ...findings.map((f: Finding) =>
          el(
            'tr',
            {},
            el('td', {}, displayCompany(f.company)),
            el('td', {}, a[f.kind as FindingKind]),
            el('td', {}, el('code', {}, f.detail)),
            el('td', {}, dateTime(f.firstSeen)),
            el('td', {}, dateTime(f.lastSeen)),
            el('td', {}, String(f.count)),
          ),
        ),
      ),
    ),
  );
}

function downloadJson() {
  const payload = {
    generatedBy: 'Cookie Watch',
    generatedAt: new Date().toISOString(),
    trackerData: { name: 'DuckDuckGo Tracker Radar', licence: 'CC BY-NC-SA 4.0', version: data.source },
    jurisdiction: jurisdictionSel.value,
    sites: records.map((r) => {
      const refusal = refusals.get(r.site)!;
      return {
        site: r.site,
        refusalStatement:
          refusal.refused === true
            ? { refused: true, at: refusal.at ? new Date(refusal.at).toISOString() : null, statedAt: new Date().toISOString() }
            : { refused: refusal.refused },
        firstSeen: new Date(r.firstSeen).toISOString(),
        lastSeen: new Date(r.lastSeen).toISOString(),
        findings: r.findings.map((f) => ({
          ...f,
          companyName: displayCompany(f.company),
          firstSeen: new Date(f.firstSeen).toISOString(),
          lastSeen: new Date(f.lastSeen).toISOString(),
        })),
      };
    }),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const link = el('a', {
    href: URL.createObjectURL(blob),
    download: `cookie-watch-evidence-${new Date().toISOString().slice(0, 10)}.json`,
  });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function main() {
  localizePage();
  const settings = await getSettings();
  jurisdictionSel.value = settings.jurisdiction;
  langSel.value = settings.letterLang;
  records = (await Promise.all(sites.map(getSite))).filter((r): r is SiteRecord => r !== null);
  if (records.length === 0) {
    $('none').hidden = false;
    document.querySelector<HTMLElement>('.controls')!.hidden = true;
    return;
  }
  for (const r of records) refusals.set(r.site, { refused: null, at: toLocalInput(r.firstSeen) });

  jurisdictionSel.onchange = () => {
    void saveSettings({ jurisdiction: jurisdictionSel.value as JurisdictionId });
    renderLetters();
  };
  langSel.onchange = () => {
    void saveSettings({ letterLang: langSel.value as LetterLang });
    renderLetters();
  };
  nameInput.oninput = emailInput.oninput = renderLetters;
  $('print').onclick = () => window.print();
  $('json').onclick = downloadJson;
  renderRefusals();
  renderLetters();
}

void main();
