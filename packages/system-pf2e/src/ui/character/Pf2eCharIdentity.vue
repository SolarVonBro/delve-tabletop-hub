<script setup lang="ts">
import { computed, ref } from 'vue';
import { heraldicPortraitDataUrl, type ActorDocument, type ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIconButton, confirmDialog, openMenuAt, useI18n } from '@delve/ui';
import { resolvePf2eIcon } from '../../icons/index.js';
import type { CharacterSystemData } from '../../schemas/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eItemPicker from './Pf2eItemPicker.vue';
import { PICKED_TYPES, type PickedType } from './itemPicker.js';

const DELVE_DRAG_MIME = 'application/x-delve-drag';

/** Portrait, traits, ancestry, heritage, background, class and deity (`character.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
  locale: Pf2eLocale;
}>();
const { t } = useI18n();

const picked = ref<PickedType | null>(null);

const LABELS: Readonly<Record<PickedType, string>> = {
  ancestry: 'pf2e.builder.ancestry',
  heritage: 'pf2e.builder.heritage',
  background: 'pf2e.builder.background',
  class: 'pf2e.builder.class',
  deity: 'pf2e.character.deity',
};
/** Two classes when the world plays by the dual class rule. */
const roomFor = (type: PickedType): number =>
  type === 'class' && props.ctx.getSystemSetting?.('dualClass') ? 2 : 1;

const slots = computed(() =>
  PICKED_TYPES.map((type) => {
    const items = props.actor.items.filter((item) => item.type === type);
    return {
      type,
      items,
      // Characters from elsewhere may only name their deity
      text: type === 'deity' ? props.rawSys.details.deity : '',
      open: items.length < roomFor(type),
      emblem: type === 'deity' && items[0] ? resolvePf2eIcon(items[0].img, type) : '',
    };
  }),
);

const urlOf = (src: string): string => props.ctx.imageUrl?.(src) ?? src;
const heraldry = computed(() =>
  heraldicPortraitDataUrl({ seed: props.actor.id, name: props.actor.name, size: 256 }),
);

function pickPortrait(): void {
  if (!props.ctx.editable) return;
  props.ctx.openFilePicker?.({
    accept: 'image',
    onPick: (img) => props.ctx.updateDocument({ img }),
  });
}

function openItemMenu(button: HTMLElement, item: ItemDocument): void {
  openMenuAt(button, [
    {
      id: 'edit',
      icon: 'pencil',
      label: t('pf2e.character.editItem'),
      onSelect: () => props.ctx.openItemSheet(item),
    },
    {
      id: 'delete',
      icon: 'trash-2',
      label: t('pf2e.common.delete'),
      danger: true,
      onSelect: () => void remove(item),
    },
  ]);
}

/** Features go together with the class that gave them, so the question is worth asking. */
async function remove(item: ItemDocument): Promise<void> {
  const agreed = await confirmDialog({
    title: t('pf2e.character.removeItemTitle'),
    message: t('pf2e.character.removeItemText', { name: item.name }),
    confirmLabel: t('pf2e.common.delete'),
  });
  if (agreed && props.ctx.editable) props.ctx.deleteEmbeddedItem(item.id);
}

function onDrop(ev: DragEvent): void {
  if (!props.ctx.editable || !ev.dataTransfer) return;
  const raw = ev.dataTransfer.getData(DELVE_DRAG_MIME) || ev.dataTransfer.getData('text/plain');
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const str = (value: unknown): string => (typeof value === 'string' ? value : '');
    const kind = str(data.kind);
    const id = str(data.id);
    const uuid = str(data.uuid);
    if (!kind || (!id && !uuid)) return;
    props.ctx.handleDrop({
      kind,
      id: id || uuid,
      name: str(data.name) || id || uuid,
      packId: str(data.packId) || undefined,
      documentType: str(data.documentType) || undefined,
      ...(uuid ? { uuid } : {}),
      ...(str(data.slug) ? { slug: str(data.slug) } : {}),
      ...(str(data.itemType) ? { itemType: str(data.itemType) } : {}),
      ...(typeof data.conditionValue === 'number' ? { conditionValue: data.conditionValue } : {}),
    });
  } catch {
    // Something else was dropped: a file, a piece of text
  }
}
</script>

<template>
  <div class="pf2e-card who">
    <div class="portrait">
      <button
        type="button"
        class="image"
        :disabled="!ctx.editable || !ctx.openFilePicker"
        :aria-label="t('pf2e.character.changePortrait')"
        :title="ctx.editable ? t('pf2e.character.changePortrait') : undefined"
        data-testid="pf2e-portrait-btn"
        @click="pickPortrait"
      >
        <img :src="urlOf(actor.img ?? '') || heraldry" :alt="actor.name" />
      </button>
      <DuiIconButton
        v-if="ctx.showImage && actor.img"
        class="show"
        icon="image"
        size="sm"
        :label="t('pf2e.character.showPortrait')"
        data-testid="pf2e-portrait-show"
        @click="ctx.showImage({ src: actor.img, title: actor.name })"
      />
    </div>

    <div class="rows">
      <slot name="traits" />
      <div
        v-for="slot in slots"
        :key="slot.type"
        class="slot"
        :data-testid="`pf2e-slot-${slot.type}`"
        @dragover.prevent
        @drop.prevent.stop="onDrop"
      >
        <span class="caption">{{ t(LABELS[slot.type]) }}</span>
        <div class="names">
          <span v-for="item in slot.items" :key="item.id" class="value">
            <span>{{ item.name }}</span>
            <DuiIconButton
              v-if="ctx.editable"
              icon="ellipsis-vertical"
              size="sm"
              :label="t('pf2e.character.itemMenu', { name: item.name })"
              :data-testid="`pf2e-slot-menu-${slot.type}`"
              @click="openItemMenu($event.currentTarget as HTMLElement, item)"
            />
          </span>
          <span v-if="slot.open" class="value empty">
            <span v-if="slot.items.length === 0">{{ slot.text || '—' }}</span>
            <DuiIconButton
              v-if="ctx.editable"
              icon="search"
              size="sm"
              :label="t(`pf2e.character.picker.title.${slot.type}`)"
              :data-testid="`pf2e-browse-${slot.type}`"
              @click="picked = slot.type"
            />
          </span>
        </div>
        <img v-if="slot.emblem" class="emblem" :src="urlOf(slot.emblem)" alt="" />
      </div>
    </div>

    <Pf2eItemPicker
      :type="picked"
      :ctx="ctx"
      :actor="actor"
      :locale="locale"
      @close="picked = null"
    />
  </div>
</template>

<style scoped>
.who {
  display: grid;
  grid-template-columns: 190px minmax(0, 1fr);
  align-items: start;
  gap: 14px;
}

.portrait {
  position: relative;
  line-height: 0;
}

.image {
  width: 100%;
  padding: 0;
  overflow: hidden;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  line-height: 0;
  cursor: pointer;
}

.image:disabled {
  cursor: default;
}

.image:hover:not(:disabled) {
  border-color: var(--dui-accent);
}

.image img {
  width: 100%;
  height: 232px;
  object-fit: cover;
  object-position: top;
}

.show {
  position: absolute;
  right: 6px;
  bottom: 6px;
  background: var(--dui-raised);
}

.rows {
  display: grid;
  gap: 6px;
}

.slot {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  min-height: 30px;
  border-bottom: 1px solid var(--dui-divider);
}

.caption {
  color: var(--dui-text-muted);
  font-size: 0.74rem;
}

.names {
  display: flex;
  flex-wrap: wrap;
  gap: 0 12px;
  min-width: 0;
}

.value {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  font-family: var(--dui-font-heading);
  font-size: 1.02rem;
  font-weight: 700;
  line-height: 1.15;
}

.value.empty {
  color: var(--dui-text-muted);
}

.emblem {
  width: 30px;
  height: 30px;
  object-fit: contain;
}
</style>
