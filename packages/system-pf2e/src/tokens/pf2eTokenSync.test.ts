import { createDocument, type ActorDocument, type TokenDocument } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import { preparePf2eActor } from '../actors/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { PF2E_TOKEN_HUD_PROVIDER } from '../hud/pf2eHudProvider.js';
import { PF2E_TOKEN_SYNC_PROVIDER } from './pf2eTokenSync.js';

const sync = (
  token: TokenDocument,
  actor: ActorDocument,
  ctx: { isCreate?: boolean } = {},
): TokenDocument => ({
  ...token,
  ...PF2E_TOKEN_SYNC_PROVIDER.syncTokenFromActor!(token, actor, ctx)?.tokenPatch,
});

/** An actor as prepared by the system, with the given derived state. */
function npc(
  derived: Record<string, unknown> = {},
  size: 'sm' | 'med' | 'lg' | 'huge' = 'med',
): ActorDocument {
  const actor = createPf2eActor('npc', 'Тролль', { traits: { size, value: [] } });
  return {
    ...actor,
    prototypeToken: { ...actor.prototypeToken, name: 'Тролль' },
    system: { ...actor.system, derived },
  };
}

const overrides = {
  tokenOverrides: {
    name: 'Медведь',
    image: 'bear.webp',
    scale: 1.5,
    light: { bright: 10, dim: 20, color: '#ff8800' },
    effectIcons: [],
    marks: [],
  },
};

describe('PF2e token sync: rule element overrides', () => {
  const base = createDocument('Token', {
    name: 'Тролль Гарр',
    texture: { src: 'troll.webp', scaleX: -1, scaleY: 1 },
  });

  it('puts name, image, scale and light back when the effect ends', () => {
    const before = sync(base, npc());
    const during = sync(before, npc(overrides));
    expect(during).toMatchObject({
      name: 'Медведь',
      texture: { src: 'bear.webp', scaleX: -1.5, scaleY: 1.5 },
      light: { bright: 10, dim: 20, color: '#ff8800' },
    });
    // A second refresh with the effect still on must not lose the originals
    const again = sync(during, npc(overrides));
    expect(again).toEqual(during);

    expect(sync(again, npc())).toEqual(before);
  });

  it('keeps what the user changed while the effect was active', () => {
    const during = sync(sync(base, npc()), npc(overrides));
    const renamed = { ...during, name: 'Мохнач' };
    const refreshed = sync(renamed, npc(overrides));
    expect(refreshed.name).toBe('Медведь');
    expect(sync(refreshed, npc()).name).toBe('Мохнач');
    expect(sync(renamed, npc()).name).toBe('Мохнач');
  });

  it('changes opacity, tint, ring and the whole light, and gives all of it back', () => {
    const light = { bright: 10, dim: 20, luminosity: 0.8, animation: { type: 'torch' } };
    const changed = npc({
      tokenOverrides: {
        image: 'ghost.webp',
        tint: '#88ccff',
        alpha: 0.5,
        ring: { ...base.ring, enabled: true, subjectSrc: 'ghost.png', subjectScale: 1.2 },
        light: { ...base.light, ...light },
        effectIcons: [],
        marks: [],
      },
    });
    const own = { ...base, alpha: 0.9, light: { ...base.light, dim: 5, angle: 90 } };
    const during = sync(sync(own, npc()), changed);
    expect(during).toMatchObject({
      alpha: 0.5,
      texture: { src: 'ghost.webp', tint: '#88ccff' },
      ring: { enabled: true, subjectSrc: 'ghost.png', subjectScale: 1.2 },
      light: { ...light, angle: 360 },
    });
    const after = sync(sync(during, changed), npc());
    expect(after).toMatchObject({
      alpha: 0.9,
      texture: { src: 'troll.webp', tint: null },
      ring: base.ring,
      light: own.light,
    });
  });

  it('keeps other flags and hides the stored originals from players', () => {
    const token = { ...base, flags: { delve: { a: 1 } } };
    const during = sync(token, npc(overrides));
    expect(during.flags.delve).toEqual({ a: 1 });
    expect(Object.keys(during.flags.pf2e!)).toContain('_gmTokenOverrides');
  });
});

describe('PF2e token sync: size', () => {
  it('links new and default-size tokens to the actor size', () => {
    const token = createDocument('Token', {});
    const synced = sync(token, npc({}, 'lg'));
    expect(synced).toMatchObject({ width: 2, height: 2, depth: 2 });
    expect(synced.flags.pf2e).toMatchObject({ linkToActorSize: true });
  });

  it('never resets a size the user chose', () => {
    const token = createDocument('Token', { width: 3, height: 3 });
    const synced = sync(token, npc());
    expect(synced).toMatchObject({ width: 3, height: 3 });
    expect(synced.flags.pf2e).toMatchObject({ linkToActorSize: false });
    expect(sync(synced, npc({}, 'huge')).width).toBe(3);
  });

  it('leaves size and scale of the active token image alone', () => {
    const token = createDocument('Token', {
      width: 2,
      height: 1,
      texture: { src: 'v.webp', scaleX: 1.3, scaleY: 1 },
      variants: [
        { id: 'v1', name: 'Зверь', src: 'v.webp', width: 2, height: null, scaleX: 1.3, scaleY: 1 },
      ],
      activeVariantId: 'v1',
      flags: { pf2e: { linkToActorSize: true } },
    });
    const synced = sync(token, npc({}, 'sm'));
    expect(synced).toMatchObject({ width: 2, height: 1 });
    expect(synced.texture).toMatchObject({ scaleX: 1.3, scaleY: 0.8 });
  });
});

describe('PF2e token sync: vision and loot', () => {
  it('does not switch vision on for tokens the GM made blind to the map', () => {
    const token = createDocument('Token', { sight: { enabled: false } });
    const patch = PF2E_TOKEN_SYNC_PROVIDER.syncTokenFromActor!(token, npc(), {})?.tokenPatch;
    expect(patch?.sight).toBeUndefined();
    expect(patch?.detectionModes).toBeUndefined();
  });

  it('is stable: a synced token gets no further patch', () => {
    const synced = sync(createDocument('Token', {}), npc());
    expect(
      PF2E_TOKEN_SYNC_PROVIDER.syncTokenFromActor!(synced, npc(), {})?.tokenPatch,
    ).toBeUndefined();
  });

  it('hides empty loot only on request and shows it again once filled', () => {
    const chest = (system: Record<string, unknown>, items: ActorDocument['items'] = []) => ({
      ...createPf2eActor('loot', 'Сундук', system),
      items,
    });
    const gold = [createDocument('Item', { name: 'Золото', type: 'treasure' })];
    const token = createDocument('Token', {});
    expect(sync(token, chest({})).hidden).toBe(false);
    expect(sync(token, chest({ hiddenWhenEmpty: true, lootSheetType: 'Merchant' })).hidden).toBe(
      false,
    );

    const emptied = sync(token, chest({ hiddenWhenEmpty: true }));
    expect(emptied.hidden).toBe(true);
    expect(sync(emptied, chest({ hiddenWhenEmpty: true }, gold)).hidden).toBe(false);

    const hiddenByGm = createDocument('Token', { hidden: true });
    expect(sync(hiddenByGm, chest({ hiddenWhenEmpty: true }, gold)).hidden).toBe(true);
  });
});

describe('PF2e token bars typed on the canvas', () => {
  it('turns a new bar value into the action the HUD already understands', () => {
    const action = PF2E_TOKEN_SYNC_PROVIDER.getBarActionId!;
    expect(action('attributes.hp.sp', 12, 20)).toBe('set-stamina:12');
    expect(action('resources.resolve', 2, 4)).toBe('set-resolve:2');
    expect(action('resources.focus', 1, 3)).toBe('set-focus:1');
    expect(action('resources.rage', 3, 5)).toBe('adjust-resource:rage:-2');
    expect(action('attributes.ac', 18, 17)).toBeNull();
  });

  it('sets focus points within the pool', () => {
    // One Focus Point for every focus spell
    const entry = createPf2eItem(
      'spellcastingEntry',
      'Focus',
      { preparedType: 'focus' },
      { id: 'foc' },
    );
    const spells = ['a', 'b', 'c', 'd'].map((id) =>
      createPf2eItem('spell', id, { entryId: 'foc', isFocus: true }, { id }),
    );
    const base = createPf2eActor('character', 'Мира', {}, [entry, ...spells]);
    const actor = {
      ...base,
      system: {
        ...base.system,
        attributes: {
          ...(base.system.attributes as Record<string, unknown>),
          focusPoints: { value: 3, max: 0 },
        },
      },
    };
    const focusAfter = (id: string): unknown => {
      const patch = PF2E_TOKEN_HUD_PROVIDER.onHudAction!(actor, id, 'ru')?.actorSystemPatch;
      return (patch?.attributes as { focusPoints?: { value: number } })?.focusPoints?.value;
    };
    expect(focusAfter('set-focus:1')).toBe(1);
    expect(focusAfter('set-focus:9')).toBe(3);
    expect(focusAfter('set-focus:-4')).toBe(0);
  });

  it('sees in the dark only with darkvision, and as far as that reaches', () => {
    const token = createDocument('Token', { sight: { enabled: true, range: 60 } });
    const rangeWith = (senses: unknown[]): Array<number | null | undefined> => {
      const { sight, detectionModes } = sync(token, npc({ senses }), { isCreate: true });
      return [sight.range, detectionModes.find((mode) => mode.id === 'basicSight')?.range];
    };
    expect(rangeWith([])).toEqual([0, 0]);
    expect(rangeWith([{ type: 'low-light-vision', acuity: 'precise', range: null }])).toEqual([
      0, 0,
    ]);
    expect(rangeWith([{ type: 'darkvision', acuity: 'precise', range: null }])).toEqual([
      null,
      null,
    ]);
    expect(rangeWith([{ type: 'darkvision', acuity: 'precise', range: 30 }])).toEqual([30, 30]);
  });

  it('syncs familiar size, RBV senses, TokenLight and fly movement speed', () => {
    const master = createPf2eActor('character', 'Mira', { details: { level: 3 } }, [], {
      id: 'mira-tok',
    });
    const flier = createPf2eItem('action', 'Flier', {
      category: 'familiar',
      rules: [{ key: 'BaseSpeed', selector: 'fly', value: 25 }],
    });
    const darkvision = createPf2eItem('action', 'Darkvision', {
      category: 'familiar',
      rules: [{ key: 'Sense', selector: 'darkvision' }],
    });
    const luminous = createPf2eItem('action', 'Luminous', {
      category: 'familiar',
      rules: [
        { key: 'RollOption', option: 'luminous', toggleable: true },
        { key: 'TokenLight', predicate: ['luminous'], value: { bright: 30, dim: 60 } },
      ],
    });
    const corgi = createPf2eItem('action', 'Corgi Mount', {
      category: 'familiar',
      rules: [{ key: 'CreatureSize', value: 'sm' }],
    });
    const familiar = preparePf2eActor(
      createPf2eActor(
        'familiar',
        'Pip',
        { master: { id: master.id, ability: 'int' }, rollOptionToggles: { luminous: true } },
        [flier, darkvision, luminous],
      ),
      { worldActors: [master] },
    );
    const token = createDocument('Token', {
      name: 'Pip',
      sight: { enabled: true, range: 60, angle: 360, visionMode: 'basic' },
    });
    const synced = sync(token, familiar, { isCreate: true });
    expect(synced.width).toBe(0.5);
    expect(synced.sight.visionMode).toBe('darkvision');
    expect(synced.light).toMatchObject({ bright: 30, dim: 60 });
    expect(PF2E_TOKEN_SYNC_PROVIDER.getMovementSpeed!(familiar, 'fly')).toBe(25);

    const smallFamiliar = preparePf2eActor(
      {
        ...familiar,
        items: [...familiar.items, corgi],
        system: { ...familiar.system, derived: undefined },
      },
      { worldActors: [master] },
    );
    const syncedSmall = sync(token, smallFamiliar, { isCreate: true });
    expect(syncedSmall.width).toBe(1);
    expect(syncedSmall.texture.scaleX).toBe(0.8);
  });

  it('adds to a step in difficult terrain what the creature does not ignore', () => {
    const cost = (actor: ActorDocument | null, difficulty: number, distance = 5) =>
      PF2E_TOKEN_SYNC_PROVIDER.getTerrainCost!(actor, { distance, difficulty, gridDistance: 5 });
    const walker = preparePf2eActor(createPf2eActor('character', 'Walker', {}));
    expect([1, 2, 3].map((grade) => cost(walker, grade))).toEqual([5, 10, 15]);
    // The second diagonal costs 10 feet: difficult terrain adds to it, and does not double it
    expect(cost(walker, 2, 10)).toBe(15);
    expect(cost(null, 2)).toBe(10);

    const ignoring = (...grades: string[]) =>
      preparePf2eActor(
        createPf2eActor('character', 'Strider', {}, [
          createPf2eItem('feat', 'Strider', {
            rules: grades.map((grade) => ({
              key: 'ActiveEffectLike',
              mode: 'add',
              path: `system.movement.terrain.${grade}.ignored`,
              value: { environment: 'all', feature: 'all' },
            })),
          }),
        ]),
      );
    expect([2, 3].map((grade) => cost(ignoring('difficult'), grade))).toEqual([5, 10]);
    expect([2, 3].map((grade) => cost(ignoring('difficult', 'greater'), grade))).toEqual([5, 5]);
  });

  it('derives vehicle token width/height/depth from details.space and reads parsed swim speed', () => {
    const longship = preparePf2eActor(
      createPf2eActor('vehicle', 'Longship', {
        details: {
          space: { long: 65, wide: 15, high: 25 },
          speed: 'swim 40 feet (rowed, wind)',
        },
        traits: { size: 'grg', rarity: 'common', value: [] },
      }),
    );
    const proto = PF2E_TOKEN_SYNC_PROVIDER.getDefaultPrototypeToken!(longship);
    expect(proto).toMatchObject({ width: 3, height: 13, depth: 5 });
    const synced = sync(createDocument('Token', { name: 'Longship' }), longship, {
      isCreate: true,
    });
    expect(synced).toMatchObject({ width: 3, height: 13, depth: 5 });
    expect(PF2E_TOKEN_SYNC_PROVIDER.getMovementSpeed!(longship, 'swim')).toBe(40);
  });

  it('treats troop NPCs as 2×2 unlinked segments and spawns 2..4 segments by HP threshold', () => {
    const makeChorus = (hp: number, max = 210) =>
      preparePf2eActor(
        createPf2eActor('npc', 'Angelic Chorus', {
          traits: { size: 'grg', rarity: 'uncommon', value: ['angel', 'troop'] },
          attributes: { hp: { value: hp, max } },
        }),
      );

    const full = makeChorus(210);
    const proto = PF2E_TOKEN_SYNC_PROVIDER.getDefaultPrototypeToken!(full);
    expect(proto).toMatchObject({ width: 2, height: 2, depth: 2, actorLink: false });
    expect(PF2E_TOKEN_SYNC_PROVIDER.isForceUnlinked!(full)).toBe(true);

    const token = createDocument('Token', { name: 'Angelic Chorus', actorLink: true });
    const res = PF2E_TOKEN_SYNC_PROVIDER.syncTokenFromActor!(token, full, { isCreate: true });
    expect(res?.forceUnlinked).toBe(true);
    expect(res?.tokenPatch).toMatchObject({ width: 2, height: 2, depth: 2, actorLink: false });

    const spawnFull = PF2E_TOKEN_SYNC_PROVIDER.getMultiTokenSpawn!(full);
    expect(spawnFull?.count).toBe(4);
    expect(spawnFull?.offsets).toEqual([
      [1, 0],
      [0, 1],
      [1, 1],
    ]);
    expect(spawnFull?.forceUnlinked).toBe(true);
    expect(spawnFull?.buildFlags?.({ id: 'grp-1', linked: false })).toEqual({
      pf2e: { troop: { id: 'grp-1', linked: false } },
    });

    // At 2/3 threshold (140/210 HP) -> 3 segments; at 1/3 threshold (70/210 HP) -> 2 segments
    expect(PF2E_TOKEN_SYNC_PROVIDER.getMultiTokenSpawn!(makeChorus(140))?.count).toBe(3);
    expect(PF2E_TOKEN_SYNC_PROVIDER.getMultiTokenSpawn!(makeChorus(70))?.count).toBe(2);

    // Non-troop NPCs and troops with max HP < 3 do not spawn multiple segments
    const goblin = preparePf2eActor(
      createPf2eActor('npc', 'Goblin', { attributes: { hp: { value: 6, max: 6 } } }),
    );
    expect(PF2E_TOKEN_SYNC_PROVIDER.getMultiTokenSpawn!(goblin)).toBeNull();
    expect(PF2E_TOKEN_SYNC_PROVIDER.getMultiTokenSpawn!(makeChorus(2, 2))).toBeNull();
  });
});
