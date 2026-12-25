<script setup lang="ts">
import { computed } from 'vue';
import { useI18n, useWindowControls } from '@delve/ui';
import { displaySrc } from '../../state/portraits';

const props = defineProps<{
  windowId: string;
  src: string;
  title: string;
  /** Shows the picture to the players; only the host of the game can. */
  onShare?: () => void;
}>();
const { t } = useI18n();

const url = computed(() => displaySrc(props.src));

useWindowControls(() =>
  props.onShare
    ? [{ id: 'share', icon: 'eye', label: t('game.image.show'), onClick: () => props.onShare?.() }]
    : [],
);
</script>

<template>
  <div class="picture" data-testid="image-window">
    <img v-if="url" :src="url" :alt="title" />
    <p v-else>{{ t('game.image.fromLibrary') }}</p>
  </div>
</template>

<style scoped>
.picture {
  display: grid;
  place-items: center;
  height: 100%;
  padding: var(--dui-space-2);
  background: var(--dui-sunken);
}

img {
  max-width: 100%;
  max-height: 100%;
  min-height: 0;
  object-fit: contain;
}

p {
  color: var(--dui-text-muted);
}
</style>
