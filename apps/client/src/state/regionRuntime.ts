import { RegionWatch, landingPlace, type RegionOccurrence, type TokenPath } from '@delve/engine';
import type { RegionNotice, RegionQuestion } from '@delve/networking';
import {
  answersTo,
  generateId,
  recordMovement,
  switchBehaviors,
  type BehaviorOf,
  type ItemDocument,
  type MacroDocument,
  type RegionBehaviorDocument,
  type RegionEvent,
  type RegionTextAudience,
  type SceneDocument,
  type TokenDocument,
} from '@delve/shared';

/** What the GM can undo after their own move. */
export type RegionStep = 'teleport' | 'elevation' | 'changeLevel';

/** What a script of a region gets to know besides the usual things of a macro. */
export interface RegionScriptEvent {
  readonly name: RegionEvent;
  readonly sceneId: string;
  readonly regionId: string;
  readonly regionName: string;
  readonly behaviorId: string;
  readonly tokenId: string | null;
  readonly tokenName: string | null;
  readonly actorId: string | null;
}

/** The game around the regions, on the GM's machine. `userId` is a player, `null` the GM at this screen. */
export interface RegionWorld {
  scene(sceneId: string): SceneDocument | null;
  /** Puts a changed scene in its place. With a `step` the GM can undo it. */
  change(
    sceneId: string,
    how: (scene: SceneDocument) => SceneDocument,
    step: RegionStep | null,
  ): void;
  isGm(userId: string): boolean;
  pause(): void;
  /** `null`: they stay. */
  ask(userId: string | null, question: RegionQuestion): Promise<string | null>;
  showText(
    sceneId: string,
    tokenId: string,
    text: { text: string; color: string },
    audience: RegionTextAudience,
  ): void;
  announce(sceneId: string, notice: RegionNotice, gmOnly: boolean): void;
  /** The items of the creature itself, without what is worked out from them. */
  itemsOf(token: TokenDocument): readonly ItemDocument[];
  changeItems(token: TokenDocument, add: ItemDocument[], removeIds: string[]): void;
  /** New items for the creature: the effect itself, then what comes along with it. */
  makeEffect(reference: string, token: TokenDocument): Promise<readonly ItemDocument[]>;
  macro(macroId: string): MacroDocument | null;
  run(script: Pick<MacroDocument, 'name' | 'type' | 'command'>, event: RegionScriptEvent): void;
  /** A script that the GM has not allowed, or that is not the same any more. */
  refused(regionId: string, sceneId: string): void;
  invoke(
    behavior: BehaviorOf<'custom'>,
    event: {
      event: RegionEvent;
      sceneId: string;
      regionId: string;
      tokenId: string | null;
      config: Record<string, unknown>;
    },
  ): void;
  /** A token went on elsewhere, maybe in another scene: those who play it go with it. */
  follow(userId: string | null, from: string, to: string, token: TokenDocument): void;
  /** A token is on another floor now. */
  showFloor(sceneId: string, token: TokenDocument): void;
  /** Lets a movement be seen to its end. */
  wait(ms: number): Promise<void>;
}

interface Happening extends RegionOccurrence {
  sceneId: string;
  userId: string | null;
  /** How many regions in a row have led to this. */
  depth: number;
}

/** Switches that turn each other on and off are stopped. */
const MAX_DEPTH = 20;
const WALK_MS = 240;

const EFFECT_FLAG = 'regionBehavior';
/** Which of its effects an item is or came with. */
const REFERENCE_FLAG = 'regionEffect';

/** Where a token was put, and not walked: the others do not see it go through walls. */
export const JUMP_FLAG = 'jumpedAt';
const jumpOf = (token: Pick<TokenDocument, 'flags'> | null | undefined): unknown =>
  token?.flags['delve']?.[JUMP_FLAG];
export const hasJumped = (
  before: Pick<TokenDocument, 'flags'> | null | undefined,
  after: Pick<TokenDocument, 'flags'>,
): boolean => jumpOf(after) !== undefined && jumpOf(after) !== jumpOf(before);

function jump(
  token: TokenDocument,
  place: { x: number; y: number; elevation: number },
): TokenDocument {
  return {
    ...token,
    ...place,
    movementHistory:
      token.movementHistory.length > 0
        ? recordMovement(token, { ...place, displaced: true }, token.movementAction)
        : [],
    flags: {
      ...token.flags,
      delve: { ...token.flags['delve'], [JUMP_FLAG]: generateId() },
    },
  };
}

const withToken = (scene: SceneDocument, token: TokenDocument): SceneDocument => ({
  ...scene,
  tokens: scene.tokens.some(({ id }) => id === token.id)
    ? scene.tokens.map((it) => (it.id === token.id ? token : it))
    : [...scene.tokens, token],
});

/**
 * Does what the regions of the world are set up for. It runs on the GM's machine only, whoever moves the
 * token: players neither know all regions nor may do what these do.
 *
 * Changes are looked at as they come and answered after them, so a region never works inside of somebody
 * else's change.
 */
export class RegionRuntime {
  private readonly watch = new RegionWatch();
  private queue: Happening[] = [];
  private scheduled = false;
  /** Set while a region changes a scene. */
  private cause: { depth: number; userId: string | null } | null = null;

  constructor(private readonly world: RegionWorld) {}

  /** Takes a scene as it is: nothing happens in it. */
  remember(scene: SceneDocument): void {
    this.watch.remember(scene);
  }

  forget(sceneId: string): void {
    this.watch.forget(sceneId);
  }

  changed(
    scene: SceneDocument,
    {
      userId = null,
      paths,
    }: { userId?: string | null; paths?: ReadonlyMap<string, TokenPath> } = {},
  ): void {
    const cause = this.cause ?? { depth: 0, userId };
    const found = this.watch.change(scene, paths);
    this.add(found.map((it) => ({ ...it, sceneId: scene.id, ...cause })));
  }

  /** The turn or the round of these tokens has started or ended. */
  turn(
    event: 'tokenTurnStart' | 'tokenTurnEnd' | 'tokenRoundStart' | 'tokenRoundEnd',
    tokenIds: readonly string[],
  ): void {
    for (const tokenId of tokenIds) {
      const scene = this.watch.sceneOf(tokenId);
      const token = scene?.tokens.find(({ id }) => id === tokenId);
      if (!scene || !token) continue;
      this.add(
        this.watch.regionsOf(scene, token).flatMap((region) =>
          region.behaviors
            .filter((behavior) => !behavior.disabled && answersTo(behavior, event))
            .map((behavior) => ({
              event,
              region,
              behavior,
              token,
              sceneId: scene.id,
              userId: null,
              forced: false,
              progress: 1,
              depth: 0,
            })),
        ),
      );
    }
  }

  /** The GM looks at another scene. */
  viewed(before: string | null, after: string | null): void {
    if (before === after) return;
    for (const [sceneId, event] of [
      [before, 'behaviorUnviewed'],
      [after, 'behaviorViewed'],
    ] as const) {
      const scene = sceneId && this.watch.seen(sceneId);
      if (!scene) continue;
      this.add(
        scene.regions.flatMap((region) =>
          region.behaviors
            .filter((behavior) => !behavior.disabled && answersTo(behavior, event))
            .map((behavior) => ({
              event,
              region,
              behavior,
              token: null,
              sceneId: scene.id,
              userId: null,
              forced: false,
              progress: 1,
              depth: 0,
            })),
        ),
      );
    }
  }

  /** The regions a token stands in. */
  regionsOf(tokenId: string): SceneDocument['regions'] {
    const scene = this.watch.sceneOf(tokenId);
    const token = scene?.tokens.find(({ id }) => id === tokenId);
    return scene && token ? this.watch.regionsOf(scene, token) : [];
  }

  private add(happenings: readonly Happening[]): void {
    for (const it of happenings) {
      if (it.depth <= MAX_DEPTH) this.queue.push(it);
      else console.warn(`Delve: regions of "${it.region.name}" keep starting each other, stopped`);
    }
    if (this.scheduled || this.queue.length === 0) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      const due = this.queue;
      this.queue = [];
      for (const it of due) {
        const isShown = it.event === 'tokenAnimateIn' || it.event === 'tokenAnimateOut';
        const answer = isShown
          ? this.world.wait(it.progress * WALK_MS).then(() => this.answer(it))
          : this.answer(it);
        answer.catch((err: unknown) => console.warn('Delve: a region has failed', err));
      }
    });
  }

  /** Changes a scene because of what has happened: what follows from it knows where it came from. */
  private change(
    it: Happening,
    sceneId: string,
    how: (scene: SceneDocument) => SceneDocument,
    step: RegionStep | null = null,
  ): void {
    const outer = this.cause;
    this.cause = { depth: it.depth + 1, userId: it.userId };
    try {
      this.world.change(sceneId, how, this.isGms(it) ? step : null);
    } finally {
      this.cause = outer;
    }
  }

  private readonly isGms = ({ userId }: Happening): boolean =>
    userId === null || this.world.isGm(userId);

  /** The token as it is now, if it still stands there and the behavior is still on. */
  private standing({ sceneId, region, behavior, token }: Happening): TokenDocument | null {
    const scene = this.watch.seen(sceneId);
    const now = scene?.tokens.find(({ id }) => id === token?.id);
    const place = scene?.regions.find(({ id }) => id === region.id);
    const isOn = place?.behaviors.some(({ id, disabled }) => id === behavior.id && !disabled);
    return scene && now && place && isOn && this.watch.contains(scene, place, now) ? now : null;
  }

  private async answer(it: Happening): Promise<void> {
    const { behavior, event, region, sceneId, token, forced } = it;
    switch (behavior.type) {
      case 'pauseGame':
        if (forced || this.isGms(it)) return;
        if (behavior.once) this.switchOff(it);
        this.world.pause();
        return;
      case 'teleport':
        if (!forced) await this.teleport(it, behavior);
        return;
      case 'changeLevel':
        if (!forced) await this.changeLevel(it, behavior);
        return;
      case 'elevation': {
        const now = forced ? null : this.standing(it);
        if (!now) return;
        const { mode, targetElevation } = behavior;
        const elevation = mode === 'add' ? now.elevation + targetElevation : targetElevation;
        if (elevation !== now.elevation) this.raise(it, now, elevation, 'elevation');
        return;
      }
      case 'scrollingText':
        if (!token || !behavior.text) return;
        if (behavior.once) this.switchOff(it);
        this.world.showText(
          sceneId,
          token.id,
          { text: behavior.text, color: behavior.color },
          behavior.visibility,
        );
        return;
      case 'notify': {
        const { message, journalEntryId, journalPageId, gmOnly } = behavior;
        if (!message && !journalEntryId) return;
        this.world.announce(sceneId, { text: message, journalEntryId, journalPageId }, gmOnly);
        return;
      }
      case 'applyEffect':
        await this.applyEffects(it, behavior);
        return;
      case 'executeMacro': {
        const macro = behavior.macroId && this.world.macro(behavior.macroId);
        if (!macro) return;
        if (behavior.approved === macro.command) this.world.run(macro, this.scriptEvent(it));
        else this.world.refused(region.id, sceneId);
        return;
      }
      case 'executeScript': {
        if (!behavior.source.trim()) return;
        const script = {
          name: behavior.name || region.name,
          type: 'script' as const,
          command: behavior.source,
        };
        if (behavior.trusted) this.world.run(script, this.scriptEvent(it));
        else this.world.refused(region.id, sceneId);
        return;
      }
      case 'toggleBehavior':
        this.change(it, sceneId, (scene) => ({
          ...scene,
          regions: switchBehaviors(scene.regions, behavior),
        }));
        return;
      case 'custom':
        this.world.invoke(behavior, {
          event,
          sceneId,
          regionId: region.id,
          tokenId: token?.id ?? null,
          config: behavior.config,
        });
    }
  }

  private scriptEvent({ event, sceneId, region, behavior, token }: Happening): RegionScriptEvent {
    return {
      name: event,
      sceneId,
      regionId: region.id,
      regionName: region.name,
      behaviorId: behavior.id,
      tokenId: token?.id ?? null,
      tokenName: token?.name ?? null,
      actorId: token?.actorId ?? null,
    };
  }

  private switchOff(it: Happening): void {
    this.change(it, it.sceneId, (scene) => ({
      ...scene,
      regions: switchBehaviors(scene.regions, { disable: [it.behavior.id] }),
    }));
  }

  private raise(it: Happening, token: TokenDocument, elevation: number, step: RegionStep): void {
    const next = jump(token, { x: token.x, y: token.y, elevation });
    this.change(
      it,
      it.sceneId,
      (scene) => {
        const now = scene.tokens.find(({ id }) => id === token.id);
        if (!now) return scene;
        const { movementHistory, flags } = next;
        return withToken(scene, { ...now, elevation, movementHistory, flags });
      },
      step,
    );
    this.world.showFloor(it.sceneId, next);
  }

  private async changeLevel(it: Happening, behavior: BehaviorOf<'changeLevel'>): Promise<void> {
    const { region, sceneId, token, userId } = it;
    const scene = this.watch.seen(sceneId);
    if (!scene || !token) return;
    const { movementActions } = behavior;
    if (movementActions.length > 0 && !movementActions.includes(token.movementAction)) return;
    const { bottom, top } = region.elevation;
    const here = scene.levels.find(
      (level) => token.elevation >= level.bottom && token.elevation < level.top,
    );
    const floors = scene.levels.filter(
      (level) =>
        level !== here &&
        (top === null || level.bottom <= top) &&
        (bottom === null || level.top > bottom),
    );
    if (floors.length === 0) return;
    const chosen = await this.world.ask(userId, {
      id: generateId(),
      kind: 'changeLevel',
      sceneId,
      tokenId: token.id,
      options: floors.map(({ id, name }) => ({ id, label: name })),
    });
    const floor = floors.find(({ id }) => id === chosen);
    const now = floor && this.standing(it);
    if (now) this.raise(it, now, floor.bottom, 'changeLevel');
  }

  private async teleport(it: Happening, behavior: BehaviorOf<'teleport'>): Promise<void> {
    const { region, sceneId, token, userId } = it;
    if (!token) return;
    const places = behavior.destinations.flatMap((to) => {
      const scene = this.world.scene(to.sceneId);
      const target = scene?.regions.find(({ id }) => id === to.regionId);
      const isHere = to.sceneId === sceneId && to.regionId === region.id;
      return scene && target && !isHere ? [{ scene, target, id: `${scene.id}.${target.id}` }] : [];
    });
    let place: (typeof places)[number] | undefined = places[0];
    if (!place) return;
    if (behavior.choice || places.length > 1) {
      const chosen = await this.world.ask(userId, {
        id: generateId(),
        kind: 'teleport',
        sceneId,
        tokenId: token.id,
        options: places.map(({ scene, target, id }) => ({
          id,
          label: !behavior.revealed
            ? ''
            : scene.id === sceneId
              ? target.name
              : `${scene.navName || scene.name}: ${target.name}`,
        })),
      });
      place = places.find(({ id }) => id === chosen);
      if (!place) return;
    } else {
      await this.world.wait(WALK_MS);
    }
    const now = this.standing(it);
    const to = this.world.scene(place.scene.id);
    const target = to?.regions.find(({ id }) => id === place.target.id);
    if (!now || !to || !target) return;
    const { placement, snap } = behavior;
    const landing = landingPlace(target, to, now, { placement, snap, from: region });
    if (!landing) return;
    const moved = jump(now, landing);

    if (to.id === sceneId) {
      this.change(it, sceneId, (scene) => withToken(scene, moved), 'teleport');
      this.world.follow(userId, sceneId, sceneId, moved);
      return;
    }
    // It is there before it leaves: an encounter does not lose it on the way
    const arriving = { ...moved, movementHistory: [] };
    this.watch.remember(to);
    this.change(it, to.id, (scene) => withToken(scene, arriving));
    this.change(it, sceneId, (scene) => ({
      ...scene,
      tokens: scene.tokens.filter(({ id }) => id !== now.id),
    }));
    this.world.follow(userId, sceneId, to.id, arriving);
  }

  private async applyEffects(it: Happening, behavior: BehaviorOf<'applyEffect'>): Promise<void> {
    const { token, event } = it;
    if (!token?.actorId) return;
    const given = (who: TokenDocument): ItemDocument[] =>
      this.world.itemsOf(who).filter(({ flags }) => flags['delve']?.[EFFECT_FLAG] === behavior.id);
    if (event === 'tokenExit') {
      if (!behavior.removeOnExit) return;
      const gone = given(token).map(({ id }) => id);
      if (gone.length > 0) this.world.changeItems(token, [], gone);
      return;
    }
    const missing = (who: TokenDocument): string[] => {
      const has = new Set(given(who).map(({ flags }) => flags['delve']?.[REFERENCE_FLAG]));
      return behavior.effects.filter((reference) => !has.has(reference));
    };
    for (const reference of missing(token)) {
      const made = await this.world.makeEffect(reference, token);
      // It may have gone, or come back, while the compendium was read
      const now = this.standing(it);
      if (!now) return;
      if (made.length === 0 || !missing(now).includes(reference)) continue;
      const mark = { [EFFECT_FLAG]: behavior.id, [REFERENCE_FLAG]: reference };
      const add = made.map((item) => ({
        ...item,
        flags: { ...item.flags, delve: { ...item.flags['delve'], ...mark } },
      }));
      this.world.changeItems(now, add, []);
    }
  }
}

/** Whether a region of the scene is of any interest to the rules of the system. */
export const publicPlaces = (
  behaviors: readonly RegionBehaviorDocument[],
): BehaviorOf<'custom'>[] =>
  behaviors.filter(
    (behavior): behavior is BehaviorOf<'custom'> =>
      behavior.type === 'custom' && behavior.isPublic && !behavior.disabled,
  );
