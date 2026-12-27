/** Places Findings relative to the user's Choice Window. Pure. Never claims more than the times show. */
import type { ChoiceWindow, Finding } from './types';

export const MINUTE = 60_000;

/** The whole minute a time falls in. */
export function minuteWindow(at: number): ChoiceWindow {
  const from = Math.floor(at / MINUTE) * MINUTE;
  return { from, to: from + MINUTE - 1 };
}

/** The minute before the user says "I made my choice in the last minute". */
export function lastMinuteWindow(now: number): ChoiceWindow {
  return { from: now - MINUTE, to: now };
}

/** The whole local day of a YYYY-MM-DD date, or null when it is not one. */
export function dayWindow(date: string): ChoiceWindow | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const from = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  const to = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1).getTime() - 1;
  return Number.isFinite(from) ? { from, to } : null;
}

export interface Choice {
  window: ChoiceWindow;
  /** The Visit where the choice was made, or null when it was made before the recorded Visits. */
  visit: { id: string; from: number; to: number } | null;
  /** The user confirms they have not changed their choice since. */
  stillHeld: boolean;
  /** Start of the next Choice Window the user noted, if any. */
  until?: number;
  /** Whether another choice was noted before this one during the same Visit. */
  notFirst?: boolean;
}

export type Moment =
  | 'before'
  | 'after'
  | 'both'
  | 'unknown' // too close to the choice to tell
  | 'other-visit' // another Visit, about which nothing is claimed
  | 'stored' // a Stored Cookie: present, no known use
  | 'still-stored'; // a Stored Cookie present before the choice and still there after it

/** When a Finding was seen relative to the choice. `visitId` is null for a cookie not tied to a Visit. */
export function momentOf(f: Finding, visitId: string | null, choice: Choice): Moment {
  const { from, to } = choice.window;
  if (f.kind === 'stored-cookie') return f.firstSeen < from && f.lastSeen > to ? 'still-stored' : 'stored';

  // Only the first and last times are known: a Finding seen before one choice and after the next
  // may not have been seen in between.
  const seenBetween = (lo: number, hi: number) => [f.firstSeen, f.lastSeen].some((at) => at > lo && at < hi);
  const until = choice.until ?? Infinity;
  const own = visitId !== null && visitId === choice.visit?.id;

  let before = false;
  let after = false;
  if (own) {
    before = !choice.notFirst && f.firstSeen < from;
    after = seenBetween(to, until);
  } else {
    if (visitId === null && choice.visit) {
      before = !choice.notFirst && seenBetween(choice.visit.from - 1, from);
      after = seenBetween(to, Math.min(until, choice.visit.to + 1));
    }
    if (choice.stillHeld) after ||= seenBetween(to, until);
  }
  if (before && after) return 'both';
  if (before) return 'before';
  if (after) return 'after';
  return own || visitId === null ? 'unknown' : 'other-visit';
}
