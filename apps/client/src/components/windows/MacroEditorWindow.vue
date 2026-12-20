<script setup lang="ts">
import { computed, ref } from 'vue';
import type { MacroController, MacroDocument } from '@delve/shared';
import {
  DuiButton,
  DuiSelect,
  DuiTextArea,
  DuiTextField,
  pushToast,
  useI18n,
  useWindows,
  type SelectOption,
} from '@delve/ui';

const props = defineProps<{
  macroCtrl: MacroController;
  macroId: string | null;
  onSaved: (doc: MacroDocument) => void;
  onExecute: (macroId: string) => void;
  onBindHotbar: (doc: MacroDocument) => void;
  windowId: string;
}>();

const { t } = useI18n();
const windows = useWindows();

const existing = props.macroId ? props.macroCtrl.getMacro(props.macroId) : null;

const name = ref(existing?.name ?? t('docs.macros.newTitle'));
const type = ref<MacroDocument['type']>(existing?.type ?? 'chat');
const command = ref(existing?.command ?? '/r 1d20+5');

const typeOptions = computed<SelectOption<MacroDocument['type']>[]>(() => [
  { value: 'chat', label: t('docs.macros.types.chat') },
  { value: 'script', label: t('docs.macros.types.script') },
  { value: 'visual', label: t('docs.macros.types.visual') },
]);

function saveMacro(): MacroDocument {
  const cleanName = name.value.trim() || t('docs.macros.newTitle');
  if (props.macroId && props.macroCtrl.getMacro(props.macroId)) {
    const updated = props.macroCtrl.updateMacro(props.macroId, {
      name: cleanName,
      type: type.value,
      command: command.value,
    })!;
    props.onSaved(updated);
    pushToast({ tone: 'success', title: t('docs.macros.savedToast') });
    return updated;
  }
  const created = props.macroCtrl.createMacro({
    name: cleanName,
    type: type.value,
    command: command.value,
  });
  props.onSaved(created);
  pushToast({ tone: 'success', title: t('docs.macros.savedToast') });
  return created;
}

function handleSaveAndClose(): void {
  saveMacro();
  void windows.close(props.windowId);
}

function handleRunNow(): void {
  const doc = saveMacro();
  props.onExecute(doc.id);
}

function handleBind(): void {
  const doc = saveMacro();
  props.onBindHotbar(doc);
}
</script>

<template>
  <div class="cfg-win">
    <div class="cfg-grid-2">
      <DuiTextField v-model="name" :label="t('docs.macros.name')" size="sm" />
      <DuiSelect v-model="type" :options="typeOptions" :label="t('docs.macros.type')" size="sm" />
    </div>

    <DuiTextArea v-model="command" :label="t('docs.macros.command')" :rows="9" />

    <div class="cfg-footer">
      <div class="cfg-row">
        <DuiButton variant="secondary" icon="play" size="sm" @click="handleRunNow">
          {{ t('docs.macros.runNow') }}
        </DuiButton>
        <DuiButton variant="secondary" icon="plus" size="sm" @click="handleBind">
          {{ t('docs.macros.bindHotbar') }}
        </DuiButton>
      </div>
      <div class="cfg-row">
        <DuiButton variant="secondary" size="sm" @click="windows.close(windowId)">
          {{ t('game.windows.close') }}
        </DuiButton>
        <DuiButton variant="primary" icon="check" size="sm" @click="handleSaveAndClose">
          {{ t('docs.macros.save') }}
        </DuiButton>
      </div>
    </div>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
