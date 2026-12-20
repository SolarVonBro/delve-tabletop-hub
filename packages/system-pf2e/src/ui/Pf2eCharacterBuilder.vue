<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { CharacterBuilderContext } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiNumberField,
  DuiSelect,
  DuiTextField,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import {
  ATTRIBUTE_ABBREVIATIONS,
  SKILL_DEFINITIONS,
  SKILL_SLUGS,
  type AttributeSlug,
  type SkillSlug,
} from '../constants/index.js';
import type { CharacterDerivedData } from '../actors/index.js';
import { buildCharacterFromPlan, type BuiltCharacterResult } from '../tools/index.js';
import type { LazyPf2eCompendiumStore } from './lazyCompendiumStore.js';
import { formatSigned, getAttributeOptions, getAttributeShort } from './pf2eSheetHelpers.js';

const props = defineProps<{
  ctx: CharacterBuilderContext;
  store: LazyPf2eCompendiumStore;
}>();

const loc = computed(() => props.ctx.locale.value);
const { t } = useI18n();

const step = ref<1 | 2 | 3 | 4>(1);
const name = ref(props.ctx.existingActor?.name ?? t('pf2e.builder.newHero'));
const level = ref<number>(1);
const ancestrySlug = ref('human');
const heritageSlug = ref('versatile-human');
const backgroundSlug = ref('warrior');
const classSlug = ref('fighter');
const keyAttribute = ref<AttributeSlug>('str');
const ancestryBoosts = ref<AttributeSlug[]>(['str', 'con']);
const backgroundBoosts = ref<AttributeSlug[]>(['str', 'dex']);
const freeBoosts = ref<AttributeSlug[]>(['str', 'dex', 'con', 'wis']);
const selectedSkills = ref<SkillSlug[]>([
  'athletics',
  'intimidation',
  'perception' in SKILL_DEFINITIONS ? 'athletics' : 'stealth',
]);
const selectedFeats = ref<string[]>([]);
const selectedEquipment = ref<string[]>(['longsword', 'chain-shirt', 'steel-shield']);
const ready = ref(false);

onMounted(async () => {
  await props.store.ensureLoaded();
  ready.value = true;
});

const ancestries = computed(() => props.store.compendium.getByCategory('ancestry'));
const heritages = computed(() => props.store.compendium.getByCategory('heritage'));
const backgrounds = computed(() => props.store.compendium.getByCategory('background'));
const classes = computed(() => props.store.compendium.getByCategory('class'));
const feats = computed(() =>
  props.store.compendium.getByCategory('feat').filter((f) => f.level <= level.value),
);
const weaponsAndArmor = computed(() => [
  ...props.store.compendium.getByCategory('weapon'),
  ...props.store.compendium.getByCategory('armor'),
  ...props.store.compendium.getByCategory('shield'),
]);

const toOptions = (
  list: ReturnType<typeof props.store.compendium.getByCategory>,
): SelectOption<string>[] =>
  list.map((e) => ({
    value: e.slug,
    label: loc.value === 'ru' ? e.nameRu || e.nameEn : e.nameEn || e.nameRu,
  }));

const ancestryOptions = computed(() => toOptions(ancestries.value));
const heritageOptions = computed(() => [
  { value: '', label: t('pf2e.builder.noHeritage') },
  ...toOptions(heritages.value),
]);
const backgroundOptions = computed(() => toOptions(backgrounds.value));
const classOptions = computed(() => toOptions(classes.value));
const attrOptions = computed(() => getAttributeOptions(loc.value));

function toggleAttrInList(
  which: 'ancestry' | 'background' | 'free',
  attr: AttributeSlug,
  max: number,
): void {
  const target =
    which === 'ancestry' ? ancestryBoosts : which === 'background' ? backgroundBoosts : freeBoosts;
  const cur = [...target.value];
  const idx = cur.indexOf(attr);
  if (idx >= 0) cur.splice(idx, 1);
  else if (cur.length < max) cur.push(attr);
  target.value = cur;
}

function toggleSkill(slug: SkillSlug): void {
  const cur = [...selectedSkills.value];
  const idx = cur.indexOf(slug);
  if (idx >= 0) cur.splice(idx, 1);
  else cur.push(slug);
  selectedSkills.value = cur;
}

function toggleFeat(slug: string): void {
  const cur = [...selectedFeats.value];
  const idx = cur.indexOf(slug);
  if (idx >= 0) cur.splice(idx, 1);
  else cur.push(slug);
  selectedFeats.value = cur;
}

function toggleEquip(slug: string): void {
  const cur = [...selectedEquipment.value];
  const idx = cur.indexOf(slug);
  if (idx >= 0) cur.splice(idx, 1);
  else cur.push(slug);
  selectedEquipment.value = cur;
}

const preview = computed<BuiltCharacterResult | null>(() => {
  void ready.value;
  try {
    return buildCharacterFromPlan(
      {
        name: name.value.trim() || t('pf2e.builder.newHero'),
        level: Math.max(1, Math.min(20, level.value)),
        ancestrySlug: ancestrySlug.value,
        heritageSlug: heritageSlug.value || undefined,
        backgroundSlug: backgroundSlug.value,
        classSlug: classSlug.value,
        keyAttribute: keyAttribute.value,
        ancestryBoosts: ancestryBoosts.value,
        backgroundBoosts: backgroundBoosts.value,
        freeLevel1Boosts: freeBoosts.value,
        initialTrainedSkills: selectedSkills.value,
        level1FeatSlugs: selectedFeats.value,
        startingEquipmentSlugs: selectedEquipment.value,
        locale: loc.value,
      },
      props.store.compendium,
    );
  } catch {
    return null;
  }
});

const previewDerived = computed<CharacterDerivedData | null>(
  () => (preview.value?.actor.system?.derived as CharacterDerivedData | undefined) ?? null,
);

function finish(): void {
  if (!preview.value) return;
  const built = preview.value.actor;
  if (props.ctx.existingActor) {
    props.ctx.onComplete(
      {
        ...props.ctx.existingActor,
        name: built.name,
        items: built.items,
        system: built.system,
      },
      true,
    );
  } else {
    props.ctx.onComplete(built, false);
  }
  props.ctx.close();
}
</script>

<template>
  <div class="pf2e-sheet">
    <header class="pf2e-header">
      <div class="pf2e-row-between">
        <strong class="pf2e-name-title">
          {{ t('pf2e.builder.heading') }}
        </strong>
        <div class="pf2e-row">
          <button
            v-for="n in [1, 2, 3, 4] as const"
            :key="n"
            type="button"
            class="pf2e-roll-btn"
            :class="{ primary: step === n }"
            @click="step = n"
          >
            {{ n }}
          </button>
        </div>
      </div>
    </header>

    <div class="pf2e-body">
      <div class="pf2e-scroll">
        <!-- Step 1: Identity, Ancestry, Heritage -->
        <div v-if="step === 1" class="pf2e-card">
          <div class="pf2e-card-head">{{ t('pf2e.builder.step1') }}</div>
          <div class="pf2e-grid-2">
            <DuiTextField v-model="name" :label="t('pf2e.builder.characterName')" size="sm" />
            <DuiNumberField
              v-model="level"
              :label="t('pf2e.builder.levelRange')"
              :min="1"
              :max="20"
              size="sm"
            />
          </div>
          <div class="pf2e-grid-2">
            <DuiSelect
              v-model="ancestrySlug"
              :options="ancestryOptions"
              :label="t('pf2e.builder.ancestry')"
              size="sm"
            />
            <DuiSelect
              v-model="heritageSlug"
              :options="heritageOptions"
              :label="t('pf2e.builder.heritage')"
              size="sm"
            />
          </div>
        </div>

        <!-- Step 2: Background & Class -->
        <div v-else-if="step === 2" class="pf2e-card">
          <div class="pf2e-card-head">{{ t('pf2e.builder.step2') }}</div>
          <div class="pf2e-grid-3">
            <DuiSelect
              v-model="backgroundSlug"
              :options="backgroundOptions"
              :label="t('pf2e.builder.background')"
              size="sm"
            />
            <DuiSelect
              v-model="classSlug"
              :options="classOptions"
              :label="t('pf2e.builder.class')"
              size="sm"
            />
            <DuiSelect
              v-model="keyAttribute"
              :options="attrOptions"
              :label="t('pf2e.builder.keyAttribute')"
              size="sm"
            />
          </div>
        </div>

        <!-- Step 3: ABC + 4 Free Boosts & Initial Skills -->
        <div v-else-if="step === 3" class="pf2e-card">
          <div class="pf2e-card-head">{{ t('pf2e.builder.step3') }}</div>
          <div>
            <span class="pf2e-muted">{{ t('pf2e.builder.ancestryBoosts') }}</span>
            <div class="pf2e-row">
              <button
                v-for="attr in ATTRIBUTE_ABBREVIATIONS"
                :key="`anc-${attr}`"
                type="button"
                class="pf2e-roll-btn"
                :class="{ primary: ancestryBoosts.includes(attr) }"
                @click="toggleAttrInList('ancestry', attr, 2)"
              >
                {{ getAttributeShort(attr, loc) }}
              </button>
            </div>
          </div>
          <div>
            <span class="pf2e-muted">{{ t('pf2e.builder.backgroundBoosts') }}</span>
            <div class="pf2e-row">
              <button
                v-for="attr in ATTRIBUTE_ABBREVIATIONS"
                :key="`bg-${attr}`"
                type="button"
                class="pf2e-roll-btn"
                :class="{ primary: backgroundBoosts.includes(attr) }"
                @click="toggleAttrInList('background', attr, 2)"
              >
                {{ getAttributeShort(attr, loc) }}
              </button>
            </div>
          </div>
          <div>
            <span class="pf2e-muted">{{ t('pf2e.builder.freeBoosts') }}</span>
            <div class="pf2e-row">
              <button
                v-for="attr in ATTRIBUTE_ABBREVIATIONS"
                :key="`free-${attr}`"
                type="button"
                class="pf2e-roll-btn"
                :class="{ primary: freeBoosts.includes(attr) }"
                @click="toggleAttrInList('free', attr, 4)"
              >
                {{ getAttributeShort(attr, loc) }}
              </button>
            </div>
          </div>
          <div>
            <span class="pf2e-muted">{{ t('pf2e.builder.trainedSkills') }}</span>
            <div class="pf2e-row">
              <button
                v-for="slug in SKILL_SLUGS"
                :key="slug"
                type="button"
                class="pf2e-roll-btn"
                :class="{ primary: selectedSkills.includes(slug) }"
                @click="toggleSkill(slug)"
              >
                {{ loc === 'ru' ? SKILL_DEFINITIONS[slug].ru : SKILL_DEFINITIONS[slug].en }}
              </button>
            </div>
          </div>
        </div>

        <!-- Step 4: Feats, Starting Gear & Final Preview -->
        <div v-else class="pf2e-card">
          <div class="pf2e-card-head">{{ t('pf2e.builder.step4') }}</div>
          <div class="pf2e-row">
            <span class="pf2e-muted">{{ t('pf2e.builder.feats') }}</span>
            <button
              v-for="f in feats.slice(0, 12)"
              :key="f.slug"
              type="button"
              class="pf2e-roll-btn"
              :class="{ primary: selectedFeats.includes(f.slug) }"
              @click="toggleFeat(f.slug)"
            >
              {{ loc === 'ru' ? f.nameRu : f.nameEn }}
            </button>
          </div>
          <div class="pf2e-row">
            <span class="pf2e-muted">{{ t('pf2e.builder.startingGear') }}</span>
            <button
              v-for="eq in weaponsAndArmor.slice(0, 12)"
              :key="eq.slug"
              type="button"
              class="pf2e-roll-btn"
              :class="{ primary: selectedEquipment.includes(eq.slug) }"
              @click="toggleEquip(eq.slug)"
            >
              {{ loc === 'ru' ? eq.nameRu : eq.nameEn }}
            </button>
          </div>
        </div>

        <!-- Live Computed Preview Strip -->
        <div v-if="preview && previewDerived" class="pf2e-card">
          <div class="pf2e-card-head">
            <span>{{ t('pf2e.builder.livePreview') }}: {{ preview.actor.name }}</span>
            <DuiBadge :tone="preview.valid ? 'success' : 'warning'">
              {{ preview.valid ? t('pf2e.builder.ready') : `${preview.issues.length}` }}
            </DuiBadge>
          </div>
          <div class="pf2e-vitals-bar">
            <div class="pf2e-stat-box">
              <span class="pf2e-stat-label">{{ t('pf2e.common.hp') }}</span>
              <span class="pf2e-stat-val">{{ previewDerived.maxHp }}</span>
            </div>
            <div class="pf2e-stat-box">
              <span class="pf2e-stat-label">{{ t('pf2e.common.ac') }}</span>
              <span class="pf2e-stat-val accent">{{ previewDerived.ac.dc }}</span>
            </div>
            <div class="pf2e-stat-box">
              <span class="pf2e-stat-label">{{ t('pf2e.common.perceptionShort') }}</span>
              <span class="pf2e-stat-val">{{
                formatSigned(previewDerived.perception.totalModifier)
              }}</span>
            </div>
            <div v-for="attr in ATTRIBUTE_ABBREVIATIONS" :key="attr" class="pf2e-stat-box">
              <span class="pf2e-stat-label">{{ getAttributeShort(attr, loc) }}</span>
              <span class="pf2e-stat-val">{{ formatSigned(previewDerived.abilities[attr]) }}</span>
            </div>
          </div>

          <div v-if="preview.issues.length > 0" class="pf2e-muted">
            <div v-for="(iss, idx) in preview.issues" :key="idx">
              • {{ loc === 'ru' ? iss.messageRu : iss.messageEn }}
            </div>
          </div>
        </div>
      </div>

      <footer
        class="pf2e-row-between"
        style="padding-top: 10px; border-top: 1px solid var(--dui-border)"
      >
        <DuiButton
          variant="secondary"
          size="sm"
          :disabled="step === 1"
          @click="step = (step - 1) as 1 | 2 | 3 | 4"
        >
          {{ t('pf2e.builder.back') }}
        </DuiButton>

        <div class="pf2e-row">
          <DuiButton
            v-if="step < 4"
            variant="primary"
            size="sm"
            @click="step = (step + 1) as 1 | 2 | 3 | 4"
          >
            {{ t('pf2e.builder.next') }}
          </DuiButton>
          <DuiButton
            v-else
            variant="primary"
            icon="check"
            size="sm"
            data-testid="pf2e-builder-finish"
            :disabled="!preview"
            @click="finish"
          >
            {{
              ctx.existingActor
                ? t('pf2e.builder.updateCharacter')
                : t('pf2e.builder.createCharacter')
            }}
          </DuiButton>
        </div>
      </footer>
    </div>
  </div>
</template>
