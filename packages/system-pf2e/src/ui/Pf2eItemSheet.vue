<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { USER_ROLES, type ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiActionGlyph,
  DuiButton,
  DuiIcon,
  DuiIconButton,
  DuiNumberField,
  DuiTabs,
  DuiTextField,
  type TabItem,
  useI18n,
  vTooltip,
} from '@delve/ui';
import { PHYSICAL_ITEM_TYPES, RARITIES, type Rarity } from '../constants/index.js';
import { formatTraitLabel } from '../compendium/index.js';
import { itemCard } from '../hud/itemCards.js';
import { PF2E_TOKEN_HUD_PROVIDER } from '../hud/pf2eHudProvider.js';
import { rec, text } from '../hud/shared.js';
import {
  findSpell,
  kindOfTraits,
  loadSpell,
  spellBaseRank,
  spellPreamble,
  splitVariantId,
} from '../magic/index.js';
import { getRarityLabel } from './pf2eSheetHelpers.js';
import Pf2eRichField from './Pf2eRichField.vue';
import Pf2eItemDetailsForm from './item/Pf2eItemDetailsForm.vue';
import Pf2eItemRulesTab from './item/Pf2eItemRulesTab.vue';
import Pf2eItemSidebar from './item/Pf2eItemSidebar.vue';
import Pf2eMystifyPanel from './item/Pf2eMystifyPanel.vue';
import Pf2eTagField from './item/Pf2eTagField.vue';
import { settledChange } from './item/settledChange.js';
import {
  hasRarity,
  hasSidebar,
  headerCostOf,
  isAttached,
  itemImageUrl,
  itemSource,
  levelFieldOf,
  traitOptions,
  validTraitsOf,
} from './item/itemSheet.js';

/** Sheet of an item of any type (`templates/items/sheet.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
}>();
const { t } = useI18n();
const loc = computed(() => props.ctx.locale.value);

/** The item as it is stored: the sheet edits this and never what is derived from it. */
const raw = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.getRawDocument();
});
const prepared = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.getDocument();
});
const item = computed<ItemDocument | null>(
  () => raw.value && { ...raw.value, system: itemSource(raw.value) },
);
const sys = computed(() => rec(item.value?.system));

/** A variant of a spell lives in it: it has no rank, text, rarity and rules of its own. */
const variantOf = computed(() => {
  void props.ctx.revision.value;
  const ids = item.value && splitVariantId(item.value.id);
  if (!ids) return null;
  const items = props.ctx.ownerSheet?.().getRawDocument()?.items ?? props.ctx.getWorldItems?.();
  return findSpell(items ?? [], ids.spellId)?.name ?? '';
});

const isPhysical = computed(() => PHYSICAL_ITEM_TYPES.has(item.value?.type ?? ''));

/** The table sets who may look into the rules of items (`minimumRulesUI`). */
const seesRules = computed(
  () =>
    props.ctx.isGm ||
    (props.ctx.viewerRole ?? USER_ROLES.PLAYER) >=
      Number(props.ctx.getSystemSetting?.('minimumRulesUI') ?? USER_ROLES.ASSISTANT),
);

const activeTab = ref('description');
const tabs = computed<TabItem[]>(() => [
  { id: 'description', label: t('pf2e.common.description') },
  { id: 'details', label: t('pf2e.item.details') },
  ...(isPhysical.value && props.ctx.isGm && item.value && !isAttached(props.ctx, item.value.id)
    ? [{ id: 'mystification', label: t('pf2e.itemSheet.mystification') }]
    : []),
  ...(variantOf.value || !seesRules.value ? [] : [{ id: 'rules', label: t('pf2e.item.rules') }]),
]);
// The tab may go while it is open: the table takes the rights away, the item is not a thing any more
watch(tabs, (left) => {
  if (!left.some(({ id }) => id === activeTab.value)) activeTab.value = 'description';
});

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable || !raw.value) return;
  const change = settledChange(raw.value.type, sys.value, patch);
  props.ctx.updateDocument({ system: { ...rec(raw.value.system), ...change } });
}
function patchNested(key: string, patch: Record<string, unknown>): void {
  patchSystem({ [key]: { ...rec(sys.value[key]), ...rec(rec(raw.value?.system)[key]), ...patch } });
}

function setTraits(value: string[]): void {
  const traits = { ...rec(sys.value.traits), ...rec(rec(raw.value?.system).traits), value };
  patchSystem({ traits, ...(item.value?.type === 'spell' ? kindOfTraits(value) : {}) });
}

// Header
const cost = computed(() => item.value && headerCostOf(item.value));
const levelField = computed(() => item.value && levelFieldOf(item.value.type, sys.value));
const levelLabel = computed(() => {
  const label = levelField.value?.label ?? '';
  return ['curse', 'disease', 'poison'].includes(label)
    ? formatTraitLabel(label, loc.value)
    : t(`pf2e.itemSheet.levels.${label}`);
});
const level = computed(() => Number(sys.value[levelField.value?.key ?? 'level'] ?? 0));
const adjustedLevel = computed(() => {
  const now = Number(rec(prepared.value?.system)[levelField.value?.key ?? 'level'] ?? level.value);
  return isPhysical.value && now !== level.value
    ? t('pf2e.itemSheet.adjusted', { property: t('pf2e.itemSheet.adjustedLevel'), value: now })
    : '';
});

const traits = computed<string[]>(() => {
  const { value } = rec(sys.value.traits);
  return Array.isArray(value) ? value.map(String) : [];
});
const rarity = computed(() => (text(rec(sys.value.traits).rarity) || 'common') as Rarity);
const showsTraits = computed(() => validTraitsOf(item.value?.type ?? '').length > 0);
const options = computed(() =>
  traitOptions(item.value?.type ?? '', loc.value, String(sys.value.category ?? '')),
);

const pickIcon = (): void =>
  props.ctx.openFilePicker?.({
    accept: 'image',
    onPick: (img) => props.ctx.updateDocument({ img }),
  });

// Body
/** What stands before the text of a spell: its range, defense and the like. */
const preamble = computed(() =>
  item.value?.type === 'spell'
    ? spellPreamble(
        loadSpell(prepared.value ?? item.value, { rank: spellBaseRank(item.value) }),
        loc.value,
        { traditions: !props.ctx.parentActorId },
      )
    : '',
);
const editing = ref<'description' | 'gmNotes' | null>(null);
const rules = computed(() =>
  Array.isArray(sys.value.rules) ? (sys.value.rules as Record<string, unknown>[]) : [],
);

function sendToChat(): void {
  if (!item.value || props.ctx.isCompendiumPreview) return;
  const { parentActorId } = props.ctx;
  const owner = parentActorId
    ? props.ctx.getWorldActors().find((a) => a.id === parentActorId)
    : null;
  // The spell of a creature is cast with its numbers
  const card = owner
    ? PF2E_TOKEN_HUD_PROVIDER.onHudAction?.(owner, `item-to-chat:${item.value.id}`, loc.value)
        ?.chatCard
    : itemCard(prepared.value ?? item.value, loc.value);
  if (card) props.ctx.postChatCard(owner ? { ...card, speakerAlias: owner.name } : card);
}
</script>

<template>
  <!-- With limited access the host sends only the name and the picture -->
  <div v-if="item && ctx.isLimited" class="pf2e-sheet" data-testid="pf2e-item-limited">
    <header class="pf2e-header head">
      <span class="icon">
        <img :src="itemImageUrl(ctx, item.img, item.type)" :alt="item.name" />
      </span>
      <div class="facts">
        <h2 class="pf2e-name-title title">{{ item.name }}</h2>
        <p class="pf2e-muted variant">{{ t('pf2e.itemSheet.limited') }}</p>
      </div>
    </header>
  </div>

  <div v-else-if="item" class="pf2e-sheet">
    <header class="pf2e-header head">
      <button
        type="button"
        class="icon"
        :disabled="!ctx.editable || !ctx.openFilePicker"
        :title="t('pf2e.itemSheet.changeImage')"
        @click="pickIcon"
      >
        <img :src="itemImageUrl(ctx, item.img, item.type)" :alt="item.name" />
      </button>

      <div class="facts">
        <div class="line">
          <DuiTextField
            v-if="ctx.editable"
            class="title"
            :model-value="item.name"
            :placeholder="t('pf2e.itemSheet.namePlaceholder')"
            size="sm"
            @update:model-value="ctx.updateDocument({ name: $event })"
          />
          <h2 v-else class="pf2e-name-title title">{{ item.name }}</h2>
          <DuiActionGlyph v-if="cost" :cost="cost" />
          <div v-if="levelField" class="level" data-testid="pf2e-item-level">
            <span v-if="adjustedLevel" v-tooltip="adjustedLevel" class="adjusted">
              <DuiIcon name="info" :size="14" />
            </span>
            <span>{{ levelLabel }}</span>
            <DuiNumberField
              v-if="ctx.editable && variantOf === null"
              class="number"
              :model-value="level"
              :aria-label="t('pf2e.itemSheet.level')"
              :min="levelField.min"
              :max="levelField.max"
              size="sm"
              @update:model-value="$event !== null && patchSystem({ [levelField.key]: $event })"
            />
            <strong v-else>{{ level }}</strong>
          </div>
          <DuiButton
            v-if="variantOf === null && !ctx.isCompendiumPreview"
            variant="secondary"
            icon="message-square"
            size="sm"
            data-testid="pf2e-item-to-chat"
            @click="sendToChat"
          >
            {{ t('pf2e.common.toChat') }}
          </DuiButton>
          <DuiIconButton
            v-if="ctx.isGm && !ctx.parentActorId && variantOf === null && !ctx.isCompendiumPreview"
            icon="key-round"
            size="sm"
            :label="t('pf2e.common.ownership')"
            @click="ctx.openOwnership()"
          />
        </div>
        <p v-if="variantOf !== null" class="pf2e-muted variant" data-testid="pf2e-variant-of">
          {{ t('pf2e.itemSheet.spell.variantOf', { name: variantOf }) }}
        </p>
        <Pf2eTagField
          v-if="showsTraits || hasRarity(item.type)"
          :values="showsTraits ? traits : []"
          :options="options"
          :placeholder="t('pf2e.itemSheet.addTrait')"
          :editable="ctx.editable"
          :locale="loc"
          test-id="pf2e-item-trait"
          @change="setTraits"
        >
          <select
            v-if="hasRarity(item.type) && ctx.editable && variantOf === null"
            class="pf2e-trait rarity"
            :data-rarity="rarity"
            :value="rarity"
            :aria-label="t('pf2e.item.rarity')"
            data-testid="pf2e-item-rarity"
            @change="patchNested('traits', { rarity: ($event.target as HTMLSelectElement).value })"
          >
            <option v-for="it in RARITIES" :key="it" :value="it">
              {{ getRarityLabel(it, loc) }}
            </option>
          </select>
          <span v-else-if="hasRarity(item.type)" class="pf2e-trait" :data-rarity="rarity">
            {{ getRarityLabel(rarity, loc) }}
          </span>
        </Pf2eTagField>
      </div>
    </header>

    <div class="body" :class="{ split: hasSidebar(item.type) }">
      <section v-if="hasSidebar(item.type)" class="side">
        <h3 class="summary">
          {{ t('pf2e.itemSheet.summary', { type: t(`pf2e.itemTypes.${item.type}`) }) }}
        </h3>
        <Pf2eItemSidebar
          :ctx="ctx"
          :item="item"
          :prepared="prepared ?? item"
          :locale="loc"
          @patch-system="patchSystem"
          @patch-nested="patchNested"
        />
      </section>

      <div class="pf2e-body main">
        <DuiTabs v-model="activeTab" :tabs="tabs" :label="item.name">
          <div v-if="activeTab === 'description'" class="pf2e-scroll">
            <div
              v-if="ctx.isGm && variantOf === null"
              v-show="editing !== 'description'"
              class="pf2e-card"
              data-testid="pf2e-item-gm-notes"
            >
              <div class="pf2e-card-head">{{ t('pf2e.character.gmNotes') }}</div>
              <Pf2eRichField
                :ctx="ctx"
                :text="item.gmNotes"
                :label="t('pf2e.character.gmNotes')"
                name="gm-notes"
                @editing="editing = $event ? 'gmNotes' : null"
                @save="ctx.updateDocument({ gmNotes: $event })"
              />
            </div>
            <div v-show="editing !== 'gmNotes'">
              <Pf2eRichField
                :ctx="ctx"
                :text="text(sys.description)"
                :before="preamble"
                :fixed="variantOf !== null"
                :label="t('pf2e.common.description')"
                name="description"
                @editing="editing = $event ? 'description' : null"
                @save="patchSystem({ description: $event })"
              />
            </div>
          </div>

          <Pf2eItemDetailsForm
            v-else-if="activeTab === 'details'"
            :ctx="ctx"
            :item="item"
            :prepared="prepared ?? item"
            :sys="sys"
            :locale="loc"
            @patch-system="patchSystem"
            @patch-nested="patchNested"
          />

          <Pf2eMystifyPanel
            v-else-if="activeTab === 'mystification'"
            :ctx="ctx"
            :item="item"
            :locale="loc"
            @patch="patchSystem"
          />

          <Pf2eItemRulesTab
            v-else-if="activeTab === 'rules' && seesRules"
            :ctx="ctx"
            :item="item"
            :rules="rules"
            :locale="loc"
            @update-rules="patchSystem({ rules: $event })"
            @update-slug="patchSystem({ slug: $event })"
          />
        </DuiTabs>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pf2e-sheet {
  container-type: inline-size;
}

.pf2e-header.head {
  flex-direction: row;
  align-items: flex-start;
  gap: 10px;
}

.icon {
  flex: none;
  padding: 0;
  overflow: hidden;
  line-height: 0;
  cursor: pointer;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
}

.icon:disabled {
  cursor: default;
}

.icon img {
  width: 56px;
  height: 56px;
  object-fit: cover;
}

.facts {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.line,
.level {
  display: flex;
  align-items: center;
  gap: 8px;
}

.title {
  flex: 1;
  min-width: 0;
}

.level {
  gap: 4px;
  white-space: nowrap;
}

.number {
  width: 96px;
}

.adjusted {
  display: inline-flex;
  color: var(--dui-accent);
}

.variant {
  margin: 0;
}

.rarity {
  cursor: pointer;
  font: inherit;
  font-size: var(--dui-text-xs);
}

.rarity option {
  color: var(--dui-text);
  background: var(--dui-panel);
}

.body {
  flex: 1;
  display: flex;
  min-height: 0;
}

.side {
  flex: 0 0 220px;
  overflow-y: auto;
  padding: 10px;
  border-right: 1px solid var(--dui-border);
}

.summary {
  margin: 0 0 8px;
  font-size: var(--dui-text-sm);
  color: var(--dui-accent);
}

.main {
  flex: 1;
  min-width: 0;
}

@container (max-width: 540px) {
  .body.split {
    flex-direction: column;
    overflow-y: auto;
  }

  .side {
    flex: none;
    overflow: visible;
    border-right: 0;
    border-bottom: 1px solid var(--dui-border);
  }

  .body.split > .main {
    flex: none;
  }
}
</style>
