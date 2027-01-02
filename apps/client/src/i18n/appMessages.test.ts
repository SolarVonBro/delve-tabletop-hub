import { describe, expect, it } from 'vitest';
import { appMessagesEn, appMessagesRu } from './appMessages';
import { phase17MessagesEn, phase17MessagesRu } from './phase17Messages';
import { phase18MessagesEn, phase18MessagesRu } from './phase18Messages';
import { phase19MessagesEn, phase19MessagesRu } from './phase19Messages';
import { phase20MessagesEn, phase20MessagesRu } from './phase20Messages';
import { phase21MessagesEn, phase21MessagesRu } from './phase21Messages';
import { phase22MessagesEn, phase22MessagesRu } from './phase22Messages';
import { hudMessagesEn, hudMessagesRu } from './hudMessages';
import { hudSidebarMessagesEn, hudSidebarMessagesRu } from './hudSidebarMessages';
import { itemMessagesEn, itemMessagesRu } from './itemMessages';
import { tradeMessagesEn, tradeMessagesRu } from './tradeMessages';
import { canvasToolMessagesEn, canvasToolMessagesRu } from './canvasToolMessages';
import { regionMessagesEn, regionMessagesRu } from './regionMessages';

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
    expect(collectKeys(phase17MessagesRu)).toEqual(collectKeys(phase17MessagesEn));
    expect(collectKeys(phase18MessagesRu)).toEqual(collectKeys(phase18MessagesEn));
    expect(collectKeys(phase19MessagesRu)).toEqual(collectKeys(phase19MessagesEn));
    expect(collectKeys(phase20MessagesRu)).toEqual(collectKeys(phase20MessagesEn));
    expect(collectKeys(phase21MessagesRu)).toEqual(collectKeys(phase21MessagesEn));
    expect(collectKeys(phase22MessagesRu)).toEqual(collectKeys(phase22MessagesEn));
    expect(collectKeys(hudMessagesRu)).toEqual(collectKeys(hudMessagesEn));
    expect(collectKeys(hudSidebarMessagesRu)).toEqual(collectKeys(hudSidebarMessagesEn));
    expect(collectKeys(itemMessagesRu)).toEqual(collectKeys(itemMessagesEn));
    expect(collectKeys(tradeMessagesRu)).toEqual(collectKeys(tradeMessagesEn));
    expect(collectKeys(canvasToolMessagesRu)).toEqual(collectKeys(canvasToolMessagesEn));
    expect(collectKeys(regionMessagesRu)).toEqual(collectKeys(regionMessagesEn));
  });
});
