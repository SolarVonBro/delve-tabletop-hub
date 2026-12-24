<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import type {
  ChatCardActionType,
  ChatCardFlatCheck,
  ChatCardTemplateMeta,
  ChatMessageDocument,
  RollMode,
} from '@delve/shared';
import {
  DuiBadge,
  DuiButton,
  DuiEnrichedText,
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
  resolveEntityIcon?: (img: string | null | undefined, category?: string) => string | null;
}>();

const emit = defineEmits<{
  'change-roll-mode': [mode: RollMode];
  'send-chat': [text: string];
  /** Follow-up damage roll of an attack or spell card, spoken by the same actor. */
  'roll-damage': [messageId: string];
  'chat-action': [
    payload: {
      messageId: string;
      action: ChatCardActionType;
      amount?: number;
      damageType?: string;
      systemActionId?: string;
    },
  ];
  'export-chat': [];
  'clear-chat': [];
}>();

const { t, locale } = useI18n();
const draft = ref('');
const feedRef = ref<HTMLElement | null>(null);
const scrollTop = ref(0);
const ROW_H = 140;
const VIEW_H = 600;
const OVERSCAN = 10;
const VIRTUAL_THRESHOLD = 250;

const modeOptions = computed<SelectOption<RollMode>[]>(() => [
  { value: 'public', label: t('docs.chat.modes.public') },
  { value: 'gmroll', label: t('docs.chat.modes.gmroll') },
  { value: 'blindroll', label: t('docs.chat.modes.blindroll') },
  { value: 'selfroll', label: t('docs.chat.modes.selfroll') },
]);

const virtualWindow = computed(() => {
  const total = props.messages.length;
  if (total <= VIRTUAL_THRESHOLD) {
    return {
      items: props.messages,
      topSpacer: 0,
      bottomSpacer: 0,
    };
  }
  const start = Math.max(0, Math.floor(scrollTop.value / ROW_H) - OVERSCAN);
  const count = Math.ceil(VIEW_H / ROW_H) + OVERSCAN * 2;
  const end = Math.min(total, start + count);
  return {
    items: props.messages.slice(start, end),
    topSpacer: start * ROW_H,
    bottomSpacer: Math.max(0, (total - end) * ROW_H),
  };
});

watch(
  () => props.messages.length,
  async () => {
    await nextTick();
    const el = feedRef.value;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distFromBottom < 240) {
      el.scrollTop = el.scrollHeight;
    }
  },
);

function onScroll(ev: Event): void {
  scrollTop.value = (ev.target as HTMLElement).scrollTop;
}

function submit(): void {
  const text = draft.value.trim();
  if (!text) return;
  emit('send-chat', text);
  draft.value = '';
}

function firstRoll(msg: ChatMessageDocument): Record<string, unknown> | undefined {
  return msg.rolls[0] as Record<string, unknown> | undefined;
}

function rollTotal(msg: ChatMessageDocument): number | null {
  const first = firstRoll(msg);
  return typeof first?.['total'] === 'number' ? first['total'] : null;
}

function rollFormula(msg: ChatMessageDocument): string {
  const first = firstRoll(msg);
  return typeof first?.['formula'] === 'string' ? first['formula'] : '';
}

function cardImage(msg: ChatMessageDocument): string | null {
  const raw = firstRoll(msg)?.['img'];
  if (typeof raw !== 'string' || !raw.trim()) return null;
  return props.resolveEntityIcon?.(raw) ?? raw;
}

function cardActionLabel(msg: ChatMessageDocument): string | null {
  const raw = firstRoll(msg)?.['actionCost'];
  if (raw === undefined || raw === null || raw === '') return null;
  const s = String(raw).toLowerCase();
  if (s === '1' || s === '2' || s === '3') return `${s}A`;
  if (s === 'reaction' || s === 'r') return 'R';
  if (s === 'free' || s === 'f') return 'F';
  return String(raw);
}

function rollTwiceTag(msg: ChatMessageDocument): 'fortune' | 'misfortune' | null {
  const v = firstRoll(msg)?.['rollTwice'];
  return v === 'fortune' || v === 'misfortune' ? v : null;
}

function isHeroPointReroll(msg: ChatMessageDocument): boolean {
  return firstRoll(msg)?.['heroPointReroll'] === true;
}

function cardTargetName(msg: ChatMessageDocument): string | null {
  const v = firstRoll(msg)?.['targetName'];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function isFlankingCard(msg: ChatMessageDocument): boolean {
  return firstRoll(msg)?.['flanking'] === true;
}

function rollFlatChecks(msg: ChatMessageDocument): ChatCardFlatCheck[] {
  const raw = firstRoll(msg)?.['flatChecks'];
  if (!Array.isArray(raw)) return [];
  return raw.filter((c): c is ChatCardFlatCheck =>
    Boolean(c && typeof c === 'object' && typeof (c as ChatCardFlatCheck).dc === 'number'),
  );
}

function rollModifiers(
  msg: ChatMessageDocument,
): Array<{ label: string; value: number; type: string; suppressed: boolean }> {
  const mods = firstRoll(msg)?.['modifiers'];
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
  const traits = firstRoll(msg)?.['traits'];
  return Array.isArray(traits) ? traits.map((x) => String(x)) : [];
}

function rollDc(msg: ChatMessageDocument): number | null {
  const first = firstRoll(msg);
  return typeof first?.['dc'] === 'number' ? first['dc'] : null;
}

function rollDamageType(msg: ChatMessageDocument): string | undefined {
  const raw = firstRoll(msg)?.['damageType'];
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

function rollTemplate(msg: ChatMessageDocument): ChatCardTemplateMeta | null {
  const raw = firstRoll(msg)?.['template'];
  if (!raw || typeof raw !== 'object') return null;
  const t = (raw as Record<string, unknown>)['t'];
  const distance = (raw as Record<string, unknown>)['distance'];
  if (
    (t === 'circle' || t === 'cone' || t === 'ray' || t === 'rect') &&
    typeof distance === 'number' &&
    distance > 0
  ) {
    return raw as ChatCardTemplateMeta;
  }
  return null;
}

function hasUndoData(msg: ChatMessageDocument): boolean {
  const raw = firstRoll(msg)?.['undoEntries'];
  return Array.isArray(raw) && raw.length > 0;
}

function isMessageUndone(msg: ChatMessageDocument): boolean {
  return firstRoll(msg)?.['undone'] === true;
}

function isDamageReportCard(msg: ChatMessageDocument): boolean {
  return firstRoll(msg)?.['isDamageReport'] === true;
}

function rollDegree(
  msg: ChatMessageDocument,
): 'criticalSuccess' | 'success' | 'failure' | 'criticalFailure' | null {
  const deg = firstRoll(msg)?.['degreeOfSuccess'];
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
  const first = firstRoll(msg);
  return typeof first?.['damageFormula'] === 'string' && first['damageFormula'].trim()
    ? first['damageFormula'].trim()
    : null;
}

/**
 * Attack, check, save, skill and spell-attack cards come from sheets: their total is not damage, so they
 * offer the follow-up damage roll + Hero Point reroll instead of the apply-damage buttons.
 */
function isCheckRoll(msg: ChatMessageDocument): boolean {
  const kind = firstRoll(msg)?.['kind'];
  return (
    kind === 'check' || kind === 'attack' || kind === 'save' || kind === 'skill' || kind === 'spell'
  );
}

function followUps(msg: ChatMessageDocument): { label: string; actionId: string }[] {
  const raw = firstRoll(msg)?.['actions'];
  return Array.isArray(raw)
    ? raw.filter(
        (a): a is { label: string; actionId: string } =>
          typeof a?.label === 'string' && typeof a?.actionId === 'string',
      )
    : [];
}

function outcomeNotes(msg: ChatMessageDocument): string[] {
  const raw = firstRoll(msg)?.['notes'];
  return Array.isArray(raw) ? raw.filter((n): n is string => typeof n === 'string') : [];
}

function triggerFollowupDamage(msg: ChatMessageDocument): void {
  if (rollDamageFormula(msg)) emit('roll-damage', msg.id);
}
</script>

<template>
  <section class="chat-tab">
    <div ref="feedRef" class="chat-feed" @scroll="onScroll">
      <div v-if="messages.length === 0" class="chat-empty">
        <DuiIcon name="message-square" :size="20" />
        <span>{{ t('docs.chat.empty') }}</span>
      </div>
      <template v-else>
        <div
          v-if="virtualWindow.topSpacer > 0"
          :style="{ height: `${virtualWindow.topSpacer}px` }"
        />
        <article
          v-for="msg in virtualWindow.items"
          :key="msg.id"
          class="chat-card"
          :class="{
            whisper: msg.whisper.length > 0,
            blind: msg.blind,
            'damage-report': isDamageReportCard(msg),
          }"
          :data-chat-id="msg.id"
        >
          <header class="card-head">
            <div class="head-left">
              <img
                v-if="cardImage(msg)"
                :src="cardImage(msg)!"
                :alt="msg.flavor || msg.speaker.alias || ''"
                class="card-icon"
              />
              <strong class="speaker">{{ msg.speaker.alias || msg.author }}</strong>
            </div>
            <div class="card-badges">
              <DuiBadge v-if="isHeroPointReroll(msg)" tone="accent">
                {{ t('docs.chat.heroPointTag') }}
              </DuiBadge>
              <DuiBadge v-else-if="rollTwiceTag(msg) === 'fortune'" tone="success">
                {{ t('docs.chat.fortuneTag') }}
              </DuiBadge>
              <DuiBadge v-else-if="rollTwiceTag(msg) === 'misfortune'" tone="warning">
                {{ t('docs.chat.misfortuneTag') }}
              </DuiBadge>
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

          <div v-if="msg.flavor || cardActionLabel(msg)" class="card-flavor-row">
            <span v-if="cardActionLabel(msg)" class="action-pill">{{ cardActionLabel(msg) }}</span>
            <p v-if="msg.flavor" class="card-flavor">{{ msg.flavor }}</p>
          </div>

          <div v-if="cardTargetName(msg) || isFlankingCard(msg)" class="card-target-row">
            <span v-if="cardTargetName(msg)" class="target-chip">
              <DuiIcon name="target" :size="12" />
              <span>{{ t('docs.chat.targetPrefix', { name: cardTargetName(msg) ?? '' }) }}</span>
            </span>
            <DuiBadge v-if="isFlankingCard(msg)" tone="warning">
              {{ t('docs.chat.flankingTag') }}
            </DuiBadge>
          </div>

          <div v-if="rollTraits(msg).length > 0" class="card-traits">
            <DuiBadge v-for="tr in rollTraits(msg)" :key="tr" tone="neutral">{{ tr }}</DuiBadge>
          </div>

          <!-- Automatic PF2e Flat Checks (Concealed / Hidden / Dazzled / Stupefied) -->
          <div v-if="rollFlatChecks(msg).length > 0" class="flat-checks-box">
            <div
              v-for="(fc, fIdx) in rollFlatChecks(msg)"
              :key="fIdx"
              class="flat-check-row"
              :class="{ failed: !fc.passed }"
            >
              <span class="fc-reason">
                {{ locale === 'en' ? fc.reasonEn : fc.reasonRu }}
              </span>
              <span class="fc-result">
                <strong>{{ `${fc.rolled} / ${fc.dc}` }}</strong>
                <DuiBadge :tone="fc.passed ? 'success' : 'danger'">
                  {{ fc.passed ? t('docs.chat.flatCheckPass') : t('docs.chat.flatCheckFail') }}
                </DuiBadge>
              </span>
            </div>
          </div>

          <DuiEnrichedText
            v-if="msg.content"
            :content="msg.content"
            :is-gm="isGm"
            class="card-text"
          />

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

            <ul v-if="outcomeNotes(msg).length" class="roll-notes" data-testid="chat-roll-notes">
              <li v-for="note in outcomeNotes(msg)" :key="note">{{ note }}</li>
            </ul>

            <div class="roll-actions">
              <button
                v-if="rollDamageFormula(msg)"
                type="button"
                class="dmg-btn primary"
                @click="triggerFollowupDamage(msg)"
              >
                {{ t('sheets.chat.rollDamageFormula', { formula: rollDamageFormula(msg) ?? '' }) }}
              </button>
              <button
                v-if="rollTemplate(msg)"
                type="button"
                class="dmg-btn template-btn"
                @click="
                  emit('chat-action', {
                    messageId: msg.id,
                    action: 'placeTemplate',
                  })
                "
              >
                <DuiIcon name="shapes" :size="12" />
                <span>
                  {{ t('docs.chat.placeTemplate', { distance: rollTemplate(msg)?.distance ?? 0 }) }}
                </span>
              </button>
              <button
                v-if="isCheckRoll(msg) && !isHeroPointReroll(msg)"
                type="button"
                class="dmg-btn hero-btn"
                data-testid="chat-hero-reroll"
                @click="
                  emit('chat-action', {
                    messageId: msg.id,
                    action: 'heroPointReroll',
                  })
                "
              >
                <DuiIcon name="sparkles" :size="12" />
                <span>{{ t('docs.chat.heroPointReroll') }}</span>
              </button>
              <button
                v-for="action in followUps(msg)"
                :key="action.actionId"
                type="button"
                class="dmg-btn primary"
                data-testid="chat-follow-up"
                @click="
                  emit('chat-action', {
                    messageId: msg.id,
                    action: 'systemAction',
                    systemActionId: action.actionId,
                  })
                "
              >
                {{ action.label }}
              </button>
              <template
                v-if="!isCheckRoll(msg) && firstRoll(msg)?.['suppressDamageButtons'] !== true"
              >
                <button
                  type="button"
                  class="dmg-btn"
                  data-testid="chat-apply-damage"
                  @click="
                    emit('chat-action', {
                      messageId: msg.id,
                      action: 'applyDamage',
                      amount: rollTotal(msg) ?? 0,
                      damageType: rollDamageType(msg),
                    })
                  "
                >
                  {{ t('docs.chat.applyDamage') }}
                </button>
                <button
                  type="button"
                  class="dmg-btn"
                  data-testid="chat-apply-half"
                  @click="
                    emit('chat-action', {
                      messageId: msg.id,
                      action: 'applyHalfDamage',
                      amount: rollTotal(msg) ?? 0,
                      damageType: rollDamageType(msg),
                    })
                  "
                >
                  {{ t('docs.chat.applyHalf') }}
                </button>
                <button
                  type="button"
                  class="dmg-btn"
                  data-testid="chat-apply-double"
                  @click="
                    emit('chat-action', {
                      messageId: msg.id,
                      action: 'applyDoubleDamage',
                      amount: rollTotal(msg) ?? 0,
                      damageType: rollDamageType(msg),
                    })
                  "
                >
                  {{ t('docs.chat.applyDouble') }}
                </button>
                <button
                  type="button"
                  class="dmg-btn shield-btn"
                  data-testid="chat-shield-block"
                  @click="
                    emit('chat-action', {
                      messageId: msg.id,
                      action: 'applyShieldBlock',
                      amount: rollTotal(msg) ?? 0,
                      damageType: rollDamageType(msg),
                    })
                  "
                >
                  <DuiIcon name="shield" :size="12" />
                  <span>{{ t('docs.chat.shieldBlock') }}</span>
                </button>
                <button
                  type="button"
                  class="dmg-btn heal"
                  data-testid="chat-apply-heal"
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
          <div
            v-else-if="rollDamageFormula(msg) || rollTemplate(msg) || hasUndoData(msg)"
            class="roll-actions"
          >
            <button
              v-if="rollDamageFormula(msg)"
              type="button"
              class="dmg-btn primary"
              @click="triggerFollowupDamage(msg)"
            >
              {{ t('sheets.chat.rollDamageFormula', { formula: rollDamageFormula(msg) ?? '' }) }}
            </button>
            <button
              v-if="rollTemplate(msg)"
              type="button"
              class="dmg-btn template-btn"
              @click="
                emit('chat-action', {
                  messageId: msg.id,
                  action: 'placeTemplate',
                })
              "
            >
              <DuiIcon name="shapes" :size="12" />
              <span>
                {{ t('docs.chat.placeTemplate', { distance: rollTemplate(msg)?.distance ?? 0 }) }}
              </span>
            </button>
            <button
              v-if="hasUndoData(msg)"
              type="button"
              class="dmg-btn undo-btn"
              :disabled="isMessageUndone(msg)"
              data-testid="chat-undo-damage"
              @click="
                emit('chat-action', {
                  messageId: msg.id,
                  action: 'undoDamage',
                })
              "
            >
              <DuiIcon name="undo-2" :size="12" />
              <span>{{
                isMessageUndone(msg) ? t('docs.chat.undone') : t('docs.chat.undoDamage')
              }}</span>
            </button>
          </div>
        </article>
        <div
          v-if="virtualWindow.bottomSpacer > 0"
          :style="{ height: `${virtualWindow.bottomSpacer}px` }"
        />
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
  gap: 6px;
  padding: 8px 10px;
  border-radius: var(--dui-radius-md);
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-surface-grad);
  box-shadow: var(--dui-shadow-1);
  font-size: var(--dui-text-sm);
}

.chat-card.whisper {
  border-left: 3px solid var(--dui-accent);
}

.chat-card.blind {
  border-left: 3px solid var(--dui-warning);
}

.chat-card.damage-report {
  border-left: 3px solid var(--dui-danger);
  background: var(--dui-raised);
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.head-left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.card-icon {
  width: 26px;
  height: 26px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border-brass);
  object-fit: cover;
  flex: none;
  background: var(--dui-sunken);
}

.speaker {
  color: var(--dui-accent);
  font-size: var(--dui-text-xs);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-badges {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.card-time {
  font-size: 11px;
  color: var(--dui-text-muted);
  font-variant-numeric: tabular-nums;
}

.card-flavor-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.action-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 1px 5px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border-brass-strong);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  font-size: 10px;
  font-weight: 700;
  flex: none;
}

.card-flavor {
  margin: 0;
  font-size: var(--dui-text-xs);
  font-weight: 600;
  color: var(--dui-text);
}

.card-target-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11px;
  color: var(--dui-text-secondary);
}

.target-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.card-text {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text);
}

.flat-checks-box {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 5px 7px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  font-size: 11px;
}

.flat-check-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.flat-check-row.failed .fc-reason {
  color: var(--dui-danger);
}

.fc-result {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-variant-numeric: tabular-nums;
}

.roll-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px 8px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-raised);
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
  font-family: var(--dui-font-mono);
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

.roll-notes {
  margin: 6px 0 0;
  padding: 6px 8px;
  list-style: none;
  border-left: 2px solid var(--dui-accent);
  background: var(--dui-raised);
  font-size: 0.75rem;
}

.roll-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.dmg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 24px;
  flex: 1 1 auto;
  min-width: 54px;
  padding: 0 7px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
  color: var(--dui-text);
  font-size: 11px;
  white-space: nowrap;
  cursor: pointer;
}

.dmg-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.dmg-btn.primary {
  flex: 1 1 100%;
  border-color: var(--dui-accent);
  color: var(--dui-accent);
  font-weight: 600;
}

.dmg-btn.hero-btn,
.dmg-btn.template-btn,
.dmg-btn.undo-btn {
  flex: 1 1 100%;
  border-color: var(--dui-border-brass);
  color: var(--dui-accent);
}

.dmg-btn.shield-btn:hover {
  border-color: var(--dui-info);
  color: var(--dui-info);
}

.dmg-btn:hover:not(:disabled) {
  border-color: var(--dui-danger);
  color: var(--dui-danger);
}

.dmg-btn.primary:hover:not(:disabled),
.dmg-btn.hero-btn:hover:not(:disabled),
.dmg-btn.template-btn:hover:not(:disabled),
.dmg-btn.undo-btn:hover:not(:disabled) {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.dmg-btn.heal:hover:not(:disabled) {
  border-color: var(--dui-success);
  color: var(--dui-success);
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
