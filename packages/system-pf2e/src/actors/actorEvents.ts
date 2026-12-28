import type { ActorChangeEffects } from '@delve/sdk';
import type { ActorDocument } from '@delve/shared';
import { enterStages } from './afflictionEvents.js';
import { resolveActorChange, tempHpMessage } from './itemEvents.js';

type Raw = Record<string, unknown>;
const rec = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};

const PERSISTENT = 'persistent-damage';

const entriesOf = ({ system }: ActorDocument): readonly unknown[] =>
  Array.isArray(system.persistentDamage) ? system.persistentDamage : [];

/**
 * The condition and the list of persistent damage are one thing: whoever loses the condition is rid of the
 * damage, and without damage there is no condition.
 */
function settlePersistent(before: ActorDocument, after: ActorDocument): ActorChangeEffects | null {
  const has = (actor: ActorDocument): boolean => Boolean(rec(actor.system.conditions)[PERSISTENT]);
  const marked = has(after);
  const count = entriesOf(after).length;
  if (marked === count > 0) return null;
  if (marked) return { systemPatch: {}, conditions: { [PERSISTENT]: null } };
  return has(before) && count <= entriesOf(before).length
    ? { systemPatch: { persistentDamage: [] } }
    : { systemPatch: {}, conditions: { [PERSISTENT]: true } };
}

const withConditions = (
  actor: ActorDocument,
  conditions: Readonly<Record<string, number | true | null>>,
): ActorDocument => ({
  ...actor,
  system: {
    ...actor.system,
    conditions: Object.fromEntries(
      Object.entries({ ...rec(actor.system.conditions), ...conditions }).filter(
        ([, value]) => value !== null,
      ),
    ),
  },
});

/** Everything the rules add to a change of an actor; `null` when they have nothing to add. */
export function actorChangeEffects(
  before: ActorDocument,
  after: ActorDocument,
  prepare: (actor: ActorDocument) => ActorDocument,
  locale: 'ru' | 'en',
): ActorChangeEffects | null {
  let immunities: ReadonlySet<string> | null = null;
  const isImmune = (slug: string): boolean => {
    immunities ??= new Set(
      ((rec(rec(prepare(after).system.derived).iwr).immunities ?? []) as { type: string }[]).map(
        ({ type }) => type,
      ),
    );
    return immunities.has(slug);
  };
  const stage = enterStages(before, after, locale, isImmune);
  const persistent = settlePersistent(before, after);
  const conditions = { ...stage?.conditions, ...persistent?.conditions };
  const changed = Object.keys(conditions).length > 0;
  const hp = resolveActorChange(
    before,
    changed ? withConditions(after, conditions) : after,
    prepare,
  );
  if (!stage && !persistent && !hp) return null;
  const { tempGain } = hp ?? {};
  return {
    systemPatch: {
      ...persistent?.systemPatch,
      ...(hp ? { attributes: { hp: hp.hp } } : {}),
    },
    ...(changed ? { conditions } : {}),
    ...(stage ? { items: stage.items, rolls: stage.rolls } : {}),
    messages: tempGain
      ? [
          {
            ru: tempHpMessage(after.name, tempGain, 'ru'),
            en: tempHpMessage(after.name, tempGain, 'en'),
          },
        ]
      : [],
  };
}
