<script setup lang="ts">
import { computed, watch } from 'vue';
import { heraldicPortraitDataUrl, type ActorDocument, type ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiEnrichedText, DuiIconButton, vTooltip, useI18n } from '@delve/ui';
import { documentOf } from '../../crafting/index.js';
import { pf2eEffectLibrary, slugRef, timedConditionOf } from '../../effects/index.js';
import { isUnidentifiedEffect } from '../../hud/effects.js';
import { itemCard } from '../../hud/itemCards.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import type { NpcSystemData } from '../../schemas/index.js';
import { getConditionLabel, linkedConditionsOf, type Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';

/** Sheet of a player with limited access (`limited/npc-sheet.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: NpcSystemData;
  locale: Pf2eLocale;
}>();
const { t } = useI18n();

const token = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.getToken?.() ?? null;
});
/** A token may keep its name from the players. */
const name = computed(
  () => (token.value ? token.value.name : props.actor.name) || t('pf2e.npc.unknownCreature'),
);
const isDead = computed(
  () => token.value?.overlayEffect === 'dead' || props.rawSys.conditions.dead !== undefined,
);
const urlOf = (src: string): string => props.ctx.imageUrl?.(src) ?? src;
const portrait = computed(
  () =>
    (props.actor.img && urlOf(props.actor.img)) ||
    heraldicPortraitDataUrl({ seed: props.actor.id, name: name.value, size: 256 }),
);

const active = computed((): [string, unknown][] => {
  void props.ctx.revision.value;
  const all = new Map<string, unknown>(
    Object.entries(props.rawSys.conditions).filter(
      ([, value]) => value === true || (typeof value === 'number' && value > 0),
    ),
  );
  for (const { slug, value } of linkedConditionsOf(props.ctx, props.actor)) {
    all.set(slug, value ?? true);
  }
  return [...all];
});
/** The texts of the conditions are in the compendium. */
watch(
  () => active.value.map(([slug]) => slugRef('condition', slug)),
  (refs) => {
    if (refs.some((it) => pf2eEffectLibrary.lookup(it) === undefined)) {
      void pf2eEffectLibrary.load(refs);
    }
  },
  { immediate: true },
);
const conditions = computed(() =>
  active.value.map(([slug, value]) => ({
    slug,
    label: [getConditionLabel(slug, props.locale), typeof value === 'number' ? value : '']
      .join(' ')
      .trim(),
    img: urlOf(resolvePf2eIcon(`conditions/${slug}.webp`, 'condition')),
  })),
);
const effects = computed(() =>
  props.actor.items.filter(
    (it) =>
      ['effect', 'affliction'].includes(it.type) &&
      !timedConditionOf(it) &&
      !isUnidentifiedEffect(it),
  ),
);
const iconOf = (item: ItemDocument): string => urlOf(resolvePf2eIcon(item.img, item.type));

function postCondition({ slug, label }: { slug: string; label: string }): void {
  const item = documentOf(slugRef('condition', slug), props.locale);
  props.ctx.postChatCard({
    ...(item ? itemCard(item, props.locale) : { content: '', img: `conditions/${slug}.webp` }),
    title: label,
    speakerAlias: name.value,
  });
}

const showImage = (): void => {
  if (props.actor.img) props.ctx.showImage?.({ src: props.actor.img, title: name.value });
};
</script>

<template>
  <div class="limited" data-testid="pf2e-npc-limited">
    <aside>
      <div class="portrait">
        <img :src="portrait" :alt="name" />
        <DuiIconButton
          v-if="ctx.showImage && actor.img"
          class="show"
          icon="image"
          size="sm"
          :label="t('pf2e.character.showPortrait')"
          data-testid="pf2e-portrait-show"
          @click="showImage"
        />
      </div>
      <h3>{{ t('pf2e.character.effects') }}</h3>
      <div class="effects" data-testid="pf2e-npc-limited-effects">
        <button
          v-for="condition in conditions"
          :key="condition.slug"
          v-tooltip="condition.label"
          type="button"
          :aria-label="condition.label"
          @click="postCondition(condition)"
        >
          <img :src="condition.img" alt="" />
        </button>
        <hr v-if="conditions.length > 0 && effects.length > 0" />
        <button
          v-for="effect in effects"
          :key="effect.id"
          v-tooltip="effect.name"
          type="button"
          :aria-label="effect.name"
          @click="actOnSheet(ctx, `effect-to-chat:${effect.id}`)"
        >
          <img :src="iconOf(effect)" alt="" />
        </button>
        <span v-if="conditions.length + effects.length === 0" class="pf2e-muted">—</span>
      </div>
    </aside>
    <div class="main">
      <header>
        <h1>
          {{ name }}
          <small v-if="isDead">{{ `[${t('pf2e.npc.dead')}]` }}</small>
        </h1>
        <p v-if="rawSys.details.blurb" data-testid="pf2e-blurb">{{ rawSys.details.blurb }}</p>
      </header>
      <div class="notes" data-testid="pf2e-npc-public-notes">
        <DuiEnrichedText
          v-if="rawSys.details.publicNotes.trim()"
          :content="rawSys.details.publicNotes"
          :is-gm="false"
        />
        <p v-else class="pf2e-muted">{{ t('pf2e.npc.noPublicNotes') }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.limited {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
}

aside {
  flex: none;
  width: 204px;
  padding: 12px;
  overflow-y: auto;
  border-right: 2px solid var(--dui-border-brass-strong);
  background: var(--dui-sunken);
}

.portrait {
  position: relative;
}

.portrait img {
  width: 100%;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
}

.show {
  position: absolute;
  right: 6px;
  bottom: 10px;
  background: var(--dui-panel);
}

h3 {
  margin: 10px 0 6px;
  font-family: var(--dui-font-heading);
  font-size: 1rem;
}

.effects {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.effects button {
  padding: 0;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: none;
  line-height: 0;
  cursor: pointer;
}

.effects img {
  width: 28px;
  height: 28px;
  border-radius: var(--dui-radius-sm);
}

hr {
  width: 100%;
  margin: 2px 0;
  border: 0;
  border-top: 1px solid var(--dui-divider);
}

.main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
}

header {
  padding: 10px 14px;
  background: var(--dui-header-grad);
}

h1 {
  margin: 0;
  font-family: var(--dui-font-heading);
  font-size: 1.5rem;
}

small {
  color: var(--dui-text-muted);
  font-size: 0.95rem;
}

p {
  margin: 2px 0 0;
  color: var(--dui-text-secondary);
}

.notes {
  flex: 1 1 auto;
  padding: 12px 14px;
  overflow-y: auto;
}
</style>
