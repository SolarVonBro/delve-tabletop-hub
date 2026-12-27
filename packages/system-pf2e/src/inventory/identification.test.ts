import { describe, expect, it } from 'vitest';
import type { ItemDocument } from '@delve/shared';
import { createActorItemsProvider } from '../creation/provider.js';
import { createPf2eItem } from '../schemas/index.js';
import {
  getMystifiedDisplay,
  isItemUnidentified,
  mystifiedText,
  parseCoinsString,
  readIdentification,
  setIdentificationPatch,
} from './index.js';

const withPatch = (item: ItemDocument, patch: Record<string, unknown>): ItemDocument => ({
  ...item,
  system: { ...item.system, ...patch },
});

describe('identification', () => {
  const axe = createPf2eItem('weapon', 'Flaming Axe', { group: 'axe' });

  it('goes both ways and keeps what the GM wrote', () => {
    const hidden = withPatch(axe, setIdentificationPatch(axe, 'unidentified', { name: 'Odd axe' }));
    expect(isItemUnidentified(hidden)).toBe(true);
    const known = withPatch(hidden, setIdentificationPatch(hidden, 'identified'));
    expect(isItemUnidentified(known)).toBe(false);
    expect(readIdentification(known).unidentified.name).toBe('Odd axe');
  });

  it('reads items hidden by either of the old flags', () => {
    expect(isItemUnidentified(withPatch(axe, { identified: false }))).toBe(true);
    expect(isItemUnidentified(withPatch(axe, { unidentified: true }))).toBe(true);
  });

  it('makes up an appearance that does not give the item away', () => {
    const shown = getMystifiedDisplay(axe, 'en');
    expect(`${shown.name} ${shown.description}`).not.toContain('Flaming');
    expect(shown.img).toContain('unidentified_item_icons/weapon');
  });

  it('tells a player why the sheet stays closed', () => {
    const provider = createActorItemsProvider({ prepare: (it) => it, settings: () => ({}) });
    const description = '<p>Warm to&nbsp;the <em>touch</em></p>';
    const hidden = withPatch(axe, setIdentificationPatch(axe, 'unidentified', { description }));
    expect(provider.sheetRefusal?.(axe, 'en')).toBeNull();
    expect(provider.sheetRefusal?.(hidden, 'en')).toBe('Warm to the touch');
    expect(mystifiedText(withPatch(axe, { identified: false }), 'ru')).toMatch(/^Природа/);
  });
});

describe('a price in words', () => {
  it('is read in both languages, in fractions and without a unit', () => {
    expect(parseCoinsString('15 gp, 5 sp')).toEqual({ pp: 0, gp: 15, sp: 5, cp: 0 });
    expect(parseCoinsString('2 пм 3 мм')).toEqual({ pp: 2, gp: 0, sp: 0, cp: 3 });
    expect(parseCoinsString('1,5 зм')).toEqual({ pp: 0, gp: 1, sp: 5, cp: 0 });
    expect(parseCoinsString('20')).toEqual({ pp: 0, gp: 20, sp: 0, cp: 0 });
    expect(parseCoinsString('')).toEqual({ pp: 0, gp: 0, sp: 0, cp: 0 });
  });
});
