<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { ChatMessageDocument } from '@delve/shared';
import { useI18n } from '@delve/ui';
import ChatMessageCard from './ChatMessageCard.vue';
import type { ChatCardContext } from './chatContext';

/** One message in a window of its own; it stays up to date with the log. */
const props = defineProps<{
  messageId: string;
  getMessages: () => readonly ChatMessageDocument[];
  getContext: () => ChatCardContext;
  handlers: Record<string, (...args: never[]) => void>;
}>();

const { t } = useI18n();
const message = computed(() => props.getMessages().find((msg) => msg.id === props.messageId));
const now = ref(Date.now());
const clock = window.setInterval(() => (now.value = Date.now()), 30_000);
onBeforeUnmount(() => window.clearInterval(clock));
</script>

<template>
  <div class="message-window" data-testid="chat-message-window">
    <ChatMessageCard
      v-if="message"
      :msg="message"
      :context="getContext()"
      :now="now"
      v-on="handlers"
    />
    <p v-else class="gone">{{ t('docs.chat.messageGone') }}</p>
  </div>
</template>

<style scoped>
.message-window {
  height: 100%;
  overflow-y: auto;
  padding: 8px;
}

.gone {
  margin: 24px 0;
  color: var(--dui-text-muted);
  text-align: center;
}
</style>
