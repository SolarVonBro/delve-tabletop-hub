<script setup lang="ts">
import { DuiIcon } from '@delve/ui';
import { computed, ref, watch } from 'vue';
import type {
  RuleBuilderConfig,
  RuleBuilderFieldSpec,
  RuleBuilderKeySpec,
  RuleBuilderTemplateSpec,
} from '@delve/sdk';

/**
 * System-agnostic Visual Rule Elements / Automation Constructor Modal:
 * - Driven dynamically by `RuleBuilderConfig` registered via `@delve/sdk` (`GameSystemPlugin`).
 * - Falls back to clean generic automation presets if no game system is active yet.
 * - Supports 1-click templates, click-based visual fields, live bidirectional JSON editor,
 *   validation, and an active rules list for the selected token/effect.
 */

const FALLBACK_CONFIG: RuleBuilderConfig = {
  systemId: 'generic',
  titleRu: 'Визуальный конструктор правил автоматизации (SDK)',
  keys: [
    {
      key: 'FlatModifier',
      category: 'modifiers',
      labelRu: 'Плоский модификатор',
      labelEn: 'Flat Modifier',
      descriptionRu: 'Добавляет бонус или штраф выбранного типа к указанному селектору.',
      fields: [
        {
          name: 'selector',
          labelRu: 'Селектор',
          labelEn: 'Selector',
          type: 'select',
          default: 'attack-roll',
          options: [
            { value: 'all', labelRu: 'Все проверки и КС (all)', labelEn: 'All' },
            { value: 'attack-roll', labelRu: 'Атака (attack-roll)', labelEn: 'Attack' },
            { value: 'ac', labelRu: 'Класс Брони (ac)', labelEn: 'AC' },
            { value: 'saving-throw', labelRu: 'Спасброски (saving-throw)', labelEn: 'Saves' },
            { value: 'skill-check', labelRu: 'Навыки (skill-check)', labelEn: 'Skills' },
          ],
        },
        {
          name: 'type',
          labelRu: 'Тип модификатора',
          labelEn: 'Type',
          type: 'select',
          default: 'status',
          options: [
            { value: 'status', labelRu: 'Статус (status)', labelEn: 'Status' },
            { value: 'circumstance', labelRu: 'Обстоятельства', labelEn: 'Circumstance' },
            { value: 'item', labelRu: 'Предмет (item)', labelEn: 'Item' },
            { value: 'untyped', labelRu: 'Без типа', labelEn: 'Untyped' },
          ],
        },
        { name: 'value', labelRu: 'Значение', labelEn: 'Value', type: 'number', default: 1 },
        { name: 'label', labelRu: 'Название', labelEn: 'Label', type: 'text', default: 'Бафф' },
        {
          name: 'predicate',
          labelRu: 'Предикат (через запятую)',
          labelEn: 'Predicate',
          type: 'string-list',
          default: [],
        },
      ],
    },
    {
      key: 'Aura',
      category: 'auras',
      labelRu: 'Радиусная аура',
      labelEn: 'Aura',
      descriptionRu: 'Создаёт визуальную и механическую ауру вокруг токена с эффектами при входе.',
      fields: [
        {
          name: 'label',
          labelRu: 'Название ауры',
          labelEn: 'Aura Name',
          type: 'text',
          default: 'Аура страха',
        },
        {
          name: 'radius',
          labelRu: 'Радиус (фт)',
          labelEn: 'Radius (ft)',
          type: 'number',
          default: 15,
        },
        {
          name: 'traits',
          labelRu: 'Трейты',
          labelEn: 'Traits',
          type: 'string-list',
          default: ['aura', 'fear'],
        },
        {
          name: 'effects',
          labelRu: 'Эффекты и спасброски (JSON)',
          labelEn: 'Effects',
          type: 'json',
          default: [],
        },
      ],
    },
    {
      key: 'Resistance',
      category: 'defense',
      labelRu: 'Сопротивление урону',
      labelEn: 'Resistance',
      descriptionRu: 'Снижает входящий урон выбранного типа.',
      fields: [
        {
          name: 'type',
          labelRu: 'Тип урона',
          labelEn: 'Damage Type',
          type: 'text',
          default: 'fire',
        },
        { name: 'value', labelRu: 'Значение', labelEn: 'Value', type: 'number', default: 5 },
        {
          name: 'exceptions',
          labelRu: 'Исключения',
          labelEn: 'Exceptions',
          type: 'string-list',
          default: [],
        },
      ],
    },
    {
      key: 'RollOption',
      category: 'auras',
      labelRu: 'Переключаемая стойка / опция',
      labelEn: 'Roll Option Toggle',
      descriptionRu: 'Добавляет переключатель опции броска для активации предикатов.',
      fields: [
        { name: 'domain', labelRu: 'Домен', labelEn: 'Domain', type: 'text', default: 'all' },
        {
          name: 'option',
          labelRu: 'Ключ опции',
          labelEn: 'Option Key',
          type: 'text',
          default: 'self:stance:active',
        },
        {
          name: 'label',
          labelRu: 'Название',
          labelEn: 'Label',
          type: 'text',
          default: 'Боевая стойка',
        },
        {
          name: 'toggleable',
          labelRu: 'Переключаемый',
          labelEn: 'Toggleable',
          type: 'boolean',
          default: true,
        },
        {
          name: 'value',
          labelRu: 'Включено по умолчанию',
          labelEn: 'Default On',
          type: 'boolean',
          default: false,
        },
      ],
    },
  ],
  templates: [
    {
      id: 'generic-fear-aura',
      labelRu: 'Аура страха 15 фт (Воля КС 20)',
      labelEn: 'Fear Aura 15 ft',
      descriptionRu: 'Враги при входе проходят Волю КС 20 или получают Испуг 1/2.',
      category: 'auras',
      rule: {
        key: 'Aura',
        slug: 'aura-of-fear',
        label: 'Аура страха',
        radius: 15,
        traits: ['aura', 'fear'],
        effects: [
          {
            slug: 'frightened',
            affects: 'enemies',
            events: ['enter'],
            save: {
              saveType: 'will',
              dc: 20,
              onFailure: { slug: 'frightened', value: 1 },
              onCriticalFailure: { slug: 'frightened', value: 2 },
              immunityOnSuccess: true,
            },
          },
        ],
      },
    },
    {
      id: 'generic-status-buff',
      labelRu: 'Бонус статуса +1 к атаке',
      labelEn: '+1 Status Bonus to Attack',
      descriptionRu: 'Бонус статуса +1 ко всем броскам атаки.',
      category: 'modifiers',
      rule: {
        key: 'FlatModifier',
        slug: 'status-attack-1',
        label: 'Благословение',
        selector: 'attack-roll',
        type: 'status',
        value: 1,
      },
    },
    {
      id: 'generic-fire-res',
      labelRu: 'Сопротивление огню 5',
      labelEn: 'Fire Resistance 5',
      descriptionRu: 'Снижает входящий урон огнём на 5.',
      category: 'defense',
      rule: { key: 'Resistance', type: 'fire', value: 5 },
    },
  ],
};

const props = defineProps<{
  open: boolean;
  config: RuleBuilderConfig | null;
  targetName: string;
  rules: Record<string, unknown>[];
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'addRule', rule: Record<string, unknown>): void;
  (e: 'removeRule', index: number): void;
}>();

const effectiveConfig = computed<RuleBuilderConfig>(() => props.config ?? FALLBACK_CONFIG);
const keySearch = ref('');
const selectedKey = ref<string>('FlatModifier');
const editorTab = ref<'visual' | 'json'>('visual');
const formValues = ref<Record<string, unknown>>({});
const jsonDraft = ref('');
const validationError = ref('');

const filteredKeys = computed<readonly RuleBuilderKeySpec[]>(() => {
  const q = keySearch.value.trim().toLowerCase();
  if (!q) return effectiveConfig.value.keys;
  return effectiveConfig.value.keys.filter(
    (k) =>
      k.key.toLowerCase().includes(q) ||
      k.labelRu.toLowerCase().includes(q) ||
      k.labelEn.toLowerCase().includes(q),
  );
});

const activeKeySpec = computed<RuleBuilderKeySpec | undefined>(() => {
  return (
    effectiveConfig.value.keys.find((k) => k.key === selectedKey.value) ??
    effectiveConfig.value.keys[0]
  );
});

function buildDefaultObjectForKey(spec: RuleBuilderKeySpec): Record<string, unknown> {
  const obj: Record<string, unknown> = { key: spec.key };
  for (const field of spec.fields) {
    if (field.default !== undefined) {
      obj[field.name] = structuredClone(field.default);
    }
  }
  return obj;
}

function loadObjectIntoEditor(obj: Record<string, unknown>): void {
  const key =
    typeof obj.key === 'string' ? obj.key : (effectiveConfig.value.keys[0]?.key ?? 'FlatModifier');
  selectedKey.value = key;
  formValues.value = structuredClone(obj);
  jsonDraft.value = JSON.stringify(obj, null, 2);
  validationError.value = '';
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen && activeKeySpec.value) {
      loadObjectIntoEditor(buildDefaultObjectForKey(activeKeySpec.value));
    }
  },
  { immediate: true },
);

function selectKey(spec: RuleBuilderKeySpec): void {
  loadObjectIntoEditor(buildDefaultObjectForKey(spec));
}

function applyTemplate(tpl: RuleBuilderTemplateSpec): void {
  loadObjectIntoEditor(structuredClone(tpl.rule));
}

function syncFormToJson(): void {
  jsonDraft.value = JSON.stringify(formValues.value, null, 2);
  validateDraft(formValues.value);
}

function updateFieldValue(field: RuleBuilderFieldSpec, rawValue: unknown): void {
  const next = { ...formValues.value };
  if (field.type === 'number') {
    const n = Number(rawValue);
    next[field.name] = Number.isFinite(n) ? n : 0;
  } else if (field.type === 'boolean') {
    next[field.name] = Boolean(rawValue);
  } else if (field.type === 'string-list') {
    next[field.name] = String(rawValue)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  } else if (field.type === 'json') {
    try {
      next[field.name] = JSON.parse(String(rawValue));
      validationError.value = '';
    } catch {
      validationError.value = `Поле «${field.labelRu}»: некорректный JSON.`;
      return;
    }
  } else {
    next[field.name] = String(rawValue);
  }
  formValues.value = next;
  syncFormToJson();
}

function getFieldDisplayValue(field: RuleBuilderFieldSpec): string {
  const val = formValues.value[field.name];
  if (field.type === 'string-list') {
    return Array.isArray(val) ? val.join(', ') : '';
  }
  if (field.type === 'json') {
    return JSON.stringify(val ?? field.default ?? {}, null, 2);
  }
  return val !== undefined && val !== null ? String(val) : '';
}

function onJsonInput(text: string): void {
  jsonDraft.value = text;
  try {
    const parsed = JSON.parse(text) as unknown;
    const valid = validateDraft(parsed);
    if (valid && parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const rec = parsed as Record<string, unknown>;
      formValues.value = rec;
      if (typeof rec.key === 'string') selectedKey.value = rec.key;
    }
  } catch (err) {
    validationError.value = err instanceof Error ? `Ошибка JSON: ${err.message}` : 'Ошибка JSON';
  }
}

function validateDraft(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    validationError.value = 'Правило должно быть JSON-объектом с полем "key".';
    return false;
  }
  if (effectiveConfig.value.validateRule) {
    const res = effectiveConfig.value.validateRule(raw);
    if (!res.ok) {
      validationError.value = res.error ?? 'Ошибка валидации правила.';
      return false;
    }
  } else if (typeof (raw as Record<string, unknown>).key !== 'string') {
    validationError.value = 'Укажите строковое поле "key".';
    return false;
  }
  validationError.value = '';
  return true;
}

function handleAddRule(): void {
  try {
    const parsed = JSON.parse(jsonDraft.value) as unknown;
    if (!validateDraft(parsed)) return;
    emit('addRule', parsed as Record<string, unknown>);
  } catch (err) {
    validationError.value = err instanceof Error ? err.message : 'Некорректный JSON.';
  }
}
</script>

<template>
  <div v-if="open" class="rb-backdrop" @click.self="emit('close')">
    <div
      class="rb-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Конструктор правил автоматизации"
    >
      <header class="rb-header">
        <div>
          <h2>{{ effectiveConfig.titleRu || 'Конструктор правил автоматизации' }}</h2>
          <p class="rb-sub">
            Цель: <strong>{{ targetName }}</strong> · Доступно ключей:
            {{ effectiveConfig.keys.length }} · Визуальная настройка и live JSON
          </p>
        </div>
        <button class="rb-close" aria-label="Закрыть" @click="emit('close')">
          <DuiIcon name="x" :size="18" />
        </button>
      </header>

      <div class="rb-body">
        <!-- LEFT COLUMN: 1-CLICK TEMPLATES & KEY PICKER -->
        <aside class="rb-sidebar">
          <div class="rb-section-title">Быстрые шаблоны (1 клик)</div>
          <div class="rb-templates">
            <button
              v-for="tpl in effectiveConfig.templates"
              :key="tpl.id"
              class="rb-tpl-btn"
              :title="tpl.descriptionRu"
              @click="applyTemplate(tpl)"
            >
              <span class="rb-tpl-name">{{ tpl.labelRu }}</span>
              <span class="rb-tpl-desc">{{ tpl.descriptionRu }}</span>
            </button>
          </div>

          <div class="rb-section-title">Все ключи ({{ effectiveConfig.keys.length }})</div>
          <input
            v-model="keySearch"
            type="search"
            class="rb-input"
            placeholder="Поиск ключа (Aura, FlatModifier...)"
          />
          <div class="rb-key-list">
            <button
              v-for="k in filteredKeys"
              :key="k.key"
              class="rb-key-btn"
              :class="{ active: selectedKey === k.key }"
              @click="selectKey(k)"
            >
              <code>{{ k.key }}</code>
              <span>{{ k.labelRu }}</span>
            </button>
          </div>
        </aside>

        <!-- RIGHT COLUMN: VISUAL FORM + LIVE JSON + ACTIVE LIST -->
        <main class="rb-main">
          <div class="rb-tabs">
            <button
              class="rb-tab"
              :class="{ active: editorTab === 'visual' }"
              @click="editorTab = 'visual'"
            >
              Визуальный конструктор
            </button>
            <button
              class="rb-tab"
              :class="{ active: editorTab === 'json' }"
              @click="editorTab = 'json'"
            >
              JSON (Foundry-совместимый)
            </button>
          </div>

          <div v-if="activeKeySpec" class="rb-key-banner">
            <strong>{{ activeKeySpec.labelRu }}</strong>
            <code>{{ activeKeySpec.key }}</code>
            <p>{{ activeKeySpec.descriptionRu }}</p>
          </div>

          <div v-if="validationError" class="rb-error">{{ validationError }}</div>

          <!-- VISUAL FORM -->
          <div v-if="editorTab === 'visual' && activeKeySpec" class="rb-form">
            <label v-for="field in activeKeySpec.fields" :key="field.name" class="rb-field">
              <span class="rb-field-label">{{ field.labelRu }}</span>

              <select
                v-if="field.type === 'select'"
                class="rb-input"
                :value="getFieldDisplayValue(field)"
                @change="updateFieldValue(field, ($event.target as HTMLSelectElement).value)"
              >
                <option v-for="opt in field.options ?? []" :key="opt.value" :value="opt.value">
                  {{ opt.labelRu }}
                </option>
              </select>

              <input
                v-else-if="field.type === 'boolean'"
                type="checkbox"
                :checked="Boolean(formValues[field.name])"
                @change="updateFieldValue(field, ($event.target as HTMLInputElement).checked)"
              />

              <input
                v-else-if="field.type === 'number'"
                type="number"
                class="rb-input"
                :value="getFieldDisplayValue(field)"
                @input="updateFieldValue(field, ($event.target as HTMLInputElement).value)"
              />

              <textarea
                v-else-if="field.type === 'json'"
                rows="3"
                class="rb-input rb-mono"
                :value="getFieldDisplayValue(field)"
                @change="updateFieldValue(field, ($event.target as HTMLTextAreaElement).value)"
              />

              <input
                v-else
                type="text"
                class="rb-input"
                :placeholder="field.placeholder ?? ''"
                :value="getFieldDisplayValue(field)"
                @input="updateFieldValue(field, ($event.target as HTMLInputElement).value)"
              />
            </label>
          </div>

          <!-- LIVE JSON EDITOR -->
          <div v-else class="rb-json-wrap">
            <textarea
              class="rb-json-area"
              :value="jsonDraft"
              spellcheck="false"
              @input="onJsonInput(($event.target as HTMLTextAreaElement).value)"
            />
          </div>

          <div class="rb-actions">
            <button
              class="rb-btn primary"
              :disabled="Boolean(validationError)"
              @click="handleAddRule"
            >
              + Добавить правило на «{{ targetName }}»
            </button>
          </div>

          <!-- ATTACHED RULES LIST -->
          <section class="rb-attached">
            <div class="rb-section-title">Активные правила ({{ rules.length }})</div>
            <div v-if="rules.length === 0" class="rb-empty">
              Пока нет добавленных правил. Выберите шаблон слева или настройте правило выше.
            </div>
            <ul v-else class="rb-rule-list">
              <li v-for="(r, idx) in rules" :key="idx" class="rb-rule-item">
                <code>{{ String(r.key ?? 'Rule') }}</code>
                <span class="rb-rule-preview">{{ JSON.stringify(r) }}</span>
                <button class="rb-btn small danger" @click="emit('removeRule', idx)">
                  <DuiIcon name="x" :size="14" />
                </button>
              </li>
            </ul>
          </section>
        </main>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rb-backdrop {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: rgba(10, 10, 12, 0.72);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
.rb-modal {
  width: min(980px, 96vw);
  max-height: 90vh;
  background: var(--delve-surface, #1c1c1e);
  color: var(--delve-text, #e6e4e0);
  border: 1px solid rgba(201, 176, 122, 0.35);
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.55);
}
.rb-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  background: var(--delve-surface-2, #242427);
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}
.rb-header h2 {
  margin: 0;
  font-size: 1rem;
  color: var(--delve-brass, #c9b07a);
}
.rb-sub {
  margin: 2px 0 0;
  font-size: 0.78rem;
  opacity: 0.78;
}
.rb-close {
  background: transparent;
  border: none;
  color: inherit;
  font-size: 1.1rem;
  cursor: pointer;
}
.rb-body {
  display: grid;
  grid-template-columns: 290px 1fr;
  min-height: 0;
  flex: 1;
  overflow: hidden;
}
.rb-sidebar {
  border-right: 1px solid rgba(255, 255, 255, 0.08);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
}
.rb-section-title {
  font-size: 0.75rem;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--delve-brass, #c9b07a);
  font-weight: 600;
}
.rb-templates {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.rb-tpl-btn {
  text-align: left;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(201, 176, 122, 0.22);
  border-radius: 8px;
  padding: 7px 9px;
  color: inherit;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.rb-tpl-btn:hover {
  background: rgba(201, 176, 122, 0.14);
}
.rb-tpl-name {
  font-size: 0.8rem;
  font-weight: 600;
}
.rb-tpl-desc {
  font-size: 0.71rem;
  opacity: 0.72;
}
.rb-key-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 220px;
  overflow-y: auto;
}
.rb-key-btn {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  text-align: left;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 6px;
  padding: 5px 8px;
  color: inherit;
  font-size: 0.78rem;
  cursor: pointer;
}
.rb-key-btn.active,
.rb-key-btn:hover {
  background: rgba(201, 176, 122, 0.14);
  border-color: rgba(201, 176, 122, 0.35);
}
.rb-main {
  padding: 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow-y: auto;
}
.rb-tabs {
  display: flex;
  gap: 8px;
}
.rb-tab {
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  color: inherit;
  padding: 6px 12px;
  font-size: 0.82rem;
  cursor: pointer;
}
.rb-tab.active {
  background: rgba(201, 176, 122, 0.2);
  border-color: var(--delve-brass, #c9b07a);
  color: var(--delve-brass, #c9b07a);
}
.rb-key-banner {
  background: rgba(255, 255, 255, 0.03);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 0.8rem;
}
.rb-key-banner code {
  margin-left: 8px;
  color: var(--delve-brass, #c9b07a);
}
.rb-key-banner p {
  margin: 4px 0 0;
  opacity: 0.78;
}
.rb-error {
  padding: 8px 10px;
  border-radius: 6px;
  background: rgba(217, 83, 79, 0.16);
  border: 1px solid rgba(217, 83, 79, 0.5);
  font-size: 0.8rem;
}
.rb-form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.rb-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 0.78rem;
}
.rb-field-label {
  opacity: 0.85;
}
.rb-input {
  background: var(--delve-surface-2, #242427);
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 6px;
  color: inherit;
  padding: 6px 8px;
  font-size: 0.82rem;
}
.rb-mono,
.rb-json-area {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.rb-json-area {
  width: 100%;
  min-height: 180px;
  background: #141416;
  color: #e6e4e0;
  border: 1px solid rgba(201, 176, 122, 0.3);
  border-radius: 8px;
  padding: 10px;
  font-size: 0.8rem;
  resize: vertical;
}
.rb-actions {
  display: flex;
  justify-content: flex-end;
}
.rb-btn {
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.15);
  color: inherit;
  border-radius: 6px;
  padding: 7px 14px;
  font-size: 0.82rem;
  cursor: pointer;
}
.rb-btn.primary {
  background: var(--delve-brass, #c9b07a);
  color: #18181a;
  border-color: transparent;
  font-weight: 600;
}
.rb-btn.primary:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.rb-btn.small {
  padding: 2px 7px;
  font-size: 0.75rem;
}
.rb-btn.danger {
  background: rgba(217, 83, 79, 0.2);
  border-color: rgba(217, 83, 79, 0.5);
}
.rb-attached {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  padding-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.rb-empty {
  font-size: 0.78rem;
  opacity: 0.65;
}
.rb-rule-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.rb-rule-item {
  display: flex;
  align-items: center;
  gap: 8px;
  background: rgba(255, 255, 255, 0.04);
  border-radius: 6px;
  padding: 5px 8px;
  font-size: 0.76rem;
}
.rb-rule-preview {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  opacity: 0.78;
}
</style>
