import type {
  CheckOutcomeChange,
  CheckOutcomeResult,
  CheckTargetInput,
  CombatAttackContextResult,
  CombatAutomationProvider,
  SheetModifierEntry,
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
  StructuredRollCard,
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
  message(id: string): ChatMessageDocument | null;
  hasPlayerOwner(actor: ActorDocument): boolean;
  setting(key: string): unknown;
  locale(): 'ru' | 'en';
  setConditions(token: TokenDocument, conditions: NonNullable<CheckOutcomeChange['conditions']>): void;
  changeItems(token: TokenDocument, add: readonly ItemDocument[], removeIds: readonly string[]): void;
}

export interface CheckSubject {
  readonly token: TokenDocument | null;
  readonly actor: ActorDocument | null;
}

/** Everything the target adds to a roll. */
export interface CompletedCheck {
  readonly dc?: number;
  readonly dcHidden?: boolean;
  readonly raise?: SheetRollRequest['raise'];
  readonly targetName: string | null;
  readonly targetTokenId: string | null;
  readonly flanking: boolean;
  readonly flatChecks?: CombatAttackContextResult['flatChecks'];
  /** Modifiers that are not in the formula yet. */
  readonly modifiers: readonly SheetModifierEntry[];
  readonly warning?: string;
}

type CheckRequest = Pick<SheetRollRequest, 'kind' | 'traits' | 'dc' | 'check'>;

const NO_TARGET: CompletedCheck = {
  targetName: null,
  targetTokenId: null,
  flanking: false,
  modifiers: [],
};

export function completeCheck(
  world: CheckWorld,
  request: CheckRequest,
  subject: CheckSubject,
  target: TokenDocument | null,
): CompletedCheck {
  const { kind, check, traits, dc } = request;
  const automation = world.automation();
  if (check?.card) {
    const button = cardButton(world.message(check.card.messageId), check.card.actionId);
    return { ...NO_TARGET, dc: button?.dc, dcHidden: button?.dcHidden === true };
  }
  const targetActor = target ? world.actorOfToken(target) : null;

  if (kind === 'attack' || kind === 'spell') {
    const scene = target ? world.sceneOf(target.id) : null;
    if (!target || !scene || !automation) return NO_TARGET;
    const actorsById = new Map(
      scene.tokens.flatMap((tok) => {
        const actor = world.actorOfToken(tok);
        return actor ? [[tok.id, actor] as const] : [];
      }),
    );
    const ctx = automation.evaluateAttackContext({
      attackerToken: subject.token,
      attackerActor: subject.actor,
      targetToken: target,
      targetActor,
      allTokens: [...scene.tokens],
      gridSize: scene.gridSize,
      gridDistance: scene.gridDistance,
      attackTraits: traits,
      isSpell: kind === 'spell',
      ...(check?.action === 'strike' ? { isMelee: check.variant !== 'ranged' } : {}),
      actorsById,
      getSetting: (key) => world.setting(key),
    });
    return {
      dc: dc === undefined && ctx.targetAc !== null ? ctx.targetAc : undefined,
      dcHidden: hidesNumbers(world, targetActor),
      targetName: target.name,
      targetTokenId: target.id,
      flanking: ctx.flanking,
      flatChecks: ctx.flatChecks.length > 0 ? ctx.flatChecks : undefined,
      modifiers: ctx.extraModifiers,
    };
  }

  if (!check || !automation?.resolveCheck) return NO_TARGET;
  const result = automation.resolveCheck(targetInput(world, check, subject, target, targetActor));
  if (!result) return NO_TARGET;
  return {
    dc: result.dc ?? undefined,
    dcHidden: result.dcHidden,
    raise: result.raise,
    targetName: target?.name ?? null,
    targetTokenId: target?.id ?? null,
    flanking: false,
    modifiers: result.modifiers ?? [],
    warning: result.warning,
  };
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

/** The buttons as they are stored: with a mark on every DC the players are not shown. */
export const cardActions = (
  world: Pick<CheckWorld, 'setting'>,
  actions: readonly ChatCardFollowUp[] | undefined,
): ChatCardFollowUp[] | undefined =>
  actions?.map(({ dcHidden: _, ...action }) =>
    action.dc !== undefined && world.setting('metagameShowDcs') !== true
      ? { ...action, dcHidden: true }
      : action,
  );

/** The players do not know the numbers of a creature nobody of them owns, unless the world shows DCs. */
const hidesNumbers = (world: CheckWorld, actor: ActorDocument | null): boolean =>
  actor !== null && !world.hasPlayerOwner(actor) && world.setting('metagameShowDcs') !== true;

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

interface CardModifier {
  readonly type?: string;
  readonly enabled?: boolean;
  readonly suppressed?: boolean;
}

/** Adds the modifiers of the target; a bonus that a better one of its type covers changes nothing. */
export function mergeModifiers<T extends CardModifier>(
  current: readonly T[],
  added: readonly SheetModifierEntry[],
  valueOf: (modifier: T) => number,
  make: (entry: SheetModifierEntry) => T,
): { modifiers: T[]; delta: number } {
  let modifiers = [...current];
  let delta = 0;
  for (const entry of added) {
    const rival = modifiers.find(
      (m) =>
        entry.modifier > 0 &&
        entry.type !== undefined &&
        entry.type !== 'untyped' &&
        m.type === entry.type &&
        m.enabled !== false &&
        !m.suppressed &&
        valueOf(m) > 0,
    );
    if (rival && valueOf(rival) >= entry.modifier) {
      modifiers.push(make({ ...entry, suppressed: true }));
      continue;
    }
    if (rival) {
      modifiers = modifiers.map((m) => (m === rival ? { ...m, suppressed: true } : m));
      delta -= valueOf(rival);
    }
    modifiers.push(make(entry));
    delta += entry.modifier;
  }
  return { modifiers, delta };
}

/** Completes the roll of a player on the host; `card` already went through the sanitizer. */
export function completePlayerCard(
  world: CheckWorld,
  roll: { readonly formula: string; readonly card: StructuredRollCard },
  subject: CheckSubject,
  target: TokenDocument | null,
): { formula: string; card: StructuredRollCard } {
  const { card } = roll;
  const done = completeCheck(world, card, subject, target);
  const own = card.modifiers ?? [];
  const { modifiers, delta } = mergeModifiers(
    own,
    // A reroll already carries them
    done.modifiers.filter((m) => !own.some((o) => o.label === m.label && o.value === m.modifier)),
    (m) => m.value,
    ({ label, modifier, type, enabled, suppressed }) => ({
      label,
      value: modifier,
      type,
      enabled,
      suppressed,
    }),
  );
  return {
    formula: addToFormula(roll.formula, delta),
    card: {
      ...card,
      modifiers,
      dc: done.dc ?? card.dc,
      // A DC the player set by hand is no secret
      dcHidden: done.dc !== undefined ? done.dcHidden === true : card.dcHidden === true,
      raise: done.raise,
      targetName: done.targetName,
      targetTokenId: done.targetTokenId,
      flanking: done.flanking,
      flatChecks: done.flatChecks,
    },
  };
}

// --- After the roll ----------------------------------------------------------------------------------

/** What takes the changes of one creature back. */
export interface OutcomeUndoEntry {
  readonly tokenId: string;
  readonly conditions: Readonly<Record<string, number | boolean | null>>;
  readonly removeItemIds: readonly string[];
  readonly restoreItems: readonly ItemDocument[];
}

export interface OutcomeOfRoll {
  readonly report: RollOutcomeReport | null;
  readonly undo: readonly OutcomeUndoEntry[];
  readonly rolls: readonly SheetRollRequest[];
}

const idOf = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/** The check of a message, with the creatures it was about; `null` = nothing follows from the roll. */
export function checkOfMessage(
  world: CheckWorld,
  message: ChatMessageDocument,
): { check: RollCheckRef; subject: CheckSubject; target: TokenDocument | null; roll: Record<string, unknown> } | null {
  const roll = record(message.rolls[0]);
  const raw = record(roll['check']);
  const action = idOf(raw['action']);
  if (!action) return null;
  const token = message.speaker.token ? world.token(message.speaker.token) : null;
  const actor = token
    ? world.actorOfToken(token)
    : message.speaker.actor
      ? world.actor(message.speaker.actor)
      : null;
  const targetId = idOf(roll['targetTokenId']);
  return {
    check: {
      action,
      variant: idOf(raw['variant']) ?? undefined,
      statistic: idOf(raw['statistic']) ?? undefined,
    },
    subject: { token, actor },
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
    if (token) undo.push(applyChange(world, token, change));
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
  };
  if (Object.keys(conditions).length > 0) world.setConditions(token, conditions);
  if (add.length + gone.size > 0) world.changeItems(token, add, [...gone]);
  return entry;
}

/** Takes the result of a message back, latest change first. */
export function undoOutcome(world: CheckWorld, message: ChatMessageDocument): boolean {
  const roll = record(message.rolls[0]);
  const entries = roll['outcomeUndo'];
  if (!Array.isArray(entries) || record(roll['outcome'])['undone'] === true) return false;
  for (const entry of [...(entries as OutcomeUndoEntry[])].reverse()) {
    const token = world.token(entry.tokenId);
    if (!token) continue;
    if (Object.keys(entry.conditions).length > 0) world.setConditions(token, entry.conditions);
    if (entry.removeItemIds.length + entry.restoreItems.length > 0) {
      world.changeItems(token, entry.restoreItems, entry.removeItemIds);
    }
  }
  return true;
}
