import type { ActorDocument, TokenDocument } from '@delve/shared';
import type {
  AuraAutomationAction,
  AuraAutomationInput,
  CombatAutomationProvider,
  CombatTurnTickInput,
  CombatTurnTickMessage,
  CombatTurnTickResult,
  EffectTrackInput,
  EffectTrackResult,
} from '@delve/sdk';
import {
  preparePf2eActor,
  type CharacterDerivedData,
  bestTempHp,
  tempHpMessage,
} from '../actors/index.js';
import { slugifyPf2e } from '../constants/index.js';
import {
  CONDITION_CATALOG,
  normalizeConditionSlug,
  processTurnEndConditions,
  processTurnStartConditions,
  type ConditionSlug,
} from '../conditions/index.js';
import {
  auraGroupKey,
  buildAuraItems,
  evaluateAuraItems,
  groupAuraTokens,
  isItemEffectRef,
  missingAuraRefs,
  parseCompendiumRef,
  pf2eEffectLibrary,
  type AuraActorGroup,
} from '../effects/index.js';
import { damageCategoryOptions, damageTypeOptions } from '../damage/index.js';
import {
  DIALOG_MODIFIER_TYPES,
  partOptions,
  payReroll,
  prepareCheck,
  prepareDamage,
  rerollResources,
  stackModifiers,
} from '../checks/index.js';
import { rollDataOf } from '../checks/rollData.js';
import type { Pf2eAuraDefinition, RuleElementSynthetics } from '../rules/elements/index.js';
import { Pf2eAuraAutomationEngine, type AuraEffectAction } from './auras.js';
import { readActorVitals, resolveTokenFlankingReach, tokenToGeometry } from './tokenGeometry.js';
import { ROUND_SECONDS, trackEffects } from '../effects/effectClock.js';
import { PF2E_CONDITION_VISUALS } from '../icons/iconResolver.js';
import { applyDamage, blockingShields, undoDamage } from './applyDamage.js';
import { companionsOf, deathNotes, onEncounterEvent, settleBadges } from './encounterEvents.js';
import { persistentDamageName, persistentDamageRoll, worstOfEachType } from './persistentDamage.js';
import { dyingLimitsOf } from './dying.js';
import { fastHealingRoll, recoveryCheckRoll } from './turnRolls.js';
import { buildPersistencePatches, readPersistentDamage, statusEffectsOf } from './persistence.js';
import {
  concernsTarget,
  setsInitiative,
  conditionsOf as statusEffectsToConditionMap,
  resolveCheckOutcome,
} from '../actions/checkOutcome.js';

const auraEngine = new Pf2eAuraAutomationEngine();
let auraSceneId: string | null = null;

function readSaves(actor: ActorDocument | null): Record<'fortitude' | 'reflex' | 'will', number> {
  const saves = (actor?.system.derived as Partial<CharacterDerivedData> | undefined)?.saves;
  return {
    fortitude: saves?.fortitude?.totalModifier ?? 0,
    reflex: saves?.reflex?.totalModifier ?? 0,
    will: saves?.will?.totalModifier ?? 0,
  };
}

/**
 * What the engine handles itself: conditions, and compendium effects that depend on a saving throw.
 * Other compendium effects follow from the position of the tokens (`evaluateAuraItems`).
 */
function engineAuras(auras: readonly Pf2eAuraDefinition[]): Pf2eAuraDefinition[] {
  return auras.map((aura) => ({
    ...aura,
    effects: aura.effects
      .filter((effect) => effect.save || !isItemEffectRef(effect.slug))
      .map((effect) => {
        const ref = isItemEffectRef(effect.slug) ? null : parseCompendiumRef(effect.slug);
        const slug = ref ? (normalizeConditionSlug(slugifyPf2e(ref.key)) ?? effect.slug) : effect.slug;
        return { ...effect, slug };
      }),
  }));
}

/** A failed save against a compendium effect gives the item; leaving is handled by position. */
function saveActionToItems(
  action: AuraEffectAction,
  groups: readonly AuraActorGroup[],
  tokens: readonly TokenDocument[],
  locale: 'ru' | 'en',
): AuraAutomationAction[] {
  if (!isItemEffectRef(action.effectSlug)) return [action];
  if (action.kind === 'remove') return [];
  if (action.kind !== 'apply') return [action];
  const groupOf = (tokenId: string): AuraActorGroup | undefined => {
    const token = tokens.find((t) => t.id === tokenId);
    return token && groups.find((g) => g.key === auraGroupKey(token));
  };
  const source = groupOf(action.sourceTokenId);
  const target = groupOf(action.targetTokenId);
  const from = tokens.find((t) => t.id === action.sourceTokenId);
  const effect = source?.effects.find((e) => e.save && e.aura.slug === action.auraSlug);
  if (!source || !target || !from || !effect) return [];
  const addItems = buildAuraItems(
    source,
    from,
    target,
    effect,
    action.effectSlug,
    locale,
    !effect.events.includes('enter'),
  );
  return addItems.length > 0 ? [{ ...action, addItems }] : [];
}

function evaluateAuras(input: AuraAutomationInput): readonly AuraAutomationAction[] {
  const actors = new Map<string, ActorDocument | null>();
  const actorOf = (token: TokenDocument): ActorDocument | null => {
    const known = actors.get(token.id);
    if (known !== undefined) return known;
    const raw = input.getActor(token);
    const actor = raw && raw.system.derived === undefined ? preparePf2eActor(raw) : raw;
    actors.set(token.id, actor);
    return actor;
  };
  const locale = input.locale ?? 'ru';
  const groups = groupAuraTokens(input.tokens, actorOf);
  const missing = missingAuraRefs(groups);
  if (missing.length > 0) {
    const loaded = pf2eEffectLibrary.load(missing);
    if (input.onReady) {
      // The whole check waits: nothing may be recorded or rolled twice
      void loaded.then(input.onReady);
      return [];
    }
  }

  const primeOnly = auraSceneId !== input.sceneId;
  if (primeOnly) {
    auraEngine.resetMembership();
    auraSceneId = input.sceneId;
  }
  const participants = input.tokens.map((token) => {
    const actor = actorOf(token);
    return {
      ...tokenToGeometry(token, actor),
      name: token.name,
      hidden: token.hidden,
      saves: readSaves(actor),
      auras: engineAuras(
        (actor?.system.derived as Partial<CharacterDerivedData> | undefined)?.auras ?? [],
      ),
    };
  });

  const itemActions = evaluateAuraItems({
    groups,
    isInside: input.isInside,
    event: input.event,
    locale,
  });
  const engineActions = auraEngine.evaluate(participants, {
    gridSize: input.gridSize,
    gridDistance: input.gridDistance,
    worldTimeSeconds: input.worldTimeSeconds,
    isInside: input.isInside,
    primeOnly,
    turnEvent: input.event,
  }).actions;
  return [
    ...engineActions.flatMap((a) => saveActionToItems(a, groups, input.tokens, locale)),
    ...itemActions,
  ];
}

/** Time passes for the effects of a creature; those just put on it get their rolled values first. */
function trackItems(input: EffectTrackInput): EffectTrackResult | null {
  const { items: settled, rolls } = settleBadges(input.actor);
  if (settled.length === 0) return trackEffects(input);
  const versions = new Map(settled.map((item) => [item.id, item]));
  const items = input.actor.items.map((item) => versions.get(item.id) ?? item);
  const tracked = trackEffects({ ...input, actor: { ...input.actor, items } });
  for (const item of tracked?.items ?? []) versions.set(item.id, item);
  for (const id of tracked?.removeItemIds ?? []) versions.delete(id);
  return {
    items: [...versions.values()],
    removeItemIds: tracked?.removeItemIds ?? [],
    endConditions: tracked?.endConditions ?? [],
    rolls,
  };
}

/** Our own help with turns: the rules leave it to the players to count actions and lower Frightened. */
const helpsWithTurns = (input: CombatTurnTickInput): boolean =>
  !input.passed && input.getSetting?.('turnAutomation') !== false;

/** What the table should know when a creature begins to act: its conditions (`StatusEffects`), its actions. */
function turnCard(input: CombatTurnTickInput): CombatTurnTickMessage | null {
  const isRu = (input.locale ?? 'ru') === 'ru';
  const conditions = statusEffectsToConditionMap(input.token, input.actor);
  const holder =
    input.token?.actorLink === false ? (input.effectiveActor ?? input.actor) : input.actor;
  const context = { locale: input.locale ?? 'ru', isGm: false } as const;
  const entries =
    input.getSetting?.('statusEffectShowCombatMessage') === false
      ? []
      : [
          ...PF2E_CONDITION_VISUALS.flatMap((visual) => {
            const value = conditions[visual.slug as ConditionSlug];
            if (!value || visual.slug === 'persistent-damage') return [];
            const label = isRu ? visual.labelRu : visual.labelEn;
            const text = isRu ? visual.descriptionRu : visual.descriptionEn;
            return {
              name: typeof value === 'number' && visual.valued ? `${label} ${value}` : label,
              img: visual.img,
              ...(text && text !== label ? { text } : {}),
            };
          }),
          ...readPersistentDamage(holder).map((entry) => ({
            name: persistentDamageName(entry, context),
            img: PF2E_CONDITION_VISUALS.find((visual) => visual.slug === 'persistent-damage')?.img,
          })),
        ];
  const actions = helpsWithTurns(input) ? processTurnStartConditions(conditions).totalActions : 3;
  if (entries.length === 0 && actions === 3) return null;
  const isSecret =
    input.hiddenCombatant ||
    (!input.hasPlayerOwner && input.getSetting?.('metagameSecretCondition') === true);
  return {
    title: isRu ? 'Текущие состояния' : 'Current Conditions',
    detail:
      actions === 3 ? '' : isRu ? `Доступно действий: ${actions}` : `Actions available: ${actions}`,
    tone: actions < 3 ? 'warning' : 'info',
    entries,
    ...(isSecret ? { gmOnly: true } : {}),
  };
}

/** `CreaturePF2e#isDead`. */
function isDead(input: CombatTurnTickInput): boolean {
  if (input.token?.overlayEffect === 'dead') return true;
  const { hp, maxHp } = readActorVitals(input.token, input.actor);
  const { dying, unconscious } = statusEffectsToConditionMap(input.token, input.actor);
  return maxHp > 0 && hp === 0 && !dying && !unconscious;
}

/**
 * Live PF2e Remaster Combat Automation Provider registered strictly via `@delve/sdk`:
 * - Checks and damage with everything the rules add to them
 * - Full IWR (`Immunities -> Weaknesses -> Resistances`) + Shield Block + Dying/Wounded vitals
 * - Turn-Start (recovery check, fast healing, Slowed/Stunned/Quickened budget) &
 *   Turn-End (Persistent Damage + DC 15 flat checks, Frightened -1 decay)
 * - Hero Point reroll deduction
 */
export const PF2E_COMBAT_AUTOMATION: CombatAutomationProvider = {
  evaluateAuras,
  getFlankingReach: resolveTokenFlankingReach,
  roundSeconds: ROUND_SECONDS,
  trackEffects: trackItems,
  onEncounterEvent,
  companionsOf,
  deathNotes,
  turnCard,

  concernsTarget,
  setsInitiative,
  prepareCheck,
  prepareDamage,
  rollData: ({ actor, item, rank }) => rollDataOf(actor, item, rank),
  damageTypes: damageTypeOptions,
  damageCategories: damageCategoryOptions,
  stackModifiers,
  modifierTypes: DIALOG_MODIFIER_TYPES,
  resolveCheckOutcome,

  applyDamage,
  undoDamage,
  blockingShields,

  runTurnStart(input: CombatTurnTickInput): CombatTurnTickResult {
    const isRu = (input.locale ?? 'ru') === 'ru';
    const vitals = readActorVitals(input.token, input.actor);
    const conds = statusEffectsToConditionMap(input.token, input.actor);
    const locale = input.locale ?? 'ru';
    const helps = helpsWithTurns(input);
    const updated = helps ? processTurnStartConditions(conds).updatedConditions : conds;
    const messages: CombatTurnTickMessage[] = [];
    const name = input.token?.name ?? input.actor?.name ?? '—';

    // `TempHP` rules that renew at the start of the turn
    const rulesActor = input.effectiveActor ?? (input.actor ? preparePf2eActor(input.actor) : null);
    const synthetics = (rulesActor?.system.derived as { synthetics?: RuleElementSynthetics } | undefined)
      ?.synthetics;
    const tempGain = bestTempHp(
      synthetics,
      rulesActor?.items ?? [],
      vitals.tempHp,
      (e) => e.onTurnStart,
    );
    if (tempGain) {
      messages.push({
        title: isRu ? 'Временные ОЗ' : 'Temporary Hit Points',
        detail: tempHpMessage(name, tempGain, isRu ? 'ru' : 'en'),
        tone: 'success',
        ownersOnly: true,
      });
    }

    const spent = updated.stunned !== conds.stunned;
    const patches = input.token && (tempGain || spent)
      ? buildPersistencePatches({
          token: input.token,
          actor: input.actor,
          vitals: tempGain ? { ...vitals, tempHp: tempGain.value } : vitals,
          conditions: updated,
          tempSource: tempGain?.itemId,
        })
      : {};

    return {
      ...patches,
      ...(spent ? { tokenStatusEffects: statusEffectsOf(updated, input.token) } : {}),
      messages,
      rolls: [
        ...(synthetics?.fastHealing ?? []).map((entry) =>
          fastHealingRoll(entry, locale, input.hasPlayerOwner === true),
        ),
        ...(helps && vitals.dying > 0 ? [recoveryCheckRoll(vitals.dying, dyingLimitsOf(rulesActor), locale)] : []),
      ],
    };
  },

  runTurnEnd(input: CombatTurnTickInput): CombatTurnTickResult {
    const isRu = (input.locale ?? 'ru') === 'ru';
    const vitals = readActorVitals(input.token, input.actor);
    const conds = statusEffectsToConditionMap(input.token, input.actor);
    // An unlinked token keeps its own list
    const holder =
      input.token?.actorLink === false ? (input.effectiveActor ?? input.actor) : input.actor;
    const ended = helpsWithTurns(input)
      ? processTurnEndConditions(conds)
      : { reduced: [], removed: [], updatedConditions: conds };

    const messages: CombatTurnTickMessage[] = [];
    const name = input.token?.name ?? input.actor?.name ?? '—';

    if (ended.reduced.length > 0 || ended.removed.length > 0) {
      const gone = new Set<ConditionSlug>(ended.removed);
      const label = (slug: ConditionSlug): string => CONDITION_CATALOG[slug][isRu ? 'ru' : 'en'];
      const note = [
        ...ended.reduced
          .filter(({ slug }) => !gone.has(slug))
          .map(({ slug, from, to }) => `${label(slug)}: ${from} → ${to}`),
        ...ended.removed.map((slug) => `${label(slug)}: ${isRu ? 'прошло' : 'ended'}`),
      ].join(', ');
      messages.push({
        title: isRu ? `Конец хода: ${name}` : `Turn End: ${name}`,
        detail: note,
        tone: 'info',
      });
    }

    const changed = ended.reduced.length + ended.removed.length > 0;
    return {
      ...(changed && input.token
        ? buildPersistencePatches({
            token: input.token,
            actor: input.actor,
            vitals,
            conditions: ended.updatedConditions,
          })
        : {}),
      ...(changed ? { tokenStatusEffects: statusEffectsOf(ended.updatedConditions, input.token) } : {}),
      messages,
      rolls: (isDead(input) ? [] : worstOfEachType(readPersistentDamage(holder))).map((entry) =>
        persistentDamageRoll(entry, {
          locale: input.locale ?? 'ru',
          isGm: true,
          getSetting: input.getSetting,
        }),
      ),
    };
  },

  rerollResources,
  payReroll,
  partOptions,
};
