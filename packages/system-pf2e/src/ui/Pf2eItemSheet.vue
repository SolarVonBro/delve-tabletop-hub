<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiEnrichedText,
  DuiIconButton,
  DuiNumberField,
  DuiSegmented,
  DuiSelect,
  DuiSwitch,
  DuiTabs,
  DuiTextArea,
  DuiTextField,
  type SelectOption,
  type TabItem,
  useI18n,
} from '@delve/ui';
import { RARITIES, type Rarity } from '../constants/index.js';
import { formatTraitLabel } from '../compendium/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { searchTraitSuggestions } from './sheets/sheetDomainHelpers.js';
import {
  extractTemplateFromText,
  formatCoinsLabel,
  getRarityLabel,
} from './pf2eSheetHelpers.js';
import Pf2eItemDetailsForm from './item/Pf2eItemDetailsForm.vue';
import Pf2eItemRulesTab from './item/Pf2eItemRulesTab.vue';

const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
}>();

const activeTab = ref('description');
const descMode = ref<'read' | 'edit'>('read');
const traitInput = ref('');

const loc = computed(() => props.ctx.locale.value);
const { t } = useI18n();

const item = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.getDocument();
});

const sys = computed<Record<string, unknown>>(
  () => (item.value?.system ?? {}) as Record<string, unknown>,
);

const tabs = computed<TabItem[]>(() => [
  { id: 'description', label: t('pf2e.common.description'), icon: 'file-text' },
  { id: 'details', label: t('pf2e.item.details'), icon: 'sliders-horizontal' },
  { id: 'rules', label: t('pf2e.item.rules'), icon: 'code' },
]);

const descModeOptions = computed(() => [
  { value: 'read', label: t('pf2e.character.bioRead') },
  { value: 'edit', label: t('pf2e.character.bioEdit') },
]);

const isEditDesc = computed(() => props.ctx.editable && descMode.value === 'edit');

const traits = computed<string[]>(() => {
  const tr = sys.value['traits'] as { value?: string[] } | undefined;
  return Array.isArray(tr?.value) ? tr.value : [];
});

const rarity = computed<Rarity>(() => {
  const tr = sys.value['traits'] as { rarity?: Rarity } | undefined;
  return tr?.rarity ?? 'common';
});

const level = computed<number>(() => {
  const lv = sys.value['level'];
  return typeof lv === 'number' ? lv : 0;
});

const rules = computed<Record<string, unknown>[]>(() =>
  Array.isArray(sys.value['rules']) ? (sys.value['rules'] as Record<string, unknown>[]) : [],
);

const priceLabel = computed(() => {
  const priceObj = sys.value['price'] as { value?: Record<string, number> } | undefined;
  if (!priceObj?.value) return '';
  return formatCoinsLabel(priceObj.value, loc.value);
});

const bulkLabel = computed(() => {
  const b = sys.value['bulk'];
  if (b === undefined || b === null || b === '-') return '';
  return `${t('pf2e.browser.bulk')}: ${String(b)}`;
});

const publication = computed(() => {
  const pub = sys.value['publication'] as
    | { title?: string; license?: string; remaster?: boolean }
    | undefined;
  return {
    title: pub?.title ?? String(sys.value['source'] ?? ''),
    license: pub?.license ?? 'ORC',
    remaster: pub?.remaster !== false,
  };
});

const rarityOptions = computed<SelectOption<Rarity>[]>(() =>
  RARITIES.map((r) => ({ value: r, label: getRarityLabel(r, loc.value) })),
);

const traitSuggestions = computed(() =>
  traitInput.value.trim() ? searchTraitSuggestions(traitInput.value, traits.value, 8) : [],
);

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable || !item.value) return;
  props.ctx.updateDocument({
    system: {
      ...sys.value,
      ...patch,
    },
  });
}

function patchNested(key: string, patch: Record<string, unknown>): void {
  const cur = (sys.value[key] as Record<string, unknown> | undefined) ?? {};
  patchSystem({ [key]: { ...cur, ...patch } });
}

function pickIcon(): void {
  if (!props.ctx.editable || !props.ctx.openFilePicker) return;
  props.ctx.openFilePicker({
    accept: 'image',
    onPick: (refStr) => props.ctx.updateDocument({ img: refStr }),
  });
}

function addTrait(slug?: string): void {
  const clean = (slug ?? traitInput.value).trim().toLowerCase();
  if (!clean || !props.ctx.editable) return;
  patchNested('traits', { value: [...new Set([...traits.value, clean])] });
  traitInput.value = '';
}

function removeTrait(tr: string): void {
  if (!props.ctx.editable) return;
  patchNested('traits', { value: traits.value.filter((x) => x !== tr) });
}

function sendToChat(): void {
  if (!item.value) return;
  const dmg =
    item.value.type === 'weapon'
      ? `${(sys.value['damage'] as { dice?: number; die?: string } | undefined)?.dice ?? 1}${(sys.value['damage'] as { die?: string } | undefined)?.die ?? 'd8'}`
      : typeof sys.value['damageFormula'] === 'string'
        ? sys.value['damageFormula']
        : undefined;
  const dmgType =
    item.value.type === 'weapon'
      ? ((sys.value['damage'] as { damageType?: string } | undefined)?.damageType ?? undefined)
      : typeof sys.value['damageType'] === 'string'
        ? sys.value['damageType']
        : undefined;
  const desc = typeof sys.value['description'] === 'string' ? sys.value['description'] : '';
  const actionCost =
    (sys.value['time'] as string | number | undefined) ??
    (sys.value['actionType'] as string | number | undefined) ??
    null;
  props.ctx.postChatCard({
    title: item.value.name,
    subtitle: `${t(`pf2e.itemTypes.${item.value.type}`)} · ${t('pf2e.common.lv')} ${level.value}`,
    traits: traits.value,
    content: desc || item.value.name,
    damageFormula: dmg || undefined,
    damageType: dmgType,
    img: resolvePf2eIcon(item.value.img, item.value.type),
    actionCost,
    template: extractTemplateFromText(desc),
  });
}
</script>

<template>
  <div v-if="item" class="pf2e-sheet">
    <!-- Header with Color PF2e Icon Picker, Name, Level, Price, Bulk & To Chat -->
    <header class="pf2e-header">
      <div class="pf2e-head-top">
        <button
          type="button"
          class="pis-icon-btn"
          :disabled="!ctx.editable || !ctx.openFilePicker"
          :title="t('pf2e.character.changePortrait')"
          @click="pickIcon"
        >
          <img
            :src="resolvePf2eIcon(item.img, item.type)"
            :alt="item.name"
            class="pis-head-icon"
          />
        </button>

        <div class="pf2e-head-main">
          <div class="pf2e-name-row">
            <DuiTextField
              v-if="ctx.editable"
              :model-value="item.name"
              size="sm"
              @update:model-value="ctx.updateDocument({ name: $event })"
            />
            <h2 v-else class="pf2e-name-title">{{ item.name }}</h2>
            <span class="pf2e-level-pill">{{ `${t('pf2e.common.lv')} ${level}` }}</span>
            <DuiBadge tone="neutral">{{ t(`pf2e.itemTypes.${item.type}`) }}</DuiBadge>
            <DuiBadge v-if="priceLabel" tone="accent">{{ priceLabel }}</DuiBadge>
            <DuiBadge v-if="bulkLabel" tone="neutral">{{ bulkLabel }}</DuiBadge>
          </div>
          <div class="pf2e-traits">
            <span class="pf2e-trait" :data-rarity="rarity">
              {{ getRarityLabel(rarity, loc) }}
            </span>
            <span v-for="tr in traits" :key="tr" class="pf2e-trait">
              {{ formatTraitLabel(tr, loc) }}
              <button
                v-if="ctx.editable"
                type="button"
                class="pf2e-cond-btn"
                @click="removeTrait(tr)"
              >
                ×
              </button>
            </span>
          </div>
        </div>

        <div class="pf2e-head-actions">
          <DuiButton
            variant="secondary"
            icon="message-square"
            size="sm"
            data-testid="pf2e-item-to-chat"
            @click="sendToChat"
          >
            {{ t('pf2e.common.toChat') }}
          </DuiButton>
          <DuiIconButton
            v-if="ctx.isGm && !ctx.parentActorId"
            icon="key-round"
            size="sm"
            :label="t('pf2e.common.ownership')"
            @click="ctx.openOwnership()"
          />
        </div>
      </div>
    </header>

    <div class="pf2e-body">
      <DuiTabs v-model="activeTab" :tabs="tabs" :label="item.name">
        <!-- TAB 1: DESCRIPTION, TRAIT TAGS, PUBLICATION & GM SECRETS -->
        <div v-if="activeTab === 'description'" class="pf2e-scroll">
          <div class="pf2e-card">
            <div class="pf2e-grid-3">
              <DuiNumberField
                :model-value="level"
                :label="t('pf2e.common.level')"
                :disabled="!ctx.editable"
                :min="0"
                :max="30"
                size="sm"
                @update:model-value="$event !== null && patchSystem({ level: $event })"
              />
              <DuiSelect
                :model-value="rarity"
                :options="rarityOptions"
                :label="t('pf2e.item.rarity')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="patchNested('traits', { rarity: $event })"
              />
              <div v-if="ctx.editable" class="pis-trait-picker">
                <div class="pf2e-row">
                  <DuiTextField
                    v-model="traitInput"
                    :label="t('pf2e.browser.groups.traits')"
                    :placeholder="t('pf2e.browser.traitSearchPlaceholder')"
                    size="sm"
                    data-testid="pf2e-item-trait-input"
                    @keyup.enter="addTrait()"
                  />
                  <DuiButton
                    variant="secondary"
                    icon="plus"
                    size="sm"
                    data-testid="pf2e-item-trait-add"
                    @click="addTrait()"
                  >
                    {{ t('pf2e.common.add') }}
                  </DuiButton>
                </div>
                <div v-if="traitSuggestions.length > 0" class="pis-suggest-row">
                  <button
                    v-for="sg in traitSuggestions"
                    :key="sg.slug"
                    type="button"
                    class="pf2e-roll-btn"
                    data-testid="pf2e-trait-suggestion"
                    @click="addTrait(sg.slug)"
                  >
                    {{ loc === 'ru' ? `${sg.labelRu} (${sg.slug})` : sg.labelEn }}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- Rich-Text Description -->
          <div class="pf2e-card">
            <div class="pf2e-card-head">
              <span>{{ t('pf2e.common.description') }}</span>
              <DuiSegmented
                v-if="ctx.editable"
                v-model="descMode"
                :options="descModeOptions"
                :label="t('pf2e.common.description')"
                size="sm"
                data-testid="pf2e-item-desc-mode"
              />
            </div>

            <template v-if="isEditDesc">
              <component
                :is="ctx.richTextEditor"
                v-if="ctx.richTextEditor"
                :model-value="String(sys['description'] ?? '')"
                @update:model-value="patchSystem({ description: $event })"
              />
              <DuiTextArea
                v-else
                :model-value="String(sys['description'] ?? '')"
                :rows="7"
                @update:model-value="patchSystem({ description: $event })"
              />
            </template>
            <template v-else>
              <DuiEnrichedText
                v-if="String(sys['description'] ?? '').trim()"
                :content="String(sys['description'] ?? '')"
                :is-gm="ctx.isGm"
              />
              <p v-else class="pf2e-muted">—</p>
            </template>
          </div>

          <!-- GM Secret Notes -->
          <div v-if="ctx.isGm" class="pf2e-card" data-testid="pf2e-item-gm-notes">
            <div class="pf2e-card-head">{{ t('pf2e.character.gmNotes') }}</div>
            <template v-if="isEditDesc">
              <component
                :is="ctx.richTextEditor"
                v-if="ctx.richTextEditor"
                :model-value="item.gmNotes"
                @update:model-value="ctx.updateDocument({ gmNotes: $event })"
              />
              <DuiTextArea
                v-else
                :model-value="item.gmNotes"
                :rows="4"
                @update:model-value="ctx.updateDocument({ gmNotes: $event })"
              />
            </template>
            <template v-else>
              <DuiEnrichedText
                v-if="item.gmNotes.trim()"
                :content="item.gmNotes"
                :is-gm="true"
              />
              <p v-else class="pf2e-muted">—</p>
            </template>
          </div>

          <!-- Publication Metadata -->
          <div class="pf2e-card">
            <div class="pf2e-card-head">{{ t('pf2e.browser.groups.source') }}</div>
            <div class="pf2e-grid-3">
              <DuiTextField
                :model-value="publication.title"
                :label="t('pf2e.browser.groups.source')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="
                  patchNested('publication', {
                    ...publication,
                    title: $event,
                  })
                "
              />
              <DuiTextField
                :model-value="publication.license"
                :label="t('pf2e.item.license')"
                :disabled="!ctx.editable"
                size="sm"
                @update:model-value="
                  patchNested('publication', {
                    ...publication,
                    license: $event,
                  })
                "
              />
              <DuiSwitch
                :model-value="publication.remaster"
                :label="t('pf2e.item.remaster')"
                :disabled="!ctx.editable"
                @update:model-value="
                  patchNested('publication', {
                    ...publication,
                    remaster: $event,
                  })
                "
              />
            </div>
          </div>
        </div>

        <!-- TAB 2: DETAILS (ALL 23 ITEM TYPES) -->
        <Pf2eItemDetailsForm
          v-else-if="activeTab === 'details'"
          :ctx="ctx"
          :item="item"
          :sys="sys"
          :locale="loc"
          @patch-system="patchSystem"
          @patch-nested="patchNested"
        />

        <!-- TAB 3: VISUAL + JSON RULE ELEMENTS -->
        <Pf2eItemRulesTab
          v-else
          :ctx="ctx"
          :rules="rules"
          :locale="loc"
          @update-rules="patchSystem({ rules: $event })"
        />
      </DuiTabs>
    </div>
  </div>
</template>

<style scoped>
.pis-icon-btn {
  padding: 0;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  cursor: pointer;
  flex: none;
  overflow: hidden;
  line-height: 0;
}

.pis-icon-btn:disabled {
  cursor: default;
}

.pis-head-icon {
  width: 44px;
  height: 44px;
  object-fit: cover;
  display: block;
}

.pis-trait-picker {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pis-suggest-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
</style>
