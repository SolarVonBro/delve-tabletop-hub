import type { ActorDocument, ItemDocument, TokenDocument } from '@delve/shared';
import type {
  AuraAutomationAction,
  AuraAutomationInput,
  CombatAutomationProvider,
  CombatTurnTickInput,
  CombatTurnTickMessage,
  CombatTurnTickResult,
  EffectTrackInput,
  EffectTrackResult,
  SheetChatCardRequest,
} from '@delve/sdk';
import { preparePf2eActor, bestTempHp, tempHpMessage } from '../actors/index.js';
import {
  CONDITION_CATALOG,
  processTurnEndConditions,
  processTurnStartConditions,
  type ConditionSlug,
} from '../conditions/index.js';
import {
  evaluateAuraItems,
  groupAuraTokens,
  missingAuraRefs,
  pf2eEffectLibrary,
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
import type { RuleElementSynthetics } from '../rules/elements/index.js';
import { readActorVitals, resolveTokenFlankingReach } from './tokenGeometry.js';
import { ROUND_SECONDS, trackEffects } from '../effects/effectClock.js';
import { PF2E_CONDITION_VISUALS } from '../icons/iconResolver.js';
import { afflictionSaveCard } from './afflictions.js';
import { applyDamage, blockingShields, undoDamage } from './applyDamage.js';
import { companionsOf, deathNotes, onEncounterEvent, settleBadges } from './encounterEvents.js';
import { persistentDamageName, persistentDamageRoll, worstOfEachType } from './persistentDamage.js';
import { dyingLimitsOf } from './dying.js';
import { fastHealingRoll, recoveryCheckRoll } from './turnRolls.js';
import { buildPersistencePatches, statusEffectsOf } from './persistence.js';
import { sufferedPersistentDamage } from './persistentRecovery.js';
import {
  concernsTarget,
  setsInitiative,
  conditionsOf as statusEffectsToConditionMap,
  resolveCheckOutcome,
} from '../actions/checkOutcome.js';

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
  const groups = groupAuraTokens(input.tokens, actorOf);
  const missing = missingAuraRefs(groups);
  if (missing.length > 0) {
    const loaded = pf2eEffectLibrary.load(missing);
    if (input.onReady) {
      // The whole check waits: nothing may be recorded twice
      void loaded.then(input.onReady);
      return [];
    }
  }
  return evaluateAuraItems({
    groups,
    isInside: (source, target, aura) =>
      input.isInside(source, target, { ...aura, wallsBlock: true }),
    event: input.event,
    locale: input.locale ?? 'ru',
  });
}

/** Time passes for the effects of a creature; those just put on it get their rolled values first. */
function trackItems(input: EffectTrackInput): EffectTrackResult | null {
  const { items: settled, rolls } = settleBadges(input.actor);
  const cardsOf = (saves: readonly ItemDocument[] = []): SheetChatCardRequest[] =>
    saves.map((item) => afflictionSaveCard(item, input.locale ?? 'ru'));
  if (settled.length === 0) {
    const result = trackEffects(input);
    return result && { ...result, cards: cardsOf(result.savesDue) };
  }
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
    cards: cardsOf(tracked?.savesDue),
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
          ...sufferedPersistentDamage(holder).map((entry) => ({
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
    const synthetics = (
      rulesActor?.system.derived as { synthetics?: RuleElementSynthetics } | undefined
    )?.synthetics;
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
    const patches =
      input.token && (tempGain || spent)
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
        ...(helps && vitals.dying > 0
          ? [recoveryCheckRoll(vitals.dying, dyingLimitsOf(rulesActor), locale)]
          : []),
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
      ...(changed
        ? { tokenStatusEffects: statusEffectsOf(ended.updatedConditions, input.token) }
        : {}),
      messages,
      rolls: (isDead(input) ? [] : worstOfEachType(sufferedPersistentDamage(holder))).map((entry) =>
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
