import { describe, expect, it } from 'vitest';
import { HotbarManager } from '@delve/shared';
import type { TokenHudDrawerGroup, TokenHudDrawerItem } from '@delve/sdk';
import { dragPayloadToHotbarBinding, hudDragPayload, type DelveDragPayload } from './dragDrop';
import { loadHotbar, saveHotbar } from './hotbarStorage';
import { WORLDS_KEPT } from './hudSettings';
import {
  drawerChipSource,
  drawerItemSource,
  isDraggableChip,
  resolveShortcut,
  withHudCard,
  type HudShortcutSource,
} from './hudShortcuts';

const LABELS = { strike: 'Strike', damage: 'Damage', crit: 'Crit' };
const divert: TokenHudDrawerItem = {
  id: 'divert',
  label: 'Create a Diversion',
  variantChips: [
    { id: 'gesture', label: 'Gesture', actionId: 'use:gesture', alternateActionId: 'ask:gesture' },
  ],
};
const grapple: TokenHudDrawerItem = {
  id: 'grapple',
  label: 'Grapple',
  subtitle: 'Athletics',
  variantChips: [{ id: 'm0', label: '+7', actionId: 'use:grapple:0', tone: 'attack' }],
};
const sword: TokenHudDrawerItem = { id: 'strike-1', label: 'Sword', kind: 'strike', itemId: 'i1' };
const swordItem: TokenHudDrawerItem = { id: 'item-1', label: 'Sword', kind: 'item', itemId: 'i1' };
const drawers: TokenHudDrawerGroup[] = [
  {
    id: 'actions',
    label: 'Actions',
    icon: 'swords',
    sections: [{ title: 'All', items: [sword, divert, grapple] }],
  },
  { id: 'items', label: 'Items', icon: 'box', sections: [{ title: 'All', items: [swordItem] }] },
];
const view = (source: HudShortcutSource) => resolveShortcut(0, source, drawers, [], LABELS);

describe('cards of the HUD menus in slots', () => {
  it('runs exactly the dragged variant and names its action', () => {
    const chip = divert.variantChips![0]!;
    expect(view(drawerChipSource(divert, chip))).toMatchObject({
      title: 'Gesture',
      subtitle: 'Create a Diversion',
      use: { type: 'action', actionId: 'use:gesture' },
      alt: { type: 'action', actionId: 'ask:gesture' },
    });
    expect(
      view({ ...drawerItemSource(divert), variant: { id: 'gone', label: 'x' } }).use,
    ).toBeNull();
    expect(isDraggableChip(grapple, grapple.variantChips![0]!)).toBe(false);
  });

  it('keeps the statistic and DC of Action Variants and still asks for the penalty', () => {
    const base = drawerItemSource(grapple);
    const plain = view({ ...base, override: { actionId: 'use:grapple?dc=20', note: 'DC 20' } });
    expect(plain).toMatchObject({
      subtitle: 'DC 20',
      use: { type: 'action', actionId: 'use:grapple?dc=20' },
    });
    const attack = view({ ...base, override: { actionId: 'use:grapple?x=1', map: [0, -4, -8] } });
    expect(attack.use?.type === 'radial' && attack.use.sections[0]!.options).toEqual([
      expect.objectContaining({
        label: 'Grapple',
        run: { type: 'action', actionId: 'use:grapple?x=1&map=0' },
      }),
      expect.objectContaining({ label: '\u22124' }),
      expect.objectContaining({ label: '\u22128' }),
    ]);
  });

  it('finds the card of an item dragged out of the sheet', () => {
    const drag: DelveDragPayload = {
      kind: 'SystemAction',
      id: 'pf2e-strike-i1',
      name: 'Sword',
      actorId: 'a1',
      itemId: 'i1',
      actionKind: 'strike',
    };
    expect(withHudCard(drag, drawers)?.hud?.ref).toBe('strike-1');
    expect(withHudCard({ ...drag, actionKind: 'item' }, drawers)?.hud?.ref).toBe('item-1');
    // Toggles and blasts have no item of their own: the sheet names their card
    const blast = { ...drag, id: 'grapple', itemId: undefined, actionKind: undefined };
    expect(withHudCard(blast, drawers)?.hud?.ref).toBe('grapple');
    const item: DelveDragPayload = { kind: 'Item', id: 'i1', name: 'Sword', actorId: 'a1' };
    expect(withHudCard(item, drawers)?.hud?.ref).toBe('item-1');
    expect(withHudCard({ ...item, id: 'other' }, drawers)?.hud).toBeUndefined();
    expect(withHudCard({ ...item, actorId: undefined }, drawers)?.hud).toBeUndefined();
  });
});

describe('hotbar', () => {
  it('stores a card with its creature, a condition by slug and an effect by document', () => {
    const drag = hudDragPayload(
      drawerItemSource(grapple),
      { actorId: 'a1', tokenId: 't1' },
      grapple,
    );
    expect(dragPayloadToHotbarBinding(drag)).toEqual({
      kind: 'hud',
      targetId: 'grapple',
      label: 'Grapple',
      img: undefined,
      actorId: 'a1',
      tokenId: 't1',
      subtitle: 'Athletics',
      hud: drawerItemSource(grapple),
    });
    expect(dragPayloadToHotbarBinding({ ...drag, actorId: undefined })).toBeNull();
    expect(
      dragPayloadToHotbarBinding({ kind: 'Condition', id: 'x', slug: 'prone', name: 'Prone' }),
    ).toMatchObject({ kind: 'condition', targetId: 'prone' });
    const entry = {
      kind: 'CompendiumEntry',
      id: 'fvtt-1',
      name: 'Bless',
      itemType: 'effect',
    } as const;
    expect(dragPayloadToHotbarBinding(entry)).toMatchObject({ kind: 'effect', targetId: 'fvtt-1' });
    expect(dragPayloadToHotbarBinding({ ...entry, itemType: 'weapon' })?.kind).toBe('item');
  });

  it('swaps slots, and a slot dropped on itself stays', () => {
    const bar = new HotbarManager();
    bar.bindSlot(1, { kind: 'macro', targetId: 'm', label: 'M' });
    bar.moveSlot(1, 1);
    expect(bar.getSlot(1)?.targetId).toBe('m');
    bar.moveSlot(1, 12);
    expect([bar.getSlot(1), bar.getSlot(12)?.targetId]).toEqual([null, 'm']);
  });

  it('comes back after a reload, apart for every world and role', () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
    };
    const bar = new HotbarManager();
    bar.bindSlot(3, {
      kind: 'hud',
      targetId: 'grapple',
      label: 'G',
      hud: drawerItemSource(grapple),
    });
    saveHotbar('gm:w1', { page: 2, locked: true, slots: bar.getBindings() }, storage);
    saveHotbar('player:w1', { page: 1, locked: false, slots: [] }, storage);

    const stored = loadHotbar('gm:w1', storage);
    expect(stored).toMatchObject({ page: 2, locked: true });
    const next = new HotbarManager();
    next.load(stored.slots, stored.page);
    expect([next.getPage(), next.getBindings()]).toEqual([2, bar.getBindings()]);
    expect(loadHotbar('player:w1', storage).slots).toEqual([]);

    // The world used last stays, the ones forgotten long ago drop out
    for (let i = 0; i < WORLDS_KEPT - 1; i++)
      saveHotbar(`gm:trial-${i}`, { page: 1, locked: false, slots: [] }, storage);
    expect(loadHotbar('gm:w1', storage).page).toBe(1);
    saveHotbar('gm:w1', { page: 3, locked: false, slots: [] }, storage);
    saveHotbar('gm:trial-new', { page: 1, locked: false, slots: [] }, storage);
    expect(loadHotbar('gm:w1', storage).page).toBe(3);
    expect(Object.keys(JSON.parse(data.get('delve.hotbar.v1')!))).toHaveLength(WORLDS_KEPT);

    data.set('delve.hotbar.v1', '{"gm:w1":{"page":"x","slots":[null,{"slot":1}]}}');
    expect(loadHotbar('gm:w1', storage)).toEqual({ page: 1, locked: false, slots: [] });
    data.set('delve.hotbar.v1', 'broken');
    expect(loadHotbar('gm:w1', storage).slots).toEqual([]);
  });
});
