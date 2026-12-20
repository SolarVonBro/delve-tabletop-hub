<script setup lang="ts">
import { useI18n } from '@delve/ui';

const { t } = useI18n();
/** Dice formulas are notation, the same in every language. */
const PERCEPTION_ROLL = '1d20+7';
const TRAP_DAMAGE = '2d6 piercing';
const TRAP_DAMAGE_LABEL = '2d6';
</script>

<template>
  <article class="page dui-doc">
    <h1>{{ t('gallery.documents.title') }}</h1>
    <p class="meta">{{ t('gallery.documents.meta') }}</p>
    <p class="lead">{{ t('gallery.documents.lead') }}</p>
    <hr />
    <h2>{{ t('gallery.documents.tavern') }}</h2>
    <p>
      {{ t('gallery.documents.tavernText') }}
      <button type="button" class="delve-inline-roll" :data-formula="PERCEPTION_ROLL">
        {{ t('gallery.documents.tavernRoll') }} {{ PERCEPTION_ROLL }}
      </button>
    </p>
    <p>
      {{ t('gallery.documents.trap') }}
      <button type="button" class="delve-damage-btn" :data-damage="TRAP_DAMAGE">
        {{ TRAP_DAMAGE_LABEL }}
      </button>
    </p>
    <blockquote>{{ t('gallery.documents.quote') }}</blockquote>
    <section class="secret">
      <strong>{{ t('gallery.documents.secretTitle') }}.</strong>
      {{ t('gallery.documents.secret') }}
    </section>
  </article>
</template>

<style scoped>
.page {
  max-width: 44rem;
  padding: var(--dui-space-10) var(--dui-space-12);
  background: var(--dui-panel);
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-lg);
}
.meta {
  margin-top: calc(-1 * var(--dui-space-2));
  font-family: var(--dui-font-ui);
  font-size: var(--dui-text-sm);
  letter-spacing: 0.04em;
  color: var(--dui-accent);
}
.lead {
  font-size: var(--dui-text-xl);
  color: var(--dui-text-secondary);
}
</style>
