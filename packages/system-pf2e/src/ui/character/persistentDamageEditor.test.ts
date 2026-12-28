// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { ref, type Component } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext, SheetRollRequest } from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import { preparePf2eActor } from '../../actors/index.js';
import { createPf2eActor } from '../../schemas/index.js';
import { pf2eUiMessagesEn } from '../i18n/pf2eUiMessages.js';
import Pf2ePersistentDamageEditor from './Pf2ePersistentDamageEditor.vue';

const entry = (id: string, formula: string, damageType: string, dc = 15) => ({
  id,
  formula,
  damageType,
  dc,
});
type Entry = ReturnType<typeof entry>;

let wrapper: VueWrapper | null = null;
afterEach(() => wrapper?.unmount());

async function open(list: Entry[], { editable = true, arg = '' } = {}) {
  let doc = createPf2eActor('character', 'Mira', {
    persistentDamage: list,
    conditions: list.length > 0 ? { 'persistent-damage': true } : {},
  } as never) as ActorDocument;
  const revision = ref(0);
  const rolls: SheetRollRequest[] = [];
  const ctx = {
    getDocument: () => preparePf2eActor(doc),
    getRawDocument: () => doc,
    revision,
    editable,
    isGm: true,
    permission: editable ? 3 : 2,
    locale: ref('en'),
    updateDocument: (patch: Partial<ActorDocument>) => {
      doc = { ...doc, ...patch };
      revision.value += 1;
    },
    roll: (request: SheetRollRequest) => rolls.push(request),
  } as unknown as SheetContext<ActorDocument>;
  const ui = createDelveUi();
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale('en');
  wrapper = mount(Pf2ePersistentDamageEditor as Component, {
    props: { ctx, arg },
    global: { plugins: [ui] },
    attachTo: document.body,
  });
  await flushPromises();
  const el = (id: string) => wrapper!.get(`[data-testid="pf2e-persistent-${id}"]`);
  const all = (id: string) => wrapper!.findAll(`[data-testid="pf2e-persistent-${id}"]`);
  const write = async (row: string, formula: string): Promise<void> => {
    const input = el(row).get('input');
    await input.setValue(formula);
    await input.trigger('change');
  };
  return { el, all, write, rolls, stored: () => doc.system.persistentDamage as Entry[] };
}

describe('window of persistent damage', () => {
  it('adds damage and refuses a formula that cannot be rolled', async () => {
    const { el, write, stored, all } = await open([]);
    expect(all('list')).toHaveLength(0);
    await write('new', 'lots');
    await el('add').trigger('click');
    expect(wrapper!.get('[role="alert"]').text()).not.toBe('');
    expect(stored()).toEqual([]);
    await write('new', '2d6');
    await el('add').trigger('click');
    expect(stored()).toMatchObject([{ formula: '2d6', dc: 15 }]);
    expect(all('row')).toHaveLength(1);
  });

  it('changes a formula once it is whole and takes damage off', async () => {
    const { el, write, stored, all } = await open([
      entry('a', '1d6', 'fire'),
      entry('b', '1d4', 'acid'),
    ]);
    await write('row', '1d');
    expect(stored()[0]!.formula).toBe('1d6');
    await write('row', '3d6');
    expect(stored()[0]!.formula).toBe('3d6');
    await el('remove').trigger('click');
    expect(stored().map(({ id }) => id)).toEqual(['b']);
    expect(all('row')).toHaveLength(1);
  });

  it('rolls the worst damage of each type and stands at the asked row', async () => {
    const list = [entry('a', '1d4', 'fire'), entry('b', '2d6', 'fire'), entry('c', '1', 'acid')];
    const { el, all, rolls } = await open(list, { arg: 'c' });
    const [covered] = all('row');
    expect(covered!.classes()).toContain('covered');
    expect(document.activeElement?.closest<HTMLElement>('[data-id]')?.dataset.id).toBe('c');
    await el('roll').trigger('click');
    expect(rolls).toHaveLength(2);
  });

  it('is only read by an observer', async () => {
    const { all } = await open([entry('a', '1d4', 'fire')], { editable: false });
    expect([all('new'), all('remove')].flat()).toHaveLength(0);
    expect(all('row')).toHaveLength(1);
  });
});
