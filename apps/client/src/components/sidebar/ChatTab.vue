<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ChatCardActionType, ChatMessageDocument, RollMode } from '@delve/shared';
import {
  DuiBadge,
  DuiButton,
  DuiIcon,
  DuiIconButton,
  DuiSelect,
  useI18n,
  type SelectOption,
} from '@delve/ui';

const props = defineProps<{
  messages: readonly ChatMessageDocument[];
  rollMode: RollMode;
  isGm: boolean;
}>();

const emit = defineEmits<{
  'change-roll-mode': [mode: RollMode];
  'send-chat': [text: string];
  /** Follow-up damage roll of an attack or spell card, spoken by the same actor. */
  'roll-damage': [messageId: string];
  'chat-action': [payload: { messageId: string; action: ChatCardActionType; amount?: number }];
  'export-chat': [];
  'clear-chat': [];
}>();

const { t } = useI18n();
const draft = ref('');
const scrollTop = ref(0);
const ROW_H = 84;
const VIEW_H = 500;
const OVERSCAN = 6;

const modeOptions = computed<SelectOption<RollMode>[]>(() => [
  { value: 'public', label: t('docs.chat.modes.public') },
  { value: 'gmroll', label: t('docs.chat.modes.gmroll') },
  { value: 'blindroll', label: t('docs.chat.modes.blindroll') },
  { value: 'selfroll', label: t('docs.chat.modes.selfroll') },
]);

const virtualWindow = computed(() => {
  const total = props.messages.length;
  const start = Math.max(0, Math.floor(scrollTop.value / ROW_H) - OVERSCAN);
  const count = Math.ceil(VIEW_H / ROW_H) + OVERSCAN * 2;
  const end = Math.min(total, start + count);
  return {
    items: props.messages.slice(start, end),
    topSpacer: start * ROW_H,
    bottomSpacer: Math.max(0, (total - end) * ROW_H),
  };
});

function onScroll(ev: Event): void {
  scrollTop.value = (ev.target as HTMLElement).scrollTop;
}

function submit(): void {
  const text = draft.value.trim();
  if (!text) return;
  emit('send-chat', text);
  draft.value = '';
}

function rollTotal(msg: ChatMessageDocument): number | null {
  const first = msg.rolls[0] as Record<string, unknown> | undefined;
  return typeof first?.['total'] === 'number' ? first['total'] : null;
}

function rollFormula(msg: ChatMessageDocument): string {
  const first = msg.rolls[0] as Record<string, unknown> | undefined;
  return typeof first?.['formula'] === 'string' ? first['formula'] : '';
}

function rollModifiers(
  msg: ChatMessageDocument,
): Array<{ label: string; value: number; type: string; suppressed: boolean }> {
  const first = msg.rolls[0] as Record<string, unknown> | undefined;
  const mods = first?.['modifiers'];
  if (!Array.isArray(mods)) return [];
  return mods
    .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
    .map((m) => ({
      label: String(m['label'] ?? m['slug'] ?? ''),
      value: Number(m['modifier'] ?? m['value'] ?? 0),
      type: String(m['type'] ?? ''),
      suppressed: Boolean(m['suppressed']),
    }));
}

function rollTraits(msg: ChatMessageDocument): string[] {
  const first = msg.rolls[0] as Record<string, unknown> | undefined;
  const traits = first?.['traits'];
  return Array.isArray(traits) ? traits.map((x) => String(x)) : [];
}

function rollDc(msg: ChatMessageDocument): number | null {
  const first = msg.rolls[0] as Record<string, unknown> | undefined;
  return typeof first?.['dc'] === 'number' ? first['dc'] : null;
}

function rollDegree(
  msg: ChatMessageDocument,
): 'criticalSuccess' | 'success' | 'failure' | 'criticalFailure' | null {
  const first = msg.rolls[0] as Record<string, unknown> | undefined;
  const deg = first?.['degreeOfSuccess'];
  if (
    deg === 'criticalSuccess' ||
    deg === 'success' ||
    deg === 'failure' ||
    deg === 'criticalFailure'
  ) {
    return deg;
  }
  return null;
}

function degreeTone(
  deg: 'criticalSuccess' | 'success' | 'failure' | 'criticalFailure',
): 'success' | 'accent' | 'warning' | 'danger' {
  if (deg === 'criticalSuccess') return 'success';
  if (deg === 'success') return 'accent';
  if (deg === 'failure') return 'warning';
  return 'danger';
}

function rollDamageFormula(msg: ChatMessageDocument): string | null {
  const first = msg.rolls[0] as Record<string, unknown> | undefined;
  return typeof first?.['damageFormula'] === 'string' && first['damageFormula'].trim()
    ? first['damageFormula'].trim()
    : null;
}

/**
 * Attack, check, save, skill and spell-attack cards come from sheets: their total is not damage, so they
 * offer the follow-up damage roll instead of the apply-damage buttons.
 */
function isCheckRoll(msg: ChatMessageDocument): boolean {
  const kind = (msg.rolls[0] as Record<string, unknown> | undefined)?.['kind'];
  return (
    kind === 'check' || kind === 'attack' || kind === 'save' || kind === 'skill' || kind === 'spell'
  );
}

function triggerFollowupDamage(msg: ChatMessageDocument): void {
  if (rollDamageFormula(msg)) emit('roll-damage', msg.id);
}
</script>

<template>
  <section class="chat-tab">
    <div class="chat-feed" @scroll="onScroll">
      <div v-if="messages.length === 0" class="chat-empty">
        <DuiIcon name="message-square" :size="20" />
        <span>{{ t('docs.chat.empty') }}</span>
      </div>
      <template v-else>
        <div :style="{ height: `${virtualWindow.topSpacer}px` }" />
        <article
          v-for="msg in virtualWindow.items"
          :key="msg.id"
          class="chat-card"
          :class="{ whisper: msg.whisper.length > 0, blind: msg.blind }"
        >
          <header class="card-head">
            <strong class="speaker">{{ msg.speaker.alias || msg.author }}</strong>
            <div class="card-badges">
              <DuiBadge v-if="msg.blind" tone="warning">{{ t('docs.chat.blindTag') }}</DuiBadge>
              <DuiBadge v-else-if="msg.whisper.length > 0" tone="accent">
                {{ t('docs.chat.whisperTag') }}
              </DuiBadge>
              <span class="card-time">
                {{
                  new Date(msg.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                }}
              </span>
            </div>
          </header>

          <p v-if="msg.flavor" class="card-flavor">{{ msg.flavor }}</p>
          <div v-if="rollTraits(msg).length > 0" class="card-traits">
            <DuiBadge v-for="tr in rollTraits(msg)" :key="tr" tone="neutral">{{ tr }}</DuiBadge>
          </div>
          <p v-if="msg.content" class="card-text">{{ msg.content }}</p>

          <div v-if="rollTotal(msg) !== null" class="roll-box">
            <div class="roll-top">
              <span class="roll-formula">{{ rollFormula(msg) }}</span>
              <div class="roll-badges">
                <DuiBadge v-if="rollDc(msg) !== null" tone="neutral">
                  {{ t('sheets.chat.dcLabel', { dc: rollDc(msg) ?? 0 }) }}
                </DuiBadge>
                <DuiBadge v-if="rollDegree(msg)" :tone="degreeTone(rollDegree(msg)!)">
                  {{ t(`sheets.chat.degree.${rollDegree(msg)}`) }}
                </DuiBadge>
                <strong class="roll-total">{{ rollTotal(msg) }}</strong>
              </div>
            </div>

            <details v-if="rollModifiers(msg).length > 0" class="mod-details">
              <summary>{{ t('docs.chat.modifiers') }}</summary>
              <ul class="mod-list">
                <li
                  v-for="(mod, idx) in rollModifiers(msg)"
                  :key="idx"
                  :class="{ suppressed: mod.suppressed }"
                >
                  <span>
                    {{ mod.label }}
                    <em v-if="mod.suppressed">({{ t('sheets.chat.suppressed') }})</em>
                  </span>
                  <strong>{{ `${mod.value >= 0 ? '+' : ''}${mod.value}` }}</strong>
                </li>
              </ul>
            </details>

            <div class="roll-actions">
              <button
                v-if="rollDamageFormula(msg)"
                type="button"
                class="dmg-btn primary"
                @click="triggerFollowupDamage(msg)"
              >
                {{ t('sheets.chat.rollDamageFormula', { formula: rollDamageFormula(msg) ?? '' }) }}
              </button>
              <template v-if="!isCheckRoll(msg)">
                <button
                  type="button"
                  class="dmg-btn"
                  @click="
                    emit('chat-action', {
                      messageId: msg.id,
                      action: 'applyDamage',
                      amount: rollTotal(msg) ?? 0,
                    })
                  "
                >
                  {{ t('docs.chat.applyDamage') }}
                </button>
                <button
                  type="button"
                  class="dmg-btn"
                  @click="
                    emit('chat-action', {
                      messageId: msg.id,
                      action: 'applyHalfDamage',
                      amount: Math.floor((rollTotal(msg) ?? 0) / 2),
                    })
                  "
                >
                  {{ t('docs.chat.applyHalf') }}
                </button>
                <button
                  type="button"
                  class="dmg-btn"
                  @click="
                    emit('chat-action', {
                      messageId: msg.id,
                      action: 'applyDoubleDamage',
                      amount: (rollTotal(msg) ?? 0) * 2,
                    })
                  "
                >
                  {{ t('docs.chat.applyDouble') }}
                </button>
                <button
                  type="button"
                  class="dmg-btn heal"
                  @click="
                    emit('chat-action', {
                      messageId: msg.id,
                      action: 'applyHealing',
                      amount: rollTotal(msg) ?? 0,
                    })
                  "
                >
                  {{ t('docs.chat.applyHeal') }}
                </button>
              </template>
            </div>
          </div>
          <div v-else-if="rollDamageFormula(msg)" class="roll-actions">
            <button type="button" class="dmg-btn primary" @click="triggerFollowupDamage(msg)">
              {{ t('sheets.chat.rollDamageFormula', { formula: rollDamageFormula(msg) ?? '' }) }}
            </button>
          </div>
        </article>
        <div :style="{ height: `${virtualWindow.bottomSpacer}px` }" />
      </template>
    </div>

    <footer class="chat-composer">
      <div class="composer-bar">
        <DuiSelect
          :model-value="rollMode"
          :options="modeOptions"
          size="sm"
          @update:model-value="emit('change-roll-mode', $event)"
        />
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
            @click="emit('clear-chat')"
          />
        </div>
      </div>

      <div class="composer-input">
        <textarea
          v-model="draft"
          rows="2"
          class="chat-textarea"
          :placeholder="t('docs.chat.placeholder')"
          @keydown.enter.exact.prevent="submit"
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

.chat-feed {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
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

.chat-card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 10px;
  border-radius: var(--dui-radius-md);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
  font-size: var(--dui-text-sm);
}

.chat-card.whisper {
  border-left: 3px solid var(--dui-accent);
}

.chat-card.blind {
  border-left: 3px solid var(--dui-warning);
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.speaker {
  color: var(--dui-accent);
  font-size: var(--dui-text-xs);
}

.card-badges {
  display: flex;
  align-items: center;
  gap: 5px;
}

.card-time {
  font-size: 11px;
  color: var(--dui-text-muted);
  font-variant-numeric: tabular-nums;
}

.card-flavor {
  margin: 0;
  font-size: var(--dui-text-xs);
  color: var(--dui-text-muted);
}

.card-text {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
}

.roll-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px 8px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-bg-elevated);
  border: 1px solid var(--dui-border);
}

.roll-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.roll-formula {
  font-size: var(--dui-text-xs);
  color: var(--dui-text-muted);
}

.roll-badges {
  display: flex;
  align-items: center;
  gap: 5px;
}

.card-traits {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.mod-list li.suppressed {
  opacity: 0.55;
  text-decoration: line-through;
}

.dmg-btn.primary {
  grid-column: 1 / -1;
  border-color: var(--dui-accent);
  color: var(--dui-accent);
}

.roll-total {
  font-size: var(--dui-text-xl);
  color: var(--dui-accent);
  font-variant-numeric: tabular-nums;
}

.mod-details {
  font-size: 11px;
  color: var(--dui-text-muted);
}

.mod-list {
  list-style: none;
  margin: 4px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.mod-list li {
  display: flex;
  justify-content: space-between;
}

.roll-actions {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
}

.dmg-btn {
  height: 24px;
  min-width: 0;
  padding: 0 4px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
  color: var(--dui-text);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
}

.dmg-btn:hover {
  border-color: var(--dui-danger);
  color: var(--dui-danger);
}

.dmg-btn.heal:hover {
  border-color: var(--dui-success);
  color: var(--dui-success);
}

.chat-composer {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border-top: 1px solid var(--dui-border);
  background: var(--dui-bg-elevated);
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
