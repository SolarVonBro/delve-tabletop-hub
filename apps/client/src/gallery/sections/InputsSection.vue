<script setup lang="ts">
import {
  DuiColorPicker,
  DuiCombobox,
  DuiFilePicker,
  DuiNumberField,
  DuiSelect,
  DuiTextArea,
  DuiTextField,
  useI18n,
} from '@delve/ui';
import { computed, ref } from 'vue';
import GalleryBlock from '../GalleryBlock.vue';

const { t } = useI18n();
const worldName = ref('');
const search = ref('');
const password = ref('abc');
const speed = ref<number | null>(25);
const hp = ref<number | null>(58);
const notes = ref('');
const system = ref<string | null>('pf2e');
const creature = ref<number | null>(null);
const color = ref('#c9b07a');
const background = ref('');

const systems = computed(() => [
  {
    value: 'pf2e',
    label: t('gallery.inputs.systems.pf2e'),
    description: t('gallery.inputs.systems.pf2eDesc'),
    icon: 'dice-d20',
  },
  {
    value: 'dnd5e',
    label: t('gallery.inputs.systems.dnd5e'),
    description: t('gallery.inputs.systems.dnd5eDesc'),
    icon: 'dice-d20',
    disabled: true,
  },
  {
    value: 'none',
    label: t('gallery.inputs.systems.none'),
    description: t('gallery.inputs.systems.noneDesc'),
    icon: 'map',
  },
]);
const creatures = computed(() =>
  Array.from({ length: 400 }, (_, i) => ({
    value: i + 1,
    label: t('gallery.inputs.creatureN', { n: i + 1, level: (i % 25) - 1 }),
  })),
);
const PRESETS = [
  '#c9b07a',
  '#6fb3d9',
  '#8fbf6a',
  '#d98b6f',
  '#a98bd9',
  '#d9c26f',
  '#e06f6f',
  '#e6e4e0',
];
</script>

<template>
  <div class="grid">
    <GalleryBlock :title="t('gallery.inputs.text')">
      <DuiTextField
        v-model="worldName"
        :label="t('gallery.inputs.worldName')"
        :placeholder="t('gallery.inputs.worldNamePlaceholder')"
        :hint="t('gallery.inputs.worldNameHint')"
        required
      />
      <DuiTextField
        v-model="search"
        icon="search"
        :placeholder="t('gallery.inputs.search')"
        clearable
      />
      <DuiTextField
        v-model="password"
        type="password"
        :label="t('gallery.inputs.password')"
        :error="password.length < 4 ? t('gallery.inputs.passwordError') : undefined"
      />
      <DuiTextArea
        v-model="notes"
        :label="t('gallery.inputs.notes')"
        :placeholder="t('gallery.inputs.notesPlaceholder')"
      />
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.inputs.numbers')">
      <DuiNumberField
        v-model="speed"
        :label="t('gallery.inputs.speed')"
        :suffix="t('gallery.inputs.feet')"
        :min="0"
        :step="5"
      />
      <DuiNumberField v-model="hp" :label="t('gallery.inputs.hp')" :min="0" :max="999" />
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.inputs.lists')">
      <DuiSelect v-model="system" :options="systems" :label="t('gallery.inputs.system')" />
      <DuiCombobox v-model="creature" :options="creatures" :label="t('gallery.inputs.creature')" />
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.inputs.colorFile')">
      <DuiColorPicker v-model="color" :label="t('gallery.inputs.playerColor')" :presets="PRESETS" />
      <DuiFilePicker
        v-model="background"
        accept="image/*"
        :label="t('gallery.inputs.background')"
        :hint="t('gallery.inputs.backgroundHint')"
      />
    </GalleryBlock>
  </div>
</template>

<style scoped>
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(22rem, 1fr));
  gap: var(--dui-space-4);
}
</style>
