<script setup lang="ts">
import { computed } from 'vue';
import type { CardsDocument } from '@delve/shared';
import { DuiBadge, DuiButton, DuiIcon, DuiIconButton, useI18n } from '@delve/ui';

const props = defineProps<{
  stacks: readonly CardsDocument[];
  isGm: boolean;
}>();

const emit = defineEmits<{
  'create-preset': [preset: 'hero-points' | 'crit-fumble' | 'harrow'];
  'shuffle-deck': [id: string];
  'deal-card': [payload: { fromId: string; toId: string }];
  'play-card': [payload: { fromId: string; toId: string; cardId: string }];
  'flip-card': [payload: { stackId: string; cardId: string }];
  'recall-deck': [id: string];
}>();

const { t } = useI18n();

const firstHandId = computed(() => props.stacks.find((s) => s.type === 'hand')?.id ?? null);
const firstPileId = computed(() => props.stacks.find((s) => s.type === 'pile')?.id ?? null);
</script>

<template>
  <section class="cards-tab">
    <div v-if="isGm" class="preset-row">
      <DuiButton
        variant="secondary"
        icon="sparkles"
        size="sm"
        @click="emit('create-preset', 'hero-points')"
      >
        {{ t('docs.cards.presetHero') }}
      </DuiButton>
      <DuiButton
        variant="secondary"
        icon="swords"
        size="sm"
        @click="emit('create-preset', 'crit-fumble')"
      >
        {{ t('docs.cards.presetCrit') }}
      </DuiButton>
      <DuiButton
        variant="secondary"
        icon="layers"
        size="sm"
        @click="emit('create-preset', 'harrow')"
      >
        {{ t('docs.cards.presetHarrow') }}
      </DuiButton>
    </div>

    <div class="stacks-list">
      <div v-if="stacks.length === 0" class="tab-empty">
        <DuiIcon name="layers" :size="20" />
        <span>{{ t('docs.cards.empty') }}</span>
      </div>

      <div v-for="stack in stacks" :key="stack.id" class="stack-card">
        <div class="stack-head">
          <strong>{{ stack.name }}</strong>
          <DuiBadge>{{ t('docs.cards.cardsCount', { count: stack.cards.length }) }}</DuiBadge>
        </div>

        <div class="stack-actions">
          <DuiButton
            v-if="stack.type === 'deck'"
            variant="secondary"
            icon="refresh-cw"
            size="sm"
            @click="emit('shuffle-deck', stack.id)"
          >
            {{ t('docs.cards.shuffle') }}
          </DuiButton>
          <DuiButton
            v-if="stack.type === 'deck' && firstHandId"
            variant="primary"
            icon="hand"
            size="sm"
            @click="emit('deal-card', { fromId: stack.id, toId: firstHandId })"
          >
            {{ t('docs.cards.deal') }}
          </DuiButton>
          <DuiButton
            v-if="stack.type === 'deck'"
            variant="ghost"
            size="sm"
            @click="emit('recall-deck', stack.id)"
          >
            {{ t('docs.cards.recall') }}
          </DuiButton>
        </div>

        <div v-if="stack.type === 'hand' && stack.cards.length > 0" class="hand-cards">
          <div v-for="card in stack.cards" :key="card.id" class="hand-row">
            <span>{{ card.name }}</span>
            <div class="hand-btns">
              <DuiIconButton
                icon="rotate-cw"
                size="sm"
                :label="t('docs.cards.flip')"
                @click="emit('flip-card', { stackId: stack.id, cardId: card.id })"
              />
              <DuiButton
                v-if="firstPileId"
                variant="secondary"
                size="sm"
                @click="emit('play-card', { fromId: stack.id, toId: firstPileId, cardId: card.id })"
              >
                {{ t('docs.cards.play') }}
              </DuiButton>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.cards-tab {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  gap: 8px;
}

.preset-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 8px 8px 0;
}

.stacks-list {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 0 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.stack-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-radius: var(--dui-radius-md);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
}

.stack-head,
.stack-actions,
.hand-row,
.hand-btns {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}

.hand-cards {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 6px;
  border-top: 1px solid var(--dui-border);
  font-size: var(--dui-text-xs);
}

.tab-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 32px 12px;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-sm);
  text-align: center;
}
</style>
