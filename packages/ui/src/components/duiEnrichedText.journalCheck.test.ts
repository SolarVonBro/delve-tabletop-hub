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

describe('DuiEnrichedText journal check source', () => {
  it('carries the journal ids and opaque reference through parseCheckEnricher', async () => {
    const onCheck = vi.fn();
    const handlers: EnricherActionHandlers = {
      onCheck,
      repostLabel: () => null,
    };
    const Host = defineComponent({
      setup() {
        provideEnricherHandlers(handlers);
        provideEnricherOrigin(
          () => ({ journalEntryId: 'journal-1', pageId: 'page-1' }),
          () => false,
          () => false,
          () => false,
        );
        return () =>
          h(DuiEnrichedText, {
            content: '@Check[type:will|dc:#j:REF123|showdc:gm]{Will}',
            isGm: false,
          });
      },
    });
    const wrapper = mount(Host);
    const button = wrapper.get('.delve-check-btn');
    expect(button.attributes('data-dc-hidden')).toBe('true');
    expect(button.attributes('data-check')).not.toContain('43');
    expect(button.attributes('data-label')).toBe('Will');
    await button.trigger('click');
    expect(onCheck).toHaveBeenCalledTimes(1);
    const [check, , origin] = onCheck.mock.calls[0]!;
    expect(check).toMatchObject({
      type: 'will',
      dc: null,
      dcHidden: true,
      label: 'Will',
      checkSource: {
        kind: 'journal-page',
        journalEntryId: 'journal-1',
        pageId: 'page-1',
        referenceId: 'REF123',
      },
    });
    expect(check.params['dc']).toBe('#j:REF123');
    expect(check.params['jref']).toBeUndefined();
    expect(origin).toEqual({ journalEntryId: 'journal-1', pageId: 'page-1' });
    wrapper.unmount();
  });
});
