<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ChatMessageDocument, RollMode } from '@delve/shared';
import { DuiButton, DuiIcon, DuiIconButton, useI18n } from '@delve/ui';
import ChatMessageCard from './chat/ChatMessageCard.vue';
import DicePanel from './chat/DicePanel.vue';
import { addDieToText, type QuickRoll } from '../../state/chatDice';
import { useMeasuredFeed, useSentHistory } from './chat/chatFeed';
import type { ChatCardAction, ChatCardContext, ChatMessageCommand, DamageOutcome } from './chat/chatContext';

const props = defineProps<
  {
    messages: readonly ChatMessageDocument[];
    rollMode: RollMode;
    /** Checks beside the dice; without a list there is no panel of dice. */
    quickRolls?: readonly QuickRoll[] | null;
  } & ChatCardContext
>();

const emit = defineEmits<{
  'change-roll-mode': [mode: RollMode];
  /** `giveBack` puts the text into the box again: it could not be posted. */
  'send-chat': [text: string, giveBack: () => void];
  'roll-damage': [messageId: string, outcome?: DamageOutcome];
  'chat-action': [action: ChatCardAction];
  'message-command': [messageId: string, command: ChatMessageCommand];
  'roll-die': [faces: number, blind: boolean];
  'quick-roll': [index: number];
  'export-chat': [];
  'clear-chat': [];
}>();

const { t } = useI18n();
const draft = ref('');
const feedRef = ref<HTMLElement | null>(null);
const inputRef = ref<HTMLTextAreaElement | null>(null);

const MODES: readonly { readonly value: RollMode; readonly icon: string }[] = [
  { value: 'public', icon: 'globe' },
  { value: 'gmroll', icon: 'user-lock' },
  { value: 'blindroll', icon: 'eye-off' },
  { value: 'selfroll', icon: 'user' },
];

// ---------------------------------------------------------------------------
// Feed
// ---------------------------------------------------------------------------

const feed = useMeasuredFeed(() => props.messages);
const visible = feed.window;
/** The reader is at the newest message; the feed then follows new ones, however tall they are. */
const atBottom = ref(true);

function stickToBottom(): void {
  const el = feedRef.value;
  if (el) el.scrollTop = el.scrollHeight;
}

async function jumpToBottom(): Promise<void> {
  atBottom.value = true;
  feed.scrollTop.value = Number.MAX_SAFE_INTEGER;
  await nextTick();
  stickToBottom();
}

watch(
  () => props.messages,
  (next, prev) => {
    const newest = next.at(-1);
    const isNew = newest !== undefined && newest.id !== prev.at(-1)?.id;
    if (atBottom.value || (isNew && newest.author === props.viewerId)) void jumpToBottom();
  },
);

function onScroll(ev: Event): void {
  const el = ev.target as HTMLElement;
  feed.scrollTop.value = el.scrollTop;
  atBottom.value = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
}

/** Cards change their height when their picture loads or their dice are opened. */
const sizes =
  typeof ResizeObserver === 'undefined'
    ? null
    : new ResizeObserver((entries) => {
        for (const { target } of entries) {
          const el = target as HTMLElement;
          if (el === feedRef.value) feed.viewHeight.value = el.clientHeight;
          else if (el.dataset['id']) feed.measure(el.dataset['id'], el.offsetHeight - 8);
        }
        if (atBottom.value) void nextTick(stickToBottom);
      });

const vMeasured = {
  mounted: (el: HTMLElement) => sizes?.observe(el),
  unmounted: (el: HTMLElement) => sizes?.unobserve(el),
};

// "5 minutes ago" moves on by itself
const now = ref(Date.now());
const clock = window.setInterval(() => (now.value = Date.now()), 30_000);

onMounted(() => {
  if (feedRef.value) sizes?.observe(feedRef.value);
  void jumpToBottom();
});
onBeforeUnmount(() => {
  sizes?.disconnect();
  window.clearInterval(clock);
});

/** Every field by name: a forgotten one is a type error, and new messages do not redraw the cards. */
const context = computed((): { [K in keyof Required<ChatCardContext>]: ChatCardContext[K] } => ({
  isGm: props.isGm,
  viewerId: props.viewerId,
  resolveEntityIcon: props.resolveEntityIcon,
  traitLabel: props.traitLabel,
  damageKinds: props.damageKinds,
  viewerIsOwnerOf: props.viewerIsOwnerOf,
  canUseCard: props.canUseCard,
  rerollsOf: props.rerollsOf,
  hasSelection: props.hasSelection,
  blockingShields: props.blockingShields,
  hasTemplate: props.hasTemplate,
  initiativeOf: props.initiativeOf,
  onHover: props.onHover,
  findSpeaker: props.findSpeaker,
  portraitOf: props.portraitOf,
  userOf: props.userOf,
}));

// ---------------------------------------------------------------------------
// Composer
// ---------------------------------------------------------------------------

const history = useSentHistory();
/** Text the arrows put into the box; once it is edited the arrows move the cursor again. */
let recalled: string | null = null;

function submit(): void {
  const text = draft.value.trim();
  if (!text) return;
  draft.value = '';
  recalled = null;
  history.push(text);
  emit('send-chat', text, () => {
    if (!draft.value) draft.value = text;
  });
}

function recall(ev: KeyboardEvent, direction: -1 | 1): void {
  if (draft.value !== '' && draft.value !== recalled) return;
  const text = history.step(direction, draft.value);
  if (text === null) return;
  ev.preventDefault();
  draft.value = text;
  recalled = text;
}

function addDie(faces: number): void {
  draft.value = addDieToText(draft.value, faces);
  inputRef.value?.focus();
}

defineExpose({ focusInput: () => inputRef.value?.focus() });
</script>

<template>
  <section class="chat-tab">
    <div class="feed-wrap">
      <div ref="feedRef" class="chat-feed" data-testid="chat-feed" @scroll="onScroll">
        <div v-if="messages.length === 0" class="chat-empty">
          <DuiIcon name="message-square" :size="20" />
          <span>{{ t('docs.chat.empty') }}</span>
        </div>
        <template v-else>
          <div :style="{ height: `${visible.topSpacer}px` }" />
          <div v-for="msg in visible.items" :key="msg.id" v-measured :data-id="msg.id" class="feed-item">
            <ChatMessageCard
              :msg="msg"
              :context="context"
              :now="now"
              @roll-damage="(id, outcome) => emit('roll-damage', id, outcome)"
              @chat-action="emit('chat-action', $event)"
              @command="(id, command) => emit('message-command', id, command)"
            />
          </div>
          <div :style="{ height: `${visible.bottomSpacer}px` }" />
        </template>
      </div>
      <button
        v-if="!atBottom && messages.length > 0"
        type="button"
        class="to-bottom"
        data-testid="chat-to-bottom"
        @click="jumpToBottom"
      >
        <DuiIcon name="chevrons-down" :size="14" />
        <span>{{ t('docs.chat.toBottom') }}</span>
      </button>
    </div>

    <footer class="chat-composer">
      <DicePanel
        v-if="quickRolls"
        :quick="quickRolls"
        @roll="(faces, blind) => emit('roll-die', faces, blind)"
        @quick="emit('quick-roll', $event)"
        @add="addDie"
      />
      <div class="composer-bar">
        <div class="composer-icons" role="radiogroup" :aria-label="t('docs.chat.modeLabel')">
          <DuiIconButton
            v-for="mode in MODES"
            :key="mode.value"
            :icon="mode.icon"
            size="sm"
            class="mode"
            role="radio"
            :class="{ on: rollMode === mode.value }"
            :aria-checked="rollMode === mode.value"
            :label="t(`docs.chat.modes.${mode.value}`)"
            :data-testid="`chat-mode-${mode.value}`"
            @click="emit('change-roll-mode', mode.value)"
          />
        </div>
        <div class="composer-icons">
          <DuiIconButton
            icon="download"
            size="sm"
            :label="t('docs.chat.exportLog')"
            @click="emit('export-chat')"
          />
          <DuiIconButton
            v-if="isGm"
            icon="trash-2"
            size="sm"
            :label="t('docs.chat.clearLog')"
            data-testid="chat-clear"
            @click="emit('clear-chat')"
          />
        </div>
      </div>

      <div class="composer-input">
        <textarea
          ref="inputRef"
          v-model="draft"
          rows="2"
          class="chat-textarea"
          :placeholder="t('docs.chat.placeholder')"
          :aria-label="t('docs.chat.placeholder')"
          @keydown.enter.exact.prevent="submit"
          @keydown.up.exact="recall($event, -1)"
          @keydown.down.exact="recall($event, 1)"
        />
        <DuiButton variant="primary" icon="send" size="sm" @click="submit">
          {{ t('docs.chat.send') }}
        </DuiButton>
      </div>
    </footer>
  </section>
</template>

<style scoped>
.chat-tab {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.feed-wrap {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
}

.chat-feed {
  flex: 1 1 auto;
  min-width: 0;
  overflow-y: auto;
  padding: 8px;
}

.feed-item {
  padding-bottom: 8px;
}

.to-bottom {
  position: absolute;
  right: 16px;
  bottom: 10px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border: 1px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-raised);
  box-shadow: var(--dui-shadow-1);
  color: var(--dui-accent);
  font: inherit;
  font-size: var(--dui-text-xs);
  cursor: pointer;
}

.chat-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 36px 14px;
  text-align: center;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-sm);
}

.chat-composer {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border-top: 1px solid var(--dui-border);
  background: var(--dui-raised);
}

.composer-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.composer-icons {
  display: inline-flex;
  gap: 2px;
}

.mode.on {
  border-color: var(--dui-border-brass-strong);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.composer-input {
  display: flex;
  gap: 6px;
  align-items: flex-end;
}

.chat-textarea {
  flex: 1 1 auto;
  resize: none;
  padding: 6px 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
  color: var(--dui-text);
  font-family: inherit;
  font-size: var(--dui-text-sm);
}
</style>
