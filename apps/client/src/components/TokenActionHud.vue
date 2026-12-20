<script setup lang="ts">
import { DuiIcon } from '@delve/ui';
import { ref } from 'vue';
import type { EffectTrajectoryMode, ProceduralEffectType, RingFlashType } from '@delve/engine';

export type ActionHudCategory = 'attacks' | 'spells' | 'skills' | 'actions' | 'stances' | 'items';

export interface HudCombatAction {
  id: string;
  category: ActionHudCategory;
  /** SVG icon name from @delve/ui. */
  icon: string;
  label: string;
  formula: string;
  damageFormula?: string;
  effect: ProceduralEffectType;
  mode?: EffectTrajectoryMode;
  impactFlash?: RingFlashType;
  hpSign?: -1 | 1;
}

defineProps<{
  tokenName: string | null;
}>();

const emit = defineEmits<{
  (e: 'triggerAction', action: HudCombatAction): void;
}>();

const activeCat = ref<ActionHudCategory>('attacks');

const CATEGORIES: Array<{ id: ActionHudCategory; label: string }> = [
  { id: 'attacks', label: 'Атаки' },
  { id: 'spells', label: 'Заклинания' },
  { id: 'skills', label: 'Навыки' },
  { id: 'actions', label: 'Действия' },
  { id: 'stances', label: 'Стойки' },
  { id: 'items', label: 'Расходники' },
];

const ACTIONS: HudCombatAction[] = [
  // Attacks
  {
    id: 'atk_sword',
    category: 'attacks',
    icon: 'sword',
    label: 'Меч (+9)',
    formula: '1d20+9',
    damageFormula: '2d8+4',
    effect: 'slash',
    mode: 'impact',
    impactFlash: 'damage',
    hpSign: -1,
  },
  {
    id: 'atk_bow',
    category: 'attacks',
    icon: 'bow-arrow',
    label: 'Лук (+8)',
    formula: '1d20+8',
    damageFormula: '1d8+3',
    effect: 'arrow',
    mode: 'projectile',
    impactFlash: 'damage',
    hpSign: -1,
  },
  {
    id: 'atk_hammer',
    category: 'attacks',
    icon: 'hammer',
    label: 'Молот (+9)',
    formula: '1d20+9',
    damageFormula: '2d10+4',
    effect: 'bludgeon',
    mode: 'burst',
    impactFlash: 'damage',
    hpSign: -1,
  },
  {
    id: 'atk_spear',
    category: 'attacks',
    icon: 'swords',
    label: 'Копьё (+7)',
    formula: '1d20+7',
    damageFormula: '1d8+4',
    effect: 'pierce',
    mode: 'beam',
    impactFlash: 'damage',
    hpSign: -1,
  },
  // Spells
  {
    id: 'spl_fireball',
    category: 'spells',
    icon: 'flame',
    label: 'Огненный шар',
    formula: '6d6',
    effect: 'fire',
    mode: 'projectile',
    impactFlash: 'damage',
    hpSign: -1,
  },
  {
    id: 'spl_lightning',
    category: 'spells',
    icon: 'zap',
    label: 'Молния',
    formula: '4d12',
    effect: 'lightning',
    mode: 'beam',
    impactFlash: 'damage',
    hpSign: -1,
  },
  {
    id: 'spl_ice',
    category: 'spells',
    icon: 'snowflake',
    label: 'Ледяной конус',
    formula: '4d8',
    effect: 'ice',
    mode: 'cone',
    impactFlash: 'damage',
    hpSign: -1,
  },
  {
    id: 'spl_heal',
    category: 'spells',
    icon: 'heart-pulse',
    label: 'Исцеление',
    formula: '2d8+8',
    effect: 'heal',
    mode: 'impact',
    impactFlash: 'heal',
    hpSign: 1,
  },
  {
    id: 'spl_shield',
    category: 'spells',
    icon: 'shield',
    label: 'Щит',
    formula: '1d4',
    effect: 'shield',
    mode: 'impact',
    impactFlash: 'status',
  },
  {
    id: 'spl_fear',
    category: 'spells',
    icon: 'ghost',
    label: 'Ужас',
    formula: '1d20+10',
    effect: 'fear',
    mode: 'burst',
    impactFlash: 'status',
  },
  // Skills
  {
    id: 'skl_perc',
    category: 'skills',
    icon: 'eye',
    label: 'Внимание (+7)',
    formula: '1d20+7',
    effect: 'shield',
    mode: 'impact',
  },
  {
    id: 'skl_stealth',
    category: 'skills',
    icon: 'eye-off',
    label: 'Скрытность (+9)',
    formula: '1d20+9',
    effect: 'darkness',
    mode: 'burst',
  },
  {
    id: 'skl_intim',
    category: 'skills',
    icon: 'skull',
    label: 'Запугивание (+8)',
    formula: '1d20+8',
    effect: 'fear',
    mode: 'burst',
  },
  // Actions
  {
    id: 'act_raise',
    category: 'actions',
    icon: 'shield-plus',
    label: 'Поднять щит',
    formula: '1d2',
    effect: 'shield',
    mode: 'impact',
  },
  {
    id: 'act_aid',
    category: 'actions',
    icon: 'hand-helping',
    label: 'Помощь (+7)',
    formula: '1d20+7',
    effect: 'heal',
    mode: 'impact',
  },
  // Stances
  {
    id: 'st_iron',
    category: 'stances',
    icon: 'mountain',
    label: 'Стойка горы',
    formula: '1d4',
    effect: 'bludgeon',
    mode: 'burst',
  },
  {
    id: 'st_shadow',
    category: 'stances',
    icon: 'moon',
    label: 'Стойка тени',
    formula: '1d4',
    effect: 'darkness',
    mode: 'burst',
  },
  // Consumables
  {
    id: 'itm_potion',
    category: 'items',
    icon: 'flask-conical',
    label: 'Зелье лечения',
    formula: '2d8+5',
    effect: 'heal',
    mode: 'impact',
    impactFlash: 'heal',
    hpSign: 1,
  },
  {
    id: 'itm_bomb',
    category: 'items',
    icon: 'bomb',
    label: 'Алхимич. огонь',
    formula: '2d8',
    effect: 'fire',
    mode: 'projectile',
    impactFlash: 'damage',
    hpSign: -1,
  },
];
</script>

<template>
  <div v-if="tokenName" class="action-hud">
    <div class="cat-tabs">
      <span class="actor-chip">{{ tokenName }}</span>
      <button
        v-for="cat in CATEGORIES"
        :key="cat.id"
        class="cat-btn"
        :class="{ active: activeCat === cat.id }"
        @click="activeCat = cat.id"
      >
        {{ cat.label }}
      </button>
    </div>

    <div class="action-pills">
      <button
        v-for="act in ACTIONS.filter((a) => a.category === activeCat)"
        :key="act.id"
        class="act-btn"
        @click="emit('triggerAction', act)"
      >
        <DuiIcon :name="act.icon" :size="16" />
        {{ act.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.action-hud {
  position: absolute;
  left: 50%;
  bottom: 72px;
  transform: translateX(-50%);
  max-width: calc(100% - 40px);
  padding: 0.35rem 0.6rem;
  border-radius: 10px;
  background: color-mix(in srgb, var(--delve-surface) 93%, transparent);
  border: 1px solid var(--delve-border);
  backdrop-filter: blur(8px);
  display: flex;
  flex-direction: column;
  gap: 0.32rem;
  z-index: 20;
}

.cat-tabs,
.action-pills {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.26rem;
}

.actor-chip {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--delve-accent);
  padding-right: 0.35rem;
  border-right: 1px solid var(--delve-border);
}

.cat-btn {
  padding: 0.14rem 0.44rem;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--delve-text-muted);
  font-size: 0.7rem;
  cursor: pointer;
}

.cat-btn.active {
  border-color: var(--delve-accent);
  color: var(--delve-accent);
  background: var(--delve-surface-elevated);
}

.act-btn {
  padding: 0.22rem 0.55rem;
  border-radius: 7px;
  border: 1px solid var(--delve-border);
  background: var(--delve-surface-elevated);
  color: var(--delve-text);
  font-size: 0.73rem;
  cursor: pointer;
}

.act-btn:hover {
  border-color: var(--delve-accent);
  color: var(--delve-accent);
}
</style>
