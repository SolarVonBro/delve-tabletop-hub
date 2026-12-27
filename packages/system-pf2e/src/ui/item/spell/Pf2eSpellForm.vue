<script setup lang="ts">
import { computed, ref } from 'vue';
import { generateId, type ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  confirmDialog,
  DuiActionGlyph,
  DuiButton,
  DuiCheckbox,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiSwitch,
  DuiTextField,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import { formatTraitLabel } from '../../../compendium/index.js';
import { SAVE_TYPES, SPELL_PASSIVE_DEFENSES } from '../../../constants/index.js';
import { rec, text } from '../../../hud/shared.js';
import {
  addHeightenLevel,
  addVariant,
  freeRanks,
  heightenLevels,
  isCantripSpell,
  isCastInActions,
  isFocusSpell,
  isRitual,
  isVariantItem,
  loadSpell,
  newInterval,
  sortVariants,
  spellVariants,
  variantItem,
  withoutDamagePart,
  type SpellDamagePart,
  type SpellHeightening,
} from '../../../magic/index.js';
import { getSaveLabel, getTraditionOptions, type Pf2eLocale } from '../../pf2eSheetHelpers.js';
import Pf2eDamageParts, { type DamagePartRow } from '../Pf2eDamageParts.vue';
import Pf2eTagField from '../Pf2eTagField.vue';
import Pf2eAreaField from './Pf2eAreaField.vue';
import Pf2eSpellRank from './Pf2eSpellRank.vue';
import { newDamagePart, patchedPart } from './spellForm.js';

/** Details of a spell (`spell-details.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
  item: ItemDocument;
  prepared: ItemDocument;
  sys: Record<string, unknown>;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'patch-nested': [key: string, patch: Record<string, unknown>];
}>();
const { t } = useI18n();

const editable = computed(() => props.ctx.editable);
const isVariant = computed(() => isVariantItem(props.item));
const ritual = computed(() => isRitual(props.item));
const patch = (change: Record<string, unknown>): void => emit('patch-system', change);

// Basics
/** Focus spells belong to no tradition; focus cantrips may. */
const hasTraditions = computed(
  () => !ritual.value && (!isFocusSpell(props.item) || isCantripSpell(props.item)),
);
const traditions = computed(() =>
  Array.isArray(props.sys.traditions) ? props.sys.traditions.map(String) : [],
);
const areaNow = computed(() => {
  const [own, now] = [rec(props.sys.area).value, rec(rec(props.prepared.system).area).value];
  return typeof now === 'number' && now !== own
    ? t('pf2e.itemSheet.now', { value: String(now) })
    : undefined;
});
const lines = computed(() =>
  (
    [
      ['time', 'cast'],
      ['cost', 'cost'],
      ['requirements', 'requirements'],
      ['range', 'range'],
    ] as const
  ).map(([key, label]) => ({
    key,
    label: t(`pf2e.itemSheet.spell.${label}`),
    value: text(props.sys[key]),
  })),
);

// Ritual
const toggleRitual = (on: boolean): void =>
  patch({ isRitual: on, ritual: on ? { primary: '', secondary: '', casters: 0 } : null });

// Defense
const passiveOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: '—' },
  ...SPELL_PASSIVE_DEFENSES.map((d) => ({ value: d, label: t(`pf2e.item.passiveDefenses.${d}`) })),
]);
/** Attack spells are made against AC, although nobody wrote it down. */
const passive = computed(() => loadSpell(props.item).defensePassive ?? '');
const saveOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: '—' },
  ...SAVE_TYPES.map((s) => ({ value: s, label: getSaveLabel(s, props.locale) })),
]);

// Damage
const damage = computed(() => rec(props.sys.damage) as Record<string, SpellDamagePart>);
const parts = computed<DamagePartRow[]>(() =>
  Object.entries(damage.value).map(([id, part]) => ({ ...part, id })),
);
const addPart = (): void => patch({ damage: { ...damage.value, ...newDamagePart(damage.value) } });
const updatePart = (id: string, change: Partial<DamagePartRow>): void =>
  patch({ damage: { ...damage.value, [id]: patchedPart(damage.value[id], change) } });

// Heightening
const heightening = computed(
  () => (props.sys.heightening as SpellHeightening | null | undefined) ?? null,
);
const interval = computed(() =>
  heightening.value?.type === 'interval' ? heightening.value : null,
);
const levels = computed(() => heightenLevels(props.item));
const canHeighten = computed(() => editable.value && freeRanks(props.item).length > 0);
const intervalOptions = computed<SelectOption<number>[]>(() =>
  [1, 2, 3, 4].map((n) => ({ value: n, label: t('pf2e.itemSheet.spell.heightened', { n }) })),
);
const setHeightening = (next: SpellHeightening | null): void => patch({ heightening: next });

// Variants
const variants = computed(() =>
  spellVariants(props.item).map(({ id }) => {
    const { name, time } = loadSpell(props.item, { variantId: id });
    return { id, name, cost: isCastInActions(time) ? time : null };
  }),
);
function openVariant(id: string): void {
  const own = props.ctx.getRawDocument();
  const variant = own && variantItem(own, id);
  if (variant) props.ctx.openItemSheet(variant);
}
async function removeVariant({ id, name }: { id: string; name: string }): Promise<void> {
  const agreed = await confirmDialog({
    title: t('pf2e.itemSheet.spell.deleteVariantTitle'),
    message: t('pf2e.itemSheet.spell.deleteVariantText', { name }),
    confirmLabel: t('pf2e.common.delete'),
    danger: true,
  });
  if (agreed) patch({ variants: spellVariants(props.item).filter((it) => it.id !== id) });
}
const dragged = ref<string | null>(null);
function dropOn(target: string): void {
  if (dragged.value) patch({ variants: sortVariants(props.item, dragged.value, target) });
  dragged.value = null;
}
</script>

<template>
  <div class="spell-form" data-testid="pf2e-item-form-spell">
    <section class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.itemSheet.basics') }}</div>
      <div v-if="hasTraditions" class="tags">
        <span class="pf2e-muted">{{ t('pf2e.itemSheet.spell.traditions') }}</span>
        <Pf2eTagField
          :values="traditions"
          :options="getTraditionOptions(locale)"
          :placeholder="t('pf2e.itemSheet.spell.addTradition')"
          :editable="editable"
          :locale="locale"
          test-id="pf2e-spell-traditions"
          @change="patch({ traditions: $event })"
        />
      </div>
      <div class="pf2e-grid-2">
        <DuiTextField
          v-for="line in lines"
          :key="line.key"
          :model-value="line.value"
          :label="line.label"
          :disabled="!editable"
          size="sm"
          :data-testid="`pf2e-spell-${line.key}`"
          @update:model-value="patch({ [line.key]: $event })"
        />
        <Pf2eAreaField
          :area="sys.area"
          :editable="editable"
          :locale="locale"
          :hint="areaNow"
          @change="patch({ area: $event })"
        />
        <DuiTextField
          :model-value="text(sys.target)"
          :label="t('pf2e.item.targets')"
          :disabled="!editable"
          size="sm"
          data-testid="pf2e-spell-target"
          @update:model-value="patch({ target: $event })"
        />
        <DuiTextField
          :model-value="text(sys.duration)"
          :label="t('pf2e.item.duration')"
          :disabled="!editable"
          size="sm"
          data-testid="pf2e-spell-duration"
          @update:model-value="patch({ duration: $event })"
        />
        <DuiCheckbox
          v-if="!ritual"
          class="check"
          :model-value="sys.sustained === true"
          :label="t('pf2e.item.sustained')"
          :disabled="!editable"
          data-testid="pf2e-spell-sustained"
          @update:model-value="patch({ sustained: Boolean($event) })"
        />
      </div>
    </section>

    <section v-if="ritual" class="pf2e-card" data-testid="pf2e-spell-ritual">
      <div class="pf2e-card-head">{{ t('pf2e.itemSheet.levels.ritual') }}</div>
      <div class="pf2e-grid-2">
        <DuiTextField
          v-for="key in ['primary', 'secondary'] as const"
          :key="key"
          :model-value="text(rec(sys.ritual)[key])"
          :label="t(`pf2e.itemSheet.spell.${key}`)"
          :disabled="!editable"
          size="sm"
          :data-testid="`pf2e-spell-ritual-${key}`"
          @update:model-value="
            patch({ isRitual: true, ritual: { ...loadSpell(item).ritual, [key]: $event } })
          "
        />
        <DuiNumberField
          :model-value="Number(rec(sys.ritual).casters ?? 0)"
          :label="t('pf2e.itemSheet.spell.casters')"
          :disabled="!editable"
          :min="0"
          :max="100"
          size="sm"
          data-testid="pf2e-spell-ritual-casters"
          @update:model-value="
            patch({ isRitual: true, ritual: { ...loadSpell(item).ritual, casters: $event ?? 0 } })
          "
        />
      </div>
    </section>

    <template v-else>
      <section class="pf2e-card">
        <div class="pf2e-card-head">{{ t('pf2e.itemSheet.spell.defense') }}</div>
        <div class="pf2e-grid-3">
          <DuiSelect
            :model-value="passive"
            :options="passiveOptions"
            :label="t('pf2e.itemSheet.spell.passive')"
            :disabled="!editable"
            size="sm"
            data-testid="pf2e-spell-passive"
            @update:model-value="patch({ defensePassive: $event || null })"
          />
          <DuiSelect
            :model-value="text(sys.defenseSave)"
            :options="saveOptions"
            :label="t('pf2e.itemSheet.spell.save')"
            :disabled="!editable"
            size="sm"
            data-testid="pf2e-spell-save"
            @update:model-value="
              patch({ defenseSave: $event || null, ...($event ? {} : { basicSave: false }) })
            "
          />
          <DuiCheckbox
            class="check"
            :model-value="sys.basicSave === true"
            :label="t('pf2e.item.basicSave')"
            :disabled="!editable || !sys.defenseSave"
            data-testid="pf2e-spell-basic"
            @update:model-value="patch({ basicSave: Boolean($event) })"
          />
        </div>
      </section>

      <section class="pf2e-card" data-testid="pf2e-spell-damage">
        <div class="pf2e-card-head">{{ t('pf2e.itemSheet.spell.damage') }}</div>
        <Pf2eDamageParts
          :parts="parts"
          :locale="locale"
          :editable="editable"
          spell
          @add="addPart"
          @update="updatePart"
          @remove="patch(withoutDamagePart(item, $event))"
        />
      </section>
    </template>

    <section class="pf2e-card" data-testid="pf2e-spell-heightening">
      <div class="pf2e-card-head">{{ t('pf2e.itemSheet.spell.heightening') }}</div>
      <div v-if="canHeighten && !interval" class="pf2e-row">
        <DuiButton
          v-if="!heightening"
          variant="secondary"
          icon="plus"
          size="sm"
          data-testid="pf2e-heighten-interval"
          @click="setHeightening(newInterval(item))"
        >
          {{ t('pf2e.itemSheet.spell.addInterval') }}
        </DuiButton>
        <DuiButton
          variant="secondary"
          icon="plus"
          size="sm"
          data-testid="pf2e-heighten-fixed"
          @click="setHeightening(addHeightenLevel(item))"
        >
          {{ t('pf2e.itemSheet.spell.addFixed') }}
        </DuiButton>
      </div>

      <div v-if="interval" class="interval">
        <div class="pf2e-row-between">
          <strong>{{ t('pf2e.itemSheet.spell.intervalTitle') }}</strong>
          <DuiIconButton
            v-if="editable"
            icon="trash-2"
            size="sm"
            :label="t('pf2e.itemSheet.spell.removeHeightening')"
            @click="setHeightening(null)"
          />
        </div>
        <div class="pf2e-grid-3">
          <DuiSelect
            :model-value="interval.interval"
            :options="intervalOptions"
            :label="t('pf2e.itemSheet.spell.interval')"
            :disabled="!editable"
            size="sm"
            data-testid="pf2e-heighten-step"
            @update:model-value="emit('patch-nested', 'heightening', { interval: $event })"
          />
          <DuiNumberField
            v-if="rec(sys.area).value"
            :model-value="interval.area ?? 0"
            :label="t('pf2e.item.areaSizeFt')"
            :disabled="!editable"
            :step="5"
            size="sm"
            @update:model-value="emit('patch-nested', 'heightening', { area: $event ?? 0 })"
          />
          <DuiTextField
            v-for="part in parts"
            :key="part.id"
            :model-value="interval.damage?.[part.id] ?? ''"
            :label="formatTraitLabel(part.type, locale)"
            :disabled="!editable"
            size="sm"
            :data-testid="`pf2e-heighten-damage-${part.id}`"
            @update:model-value="
              emit('patch-nested', 'heightening', {
                damage: { ...interval.damage, [part.id]: $event },
              })
            "
          />
        </div>
      </div>

      <Pf2eSpellRank
        v-for="level in levels"
        :key="level.rank"
        :item="item"
        :rank="level.rank"
        :layer="level.layer"
        :editable="editable"
        :locale="locale"
        @change="setHeightening"
      />
    </section>

    <section v-if="!ritual && !isVariant" class="pf2e-card" data-testid="pf2e-spell-variants">
      <div class="pf2e-card-head">
        {{ t('pf2e.itemSheet.spell.variants') }}
        <DuiIconButton
          v-if="editable"
          icon="plus"
          size="sm"
          :label="t('pf2e.itemSheet.spell.addVariant')"
          data-testid="pf2e-variant-add"
          @click="patch({ variants: addVariant(item, generateId()) })"
        />
      </div>
      <div
        v-for="variant in variants"
        :key="variant.id"
        class="pf2e-list-item"
        data-testid="pf2e-variant"
        :draggable="editable"
        @dragstart.stop="dragged = variant.id"
        @dragend="dragged = null"
        @dragover.prevent
        @drop.prevent.stop="dropOn(variant.id)"
      >
        <span class="variant">
          {{ variant.name }}
          <DuiActionGlyph v-if="variant.cost" :cost="variant.cost" />
        </span>
        <span class="pf2e-row">
          <DuiIconButton
            :icon="editable ? 'pencil' : 'eye'"
            size="sm"
            :label="t('pf2e.itemSheet.openItem', { name: variant.name })"
            data-testid="pf2e-variant-open"
            @click="openVariant(variant.id)"
          />
          <DuiIconButton
            v-if="editable"
            icon="trash-2"
            size="sm"
            :label="t('pf2e.itemSheet.deleteItem', { name: variant.name })"
            data-testid="pf2e-variant-delete"
            @click="removeVariant(variant)"
          />
        </span>
      </div>
    </section>

    <div v-if="!isVariant" class="pf2e-row switches">
      <DuiSwitch
        v-if="!ritual"
        :model-value="sys.counteraction === true"
        :label="t('pf2e.item.counteraction')"
        :disabled="!editable"
        data-testid="pf2e-spell-counteraction"
        @update:model-value="patch({ counteraction: $event })"
      />
      <DuiSwitch
        :model-value="ritual"
        :label="t('pf2e.itemSheet.levels.ritual')"
        :disabled="!editable"
        data-testid="pf2e-spell-is-ritual"
        @update:model-value="toggleRitual($event)"
      />
    </div>
  </div>
</template>

<style scoped>
.spell-form {
  display: grid;
  gap: 10px;
}

.tags,
.interval {
  display: grid;
  gap: 6px;
}

.check {
  align-self: end;
  min-height: 30px;
}

.variant {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

[draggable='true'] {
  cursor: grab;
}

.switches {
  gap: 20px;
}
</style>
