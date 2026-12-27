<script setup lang="ts">
import { computed } from 'vue';
import type { CompendiumUuidCandidate } from '@delve/sdk';
import { DuiButton, DuiDialog, DuiIcon, DuiIconButton, useI18n } from '@delve/ui';

const props = withDefaults(
  defineProps<{
    candidates: readonly CompendiumUuidCandidate[];
    resolveIcon?: (icon: string, category?: string) => string | null;
  }>(),
  { resolveIcon: undefined },
);

const emit = defineEmits<{
  pick: [candidate: CompendiumUuidCandidate];
  preview: [candidate: CompendiumUuidCandidate];
  close: [];
}>();

const { t, locale } = useI18n();

function primaryName(candidate: CompendiumUuidCandidate): string {
  const alt = candidate.altName?.trim();
  return locale.value === 'en' && alt ? alt : candidate.name;
}

function secondaryName(candidate: CompendiumUuidCandidate): string {
  const alt = candidate.altName?.trim();
  const primary = primaryName(candidate);
  const other = locale.value === 'en' && alt ? candidate.name : alt;
  const clean = other?.trim() ?? '';
  return clean && clean !== primary ? clean : '';
}

function documentTypeLabel(candidate: CompendiumUuidCandidate): string {
  return t(
    candidate.documentType === 'Actor'
      ? 'game.compendiumLink.documentTypeActor'
      : 'game.compendiumLink.documentTypeItem',
  );
}

function iconSrc(candidate: CompendiumUuidCandidate): string | null {
  if (!candidate.icon) return null;
  return props.resolveIcon?.(candidate.icon, candidate.category) || candidate.icon;
}

function candidateSignature(candidate: CompendiumUuidCandidate): string {
  return `${primaryName(candidate)}|${candidate.documentType}|${candidate.source ?? ''}`;
}

const duplicateSignatures = computed(() => {
  const counts = new Map<string, number>();
  for (const candidate of props.candidates) {
    const key = candidateSignature(candidate);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, count]) => count > 1).map(([key]) => key));
});

function showIdentifier(candidate: CompendiumUuidCandidate): boolean {
  return duplicateSignatures.value.has(candidateSignature(candidate));
}

function shortIdentifier(entryId: string): string {
  return entryId.length <= 8 ? entryId : `…${entryId.slice(-8)}`;
}
</script>

<template>
  <DuiDialog
    open
    size="sm"
    :title="t('game.compendiumLink.ambiguousTitle')"
    @close="emit('close')"
  >
    <div class="cucd" data-testid="compendium-uuid-choice">
      <p class="cucd-desc">
        {{
          candidates.length === 1
            ? t('game.compendiumLink.ambiguousConfirm')
            : t('game.compendiumLink.ambiguousDescription')
        }}
      </p>
      <ul class="cucd-list">
        <li v-for="candidate in candidates" :key="candidate.entryId" class="cucd-row">
          <button
            type="button"
            class="cucd-pick"
            data-testid="compendium-uuid-candidate"
            @click="emit('pick', candidate)"
          >
            <img
              v-if="iconSrc(candidate)"
              :src="iconSrc(candidate) ?? undefined"
              alt=""
              class="cucd-icon"
              loading="lazy"
            />
            <DuiIcon
              v-else
              :name="candidate.documentType === 'Actor' ? 'user' : 'book-open'"
              :size="18"
              class="cucd-icon"
            />
            <span class="cucd-text">
              <span class="cucd-name">{{ primaryName(candidate) }}</span>
              <span v-if="secondaryName(candidate)" class="cucd-alt">
                {{ secondaryName(candidate) }}
              </span>
              <span class="cucd-meta">
                <span class="cucd-type">{{ documentTypeLabel(candidate) }}</span>
                <span v-if="candidate.source" class="cucd-source">{{ candidate.source }}</span>
                <span v-if="typeof candidate.level === 'number'" class="cucd-level">
                  {{ t('game.compendiumLink.level', { level: candidate.level }) }}
                </span>
                <span
                  v-if="showIdentifier(candidate)"
                  class="cucd-id"
                  :title="candidate.entryId"
                >
                  {{
                    t('game.compendiumLink.identifier', {
                      id: shortIdentifier(candidate.entryId),
                    })
                  }}
                </span>
              </span>
            </span>
          </button>
          <DuiIconButton
            icon="book-open"
            size="sm"
            :label="t('game.compendiumLink.previewCandidate', { name: primaryName(candidate) })"
            data-testid="compendium-uuid-preview"
            @click.stop="emit('preview', candidate)"
          />
        </li>
      </ul>
    </div>
    <template #footer>
      <DuiButton variant="ghost" data-testid="compendium-uuid-cancel" @click="emit('close')">
        {{ t('ui.cancel') }}
      </DuiButton>
    </template>
  </DuiDialog>
</template>

<style scoped>
.cucd {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cucd-desc {
  margin: 0;
  color: var(--dui-text-secondary);
  font-size: 13px;
}
.cucd-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: min(50vh, 360px);
  margin: 0;
  padding: 0;
  overflow: auto;
  list-style: none;
}
.cucd-row {
  display: flex;
  align-items: center;
  gap: 4px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-md);
  background: var(--dui-raised);
}
.cucd-row:hover,
.cucd-row:focus-within {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}
.cucd-pick {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 8px 10px;
  border: 0;
  background: none;
  color: var(--dui-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.cucd-icon {
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: var(--dui-radius-sm);
  object-fit: contain;
}
.cucd-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.cucd-name {
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cucd-alt {
  overflow: hidden;
  color: var(--dui-text-secondary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cucd-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  color: var(--dui-text-muted);
  font-size: 11px;
}
.cucd-id {
  font-family: var(--dui-font-mono);
}
</style>
