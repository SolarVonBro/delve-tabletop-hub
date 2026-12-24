// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import type { TokenHudDrawerGroup, TokenHudDrawerItem } from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import { hudSidebarMessagesEn, hudSidebarMessagesRu } from '../../i18n/hudSidebarMessages';
import TokenHudSidebar from './TokenHudSidebar.vue';

function mountDrawer(items: TokenHudDrawerItem[], extra: Partial<TokenHudDrawerGroup> = {}) {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', hudSidebarMessagesRu);
  ui.i18n.registerMessages('en', hudSidebarMessagesEn);
  return mount(TokenHudSidebar, {
    props: {
      drawer: {
        id: 'items',
        label: 'Items',
        icon: 'backpack',
        sections: [{ title: 'Gear', items }],
        ...extra,
      },
    },
    global: { plugins: [ui] },
  });
}

describe('TokenHudSidebar', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks for a second click before a destructive control is sent', async () => {
    const w = mountDrawer([
      {
        id: 'rope',
        label: 'Rope',
        controls: [
          { id: 'edit', label: 'Edit', icon: 'pencil', actionId: 'edit-item:rope' },
          { id: 'delete', label: 'Delete', icon: 'trash-2', actionId: 'delete-item:rope', confirm: true },
        ],
      },
    ]);
    const del = w.get('[data-control="delete"]');
    await del.trigger('click');
    expect(w.emitted('hud-action')).toBeUndefined();
    expect(del.classes()).toContain('armed');
    vi.advanceTimersByTime(3100);
    await w.vm.$nextTick();
    expect(del.classes()).not.toContain('armed');
    await del.trigger('click');
    await del.trigger('click');
    await w.get('[data-control="edit"]').trigger('click');
    expect(w.emitted('hud-action')).toEqual([['delete-item:rope'], ['edit-item:rope']]);
  });

  it('sends the chosen option and leaves the selection to the model', async () => {
    const w = mountDrawer([
      {
        id: 'rope',
        label: 'Rope',
        selects: [
          {
            id: 'carry',
            label: 'Carry type',
            selected: 'worn',
            options: [
              { value: 'worn', label: 'Worn' },
              { value: 'held', label: 'Held' },
            ],
            actionPrefix: 'set-carry:rope:',
          },
        ],
      },
    ]);
    const select = w.get<HTMLSelectElement>('[data-select="carry"]');
    select.element.value = 'held';
    await select.trigger('change');
    expect(w.emitted('hud-action')).toEqual([['set-carry:rope:held']]);
    expect(select.element.value).toBe('worn');
  });

  it('sends the action of a strike that spends ammunition instead of rolling it', async () => {
    const w = mountDrawer([
      {
        id: 'bow',
        label: 'Bow',
        kind: 'strike',
        formula: '1d20 + 9',
        mapButtons: [{ label: '+9', formula: '1d20 + 9', actionId: 'strike-attack:bow:0' }],
      },
      {
        id: 'sword',
        label: 'Sword',
        kind: 'strike',
        formula: '1d20 + 7',
        mapButtons: [{ label: '+7', formula: '1d20 + 7' }],
      },
    ]);
    const [bow, sword] = w.findAll('.sb-map-btn');
    await bow!.trigger('click');
    await w.get('.strike-name-btn').trigger('click');
    await sword!.trigger('click');
    expect(w.emitted('hud-action')).toEqual([['strike-attack:bow:0'], ['strike-attack:bow:0']]);
    expect(w.emitted('trigger-item')).toHaveLength(1);
  });

  it('remembers the "hide untrained" filter for the next actor', async () => {
    const items: TokenHudDrawerItem[] = [
      { id: 'a', label: 'Trained', proficient: true },
      { id: 'b', label: 'Untrained', proficient: false },
    ];
    const first = mountDrawer(items, { supportsHideUntrained: true });
    expect(first.findAll('[data-drawer-item]')).toHaveLength(2);
    await first.get('.sb-chk').setValue(true);
    expect(first.findAll('[data-drawer-item]')).toHaveLength(1);
    first.unmount();
    expect(mountDrawer(items, { supportsHideUntrained: true }).findAll('[data-drawer-item]')).toHaveLength(1);
  });
});
