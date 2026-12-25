<script setup lang="ts">
import { computed } from 'vue';
import {
  cardOfMessage,
  plainFormula,
  type ChatCardFollowUp,
  type ChatCardTemplateMeta,
  type ChatMessageDocument,
  type RollDamageRef,
  type RollOutcomeReport,
} from '@delve/shared';
import { DuiActionGlyph, DuiIcon, useI18n } from '@delve/ui';
import type { ChatCardAction, ChatCardContext, DamageOutcome } from './chatContext';

/** What can be done with a card, in the order of the cards of `foundryvtt/pf2e`. */
const props = defineProps<{ msg: ChatMessageDocument; context: ChatCardContext }>();
const emit = defineEmits<{
  'roll-damage': [outcome?: DamageOutcome];
  'chat-action': [action: Omit<ChatCardAction, 'messageId'>];
}>();

const { t } = useI18n();

interface CardButton {
  readonly key: string;
  readonly testid: string;
  readonly run: () => void;
  readonly guarded?: boolean;
  readonly label?: string;
  readonly icon?: string;
  /** Icon after the label with an explanation of its own. */
  readonly mark?: { readonly icon: string; readonly title: string };
  readonly cost?: string;
  /** Said by the tooltip; the only name of a button without a label. */
  readonly title?: string;
  readonly tone?: 'primary' | 'accent';
  readonly row?: string;
  readonly disabled?: boolean;
}

const card = computed(() => cardOfMessage(props.msg) as Record<string, unknown> | undefined);
const canUse = computed(() => props.context.canUseCard?.(props.msg) !== false);
const isRolled = computed(() => typeof card.value?.['total'] === 'number');
const outcome = computed(() => card.value?.['outcome'] as RollOutcomeReport | undefined);

/** A second press before the first one is answered would roll or spend twice. */
const PRESS_PAUSE_MS = 500;
const pressedAt = new Map<string, number>();

function press(button: CardButton): void {
  const now = performance.now();
  if (button.guarded && now - (pressedAt.get(button.key) ?? -Infinity) < PRESS_PAUSE_MS) return;
  pressedAt.set(button.key, now);
  button.run();
}

const DAMAGE_BUTTONS = [
  { outcome: 'success', label: 'sheets.chat.damage' },
  { outcome: 'criticalSuccess', label: 'sheets.chat.criticalDamage' },
] as const;

/** An attack offers damage and critical damage, whatever it came to (`check/roll.hbs`). */
const damageButtons = computed<CardButton[]>(() => {
  const roll = card.value;
  const formula = typeof roll?.['damageFormula'] === 'string' ? roll['damageFormula'].trim() : '';
  if (!canUse.value || !formula) return [];
  const ref = roll?.['damageRef'] as RollDamageRef | undefined;
  const one = (label: string): CardButton[] => [
    {
      key: 'damage',
      testid: 'chat-roll-damage',
      label,
      tone: 'primary',
      guarded: true,
      run: () => emit('roll-damage'),
    },
  ];
  if (roll?.['kind'] === 'attack' && ref && ref.source !== 'spell') {
    return DAMAGE_BUTTONS.map((button) => ({
      key: button.outcome,
      testid: 'chat-roll-damage',
      label: t(button.label),
      tone: 'primary',
      row: 'damage',
      mark:
        roll['degreeOfSuccess'] === button.outcome
          ? { icon: 'target', title: t('sheets.chat.rolledDegree') }
          : undefined,
      guarded: true,
      run: () => emit('roll-damage', button.outcome),
    }));
  }
  const kinds = Array.isArray(roll?.['damageKinds']) ? (roll['damageKinds'] as string[]) : [];
  const heals = kinds.includes('healing') || roll?.['damageType'] === 'healing';
  const harms = kinds.includes('damage') || !heals;
  if (ref?.source === 'spell') {
    if (isRolled.value) return one(t('sheets.chat.damage'));
    if (heals && harms) return one(t('sheets.chat.rollDamageOrHealing'));
    return one(t(heals ? 'sheets.chat.rollHealing' : 'sheets.chat.rollDamage'));
  }
  return one(
    t(heals && !harms ? 'sheets.chat.rollHealingFormula' : 'sheets.chat.rollDamageFormula', {
      formula: plainFormula(formula),
    }),
  );
});

const area = computed<ChatCardTemplateMeta | null>(() => {
  const raw = canUse.value ? card.value?.['template'] : null;
  if (!raw || typeof raw !== 'object') return null;
  const meta = raw as ChatCardTemplateMeta;
  const known = ['circle', 'cone', 'ray', 'rect'].includes(meta.t);
  return known && typeof meta.distance === 'number' && meta.distance > 0 ? meta : null;
});

const areaButtons = computed<CardButton[]>(() => {
  if (!area.value) return [];
  const { label, distance } = area.value;
  return [
    {
      key: 'template',
      testid: 'chat-place-template',
      row: 'template',
      icon: 'shapes',
      tone: 'accent',
      label: label
        ? t('docs.chat.placeArea', { area: label })
        : t('docs.chat.placeTemplate', { distance }),
      guarded: true,
      run: () => emit('chat-action', { action: 'placeTemplate' }),
    },
    ...(props.context.hasTemplate?.(props.msg)
      ? [
          {
            key: 'clear',
            testid: 'chat-clear-templates',
            row: 'template',
            icon: 'trash-2',
            title: t('docs.chat.clearTemplates'),
            run: () => emit('chat-action', { action: 'clearTemplates' }),
          },
        ]
      : []),
  ];
});

/** A saving throw is open to everybody, the rest only to the owner of the creature. */
const followUps = computed(() => {
  const raw = card.value?.['actions'];
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (a): a is ChatCardFollowUp =>
      typeof a?.label === 'string' &&
      typeof a?.actionId === 'string' &&
      (canUse.value || a.bySelected === true),
  );
});

const followUpButtons = (after: ChatCardFollowUp['after']): CardButton[] =>
  followUps.value
    .filter((action) => action.after === after)
    .map((action) => ({
      key: action.actionId,
      testid: isRolled.value ? 'chat-follow-up' : 'chat-card-action',
      label:
        action.dc === undefined
          ? action.label
          : `${action.label} ${t('docs.chat.cardDc', { dc: action.dc })}`,
      cost: action.actionCost,
      row: action.row,
      disabled: action.disabled,
      tone: isRolled.value || action.bySelected ? 'primary' : undefined,
      guarded: true,
      run: () => emit('chat-action', { action: 'systemAction', systemActionId: action.actionId }),
    }));

/** What a check did by the rules: the GM confirms it, chooses, or takes it back. */
const outcomeButtons = computed<CardButton[]>(() => {
  const report = outcome.value;
  if (!props.context.isGm || !isRolled.value || report?.undone) return [];
  const apply = (option?: string) => (): void =>
    emit('chat-action', {
      action: 'applyOutcome',
      ...(option === undefined ? {} : { systemActionId: option }),
    });
  return [
    ...(report?.pending
      ? [
          {
            key: 'apply-outcome',
            testid: 'chat-apply-outcome',
            label: t('docs.chat.applyOutcome'),
            tone: 'primary' as const,
            guarded: true,
            run: apply(),
          },
        ]
      : []),
    ...(report?.options ?? []).map((option) => ({
      key: `outcome-${option.id}`,
      testid: 'chat-outcome-option',
      label: option.label,
      tone: 'primary' as const,
      guarded: true,
      run: apply(option.id),
    })),
    ...(Array.isArray(card.value?.['outcomeUndo'])
      ? [
          {
            key: 'undo-outcome',
            testid: 'chat-undo-outcome',
            icon: 'undo-2',
            label: t('docs.chat.undoOutcome'),
            run: () => emit('chat-action', { action: 'undoOutcome' }),
          },
        ]
      : []),
  ];
});

const rerollButtons = computed<CardButton[]>(() =>
  (props.context.rerollsOf?.(props.msg) ?? []).flatMap(({ id, button, icon }) =>
    button
      ? [
          {
            key: id,
            testid: 'chat-hero-reroll',
            icon,
            label: button,
            tone: 'accent' as const,
            guarded: true,
            run: () => emit('chat-action', { action: 'reroll', resource: id }),
          },
        ]
      : [],
  ),
);

const rows = computed(() => {
  // On a roll what follows from it comes last; a card starts with it
  const own = followUpButtons(undefined);
  const buttons = [
    ...outcomeButtons.value,
    ...(isRolled.value ? [] : own),
    ...damageButtons.value,
    ...followUpButtons('damage'),
    ...areaButtons.value,
    ...followUpButtons('template'),
    ...rerollButtons.value,
    ...(isRolled.value ? own : []),
  ];
  const result: CardButton[][] = [];
  for (const button of buttons) {
    const last = result.at(-1);
    if (button.row !== undefined && last?.[0]?.row === button.row) last.push(button);
    else result.push([button]);
  }
  return result;
});
</script>

<template>
  <div v-if="rows.length > 0" class="card-buttons">
    <div v-for="row in rows" :key="row[0]!.key" class="row">
      <button
        v-for="button in row"
        :key="button.key"
        type="button"
        class="dmg-btn"
        :class="[button.tone, { small: !button.label }]"
        :disabled="button.disabled"
        :title="button.title"
        :aria-label="button.label ? undefined : button.title"
        :data-testid="button.testid"
        @click="press(button)"
      >
        <DuiIcon v-if="button.icon" :name="button.icon" :size="12" />
        <span v-if="button.label" class="label">{{ button.label }}</span>
        <DuiActionGlyph v-if="button.cost" :cost="button.cost" />
        <DuiIcon
          v-if="button.mark"
          :name="button.mark.icon"
          :size="12"
          :title="button.mark.title"
        />
      </button>
    </div>
  </div>
</template>

<style scoped>
.card-buttons {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.row {
  display: flex;
  gap: 4px;
}

.dmg-btn {
  display: inline-flex;
  flex: 1 1 0;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
  min-height: 24px;
  padding: 3px 7px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-bg);
  color: var(--dui-text);
  font-size: 11px;
  line-height: 1.2;
  cursor: pointer;
}

.label {
  min-width: 0;
  overflow-wrap: anywhere;
}

.dmg-btn.small {
  flex: 0 0 28px;
  padding: 0;
}

.dmg-btn.primary {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
  font-weight: 600;
}

.dmg-btn.accent {
  border-color: var(--dui-border-brass);
  color: var(--dui-accent);
}

.dmg-btn:hover:not(:disabled) {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.dmg-btn.small:hover:not(:disabled) {
  border-color: var(--dui-danger);
  background: var(--dui-bg);
  color: var(--dui-danger);
}

.dmg-btn:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}
</style>
