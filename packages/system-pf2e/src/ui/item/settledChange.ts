import { isFeatureCategory } from '../../feats/index.js';
import { rec } from '../../hud/shared.js';
import { strings, traitsIn } from './physical/physicalForm.js';

type Raw = Record<string, unknown>;

/** Everything else that a change on the sheet changes in the item (`_preUpdate` of `foundryvtt/pf2e`). */
export function settledChange(type: string, system: Raw, change: Raw): Raw {
  switch (type) {
    case 'action':
      return withActions(system, change);
    case 'campaignFeature': {
      const isActivity = ACTIVITIES.has(String(change.category));
      return { ...withActions(system, change), ...(isActivity ? { level: 1 } : {}) };
    }
    case 'effect':
      return effect(change);
    case 'feat':
      return feat(system, withActions(system, change));
    case 'melee':
      return melee(system, change);
    default:
      return change;
  }
}

/** Things of a kingdom that are done and have no level of their own. */
const ACTIVITIES: ReadonlySet<string> = new Set(['army-war-action', 'kingdom-activity']);

/** Only what takes actions counts them (`normalizeActionChangeData`). */
function withActions(system: Raw, change: Raw): Raw {
  if (!('actionType' in change) && !('actions' in change)) return change;
  const count = Math.trunc(Number(change.actions ?? system.actions)) || 1;
  const isAction = (change.actionType ?? system.actionType) === 'action';
  return { ...change, actions: isAction ? Math.min(3, Math.max(1, count)) : null };
}

/** `EffectPF2e#_preUpdate` */
function effect(change: Raw): Raw {
  const out: Raw = { ...change };
  if (change.duration) {
    const duration = rec(change.duration);
    if (duration.unit === 'unlimited') out.duration = { ...duration, value: -1, expiry: null };
    else if (duration.unit !== 'encounter') {
      const value = duration.value === -1 ? 1 : duration.value;
      out.duration = { ...duration, value, expiry: duration.expiry || 'turn-start' };
    }
  }
  if (change.badge) out.badge = settledBadge(rec(change.badge));
  return out;
}

/** Each label is a value, so labels leave no other limits; without them nothing goes round. */
function settledBadge({ labels, min, max, loop, ...badge }: Raw): Raw {
  const names = Array.isArray(labels) && labels.length > 0 ? labels : null;
  const limits = Object.entries({ min, max }).filter(([, it]) => typeof it === 'number');
  const own: Raw = {
    ...badge,
    ...(names ? { labels: names, loop: loop === true } : Object.fromEntries(limits)),
  };
  if (badge.type !== 'counter') return own;
  const { lowest, highest } = badgeRange(own);
  const value = Math.trunc(Number(badge.value)) || 0;
  return { ...own, value: Math.max(lowest, Math.min(highest, value)) };
}

export function badgeRange(badge: Raw): { lowest: number; highest: number } {
  const { labels, min, max } = badge;
  if (Array.isArray(labels) && labels.length > 0) return { lowest: 1, highest: labels.length };
  return {
    lowest: typeof min === 'number' ? min : 1,
    highest: typeof max === 'number' ? max : Number.POSITIVE_INFINITY,
  };
}

function feat(system: Raw, change: Raw): Raw {
  const out: Raw = { ...change };
  if (typeof change.level === 'number' && change.level !== 1) out.onlyLevel1 = false;
  const own = rec(change.traits ?? system.traits);
  const before = strings(own.value);
  let traits = before;
  const category = change.category ?? system.category;
  if (isFeatureCategory(category)) {
    if (out.onlyLevel1 !== undefined || system.onlyLevel1 === true) out.onlyLevel1 = false;
    if (out.maxTakable !== undefined || system.maxTakable !== 1) out.maxTakable = 1;
    if (change.category === 'calling')
      traits = [...new Set([...before, 'calling', 'mythic'])].sort();
  } else {
    traits = before.filter(
      (it) => it !== 'calling' && (it !== 'lineage' || category === 'ancestry'),
    );
    if (traits.includes('lineage') || (out.onlyLevel1 ?? system.onlyLevel1) === true)
      out.maxTakable = 1;
  }
  if (traits.length !== before.length) out.traits = { ...own, value: traits };
  return out;
}

/** An attack has a range increment or a greatest range, and a thrown weapon has that of its trait. */
function melee(system: Raw, change: Raw): Raw {
  if (!['traits', 'rangeIncrement', 'rangeMax'].some((key) => key in change)) return change;
  const next = { ...system, ...change };
  const wasThrown = isThrown(system);
  if (isThrown(next)) return { ...change, ...NO_RANGE, weaponType: 'melee' };
  if (!wasThrown && 'traits' in change) return change;
  const range = change.rangeMax
    ? { rangeIncrement: null, rangeMax: change.rangeMax }
    : change.rangeIncrement
      ? { rangeIncrement: change.rangeIncrement, rangeMax: null }
      : { rangeIncrement: next.rangeIncrement ?? null, rangeMax: next.rangeMax ?? null };
  const isRanged = Boolean(range.rangeIncrement || range.rangeMax);
  return { ...change, ...range, weaponType: isRanged ? 'ranged' : 'melee' };
}
const NO_RANGE = { rangeIncrement: null, rangeMax: null };
export const isThrown = (system: Raw): boolean =>
  traitsIn(system).some((trait) => trait.startsWith('thrown-'));
