import { generateId } from '../../ids/index.js';
import type {
  RegionBehaviorDocument,
  RegionDocument,
  RegionEvent,
  TokenMovementAction,
} from '../../documents/index.js';

export type RegionBehaviorType = RegionBehaviorDocument['type'];
export type BehaviorOf<T extends RegionBehaviorType> = Extract<RegionBehaviorDocument, { type: T }>;

/** Behaviors that act on the place itself, without an event: everybody's ruler, light and weather need them. */
const PLACE_BEHAVIORS: ReadonlySet<RegionBehaviorType> = new Set<RegionBehaviorType>([
  'movementCost',
  'darkness',
  'suppressWeather',
]);

/** Whether the players get this behavior; the rest only the GM's side knows and runs. */
export const isSharedBehavior = (behavior: RegionBehaviorDocument): boolean =>
  !behavior.disabled &&
  (PLACE_BEHAVIORS.has(behavior.type) || (behavior.type === 'custom' && behavior.isPublic));

/** Events that the types without a choice of events answer to. */
const FIXED_EVENTS: Partial<Record<RegionBehaviorType, readonly RegionEvent[]>> = {
  teleport: ['tokenMoveIn'],
  changeLevel: ['tokenMoveIn'],
  elevation: ['tokenMoveIn'],
  pauseGame: ['tokenMoveIn'],
  applyEffect: ['tokenEnter', 'tokenExit'],
};

/** Whether the behavior answers to the event (`RegionBehavior#hasEvent`); one of a system gets all of them. */
export function answersTo(behavior: RegionBehaviorDocument, event: RegionEvent): boolean {
  if (behavior.type === 'custom') return true;
  if ('events' in behavior) return behavior.events.includes(event);
  return FIXED_EVENTS[behavior.type]?.includes(event) ?? false;
}

/** Scripts: they run on the GM's machine and only when a GM of the world has approved them. */
export const isScriptBehavior = (
  behavior: RegionBehaviorDocument,
): behavior is BehaviorOf<'executeMacro' | 'executeScript'> =>
  behavior.type === 'executeMacro' || behavior.type === 'executeScript';

/** Takes the permission to run away from a script. */
const withheld = (behavior: RegionBehaviorDocument): RegionBehaviorDocument =>
  behavior.type === 'executeScript'
    ? { ...behavior, trusted: false }
    : behavior.type === 'executeMacro'
      ? { ...behavior, approved: null }
      : behavior;

/** Regions from somewhere else: their scripts are off until the GM turns them on. */
export const disarmRegions = (regions: readonly RegionDocument[]): RegionDocument[] =>
  regions.map((region) =>
    region.behaviors.some(isScriptBehavior)
      ? {
          ...region,
          behaviors: region.behaviors.map((behavior) =>
            isScriptBehavior(behavior) ? { ...withheld(behavior), disabled: true } : behavior,
          ),
        }
      : region,
  );

/**
 * Regions as somebody without the right to scripts has left them: a script they have put in or changed waits
 * for the GM. The same array when there is none.
 */
export function withholdScripts(
  before: readonly RegionDocument[],
  after: RegionDocument[],
): RegionDocument[] {
  const allowed = new Set(
    before.flatMap(({ behaviors }) =>
      behaviors.filter(isScriptBehavior).map((behavior) => JSON.stringify(withoutState(behavior))),
    ),
  );
  const isNew = (behavior: RegionBehaviorDocument): boolean =>
    isScriptBehavior(behavior) &&
    (behavior.type === 'executeMacro' ? behavior.approved !== null : behavior.trusted) &&
    !allowed.has(JSON.stringify(withoutState(behavior)));
  if (!after.some(({ behaviors }) => behaviors.some(isNew))) return after;
  return after.map((region) => ({
    ...region,
    behaviors: region.behaviors.map((behavior) =>
      isNew(behavior) ? withheld(behavior) : behavior,
    ),
  }));
}

/** What a script does and when; its name and switch are free to change. */
const withoutState = (behavior: BehaviorOf<'executeMacro' | 'executeScript'>): unknown =>
  behavior.type === 'executeMacro'
    ? [behavior.id, behavior.events, behavior.macroId, behavior.approved]
    : [behavior.id, behavior.events, behavior.source, behavior.trusted];

/**
 * Whether a token that comes into the region goes no further: what happens there moves it or needs its
 * player. The game is paused only by players. Without `elevation`: at some height.
 */
export function holdsToken(
  behavior: RegionBehaviorDocument,
  { action, isGm, elevation }: { action: TokenMovementAction; isGm: boolean; elevation?: number },
): boolean {
  if (behavior.disabled) return false;
  switch (behavior.type) {
    case 'teleport':
      return behavior.destinations.length > 0;
    case 'changeLevel':
      return behavior.movementActions.length === 0 || behavior.movementActions.includes(action);
    case 'elevation':
      return behavior.mode === 'add' || behavior.targetElevation !== elevation;
    case 'pauseGame':
      return !isGm;
    default:
      return false;
  }
}

/** Whether nobody passes the region this way. */
export const isClosed = (behavior: RegionBehaviorDocument, action: TokenMovementAction): boolean =>
  behavior.type === 'movementCost' && !behavior.disabled && behavior.difficulties[action] === null;

/** `AdjustDarknessLevelRegionBehaviorType`: what one behavior makes of the darkness. */
export function adjustDarkness(
  darkness: number,
  { mode, modifier }: Pick<BehaviorOf<'darkness'>, 'mode' | 'modifier'>,
): number {
  if (mode === 'brighten') return darkness * (1 - modifier);
  if (mode === 'darken') return 1 - (1 - darkness) * (1 - modifier);
  return modifier;
}

/**
 * Copies regions with ids of their own. A switch among the copies turns what was copied with it, not what it
 * was copied from.
 */
export function copyRegions(regions: readonly RegionDocument[]): RegionDocument[] {
  const ids = new Map<string, string>();
  for (const { behaviors } of regions) for (const { id } of behaviors) ids.set(id, generateId());
  const renew = (id: string): string => ids.get(id) ?? id;
  return regions.map((region) => ({
    ...structuredClone(region),
    id: generateId(),
    behaviors: region.behaviors.map((behavior) => {
      const copy = { ...structuredClone(behavior), id: renew(behavior.id) };
      return copy.type === 'toggleBehavior'
        ? { ...copy, enable: copy.enable.map(renew), disable: copy.disable.map(renew) }
        : copy;
    }),
  }));
}

/** Turns behaviors of the scene on and off; regions in which nothing changes stay the same objects. */
export function switchBehaviors(
  regions: readonly RegionDocument[],
  { enable = [], disable = [] }: { enable?: readonly string[]; disable?: readonly string[] },
): RegionDocument[] {
  const wanted = new Map([
    ...enable.map((id) => [id, false] as const),
    ...disable.map((id) => [id, true] as const),
  ]);
  return regions.map((region) => {
    const changes = region.behaviors.some(
      ({ id, disabled }) => wanted.has(id) && wanted.get(id) !== disabled,
    );
    if (!changes) return region;
    return {
      ...region,
      behaviors: region.behaviors.map((behavior) => ({
        ...behavior,
        disabled: wanted.get(behavior.id) ?? behavior.disabled,
      })),
    };
  });
}
