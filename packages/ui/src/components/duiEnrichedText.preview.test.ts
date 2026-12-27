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

    // UUID links stay available for the next integration step.
    expect(wrapper.get('.delve-uuid-link').text()).toBe('Fireball');
    await wrapper.get('.delve-uuid-link').trigger('click');
    expect(calls.onUuid).toHaveBeenCalledWith(
      'Compendium.pf2e.spells-srd.Item.Fireball',
      'Fireball',
      expect.anything(),
    );
    wrapper.unmount();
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
