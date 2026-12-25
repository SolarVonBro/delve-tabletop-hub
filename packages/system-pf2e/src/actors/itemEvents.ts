import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { RuleElementSynthetics } from '../rules/elements/index.js';

type Raw = Record<string, unknown>;

const raw = (value: unknown): Raw =>
  typeof value === 'object' && value !== null ? (value as Raw) : {};
const int = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : 0;

/** The value of the effect is still a formula (`EffectBadgeFormulaSource`). */
export const isUnsettled = (item: ItemDocument): boolean => {
  const { type, formula, evaluate } = raw(item.system.badge);
  return (
    item.type === 'effect' &&
    type === 'formula' &&
    typeof formula === 'string' &&
    evaluate !== false
  );
};

const HP_ACTOR_TYPES = new Set(['character', 'npc', 'familiar']);

export interface TempHpGain {
  readonly value: number;
  readonly before: number;
  readonly itemId: string | null;
  readonly itemName: string;
}

export interface ActorChangeResult {
  /** New fields of `system.attributes.hp`. */
  readonly hp: Raw;
  readonly tempGain: TempHpGain | null;
}

const hpOf = (actor: ActorDocument): Raw => raw(raw(actor.system?.attributes).hp);

function drainedOf(actor: ActorDocument): number {
  const own = raw(actor.system?.conditions).drained;
  let value = own === true ? 1 : int(own);
  for (const item of actor.items ?? []) {
    if (item.type !== 'condition' || item.system.slug !== 'drained') continue;
    if (item.system.active === false) continue;
    value = Math.max(value, int(raw(item.system.value).value) || 1);
  }
  return value;
}

/** Hit points that cannot be healed for now (`hp.unrecoverable`). */
export const unrecoverableHp = (synthetics: RuleElementSynthetics | undefined): number =>
  (synthetics?.hitPointLosses ?? []).reduce((sum, e) => (e.recoverable ? sum : sum + e.value), 0);

const limitsHealing = (item: ItemDocument): boolean =>
  Array.isArray(item.system.rules) &&
  item.system.rules.some(
    (rule) => raw(rule).key === 'LoseHitPoints' && raw(rule).recoverable === false,
  );

/** The best temporary HP among rules for the event, if better than what the actor has. */
export function bestTempHp(
  synthetics: RuleElementSynthetics | undefined,
  items: readonly ItemDocument[],
  current: number,
  accepts: (entry: RuleElementSynthetics['tempHp'][number]) => boolean,
): TempHpGain | null {
  let best: TempHpGain | null = null;
  for (const entry of synthetics?.tempHp ?? []) {
    if (!accepts(entry) || entry.value <= (best?.value ?? current)) continue;
    best = {
      value: entry.value,
      before: current,
      itemId: entry.itemId ?? null,
      itemName: items.find((it) => it.id === entry.itemId)?.name ?? entry.source,
    };
  }
  return best;
}

/** Text of the message about temporary hit points (`PF2E.Encounter.Broadcast.TempHP`). */
export function tempHpMessage(name: string, gain: TempHpGain, locale: 'ru' | 'en'): string {
  if (locale === 'ru') {
    const was = gain.before > 0 ? ` (было ${gain.before})` : '';
    return `${name}: временные ОЗ — ${gain.value}${was}, источник — ${gain.itemName}.`;
  }
  const was = gain.before > 0 ? ` (was at ${gain.before})` : '';
  return `${name} now has ${gain.value} temporary hit point${gain.value === 1 ? '' : 's'}${was} from ${gain.itemName}.`;
}

/** The level or the attributes of a character have changed, and the maximum hit points with them. */
function isRebuilt(before: ActorDocument, after: ActorDocument): boolean {
  if (after.type !== 'character') return false;
  const [a, b] = [before, after].map(({ system, items }) =>
    JSON.stringify([
      raw(system?.details).level,
      raw(system?.abilities).con ?? null,
      raw(raw(system?.build).attributes),
      // Choices made on the items: an item that comes or goes changes the maximum alone
      (items ?? [])
        .filter((it) => ['ancestry', 'background', 'class'].includes(it.type))
        .filter((it) =>
          [before, after].every((actor) => actor.items?.some((own) => own.id === it.id)),
        )
        .map(({ system: s }) => [
          s.boosts,
          s.flaws,
          s.alternateAncestryBoosts,
          s.voluntary,
          s.keyAbility,
        ]),
    ]),
  );
  return a !== b;
}

/**
 * What a change of an actor does to its hit points: items that appear may give temporary HP
 * (`TempHP`) or take hit points (`LoseHitPoints`), an item that goes takes its temporary HP along,
 * growing Drained costs hit points, healing stops at what can be recovered, and hit points go up and
 * down together with their maximum when the level changes. `null` when nothing changes.
 *
 * `before` and `after` are source data; `prepare` runs only when rules have to be read.
 */
export function resolveActorChange(
  before: ActorDocument,
  after: ActorDocument,
  prepare: (actor: ActorDocument) => ActorDocument,
): ActorChangeResult | null {
  if (!HP_ACTOR_TYPES.has(after.type)) return null;
  const hpBefore = hpOf(before);
  const hpAfter = hpOf(after);
  const oldIds = new Set((before.items ?? []).map((it) => it.id));
  const newIds = new Set((after.items ?? []).map((it) => it.id));
  // An effect whose value is still to be rolled acts once it has one
  const pending = (actor: ActorDocument): Set<string> =>
    new Set((actor.items ?? []).filter(isUnsettled).map((it) => it.id));
  const [wasPending, isPending] = [pending(before), pending(after)];
  const added = new Set(
    [...newIds].filter((id) => (!oldIds.has(id) || wasPending.has(id)) && !isPending.has(id)),
  );

  const hp: Raw = {};
  let temp = int(hpAfter.temp);
  const source = typeof hpAfter.tempSource === 'string' ? hpAfter.tempSource : null;
  if (source !== null) {
    const sourceGone = oldIds.has(source) && !newIds.has(source);
    // A change by hand that zeroes or raises temporary HP makes the recorded source meaningless
    const orphaned = hpBefore.tempSource === source && (temp === 0 || temp > int(hpBefore.temp));
    if (sourceGone && !orphaned && temp !== 0) {
      temp = 0;
      hp.temp = 0;
    }
    if (sourceGone || orphaned) hp.tempSource = null;
  }

  let current = int(hpAfter.value);
  if (isRebuilt(before, after)) {
    const maxOf = (actor: ActorDocument): number => int(raw(prepare(actor).system.derived).maxHp);
    const [was, now] = [maxOf(before), maxOf(after)];
    // A lower level alone kills nobody
    if (was !== now) current = Math.max(Math.min(current, was) + now - was, current === 0 ? 0 : 1);
    if (current !== int(hpAfter.value)) hp.value = current;
  }

  const drainedGrowth = Math.max(0, drainedOf(after) - drainedOf(before));
  const addsRules = [...added].some((id) => {
    const rules = after.items.find((it) => it.id === id)?.system.rules;
    return Array.isArray(rules) && rules.length > 0;
  });
  let tempGain: TempHpGain | null = null;
  const heals = int(hpAfter.value) > int(hpBefore.value) && after.items.some(limitsHealing);
  if (addsRules || drainedGrowth > 0 || heals) {
    const prepared = prepare(after);
    const derived = raw(prepared.system.derived);
    const synthetics = derived.synthetics as RuleElementSynthetics | undefined;
    const isNew = (entry: { readonly itemId?: string }): boolean =>
      entry.itemId !== undefined && added.has(entry.itemId);

    tempGain = bestTempHp(synthetics, after.items, temp, (e) => e.onCreate && isNew(e));
    if (tempGain) {
      hp.temp = tempGain.value;
      hp.tempSource = tempGain.itemId;
    }
    const level = Math.max(
      1,
      int(derived.effectiveLevel ?? derived.level ?? raw(after.system?.details).level),
    );
    const lost = (synthetics?.hitPointLosses ?? [])
      .filter(isNew)
      .reduce((sum, e) => sum + e.value, drainedGrowth * level);
    const ceiling = Math.max(0, int(derived.maxHp) - unrecoverableHp(synthetics));
    const value = Math.max(0, current - lost);
    // Never below what the actor had: only healing is limited
    const limited = heals ? Math.min(value, Math.max(ceiling, int(hpBefore.value) - lost)) : value;
    if (limited !== int(hpAfter.value)) hp.value = limited;
  }
  return Object.keys(hp).length > 0 ? { hp, tempGain } : null;
}
