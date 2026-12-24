<script setup lang="ts">
import { DuiIcon, useI18n } from '@delve/ui';
import { PANEL_DICE, type QuickRoll } from '../../../state/chatDice';

defineProps<{ quick: readonly QuickRoll[] }>();

const emit = defineEmits<{
  roll: [faces: number, blind: boolean];
  /** Shift+click: the die goes into the text. */
  add: [faces: number];
  quick: [index: number];
}>();

const { t } = useI18n();

function onDie(ev: MouseEvent, faces: number): void {
  if (ev.shiftKey) emit('add', faces);
  else emit('roll', faces, ev.ctrlKey || ev.metaKey);
}
</script>

<template>
  <div class="dice-panel" role="toolbar" :aria-label="t('docs.chat.dicePanel')" data-testid="dice-panel">
    <button
      v-for="faces in PANEL_DICE"
      :key="faces"
      type="button"
      class="die"
      :class="{ hundred: faces === 100 }"
      :title="t('docs.chat.dieHint', { die: `d${faces}` })"
      :aria-label="`d${faces}`"
      :data-testid="`die-${faces}`"
      @click="onDie($event, faces)"
    >
      <template v-if="faces === 100">
        <DuiIcon name="dice-d10" :size="17" class="far" />
        <DuiIcon name="dice-d10" :size="17" class="near" />
      </template>
      <DuiIcon v-else :name="`dice-d${faces}`" :size="22" />
    </button>
    <template v-if="quick.length > 0">
      <span class="separator" />
      <button
        v-for="(roll, i) in quick"
        :key="roll.label"
        type="button"
        class="die flat"
        :title="roll.label"
        :aria-label="roll.label"
        :data-testid="`quick-roll-${i}`"
        @click="emit('quick', i)"
      >
        <DuiIcon name="dice-d20" :size="26" />
        <span>{{ roll.text }}</span>
      </button>
    </template>
  </div>
</template>

<style scoped>
.dice-panel {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 2px 4px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
}

.die {
  position: relative;
  display: flex;
  flex: 1 1 0;
  align-items: center;
  justify-content: center;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: var(--dui-radius-sm);
  background: none;
  color: var(--dui-text-secondary);
  cursor: pointer;
}

.die:hover,
.die:focus-visible {
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.hundred .far {
  margin-right: -6px;
  opacity: 0.55;
}

.separator {
  width: 1px;
  height: 20px;
  margin: 0 3px;
  background: var(--dui-border);
}

.flat :deep(svg) {
  opacity: 0.35;
}

.flat span {
  position: absolute;
  color: var(--dui-text);
  font-size: 13px;
  font-weight: 700;
}

.flat:hover span {
  color: var(--dui-accent);
}
</style>
