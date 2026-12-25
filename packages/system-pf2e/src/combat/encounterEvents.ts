import type { EffectRoll, EncounterEventInput, EncounterEventResult, SheetChatCardRequest } from '@delve/sdk';
import { rollDice, type ActorDocument, type ItemDocument } from '@delve/shared';
import { isUnsettled, livePreparation, preparePf2eActor } from '../actors/index.js';
import { levelOf } from '../checks/context.js';
import { rollDataOf } from '../checks/rollData.js';
import { rulesForBadge, stripPrefix } from '../effects/effectInstance.js';
import { itemCard } from '../hud/itemCards.js';
import { rewriteMathCalls } from '../rules/elements/index.js';

/**
 * What the moments of an encounter do to the items of a creature (`CombatantPF2e#onStartTurn`,
 * `EffectPF2e#onEncounterEvent`, `ActorPF2e#recharge`) and the values of effects that are rolled.
 */

type Raw = Record<string, unknown>;
const rec = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};
const badgeOf = (item: ItemDocument): Raw => (item.type === 'effect' ? rec(item.system.badge) : {});

type Settled = { readonly item: ItemDocument; readonly roll: EffectRoll | null };

/** `EffectPF2e##evaluateFormulaBadge`: `initial` is the first value the effect ever had. */
function settle(item: ItemDocument, actor: ActorDocument, reevaluate: Raw): Settled {
  const { labels } = badgeOf(item);
  const formula = String(reevaluate.formula);
  const maker = rec(rec(item.system.context).origin).actor;
  const world = livePreparation().worldActors;
  const origin = world && [...world.values()].find((a) => a.id === maker);
  const data = rollDataOf(actor, item);
  let roll: EffectRoll['result'] | null = null;
  try {
    roll = rollDice(rewriteMathCalls(formula), {
      data: { ...data, item: { ...rec(data.item), origin: { level: levelOf(origin ?? actor) } } },
    });
  } catch {
    // The formula counts on something this creature does not have: the effect stays at the least value
  }
  const value = roll?.total ?? 1;
  const badge = {
    type: 'value',
    value,
    ...(Array.isArray(labels) ? { labels } : {}),
    ...(reevaluate.event ? { reevaluate: { initial: value, ...reevaluate } } : {}),
  };
  const rules = rulesForBadge(item, value);
  const label = Array.isArray(labels) ? String(labels[value - 1] ?? '').trim() : '';
  const name = stripPrefix(item.name);
  return {
    item: { ...item, system: { ...item.system, badge, ...(rules ? { rules } : {}) } },
    roll: roll && { label: label ? `${name} (${label})` : name, img: item.img, result: roll },
  };
}

function settleAll(
  source: ActorDocument,
  isDue: (item: ItemDocument) => boolean,
  how: (item: ItemDocument) => Raw,
): { items: ItemDocument[]; rolls: EffectRoll[] } {
  const due = source.items.filter(isDue);
  if (due.length === 0) return { items: [], rolls: [] };
  const actor = preparePf2eActor(source, livePreparation());
  const settled = due.map((item) => settle(item, actor, how(item)));
  return { items: settled.map((s) => s.item), rolls: settled.flatMap((s) => s.roll ?? []) };
}

/** Rolls the values of effects that have just been put on a creature. */
export const settleBadges = (actor: ActorDocument): { items: ItemDocument[]; rolls: EffectRoll[] } =>
  settleAll(actor, isUnsettled, (item) => {
    const { formula, reevaluate } = badgeOf(item);
    return { formula, ...(typeof reevaluate === 'string' ? { event: reevaluate } : {}) };
  });

const PERIODS = ['turn', 'round'];

/** Uses that come back once a turn or a round has passed; a longer period brings back the shorter ones. */
function recharge(item: ItemDocument, elapsed: 'turn' | 'round'): ItemDocument | null {
  if (item.type !== 'action' && item.type !== 'feat') return null;
  const frequency = rec(item.system.frequency);
  const max = Number(frequency.max) || 0;
  const period = PERIODS.indexOf(String(frequency.per));
  if (period < 0 || period > PERIODS.indexOf(elapsed) || Number(frequency.value ?? max) >= max) return null;
  return { ...item, system: { ...item.system, frequency: { ...frequency, value: max } } };
}

export function onEncounterEvent({ actor, event }: EncounterEventInput): EncounterEventResult | null {
  // A familiar only shares the turn of its master: its own uses do not come back
  const elapsed = event === 'turn-start' ? 'round' : event === 'other-turn' ? 'turn' : null;
  const charged =
    elapsed && actor.type !== 'familiar' ? actor.items.flatMap((item) => recharge(item, elapsed) ?? []) : [];
  const { items, rolls } = settleAll(
    actor,
    (item) => rec(badgeOf(item).reevaluate).event === event,
    (item) => rec(badgeOf(item).reevaluate),
  );
  return charged.length + items.length > 0 ? { items: [...charged, ...items], rolls } : null;
}

/** Those who act on the turn of this creature: its familiars. */
export const companionsOf = (actor: ActorDocument, actors: readonly ActorDocument[]): ActorDocument[] =>
  actor.type === 'character'
    ? actors.filter((a) => a.type === 'familiar' && rec(a.system.master).id === actor.id)
    : [];

/** Abilities that work by themselves when the creature dies. */
export const deathNotes = (actor: ActorDocument, locale: 'ru' | 'en'): SheetChatCardRequest[] =>
  actor.items
    .filter((item) => item.type === 'action' && item.system.deathNote === true)
    .map((item) => itemCard(item, locale));
