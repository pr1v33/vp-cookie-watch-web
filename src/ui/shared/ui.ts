import rawData from '../../data/trackers.json';
import { companyName, type TrackerData } from '../../core/tracker-data';
import { TCF_COMPANY } from '../../core/classify';
import type { BannerChoice, ChoiceWindow, FindingKind, Visit } from '../../core/types';
import { MINUTE } from '../../core/choice';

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

export function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString(chrome.i18n.getUILanguage(), { timeStyle: 'short' });
}

export const isSameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

/** "23 Dec 2026, 10:02 – 10:15" */
export function formatPeriod(from: number, to: number, locale = chrome.i18n.getUILanguage()): string {
  const full = (ms: number) => new Date(ms).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const clock = (ms: number) => new Date(ms).toLocaleTimeString(locale, { timeStyle: 'short' });
  if (full(from) === full(to)) return full(from);
  return `${full(from)} – ${isSameDay(from, to) ? clock(to) : full(to)}`;
}

/** The last moment a Visit is known to have lasted. */
export const visitEnd = (v: Visit) => v.endedAt ?? v.lastActiveAt;

export function formatWindow(w: ChoiceWindow, locale?: string): string {
  // One picked minute reads as a single time.
  return w.to - w.from < MINUTE ? formatPeriod(w.from, w.from, locale) : formatPeriod(w.from, w.to, locale);
}

export function choiceLabel(choice: BannerChoice): string {
  const labels: Record<BannerChoice, string> = {
    'refused-all': t('notedRefusedAll'),
    'refused-some': t('notedRefusedSome'),
    ignored: t('notedIgnored'),
    accepted: t('notedAccepted'),
  };
  return labels[choice];
}

/** A time as a datetime-local value, to the minute. */
export function toLocalInput(ms: number): string {
  return new Date(ms - new Date(ms).getTimezoneOffset() * MINUTE).toISOString().slice(0, 16);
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
