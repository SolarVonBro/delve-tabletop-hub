import type {
  CheckOutcomeChange,
  CheckOutcomeResult,
  CheckTargetInput,
  CombatAutomationProvider,
  SheetRollRequest,
} from '@delve/sdk';
import type {
  ActorDocument,
  ChatCardFollowUp,
  ChatMessageDocument,
  DegreeOfSuccess,
  ItemDocument,
  RollCheckRef,
  RollOutcomeReport,
  TokenDocument,
} from '@delve/shared';

/**
 * Checks against a chosen creature: before the roll the DC of the target, after it what the result does.
 * Everything runs where the GM's data is, for the GM's own rolls and for those of the players alike.
 */

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

export interface CheckScene {
  readonly tokens: readonly TokenDocument[];
  readonly gridSize: number;
  readonly gridDistance: number;
}

/** What the workspace knows. Actors are effective (token changes included) and prepared. */
export interface CheckWorld {
  automation(): CombatAutomationProvider | null;
  token(id: string): TokenDocument | null;
  sceneOf(tokenId: string): CheckScene | null;
  actorOfToken(token: TokenDocument): ActorDocument | null;
  /** The same actor without prepared data: what Undo writes back. */
  sourceOfToken(token: TokenDocument): ActorDocument | null;
  actor(id: string): ActorDocument | null;
  /** The same actor without prepared data. */
  source(id: string): ActorDocument | null;
  message(id: string): ChatMessageDocument | null;
  /** An item that belongs to nobody. */
  item?(id: string): ItemDocument | null;
  /** An item inside of another one of the actor: the spell of a scroll. */
  nestedItem?(actor: ActorDocument, id: string): ItemDocument | null;
  hasPlayerOwner(actor: ActorDocument): boolean;
  setting(key: string): unknown;
  locale(): 'ru' | 'en';
  setConditions(token: TokenDocument, conditions: NonNullable<CheckOutcomeChange['conditions']>): void;
  /** Gives fields of the system data new values. */
  setSystem(token: TokenDocument, system: Readonly<Record<string, unknown>>): void;
  changeItems(token: TokenDocument, add: readonly ItemDocument[], removeIds: readonly string[]): void;
  /** The same for an actor that has no token. */
  changeActorItems(actorId: string, add: readonly ItemDocument[], removeIds: readonly string[]): void;
}

export interface CheckSubject {
  readonly token: TokenDocument | null;
  readonly actor: ActorDocument | null;
}

/** Button of a chat card by its action. */
export function cardButton(
  message: ChatMessageDocument | null | undefined,
  actionId: string,
): ChatCardFollowUp | null {
  const actions = record(message?.rolls[0])['actions'];
  if (!Array.isArray(actions)) return null;
  return (actions as ChatCardFollowUp[]).find((a) => a.actionId === actionId) ?? null;
}

/**
 * The buttons as they are stored: with a mark on every DC the players are not shown. They know the DCs of
 * creatures a player owns (`UserVisibilityPF2e.process`).
 */
export function cardActions(
  world: Pick<CheckWorld, 'setting' | 'hasPlayerOwner'>,
  actor: ActorDocument | null,
  actions: readonly ChatCardFollowUp[] | undefined,
): ChatCardFollowUp[] | undefined {
  const known = (actor && world.hasPlayerOwner(actor)) || world.setting('metagameShowDcs') === true;
  return actions?.map(({ dcHidden: _, ...action }) =>
    action.dc !== undefined && !known ? { ...action, dcHidden: true } : action,
  );
}

function targetInput(
  world: CheckWorld,
  check: RollCheckRef,
  subject: CheckSubject,
  targetToken: TokenDocument | null,
  targetActor: ActorDocument | null,
): CheckTargetInput {
  return {
    check,
    actor: subject.actor,
    token: subject.token,
    targetActor,
    targetToken,
    targetHasPlayerOwner: targetActor !== null && world.hasPlayerOwner(targetActor),
    locale: world.locale(),
    getSetting: (key) => world.setting(key),
  };
}

// --- Formula -----------------------------------------------------------------------------------------

/** "1d20 + 7" with +2 is "1d20 + 9". */
export function addToFormula(formula: string, amount: number): string {
  if (amount === 0) return formula;
  const [, dice = formula, sign = '+', flat = '0'] =
    /^(.*?)\s*([+-])\s*(\d+)\s*$/.exec(formula.trim()) ?? [];
  const total = Number(`${sign}${flat}`) + amount;
  return total === 0 ? dice : `${dice} ${total > 0 ? '+' : '-'} ${Math.abs(total)}`;
}

// --- After the roll ----------------------------------------------------------------------------------

/** What takes the changes of one creature back. */
export interface OutcomeUndoEntry {
  /** Empty for an actor without a token. */
  readonly tokenId: string;
  readonly actorId?: string;
  readonly conditions: Readonly<Record<string, number | boolean | null>>;
  readonly removeItemIds: readonly string[];
  readonly restoreItems: readonly ItemDocument[];
  /** Fields of the system data as they were. */
  readonly system?: Readonly<Record<string, unknown>>;
}

export interface OutcomeOfRoll {
  readonly report: RollOutcomeReport | null;
  readonly undo: readonly OutcomeUndoEntry[];
  readonly rolls: readonly SheetRollRequest[];
}

const idOf = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/** The creature a message speaks for. */
export function speakerSubject(world: CheckWorld, { speaker }: ChatMessageDocument): CheckSubject {
  const token = speaker.token ? world.token(speaker.token) : null;
  if (token) return { token, actor: world.actorOfToken(token) };
  return { token: null, actor: speaker.actor ? world.actor(speaker.actor) : null };
}

/** Effects that end with the roll, e.g. a bonus to the next attack. A reroll does not bring them back. */
export function endSpentEffects(world: CheckWorld, message: ChatMessageDocument): void {
  const ids = record(message.rolls[0])['spentItems'];
  if (!Array.isArray(ids) || ids.length === 0) return;
  const { token, actor } = speakerSubject(world, message);
  if (token) world.changeItems(token, [], ids as string[]);
  else if (actor) world.changeActorItems(actor.id, [], ids as string[]);
}

/** The check of a message, with the creatures it was about; `null` = nothing follows from the roll. */
export function checkOfMessage(
  world: CheckWorld,
  message: ChatMessageDocument,
): { check: RollCheckRef; subject: CheckSubject; target: TokenDocument | null; roll: Record<string, unknown> } | null {
  const roll = record(message.rolls[0]);
  const raw = record(roll['check']);
  const action = idOf(raw['action']);
  if (!action) return null;
  const targetId = idOf(roll['targetTokenId']);
  return {
    check: {
      action,
      variant: idOf(raw['variant']) ?? undefined,
      statistic: idOf(raw['statistic']) ?? undefined,
      item: idOf(raw['item']) ?? undefined,
    },
    subject: speakerSubject(world, message),
    target: targetId ? world.token(targetId) : null,
    roll,
  };
}

/**
 * Applies the result of a check. Resolves to `null` when nothing follows from it. Compendium effects may
 * have to be loaded first, that is why it is a promise.
 */
export async function applyOutcome(
  world: CheckWorld,
  message: ChatMessageDocument,
  options: {
    /** Only says what would happen: a condition on the token would give a blind roll away. */
    readonly hold?: boolean;
    /** The GM pressed the button. */
    readonly confirmed?: boolean;
    /** The GM picked one of the options of the result, which itself is applied already. */
    readonly option?: string;
  } = {},
): Promise<OutcomeOfRoll | null> {
  const run = (): { result: CheckOutcomeResult; about: NonNullable<ReturnType<typeof checkOfMessage>> } | null => {
    // Read again after a wait: the creatures may have changed meanwhile
    const about = checkOfMessage(world, message);
    const automation = world.automation();
    if (!about || !automation?.resolveCheckOutcome) return null;
    const { check, subject, target, roll } = about;
    const result = automation.resolveCheckOutcome({
      ...targetInput(world, check, subject, target, target ? world.actorOfToken(target) : null),
      degree: roll['degreeOfSuccess'] as DegreeOfSuccess | undefined,
      total: Number(roll['total'] ?? 0),
      isMelee: check.action === 'strike' && check.variant !== 'ranged',
      option: options.option,
    });
    return result ? { result, about } : null;
  };
  let done = run();
  if (done?.result.pending) {
    await done.result.pending;
    done = run();
  }
  if (!done || done.result.pending) return null;
  const { result, about } = done;

  const waits =
    !options.confirmed &&
    !options.option &&
    (result.manual || options.hold === true) &&
    result.changes.length + (result.rolls?.length ?? 0) > 0;
  const undo: OutcomeUndoEntry[] = [];
  for (const change of waits ? [] : result.changes) {
    const token = change.who === 'self' ? about.subject.token : about.target;
    const { actor } = about.subject;
    if (token) undo.push(applyChange(world, token, change));
    else if (change.who === 'self' && actor) undo.push(...applyToActor(world, actor.id, change));
  }
  // A choice continues the result it belongs to
  const roll = record(message.rolls[0]);
  const first = options.option ? (roll['outcome'] as RollOutcomeReport | undefined) : undefined;
  if (first) undo.unshift(...((roll['outcomeUndo'] as OutcomeUndoEntry[] | undefined) ?? []));
  const lines = [...(first?.lines ?? []), ...result.lines];
  const report =
    lines.length > 0 || result.gmLines?.length || result.options
      ? {
          lines,
          ...(result.gmLines ? { gmLines: result.gmLines } : {}),
          ...(waits ? { pending: true } : {}),
          ...(result.options && !waits ? { options: result.options } : {}),
        }
      : null;
  return { report, undo, rolls: waits ? [] : (result.rolls ?? []) };
}

/** Conditions belong to tokens; an actor without one still gets the items: a scroll it has tricked. */
function applyToActor(
  world: CheckWorld,
  actorId: string,
  { addItems: add = [], removeItemIds = [] }: CheckOutcomeChange,
): OutcomeUndoEntry[] {
  if (add.length + removeItemIds.length === 0) return [];
  const before = world.source(actorId)?.items ?? [];
  world.changeActorItems(actorId, add, removeItemIds);
  return [
    {
      tokenId: '',
      actorId,
      conditions: {},
      removeItemIds: add.map((it) => it.id),
      restoreItems: before.filter((it) => removeItemIds.includes(it.id)),
    },
  ];
}

function applyChange(
  world: CheckWorld,
  token: TokenDocument,
  change: CheckOutcomeChange,
): OutcomeUndoEntry {
  const before = world.sourceOfToken(token);
  const had = record(before?.system.conditions);
  const shown = new Map(
    token.statusEffects.map((entry) => {
      const [slug = '', value] = entry.split(':');
      return [slug, value ? Number(value) : true] as const;
    }),
  );
  const conditions = change.conditions ?? {};
  const add = change.addItems ?? [];
  const gone = new Set(change.removeItemIds ?? []);
  const entry: OutcomeUndoEntry = {
    tokenId: token.id,
    conditions: Object.fromEntries(
      Object.keys(conditions).map((slug) => {
        const value = had[slug] ?? shown.get(slug);
        return [slug, typeof value === 'number' || value === true ? value : null];
      }),
    ),
    removeItemIds: add.map((it) => it.id),
    restoreItems: (before?.items ?? []).filter((it) => gone.has(it.id)),
    ...(change.system
      ? {
          system: Object.fromEntries(
            Object.keys(change.system).map((key) => [key, before?.system[key] ?? null]),
          ),
        }
      : {}),
  };
  if (change.system) world.setSystem(token, change.system);
  if (Object.keys(conditions).length > 0) world.setConditions(token, conditions);
  if (add.length + gone.size > 0) world.changeItems(token, add, [...gone]);
  return entry;
}

/** The old value; in a list what is missing comes back and what was added since stays. */
function withRestored(now: unknown, old: unknown): unknown {
  if (!Array.isArray(now) || !Array.isArray(old)) return old;
  const ids = new Set(now.map((entry) => record(entry)['id']));
  return [...(now as unknown[]), ...(old as unknown[]).filter((entry) => !ids.has(record(entry)['id']))];
}

/** Takes the result of a message back, latest change first. */
export function undoOutcome(world: CheckWorld, message: ChatMessageDocument): boolean {
  const roll = record(message.rolls[0]);
  const entries = roll['outcomeUndo'];
  if (!Array.isArray(entries) || record(roll['outcome'])['undone'] === true) return false;
  for (const entry of [...(entries as OutcomeUndoEntry[])].reverse()) {
    if (entry.actorId) {
      world.changeActorItems(entry.actorId, entry.restoreItems, entry.removeItemIds);
      continue;
    }
    const token = world.token(entry.tokenId);
    if (!token) continue;
    if (entry.system) {
      const now = world.sourceOfToken(token)?.system ?? {};
      world.setSystem(
        token,
        Object.fromEntries(
          Object.entries(entry.system).map(([key, old]) => [key, withRestored(now[key], old)]),
        ),
      );
    }
    if (Object.keys(entry.conditions).length > 0) world.setConditions(token, entry.conditions);
    if (entry.removeItemIds.length + entry.restoreItems.length > 0) {
      world.changeItems(token, entry.restoreItems, entry.removeItemIds);
    }
  }
  return true;
}
