<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, toRaw } from 'vue';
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
  pushToast,
  useI18n,
  useWindows,
  type SelectOption,
  type TabItem,
} from '@delve/ui';
import {
  LIGHT_COLORATION_TECHNIQUES,
  RING_EFFECT_FLAGS,
  RING_STYLE_PRESETS,
  type RingStylePreset,
} from '@delve/engine';
import {
  DETECTION_MODE_IDS,
  lightAnimationsFor,
  TOKEN_SHAPES,
  TOKEN_TEXTURE_FIT_MODES,
  TOKEN_TURN_MARKER_MODES,
  createDocument,
  prototypeTokenName,
  stripTokenGroupFlags,
  tokenGroupOf,
  type ActorDocument,
  type TokenAura,
  type TokenDocument,
  type TokenSelectionShape,
  type LightAnimationType,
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
    /** Prototype as saved, without the world's overrides: Cancel restores it. */
    storedPrototype?: ActorDocument['prototypeToken'];
    onUpdatePrototype?: (patch: Partial<ActorDocument['prototypeToken']>) => void;
  }>(),
  {
    prototypeMode: false,
    getPrototypeActor: undefined,
    storedPrototype: undefined,
    onUpdatePrototype: undefined,
  },
);

const { t } = useI18n();
const windows = useWindows();
const activeTab = ref('identity');
const lightSubTab = ref<'basic' | 'anim' | 'advanced'>('basic');

// Snapshot for explicit Foundry Submit / Cancel revert behavior (live canvas preview during editing!)
const initialTokenSnapshot = shallowRef<TokenDocument | null>(null);
const initialProtoSnapshot = shallowRef<ActorDocument['prototypeToken'] | null>(null);

/** Fields edited in this window: Cancel restores only these, not what others changed meanwhile. */
const touchedFields = new Set<keyof TokenDocument>();
let initialHp: number | null = null;
let hpEdited = false;
let protoTouched = false;
function editHp(value: number): void {
  hpEdited = true;
  props.editor.setTokenHp?.(props.objectId, value);
}

onMounted(() => {
  windows.guardClose(props.windowId, () => {
    revertPreview();
    return true;
  });
  if (props.prototypeMode) {
    const actor = props.getPrototypeActor?.();
    const saved = props.storedPrototype ?? actor?.prototypeToken;
    if (saved) initialProtoSnapshot.value = structuredClone(toRaw(saved));
  } else {
    const tok = props.editor.engine.tokens.getToken(props.objectId);
    if (tok) initialTokenSnapshot.value = structuredClone(tok);
    initialHp = props.editor.getTokenHp?.(props.objectId)?.value ?? null;
  }
});

const protoActor = computed<ActorDocument | null>(() => {
  void props.editor.revision.value;
  if (props.prototypeMode) return props.getPrototypeActor?.() ?? null;
  const tok = props.editor.engine.tokens.getToken(props.objectId);
  if (!tok?.actorId) return null;
  return props.editor.getActors().find((a) => a.id === tok.actorId) ?? null;
});

const token = computed<TokenDocument | null>(() => {
  void props.editor.revision.value;
  if (props.prototypeMode) {
    const actor = protoActor.value;
    if (!actor) return null;
    const p = actor.prototypeToken;
    return createDocument(
      'Token',
      {
        actorId: actor.id,
        actorLink: p.actorLink,
        name: prototypeTokenName(actor),
        displayName: p.displayName,
        displayBars: p.displayBars,
        bar1: p.bar1,
        bar2: p.bar2,
        width: p.width,
        height: p.height,
        depth: p.depth,
        shape: p.shape,
        sort: p.sort,
        rotation: p.rotation,
        lockRotation: p.lockRotation,
        alpha: p.alpha,
        locked: p.locked,
        disposition: p.disposition,
        texture: p.texture,
        variants: p.variants ?? [],
        activeVariantId: p.activeVariantId ?? null,
        circularMask: p.circularMask ?? false,
        selectionShape: p.selectionShape ?? 'circle',
        ring: p.ring,
        bars: p.bars,
        sight: p.sight,
        detectionModes: p.detectionModes,
        light: p.light,
        auras: p.auras,
        turnMarker: p.turnMarker,
        flags: p.flags ?? {},
      },
      { id: `proto:${actor.id}` },
    );
  }
  return props.editor.engine.tokens.getToken(props.objectId);
});

const syncProvider = computed(() => props.editor.getTokenSyncProvider?.() ?? null);
const usesSecretDispositionOnly = computed(() =>
  Boolean(syncProvider.value?.usesSecretDispositionOnly),
);

const forceActorLink = computed(() => {
  const type = protoActor.value?.type ?? '';
  return type === 'loot' || type === 'party';
});

const forceUnlinked = computed(() => {
  if (props.prototypeMode) return false;
  if (tokenGroupOf(token.value) !== null) return true;
  return Boolean(protoActor.value && syncProvider.value?.isForceUnlinked?.(protoActor.value));
});

const sizeLinkable = computed(() => {
  const type = protoActor.value?.type ?? '';
  return type === 'character' || type === 'npc' || type === 'familiar' || type === 'vehicle';
});

const linkToActorSize = computed(() => {
  if (!sizeLinkable.value || !token.value) return false;
  const pf = (token.value.flags?.pf2e as Record<string, unknown> | undefined) ?? {};
  return pf.linkToActorSize !== undefined ? Boolean(pf.linkToActorSize) : true;
});

const autoscaleEnabled = computed(() => {
  if (!sizeLinkable.value || !linkToActorSize.value || !token.value) return false;
  const pf = (token.value.flags?.pf2e as Record<string, unknown> | undefined) ?? {};
  return pf.autoscale !== undefined ? Boolean(pf.autoscale) : true;
});

const rbvActive = computed(() => {
  if (!props.editor.isRulesBasedVisionEnabled?.()) return false;
  const type = protoActor.value?.type ?? '';
  return type === 'character' || type === 'npc' || type === 'familiar';
});

const hpState = computed(() => {
  void props.editor.revision.value;
  if (props.prototypeMode) return null;
  return props.editor.getTokenHp?.(props.objectId) ?? null;
});

// Canonical 5 Foundry VTT v13 TokenConfig tabs: Identity, Appearance, Vision, Lighting, Resources
const tabs = computed<TabItem[]>(() => [
  { id: 'identity', label: t('game.windows.token.tabs.identity'), icon: 'user' },
  { id: 'appearance', label: t('game.windows.token.tabs.appearance'), icon: 'image' },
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

const shapeOptions = computed<SelectOption<(typeof TOKEN_SHAPES)[number]>[]>(() =>
  TOKEN_SHAPES.map((sh) => ({ value: sh, label: t(`game.windows.token.shapes.${sh}`) })),
);

const fitOptions = computed<SelectOption<(typeof TOKEN_TEXTURE_FIT_MODES)[number]>[]>(() =>
  TOKEN_TEXTURE_FIT_MODES.map((m) => ({ value: m, label: t(`game.windows.token.fitModes.${m}`) })),
);

const visionOptions = computed<SelectOption<TokenDocument['sight']['visionMode']>[]>(() => [
  { value: 'basic', label: t('game.windows.token.visionModes.basic') },
  { value: 'darkvision', label: t('game.windows.token.visionModes.darkvision') },
  { value: 'lightAmplification', label: t('game.windows.token.visionModes.lightAmplification') },
  { value: 'tremorsense', label: t('game.windows.token.visionModes.tremorsense') },
  { value: 'monochromatic', label: t('game.windows.token.visionModes.monochromatic') },
  { value: 'blindness', label: t('game.windows.token.visionModes.blindness') },
]);

const selectionShapeOptions = computed<SelectOption<TokenSelectionShape>[]>(() => [
  { value: 'circle', label: t('game.windows.token.selectionShapes.circle') },
  { value: 'square', label: t('game.windows.token.selectionShapes.square') },
]);

const ringStyleOptions = computed<SelectOption<RingStylePreset>[]>(() =>
  (Object.keys(RING_STYLE_PRESETS) as RingStylePreset[]).map((k) => ({
    value: k,
    label: props.editor.engine.getCanvasLabels().ringStyles[k],
  })),
);

const colorationOptions = computed<SelectOption<number>[]>(() =>
  LIGHT_COLORATION_TECHNIQUES.map(({ id, key }) => ({
    value: id,
    label: t(`game.windows.light.colorations.${key}`),
  })),
);

/** A light and a darkness have animations of their own. */
function setLightNegative(negative: boolean): void {
  if (!token.value) return;
  const { light } = token.value;
  const { type } = light.animation;
  const animation = lightAnimationsFor(negative).includes(type)
    ? light.animation
    : { ...light.animation, type: 'none' as const };
  patchToken({ light: { ...light, negative, animation } });
}

const lightAnimOptions = computed<SelectOption<LightAnimationType>[]>(() =>
  lightAnimationsFor(token.value?.light.negative === true).map((type) => ({
    value: type,
    label: t(`game.windows.light.animations.${type}`),
  })),
);

const turnMarkerModeOptions = computed<SelectOption<(typeof TOKEN_TURN_MARKER_MODES)[number]>[]>(
  () =>
    TOKEN_TURN_MARKER_MODES.map((m) => ({
      value: m,
      label: t(`game.windows.token.turnMarkerModes.${m}`),
    })),
);

const turnMarkerAnimOptions = computed<SelectOption<TokenDocument['turnMarker']['animation']>[]>(
  () => [
    { value: 'spin', label: t('game.windows.token.turnMarkerAnims.spin') },
    { value: 'pulse', label: t('game.windows.token.turnMarkerAnims.pulse') },
    { value: 'spinPulse', label: t('game.windows.token.turnMarkerAnims.spinPulse') },
    { value: 'none', label: t('game.windows.token.turnMarkerAnims.none') },
  ],
);

const trackedBarOptions = computed<SelectOption<string>[]>(() => {
  const loc = props.editor.getLocale?.() ?? 'ru';
  const sysOpts = syncProvider.value?.getTrackedAttributeOptions?.(protoActor.value, loc) ?? [
    { value: 'attributes.hp', label: 'HP' },
  ];
  return [
    { value: '', label: t('game.windows.none') },
    ...sysOpts.map((o) => ({ value: o.value, label: o.label })),
  ];
});

const bar1Preview = computed(() => {
  const attr = token.value?.bar1?.attribute;
  if (!attr || !protoActor.value || !syncProvider.value?.readBarAttribute) return null;
  return syncProvider.value.readBarAttribute(protoActor.value, attr);
});

const bar2Preview = computed(() => {
  const attr = token.value?.bar2?.attribute;
  if (!attr || !protoActor.value || !syncProvider.value?.readBarAttribute) return null;
  return syncProvider.value.readBarAttribute(protoActor.value, attr);
});

const alternateImages = computed<string[]>(() => {
  const tok = token.value;
  if (!tok) return [];
  const imgs: string[] = [];
  if (tok.texture.src) imgs.push(tok.texture.src);
  for (const v of tok.variants ?? []) {
    if (v.src && !imgs.includes(v.src)) imgs.push(v.src);
  }
  return imgs;
});

const currentAltIndex = computed(() => {
  if (!token.value) return 0;
  const idx = alternateImages.value.indexOf(token.value.texture.src);
  return idx >= 0 ? idx : 0;
});

const scaleMagnitude = computed(
  () => Math.round(Math.abs(token.value?.texture.scaleX ?? 1) * 100) / 100,
);

function patchToken(
  patch: Partial<TokenDocument> & Partial<ActorDocument['prototypeToken']>,
  coalesceKey?: string,
): void {
  if (props.prototypeMode && props.onUpdatePrototype) {
    const protoPatch: Partial<ActorDocument['prototypeToken']> = {};
    const keys: Array<keyof ActorDocument['prototypeToken']> = [
      'name',
      'displayName',
      'displayBars',
      'bar1',
      'bar2',
      'actorLink',
      'appendNumber',
      'prependAdjective',
      'randomImg',
      'width',
      'height',
      'depth',
      'shape',
      'sort',
      'rotation',
      'lockRotation',
      'alpha',
      'locked',
      'disposition',
      'texture',
      'variants',
      'activeVariantId',
      'circularMask',
      'selectionShape',
      'ring',
      'bars',
      'sight',
      'detectionModes',
      'light',
      'auras',
      'turnMarker',
      'flags',
    ];
    for (const k of keys) {
      if ((patch as Record<string, unknown>)[k] !== undefined) {
        (protoPatch as Record<string, unknown>)[k] = (patch as Record<string, unknown>)[k];
      }
    }
    protoTouched = true;
    props.onUpdatePrototype(protoPatch);
    return;
  }
  for (const key of Object.keys(patch)) touchedFields.add(key as keyof TokenDocument);
  props.editor.engine.updateToken(props.objectId, patch);
  props.editor.commitSceneChange(t('game.history.objectEdit'), coalesceKey);
}

function toggleSecretDisposition(secret: boolean): void {
  if (!token.value) return;
  if (secret) {
    patchToken({ disposition: 'secret' });
    return;
  }
  const alliance = (protoActor.value?.system?.details as { alliance?: unknown } | undefined)
    ?.alliance;
  const restored: TokenDocument['disposition'] =
    alliance === 'party'
      ? 'friendly'
      : alliance === 'opposition'
        ? 'hostile'
        : protoActor.value?.type === 'character'
          ? 'friendly'
          : 'neutral';
  patchToken({ disposition: restored });
}

function setScaleRatio(mag: number): void {
  if (!token.value) return;
  const sx = token.value.texture.scaleX < 0 ? -mag : mag;
  const sy = token.value.texture.scaleY < 0 ? -mag : mag;
  patchToken({ texture: { ...token.value.texture, scaleX: sx, scaleY: sy } }, 'tok:scale');
}

function toggleMirror(axis: 'x' | 'y', mirrored: boolean): void {
  if (!token.value) return;
  const cur = axis === 'x' ? token.value.texture.scaleX : token.value.texture.scaleY;
  const mag = Math.max(0.2, Math.abs(cur));
  const next = mirrored ? -mag : mag;
  patchToken({
    texture: {
      ...token.value.texture,
      ...(axis === 'x' ? { scaleX: next } : { scaleY: next }),
    },
  });
}

function togglePf2eSizeFlag(flag: 'linkToActorSize' | 'autoscale'): void {
  if (!token.value) return;
  const curPf = (token.value.flags?.pf2e as Record<string, unknown> | undefined) ?? {};
  const curVal = flag === 'linkToActorSize' ? linkToActorSize.value : autoscaleEnabled.value;
  patchToken({
    flags: {
      ...(token.value.flags ?? {}),
      pf2e: { ...curPf, [flag]: !curVal },
    },
  });
}

function cycleAlternateImage(delta: number): void {
  if (!token.value || alternateImages.value.length <= 1) return;
  const len = alternateImages.value.length;
  const nextIdx = (currentAltIndex.value + delta + len) % len;
  const nextSrc = alternateImages.value[nextIdx]!;
  patchToken({ texture: { ...token.value.texture, src: nextSrc } });
}

function hasRingEffect(flag: number): boolean {
  return Boolean((token.value?.ring.effects ?? 0) & flag);
}

function toggleRingEffect(flag: number, on: boolean): void {
  if (!token.value) return;
  const cur = token.value.ring.effects ?? 1;
  const next = on ? cur | flag : cur & ~flag;
  patchToken({ ring: { ...token.value.ring, effects: next } });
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
        effects: preset.effects,
      },
      flags: {
        ...(token.value.flags ?? {}),
        delve: {
          ...((token.value.flags?.delve as Record<string, unknown> | undefined) ?? {}),
          ringStyle: style,
        },
      },
    });
    return;
  }
  touchedFields.add('ring').add('flags');
  props.editor.engine.updateTokenRing(props.objectId, { enabled: true, style });
  props.editor.commitSceneChange(t('game.history.objectEdit'));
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
    width: null,
    height: null,
    subjectSrc: null,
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
            ...(updated.width ? { width: updated.width } : {}),
            ...(updated.height ? { height: updated.height } : {}),
            ...(updated.subjectSrc
              ? { ring: { ...token.value.ring, subjectSrc: updated.subjectSrc } }
              : {}),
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
    ...(variant.width ? { width: variant.width } : {}),
    ...(variant.height ? { height: variant.height } : {}),
    ...(variant.ringColor || variant.subjectSrc
      ? {
          ring: {
            ...token.value.ring,
            ...(variant.ringColor ? { ringColor: variant.ringColor } : {}),
            ...(variant.subjectSrc ? { subjectSrc: variant.subjectSrc } : {}),
          },
        }
      : {}),
  });
}

function removeVariant(idx: number): void {
  if (!token.value) return;
  const list = (token.value.variants ?? []).filter((_, i) => i !== idx);
  const removed = (token.value.variants ?? [])[idx];
  const nextActive =
    removed && token.value.activeVariantId === removed.id
      ? (list[0]?.id ?? null)
      : token.value.activeVariantId;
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
  if (!token.value || rbvActive.value) return;
  const list = token.value.detectionModes.filter((m) => m.id !== id);
  if (enabled) {
    list.push({ id, enabled: true, range: id === 'darkvision' ? 60 : 30 });
  }
  patchToken({ detectionModes: list });
}

function setDetectionRange(id: (typeof DETECTION_MODE_IDS)[number], range: number | null): void {
  if (!token.value || rbvActive.value) return;
  const list = token.value.detectionModes.map((m) => (m.id === id ? { ...m, range } : m));
  patchToken({ detectionModes: list }, `tok:dm:${id}`);
}

/** Prototype mode: copies currently selected canvas token's configuration into this actor's PrototypeToken. */
function assignFromSelectedToken(): void {
  if (!props.prototypeMode || !props.onUpdatePrototype) return;
  const selId = props.editor.engine.tokens.getSelectedIds()[0];
  const selTok = selId ? props.editor.engine.tokens.getToken(selId) : null;
  if (!selTok) return;
  props.onUpdatePrototype({
    name: selTok.name,
    displayName: selTok.displayName,
    displayBars: selTok.displayBars,
    bar1: structuredClone(selTok.bar1),
    bar2: structuredClone(selTok.bar2),
    width: selTok.width,
    height: selTok.height,
    depth: selTok.depth,
    shape: selTok.shape,
    rotation: selTok.rotation,
    lockRotation: selTok.lockRotation,
    alpha: selTok.alpha,
    disposition: selTok.disposition,
    texture: structuredClone(selTok.texture),
    variants: structuredClone(selTok.variants),
    activeVariantId: selTok.activeVariantId,
    circularMask: selTok.circularMask,
    selectionShape: selTok.selectionShape,
    ring: structuredClone(selTok.ring),
    sight: structuredClone(selTok.sight),
    detectionModes: structuredClone(selTok.detectionModes),
    light: structuredClone(selTok.light),
    auras: structuredClone(selTok.auras),
    turnMarker: structuredClone(selTok.turnMarker),
    actorLink: selTok.actorLink,
    bars: structuredClone(selTok.bars),
    occludable: structuredClone(selTok.occludable),
    movementAction: selTok.movementAction,
    flags: stripTokenGroupFlags(structuredClone(selTok.flags)),
  });
  pushToast({ tone: 'success', title: t('game.windows.token.assignTokenDone') });
}

const hasSelectedCanvasToken = computed(() => {
  void props.editor.revision.value;
  return props.editor.engine.tokens.getSelectedIds().length > 0;
});

function submitAndClose(): void {
  if (!props.prototypeMode) {
    props.editor.commitSceneChange(t('game.history.objectEdit'));
  }
  void windows.close(props.windowId, { force: true });
}

/** Foundry drops the preview however the window is closed; only Submit keeps the changes. */
function revertPreview(): void {
  if (props.prototypeMode) {
    if (!protoTouched || !props.onUpdatePrototype || !initialProtoSnapshot.value) return;
    props.onUpdatePrototype(structuredClone(initialProtoSnapshot.value));
  } else if (
    !props.prototypeMode &&
    initialTokenSnapshot.value &&
    (touchedFields.size > 0 || hpEdited) &&
    props.editor.engine.tokens.getToken(props.objectId)
  ) {
    const initial = initialTokenSnapshot.value;
    const restored = Object.fromEntries([...touchedFields].map((key) => [key, initial[key]]));
    props.editor.engine.updateToken(props.objectId, structuredClone(toRaw(restored)));
    const hp = props.editor.getTokenHp?.(props.objectId)?.value;
    if (initialHp !== null && hp !== undefined && hpEdited) {
      props.editor.setTokenHp?.(props.objectId, initialHp);
    }
    props.editor.commitSceneChange(t('game.history.objectEdit'));
  }
}

function cancelAndRevert(): void {
  void windows.close(props.windowId);
}
</script>

<template>
  <div v-if="token" class="cfg-win" data-testid="token-config-window">
    <DuiTabs v-model="activeTab" :tabs="tabs" :label="t('game.hud.configure')">
      <!-- TAB 1: IDENTITY (Foundry Core + PF2e Secret Disposition + Position) -->
      <div v-if="activeTab === 'identity'" class="cfg-stack">
        <DuiTextField
          :model-value="token.name"
          :label="t('game.windows.token.name')"
          size="sm"
          @update:model-value="patchToken({ name: $event }, 'tok:name')"
        />

        <div class="cfg-grid-2">
          <DuiSelect
            :model-value="token.displayName"
            :options="displayOptions"
            :label="t('game.windows.token.displayName')"
            size="sm"
            @update:model-value="patchToken({ displayName: $event })"
          />
          <DuiSelect
            v-if="!prototypeMode"
            :model-value="token.actorId ?? ''"
            :options="actorOptions"
            :label="t('game.windows.token.actor')"
            size="sm"
            @update:model-value="patchToken({ actorId: $event || null })"
          />
        </div>

        <!-- Q10: PF2e shows canonical Secret Disposition checkbox; non-PF2e shows 4-way Disposition dropdown -->
        <div v-if="usesSecretDispositionOnly" class="cfg-card">
          <DuiSwitch
            :model-value="token.disposition === 'secret'"
            :label="t('game.windows.token.secretDisposition')"
            data-testid="token-secret-disposition"
            @update:model-value="toggleSecretDisposition($event)"
          />
          <p class="cfg-hint">{{ t('game.windows.token.secretDispositionHint') }}</p>
        </div>
        <DuiSelect
          v-else
          :model-value="token.disposition"
          :options="dispositionOptions"
          :label="t('game.windows.token.disposition')"
          size="sm"
          @update:model-value="patchToken({ disposition: $event })"
        />

        <DuiSwitch
          :model-value="token.actorLink"
          :disabled="forceActorLink || forceUnlinked"
          :label="t('game.windows.token.actorLink')"
          @update:model-value="patchToken({ actorLink: $event })"
        />
        <p v-if="forceActorLink" class="cfg-hint">
          {{ t('game.windows.token.actorLinkForced', { type: protoActor?.type ?? '' }) }}
        </p>
        <p v-else-if="forceUnlinked" class="cfg-hint">
          {{ t('game.windows.token.actorLinkUnlinkedForced') }}
        </p>

        <template v-if="prototypeMode && protoActor">
          <DuiSwitch
            :model-value="Boolean(protoActor.prototypeToken.appendNumber)"
            :label="t('game.windows.token.appendNumber')"
            @update:model-value="patchToken({ appendNumber: $event })"
          />
          <DuiSwitch
            :model-value="Boolean(protoActor.prototypeToken.prependAdjective)"
            :label="t('game.windows.token.prependAdjective')"
            @update:model-value="patchToken({ prependAdjective: $event })"
          />
        </template>

        <template v-if="!prototypeMode">
          <div class="cfg-grid-2">
            <DuiSwitch
              :model-value="token.hidden"
              :label="t('game.windows.token.hidden')"
              @update:model-value="patchToken({ hidden: $event })"
            />
            <DuiSwitch
              :model-value="token.locked"
              :label="t('game.windows.token.locked')"
              @update:model-value="patchToken({ locked: $event })"
            />
          </div>
          <div class="cfg-grid-2">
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
        </template>

        <div class="cfg-grid-3">
          <DuiNumberField
            v-if="!prototypeMode"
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
          <DuiNumberField
            :model-value="token.sort ?? 0"
            :label="t('game.windows.token.sort')"
            :step="1"
            size="sm"
            @update:model-value="$event !== null && patchToken({ sort: $event }, 'tok:sort')"
          />
        </div>
      </div>

      <!-- TAB 2: APPEARANCE (Image, Fit/Anchor/Tint/Alpha, PF2e Size & Autoscale Locks, Ring, Variants) -->
      <div v-else-if="activeTab === 'appearance'" class="cfg-stack">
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

        <DuiSwitch
          v-if="prototypeMode && protoActor"
          :model-value="Boolean(protoActor.prototypeToken.randomImg)"
          :label="t('game.windows.token.randomImg')"
          @update:model-value="patchToken({ randomImg: $event })"
        />

        <div v-if="alternateImages.length > 1" class="cfg-row alt-cycler">
          <DuiButton
            size="sm"
            variant="secondary"
            icon="chevron-left"
            @click="cycleAlternateImage(-1)"
          />
          <span class="alt-count">{{ `${currentAltIndex + 1} / ${alternateImages.length}` }}</span>
          <DuiButton
            size="sm"
            variant="secondary"
            icon="chevron-right"
            @click="cycleAlternateImage(1)"
          />
        </div>

        <div class="cfg-grid-2">
          <DuiSelect
            :model-value="token.shape ?? 'ellipse1'"
            :options="shapeOptions"
            :label="t('game.windows.token.shape')"
            size="sm"
            @update:model-value="patchToken({ shape: $event })"
          />
          <DuiSelect
            :model-value="token.texture.fit ?? 'contain'"
            :options="fitOptions"
            :label="t('game.windows.token.textureFit')"
            size="sm"
            @update:model-value="patchToken({ texture: { ...token.texture, fit: $event } })"
          />
        </div>

        <div class="cfg-grid-2">
          <DuiNumberField
            :model-value="token.texture.anchorX ?? 0.5"
            :label="t('game.windows.token.anchorX')"
            :min="0"
            :max="1"
            :step="0.05"
            size="sm"
            @update:model-value="
              $event !== null &&
              patchToken({ texture: { ...token.texture, anchorX: $event } }, 'tok:ax')
            "
          />
          <DuiNumberField
            :model-value="token.texture.anchorY ?? 0.5"
            :label="t('game.windows.token.anchorY')"
            :min="0"
            :max="1"
            :step="0.05"
            size="sm"
            @update:model-value="
              $event !== null &&
              patchToken({ texture: { ...token.texture, anchorY: $event } }, 'tok:ay')
            "
          />
        </div>

        <div class="cfg-grid-3">
          <DuiNumberField
            :model-value="token.texture.offsetX ?? 0"
            :label="t('game.windows.token.offsetX')"
            :step="2"
            size="sm"
            @update:model-value="
              $event !== null &&
              patchToken({ texture: { ...token.texture, offsetX: $event } }, 'tok:ox')
            "
          />
          <DuiNumberField
            :model-value="token.texture.offsetY ?? 0"
            :label="t('game.windows.token.offsetY')"
            :step="2"
            size="sm"
            @update:model-value="
              $event !== null &&
              patchToken({ texture: { ...token.texture, offsetY: $event } }, 'tok:oy')
            "
          />
          <DuiNumberField
            :model-value="token.texture.rotation ?? 0"
            :label="t('game.windows.token.textureRotation')"
            :min="0"
            :max="360"
            :step="15"
            size="sm"
            @update:model-value="
              $event !== null &&
              patchToken({ texture: { ...token.texture, rotation: $event } }, 'tok:trot')
            "
          />
        </div>

        <div class="cfg-grid-2">
          <DuiSwitch
            :model-value="token.texture.scaleX < 0"
            :label="t('game.windows.token.mirrorX')"
            @update:model-value="toggleMirror('x', $event)"
          />
          <DuiSwitch
            :model-value="token.texture.scaleY < 0"
            :label="t('game.windows.token.mirrorY')"
            @update:model-value="toggleMirror('y', $event)"
          />
        </div>

        <div class="cfg-grid-2">
          <DuiColorPicker
            :model-value="token.texture.tint ?? '#ffffff'"
            :label="t('game.windows.token.textureTint')"
            @update:model-value="
              patchToken(
                { texture: { ...token.texture, tint: $event === '#ffffff' ? null : $event } },
                'tok:tint',
              )
            "
          />
          <DuiSlider
            :model-value="token.alpha"
            :label="t('game.windows.token.alpha')"
            :min="0.1"
            :max="1"
            :step="0.05"
            @update:model-value="patchToken({ alpha: $event }, 'tok:alpha')"
          />
        </div>

        <DuiSwitch
          :model-value="token.lockRotation"
          :label="t('game.windows.token.lockRotation')"
          @update:model-value="patchToken({ lockRotation: $event })"
        />

        <!-- Size & Scale Fieldset with PF2e linkToActorSize & autoscale locks -->
        <div class="cfg-card">
          <div class="cfg-section-head">
            <span>{{ t('game.windows.token.sizeHeading') }}</span>
            <DuiButton
              v-if="sizeLinkable"
              size="sm"
              :variant="linkToActorSize ? 'primary' : 'secondary'"
              :icon="linkToActorSize ? 'lock' : 'lock-open'"
              data-testid="token-size-link-toggle"
              @click="togglePf2eSizeFlag('linkToActorSize')"
            >
              {{ t('game.windows.token.linkToActorSize') }}
            </DuiButton>
          </div>
          <div class="cfg-grid-3">
            <DuiNumberField
              :model-value="token.width"
              :disabled="linkToActorSize"
              :label="t('game.windows.token.width')"
              :min="0.5"
              :max="12"
              :step="0.5"
              size="sm"
              @update:model-value="$event !== null && patchToken({ width: $event }, 'tok:w')"
            />
            <DuiNumberField
              :model-value="token.height"
              :disabled="linkToActorSize"
              :label="t('game.windows.token.height')"
              :min="0.5"
              :max="12"
              :step="0.5"
              size="sm"
              @update:model-value="$event !== null && patchToken({ height: $event }, 'tok:h')"
            />
            <DuiNumberField
              :model-value="token.depth ?? 1"
              :disabled="linkToActorSize"
              :label="t('game.windows.token.depth')"
              :min="0.5"
              :max="12"
              :step="0.5"
              size="sm"
              @update:model-value="$event !== null && patchToken({ depth: $event }, 'tok:d')"
            />
          </div>
          <div class="cfg-section-head">
            <span>{{ t('game.windows.token.scaleRatio') }}</span>
            <DuiButton
              v-if="sizeLinkable && linkToActorSize"
              size="sm"
              :variant="autoscaleEnabled ? 'primary' : 'secondary'"
              :icon="autoscaleEnabled ? 'lock' : 'lock-open'"
              data-testid="token-autoscale-toggle"
              @click="togglePf2eSizeFlag('autoscale')"
            >
              {{ t('game.windows.token.autoscale') }}
            </DuiButton>
          </div>
          <DuiSlider
            :model-value="scaleMagnitude"
            :disabled="autoscaleEnabled"
            :label="t('game.windows.token.scaleRatio')"
            :min="0.2"
            :max="3"
            :step="0.05"
            @update:model-value="setScaleRatio($event)"
          />
        </div>

        <div class="cfg-grid-2">
          <DuiSwitch
            :model-value="token.circularMask === true"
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

        <!-- Dynamic Token Ring -->
        <div class="cfg-card">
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
            <div class="cfg-pick-row">
              <DuiTextField
                :model-value="token.ring.subjectSrc ?? ''"
                :label="t('game.windows.token.ringSubjectSrc')"
                size="sm"
                @update:model-value="
                  patchToken({ ring: { ...token.ring, subjectSrc: $event || null } }, 'tok:rsub')
                "
              />
              <DuiButton
                v-if="editor.pickAsset"
                size="sm"
                variant="secondary"
                icon="folder-open"
                @click="
                  editor.pickAsset('image', (ref) =>
                    patchToken({ ring: { ...token!.ring, subjectSrc: ref } }, 'tok:rsub'),
                  )
                "
              />
            </div>
            <DuiSlider
              :model-value="token.ring.subjectScale"
              :label="t('game.windows.token.ringSubjectScale')"
              :min="0.4"
              :max="2.5"
              :step="0.05"
              @update:model-value="
                patchToken({ ring: { ...token.ring, subjectScale: $event } }, 'tok:rs')
              "
            />
            <div class="cfg-grid-2">
              <DuiSwitch
                :model-value="hasRingEffect(RING_EFFECT_FLAGS.RING_PULSE)"
                :label="t('game.windows.token.ringFxPulse')"
                @update:model-value="toggleRingEffect(RING_EFFECT_FLAGS.RING_PULSE, $event)"
              />
              <DuiSwitch
                :model-value="hasRingEffect(RING_EFFECT_FLAGS.RING_GRADIENT)"
                :label="t('game.windows.token.ringFxGradient')"
                @update:model-value="toggleRingEffect(RING_EFFECT_FLAGS.RING_GRADIENT, $event)"
              />
              <DuiSwitch
                :model-value="hasRingEffect(RING_EFFECT_FLAGS.BACKGROUND_WAVE)"
                :label="t('game.windows.token.ringFxWave')"
                @update:model-value="toggleRingEffect(RING_EFFECT_FLAGS.BACKGROUND_WAVE, $event)"
              />
              <DuiSwitch
                :model-value="hasRingEffect(RING_EFFECT_FLAGS.POP_OUT)"
                :label="t('game.windows.token.ringFxPopOut')"
                @update:model-value="toggleRingEffect(RING_EFFECT_FLAGS.POP_OUT, $event)"
              />
            </div>
          </template>
        </div>

        <!-- Preserved Delve Multi-Token Variants (Q11, with optional per-variant width/height/subjectSrc) -->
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
            class="cfg-stack variant-card"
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
                  @click="editor.pickAsset('image', (ref) => updateVariant(idx, { src: ref }))"
                />
              </div>
            </div>
            <div class="cfg-grid-3">
              <DuiNumberField
                :model-value="variant.width ?? null"
                :label="t('game.windows.token.variantWidth')"
                :min="0.5"
                :max="12"
                :step="0.5"
                nullable
                size="sm"
                @update:model-value="updateVariant(idx, { width: $event })"
              />
              <DuiNumberField
                :model-value="variant.height ?? null"
                :label="t('game.windows.token.variantHeight')"
                :min="0.5"
                :max="12"
                :step="0.5"
                nullable
                size="sm"
                @update:model-value="updateVariant(idx, { height: $event })"
              />
              <DuiTextField
                :model-value="variant.subjectSrc ?? ''"
                :label="t('game.windows.token.variantSubjectSrc')"
                size="sm"
                @update:model-value="updateVariant(idx, { subjectSrc: $event || null })"
              />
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
      </div>

      <!-- TAB 3: VISION (Sight + RBV Lock + All 15 Detection Modes) -->
      <div v-else-if="activeTab === 'vision'" class="cfg-stack">
        <div v-if="rbvActive" class="cfg-card rbv-banner">
          <div class="cfg-section-head">
            <span>{{ t('game.windows.token.rbvManagedNotice') }}</span>
            <DuiButton
              v-if="editor.openSystemSettings"
              size="sm"
              variant="secondary"
              icon="settings"
              @click="editor.openSystemSettings()"
            >
              {{ t('game.windows.token.openAutomationSettings') }}
            </DuiButton>
          </div>
        </div>

        <DuiSwitch
          :model-value="token.sight.enabled"
          :label="t('game.windows.token.sightEnabled')"
          @update:model-value="patchToken({ sight: { ...token.sight, enabled: $event } })"
        />
        <div class="cfg-grid-2">
          <DuiNumberField
            :model-value="token.sight.range"
            :disabled="rbvActive || !token.sight.enabled"
            :label="t('game.windows.token.sightRange')"
            :hint="t('game.windows.token.sightRangeHint')"
            :placeholder="t('game.windows.token.sightRangeNone')"
            nullable
            :min="0"
            :max="500"
            :step="5"
            size="sm"
            @update:model-value="patchToken({ sight: { ...token.sight, range: $event } }, 'tok:sr')"
          />
          <DuiNumberField
            :model-value="token.sight.angle"
            :disabled="rbvActive || !token.sight.enabled"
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
        <div class="cfg-grid-2">
          <DuiSelect
            :model-value="token.sight.visionMode"
            :disabled="rbvActive || !token.sight.enabled"
            :options="visionOptions"
            :label="t('game.windows.token.visionMode')"
            size="sm"
            @update:model-value="patchToken({ sight: { ...token.sight, visionMode: $event } })"
          />
          <DuiColorPicker
            :model-value="token.sight.color ?? '#ffffff'"
            :disabled="!token.sight.enabled"
            :label="t('game.windows.token.sightColor')"
            @update:model-value="
              patchToken(
                { sight: { ...token.sight, color: $event === '#ffffff' ? null : $event } },
                'tok:scol',
              )
            "
          />
        </div>
        <div class="cfg-grid-2">
          <DuiSlider
            :model-value="token.sight.attenuation"
            :disabled="rbvActive || !token.sight.enabled"
            :label="t('game.windows.token.sightAttenuation')"
            :min="0"
            :max="1"
            :step="0.05"
            @update:model-value="patchToken({ sight: { ...token.sight, attenuation: $event } })"
          />
          <DuiSlider
            :model-value="token.sight.brightness"
            :disabled="rbvActive || !token.sight.enabled"
            :label="t('game.windows.token.sightBrightness')"
            :min="-1"
            :max="1"
            :step="0.05"
            @update:model-value="patchToken({ sight: { ...token.sight, brightness: $event } })"
          />
          <DuiSlider
            :model-value="token.sight.saturation"
            :disabled="rbvActive || !token.sight.enabled"
            :label="t('game.windows.token.sightSaturation')"
            :min="-1"
            :max="1"
            :step="0.05"
            @update:model-value="patchToken({ sight: { ...token.sight, saturation: $event } })"
          />
          <DuiSlider
            :model-value="token.sight.contrast"
            :disabled="rbvActive || !token.sight.enabled"
            :label="t('game.windows.token.sightContrast')"
            :min="-1"
            :max="1"
            :step="0.05"
            @update:model-value="patchToken({ sight: { ...token.sight, contrast: $event } })"
          />
        </div>

        <div class="cfg-card">
          <div class="cfg-section-head">
            <span>{{ t('game.windows.token.detectionModesHeading') }}</span>
          </div>
          <div v-for="modeId in DETECTION_MODE_IDS" :key="modeId" class="cfg-list-item">
            <DuiSwitch
              :model-value="hasDetectionMode(modeId)"
              :disabled="rbvActive"
              :label="t(`game.windows.token.detectionModes.${modeId}`)"
              @update:model-value="toggleDetectionMode(modeId, $event)"
            />
            <DuiNumberField
              v-if="hasDetectionMode(modeId)"
              :model-value="detectionModeRange(modeId)"
              :disabled="rbvActive"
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

      <!-- TAB 4: LIGHTING (Basic / Animation / Advanced — all 18 Foundry LightConfig fields) -->
      <div v-else-if="activeTab === 'light'" class="cfg-stack">
        <div class="subtab-bar">
          <button
            type="button"
            class="subtab-btn"
            :class="{ active: lightSubTab === 'basic' }"
            @click="lightSubTab = 'basic'"
          >
            {{ t('game.windows.token.lightSubBasic') }}
          </button>
          <button
            type="button"
            class="subtab-btn"
            :class="{ active: lightSubTab === 'anim' }"
            @click="lightSubTab = 'anim'"
          >
            {{ t('game.windows.token.lightSubAnim') }}
          </button>
          <button
            type="button"
            class="subtab-btn"
            :class="{ active: lightSubTab === 'advanced' }"
            @click="lightSubTab = 'advanced'"
          >
            {{ t('game.windows.token.lightSubAdvanced') }}
          </button>
        </div>

        <template v-if="lightSubTab === 'basic'">
          <div class="cfg-grid-3">
            <DuiNumberField
              :model-value="token.light.bright"
              :label="t('game.windows.token.lightBright')"
              :min="0"
              :max="200"
              :step="5"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchToken({ light: { ...token.light, bright: $event } }, 'tok:lb')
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
                $event !== null &&
                patchToken({ light: { ...token.light, angle: $event } }, 'tok:la')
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
          </div>
          <div class="cfg-grid-2">
            <DuiSwitch
              :model-value="token.light.negative"
              :label="t('game.windows.token.lightNegative')"
              @update:model-value="setLightNegative"
            />
            <DuiNumberField
              v-if="token.light.negative"
              :model-value="token.light.darknessRank ?? 0"
              :label="t('game.windows.token.lightDarknessRank')"
              :min="0"
              :max="10"
              :step="1"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchToken({ light: { ...token.light, darknessRank: $event } }, 'tok:ldr')
              "
            />
          </div>
        </template>

        <template v-else-if="lightSubTab === 'anim'">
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
          <div class="cfg-grid-2">
            <DuiSlider
              :model-value="token.light.animation.speed"
              :label="t('game.windows.token.lightAnimSpeed')"
              :min="0"
              :max="10"
              :step="1"
              @update:model-value="
                patchToken({
                  light: { ...token.light, animation: { ...token.light.animation, speed: $event } },
                })
              "
            />
            <DuiSlider
              :model-value="token.light.animation.intensity"
              :label="t('game.windows.token.lightAnimIntensity')"
              :min="0"
              :max="10"
              :step="1"
              @update:model-value="
                patchToken({
                  light: {
                    ...token.light,
                    animation: { ...token.light.animation, intensity: $event },
                  },
                })
              "
            />
          </div>
          <DuiSwitch
            :model-value="token.light.animation.reverse"
            :label="t('game.windows.token.lightAnimReverse')"
            @update:model-value="
              patchToken({
                light: { ...token.light, animation: { ...token.light.animation, reverse: $event } },
              })
            "
          />
        </template>

        <template v-else>
          <div class="cfg-grid-2">
            <DuiSelect
              :model-value="token.light.coloration ?? 1"
              :options="colorationOptions"
              :label="t('game.windows.token.lightColoration')"
              size="sm"
              @update:model-value="patchToken({ light: { ...token.light, coloration: $event } })"
            />
            <DuiNumberField
              :model-value="token.light.priority ?? 0"
              :label="t('game.windows.token.lightPriority')"
              :min="0"
              :step="1"
              size="sm"
              @update:model-value="
                $event !== null && patchToken({ light: { ...token.light, priority: $event } })
              "
            />
          </div>
          <div class="cfg-grid-2">
            <DuiSlider
              :model-value="token.light.luminosity"
              :label="t('game.windows.token.lightLuminosity')"
              :min="0"
              :max="1"
              :step="0.05"
              @update:model-value="patchToken({ light: { ...token.light, luminosity: $event } })"
            />
            <DuiSlider
              :model-value="token.light.attenuation"
              :label="t('game.windows.token.lightAttenuation')"
              :min="0"
              :max="1"
              :step="0.05"
              @update:model-value="patchToken({ light: { ...token.light, attenuation: $event } })"
            />
            <DuiSlider
              :model-value="token.light.saturation"
              :label="t('game.windows.token.lightSaturation')"
              :min="-1"
              :max="1"
              :step="0.05"
              @update:model-value="patchToken({ light: { ...token.light, saturation: $event } })"
            />
            <DuiSlider
              :model-value="token.light.contrast"
              :label="t('game.windows.token.lightContrast')"
              :min="-1"
              :max="1"
              :step="0.05"
              @update:model-value="patchToken({ light: { ...token.light, contrast: $event } })"
            />
            <DuiSlider
              :model-value="token.light.shadows"
              :label="t('game.windows.token.lightShadows')"
              :min="0"
              :max="1"
              :step="0.05"
              @update:model-value="patchToken({ light: { ...token.light, shadows: $event } })"
            />
          </div>
          <div class="cfg-grid-2">
            <DuiSwitch
              :model-value="token.light.walls !== false"
              :label="t('game.windows.token.lightWalls')"
              @update:model-value="patchToken({ light: { ...token.light, walls: $event } })"
            />
            <DuiSwitch
              :model-value="Boolean(token.light.vision)"
              :label="t('game.windows.token.lightVision')"
              @update:model-value="patchToken({ light: { ...token.light, vision: $event } })"
            />
          </div>
          <div class="cfg-grid-2">
            <DuiSlider
              :model-value="token.light.darkness.min"
              :label="t('game.windows.token.lightDarknessMin')"
              :min="0"
              :max="1"
              :step="0.05"
              @update:model-value="
                patchToken({
                  light: { ...token.light, darkness: { ...token.light.darkness, min: $event } },
                })
              "
            />
            <DuiSlider
              :model-value="token.light.darkness.max"
              :label="t('game.windows.token.lightDarknessMax')"
              :min="0"
              :max="1"
              :step="0.05"
              @update:model-value="
                patchToken({
                  light: { ...token.light, darkness: { ...token.light.darkness, max: $event } },
                })
              "
            />
          </div>
        </template>
      </div>

      <!-- TAB 5: RESOURCES (Display Bars, Bar 1 / Bar 2 Attributes + Live Preview, v13 Turn Marker, Auras) -->
      <div v-else-if="activeTab === 'resources'" class="cfg-stack">
        <DuiSelect
          :model-value="token.displayBars ?? 'owner'"
          :options="displayOptions"
          :label="t('game.windows.token.displayBars')"
          size="sm"
          @update:model-value="patchToken({ displayBars: $event })"
        />

        <div class="cfg-grid-2">
          <div class="cfg-stack">
            <DuiSelect
              :model-value="token.bar1 ? (token.bar1.attribute ?? '') : 'attributes.hp'"
              :options="trackedBarOptions"
              :label="t('game.windows.token.bar1Attribute')"
              size="sm"
              @update:model-value="patchToken({ bar1: { attribute: $event || null } })"
            />
            <span v-if="bar1Preview" class="bar-preview-pill">
              {{ `${bar1Preview.value} / ${bar1Preview.max}` }}
            </span>
          </div>
          <div class="cfg-stack">
            <DuiSelect
              :model-value="token.bar2?.attribute ?? ''"
              :options="trackedBarOptions"
              :label="t('game.windows.token.bar2Attribute')"
              size="sm"
              @update:model-value="patchToken({ bar2: { attribute: $event || '' } })"
            />
            <span v-if="bar2Preview" class="bar-preview-pill">
              {{ `${bar2Preview.value} / ${bar2Preview.max}` }}
            </span>
          </div>
        </div>

        <div v-if="hpState" class="cfg-grid-2">
          <DuiNumberField
            :model-value="hpState.value"
            :label="t('game.windows.token.hpCurrent')"
            :min="0"
            :max="hpState.max"
            size="sm"
            @update:model-value="$event !== null && editHp($event)"
          />
          <!-- The maximum comes from the actor's sheet. -->
          <DuiNumberField
            :model-value="hpState.max"
            :label="t('game.windows.token.hpMax')"
            size="sm"
            disabled
          />
        </div>

        <!-- Foundry v13 Turn Marker Configuration -->
        <div class="cfg-card">
          <div class="cfg-section-head">
            <span>{{ t('game.windows.token.turnMarkerHeading') }}</span>
          </div>
          <div class="cfg-grid-2">
            <DuiSelect
              :model-value="token.turnMarker?.mode ?? 'default'"
              :options="turnMarkerModeOptions"
              :label="t('game.windows.token.turnMarkerMode')"
              size="sm"
              @update:model-value="
                patchToken({ turnMarker: { ...token.turnMarker, mode: $event } })
              "
            />
            <DuiSelect
              :model-value="token.turnMarker?.animation ?? 'spin'"
              :options="turnMarkerAnimOptions"
              :label="t('game.windows.token.turnMarkerAnim')"
              size="sm"
              @update:model-value="
                patchToken({ turnMarker: { ...token.turnMarker, animation: $event } })
              "
            />
          </div>
          <div v-if="token.turnMarker?.mode === 'custom'" class="cfg-pick-row">
            <DuiTextField
              :model-value="token.turnMarker.src ?? ''"
              :label="t('game.windows.token.turnMarkerSrc')"
              size="sm"
              data-testid="turn-marker-src"
              @update:model-value="
                patchToken(
                  { turnMarker: { ...token.turnMarker, src: $event || null } },
                  'tok:marker',
                )
              "
            />
            <DuiButton
              v-if="editor.pickAsset"
              size="sm"
              variant="secondary"
              @click="
                editor.pickAsset('image', (ref) =>
                  patchToken({ turnMarker: { ...token!.turnMarker, src: ref } }, 'tok:marker'),
                )
              "
            >
              <DuiIcon name="folder-open" :size="14" />
              {{ t('files.pickFromLibrary') }}
            </DuiButton>
          </div>
          <DuiSwitch
            :model-value="Boolean(token.turnMarker?.disposition)"
            :label="t('game.windows.token.turnMarkerDisposition')"
            @update:model-value="
              patchToken({ turnMarker: { ...token.turnMarker, disposition: $event } })
            "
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

    <!-- Canonical Foundry Footer: NO red Delete button in Prototype Mode! Explicit Submit / Cancel (+ Assign Token in Prototype) -->
    <div class="cfg-footer">
      <DuiButton
        v-if="!prototypeMode"
        variant="danger"
        icon="trash-2"
        size="sm"
        @click="editor.deleteAndClose('token', objectId, windowId)"
      >
        {{ t('game.windows.deleteObject') }}
      </DuiButton>
      <DuiButton
        v-else
        variant="secondary"
        icon="link"
        size="sm"
        :disabled="!hasSelectedCanvasToken"
        data-testid="token-assign-selected"
        @click="assignFromSelectedToken"
      >
        {{ t('game.windows.token.assignToken') }}
      </DuiButton>

      <div class="footer-right">
        <DuiButton variant="ghost" size="sm" @click="cancelAndRevert">
          {{ t('game.windows.token.cancel') }}
        </DuiButton>
        <DuiButton
          variant="primary"
          icon="check"
          size="sm"
          data-testid="token-submit-btn"
          @click="submitAndClose"
        >
          {{
            prototypeMode
              ? t('game.windows.token.updatePrototype')
              : t('game.windows.token.updateToken')
          }}
        </DuiButton>
      </div>
    </div>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
<style scoped>
.subtab-bar {
  display: flex;
  gap: 4px;
  padding: 2px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
}

.subtab-btn {
  flex: 1 1 0;
  height: 26px;
  border: 1px solid transparent;
  border-radius: var(--dui-radius-sm);
  background: transparent;
  color: var(--dui-text-secondary);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.subtab-btn.active {
  background: var(--dui-accent-soft-strong);
  border-color: var(--dui-accent);
  color: var(--dui-accent);
}

.rbv-banner {
  border-color: var(--dui-border-brass);
  background: var(--dui-accent-soft);
}

.alt-cycler {
  justify-content: center;
  align-items: center;
  gap: 8px;
}

.alt-count {
  font-size: 11px;
  font-weight: 700;
  color: var(--dui-text-secondary);
}

.variant-card {
  padding: 6px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
}

.bar-preview-pill {
  font-size: 11px;
  font-weight: 700;
  color: var(--dui-accent);
  font-variant-numeric: tabular-nums;
}

.footer-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}
</style>
