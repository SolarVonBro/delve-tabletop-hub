<script setup lang="ts">
import { computed } from 'vue';
import { DuiButton, useI18n } from '@delve/ui';
import type { TradeRequest } from '../../state/trading';

/** Somebody asks for a trade or gives a present; the host waits half a minute for the answer. */
const props = defineProps<{
  windowId: string;
  request: TradeRequest;
  locale: () => 'ru' | 'en';
  onAnswer: (accepted: boolean) => void;
}>();
const { t } = useI18n();

const text = computed(() => {
  const { self, trader, user, gift } = props.request;
  const names = { self, trader, user };
  if (!gift) return t('game.trade.ask.text', names);
  const item = gift.name[props.locale()];
  return t('game.trade.ask.giftText', { ...names, item, quantity: gift.quantity });
});
</script>

<template>
  <div class="trade-request" data-testid="trade-request">
    <div class="question">
      <img v-if="request.gift" :src="request.gift.img" alt="" />
      <p>{{ text }}</p>
    </div>
    <footer>
      <DuiButton
        variant="primary"
        icon="check"
        autofocus
        data-testid="trade-request-yes"
        @click="onAnswer(true)"
      >
        {{ t('game.trade.ask.yes') }}
      </DuiButton>
      <DuiButton icon="x" data-testid="trade-request-no" @click="onAnswer(false)">
        {{ t('game.trade.ask.no') }}
      </DuiButton>
    </footer>
  </div>
</template>

<style scoped>
.trade-request {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: var(--dui-space-3);
  height: 100%;
  padding: var(--dui-space-4);
}

.question {
  display: flex;
  align-items: center;
  gap: var(--dui-space-3);
  min-height: 0;
  overflow: auto;
}

img {
  flex: none;
  width: 40px;
  height: 40px;
  object-fit: contain;
}

p {
  margin: 0;
  overflow-wrap: anywhere;
}

footer {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--dui-space-2);
}
</style>
