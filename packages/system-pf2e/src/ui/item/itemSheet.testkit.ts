import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import type { Component } from 'vue';
import { ref } from 'vue';
import { vi } from 'vitest';
import type { ActorDocument, ItemDocument, UserRole } from '@delve/shared';
import type { SheetContext, SheetDropPayload } from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import { preparePf2eItem } from '../../actors/prepareItem.js';
import { DELVE_DRAG_MIME } from '../sheetDrops.js';
import { pf2eUiMessagesEn, pf2eUiMessagesRu } from '../i18n/pf2eUiMessages.js';
import Pf2eItemSheet from '../Pf2eItemSheet.vue';

/** The item sheet on a bench of its own, for tests. */

export type Raw = Record<string, unknown>;

export interface Bench {
  readonly wrapper: VueWrapper;
  readonly doc: () => ItemDocument;
  readonly system: () => Raw;
  readonly views: string[];
  /** Something the sheet reads has changed. */
  readonly refresh: () => void;
}

export function open(
  item: ItemDocument,
  options: {
    locale?: 'ru' | 'en';
    isGm?: boolean;
    /** The viewer gets only the name and the picture. */
    isLimited?: boolean;
    owner?: ActorDocument;
    /** What each dragged id stands for. */
    dropped?: Record<string, ItemDocument>;
    worldItems?: ItemDocument[];
    role?: UserRole;
    settings?: Record<string, unknown>;
  } = {},
): Bench {
  const { locale = 'en', isGm = true, isLimited = false } = options;
  const { owner, dropped = {}, worldItems = [], role, settings = {} } = options;
  const revision = ref(0);
  const views: string[] = [];
  let doc = item;
  const ctx = {
    documentType: 'Item',
    parentActorId: owner?.id ?? null,
    getDocument: () => preparePf2eItem(doc),
    getRawDocument: () => doc,
    revision,
    isGm,
    viewerRole: role ?? (isGm ? 4 : 1),
    getSystemSetting: (key: string) => {
      void revision.value;
      return settings[key];
    },
    permission: 3,
    editable: !isLimited,
    isLimited,
    locale: ref(locale),
    updateDocument: (patch: Partial<ItemDocument>) => {
      doc = { ...doc, ...patch, system: patch.system ? { ...patch.system } : doc.system };
      revision.value += 1;
    },
    imageUrl: (src: string) => (src.startsWith('asset:') ? `blob:${src.slice(6)}` : src),
    openFilePicker: vi.fn(),
    openItemSheet: vi.fn(),
    openOwnership: vi.fn(),
    postChatCard: vi.fn(),
    getWorldActors: () => (owner ? [owner] : []),
    getWorldItems: () => worldItems,
    viewItem: (uuid: string) => views.push(uuid),
    droppedItem: async (payload: SheetDropPayload) =>
      dropped[payload.id] ?? (payload.uuid ? dropped[payload.uuid] : undefined) ?? null,
    ...(owner
      ? { ownerSheet: () => ({ getRawDocument: () => owner, getDocument: () => owner }) }
      : {}),
  } as unknown as SheetContext<ItemDocument>;
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', pf2eUiMessagesRu);
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale(locale);
  const wrapper = mount(Pf2eItemSheet as Component, {
    props: { ctx },
    global: { plugins: [ui], stubs: { teleport: true } },
  });
  return {
    wrapper,
    doc: () => doc,
    system: () => doc.system as Raw,
    views,
    refresh: () => void (revision.value += 1),
  };
}

export const tabs = (wrapper: VueWrapper): string[] =>
  wrapper.findAll('[role="tab"]').map((it) => it.text());
export async function openTab({ wrapper }: Bench, name: string): Promise<void> {
  await wrapper
    .findAll('[role="tab"]')
    .find((it) => it.text() === name)!
    .trigger('click');
  await flushPromises();
}
export async function drop({ wrapper }: Bench, selector: string, id: string): Promise<void> {
  const json = JSON.stringify({ kind: 'CompendiumEntry', id, name: id });
  await wrapper.get(selector).trigger('drop', {
    dataTransfer: { getData: (type: string) => (type === DELVE_DRAG_MIME ? json : '') },
  });
  await flushPromises();
}
export const fromPack = (item: ItemDocument, uuid: string): ItemDocument => ({
  ...item,
  flags: { core: { sourceId: uuid } },
});

/** The list of a select is drawn while it is open. */
export async function options({ wrapper }: Bench, id: string): Promise<string[]> {
  const field = wrapper.get(`[data-testid="${id}"]`);
  await field.get('button').trigger('click');
  const list = wrapper.findAll('[role="option"]').map((it) => it.text());
  await field.get('button').trigger('click');
  return list;
}
export async function pick({ wrapper }: Bench, id: string, label: string, at = 0): Promise<void> {
  await wrapper.findAll(`[data-testid="${id}"]`)[at]!.get('button').trigger('click');
  const option = wrapper.findAll('[role="option"]').find((it) => it.text() === label);
  if (!option) throw new Error(`${id} has no "${label}"`);
  await option.trigger('click');
  await flushPromises();
}

/** Types into a field of tags and takes the best match, or what is typed. */
export async function add({ wrapper }: Bench, id: string, typed: string): Promise<void> {
  const input = wrapper.get(`[data-testid="${id}"] input`);
  await input.trigger('focus');
  await input.setValue(typed);
  await input.trigger('keydown', { key: 'Enter' });
  await flushPromises();
}
