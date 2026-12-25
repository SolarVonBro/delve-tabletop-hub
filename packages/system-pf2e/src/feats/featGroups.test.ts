import { describe, expect, it } from 'vitest';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { preparePf2eActor } from '../actors/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import {
  NO_FEAT_SETTINGS,
  buildFeatGroups,
  placeFeat,
  readFeatSettings,
  readFeatTarget,
  type FeatGroupId,
  type FeatNode,
  type FeatSettings,
} from './index.js';

type Raw = Record<string, unknown>;

const LISTS = { ancestryFeatLevels: [1, 5], generalFeatLevels: [3], skillFeatLevels: [2] };
const cls = (slug: string, classFeatLevels: number[]): ItemDocument =>
  createPf2eItem('class', slug, { slug, classFeatLevels, ...LISTS });
const feat = (name: string, category: string, system: Raw = {}, pf2e: Raw = {}): ItemDocument => ({
  ...createPf2eItem('feat', name, { category, ...system }),
  id: name,
  flags: { pf2e },
});
const hero = (items: ItemDocument[], level = 5, flags: Raw = {}): ActorDocument =>
  preparePf2eActor({
    ...createPf2eActor('character', 'Hero', { details: { level } }, items),
    flags,
  });
const settings = (more: Partial<FeatSettings> = {}): FeatSettings => ({
  ...NO_FEAT_SETTINGS,
  ...more,
});

const names = (node: FeatNode | null): unknown =>
  node && (node.children.length > 0 ? [node.feat.name, node.children.map(names)] : node.feat.name);
/** `[slot, feat]` of every row of a group. */
const rows = (actor: ActorDocument, id: FeatGroupId, more?: Partial<FeatSettings>): unknown[] =>
  (buildFeatGroups(actor, settings(more)).find((it) => it.id === id)?.rows ?? []).map((row) => [
    row.slotId,
    names(row.node),
  ]);

describe('groups of feats', () => {
  it('go in the order of the sheet, the optional ones by the settings', () => {
    const ids = (more?: Partial<FeatSettings>): string[] =>
      buildFeatGroups(hero([]), settings(more)).map((it) => it.id);
    const [features, own] = [
      ['ancestryfeature', 'classfeature'],
      ['ancestry', 'class'],
    ];
    expect(ids()).toEqual([...features, ...own, 'skill', 'general', 'bonus']);
    expect(ids({ freeArchetype: true, mythic: 'enabled', campaignFeats: true })).toEqual([
      ...features,
      ...own,
      'archetype',
      'skill',
      'general',
      'mythic',
      'campaign',
      'bonus',
    ]);
  });

  it('put a feat into its slot, or else among the bonus ones', () => {
    const actor = hero([
      cls('fighter', [1, 2]),
      feat('By slot', 'class', { location: 'class-1' }),
      feat('Same slot', 'class', { location: 'class-1' }),
      feat('No place', 'skill'),
      feat('Feature', 'classfeature', { level: 3 }),
      feat('Earlier', 'classfeature', { level: 1 }),
      feat('Boon', 'deityboon'),
    ]);
    expect(rows(actor, 'class')).toEqual([
      ['class-1', 'By slot'],
      ['class-2', null],
    ]);
    expect(rows(actor, 'bonus')).toEqual([
      [null, 'Same slot'],
      [null, 'No place'],
    ]);
    expect(rows(actor, 'classfeature')).toEqual([
      [null, 'Earlier'],
      [null, 'Feature'],
    ]);
  });

  it('list a granted feat under the one that gave it, unless it has a place of its own', () => {
    const gives = (id: string, more: Raw = {}): Raw => ({ itemGrants: { given: { id, ...more } } });
    const by = (id: string): Raw => ({ grantedBy: { id } });
    const actor = hero([
      feat('Parent', 'class', {}, gives('Child')),
      feat('Child', 'skill', {}, { ...by('Parent'), ...gives('Grandchild') }),
      feat('Grandchild', 'skill', {}, by('Child')),
      feat('Giver', 'class', {}, gives('Moved')),
      feat('Moved', 'skill', { location: 'skill-2' }, by('Giver')),
      feat('Quiet', 'class', {}, gives('Apart', { nested: false })),
      feat('Apart', 'skill', {}, by('Quiet')),
      cls('fighter', [1]),
    ]);
    expect(rows(actor, 'bonus')).toEqual([
      [null, ['Parent', [['Child', ['Grandchild']]]]],
      [null, 'Giver'],
      [null, 'Quiet'],
      [null, 'Apart'],
    ]);
    expect(rows(actor, 'skill')).toEqual([['skill-2', 'Moved']]);
  });

  it('keep a slot for the feat of the background', () => {
    const background = createPf2eItem('background', 'Farmhand', {
      items: [{ uuid: 'x', name: 'x', level: 1 }],
    });
    const actor = hero([
      background,
      cls('fighter', [1]),
      feat('Assurance', 'skill', { location: background.id }),
    ]);
    expect(rows(actor, 'skill')).toEqual([
      [background.id, 'Assurance'],
      ['skill-2', null],
    ]);
  });

  it('have the slots of both classes, and those of Ancestry Paragon', () => {
    const actor = hero([cls('fighter', [1, 2]), cls('wizard', [2])]);
    const { rows: found } = buildFeatGroups(actor, settings({ dualClass: true })).find(
      (it) => it.id === 'class',
    )!;
    expect(found.map((row) => [row.slotId, row.className, row.filter?.traits?.[0]])).toEqual([
      ['class-1', 'fighter', 'fighter'],
      ['class-2', 'fighter', 'fighter'],
      ['class-2-1', 'wizard', 'wizard'],
    ]);
    expect(rows(actor, 'class').map((row) => (row as string[])[0])).toEqual(['class-1', 'class-2']);
    expect(
      rows(actor, 'ancestry', { ancestryParagon: true }).map((row) => (row as string[])[0]),
    ).toEqual(['ancestry-1', 'ancestry-1-1', 'ancestry-3', 'ancestry-5']);
    // Without a class there is nothing to fill
    expect(rows(hero([]), 'ancestry', { ancestryParagon: true })).toEqual([]);
  });

  it('offer dedications until the character has one', () => {
    const traitsOf = (items: ItemDocument[]) =>
      buildFeatGroups(hero(items), settings({ freeArchetype: true })).find(
        (it) => it.id === 'archetype',
      )!.filter.traits;
    expect(traitsOf([])).toEqual(['dedication']);
    const dedication = feat('Dedication', 'class', { traits: { value: ['dedication'] } });
    expect(traitsOf([dedication])).toEqual(['archetype']);
  });
});

describe('mythic feats', () => {
  const calling = feat('Calling', 'calling', { location: 'mythic-calling' });
  const slots = (items: ItemDocument[], mythic: FeatSettings['mythic'], flags: Raw = {}) =>
    rows(hero(items, 12, flags), 'mythic', { mythic }).map((row) => (row as string[])[0]);

  it('begin with a calling', () => {
    expect(slots([], 'enabled')).toEqual(['mythic-calling']);
    expect(slots([calling], 'enabled')).toEqual([
      'mythic-calling',
      ...[2, 4, 6, 8, 10, 12].map((level) => `mythic-${level}`),
    ]);
  });

  it('open by the tier in the variant with tiers', () => {
    expect(slots([calling], 'variant-tiers')).toEqual(['mythic-calling']);
    const flags = { pf2e: { featLimits: { mythic: 2 } } };
    expect(slots([calling], 'variant-tiers', flags)).toEqual([
      'mythic-calling',
      'mythic-2',
      'mythic-4',
    ]);
  });

  it('are off unless the setting has a known value', () => {
    expect(readFeatSettings((key) => (key === 'mythic' ? 'nonsense' : true)).mythic).toBe(
      'disabled',
    );
    expect(readFeatSettings(undefined)).toEqual(NO_FEAT_SETTINGS);
  });
});

describe('putting a feat into a place', () => {
  const fighter = cls('fighter', [1, 2]);
  const place = (items: ItemDocument[], dropped: ItemDocument, target: string | null) =>
    placeFeat(hero([fighter, ...items]), settings(), dropped, readFeatTarget(target));

  it('fills the slot, and moves out the feat that was there', () => {
    const old = feat('Old', 'class', { location: 'class-2' });
    expect(place([old], feat('New', 'class'), 'class/class-2')).toEqual({
      kind: 'put',
      groupId: 'class',
      location: 'class-2',
      levelTaken: 2,
      displaced: ['Old'],
    });
    expect(place([old], old, 'class/class-2')).toEqual({ kind: 'none' });
  });

  it('refuses a feat of another category', () => {
    const refused = { kind: 'refused', groupId: 'class' };
    // It would fit both the skill and the general slots
    expect(place([], feat('Skill', 'skill'), 'class/class-1')).toEqual(refused);
    const general = feat('General', 'general', { location: 'general-3' });
    expect(place([general], feat('Skill', 'skill'), 'class/class-1')).toMatchObject({
      kind: 'put',
      location: 'skill-2',
    });
  });

  it('makes it a bonus feat when nothing else fits, or when it is dropped there', () => {
    expect(place([], feat('General', 'general'), 'bonus')).toMatchObject({
      groupId: 'bonus',
      location: null,
      levelTaken: 5,
    });
    const own = feat('Own', 'class', { location: 'class-1', levelTaken: 1 });
    expect(place([own], own, 'bonus')).toMatchObject({ location: null, levelTaken: 1 });
  });
});
