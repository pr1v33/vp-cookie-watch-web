import { verdict } from '../../core/verdict';
import { listSites, eraseSites, getSettings, type SiteRecord } from '../../storage/history';
import { el, t, displayCompany, formatTime, localizePage, data } from '../shared/ui';

const rows = document.getElementById('rows')!;
const filter = document.getElementById('filter') as HTMLSelectElement;
const selectAll = document.getElementById('select-all') as HTMLInputElement;
const kitButton = document.getElementById('kit') as HTMLButtonElement;
const eraseSelected = document.getElementById('erase-selected') as HTMLButtonElement;
const selected = new Set<string>();
let records: SiteRecord[] = [];

async function load() {
  records = (await listSites()).filter((r) => verdict(r.findings).level !== 'green');
  const companies = new Map<string, number>();
  for (const r of records) for (const c of verdict(r.findings).red) companies.set(c.company, (companies.get(c.company) ?? 0) + 1);

  const current = filter.value;
  filter.replaceChildren(
    el('option', { value: '' }, t('filterAll')),
    ...[...companies.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([c, n]) => el('option', { value: c, selected: c === current }, `${displayCompany(c)} (${n})`)),
  );
  for (const s of [...selected]) if (!records.some((r) => r.site === s)) selected.delete(s);
  render();
}

function render() {
  const company = filter.value;
  const shown = records.filter((r) => !company || r.findings.some((f) => f.company === company && f.level === 'red'));
  rows.replaceChildren(
    ...shown.map((r) => {
      const v = verdict(r.findings);
      const box = el('input', { type: 'checkbox', checked: selected.has(r.site), 'aria-label': r.site });
      box.onchange = () => {
        if (box.checked) selected.add(r.site);
        else selected.delete(r.site);
        updateButtons();
      };
      return el(
        'tr',
        {},
        el('td', {}, box),
        el('td', { class: 'site' }, r.site),
        el(
          'td',
          { class: 'companies' },
          ...v.red.map((c) => el('span', { class: 'pill red' }, displayCompany(c.company))),
          ...v.orange.map((c) => el('span', { class: 'pill orange' }, displayCompany(c.company))),
          v.red.length === 0 && v.claimsConsent ? el('span', { class: 'pill red' }, t('kind_consent_claim')) : null,
        ),
        el('td', { class: 'when' }, formatTime(r.lastSeen)),
      );
    }),
  );
  document.getElementById('empty')!.hidden = records.length > 0;
  selectAll.checked = shown.length > 0 && shown.every((r) => selected.has(r.site));
  selectAll.onchange = () => {
    for (const r of shown) {
      if (selectAll.checked) selected.add(r.site);
      else selected.delete(r.site);
    }
    render();
  };
  updateButtons();
}

function updateButtons() {
  kitButton.disabled = eraseSelected.disabled = selected.size === 0;
}

filter.onchange = render;
kitButton.onclick = () => {
  const sites = [...selected].join(',');
  location.href = chrome.runtime.getURL(`src/ui/complaint/index.html?sites=${encodeURIComponent(sites)}`);
};
eraseSelected.onclick = async () => {
  if (!confirm(t('eraseConfirm'))) return;
  await eraseSites([...selected]);
  selected.clear();
  await load();
};
document.getElementById('erase-all')!.onclick = async () => {
  if (!confirm(t('eraseConfirm'))) return;
  await eraseSites();
  selected.clear();
  await load();
};

localizePage();
void getSettings().then((s) => (document.getElementById('intro')!.textContent = t('dashIntro', s.retentionDays)));
document.getElementById('about')!.textContent = t('about', data.source.builtAt ?? '?');
chrome.storage.onChanged.addListener((_, area) => area === 'local' && void load());
void load();
