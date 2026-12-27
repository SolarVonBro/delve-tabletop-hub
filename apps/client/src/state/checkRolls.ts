import type {
  CheckModifierRow,
  CheckPrepareInput,
  CheckPreview,
  CheckSide,
  DamagePreview,
  PendingCheck,
  PreparedCheck,
  PreparedDamage,
  SheetModifierEntry,
  SheetRollRequest,
} from '@delve/sdk';
import {
  itemOfMessage,
  type ActorDocument,
  type RollEdits,
  type StructuredRollCard,
  type TokenDocument,
} from '@delve/shared';
import {
  addToFormula,
  cardButton,
  speakerSubject,
  type CheckSubject,
  type CheckWorld,
} from './checkOutcomes';
import { linkOf, subjectOfLink } from './textLinks';

/**
 * One way for every roll: who rolls against whom goes to the system, which answers with the modifiers, the
 * DC and the rules of this very roll. The GM's machine does it for its own rolls and for those of the
 * players; a player gets only the preview for the dialog.
 */

export type Eventually<T> = T | Promise<T>;

/** Goes on at once when the value is there: compendium effects are rarely missing. */
export const when = <T, R>(value: Eventually<T>, next: (value: T) => Eventually<R>): Eventually<R> =>
  value instanceof Promise ? value.then(next) : next(value);

export interface RollPlan {
  /** Ready to be rolled. */
  readonly request: SheetRollRequest;
  /** What the dialog shows. */
  readonly preview: CheckPreview;
  /** Damage the system counts has a dialog of its own. */
  readonly damage?: DamagePreview;
  readonly warning?: string;
}

export const sideOf = (world: CheckWorld, { token, actor }: CheckSubject): CheckSide => ({
  token,
  actor,
  source: token ? world.sourceOfToken(token) : actor && world.source(actor.id),
});

const NOBODY: CheckSubject = { token: null, actor: null };

/** The creature a check goes against, or the one that a saving throw is made because of. */
function opposerOf(
  world: CheckWorld,
  request: SheetRollRequest,
  target: TokenDocument | null,
): CheckSubject {
  const { card, link, versus } = request.check ?? {};
  // The text says what its creature does to the one who rolls, or what is done to it
  if (versus === 'text') return link ? subjectOfLink(world, link) : NOBODY;
  if (!card) return target ? { token: target, actor: world.actorOfToken(target) } : NOBODY;
  const message = world.message(card.messageId);
  return message ? speakerSubject(world, message) : NOBODY;
}

/** Who rolls against whom, and where: what the system asks about every roll. */
function situation(
  world: CheckWorld,
  request: SheetRollRequest,
  subject: CheckSubject,
  against: CheckSubject,
): Omit<CheckPrepareInput, 'check'> {
  const link = request.check?.link ?? request.damageRef?.link;
  const scene = against.token && subject.token ? world.sceneOf(against.token.id) : null;
  const together = scene?.tokens.some((tok) => tok.id === subject.token?.id);
  return {
    self: sideOf(world, subject),
    target: sideOf(world, against),
    targetHasPlayerOwner: against.actor !== null && world.hasPlayerOwner(against.actor),
    scene: scene && together ? { ...scene, actorOf: (tok) => world.actorOfToken(tok) } : null,
    traits: request.traits,
    notes: request.notes,
    ...(link ? { link: linkOf(world, link) } : {}),
    locale: world.locale(),
    getSetting: (key) => world.setting(key),
  };
}

/** Rules may live in the compendium: once they are read, the roll is prepared again. */
export function prepared<T extends object>(run: () => T | PendingCheck | null): Eventually<T | null> {
  const first = run();
  if (!first || !('pending' in first)) return first;
  return first.pending.then(() => {
    const again = run();
    return again && !('pending' in again) ? again : null;
  });
}

export type Known = { readonly check: PreparedCheck; readonly opposer: CheckSubject };

/** The check as the system knows it; `null` = the request carries everything itself. */
export function prepareKnown(
  world: CheckWorld,
  request: SheetRollRequest,
  subject: CheckSubject,
  target: TokenDocument | null,
  edits: RollEdits | undefined,
  reroll?: CheckPrepareInput['reroll'],
): Eventually<Known | null> {
  const { check } = request;
  const automation = world.automation();
  if (!check || !automation?.prepareCheck) return null;
  const run = (): PreparedCheck | PendingCheck | null => {
    const against = opposerOf(world, request, target);
    const button =
      check.card && cardButton(world.message(check.card.messageId), check.card.actionId);
    return automation.prepareCheck!({
      ...situation(world, request, subject, against),
      check,
      edits,
      reroll,
      dc: button?.dc ?? request.dc,
      dcHidden: button ? button.dcHidden === true : request.dcHidden,
    });
  };
  return when(
    prepared(run),
    (check): Known | null => check && { check, opposer: opposerOf(world, request, target) },
  );
}

function prepareKnownDamage(
  world: CheckWorld,
  request: SheetRollRequest,
  subject: CheckSubject,
  target: TokenDocument | null,
  edits: RollEdits | undefined,
): Eventually<PreparedDamage | null> {
  const { damageRef: damage } = request;
  if (damage?.link) subject = subjectOfLink(world, damage.link);
  const automation = world.automation();
  if (request.kind !== 'damage' || !damage || !automation?.prepareDamage) return null;
  const against = opposerOf(world, request, target);
  const message = damage.message ? world.message(damage.message) : null;
  // The card of somebody else says nothing about this creature
  const item = message?.speaker.actor === subject.actor?.id ? itemOfMessage(message) : null;
  return prepared(() =>
    automation.prepareDamage!({
      ...situation(world, request, subject, against),
      damage,
      item,
      edits,
    }),
  );
}

const entryOf = (row: CheckModifierRow): SheetModifierEntry => ({
  slug: row.slug,
  label: row.label,
  type: row.type,
  modifier: row.modifier,
  enabled: !row.ignored,
  suppressed: !row.enabled && !row.ignored,
});

/** What the players may learn about a roll of this creature. */
const secrecy = (
  world: CheckWorld,
  request: SheetRollRequest,
  roller: ActorDocument | null,
): Pick<SheetRollRequest, 'breakdownHidden' | 'resultHidden'> => ({
  breakdownHidden:
    roller !== null &&
    request.check?.action !== 'flat-check' &&
    !world.hasPlayerOwner(roller) &&
    world.setting('metagameShowBreakdowns') !== true,
  resultHidden: world.setting('metagameShowResults') === false,
});

const NO_CHECK: CheckPreview = {
  modifiers: [],
  total: 0,
  substitutions: [],
  rollTwice: 'normal',
  traits: [],
  itemTraits: [],
  flanking: false,
};

export function planRoll(
  world: CheckWorld,
  request: SheetRollRequest,
  subject: CheckSubject,
  target: TokenDocument | null,
  edits?: RollEdits,
): Eventually<RollPlan> {
  // Damage of a text is dealt by its creature, whoever rolls it
  const dealer = request.damageRef?.link && subjectOfLink(world, request.damageRef.link);
  const secret = secrecy(world, request, (dealer ?? subject).actor);
  if (request.kind === 'damage' && request.damageRef) {
    return when(prepareKnownDamage(world, request, subject, target, edits), (damage): RollPlan => {
      const { breakdownHidden } = secret;
      // What deals it may be gone from the sheet: the damage is what it was then
      if (!damage) return plainPlan(world, { ...request, breakdownHidden }, edits);
      return {
        preview: NO_CHECK,
        damage,
        warning: damage.warning,
        request: {
          ...request,
          breakdownHidden,
          formula: damage.formula,
          traits: damage.traits,
          itemTraits: damage.itemTraits,
          tags: damage.tags,
          notes: damage.notes,
          damageBreakdown: damage.breakdown,
          damageBypass: damage.bypass,
          damageOptions: damage.options,
          inspect: damage.inspect,
          degreeOfSuccess: damage.outcome,
          targetName: undefined,
          targetTokenId: damage.aimed ? target?.id : undefined,
          edits,
        },
      };
    });
  }
  return when(prepareKnown(world, request, subject, target, edits), (known): RollPlan => {
    if (!known) {
      // The system does not know the roll: it is made as asked
      const { card } = request.check ?? {};
      const button = card && cardButton(world.message(card.messageId), card.actionId);
      const isAttack = request.kind === 'attack' || request.kind === 'spell';
      return plainPlan(
        world,
        {
          ...request,
          ...secret,
          ...(button?.dc === undefined ? {} : { dc: button.dc, dcHidden: button.dcHidden === true }),
          targetName: (isAttack ? target?.name : null) ?? request.targetName ?? null,
          targetTokenId: isAttack ? (target?.id ?? null) : null,
        },
        edits,
      );
    }
    const { check, opposer } = known;
    const against = check.aimed || request.check?.card || request.check?.versus ? opposer : NOBODY;
    return {
      preview: check,
      warning: check.warning,
      request: {
        ...request,
        ...secret,
        formula: check.formula,
        modifiers: check.modifiers.map(entryOf),
        traits: check.traits,
        itemTraits: check.itemTraits,
        tags: check.tags,
        dc: check.dc,
        dcHidden: check.dcHidden,
        dcInfo: check.dcInfo,
        targetName: against.token?.name ?? against.actor?.name ?? null,
        targetTokenId: against.token?.id ?? null,
        flanking: check.flanking,
        // The tags name them already
        rollTwice: undefined,
        edits,
        settle: check.settle,
      },
    };
  });
}

/** The dialog of a player: nothing about the DC or the target, and `null` when the system does not know the check. */
export const previewForPlayer = (
  world: CheckWorld,
  request: SheetRollRequest,
  subject: CheckSubject,
  target: TokenDocument | null,
  edits: RollEdits | undefined,
): Eventually<CheckPreview | DamagePreview | null> => {
  if (request.kind === 'damage') {
    return when(prepareKnownDamage(world, request, subject, target, edits), (damage) => {
      if (!damage) return null;
      const { name, critical, base, formula, dice, modifiers, traits, itemTraits } = damage;
      return { name, critical, base, formula, dice, modifiers, traits, itemTraits };
    });
  }
  return when(prepareKnown(world, request, subject, target, edits), (known) => {
    if (!known) return null;
    const { modifiers, total, substitutions, rollTwice, traits, itemTraits, flanking } = known.check;
    return { modifiers, total, substitutions, rollTwice, traits, itemTraits, flanking };
  });
};

const D20 = /^\s*1?d20\b/i;

/** Is the roll a check, that can be rolled twice? */
export const isCheckFormula = (formula: string): boolean => /(?<![a-z])d20(?!\d)/i.test(formula);

/** A roll the system knows nothing about: only its own modifiers can be changed. */
export function plainPlan(
  world: Pick<CheckWorld, 'automation'>,
  request: SheetRollRequest,
  edits?: RollEdits,
): RollPlan {
  const [, dice = request.formula, sign = '+', flat = '0'] =
    /^(.*?)\s*([+-])\s*(\d+)\s*$/.exec(request.formula.trim()) ?? [];
  const given = (request.modifiers ?? []).map((m, i): CheckModifierRow => ({
    slug: m.slug || `modifier-${i + 1}`,
    label: m.label,
    type: m.type ?? 'untyped',
    modifier: m.modifier,
    enabled: m.enabled !== false && !m.suppressed,
    ignored: m.enabled === false,
  }));
  const sum = (rows: readonly CheckModifierRow[]): number =>
    rows.reduce((total, row) => total + (row.enabled ? row.modifier : 0), 0);
  /** A formula may contain more than the modifiers explain. */
  const rest = Number(`${sign}${flat}`) - sum(given);

  const { off = [], on = [], added = [] } = edits ?? {};
  let rows: readonly CheckModifierRow[] = given;
  if (off.length + on.length + added.length > 0) {
    const all = [
      ...given.map((row) => ({ ...row, ignored: row.ignored && !on.includes(row.slug) })),
      ...added.map((m, i) => ({
        slug: `added-${i + 1}`,
        label: m.label,
        type: m.type,
        modifier: m.value,
        ignored: false,
      })),
    ].map((row) => {
      const ignored = row.ignored || off.includes(row.slug);
      return { ...row, ignored, enabled: !ignored };
    });
    rows = world.automation()?.stackModifiers?.(all) ?? all;
  }
  const rollTwice = edits?.rollTwice ?? request.rollTwice ?? 'normal';
  const total = rest + sum(rows);
  const rolled =
    rollTwice === 'normal' ? dice : dice.replace(D20, rollTwice === 'fortune' ? '2d20kh1' : '2d20kl1');
  return {
    preview: {
      modifiers: rows,
      total,
      substitutions: [],
      rollTwice,
      traits: request.traits ?? [],
      itemTraits: request.itemTraits ?? [],
      flanking: request.flanking === true,
    },
    request: {
      ...request,
      formula: addToFormula(rolled, total),
      modifiers: rows.length > 0 ? rows.map(entryOf) : undefined,
      rollTwice,
    },
  };
}

// --- Between the request and the card ---------------------------------------------------------------------

export const cardOfRequest = (request: SheetRollRequest): StructuredRollCard => ({
  kind: request.kind,
  modifiers: request.modifiers?.map(({ label, modifier, ...rest }) => ({ label, value: modifier, ...rest })),
  traits: request.traits,
  itemTraits: request.itemTraits,
  tags: request.tags,
  dc: request.dc,
  dcHidden: request.dcHidden,
  dcInfo: request.dcInfo,
  damageFormula: request.damageFormula,
  damageType: request.damageType,
  damageRef: request.damageRef,
  damageBypass: request.damageBypass,
  damageOptions: request.damageOptions,
  inspect: request.inspect,
  damageKinds: request.damageKinds,
  hitsSpeaker: request.hitsSpeaker,
  damageBreakdown: request.damageBreakdown,
  degreeOfSuccess: request.degreeOfSuccess,
  img: request.img,
  actionCost: request.actionCost,
  rollTwice: request.rollTwice,
  flatChecks: request.flatChecks,
  targetName: request.targetName,
  targetTokenId: request.targetTokenId,
  flanking: request.flanking,
  check: request.check,
  edits: request.edits,
  title: request.title,
  actions: request.actions,
  notes: request.notes,
  raise: request.raise,
  settle: request.settle,
  breakdownHidden: request.breakdownHidden,
  resultHidden: request.resultHidden,
  suppressDamageButtons: request.suppressDamageButtons,
});

/** The roll of a player as it came to the host. */
export const requestOfCard = (card: StructuredRollCard, formula: string): SheetRollRequest => {
  const { modifiers, ...rest } = card;
  return {
    ...rest,
    label: card.title ?? '',
    formula,
    modifiers: modifiers?.map(({ label, value, type, enabled, suppressed }, i) => ({
      slug: `modifier-${i + 1}`,
      label,
      modifier: value,
      type,
      enabled,
      suppressed,
    })),
  };
};
