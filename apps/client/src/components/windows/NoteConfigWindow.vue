<script setup lang="ts">
import { computed } from 'vue';
import {
  DuiButton,
  DuiColorPicker,
  DuiNumberField,
  DuiSelect,
  DuiSwitch,
  DuiTextField,
  useI18n,
  useWindows,
  type SelectOption,
} from '@delve/ui';
import type { NoteDocument } from '@delve/shared';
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

const journalOptions = computed<SelectOption<string>[]>(() => {
  void props.editor.revision.value;
  return [
    { value: '', label: t('game.windows.none') },
    ...props.editor.getJournals().map((j) => ({ value: j.id, label: j.name })),
  ];
});

function patchNote(patch: Partial<NoteDocument>, coalesceKey?: string): void {
  props.editor.engine.updateNote(props.objectId, patch);
  props.editor.commitSceneChange(t('game.history.objectEdit'), coalesceKey);
}
</script>

<template>
  <div v-if="note" class="cfg-win">
    <DuiTextField
      :model-value="note.text"
      :label="t('game.windows.note.text')"
      size="sm"
      @update:model-value="patchNote({ text: $event }, 'note:text')"
    />

    <DuiSelect
      v-if="journalOptions.length > 1"
      :model-value="note.entryId ?? ''"
      :options="journalOptions"
      :label="t('game.windows.note.entry')"
      size="sm"
      @update:model-value="patchNote({ entryId: $event || null })"
    />

    <div class="cfg-grid-3">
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
    </div>

    <div class="cfg-grid-2">
      <DuiNumberField
        :model-value="note.iconSize"
        :label="t('game.windows.note.iconSize')"
        :min="16"
        :max="96"
        :step="4"
        size="sm"
        @update:model-value="$event !== null && patchNote({ iconSize: $event }, 'note:isize')"
      />
      <DuiNumberField
        :model-value="note.fontSize"
        :label="t('game.windows.note.fontSize')"
        :min="10"
        :max="48"
        :step="2"
        size="sm"
        @update:model-value="$event !== null && patchNote({ fontSize: $event }, 'note:fsize')"
      />
      <DuiColorPicker
        :model-value="note.iconTint ?? '#c9b07a'"
        :label="t('game.windows.note.iconTint')"
        @update:model-value="patchNote({ iconTint: $event }, 'note:itint')"
      />
      <DuiColorPicker
        :model-value="note.textColor"
        :label="t('game.windows.note.textColor')"
        @update:model-value="patchNote({ textColor: $event }, 'note:tcol')"
      />
    </div>

    <DuiSwitch
      v-if="editor.isGm()"
      :model-value="note.hidden"
      :label="t('game.windows.note.hidden')"
      @update:model-value="patchNote({ hidden: $event })"
    />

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
