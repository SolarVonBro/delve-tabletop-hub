<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from '@delve/ui';

/** Formula and total of a roll; a click shows what every die came up with, as in Foundry. */
const props = defineProps<{
  roll: Record<string, unknown>;
  /** The other roll of a reroll: it does not count. */
  discarded?: boolean;
  hideFormula?: boolean;
}>();
const { t } = useI18n();
const open = ref(false);

interface DieFace {
  readonly value: number;
  readonly discarded: boolean;
  readonly best: boolean;
  readonly worst: boolean;
}

interface DiceTerm {
  readonly expression: string;
  readonly total: number;
  readonly dice: readonly DieFace[];
}

const terms = computed<DiceTerm[]>(() => {
  const raw = props.roll['terms'];
  if (!Array.isArray(raw)) return [];
  return (raw as Record<string, unknown>[]).flatMap((term) => {
    if (!Array.isArray(term['results'])) return [];
    const faces = Number(term['faces']);
    return [
      {
        expression: String(term['expression'] ?? ''),
        total: Number(term['total'] ?? 0),
        dice: (term['results'] as Record<string, unknown>[]).map((result) => ({
          value: Number(result['value']),
          discarded: result['active'] === false || result['discarded'] === true,
          best: Number(result['value']) === faces,
          worst: Number(result['value']) === 1,
        })),
      },
    ];
  });
});

const total = computed(() => Number(props.roll['total'] ?? 0));

/** A natural 20 or 1 of a check colours its total. */
const natural = computed(() => {
  const d20 = terms.value.length === 1 && /d20/i.test(terms.value[0]!.expression);
  const kept = d20 ? terms.value[0]!.dice.filter((die) => !die.discarded) : [];
  if (kept.length !== 1) return '';
  return kept[0]!.best ? 'best' : kept[0]!.worst ? 'worst' : '';
});
</script>

<template>
  <div class="dice-result" :class="{ discarded }">
    <div class="roll-line">
    <button
      type="button"
      class="roll-top"
      :aria-expanded="open"
      :disabled="terms.length === 0"
      :title="terms.length > 0 ? t('docs.chat.showDice') : undefined"
      data-testid="chat-roll-total"
      @click="open = !open"
    >
      <span class="roll-formula">{{ hideFormula ? '' : String(roll['formula'] ?? '') }}</span>
      <strong class="roll-total" :class="natural">{{ total }}</strong>
    </button>
    <slot />
    </div>
    <ul v-if="open" class="dice-terms" data-testid="chat-dice">
      <li v-for="(term, index) in terms" :key="index">
        <span class="term">{{ term.expression }}</span>
        <span class="faces">
          <span
            v-for="(die, at) in term.dice"
            :key="at"
            class="die"
            :class="{ discarded: die.discarded, best: die.best, worst: die.worst }"
          >
            {{ die.value }}
          </span>
        </span>
        <strong>{{ term.total }}</strong>
      </li>
    </ul>
  </div>
</template>

<style scoped src="./dice.css"></style>
<style scoped>
.roll-formula {
  min-width: 0;
  overflow-wrap: anywhere;
  font-family: var(--dui-font-mono);
  font-size: var(--dui-text-xs);
  color: var(--dui-text-muted);
}

.roll-line {
  display: flex;
  align-items: center;
  gap: 5px;
}

.roll-line .roll-top {
  flex: 1 1 auto;
  min-width: 0;
}

.dice-result.discarded .roll-total,
.dice-result.discarded .dice-terms {
  opacity: 0.3;
}

.roll-total.best {
  color: var(--dui-success);
}

.roll-total.worst {
  color: var(--dui-danger);
}

.dice-terms {
  display: grid;
  gap: 4px;
  margin: 6px 0 0;
  padding: 6px 0 0;
  border-top: 1px solid var(--dui-border);
  list-style: none;
  font-size: var(--dui-text-xs);
}

.dice-terms li {
  display: flex;
  align-items: center;
  gap: 6px;
}
</style>
