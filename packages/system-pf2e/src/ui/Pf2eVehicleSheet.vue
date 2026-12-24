<script setup lang="ts">
import { computed, ref } from 'vue';
import { heraldicPortraitDataUrl, type ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiEnrichedText,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiTextArea,
  DuiTextField,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import { formatTraitLabel } from '../compendium/index.js';
import { prepareVehicleData, type VehicleDerivedData } from '../actors/index.js';
import { VehicleSystemSchema, type VehicleSystemData } from '../schemas/index.js';
import { formatCheckFormula } from '../rules/modifiers/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { formatSigned } from './pf2eSheetHelpers.js';

const DELVE_DRAG_MIME = 'application/x-delve-drag';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

const selectedCrewId = ref('');
const selectedPassengerId = ref('');

const loc = computed(() => props.ctx.locale.value);
const { t } = useI18n();

const prepared = computed<ActorDocument | null>(() => {
  void props.ctx.revision.value;
  const doc = props.ctx.getDocument();
  if (!doc) return null;
  return doc.system?.derived ? doc : prepareVehicleData(doc);
});

const rawSys = computed<VehicleSystemData>(() =>
  VehicleSystemSchema.parse(prepared.value?.system ?? {}),
);
const derived = computed<VehicleDerivedData | null>(
  () => (prepared.value?.system?.derived as VehicleDerivedData | undefined) ?? null,
);

const worldActors = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.getWorldActors().filter((a) => a.type === 'character' || a.type === 'npc');
});

const crewActors = computed(() =>
  rawSys.value.details.crewActorIds
    .map((id) => worldActors.value.find((a) => a.id === id))
    .filter((a): a is ActorDocument => Boolean(a)),
);

const passengerActors = computed(() =>
  rawSys.value.details.passengerActorIds
    .map((id) => worldActors.value.find((a) => a.id === id))
    .filter((a): a is ActorDocument => Boolean(a)),
);

const availableActorOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('pf2e.party.selectCharacter') },
  ...worldActors.value.map((a) => ({ value: a.id, label: a.name })),
]);

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable) return;
  const base = { ...(props.ctx.getRawDocument()?.system ?? {}) };
  delete base['derived'];
  props.ctx.updateDocument({ system: { ...base, ...patch } });
}

function patchDetails(patch: Record<string, unknown>): void {
  patchSystem({ details: { ...rawSys.value.details, ...patch } });
}

function pickPortrait(): void {
  if (!props.ctx.editable || !props.ctx.openFilePicker) return;
  props.ctx.openFilePicker({
    accept: 'image',
    onPick: (refStr) => props.ctx.updateDocument({ img: refStr }),
  });
}

function addRosterActor(role: 'crewActorIds' | 'passengerActorIds', actorId: string): void {
  if (!props.ctx.editable || !actorId) return;
  const cur = rawSys.value.details[role];
  if (cur.includes(actorId)) return;
  patchDetails({ [role]: [...cur, actorId] });
}

function removeRosterActor(role: 'crewActorIds' | 'passengerActorIds', actorId: string): void {
  if (!props.ctx.editable) return;
  patchDetails({ [role]: rawSys.value.details[role].filter((x) => x !== actorId) });
}

function onDropRoster(ev: DragEvent, role: 'crewActorIds' | 'passengerActorIds'): void {
  if (!props.ctx.editable || !ev.dataTransfer) return;
  const raw = ev.dataTransfer.getData(DELVE_DRAG_MIME) || ev.dataTransfer.getData('text/plain');
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as { kind?: string; id?: string };
    if (parsed.kind === 'Actor' && parsed.id) {
      addRosterActor(role, parsed.id);
    }
  } catch {
    // ignore
  }
}

function rollFortitude(ev?: MouseEvent): void {
  if (!prepared.value || !derived.value) return;
  props.ctx.roll({
    label: `${prepared.value.name} — ${t('pf2e.vehicle.fortitude')}`,
    formula: formatCheckFormula(derived.value.fortitude),
    kind: 'save',
    skipDialog: ev?.shiftKey,
    speakerAlias: prepared.value.name,
  });
}

function rollCollision(): void {
  if (!prepared.value || !derived.value) return;
  props.ctx.roll({
    label: `${prepared.value.name} — ${t('pf2e.vehicle.collisionDamage')} (${t('pf2e.common.dc')} ${derived.value.collisionDC})`,
    formula: derived.value.collisionDamage || '2d6',
    kind: 'damage',
    speakerAlias: prepared.value.name,
  });
}

function postPilotingPrompt(): void {
  if (!prepared.value || !derived.value) return;
  props.ctx.postChatCard({
    title: `${prepared.value.name} — ${t('pf2e.vehicle.pilotingCheck')}`,
    subtitle: `${derived.value.pilotingCheck} · ${t('pf2e.common.dc')} ${derived.value.pilotingDC}`,
    content: `@Check[type:piloting|dc:${derived.value.pilotingDC}]{${derived.value.pilotingCheck}}`,
    speakerAlias: prepared.value.name,
  });
}

function sendVehicleToChat(): void {
  if (!prepared.value || !derived.value) return;
  props.ctx.postChatCard({
    title: prepared.value.name,
    subtitle: `${t('pf2e.vehicle.vehicle')} ${derived.value.level} · ${t('pf2e.common.ac')} ${derived.value.ac} · ${t('pf2e.common.hp')} ${derived.value.hp}/${derived.value.maxHp}`,
    content: rawSys.value.details.description || prepared.value.name,
    img: resolvePf2eIcon(prepared.value.img, 'vehicle'),
  });
}
</script>

<template>
  <div v-if="prepared && derived" class="pf2e-sheet">
    <header class="pf2e-header">
      <div class="pf2e-head-top">
        <button
          type="button"
          class="pvs-portrait-btn"
          :disabled="!ctx.editable || !ctx.openFilePicker"
          :title="t('pf2e.character.changePortrait')"
          @click="pickPortrait"
        >
          <DuiAvatar
            :src="
              prepared.img ||
              heraldicPortraitDataUrl({ seed: prepared.id, name: prepared.name, size: 128 })
            "
            :name="prepared.name"
            size="lg"
          />
        </button>
        <div class="pf2e-head-main">
          <div class="pf2e-name-row">
            <DuiTextField
              v-if="ctx.editable"
              :model-value="prepared.name"
              size="sm"
              @update:model-value="ctx.updateDocument({ name: $event })"
            />
            <h2 v-else class="pf2e-name-title">{{ prepared.name }}</h2>
            <span class="pf2e-level-pill">
              {{ `${t('pf2e.vehicle.vehicle')} ${derived.level}` }}
            </span>
            <DuiBadge v-if="derived.isDestroyed" tone="danger">
              {{ t('pf2e.vehicle.destroyed') }}
            </DuiBadge>
            <DuiBadge v-else-if="derived.isBroken" tone="warning">
              {{ t('pf2e.vehicle.broken') }}
            </DuiBadge>
            <DuiBadge tone="neutral">
              {{
                `${rawSys.details.space.long}×${rawSys.details.space.wide}×${rawSys.details.space.high} ${t('pf2e.common.feet', { n: '' }).trim()}`
              }}
            </DuiBadge>
          </div>
          <div v-if="rawSys.traits.value.length > 0" class="pf2e-traits">
            <span v-for="tr in rawSys.traits.value" :key="tr" class="pf2e-trait">
              {{ formatTraitLabel(tr, loc) }}
            </span>
          </div>
        </div>
        <div class="pf2e-head-actions">
          <DuiButton variant="secondary" icon="message-square" size="sm" @click="sendVehicleToChat">
            {{ t('pf2e.common.toChat') }}
          </DuiButton>
          <DuiIconButton
            v-if="ctx.isGm && ctx.spawnTokenOnScene"
            icon="user-plus"
            size="sm"
            :label="t('pf2e.common.spawn')"
            @click="ctx.spawnTokenOnScene()"
          />
          <DuiIconButton
            v-if="ctx.editable"
            icon="user"
            size="sm"
            :label="t('pf2e.common.prototypeToken')"
            @click="ctx.openPrototypeTokenConfig()"
          />
          <DuiIconButton
            v-if="ctx.isGm"
            icon="key-round"
            size="sm"
            :label="t('pf2e.common.ownership')"
            @click="ctx.openOwnership()"
          />
        </div>
      </div>
    </header>

    <div class="pf2e-body">
      <div class="pf2e-scroll">
        <!-- Vitals Strip -->
        <div class="pf2e-vitals-bar">
          <div class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.common.ac') }}</span>
            <span class="pf2e-stat-val accent">{{ derived.ac }}</span>
          </div>
          <button type="button" class="pf2e-stat-box clickable" @click="rollFortitude($event)">
            <span class="pf2e-stat-label">{{ t('pf2e.vehicle.fortitude') }}</span>
            <span class="pf2e-stat-val">{{ formatSigned(derived.fortitude) }}</span>
          </button>
          <div class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.common.hardness') }}</span>
            <span class="pf2e-stat-val">{{ derived.hardness }}</span>
          </div>
          <div class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.common.hpBt') }}</span>
            <span class="pf2e-stat-val">{{ `${derived.hp} / ${derived.maxHp}` }}</span>
            <span class="pf2e-stat-sub">{{ `${t('pf2e.common.bt')} ${derived.brokenThreshold}` }}</span>
          </div>
          <button
            type="button"
            class="pf2e-stat-box clickable"
            data-testid="pf2e-vehicle-collision-btn"
            @click="rollCollision"
          >
            <span class="pf2e-stat-label">{{ t('pf2e.vehicle.collision') }}</span>
            <span class="pf2e-stat-val">{{ derived.collisionDamage }}</span>
            <span class="pf2e-stat-sub">{{ `${t('pf2e.common.dc')} ${derived.collisionDC}` }}</span>
          </button>
          <button type="button" class="pf2e-stat-box clickable" @click="postPilotingPrompt">
            <span class="pf2e-stat-label">{{ t('pf2e.vehicle.pilotingCheck') }}</span>
            <span class="pf2e-stat-val">{{ `${t('pf2e.common.dc')} ${derived.pilotingDC}` }}</span>
            <span class="pf2e-stat-sub">{{ derived.pilotingCheck }}</span>
          </button>
        </div>

        <!-- Crew & Passengers Dropzones -->
        <div class="pf2e-grid-2">
          <div
            class="pf2e-card"
            data-testid="pf2e-vehicle-crew-card"
            @dragover.prevent
            @drop.prevent.stop="onDropRoster($event, 'crewActorIds')"
          >
            <div class="pf2e-card-head">
              <span>{{ `${t('pf2e.vehicle.crew')} (${crewActors.length}/${rawSys.details.crewCount})` }}</span>
            </div>
            <div v-for="a in crewActors" :key="a.id" class="pf2e-list-item">
              <button
                type="button"
                class="pf2e-link-btn"
                @click="ctx.openActorSheet?.(a.id)"
              >
                {{ a.name }}
              </button>
              <DuiIconButton
                v-if="ctx.editable"
                icon="trash-2"
                size="sm"
                :label="t('pf2e.party.remove')"
                @click="removeRosterActor('crewActorIds', a.id)"
              />
            </div>
            <div v-if="ctx.editable" class="pf2e-row">
              <DuiSelect v-model="selectedCrewId" :options="availableActorOptions" size="sm" />
              <DuiButton
                variant="secondary"
                icon="plus"
                size="sm"
                :disabled="!selectedCrewId"
                data-testid="pf2e-vehicle-add-crew"
                @click="
                  addRosterActor('crewActorIds', selectedCrewId);
                  selectedCrewId = '';
                "
              >
                {{ t('pf2e.common.add') }}
              </DuiButton>
            </div>
          </div>

          <div
            class="pf2e-card"
            data-testid="pf2e-vehicle-passengers-card"
            @dragover.prevent
            @drop.prevent.stop="onDropRoster($event, 'passengerActorIds')"
          >
            <div class="pf2e-card-head">
              <span>{{
                `${t('pf2e.vehicle.passengers')} (${passengerActors.length}/${rawSys.details.passengers})`
              }}</span>
            </div>
            <div v-for="a in passengerActors" :key="a.id" class="pf2e-list-item">
              <button
                type="button"
                class="pf2e-link-btn"
                @click="ctx.openActorSheet?.(a.id)"
              >
                {{ a.name }}
              </button>
              <DuiIconButton
                v-if="ctx.editable"
                icon="trash-2"
                size="sm"
                :label="t('pf2e.party.remove')"
                @click="removeRosterActor('passengerActorIds', a.id)"
              />
            </div>
            <div v-if="ctx.editable" class="pf2e-row">
              <DuiSelect v-model="selectedPassengerId" :options="availableActorOptions" size="sm" />
              <DuiButton
                variant="secondary"
                icon="plus"
                size="sm"
                :disabled="!selectedPassengerId"
                @click="
                  addRosterActor('passengerActorIds', selectedPassengerId);
                  selectedPassengerId = '';
                "
              >
                {{ t('pf2e.common.add') }}
              </DuiButton>
            </div>
          </div>
        </div>

        <!-- Parameters & Cargo -->
        <div class="pf2e-card">
          <div class="pf2e-card-head">{{ t('pf2e.vehicle.crewPilotingSpeed') }}</div>
          <div class="pf2e-grid-3">
            <DuiTextField
              :model-value="rawSys.details.pilotingCheck"
              :label="t('pf2e.vehicle.pilotingCheck')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="patchDetails({ pilotingCheck: $event })"
            />
            <DuiNumberField
              :model-value="rawSys.details.pilotingDC"
              :label="t('pf2e.vehicle.pilotingDc')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="$event !== null && patchDetails({ pilotingDC: $event })"
            />
            <DuiTextField
              :model-value="rawSys.details.speed"
              :label="t('pf2e.vehicle.speed')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="patchDetails({ speed: $event })"
            />
          </div>
          <div class="pf2e-grid-3">
            <DuiNumberField
              :model-value="rawSys.details.crewCount"
              :label="t('pf2e.vehicle.crew')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="$event !== null && patchDetails({ crewCount: $event })"
            />
            <DuiNumberField
              :model-value="rawSys.details.passengers"
              :label="t('pf2e.vehicle.passengers')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="$event !== null && patchDetails({ passengers: $event })"
            />
            <DuiNumberField
              :model-value="rawSys.attributes.hp.value"
              :label="t('pf2e.common.currentHp')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchSystem({
                  attributes: {
                    ...rawSys.attributes,
                    hp: { ...rawSys.attributes.hp, value: $event },
                  },
                })
              "
            />
          </div>
          <div v-if="rawSys.details.description.trim()">
            <DuiEnrichedText :content="rawSys.details.description" :is-gm="ctx.isGm" />
          </div>
          <DuiTextArea
            v-if="ctx.editable"
            :model-value="rawSys.details.description"
            :label="t('pf2e.vehicle.descriptionCargo')"
            :rows="4"
            @update:model-value="patchDetails({ description: $event })"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pvs-portrait-btn {
  padding: 0;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  cursor: pointer;
  flex: none;
  overflow: hidden;
  line-height: 0;
}

.pvs-portrait-btn:disabled {
  cursor: default;
}
</style>
