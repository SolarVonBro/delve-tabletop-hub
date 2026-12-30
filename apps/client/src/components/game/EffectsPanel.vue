<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { TokenHudEffectBadge } from '@delve/sdk';
import { DuiEnrichedText, DuiIcon, useI18n, vTooltip } from '@delve/ui';

/** One condition icon, resolved from the token's status list. */
export interface EffectsPanelCondition {
  slug: string;
  label: string;
  img: string;
  value: number | null;
  valued: boolean;
  description: string;
  /** How long it lasts, when it ends by itself. */
  remaining?: string;
}

interface PanelEntry {
  key: string;
  label: string;
  img: string;
  badge: string | null;
  description: string;
  remaining: string | null;
  expired: boolean;
  unidentified: boolean;
  isAura: boolean;
  locked: boolean;
  sustained: boolean;
  badgeType: 'counter' | 'formula' | 'value' | null;
  condition: EffectsPanelCondition | null;
  effect: TokenHudEffectBadge | null;
}

/**
 * Foundry PF2e `EffectsPanel` (`module/apps/effects-panel.ts`): afflictions, conditions, effects of the
 * controlled token (or the user's character) in the top right corner of the canvas.
 */
const props = defineProps<{
  actorName: string;
  conditions: readonly EffectsPanelCondition[];
  effects: readonly TokenHudEffectBadge[];
  isGm: boolean;
  canEdit: boolean;
  tokenId?: string;
}>();

const emit = defineEmits<{
  'hud-action': [actionId: string];
  'increase-condition': [slug: string];
  'decrease-condition': [slug: string];
  'condition-to-chat': [slug: string];
}>();

const { t } = useI18n();
const openKey = ref<string | null>(null);
let closeTimer: ReturnType<typeof setTimeout> | null = null;

function fromEffect(e: TokenHudEffectBadge): PanelEntry {
  return {
    key: `effect:${e.id}`,
    label: e.label,
    img: e.img ?? '',
    badge: e.badge ?? null,
    description: e.description ?? '',
    remaining: e.remaining ?? e.duration ?? null,
    expired: e.expired === true,
    unidentified: e.unidentified === true,
    isAura: e.isAura === true,
    locked: e.locked === true,
    sustained: e.sustained === true,
    badgeType: e.badgeType ?? null,
    condition: null,
    effect: e,
  };
}

const groups = computed(() => {
  // Unidentified effects are shown only to the GM.
  const visible = props.effects.filter((e) => !e.isCondition && (props.isGm || !e.unidentified));
  const conditions = props.conditions.map((c): PanelEntry => ({
    key: `condition:${c.slug}`,
    label: c.value === null ? c.label : `${c.label} ${c.value}`,
    img: c.img,
    badge: c.value === null ? null : String(c.value),
    description: c.description,
    remaining: c.remaining ?? null,
    expired: false,
    unidentified: false,
    isAura: false,
    locked: false,
    sustained: false,
    badgeType: c.valued ? 'counter' : null,
    condition: c,
    effect: null,
  }));
  return [
    { id: 'afflictions', entries: visible.filter((e) => e.group === 'affliction').map(fromEffect) },
    {
      id: 'conditions',
      entries: [...conditions, ...visible.filter((e) => e.group === 'condition').map(fromEffect)],
    },
    {
      id: 'effects',
      entries: visible.filter((e) => (e.group ?? 'effect') === 'effect').map(fromEffect),
    },
  ].filter((g) => g.entries.length > 0);
});

watch(groups, (next) => {
  if (openKey.value && !next.some((g) => g.entries.some((e) => e.key === openKey.value))) {
    openKey.value = null;
  }
});

function showTooltip(key: string): void {
  if (closeTimer) clearTimeout(closeTimer);
  closeTimer = null;
  openKey.value = key;
}

/** The delay lets the pointer move from the icon into its tooltip. */
function hideTooltip(): void {
  if (closeTimer) clearTimeout(closeTimer);
  closeTimer = setTimeout(() => {
    openKey.value = null;
  }, 180);
}

function increase(entry: PanelEntry): void {
  if (!props.canEdit || entry.locked) return;
  if (entry.condition) {
    if (entry.condition.valued) emit('increase-condition', entry.condition.slug);
    return;
  }
  const action = entry.effect?.rollActionId ?? entry.effect?.increaseActionId;
  if (action) emit('hud-action', action);
}

function decrease(entry: PanelEntry): void {
  if (!props.canEdit || entry.locked) return;
  if (entry.condition) emit('decrease-condition', entry.condition.slug);
  else {
    const action = entry.effect?.decreaseActionId ?? entry.effect?.removeActionId;
    if (action) emit('hud-action', action);
  }
}

function toChat(entry: PanelEntry): void {
  if (entry.condition) emit('condition-to-chat', entry.condition.slug);
  else if (entry.effect?.chatActionId) emit('hud-action', entry.effect.chatActionId);
}
</script>

<template>
  <aside
    v-if="groups.length > 0"
    class="effects-panel"
    :aria-label="t('game.effectsPanel.title', { name: actorName })"
    data-testid="effects-panel"
  >
    <template v-for="(group, index) in groups" :key="group.id">
      <hr v-if="index > 0" class="ep-divider" />
      <div
        v-for="entry in group.entries"
        :key="entry.key"
        class="ep-item"
        :data-effect-key="entry.key"
        @pointerenter="showTooltip(entry.key)"
        @pointerleave="hideTooltip"
      >
        <button
          type="button"
          class="ep-icon"
          :class="{ aura: entry.isAura, unidentified: entry.unidentified }"
          :aria-label="entry.label"
          @focus="showTooltip(entry.key)"
          @blur="hideTooltip"
          @click="increase(entry)"
          @contextmenu.prevent="decrease(entry)"
        >
          <img v-if="entry.img" :src="entry.img" alt="" draggable="false" />
          <DuiIcon v-else name="sparkles" :size="22" />
          <span v-if="entry.locked" class="ep-lock"><DuiIcon name="lock" :size="10" /></span>
          <span v-if="entry.expired" class="ep-expired">{{ t('game.effectsPanel.expired') }}</span>
          <span v-else-if="entry.badge" class="ep-badge">{{ entry.badge }}</span>
        </button>

        <section v-if="openKey === entry.key" class="ep-tip" role="tooltip">
          <header class="ep-tip-head">
            <strong>{{ entry.label }}</strong>
            <button
              v-if="entry.condition || entry.effect?.chatActionId"
              v-tooltip="t('game.effectsPanel.toChat')"
              type="button"
              :aria-label="t('game.effectsPanel.toChat')"
              @click="toChat(entry)"
            >
              <DuiIcon name="message-square" :size="14" />
            </button>
            <button
              v-if="canEdit && entry.effect?.editActionId"
              v-tooltip="t('game.effectsPanel.edit')"
              type="button"
              :aria-label="t('game.effectsPanel.edit')"
              @click="emit('hud-action', entry.effect.editActionId)"
            >
              <DuiIcon name="pencil" :size="14" />
            </button>
          </header>
          <div
            v-if="
              entry.sustained || entry.unidentified || entry.remaining || entry.effect?.appliedBy
            "
            class="ep-tags"
          >
            <span v-if="entry.sustained && !entry.expired">{{
              t('game.effectsPanel.sustained')
            }}</span>
            <span v-if="entry.unidentified">{{ t('game.effectsPanel.unidentified') }}</span>
            <span v-if="entry.remaining">{{ entry.remaining }}</span>
            <span v-if="entry.effect?.appliedBy">
              {{ t('game.effectsPanel.appliedBy', { name: entry.effect.appliedBy }) }}
            </span>
          </div>
          <button
            v-if="canEdit && entry.effect?.extraAction"
            type="button"
            class="ep-recover"
            @click="emit('hud-action', entry.effect.extraAction.actionId)"
          >
            <DuiIcon name="dices" :size="14" />
            <span>{{ entry.effect.extraAction.label }}</span>
          </button>
          <div v-if="canEdit && !entry.locked" class="ep-hints">
            <div v-if="entry.effect?.rollActionId">{{ t('game.effectsPanel.hintRoll') }}</div>
            <template v-if="entry.badgeType === 'counter'">
              <div>{{ t('game.effectsPanel.hintIncrease') }}</div>
              <div>{{ t('game.effectsPanel.hintDecrease') }}</div>
            </template>
            <div v-else>{{ t('game.effectsPanel.hintRemove') }}</div>
          </div>
          <DuiEnrichedText
            v-if="entry.description"
            class="ep-desc"
            :content="entry.description"
            :is-gm="isGm"
            :origin="{
              ...(tokenId ? { tokenId } : {}),
              ...(entry.effect?.itemId ? { itemId: entry.effect.itemId } : {}),
            }"
          />
        </section>
      </div>
    </template>
  </aside>
</template>

<style scoped>
.effects-panel {
  position: absolute;
  top: 58px;
  right: 10px;
  z-index: 21;
  display: flex;
  flex-flow: column wrap-reverse;
  align-content: flex-start;
  gap: 4px;
  max-height: calc(100% - 180px);
  pointer-events: none;
}

.effects-panel.compact .ep-item,
.effects-panel.compact .ep-icon {
  width: 36px;
  height: 36px;
}

.ep-divider {
  width: 46px;
  margin: 2px 0;
  border: none;
  border-top: 1px solid var(--dui-border-brass);
}

.ep-item {
  position: relative;
  width: 46px;
  height: 46px;
  pointer-events: auto;
}

.ep-icon {
  position: relative;
  width: 46px;
  height: 46px;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  color: var(--dui-accent);
  box-shadow: var(--dui-shadow-2);
  cursor: pointer;
}

.ep-icon img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.ep-icon.aura {
  border-radius: 50%;
  box-shadow: 0 0 8px 1px var(--dui-accent);
}

.ep-icon.unidentified {
  border-style: dashed;
  border-color: var(--dui-warning);
}

.ep-lock {
  position: absolute;
  top: 1px;
  right: 1px;
  padding: 1px 2px;
  border-radius: 2px;
  background: var(--dui-bg);
  line-height: 0;
}

.ep-badge,
.ep-expired {
  position: absolute;
  bottom: 0;
  left: 0;
  max-width: 100%;
  padding: 0 4px;
  overflow: hidden;
  background: var(--dui-bg);
  color: var(--dui-text);
  font-size: 12px;
  font-weight: 700;
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ep-expired {
  right: 0;
  padding: 0;
  color: var(--dui-danger);
  font-size: 9px;
  text-align: center;
}

.ep-tip {
  position: absolute;
  top: 0;
  right: calc(100% + 8px);
  z-index: 1;
  width: 290px;
  max-height: 340px;
  padding: 8px 10px;
  overflow-y: auto;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-panel);
  color: var(--dui-text);
  font-size: 12.5px;
  box-shadow: var(--dui-shadow-3);
}

/* Bridges the gap between the icon and its tooltip. */
.ep-item:has(.ep-tip)::before {
  content: '';
  position: absolute;
  inset: 0 100% 0 -10px;
  width: 10px;
}

.ep-tip-head {
  display: flex;
  align-items: center;
  gap: 4px;
}

.ep-tip-head strong {
  flex: 1;
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 1.05rem;
}

.ep-tip-head button {
  padding: 3px;
  border: none;
  background: none;
  color: var(--dui-text-muted);
  line-height: 0;
  cursor: pointer;
}

.ep-tip-head button:hover {
  color: var(--dui-accent);
}

.ep-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 4px;
}

.ep-tags span {
  padding: 1px 6px;
  border: 1px solid var(--dui-border);
  border-radius: 3px;
  background: var(--dui-sunken);
  font-size: 11px;
}

.ep-recover {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 6px;
  padding: 3px 8px;
  border: 1px solid var(--dui-border-brass);
  border-radius: 3px;
  background: var(--dui-raised);
  color: var(--dui-text);
  cursor: pointer;
}

.ep-hints {
  margin-top: 6px;
  color: var(--dui-text-muted);
  font-size: 11px;
}

.ep-desc {
  margin: 6px 0 0;
  padding-top: 6px;
  border-top: 1px solid var(--dui-divider);
  line-height: 1.4;
  white-space: pre-line;
}
</style>
