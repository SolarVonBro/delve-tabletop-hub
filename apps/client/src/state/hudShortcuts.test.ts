import { describe, expect, it } from 'vitest';
import type { ActorDocument } from '@delve/shared';
import type { TokenHudDrawerGroup, TokenHudDrawerItem } from '@delve/sdk';
import {
  drawerItemSource,
  generateFillShortcuts,
  hudShortcutCount,
  hudShortcutFlags,
  putShortcut,
  readHudShortcuts,
  resolveShortcut,
  swapShortcuts,
  type HudShortcutSource,
} from './hudShortcuts';
import { readPoolInput } from './poolInput';

const LABELS = { strike: 'Strike', damage: 'Damage', crit: 'Crit' };
const src = (ref: string): HudShortcutSource => ({ type: 'item', ref, name: ref, img: null });
const group = (
  id: TokenHudDrawerGroup['id'],
  items: TokenHudDrawerItem[],
): TokenHudDrawerGroup => ({
  id,
  label: id,
  icon: 'box',
  sections: [{ title: id, items }],
});
const view = (ref: string, items: TokenHudDrawerItem[]) =>
  resolveShortcut(0, src(ref), [group('actions', items)], [], LABELS);

describe('hudShortcuts slots', () => {
  it('swaps with a filled slot, moves to an empty one and drops empty tails', () => {
    const slots = [src('a'), src('b')];
    expect(swapShortcuts(slots, 0, 1).map((s) => s?.ref)).toEqual(['b', 'a']);
    expect(swapShortcuts(slots, 1, 3).map((s) => s?.ref)).toEqual(['a', undefined, undefined, 'b']);
    expect(putShortcut(slots, 1, null)).toHaveLength(1);
    expect(swapShortcuts(slots, 5, 0)).toBe(slots);
  });

  it('keeps the sets of every user apart and ignores damaged data', () => {
    const actor = { flags: { delve: { hudSpeed: 'fly' } } } as unknown as ActorDocument;
    const mine = { ...actor, flags: hudShortcutFlags(actor, 'u1', { 1: [src('a')] }) };
    const both = { ...mine, flags: hudShortcutFlags(mine, 'u2', { 2: [src('b')] }) };
    expect(readHudShortcuts(both, 'u1')).toEqual({ 1: [src('a')] });
    expect(readHudShortcuts(both, 'u2')).toEqual({ 2: [src('b')] });
    expect(both.flags.delve?.hudSpeed).toBe('fly');
    const broken = {
      flags: { delve: { hudShortcuts: { u1: { 1: [{ ref: 5 }, src('a')], 2: 'x' } } } },
    };
    expect(readHudShortcuts(broken as unknown as ActorDocument, 'u1')).toEqual({
      1: [null, src('a')],
    });
  });

  it('picks the number of slots by width, within 10..36', () => {
    expect(hudShortcutCount(0, 551, 48, 250)).toBe(12);
    expect(hudShortcutCount(0, 1105, 48, 250)).toBe(34);
    expect(hudShortcutCount(0, 200, 48, 250)).toBe(10);
    expect(hudShortcutCount(36, 551, 48, 250)).toBe(22);
    expect(hudShortcutCount(15, 1105, 48, 250)).toBe(14);
  });
});

describe('hudShortcuts live view', () => {
  const strike: TokenHudDrawerItem = {
    id: 'strike-1',
    label: 'Sword',
    kind: 'strike',
    damageFormula: '1d8',
    mapButtons: [
      { label: '+7', formula: '1d20+7' },
      { label: '+2', formula: '1d20+2', actionId: 'strike-attack:1:1' },
    ],
    chipRows: [
      { id: 'usage', chips: [{ id: 'reload', label: 'Reload', actionId: 'reload-weapon:1' }] },
    ],
  };

  it('puts the other usages of the weapon in circles of their own', () => {
    const attack = {
      id: 'thrown-m0',
      label: '+5',
      actionId: 'strike-attack:1:0:thrown',
      tone: 'attack',
    };
    const hurt = {
      id: 'thrown-damage',
      label: '1d6',
      actionId: 'strike-damage:1:normal:thrown',
      tone: 'damage',
    };
    const chipRows = [{ id: 'thrown', label: 'Thrown, 20 ft', chips: [attack, hurt] }];
    const { use } = view('strike-1', [{ ...strike, chipRows } as TokenHudDrawerItem]);
    if (use?.type !== 'radial') throw new Error('radial expected');
    expect(use.sections.map((s) => [s.title, s.options.map((o) => o.label)])).toEqual([
      ['Sword', ['Strike +7', '+2']],
      ['Thrown, 20 ft', ['+5']],
    ]);
  });

  it('opens the radial menu with the attack penalties and reload', () => {
    const v = view('strike-1', [strike]);
    expect(v.corner).toEqual({ value: '+7', kind: 'attack' });
    if (v.use?.type !== 'radial') throw new Error('radial expected');
    expect(v.use.sections[0]!.options.map((o) => o.label)).toEqual(['Strike +7', '+2', 'Reload']);
    expect(v.use.sections[0]!.options[1]!.run).toEqual({
      type: 'action',
      actionId: 'strike-attack:1:1',
    });
    expect(v.altKind).toBe('attack');
  });

  it('draws a weapon that is not in hand', () => {
    const v = view('strike-1', [
      {
        id: 'strike-1',
        label: 'Sword',
        kind: 'strike',
        chipRows: [
          {
            id: 'usage',
            chips: [{ id: 'carry-held', label: 'Draw', actionId: 'set-carry:1:held' }],
          },
        ],
      },
    ]);
    expect(v.use).toEqual({ type: 'action', actionId: 'set-carry:1:held' });
  });

  it('uses any unspent copy of a prepared spell and counts them', () => {
    const slot = (n: number, spent: boolean): TokenHudDrawerItem => ({
      id: `spell-x-e-3-s${n}`,
      label: 'Fireball',
      kind: 'spell',
      rank: 3,
      inactive: spent,
      controls: [
        { id: 'cast', label: 'Cast', icon: 'play', actionId: `cast:${n}`, disabled: spent },
      ],
    });
    const v = view('spell-x-e-3-s0', [slot(0, true), slot(1, false)]);
    expect(v.use).toEqual({ type: 'action', actionId: 'cast:1' });
    expect(v.uses).toEqual({ value: 1, max: 2 });
    expect(v.corner?.value).toBe('III');
    expect(view('spell-x-e-3-s0', [slot(0, true)]).reason).toBe('expended');
  });

  it('shows a lost item as inactive and a toggle with its options', () => {
    expect(view('gone', [strike])).toMatchObject({ inactive: true, reason: 'match', use: null });
    const v = view('roll-option-a', [
      {
        id: 'roll-option-a',
        label: 'Rage',
        kind: 'toggle',
        toggleActive: true,
        actionId: 'toggle-roll-option:a',
        selects: [
          {
            id: 'suboption',
            label: 'Rage',
            selected: 'x',
            options: [
              { value: 'x', label: 'X' },
              { value: 'y', label: 'Y' },
            ],
            actionPrefix: 'set-suboption:a=',
          },
        ],
      },
    ]);
    expect(v.checked).toBe(true);
    expect(v.altKind).toBe('options');
  });

  it('fills NPC slots with strikes, actions, consumables and spells but no rituals', () => {
    const card = (id: string, extra: Partial<TokenHudDrawerItem>): TokenHudDrawerItem => ({
      id,
      label: id,
      ...extra,
    });
    const drawers = [
      group('actions', [
        card('passive', { kind: 'action', actionGlyph: 'P' }),
        card('act', { kind: 'action', actionGlyph: '2' }),
        strike,
      ]),
      group('spells', [
        card('ritual', { kind: 'spell' }),
        card('spell', { kind: 'spell', rank: 1 }),
      ]),
    ];
    expect(generateFillShortcuts(drawers, 10).map((s) => s.ref)).toEqual([
      'strike-1',
      'act',
      'spell',
    ]);
    expect(generateFillShortcuts(drawers, 1)).toEqual([drawerItemSource(strike)]);
  });
});

describe('readPoolInput', () => {
  it('reads absolute and relative values and ignores the rest', () => {
    expect(readPoolInput('+3', 5)).toBe(8);
    expect(readPoolInput('-9', 5)).toBe(0);
    expect(readPoolInput('=4', 5)).toBe(4);
    expect(readPoolInput('5', 5)).toBeNull();
    expect(readPoolInput('abc', 5)).toBeNull();
    expect(readPoolInput(' ', 5)).toBeNull();
  });
});
