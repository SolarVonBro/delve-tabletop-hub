<script setup lang="ts">
import { computed } from 'vue';
import {
  DuiButton,
  DuiColorPicker,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiSwitch,
  DuiTextField,
  useI18n,
  useWindows,
  vTooltip,
  type SelectOption,
} from '@delve/ui';
import { noteTitle } from '@delve/engine';
import { NOTE_ICONS, TEXT_ANCHORS, type NoteDocument } from '@delve/shared';
import { NOTE_FONTS } from '../../state/mapPins';
import type { SceneEditorContext } from './editorContext';

const props = defineProps<{
  editor: SceneEditorContext;
  objectId: string;
  windowId: string;
}>();

const { t } = useI18n();
const windows = useWindows();

const note = computed<NoteDocument | null>(() => {
  void props.editor.revision.value;
  return props.editor.engine.getNotes().find((n) => n.id === props.objectId) ?? null;
});

/** The entries the person may put on the map. */
const journals = computed(() => {
  void props.editor.revision.value;
  return props.editor.getOwnJournals();
});
const entry = computed(() => journals.value.find(({ id }) => id === note.value?.entryId));
const entryOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('game.windows.none') },
  ...journals.value
    .map(({ id, name }) => ({ value: id, label: name }))
    .sort((a, b) => a.label.localeCompare(b.label)),
]);
const pageOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('game.windows.note.wholeEntry') },
  ...[...(entry.value?.pages ?? [])]
    .sort((a, b) => a.sort - b.sort)
    .map(({ id, name }) => ({ value: id, label: name })),
]);

const ownIcon = computed(() => NOTE_ICONS.find((icon) => icon === note.value?.icon));
const fontOptions = computed<SelectOption<string>[]>(() =>
  NOTE_FONTS.map(({ family, label }) => ({
    value: family,
    label: label || t('game.windows.note.defaultFont'),
  })),
);
const anchorOptions = computed<SelectOption<NoteDocument['textAnchor']>[]>(() =>
  TEXT_ANCHORS.map((value) => ({ value, label: t(`game.windows.note.anchors.${value}`) })),
);
/** What the pin is called without a text of its own. */
const defaultTitle = computed(() => {
  if (!note.value) return '';
  const journalsById = new Map(journals.value.map((journal) => [journal.id, journal]));
  return noteTitle({ ...note.value, text: '' }, journalsById);
});

function patchNote(patch: Partial<NoteDocument>, coalesceKey?: string): void {
  props.editor.engine.updateNote(props.objectId, patch);
  props.editor.commitSceneChange(t('game.history.objectEdit'), coalesceKey);
}

function pickPicture(): void {
  props.editor.pickAsset?.('image', (icon) => patchNote({ icon }));
}
</script>

<template>
  <div v-if="note" class="cfg-win" data-testid="note-config">
    <div class="cfg-grid-2">
      <DuiSelect
        :model-value="note.entryId ?? ''"
        :options="entryOptions"
        :label="t('game.windows.note.entry')"
        size="sm"
        data-testid="note-entry"
        @update:model-value="patchNote({ entryId: $event || null, pageId: null })"
      />
      <DuiSelect
        :model-value="note.pageId ?? ''"
        :options="pageOptions"
        :label="t('game.windows.note.page')"
        :disabled="!entry || entry.pages.length === 0"
        size="sm"
        data-testid="note-page"
        @update:model-value="patchNote({ pageId: $event || null })"
      />
    </div>

    <section class="cfg-card">
      <div class="cfg-section-head">
        {{ t('game.windows.note.icon') }}
        <span class="cfg-hint">
          {{
            ownIcon ? t(`game.windows.note.icons.${ownIcon}`) : t('game.windows.note.ownPicture')
          }}
        </span>
      </div>
      <div class="icon-grid" role="radiogroup" :aria-label="t('game.windows.note.icon')">
        <button
          v-for="icon in NOTE_ICONS"
          :key="icon"
          v-tooltip="t(`game.windows.note.icons.${icon}`)"
          type="button"
          role="radio"
          class="icon-btn"
          :class="{ chosen: icon === ownIcon }"
          :aria-checked="icon === ownIcon"
          :aria-label="t(`game.windows.note.icons.${icon}`)"
          :data-icon="icon"
          @click="patchNote({ icon })"
        >
          <span :style="{ maskImage: `url(canvas/notes/${icon}.svg)` }"></span>
        </button>
      </div>
      <div class="cfg-pick-row">
        <DuiTextField
          :model-value="ownIcon ? '' : note.icon"
          :label="t('game.windows.note.ownPictureUrl')"
          size="sm"
          data-testid="note-picture"
          @update:model-value="patchNote({ icon: $event.trim() || 'book' }, 'note:icon')"
        />
        <DuiIconButton
          v-if="editor.pickAsset"
          icon="folder-open"
          size="sm"
          :label="t('files.pickFromLibrary')"
          @click="pickPicture"
        />
      </div>
      <div class="cfg-grid-2">
        <DuiNumberField
          :model-value="note.iconSize"
          :label="t('game.windows.note.iconSize')"
          :min="32"
          :max="1000"
          :step="4"
          size="sm"
          @update:model-value="$event !== null && patchNote({ iconSize: $event }, 'note:isize')"
        />
        <DuiColorPicker
          :model-value="note.iconTint ?? (ownIcon ? '#dfc58e' : '#ffffff')"
          :label="t('game.windows.note.iconTint')"
          @update:model-value="patchNote({ iconTint: $event }, 'note:itint')"
        />
      </div>
    </section>

    <section class="cfg-card">
      <DuiTextField
        :model-value="note.text"
        :label="t('game.windows.note.text')"
        :placeholder="defaultTitle"
        size="sm"
        data-testid="note-text"
        @update:model-value="patchNote({ text: $event }, 'note:text')"
      />
      <div class="cfg-grid-2">
        <DuiSelect
          :model-value="note.fontFamily"
          :options="fontOptions"
          :label="t('game.windows.note.fontFamily')"
          size="sm"
          @update:model-value="patchNote({ fontFamily: $event })"
        />
        <DuiNumberField
          :model-value="note.fontSize"
          :label="t('game.windows.note.fontSize')"
          :min="8"
          :max="128"
          :step="2"
          size="sm"
          @update:model-value="$event !== null && patchNote({ fontSize: $event }, 'note:fsize')"
        />
        <DuiSelect
          :model-value="note.textAnchor"
          :options="anchorOptions"
          :label="t('game.windows.note.textAnchor')"
          size="sm"
          @update:model-value="patchNote({ textAnchor: $event })"
        />
        <DuiColorPicker
          :model-value="note.textColor"
          :label="t('game.windows.note.textColor')"
          @update:model-value="patchNote({ textColor: $event }, 'note:tcol')"
        />
      </div>
    </section>

    <section class="cfg-card">
      <DuiSwitch
        :model-value="note.global"
        :label="t('game.windows.note.global')"
        :description="t('game.windows.note.globalHint')"
        data-testid="note-global"
        @update:model-value="patchNote({ global: $event })"
      />
      <DuiSwitch
        v-if="editor.isGm()"
        :model-value="note.hidden"
        :label="t('game.windows.note.hidden')"
        @update:model-value="patchNote({ hidden: $event })"
      />
    </section>

    <div class="cfg-grid-2">
      <DuiNumberField
        :model-value="Math.round(note.x)"
        :label="t('game.windows.note.x')"
        :step="10"
        size="sm"
        @update:model-value="$event !== null && patchNote({ x: $event }, 'note:x')"
      />
      <DuiNumberField
        :model-value="Math.round(note.y)"
        :label="t('game.windows.note.y')"
        :step="10"
        size="sm"
        @update:model-value="$event !== null && patchNote({ y: $event }, 'note:y')"
      />
      <DuiNumberField
        :model-value="note.elevation"
        :label="t('game.windows.note.elevation')"
        :step="5"
        size="sm"
        @update:model-value="$event !== null && patchNote({ elevation: $event }, 'note:el')"
      />
      <DuiNumberField
        :model-value="note.sort"
        :label="t('game.windows.note.sort')"
        :step="1"
        size="sm"
        @update:model-value="
          $event !== null && patchNote({ sort: Math.round($event) }, 'note:sort')
        "
      />
    </div>

    <div class="cfg-footer">
      <DuiButton
        variant="danger"
        icon="trash-2"
        size="sm"
        @click="editor.deleteAndClose('note', objectId, windowId)"
      >
        {{ t('game.windows.deleteObject') }}
      </DuiButton>
      <DuiButton variant="secondary" size="sm" @click="windows.close(windowId)">
        {{ t('game.windows.close') }}
      </DuiButton>
    </div>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
<style scoped>
.icon-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(34px, 1fr));
  gap: 4px;
}

.icon-btn {
  display: grid;
  place-items: center;
  height: 34px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-bg);
  color: var(--dui-text-muted);
  cursor: pointer;
}

.icon-btn:hover,
.icon-btn:focus-visible {
  color: var(--dui-text);
  border-color: var(--dui-accent);
}

.icon-btn.chosen {
  color: var(--dui-accent);
  border-color: var(--dui-accent);
}

.icon-btn span {
  width: 24px;
  height: 24px;
  background: currentColor;
  mask-size: contain;
  mask-repeat: no-repeat;
}
</style>
