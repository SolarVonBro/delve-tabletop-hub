<script setup lang="ts">
import { computed, ref } from 'vue';
import type { DamageRoll } from '@delve/shared';
import type { ShieldOption } from '@delve/sdk';
import { DuiIcon, useI18n } from '@delve/ui';

/**
 * What to do with a damage roll (`damage-application` of `foundryvtt/pf2e`): it goes to the selected
 * creatures. Shift asks for a bonus or a penalty first. Every roll of a card has buttons of its own.
 */
const props = defineProps<{
  roll: Record<string, unknown>;
  /** Shields to choose from; `null` when no creature is selected. */
  blockingShields?: () => readonly ShieldOption[] | null;
}>();
const emit = defineEmits<{
  apply: [choice: { multiplier: number; adjust: boolean; shieldBlock?: string | true }];
}>();
const { t } = useI18n();

const parts = computed(() => (props.roll['damage'] as DamageRoll | undefined)?.parts ?? []);
const isSplash = computed(() => props.roll['splashOnly'] === true);
const kinds = computed<readonly string[]>(() => {
  if (parts.value.length > 0) return [...new Set(parts.value.flatMap((part) => part.kinds))];
  return props.roll['damageType'] === 'healing' ? ['healing'] : ['damage'];
});
const canBlock = computed(
  () => !isSplash.value && (parts.value.length === 0 || parts.value.some((part) => !part.persistent) || props.roll['hitsSpeaker'] === true),
);

interface DamageButton {
  readonly key: 'full' | 'half' | 'double' | 'healing';
  readonly multiplier: number;
  readonly label: string;
  readonly icon?: string;
}
const buttons = computed((): DamageButton[] => [
  ...(kinds.value.includes('damage')
    ? ([
        {
          key: 'full',
          multiplier: 1,
          label: t(isSplash.value ? 'docs.chat.applySplash' : 'docs.chat.applyDamage'),
        },
        { key: 'half', multiplier: 0.5, label: t('docs.chat.applyHalf') },
        { key: 'double', multiplier: 2, label: t('docs.chat.applyDouble') },
      ] as const)
    : []),
  ...(kinds.value.includes('healing')
    ? ([{ key: 'healing', multiplier: -1, label: t('docs.chat.applyHeal'), icon: 'heart' }] as const)
    : []),
]);

const shield = ref<string | true | null>(null);
const shields = ref<readonly ShieldOption[]>([]);

function toggleShield(): void {
  const options = props.blockingShields?.() ?? null;
  if (!options) return;
  const chosen = shield.value;
  const listed = shields.value.length > 0;
  shield.value = null;
  shields.value = [];
  if (options.length > 1) {
    // Pressed again, it asks once more; an open list closes
    if (!listed) shields.value = options;
  } else if (!chosen) shield.value = true;
}

function choose(id: string): void {
  shield.value = id;
  shields.value = [];
}

function apply({ multiplier }: DamageButton, ev: MouseEvent): void {
  const shieldBlock = multiplier > 0 ? shield.value : null;
  emit('apply', { multiplier, adjust: ev.shiftKey, ...(shieldBlock ? { shieldBlock } : {}) });
  shield.value = null;
  shields.value = [];
}
</script>

<template>
  <div class="damage-buttons" data-testid="chat-damage-buttons">
    <button
      v-for="button in buttons"
      :key="button.key"
      type="button"
      class="chat-btn"
      :class="{ heal: button.key === 'healing' }"
      :title="`${t(`docs.chat.damageHint.${button.key}`)}\n${t('docs.chat.damageHint.adjust')}`"
      :data-testid="`chat-apply-${button.key}`"
      @click="apply(button, $event)"
    >
      <DuiIcon v-if="button.icon" :name="button.icon" :size="12" />
      <span>{{ button.label }}</span>
    </button>
    <button
      v-if="canBlock && kinds.includes('damage')"
      type="button"
      class="chat-btn shield"
      :class="{ active: shield !== null }"
      :aria-pressed="shield !== null"
      :title="t('docs.chat.damageHint.shield')"
      data-testid="chat-shield-block"
      @click="toggleShield"
    >
      <DuiIcon name="shield" :size="12" />
      <span>{{ t('docs.chat.shieldBlock') }}</span>
    </button>
    <fieldset v-if="shields.length > 0" class="shields" data-testid="chat-shields">
      <legend>{{ t('docs.chat.chooseShield') }}</legend>
      <button v-for="option in shields" :key="option.id" type="button" class="option" @click="choose(option.id)">
        <span>{{ option.name }}</span>
        <small>{{ option.hint }}</small>
      </button>
    </fieldset>
  </div>
</template>

<style scoped src="./buttons.css"></style>
<style scoped>
.damage-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
}

.chat-btn.shield:hover {
  border-color: var(--dui-info);
  color: var(--dui-info);
}

.chat-btn.shield.active {
  border-color: var(--dui-info);
  background: color-mix(in srgb, var(--dui-info) 22%, transparent);
  color: var(--dui-text);
}

.shields {
  display: grid;
  flex: 1 1 100%;
  gap: 2px;
  margin: 0;
  padding: 4px 6px 6px;
  border: 1px solid var(--dui-info);
  border-radius: var(--dui-radius-sm);
}

.shields legend {
  padding: 0 4px;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
}

.option {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 3px 6px;
  border: 0;
  border-radius: var(--dui-radius-sm);
  background: transparent;
  color: var(--dui-text);
  font: inherit;
  font-size: var(--dui-text-sm);
  text-align: left;
  cursor: pointer;
}

.option:hover,
.option:focus-visible {
  background: var(--dui-accent-soft);
}

.option small {
  color: var(--dui-text-muted);
  white-space: nowrap;
}
</style>
