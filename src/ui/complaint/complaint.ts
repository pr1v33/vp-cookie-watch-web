import { verdict } from '../../core/verdict';
import { getSite, getSettings, saveSettings, type JurisdictionId, type SiteRecord } from '../../storage/history';
import type { Finding, FindingKind } from '../../core/types';
import { momentOf, splitAtChoice, type Moment } from '../../core/findings';
import {
  buildLetter,
  filingGuide,
  letterLocale,
  situationOf,
  type BannerChoice,
  type BannerSeen,
  type LetterLang,
  type RefuseOption,
} from './letters';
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
    statement: 'Ma déclaration',
    moment: 'Par rapport à mon choix',
    before: 'avant',
    after: 'après',
    both: 'avant et après',
    'banner-no': 'Aucun bandeau ni moyen de choisir ne m’a été présenté.',
    'banner-yes': 'Un bandeau de consentement s’est affiché.',
    'refused-all': 'J’ai tout refusé',
    'refused-some': 'J’ai refusé les traceurs non nécessaires',
    ignored: 'Je l’ai fermé ou ignoré sans rien accepter',
    accepted: 'J’ai accepté',
    'settings-only': 'Refuser exigeait de passer par les paramètres.',
    none: 'Il n’offrait aucun moyen de refuser.',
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
    statement: 'My statement',
    moment: 'Relative to my choice',
    before: 'before',
    after: 'after',
    both: 'before and after',
    'banner-no': 'No banner or means of choosing was presented to me.',
    'banner-yes': 'A consent banner was displayed.',
    'refused-all': 'I refused everything',
    'refused-some': 'I refused non-essential trackers',
    ignored: 'I closed or ignored it without accepting anything',
    accepted: 'I accepted',
    'settings-only': 'Refusing required going through the settings.',
    none: 'It offered no way to refuse.',
  },
};

/** The Visit Statement being filled in for one Site. */
interface Statement {
  banner: BannerSeen;
  choice?: BannerChoice;
  refuseOption?: RefuseOption;
  at: string; // datetime-local value, '' when unknown
}

const sites = (new URLSearchParams(location.search).get('sites') ?? '').split(',').filter(Boolean);
const statements = new Map<string, Statement>();
let records: SiteRecord[] = [];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const jurisdictionSel = $<HTMLSelectElement>('jurisdiction');
const langSel = $<HTMLSelectElement>('lang');
const nameInput = $<HTMLInputElement>('name');
const emailInput = $<HTMLInputElement>('email');

/** The choice time in epoch ms, when the user chose something and said when. */
function choiceTime(s: Statement): number | null {
  if (s.banner !== 'yes' || !s.choice || !s.at) return null;
  const ms = new Date(s.at).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function renderStatements() {
  const rerender = () => {
    renderStatements();
    renderLetters();
  };
  $('statements').replaceChildren(
    ...records.map((r) => {
      const s = statements.get(r.site)!;
      const group = <V extends string>(name: string, legend: string, current: V | undefined, options: [V, string][], set: (v: V) => void) =>
        el(
          'fieldset',
          {},
          el('legend', {}, legend),
          ...options.map(([value, label]) => {
            const input = el('input', { type: 'radio', name: `${name}-${r.site}`, checked: current === value });
            input.onchange = () => {
              set(value);
              rerender();
            };
            return el('label', {}, input, ` ${label}`);
          }),
        );

      const at = el('input', { type: 'datetime-local', value: s.at });
      at.onchange = () => {
        s.at = at.value;
        rerender();
      };
      const ms = choiceTime(s);
      const split = ms !== null ? splitAtChoice(r.findings, ms) : null;
      const count = (fs: Finding[]) => verdict(fs).red.length + verdict(fs).orange.length;

      return el(
        'div',
        { class: 'statement' },
        el('h3', {}, r.site),
        group('banner', t('bannerQuestion', r.site), s.banner, [
          ['yes', t('yes')],
          ['no', t('bannerNo')],
          ['unknown', t('dontRemember')],
        ], (v) => (s.banner = v)),
        s.banner === 'yes' &&
          group('choice', t('choiceQuestion'), s.choice, [
            ['refused-all', t('choiceRefusedAll')],
            ['refused-some', t('choiceRefusedSome')],
            ['ignored', t('choiceIgnored')],
            ['accepted', t('choiceAccepted')],
          ], (v) => (s.choice = v)),
        s.banner === 'yes' &&
          group('refuse', t('refuseQuestion'), s.refuseOption, [
            ['easy', t('refuseEasy')],
            ['settings-only', t('refuseSettings')],
            ['none', t('refuseNone')],
          ], (v) => (s.refuseOption = v)),
        s.banner === 'yes' &&
          s.choice &&
          el('label', { class: 'when' }, t('choiceAt'), at, el('span', { class: 'small' }, t('choiceAtHint'))),
        split && el('p', { class: 'small split' }, t('splitSummary', count(split.before), count(split.after))),
      );
    }),
  );
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function companyLines(findings: Finding[], lang: LetterLang): string[] {
  const v = verdict(findings);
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
    const s = statements.get(r.site)!;
    const ms = choiceTime(s);
    const split = ms !== null ? splitAtChoice(r.findings, ms) : null;
    const letter = buildLetter(jurisdiction, lang, {
      site: r.site,
      statement: { banner: s.banner, choice: s.choice, refuseOption: s.refuseOption, choiceAt: ms !== null ? dateTime(ms) : undefined },
      name: nameInput.value.trim(),
      email: emailInput.value.trim(),
      companies: companyLines(r.findings, lang),
      split: split ? { before: companyLines(split.before, lang), after: companyLines(split.after, lang) } : undefined,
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
        ...letter.body.map((b) => (typeof b === 'string' ? el('p', {}, b) : el('ul', {}, ...b.map((c) => el('li', {}, c))))),
        el('div', { class: 'closing' }, ...letter.closing.map((line) => el('p', {}, line))),
      ),
      appendix(r, a, dateTime, s, ms, locale),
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

/** The Visit Statement in the letter's language, for the appendix. Null when the user said nothing. */
function statementText(s: Statement, a: Record<string, string>, choiceAt: string | null): string | null {
  if (s.banner === 'no') return a['banner-no'];
  if (s.banner !== 'yes') return null;
  const choice = s.choice ? `${a[s.choice]}${choiceAt ? ` (${choiceAt})` : ''}.` : '';
  const refuse = s.refuseOption && s.refuseOption !== 'easy' ? a[s.refuseOption] : '';
  return [a['banner-yes'], choice, refuse].filter(Boolean).join(' ');
}

function appendix(
  r: SiteRecord,
  a: Record<string, string>,
  dateTime: (ms: number) => string,
  s: Statement,
  choiceMs: number | null,
  locale: string,
): HTMLElement {
  const findings = [...r.findings].sort((x, y) => x.firstSeen - y.firstSeen);
  const said = statementText(s, a, choiceMs !== null ? dateTime(choiceMs) : null);
  const moment = (f: Finding): Moment | null => (choiceMs !== null ? momentOf(f, choiceMs) : null);
  const headers = [a.company, a.what, a.detail, a.first, a.last, a.count, choiceMs !== null && a.moment].filter(Boolean) as string[];
  return el(
    'section',
    { class: 'appendix', lang: locale },
    el('h2', {}, `${a.title} ${r.site}`),
    el('p', {}, a.intro),
    said && el('p', {}, el('strong', {}, `${a.statement}${locale.startsWith('fr') ? ' : ' : ': '}`), said),
    el(
      'table',
      {},
      el('thead', {}, el('tr', {}, ...headers.map((h) => el('th', {}, h)))),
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
            moment(f) && el('td', {}, a[moment(f)!]),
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
      const s = statements.get(r.site)!;
      const ms = choiceTime(s);
      return {
        site: r.site,
        visitStatement: {
          situation: situationOf(s),
          banner: s.banner,
          choice: s.banner === 'yes' ? (s.choice ?? null) : null,
          refuseOption: s.banner === 'yes' ? (s.refuseOption ?? null) : null,
          choiceAt: ms !== null ? new Date(ms).toISOString() : null,
          statedAt: new Date().toISOString(),
        },
        firstSeen: new Date(r.firstSeen).toISOString(),
        lastSeen: new Date(r.lastSeen).toISOString(),
        findings: r.findings.map((f) => ({
          ...f,
          ...(ms !== null ? { relativeToChoice: momentOf(f, ms) } : {}),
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
  for (const r of records) statements.set(r.site, { banner: 'unknown', at: '' });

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
  renderStatements();
  renderLetters();
}

void main();
