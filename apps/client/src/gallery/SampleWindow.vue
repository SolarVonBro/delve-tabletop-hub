<script setup lang="ts">
import { DuiAvatar, DuiBadge, DuiButton, DuiDivider, DuiIcon, useI18n } from '@delve/ui';

defineProps<{ kind: 'note' | 'sheet' | 'heavy'; n?: number; windowId: string }>();
const { t } = useI18n();
/** Sample numbers of the sheet mock-up. */
const STATS = [
  { key: 'hp', value: '58 / 58', icon: 'heart' },
  { key: 'ac', value: '22', icon: 'shield' },
  { key: 'perception', value: '+11', icon: 'eye' },
];
const STRIKES = [{ key: 'longsword', bonus: '+13', damage: '1d8+7' }];
</script>

<template>
  <div v-if="kind === 'note'" class="pad">
    <p class="text">{{ t('gallery.windows.noteBody') }}</p>
  </div>

  <div v-else-if="kind === 'heavy'" class="pad">
    <p class="text">{{ t('gallery.windows.heavyBody') }}</p>
    <DuiBadge tone="accent">{{ windowId }}</DuiBadge>
  </div>

  <article v-else class="sheet">
    <header class="sheet-head">
      <DuiAvatar :name="t('gallery.lists.actors.brand')" size="xl" shape="rounded" />
      <div>
        <h2 class="name">{{ t('gallery.lists.actors.brand') }}</h2>
        <p class="dui-caption">{{ t('gallery.windows.sheet.ancestry') }}</p>
      </div>
    </header>
    <div class="stats">
      <div v-for="s in STATS" :key="s.key" class="stat">
        <DuiIcon :name="s.icon" :size="16" />
        <span class="dui-caption">{{ t(`gallery.windows.sheet.${s.key}`) }}</span>
        <strong class="dui-tabular">{{ s.value }}</strong>
      </div>
    </div>
    <DuiDivider ornate />
    <h3 class="dui-overline">{{ t('gallery.windows.sheet.strikes') }}</h3>
    <div v-for="s in STRIKES" :key="s.key" class="strike">
      <DuiIcon name="sword" :size="18" />
      <span class="strike-name">{{ t(`gallery.windows.sheet.${s.key}`) }}</span>
      <DuiButton size="sm" icon="dice-d20">{{ s.bonus }}</DuiButton>
      <DuiButton size="sm" variant="ghost" icon="swords">{{ s.damage }}</DuiButton>
    </div>
  </article>
</template>

<style scoped>
.pad {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--dui-space-3);
  padding: var(--dui-space-5);
}
.text {
  margin: 0;
  color: var(--dui-text-secondary);
}
.sheet {
  padding: var(--dui-space-5);
}
.sheet-head {
  display: flex;
  align-items: center;
  gap: var(--dui-space-4);
}
.name {
  margin: 0;
  font-family: var(--dui-font-heading);
  font-size: var(--dui-text-4xl);
  line-height: 1.1;
}
.sheet-head p {
  margin: var(--dui-space-1) 0 0;
}
.stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: var(--dui-space-2);
  margin-top: var(--dui-space-5);
}
.stat {
  display: grid;
  grid-template-columns: auto 1fr;
  grid-template-rows: auto auto;
  column-gap: var(--dui-space-2);
  align-items: center;
  padding: var(--dui-space-3);
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-md);
  background: var(--dui-raised);
  color: var(--dui-accent);
}
.stat strong {
  grid-column: 1 / -1;
  font-size: var(--dui-text-2xl);
  color: var(--dui-text);
}
.strike {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  padding: var(--dui-space-2) 0;
  color: var(--dui-text-secondary);
}
.strike-name {
  flex: 1;
  color: var(--dui-text);
  font-weight: var(--dui-weight-medium);
}
</style>
