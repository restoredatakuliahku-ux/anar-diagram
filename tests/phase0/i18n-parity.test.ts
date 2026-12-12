import { describe, expect, it } from 'vitest';
import idLocale from '@/i18n/locales/id.json';
import enLocale from '@/i18n/locales/en.json';

function flattenKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe('Phase 0 Gate — i18n Locale Parity (ID vs EN)', () => {
  it('has identical translation keys in Indonesian and English locales', () => {
    expect(flattenKeys(idLocale)).toEqual(flattenKeys(enLocale));
  });
});
