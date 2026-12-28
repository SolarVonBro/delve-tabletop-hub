<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import {
  cardOfMessage,
  originOfMessage,
  type ChatCardEntry,
  type ChatCardFlatCheck,
  type ChatCardOutcomeNote,
  type ChatDamageReport as DamageReport,
  type ChatMessageDocument,
  type RerollRecord,
  type RollOutcomeReport,
} from '@delve/shared';
import {
  DuiActionGlyph,
  DuiBadge,
  DuiEnrichedText,
  DuiIcon,
  DuiIconButton,
  openContextMenu,
  useI18n,
  vTooltip,
  type MenuEntry,
} from '@delve/ui';
import type {
  ChatCardAction,
  ChatCardContext,
  ChatMessageCommand,
  DamageOutcome,
} from './chatContext';
import ChatCardButtons from './ChatCardButtons.vue';
import ChatCheckResult from './ChatCheckResult.vue';
import ChatDamageButtons from './ChatDamageButtons.vue';
import ChatDamageReport from './ChatDamageReport.vue';
import ChatDamageResult from './ChatDamageResult.vue';
import ChatDiceResult from './ChatDiceResult.vue';

const props = defineProps<{
  msg: ChatMessageDocument;
  context: ChatCardContext;
  /** Current time: "5 minutes ago" is counted from it. */
  now: number;
}>();

const emit = defineEmits<{
  /** Follow-up damage roll of an attack or spell card, spoken by the same actor. */
  'roll-damage': [messageId: string, outcome?: DamageOutcome];
  'chat-action': [action: ChatCardAction];
  command: [messageId: string, command: ChatMessageCommand];
}>();

const { t, rt, locale } = useI18n();

const isGm = computed(() => props.context.isGm);
const viewerIsOwner = computed(() => props.context.viewerIsOwnerOf?.(props.msg) === true);
const traitLabel = (slug: string): string => props.context.traitLabel?.(slug) ?? slug;

const author = computed(() => props.context.userOf?.(props.msg.author) ?? null);
const speakerName = computed(() => props.msg.speaker.alias || author.value?.name || '');
const isSpoken = computed(() => ['ic', 'emote'].includes(props.msg.style) && !firstRoll(props.msg));
const portrait = computed(() =>
  props.msg.style === 'ooc' ? null : (props.context.portraitOf?.(props.msg) ?? null),
);
/** Names of the people a whisper went to. */
const recipients = computed(() =>
  props.msg.whisper
    .map((id) => props.context.userOf?.(id)?.name)
    .filter(Boolean)
    .join(', '),
);
const isPrivate = computed(
  () => props.msg.blind || props.msg.whisper.length > 0 || props.msg.rollMode !== 'public',
);
const mayManage = computed(() => props.context.isGm || props.msg.author === props.context.viewerId);

const sentAt = computed(() => {
  const seconds = Math.round((props.msg.timestamp - props.now) / 1000);
  if (seconds > -45) return t('docs.chat.justNow');
  if (seconds > -3600) return rt(Math.round(seconds / 60), 'minute');
  if (seconds > -86_400) return rt(Math.round(seconds / 3600), 'hour');
  return rt(Math.round(seconds / 86_400), 'day');
});

const fullTime = computed(() =>
  new Date(props.msg.timestamp).toLocaleString(locale.value === 'en' ? 'en-US' : 'ru-RU'),
);

/** Rolls of a multi-line `/r`: the ones after the first. */
const moreRolls = computed(() => props.msg.rolls.filter((r) => r['inline'] !== true).slice(1));

const APPLY_ITEMS = [
  { id: 'applyFull', multiplier: 1, icon: 'heart-crack' },
  { id: 'applyHalf', multiplier: 0.5, icon: 'heart-crack' },
  { id: 'applyDouble', multiplier: 2, icon: 'heart-crack' },
  { id: 'applyHealing', multiplier: -1, icon: 'heart' },
] as const;

const KEEP_ITEMS = [
  { keep: 'new', icon: 'dices' },
  { keep: 'lower', icon: 'dice-1' },
  { keep: 'higher', icon: 'dice-6' },
] as const;

/** What can be done with a message (`ChatLog#_getEntryContextOptions` of Foundry and of `foundryvtt/pf2e`). */
function openMenu(ev: MouseEvent): void {
  if (window.getSelection()?.toString()) return;
  ev.preventDefault();
  const run = (command: ChatMessageCommand) => () => emit('command', props.msg.id, command);
  const act = (action: Omit<ChatCardAction, 'messageId'>) => () =>
    emit('chat-action', { ...action, messageId: props.msg.id });
  const roll = firstRoll(props.msg);
  const damage = shownRolls.value.find(({ isDamage }) => isDamage);
  const points = props.context.rerollsOf?.(props.msg);
  const more: MenuEntry[] = [
    ...(isGm.value && roll?.['inspect']
      ? [
          {
            id: 'inspect',
            label: t('docs.chat.menu.inspect'),
            icon: 'glasses',
            onSelect: run('inspect'),
          },
        ]
      : []),
    ...(damage && props.context.hasSelection?.()
      ? APPLY_ITEMS.map(({ id, multiplier, icon }) => ({
          id,
          label: t(`docs.chat.menu.${id}`),
          icon,
          onSelect: act({ action: 'applyDamage', rollIndex: damage.index, multiplier }),
        }))
      : []),
    ...(points ?? []).map(({ id, label, icon }) => ({
      id,
      label,
      icon,
      onSelect: act({ action: 'reroll', resource: id }),
    })),
    ...(points
      ? KEEP_ITEMS.map(({ keep, icon }) => ({
          id: `keep-${keep}`,
          label: t(`docs.chat.menu.reroll.${keep}`),
          icon,
          onSelect: act({ action: 'reroll', keep }),
        }))
      : []),
  ];
  openContextMenu(ev, [
    {
      id: 'popout',
      label: t('docs.chat.menu.popout'),
      icon: 'external-link',
      onSelect: run('popout'),
    },
    ...(mayManage.value && !props.msg.blindRedacted
      ? [
          isPrivate.value
            ? { id: 'show', label: t('docs.chat.menu.show'), icon: 'eye', onSelect: run('show') }
            : {
                id: 'hide',
                label: t('docs.chat.menu.hide'),
                icon: 'eye-off',
                onSelect: run('hide'),
              },
        ]
      : []),
    ...(mayManage.value
      ? [
          { separator: true as const },
          {
            id: 'delete',
            label: t('docs.chat.menu.delete'),
            icon: 'trash-2',
            danger: true,
            onSelect: run('delete'),
          },
        ]
      : []),
    ...(more.length > 0 ? [{ separator: true as const }, ...more] : []),
  ]);
}

function firstRoll(msg: ChatMessageDocument): Record<string, unknown> | undefined {
  return cardOfMessage(msg);
}

function rollTotal(msg: ChatMessageDocument): number | null {
  const first = firstRoll(msg);
  return typeof first?.['total'] === 'number' ? first['total'] : null;
}

function cardImage(msg: ChatMessageDocument): string | null {
  const raw = firstRoll(msg)?.['img'];
  if (typeof raw !== 'string' || !raw.trim()) return null;
  return props.context.resolveEntityIcon?.(raw) ?? raw;
}

function rollTwiceTag(msg: ChatMessageDocument): 'fortune' | 'misfortune' | null {
  const v = firstRoll(msg)?.['rollTwice'];
  return v === 'fortune' || v === 'misfortune' ? v : null;
}

/** Both rolls of a check that was rolled again, the old one first. */
const reroll = computed(() => firstRoll(props.msg)?.['reroll'] as RerollRecord | undefined);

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

/** Modifiers that counted: the ones a better one covers are seen in the details of the roll. */
function rollModifiers(msg: ChatMessageDocument): { text: string; replaced: boolean }[] {
  const mods = firstRoll(msg)?.['modifiers'];
  if (!Array.isArray(mods)) return [];
  return (mods as Record<string, unknown>[])
    .filter(
      (m) => m && m['enabled'] !== false && (m['suppressed'] !== true || m['replaced'] === true),
    )
    .map((m) => {
      const value = Number(m['modifier'] ?? 0);
      return {
        text: `${String(m['label'] ?? '')} ${value < 0 ? value : `+${value}`}`,
        replaced: m['replaced'] === true,
      };
    });
}

const textsOf = (
  msg: ChatMessageDocument,
  key: 'traits' | 'itemTraits' | 'tags' | 'damageBreakdown' | 'footer',
): string[] => {
  const list = firstRoll(msg)?.[key];
  return Array.isArray(list) ? list.map(String) : [];
};

/** The GM sees that the players do not. */
const hidesBreakdown = (msg: ChatMessageDocument): boolean =>
  isGm.value === true && firstRoll(msg)?.['breakdownHidden'] === true;

const NO_KINDS = { types: [], categories: [] };
const damageKinds = computed(() => props.context.damageKinds ?? NO_KINDS);

/** Rolls of the message in the order they are shown, damage apart from the rest. */
const shownRolls = computed(() =>
  [firstRoll(props.msg)!, ...moreRolls.value].map((roll) => ({
    roll,
    isDamage: 'damage' in roll,
    index: props.msg.rolls.indexOf(roll),
  })),
);

/** An attack or a check only leads to damage; some damage is not dealt to a creature. */
const canBeApplied = (roll: Record<string, unknown>): boolean =>
  ('damage' in roll || roll['kind'] === 'damage') &&
  !isCheckRoll(props.msg) &&
  firstRoll(props.msg)?.['suppressDamageButtons'] !== true;

/** "Damage Roll: Longsword — Critical Hit". */
function damageDegree(msg: ChatMessageDocument): string | null {
  const roll = firstRoll(msg);
  const isDealt = roll?.['kind'] === 'damage' && roll['hitsSpeaker'] !== true;
  const degree = isDealt ? roll['degreeOfSuccess'] : null;
  return typeof degree === 'string' ? t(`sheets.chat.attackDegree.${degree}`) : null;
}

const damageReport = computed(
  () => firstRoll(props.msg)?.['damageReport'] as DamageReport | undefined,
);
/** The host keeps what is needed to undo it, and tells the owner of the creature that it is possible. */
const mayUndoDamage = computed(() => {
  const card = firstRoll(props.msg);
  return card?.['damageUndo'] !== undefined || card?.['mayUndo'] === true;
});

function isDamageReportCard(msg: ChatMessageDocument): boolean {
  const card = firstRoll(msg);
  return (
    card?.['isDamageReport'] === true ||
    (damageReport.value !== undefined && !damageReport.value.healing)
  );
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

const actionCost = computed(() => {
  const cost = firstRoll(props.msg)?.['actionCost'];
  return typeof cost === 'string' ? cost : null;
});

const outcomeNotes = (msg: ChatMessageDocument): ChatCardOutcomeNote[] =>
  (firstRoll(msg)?.['notes'] as ChatCardOutcomeNote[] | undefined) ?? [];

function outcomeOf(msg: ChatMessageDocument): RollOutcomeReport | null {
  const raw = firstRoll(msg)?.['outcome'] as RollOutcomeReport | undefined;
  return raw && Array.isArray(raw.lines) ? raw : null;
}

function outcomeLines(msg: ChatMessageDocument): readonly string[] {
  const outcome = outcomeOf(msg);
  return (isGm.value ? outcome?.gmLines : undefined) ?? outcome?.lines ?? [];
}

/** What the card lists: conditions of the creature whose turn begins. */
const entries = computed(() => {
  const list = firstRoll(props.msg)?.['entries'];
  return Array.isArray(list) ? (list as ChatCardEntry[]) : [];
});

/** Properties of the item under the card: rank, range, bulk. */
const footer = computed(() => textsOf(props.msg, 'footer'));

/** A used action shows only the beginning of a long description (`data-auto-collapse`). */
const COLLAPSE_FROM = 250;
const expanded = ref(false);
const textRef = ref<HTMLElement | null>(null);
const isCollapsed = computed(
  () =>
    !expanded.value &&
    firstRoll(props.msg)?.['collapsed'] === true &&
    props.msg.content.replace(/<[^>]*>/g, '').length > COLLAPSE_FROM,
);

async function expand(): Promise<void> {
  if (!isCollapsed.value) return;
  expanded.value = true;
  await nextTick();
  textRef.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
</script>

<template>
  <article
    class="chat-card"
    :class="{
      spoken: isSpoken,
      emote: msg.style === 'emote',
      ooc: msg.style === 'ooc',
      whisper: msg.whisper.length > 0,
      blind: msg.blind,
      'damage-report': isDamageReportCard(msg),
    }"
    :data-chat-id="msg.id"
    :style="msg.style === 'ooc' && author ? { '--author': author.color } : undefined"
    @contextmenu="openMenu"
    @pointerenter="context.onHover?.(msg, true)"
    @pointerleave="context.onHover?.(msg, false)"
  >
    <header class="card-head">
      <div
        class="head-left"
        data-testid="chat-sender"
        @dblclick="context.findSpeaker?.(msg, $event.shiftKey)"
      >
        <img v-if="portrait" :src="portrait" :alt="speakerName" class="card-icon portrait" />
        <div class="names">
          <strong class="speaker">{{ speakerName }}</strong>
          <span v-if="author && author.name !== speakerName" class="author">{{ author.name }}</span>
          <span v-if="recipients" class="author" data-testid="chat-whisper-to">
            {{ t('docs.chat.whisperTo', { names: recipients }) }}
          </span>
        </div>
      </div>
      <div class="card-badges">
        <DuiBadge v-if="rollTwiceTag(msg) === 'fortune'" tone="success">
          {{ t('docs.chat.fortuneTag') }}
        </DuiBadge>
        <DuiBadge v-else-if="rollTwiceTag(msg) === 'misfortune'" tone="warning">
          {{ t('docs.chat.misfortuneTag') }}
        </DuiBadge>
        <DuiBadge v-if="msg.blind" tone="warning">{{ t('docs.chat.blindTag') }}</DuiBadge>
        <DuiBadge v-else-if="msg.rollMode === 'gmroll'" tone="accent">
          {{ t('docs.chat.gmTag') }}
        </DuiBadge>
        <DuiBadge v-else-if="msg.rollMode === 'selfroll'" tone="accent">
          {{ t('docs.chat.modes.selfroll') }}
        </DuiBadge>
        <time class="card-time" :title="fullTime">{{ sentAt }}</time>
        <DuiIconButton
          v-if="isGm"
          icon="trash-2"
          size="sm"
          class="card-delete"
          :label="t('docs.chat.menu.delete')"
          data-testid="chat-delete"
          @click="emit('command', msg.id, 'delete')"
        />
      </div>
    </header>

    <div v-if="msg.flavor" class="card-flavor-row">
      <img v-if="cardImage(msg)" :src="cardImage(msg)!" alt="" class="card-icon" />
      <p class="card-flavor">
        {{ msg.flavor }}
        <DuiActionGlyph :cost="actionCost" class="cost" />
        <span v-if="damageDegree(msg)" class="degree" data-testid="chat-damage-degree">
          {{ damageDegree(msg) }}
        </span>
      </p>
      <span
        v-if="reroll"
        v-tooltip="reroll.text"
        class="reroll-mark"
        role="img"
        :aria-label="reroll.text"
        data-testid="chat-reroll-mark"
      >
        <DuiIcon :name="reroll.icon" :size="14" />
      </span>
    </div>

    <ChatCheckResult
      v-if="firstRoll(msg) && firstRoll(msg)?.['kind'] !== 'damage'"
      :roll="firstRoll(msg)!"
      :is-gm="isGm"
    />

    <div
      v-if="
        textsOf(msg, 'traits').length + textsOf(msg, 'itemTraits').length > 0 || isFlankingCard(msg)
      "
      class="card-traits"
    >
      <DuiBadge v-if="isFlankingCard(msg)" tone="warning">{{
        t('docs.chat.flankingTag')
      }}</DuiBadge>
      <DuiBadge v-for="trait in textsOf(msg, 'traits')" :key="trait" tone="neutral">
        {{ traitLabel(trait) }}
      </DuiBadge>
      <span
        v-if="textsOf(msg, 'traits').length > 0 && textsOf(msg, 'itemTraits').length > 0"
        class="bar"
        aria-hidden="true"
      />
      <DuiBadge v-for="trait in textsOf(msg, 'itemTraits')" :key="`item-${trait}`" tone="neutral">
        {{ traitLabel(trait) }}
      </DuiBadge>
    </div>

    <div
      v-if="
        rollModifiers(msg).length +
          textsOf(msg, 'tags').length +
          textsOf(msg, 'damageBreakdown').length >
        0
      "
      class="card-modifiers"
      data-testid="chat-modifiers"
    >
      <span
        v-for="(tag, index) in rollModifiers(msg)"
        :key="`m${index}`"
        class="mod-tag"
        :class="{ replaced: tag.replaced }"
      >
        {{ tag.text }}
      </span>
      <span
        v-for="(tag, index) in textsOf(msg, 'damageBreakdown')"
        :key="`d${index}`"
        class="mod-tag"
      >
        {{ tag }}
      </span>
      <span v-for="tag in textsOf(msg, 'tags')" :key="tag" class="mod-tag">{{ tag }}</span>
      <DuiIcon
        v-if="hidesBreakdown(msg)"
        name="eye-off"
        :size="12"
        :title="t('sheets.chat.hiddenFromPlayers')"
      />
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

    <ul v-if="entries.length > 0" class="card-entries" data-testid="chat-card-entries">
      <li v-for="entry in entries" :key="entry.name" v-tooltip="entry.text">
        <img v-if="entry.img" :src="entry.img" alt="" />
        <span>{{ entry.name }}</span>
      </li>
    </ul>

    <div
      v-if="msg.content"
      ref="textRef"
      class="card-text"
      :class="{ collapsed: isCollapsed }"
      :title="isCollapsed ? t('docs.chat.expandDescription') : undefined"
      :data-testid="isCollapsed ? 'chat-collapsed-text' : undefined"
      @click="expand"
    >
      <DuiEnrichedText
        :content="msg.style === 'emote' ? `${speakerName} ${msg.content}` : msg.content"
        :inline-rolls="msg.rolls"
        :is-gm="isGm"
        :knows-dc="msg.author === context.viewerId"
        :viewer-is-owner="viewerIsOwner"
        :origin="{ ...originOfMessage(msg) }"
      />
    </div>

    <ul
      v-if="rollTotal(msg) === null && outcomeNotes(msg).length > 0"
      class="roll-notes"
      data-testid="chat-roll-notes"
    >
      <li v-for="(note, index) in outcomeNotes(msg)" :key="index">
        <strong v-if="note.title">{{ note.title }}</strong>
        <DuiEnrichedText
          :content="note.text"
          :is-gm="isGm"
          :viewer-is-owner="viewerIsOwner"
          :origin="{ ...originOfMessage(msg) }"
        />
      </li>
    </ul>
    <ChatDamageReport
      v-if="damageReport"
      :report="damageReport"
      :undone="firstRoll(msg)?.['undone'] === true"
      :may-undo="mayUndoDamage"
      @undo="emit('chat-action', { messageId: msg.id, action: 'undoDamage' })"
    />

    <p v-if="msg.blindRedacted" class="roll-box hidden-roll" data-testid="chat-hidden-roll">
      <span>{{ t('docs.chat.hiddenRoll') }}</span>
      <strong>{{ t('docs.chat.unknown') }}</strong>
    </p>

    <div v-if="rollTotal(msg) !== null" class="roll-box">
      <div v-for="{ roll, isDamage, index } in shownRolls" :key="index" class="one-roll">
        <ChatDamageResult v-if="isDamage" :roll="roll" :kinds="damageKinds" />
        <ChatDiceResult
          v-if="!isDamage && index === 0 && reroll?.kept === 'new'"
          :roll="reroll.other"
          discarded
          data-testid="chat-old-roll"
        />
        <ChatDiceResult
          v-if="!isDamage"
          :roll="roll"
          :hide-formula="index === 0 && reroll?.kept === 'new' && !reroll.changed"
        >
          <DuiIconButton
            v-if="index === 0 && context.initiativeOf?.(msg)"
            icon="swords"
            size="sm"
            class="initiative"
            :label="t('docs.chat.setInitiative', { name: context.initiativeOf(msg)! })"
            data-testid="chat-set-initiative"
            @click="emit('chat-action', { messageId: msg.id, action: 'setInitiative' })"
          />
        </ChatDiceResult>
        <ChatDiceResult
          v-if="!isDamage && index === 0 && reroll?.kept === 'old'"
          :roll="reroll.other"
          discarded
          hide-formula
          data-testid="chat-new-roll"
        />
        <ChatDamageButtons
          v-if="canBeApplied(roll)"
          :roll="roll"
          :blocking-shields="context.blockingShields"
          @apply="
            emit('chat-action', {
              messageId: msg.id,
              action: 'applyDamage',
              rollIndex: index,
              ...$event,
            })
          "
        />
      </div>

      <ul v-if="outcomeNotes(msg).length" class="roll-notes" data-testid="chat-roll-notes">
        <li v-for="(note, index) in outcomeNotes(msg)" :key="index">
          <strong v-if="note.title">{{ note.title }}</strong>
          <DuiEnrichedText
            :content="note.text"
            :is-gm="isGm"
            :viewer-is-owner="viewerIsOwner"
            :origin="{ ...originOfMessage(msg) }"
          />
        </li>
      </ul>

      <div
        v-if="outcomeLines(msg).length"
        class="roll-outcome"
        :class="{ undone: outcomeOf(msg)?.undone, pending: outcomeOf(msg)?.pending }"
        data-testid="chat-roll-outcome"
      >
        <ul>
          <li v-for="line in outcomeLines(msg)" :key="line">{{ line }}</li>
        </ul>
        <DuiBadge v-if="outcomeOf(msg)?.undone" tone="neutral">
          {{ t('docs.chat.outcomeUndone') }}
        </DuiBadge>
      </div>
    </div>

    <ChatCardButtons
      v-if="firstRoll(msg)"
      :msg="msg"
      :context="context"
      @roll-damage="emit('roll-damage', msg.id, $event)"
      @chat-action="emit('chat-action', { ...$event, messageId: msg.id })"
    />

    <footer v-if="footer.length > 0" class="card-footer" data-testid="chat-card-footer">
      <span v-for="(line, index) in footer" :key="index">{{ line }}</span>
      <DuiIcon
        v-if="isGm && firstRoll(msg)?.['footerHidden'] === true"
        name="eye-off"
        :size="12"
        :title="t('sheets.chat.hiddenFromPlayers')"
      />
    </footer>
  </article>
</template>

<style scoped>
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

.chat-card.spoken {
  border-color: var(--dui-border);
  background: var(--dui-raised);
}

.chat-card.emote .card-text {
  font-style: italic;
  text-align: center;
}

/* Words of the person, not of the creature: framed in the colour of the player */
.chat-card.ooc {
  border-color: color-mix(in srgb, var(--author, var(--dui-border)) 60%, transparent);
  background: var(--dui-raised);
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

.names {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.2;
}

.author {
  overflow: hidden;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-delete {
  opacity: 0.45;
}

.chat-card:hover .card-delete,
.card-delete:focus-visible {
  opacity: 1;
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

.card-icon.portrait {
  width: 32px;
  height: 32px;
  border-radius: 50%;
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

.reroll-mark {
  display: inline-flex;
  margin-left: auto;
  color: var(--dui-accent);
}

.card-flavor {
  margin: 0;
  font-size: var(--dui-text-xs);
  font-weight: 600;
  color: var(--dui-text);
}

.card-flavor .degree {
  color: var(--dui-text-muted);
  font-weight: 500;
}

.card-flavor .cost {
  margin-left: 4px;
  vertical-align: middle;
}

.card-text.collapsed {
  max-height: 5.4em;
  overflow: hidden;
  cursor: pointer;
  mask-image: linear-gradient(to bottom, black 45%, transparent);
}

.card-entries {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 2px 0 0 4px;
  list-style: none;
}
.card-entries li {
  display: flex;
  align-items: center;
  gap: 8px;
  width: fit-content;
  cursor: help;
}
.card-entries img {
  width: 28px;
  height: 28px;
}
.card-entries span {
  border-bottom: 1px solid var(--dui-border);
}

.card-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 10px;
  padding-top: 5px;
  border-top: 1px solid var(--dui-border);
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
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

.card-traits {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.card-modifiers {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

.mod-tag {
  padding: 0 6px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
  line-height: 18px;
}

.mod-tag.replaced {
  text-decoration: line-through;
}

.bar {
  width: 1px;
  align-self: stretch;
  background: var(--dui-border-strong);
}

.hidden-roll {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  margin: 0;
  color: var(--dui-text-muted);
}

.roll-outcome {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-left: 2px solid var(--dui-accent);
  background: var(--dui-panel);
  font-size: 12px;
}

.roll-outcome ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.roll-outcome.pending {
  border-left-style: dashed;
}

.roll-outcome.undone ul {
  text-decoration: line-through;
  color: var(--dui-text-muted);
}

.roll-notes {
  margin: 6px 0 0;
  padding: 6px 8px;
  list-style: none;
  border-left: 2px solid var(--dui-accent);
  background: var(--dui-raised);
  font-size: 0.75rem;
}

.one-roll {
  display: grid;
  gap: 6px;
}

.one-roll + .one-roll {
  padding-top: 6px;
  border-top: 1px dashed var(--dui-border);
}
</style>
