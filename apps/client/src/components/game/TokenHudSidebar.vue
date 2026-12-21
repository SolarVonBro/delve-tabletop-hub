<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { TokenHudDrawerGroup, TokenHudDrawerItem } from '@delve/sdk';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';
import { writeDragPayload } from '../../state/dragDrop';

const props = withDefaults(
  defineProps<{
    drawer: TokenHudDrawerGroup;
    placement?: 'above' | 'side-right' | 'side-left';
    compact?: boolean;
  }>(),
  {
    placement: 'above',
    compact: false,
  },
);

const emit = defineEmits<{
  close: [];
  'trigger-item': [payload: { item: TokenHudDrawerItem; formulaOverride?: string; rollDamage?: boolean }];
  'hud-action': [actionId: string];
}>();

const { t } = useI18n();
const query = ref('');

watch(
  () => props.drawer.id,
  () => {
    query.value = '';
  },
);

const filteredSections = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return props.drawer.sections;
  return props.drawer.sections
    .map((sec) => ({
      ...sec,
      items: sec.items.filter(
        (it) =>
          it.label.toLowerCase().includes(q) ||
          (it.subtitle ?? '').toLowerCase().includes(q) ||
          (it.traits ?? []).some((tr) => tr.toLowerCase().includes(q)),
      ),
    }))
    .filter((sec) => sec.items.length > 0);
});

function onRowClick(item: TokenHudDrawerItem): void {
  if (item.actionId) {
    emit('hud-action', item.actionId);
    return;
  }
  emit('trigger-item', { item });
}

function onDragStart(ev: DragEvent, item: TokenHudDrawerItem): void {
  if (item.kind === 'condition' && item.conditionSlug) {
    const [slug, valRaw] = item.conditionSlug.split(':');
    const parsedVal = valRaw ? Number(valRaw) : null;
    writeDragPayload(ev, {
      kind: 'Condition',
      id: slug ?? item.conditionSlug,
      slug: slug ?? item.conditionSlug,
      name: item.label,
      img: item.img ?? null,
      conditionValue: Number.isFinite(parsedVal) ? parsedVal : null,
    });
    return;
  }
  writeDragPayload(ev, {
    kind: 'SystemAction',
    id: item.id,
    name: item.label,
    img: item.img ?? null,
    actorId: item.actorId,
    itemId: item.itemId,
    actionKind:
      item.kind === 'strike' ||
      item.kind === 'spell' ||
      item.kind === 'skill' ||
      item.kind === 'save' ||
      item.kind === 'item'
        ? item.kind
        : 'action',
    formula: item.formula,
    damageFormula: item.damageFormula,
    subtitle: item.subtitle,
  });
}
</script>

<template>
  <aside
    class="hud-sidebar-panel"
    :class="[`place-${placement}`, { compact }]"
    :data-drawer-id="drawer.id"
    data-testid="persistent-hud-drawer"
    @pointerdown.stop
  >
    <header class="sb-head">
      <div class="sb-title-row">
        <DuiIcon :name="drawer.icon" :size="14" class="sb-ico" />
        <strong class="sb-title">{{ drawer.label }}</strong>
        <button
          v-if="drawer.headerAction"
          type="button"
          class="sb-head-act"
          @click="emit('hud-action', drawer.headerAction.actionId)"
        >
          <DuiIcon v-if="drawer.headerAction.icon" :name="drawer.headerAction.icon" :size="11" />
          <span>{{ drawer.headerAction.label }}</span>
        </button>
        <button
          type="button"
          class="sb-close"
          :aria-label="t('game.windows.close')"
          @click="emit('close')"
        >
          <DuiIcon name="x" :size="14" />
        </button>
      </div>

      <div v-if="drawer.headerSummary" class="sb-summary">
        {{ drawer.headerSummary }}
      </div>

      <div class="sb-search-wrap">
        <DuiIcon name="search" :size="12" class="sb-search-ico" />
        <input
          v-model="query"
          type="search"
          class="sb-search"
          :placeholder="t('game.hud.drawerSearch')"
        />
      </div>
    </header>

    <div class="sb-body">
      <div v-if="filteredSections.length === 0" class="sb-empty">
        {{ t('game.hud.drawerEmpty') }}
      </div>

      <section v-for="sec in filteredSections" :key="sec.title" class="sb-section">
        <div class="sb-sec-head">
          <span class="sb-sec-title">{{ sec.title }}</span>
          <span v-if="sec.badge" class="sb-sec-badge">{{ sec.badge }}</span>
        </div>

        <div
          v-for="item in sec.items"
          :key="item.id"
          class="sb-row"
          :class="{ 'is-toggle': item.kind === 'toggle', active: item.toggleActive }"
          draggable="true"
          :data-drawer-item="item.id"
          @dragstart="onDragStart($event, item)"
        >
          <img v-if="item.img" :src="item.img" alt="" class="sb-item-img" draggable="false" />

          <button
            type="button"
            class="sb-main-btn"
            @click="onRowClick(item)"
          >
            <!-- Crisp SVG PF2e Action Glyphs (1 / 2 / 3 / Reaction / Free) -->
            <span v-if="item.actionGlyph && item.actionGlyph !== 'P'" class="act-glyph" aria-hidden="true">
              <svg v-if="item.actionGlyph === '1'" viewBox="0 0 12 12" width="11" height="11">
                <polygon points="6,1 11,6 6,11 1,6" fill="currentColor" />
              </svg>
              <svg v-else-if="item.actionGlyph === '2'" viewBox="0 0 20 12" width="18" height="11">
                <polygon points="5,1 9.5,6 5,11 0.5,6" fill="currentColor" />
                <polygon points="14,1 18.5,6 14,11 9.5,6" fill="currentColor" />
              </svg>
              <svg v-else-if="item.actionGlyph === '3'" viewBox="0 0 28 12" width="24" height="11">
                <polygon points="4.5,1 8.5,6 4.5,11 0.5,6" fill="currentColor" />
                <polygon points="13.5,1 17.5,6 13.5,11 9.5,6" fill="currentColor" />
                <polygon points="22.5,1 26.5,6 22.5,11 18.5,6" fill="currentColor" />
              </svg>
              <svg v-else-if="item.actionGlyph === 'F'" viewBox="0 0 12 12" width="11" height="11">
                <polygon points="6,1.5 10.5,6 6,10.5 1.5,6" fill="none" stroke="currentColor" stroke-width="1.6" />
              </svg>
              <svg v-else-if="item.actionGlyph === 'R'" viewBox="0 0 14 14" width="12" height="12">
                <path d="M9.5 3.5A4.2 4.2 0 1 0 11 7h-2l2.5-3.5z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
              </svg>
            </span>

            <span class="sb-item-lbl">{{ item.label }}</span>

            <span
              v-for="b in item.badges ?? []"
              :key="b"
              class="sb-rank"
              :class="item.rankCode ? `rank-${item.rankCode}` : ''"
            >
              {{ b }}
            </span>

            <span v-if="item.subtitle" class="sb-item-sub">{{ item.subtitle }}</span>
          </button>

          <!-- Toggle indicator -->
          <span v-if="item.kind === 'toggle'" class="sb-toggle-pill" :class="{ on: item.toggleActive }" />

          <!-- Direct MAP strike buttons (+9 / +4 / -1) + Damage roll -->
          <div v-if="item.mapButtons && item.mapButtons.length > 0" class="sb-map-btns">
            <button
              v-for="(mb, idx) in item.mapButtons"
              :key="idx"
              type="button"
              class="sb-map-btn"
              @click="emit('trigger-item', { item, formulaOverride: mb.formula })"
            >
              {{ mb.label }}
            </button>
            <button
              v-if="item.damageFormula"
              v-tooltip="`${t('game.hud.rollDamage')}: ${item.damageFormula}`"
              type="button"
              class="sb-dmg-btn"
              :aria-label="t('game.hud.rollDamage')"
              @click="emit('trigger-item', { item, rollDamage: true })"
            >
              <DuiIcon name="flame" :size="11" />
            </button>
          </div>

          <!-- Secondary action (Cast / Use consumable) -->
          <button
            v-else-if="item.secondaryAction"
            type="button"
            class="sb-sec-act"
            @click="emit('hud-action', item.secondaryAction.actionId)"
          >
            {{ item.secondaryAction.label }}
          </button>
        </div>
      </section>
    </div>
  </aside>
</template>

<style scoped>
.hud-sidebar-panel {
  width: 344px;
  max-height: 410px;
  display: flex;
  flex-direction: column;
  border-radius: var(--dui-radius-md);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  box-shadow: var(--dui-shadow-3), var(--dui-brass-outline);
  overflow: hidden;
  color: var(--dui-text);
  font-size: var(--dui-text-xs);
}

.hud-sidebar-panel.compact {
  width: 312px;
  max-height: 360px;
}

.sb-head {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 7px 9px;
  border-bottom: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  flex: none;
}

.sb-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.sb-ico {
  color: var(--dui-accent);
  flex: none;
}

.sb-title {
  flex: 1 1 auto;
  font-family: var(--dui-font-heading);
  font-size: 0.9rem;
  color: var(--dui-accent);
  letter-spacing: 0.02em;
}

.sb-head-act {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  font-size: 10px;
  font-weight: 700;
  cursor: pointer;
}

.sb-close {
  width: 22px;
  height: 22px;
  padding: 0;
  border-radius: var(--dui-radius-sm);
  border: 1px solid transparent;
  background: transparent;
  color: var(--dui-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.sb-close:hover {
  border-color: var(--dui-border);
  color: var(--dui-text);
}

.sb-summary {
  font-size: 11px;
  color: var(--dui-text-muted);
  font-variant-numeric: tabular-nums;
}

.sb-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

.sb-search-ico {
  position: absolute;
  left: 7px;
  color: var(--dui-text-muted);
  pointer-events: none;
}

.sb-search {
  width: 100%;
  height: 24px;
  padding: 0 8px 0 24px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text);
  font-size: 11px;
  outline: none;
}

.sb-search:focus {
  border-color: var(--dui-accent);
}

.sb-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 6px 8px 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sb-empty {
  padding: 18px 8px;
  text-align: center;
  color: var(--dui-text-muted);
}

.sb-section {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.sb-sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 2px 3px;
  border-bottom: 1px solid var(--dui-border);
}

.sb-sec-title {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--dui-text-muted);
}

.sb-sec-badge {
  padding: 0 5px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  font-size: 10px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.sb-row {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 3px 5px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  transition: border-color 110ms ease, background 110ms ease;
}

.sb-row:hover {
  border-color: var(--dui-border-brass);
  background: var(--dui-raised);
}

.sb-row.is-toggle.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.sb-item-img {
  width: 22px;
  height: 22px;
  border-radius: 3px;
  object-fit: cover;
  flex: none;
  border: 1px solid var(--dui-border);
}

.sb-main-btn {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 2px 0;
  border: none;
  background: transparent;
  color: var(--dui-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.act-glyph {
  display: inline-flex;
  align-items: center;
  color: var(--dui-accent);
  flex: none;
}

.sb-item-lbl {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}

.sb-rank {
  flex: none;
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  border-radius: 3px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 800;
  background: var(--dui-sunken);
  color: var(--dui-text-muted);
  border: 1px solid var(--dui-border);
}

.sb-rank.rank-T {
  border-color: var(--dui-info);
  color: var(--dui-info);
}

.sb-rank.rank-E {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
}

.sb-rank.rank-M {
  border-color: var(--dui-warning);
  color: var(--dui-warning);
}

.sb-rank.rank-L {
  border-color: var(--dui-danger);
  color: var(--dui-danger);
}

.sb-item-sub {
  flex: none;
  font-size: 11px;
  color: var(--dui-text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.sb-toggle-pill {
  width: 24px;
  height: 13px;
  border-radius: 999px;
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
  position: relative;
  flex: none;
  pointer-events: none;
}

.sb-toggle-pill::after {
  content: '';
  position: absolute;
  top: 1px;
  left: 1px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--dui-text-muted);
  transition: transform 120ms ease, background 120ms ease;
}

.sb-toggle-pill.on {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.sb-toggle-pill.on::after {
  transform: translateX(11px);
  background: var(--dui-accent);
}

.sb-map-btns {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: none;
}

.sb-map-btn,
.sb-dmg-btn,
.sb-sec-act {
  height: 21px;
  padding: 0 5px;
  border-radius: 3px;
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text);
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.sb-map-btn:hover,
.sb-sec-act:hover {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.sb-dmg-btn {
  color: var(--dui-danger);
}

.sb-dmg-btn:hover {
  border-color: var(--dui-danger);
  background: var(--dui-danger-soft);
}
</style>
