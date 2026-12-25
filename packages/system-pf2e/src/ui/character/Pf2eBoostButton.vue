<script setup lang="ts">
import { DuiIcon, useI18n } from '@delve/ui';
import type { BuilderButton } from './attributeBuilder.js';

/** One boost, flaw or key attribute in the attribute builder window. */
const props = defineProps<{
  type: 'boost' | 'flaw' | 'secondFlaw' | 'apex' | 'key';
  attribute: string;
  state: BuilderButton;
}>();
const emit = defineEmits<{ toggle: [] }>();
const { t } = useI18n();

function onClick(): void {
  if (!props.state.locked) emit('toggle');
}
</script>

<template>
  <button
    type="button"
    class="boost"
    :class="[type, { selected: state.selected, partial: state.partial, locked: state.locked }]"
    :disabled="state.disabled && !state.selected"
    :aria-pressed="state.selected"
    :aria-label="
      [
        t(`pf2e.character.boosts.${type}`),
        attribute,
        state.locked ? t('pf2e.character.boosts.locked') : '',
      ]
        .filter(Boolean)
        .join(' ')
    "
    @click="onClick"
  >
    <DuiIcon v-if="state.locked" name="lock" :size="11" />
    <DuiIcon v-else-if="type === 'key'" name="key-round" :size="11" />
    <span>
      {{
        type === 'secondFlaw'
          ? '×2'
          : t(`pf2e.character.boosts.${state.partial ? 'partial' : type}`)
      }}
    </span>
  </button>
</template>

<style scoped>
.boost {
  --tone: var(--dui-success);

  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 100%;
  min-height: 24px;
  padding: 0 4px;
  border: 1px solid var(--tone);
  border-radius: var(--dui-radius-sm);
  background: transparent;
  color: var(--tone);
  font: inherit;
  font-size: 0.7rem;
  font-weight: 600;
  cursor: pointer;
}

.flaw,
.secondFlaw {
  --tone: var(--dui-danger);
}

.key,
.apex {
  --tone: var(--dui-accent);
}

.boost:hover:not(:disabled, .selected) {
  background: var(--dui-hover);
}

.boost.selected:hover:not(:disabled, .locked) {
  filter: brightness(1.12);
}

.boost:focus-visible {
  outline: 2px solid var(--dui-accent);
  outline-offset: 1px;
}

.boost.selected {
  background: var(--tone);
  color: var(--dui-on-accent);
}

.boost.selected.partial {
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--tone);
  color: var(--tone);
}

.boost.locked {
  cursor: default;
  opacity: 0.8;
}

.boost:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
</style>
