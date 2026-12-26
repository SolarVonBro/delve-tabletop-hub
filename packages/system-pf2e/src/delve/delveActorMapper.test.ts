import { I18nManager, createDocument, type ActorDocument } from '@delve/shared';
import { PluginManager, SDK_PACKAGE_VERSION } from '@delve/sdk';
import { describe, expect, it } from 'vitest';
import { PF2E_SYSTEM_ID, createPf2eSystemPlugin } from '../plugin/pf2ePlugin.js';
import { NpcSystemSchema } from '../schemas/actors.js';
import {
  PF2E_DELVE_ACTOR_MAPPER,
  pf2eNpcPatchFromActor,
  projectPf2eNpcRecord,
} from './delveActorMapper.js';

/** A statblock as saved by the Delve NPC Studio (`worlds/{wid}/pf2eNpcs/{id}`). */
const GOBLIN = {
  id: 'npc-goblin',
  worldId: 'w1',
  entityId: 'ent-goblin',
  name: 'Гоблин-воин',
  blurb: 'Налётчик клана Грызунов',
  level: -1,
  size: 'sm',
  rarity: 'common',
  traits: ['goblin', 'humanoid'],
  portraitImageId: 'img-goblin',
  tokenImageId: null,
  attributes: { str: 0, dex: 3, con: 1, int: 0, wis: -1, cha: 1 },
  perception: { mod: 2, details: '', senses: [{ type: 'darkvision', acuity: '', range: null }] },
  languages: { values: ['common', 'goblin'], details: '' },
  skills: { acrobatics: { base: 5 }, stealth: { base: 5 } },
  lores: [{ id: 'l1', name: 'Подземелья', mod: 3 }],
  ac: { value: 16, details: '' },
  hp: { max: 6, details: '' },
  saves: {
    fortitude: { value: 5, details: '' },
    reflex: { value: 7, details: '' },
    will: { value: 3, details: '' },
    allSaves: '',
  },
  immunities: [],
  resistances: [{ type: 'fire', value: 2, exceptions: [] }],
  weaknesses: [{ type: 'cold-iron', value: 3 }],
  speed: { value: 25, details: '', other: [{ type: 'climb', value: 15 }] },
  strikes: [
    {
      id: 'st1',
      name: 'Собакорез',
      type: 'melee',
      bonus: 8,
      traits: ['agile', 'backstabber'],
      damageRolls: [{ damage: '1d6', damageType: 'slashing' }],
      attackEffects: [],
    },
    {
      id: 'st2',
      name: 'Короткий лук',
      type: 'ranged',
      bonus: 8,
      traits: [],
      damageRolls: [{ damage: '1d6', damageType: 'piercing' }],
      attackEffects: [],
    },
  ],
  abilities: [
    {
      id: 'ab1',
      name: 'Гоблинская песнь',
      category: 'offensive',
      actionType: 'action',
      actions: 1,
      traits: ['auditory'],
      description: '<p>Песня!</p>',
    },
    {
      id: 'ab2',
      name: 'Быстрый уход',
      category: 'defensive',
      actionType: 'reaction',
      actions: null,
      traits: [],
      description: '',
    },
  ],
  spellcasting: [
    {
      id: 'sc1',
      name: 'Врождённые заклинания',
      tradition: 'occult',
      castingType: 'innate',
      dc: 15,
      attack: 7,
      slots: {},
      spells: [
        { id: 's1', name: 'Свет', rank: 0 },
        { id: 's2', name: 'Страх', rank: 1, uses: 1 },
      ],
    },
  ],
  equipment: [{ id: 'eq1', name: 'Кожаный доспех', itemType: 'armor', quantity: 1 }],
  publicNotes: '<p>Любит огонь.</p>',
  privateNotes: 'Шпион вождя',
  createdAt: 1,
  updatedAt: 2,
  createdBy: 'gm',
  updatedBy: 'gm',
};

const ctx = {
  delveWorldId: 'w1',
  locale: 'ru' as const,
  resolveImage: (id: string | null | undefined) => (id ? `delve-image:${id}` : ''),
};

function toActor(
  mapped: ReturnType<NonNullable<typeof PF2E_DELVE_ACTOR_MAPPER.mapNpcRecord>>,
): ActorDocument {
  return createDocument('Actor', {
    name: mapped!.name,
    type: mapped!.type,
    system: mapped!.system,
    items: mapped!.items as never,
  });
}

describe('PF2e ↔ Delve NPC Studio mapper', () => {
  it('builds a prepared PF2e npc actor from a Delve statblock', () => {
    const mapped = PF2E_DELVE_ACTOR_MAPPER.mapNpcRecord!(GOBLIN, ctx)!;
    expect(mapped).toMatchObject({
      type: 'npc',
      name: 'Гоблин-воин',
      img: 'delve-image:img-goblin',
      gmNotes: 'Шпион вождя',
    });
    const sys = NpcSystemSchema.parse(mapped.system);
    expect(sys.details).toMatchObject({
      level: -1,
      blurb: 'Налётчик клана Грызунов',
      languages: ['common', 'goblin'],
    });
    expect(sys.traits).toEqual({ value: ['goblin', 'humanoid'], rarity: 'common', size: 'sm' });
    expect(sys.attributes).toMatchObject({
      ac: 16,
      hp: { value: 6, max: 6 },
      perception: 2,
      saves: { fortitude: 5, reflex: 7, will: 3 },
      spellDC: 15,
      spellAttack: 7,
    });
    expect(sys.attributes.speed).toMatchObject({ land: 25, climb: 15 });
    expect(sys.attributes.iwr.resistances).toEqual([
      { type: 'fire', value: 2, exceptions: [], doubleVs: [] },
    ]);
    expect(sys.skills).toMatchObject({ acrobatics: { base: 5 }, stealth: { base: 5 } });
    expect(mapped.items.find((it) => it.type === 'lore')?.system.mod).toBe(3);
    expect(sys.senses).toEqual([{ type: 'darkvision', acuity: 'precise', range: null }]);

    const items = mapped.items as ActorDocument['items'];
    expect(items.map((i) => i.type).sort()).toEqual([
      'action',
      'action',
      'armor',
      'lore',
      'melee',
      'melee',
      'spellcastingEntry',
    ]);
    const bow = items.find((i) => i.name === 'Короткий лук')!;
    expect(bow.system).toMatchObject({
      weaponType: 'ranged',
      bonus: 8,
      damageRolls: [{ damage: '1d6', damageType: 'piercing' }],
    });
    const reaction = items.find((i) => i.name === 'Быстрый уход')!;
    expect(reaction.system).toMatchObject({
      actionType: 'reaction',
      actions: null,
      category: 'defensive',
    });
    const casting = items.find((i) => i.type === 'spellcastingEntry')!;
    expect(casting.system).toMatchObject({ tradition: 'occult', preparedType: 'innate' });
    expect(String((casting.system as { description: string }).description)).toContain('Страх (×1)');
  });

  it('round-trips the two-way statblock fields and keeps runtime state on re-import', () => {
    const mapped = PF2E_DELVE_ACTOR_MAPPER.mapNpcRecord!(GOBLIN, ctx)!;
    const actor = toActor(mapped);
    // Freshly imported actor = Delve record: nothing to push.
    expect(pf2eNpcPatchFromActor(actor)).toEqual(projectPf2eNpcRecord(GOBLIN));

    // The GM levels the goblin up in the VTT → the patch carries Delve field paths.
    const sys = actor.system as {
      details: { level: number };
      attributes: { hp: { max: number; value: number }; ac: number };
    };
    sys.details.level = 1;
    sys.attributes.ac = 18;
    const patch = pf2eNpcPatchFromActor(actor);
    expect(patch).toMatchObject({
      level: 1,
      'ac.value': 18,
      'hp.max': 6,
      'saves.reflex.value': 7,
      'attributes.dex': 3,
    });

    // Re-import after a Delve edit keeps current HP, conditions and GM-added items.
    sys.attributes.hp.value = 2;
    (actor.system as { conditions: Record<string, unknown> }).conditions = { frightened: 1 };
    const loot = createDocument('Item', { name: 'Добыча', type: 'treasure' });
    const withLoot = { ...actor, items: [...actor.items, loot] };
    const again = PF2E_DELVE_ACTOR_MAPPER.mapNpcRecord!(
      { ...GOBLIN, hp: { max: 12, details: '' } },
      { ...ctx, existingActor: withLoot },
    )!;
    const againSys = NpcSystemSchema.parse(again.system);
    expect(againSys.attributes.hp).toMatchObject({ value: 2, max: 12 });
    expect(againSys.conditions).toEqual({ frightened: 1 });
    const againItems = again.items as ActorDocument['items'];
    expect(againItems.filter((i) => i.name === 'Добыча')).toHaveLength(1);
    expect(againItems.filter((i) => i.type === 'melee')).toHaveLength(2);
  });

  it('turns plain Delve character articles into PF2e npcs and is registered through the SDK', async () => {
    const mapped = PF2E_DELVE_ACTOR_MAPPER.mapCharacterArticle!(
      {
        id: 'e1',
        name: 'Ориан',
        kind: 'NPC',
        imageId: null,
        fields: { level: 5 },
        readableHtml: '<p>Паладин.</p>',
        excerpt: 'Паладин.',
      },
      ctx,
    )!;
    expect(mapped.type).toBe('npc');
    expect(NpcSystemSchema.parse(mapped.system).details).toMatchObject({
      level: 5,
      publicNotes: '<p>Паладин.</p>',
    });
    expect(PF2E_DELVE_ACTOR_MAPPER.articleHtmlPath!('character')).toBe(
      'system.details.biography.backstory',
    );

    const pm = new PluginManager({ coreVersion: SDK_PACKAGE_VERSION, i18n: new I18nManager('ru') });
    pm.installPlugin(createPf2eSystemPlugin(), 'builtin');
    expect(await pm.enablePlugin(PF2E_SYSTEM_ID, 'world-pf2e')).toBe(true);
    expect(pm.registry.getDelveActorMapper()?.systemId).toBe(PF2E_SYSTEM_ID);
    await pm.disablePlugin(PF2E_SYSTEM_ID, 'world-pf2e');
    expect(pm.registry.getDelveActorMapper()).toBeNull();
  });
});
