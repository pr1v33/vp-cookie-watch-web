import { verdict, type CompanySummary } from '../../core/verdict';
import type { TabSnapshot } from '../../background/messages';
import { TCF_COMPANY } from '../../core/classify';
import { el, t, displayCompany, kindLabel, formatTime, localizePage } from '../shared/ui';

async function main() {
  localizePage();
  const app = document.getElementById('app')!;
  // ?tabId= lets the popup be opened as a page for a given tab (used by the end-to-end test).
  const forced = Number(new URLSearchParams(location.search).get('tabId'));
  const tabId = forced || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  const snapshot: TabSnapshot | undefined =
    tabId !== undefined ? await chrome.runtime.sendMessage({ type: 'getTab', tabId }) : undefined;

  if (!snapshot?.site) {
    app.append(el('p', { class: 'muted' }, t('noSite')), actions(null));
    return;
  }

  const v = verdict(snapshot.findings);
  const headline =
    v.level === 'red'
      ? v.red.length === 0
        ? t('verdictConsentOnly')
        : v.red.length === 1
          ? t('verdictRedOne')
          : t('verdictRed', v.red.length)
      : v.level === 'orange'
        ? v.orange.length === 1
          ? t('verdictOrangeOne')
          : t('verdictOrange', v.orange.length)
        : t('verdictGreen');

  app.append(
    el('div', { class: 'site' }, snapshot.site),
    el(
      'section',
      { class: `verdict ${v.level}` },
      el('h1', {}, headline),
      v.claimsConsent && el('p', {}, t('consentClaimNote')),
      v.level !== 'green' && el('p', {}, t('hintRefused')),
    ),
  );
  // TCF consent claims concern every ad vendor at once, so they are not one of the counted companies.
  const tcf = snapshot.findings.filter((f) => f.company === TCF_COMPANY);
  const tracking = [...v.red, ...(tcf.length ? [{ company: TCF_COMPANY, level: 'red', kinds: ['consent-claim'], findings: tcf } as CompanySummary] : [])];
  if (tracking.length) app.append(el('h2', {}, t('tracking')), ...tracking.map(companyBlock));
  if (v.orange.length) app.append(el('h2', {}, t('mayTrack')), ...v.orange.map(companyBlock));
  app.append(actions(v.level === 'green' ? null : snapshot.site), el('p', { class: 'note' }, t('pageNote')));
}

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
