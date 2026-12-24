import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import {
  buildTokenHpMutation,
  buildTokenResourceBars,
  parseRelativeOrAbsoluteValue,
  resolveTokenHpState,
} from './tokenResourceSync';
import { dragPayloadToHotbarBinding } from './dragDrop';

describe('Phase 25 — Foundry Token HUD 2-Way HP Sync & Hotbar Drag-Drop', () => {
  it('parses Foundry absolute and relative resource expressions cleanly', () => {
    expect(parseRelativeOrAbsoluteValue('15', 20, 0, 30)).toBe(15);
    expect(parseRelativeOrAbsoluteValue('-8', 20, 0, 30)).toBe(12);
    expect(parseRelativeOrAbsoluteValue('+5', 20, 0, 30)).toBe(25);
    expect(parseRelativeOrAbsoluteValue('+99', 20, 0, 30)).toBe(30);
    expect(parseRelativeOrAbsoluteValue('-99', 20, 0, 30)).toBe(0);
    expect(parseRelativeOrAbsoluteValue('=12', 20, 0, 30)).toBe(12);
    expect(parseRelativeOrAbsoluteValue('50%', 20, 0, 30)).toBe(15);
    expect(parseRelativeOrAbsoluteValue('-20%', 20, 0, 30)).toBe(14);
    expect(parseRelativeOrAbsoluteValue('+10%', 20, 0, 30)).toBe(23);
    expect(parseRelativeOrAbsoluteValue('abc', 20, 0, 30)).toBeNull();
  });

  it('synchronizes linked token HP bidirectionally with actor.system.attributes.hp', () => {
    const hero = createDocument('Actor', {
      name: 'Ronan',
      type: 'character',
      system: {
        details: { level: 1, ancestryHp: 8, classHp: 10 },
        abilities: { str: 4, dex: 2, con: 2, int: 0, wis: 1, cha: 0 },
        hp: { value: 18, max: 24 },
        attributes: { hp: { value: 18, max: 24, temp: 4 } },
      },
      items: [
        createDocument('Item', {
          name: 'Steel Shield',
          type: 'shield',
          system: { equipped: true, hp: { value: 16, max: 20 } },
        }),
      ],
    });
    const linkedTok = createDocument('Token', {
      name: 'Ronan',
      actorId: hero.id,
      actorLink: true,
    });

    const snap = resolveTokenHpState(linkedTok, hero);
    expect(snap).toEqual({
      current: 18,
      max: 24,
      temp: 4,
      shieldCurrent: 16,
      shieldMax: 20,
    });

    const bars = buildTokenResourceBars(linkedTok, snap);
    expect(bars).toHaveLength(2);
    expect(bars[0]!.value).toBe(18);
    expect(bars[0]!.temp).toBe(4);
    expect(bars[1]!.value).toBe(16);

    const mut = buildTokenHpMutation(linkedTok, hero, 11, 24);
    expect(mut.target).toBe('actor');
    if (mut.target === 'actor') {
      expect(mut.actorId).toBe(hero.id);
      expect((mut.systemPatch.attributes as { hp: { value: number } }).hp.value).toBe(11);
      expect((mut.systemPatch.hp as { value: number }).value).toBe(11);
      // Preserves all sibling actor.system sections (details, abilities, proficiencies)
      expect((mut.systemPatch.details as { classHp: number }).classHp).toBe(10);
      expect((mut.systemPatch.abilities as { str: number }).str).toBe(4);
    }
  });

  it('keeps unlinked NPC token HP isolated in token.delta without mutating the prototype actor', () => {
    const bandit = createDocument('Actor', {
      name: 'Bandit',
      type: 'npc',
      system: {
        hp: { value: 15, max: 15 },
        attributes: { hp: { value: 15, max: 15, temp: 0 } },
      },
    });
    const tokA = createDocument('Token', {
      name: 'Bandit 1',
      actorId: bandit.id,
      actorLink: false,
    });

    const mut = buildTokenHpMutation(tokA, bandit, 7, 15);
    expect(mut.target).toBe('tokenDelta');
    if (mut.target === 'tokenDelta') {
      const updatedTok = { ...tokA, delta: mut.delta };
      expect(resolveTokenHpState(updatedTok, bandit).current).toBe(7);
      expect(resolveTokenHpState(tokA, bandit).current).toBe(15);
    }
  });

  it('converts dragged strikes, spells, and skills into rich HotbarSlotBindings with color icons', () => {
    const binding = dragPayloadToHotbarBinding({
      kind: 'SystemAction',
      id: 'pf2e-strike-sword',
      name: 'Longsword',
      img: './systems/pf2e/icons/default-icons/weapon.webp',
      actorId: 'actor-1',
      itemId: 'item-1',
      actionKind: 'strike',
      formula: '1d20+9',
      damageFormula: '1d8+4',
      subtitle: '+9 · 1d8+4',
    });
    expect(binding).toMatchObject({
      kind: 'action',
      targetId: 'pf2e-strike-sword',
      label: 'Longsword',
      img: './systems/pf2e/icons/default-icons/weapon.webp',
      actorId: 'actor-1',
      itemId: 'item-1',
      actionKind: 'strike',
      formula: '1d20+9',
      damageFormula: '1d8+4',
    });
  });
});
