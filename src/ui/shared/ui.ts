import rawData from '../../data/trackers.json';
import { companyName, type TrackerData } from '../../core/tracker-data';
import { TCF_COMPANY } from '../../core/classify';
import type { FindingKind } from '../../core/types';

export const data = rawData as unknown as TrackerData;

export function t(key: string, ...subs: (string | number)[]): string {
  return chrome.i18n.getMessage(key, subs.map(String)) || key;
}

export function displayCompany(company: string): string {
  return company === TCF_COMPANY ? t('tcfCompany') : companyName(data, company);
}

export function kindLabel(kind: FindingKind): string {
  return t(`kind_${kind.replace('-', '_')}`);
}

export function formatTime(ms: number): string {
  return new Date(ms).toLocaleString(chrome.i18n.getUILanguage(), { dateStyle: 'medium', timeStyle: 'short' });
}

/** Tiny DOM builder: el('p', { class: 'x' }, 'text', child). Text is always set as text, never HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | boolean | undefined> = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children) if (c) node.append(c);
  return node;
}

/** Fills each element that has a data-i18n attribute with the message it names. */
export function localizePage() {
  document.documentElement.lang = chrome.i18n.getUILanguage();
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n]')) node.textContent = t(node.dataset.i18n!);
}
