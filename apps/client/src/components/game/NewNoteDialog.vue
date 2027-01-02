<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  DuiButton,
  DuiDialog,
  DuiSelect,
  DuiSwitch,
  DuiTextField,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import type { FolderDocument } from '@delve/shared';

/** The name of a new map note, and whether it gets a journal entry (`note/create.hbs` of Foundry). */
export interface NewNote {
  name: string;
  /** Makes a journal entry for it, in this folder. */
  entry: { folder: string | null } | null;
}

const props = defineProps<{
  /** The person may create journal entries. */
  withEntry: boolean;
  folders: readonly FolderDocument[];
}>();
const emit = defineEmits<{ confirm: [note: NewNote]; cancel: [] }>();
const { t } = useI18n();

const name = ref('');
const makesEntry = ref(props.withEntry);
const folder = ref('');
const folderOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('game.newNote.noFolder') },
  ...props.folders.map(({ id, name: label }) => ({ value: id, label })),
]);

function confirm(): void {
  emit('confirm', {
    name: name.value.trim(),
    entry: makesEntry.value ? { folder: folder.value || null } : null,
  });
}
</script>

<template>
  <DuiDialog
    open
    size="sm"
    :title="t('game.newNote.title')"
    initial-focus="input"
    @close="emit('cancel')"
  >
    <form id="new-note" class="new-note" data-testid="new-note" @submit.prevent="confirm">
      <DuiTextField
        v-model="name"
        :label="t('game.newNote.name')"
        :placeholder="t('game.newNote.namePlaceholder')"
      />
      <template v-if="withEntry">
        <DuiSwitch v-model="makesEntry" :label="t('game.newNote.makeEntry')" />
        <DuiSelect
          v-if="folders.length > 0"
          v-model="folder"
          :options="folderOptions"
          :label="t('game.newNote.folder')"
          :disabled="!makesEntry"
        />
      </template>
    </form>
    <template #footer>
      <DuiButton variant="ghost" @click="emit('cancel')">{{ t('game.newNote.cancel') }}</DuiButton>
      <DuiButton type="submit" form="new-note" data-testid="new-note-ok">
        {{ t('game.newNote.create') }}
      </DuiButton>
    </template>
  </DuiDialog>
</template>

<style scoped>
.new-note {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
}
</style>
