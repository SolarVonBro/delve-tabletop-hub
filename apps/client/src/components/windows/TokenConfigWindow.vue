<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  DuiButton,
  DuiColorPicker,
  DuiIcon,
  DuiNumberField,
  DuiSelect,
  DuiSlider,
  DuiSwitch,
  DuiTabs,
  DuiTextField,
  useI18n,
  useWindows,
  type SelectOption,
  type TabItem,
} from '@delve/ui';
import { RING_STYLE_PRESETS, type RingStylePreset } from '@delve/engine';
import {
  DETECTION_MODE_IDS,
  LIGHT_ANIMATION_TYPES,
  createDocument,
  type ActorDocument,
  type TokenAura,
  type TokenDocument,
  type TokenSelectionShape,
  type TokenVariant,
} from '@delve/shared';
import type { SceneEditorContext } from './editorContext';

const props = withDefaults(
  defineProps<{
    editor: SceneEditorContext;
    objectId: string;
    windowId: string;
    prototypeMode?: boolean;
    getPrototypeActor?: () => ActorDocument | null;
    onUpdatePrototype?: (patch: Partial<ActorDocument['prototypeToken']>) => void;
  }>(),
  {
    prototypeMode: false,
    getPrototypeActor: undefined,
    onUpdatePrototype: undefined,
  },
);

const { t } = useI18n();
const windows = useWindows();
const activeTab = ref('identity');

const token = computed<TokenDocument | null>(() => {
  void props.editor.revision.value;
  if (props.prototypeMode) {
    const actor = props.getPrototypeActor?.();
    if (!actor) return null;
    const p = actor.prototypeToken;
    return createDocument(
      'Token',
      {
        actorId: actor.id,
        actorLink: p.actorLink,
        name: p.name || actor.name,
        displayName: p.displayName,
        width: p.width,
        height: p.height,
        disposition: p.disposition,
        texture: p.texture,
        variants: p.variants ?? [],
        activeVariantId: p.activeVariantId ?? null,
        circularMask: p.circularMask ?? true,
        selectionShape: p.selectionShape ?? 'circle',
        ring: p.ring,
        bars: p.bars,
        sight: p.sight,
        detectionModes: p.detectionModes,
        light: p.light,
        auras: p.auras,
      },
      { id: `proto:${actor.id}` },
    );
  }
  return props.editor.engine.tokens.getToken(props.objectId);
});

const hpState = computed(() => {
  void props.editor.revision.value;
  if (props.prototypeMode) return { value: 20, max: 20 };
  const st = props.editor.engine.tokens.getVisualState(props.objectId);
  return st?.resources[0] ?? { value: 40, max: 40 };
});

const tabs = computed<TabItem[]>(() => [
  { id: 'identity', label: t('game.windows.token.tabs.identity'), icon: 'user' },
  { id: 'image', label: t('game.windows.token.tabs.image'), icon: 'image' },
  { id: 'position', label: t('game.windows.token.tabs.position'), icon: 'move' },
  { id: 'vision', label: t('game.windows.token.tabs.vision'), icon: 'eye' },
  { id: 'light', label: t('game.windows.token.tabs.light'), icon: 'sun' },
  { id: 'resources', label: t('game.windows.token.tabs.resources'), icon: 'heart' },
]);

const actorOptions = computed<SelectOption<string>[]>(() => {
  void props.editor.revision.value;
  return [
    { value: '', label: t('game.windows.none') },
    ...props.editor.getActors().map((a) => ({ value: a.id, label: a.name })),
  ];
});

const dispositionOptions = computed<SelectOption<TokenDocument['disposition']>[]>(() => [
  { value: 'friendly', label: t('game.windows.token.dispositions.friendly') },
  { value: 'neutral', label: t('game.windows.token.dispositions.neutral') },
  { value: 'hostile', label: t('game.windows.token.dispositions.hostile') },
  { value: 'secret', label: t('game.windows.token.dispositions.secret') },
]);

const displayOptions = computed<SelectOption<TokenDocument['displayName']>[]>(() => [
  { value: 'none', label: t('game.windows.token.visibilityModes.none') },
  { value: 'control', label: t('game.windows.token.visibilityModes.control') },
  { value: 'ownerHover', label: t('game.windows.token.visibilityModes.ownerHover') },
  { value: 'hover', label: t('game.windows.token.visibilityModes.hover') },
  { value: 'owner', label: t('game.windows.token.visibilityModes.owner') },
  { value: 'always', label: t('game.windows.token.visibilityModes.always') },
]);

const visionOptions = computed<SelectOption<TokenDocument['sight']['visionMode']>[]>(() => [
  { value: 'basic', label: t('game.windows.token.visionModes.basic') },
  { value: 'darkvision', label: t('game.windows.token.visionModes.darkvision') },
  { value: 'lightAmplification', label: t('game.windows.token.visionModes.lightAmplification') },
  { value: 'tremorsense', label: t('game.windows.token.visionModes.tremorsense') },
  { value: 'monochromatic', label: t('game.windows.token.visionModes.monochromatic') },
]);

const selectionShapeOptions = computed<SelectOption<TokenSelectionShape>[]>(() => [
  { value: 'circle', label: t('game.windows.token.selectionShapes.circle') },
  { value: 'square', label: t('game.windows.token.selectionShapes.square') },
]);

const ringStyleOptions = computed<SelectOption<RingStylePreset>[]>(() =>
  (Object.keys(RING_STYLE_PRESETS) as RingStylePreset[]).map((k) => ({
    value: k,
    label: k,
  })),
);

const lightAnimOptions = computed<SelectOption<(typeof LIGHT_ANIMATION_TYPES)[number]>[]>(() =>
  LIGHT_ANIMATION_TYPES.map((type) => ({
    value: type,
    label: t(`game.windows.light.animations.${type}`),
  })),
);

function patchToken(patch: Partial<TokenDocument>, coalesceKey?: string): void {
  if (props.prototypeMode && props.onUpdatePrototype) {
    const protoPatch: Partial<ActorDocument['prototypeToken']> = {};
    if (patch.name !== undefined) protoPatch.name = patch.name;
    if (patch.displayName !== undefined) protoPatch.displayName = patch.displayName;
    if (patch.actorLink !== undefined) protoPatch.actorLink = patch.actorLink;
    if (patch.width !== undefined) protoPatch.width = patch.width;
    if (patch.height !== undefined) protoPatch.height = patch.height;
    if (patch.disposition !== undefined) protoPatch.disposition = patch.disposition;
    if (patch.texture !== undefined) protoPatch.texture = patch.texture;
    if (patch.variants !== undefined) protoPatch.variants = patch.variants;
    if (patch.activeVariantId !== undefined) protoPatch.activeVariantId = patch.activeVariantId;
    if (patch.circularMask !== undefined) protoPatch.circularMask = patch.circularMask;
    if (patch.selectionShape !== undefined) protoPatch.selectionShape = patch.selectionShape;
    if (patch.ring !== undefined) protoPatch.ring = patch.ring;
    if (patch.bars !== undefined) protoPatch.bars = patch.bars;
    if (patch.sight !== undefined) protoPatch.sight = patch.sight;
    if (patch.detectionModes !== undefined) protoPatch.detectionModes = patch.detectionModes;
    if (patch.light !== undefined) protoPatch.light = patch.light;
    if (patch.auras !== undefined) protoPatch.auras = patch.auras;
    props.onUpdatePrototype(protoPatch);
    return;
  }
  props.editor.engine.updateToken(props.objectId, patch);
  props.editor.commitSceneChange(t('game.history.objectEdit'), coalesceKey);
}

function flipAxis(axis: 'x' | 'y'): void {
  if (props.prototypeMode && token.value) {
    patchToken({
      texture: {
        ...token.value.texture,
        scaleX: axis === 'x' ? -token.value.texture.scaleX : token.value.texture.scaleX,
        scaleY: axis === 'y' ? -token.value.texture.scaleY : token.value.texture.scaleY,
      },
    });
    return;
  }
  props.editor.engine.tokens.flipToken(props.objectId, axis);
  props.editor.commitSceneChange(t('game.history.objectEdit'));
}

function applyRingStyle(style: RingStylePreset): void {
  if (props.prototypeMode && token.value) {
    const preset = RING_STYLE_PRESETS[style];
    patchToken({
      ring: {
        ...token.value.ring,
        enabled: true,
        ringColor: preset.ringColor,
        backgroundColor: preset.backgroundColor,
      },
    });
    return;
  }
  props.editor.engine.updateTokenRing(props.objectId, { enabled: true, style });
  props.editor.commitSceneChange(t('game.history.objectEdit'));
}

function updateHp(value: number, max: number): void {
  const st = props.editor.engine.tokens.getVisualState(props.objectId);
  const existing = st?.resources.map((r) => ({ ...r })) ?? [];
  if (existing[0]) {
    existing[0].value = value;
    existing[0].max = Math.max(1, max);
  } else {
    existing.push({
      attribute: 'hp',
      value,
      max: Math.max(1, max),
      color: '#5fb878',
      visibility: 'always',
      showValues: 'all',
    });
  }
  props.editor.engine.tokens.setTokenResources(props.objectId, existing);
  props.editor.commitSceneChange(t('game.history.objectEdit'), `tok:hp:${props.objectId}`);
}

function addVariant(): void {
  if (!token.value) return;
  const cur = token.value.variants ?? [];
  const next: TokenVariant = {
    id: `var-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    name: `${t('game.windows.token.variantDefaultName')} ${cur.length + 1}`,
    src: cur.length === 0 ? token.value.texture.src : '',
    assetHash: null,
    scaleX: token.value.texture.scaleX,
    scaleY: token.value.texture.scaleY,
    ringColor: null,
  };
  patchToken({
    variants: [...cur, next],
    ...(cur.length === 0 ? { activeVariantId: next.id } : {}),
  });
}

function updateVariant(idx: number, patch: Partial<TokenVariant>): void {
  if (!token.value) return;
  const list = (token.value.variants ?? []).map((v, i) => (i === idx ? { ...v, ...patch } : v));
  const updated = list[idx];
  const isActive = updated && token.value.activeVariantId === updated.id;
  patchToken(
    {
      variants: list,
      ...(isActive && updated
        ? {
            texture: {
              ...token.value.texture,
              src: updated.src,
              scaleX: updated.scaleX,
              scaleY: updated.scaleY,
            },
          }
        : {}),
    },
    `tok:var:${idx}`,
  );
}

function activateVariant(variant: TokenVariant): void {
  if (!token.value) return;
  patchToken({
    activeVariantId: variant.id,
    texture: {
      ...token.value.texture,
      src: variant.src,
      scaleX: variant.scaleX,
      scaleY: variant.scaleY,
    },
    ...(variant.ringColor ? { ring: { ...token.value.ring, ringColor: variant.ringColor } } : {}),
  });
}

function removeVariant(idx: number): void {
  if (!token.value) return;
  const list = (token.value.variants ?? []).filter((_, i) => i !== idx);
  const removed = (token.value.variants ?? [])[idx];
  const nextActive =
    removed && token.value.activeVariantId === removed.id ? (list[0]?.id ?? null) : token.value.activeVariantId;
  patchToken({ variants: list, activeVariantId: nextActive });
}

function addAura(): void {
  if (!token.value) return;
  const next: TokenAura = {
    id: `aura-${Date.now().toString(36)}`,
    name: `${t('game.hud.aura')} ${token.value.auras.length + 1}`,
    radius: 10,
    color: '#c9b07a',
    opacity: 0.25,
    borderStyle: 'solid',
    visibility: 'all',
    wallsBlock: true,
    systemSlug: null,
  };
  patchToken({ auras: [...token.value.auras, next] });
}

function updateAura(idx: number, patch: Partial<TokenAura>): void {
  if (!token.value) return;
  const next = token.value.auras.map((a, i) => (i === idx ? { ...a, ...patch } : a));
  patchToken({ auras: next }, `tok:aura:${idx}`);
}

function removeAura(idx: number): void {
  if (!token.value) return;
  patchToken({ auras: token.value.auras.filter((_, i) => i !== idx) });
}

function hasDetectionMode(id: (typeof DETECTION_MODE_IDS)[number]): boolean {
  return Boolean(token.value?.detectionModes.some((m) => m.id === id && m.enabled));
}

function detectionModeRange(id: (typeof DETECTION_MODE_IDS)[number]): number | null {
  return token.value?.detectionModes.find((m) => m.id === id)?.range ?? null;
}

function toggleDetectionMode(id: (typeof DETECTION_MODE_IDS)[number], enabled: boolean): void {
  if (!token.value) return;
  const list = token.value.detectionModes.filter((m) => m.id !== id);
  if (enabled) {
    list.push({ id, enabled: true, range: id === 'darkvision' ? 60 : 30 });
  }
  patchToken({ detectionModes: list });
}

function setDetectionRange(id: (typeof DETECTION_MODE_IDS)[number], range: number | null): void {
  if (!token.value) return;
  const list = token.value.detectionModes.map((m) => (m.id === id ? { ...m, range } : m));
  patchToken({ detectionModes: list }, `tok:dm:${id}`);
}
</script>

<template>
  <div v-if="token" class="cfg-win">
    <DuiTabs v-model="activeTab" :tabs="tabs" :label="t('game.hud.configure')">
      <div v-if="activeTab === 'identity'" class="cfg-stack">
        <DuiTextField
          :model-value="token.name"
          :label="t('game.windows.token.name')"
          size="sm"
          @update:model-value="patchToken({ name: $event }, 'tok:name')"
        />
        <div class="cfg-grid-2">
          <DuiSelect
            v-if="!prototypeMode"
            :model-value="token.actorId ?? ''"
            :options="actorOptions"
            :label="t('game.windows.token.actor')"
            size="sm"
            @update:model-value="patchToken({ actorId: $event || null })"
          />
          <DuiSelect
            :model-value="token.disposition"
            :options="dispositionOptions"
            :label="t('game.windows.token.disposition')"
            size="sm"
            @update:model-value="patchToken({ disposition: $event })"
          />
        </div>
        <DuiSelect
          :model-value="token.displayName"
          :options="displayOptions"
          :label="t('game.windows.token.displayName')"
          size="sm"
          @update:model-value="patchToken({ displayName: $event })"
        />
        <DuiSwitch
          :model-value="token.actorLink"
          :label="t('game.windows.token.actorLink')"
          @update:model-value="patchToken({ actorLink: $event })"
        />
        <DuiSwitch
          v-if="!prototypeMode"
          :model-value="token.hidden"
          :label="t('game.windows.token.hidden')"
          @update:model-value="patchToken({ hidden: $event })"
        />
      </div>

      <div v-else-if="activeTab === 'image'" class="cfg-stack">
        <div class="cfg-pick-row">
          <DuiTextField
            :model-value="token.texture.src"
            :label="t('game.windows.token.textureSrc')"
            size="sm"
            @update:model-value="
              patchToken({ texture: { ...token.texture, src: $event } }, 'tok:src')
            "
          />
          <DuiButton
            v-if="editor.pickAsset"
            size="sm"
            variant="secondary"
            data-testid="token-pick-image"
            @click="
              editor.pickAsset('image', (ref) =>
                patchToken({ texture: { ...token!.texture, src: ref } }, 'tok:src'),
              )
            "
          >
            <DuiIcon name="folder-open" :size="14" />
            {{ t('files.pickFromLibrary') }}
          </DuiButton>
        </div>
        <div class="cfg-grid-2">
          <DuiNumberField
            :model-value="token.texture.scaleX"
            :label="t('game.windows.token.scaleX')"
            :min="-3"
            :max="3"
            :step="0.1"
            size="sm"
            @update:model-value="
              $event !== null &&
              patchToken({ texture: { ...token.texture, scaleX: $event } }, 'tok:sx')
            "
          />
          <DuiNumberField
            :model-value="token.texture.scaleY"
            :label="t('game.windows.token.scaleY')"
            :min="-3"
            :max="3"
            :step="0.1"
            size="sm"
            @update:model-value="
              $event !== null &&
              patchToken({ texture: { ...token.texture, scaleY: $event } }, 'tok:sy')
            "
          />
        </div>
        <div class="cfg-row">
          <DuiButton variant="secondary" icon="flip-horizontal-2" size="sm" @click="flipAxis('x')">
            {{ t('game.windows.token.flipX') }}
          </DuiButton>
          <DuiButton variant="secondary" icon="flip-vertical-2" size="sm" @click="flipAxis('y')">
            {{ t('game.windows.token.flipY') }}
          </DuiButton>
        </div>
        <div class="cfg-grid-2">
          <DuiSwitch
            :model-value="token.circularMask !== false"
            :label="t('game.windows.token.circularMask')"
            @update:model-value="patchToken({ circularMask: $event })"
          />
          <DuiSelect
            :model-value="token.selectionShape ?? 'circle'"
            :options="selectionShapeOptions"
            :label="t('game.windows.token.selectionShape')"
            size="sm"
            @update:model-value="patchToken({ selectionShape: $event })"
          />
        </div>

        <!-- Multi-token variants (образы/формы токена) -->
        <div class="cfg-card" data-testid="token-variants-section">
          <div class="cfg-section-head">
            <span>{{ t('game.windows.token.variantsHeading') }}</span>
            <DuiButton
              variant="secondary"
              icon="plus"
              size="sm"
              data-testid="token-add-variant"
              @click="addVariant"
            >
              {{ t('game.windows.token.addVariant') }}
            </DuiButton>
          </div>
          <p v-if="(token.variants ?? []).length === 0" class="cfg-hint">
            {{ t('game.windows.token.variantsHint') }}
          </p>
          <div
            v-for="(variant, idx) in token.variants ?? []"
            :key="variant.id"
            class="cfg-stack"
            data-testid="token-variant-row"
          >
            <div class="cfg-grid-2">
              <DuiTextField
                :model-value="variant.name"
                :label="t('game.windows.token.variantName')"
                size="sm"
                @update:model-value="updateVariant(idx, { name: $event })"
              />
              <div class="cfg-pick-row">
                <DuiTextField
                  :model-value="variant.src"
                  :label="t('game.windows.token.textureSrc')"
                  size="sm"
                  @update:model-value="updateVariant(idx, { src: $event })"
                />
                <DuiButton
                  v-if="editor.pickAsset"
                  size="sm"
                  variant="secondary"
                  icon="folder-open"
                  @click="
                    editor.pickAsset('image', (ref) => updateVariant(idx, { src: ref }))
                  "
                />
              </div>
            </div>
            <div class="cfg-row">
              <DuiButton
                size="sm"
                :variant="token.activeVariantId === variant.id ? 'primary' : 'secondary'"
                icon="check"
                @click="activateVariant(variant)"
              >
                {{
                  token.activeVariantId === variant.id
                    ? t('game.windows.token.variantActive')
                    : t('game.windows.token.variantUse')
                }}
              </DuiButton>
              <DuiButton variant="ghost" icon="trash-2" size="sm" @click="removeVariant(idx)">
                {{ t('game.windows.remove') }}
              </DuiButton>
            </div>
          </div>
        </div>

        <DuiSwitch
          :model-value="token.ring.enabled"
          :label="t('game.windows.token.ringEnabled')"
          @update:model-value="patchToken({ ring: { ...token.ring, enabled: $event } })"
        />
        <template v-if="token.ring.enabled">
          <DuiSelect
            :model-value="
              ((token.flags['delve'] as Record<string, unknown> | undefined)?.[
                'ringStyle'
              ] as RingStylePreset) || 'brass'
            "
            :options="ringStyleOptions"
            :label="t('game.windows.token.ringStyle')"
            size="sm"
            @update:model-value="applyRingStyle"
          />
          <div class="cfg-grid-2">
            <DuiColorPicker
              :model-value="token.ring.ringColor"
              :label="t('game.windows.token.ringColor')"
              @update:model-value="
                patchToken({ ring: { ...token.ring, ringColor: $event } }, 'tok:rc')
              "
            />
            <DuiColorPicker
              :model-value="token.ring.backgroundColor"
              :label="t('game.windows.token.ringBg')"
              @update:model-value="
                patchToken({ ring: { ...token.ring, backgroundColor: $event } }, 'tok:rb')
              "
            />
          </div>
          <DuiSlider
            :model-value="token.ring.subjectScale"
            :label="t('game.windows.token.ringSubjectScale')"
            :min="0.5"
            :max="1.8"
            :step="0.05"
            @update:model-value="
              patchToken({ ring: { ...token.ring, subjectScale: $event } }, 'tok:rs')
            "
          />
        </template>
      </div>

      <div v-else-if="activeTab === 'position'" class="cfg-stack">
        <div v-if="!prototypeMode" class="cfg-grid-2">
          <DuiNumberField
            :model-value="Math.round(token.x)"
            :label="t('game.windows.token.x')"
            :step="10"
            size="sm"
            @update:model-value="$event !== null && patchToken({ x: $event }, 'tok:x')"
          />
          <DuiNumberField
            :model-value="Math.round(token.y)"
            :label="t('game.windows.token.y')"
            :step="10"
            size="sm"
            @update:model-value="$event !== null && patchToken({ y: $event }, 'tok:y')"
          />
        </div>
        <div class="cfg-grid-2">
          <DuiNumberField
            :model-value="token.width"
            :label="t('game.windows.token.width')"
            :min="0.5"
            :max="12"
            :step="0.5"
            size="sm"
            @update:model-value="$event !== null && patchToken({ width: $event }, 'tok:w')"
          />
          <DuiNumberField
            :model-value="token.height"
            :label="t('game.windows.token.height')"
            :min="0.5"
            :max="12"
            :step="0.5"
            size="sm"
            @update:model-value="$event !== null && patchToken({ height: $event }, 'tok:h')"
          />
        </div>
        <div class="cfg-grid-2">
          <DuiNumberField
            :model-value="token.elevation"
            :label="t('game.windows.token.elevation')"
            :step="5"
            size="sm"
            @update:model-value="$event !== null && patchToken({ elevation: $event }, 'tok:elev')"
          />
          <DuiNumberField
            :model-value="Math.round(token.rotation)"
            :label="t('game.windows.token.rotation')"
            :min="0"
            :max="360"
            :step="15"
            size="sm"
            @update:model-value="$event !== null && patchToken({ rotation: $event }, 'tok:rot')"
          />
        </div>
        <DuiSwitch
          :model-value="token.lockRotation"
          :label="t('game.windows.token.lockRotation')"
          @update:model-value="patchToken({ lockRotation: $event })"
        />
      </div>

      <div v-else-if="activeTab === 'vision'" class="cfg-stack">
        <DuiSwitch
          :model-value="token.sight.enabled"
          :label="t('game.windows.token.sightEnabled')"
          @update:model-value="patchToken({ sight: { ...token.sight, enabled: $event } })"
        />
        <div class="cfg-grid-2">
          <DuiNumberField
            :model-value="token.sight.range"
            :label="t('game.windows.token.sightRange')"
            :min="0"
            :max="500"
            :step="5"
            size="sm"
            @update:model-value="
              $event !== null && patchToken({ sight: { ...token.sight, range: $event } }, 'tok:sr')
            "
          />
          <DuiNumberField
            :model-value="token.sight.angle"
            :label="t('game.windows.token.sightAngle')"
            :min="15"
            :max="360"
            :step="15"
            size="sm"
            @update:model-value="
              $event !== null && patchToken({ sight: { ...token.sight, angle: $event } }, 'tok:sa')
            "
          />
        </div>
        <DuiSelect
          :model-value="token.sight.visionMode"
          :options="visionOptions"
          :label="t('game.windows.token.visionMode')"
          size="sm"
          @update:model-value="patchToken({ sight: { ...token.sight, visionMode: $event } })"
        />
        <div class="cfg-card">
          <div class="cfg-section-head">
            <span>{{ t('game.windows.token.detectionModesHeading') }}</span>
          </div>
          <div v-for="modeId in DETECTION_MODE_IDS" :key="modeId" class="cfg-list-item">
            <DuiSwitch
              :model-value="hasDetectionMode(modeId)"
              :label="t(`game.windows.token.detectionModes.${modeId}`)"
              @update:model-value="toggleDetectionMode(modeId, $event)"
            />
            <DuiNumberField
              v-if="hasDetectionMode(modeId)"
              :model-value="detectionModeRange(modeId)"
              :min="0"
              :max="300"
              :step="5"
              nullable
              size="sm"
              @update:model-value="setDetectionRange(modeId, $event)"
            />
          </div>
        </div>
      </div>

      <div v-else-if="activeTab === 'light'" class="cfg-stack">
        <div class="cfg-grid-3">
          <DuiNumberField
            :model-value="token.light.bright"
            :label="t('game.windows.token.lightBright')"
            :min="0"
            :max="200"
            :step="5"
            size="sm"
            @update:model-value="
              $event !== null && patchToken({ light: { ...token.light, bright: $event } }, 'tok:lb')
            "
          />
          <DuiNumberField
            :model-value="token.light.dim"
            :label="t('game.windows.token.lightDim')"
            :min="0"
            :max="300"
            :step="5"
            size="sm"
            @update:model-value="
              $event !== null && patchToken({ light: { ...token.light, dim: $event } }, 'tok:ld')
            "
          />
          <DuiNumberField
            :model-value="token.light.angle"
            :label="t('game.windows.token.lightAngle')"
            :min="15"
            :max="360"
            :step="15"
            size="sm"
            @update:model-value="
              $event !== null && patchToken({ light: { ...token.light, angle: $event } }, 'tok:la')
            "
          />
        </div>
        <div class="cfg-grid-2">
          <DuiColorPicker
            :model-value="token.light.color ?? '#f5b864'"
            :label="t('game.windows.token.lightColor')"
            @update:model-value="
              patchToken({ light: { ...token.light, color: $event } }, 'tok:lcol')
            "
          />
          <DuiSelect
            :model-value="token.light.animation.type"
            :options="lightAnimOptions"
            :label="t('game.windows.token.lightAnim')"
            size="sm"
            @update:model-value="
              patchToken({
                light: { ...token.light, animation: { ...token.light.animation, type: $event } },
              })
            "
          />
        </div>
        <DuiSlider
          :model-value="token.light.alpha"
          :label="t('game.windows.token.lightAlpha')"
          :min="0"
          :max="1"
          :step="0.05"
          @update:model-value="
            patchToken({ light: { ...token.light, alpha: $event } }, 'tok:lalpha')
          "
        />
        <DuiSwitch
          :model-value="token.light.negative"
          :label="t('game.windows.token.lightNegative')"
          @update:model-value="patchToken({ light: { ...token.light, negative: $event } })"
        />
      </div>

      <div v-else-if="activeTab === 'resources'" class="cfg-stack">
        <div class="cfg-grid-2">
          <DuiNumberField
            :model-value="hpState.value"
            :label="t('game.windows.token.hpCurrent')"
            :min="0"
            size="sm"
            @update:model-value="$event !== null && updateHp($event, hpState.max)"
          />
          <DuiNumberField
            :model-value="hpState.max"
            :label="t('game.windows.token.hpMax')"
            :min="1"
            size="sm"
            @update:model-value="$event !== null && updateHp(hpState.value, $event)"
          />
        </div>
        <div class="cfg-section-head">
          <span>{{ t('game.windows.token.aurasHeading') }}</span>
          <DuiButton variant="secondary" icon="plus" size="sm" @click="addAura">
            {{ t('game.windows.token.addAura') }}
          </DuiButton>
        </div>
        <div v-for="(aura, idx) in token.auras" :key="aura.id" class="cfg-card">
          <div class="cfg-grid-3">
            <DuiTextField
              :model-value="aura.name"
              :label="t('game.windows.token.auraName')"
              size="sm"
              @update:model-value="updateAura(idx, { name: $event })"
            />
            <DuiNumberField
              :model-value="aura.radius"
              :label="t('game.windows.token.auraRadius')"
              :min="5"
              :max="120"
              :step="5"
              size="sm"
              @update:model-value="$event !== null && updateAura(idx, { radius: $event })"
            />
            <DuiColorPicker
              :model-value="aura.color"
              :label="t('game.windows.token.auraColor')"
              @update:model-value="updateAura(idx, { color: $event })"
            />
          </div>
          <div class="cfg-row">
            <DuiButton variant="ghost" icon="trash-2" size="sm" @click="removeAura(idx)">
              {{ t('game.windows.remove') }}
            </DuiButton>
          </div>
        </div>
      </div>
    </DuiTabs>

    <div class="cfg-footer">
      <DuiButton
        variant="danger"
        icon="trash-2"
        size="sm"
        @click="editor.deleteAndClose('token', objectId, windowId)"
      >
        {{ t('game.windows.deleteObject') }}
      </DuiButton>
      <DuiButton variant="secondary" size="sm" @click="windows.close(windowId)">
        {{ t('game.windows.close') }}
      </DuiButton>
    </div>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
