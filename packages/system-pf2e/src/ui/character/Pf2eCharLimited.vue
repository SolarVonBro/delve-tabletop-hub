<script setup lang="ts">
import { computed, ref } from 'vue';
import { heraldicPortraitDataUrl, type ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { useI18n, type TabItem } from '@delve/ui';
import type { CharacterDerivedData } from '../../actors/index.js';
import type { CharacterSystemData } from '../../schemas/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eCharBiographyTab from './Pf2eCharBiographyTab.vue';
import Pf2eCharEffectsTab from './Pf2eCharEffectsTab.vue';
import Pf2eCharNav from './Pf2eCharNav.vue';

/**
 * Sheet of a player with limited access: portrait, name, one line about the character, the open
 * sections of the biography and the effects (`limited.hbs` of `foundryvtt/pf2e`).
 */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
  derived: CharacterDerivedData;
  locale: Pf2eLocale;
}>();
const { t } = useI18n();

const activeTab = ref('biography');
const tabs = computed<TabItem[]>(() => [
  { id: 'biography', label: t('pf2e.character.biography'), icon: 'book-open' },
  { id: 'effects', label: t('pf2e.character.effects'), icon: 'activity' },
]);
const shown = new Set(['biography', 'effects']);

const blurb = computed(() => {
  const nameOf = (type: string): string | undefined =>
    props.actor.items.find((item) => item.type === type)?.name;
  const ancestry = nameOf('ancestry');
  const klass = nameOf('class');
  return ancestry && klass
    ? t('pf2e.head.blurb', { level: props.rawSys.details.level, ancestry, class: klass })
    : '';
});
</script>

<template>
  <div class="limited" data-testid="pf2e-limited-sheet">
    <aside>
      <img
        :src="
          ctx.imageUrl?.(actor.img ?? '') ||
          actor.img ||
          heraldicPortraitDataUrl({ seed: actor.id, name: actor.name, size: 256 })
        "
        :alt="actor.name"
      />
    </aside>
    <div class="main">
      <header>
        <h1>
          {{ actor.name }}
          <small v-if="rawSys.details.gender">{{ `(${rawSys.details.gender})` }}</small>
        </h1>
        <p v-if="blurb" data-testid="pf2e-blurb">{{ blurb }}</p>
      </header>
      <Pf2eCharNav v-model="activeTab" :tabs="tabs" :shown="shown" :editable="false" />
      <div class="pf2e-body">
        <Pf2eCharBiographyTab
          v-if="activeTab === 'biography'"
          :ctx="ctx"
          :actor="actor"
          :raw-sys="rawSys"
        />
        <Pf2eCharEffectsTab
          v-else
          :ctx="ctx"
          :actor="actor"
          :raw-sys="rawSys"
          :derived="derived"
          :locale="locale"
        />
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
  border-right: 2px solid var(--dui-border-brass-strong);
  background: var(--dui-sunken);
}

img {
  width: 100%;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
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
</style>
