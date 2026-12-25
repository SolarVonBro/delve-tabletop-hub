<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiEnrichedText, useI18n } from '@delve/ui';
import { formatTraitLabel } from '../../compendium/index.js';
import { descriptionOf, traitsOf } from '../../hud/shared.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';

/**
 * A row of the effects tab (`actors/partials/effects.hbs`): the picture posts it to the chat, the name
 * opens the text. What is changed about it stands in the slot.
 */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  /** `null` while the text of a condition is not loaded. */
  item: ItemDocument | null;
  name: string;
  img: string;
  locale: Pf2eLocale;
  /** Value in brackets after the name. */
  counter?: string | number | null;
  /** The players do not see it. */
  concealed?: boolean;
}>();
const emit = defineEmits<{ post: [] }>();
const { t } = useI18n();

const open = ref(false);
const src = computed(() => {
  const own = resolvePf2eIcon(props.img, 'effect');
  return props.ctx.imageUrl?.(own) ?? own;
});
const traits = computed(() => (props.item ? traitsOf(props.item) : []));
</script>

<template>
  <li :class="{ concealed }">
    <div class="row">
      <button
        type="button"
        class="icon"
        :aria-label="`${t('pf2e.common.toChat')}: ${name}`"
        :title="t('pf2e.common.toChat')"
        data-testid="pf2e-effect-chat"
        @click="emit('post')"
      >
        <img :src="src" alt="" loading="lazy" />
      </button>
      <span class="title">
        <button
          type="button"
          class="pf2e-link-btn name"
          :aria-expanded="open"
          data-testid="pf2e-effect-name"
          @click="open = !open"
        >
          {{ name }}
        </button>
        <span
          v-if="counter !== undefined && counter !== null"
          class="counter"
          data-testid="pf2e-effect-counter"
        >
          {{ `(${counter})` }}
        </span>
        <slot name="facts" />
      </span>
      <span class="controls"><slot /></span>
    </div>
    <slot name="under" />
    <div v-if="open" class="text" data-testid="pf2e-effect-text">
      <div v-if="traits.length > 0" class="pf2e-traits">
        <span v-for="slug in traits" :key="slug" class="pf2e-trait">
          {{ formatTraitLabel(slug, locale) }}
        </span>
      </div>
      <DuiEnrichedText
        v-if="item && descriptionOf(item)"
        :content="descriptionOf(item)"
        :is-gm="ctx.isGm"
        :origin="{ itemId: item.id }"
      />
      <p v-else class="pf2e-muted">{{ t('pf2e.effects.noText') }}</p>
    </div>
  </li>
</template>

<style scoped>
li {
  border-top: 1px solid var(--dui-divider);
}

.row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
}

.icon {
  flex: none;
  padding: 0;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  line-height: 0;
  cursor: pointer;
}

.icon img {
  width: 26px;
  height: 26px;
  object-fit: cover;
}

.concealed .icon {
  border-style: dashed;
  opacity: 0.6;
}

.concealed .name {
  font-style: italic;
}

.title {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 8px;
  min-width: 0;
}

.name {
  min-width: 0;
  text-align: left;
  overflow-wrap: anywhere;
}

.counter {
  color: var(--dui-accent);
  font-weight: 600;
}

.controls {
  display: flex;
  flex: none;
  align-items: center;
}

.text {
  margin-bottom: 8px;
  padding: 6px 10px;
  border-left: 2px solid var(--dui-border-brass);
  font-family: var(--dui-font-text);
  font-size: 0.86rem;
}

.text p {
  margin: 0;
}
</style>
