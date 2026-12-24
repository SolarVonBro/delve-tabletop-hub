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
    expect(w.emitted('hud-action')).toEqual([['strike-attack:bow:0']]);
    const [text, roll] = w.emitted<[{ show?: string; formulaOverride?: string }]>('trigger-item')!;
    expect(text![0].show).toBe('window');
    expect(roll![0].formulaOverride).toBe('1d20 + 7');
  });

  it('opens the description by the name, sends it to the chat by the icon and rolls by the d20', async () => {
    const grapple: TokenHudDrawerItem = {
      id: 'grapple',
      label: 'Grapple',
      actionId: 'roll:grapple',
      describeActionId: 'describe:grapple',
      chatActionId: 'chat:grapple',
    };
    const feat: TokenHudDrawerItem = { id: 'feat', label: 'Feat', kind: 'feat', description: 'Text' };
    const w = mountDrawer([grapple, feat]);
    for (const sel of ['.card-main-btn', '.card-icon-wrap', '[data-testid="card-roll"]']) {
      await w.get(`[data-drawer-item="grapple"] ${sel}`).trigger('click');
    }
    expect(w.emitted('hud-action')).toEqual([
      ['describe:grapple'],
      ['chat:grapple'],
      ['roll:grapple'],
    ]);
    await w.get('[data-drawer-item="feat"] .card-main-btn').trigger('click');
    await w.get('[data-drawer-item="feat"] .card-icon-wrap').trigger('click');
    expect(w.emitted('trigger-item')).toEqual([
      [{ item: feat, show: 'window' }],
      [{ item: feat, show: 'chat' }],
    ]);
    expect(w.find('[data-drawer-item="feat"] [data-testid="card-roll"]').exists()).toBe(false);
  });

  it('lets variants be dragged, but not the steps of the attack penalty', () => {
    const w = mountDrawer([
      {
        id: 'divert',
        label: 'Create a Diversion',
        variantChips: [{ id: 'gesture', label: 'Gesture', actionId: 'roll:gesture' }],
      },
      {
        id: 'trip',
        label: 'Trip',
        variantChips: [{ id: 'm0', label: '+7', actionId: 'roll:trip', tone: 'attack' }],
      },
      { id: 'forge', label: 'Create Forgery', proficient: false },
    ]);
    const drag = (sel: string): string | undefined => w.get(sel).attributes('draggable');
    expect(drag('[data-chip="gesture"]')).toBe('true');
    expect(drag('[data-chip="m0"]')).toBe('false');
    expect(drag('[data-drawer-item="trip"]')).toBe('true');
    expect(drag('[data-drawer-item="forge"]')).toBe('false');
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
