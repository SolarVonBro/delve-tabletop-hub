<script setup lang="ts">
import { computed, ref } from 'vue';
import { heraldicPortraitDataUrl, type ActorDocument, type ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiTextField,
  confirmDialog,
  pushToast,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import { formatTraitLabel } from '../compendium/index.js';
import {
  distributePartyXp,
  preparePartyData,
  splitActorCoins,
  transferInventoryItem,
  type PartyDerivedData,
} from '../actors/index.js';
import { headerPoints } from '../checks/rerolls.js';
import { copperToCoins } from '../inventory/index.js';
import { restCard, restForTheNight } from '../hud/rest.js';
import { PartySystemSchema, type PartySystemData } from '../schemas/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { EXPLORATION_ACTIVITY_SPECS } from './character/characterSheetData.js';
import { formatCoinsLabel, formatSigned } from './pf2eSheetHelpers.js';

const DELVE_DRAG_MIME = 'application/x-delve-drag';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

const selectedAddMember = ref('');
const giveTargetId = ref('');
const awardXpAmount = ref<number | null>(80);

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

/** Hero Points, or Mythic Points of a mythic character. */
function pointsOfMember(id: string): number {
  const member = memberActors.value.find((actor) => actor.id === id);
  return member ? headerPoints(member, (key) => props.ctx.getSystemSetting?.(key)).value : 0;
}

const memberActors = computed(() => {
  void props.ctx.revision.value;
  return rawSys.value.details.memberIds
    .map((id) => props.ctx.getWorldActors().find((a) => a.id === id))
    .filter((a): a is ActorDocument => Boolean(a));
});

const availablePcOptions = computed<SelectOption<string>[]>(() => {
  void props.ctx.revision.value;
  const inParty = new Set(rawSys.value.details.memberIds);
  return [
    { value: '', label: t('pf2e.party.selectCharacter') },
    ...props.ctx
      .getWorldActors()
      .filter((a) => a.type === 'character' && !inParty.has(a.id))
      .map((a) => ({ value: a.id, label: a.name })),
  ];
});

const memberOptions = computed<SelectOption<string>[]>(() =>
  memberActors.value.map((m) => ({ value: m.id, label: m.name })),
);

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable) return;
  const base = { ...(props.ctx.getRawDocument()?.system ?? {}) };
  delete base['derived'];
  props.ctx.updateDocument({ system: { ...base, ...patch } });
}

function pickPortrait(): void {
  if (!props.ctx.editable || !props.ctx.openFilePicker) return;
  props.ctx.openFilePicker({
    accept: 'image',
    onPick: (refStr) => props.ctx.updateDocument({ img: refStr }),
  });
}

function explorationLabel(slug: string): string {
  const spec = EXPLORATION_ACTIVITY_SPECS.find((e) => e.slug === slug);
  if (!spec) return slug;
  return loc.value === 'ru' ? spec.ru : spec.en;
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

function setCoin(denom: 'pp' | 'gp' | 'sp' | 'cp', val: number | null): void {
  if (!props.ctx.editable || val === null) return;
  patchSystem({ coins: { ...rawSys.value.coins, [denom]: Math.max(0, Math.trunc(val)) } });
}

async function partyRest(): Promise<void> {
  if (!props.ctx.editable || !props.ctx.updateWorldActor) return;
  const agreed = await confirmDialog({
    title: t('pf2e.character.restForTheNight'),
    message: t('pf2e.character.restPrompt'),
    confirmLabel: t('pf2e.character.restConfirm'),
  });
  if (!agreed) return;
  let count = 0;
  for (const pc of memberActors.value) {
    const rest = restForTheNight(pc, loc.value);
    if (!rest) continue;
    props.ctx.updateWorldActor(pc.id, { items: rest.items, system: rest.system });
    props.ctx.postChatCard({ ...restCard(pc, rest, loc.value), speakerAlias: pc.name });
    count += 1;
  }
  pushToast({
    tone: 'success',
    title: t('pf2e.party.restDone', { count }),
  });
}

function awardXp(): void {
  const xpAmt = Math.trunc(awardXpAmount.value ?? 0);
  if (!props.ctx.editable || !props.ctx.updateWorldActor || xpAmt <= 0) return;
  const res = distributePartyXp(memberActors.value, xpAmt);
  for (const updated of res.updatedMembers) {
    const cleanSys = { ...(updated.system ?? {}) };
    delete cleanSys['derived'];
    props.ctx.updateWorldActor(updated.id, { system: cleanSys });
  }
  pushToast({
    tone: 'success',
    title: t('pf2e.party.xpAwarded', { awardXpAmount: xpAmt, count: res.updatedMembers.length }),
  });
}

function splitStashCoins(): void {
  if (!props.ctx.editable || !props.ctx.updateWorldActor || !prepared.value) return;
  if (memberActors.value.length === 0) return;
  const res = splitActorCoins(prepared.value, memberActors.value);
  for (const rec of res.updatedRecipients) {
    const cleanSys = { ...(rec.system ?? {}) };
    delete cleanSys['derived'];
    props.ctx.updateWorldActor(rec.id, { system: cleanSys });
  }
  patchSystem({ coins: res.remainder });
  pushToast({
    tone: 'success',
    title: t('pf2e.loot.splitDone', {
      count: memberActors.value.length,
      n: formatCoinsLabel(res.sharePerRecipient, loc.value),
    }),
  });
}

function giveStashItem(item: ItemDocument): void {
  if (!props.ctx.editable || !props.ctx.updateWorldActor || !prepared.value) return;
  const target =
    memberActors.value.find((m) => m.id === giveTargetId.value) ?? memberActors.value[0];
  if (!target) return;
  const res = transferInventoryItem(prepared.value, target, item.id);
  if (!res.ok) return;
  const cleanTargetSys = { ...(res.updatedTarget.system ?? {}) };
  delete cleanTargetSys['derived'];
  props.ctx.updateWorldActor(target.id, { items: res.updatedTarget.items, system: cleanTargetSys });
  props.ctx.updateDocument({ items: res.updatedSource.items });
  pushToast({
    tone: 'info',
    title: t('pf2e.loot.transferDone', { name: item.name, name2: target.name }),
  });
}

function transferPartyToScene(): void {
  if (!props.ctx.isGm || !props.ctx.spawnActorToken) return;
  let spawned = 0;
  for (const m of memberActors.value) {
    props.ctx.spawnActorToken(m.id);
    spawned += 1;
  }
  pushToast({
    tone: 'success',
    title: t('pf2e.party.transferredToScene', { count: spawned }),
  });
}

function onDropSheet(ev: DragEvent): void {
  if (!props.ctx.editable || !ev.dataTransfer) return;
  const raw = ev.dataTransfer.getData(DELVE_DRAG_MIME) || ev.dataTransfer.getData('text/plain');
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as {
      kind?: string;
      id?: string;
      name?: string;
      packId?: string;
      documentType?: string;
    };
    if (!parsed.kind || !parsed.id || parsed.kind === 'SystemAction') return;
    if (parsed.kind === 'Actor' && !rawSys.value.details.memberIds.includes(parsed.id)) {
      patchSystem({
        details: {
          ...rawSys.value.details,
          memberIds: [...rawSys.value.details.memberIds, parsed.id],
        },
      });
      return;
    }
    props.ctx.handleDrop({
      kind: parsed.kind,
      id: parsed.id,
      name: parsed.name ?? parsed.id,
      packId: parsed.packId,
      documentType: parsed.documentType,
    });
  } catch {
    // ignore
  }
}
</script>

<template>
  <div
    v-if="prepared && derived"
    class="pf2e-sheet"
    @dragover.prevent
    @drop.prevent.stop="onDropSheet"
  >
    <header class="pf2e-header">
      <div class="pf2e-head-top">
        <button
          type="button"
          class="pps-portrait-btn"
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
              {{
                `${t('pf2e.party.party')} · ${derived.memberCount} · ${t('pf2e.party.avgLv')} ${derived.averageLevel.toFixed(1)}`
              }}
            </span>
          </div>
        </div>
        <div class="pf2e-head-actions">
          <DuiIconButton
            v-if="ctx.editable"
            icon="user"
            size="sm"
            :label="t('pf2e.common.prototypeToken')"
            @click="ctx.openPrototypeTokenConfig()"
          />
          <DuiButton
            v-if="ctx.isGm && ctx.spawnActorToken && derived.memberCount > 0"
            variant="primary"
            icon="user-plus"
            size="sm"
            data-testid="pf2e-party-transfer-scene-btn"
            @click="transferPartyToScene"
          >
            {{ t('pf2e.party.transferToScene') }}
          </DuiButton>
          <DuiIconButton
            v-if="ctx.isGm && ctx.openSystemTool"
            icon="dice-d20"
            size="sm"
            :label="t('pf2e.tools.checkPrompt.short')"
            data-testid="pf2e-party-check-prompt"
            @click="ctx.openSystemTool('pf2e-check-prompt')"
          />
          <DuiButton
            v-if="ctx.editable"
            variant="secondary"
            icon="moon"
            size="sm"
            data-testid="pf2e-party-rest-btn"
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
        <!-- Members Overview Table -->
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
                <th>{{ t('pf2e.browser.bulk') }}</th>
                <th>{{ t('pf2e.party.heroPointsShort') }}</th>
                <th>{{ t('pf2e.character.subTabs.exploration') }}</th>
                <th v-if="ctx.editable" />
              </tr>
            </thead>
            <tbody>
              <tr v-for="m in derived.members" :key="m.id" data-testid="pf2e-party-member-row">
                <td>
                  <button
                    type="button"
                    class="pf2e-link-btn"
                    @click="ctx.openActorSheet?.(m.id)"
                  >
                    {{ m.name }}
                  </button>
                </td>
                <td>{{ m.level }}</td>
                <td>{{ `${m.hp} / ${m.maxHp}` }}</td>
                <td>{{ m.ac }}</td>
                <td>{{ formatSigned(m.perception) }}</td>
                <td>
                  {{
                    `${formatSigned(m.fortitude)} / ${formatSigned(m.reflex)} / ${formatSigned(m.will)}`
                  }}
                </td>
                <td>
                  <span>{{ m.carriedBulk }}</span>
                  <DuiBadge v-if="m.isEncumbered" tone="warning">!</DuiBadge>
                </td>
                <td>{{ pointsOfMember(m.id) }}</td>
                <td>
                  <div class="pf2e-row">
                    <DuiBadge v-for="ex in m.exploration" :key="ex" tone="neutral">
                      {{ explorationLabel(ex) }}
                    </DuiBadge>
                    <span v-if="m.exploration.length === 0" class="pf2e-muted">—</span>
                  </div>
                </td>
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

        <!-- Party Languages, Senses & Wealth Summary -->
        <div class="pf2e-grid-3">
          <div class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.character.languages') }}</div>
            <div class="pf2e-row">
              <DuiBadge v-for="l in derived.allLanguages" :key="l" tone="neutral">{{ l }}</DuiBadge>
              <span v-if="derived.allLanguages.length === 0" class="pf2e-muted">—</span>
            </div>
          </div>
          <div class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.character.senses') }}</div>
            <div class="pf2e-row">
              <DuiBadge v-for="s in derived.allSenses" :key="s" tone="neutral">
                {{ formatTraitLabel(s, loc) }}
              </DuiBadge>
              <span v-if="derived.allSenses.length === 0" class="pf2e-muted">—</span>
            </div>
          </div>
          <div class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.party.totalWealth') }}</div>
            <strong>{{ formatCoinsLabel(copperToCoins(derived.totalPartyCoinsCp), loc) }}</strong>
            <span v-if="derived.highestPerception !== null" class="pf2e-muted">
              {{
                `${t('pf2e.common.perception')}: ${formatSigned(derived.lowestPerception ?? 0)} … ${formatSigned(derived.highestPerception)}`
              }}
            </span>
          </div>
        </div>

        <!-- XP Distribution & Shared Stash -->
        <div class="pf2e-card">
          <div class="pf2e-card-head">
            <span>{{ t('pf2e.party.xpSharedStash') }}</span>
            <div v-if="ctx.editable" class="pf2e-row">
              <DuiButton
                variant="secondary"
                icon="coins"
                size="sm"
                data-testid="pf2e-party-split-coins"
                @click="splitStashCoins"
              >
                {{ t('pf2e.loot.splitAmongParty') }}
              </DuiButton>
              <DuiButton
                variant="secondary"
                icon="library"
                size="sm"
                @click="ctx.openCompendium({ tab: 'equipment' })"
              >
                {{ t('pf2e.loot.addItem') }}
              </DuiButton>
            </div>
          </div>

          <div v-if="ctx.editable" class="pf2e-row">
            <DuiNumberField
              v-model="awardXpAmount"
              :label="t('pf2e.party.awardXp')"
              :min="10"
              :step="10"
              size="sm"
            />
            <DuiButton
              variant="primary"
              icon="crown"
              size="sm"
              data-testid="pf2e-party-award-xp"
              @click="awardXp"
            >
              {{ t('pf2e.party.awardAll') }}
            </DuiButton>
          </div>

          <div class="pf2e-grid-4">
            <DuiNumberField
              :model-value="rawSys.coins.pp"
              :label="t('pf2e.loot.pp')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="setCoin('pp', $event)"
            />
            <DuiNumberField
              :model-value="rawSys.coins.gp"
              :label="t('pf2e.loot.gp')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="setCoin('gp', $event)"
            />
            <DuiNumberField
              :model-value="rawSys.coins.sp"
              :label="t('pf2e.loot.sp')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="setCoin('sp', $event)"
            />
            <DuiNumberField
              :model-value="rawSys.coins.cp"
              :label="t('pf2e.loot.cp')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="setCoin('cp', $event)"
            />
          </div>

          <div v-if="prepared.items.length > 0 && memberOptions.length > 0" class="pf2e-row">
            <DuiSelect v-model="giveTargetId" :options="memberOptions" size="sm" />
          </div>

          <div v-for="it in prepared.items" :key="it.id" class="pf2e-list-item">
            <div class="pf2e-list-main">
              <img
                :src="resolvePf2eIcon(it.img, it.type)"
                :alt="it.name"
                class="pf2e-entity-icon"
                loading="lazy"
              />
              <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(it)">
                {{ it.name }}
              </button>
              <span class="pf2e-muted">{{ `×${Number(it.system?.['quantity'] ?? 1)}` }}</span>
            </div>
            <div class="pf2e-row">
              <DuiButton
                v-if="ctx.editable && memberActors.length > 0"
                variant="secondary"
                size="sm"
                @click="giveStashItem(it)"
              >
                {{ t('pf2e.loot.take') }}
              </DuiButton>
              <DuiIconButton
                v-if="ctx.editable"
                icon="trash-2"
                size="sm"
                :label="t('pf2e.common.delete')"
                @click="ctx.deleteEmbeddedItem(it.id)"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pps-portrait-btn {
  padding: 0;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  cursor: pointer;
  flex: none;
  overflow: hidden;
  line-height: 0;
}

.pps-portrait-btn:disabled {
  cursor: default;
}
</style>
