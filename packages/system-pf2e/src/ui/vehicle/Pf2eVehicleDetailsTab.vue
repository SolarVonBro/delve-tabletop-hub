<script setup lang="ts">
import { computed, ref } from 'vue';
import { heraldicPortraitDataUrl, type ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiButton,
  DuiCombobox,
  DuiIcon,
  DuiIconButton,
  DuiNumberField,
  DuiTextField,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import type { VehicleDerivedData } from '../../actors/index.js';
import { formatTraitLabel } from '../../compendium/index.js';
import type { VehicleSystemData } from '../../schemas/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';

/** Canonical `CONFIG.PF2E.vehicleTraits` of `foundryvtt/pf2e`. */
const VEHICLE_TRAIT_SLUGS = [
  'artifact',
  'clockwork',
  'divine',
  'magical',
  'tech',
  'teleportation',
] as const;

/** Vehicle V1 Details tab (`actors/vehicle/tabs/details.hbs`) + Delve Piloting/Collision roll buttons (Г2). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: VehicleSystemData;
  derived: VehicleDerivedData;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'patch-details': [patch: Record<string, unknown>];
  'patch-traits': [patch: Record<string, unknown>];
}>();

const { t } = useI18n();
const traitDraft = ref('');

const portrait = computed(() => {
  const { img, id, name } = props.actor;
  const own = img && (props.ctx.imageUrl?.(img) ?? img);
  return own || heraldicPortraitDataUrl({ seed: id, name, size: 256 });
});

function pickPortrait(): void {
  if (!props.ctx.editable || !props.ctx.openFilePicker) return;
  props.ctx.openFilePicker({
    accept: 'image',
    onPick: (refStr) => props.ctx.updateDocument({ img: refStr }),
  });
}

function showPortrait(): void {
  if (props.actor.img) {
    props.ctx.showImage?.({ src: props.actor.img, title: props.actor.name });
  }
}

function patchSpace(patch: Partial<VehicleSystemData['details']['space']>): void {
  emit('patch-details', {
    space: { ...props.rawSys.details.space, ...patch },
  });
}

const traits = computed(() => {
  const own = new Set(props.rawSys.traits.value);
  return [...new Set([...own, ...props.derived.traits])].map((slug) => ({
    slug,
    label: formatTraitLabel(slug, props.locale),
    removable: props.ctx.editable && own.has(slug),
  }));
});

const traitOptions = computed<SelectOption<string>[]>(() =>
  VEHICLE_TRAIT_SLUGS.filter((slug) => !props.rawSys.traits.value.includes(slug)).map((slug) => ({
    value: slug,
    label: formatTraitLabel(slug, props.locale),
  })),
);

function addTrait(raw: string): void {
  const slug = raw.trim().toLowerCase().replace(/\s+/g, '-');
  traitDraft.value = '';
  if (!slug || props.rawSys.traits.value.includes(slug)) return;
  emit('patch-traits', { value: [...props.rawSys.traits.value, slug] });
}

function removeTrait(slug: string): void {
  emit('patch-traits', {
    value: props.rawSys.traits.value.filter((tr) => tr !== slug),
  });
}

function rollCollision(ev?: MouseEvent): void {
  actOnSheet(props.ctx, 'roll-collision-damage', ev);
}

function postPilotingPrompt(): void {
  if (props.ctx.isCompendiumPreview) return;
  const opts = props.derived.pilotingOptions;
  const lines =
    opts.length > 0
      ? opts.map((o) => `@Check[type:${o.checkType}|dc:${o.dc}]{${o.label}}`).join(' · ')
      : `@Check[type:piloting|dc:${props.derived.pilotingDC}]{${props.derived.pilotingCheck || t('pf2e.vehicle.pilotingCheck')}}`;
  props.ctx.postChatCard({
    title: `${props.actor.name} — ${t('pf2e.vehicle.pilotingCheck')}`,
    subtitle: props.derived.pilotingCheck || `${t('pf2e.common.dc')} ${props.derived.pilotingDC}`,
    content: lines,
    speakerAlias: props.actor.name,
  });
}
</script>

<template>
  <div class="details-tab" data-testid="pf2e-vehicle-details-tab">
    <section class="top-row">
      <div class="portrait-frame">
        <button
          type="button"
          class="portrait-btn"
          :disabled="!ctx.editable || !ctx.openFilePicker"
          :title="t('pf2e.character.changePortrait')"
          @click="pickPortrait"
        >
          <img :src="portrait" :alt="actor.name" />
        </button>
        <DuiIconButton
          v-if="actor.img && ctx.showImage"
          class="show-art"
          icon="image"
          size="sm"
          :label="t('pf2e.character.showPortrait')"
          @click="showPortrait"
        />
      </div>

      <div class="dimensions-col">
        <div class="space-grid">
          <DuiNumberField
            :model-value="rawSys.details.space.long"
            :label="t('pf2e.vehicle.spaceLong')"
            :min="5"
            :max="300"
            :step="5"
            :disabled="!ctx.editable"
            size="sm"
            data-testid="pf2e-vehicle-space-long"
            @update:model-value="$event !== null && patchSpace({ long: $event })"
          />
          <DuiNumberField
            :model-value="rawSys.details.space.wide"
            :label="t('pf2e.vehicle.spaceWide')"
            :min="5"
            :max="300"
            :step="5"
            :disabled="!ctx.editable"
            size="sm"
            data-testid="pf2e-vehicle-space-wide"
            @update:model-value="$event !== null && patchSpace({ wide: $event })"
          />
          <DuiNumberField
            :model-value="rawSys.details.space.high"
            :label="t('pf2e.vehicle.spaceHigh')"
            :min="1"
            :max="300"
            :step="1"
            :disabled="!ctx.editable"
            size="sm"
            data-testid="pf2e-vehicle-space-high"
            @update:model-value="$event !== null && patchSpace({ high: $event })"
          />
          <DuiNumberField
            :model-value="rawSys.details.price"
            :label="t('pf2e.vehicle.priceGp')"
            :min="0"
            :disabled="!ctx.editable"
            size="sm"
            data-testid="pf2e-vehicle-price"
            @update:model-value="$event !== null && emit('patch-details', { price: $event })"
          />
        </div>

        <DuiTextField
          :model-value="rawSys.details.speed"
          :label="t('pf2e.vehicle.speed')"
          :disabled="!ctx.editable"
          size="sm"
          data-testid="pf2e-vehicle-speed"
          @update:model-value="emit('patch-details', { speed: $event })"
        />
      </div>
    </section>

    <section class="pf2e-card props-card">
      <div class="prop-grid-2">
        <DuiTextField
          :model-value="rawSys.details.crew"
          :label="t('pf2e.vehicle.crew')"
          :disabled="!ctx.editable"
          size="sm"
          data-testid="pf2e-vehicle-crew"
          @update:model-value="emit('patch-details', { crew: $event })"
        />
        <DuiTextField
          :model-value="rawSys.details.passengers"
          :label="t('pf2e.vehicle.passengers')"
          :disabled="!ctx.editable"
          size="sm"
          data-testid="pf2e-vehicle-passengers"
          @update:model-value="emit('patch-details', { passengers: $event })"
        />
      </div>

      <div class="collision-row">
        <DuiNumberField
          class="dc-field"
          :model-value="rawSys.details.collisionDC"
          :label="t('pf2e.vehicle.collisionDc')"
          :disabled="!ctx.editable"
          size="sm"
          data-testid="pf2e-vehicle-collision-dc"
          @update:model-value="$event !== null && emit('patch-details', { collisionDC: $event })"
        />
        <DuiTextField
          class="dmg-field"
          :model-value="rawSys.details.collisionDamage"
          :label="t('pf2e.vehicle.collisionDamage')"
          :disabled="!ctx.editable"
          size="sm"
          data-testid="pf2e-vehicle-collision-damage"
          @update:model-value="emit('patch-details', { collisionDamage: $event })"
        />
        <DuiButton
          class="roll-btn"
          variant="secondary"
          icon="dices"
          size="sm"
          :disabled="ctx.isCompendiumPreview || !derived.collisionDamage.trim()"
          data-testid="pf2e-vehicle-collision-btn"
          @click="rollCollision($event)"
        >
          {{ t('pf2e.vehicle.rollCollision') }}
        </DuiButton>
      </div>

      <div class="piloting-row">
        <DuiTextField
          class="piloting-field"
          :model-value="rawSys.details.pilotingCheck"
          :label="t('pf2e.vehicle.pilotingCheck')"
          :disabled="!ctx.editable"
          size="sm"
          data-testid="pf2e-vehicle-piloting-check"
          @update:model-value="emit('patch-details', { pilotingCheck: $event })"
        />
        <DuiButton
          class="roll-btn"
          variant="secondary"
          icon="dice-d20"
          size="sm"
          :disabled="ctx.isCompendiumPreview"
          data-testid="pf2e-vehicle-piloting-btn"
          @click="postPilotingPrompt"
        >
          {{ t('pf2e.vehicle.rollPiloting') }}
        </DuiButton>
      </div>
    </section>

    <section class="pf2e-card traits-card" data-testid="pf2e-vehicle-traits">
      <div class="pf2e-card-head">{{ t('pf2e.vehicle.traits') }}</div>
      <div class="traits-body">
        <ul class="trait-list">
          <li v-for="tr in traits" :key="tr.slug" class="pf2e-trait trait-chip">
            <span>{{ tr.label }}</span>
            <button
              v-if="tr.removable"
              type="button"
              class="rm-btn"
              :aria-label="t('pf2e.common.delete')"
              @click="removeTrait(tr.slug)"
            >
              <DuiIcon name="x" :size="11" />
            </button>
          </li>
          <li v-if="traits.length === 0" class="pf2e-muted none">—</li>
        </ul>

        <div v-if="ctx.editable" class="add-trait-row">
          <DuiCombobox
            v-model="traitDraft"
            :options="traitOptions"
            :placeholder="t('pf2e.vehicle.addTrait')"
            allow-custom
            size="sm"
            data-testid="pf2e-vehicle-trait-picker"
            @update:model-value="if ($event) addTrait($event);"
          />
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.details-tab {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 12px;
}

.top-row {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}

.portrait-frame {
  position: relative;
  width: 112px;
  height: 112px;
  flex: none;
}

.portrait-btn {
  width: 100%;
  height: 100%;
  padding: 0;
  overflow: hidden;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  cursor: pointer;
}

.portrait-btn:disabled {
  cursor: default;
}

.portrait-btn img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.show-art {
  position: absolute;
  right: 4px;
  bottom: 4px;
  opacity: 0.85;
}

.dimensions-col {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.space-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.props-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.prop-grid-2 {
  display: grid;
  grid-template-columns: 3fr 2fr;
  gap: 8px;
}

.collision-row,
.piloting-row {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}

.dc-field {
  width: 96px;
  flex: none;
}

.dmg-field,
.piloting-field {
  flex: 1 1 auto;
  min-width: 0;
}

.roll-btn {
  flex: none;
}

.traits-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.traits-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.trait-list {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.trait-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.rm-btn {
  padding: 0 2px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  line-height: 1;
  cursor: pointer;
  opacity: 0.7;
}

.rm-btn:hover {
  opacity: 1;
}

.add-trait-row {
  max-width: 240px;
}

.none {
  font-size: 0.78rem;
}
</style>
