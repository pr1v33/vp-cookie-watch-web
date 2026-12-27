import { verdict } from '../../core/verdict';
import { allFindings, listSites, getSettings, saveSettings, type JurisdictionId, type SiteRecord } from '../../storage/history';
import type { BannerChoice, ChoiceWindow, Finding, FindingKind, Visit } from '../../core/types';
import { MINUTE, dayWindow, minuteWindow, momentOf, type Choice, type Moment } from '../../core/choice';
import {
  buildLetter,
  filingGuide,
  letterLocale,
  situationOf,
  type BannerSeen,
  type LetterLang,
  type RefuseOption,
} from './letters';
import { choiceLabel, el, t, displayCompany, formatPeriod, formatWindow, localizePage, toLocalInput, visitEnd, data } from '../shared/ui';
import { copyClean } from '../shared/copy';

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
    'stored-cookie': 'Cookie de pistage déjà présent',
    'written-cookie': 'Cookie de pistage écrit',
    'sent-cookie': 'Cookie de pistage envoyé à l’entreprise',
    'attempted-cookie': 'Tentative de dépôt d’un cookie de pistage',
    'consent-claim': 'Consentement déclaré par le site',
    'cookieless-ping': 'Contact sans cookie (Consent Mode)',
    fingerprinting: 'Prise d’empreinte de l’appareil',
    statement: 'Ma déclaration',
    moment: 'Par rapport à mon choix',
    before: 'avant',
    after: 'après',
    both: 'avant et après',
    unknown: 'trop proche de mon choix pour le dire',
    'other-visit': 'autre visite',
    stored: 'présent, sans usage constaté',
    'still-stored': 'déjà présent avant, encore présent après, sans usage constaté',
    limits:
      'L’activité qui n’a pas pu être rattachée à ce site avec certitude a été écartée : cette liste peut donc être incomplète. L’absence d’une entreprise ne prouve pas qu’elle était absente.',
    visit: 'Visite du',
    partly: 'Cette visite n’a pas été observée depuis le début : le relevé montre ce qui a été vu, pas ce qui a pu se passer avant.',
    dropped: 'Certaines preuves de cette visite n’ont pas été conservées, car elles étaient trop nombreuses.',
    nothing: 'Aucune activité de pistage n’a été enregistrée pendant cette visite.',
    cookies: 'Cookies non rattachés à une visite précise',
    cookiesNote: 'Le navigateur n’indique pas quelle page a écrit ces cookies. Un cookie « déjà présent » ne prouve aucun usage. Une ligne par cookie et par jour.',
    observedBy: 'Observé avec',
    trackerList: 'liste de traceurs du',
    window: 'Moment de mon choix',
    'on-the-spot': 'noté sur le moment',
    later: 'indiqué après coup',
    held: 'Je confirme ne pas avoir changé mon choix depuis, ni effacé les cookies de ce site.',
    before_visits: 'avant les visites ci-dessous',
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
    'stored-cookie': 'Tracking cookie already present',
    'written-cookie': 'Tracking cookie written',
    'sent-cookie': 'Tracking cookie sent to the company',
    'attempted-cookie': 'Attempt to set a tracking cookie',
    'consent-claim': 'Consent declared by the site',
    'cookieless-ping': 'Contacted without cookies (Consent Mode)',
    fingerprinting: 'Device fingerprinting',
    statement: 'My statement',
    moment: 'Relative to my choice',
    before: 'before',
    after: 'after',
    both: 'before and after',
    unknown: 'too close to my choice to tell',
    'other-visit': 'another visit',
    stored: 'present, no use observed',
    'still-stored': 'already present before, still present after, no use observed',
    limits:
      'Activity that could not be tied to this site with certainty was left out, so this list may be incomplete. A company missing from it was not necessarily absent.',
    visit: 'Visit of',
    partly: 'This visit was not watched from its start: the record shows what was seen, not what may have happened before.',
    dropped: 'Some evidence from this visit was not kept because there was too much of it.',
    nothing: 'No tracking activity was recorded during this visit.',
    cookies: 'Cookies not tied to a particular visit',
    cookiesNote: 'The browser does not say which page wrote these cookies. A cookie “already present” does not prove any use. One line per cookie and per day.',
    observedBy: 'Observed with',
    trackerList: 'tracker list of',
    window: 'Time of my choice',
    'on-the-spot': 'noted on the spot',
    later: 'given afterwards',
    held: 'I confirm that I have not changed my choice since, nor cleared this site’s cookies.',
    before_visits: 'before the visits below',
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
  /** '' (don't remember), 'noted:<choice id>', 'visit:<visit id>', or 'earlier' (before the recorded Visits). */
  when: string;
  /** datetime-local value within the Visit picked, '' for the whole Visit. */
  minute: string;
  /** YYYY-MM-DD, for 'earlier'. */
  date: string;
  /** The user confirms they have not changed their choice since. */
  stillHeld: boolean;
}

const sites = (new URLSearchParams(location.search).get('sites') ?? '').split(',').filter(Boolean);
const statements = new Map<string, Statement>();
let records: SiteRecord[] = [];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const jurisdictionSel = $<HTMLSelectElement>('jurisdiction');
const langSel = $<HTMLSelectElement>('lang');
const nameInput = $<HTMLInputElement>('name');
const emailInput = $<HTMLInputElement>('email');

const notedIn = (r: SiteRecord) => r.visits.flatMap((visit) => visit.choices.map((noted) => ({ visit, noted }))).sort((a, b) => a.noted.window.from - b.noted.window.from);
/** An open Visit lasts until now, so a choice "during this visit" can be as late as now. */
const visitSpan = (v: Visit): ChoiceWindow => ({ from: v.startedAt, to: v.endedAt ?? Date.now() });

type GivenChoice = Choice & { source: 'on-the-spot' | 'later' };

/** When the user says they chose, or null when they did not say. */
function choiceOf(r: SiteRecord, s: Statement): GivenChoice | null {
  if (s.banner !== 'yes' || !s.choice || !s.when) return null;
  const all = notedIn(r);
  let window: ChoiceWindow | null = null;
  let visit: Visit | undefined;
  let source: GivenChoice['source'] = 'later';
  let notedId = '';
  if (s.when === 'earlier') window = dayWindow(s.date);
  else if (s.when.startsWith('noted:')) {
    notedId = s.when.slice(6);
    const entry = all.find((n) => n.noted.id === notedId);
    if (entry) {
      ({ visit } = entry);
      window = entry.noted.window;
      // An answer changed here is no longer what was noted on the spot.
      if (entry.noted.choice === s.choice) source = entry.noted.source;
    }
  } else {
    visit = r.visits.find((v) => `visit:${v.id}` === s.when);
    if (visit) {
      const span = visitSpan(visit);
      const at = s.minute ? new Date(s.minute).getTime() : NaN;
      const picked = Number.isFinite(at) ? minuteWindow(at) : span;
      window = picked.to < span.from || picked.from > span.to ? null : picked;
    }
  }
  if (!window) return null;
  const { from, to } = window;
  const others = all.filter((n) => n.noted.id !== notedId);
  return {
    window,
    visit: visit ? { id: visit.id, ...visitSpan(visit) } : null,
    stillHeld: s.stillHeld,
    until: others.find((n) => n.noted.window.from > to)?.noted.window.from,
    notFirst: others.some((n) => n.visit.id === visit?.id && n.noted.window.from < from),
    source,
  };
}

/** Every Finding about a Site with its place relative to the choice. */
function rows(r: SiteRecord): { finding: Finding; visitId: string | null }[] {
  return [...r.visits.flatMap((v) => v.findings.map((finding) => ({ finding, visitId: v.id }))), ...r.cookies.map((finding) => ({ finding, visitId: null }))];
}

function splitAt(r: SiteRecord, choice: Choice): { before: Finding[]; after: Finding[] } {
  const placed = rows(r).map((x) => ({ ...x, moment: momentOf(x.finding, x.visitId, choice) }));
  const pick = (...moments: Moment[]) => placed.filter((x) => moments.includes(x.moment)).map((x) => x.finding);
  return { before: pick('before', 'both'), after: pick('after', 'both') };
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
      const choice = choiceOf(r, s);
      const split = choice && splitAt(r, choice);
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
        s.banner === 'yes' && s.choice && whenFields(r, s, rerender),
        split && el('p', { class: 'small split' }, t('splitSummary', count(split.before), count(split.after))),
      );
    }),
  );
}

function whenFields(r: SiteRecord, s: Statement, rerender: () => void): HTMLElement {
  const option = (value: string, label: string) => el('option', { value, selected: s.when === value }, label);
  const select = el(
    'select',
    { name: `when-${r.site}` },
    option('', t('whenDontKnow')),
    ...notedIn(r).map(({ noted }) => option(`noted:${noted.id}`, t('whenNoted', choiceLabel(noted.choice), formatWindow(noted.window)))),
    ...r.visits.map((v) => option(`visit:${v.id}`, t('whenVisit', formatPeriod(v.startedAt, visitEnd(v))))),
    option('earlier', t('whenBefore')),
  );
  select.onchange = () => {
    s.when = select.value;
    s.minute = '';
    const entry = notedIn(r).find((n) => `noted:${n.noted.id}` === s.when);
    if (entry) s.choice = entry.noted.choice;
    rerender();
  };

  const fields: HTMLElement[] = [];
  const visit = r.visits.find((v) => `visit:${v.id}` === s.when);
  if (visit) {
    const span = visitSpan(visit);
    const at = el('input', { type: 'datetime-local', value: s.minute, min: toLocalInput(span.from), max: toLocalInput(span.to) });
    at.onchange = () => {
      s.minute = at.value;
      rerender();
    };
    const outside = s.minute !== '' && !choiceOf(r, s);
    fields.push(el('label', { class: 'when' }, t('whenMinuteOptional'), at, outside && el('span', { class: 'small error' }, t('choiceOutside'))));
  }
  if (s.when === 'earlier') {
    const date = el('input', { type: 'date', value: s.date, max: toLocalInput(Date.now()).slice(0, 10) });
    date.onchange = () => {
      s.date = date.value;
      rerender();
    };
    fields.push(el('label', { class: 'when' }, t('whenDate'), date));
  }
  const choice = choiceOf(r, s);
  // Only worth asking when something was seen outside the Visit where the choice was made.
  if (choice && rows(r).some((x) => x.visitId !== choice.visit?.id && x.finding.lastSeen > choice.window.to)) {
    const box = el('input', { type: 'checkbox', name: `held-${r.site}`, checked: s.stillHeld });
    box.onchange = () => {
      s.stillHeld = box.checked;
      rerender();
    };
    fields.push(el('label', { class: 'held' }, box, ` ${t('stillHeld')}`), el('span', { class: 'small muted' }, t('stillHeldHint')));
  }
  return el('div', { class: 'choice-time' }, el('label', { class: 'when' }, t('choiceAt'), select, el('span', { class: 'small' }, t('choiceAtHint'))), ...fields);
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function companyLines(findings: Finding[], lang: LetterLang): string[] {
  const v = verdict(findings);
  return [...v.red, ...v.orange].map(
    (c) => `${displayCompany(c.company)} (${c.kinds.map((k) => lowerFirst(APPENDIX[lang][k])).join(', ')})`,
  );
}

/** "On 3 May 2026, 10:05", as precisely as the user could say. */
function choiceInWords({ window: w, visit }: Choice, lang: LetterLang, locale: string): string {
  const full = (ms: number) => new Date(ms).toLocaleString(locale, { dateStyle: 'long', timeStyle: 'short' });
  const day = (ms: number) => new Date(ms).toLocaleDateString(locale, { dateStyle: 'long' });
  const on = lang === 'fr' ? 'Le' : 'On';
  if (visit && w.to - w.from <= MINUTE) return `${on} ${full(w.to)}`;
  if (day(w.from) === day(w.to)) return `${on} ${day(w.from)}`;
  return lang === 'fr' ? `Entre le ${day(w.from)} et le ${day(w.to)}` : `Between ${day(w.from)} and ${day(w.to)}`;
}

function renderLetters() {
  const jurisdiction = jurisdictionSel.value as JurisdictionId;
  const lang = langSel.value as LetterLang;
  const locale = letterLocale(jurisdiction, lang);
  const date = (ms: number) => new Date(ms).toLocaleDateString(locale, { dateStyle: 'long' });

  const nodes: HTMLElement[] = [];
  for (const r of records) {
    const s = statements.get(r.site)!;
    const choice = choiceOf(r, s);
    const split = choice && splitAt(r, choice);
    const letter = buildLetter(jurisdiction, lang, {
      site: r.site,
      statement: { banner: s.banner, choice: s.choice, refuseOption: s.refuseOption, choiceAt: choice ? choiceInWords(choice, lang, locale) : undefined },
      name: nameInput.value.trim(),
      email: emailInput.value.trim(),
      companies: companyLines(allFindings(r), lang),
      split: split ? { before: companyLines(split.before, lang), after: companyLines(split.after, lang) } : undefined,
      firstSeen: date(r.firstSeen),
      lastSeen: date(r.lastSeen),
      today: date(Date.now()),
    });
    const evidence = appendix(r, APPENDIX[lang], s, choice, locale);
    const copy = el('button', { class: 'copy' }, t('copyLetter'));
    const article = el(
      'article',
      { class: 'letter', lang: locale },
      el('div', { class: 'no-print copy-bar' }, copy),
      el('p', { class: 'meta' }, date(Date.now())),
      el('p', { class: 'recipient' }, letter.recipient),
      el('p', { class: 'subject' }, letter.subject),
      ...letter.body.map((b) => (typeof b === 'string' ? el('p', {}, b) : el('ul', {}, ...b.map((c) => el('li', {}, c))))),
      el('div', { class: 'closing' }, ...letter.closing.map((line) => el('p', {}, line))),
    );
    copy.onclick = () => {
      copy.textContent = copyClean(article, evidence) ? t('copied') : t('copyFailed');
      setTimeout(() => (copy.textContent = t('copyLetter')), 2500);
    };
    nodes.push(article, evidence);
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
function statementText(s: Statement, a: Record<string, string>): string | null {
  if (s.banner === 'no') return a['banner-no'];
  if (s.banner !== 'yes') return null;
  const choice = s.choice ? `${a[s.choice]}.` : '';
  const refuse = s.refuseOption && s.refuseOption !== 'easy' ? a[s.refuseOption] : '';
  return [a['banner-yes'], choice, refuse].filter(Boolean).join(' ');
}

function appendix(r: SiteRecord, a: Record<string, string>, s: Statement, choice: GivenChoice | null, locale: string): HTMLElement {
  const colon = locale.startsWith('fr') ? ' : ' : ': ';
  const dateTime = (ms: number) => new Date(ms).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'medium' });
  const said = statementText(s, a);
  const table = (findings: Finding[], visitId: string | null) => {
    const headers = [a.company, a.what, a.detail, a.first, a.last, a.count, choice && a.moment].filter(Boolean) as string[];
    return el(
      'table',
      {},
      el('thead', {}, el('tr', {}, ...headers.map((h) => el('th', {}, h)))),
      el(
        'tbody',
        {},
        ...findings
          .slice()
          .sort((x, y) => x.firstSeen - y.firstSeen)
          .map((f) =>
            el(
              'tr',
              {},
              el('td', {}, displayCompany(f.company)),
              el('td', {}, a[f.kind as FindingKind]),
              el('td', {}, el('code', {}, f.detail)),
              el('td', {}, dateTime(f.firstSeen)),
              el('td', {}, dateTime(f.lastSeen)),
              el('td', {}, String(f.count)),
              choice && el('td', {}, a[momentOf(f, visitId, choice)]),
            ),
          ),
      ),
    );
  };
  const windowText = choice && [
    choice.visit ? formatPeriod(choice.window.from, choice.window.to, locale) : new Date(choice.window.from).toLocaleDateString(locale, { dateStyle: 'medium' }),
    choice.visit ? '' : `, ${a.before_visits}`,
    ` (${a[choice.source]}).`,
    choice.stillHeld ? ` ${a.held}` : '',
  ].join('');

  return el(
    'section',
    { class: 'appendix', lang: locale },
    el('h2', {}, `${a.title} ${r.site}`),
    el('p', {}, a.intro),
    el('p', { class: 'limits' }, a.limits),
    said && el('p', {}, el('strong', {}, `${a.statement}${colon}`), said),
    windowText && el('p', { class: 'choice-window' }, el('strong', {}, `${a.window}${colon}`), windowText),
    ...r.visits.map((v) =>
      el(
        'div',
        { class: 'visit' },
        el('h3', {}, `${a.visit} ${formatPeriod(v.startedAt, visitEnd(v), locale)}`),
        v.partlyObserved && el('p', { class: 'small partly' }, a.partly),
        v.evidenceDropped && el('p', { class: 'small dropped' }, a.dropped),
        v.findings.length ? table(v.findings, v.id) : el('p', { class: 'small' }, a.nothing),
        el('p', { class: 'small muted' }, `${a.observedBy} Cookie Watch ${v.observedBy.extension}, ${v.observedBy.browser}, ${a.trackerList} ${v.observedBy.trackerList}`),
      ),
    ),
    r.cookies.length > 0 && el('div', { class: 'visit' }, el('h3', {}, a.cookies), el('p', { class: 'small' }, a.cookiesNote), table(r.cookies, null)),
  );
}

/** What the export does and does not show, for whoever reads it. */
const LIMITS = [
  'Recorded by a browser extension on the user\'s own computer and exported by the user. The file is not signed and carries no proof that it was left unchanged.',
  'Times come from the clock of the user\'s computer.',
  'Activity that could not be tied to the site with certainty was left out, so the list may be incomplete. A company missing from it was not necessarily absent.',
  'partlyObserved: the visit was not watched from its start. It can show that tracking happened, never that it did not.',
  'evidenceDropped: some evidence from the visit could not be kept.',
  'stored-cookie: the cookie was present; nothing shows that it was used. attempted-cookie: a company asked the browser to store it; nothing shows that the browser did.',
  'written-cookie: the browser reported the cookie as written; it does not say by whom. siteCookies are not tied to a particular visit; one entry per cookie and per day.',
  'The banner, the choice and its time are the user\'s own statement. relativeToChoice says "unknown" when evidence is too close to the choice to tell.',
];

function downloadJson() {
  const iso = (ms: number) => new Date(ms).toISOString();
  const payload = {
    format: 'cookie-watch-evidence',
    formatVersion: 2,
    generatedBy: `Cookie Watch ${chrome.runtime.getManifest().version}`,
    generatedAt: iso(Date.now()),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    limits: LIMITS,
    trackerData: { name: 'DuckDuckGo Tracker Radar', licence: 'CC BY-NC-SA 4.0', version: data.source },
    jurisdiction: jurisdictionSel.value,
    sites: records.map((r) => {
      const s = statements.get(r.site)!;
      const choice = choiceOf(r, s);
      const finding = (f: Finding, visitId: string | null) => ({
        ...f,
        ...(choice ? { relativeToChoice: momentOf(f, visitId, choice) } : {}),
        companyName: displayCompany(f.company),
        firstSeen: iso(f.firstSeen),
        lastSeen: iso(f.lastSeen),
      });
      return {
        site: r.site,
        visitStatement: {
          situation: situationOf(s),
          banner: s.banner,
          choice: s.banner === 'yes' ? (s.choice ?? null) : null,
          refuseOption: s.banner === 'yes' ? (s.refuseOption ?? null) : null,
          choiceWindow: choice ? { from: iso(choice.window.from), to: iso(choice.window.to), visitId: choice.visit?.id ?? null, given: choice.source } : null,
          choiceUnchangedSince: choice ? choice.stillHeld : null,
          statedAt: iso(Date.now()),
        },
        firstSeen: iso(r.firstSeen),
        lastSeen: iso(r.lastSeen),
        visits: r.visits.map((v) => ({
          id: v.id,
          startedAt: iso(v.startedAt),
          endedAt: v.endedAt === null ? null : iso(v.endedAt),
          lastActiveAt: iso(v.lastActiveAt),
          partlyObserved: v.partlyObserved,
          evidenceDropped: v.evidenceDropped,
          observedBy: v.observedBy,
          findings: v.findings.map((f) => finding(f, v.id)),
        })),
        siteCookies: r.cookies.map((c) => finding(c, null)),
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

/** Starts from the choice noted in the popup: a refusal if there is one, else the latest. */
function initialStatement(r: SiteRecord): Statement {
  const all = notedIn(r);
  const noted = (all.filter((n) => n.noted.choice.startsWith('refused')).at(-1) ?? all.at(-1))?.noted;
  const blank = { minute: '', date: '', stillHeld: false };
  return noted ? { ...blank, banner: 'yes', choice: noted.choice, when: `noted:${noted.id}` } : { ...blank, banner: 'unknown', when: '' };
}

async function main() {
  localizePage();
  const settings = await getSettings();
  jurisdictionSel.value = settings.jurisdiction;
  langSel.value = settings.letterLang;
  records = (await listSites()).filter((r) => sites.includes(r.site));
  if (records.length === 0) {
    $('none').hidden = false;
    document.querySelector<HTMLElement>('.controls')!.hidden = true;
    return;
  }
  for (const r of records) statements.set(r.site, initialStatement(r));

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
