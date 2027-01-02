<script setup lang="ts">
import { computed } from 'vue';
import {
  classifyUuidReference,
  enrichJournalHtml,
  parseCheckEnricher,
  parseDamageEnricher,
  parseTemplateEnricher,
  type ParsedCheckEnricher,
  type ParsedDamageEnricher,
  type ParsedTemplateEnricher,
} from '@delve/shared';
import { getIcon } from '../icons/registry';
import {
  useEnricherHandlers,
  useEnricherOrigin,
  type EnricherOrigin,
  type EnricherPost,
  type EnricherReader,
  type EnricherSource,
} from './enricherBus';
import { sanitizeHtml } from './sanitizeHtml';

const props = withDefaults(
  defineProps<{
    /** Raw HTML or plain text containing `@Check`, `@Damage`, `@Template`, `@UUID`, `@Localize`, or `[[/r ...]]`. */
    content: string;
    /** Reveals `<section class="secret">` blocks when true (GM). */
    isGm?: boolean;
    /** The text is the viewer's own: the DCs in it are no secret. */
    knowsDc?: boolean;
    /** The viewer owns the source document: `data-visibility="owner"` blocks stay visible. */
    viewerIsOwner?: boolean;
    /** Whose text it is, when the window that holds it does not know: an item on a sheet, a message. */
    origin?: EnricherOrigin;
    /** Already prepared local source for a read-only preview or a browser card (never serialized). */
    source?: EnricherSource;
    /** Rolls made when the text was posted; it refers to them with `[[#0]]`. */
    inlineRolls?: readonly Readonly<Record<string, unknown>>[];
    /** Renders inline `<span>` instead of block `<div>`. */
    inline?: boolean;
    /** Read-only compendium preview: check, damage, template, action, inline-roll and repost links stay passive. */
    preview?: boolean;
  }>(),
  {
    isGm: false,
    knowsDc: false,
    viewerIsOwner: false,
    origin: undefined,
    source: undefined,
    inlineRolls: undefined,
    inline: false,
    preview: false,
  },
);

const emit = defineEmits<{
  check: [check: ParsedCheckEnricher, ev: MouseEvent];
  damage: [damage: ParsedDamageEnricher, ev: MouseEvent];
  template: [template: ParsedTemplateEnricher, ev: MouseEvent];
  uuid: [uuid: string, label: string, ev: MouseEvent];
  inlineRoll: [formula: string, mode: string, ev: MouseEvent];
}>();

const bus = useEnricherHandlers();
const holder = useEnricherOrigin();

const origin = computed((): EnricherOrigin => ({ ...holder?.origin(), ...props.origin }));
const passive = computed(() => props.preview || holder?.isPreview?.() === true);

/** The icons of the links; the text itself cannot bring any drawing. */
const withIcons = (html: string): string =>
  html.replace(/<i class="delve-link-icon" data-icon="([\w-]+)"><\/i>/g, (_slot, name: string) => {
    const shapes = (getIcon(name) ?? []).map(([tag, attrs]) => {
      const list = Object.entries(attrs).map(([key, value]) => `${key}="${value}"`);
      return `<${tag} ${list.join(' ')}/>`;
    });
    return (
      '<svg class="delve-link-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      `stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes.join('')}</svg>`
    );
  });

const readerNow = (): EnricherReader => ({
  isGm: props.isGm,
  knowsDc: props.knowsDc || holder?.knowsDc() === true,
  viewerIsOwner: props.viewerIsOwner || holder?.viewerIsOwner?.() === true,
  origin: origin.value,
  ...(props.source ? { source: props.source } : {}),
});
const enrichedHtml = computed(() => {
  const src = props.content ?? '';
  if (!src) return '';
  const viewerIsOwner = props.viewerIsOwner || holder?.viewerIsOwner?.() === true;
  const reader = readerNow();
  const { html } = enrichJournalHtml(src, {
    isGm: props.isGm,
    viewerIsOwner,
    knowsDc: reader.knowsDc,
    passive: passive.value,
    inlineRolls: props.inlineRolls,
    localize: bus?.localize,
    damageTypeLabel: bus?.damageTypeLabel,
    checkLink: (params) => bus?.checkLink?.(params, reader) ?? null,
    damageLink: (params, label) => bus?.damageLink?.(params, label, reader) ?? null,
    areaLink: (params) => bus?.areaLink?.(params, reader) ?? null,
    fillFormula: (formula) => bus?.fillFormula?.(formula, reader.origin, reader.source) ?? formula,
    repostLabel: bus?.repostLabel?.(reader.origin) ?? undefined,
    actionLink: bus?.actionLink,
  });
  return withIcons(sanitizeHtml(html));
});

function onClick(ev: MouseEvent): void {
  const target = (ev.target as HTMLElement | null)?.closest<HTMLElement>(
    'button.delve-check-btn, button.delve-damage-btn, button.delve-template-btn, button.delve-inline-roll, button.delve-action-btn, button.delve-repost, a.delve-uuid-link',
  );
  if (!target) return;

  ev.preventDefault();
  ev.stopPropagation();

  if (target.classList.contains('delve-repost')) {
    if (passive.value) return;
    const group = target
      .closest('.delve-check-group')
      ?.querySelectorAll<HTMLElement>('.delve-repost');
    const posts = [...(group ?? [target])].map(({ dataset }): EnricherPost => ({
      text: dataset['text'] ?? '',
      name: dataset['name'] ?? '',
      hidden: dataset['hidden'] === 'true',
    }));
    bus?.onRepost?.(posts, origin.value);
  } else if (target.classList.contains('delve-check-btn')) {
    if (passive.value) return;
    const raw = target.dataset.check ?? '';
    const label = target.dataset.label || target.textContent || '';
    const source = origin.value;
    const text = (key: string): string | undefined =>
      typeof source[key] === 'string' ? (source[key] as string) : undefined;
    const parsed = parseCheckEnricher(raw, label, {
      journalEntryId: text('journalEntryId'),
      pageId: text('pageId'),
      actorId: text('actorId'),
      itemId: text('itemId'),
      sceneId: text('sceneId'),
      tokenId: text('tokenId'),
      messageId: text('messageId'),
    });
    if (target.dataset.dcHidden) parsed.dcHidden = true;
    emit('check', parsed, ev);
    bus?.onCheck?.(parsed, ev, origin.value);
  } else if (target.classList.contains('delve-damage-btn')) {
    if (passive.value) return;
    const raw = target.dataset.damage ?? '';
    const label = target.dataset.label || target.textContent || '';
    const parsed = parseDamageEnricher(raw, label);
    emit('damage', parsed, ev);
    bus?.onDamage?.(parsed, ev, origin.value);
  } else if (target.classList.contains('delve-template-btn')) {
    if (passive.value) return;
    const raw = target.dataset.template ?? '';
    const label = target.dataset.label || target.textContent || '';
    const parsed = parseTemplateEnricher(raw, label);
    emit('template', parsed, ev);
    bus?.onTemplate?.(parsed, ev, origin.value);
  } else if (target.classList.contains('delve-action-btn')) {
    if (passive.value) return;
    bus?.onAction?.(target.dataset.action ?? '', target.dataset.params ?? '', ev, origin.value);
  } else if (target.classList.contains('delve-inline-roll')) {
    if (passive.value) return;
    const formula = target.dataset.formula ?? '';
    const mode = target.dataset.mode ?? '/r';
    if (!formula) return;
    emit('inlineRoll', formula, mode, ev);
    bus?.onInlineRoll?.({ formula, mode, flavor: target.dataset.flavor ?? '' }, ev, origin.value);
  } else if (target.classList.contains('delve-uuid-link')) {
    const uuid = target.dataset.uuid ?? '';
    const label = target.dataset.label || target.textContent || uuid;
    if (!uuid) return;
    // One click of one link resolves one UUID: the screen bus wins over a component listener.
    if (bus?.onUuid) bus.onUuid(uuid, label, ev);
    else emit('uuid', uuid, label, ev);
  }
}

function parseTrailingNumber(label: string): number | null {
  const m = label.trim().match(/\s+(\d+)$/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function onDragStart(ev: DragEvent): void {
  if (!ev.dataTransfer) return;

  const damage = (ev.target as HTMLElement | null)?.closest<HTMLElement>(
    'button.delve-damage-btn[draggable]',
  );
  if (damage) {
    if (passive.value) return;
    const { params } = parseDamageEnricher(damage.dataset.damage ?? '');
    const item = bus?.damageLink?.(params, damage.dataset.label, readerNow())?.dragItem;
    if (!item) return;
    const payload = JSON.stringify({
      kind: 'Item',
      id: item.id,
      name: item.name,
      documentType: 'Item',
      rawDocument: item,
    });
    ev.dataTransfer.setData('application/x-delve-drag', payload);
    ev.dataTransfer.setData('text/plain', payload);
    ev.dataTransfer.effectAllowed = 'copy';
    return;
  }

  const refEl = (ev.target as HTMLElement | null)?.closest<HTMLElement>(
    '.delve-inline-ref[data-ref]',
  );
  if (refEl) {
    if (passive.value) return;
    const rawRef = refEl.dataset.ref ?? '';
    const label = refEl.dataset.label || refEl.textContent || rawRef;
    const [prefix, rest] = rawRef.includes(':') ? rawRef.split(':', 2) : ['condition', rawRef];
    const slug = (rest ?? rawRef).trim().toLowerCase().replace(/\s+/g, '-');
    const isCondition = prefix?.trim().toLowerCase() === 'condition';
    const payload = JSON.stringify({
      kind: isCondition ? 'Condition' : 'CompendiumEntry',
      id: slug || rawRef,
      slug,
      name: label.trim(),
      conditionValue: parseTrailingNumber(label),
      documentType: isCondition ? 'Condition' : 'Item',
    });
    ev.dataTransfer.setData('application/x-delve-drag', payload);
    ev.dataTransfer.setData('text/plain', payload);
    ev.dataTransfer.effectAllowed = 'copy';
    return;
  }

  const link = (ev.target as HTMLElement | null)?.closest<HTMLElement>('a.delve-uuid-link');
  if (!link) return;
  const uuid = link.dataset.uuid ?? '';
  const label = (link.dataset.label || link.textContent || uuid).trim();
  if (!uuid) return;
  // The payload is written synchronously from the untouched full UUID: resolution happens on drop.
  const ref = classifyUuidReference(uuid);
  const conditionValue = parseTrailingNumber(label);
  let payload: Record<string, unknown>;
  if (ref.kind === 'compendium') {
    payload = {
      kind: 'CompendiumUuid',
      uuid,
      name: label,
      ...(conditionValue !== null ? { conditionValue } : {}),
    };
  } else if (
    ref.kind === 'actor' ||
    ref.kind === 'item' ||
    ref.kind === 'journal' ||
    ref.kind === 'scene' ||
    ref.kind === 'macro'
  ) {
    const docKind =
      ref.kind === 'actor'
        ? 'Actor'
        : ref.kind === 'item'
          ? 'Item'
          : ref.kind === 'journal'
            ? 'JournalEntry'
            : ref.kind === 'scene'
              ? 'Scene'
              : 'Macro';
    payload = {
      kind: docKind,
      id: ref.id,
      uuid,
      name: label,
      documentType: docKind,
    };
  } else if (ref.kind === 'embedded-item') {
    payload = {
      kind: 'EmbeddedItem',
      id: ref.itemId,
      uuid,
      name: label,
      documentType: 'Item',
    };
  } else {
    const parts = uuid.split('.');
    const fallbackKind = parts[0] || 'Item';
    const fallbackId = parts[parts.length - 1] ?? uuid;
    payload = {
      kind: fallbackKind,
      id: fallbackId,
      uuid,
      slug: fallbackId.trim().toLowerCase().replace(/\s+/g, '-'),
      name: label,
      documentType: fallbackKind,
    };
  }
  const serialized = JSON.stringify(payload);
  ev.dataTransfer.setData('application/x-delve-drag', serialized);
  ev.dataTransfer.setData('text/plain', serialized);
  ev.dataTransfer.effectAllowed = 'copy';
}
</script>

<template>
  <!-- eslint-disable vue/no-v-html -- sanitized with sanitizeHtml -->
  <span
    v-if="inline"
    class="dui-enriched"
    :class="{ 'is-passive': passive }"
    :data-passive="passive ? 'true' : undefined"
    @click="onClick"
    @dragstart="onDragStart"
    v-html="enrichedHtml"
  />
  <div
    v-else
    class="dui-enriched"
    :class="{ 'is-passive': passive }"
    :data-passive="passive ? 'true' : undefined"
    @click="onClick"
    @dragstart="onDragStart"
    v-html="enrichedHtml"
  />
  <!-- eslint-enable vue/no-v-html -->
</template>

<style scoped>
.dui-enriched {
  line-height: 1.5;
  word-break: break-word;
}

.dui-enriched :deep(p) {
  margin: 0 0 0.45em;
}

.dui-enriched :deep(p:last-child) {
  margin-bottom: 0;
}

.dui-enriched :deep(.delve-rolled) {
  padding: 1px 6px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  cursor: help;
}

.dui-enriched :deep(.delve-check-btn),
.dui-enriched :deep(.delve-action-btn),
.dui-enriched :deep(.delve-damage-btn),
.dui-enriched :deep(.delve-template-btn),
.dui-enriched :deep(.delve-inline-roll),
.dui-enriched :deep(.delve-uuid-link) {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  margin: 0 1px;
  border-radius: var(--dui-radius-sm);
  font-size: 0.88em;
  font-weight: 600;
  line-height: 1.35;
  cursor: pointer;
  vertical-align: baseline;
  text-decoration: none;
  transition:
    border-color var(--dui-duration-fast) var(--dui-ease),
    background-color var(--dui-duration-fast) var(--dui-ease);
}

.dui-enriched :deep(.delve-link) {
  display: inline-flex;
  align-items: stretch;
  vertical-align: baseline;
}

.dui-enriched :deep(.delve-check-group) {
  display: block;
  line-height: 1.9;
}

.dui-enriched :deep(.delve-link > button:first-child) {
  margin-right: 0;
  border-top-right-radius: 0;
  border-bottom-right-radius: 0;
}

.dui-enriched :deep(.delve-repost) {
  display: inline-flex;
  align-items: center;
  margin-right: 1px;
  padding: 1px 4px;
  border: 1px solid var(--dui-border-brass-strong);
  border-left: 0;
  border-radius: 0 var(--dui-radius-sm) var(--dui-radius-sm) 0;
  background: transparent;
  color: var(--dui-text-secondary);
  font-size: 0.88em;
  cursor: pointer;
}

.dui-enriched :deep(.delve-repost:hover) {
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.dui-enriched :deep(.delve-link-icon) {
  flex: none;
  width: 1.1em;
  height: 1.1em;
}

.dui-enriched :deep(.delve-damage-btn.altered) {
  border-style: double;
  border-width: 3px;
  padding: 0 4px;
}

.dui-enriched :deep(.delve-check-btn),
.dui-enriched :deep(.delve-action-btn) {
  border: 1px solid var(--dui-border-brass-strong);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.dui-enriched :deep(.delve-check-btn:hover),
.dui-enriched :deep(.delve-action-btn:hover) {
  background: var(--dui-accent-soft-strong);
}

.dui-enriched :deep(.delve-damage-btn) {
  border: 1px solid var(--dui-danger);
  background: var(--dui-danger-soft);
  color: var(--dui-danger);
}

.dui-enriched :deep(.delve-damage-btn:hover) {
  background: var(--dui-danger);
  color: var(--dui-on-danger);
}

.dui-enriched :deep(.delve-template-btn) {
  border: 1px solid var(--dui-warning);
  background: var(--dui-warning-soft);
  color: var(--dui-warning);
}

.dui-enriched :deep(.delve-template-btn:hover) {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
}

.dui-enriched :deep(.delve-inline-roll) {
  border: 1px solid var(--dui-border-strong);
  background: var(--dui-raised);
  color: var(--dui-text);
  font-family: var(--dui-font-mono);
}

.dui-enriched :deep(.delve-inline-roll:hover) {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
}

.dui-enriched :deep(.delve-uuid-link) {
  border: 1px solid var(--dui-info);
  background: var(--dui-info-soft);
  color: var(--dui-info);
}

.dui-enriched :deep(.delve-uuid-link:hover) {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
}

.dui-enriched :deep(.delve-action-glyph) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0 5px;
  margin: 0 2px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border-brass-strong);
  background: var(--dui-crimson-soft);
  color: var(--dui-accent);
  font-size: 0.78em;
  font-weight: 700;
  line-height: 1.35;
}

.dui-enriched :deep(.delve-inline-trait) {
  display: inline-flex;
  align-items: center;
  padding: 0 5px;
  margin: 0 1px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-raised);
  color: var(--dui-text);
  font-size: 0.85em;
  font-weight: 600;
}

.dui-enriched :deep(.delve-inline-ref) {
  font-weight: 600;
  color: var(--dui-accent);
}

.dui-enriched.is-passive :deep(.delve-check-btn),
.dui-enriched.is-passive :deep(.delve-action-btn),
.dui-enriched.is-passive :deep(.delve-damage-btn),
.dui-enriched.is-passive :deep(.delve-template-btn),
.dui-enriched.is-passive :deep(.delve-inline-roll),
.dui-enriched.is-passive :deep(.delve-repost) {
  opacity: 0.6;
  filter: saturate(0.55);
  cursor: default;
}

.dui-enriched.is-passive :deep(.delve-check-btn:hover),
.dui-enriched.is-passive :deep(.delve-action-btn:hover),
.dui-enriched.is-passive :deep(.delve-damage-btn:hover),
.dui-enriched.is-passive :deep(.delve-template-btn:hover),
.dui-enriched.is-passive :deep(.delve-inline-roll:hover),
.dui-enriched.is-passive :deep(.delve-repost:hover) {
  border-color: inherit;
  background: inherit;
  color: inherit;
}

.dui-enriched :deep(section.secret) {
  margin: 0.5em 0;
  padding: 6px 10px;
  border-radius: var(--dui-radius-sm);
  border: 1px dashed var(--dui-border-brass);
  background: var(--dui-sunken);
  color: var(--dui-text-secondary);
}
</style>
