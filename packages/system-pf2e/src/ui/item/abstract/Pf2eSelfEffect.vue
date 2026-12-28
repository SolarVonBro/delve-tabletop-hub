<script setup lang="ts">
import { computed } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIcon, DuiIconButton, useI18n } from '@delve/ui';
import { rec, text } from '../../../hud/shared.js';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';
import { itemImageUrl } from '../itemSheet.js';
import Pf2eInfo from '../physical/Pf2eInfo.vue';
import { isOfWorld, useReferences } from '../references.js';

/** The effect that whoever uses the action or feat gets (`partials/self-applied-effect.hbs`). */
const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
  sys: Record<string, unknown>;
  locale: Pf2eLocale;
  /** Something is being dragged over the form. */
  over: boolean;
}>();
const emit = defineEmits<{ remove: [] }>();
const { t } = useI18n();

const own = computed(() => {
  const { uuid, name } = rec(props.sys.selfEffect);
  return text(uuid) ? { uuid: text(uuid), name: text(name) } : null;
});
const { find } = useReferences(
  props.ctx,
  () => (own.value ? [own.value.uuid] : []),
  () => props.locale,
);
const effect = computed(() => {
  if (!own.value) return null;
  const known = find.value(own.value.uuid);
  return {
    uuid: own.value.uuid,
    name: known?.name || own.value.name,
    img: itemImageUrl(props.ctx, known?.img, 'effect'),
  };
});
</script>

<template>
  <div class="pf2e-card" :class="{ over }" data-testid="pf2e-item-self-effect">
    <div class="pf2e-card-head">
      {{ t('pf2e.itemSheet.selfEffect') }}
      <Pf2eInfo :text="t('pf2e.itemSheet.selfEffectHint')" />
    </div>
    <div v-if="effect" class="pf2e-row">
      <img :src="effect.img" alt="" class="pf2e-entity-icon" loading="lazy" />
      <button
        type="button"
        class="pf2e-link-btn name"
        :disabled="!ctx.viewItem"
        :title="t('pf2e.itemSheet.openItem', { name: effect.name })"
        @click="ctx.viewItem?.(effect.uuid)"
      >
        {{ effect.name }}
      </button>
      <span v-if="isOfWorld(effect.uuid)" :title="t('pf2e.itemSheet.kitWorldItem')">
        <DuiIcon name="globe" :size="14" />
      </span>
      <DuiIconButton
        v-if="ctx.editable"
        icon="trash-2"
        size="sm"
        :label="t('pf2e.itemSheet.removeTag', { name: effect.name })"
        data-testid="pf2e-item-self-effect-remove"
        @click="emit('remove')"
      />
    </div>
    <span v-else class="pf2e-muted">
      {{ t(ctx.editable ? 'pf2e.itemSheet.dropEffect' : 'pf2e.itemSheet.noEffect') }}
    </span>
  </div>
</template>

<style scoped>
.over {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.name {
  flex: 1;
  min-width: 0;
  padding: 0;
  overflow-wrap: anywhere;
  text-align: left;
  color: inherit;
  font: inherit;
  background: none;
  border: 0;
  cursor: pointer;
}

.name:disabled {
  cursor: default;
}
</style>
