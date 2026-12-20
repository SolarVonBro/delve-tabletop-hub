import { describe, expect, it } from 'vitest';
import { appMessagesEn, appMessagesRu } from './appMessages';

function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, path));
    } else {
      keys.push(path);
    }
  }
  return keys.sort();
}

describe('application i18n dictionaries', () => {
  it('have identical key sets in Russian and English', () => {
    expect(collectKeys(appMessagesRu)).toEqual(collectKeys(appMessagesEn));
  });
});
