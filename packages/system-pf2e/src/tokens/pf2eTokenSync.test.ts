import { createDocument, type ActorDocument, type TokenDocument } from '@delve/shared';
import { describe, expect, it } from 'vitest';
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
});
