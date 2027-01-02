import {
  prototypeTokenName,
  withShownIcons,
  type ActorDocument,
  type TokenDocument,
} from '@delve/shared';
import type {
  MultiTokenSpawnSpec,
  TokenSyncContext,
  TokenSyncPatchResult,
  TokenSyncProvider,
} from '@delve/sdk';
import {
  isTroopNpc,
  livePreparation,
  preparePf2eActor,
  troopThresholdForHp,
  type CharacterDerivedData,
  type FamiliarDerivedData,
  type NpcDerivedData,
  type VehicleDerivedData,
} from '../actors/index.js';
import { conditionIcons, type LinkedCondition } from '../actors/conditionState.js';
import { specialResources } from '../crafting/resources.js';
import { focusPoolOf } from '../spells/index.js';
import { pf2eAuraToTokenAura } from '../combat/auras.js';
import { baseReachFt } from '../combat/tokenGeometry.js';
import { followsVisionRules, hearingRangeOf } from '../scene/environment.js';
import type { Pf2eAuraDefinition, TokenOverridesState } from '../rules/elements/index.js';

const SIZE_LINKABLE_TYPES = new Set(['character', 'npc', 'familiar', 'vehicle']);
const FORCE_LINKED_TYPES = new Set(['loot', 'party']);

function sizeToDimensions(size: string | undefined, actorType: string): number {
  switch (size) {
    case 'tiny':
      return 0.5;
    case 'lg':
      return 2;
    case 'huge':
      return 3;
    case 'grg':
      return 4;
    default:
      return actorType === 'vehicle' ? 2 : 1;
  }
}

/** `ActorSizePF2e#tokenDimensions`: troops are 2×2 per segment; vehicles use `details.space` / 5. */
function actorTokenDimensions(
  actor: ActorDocument,
  effectiveSize: string | undefined,
): { width: number; height: number; depth: number } {
  if (isTroopNpc(actor)) {
    return { width: 2, height: 2, depth: 2 };
  }
  if (actor.type === 'vehicle') {
    const space = (
      actor.system.details as
        { space?: { wide?: unknown; long?: unknown; high?: unknown } } | undefined
    )?.space;
    const wide = Number(space?.wide);
    const long = Number(space?.long);
    const high = Number(space?.high);
    if (Number.isFinite(wide) && wide > 0 && Number.isFinite(long) && long > 0) {
      return {
        width: Math.max(0.5, wide / 5),
        height: Math.max(0.5, long / 5),
        depth: Number.isFinite(high) && high > 0 ? Math.max(0.5, high / 5) : 1,
      };
    }
  }
  const dim = sizeToDimensions(effectiveSize, actor.type);
  return { width: dim, height: dim, depth: dim };
}

function allianceToDisposition(alliance: unknown, actorType: string): TokenDocument['disposition'] {
  if (alliance === 'party') return 'friendly';
  if (alliance === 'opposition') return 'hostile';
  if (alliance === null || alliance === 'neutral') return 'neutral';
  if (actorType === 'character' || actorType === 'familiar' || actorType === 'party') {
    return 'friendly';
  }
  if (actorType === 'npc' || actorType === 'hazard') return 'hostile';
  return 'neutral';
}

function extractActorSenses(actor: ActorDocument): Array<{ type: string; range: number | null }> {
  const out: Array<{ type: string; range: number | null }> = [];
  const derived = actor.system.derived as
    { senses?: Array<{ type: string; range?: number | null }> } | undefined;
  if (Array.isArray(derived?.senses)) {
    for (const s of derived.senses) {
      if (s?.type) out.push({ type: s.type.toLowerCase(), range: s.range ?? null });
    }
  }
  const sys = actor.system as Record<string, unknown>;
  const attrs = (sys.attributes as Record<string, unknown> | undefined) ?? {};
  const rawSenses = Array.isArray(attrs.senses)
    ? attrs.senses
    : Array.isArray(sys.senses)
      ? sys.senses
      : [];
  for (const s of rawSenses) {
    if (typeof s === 'string' && s.trim()) {
      const m = /^([a-z-]+)(?:\s+(\d+))?/i.exec(s.trim());
      if (m?.[1]) {
        out.push({ type: m[1].toLowerCase(), range: m[2] ? Number(m[2]) : null });
      }
    } else if (s && typeof s === 'object' && typeof (s as { type?: unknown }).type === 'string') {
      const so = s as { type: string; range?: number | null };
      out.push({ type: so.type.toLowerCase(), range: so.range ?? null });
    }
  }
  return out;
}

function extractConditionSlugs(actor: ActorDocument, token: TokenDocument): Set<string> {
  const set = new Set<string>();
  const sysConds = (actor.system.conditions as Record<string, unknown> | undefined) ?? {};
  for (const [k, v] of Object.entries(sysConds)) {
    if (v) set.add(k.toLowerCase());
  }
  for (const it of actor.items) {
    if (it.type === 'condition' && (it.system as { active?: boolean }).active !== false) {
      const slug = ((it.system as { slug?: string }).slug || it.name).toLowerCase();
      set.add(slug);
    }
  }
  for (const raw of token.statusEffects) {
    const slug = raw.split(':')[0]?.toLowerCase();
    if (slug) set.add(slug);
  }
  const { linkedConditions } = (actor.system.derived ?? {}) as {
    linkedConditions?: readonly LinkedCondition[];
  };
  for (const { slug } of linkedConditions ?? []) set.add(slug);
  return set;
}

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** A token field changed by a rule element: the value to go back to and the one that was put in place. */
interface OverrideBackup<T> {
  original: T;
  applied: T;
}

/**
 * Kept in `flags.pf2e._gmTokenOverrides`: Foundry never saves these overrides, Delve writes them into the
 * token, so the original has to be stored to come back when the effect ends. `_gm` keys never reach players.
 */
interface TokenOverrideBackups {
  name?: OverrideBackup<string>;
  image?: OverrideBackup<{ src: string; assetHash: string | null }>;
  /** Magnitudes of the texture scale; the sign (mirroring) stays with the token. */
  scale?: OverrideBackup<{ x: number; y: number }>;
  tint?: OverrideBackup<string | null>;
  alpha?: OverrideBackup<number>;
  ring?: OverrideBackup<TokenDocument['ring']>;
  light?: OverrideBackup<TokenDocument['light']>;
}

/** Value without the override: what the user has set, even if it was changed while the override was active. */
function valueWithoutOverride<T>(
  current: T,
  wanted: T | undefined,
  backup: OverrideBackup<T> | undefined,
  /** For tokens overridden before originals were stored. */
  fallback: T,
): T {
  if (backup) return sameJson(current, backup.applied) ? backup.original : current;
  return wanted !== undefined && sameJson(current, wanted) ? fallback : current;
}

/**
 * Canonical PF2e Token Synchronization Provider (`foundryvtt/pf2e` 1-в-1):
 * - Actor-type PrototypeToken defaults (`character`/`familiar`/`loot`/`party` linked, `loot`/`party` force-linked)
 * - Size linking (`flags.pf2e.linkToActorSize`) + Small `0.8` Autoscale (`flags.pf2e.autoscale`) preserving mirror sign
 * - Rules-Based Vision (RBV): actor senses + `blinded`/`deafened` -> `token.sight` & `token.detectionModes`
 * - Alliance <-> Disposition (unless token has `disposition === 'secret'`)
 * - Live `derived.tokenOverrides` (`TokenImage`, `TokenName`, `TokenLight`, `TokenEffectIcon`)
 * - Live `derived.auras` -> `TokenDocument.auras` (preserving manual non-system auras)
 * - Hiding of empty `loot` tokens (`system.hiddenWhenEmpty`) and showing them again once filled
 * - Tracked Bar 1 / Bar 2 attributes (HP, Stamina, Shield, Focus, Resolve, SpecialResources)
 * - Per-action movement speed lookup for Foundry v13 Drag Ruler
 */
/** Whether an ability lets the creature pass all terrain of this grade as if it were normal. */
function ignoresTerrain(actor: ActorDocument, grade: 'difficult' | 'greater'): boolean {
  const prepared =
    actor.system.derived !== undefined ? actor : preparePf2eActor(actor, livePreparation());
  const { synthetics } = (prepared.system.derived ?? {}) as Partial<CharacterDerivedData>;
  return (synthetics?.activeEffectLikes ?? []).some(({ path, value }) => {
    const { environment, feature } = (value ?? {}) as { environment?: unknown; feature?: unknown };
    return (
      path === `system.movement.terrain.${grade}.ignored` &&
      environment === 'all' &&
      feature === 'all'
    );
  });
}

export const PF2E_TOKEN_SYNC_PROVIDER: TokenSyncProvider = {
  id: 'pf2e-token-sync',
  usesSecretDispositionOnly: true,

  getDefaultPrototypeToken(actor: ActorDocument): Partial<ActorDocument['prototypeToken']> {
    const type = actor.type;
    const size = ((actor.system.traits as { size?: string } | undefined)?.size ?? 'med') as string;
    const dims = actorTokenDimensions(actor, size);
    const scale = size === 'sm' ? 0.8 : 1;
    const linkableSize = SIZE_LINKABLE_TYPES.has(type);
    const alliance = (actor.system.details as { alliance?: unknown } | undefined)?.alliance;

    return {
      name: actor.name,
      actorLink:
        !isTroopNpc(actor) &&
        (type === 'character' || type === 'familiar' || type === 'party' || type === 'loot'),
      width: dims.width,
      height: dims.height,
      depth: dims.depth,
      disposition: allianceToDisposition(alliance, type),
      ...(type === 'party' || type === 'loot'
        ? { bar1: { attribute: null }, bar2: { attribute: null }, bars: [] }
        : {}),
      texture: {
        ...actor.prototypeToken.texture,
        src: actor.prototypeToken.texture.src || actor.img || '',
        scaleX: scale,
        scaleY: scale,
      },
      sight: {
        ...actor.prototypeToken.sight,
        enabled: type === 'character' || type === 'familiar' || type === 'party',
        range: type === 'party' ? 0 : actor.prototypeToken.sight.range,
      },
      flags: {
        ...(actor.prototypeToken.flags ?? {}),
        pf2e: {
          ...((actor.prototypeToken.flags?.pf2e as Record<string, unknown> | undefined) ?? {}),
          linkToActorSize: linkableSize,
          autoscale: linkableSize,
        },
      },
    };
  },

  getMultiTokenSpawn(actor: ActorDocument): MultiTokenSpawnSpec | null {
    if (actor.type !== 'npc') return null;
    const prepared =
      actor.system.derived !== undefined ? actor : preparePf2eActor(actor, livePreparation());
    const derived = prepared.system.derived as NpcDerivedData | undefined;
    const thresholds = derived?.thresholds ?? [];
    if (thresholds.length === 0) return null;
    const matched = troopThresholdForHp(thresholds, derived?.currentHp ?? 0);
    const count = Math.max(1, Math.min(4, matched?.segments ?? 1));
    return {
      count,
      offsets: [
        [1, 0],
        [0, 1],
        [1, 1],
      ],
      forceUnlinked: true,
      buildFlags: (group) => ({ pf2e: { troop: { id: group.id, linked: group.linked } } }),
    };
  },

  isForceUnlinked(actor: ActorDocument): boolean {
    return isTroopNpc(actor);
  },

  syncTokenFromActor(
    token: TokenDocument,
    actor: ActorDocument,
    ctx: TokenSyncContext = {},
  ): TokenSyncPatchResult {
    const prepared =
      actor.system.derived !== undefined ? actor : preparePf2eActor(actor, livePreparation());
    const sys = prepared.system as Record<string, unknown>;
    const derived = (sys.derived as Record<string, unknown> | undefined) ?? {};
    const pf2eFlags = (token.flags?.pf2e as Record<string, unknown> | undefined) ?? {};

    const nextFlags: Record<string, unknown> = { ...pf2eFlags };
    const variant = token.variants.find((v) => v.id === token.activeVariantId) ?? null;
    const proto = actor.prototypeToken;

    const effectiveSize =
      (derived.effectiveSize as string | undefined) ??
      (sys.traits as { size?: string } | undefined)?.size ??
      'med';
    const dims = actorTokenDimensions(prepared, effectiveSize);

    // Tokens of linkable actors are linked unless told otherwise. A token without the flag that already has
    // a size of its own was resized by the user: it is recorded as not linked instead of being reset.
    let linkToActorSize = Boolean(pf2eFlags.linkToActorSize);
    if (pf2eFlags.linkToActorSize === undefined && SIZE_LINKABLE_TYPES.has(prepared.type)) {
      const untouched =
        (token.width === 1 && token.height === 1) ||
        (token.width === dims.width && token.height === dims.height);
      linkToActorSize = Boolean(ctx.isCreate) || untouched;
      nextFlags.linkToActorSize = linkToActorSize;
    }
    const autoscale =
      ctx.autoscale !== false &&
      (pf2eFlags.autoscale !== undefined ? Boolean(pf2eFlags.autoscale) : linkToActorSize);

    const patch: Partial<TokenDocument> = {};
    const troopUnlinked = isTroopNpc(prepared);
    // Troop tokens are always synthetic (`TokenDocumentPF2e#_preUpdate`).
    if (troopUnlinked && token.actorLink) {
      patch.actorLink = false;
    }

    // 1. Link to Actor Size; a size set for the active token image wins
    if (linkToActorSize) {
      if (token.width !== dims.width && (variant?.width ?? null) === null) patch.width = dims.width;
      if (token.height !== dims.height && (variant?.height ?? null) === null) {
        patch.height = dims.height;
      }
      if (token.depth !== dims.depth) patch.depth = dims.depth;
    }

    // 2. Alliance -> Disposition (preserve explicit `secret` disposition!)
    if (token.disposition !== 'secret') {
      const alliance = (sys.details as { alliance?: unknown } | undefined)?.alliance;
      if (alliance !== undefined) {
        const mapped = allianceToDisposition(alliance, prepared.type);
        if (token.disposition !== mapped) patch.disposition = mapped;
      }
    }

    // 3. Rules-Based Vision (RBV): sync Actor senses & blinded/deafened -> sight & detectionModes
    //    Like the system, only for tokens whose vision is enabled: switching it off is the GM's choice
    if (
      followsVisionRules(ctx.scene, ctx.rulesBasedVision !== false) &&
      token.sight.enabled &&
      (prepared.type === 'character' || prepared.type === 'npc' || prepared.type === 'familiar')
    ) {
      const conds = extractConditionSlugs(prepared, token);
      const senses = extractActorSenses(prepared);
      const isBlinded = conds.has('blinded');
      const isDeafened = conds.has('deafened');

      const hasGreaterDv = senses.some(
        (s) => s.type === 'greater-darkvision' || s.type === 'greaterdarkvision',
      );
      const dvSense = senses.find((s) => s.type === 'darkvision');
      const hasLlv = senses.some(
        (s) => s.type === 'low-light-vision' || s.type === 'lowlightvision',
      );
      const tremorSense = senses.find((s) => s.type === 'tremorsense');
      const scentSense = senses.find((s) => s.type === 'scent');
      const seeInvSense = senses.find(
        (s) => s.type === 'see-invisibility' || s.type === 'seeinvisibility',
      );
      const trueSense = senses.find((s) => s.type === 'truesight' || s.type === 'true-seeing');
      const blindSense = senses.find((s) => s.type === 'blindsight' || s.type === 'thoughtsense');

      /** How far it sees in the dark; `null` without limit. */
      const darkRange = hasGreaterDv ? null : dvSense ? (dvSense.range ?? null) : 0;
      const nextSight = { ...token.sight };
      if (isBlinded) {
        nextSight.visionMode = 'blindness';
        nextSight.range = 0;
        nextSight.saturation = -1;
      } else if (hasGreaterDv || dvSense) {
        nextSight.visionMode = 'darkvision';
        nextSight.range = darkRange;
        nextSight.saturation = -1;
      } else if (hasLlv) {
        nextSight.visionMode = 'lightAmplification';
        nextSight.range = 0;
        nextSight.saturation = 0;
      } else {
        nextSight.visionMode = 'basic';
        nextSight.range = 0;
        nextSight.saturation = 0;
      }
      if (!sameJson(nextSight, token.sight)) patch.sight = nextSight;

      const detModes: TokenDocument['detectionModes'] = [];
      if (!isBlinded) {
        detModes.push({ id: 'lightPerception', enabled: true, range: null });
        detModes.push({ id: 'basicSight', enabled: true, range: darkRange });
        if (hasLlv) detModes.push({ id: 'lowLightVision', enabled: true, range: null });
        if (dvSense) detModes.push({ id: 'darkvision', enabled: true, range: dvSense.range });
        if (hasGreaterDv) detModes.push({ id: 'greaterDarkvision', enabled: true, range: null });
        if (seeInvSense)
          detModes.push({ id: 'seeInvisibility', enabled: true, range: seeInvSense.range });
        if (trueSense)
          detModes.push({ id: 'truesight', enabled: true, range: trueSense.range ?? 60 });
      }
      if (!isDeafened) {
        detModes.push({ id: 'hearing', enabled: true, range: hearingRangeOf(ctx.scene) });
      }
      if (tremorSense) {
        detModes.push({ id: 'feelTremor', enabled: true, range: tremorSense.range ?? 30 });
      }
      if (scentSense) {
        detModes.push({ id: 'scent', enabled: true, range: scentSense.range ?? 30 });
      }
      if (blindSense) {
        detModes.push({ id: 'blindsight', enabled: true, range: blindSense.range ?? 30 });
      }
      if (!sameJson(detModes, token.detectionModes)) patch.detectionModes = detModes;
    }

    // 4. Token Rule Element Overrides (`TokenImage`, `TokenName`, `TokenLight`) and Small autoscale.
    //    Every override is taken back when the rule element is gone.
    const overrides = derived.tokenOverrides as TokenOverridesState | undefined;
    const backups =
      (pf2eFlags._gmTokenOverrides as TokenOverrideBackups | undefined) ??
      ({} as TokenOverrideBackups);
    const nextBackups: TokenOverrideBackups = {};

    const wantedName = overrides?.name || undefined;
    const baseName = valueWithoutOverride(
      token.name,
      wantedName,
      backups.name,
      prototypeTokenName(actor),
    );
    if (wantedName) nextBackups.name = { original: baseName, applied: wantedName };
    if ((wantedName ?? baseName) !== token.name) patch.name = wantedName ?? baseName;

    const wantedImage = overrides?.image ? { src: overrides.image, assetHash: null } : undefined;
    const baseImage = valueWithoutOverride(
      { src: token.texture.src, assetHash: token.texture.assetHash },
      wantedImage,
      backups.image,
      variant?.src
        ? { src: variant.src, assetHash: variant.assetHash }
        : { src: proto.texture.src || actor.img, assetHash: proto.texture.assetHash },
    );
    if (wantedImage) nextBackups.image = { original: baseImage, applied: wantedImage };

    const wantedScale =
      overrides?.scale !== undefined ? { x: overrides.scale, y: overrides.scale } : undefined;
    const baseScale = valueWithoutOverride(
      { x: Math.abs(token.texture.scaleX), y: Math.abs(token.texture.scaleY) },
      wantedScale,
      backups.scale,
      {
        x: Math.abs(variant?.scaleX ?? proto.texture.scaleX),
        y: Math.abs(variant?.scaleY ?? proto.texture.scaleY),
      },
    );
    if (linkToActorSize && autoscale) {
      // Small creatures are drawn at 0.8; a scale chosen for the active token image is left alone
      const target = effectiveSize === 'sm' ? 0.8 : 1;
      const isOwnScale = (scale: number | undefined): boolean =>
        scale !== undefined && Math.abs(Math.abs(scale) - 1) > 1e-3;
      if (!isOwnScale(variant?.scaleX)) baseScale.x = target;
      if (!isOwnScale(variant?.scaleY)) baseScale.y = target;
    }
    if (wantedScale) nextBackups.scale = { original: baseScale, applied: wantedScale };

    /** The value a rule puts in place of that of the token, which is kept to come back later. */
    const overridden = <K extends 'tint' | 'alpha' | 'ring' | 'light', T>(
      key: K,
      current: T,
      wanted: T | undefined,
      fallback: T,
    ): T => {
      const backup = backups[key] as OverrideBackup<T> | undefined;
      const original = valueWithoutOverride(current, wanted, backup, fallback);
      if (wanted === undefined) return original;
      (nextBackups as Record<K, OverrideBackup<T>>)[key] = { original, applied: wanted };
      return wanted;
    };

    const nextScale = wantedScale ?? baseScale;
    const nextTexture = {
      ...token.texture,
      ...(wantedImage ?? baseImage),
      tint: overridden('tint', token.texture.tint, overrides?.tint, proto.texture.tint),
      scaleX: token.texture.scaleX < 0 ? -nextScale.x : nextScale.x,
      scaleY: token.texture.scaleY < 0 ? -nextScale.y : nextScale.y,
    };
    if (!sameJson(nextTexture, token.texture)) patch.texture = nextTexture;

    const alpha = overridden('alpha', token.alpha, overrides?.alpha, proto.alpha);
    if (alpha !== token.alpha) patch.alpha = alpha;
    const ring = overridden('ring', token.ring, overrides?.ring, proto.ring);
    if (!sameJson(ring, token.ring)) patch.ring = ring;
    const light = overridden('light', token.light, overrides?.light, proto.light);
    if (!sameJson(light, token.light)) patch.light = light;

    if (Object.keys(nextBackups).length > 0) nextFlags._gmTokenOverrides = nextBackups;
    else delete nextFlags._gmTokenOverrides;

    // 5. Sync `derived.auras` (PF2e Aura Rule Elements) onto `token.auras`, keeping manual non-system auras intact
    const derivedAuras = (derived.auras as readonly Pf2eAuraDefinition[] | undefined) ?? [];
    const manualAuras = token.auras.filter((a) => !a.systemSlug);
    const { alliance } = (sys.details as { alliance?: unknown } | undefined) ?? {};
    const isAlly = allianceToDisposition(alliance, prepared.type) === 'friendly';
    const systemAuras = derivedAuras.map((aura) =>
      pf2eAuraToTokenAura(aura, { isAlly, userColor: ctx.userColor }),
    );
    const nextAuras = [...manualAuras, ...systemAuras];
    if (JSON.stringify(nextAuras) !== JSON.stringify(token.auras)) {
      patch.auras = nextAuras;
    }

    // 6. Empty loot (`LootPF2e#toggleTokenHiding`): only with "hide when empty" on, never for merchants.
    //    Only tokens hidden for being empty are shown again.
    if (
      prepared.type === 'loot' &&
      sys.lootSheetType !== 'Merchant' &&
      sys.hiddenWhenEmpty === true
    ) {
      const coins =
        (sys.coins as Record<'pp' | 'gp' | 'sp' | 'cp', number> | undefined) ?? undefined;
      const coinTotal = coins
        ? Number(coins.pp ?? 0) +
          Number(coins.gp ?? 0) +
          Number(coins.sp ?? 0) +
          Number(coins.cp ?? 0)
        : 0;
      if (prepared.items.length === 0 && coinTotal <= 0) {
        if (!token.hidden) patch.hidden = true;
        nextFlags.autoHidden = true;
      } else if (pf2eFlags.autoHidden) {
        if (token.hidden) patch.hidden = false;
        delete nextFlags.autoHidden;
      }
    }

    // Players without access to the sheet cannot derive conditions: the token tells them
    const nextTokenFlags = withShownIcons(
      sameJson(nextFlags, pf2eFlags) ? token.flags : { ...token.flags, pf2e: nextFlags },
      conditionIcons((derived.linkedConditions as readonly LinkedCondition[]) ?? [], prepared),
    );
    if (!sameJson(nextTokenFlags, token.flags)) patch.flags = nextTokenFlags;

    return {
      tokenPatch: Object.keys(patch).length > 0 ? patch : undefined,
      defaultActorLink:
        !troopUnlinked &&
        (prepared.type === 'character' ||
          prepared.type === 'familiar' ||
          prepared.type === 'party' ||
          prepared.type === 'loot'),
      forceActorLink: FORCE_LINKED_TYPES.has(prepared.type),
      forceUnlinked: troopUnlinked,
    };
  },

  getTrackedAttributeOptions(
    actor: ActorDocument | null,
    locale: 'ru' | 'en',
  ): ReadonlyArray<{ readonly value: string; readonly label: string }> {
    const isRu = locale === 'ru';
    const opts: Array<{ value: string; label: string }> = [
      { value: 'attributes.hp', label: isRu ? 'Очки здоровья (HP)' : 'Hit Points (HP)' },
      { value: 'attributes.shield.hp', label: isRu ? 'ОЗ щита (Shield HP)' : 'Shield HP' },
      { value: 'attributes.hp.sp', label: isRu ? 'Выносливость (Stamina)' : 'Stamina Points (SP)' },
      { value: 'resources.focus', label: isRu ? 'Очки фокуса (Focus)' : 'Focus Points' },
      { value: 'resources.resolve', label: isRu ? 'Решимость (Resolve)' : 'Resolve Points' },
    ];
    if (actor) {
      const prepared =
        actor.system.derived !== undefined ? actor : preparePf2eActor(actor, livePreparation());
      for (const res of specialResources(prepared, isRu ? 'ru' : 'en')) {
        opts.push({ value: `resources.${res.slug}`, label: res.label });
      }
    }
    return opts;
  },

  getBarActionId(attribute: string, value: number, current: number): string | null {
    if (attribute === 'attributes.hp.sp') return `set-stamina:${value}`;
    if (attribute === 'resources.resolve') return `set-resolve:${value}`;
    if (attribute === 'resources.focus') return `set-focus:${value}`;
    if (!attribute.startsWith('resources.')) return null;
    return `adjust-resource:${attribute.slice('resources.'.length)}:${value - current}`;
  },

  readBarAttribute(actor: ActorDocument, attribute: string) {
    const prepared =
      actor.system.derived !== undefined ? actor : preparePf2eActor(actor, livePreparation());
    const sys = prepared.system as Record<string, unknown>;
    const attrs = (sys.attributes as Record<string, unknown> | undefined) ?? {};
    const derived = (sys.derived as Record<string, unknown> | undefined) ?? {};

    if (attribute === 'attributes.hp') {
      const hpObj = (attrs.hp ?? sys.hp) as
        { value?: number; max?: number; temp?: number } | undefined;
      const value =
        typeof derived.currentHp === 'number' ? derived.currentHp : Number(hpObj?.value ?? 0);
      const max = typeof derived.maxHp === 'number' ? derived.maxHp : Number(hpObj?.max ?? 0);
      const temp = typeof derived.tempHp === 'number' ? derived.tempHp : Number(hpObj?.temp ?? 0);
      const shield = derived.shield as { hp?: number } | null | undefined;
      if (max <= 0) return null;
      return { value, max, temp, shield: shield?.hp, editable: true };
    }

    if (attribute === 'attributes.hp.sp') {
      const sp = (derived.stamina ?? attrs.sp) as { value?: number; max?: number } | undefined;
      if (!sp || !sp.max || sp.max <= 0) return null;
      return { value: Number(sp.value ?? 0), max: Number(sp.max), editable: true };
    }

    if (attribute === 'attributes.shield.hp') {
      const sh = derived.shield as { hp?: number; maxHp?: number } | null | undefined;
      if (sh && sh.maxHp && sh.maxHp > 0) {
        return { value: Number(sh.hp ?? 0), max: Number(sh.maxHp), editable: true };
      }
      const shieldItem = prepared.items.find(
        (it) =>
          it.type === 'shield' &&
          ((it.system as Record<string, unknown>).equipped === true ||
            (it.system as Record<string, unknown>).carryType === 'held' ||
            (it.system as Record<string, unknown>).carryType === 'worn'),
      );
      if (!shieldItem) return null;
      const shHp = (shieldItem.system as { hp?: { value?: number; max?: number } }).hp;
      if (!shHp || !shHp.max || shHp.max <= 0) return null;
      return { value: Number(shHp.value ?? 0), max: Number(shHp.max), editable: true };
    }

    if (attribute === 'resources.focus') {
      const pool = focusPoolOf(actor);
      return pool.max > 0 ? { ...pool, editable: true } : null;
    }

    if (attribute === 'resources.resolve') {
      const st = derived.stamina as { resolve?: { value?: number; max?: number } } | undefined;
      const rp = st?.resolve ?? (attrs.resolve as { value?: number; max?: number } | undefined);
      if (!rp || !rp.max || rp.max <= 0) return null;
      return { value: Number(rp.value ?? 0), max: Number(rp.max), editable: true };
    }

    if (attribute.startsWith('resources.')) {
      const slug = attribute.slice('resources.'.length);
      const res = specialResources(actor, 'en').find((it) => it.slug === slug);
      return res && res.max > 0 ? { value: res.value, max: res.max, editable: true } : null;
    }

    return null;
  },

  /** `TerrainDataPF2e`: difficult terrain adds 5 feet to a square and greater 10, whatever way it is entered. */
  getTerrainCost(actor, { distance, difficulty, gridDistance }): number {
    const grade = Math.min(3, Math.max(1, Math.trunc(difficulty)));
    const added = (grade - 1) * gridDistance;
    if (added === 0 || !actor) return distance + added;
    const ignoresDifficult = ignoresTerrain(actor, 'difficult');
    if (grade === 2) return distance + (ignoresDifficult ? 0 : added);
    const share = ignoresTerrain(actor, 'greater') ? 0 : ignoresDifficult ? 0.5 : 1;
    return distance + added * share;
  },

  getMovementSpeed(actor: ActorDocument, action: TokenDocument['movementAction']): number {
    if (action === 'crawl') return 5;
    const prepared =
      actor.system.derived !== undefined ? actor : preparePf2eActor(actor, livePreparation());
    let speeds: Record<string, number> = {};
    if (prepared.type === 'character') {
      speeds = (prepared.system.derived as CharacterDerivedData).speeds as unknown as Record<
        string,
        number
      >;
    } else if (prepared.type === 'npc') {
      speeds = (prepared.system.derived as NpcDerivedData).speeds ?? {};
    } else if (prepared.type === 'familiar') {
      speeds = ((prepared.system.derived as FamiliarDerivedData).speeds ?? {}) as Record<
        string,
        number
      >;
    } else if (prepared.type === 'vehicle') {
      speeds = ((prepared.system.derived as VehicleDerivedData).speeds ?? {}) as Record<
        string,
        number
      >;
    } else {
      const raw = (prepared.system.attributes as { speed?: Record<string, number> } | undefined)
        ?.speed;
      if (raw) speeds = raw;
    }
    if (action === 'fly' && speeds.fly && speeds.fly > 0) return speeds.fly;
    if (action === 'swim' && speeds.swim && speeds.swim > 0) return speeds.swim;
    if (action === 'climb' && speeds.climb && speeds.climb > 0) return speeds.climb;
    if (action === 'burrow' && speeds.burrow && speeds.burrow > 0) return speeds.burrow;
    return Math.max(5, Number(speeds.land ?? 25) || 25);
  },
};

/** Creatures and parties that open doors. */
const DOOR_USERS: ReadonlySet<string> = new Set(['character', 'npc', 'familiar', 'party']);

/**
 * `DoorControlPF2e`: how far a creature reaches to a door. One without any reach still opens the doors
 * of the squares next to it.
 */
export function doorReachFt(actor: ActorDocument, token: TokenDocument): number | null {
  if (!DOOR_USERS.has(actor.type)) return null;
  const prepared = actor.system.derived ? actor : preparePf2eActor(actor, livePreparation());
  return Math.max(5, baseReachFt(token, prepared, 'manipulate'));
}
