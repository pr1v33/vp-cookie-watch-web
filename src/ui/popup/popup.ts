import { verdict, type CompanySummary, type Verdict } from '../../core/verdict';
import type { PageMessage, TabSnapshot } from '../../background/messages';
import { TCF_COMPANY } from '../../core/classify';
import type { BannerChoice, NotedChoice } from '../../core/types';
import { el, t, choiceLabel, displayCompany, formatClock, formatTime, formatWindow, isSameDay, kindLabel, localizePage, toLocalInput } from '../shared/ui';
import { notices } from '../shared/notices';

const app = document.getElementById('app')!;
let tabId: number | undefined;

const send = <T>(message: PageMessage): Promise<T> => chrome.runtime.sendMessage(message);

async function main() {
  localizePage();
  // ?tabId= lets the popup be opened as a page for a given tab (used by the end-to-end test).
  const forced = Number(new URLSearchParams(location.search).get('tabId'));
  tabId = forced || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  await render();
}

async function render() {
  const snapshot = tabId !== undefined ? await send<TabSnapshot | undefined>({ type: 'getTab', tabId }) : undefined;
  const top = await notices();
  if (!snapshot?.site) {
    app.replaceChildren(...top, el('p', { class: 'muted' }, t('noSite')), actions(null));
    return;
  }

  const v = verdict(snapshot.findings);
  // TCF consent claims concern every ad vendor at once, so they are not one of the counted companies.
  const tcf = snapshot.findings.filter((f) => f.company === TCF_COMPANY);
  const tracking = [...v.red, ...(tcf.length ? [{ company: TCF_COMPANY, level: 'red', kinds: ['consent-claim'], findings: tcf } as CompanySummary] : [])];
  const unsure = v.level === 'green' && (snapshot.partlyObserved || snapshot.unattributed);
  const reportable = v.level !== 'green' || snapshot.choices.length > 0;

  app.replaceChildren(
    ...top,
    el('div', { class: 'site' }, snapshot.site),
    el(
      'section',
      { class: `verdict ${unsure ? 'unsure' : v.level}` },
      el('h1', {}, headline(v, snapshot)),
      v.claimsConsent && el('p', {}, t('consentClaimNote')),
      v.level !== 'green' && el('p', {}, t('hintRefused')),
    ),
    ...limits(snapshot),
    ...(tracking.length ? [el('h2', {}, t('tracking')), ...tracking.map(companyBlock)] : []),
    ...(v.orange.length ? [el('h2', {}, t('mayTrack')), ...v.orange.map(companyBlock)] : []),
    choices(snapshot),
    actions(reportable ? snapshot.site : null),
    el('p', { class: 'note' }, t('pageNote')),
  );
}

function headline(v: Verdict, s: TabSnapshot): string {
  if (v.level === 'red') return v.red.length === 0 ? t('verdictConsentOnly') : v.red.length === 1 ? t('verdictRedOne') : t('verdictRed', v.red.length);
  if (v.level === 'orange') return v.orange.length === 1 ? t('verdictOrangeOne') : t('verdictOrange', v.orange.length);
  if (s.partlyObserved) return t('verdictGreenPartial');
  return s.unattributed ? t('verdictGreenUnattributed') : t('verdictGreen');
}

/** What this Verdict cannot tell. */
function limits(s: TabSnapshot): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (s.partlyObserved) {
    const reload = el('button', {}, t('reloadToWatch'));
    reload.onclick = async () => {
      await chrome.tabs.reload(tabId!);
      window.close();
    };
    const since = isSameDay(s.startedAt, Date.now()) ? formatClock(s.startedAt) : formatTime(s.startedAt);
    out.push(el('div', { class: 'notice partial' }, el('p', {}, t('partialNote', since)), reload, el('p', { class: 'hint' }, t('reloadWarning'))));
  }
  if (s.unattributed) out.push(el('div', { class: 'notice unattributed' }, el('p', {}, t('unattributedNote'))));
  if (s.evidenceDropped) out.push(el('div', { class: 'notice' }, el('p', {}, t('droppedNote'))));
  return out;
}

// --- The user's own choice on the cookie banner ---------------------------------------------------

function choices(s: TabSnapshot): HTMLElement {
  const section = el('section', { class: 'choices' });
  const list = () => {
    if (s.choices.length === 0) {
      const open = el('button', {}, t('noteChoiceTitle'));
      open.onclick = () => section.replaceChildren(choiceForm(s, null, list));
      section.replaceChildren(open);
      return;
    }
    const another = el('button', { class: 'link' }, t('noteAnother'));
    another.onclick = () => section.replaceChildren(choiceForm(s, null, list));
    section.replaceChildren(
      ...s.choices.map((c) => {
        const correct = el('button', { class: 'link' }, t('correct'));
        correct.onclick = () => section.replaceChildren(choiceForm(s, c, list));
        const remove = el('button', { class: 'link' }, t('remove'));
        remove.onclick = async () => {
          await send({ type: 'removeChoice', tabId: tabId!, id: c.id });
          await render();
        };
        return el('p', { class: 'noted' }, el('strong', {}, choiceLabel(c.choice)), ` (${formatWindow(c.window)}) `, correct, ' ', remove);
      }),
      another,
    );
  };
  list();
  return section;
}

const CHOICES: [BannerChoice, string][] = [
  ['refused-all', t('choiceRefusedAll')],
  ['refused-some', t('choiceRefusedSome')],
  ['ignored', t('choiceIgnored')],
  ['accepted', t('notedAccepted')],
];

function choiceForm(s: TabSnapshot, current: NotedChoice | null, cancelled: () => void): HTMLElement {
  const radio = (name: string, value: string, label: string, checked: boolean, ...extra: Node[]) =>
    el('label', {}, el('input', { type: 'radio', name, value, checked, required: true }), ` ${label} `, ...extra);
  const at = el('input', {
    type: 'datetime-local',
    value: toLocalInput(current?.window.from ?? Date.now()),
    min: toLocalInput(s.startedAt),
    max: toLocalInput(Date.now()),
    'aria-label': t('whenMinute'),
  });
  const error = el('p', { class: 'error', role: 'alert' });
  const cancel = el('button', { type: 'button' }, t('cancel'));
  cancel.onclick = cancelled;
  const form = el(
    'form',
    {},
    el('p', {}, t('noteChoiceHint')),
    ...CHOICES.map(([value, label]) => radio('choice', value, label, current?.choice === value)),
    el('hr'),
    // Correcting an earlier choice must not move it to "just now".
    !current && radio('when', 'now', t('whenLastMinute'), true),
    radio('when', 'minute', t('whenMinute'), !!current, at),
    error,
    el('div', { class: 'actions' }, el('button', { class: 'primary' }, t('saveChoice')), cancel),
  );
  at.oninput = () => (form.querySelector<HTMLInputElement>('input[value=minute]')!.checked = true);
  form.noValidate = true;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const values = new FormData(form);
    const choice = values.get('choice') as BannerChoice | null;
    if (!choice) return void (error.textContent = t('choiceQuestion'));
    const minute = values.get('when') === 'now' ? null : new Date(at.value).getTime();
    const saved =
      (minute === null || Number.isFinite(minute)) && (await send<boolean>({ type: 'noteChoice', tabId: tabId!, id: current?.id, choice, minute }));
    if (saved) await render();
    else error.textContent = t('choiceOutside');
  };
  return form;
}

// --------------------------------------------------------------------------------------------------

function companyBlock(c: CompanySummary): HTMLElement {
  return el(
    'details',
    { class: 'company' },
    el(
      'summary',
      {},
      el('span', { class: 'name' }, displayCompany(c.company)),
      el('span', { class: 'kinds' }, c.kinds.map(kindLabel).join(' · ')),
    ),
    el(
      'ul',
      {},
      ...c.findings.map((f) =>
        el(
          'li',
          { title: formatTime(f.firstSeen) },
          `${kindLabel(f.kind)}: `,
          el('code', {}, f.detail),
          f.count > 1 ? ` (${t('times', f.count)})` : '',
        ),
      ),
    ),
  );
}

function actions(siteToReport: string | null): HTMLElement {
  const dashboard = el('button', {}, t('openDashboard'));
  dashboard.onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('src/ui/dashboard/index.html') });
  const report = siteToReport && el('button', { class: 'primary' }, t('reportSite'));
  if (report) {
    report.onclick = () =>
      chrome.tabs.create({
        url: chrome.runtime.getURL(`src/ui/complaint/index.html?sites=${encodeURIComponent(siteToReport)}`),
      });
  }
  return el('div', { class: 'actions' }, report, dashboard);
}

void main();
