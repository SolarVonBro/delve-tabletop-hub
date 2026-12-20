<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiTextField,
  pushToast,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import { preparePartyData, type PartyDerivedData } from '../actors/index.js';
import { restForTheNight } from '../combat/index.js';
import { PartySystemSchema, type PartySystemData } from '../schemas/index.js';
import { formatCoinsLabel, formatSigned } from './pf2eSheetHelpers.js';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

const selectedAddMember = ref('');
const awardXpAmount = ref(80);

const loc = computed(() => props.ctx.locale.value);
const { t } = useI18n();

const prepared = computed<ActorDocument | null>(() => {
  void props.ctx.revision.value;
  const doc = props.ctx.getDocument();
  if (!doc) return null;
  return preparePartyData(doc, { worldActors: props.ctx.getWorldActors() });
});

const rawSys = computed<PartySystemData>(() =>
  PartySystemSchema.parse(prepared.value?.system ?? {}),
);
const derived = computed<PartyDerivedData | null>(
  () => (prepared.value?.system?.derived as PartyDerivedData | undefined) ?? null,
);

const availablePcOptions = computed<SelectOption<string>[]>(() => {
  const inParty = new Set(rawSys.value.details.memberIds);
  return [
    { value: '', label: t('pf2e.party.selectCharacter') },
    ...props.ctx
      .getWorldActors()
      .filter((a) => a.type === 'character' && !inParty.has(a.id))
      .map((a) => ({ value: a.id, label: a.name })),
  ];
});

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable) return;
  const base = { ...(props.ctx.getRawDocument()?.system ?? {}) };
  delete base['derived'];
  props.ctx.updateDocument({ system: { ...base, ...patch } });
}

function addMember(): void {
  if (!selectedAddMember.value) return;
  patchSystem({
    details: {
      ...rawSys.value.details,
      memberIds: [...rawSys.value.details.memberIds, selectedAddMember.value],
    },
  });
  selectedAddMember.value = '';
}

function removeMember(id: string): void {
  patchSystem({
    details: {
      ...rawSys.value.details,
      memberIds: rawSys.value.details.memberIds.filter((x) => x !== id),
    },
  });
}

function partyRest(): void {
  if (!props.ctx.editable || !props.ctx.updateWorldActor) return;
  let count = 0;
  for (const id of rawSys.value.details.memberIds) {
    const pc = props.ctx.getWorldActors().find((a) => a.id === id);
    if (!pc) continue;
    const res = restForTheNight(pc);
    const cleanSys = { ...(res.updatedActor.system ?? {}) };
    delete cleanSys['derived'];
    props.ctx.updateWorldActor(pc.id, { items: res.updatedActor.items, system: cleanSys });
    count += 1;
  }
  pushToast({
    tone: 'success',
    title: t('pf2e.party.restDone', { count }),
  });
}

function awardXp(): void {
  if (!props.ctx.editable || !props.ctx.updateWorldActor || awardXpAmount.value <= 0) return;
  let count = 0;
  for (const id of rawSys.value.details.memberIds) {
    const pc = props.ctx.getWorldActors().find((a) => a.id === id);
    if (!pc) continue;
    const cleanSys = { ...(pc.system ?? {}) };
    delete cleanSys['derived'];
    const det = (cleanSys['details'] as Record<string, unknown> | undefined) ?? {};
    const xp = (det['xp'] as { value?: number; max?: number } | undefined) ?? {
      value: 0,
      max: 1000,
    };
    props.ctx.updateWorldActor(pc.id, {
      system: {
        ...cleanSys,
        details: {
          ...det,
          xp: { value: (xp.value ?? 0) + awardXpAmount.value, max: xp.max ?? 1000 },
        },
      },
    });
    count += 1;
  }
  pushToast({
    tone: 'success',
    title: t('pf2e.party.xpAwarded', { awardXpAmount: awardXpAmount.value, count }),
  });
}
</script>

<template>
  <div v-if="prepared && derived" class="pf2e-sheet">
    <header class="pf2e-header">
      <div class="pf2e-head-top">
        <DuiAvatar :src="prepared.img" :name="prepared.name" size="lg" />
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
              {{ t('pf2e.party.party') }} · {{ derived.memberCount }} · {{ t('pf2e.party.avgLv') }}
              {{ derived.averageLevel.toFixed(1) }}
            </span>
          </div>
        </div>
        <div class="pf2e-head-actions">
          <DuiButton
            v-if="ctx.editable"
            variant="secondary"
            icon="moon"
            size="sm"
            @click="partyRest"
          >
            {{ t('pf2e.party.partyRest') }}
          </DuiButton>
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
        <div class="pf2e-card">
          <div class="pf2e-card-head">
            <span>{{ t('pf2e.party.partyMembersOverview') }}</span>
            <div v-if="ctx.editable" class="pf2e-row">
              <DuiSelect v-model="selectedAddMember" :options="availablePcOptions" size="sm" />
              <DuiButton
                variant="secondary"
                icon="plus"
                size="sm"
                :disabled="!selectedAddMember"
                @click="addMember"
              >
                {{ t('pf2e.common.add') }}
              </DuiButton>
            </div>
          </div>

          <p v-if="derived.members.length === 0" class="pf2e-muted">
            {{ t('pf2e.party.noPartyMembersYet') }}
          </p>

          <table v-else class="pf2e-table">
            <thead>
              <tr>
                <th>{{ t('pf2e.party.character') }}</th>
                <th>{{ t('pf2e.common.lv') }}</th>
                <th>{{ t('pf2e.common.hp') }}</th>
                <th>{{ t('pf2e.common.ac') }}</th>
                <th>{{ t('pf2e.common.perceptionShort') }}</th>
                <th>{{ t('pf2e.party.savesShort') }}</th>
                <th>{{ t('pf2e.party.heroPointsShort') }}</th>
                <th v-if="ctx.editable" />
              </tr>
            </thead>
            <tbody>
              <tr v-for="m in derived.members" :key="m.id">
                <td>
                  <strong>{{ m.name }}</strong>
                </td>
                <td>{{ m.level }}</td>
                <td>{{ m.hp }} / {{ m.maxHp }}</td>
                <td>{{ m.ac }}</td>
                <td>{{ formatSigned(m.perception) }}</td>
                <td>
                  {{
                    `${formatSigned(m.fortitude)} / ${formatSigned(m.reflex)} / ${formatSigned(m.will)}`
                  }}
                </td>
                <td>{{ m.heroPoints }}</td>
                <td v-if="ctx.editable">
                  <DuiIconButton
                    icon="trash-2"
                    size="sm"
                    :label="t('pf2e.party.remove')"
                    @click="removeMember(m.id)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="ctx.editable" class="pf2e-card">
          <div class="pf2e-card-head">{{ t('pf2e.party.xpSharedStash') }}</div>
          <div class="pf2e-row">
            <DuiNumberField
              v-model="awardXpAmount"
              :label="t('pf2e.party.awardXp')"
              :min="10"
              :step="10"
              size="sm"
            />
            <DuiButton variant="primary" icon="crown" size="sm" @click="awardXp">
              {{ t('pf2e.party.awardAll') }}
            </DuiButton>
            <DuiBadge tone="accent">
              {{ t('pf2e.party.stashCoins') }} {{ formatCoinsLabel(rawSys.coins, loc) }}
            </DuiBadge>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
