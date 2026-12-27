// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { DuiEnrichedText } from '../index';

const MIME = 'application/x-delve-drag';

let wrapper: VueWrapper | null = null;
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

function fakeDataTransfer() {
  const data = new Map<string, string>();
  return {
    data,
    setData: vi.fn((type: string, value: string) => {
      data.set(type, value);
    }),
    getData: (type: string) => data.get(type) ?? '',
    effectAllowed: '',
  };
}

function mountEnriched(content: string) {
  wrapper = mount(DuiEnrichedText, { props: { content } });
  return wrapper;
}

function dragLink(w: VueWrapper, selector = 'a.delve-uuid-link') {
  const dt = fakeDataTransfer();
  const el = w.get(selector);
  const triggered = el.trigger('dragstart', { dataTransfer: dt });
  // The handler writes the payload synchronously, before any microtask.
  const called = dt.setData.mock.calls.length;
  const raw = dt.data.get(MIME) ?? '';
  return { dt, triggered, called, raw, payload: raw ? JSON.parse(raw) : null };
}

describe('DuiEnrichedText UUID link drag payload', () => {
  it('keeps the full Foundry id UUID without an fvtt- prefix and writes synchronously', async () => {
    const w = mountEnriched(
      '@UUID[Compendium.pf2e.spells-srd.Item.abcdefghijklmnop]{Fireball}',
    );
    const { dt, triggered, called, payload } = dragLink(w);
    expect(called).toBeGreaterThanOrEqual(2);
    expect(payload).toEqual({
      kind: 'CompendiumUuid',
      uuid: 'Compendium.pf2e.spells-srd.Item.abcdefghijklmnop',
      name: 'Fireball',
    });
    expect(payload.id).toBeUndefined();
    expect(payload.documentType).toBeUndefined();
    expect(dt.data.get(MIME)).toBe(dt.data.get('text/plain'));
    expect(dt.effectAllowed).toBe('copy');
    await triggered;
  });

  it('keeps a name-based UUID with spaces, a dotted name, a missing documentType and a custom label', async () => {
    const cases: Array<[string, string]> = [
      ['Compendium.pf2e.feats-srd.Item.Shield Block', 'Блок щитом'],
      ['Compendium.pf2e.feats-srd.Item.Effect: Walking. The Paths', 'Пути'],
      ['Compendium.pf2e.equipment-srd.Weapon.Longsword', 'Длинный меч'],
      ['Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL', 'Испуг 2'],
      ['Compendium.pf2e.other-pack.Item.abcdefghijklmnop', 'Коллизия'],
      ['slug:feat:shield-block', 'Блок щитом'],
    ];
    for (const [uuid, label] of cases) {
      unmountCurrent();
      const w = mountEnriched(`@UUID[${uuid}]{${label}}`);
      const { payload, dt, triggered } = dragLink(w);
      expect(payload.kind).toBe('CompendiumUuid');
      expect(payload.uuid).toBe(uuid);
      expect(payload.name).toBe(label);
      expect(JSON.parse(dt.data.get('text/plain')!).uuid).toBe(uuid);
      await triggered;
    }
  });

  it('keeps the numeric condition value from the existing label rule without turning the link into a Condition payload', async () => {
    const w = mountEnriched(
      '@UUID[Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL]{Frightened 2}',
    );
    const { payload, triggered } = dragLink(w);
    expect(payload).toEqual({
      kind: 'CompendiumUuid',
      uuid: 'Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL',
      name: 'Frightened 2',
      conditionValue: 2,
    });
    await triggered;
  });

  it('writes no condition value for a condition without a number', async () => {
    const w = mountEnriched(
      '@UUID[Compendium.pf2e.conditionitems.Item.j91X7x0XSomq8d60]{Prone}',
    );
    const { payload, triggered } = dragLink(w);
    expect(payload).toEqual({
      kind: 'CompendiumUuid',
      uuid: 'Compendium.pf2e.conditionitems.Item.j91X7x0XSomq8d60',
      name: 'Prone',
    });
    await triggered;
  });

  it('keeps world Item, Actor, Journal, Scene, Macro and embedded Item links distinct', async () => {
    const cases: Array<[string, string, string, string]> = [
      ['Item.worldSword1', 'Item', 'worldSword1', 'Item'],
      ['Actor.hero1', 'Actor', 'hero1', 'Actor'],
      ['JournalEntry.journal1', 'JournalEntry', 'journal1', 'JournalEntry'],
      ['Scene.scene1', 'Scene', 'scene1', 'Scene'],
      ['Macro.macro1', 'Macro', 'macro1', 'Macro'],
      ['Actor.hero1.Item.sword1', 'EmbeddedItem', 'sword1', 'Item'],
      ['Token.token1.Item.sword1', 'EmbeddedItem', 'sword1', 'Item'],
    ];
    for (const [uuid, kind, id, documentType] of cases) {
      unmountCurrent();
      const w = mountEnriched(`@UUID[${uuid}]{Label}`);
      const { payload, triggered } = dragLink(w);
      expect(payload.kind).toBe(kind);
      expect(payload.id).toBe(id);
      expect(payload.uuid).toBe(uuid);
      expect(payload.documentType).toBe(documentType);
      expect(payload.name).toBe('Label');
      await triggered;
    }
  });

  it('keeps the legacy inline condition reference as a Condition drag', async () => {
    const w = mountEnriched('@Ref[condition:frightened]{Frightened 2}');
    const { payload, triggered } = dragLink(w, '.delve-inline-ref[data-ref]');
    expect(payload).toMatchObject({
      kind: 'Condition',
      id: 'frightened',
      slug: 'frightened',
      name: 'Frightened 2',
      conditionValue: 2,
      documentType: 'Condition',
    });
    expect(payload.uuid).toBeUndefined();
    await triggered;
  });

  it('does not resolve or click anything while rendering or dragging', async () => {
    const onUuid = vi.fn();
    wrapper = mount(DuiEnrichedText, {
      props: { content: '@UUID[Compendium.pf2e.spells-srd.Item.Fireball]{Fireball}' },
      attrs: { onUuid },
    });
    expect(onUuid).not.toHaveBeenCalled();
    const { triggered } = dragLink(wrapper);
    await triggered;
    expect(onUuid).not.toHaveBeenCalled();
  });
});

function unmountCurrent(): void {
  wrapper?.unmount();
  wrapper = null;
}
