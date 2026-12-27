/** Notices about the history itself, shown in the popup and on the history page. */
import { dismissLegacyNotice, legacyNotice, saveFailed } from '../../storage/history';
import { el, t } from './ui';

export async function notices(): Promise<HTMLElement[]> {
  const [failed, legacy] = await Promise.all([saveFailed(), legacyNotice()]);
  const out: HTMLElement[] = [];
  if (failed) out.push(el('div', { class: 'notice warning', role: 'alert' }, el('p', {}, t('saveFailedNote'))));
  if (legacy) {
    const ok = el('button', {}, t('ok'));
    const box = el('div', { class: 'notice' }, el('p', {}, t('legacyNote')), ok);
    ok.onclick = async () => {
      await dismissLegacyNotice();
      box.remove();
    };
    out.push(box);
  }
  return out;
}
