// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import {
  DuiEnrichedText,
  provideEnricherHandlers,
  provideEnricherOrigin,
  type EnricherActionHandlers,
} from '../index';

/* eslint-disable vue/one-component-per-file -- test hosts */

const CONTENT =
  '@Check[type:will|dc:20] @Damage[2d6[fire]] @Template[type:burst|distance:10] ' +
  '@UUID[Compendium.pf2e.spells-srd.Item.Fireball]{Fireball} [[/act grapple]] [[/r 2d6+3]]';

function spies() {
  return {
    onCheck: vi.fn(),
    onDamage: vi.fn(),
    onTemplate: vi.fn(),
    onUuid: vi.fn(),
    onAction: vi.fn(),
    onInlineRoll: vi.fn(),
    onRepost: vi.fn(),
  };
}

function handlers(overrides: Partial<EnricherActionHandlers> = {}): EnricherActionHandlers {
  return {
    repostLabel: () => 'Repost',
    ...overrides,
  };
}

describe('DuiEnrichedText in a read-only preview', () => {
  it('keeps text and links visible but blocks check, damage, template, action, inline roll and repost', async () => {
    const calls = spies();
    const Host = defineComponent({
      setup() {
        provideEnricherHandlers(handlers(calls));
        return () => h(DuiEnrichedText, { content: CONTENT, isGm: true, preview: true });
      },
    });
    const wrapper = mount(Host);
    expect(wrapper.get('.dui-enriched').classes()).toContain('is-passive');
    expect(wrapper.get('.dui-enriched').attributes('data-passive')).toBe('true');
    for (const selector of [
      '.delve-check-btn',
      '.delve-damage-btn',
      '.delve-template-btn',
      '.delve-action-btn',
      '.delve-inline-roll',
      '.delve-repost',
    ]) {
      expect(wrapper.find(selector).exists(), selector).toBe(true);
      await wrapper.get(selector).trigger('click');
    }
    expect(calls.onCheck).not.toHaveBeenCalled();
    expect(calls.onDamage).not.toHaveBeenCalled();
    expect(calls.onTemplate).not.toHaveBeenCalled();
    expect(calls.onAction).not.toHaveBeenCalled();
    expect(calls.onInlineRoll).not.toHaveBeenCalled();
    expect(calls.onRepost).not.toHaveBeenCalled();

    // UUID links stay available and draggable in the passive preview.
    expect(wrapper.get('.delve-uuid-link').text()).toBe('Fireball');
    await wrapper.get('.delve-uuid-link').trigger('click');
    expect(calls.onUuid).toHaveBeenCalledWith(
      'Compendium.pf2e.spells-srd.Item.Fireball',
      'Fireball',
      expect.anything(),
    );
    const data = new Map<string, string>();
    await wrapper.get('.delve-uuid-link').trigger('dragstart', {
      dataTransfer: {
        setData: (type: string, value: string) => data.set(type, value),
        effectAllowed: '',
      },
    });
    expect(JSON.parse(data.get('application/x-delve-drag') ?? '{}')).toMatchObject({
      kind: 'CompendiumUuid',
      uuid: 'Compendium.pf2e.spells-srd.Item.Fireball',
    });
    wrapper.unmount();
  });

  it('passes the local preview source to label handlers without touching the world', async () => {
    const calls = spies();
    const seen: Array<unknown> = [];
    const formulaSource: unknown[] = [];
    const item = { id: 'preview-item', name: 'Preview', type: 'spell' } as never;
    const Host = defineComponent({
      setup() {
        provideEnricherHandlers(
          handlers({
            ...calls,
            damageLink: (_params, _label, reader) => {
              seen.push(reader.source);
              return { label: reader.source?.item ? '1d6 from local' : 'raw' };
            },
            fillFormula: (_formula, _origin, source) => {
              formulaSource.push(source);
              return '3d6[fire]';
            },
          }),
        );
        return () =>
          h(DuiEnrichedText, {
            content: '@Damage[(@item.rank)d6[fire]] [[/r (@actor.level)d6]]',
            preview: true,
            source: { actor: null, item, hasPlayerOwner: false },
          });
      },
    });
    const wrapper = mount(Host);
    expect(wrapper.get('.delve-damage-btn').text()).toContain('1d6 from local');
    expect(wrapper.get('.delve-inline-roll').text()).toContain('3d6[fire]');
    expect(seen[0]).toMatchObject({ actor: null, item });
    expect(formulaSource[0]).toMatchObject({ actor: null, item });
    wrapper.unmount();
  });

  it('does not start an item drop by dragging a damage link in preview', async () => {
    const calls = spies();
    let dragged = false;
    const item = { id: 'persistent', name: 'Persistent', type: 'condition' } as never;
    const Host = defineComponent({
      setup() {
        provideEnricherHandlers(
          handlers({
            ...calls,
            damageLink: () => ({ label: '1d6 persistent fire', dragItem: item }),
          }),
        );
        return () =>
          h(DuiEnrichedText, {
            content: '@Damage[1d6[persistent,fire]]',
            preview: true,
          });
      },
    });
    const wrapper = mount(Host);
    const button = wrapper.get('.delve-damage-btn');
    expect(button.attributes('draggable')).toBe('true');
    await button.trigger('dragstart', {
      dataTransfer: {
        setData: () => {
          dragged = true;
        },
        effectAllowed: '',
      },
    });
    expect(dragged).toBe(false);
    wrapper.unmount();
  });

  it('removes a hidden DC from serialized preview attributes while keeping preview passive', async () => {
    const calls = spies();
    const Host = defineComponent({
      setup() {
        provideEnricherHandlers(
          handlers({
            ...calls,
            checkLink: (params) => ({
              label: 'Will',
              params: { ...params, dc: '43', immutable: 'true', showdc: 'gm' },
              dcHidden: true,
            }),
          }),
        );
        return () =>
          h(DuiEnrichedText, {
            content: '@Check[type:will|dc:43|showdc:gm]{Will}',
            isGm: false,
            preview: true,
          });
      },
    });
    const wrapper = mount(Host);
    const html = wrapper.html();
    expect(html).not.toContain('43');
    expect(wrapper.get('.delve-check-btn').attributes('data-dc-hidden')).toBe('true');
    await wrapper.get('.delve-check-btn').trigger('click');
    expect(calls.onCheck).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('keeps all ordinary sheet handlers active and reads owner visibility from the window origin', async () => {
    const activeCalls = spies();
    const Active = defineComponent({
      setup() {
        provideEnricherHandlers(handlers(activeCalls));
        return () => h(DuiEnrichedText, { content: CONTENT });
      },
    });
    const active = mount(Active);
    for (const selector of [
      '.delve-check-btn',
      '.delve-damage-btn',
      '.delve-template-btn',
      '.delve-action-btn',
      '.delve-inline-roll',
      '.delve-repost',
    ]) {
      await active.get(selector).trigger('click');
    }
    expect(activeCalls.onCheck).toHaveBeenCalledTimes(1);
    expect(activeCalls.onDamage).toHaveBeenCalledTimes(1);
    expect(activeCalls.onTemplate).toHaveBeenCalledTimes(1);
    expect(activeCalls.onAction).toHaveBeenCalledTimes(1);
    expect(activeCalls.onInlineRoll).toHaveBeenCalledTimes(1);
    expect(activeCalls.onRepost).toHaveBeenCalledTimes(1);
    active.unmount();

    const OwnerOrigin = defineComponent({
      setup() {
        provideEnricherOrigin(
          () => ({}),
          () => false,
          () => false,
          () => true,
        );
        return () => h(DuiEnrichedText, { content: '<p data-visibility="owner">Owner note</p>' });
      },
    });
    const owner = mount(OwnerOrigin);
    expect(owner.text()).toContain('Owner note');
    owner.unmount();
  });

  it('shows owner fragments only to the confirmed owner and keeps public text for players', () => {
    const content =
      '<p>Public</p><p data-visibility="gm">GM secret</p>' +
      '<p data-visibility="owner">Owner note</p><p data-visibility="none">None</p>';
    const mountFor = (props: { isGm?: boolean; viewerIsOwner?: boolean }) =>
      mount(DuiEnrichedText, { props: { content, ...props } });
    const owner = mountFor({ isGm: false, viewerIsOwner: true });
    expect(owner.text()).toContain('Public');
    expect(owner.text()).toContain('Owner note');
    expect(owner.text()).not.toContain('GM secret');
    expect(owner.text()).not.toContain('None');
    owner.unmount();
    const player = mountFor({ isGm: false });
    expect(player.text()).toContain('Public');
    expect(player.text()).not.toContain('Owner note');
    expect(player.text()).not.toContain('GM secret');
    const gm = mountFor({ isGm: true });
    expect(gm.text()).toContain('GM secret');
    expect(gm.text()).toContain('Owner note');
    expect(gm.text()).not.toContain('None');
    gm.unmount();
  });

  it('inherits preview from the window origin and leaves ordinary texts untouched', async () => {
    const previewCalls = spies();
    const PreviewWindow = defineComponent({
      setup() {
        provideEnricherHandlers(handlers(previewCalls));
        provideEnricherOrigin(
          () => ({ sheet: true }),
          () => false,
          () => true,
        );
        return () => h(DuiEnrichedText, { content: CONTENT });
      },
    });
    const preview = mount(PreviewWindow);
    await preview.get('.delve-check-btn').trigger('click');
    await preview.get('.delve-action-btn').trigger('click');
    await preview.get('.delve-repost').trigger('click');
    expect(previewCalls.onCheck).not.toHaveBeenCalled();
    expect(previewCalls.onAction).not.toHaveBeenCalled();
    expect(previewCalls.onRepost).not.toHaveBeenCalled();
    await preview.get('.delve-uuid-link').trigger('click');
    expect(previewCalls.onUuid).toHaveBeenCalledTimes(1);
    preview.unmount();

    const normalCalls = spies();
    const Normal = defineComponent({
      setup() {
        provideEnricherHandlers(handlers(normalCalls));
        return () => h(DuiEnrichedText, { content: CONTENT });
      },
    });
    const normal = mount(Normal);
    await normal.get('.delve-check-btn').trigger('click');
    await normal.get('.delve-action-btn').trigger('click');
    expect(normalCalls.onCheck).toHaveBeenCalledTimes(1);
    expect(normalCalls.onAction).toHaveBeenCalledWith('grapple', '', expect.anything(), {});
    normal.unmount();
  });
});
