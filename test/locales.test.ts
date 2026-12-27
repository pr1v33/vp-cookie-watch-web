import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import en from '../public/_locales/en/messages.json';
import fr from '../public/_locales/fr/messages.json';

type Messages = Record<string, { message: string }>;
const placeholders = (s: string) => (s.match(/\$\d/g) ?? []).sort();

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? sources(p) : /\.(ts|html)$/.test(f) ? [readFileSync(p, 'utf8')] : [];
  });
}

describe('locales', () => {
  it('French and English have the same keys and placeholders', () => {
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en)) {
      expect(placeholders((fr as Messages)[key].message), key).toEqual(placeholders((en as Messages)[key].message));
    }
  });

  it('every key used in the code exists', () => {
    const code = sources('src').join('\n') + readFileSync('manifest.json', 'utf8');
    const used = new Set<string>();
    for (const m of code.matchAll(/(?:\bt\(|getMessage\()['"]([A-Za-z_]\w*)['"]/g)) used.add(m[1]);
    for (const m of code.matchAll(/data-i18n="(\w+)"/g)) used.add(m[1]);
    for (const m of code.matchAll(/__MSG_(\w+)__/g)) used.add(m[1]);
    for (const kind of ['request', 'embed', 'stored_cookie', 'written_cookie', 'sent_cookie', 'attempted_cookie', 'consent_claim', 'cookieless_ping', 'fingerprinting']) used.add(`kind_${kind}`);
    const missing = [...used].filter((k) => !(k in en));
    expect(missing).toEqual([]);
  });
});
