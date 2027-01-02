// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createDocument } from '@delve/shared';
import { createDelveUi } from '@delve/ui';
import type { DrawingTextPlace } from '@delve/engine';
import DrawingTextEditor from './DrawingTextEditor.vue';

const place: DrawingTextPlace = {
  doc: createDocument('Drawing', { text: 'Inn', shape: { type: 'rect', width: 200, height: 80 } }),
  center: { x: 300, y: 200 },
  scale: 0.5,
  style: {
    fontFamily: ['Literata Variable', 'sans-serif'],
    fontSize: 48,
    fill: 0xffffff,
    outline: 0,
    outlineWidth: 2,
    wrapWidth: 300,
  },
};

let editor: VueWrapper | null = null;
afterEach(() => editor?.unmount());

function open(isNew = false) {
  editor = mount(DrawingTextEditor, {
    props: { place, isNew },
    global: { plugins: [createDelveUi()] },
    attachTo: document.body,
  });
  return editor;
}

describe('text of a drawing on the map', () => {
  it('lies over the drawing in its look and is ready with Enter', async () => {
    const field = open();
    const { value, style } = field.element as HTMLTextAreaElement;
    expect([value, style.left, style.fontSize, style.width]).toEqual([
      'Inn',
      '300px',
      '24px',
      '150px',
    ]);
    await field.find('textarea').setValue('Inn\nYard');
    await field.trigger('keydown', { key: 'Enter', shiftKey: true });
    expect(field.emitted('done')).toBeUndefined();
    await field.trigger('keydown', { key: 'Enter' });
    await field.trigger('blur');
    expect(field.emitted('done')).toEqual([['Inn\nYard']]);
  });

  it('gives up with Escape, and keeps the text when the person goes elsewhere', async () => {
    const given = open();
    await given.find('textarea').setValue('Cave');
    await given.trigger('keydown', { key: 'Escape' });
    await given.trigger('blur');
    expect([given.emitted('cancel')?.length, given.emitted('done')]).toEqual([1, undefined]);
    given.unmount();

    const left = open(true);
    expect((left.element as HTMLTextAreaElement).value).toBe('');
    await left.find('textarea').setValue('Cave');
    await left.trigger('blur');
    expect(left.emitted('done')).toEqual([['Cave']]);
  });
});
