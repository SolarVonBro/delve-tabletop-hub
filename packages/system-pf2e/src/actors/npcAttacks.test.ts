import { describe, expect, it } from 'vitest';
import { createDocument, shownIconsOf, type ActorDocument, type ItemDocument } from '@delve/shared';
import { withHeldSpells } from '../compendium/foundryMapper.js';
import { creatureNotes, spellNameRu } from '../compendium/statBlockTexts.js';
import { PF2E_TOKEN_HUD_PROVIDER } from '../hud/pf2eHudProvider.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { PF2E_TOKEN_SYNC_PROVIDER } from '../tokens/pf2eTokenSync.js';
import { pf2eActorView } from './actorView.js';
import { attacksMadeFrom } from './npcAttacks.js';
import { preparePf2eActor, type CharacterDerivedData, type NpcDerivedData } from './index.js';

type Raw = Record<string, unknown>;
type CreatureDerived = CharacterDerivedData | NpcDerivedData;

const npc = (items: ItemDocument[], system: Raw = {}): ActorDocument =>
  createPf2eActor(
    'npc',
    'Ogre',
    { details: { level: 5 }, abilities: { str: 4, dex: 1 }, ...system } as never,
    items,
  );
const weapon = (system: Raw = {}): ItemDocument =>
  createPf2eItem(
    'weapon',
    'Spear',
    {
      category: 'simple',
      group: 'spear',
      damage: { dice: 1, die: 'd6', damageType: 'piercing' },
      traits: { value: ['thrown-20'], rarity: 'common' },
      ...system,
    } as never,
    { id: 'w' },
  );

const generate = (actor: ActorDocument): ActorDocument => {
  const result = PF2E_TOKEN_HUD_PROVIDER.onHudAction!(actor, 'generate-attack:w', 'en');
  return { ...actor, items: result!.actorItemsPatch! };
};
const strikesOf = (actor: ActorDocument) =>
  (preparePf2eActor(actor).system.derived as NpcDerivedData).strikes;

describe('Attacks of a creature made from its weapon', () => {
  it('makes one for the hand and one for the throw, with the numbers of the level', () => {
    const attacks = attacksMadeFrom(generate(npc([weapon()])), 'w');
    expect(attacks.map((it) => it.system)).toMatchObject([
      { linkedWeapon: 'w', weaponType: 'melee', bonus: 15 },
      { linkedWeapon: 'w', traits: { value: expect.arrayContaining(['thrown-20']) } },
    ]);
    const rolls = attacks.map((it) => (it.system.damageRolls as { damage: string }[])[0]!.damage);
    expect(rolls).toHaveLength(2);
    expect(rolls.every((it) => /^2d6\+\d$/.test(it))).toBe(true);
  });

  it('replaces the attacks made before instead of adding more', () => {
    const once = generate(npc([weapon()]));
    const twice = generate(once);
    expect(twice.items).toHaveLength(once.items.length);
    expect(attacksMadeFrom(twice, 'w')).toHaveLength(2);
  });

  it('binds an attack of the stat block to the weapon and keeps its numbers', () => {
    const own = createPf2eItem(
      'melee',
      'Spear',
      {
        bonus: 17,
        damageRolls: [{ damage: '1d6+9', damageType: 'piercing', category: null }],
      } as never,
      { id: 'own' },
    );
    const actor = generate(npc([weapon({ traits: { value: [], rarity: 'common' } }), own]));
    expect(actor.items).toHaveLength(2);
    expect(actor.items.find((it) => it.id === 'own')!.system).toMatchObject({
      linkedWeapon: 'w',
      bonus: 17,
    });
  });

  it('deals the damage of the property runes of the weapon it is bound to', () => {
    const flaming = weapon({
      runes: { potency: 1, striking: '', property: ['flaming'] },
      traits: { value: [], rarity: 'common' },
    });
    const attack = (system: Raw = {}): ItemDocument =>
      createPf2eItem(
        'melee',
        'Spear',
        {
          bonus: 17,
          linkedWeapon: 'w',
          damageRolls: [{ damage: '1d6+9', damageType: 'piercing', category: null }],
          ...system,
        } as never,
        { id: 'own' },
      );
    const typesOf = (system?: Raw): string =>
      JSON.stringify(strikesOf(npc([flaming, attack(system)]))[0]!.damage);
    expect(typesOf()).toContain('fire');
    expect(typesOf({ syncWeaponFeatures: false })).not.toContain('fire');
    expect(typesOf({ linkedWeapon: undefined })).not.toContain('fire');
  });

  it('does not make attacks for a character', () => {
    const hero = createPf2eActor('character', 'Mira', {} as never, [weapon()]);
    expect(PF2E_TOKEN_HUD_PROVIDER.onHudAction!(hero, 'generate-attack:w', 'en')).toBeNull();
  });
});

describe('What a creature carries', () => {
  const load = weapon({ bulk: 10 });
  const limit = (path: string, value: number): ItemDocument =>
    createPf2eItem('feat', 'Hefty Hauler', {
      rules: [{ key: 'ActiveEffectLike', mode: 'add', path, value }],
    } as never);
  const derivedOf = (actor: ActorDocument, encumbrance?: boolean): CreatureDerived =>
    preparePf2eActor(actor, { encumbrance }).system.derived as CreatureDerived;
  const hero = (...items: ItemDocument[]): ActorDocument =>
    createPf2eActor('character', 'Mira', { abilities: { str: 4, dex: 1 } } as never, items);

  it.each([
    ['a creature', npc],
    ['a character', (items: ItemDocument[]) => hero(...items)],
  ])('counts the bulk of %s and imposes nothing unless the world asks for it', (_who, make) => {
    const free = derivedOf(make([load]));
    expect(free.bulk).toMatchObject({ encumberedAfter: 9, isEncumbered: true });
    expect(free.encumbered).toBe(false);
    expect(free.tokenOverrides.effectIcons).toEqual([]);

    const bound = derivedOf(make([load]), true);
    expect(bound.encumbered).toBe(true);
    expect(bound.speeds.land).toBe(free.speeds.land! - 10);
    // Clumsy 1 comes with it
    expect(bound.saves.reflex.totalModifier).toBe(free.saves.reflex.totalModifier - 1);
    expect(bound.tokenOverrides.effectIcons).toMatchObject([
      { slug: 'encumbered' },
      { slug: 'clumsy', badge: '1' },
    ]);
    expect(bound.linkedConditions).toMatchObject([
      { slug: 'encumbered', value: null, by: { en: 'Bulk of the gear' } },
      { slug: 'clumsy', value: 1, by: { en: 'Encumbered' } },
    ]);
    expect(derivedOf(make([]), true).encumbered).toBe(false);
  });

  it('counts the rules that raise the limit before it imposes the condition', () => {
    const strong = limit('system.inventory.bulk.encumberedAfterAddend', 2);
    for (const actor of [npc([load, strong]), hero(load, strong)]) {
      const free = derivedOf(actor);
      const bound = derivedOf(actor, true);
      expect(bound.bulk).toMatchObject({ encumberedAfter: 11, isEncumbered: false });
      expect(bound.encumbered).toBe(false);
      expect(bound.speeds.land).toBe(free.speeds.land);
    }
  });

  it('tells a player without the gear that it encumbers, and nothing when conditions are hidden', () => {
    const systemSetting = (key: string): unknown => key === 'encumbrance';
    for (const actor of [npc([load]), hero(load)]) {
      const shown = pf2eActorView(actor, 'limited', { systemSetting })!;
      expect(shown.system.linkedConditions).toEqual([
        { slug: 'encumbered', value: null },
        { slug: 'clumsy', value: 1 },
      ]);
      expect(shown.items).toEqual([]);
      for (const options of [{}, { systemSetting, hidesConditions: true }]) {
        expect(pf2eActorView(actor, 'limited', options)!.system).not.toHaveProperty(
          'linkedConditions',
        );
      }
      const light = { ...actor, items: [] };
      const none = pf2eActorView(light, 'limited', { systemSetting })!;
      expect(none.system).not.toHaveProperty('linkedConditions');
    }
  });

  it('puts the icon on the token for everybody and takes it off again', () => {
    const token = createDocument('Token', { name: 'Ogre', flags: { core: { kept: 1 } } });
    const flagsAfter = (from: typeof token, encumbrance: boolean) =>
      PF2E_TOKEN_SYNC_PROVIDER.syncTokenFromActor!(
        from,
        preparePf2eActor(npc([load]), { encumbrance }),
      )!.tokenPatch?.flags ?? from.flags;
    const loaded = { ...token, flags: flagsAfter(token, true) };
    expect(shownIconsOf(loaded)).toMatchObject([{ slug: 'encumbered' }, { slug: 'clumsy' }]);
    expect(flagsAfter(loaded, true)).toEqual(loaded.flags);
    const freed = flagsAfter(loaded, false);
    expect(freed.core).toEqual({ kept: 1 });
  });

  it('shows every kind of persistent damage with its own picture', () => {
    const entry = (id: string, damageType: string) => ({ id, formula: '1d6', damageType, dc: 15 });
    const burning = npc([], {
      conditions: { 'persistent-damage': true },
      persistentDamage: [entry('a', 'fire'), entry('b', 'fire'), entry('c', 'bleed')],
    });
    const token = createDocument('Token', { name: 'Ogre' });
    const patch = PF2E_TOKEN_SYNC_PROVIDER.syncTokenFromActor!(
      token,
      preparePf2eActor(burning, {}),
    );
    const icons = shownIconsOf({ flags: patch!.tokenPatch!.flags! });
    expect(icons.map(({ slug, status }) => [slug, status])).toEqual([
      ['persistent-damage-fire', 'persistent-damage'],
      ['persistent-damage-bleed', 'persistent-damage'],
    ]);
    expect(new Set(icons.map(({ img }) => img)).size).toBe(2);
  });

  it('leaves alone the condition that somebody put on it', () => {
    const actor = npc([load], { conditions: { encumbered: true } });
    expect(derivedOf(actor, true).encumbered).toBe(false);
    expect(derivedOf(actor, true).speeds.land).toBe(derivedOf(npc([load]), true).speeds.land);
  });
});

describe('Names of spells in a stat block', () => {
  it('keeps the note in Russian and leaves an unknown one as it is', () => {
    expect(spellNameRu('Невидимость', 'Invisibility (At Will)(Self Only)')).toBe(
      'Невидимость (по желанию) (только на себя)',
    );
    expect(spellNameRu('Страх', 'Fear')).toBe('Страх');
    expect(spellNameRu('Страх', 'Fear (Something Odd)')).toBe('Страх (Something Odd)');
  });
});

describe('Notes of a creature in Russian', () => {
  it('leaves the stat block to the GM: players may read the public notes', () => {
    const block = '<b>Внимание:</b> +15.<hr><b>КБ:</b> 25; <b>ПЗ:</b> 85';
    expect(creatureNotes(block, '<p>A worm.</p>')).toEqual({
      publicNotes: '<p>A worm.</p>',
      gmNotes: block,
    });
    expect(creatureNotes('<p>Великан.</p>', '<p>A giant.</p>')).toEqual({
      publicNotes: '<p>Великан.</p>',
      gmNotes: '',
    });
    expect(creatureNotes('', '<p>A giant.</p>').publicNotes).toBe('<p>A giant.</p>');
  });
});

describe('Scrolls of a creature', () => {
  it('come with the spell that Foundry keeps inside of them', () => {
    const scroll = {
      _id: 'scroll',
      type: 'consumable',
      name: 'Scroll of Fear',
      system: {
        spell: {
          _id: 'x',
          type: 'spell',
          name: 'Fear',
          system: { location: { heightenedLevel: 3 } },
        },
      },
    };
    const potion = { _id: 'potion', type: 'consumable', name: 'Potion', system: { spell: null } };
    expect(withHeldSpells([scroll, potion]).map((it) => [it._id, it.name])).toEqual([
      ['scroll', 'Scroll of Fear'],
      ['scroll-spell', 'Fear'],
      ['potion', 'Potion'],
    ]);
    // The copy next to the scroll is the only one
    expect(withHeldSpells([scroll])[0]!.system).toEqual({ spell: null });
    expect(withHeldSpells([scroll])[1]!.system).toEqual({
      location: { heightenedLevel: 3, value: 'scroll' },
    });
  });
});
