import { describe, expect, it } from 'vitest';
import { dayWindow, lastMinuteWindow, minuteWindow, momentOf, type Choice } from '../src/core/choice';
import type { Finding, FindingKind } from '../src/core/types';

const f = (firstSeen: number, lastSeen = firstSeen, kind: FindingKind = 'request'): Finding => ({ kind, company: 'X', level: 'red', detail: '', firstSeen, lastSeen, count: 2 });
const choice = (extra: Partial<Choice> = {}): Choice => ({ window: { from: 100, to: 200 }, visit: { id: 'v', from: 10, to: 1000 }, stillHeld: false, ...extra });

describe('Choice Windows', () => {
  it('cover the whole minute typed', () => {
    const at = new Date(2026, 11, 23, 10, 5).getTime();
    expect(minuteWindow(at)).toEqual({ from: at, to: at + 59_999 });
    expect(minuteWindow(at + 40_000)).toEqual(minuteWindow(at));
  });
  it('cover the minute before the button is pressed', () => {
    expect(lastMinuteWindow(100_000)).toEqual({ from: 40_000, to: 100_000 });
  });
  it('cover the whole day of a date, and reject anything else', () => {
    const w = dayWindow('2026-12-23')!;
    expect(new Date(w.from).getHours()).toBe(0);
    expect(new Date(w.to + 1).getDate()).toBe(24);
    expect(dayWindow('')).toBeNull();
  });
});

describe('a Finding relative to the choice', () => {
  it('is before or after only when clearly outside the window', () => {
    expect(momentOf(f(50, 90), 'v', choice())).toBe('before');
    expect(momentOf(f(201, 300), 'v', choice())).toBe('after');
    expect(momentOf(f(50, 300), 'v', choice())).toBe('both');
    for (const at of [100, 150, 200]) expect(momentOf(f(at), 'v', choice()), String(at)).toBe('unknown');
    expect(momentOf(f(50, 150), 'v', choice())).toBe('before');
  });

  it('does not place a request seen seconds before the refusal after it', () => {
    const refusal = new Date(2026, 11, 23, 10, 5, 40).getTime();
    expect(momentOf(f(refusal - 38_000), 'v', choice({ window: minuteWindow(refusal) }))).toBe('unknown');
  });

  it('in a later Visit is after only if the user confirms the choice still held', () => {
    expect(momentOf(f(5000), 'w', choice())).toBe('other-visit');
    expect(momentOf(f(5000), 'w', choice({ stillHeld: true }))).toBe('after');
  });

  it('in an earlier Visit is never "before I had made any choice"', () => {
    expect(momentOf(f(5), 'u', choice({ stillHeld: true }))).toBe('other-visit');
  });

  it('is not after a refusal when it comes after the next choice', () => {
    const next = choice({ until: 400, stillHeld: true });
    expect(momentOf(f(300), 'v', next)).toBe('after');
    expect(momentOf(f(500), 'v', next)).toBe('unknown');
    expect(momentOf(f(500), 'w', next)).toBe('other-visit');
    // Seen before the refusal and after the later acceptance: nothing shows it was seen in between.
    expect(momentOf(f(50, 500), 'v', next)).toBe('before');
  });

  it('is not "before any choice" when another choice came first', () => {
    expect(momentOf(f(50), 'v', choice({ notFirst: true }))).toBe('unknown');
  });
});

describe('cookies not tied to a Visit', () => {
  it('that are only stored are never evidence after the choice', () => {
    for (const held of [true, false]) {
      expect(momentOf(f(300, 400, 'stored-cookie'), null, choice({ stillHeld: held }))).toBe('stored');
      expect(momentOf(f(50, 400, 'stored-cookie'), null, choice({ stillHeld: held }))).toBe('still-stored');
    }
  });
  it('that were written count within the Visit of the choice, and later only if it still held', () => {
    expect(momentOf(f(300, 300, 'written-cookie'), null, choice())).toBe('after');
    expect(momentOf(f(50, 50, 'written-cookie'), null, choice())).toBe('before');
    expect(momentOf(f(5, 5, 'written-cookie'), null, choice())).toBe('unknown');
    expect(momentOf(f(5000, 5000, 'written-cookie'), null, choice())).toBe('unknown');
    expect(momentOf(f(5000, 5000, 'written-cookie'), null, choice({ stillHeld: true }))).toBe('after');
  });
  it('are not before a choice made before the recorded Visits', () => {
    expect(momentOf(f(50, 50, 'written-cookie'), null, choice({ visit: null }))).toBe('unknown');
  });
});
