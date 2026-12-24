<script setup lang="ts">
import { DuiIcon, listIcons, pushToast, useI18n } from '@delve/ui';
import GalleryBlock from '../GalleryBlock.vue';

const { t } = useI18n();

const TYPE = [
  { cls: 'dui-title-lg', key: 'titleLg', spec: '24 / 32 · 600' },
  { cls: 'dui-title-md', key: 'titleMd', spec: '18 / 26 · 600' },
  { cls: 'dui-title-sm', key: 'titleSm', spec: '16 / 24 · 600' },
  { cls: 'body', key: 'body', spec: '14 / 20 · 400' },
  { cls: 'dui-label', key: 'label', spec: '13 / 18 · 500' },
  { cls: 'dui-caption', key: 'caption', spec: '12 / 16 · 400' },
  { cls: 'dui-overline', key: 'overline', spec: '12 / 16 · 600' },
];

const GROUPS: { key: string; tokens: [string, string][] }[] = [
  {
    key: 'surfaces',
    tokens: [
      ['bg', '--dui-bg'],
      ['panel', '--dui-panel'],
      ['raised', '--dui-raised'],
      ['overlay', '--dui-overlay'],
      ['sunken', '--dui-sunken'],
    ],
  },
  {
    key: 'text',
    tokens: [
      ['text', '--dui-text'],
      ['secondary', '--dui-text-secondary'],
      ['muted', '--dui-text-muted'],
    ],
  },
  {
    key: 'accent',
    tokens: [
      ['accent', '--dui-accent'],
      ['accentHover', '--dui-accent-hover'],
      ['accentSoft', '--dui-accent-soft-strong'],
    ],
  },
  {
    key: 'semantic',
    tokens: [
      ['success', '--dui-success'],
      ['warning', '--dui-warning'],
      ['danger', '--dui-danger'],
      ['info', '--dui-info'],
    ],
  },
  {
    key: 'dispositions',
    tokens: [
      ['friendly', '--dui-disposition-friendly'],
      ['neutral', '--dui-disposition-neutral'],
      ['hostile', '--dui-disposition-hostile'],
      ['secret', '--dui-disposition-secret'],
    ],
  },
  {
    key: 'damage',
    tokens: [
      'physical',
      'fire',
      'cold',
      'electricity',
      'acid',
      'poison',
      'sonic',
      'force',
      'spirit',
      'mental',
      'vitality',
      'void',
      'bleed',
    ].map((k) => [k, `--dui-dmg-${k}`] as [string, string]),
  },
];

const ICONS = listIcons();
/** Font names are proper names: shown as is in every language. */
const DOC_FONTS = 'Cormorant Garamond · Literata';

async function copy(name: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(name);
  } catch {
    // clipboard blocked (insecure context): the toast still shows the name
  }
  pushToast({
    tone: 'success',
    title: t('gallery.foundations.copied'),
    message: name,
    timeout: 2500,
  });
}
</script>

<template>
  <div class="grid">
    <GalleryBlock :title="t('gallery.foundations.typography')" wide>
      <div v-for="row in TYPE" :key="row.key" class="type-row">
        <span class="spec dui-caption dui-tabular">{{ row.spec }}</span>
        <span :class="row.cls">{{ t(`gallery.foundations.type.${row.key}`) }}</span>
      </div>
      <div class="type-row doc">
        <span class="spec dui-caption dui-tabular">{{ DOC_FONTS }}</span>
        <div class="dui-doc">
          <h2 class="doc-h">{{ t('gallery.foundations.type.docHeading') }}</h2>
          <p class="doc-p">{{ t('gallery.foundations.type.docBody') }}</p>
        </div>
      </div>
    </GalleryBlock>

    <GalleryBlock :title="t('gallery.foundations.colors')" wide>
      <div v-for="g in GROUPS" :key="g.key" class="swatch-group">
        <span class="dui-label">{{ t(`gallery.foundations.groups.${g.key}`) }}</span>
        <div class="swatches">
          <div v-for="[name, token] in g.tokens" :key="token" class="swatch">
            <span class="chip" :style="{ background: `var(${token})` }" />
            <span class="swatch-name">{{ t(`gallery.foundations.colors_.${name}`) }}</span>
            <code class="dui-caption">{{ token }}</code>
          </div>
        </div>
      </div>
    </GalleryBlock>

    <GalleryBlock
      :title="t('gallery.foundations.icons')"
      :hint="t('gallery.foundations.iconsHint')"
      wide
    >
      <div class="icons">
        <button
          v-for="name in ICONS"
          :key="name"
          type="button"
          class="icon-cell"
          @click="copy(name)"
        >
          <DuiIcon :name="name" :size="22" />
          <span class="dui-caption">{{ name }}</span>
        </button>
      </div>
    </GalleryBlock>
  </div>
</template>

<style scoped>
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(20rem, 1fr));
  gap: var(--dui-space-4);
}
.type-row {
  display: grid;
  grid-template-columns: 11rem 1fr;
  align-items: baseline;
  gap: var(--dui-space-4);
  padding-bottom: var(--dui-space-3);
  border-bottom: 1px solid var(--dui-divider);
}
.type-row:last-child {
  border-bottom: 0;
}
.doc-h {
  margin: 0 0 var(--dui-space-2) !important;
}
.doc-p {
  margin: 0;
  max-width: 60ch;
}
.swatch-group {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2);
}
.swatches {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(10.5rem, 1fr));
  gap: var(--dui-space-2);
}
.swatch {
  display: grid;
  grid-template-columns: 2.25rem 1fr;
  grid-template-rows: auto auto;
  column-gap: var(--dui-space-2);
  align-items: center;
}
.chip {
  grid-row: span 2;
  width: 2.25rem;
  height: 2.25rem;
  border-radius: var(--dui-radius-md);
  box-shadow: inset 0 0 0 1px var(--dui-border);
}
.swatch-name {
  font-size: var(--dui-text-sm);
}
.swatch code {
  font-family: var(--dui-font-mono);
  overflow: hidden;
  text-overflow: ellipsis;
}
.icons {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(7.5rem, 1fr));
  gap: var(--dui-space-1);
}
.icon-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--dui-space-2);
  padding: var(--dui-space-3) var(--dui-space-1);
  border: 1px solid transparent;
  border-radius: var(--dui-radius-md);
  background: transparent;
  color: var(--dui-text);
  cursor: pointer;
}
.icon-cell:hover {
  background: var(--dui-hover);
  border-color: var(--dui-border);
}
.icon-cell span {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
