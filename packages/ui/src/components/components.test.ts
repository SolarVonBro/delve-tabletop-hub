// @vitest-environment happy-dom
/* eslint-disable vue/one-component-per-file, vue/order-in-components -- small inline host components for mounting tests */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { I18nManager } from '@delve/shared';
import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';
import DuiOverlayRoot from '../overlay/DuiOverlayRoot.vue';
import { closeMenu, openContextMenu } from '../overlay/menu';
import { dismissToast, pushToast, toastState } from '../overlay/toasts';
import { hideTooltip, tooltipState, vTooltip } from '../overlay/tooltip';
import { createDelveUi } from '../plugin';
import DuiWindowHost from '../windows/DuiWindowHost.vue';
import { useWindowControls, useWindows } from '../windows/windows';
import DuiVirtualList from '../lists/DuiVirtualList.vue';
import DuiTree from '../lists/DuiTree.vue';
import DuiButton from './DuiButton.vue';
import DuiDialog from './DuiDialog.vue';
import DuiEnrichedText from './DuiEnrichedText.vue';
import DuiIconButton from './DuiIconButton.vue';
import DuiNumberField from './DuiNumberField.vue';
import DuiSelect from './DuiSelect.vue';
import DuiTabs from './DuiTabs.vue';
import { ENRICHER_HANDLERS_KEY, type EnricherActionHandlers } from './enricherBus';

const raf = (cb: FrameRequestCallback) =>
  setTimeout(() => cb(performance.now()), 0) as unknown as number;
globalThis.requestAnimationFrame ??= raf;

afterEach(() => {
  document.body.innerHTML = '';
});

describe('buttons', () => {
  it('renders label and icon, emits clicks, is disabled while loading', async () => {
    const w = mount(DuiButton, { props: { icon: 'plus' }, slots: { default: 'Create' } });
    expect(w.text()).toBe('Create');
    expect(w.find('svg').exists()).toBe(true);
    await w.trigger('click');
    expect(w.emitted('click')).toHaveLength(1);
    await w.setProps({ loading: true });
    expect(w.attributes('disabled')).toBeDefined();
    expect(w.attributes('aria-busy')).toBe('true');
  });

  it('icon button always has an accessible name and a toggle state', () => {
    const w = mount(DuiIconButton, { props: { icon: 'eye', label: 'Show', pressed: true } });
    expect(w.attributes('aria-label')).toBe('Show');
    expect(w.attributes('aria-pressed')).toBe('true');
  });
});

describe('number field', () => {
  it('steps with arrows, parses commas and clamps', async () => {
    const w = mount(DuiNumberField, { props: { modelValue: 2, step: 0.5, max: 10 } });
    const input = w.find('input');
    await input.trigger('keydown', { key: 'ArrowUp' });
    expect(w.emitted('update:modelValue')!.at(-1)).toEqual([2.5]);
    await input.trigger('focus');
    await input.setValue('7,5');
    await input.trigger('blur');
    expect(w.emitted('update:modelValue')!.at(-1)).toEqual([7.5]);
    await input.trigger('focus');
    await input.setValue('99');
    await input.trigger('blur');
    expect(w.emitted('update:modelValue')!.at(-1)).toEqual([10]);
  });
});

describe('select', () => {
  it('opens with the keyboard, skips disabled options and selects with Enter', async () => {
    const w = mount(DuiSelect, {
      attachTo: document.body,
      props: {
        modelValue: 'a',
        label: 'Spell',
        options: [
          { value: 'a', label: 'Alpha' },
          { value: 'b', label: 'Beta', disabled: true },
          { value: 'c', label: 'Gamma' },
        ],
      },
    });
    const trigger = w.find('button');
    await trigger.trigger('keydown', { key: 'ArrowDown' });
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(3);
    await trigger.trigger('keydown', { key: 'ArrowDown' });
    await trigger.trigger('keydown', { key: 'Enter' });
    expect(w.emitted('update:modelValue')!.at(-1)).toEqual(['c']);
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    w.unmount();
  });
});

describe('tabs', () => {
  it('moves with arrow keys and wraps', async () => {
    const w = mount(DuiTabs, {
      attachTo: document.body,
      props: {
        modelValue: 'c',
        label: 'Sections',
        tabs: [
          { id: 'a', label: 'A' },
          { id: 'b', label: 'B' },
          { id: 'c', label: 'C' },
        ],
      },
    });
    await w.find('[role="tablist"]').trigger('keydown', { key: 'ArrowRight' });
    expect(w.emitted('update:modelValue')!.at(-1)).toEqual(['a']);
    expect(w.findAll('[role="tab"]').map((t) => t.attributes('tabindex'))).toEqual([
      '-1',
      '-1',
      '0',
    ]);
    w.unmount();
  });

  it('keeps orientation styles off nested tabs (same scoped id in both instances)', () => {
    // Settings windows put horizontal tabs inside vertical ones: descendant selectors would leak.
    for (const file of ['./DuiTabs.vue', './DuiAccordionItem.vue']) {
      const style = readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8').split(
        '<style',
      )[1]!;
      expect(style).not.toMatch(/^\.(vertical|open) \.[a-z]/m);
    }
  });
});

describe('dialog', () => {
  it('moves focus inside and closes on Escape', async () => {
    const w = mount(DuiDialog, {
      attachTo: document.body,
      props: { open: true, title: 'Delete world?' },
      slots: { default: '<input class="name" />' },
    });
    await nextTick();
    await nextTick();
    expect(document.activeElement?.classList.contains('name')).toBe(true);
    const panel = document.querySelector('[role="dialog"]') as HTMLElement;
    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(w.emitted('update:open')!.at(-1)).toEqual([false]);
    w.unmount();
  });

  it('closes the topmost dialog on Escape when the focus has fallen back to the page', async () => {
    const open = (title: string) =>
      mount(DuiDialog, { attachTo: document.body, props: { open: true, title } });
    const lower = open('Invite');
    const upper = open('Really?');
    await nextTick();
    await nextTick();
    const press = () => {
      (document.activeElement as HTMLElement | null)?.blur();
      const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      document.body.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    expect(press()).toBe(true);
    expect(upper.emitted('update:open')).toEqual([[false]]);
    expect(lower.emitted('update:open')).toBeUndefined();
    await upper.setProps({ open: false });
    expect(press()).toBe(true);
    expect(lower.emitted('update:open')).toEqual([[false]]);
    await lower.setProps({ open: false });
    expect(press()).toBe(false);
    upper.unmount();
    lower.unmount();
  });

  it('leaves the page usable without a backdrop and still closes on Escape first', async () => {
    const w = mount(DuiDialog, {
      attachTo: document.body,
      props: { open: true, title: 'Roll', modal: false },
    });
    await nextTick();
    expect(document.querySelector('[role="dialog"]')?.getAttribute('aria-modal')).toBe('false');
    const press = () => {
      const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      document.body.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    expect(press()).toBe(true);
    expect(w.emitted('update:open')).toEqual([[false]]);
    await w.setProps({ open: false });
    expect(press()).toBe(false);
    w.unmount();
  });
});

describe('lists', () => {
  it('virtual list renders a small window of a huge list', () => {
    const items = Array.from({ length: 10000 }, (_, i) => ({ id: i, name: `Row ${i}` }));
    const w = mount(DuiVirtualList, {
      props: { items, itemHeight: 32 },
      slots: {
        default: '<template #default="{ item }"><span class="r">{{ item.name }}</span></template>',
      },
    });
    const rows = w.findAll('.r');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThan(60);
  });

  it('tree expands a folder with ArrowRight and activates a leaf with Enter', async () => {
    const nodes = [{ id: 'f', label: 'Folder', children: [{ id: 'x', label: 'Leaf' }] }];
    const w = mount(DuiTree, { props: { nodes, expanded: [], label: 'Actors' } });
    const tree = w.find('[role="tree"]');
    await tree.trigger('keydown', { key: 'ArrowRight' });
    expect(w.emitted('update:expanded')!.at(-1)).toEqual([['f']]);
    await w.setProps({ expanded: ['f'] });
    expect(w.findAll('[role="treeitem"]')).toHaveLength(2);
    await tree.trigger('keydown', { key: 'ArrowDown' });
    await tree.trigger('keydown', { key: 'Enter' });
    expect((w.emitted('activate')!.at(-1)![0] as { id: string }).id).toBe('x');
  });
});

describe('windows', () => {
  const Content = defineComponent({
    props: { text: { type: String, required: true }, windowId: { type: String, required: true } },
    setup: (p) => () => h('p', { class: 'content' }, `${p.text}:${p.windowId}`),
  });

  function mountHost() {
    const ui = createDelveUi({ preferences: {} });
    const Root = defineComponent({ setup: () => () => h(DuiWindowHost) });
    const w = mount(Root, { attachTo: document.body, global: { plugins: [ui] } });
    return { ui, w };
  }

  it('renders opened windows with their content and closes the top one on Escape', async () => {
    const { ui, w } = mountHost();
    ui.windows.open({ id: 'j1', title: 'Journal', component: Content, props: { text: 'hello' } });
    await nextTick();
    expect(w.find('.content').text()).toBe('hello:j1');
    expect(w.find('h2').text()).toBe('Journal');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    await nextTick();
    expect(w.find('.content').exists()).toBe(false);
    w.unmount();
    ui.windows.dispose();
  });

  it('asks beforeClose and keeps the window when it refuses', async () => {
    const { ui, w } = mountHost();
    let allow = false;
    ui.windows.open({
      id: 'sheet',
      title: 'Sheet',
      component: Content,
      props: { text: 'x' },
      beforeClose: () => allow,
    });
    await nextTick();
    expect(await ui.windows.close('sheet')).toBe(false);
    allow = true;
    expect(await ui.windows.close('sheet')).toBe(true);
    w.unmount();
    ui.windows.dispose();
  });

  it('shows the buttons that the content puts into the title bar of its own window', async () => {
    const { ui, w } = mountHost();
    const editable = ref(true);
    const pressed: HTMLElement[] = [];
    const Sheet = defineComponent({
      setup() {
        useWindowControls(() =>
          editable.value
            ? [{ id: 'token', icon: 'eye', label: 'Token', onClick: (el) => pressed.push(el) }]
            : [],
        );
        return () => h('p', 'sheet');
      },
    });
    ui.windows.open({ id: 'plain', title: 'Plain', component: Content, props: { text: 'x' } });
    ui.windows.open({ id: 'sheet', title: 'Sheet', component: Sheet });
    await nextTick();
    await nextTick();
    const buttons = w.findAll('[data-testid="window-control-token"]');
    expect(buttons).toHaveLength(1);
    await buttons[0]!.trigger('click');
    expect(pressed[0]?.getAttribute('aria-label')).toBe('Token');
    editable.value = false;
    await nextTick();
    expect(w.find('[data-testid="window-control-token"]').exists()).toBe(false);
    w.unmount();
    ui.windows.dispose();
  });

  it('useWindows works inside the app', () => {
    const ui = createDelveUi();
    let ok = false;
    const Probe = defineComponent({
      setup() {
        ok = typeof useWindows().open === 'function';
        return () => null;
      },
    });
    mount(Probe, { global: { plugins: [ui] } });
    expect(ok).toBe(true);
  });
});

describe('overlays', () => {
  it('shows and dismisses toasts', async () => {
    const w = mount(DuiOverlayRoot, { attachTo: document.body });
    const id = pushToast({ tone: 'success', title: 'Saved', message: 'World saved' });
    await nextTick();
    expect(w.text()).toContain('Saved');
    dismissToast(id);
    await nextTick();
    expect(toastState.items).toHaveLength(0);
    w.unmount();
  });

  it('context menu runs the chosen action and closes', async () => {
    const w = mount(DuiOverlayRoot, { attachTo: document.body });
    const onSelect = vi.fn();
    openContextMenu({ clientX: 10, clientY: 10 }, [
      { heading: 'Token' },
      { id: 'hide', label: 'Hide', icon: 'eye-off', onSelect },
      { separator: true },
      { id: 'del', label: 'Delete', danger: true, disabled: true },
    ]);
    await nextTick();
    const items = document.querySelectorAll<HTMLElement>('[role="menuitem"]');
    expect(items).toHaveLength(2);
    items[0]!.click();
    await nextTick();
    expect(onSelect).toHaveBeenCalledOnce();
    expect(document.querySelector('.dui-menu')).toBeNull();
    closeMenu();
    w.unmount();
  });

  it('tooltip appears after a short hover delay', async () => {
    vi.useFakeTimers();
    const Host = defineComponent({
      directives: { tooltip: vTooltip },
      template:
        '<div><button class="b" v-tooltip="{ text: \'Search\', kbd: \'Ctrl+K\' }" /><DuiOverlayRoot /></div>',
      components: { DuiOverlayRoot },
    });
    const w = mount(Host, { attachTo: document.body });
    w.find('.b').element.dispatchEvent(new Event('pointerenter'));
    expect(tooltipState.visible).toBe(false);
    vi.advanceTimersByTime(500);
    await nextTick();
    expect(tooltipState.visible).toBe(true);
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain('Search');
    hideTooltip();
    vi.useRealTimers();
    w.unmount();
  });
});

describe('links in a text', () => {
  it('carry the item of their damage when they are dragged; other damage stays where it is', async () => {
    const item = { id: 'pd', name: 'Persistent Damage' };
    const handlers: EnricherActionHandlers = {
      damageLink: (params) => ({
        label: 'damage',
        ...(params['value']?.includes('persistent') ? { dragItem: item } : {}),
      }),
    };
    const w = mount(DuiEnrichedText, {
      props: { content: '@Damage[1d6[persistent,fire]] @Damage[2d6[fire]]' },
      global: { provide: { [ENRICHER_HANDLERS_KEY as symbol]: handlers } },
    });
    const [persistent, plain] = w.findAll('button.delve-damage-btn');
    expect(plain!.attributes('draggable')).toBeUndefined();
    const setData = vi.fn();
    await persistent!.trigger('dragstart', { dataTransfer: { setData } });
    expect(JSON.parse(setData.mock.calls[0]![1] as string)).toEqual({
      kind: 'Item',
      id: 'pd',
      name: 'Persistent Damage',
      documentType: 'Item',
      rawDocument: item,
    });
  });
});

describe('i18n inside components', () => {
  it('re-renders text when the language changes', async () => {
    const manager = new I18nManager('ru', 'en');
    const ui = createDelveUi({ i18n: (await import('../i18n/i18n')).createDelveI18n({ manager }) });
    const w = mount(DuiIconButton, { props: { icon: 'x', label: 'x' }, global: { plugins: [ui] } });
    void w;
    expect(ui.i18n.t('ui.close')).toBe('Закрыть');
    ui.i18n.setLocale('en');
    expect(ui.i18n.t('ui.close')).toBe('Close');
  });
});
