<script setup lang="ts">
import { DuiCheckbox, DuiRadioGroup, DuiSlider, DuiSwitch, useI18n } from '@delve/ui';
import { computed, ref } from 'vue';
import GalleryBlock from '../GalleryBlock.vue';

const { t, n } = useI18n();
const snap = ref(true);
const fog = ref(false);
const diceSound = ref(true);
const reduceMotion = ref(false);
const perf = ref('balanced');
const volume = ref(60);
const darkness = ref(0.4);

const all = computed({
  get: () => snap.value && fog.value,
  set: (v: boolean) => {
    snap.value = v;
    fog.value = v;
  },
});
const perfOptions = computed(() =>
  ['ultra', 'balanced', 'eco'].map((id) => ({
    value: id,
    label: t(`gallery.choice.${id}`),
    description: t(`gallery.choice.${id}Desc`),
  })),
);
</script>

<template>
  <div class="grid">
    <GalleryBlock :title="t('gallery.choice.checkboxes')">
      <DuiCheckbox
        v-model="all"
        :indeterminate="snap !== fog"
        :label="t('gallery.choice.allLayers')"
      />
      <div class="nested">
        <DuiCheckbox
          v-model="snap"
          :label="t('gallery.choice.snap')"
          :description="t('gallery.choice.snapDesc')"
        />
        <DuiCheckbox v-model="fog" :label="t('gallery.choice.fog')" />
      </div>
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.choice.switches')">
      <DuiSwitch v-model="diceSound" :label="t('gallery.choice.diceSound')" />
      <DuiSwitch
        v-model="reduceMotion"
        :label="t('gallery.choice.reduceMotion')"
        :description="t('gallery.choice.reduceMotionDesc')"
      />
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.choice.radios')">
      <DuiRadioGroup v-model="perf" :options="perfOptions" :label="t('gallery.choice.perf')" />
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.choice.sliders')">
      <DuiSlider
        v-model="volume"
        :label="t('gallery.choice.volume')"
        :format="(v: number) => `${v}%`"
      />
      <DuiSlider
        v-model="darkness"
        :min="0"
        :max="1"
        :step="0.05"
        :label="t('gallery.choice.darkness')"
        :format="(v: number) => n(v, { style: 'percent' })"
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
.nested {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
  padding-left: var(--dui-space-6);
}
</style>
