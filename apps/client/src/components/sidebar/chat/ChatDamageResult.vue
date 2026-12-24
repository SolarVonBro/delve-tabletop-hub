<script setup lang="ts">
import { computed, ref } from 'vue';
import type { DamagePart, DamageRoll } from '@delve/shared';
import { DuiIcon, useI18n } from '@delve/ui';
import { damageLook, type DamageKinds } from '../../../state/damageKinds';
import DamageFormula from '../../game/DamageFormula.vue';

/**
 * Damage by types (`damage-roll.hbs` of `foundryvtt/pf2e`): the formula, the total and what every type adds
 * to it. A click shows the dice. Players see neither formula nor dice of creatures that are not theirs.
 */
const props = defineProps<{ roll: Record<string, unknown>; kinds: DamageKinds }>();
const { t } = useI18n();
const open = ref(false);

const damage = computed(() => props.roll['damage'] as DamageRoll);
/** Persistent damage waits for the end of the turn; then it is rolled like any other. */
const waits = (part: DamagePart): boolean => part.persistent && props.roll['hitsSpeaker'] !== true;
const parts = computed(() =>
  damage.value.parts.map((part) => ({
    ...part,
    look: damageLook(props.kinds, part.type, part.persistent && part.type !== 'bleed' ? 'persistent' : null),
  })),
);
/** The host sends the formula and the dice only to those who may see them. */
const isKnown = computed(() => damage.value.parts.every((part) => part.dice !== undefined));
const rolled = computed(() =>
  isKnown.value ? parts.value.filter((part) => !waits(part) && part.dice.length > 0) : [],
);
const onlyPersistent = computed(() => damage.value.parts.every(waits));
/** Nothing is told twice: one type is named by the formula already. */
const showsParts = computed(
  () => !onlyPersistent.value && (parts.value.length > 1 || !isKnown.value),
);

interface DiceGroup {
  readonly expression: string;
  readonly total: number;
  readonly dice: DamagePart['dice'][number]['results'];
  readonly faces: number;
}
const groups = (part: DamagePart): DiceGroup[] =>
  part.dice.map(({ faces, results }) => ({
    faces,
    dice: results,
    expression: `${results.filter((die) => !die.discarded).length}d${faces}`,
    total: results.reduce((sum, die) => sum + (die.discarded ? 0 : die.value), 0),
  }));
</script>

<template>
  <div class="damage-result" data-testid="chat-damage">
    <button
      type="button"
      class="roll-top"
      :aria-expanded="open"
      :disabled="rolled.length === 0"
      :title="rolled.length > 0 ? t('docs.chat.showDice') : undefined"
      data-testid="chat-roll-total"
      @click="open = !open"
    >
      <span class="formula">
        <span v-if="roll['splashOnly'] === true" class="splash">{{ t('sheets.chat.splashRoll') }}</span>
        <DamageFormula v-if="isKnown" :parts="damage.parts" :kinds="kinds" />
        <template v-else>{{ String(roll['formula'] ?? '') }}</template>
      </span>
      <strong
        v-if="!onlyPersistent"
        class="roll-total"
        :title="
          damage.increasedFrom !== undefined
            ? t('sheets.chat.increasedFrom', { total: damage.increasedFrom })
            : undefined
        "
      >
        {{ damage.total }}<sup v-if="damage.increasedFrom !== undefined">*</sup>
      </strong>
    </button>

    <p v-if="showsParts" class="instances" data-testid="chat-damage-parts">
      <template v-for="(part, index) in parts" :key="index">
        <span v-if="index > 0">+</span>
        <span class="instance" :style="{ color: part.look.color }" :title="part.look.title || undefined">
          {{ waits(part) ? part.formula : part.total }}
          <DuiIcon v-for="icon in part.look.icons" :key="icon" :name="icon" :size="12" />
        </span>
      </template>
    </p>

    <div v-if="open" class="dice-parts" data-testid="chat-dice">
      <section v-for="(part, index) in rolled" :key="index" :style="{ '--type': part.look.color }">
        <header>
          <span>{{ part.look.title }}</span>
          <DuiIcon v-for="icon in part.look.icons" :key="icon" :name="icon" :size="12" />
        </header>
        <div v-for="(group, at) in groups(part)" :key="at" class="group">
          <span class="term">{{ group.expression }}</span>
          <span class="faces">
            <span
              v-for="(die, which) in group.dice"
              :key="which"
              class="die"
              :class="{ discarded: die.discarded, best: die.value === group.faces, worst: die.value === 1 }"
            >
              {{ die.value }}
            </span>
          </span>
          <strong>{{ group.total }}</strong>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped src="./dice.css"></style>
<style scoped>
.formula {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: var(--dui-text-sm);
}

.splash {
  margin-right: 5px;
  color: var(--dui-text-muted);
}

.roll-total sup {
  font-size: var(--dui-text-sm);
  font-weight: normal;
}

.instances {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 2px 5px;
  margin: 2px 0 0;
  font-size: var(--dui-text-sm);
}

.instance {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.dice-parts {
  display: grid;
  gap: 6px;
  margin-top: 6px;
}

.dice-parts section {
  border: 1px solid color-mix(in srgb, var(--type) 45%, transparent);
  border-radius: var(--dui-radius-sm);
}

.dice-parts header {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 2px 6px;
  background: color-mix(in srgb, var(--type) 14%, transparent);
  color: var(--type);
  font-size: var(--dui-text-xs);
}

.group {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 6px;
  font-size: var(--dui-text-xs);
}
</style>
