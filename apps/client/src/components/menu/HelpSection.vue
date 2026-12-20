<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  DuiBadge,
  DuiButton,
  DuiEmptyState,
  DuiIcon,
  DuiLogo,
  DuiTabs,
  DuiTextField,
  useI18n,
  type TabItem,
} from '@delve/ui';
import { HELP_ARTICLES, OPEN_SOURCE_LICENSES } from '../../state/helpArticles';

defineProps<{
  appVersion: string;
}>();

const emit = defineEmits<{
  startTour: [];
}>();

const { t } = useI18n();

const activeTab = ref<'guide' | 'about'>('guide');
const query = ref('');

const tabs = computed<TabItem[]>(() => [
  { id: 'guide', label: t('app.help.articlesTab'), icon: 'book-open' },
  { id: 'about', label: t('app.help.aboutTab'), icon: 'info' },
]);

const filteredArticles = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return HELP_ARTICLES;
  return HELP_ARTICLES.filter((a) => {
    const hay = `${t(a.titleKey)} ${t(a.tagsKey)} ${t(a.bodyKey)}`.toLowerCase();
    return hay.includes(q);
  });
});
</script>

<template>
  <section class="section">
    <header class="section-head">
      <div>
        <h1 class="dui-title-lg section-title">{{ t('app.help.title') }}</h1>
        <p class="section-sub">{{ t('app.help.subtitle') }}</p>
      </div>
      <DuiButton variant="primary" icon="compass" @click="emit('startTour')">
        {{ t('app.help.startTour') }}
      </DuiButton>
    </header>

    <div class="toolbar">
      <DuiTabs v-model="activeTab" :tabs="tabs" :label="t('app.help.title')" />
      <div v-if="activeTab === 'guide'" class="search-box">
        <DuiTextField
          v-model="query"
          type="search"
          size="sm"
          icon="search"
          clearable
          :placeholder="t('app.help.searchPlaceholder')"
        />
      </div>
    </div>

    <template v-if="activeTab === 'guide'">
      <div v-if="filteredArticles.length > 0" class="articles-grid">
        <article v-for="article in filteredArticles" :key="article.id" class="article-card">
          <div class="article-head">
            <span class="article-icon">
              <DuiIcon :name="article.icon" :size="18" />
            </span>
            <h2 class="article-title">{{ t(article.titleKey) }}</h2>
          </div>
          <p class="article-body">{{ t(article.bodyKey) }}</p>
        </article>
      </div>
      <DuiEmptyState v-else icon="search" :title="t('app.help.noArticles')" />
    </template>

    <template v-else>
      <div class="about-card">
        <div class="about-brand">
          <DuiLogo :size="44" />
          <div>
            <h2 class="dui-title-md about-title">{{ t('app.help.aboutTitle') }}</h2>
            <DuiBadge tone="accent" size="sm">
              {{ t('app.version', { version: appVersion }) }}
            </DuiBadge>
          </div>
        </div>
        <p class="about-desc">{{ t('app.help.aboutDescription') }}</p>

        <h3 class="licenses-heading">{{ t('app.help.licensesTitle') }}</h3>
        <ul class="licenses-list">
          <li v-for="lic in OPEN_SOURCE_LICENSES" :key="lic.name" class="license-row">
            <span class="lic-name">{{ lic.name }}</span>
            <span class="lic-note">{{ lic.note }}</span>
            <DuiBadge tone="neutral" size="sm">{{ lic.license }}</DuiBadge>
          </li>
        </ul>
      </div>
    </template>
  </section>
</template>

<style scoped>
.section {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-5);
  max-width: 60rem;
}

.section-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--dui-space-4);
  flex-wrap: wrap;
}

.section-title {
  margin: 0 0 var(--dui-space-1);
}

.section-sub {
  margin: 0;
  color: var(--dui-text-secondary);
}

.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--dui-space-4);
  flex-wrap: wrap;
}

.search-box {
  width: 18rem;
  max-width: 100%;
}

.articles-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(22rem, 1fr));
  gap: var(--dui-space-4);
}

.article-card {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
  padding: var(--dui-space-5);
  border-radius: var(--dui-radius-lg);
  background: var(--dui-panel);
  border: 1px solid var(--dui-border);
}

.article-head {
  display: flex;
  align-items: center;
  gap: var(--dui-space-3);
}

.article-icon {
  display: grid;
  place-items: center;
  width: 2.25rem;
  height: 2.25rem;
  border-radius: var(--dui-radius-md);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  flex: none;
}

.article-title {
  margin: 0;
  font-size: var(--dui-text-lg);
  font-weight: var(--dui-weight-semibold);
}

.article-body {
  margin: 0;
  font-family: var(--dui-font-text);
  font-size: var(--dui-text-md);
  line-height: 1.6;
  color: var(--dui-text-secondary);
}

.about-card {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-4);
  padding: var(--dui-space-6);
  border-radius: var(--dui-radius-lg);
  background: var(--dui-panel);
  border: 1px solid var(--dui-border);
}

.about-brand {
  display: flex;
  align-items: center;
  gap: var(--dui-space-4);
}

.about-title {
  margin: 0 0 var(--dui-space-1);
}

.about-desc {
  margin: 0;
  max-width: 64ch;
  color: var(--dui-text-secondary);
  line-height: 1.6;
}

.licenses-heading {
  margin: var(--dui-space-2) 0 0;
  font-size: var(--dui-text-md);
  font-weight: var(--dui-weight-semibold);
}

.licenses-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2);
}

.license-row {
  display: flex;
  align-items: center;
  gap: var(--dui-space-3);
  padding: var(--dui-space-2) var(--dui-space-3);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
  font-size: var(--dui-text-sm);
}

.lic-name {
  font-weight: var(--dui-weight-medium);
}

.lic-note {
  margin-right: auto;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
}
</style>
