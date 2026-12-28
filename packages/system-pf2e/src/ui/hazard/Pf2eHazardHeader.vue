<script setup lang="ts">
import { computed } from 'vue';
import { heraldicPortraitDataUrl, type ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiCombobox,
  DuiIcon,
  DuiIconButton,
  DuiSelect,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import { RARITIES } from '../../constants/index.js';
import type { HazardDerivedData } from '../../actors/index.js';
import { formatTraitLabel } from '../../compendium/index.js';
import type { HazardSystemData } from '../../schemas/index.js';
import { getRarityLabel, type Pf2eLocale } from '../pf2eSheetHelpers.js';
import { TRAIT_AUTOCOMPLETE_LIST } from '../sheets/sheetDomainHelpers.js';
import Pf2eStatField from '../npc/Pf2eStatField.vue';

/** Portrait, edit lock, title, level, complexity and traits (`hazard/partials/header.hbs`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: HazardSystemData;
  derived: HazardDerivedData;
  editing: boolean;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'toggle-edit': [];
  'patch-system': [patch: Record<string, unknown>];
  'patch-details': [patch: Record<string, unknown>];
}>();
const { t } = useI18n();

const portrait = computed(() => {
  const { img, id, name } = props.actor;
  const own = img && (props.ctx.imageUrl?.(img) ?? img);
  return own || heraldicPortraitDataUrl({ seed: id, name, size: 256 });
});
const canPickPortrait = computed(() => props.editing && props.ctx.openFilePicker !== undefined);

function pickPortrait(): void {
  if (!canPickPortrait.value) return;
  props.ctx.openFilePicker?.({
    accept: 'image',
    onPick: (img) => props.ctx.updateDocument({ img }),
  });
}

function showPortrait(): void {
  if (props.actor.img) {
    props.ctx.showImage?.({ src: props.actor.img, title: props.actor.name });
  }
}

function rename(ev: Event): void {
  const field = ev.target as HTMLInputElement;
  const name = field.value.trim();
  if (name && name !== props.actor.name) props.ctx.updateDocument({ name });
  else field.value = props.actor.name;
}

const rarities = computed(() =>
  RARITIES.map((value) => ({ value, label: getRarityLabel(value, props.locale) })),
);
const complexities = computed(() => [
  { value: 'simple' as const, label: t('pf2e.hazard.simple') },
  { value: 'complex' as const, label: t('pf2e.hazard.complex') },
]);

const traits = computed(() => {
  const own = new Set(props.rawSys.traits.value);
  return [...new Set([...own, ...props.derived.traits])].map((slug) => ({
    slug,
    label: formatTraitLabel(slug, props.locale),
    removable: props.editing && own.has(slug),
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
</script>

<template>
  <header class="pf2e-header head">
    <div class="portrait">
      <button
        type="button"
        class="image"
        :disabled="!canPickPortrait"
        :aria-label="canPickPortrait ? t('pf2e.character.changePortrait') : actor.name"
        :title="canPickPortrait ? t('pf2e.character.changePortrait') : undefined"
        data-testid="pf2e-portrait-btn"
        @click="pickPortrait"
      >
        <img :src="portrait" :alt="actor.name" />
      </button>
      <DuiIconButton
        v-if="ctx.showImage && actor.img"
        class="show"
        icon="image"
        size="sm"
        :label="t('pf2e.character.showPortrait')"
        data-testid="pf2e-portrait-show"
        @click="showPortrait"
      />
      <DuiIconButton
        v-if="ctx.editable"
        class="lock"
        size="sm"
        :icon="editing ? 'lock-open' : 'lock'"
        :variant="editing ? 'primary' : 'secondary'"
        :aria-pressed="editing"
        :label="t(editing ? 'pf2e.hazard.lockSheet' : 'pf2e.hazard.editHazard')"
        data-testid="pf2e-hazard-lock"
        @click="emit('toggle-edit')"
      />
    </div>

    <div class="info">
      <div class="line">
        <input
          v-if="editing"
          class="title"
          type="text"
          :value="actor.name"
          :aria-label="t('pf2e.hazard.name')"
          data-testid="pf2e-hazard-name"
          @change="rename"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
        />
        <h2 v-else class="pf2e-name-title title" data-testid="pf2e-hazard-name">
          {{ actor.name }}
        </h2>

        <label class="level" data-testid="pf2e-hazard-level-pill">
          <span>{{ t('pf2e.hazard.hazard') }}</span>
          <Pf2eStatField
            v-if="editing"
            :value="derived.level"
            :base="rawSys.details.level"
            :label="t('pf2e.common.level')"
            :min="-1"
            :max="30"
            data-testid="pf2e-hazard-level"
            @change="emit('patch-details', { level: $event })"
          />
          <span v-else class="lvl-num" data-testid="pf2e-hazard-level">{{ derived.level }}</span>
        </label>

        <DuiBadge v-if="derived.isDestroyed" tone="danger" data-testid="pf2e-hazard-destroyed">
          {{ t('pf2e.hazard.destroyed') }}
        </DuiBadge>
        <DuiBadge v-else-if="derived.isBroken" tone="warning" data-testid="pf2e-hazard-broken">
          {{ t('pf2e.hazard.broken') }}
        </DuiBadge>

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

      <div class="line traits-line">
        <template v-if="editing">
          <DuiSelect
            class="choice"
            inline
            size="sm"
            :model-value="rawSys.traits.rarity"
            :options="rarities"
            :aria-label="t('pf2e.item.rarity')"
            data-testid="pf2e-hazard-rarity"
            @update:model-value="patchTraits({ rarity: $event })"
          />
          <DuiSelect
            class="choice"
            inline
            size="sm"
            :model-value="rawSys.details.isComplex ? 'complex' : 'simple'"
            :options="complexities"
            :aria-label="t('pf2e.hazard.complexity')"
            data-testid="pf2e-hazard-complexity"
            @update:model-value="emit('patch-details', { isComplex: $event === 'complex' })"
          />
        </template>
        <template v-else>
          <span
            v-if="rawSys.traits.rarity !== 'common'"
            class="pf2e-trait"
            :data-rarity="rawSys.traits.rarity"
          >
            {{ getRarityLabel(rawSys.traits.rarity, locale) }}
          </span>
          <span v-if="derived.isComplex" class="pf2e-trait complex" data-testid="pf2e-hazard-complex">
            {{ t('pf2e.hazard.complex') }}
          </span>
        </template>

        <span
          v-for="trait in traits"
          :key="trait.slug"
          class="pf2e-trait"
          data-testid="pf2e-hazard-trait"
        >
          {{ trait.label }}
          <button
            v-if="trait.removable"
            type="button"
            class="remove"
            :aria-label="t('pf2e.iwr.remove', { name: trait.label })"
            @click="patchTraits({ value: rawSys.traits.value.filter((s) => s !== trait.slug) })"
          >
            <DuiIcon name="x" :size="11" />
          </button>
        </span>

        <DuiCombobox
          v-if="editing"
          :key="rawSys.traits.value.length"
          class="add"
          custom
          size="sm"
          :model-value="null"
          :options="newTraits"
          :placeholder="t('pf2e.npc.addTrait')"
          data-testid="pf2e-hazard-add-trait"
          @update:model-value="addTrait"
          @custom="addTrait"
        />
      </div>
    </div>
  </header>
</template>

<style scoped>
.head {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  gap: 12px;
}

.portrait {
  position: relative;
  flex: none;
  width: 84px;
  height: 84px;
  line-height: 0;
}

.image {
  width: 84px;
  height: 84px;
  padding: 0;
  overflow: hidden;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-panel);
  cursor: pointer;
}

.image:disabled {
  cursor: default;
}

.image img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.show {
  position: absolute;
  left: 3px;
  bottom: 3px;
  background: var(--dui-panel);
}

.lock {
  position: absolute;
  right: 3px;
  bottom: 3px;
}

.info {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.line {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 7px;
}

.traits-line {
  flex-wrap: wrap;
  gap: 5px 6px;
}

.title {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
}

input.title {
  padding: 0 5px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-raised);
  color: var(--dui-text);
  font-family: var(--dui-font-heading);
  font-size: 1.35rem;
  font-weight: 700;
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
  width: 42px;
  font-size: 1rem;
}

.lvl-num {
  font-size: 1.05rem;
}

.choice {
  flex: none;
  width: 120px;
}

.complex {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
}

.remove {
  margin-left: 3px;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  line-height: 0;
  opacity: 0.7;
  cursor: pointer;
}

.remove:hover {
  opacity: 1;
}

.add {
  flex: 0 1 150px;
}
</style>
