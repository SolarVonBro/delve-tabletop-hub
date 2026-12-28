<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiButton,
  DuiIcon,
  DuiIconButton,
  DuiPopover,
  DuiSelect,
  DuiTextField,
  confirmDialog,
  pushToast,
  useI18n,
} from '@delve/ui';
import { itemOptions, sourceIdOf } from '../../effects/index.js';
import {
  PF2E_RULE_KEYS,
  PF2E_RULE_SCHEMAS,
  isSameRule,
  type RawRule,
} from '../../rules/elements/index.js';
import { slugifyPf2e } from '../../constants/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eInfo from './physical/Pf2eInfo.vue';
import Pf2eRuleCard from './rules/Pf2eRuleCard.vue';
import Pf2eRuleEditor from './rules/Pf2eRuleEditor.vue';

/** The rule elements of an item (`rules-panel.hbs`). */
const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
  item: ItemDocument;
  rules: readonly RawRule[];
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'update-rules': [rules: RawRule[]];
  'update-slug': [slug: string];
}>();
const { t } = useI18n();

// Identifiers
const uuid = computed(() => {
  const { parentActorId } = props.ctx;
  return `${parentActorId ? `Actor.${parentActorId}.` : ''}Item.${props.item.id}`;
});
const sourceId = computed(() => sourceIdOf(props.item) || '');
const slug = computed(() => {
  const own = (props.item.system as { slug?: unknown }).slug;
  return typeof own === 'string' ? own : '';
});
const slugDraft = ref(slug.value);
watch(slug, (value) => (slugDraft.value = value));
function setSlug(typed: string): void {
  const next = typed.trim() && slugifyPf2e(typed);
  slugDraft.value = next;
  if (next !== slug.value) emit('update-slug', next);
}
async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    pushToast({ tone: 'success', title: t('pf2e.rules.copied', { text }) });
  } catch {
    pushToast({ tone: 'danger', title: t('pf2e.rules.notCopied') });
  }
}
const identifiers = computed(() => [
  { id: 'uuid', label: t('pf2e.rules.uuid'), hint: t('pf2e.rules.hints.uuid'), value: uuid.value },
  ...(sourceId.value
    ? [
        {
          id: 'source',
          label: t('pf2e.rules.sourceId'),
          hint: t('pf2e.rules.hints.sourceId'),
          value: sourceId.value,
        },
      ]
    : []),
]);
const optionsOpen = ref(false);
/** Options without a value of their own come first. */
const rollOptions = computed(() => {
  const all = [...itemOptions(props.ctx.getDocument() ?? props.item)].sort();
  const isPlain = (option: string): boolean => !option.replace(/^item:/, '').includes(':');
  return [...all.filter(isPlain), ...all.filter((option) => !isPlain(option))];
});

// Rules. Each card keeps a key of its own, so that its open tab stays when the rules change places
let made = 0;
const keys = ref(props.rules.map(() => made++));
let known: readonly RawRule[] = props.rules;
watch(
  () => props.rules,
  (rules) => {
    if (keys.value.length !== rules.length) {
      // Changed from outside: the rules that are still there keep their cards
      const left = known.map((rule, i) => ({ rule, key: keys.value[i] }));
      keys.value = rules.map((rule) => {
        const at = left.findIndex((it) => it.key !== undefined && isSameRule(it.rule, rule));
        return (at >= 0 ? left.splice(at, 1)[0]!.key : undefined) ?? made++;
      });
    }
    known = rules;
  },
);
function setRules(rules: RawRule[], nextKeys: number[]): void {
  keys.value = nextKeys;
  emit('update-rules', rules);
}
const update = (index: number, rule: RawRule): void =>
  setRules(
    props.rules.map((it, i) => (i === index ? rule : it)),
    keys.value,
  );
/** Shift does it without the question. */
async function remove(ev: MouseEvent, index: number): Promise<void> {
  const key = keys.value[index];
  const kind = String(props.rules[index]?.key ?? '');
  const sure =
    ev.shiftKey ||
    (await confirmDialog({
      title: t('pf2e.rules.remove'),
      message: t('pf2e.rules.removeText', {
        name: PF2E_RULE_SCHEMAS[kind]?.name[props.locale] ?? t('pf2e.rules.unrecognized'),
      }),
      confirmLabel: t('pf2e.common.delete'),
      danger: true,
    }));
  const at = keys.value.findIndex((it) => it === key);
  if (!sure || at < 0) return;
  setRules(
    props.rules.filter((_, i) => i !== at),
    keys.value.filter((_, i) => i !== at),
  );
}

const kinds = computed(() =>
  PF2E_RULE_KEYS.map((value) => ({
    value,
    label: PF2E_RULE_SCHEMAS[value]!.name[props.locale],
  })).sort((a, b) => a.label.localeCompare(b.label, props.locale)),
);
const chosen = ref<string | null>(null);
const kind = computed(() => chosen.value ?? kinds.value[0]!.value);
const add = (): void => setRules([...props.rules, { key: kind.value }], [...keys.value, made++]);

// Order
const list = ref<HTMLElement | null>(null);
const dragged = ref<number | null>(null);
/** The place between the cards where the rule would be put. */
const place = ref<number | null>(null);
function move(from: number, to: number): void {
  if (to < 0 || to >= props.rules.length || to === from) return;
  const moved = <T,>(all: readonly T[]): T[] => {
    const next = [...all];
    next.splice(to, 0, ...next.splice(from, 1));
    return next;
  };
  setRules(moved(props.rules), moved(keys.value));
}
async function moveBy(index: number, by: -1 | 1): Promise<void> {
  move(index, index + by);
  await nextTick();
  list.value?.querySelectorAll<HTMLElement>('.handle')[index + by]?.focus();
}
function grab(ev: DragEvent, index: number): void {
  dragged.value = index;
  const card = (ev.target as HTMLElement).closest('[data-testid="rule-card"]');
  if (!ev.dataTransfer) return;
  ev.dataTransfer.effectAllowed = 'move';
  ev.dataTransfer.setData('text/plain', '');
  if (card) ev.dataTransfer.setDragImage(card, 12, 12);
}
function dragOver(ev: DragEvent, index: number): void {
  if (dragged.value === null) return;
  ev.preventDefault();
  ev.stopPropagation();
  const box = (ev.currentTarget as HTMLElement).getBoundingClientRect();
  place.value = index + (ev.clientY > box.top + box.height / 2 ? 1 : 0);
}
function dropRule(ev: DragEvent): void {
  if (dragged.value === null) return;
  ev.preventDefault();
  ev.stopPropagation();
  const [from, to] = [dragged.value, place.value ?? dragged.value];
  endDrag();
  move(from, to > from ? to - 1 : to);
}
/** Only a rule is dropped between the rules: what else is dragged belongs to the sheet. */
const sorting = computed(() => (dragged.value === null ? {} : { drop: dropRule }));
function endDrag(): void {
  dragged.value = null;
  place.value = null;
}

// Editor
const editedKey = ref<number | null>(null);
const edited = computed(() => {
  const index = keys.value.findIndex((key) => key === editedKey.value);
  const rule = props.rules[index];
  return editedKey.value !== null && rule ? { index, rule } : null;
});
const root = ref<HTMLElement | null>(null);
let scrolled = 0;
const scroller = (): Element | null => {
  for (let el = root.value?.parentElement ?? null; el; el = el.parentElement) {
    if (el.scrollTop > 0 || /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  }
  return null;
};
function openEditor(index: number): void {
  scrolled = scroller()?.scrollTop ?? 0;
  editedKey.value = keys.value[index] ?? null;
}
async function closeEditor(): Promise<void> {
  editedKey.value = null;
  await nextTick();
  scroller()?.scrollTo?.({ top: scrolled });
}
function applyEdited(rule: RawRule): void {
  if (edited.value) update(edited.value.index, rule);
  void closeEditor();
}
</script>

<template>
  <div ref="root" class="rules">
    <Pf2eRuleEditor v-if="edited" :rule="edited.rule" @apply="applyEdited" @close="closeEditor" />
    <template v-else>
      <div class="pf2e-card ids">
        <div v-for="it in identifiers" :key="it.id" class="line">
          <span class="name">{{ it.label }} <Pf2eInfo :text="it.hint" /></span>
          <DuiTextField
            :model-value="it.value"
            :aria-label="it.label"
            readonly
            size="sm"
            class="grow"
            :data-testid="`rules-${it.id}`"
          />
          <DuiIconButton
            icon="copy"
            size="sm"
            :label="t('pf2e.rules.copy')"
            @click="copy(it.value)"
          />
        </div>
        <div class="line">
          <span class="name">
            {{ t('pf2e.rules.slug') }} <Pf2eInfo :text="t('pf2e.rules.hints.slug')" />
          </span>
          <DuiTextField
            v-model="slugDraft"
            :aria-label="t('pf2e.rules.slug')"
            :disabled="!ctx.editable"
            size="sm"
            class="grow"
            data-testid="rules-slug"
            @change="setSlug(slugDraft)"
          />
          <DuiIconButton
            v-if="ctx.editable"
            icon="refresh-cw"
            size="sm"
            :label="t('pf2e.rules.regenerateSlug')"
            data-testid="rules-new-slug"
            @click="setSlug(item.name)"
          />
        </div>
        <DuiPopover
          v-model:open="optionsOpen"
          placement="right-start"
          :label="t('pf2e.rules.viewOptions')"
        >
          <template #trigger>
            <button
              type="button"
              class="options"
              :aria-expanded="optionsOpen"
              data-testid="rules-options"
              @click="optionsOpen = !optionsOpen"
            >
              {{ t('pf2e.rules.viewOptions') }}
              <DuiIcon name="info" :size="14" />
            </button>
          </template>
          <div class="option-list">
            <p class="pf2e-muted">{{ t('pf2e.rules.hints.rollOptions') }}</p>
            <ul>
              <li v-for="option in rollOptions" :key="option">{{ option }}</li>
            </ul>
          </div>
        </DuiPopover>
      </div>

      <div ref="list" class="list" @dragend="endDrag" v-on="sorting">
        <Pf2eRuleCard
          v-for="(rule, index) in rules"
          :key="keys[index]"
          :ctx="ctx"
          :item="item"
          :rule="rule"
          :locale="locale"
          :class="{
            before: place === index,
            after: place === index + 1 && index === rules.length - 1,
            dragged: dragged === index,
          }"
          @dragover="dragOver($event, index)"
          @grab="grab($event, index)"
          @move="moveBy(index, $event)"
          @update="update(index, $event)"
          @edit="openEditor(index)"
          @remove="remove($event, index)"
        />
      </div>

      <div v-if="ctx.editable" class="line">
        <DuiSelect
          :model-value="kind"
          :options="kinds"
          :aria-label="t('pf2e.rules.kind')"
          size="sm"
          class="grow"
          data-testid="rules-kind"
          @update:model-value="chosen = $event"
        />
        <DuiButton icon="plus" size="sm" data-testid="rules-add" @click="add">
          {{ t('pf2e.rules.add') }}
        </DuiButton>
      </div>
    </template>
  </div>
</template>

<style scoped>
.rules {
  display: grid;
  gap: 10px;
  padding-top: 8px;
}

.ids {
  gap: 6px;
}

.line {
  display: flex;
  align-items: center;
  gap: 8px;
}

.name {
  display: inline-flex;
  flex: 0 0 7rem;
  align-items: center;
  gap: 6px;
  color: var(--dui-text-secondary);
  font-size: var(--dui-text-sm);
}

.grow {
  flex: 1;
  min-width: 0;
}

.options {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 6px;
  padding: 2px 0;
  border: 0;
  background: none;
  color: var(--dui-accent);
  font-size: var(--dui-text-sm);
  cursor: pointer;
}

.option-list {
  max-width: 22rem;
  max-height: 24rem;
  padding: 10px 12px;
  overflow: auto;
  font-size: var(--dui-text-sm);
}

.option-list p {
  margin: 0 0 6px;
}

.option-list ul {
  margin: 0;
  padding: 0;
  font-family: var(--dui-font-mono);
  font-size: var(--dui-text-xs);
  list-style: none;
}

.list {
  display: grid;
  gap: 10px;
}

.dragged {
  opacity: 0.5;
}

.before {
  box-shadow: 0 -3px 0 0 var(--dui-accent);
}

.after {
  box-shadow: 0 3px 0 0 var(--dui-accent);
}
</style>
