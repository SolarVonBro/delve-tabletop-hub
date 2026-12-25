<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiCheckbox, DuiDialog, DuiNumberField, useI18n, vTooltip } from '@delve/ui';
import { BOOST_LEVELS, type CharacterDerivedData } from '../../actors/index.js';
import {
  ATTRIBUTE_ABBREVIATIONS,
  ATTRIBUTE_LABELS,
  type AttributeSlug,
} from '../../constants/index.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import {
  AncestrySystemSchema,
  BackgroundSystemSchema,
  type AncestrySystemData,
  type AttributeSlot,
  type CharacterSystemData,
} from '../../schemas/index.js';
import { formatSigned, getAttributeShort, type Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eBoostButton from './Pf2eBoostButton.vue';
import {
  ancestryRow,
  apexRow,
  backgroundRow,
  levelRow,
  toggleAncestryBoost,
  toggleLegacyFlaws,
  toggleLevelBoost,
  toggleSlot,
  toggleVoluntary,
  voluntaryRow,
  type LevelRow,
} from './attributeBuilder.js';

/** Boosts of a character: every click is saved at once, as in `AttributeBuilder` of `foundryvtt/pf2e`. */
const props = defineProps<{
  open: boolean;
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
  derived: CharacterDerivedData;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'update:open': [val: boolean];
  'patch-system': [patch: Record<string, unknown>];
}>();
const { t } = useI18n();

const build = computed(() => props.derived.attributes);
const gradual = computed(() => Boolean(props.ctx.getSystemSetting?.('gradualAbilityBoosts')));
const automaticBonus = computed(() =>
  Boolean(props.ctx.getSystemSetting?.('automaticBonusProgression')),
);
const nameOf = (attribute: AttributeSlug): string => ATTRIBUTE_LABELS[attribute][props.locale];

const itemOf = (type: string): ItemDocument | null =>
  props.actor.items.find((item) => item.type === type) ?? null;
const iconOf = (item: ItemDocument): string => resolvePf2eIcon(item.img, item.type);

const ancestry = computed(() => {
  const item = itemOf('ancestry');
  if (!item) return null;
  const sys = AncestrySystemSchema.parse(item.system);
  return {
    item,
    sys,
    row: ancestryRow(sys, build.value),
    voluntary: voluntaryRow(sys, build.value),
    hint: [
      `${t('pf2e.character.boosts.boostsTitle')}: ${slotTexts(sys.boosts)}`,
      `${t('pf2e.character.boosts.flawsTitle')}: ${slotTexts(sys.flaws)}`,
    ].join('\n'),
  };
});
const background = computed(() => {
  const item = itemOf('background');
  if (!item) return null;
  const sys = BackgroundSystemSchema.parse(item.system);
  return { item, sys, row: backgroundRow(sys), hint: backgroundHint(sys.boosts) };
});
/** With two classes the one boost may go to the key attribute of either; the first class holds it. */
const classes = computed(() =>
  props.actor.items
    .filter((item) => item.type === 'class')
    .slice(0, props.ctx.getSystemSetting?.('dualClass') ? 2 : 1),
);
const levels = computed<LevelRow[]>(() =>
  BOOST_LEVELS.flatMap((level) => [
    ...(level === 20 && automaticBonus.value ? [apexRow(build.value, props.derived.level)] : []),
    levelRow(build.value, level, gradual.value),
  ]),
);

const isFree = (slot: AttributeSlot): boolean =>
  slot.value.length === ATTRIBUTE_ABBREVIATIONS.length;

function slotTexts(slots: readonly AttributeSlot[]): string {
  const texts = slots
    .filter((slot) => slot.value.length > 0)
    .map((slot) =>
      isFree(slot)
        ? t('pf2e.character.boosts.free')
        : slot.value.map(nameOf).join(` ${t('pf2e.character.boosts.or')} `),
    );
  return texts.join(', ') || '—';
}

function backgroundHint(slots: readonly AttributeSlot[]): string {
  const [first, second] = slots;
  if (slots.length === 2 && first?.value.length === 2 && second && isFree(second)) {
    const [a, b] = first.value.map(nameOf);
    return t('pf2e.character.boosts.backgroundHint', { a: a ?? '', b: b ?? '' });
  }
  return `${t('pf2e.character.boosts.boostsTitle')}: ${slotTexts(slots)}`;
}

function patchItem(item: ItemDocument, patch: Record<string, unknown>): void {
  if (!props.ctx.editable) return;
  const stored = props.ctx.getRawDocument()?.items.find((it) => it.id === item.id) ?? item;
  props.ctx.updateEmbeddedItem(item.id, { system: { ...stored.system, ...patch } });
}
function patchAncestry(change: (sys: AncestrySystemData) => Partial<AncestrySystemData>): void {
  if (ancestry.value) patchItem(ancestry.value.item, change(ancestry.value.sys));
}
function toggleBackground(attribute: AttributeSlug): void {
  const { value } = background;
  if (value) patchItem(value.item, { boosts: toggleSlot(value.sys.boosts, attribute) });
}

function patchBuild(patch: Partial<CharacterSystemData['build']['attributes']>): void {
  const { attributes } = props.rawSys.build;
  emit('patch-system', {
    build: { ...props.rawSys.build, attributes: { ...attributes, ...patch } },
  });
}
function toggleLevel(row: LevelRow, attribute: AttributeSlug): void {
  if (row.level === 17) {
    patchBuild({ apex: build.value.apex === attribute ? null : attribute });
    return;
  }
  const tier = BOOST_LEVELS.find((level) => level === row.level)!;
  const { boosts } = props.rawSys.build.attributes;
  const chosen = build.value.boosts[tier];
  patchBuild({
    boosts: { ...boosts, [tier]: toggleLevelBoost(chosen, attribute, build.value.allowed[tier]) },
  });
}

function chooseKey(attribute: AttributeSlug): void {
  if (build.value.manual) {
    emit('patch-system', { details: { ...props.rawSys.details, keyAttribute: attribute } });
  } else if (classes.value[0]) {
    patchItem(classes.value[0], { keyAbility: attribute });
  }
}

const NO_NUMBERS = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };
const toggleManual = (): void =>
  emit('patch-system', { abilities: build.value.manual ? null : { ...NO_NUMBERS } });
function setManual(attribute: AttributeSlug, value: number | null): void {
  if (value === null || value === build.value.exact[attribute]) return;
  emit('patch-system', { abilities: { ...build.value.exact, [attribute]: value } });
}

const levelLabel = (row: LevelRow): string => {
  if (row.level === 17) return t('pf2e.character.boosts.apexRow');
  return row.from === row.level
    ? t('pf2e.character.boosts.level', { level: row.level })
    : t('pf2e.character.boosts.levels', { from: row.from, level: row.level });
};
</script>

<template>
  <DuiDialog
    :open="open"
    :title="t('pf2e.character.boosts.title')"
    size="lg"
    @update:open="emit('update:open', $event)"
  >
    <div class="builder" data-testid="pf2e-attribute-builder">
      <div class="row head" :class="{ off: build.manual }">
        <span />
        <strong v-for="a in ATTRIBUTE_ABBREVIATIONS" :key="a">
          {{ getAttributeShort(a, locale) }}
        </strong>
      </div>

      <!-- Ancestry -->
      <section
        class="row part"
        :class="{ off: build.manual }"
        :inert="build.manual"
        data-testid="boosts-ancestry"
      >
        <template v-if="ancestry">
          <div class="who">
            <span v-if="ancestry.row.remaining" class="left">{{ ancestry.row.remaining }}</span>
            <img :src="iconOf(ancestry.item)" alt="" />
            <div>
              <small>{{ t('pf2e.builder.ancestry') }}</small>
              <span v-tooltip="ancestry.hint" class="name">{{ ancestry.item.name }}</span>
              <DuiCheckbox
                :model-value="ancestry.row.alternate"
                :label="t('pf2e.character.boosts.alternate')"
                data-testid="boosts-alternate"
                @update:model-value="
                  patchAncestry((sys) => ({
                    alternateAncestryBoosts: sys.alternateAncestryBoosts ? null : [],
                  }))
                "
              />
            </div>
          </div>
          <div v-for="a in ATTRIBUTE_ABBREVIATIONS" :key="a" class="cell">
            <Pf2eBoostButton
              v-if="ancestry.row.flaws[a]"
              type="flaw"
              :attribute="nameOf(a)"
              :state="ancestry.row.flaws[a]"
              :data-testid="`flaw-ancestry-${a}`"
              @toggle="patchAncestry((sys) => ({ flaws: toggleSlot(sys.flaws, a) }))"
            />
            <Pf2eBoostButton
              type="boost"
              :attribute="nameOf(a)"
              :state="ancestry.row.boosts[a]"
              :data-testid="`boost-ancestry-${a}`"
              @toggle="patchAncestry((sys) => toggleAncestryBoost(sys, a))"
            />
          </div>
        </template>
        <template v-else>
          <div class="who">
            <div>
              <small>{{ t('pf2e.builder.ancestry') }}</small>
              <span class="name">{{ t('pf2e.character.boosts.notSelected') }}</span>
            </div>
          </div>
          <p class="missing">{{ t('pf2e.character.boosts.noAncestry') }}</p>
        </template>
      </section>

      <section
        v-if="ancestry"
        class="row part"
        :class="{ off: build.manual }"
        :inert="build.manual"
        data-testid="boosts-voluntary"
      >
        <div class="who">
          <span v-if="ancestry.voluntary.remaining" class="left">
            {{ ancestry.voluntary.remaining }}
          </span>
          <div>
            <span v-tooltip="t('pf2e.character.boosts.voluntaryHint')" class="name">
              {{ t('pf2e.character.boosts.voluntary') }}
            </span>
            <DuiCheckbox
              v-tooltip="t('pf2e.character.boosts.legacyHint')"
              :model-value="ancestry.voluntary.legacy"
              :label="t('pf2e.character.boosts.legacy')"
              data-testid="boosts-legacy"
              @update:model-value="patchAncestry(toggleLegacyFlaws)"
            />
          </div>
        </div>
        <div v-for="a in ATTRIBUTE_ABBREVIATIONS" :key="a" class="cell">
          <div class="pair">
            <Pf2eBoostButton
              type="flaw"
              :attribute="nameOf(a)"
              :state="ancestry.voluntary.flaws[a]"
              :data-testid="`flaw-voluntary-${a}`"
              @toggle="patchAncestry((sys) => toggleVoluntary(sys, a, 'flaw'))"
            />
            <Pf2eBoostButton
              v-if="ancestry.voluntary.secondFlaws[a]"
              class="second"
              type="secondFlaw"
              :attribute="nameOf(a)"
              :state="ancestry.voluntary.secondFlaws[a]"
              :data-testid="`second-flaw-${a}`"
              @toggle="patchAncestry((sys) => toggleVoluntary(sys, a, 'secondFlaw'))"
            />
          </div>
          <Pf2eBoostButton
            v-if="ancestry.voluntary.boosts[a]"
            type="boost"
            :attribute="nameOf(a)"
            :state="ancestry.voluntary.boosts[a]"
            :data-testid="`boost-voluntary-${a}`"
            @toggle="patchAncestry((sys) => toggleVoluntary(sys, a, 'boost'))"
          />
        </div>
      </section>

      <!-- Background -->
      <section
        class="row part"
        :class="{ off: build.manual }"
        :inert="build.manual"
        data-testid="boosts-background"
      >
        <template v-if="background">
          <div v-tooltip="background.hint" class="who">
            <span v-if="background.row.remaining" class="left">{{ background.row.remaining }}</span>
            <img :src="iconOf(background.item)" alt="" />
            <div>
              <small>{{ t('pf2e.builder.background') }}</small>
              <span class="name">{{ background.item.name }}</span>
            </div>
          </div>
          <div v-for="a in ATTRIBUTE_ABBREVIATIONS" :key="a" class="cell">
            <Pf2eBoostButton
              type="boost"
              :attribute="nameOf(a)"
              :state="background.row.boosts[a]"
              :data-testid="`boost-background-${a}`"
              @toggle="toggleBackground(a)"
            />
          </div>
        </template>
        <template v-else>
          <div class="who">
            <div>
              <small>{{ t('pf2e.builder.background') }}</small>
              <span class="name">{{ t('pf2e.character.boosts.notSelected') }}</span>
            </div>
          </div>
          <p class="missing">{{ t('pf2e.character.boosts.noBackground') }}</p>
        </template>
      </section>

      <!-- Key attribute of the class -->
      <section
        class="row part"
        :class="{ off: build.manual }"
        :inert="build.manual"
        data-testid="boosts-class"
      >
        <template v-if="classes[0]">
          <div class="who">
            <span v-if="derived.keyOptions.length > 0 && !build.boosts.class" class="left">1</span>
            <img :src="iconOf(classes[0])" alt="" />
            <div>
              <small>{{ t('pf2e.builder.class') }}</small>
              <span class="name">{{ classes.map((it) => it.name).join(' / ') }}</span>
            </div>
          </div>
          <div v-for="a in ATTRIBUTE_ABBREVIATIONS" :key="a" class="cell">
            <Pf2eBoostButton
              v-if="!build.manual && derived.keyOptions.includes(a)"
              type="key"
              :attribute="nameOf(a)"
              :state="{
                selected: build.boosts.class === a,
                disabled: false,
                locked: derived.keyOptions.length === 1,
              }"
              :data-testid="`boost-class-${a}`"
              @toggle="chooseKey(a)"
            />
          </div>
        </template>
        <template v-else>
          <div class="who">
            <div>
              <small>{{ t('pf2e.builder.class') }}</small>
              <span class="name">{{ t('pf2e.character.boosts.notSelected') }}</span>
            </div>
          </div>
          <p class="missing">{{ t('pf2e.character.boosts.noClass') }}</p>
        </template>
      </section>

      <!-- Free boosts by level -->
      <section
        v-for="row in levels"
        :key="row.level"
        class="row level"
        :class="{ off: build.manual || !row.eligible }"
        :inert="build.manual || !row.eligible"
        :data-testid="`boosts-level-${row.level}`"
      >
        <div class="who">
          <span v-if="row.remaining" class="left">{{ row.remaining }}</span>
          <span class="name">{{ levelLabel(row) }}</span>
        </div>
        <div v-for="a in ATTRIBUTE_ABBREVIATIONS" :key="a" class="cell">
          <Pf2eBoostButton
            :type="row.level === 17 ? 'apex' : 'boost'"
            :attribute="nameOf(a)"
            :state="row.boosts[a]"
            :data-testid="`boost-${row.level}-${a}`"
            @toggle="toggleLevel(row, a)"
          />
        </div>
      </section>

      <!-- Result -->
      <section class="row total">
        <div class="who">
          <div>
            <DuiCheckbox
              v-tooltip="t('pf2e.character.boosts.manualHint')"
              :model-value="build.manual"
              :label="t('pf2e.character.boosts.manual')"
              data-testid="boosts-manual"
              @update:model-value="toggleManual"
            />
          </div>
        </div>
        <div v-for="a in ATTRIBUTE_ABBREVIATIONS" :key="a" class="cell result">
          <template v-if="build.manual">
            <Pf2eBoostButton
              type="key"
              :attribute="nameOf(a)"
              :state="{ selected: derived.keyAttribute === a, disabled: false }"
              :data-testid="`manual-key-${a}`"
              @toggle="chooseKey(a)"
            />
            <DuiNumberField
              :model-value="build.exact[a]"
              :min="-5"
              :max="10"
              :step="0.5"
              :steppers="false"
              size="sm"
              :aria-label="nameOf(a)"
              :data-testid="`manual-${a}`"
              @update:model-value="setManual(a, $event)"
            />
          </template>
          <strong v-else :data-testid="`boosts-total-${a}`">
            {{ formatSigned(derived.abilities[a]) }}
          </strong>
          <small>{{ nameOf(a) }}</small>
        </div>
      </section>
    </div>

    <template #footer>
      <DuiButton
        variant="primary"
        data-testid="pf2e-boosts-done"
        @click="emit('update:open', false)"
      >
        {{ t('pf2e.character.boosts.done') }}
      </DuiButton>
    </template>
  </DuiDialog>
</template>

<style scoped>
.builder {
  display: grid;
  gap: 6px;
}

.row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) repeat(6, 72px);
  align-items: center;
  gap: 6px;
}

.head {
  text-align: center;
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
}

.part {
  padding-bottom: 8px;
  border-bottom: 1px solid var(--dui-border);
}

.off {
  opacity: 0.4;
}

.who {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.who > div {
  display: grid;
  gap: 1px;
  min-width: 0;
}

.who img {
  width: 32px;
  height: 32px;
  border-radius: var(--dui-radius-sm);
  object-fit: cover;
}

small {
  color: var(--dui-text-muted);
  font-size: 0.7rem;
}

.name {
  font-size: 0.84rem;
  font-weight: 600;
  line-height: 1.2;
  overflow-wrap: anywhere;
}

/** How many choices are left in the row. */
.left {
  display: grid;
  flex: none;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--dui-accent);
  color: var(--dui-on-accent);
  font-size: 0.74rem;
  font-weight: 700;
}

.cell {
  display: grid;
  align-content: center;
  gap: 4px;
  min-width: 0;
}

.pair {
  display: flex;
  gap: 2px;
}

.second {
  flex: 0 0 26px;
}

.missing {
  grid-column: 2 / -1;
  margin: 0;
  color: var(--dui-text-muted);
  text-align: center;
}

.total {
  align-items: end;
  padding-top: 8px;
  border-top: 1px solid var(--dui-border-brass);
}

.result {
  justify-items: center;
  text-align: center;
}

.result strong {
  font-family: var(--dui-font-heading);
  font-size: 1.4rem;
  color: var(--dui-accent);
}
</style>
