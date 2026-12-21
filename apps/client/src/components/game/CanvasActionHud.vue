<script setup lang="ts">
import { computed, ref } from 'vue';
import type { SystemHudAction } from '@delve/sdk';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';
import { writeDragPayload } from '../../state/dragDrop';

export type QuickActionPayload = SystemHudAction;

const props = withDefaults(
  defineProps<{
    tokenName: string;
    /** The token is linked to an actor the viewer may open: shows the sheet button. */
    canOpenSheet?: boolean;
    /**
     * Real actor-derived actions supplied strictly by the active game system (`HudActionProvider`).
     * Never fabricated/hardcoded — if empty and sheet cannot be opened, the toolbar stays hidden.
     */
    actions?: readonly QuickActionPayload[];
  }>(),
  { canOpenSheet: false, actions: () => [] },
);

const emit = defineEmits<{
  'trigger-action': [payload: QuickActionPayload];
  'open-sheet': [];
}>();

const { t } = useI18n();
const collapsed = ref(false);
const activeGroup = ref<'all' | 'attacks' | 'spells' | 'skills' | 'items'>('all');

const hasContent = computed(() => Boolean(props.canOpenSheet || props.actions.length > 0));

const visibleActions = computed(() => {
  if (activeGroup.value === 'all') {
    // Prioritize attacks + spells + consumables + saves first so the compact bar stays scannable
    const priority: Record<SystemHudAction['category'], number> = {
      attacks: 0,
      spells: 1,
      items: 2,
      stances: 3,
      actions: 4,
      skills: 5,
    };
    return [...props.actions].sort((a, b) => priority[a.category] - priority[b.category]);
  }
  if (activeGroup.value === 'items') {
    return props.actions.filter(
      (a) => a.category === 'items' || a.category === 'actions' || a.category === 'stances',
    );
  }
  return props.actions.filter((a) => a.category === activeGroup.value);
});

const hasCategory = (cat: 'attacks' | 'spells' | 'skills' | 'items'): boolean => {
  if (cat === 'items') {
    return props.actions.some(
      (a) => a.category === 'items' || a.category === 'actions' || a.category === 'stances',
    );
  }
  return props.actions.some((a) => a.category === cat);
};

function fallbackIcon(cat: SystemHudAction['category']): string {
  switch (cat) {
    case 'attacks':
      return 'swords';
    case 'spells':
      return 'sparkles';
    case 'skills':
      return 'compass';
    case 'items':
      return 'backpack';
    default:
      return 'shield';
  }
}

function onActionDragStart(ev: DragEvent, act: SystemHudAction): void {
  writeDragPayload(ev, {
    kind: 'SystemAction',
    id: act.id,
    name: act.label,
    img: act.img ?? null,
    actorId: act.actorId,
    itemId: act.itemId,
    actionKind: act.kind,
    formula: act.formula,
    damageFormula: act.damageFormula,
    subtitle: act.subtitle,
  });
}
</script>

<template>
  <div
    v-if="hasContent"
    class="action-hud"
    :class="{ collapsed }"
    role="toolbar"
    :aria-label="t('game.hud.actionsTitle')"
    data-testid="canvas-action-hud"
  >
    <button
      v-tooltip="collapsed ? t('game.hud.expandActionHud') : t('game.hud.collapseActionHud')"
      type="button"
      class="collapse-btn"
      @click="collapsed = !collapsed"
    >
      <DuiIcon :name="collapsed ? 'chevron-up' : 'chevron-down'" :size="13" />
    </button>

    <span class="action-actor">{{ tokenName }}</span>

    <template v-if="!collapsed">
      <button
        v-if="canOpenSheet"
        type="button"
        class="act-btn sheet-btn"
        @click="emit('open-sheet')"
      >
        <DuiIcon name="scroll-text" :size="13" />
        <span>{{ t('sheets.openSheet') }}</span>
      </button>

      <div v-if="actions.length > 0" class="group-pills">
        <button
          type="button"
          class="grp-pill"
          :class="{ active: activeGroup === 'all' }"
          @click="activeGroup = 'all'"
        >
          {{ t('game.hud.groupAll') }}
        </button>
        <button
          v-if="hasCategory('attacks')"
          type="button"
          class="grp-pill"
          :class="{ active: activeGroup === 'attacks' }"
          @click="activeGroup = 'attacks'"
        >
          {{ t('game.hud.groupAttacks') }}
        </button>
        <button
          v-if="hasCategory('spells')"
          type="button"
          class="grp-pill"
          :class="{ active: activeGroup === 'spells' }"
          @click="activeGroup = 'spells'"
        >
          {{ t('game.hud.groupSpells') }}
        </button>
        <button
          v-if="hasCategory('items')"
          type="button"
          class="grp-pill"
          :class="{ active: activeGroup === 'items' }"
          @click="activeGroup = 'items'"
        >
          {{ t('game.hud.groupActions') }}
        </button>
        <button
          v-if="hasCategory('skills')"
          type="button"
          class="grp-pill"
          :class="{ active: activeGroup === 'skills' }"
          @click="activeGroup = 'skills'"
        >
          {{ t('game.hud.groupSkills') }}
        </button>
      </div>

      <div class="actions-strip">
        <button
          v-for="act in visibleActions"
          :key="act.id"
          v-tooltip="act.subtitle ? `${act.label} (${act.subtitle})` : act.label"
          type="button"
          class="act-btn"
          draggable="true"
          @dragstart="onActionDragStart($event, act)"
          @click="emit('trigger-action', act)"
        >
          <img v-if="act.img" :src="act.img" :alt="act.label" class="act-img" draggable="false" />
          <DuiIcon v-else :name="fallbackIcon(act.category)" :size="13" />
          <span>{{ act.label }}</span>
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.action-hud {
  position: absolute;
  left: 50%;
  bottom: 66px;
  transform: translateX(-50%);
  z-index: 21;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
  font-size: var(--dui-text-xs);
  max-width: calc(100% - 260px);
}

@media (max-width: 1520px) {
  .action-hud {
    left: calc(244px + (100% - 256px) / 2);
    max-width: calc(100% - 256px);
  }
}

.collapse-btn {
  width: 22px;
  height: 22px;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text-muted);
  cursor: pointer;
}

.collapse-btn:hover {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
}

.action-actor {
  padding-right: 6px;
  border-right: 1px solid var(--dui-border-brass);
  font-family: var(--dui-font-heading);
  font-size: 0.92rem;
  color: var(--dui-accent);
  font-weight: 700;
  white-space: nowrap;
  flex: none;
}

.group-pills {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: none;
}

.grp-pill {
  height: 22px;
  padding: 0 6px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid transparent;
  background: transparent;
  color: var(--dui-text-muted);
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
}

.grp-pill:hover {
  color: var(--dui-text);
}

.grp-pill.active {
  border-color: var(--dui-border-brass);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  font-weight: 600;
}

.actions-strip {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  scrollbar-width: none;
  min-width: 0;
}

.act-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 27px;
  padding: 0 8px 0 4px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text);
  font-size: 11px;
  white-space: nowrap;
  cursor: pointer;
  flex: none;
}

.act-btn.sheet-btn {
  padding: 0 8px;
  border-color: var(--dui-border-brass);
}

.act-btn:hover {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.act-img {
  width: 19px;
  height: 19px;
  border-radius: 3px;
  object-fit: cover;
  flex: none;
}
</style>
