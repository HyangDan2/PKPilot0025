import { describe, it, expect } from 'vitest';
import en from '../../src/i18n/en.json';
import ko from '../../src/i18n/ko.json';
import ja from '../../src/i18n/ja.json';
import { translate, LOCALES } from '../../src/i18n';

function flatten(value: unknown, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof child === 'string') out[path] = child;
    else if (child && typeof child === 'object') Object.assign(out, flatten(child, path));
  }
  return out;
}

describe('locale resources', () => {
  it('has the same keys in en, ko and ja', () => {
    const base = Object.keys(flatten(en)).sort();
    for (const [name, dict] of [['ko', ko], ['ja', ja]] as const) {
      expect(Object.keys(flatten(dict)).sort(), name).toEqual(base);
    }
  });

  it('has no empty strings', () => {
    for (const dict of [en, ko, ja]) {
      for (const [key, value] of Object.entries(flatten(dict))) {
        expect(value.trim(), key).not.toBe('');
      }
    }
  });

  it('interpolates and falls back to English', () => {
    expect(translate('en', 'settings.modelsFound', { count: 3 })).toContain('3');
    expect(translate('ko', 'onboarding.step', { current: 2, total: 6 })).toContain('2');
    expect(translate('ja' as (typeof LOCALES)[number], 'does.not.exist')).toBe('does.not.exist');
  });

  it('ships three locales', () => {
    expect(LOCALES).toEqual(['en', 'ko', 'ja']);
  });
});
