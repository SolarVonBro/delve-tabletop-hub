<script setup lang="ts">
import { computed } from 'vue';
import { heraldicPortraitDataUrl, type ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIcon, DuiIconButton, useI18n } from '@delve/ui';

/** Picture of a chest, a shop or a dead creature. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  name: string;
  isDead?: boolean;
}>();
const { t } = useI18n();

const src = computed(() => {
  const { img, id } = props.actor;
  const own = img && (props.ctx.imageUrl?.(img) ?? img);
  return own || heraldicPortraitDataUrl({ seed: id, name: props.name, size: 256 });
});
const canPick = computed(() => props.ctx.editable && props.ctx.openFilePicker !== undefined);

function pick(): void {
  if (!canPick.value) return;
  props.ctx.openFilePicker?.({
    accept: 'image',
    onPick: (img) => props.ctx.updateDocument({ img }),
  });
}
const show = (): void => props.ctx.showImage?.({ src: props.actor.img!, title: props.name });
</script>

<template>
  <div class="portrait" :class="{ dead: isDead }">
    <button
      type="button"
      class="image"
      :disabled="!canPick"
      :aria-label="canPick ? t('pf2e.character.changePortrait') : name"
      :title="canPick ? t('pf2e.character.changePortrait') : undefined"
      data-testid="pf2e-portrait-btn"
      @click="pick"
    >
      <img :src="src" :alt="name" />
      <DuiIcon v-if="isDead" class="skull" name="skull" :size="72" />
    </button>
    <DuiIconButton
      v-if="ctx.showImage && actor.img"
      class="show"
      icon="image"
      size="sm"
      :label="t('pf2e.character.showPortrait')"
      data-testid="pf2e-portrait-show"
      @click="show"
    />
  </div>
</template>

<style scoped>
.portrait {
  position: relative;
  flex: none;
  line-height: 0;
}

.image {
  position: relative;
  width: 100%;
  padding: 0;
  overflow: hidden;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-panel);
  cursor: pointer;
}

.image:disabled {
  cursor: default;
}

img {
  width: 100%;
  height: 150px;
  object-fit: contain;
}

.dead img {
  filter: grayscale(0.8);
  opacity: 0.45;
}

.skull {
  position: absolute;
  inset: 0;
  margin: auto;
  color: var(--dui-text);
}

.show {
  position: absolute;
  right: 5px;
  bottom: 5px;
  background: var(--dui-panel);
}
</style>
