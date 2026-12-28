<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiButton,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiSwitch,
  confirmDialog,
  pushToast,
  type SelectOption,
  useI18n,
  vTooltip,
} from '@delve/ui';
import { formatTraitLabel } from '../../compendium/index.js';
import {
  CREATURE_SIZES,
  FEAT_CATEGORIES,
  ITEM_USAGES,
  PHYSICAL_ITEM_TYPES,
  TREASURE_CATEGORIES,
} from '../../constants/index.js';
import {
  maxStageOf,
  onsetOf,
  statusOf,
  withStatus,
  type AfflictionStatus,
} from '../../effects/index.js';
import { rec, text } from '../../hud/shared.js';
import {
  ammoStackOf,
  formatCoins,
  isEquipped,
  normalizeCoins,
  subitemsOf,
  usageSlugOf,
} from '../../inventory/index.js';
import {
  ACTION_CATEGORY_LABELS,
  CREATURE_SIZE_LABELS,
  FEAT_CATEGORY_LABELS,
} from '../compendiumBrowserConfig.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';
import Pf2eBadgeEditor from './Pf2eBadgeEditor.vue';
import Pf2eDurationField from './Pf2eDurationField.vue';
import Pf2ePriceField from './Pf2ePriceField.vue';
import {
  isAttached,
  itemImageUrl,
  KINGDOM_CATEGORIES,
  slugOfItem,
  takeReference,
} from './itemSheet.js';
import { bulkFrom, bulkOptions, OTHER_TAGS, otherTagsOf } from './physical/physicalForm.js';
import { useReferences } from './references.js';
import { badgeRange } from './settledChange.js';

/** Column beside the tabs with the main facts of the item (`templates/items/*-sidebar.hbs`). */
const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
  /** As it is stored, with the defaults of its type. */
  item: ItemDocument;
  /** With everything its runes, its material and its owner add. */
  prepared: ItemDocument;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'patch-nested': [key: string, patch: Record<string, unknown>];
}>();
const { t } = useI18n();

const sys = computed(() => rec(props.item.system));
const type = computed(() => props.item.type);
const editable = computed(() => props.ctx.editable);
const isPhysical = computed(() => PHYSICAL_ITEM_TYPES.has(type.value));
const isOwned = computed(() => Boolean(props.ctx.parentActorId));
const patch = (change: Record<string, unknown>): void => emit('patch-system', change);

const labelled = (
  values: readonly string[],
  labels: Readonly<Record<string, { ru: string; en: string }>>,
): SelectOption<string>[] =>
  values.map((value) => ({ value, label: labels[value]?.[props.locale] ?? value }));

// Things
const attached = computed(() => {
  void props.ctx.revision.value;
  return isPhysical.value && isAttached(props.ctx, props.item.id);
});
const handsOptions: SelectOption<string>[] = ['0', '1', '1+', '2'].map((value) => ({
  value,
  label: value,
}));
const usage = computed(() => usageSlugOf(props.item));
const usages = computed<SelectOption<string>[]>(() => {
  const list = ITEM_USAGES.map((it) => ({ value: it.value, label: it[props.locale] })).sort(
    (a, b) => a.label.localeCompare(b.label, props.locale),
  );
  const isKnown = list.some((it) => it.value === usage.value);
  return isKnown ? list : [{ value: usage.value, label: usage.value }, ...list];
});
const HAS_OWN_USAGE = new Set(['weapon', 'armor', 'shield', 'ammo', 'treasure']);

const isUnworn = computed(
  () => props.item.type === 'armor' && props.ctx.parentActorId && !isEquipped(props.item),
);
/** A container weighs one thing in use and another put away: that one is among its details. */
const bulk = computed(() =>
  String((type.value === 'backpack' ? sys.value.wornBulk : null) ?? sys.value.bulk ?? '-'),
);
const bulks = computed(() =>
  bulkOptions(bulk.value, {
    negligible: t('pf2e.itemSheet.bulkNegligible'),
    light: t('pf2e.itemSheet.bulkLight'),
  }),
);
const setBulk = (value: string): void =>
  patch({ [type.value === 'backpack' ? 'wornBulk' : 'bulk']: bulkFrom(value) });
/** So many pieces of a stack weigh as one: the kind of the thing says how much. */
const isStackBulk = computed(
  () => Boolean(sys.value.stackGroup) || ammoStackOf(props.item) !== null,
);

const sizeLabels = (sizes: readonly string[]): SelectOption<string>[] =>
  labelled(sizes, CREATURE_SIZE_LABELS);
/** Things for small creatures are those for medium ones. */
const itemSize = computed(() => {
  const size = text(sys.value.size);
  return size && size !== 'sm' ? size : 'med';
});

const price = computed(() => rec(rec(sys.value.price).value));
const priceHint = computed(() => {
  const shown = rec(rec(rec(props.prepared.system).price).value);
  const [own, now] = [price.value, shown].map((it) =>
    formatCoins(normalizeCoins(it), props.locale),
  );
  return own === now
    ? ''
    : t('pf2e.itemSheet.adjusted', { property: t('pf2e.itemSheet.adjustedPrice'), value: now! });
});

/** Money is what the coins of the game are; nothing else can be made into it. */
const COIN_SLUGS = ['copper-pieces', 'silver-pieces', 'gold-pieces', 'platinum-pieces'];
const isMoney = computed(() => COIN_SLUGS.includes(slugOfItem(props.item)));
const treasureCategories = computed<SelectOption<string>[]>(() => [
  { value: '', label: '—', disabled: isMoney.value },
  ...TREASURE_CATEGORIES.map((value) => ({
    value,
    label: t(`pf2e.itemSheet.treasureCategories.${value}`),
    disabled: (value === 'coin') !== isMoney.value,
  })),
]);

const subitems = computed(() => (isPhysical.value ? subitemsOf(props.item) : []));
async function sure(ev: MouseEvent, key: 'detach' | 'delete', name: string): Promise<boolean> {
  if (ev.shiftKey) return true;
  return confirmDialog({
    title: t(`pf2e.gear.${key}Title`),
    message: t(`pf2e.gear.${key}Text`, { name }),
    confirmLabel: t(key === 'detach' ? 'pf2e.gear.detach' : 'pf2e.common.delete'),
    danger: key === 'delete',
  });
}
async function detach(ev: MouseEvent, sub: ItemDocument): Promise<void> {
  const owner = props.ctx.ownerSheet?.();
  if (owner && (await sure(ev, 'detach', sub.name))) {
    actOnSheet(owner, `detach-item:${props.item.id}:${sub.id}`);
  }
}
async function removeSubitem(ev: MouseEvent, sub: ItemDocument): Promise<void> {
  if (!(await sure(ev, 'delete', sub.name))) return;
  patch({ subitems: subitems.value.filter((it) => it.id !== sub.id) });
}

const otherTags = computed(() => {
  const known = OTHER_TAGS[type.value] ?? [];
  return otherTagsOf(props.prepared).filter((tag) => known.includes(tag));
});

// Actions, feats and features
const ACTION_CATEGORIES = ['interaction', 'defensive', 'offensive', 'familiar'];
const actionCategories = computed(() => {
  const own = text(sys.value.category);
  const values =
    own && !ACTION_CATEGORIES.includes(own) ? [own, ...ACTION_CATEGORIES] : ACTION_CATEGORIES;
  return [{ value: '', label: '—' }, ...labelled(values, ACTION_CATEGORY_LABELS)];
});
const featCategories = computed(() => labelled(FEAT_CATEGORIES, FEAT_CATEGORY_LABELS));
const kingdomCategories = computed<SelectOption<string>[]>(() =>
  KINGDOM_CATEGORIES.map((value) => ({
    value,
    label: t(`pf2e.itemSheet.kingdomCategories.${value}`),
  })),
);
const campaigns = computed(() => [
  { value: 'kingmaker', label: t('pf2e.itemSheet.campaigns.kingmaker') },
]);
/** Features and gifts of a deity are not chosen, so nothing is asked for them. */
const UNASKED = new Set(['ancestryfeature', 'curse', 'deityboon']);
const prerequisites = computed(() => {
  if (type.value === 'feat' && UNASKED.has(text(sys.value.category))) return [];
  const list = sys.value.prerequisites;
  return Array.isArray(list) ? list.map(String).filter(Boolean) : [];
});

// Effects and afflictions
const duration = computed(() => rec(sys.value.duration));
const EFFECT_UNITS = ['rounds', 'minutes', 'hours', 'days', 'unlimited', 'encounter'];
const isEndless = computed(() => ['unlimited', 'encounter'].includes(text(duration.value.unit)));
const expiries = computed(() =>
  ['turn-start', 'turn-end', 'round-end'].map((value) => ({
    value,
    label: t(`pf2e.itemSheet.expiry.${value}`),
  })),
);

/** Counted down below its lowest value, an effect of a creature is over. */
function setBadge(badge: Record<string, unknown> | null): void {
  const isOver =
    badge?.type === 'counter' && Number(badge.value) < badgeRange(badge).lowest && isOwned.value;
  const owner = isOver ? props.ctx.ownerSheet?.() : null;
  if (owner) actOnSheet(owner, `remove-effect:${props.item.id}`);
  else patch({ badge });
}

const ONSET_UNITS = ['rounds', 'minutes', 'hours', 'days'];
const MAX_UNITS = [...ONSET_UNITS, 'unlimited'];
const onset = computed(() => onsetOf(props.item));
const setStatus = (change: Partial<AfflictionStatus>): void =>
  patch({ status: withStatus(props.item, change).system.status });
const stages = computed<SelectOption<number>[]>(() =>
  Array.from({ length: maxStageOf(props.item) }, (_, i) => ({
    value: i + 1,
    label: t('pf2e.itemSheet.affliction.stage', { n: i + 1 }),
  })),
);

// Ancestries and heritages
const VISIONS = ['normal', 'low-light-vision', 'darkvision'];
const visions = computed(() =>
  VISIONS.map((value) => ({ value, label: t(`pf2e.itemSheet.visions.${value}`) })),
);
const senses = computed(() =>
  Array.isArray(sys.value.senses) ? sys.value.senses.map((it) => rec(it)) : [],
);
const vision = computed(
  () => VISIONS.find((slug) => senses.value.some((sense) => sense.type === slug)) ?? 'normal',
);
const setVision = (slug: string): void =>
  patch({
    senses: [
      ...senses.value.filter((sense) => !VISIONS.includes(text(sense.type))),
      ...(slug === 'normal' ? [] : [{ type: slug, acuity: 'precise', range: null }]),
    ],
  });

const ancestry = computed(() => {
  const own = rec(sys.value.ancestry);
  const slug = text(own.slug) || text(sys.value.ancestrySlug);
  return slug || text(own.name) ? { slug, name: text(own.name), uuid: text(own.uuid) } : null;
});
const { find, isReady } = useReferences(
  props.ctx,
  () => (ancestry.value?.uuid ? [ancestry.value.uuid] : []),
  () => props.locale,
);
const ancestryItem = computed(() => (ancestry.value ? find.value(ancestry.value.uuid) : null));
const isBroken = computed(
  () => isReady.value && Boolean(ancestry.value?.uuid) && ancestryItem.value === null,
);
const over = ref(false);
async function dropAncestry(ev: DragEvent): Promise<void> {
  over.value = false;
  const taken = await takeReference(props.ctx, ev);
  if (!taken) return;
  const { item, uuid } = taken;
  if (!uuid || item.type !== 'ancestry') {
    pushToast({ tone: 'warning', title: t('pf2e.itemSheet.invalidDrop', { name: item.name }) });
    return;
  }
  const slug = slugOfItem(item);
  patch({ ancestry: { name: item.name, slug, uuid }, ancestrySlug: slug });
}
</script>

<template>
  <aside class="sidebar" data-testid="pf2e-item-sidebar">
    <template v-if="isPhysical">
      <DuiNumberField
        v-if="!attached"
        :model-value="Number(sys.quantity ?? 1)"
        :label="t('pf2e.item.quantity')"
        :disabled="!editable"
        :min="0"
        size="sm"
        data-testid="pf2e-item-quantity"
        @update:model-value="$event !== null && patch({ quantity: $event })"
      />
      <DuiSelect
        v-if="type === 'weapon'"
        :model-value="String(sys.hands ?? '1')"
        :options="handsOptions"
        :label="t('pf2e.itemSheet.hands')"
        :disabled="!editable"
        size="sm"
        @update:model-value="patch({ hands: $event })"
      />
      <DuiSelect
        v-if="type === 'treasure'"
        :model-value="text(sys.category)"
        :options="treasureCategories"
        :label="t('pf2e.item.category')"
        :disabled="!editable"
        size="sm"
        data-testid="pf2e-item-treasure-category"
        @update:model-value="patch({ category: $event || null })"
      />
      <DuiSelect
        v-if="!HAS_OWN_USAGE.has(type)"
        :model-value="usage"
        :options="usages"
        :label="t('pf2e.itemSheet.usage')"
        :disabled="!editable"
        size="sm"
        data-testid="pf2e-item-usage"
        @update:model-value="patch({ usage: $event })"
      />
      <DuiSelect
        :model-value="bulk"
        :options="bulks"
        :label="t('pf2e.itemSheet.bulk')"
        :hint="isUnworn ? t('pf2e.itemSheet.bulkUnworn') : undefined"
        :disabled="!editable || isStackBulk"
        size="sm"
        data-testid="pf2e-item-bulk"
        @update:model-value="setBulk"
      />
      <DuiSelect
        :model-value="itemSize"
        :options="sizeLabels(CREATURE_SIZES.filter((size) => size !== 'sm'))"
        :label="t('pf2e.itemSheet.size')"
        :disabled="!editable"
        size="sm"
        @update:model-value="patch({ size: $event })"
      />
      <div class="price" :class="{ adjusted: priceHint }" :title="priceHint || undefined">
        <Pf2ePriceField
          :value="price"
          :editable="editable"
          :locale="locale"
          @change="emit('patch-nested', 'price', { value: $event })"
        />
        <template v-if="type === 'consumable' || type === 'ammo'">
          <span class="slash">/</span>
          <DuiNumberField
            class="per"
            :model-value="Number(rec(sys.price).per ?? 1)"
            :aria-label="t('pf2e.itemSheet.pricePer')"
            :disabled="!editable"
            :min="1"
            size="sm"
            @update:model-value="$event !== null && emit('patch-nested', 'price', { per: $event })"
          />
        </template>
      </div>
      <div v-if="subitems.length > 0" class="block" data-testid="pf2e-item-attachments">
        <span class="title">{{ t('pf2e.itemSheet.attachments') }}</span>
        <div v-for="sub in subitems" :key="sub.id" class="sub">
          <img :src="itemImageUrl(ctx, sub.img, sub.type)" alt="" class="pf2e-entity-icon" />
          <button
            type="button"
            class="name"
            :disabled="!isOwned"
            :title="t('pf2e.itemSheet.openItem', { name: sub.name })"
            @click="ctx.openItemSheet(sub)"
          >
            {{ sub.name }}
          </button>
          <DuiIconButton
            v-if="editable && isOwned"
            icon="unlink"
            size="sm"
            :label="t('pf2e.itemSheet.detachItem', { name: sub.name })"
            @click="detach($event, sub)"
          />
          <DuiIconButton
            v-if="editable"
            icon="trash-2"
            size="sm"
            :label="t('pf2e.itemSheet.deleteItem', { name: sub.name })"
            @click="removeSubitem($event, sub)"
          />
        </div>
      </div>
      <div v-if="otherTags.length > 0" class="pf2e-traits" data-testid="pf2e-item-other-tags">
        <span v-for="tag in otherTags" :key="tag" class="pf2e-trait">
          {{ formatTraitLabel(tag, locale) }}
        </span>
      </div>
    </template>

    <DuiSelect
      v-else-if="type === 'action'"
      :model-value="text(sys.category)"
      :options="actionCategories"
      :label="t('pf2e.item.category')"
      :disabled="!editable"
      size="sm"
      @update:model-value="patch({ category: $event || null })"
    />

    <template v-else-if="type === 'feat' || type === 'campaignFeature'">
      <DuiSelect
        v-if="type === 'campaignFeature'"
        :model-value="String(sys.campaign ?? 'kingmaker')"
        :options="campaigns"
        :label="t('pf2e.itemSheet.campaign')"
        :disabled="!editable || isOwned"
        size="sm"
        @update:model-value="patch({ campaign: $event })"
      />
      <DuiSelect
        :model-value="text(sys.category)"
        :options="type === 'feat' ? featCategories : kingdomCategories"
        :label="t('pf2e.item.category')"
        :disabled="!editable || (type === 'campaignFeature' && isOwned)"
        size="sm"
        data-testid="pf2e-item-category"
        @update:model-value="patch({ category: $event })"
      />
      <div v-if="prerequisites.length > 0" class="block">
        <span class="title">{{ t('pf2e.item.prerequisites') }}</span>
        <div class="pf2e-traits">
          <span v-for="(line, i) in prerequisites" :key="i" class="pf2e-trait plain">{{
            line
          }}</span>
        </div>
      </div>
    </template>

    <template v-else-if="type === 'effect'">
      <Pf2eDurationField
        :value="Number(duration.value ?? -1)"
        :unit="text(duration.unit) || 'unlimited'"
        :units="EFFECT_UNITS"
        :label="t('pf2e.item.duration')"
        :editable="editable"
        @change="emit('patch-nested', 'duration', $event)"
      />
      <DuiSwitch
        :model-value="Boolean(duration.sustained)"
        :label="t('pf2e.itemSheet.sustained')"
        :disabled="!editable"
        @update:model-value="emit('patch-nested', 'duration', { sustained: $event })"
      />
      <DuiSelect
        v-if="!isEndless"
        :model-value="text(duration.expiry) || 'turn-start'"
        :options="expiries"
        :label="t('pf2e.itemSheet.expiresOn')"
        :disabled="!editable"
        size="sm"
        @update:model-value="emit('patch-nested', 'duration', { expiry: $event })"
      />
      <DuiSwitch
        :model-value="sys.tokenIconShow !== false"
        :label="t('pf2e.itemSheet.showTokenIcon')"
        :disabled="!editable"
        @update:model-value="patch({ tokenIconShow: $event })"
      />
    </template>

    <template v-else-if="type === 'affliction'">
      <div v-if="onset" class="sub" data-testid="pf2e-item-onset">
        <Pf2eDurationField
          class="grow"
          :value="onset.value"
          :unit="onset.unit"
          :units="ONSET_UNITS"
          :label="t('pf2e.itemSheet.affliction.onset')"
          :editable="editable"
          @change="patch({ onset: $event })"
        />
        <DuiIconButton
          v-if="editable"
          icon="x"
          size="sm"
          :label="t('pf2e.itemSheet.affliction.removeOnset')"
          data-testid="pf2e-item-onset-remove"
          @click="patch({ onset: null })"
        />
      </div>
      <DuiButton
        v-else-if="editable"
        variant="secondary"
        icon="plus"
        size="sm"
        data-testid="pf2e-item-onset-add"
        @click="patch({ onset: { value: 1, unit: 'minutes' } })"
      >
        {{ t('pf2e.itemSheet.affliction.addOnset') }}
      </DuiButton>
      <Pf2eDurationField
        :value="Number(duration.value ?? -1)"
        :unit="text(duration.unit) || 'unlimited'"
        :units="MAX_UNITS"
        :label="t('pf2e.item.duration')"
        :editable="editable"
        @change="emit('patch-nested', 'duration', $event)"
      />
    </template>
    <DuiSwitch
      v-if="ctx.isGm && (type === 'effect' || type === 'affliction')"
      :model-value="Boolean(sys.unidentified)"
      :label="t('pf2e.itemSheet.unidentified')"
      :disabled="!editable"
      data-testid="pf2e-item-unidentified"
      @update:model-value="patch({ unidentified: $event })"
    />
    <Pf2eBadgeEditor
      v-if="type === 'effect'"
      :badge="sys.badge ? rec(sys.badge) : null"
      :editable="editable"
      @change="setBadge"
    />
    <template v-if="type === 'affliction'">
      <DuiSwitch
        v-if="onset"
        :model-value="statusOf(item).onset"
        :label="t('pf2e.itemSheet.affliction.onsetActive')"
        :disabled="!editable || !isOwned"
        data-testid="pf2e-item-onset-active"
        @update:model-value="setStatus({ onset: $event })"
      />
      <DuiSelect
        :model-value="statusOf(item).stage"
        :options="stages"
        :label="t('pf2e.itemSheet.stage')"
        :disabled="!editable || !isOwned"
        size="sm"
        data-testid="pf2e-item-stage"
        @update:model-value="setStatus({ stage: Number($event), progress: 0 })"
      />
    </template>

    <strong v-if="type === 'condition'">{{ item.name }}</strong>

    <template v-if="type === 'ancestry'">
      <DuiSelect
        :model-value="String(sys.size ?? 'med')"
        :options="sizeLabels(CREATURE_SIZES)"
        :label="t('pf2e.itemSheet.size')"
        :disabled="!editable"
        size="sm"
        @update:model-value="patch({ size: $event })"
      />
      <DuiNumberField
        :model-value="Number(sys.hp ?? 8)"
        :label="t('pf2e.itemSheet.hitPoints')"
        :disabled="!editable"
        :min="4"
        :max="12"
        :step="2"
        size="sm"
        @update:model-value="$event !== null && patch({ hp: $event })"
      />
      <DuiNumberField
        :model-value="Number(sys.reach ?? 5)"
        :label="t('pf2e.itemSheet.reach')"
        :disabled="!editable"
        :min="0"
        :max="25"
        :step="5"
        size="sm"
        @update:model-value="$event !== null && patch({ reach: $event })"
      />
      <DuiNumberField
        :model-value="Number(sys.speed ?? 25)"
        :label="t('pf2e.itemSheet.speed')"
        :disabled="!editable"
        :min="0"
        :max="50"
        :step="5"
        size="sm"
        @update:model-value="$event !== null && patch({ speed: $event })"
      />
      <DuiSelect
        :model-value="vision"
        :options="visions"
        :label="t('pf2e.itemSheet.vision')"
        :disabled="!editable"
        size="sm"
        @update:model-value="setVision"
      />
    </template>

    <div v-if="type === 'heritage'" class="block">
      <span class="title">{{ t('pf2e.builder.ancestry') }}</span>
      <div
        v-tooltip="t(`pf2e.itemSheet.${isBroken ? 'ancestryNotFound' : 'dropAncestry'}`)"
        class="drop"
        :class="{ over, broken: isBroken }"
        data-testid="pf2e-heritage-ancestry"
        @dragover.prevent.stop="over = editable"
        @dragleave="over = false"
        @drop.prevent.stop="dropAncestry"
      >
        <span>{{
          ancestry
            ? ancestryItem?.name || ancestry.name || formatTraitLabel(ancestry.slug, locale)
            : t('pf2e.itemSheet.noneVersatile')
        }}</span>
        <DuiIconButton
          v-if="ancestry && editable"
          icon="trash-2"
          size="sm"
          :label="t('pf2e.itemSheet.removeAncestry')"
          @click="patch({ ancestry: null, ancestrySlug: null })"
        />
      </div>
    </div>
  </aside>
</template>

<style scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.price {
  display: flex;
  align-items: end;
  gap: 4px;
}

.price > :first-child {
  flex: 1;
  min-width: 0;
}

.price.adjusted :deep(input) {
  color: var(--dui-accent);
}

.slash {
  padding-bottom: 6px;
}

.per {
  flex: 0 0 92px;
}

.block {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.title {
  font-size: var(--dui-text-sm);
  color: var(--dui-text-muted);
}

.sub {
  display: flex;
  align-items: center;
  gap: 4px;
}

.grow {
  flex: 1;
}

.name {
  flex: 1;
  min-width: 0;
  padding: 0;
  overflow-wrap: anywhere;
  text-align: left;
  color: inherit;
  font: inherit;
  background: none;
  border: 0;
  cursor: pointer;
}

.name:disabled {
  cursor: default;
}

.plain {
  text-transform: none;
}

.drop {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-height: 34px;
  padding: 4px 8px;
  border: 1px dashed var(--dui-border-strong);
  border-radius: var(--dui-radius-sm);
}

.drop.over {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.drop.broken {
  border-color: var(--dui-danger);
}
</style>
