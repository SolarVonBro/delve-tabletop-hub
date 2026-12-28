// @vitest-environment happy-dom
import { flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { pushToast } from '@delve/ui';
import { createPf2eActor, createPf2eItem } from '../../schemas/index.js';
import { drop, fromPack, open, openTab, pick, type Bench, type Raw } from './itemSheet.testkit.js';

vi.mock('@delve/ui', async (original) => ({
  ...(await original<object>()),
  pushToast: vi.fn(),
}));
beforeEach(() => vi.mocked(pushToast).mockClear());

const at = (id: string): string => `[data-testid="${id}"]`;
const has = ({ wrapper }: Bench, id: string): boolean => wrapper.find(at(id)).exists();
const make = (type: string, system: Raw = {}, id = 'own'): ItemDocument =>
  createPf2eItem(type as 'effect', 'Thing', system, { id });
const owned = (item: ItemDocument): ActorDocument =>
  createPf2eActor('character', 'Mira', {}, [item]) as ActorDocument;
const press = async ({ wrapper }: Bench, id: string): Promise<void> => {
  await wrapper.get(at(id)).trigger('click');
  await flushPromises();
};
const type = async ({ wrapper }: Bench, selector: string, value: string): Promise<void> => {
  const field = wrapper.get(selector);
  const input = field.element.tagName === 'INPUT' ? field : field.get('input');
  await input.setValue(value);
  await input.trigger('change');
  await input.trigger('blur');
  await flushPromises();
};

describe('badge of an effect', () => {
  it('is added, counts within its limits and is taken off', async () => {
    const bench = open(make('effect'));
    await press(bench, 'pf2e-item-badge-add');
    expect(bench.system().badge).toMatchObject({ type: 'counter', value: 1 });
    await type(bench, at('pf2e-item-badge-max'), '3');
    await type(bench, at('pf2e-item-badge-value'), '9');
    expect(bench.system().badge).toMatchObject({ value: 3, max: 3 });
    await press(bench, 'pf2e-item-badge-remove');
    expect(bench.system().badge).toBeNull();
    expect(has(bench, 'pf2e-item-badge-add')).toBe(true);
  });

  it('may have a word for every value', async () => {
    const bench = open(make('effect', { badge: { type: 'counter', value: 1 } }));
    await press(bench, 'pf2e-item-badge-label-first');
    await press(bench, 'pf2e-item-badge-label-add');
    const labels = (bench.system().badge as { labels: string[] }).labels;
    expect(labels).toHaveLength(bench.wrapper.findAll(at('pf2e-item-badge-label')).length);
    expect(labels.length).toBeGreaterThan(1);
    expect(has(bench, 'pf2e-item-badge-loop')).toBe(true);
  });

  it('is only read by those who may not change the item', () => {
    const bench = open(make('effect', { badge: { type: 'counter', value: 2 } }), {
      isLimited: true,
    });
    expect(has(bench, 'pf2e-item-badge-remove')).toBe(false);
  });
});

describe('sheet of an affliction', () => {
  const UUID = 'Compendium.pf2e.feat-effects.Item.e1';
  const stage = (more: Raw = {}): Raw => ({
    damage: [],
    conditions: [],
    effects: [],
    duration: { value: 1, unit: 'rounds' },
    ...more,
  });
  const venom = (stages: Raw[] = [stage()], more: Raw = {}): ItemDocument =>
    make('affliction', {
      traits: { value: ['poison'], rarity: 'common' },
      save: { type: 'fortitude', value: 17 },
      stages,
      ...more,
    });
  const stagesOf = (bench: Bench): Raw[] => bench.system().stages as Raw[];
  const details = async (
    item: ItemDocument,
    more: Parameters<typeof open>[1] = {},
  ): Promise<Bench> => {
    const bench = open(item, more);
    await openTab(bench, 'Details');
    return bench;
  };

  it('writes the save, adds stages and removes them', async () => {
    const bench = await details(venom());
    await type(bench, at('pf2e-affliction-dc'), '21');
    expect(bench.system().save).toMatchObject({ type: 'fortitude', value: 21 });
    await press(bench, 'pf2e-add-stage-btn');
    expect(bench.wrapper.findAll(at('pf2e-affliction-stage'))).toHaveLength(2);
    await press(bench, 'pf2e-stage-remove');
    expect(stagesOf(bench)).toHaveLength(1);
  });

  it('gives a stage conditions; only a valued one has a number', async () => {
    const bench = await details(venom());
    await press(bench, 'pf2e-stage-condition-add');
    expect(stagesOf(bench)[0]!.conditions).toEqual([
      { slug: 'frightened', value: 1, linked: true },
    ]);
    await press(bench, 'pf2e-stage-condition-link');
    await pick(bench, 'pf2e-stage-condition', 'Prone');
    expect(stagesOf(bench)[0]!.conditions).toEqual([{ slug: 'prone', value: null, linked: false }]);
    await press(bench, 'pf2e-stage-condition-remove');
    expect(stagesOf(bench)[0]!.conditions).toEqual([]);
  });

  it('takes an effect by a drop on the stage, and nothing else', async () => {
    const dropped = {
      e1: fromPack(make('effect', {}, 'e1'), UUID),
      f: fromPack(make('feat', {}, 'f'), 'Compendium.x.Item.f'),
    };
    const bench = await details(venom([stage(), stage()]), { dropped });
    await drop(bench, '[data-stage="1"]', 'e1');
    expect(stagesOf(bench).map((it) => it.effects)).toEqual([[], [{ uuid: UUID }]]);
    await drop(bench, '[data-stage="1"]', 'f');
    expect(stagesOf(bench)[1]!.effects).toHaveLength(1);
    expect(pushToast).toHaveBeenCalledTimes(1);
    await press(bench, 'pf2e-stage-effect-remove');
    expect(stagesOf(bench)[1]!.effects).toEqual([]);
  });

  it('has an onset that can be added and taken off', async () => {
    const bench = open(venom());
    expect(has(bench, 'pf2e-item-onset-active')).toBe(false);
    await press(bench, 'pf2e-item-onset-add');
    expect(bench.system().onset).toEqual({ value: 1, unit: 'minutes' });
    expect(has(bench, 'pf2e-item-onset')).toBe(true);
    await press(bench, 'pf2e-item-onset-remove');
    expect(bench.system().onset ?? null).toBeNull();
  });

  it('of a creature lets one choose the stage it is at', async () => {
    const item = venom([stage(), stage()]);
    const bench = open(item, { owner: owned(item) });
    await pick(bench, 'pf2e-item-stage', 'Stage 2');
    expect(bench.system().status).toMatchObject({ stage: 2, progress: 0 });
  });
});
