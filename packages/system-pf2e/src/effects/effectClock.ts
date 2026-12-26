import type { ClockCombatant, EffectTrackInput, EffectTrackResult, GameClock } from '@delve/sdk';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { removeWithGrants } from './grants.js';

type Raw = Record<string, unknown>;

const rec = (value: unknown): Raw =>
  typeof value === 'object' && value !== null ? (value as Raw) : {};
const num = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export const ROUND_SECONDS = 6;

export const UNIT_SECONDS: Readonly<Record<string, number>> = {
  rounds: ROUND_SECONDS,
  minutes: 60,
  hours: 3_600,
  days: 86_400,
};

/** Who a duration is counted by. */
interface CreatureRef {
  readonly token: string | null;
  readonly actor: string | null;
}

/**
 * Seconds an effect has left; `null` = no limit in time. Without the time of the world, or before the host
 * has written down when the effect began, the whole duration is left.
 */
export function remainingSeconds(item: ItemDocument, worldTime?: number): number | null {
  const { duration, start } = item.system as { duration?: unknown; start?: unknown };
  const { unit, value } = rec(duration);
  const seconds = UNIT_SECONDS[text(unit)];
  if (seconds === undefined || num(value, -1) < 0) return null;
  const total = num(value) * seconds;
  const began = rec(start);
  if (worldTime === undefined || began.itemId !== item.id) return total;
  return num(began.value) + total - worldTime;
}

/** Copies of one unlinked actor are different creatures. */
const isSame = (combatant: ClockCombatant, who: CreatureRef): boolean =>
  (who.token !== null &&
    (combatant.tokenId === who.token || combatant.tokenIds?.includes(who.token) === true)) ||
  (who.actor !== null &&
    combatant.actorId === who.actor &&
    (who.token === null || combatant.linked));

function originOf(item: ItemDocument): CreatureRef | null {
  const origin = rec(rec(item.system.context).origin);
  const ref = { token: text(origin.token) || null, actor: text(origin.actor) || null };
  return ref.token || ref.actor ? ref : null;
}

const currentOf = ({ combat }: GameClock): ClockCombatant | null =>
  combat?.combatants[combat.turn] ?? null;

/** When the effect began: the time of the world and the initiative of the creature that made it. */
function begin(item: ItemDocument, clock: GameClock): ItemDocument {
  const origin = originOf(item);
  const { combatants = [], turn = 0 } = clock.combat ?? {};
  const index = origin ? combatants.findIndex((c) => isSame(c, origin)) : -1;
  const maker = combatants[index];
  const start = {
    value: clock.worldTime,
    initiative: maker?.initiative ?? currentOf(clock)?.initiative ?? null,
    itemId: item.id,
  };
  // "Until your next turn", and that turn is still to come in this round
  const duration =
    index > turn && rec(item.flags.pf2e).untilNextTurn === true
      ? { ...rec(item.system.duration), value: 0 }
      : item.system.duration;
  return { ...item, system: { ...item.system, duration, start, expired: false } };
}

/** `calculateRemainingDuration` of the PF2e system. */
function isOver(item: ItemDocument, clock: GameClock, bearer: CreatureRef): boolean {
  const left = remainingSeconds(item, clock.worldTime);
  if (left === null) return false;
  const { expiry, value, unit } = rec(item.system.duration);
  const now = currentOf(clock);
  // Outside of encounters "until the end of the turn" lasts until time moves on
  if (!now)
    return left + (value === 0 && unit === 'rounds' && expiry !== 'turn-start' ? 1 : 0) <= 0;
  if (left !== 0) return left < 0;

  const began = num(rec(item.system.start).initiative);
  const current = num(now.initiative);
  if (expiry === 'turn-end') return current < began;
  if (expiry === 'round-end') return num(value) > 0;
  return began === current && isSame(now, originOf(item) ?? bearer);
}

/** The condition this effect only measures the time of. */
export function timedConditionOf(item: ItemDocument): string | null {
  return item.type === 'effect' ? text(rec(item.flags.pf2e).timedCondition) || null : null;
}

export interface ConditionTimer {
  readonly slug: string;
  readonly item: ItemDocument;
}

/** What measures the conditions of an actor that end by themselves. Two creatures may hold it at once. */
export const conditionTimers = (actor: ActorDocument | null): ConditionTimer[] =>
  (actor?.items ?? []).flatMap((item) => {
    const slug = timedConditionOf(item);
    return slug ? [{ slug, item }] : [];
  });

/** Whether this creature is the one the effect comes from. */
export function comesFrom(
  item: ItemDocument,
  token: { readonly id: string } | null,
  actor: { readonly id: string } | null,
): boolean {
  const origin = originOf(item);
  if (!origin) return false;
  return origin.token ? origin.token === token?.id : origin.actor === actor?.id;
}

/**
 * What time does to the effects of an actor: new ones get their beginning, those that have run out go
 * (or stop working, if the world keeps them), and the conditions they measured go with them.
 */
export function trackEffects(input: EffectTrackInput): EffectTrackResult | null {
  const { actor, token, clock } = input;
  const keep = input.getSetting?.('removeExpiredEffects') === false;
  // A familiar is not in the encounter: its master's turn counts
  const master = actor.type === 'familiar' ? text(rec(actor.system.master).id) : '';
  const bearer: CreatureRef = master
    ? { token: null, actor: master }
    : { token: token?.id ?? null, actor: actor.id };

  const updated: ItemDocument[] = [];
  const gone: string[] = [];
  const endConditions: string[] = [];
  for (const item of actor.items) {
    if (item.type !== 'effect') continue;
    const measured = timedConditionOf(item);
    if (measured && !input.conditions.includes(measured)) {
      gone.push(item.id);
      continue;
    }
    if (rec(item.system.duration).unit === 'encounter') {
      if (clock.encounterEnded && !keep) gone.push(item.id);
      continue;
    }
    if (remainingSeconds(item) === null) continue;

    const known = rec(item.system.start).itemId === item.id;
    const current = known ? item : begin(item, clock);
    const over = isOver(current, clock, bearer);
    if (over && (measured || !keep)) {
      gone.push(item.id);
      if (measured) endConditions.push(measured);
    } else if (over !== (current.system.expired === true)) {
      updated.push({ ...current, system: { ...current.system, expired: over } });
    } else if (!known) {
      updated.push(current);
    }
  }
  if (updated.length + gone.length === 0) return null;

  const left = new Set(removeWithGrants(actor.items, gone).map((it) => it.id));
  return {
    items: updated,
    removeItemIds: actor.items.filter((it) => !left.has(it.id)).map((it) => it.id),
    // Somebody else may still hold the creature
    endConditions: endConditions.filter(
      (slug) => !conditionTimers(actor).some((c) => c.slug === slug && left.has(c.item.id)),
    ),
  };
}
