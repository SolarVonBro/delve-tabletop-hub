<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiButton,
  DuiCombobox,
  DuiIcon,
  DuiIconButton,
  DuiSelect,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import { CREATURE_SIZES, RARITIES } from '../../constants/index.js';
import { withNpcAdjustment, type NpcAdjustment, type NpcDerivedData } from '../../actors/index.js';
import { formatTraitLabel } from '../../compendium/index.js';
import type { NpcSystemData } from '../../schemas/index.js';
import { CREATURE_SIZE_LABELS } from '../compendiumBrowserConfig.js';
import { getRarityLabel, type Pf2eLocale } from '../pf2eSheetHelpers.js';
import { TRAIT_AUTOCOMPLETE_LIST } from '../sheets/sheetDomainHelpers.js';
import Pf2eNoteField from './Pf2eNoteField.vue';
import Pf2eNpcConfig from './Pf2eNpcConfig.vue';
import Pf2eStatField from './Pf2eStatField.vue';

/** Name, level, traits and the elite and weak adjustments (`npc/partials/header.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: NpcSystemData;
  derived: NpcDerivedData;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'patch-details': [patch: Record<string, unknown>];
}>();
const { t } = useI18n();

const configOpen = ref(false);
const ADJUSTMENTS = ['elite', 'weak'] as const;

const rarities = computed(() =>
  RARITIES.map((value) => ({ value, label: getRarityLabel(value, props.locale) })),
);
const sizes = computed(() =>
  CREATURE_SIZES.map((value) => ({ value, label: CREATURE_SIZE_LABELS[value][props.locale] })),
);
const traits = computed(() => {
  const own = new Set(props.rawSys.traits.value);
  return [...new Set([...own, ...props.derived.traits])].map((slug) => ({
    slug,
    label: formatTraitLabel(slug, props.locale),
    // One that a rule gives goes away together with the rule
    removable: props.ctx.editable && own.has(slug),
  }));
});
const newTraits = computed<SelectOption<string>[]>(() =>
  TRAIT_AUTOCOMPLETE_LIST.filter(({ slug }) => !props.rawSys.traits.value.includes(slug)).map(
    ({ slug, labelRu, labelEn }) => ({
      value: slug,
      label: props.locale === 'ru' ? labelRu : labelEn,
    }),
  ),
);

const patchTraits = (patch: Record<string, unknown>): void =>
  emit('patch-system', { traits: { ...props.rawSys.traits, ...patch } });

function addTrait(name: string): void {
  const slug = name.trim().toLowerCase().replace(/\s+/g, '-');
  const { value } = props.rawSys.traits;
  if (slug && !value.includes(slug)) patchTraits({ value: [...value, slug] });
}

function adjust(adjustment: NpcAdjustment): void {
  const chosen = props.rawSys.details.adjustment === adjustment ? 'normal' : adjustment;
  const { details, attributes } = withNpcAdjustment(
    props.ctx.getRawDocument()?.system ?? {},
    chosen,
  );
  emit('patch-system', { details, attributes });
}

function rename(ev: Event): void {
  const field = ev.target as HTMLInputElement;
  const name = field.value.trim();
  if (name && name !== props.actor.name) props.ctx.updateDocument({ name });
  else field.value = props.actor.name;
}
</script>

<template>
  <header class="pf2e-header">
    <div class="line">
      <input
        v-if="ctx.editable"
        class="title"
        type="text"
        :value="actor.name"
        :aria-label="t('pf2e.npc.name')"
        data-testid="pf2e-npc-name"
        @change="rename"
        @keydown.enter="($event.target as HTMLInputElement).blur()"
      />
      <h2 v-else class="pf2e-name-title title">{{ actor.name }}</h2>
      <label class="level" data-testid="pf2e-npc-level-pill">
        <span>{{ t('pf2e.npc.creature') }}</span>
        <Pf2eStatField
          :value="derived.effectiveLevel"
          :base="rawSys.details.level"
          :label="t('pf2e.npc.level')"
          :min="-1"
          :max="30"
          :disabled="!ctx.editable"
          data-testid="pf2e-npc-level"
          @change="emit('patch-details', { level: $event })"
        />
      </label>
      <div class="pf2e-head-actions">
        <DuiButton
          v-if="ctx.isGm && ctx.spawnTokenOnScene"
          variant="primary"
          icon="user-plus"
          size="sm"
          @click="ctx.spawnTokenOnScene()"
        >
          {{ t('pf2e.common.spawn') }}
        </DuiButton>
        <DuiIconButton
          v-if="ctx.editable"
          icon="settings"
          size="sm"
          :label="t('pf2e.head.configure')"
          data-testid="pf2e-npc-configure"
          @click="configOpen = true"
        />
        <DuiIconButton
          v-if="ctx.editable"
          icon="user"
          size="sm"
          :label="t('pf2e.common.prototypeToken')"
          @click="ctx.openPrototypeTokenConfig()"
        />
        <DuiIconButton
          v-if="ctx.isGm && !ctx.isCompendiumPreview"
          icon="key-round"
          size="sm"
          :label="t('pf2e.common.ownership')"
          @click="ctx.openOwnership()"
        />
      </div>
    </div>

    <div class="line">
      <template v-if="ctx.editable">
        <DuiSelect
          class="choice"
          inline
          size="sm"
          :model-value="rawSys.traits.rarity"
          :options="rarities"
          :aria-label="t('pf2e.item.rarity')"
          data-testid="pf2e-npc-rarity"
          @update:model-value="patchTraits({ rarity: $event })"
        />
        <DuiSelect
          class="choice"
          inline
          size="sm"
          :model-value="rawSys.traits.size"
          :options="sizes"
          :aria-label="t('pf2e.browser.size')"
          data-testid="pf2e-npc-size"
          @update:model-value="patchTraits({ size: $event })"
        />
        <span class="adjustments" role="group" :aria-label="t('pf2e.npc.adjustment')">
          <button
            v-for="kind in ADJUSTMENTS"
            :key="kind"
            type="button"
            class="pf2e-roll-btn"
            :class="{ primary: rawSys.details.adjustment === kind }"
            :aria-pressed="rawSys.details.adjustment === kind"
            :data-testid="`pf2e-npc-${kind}`"
            @click="adjust(kind)"
          >
            {{ t(`pf2e.npc.${kind}`) }}
          </button>
        </span>
      </template>
      <template v-else>
        <span class="pf2e-trait" :data-rarity="rawSys.traits.rarity">
          {{ getRarityLabel(rawSys.traits.rarity, locale) }}
        </span>
        <span class="pf2e-trait">{{ CREATURE_SIZE_LABELS[derived.effectiveSize][locale] }}</span>
        <span v-if="derived.adjustment !== 'normal'" class="pf2e-trait">
          {{ t(`pf2e.npc.${derived.adjustment}`) }}
        </span>
      </template>
      <span
        v-for="trait in traits"
        :key="trait.slug"
        class="pf2e-trait"
        data-testid="pf2e-npc-trait"
      >
        {{ trait.label }}
        <button
          v-if="trait.removable"
          type="button"
          class="remove"
          :aria-label="t('pf2e.iwr.remove', { name: trait.label })"
          @click="patchTraits({ value: rawSys.traits.value.filter((slug) => slug !== trait.slug) })"
        >
          <DuiIcon name="x" :size="11" />
        </button>
      </span>
      <DuiCombobox
        v-if="ctx.editable"
        :key="rawSys.traits.value.length"
        class="add"
        :model-value="null"
        :options="newTraits"
        :placeholder="t('pf2e.npc.addTrait')"
        custom
        size="sm"
        data-testid="pf2e-npc-add-trait"
        @update:model-value="addTrait"
        @custom="addTrait"
      />
    </div>

    <Pf2eNoteField
      :value="rawSys.details.blurb"
      :placeholder="t('pf2e.npc.blurb')"
      :disabled="!ctx.editable"
      data-testid="pf2e-npc-blurb"
      @change="emit('patch-details', { blurb: $event })"
    />
    <Pf2eNpcConfig v-model:open="configOpen" :ctx="ctx" :actor="actor" />
  </header>
</template>

<style scoped>
.line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 7px;
}

.line:first-child {
  flex-wrap: nowrap;
}

.title {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
}

input.title {
  padding: 0 5px;
  border: 1px solid transparent;
  border-radius: var(--dui-radius-sm);
  background: none;
  color: var(--dui-text);
  font-family: var(--dui-font-heading);
  font-size: 1.35rem;
  font-weight: 700;
}

input.title:hover,
input.title:focus {
  border-color: var(--dui-border);
  background: var(--dui-raised);
}

.level {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  color: var(--dui-accent);
  font-weight: 700;
}

.level :deep(input) {
  width: 38px;
  font-size: 1rem;
}

.choice {
  flex: none;
  width: 124px;
}

.adjustments {
  display: inline-flex;
  gap: 4px;
}

.remove {
  margin-left: 3px;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  line-height: 0;
  opacity: 0.65;
  cursor: pointer;
}

.remove:hover {
  opacity: 1;
}

.add {
  flex: 0 1 150px;
}
</style>
