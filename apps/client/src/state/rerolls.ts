import type { RerollResource, SheetModifierEntry, SheetRollRequest } from '@delve/sdk';
import {
  cardOfMessage,
  type ChatController,
  type ChatMessageDocument,
  type RerollKeep,
  type RerollRecord,
  type StructuredRollCard,
  type StructuredRollSource,
} from '@delve/shared';
import { addToFormula, speakerSubject, type CheckWorld } from './checkOutcomes';
import { cardOfRequest, prepareKnown, when, type Eventually } from './checkRolls';

/**
 * A check of the chat rolled once more (`Check.rerollFromMessage` of `foundryvtt/pf2e`): the same dice and
 * modifiers against the same DC. The old message gives way to a new one with both rolls; what the old
 * result did is taken back first. The GM's machine does it, for the players as well.
 */

export interface RerollChoice {
  /** The point that pays for it; without one anybody who may touch the message rolls again. */
  readonly resource?: string;
  readonly keep?: RerollKeep;
}

export interface RerollWorld {
  readonly checks: CheckWorld;
  readonly chat: Pick<ChatController, 'rerollMessage'>;
  /** What an actor pays: its new system data. */
  setActorSystem(actorId: string, system: Record<string, unknown>): void;
  /** Takes back what the result of a message did. */
  takeBack(message: ChatMessageDocument): void;
  say(key: 'new' | 'higher' | 'lower' | 'noPoints', values?: Record<string, string>): string;
}

const CHECKS: readonly unknown[] = ['check', 'attack', 'save', 'skill', 'spell'];

/** Checks of one d20: a roll with two of them and a reroll have had their second chance. */
export function isRerollable(message: ChatMessageDocument): boolean {
  const roll = cardOfMessage(message);
  return (
    typeof roll?.['total'] === 'number' &&
    CHECKS.includes(roll['kind']) &&
    !roll['reroll'] &&
    // The value of an effect is a roll too, but not a check
    /d20/i.test(String(roll['formula'] ?? '')) &&
    !/\dk[hl]/i.test(String(roll['formula'] ?? ''))
  );
}

/** Points the creature of the message can pay with. */
export function rerollResources(
  world: CheckWorld,
  message: ChatMessageDocument,
): readonly RerollResource[] {
  const { actor } = message.speaker;
  const source = actor ? world.source(actor) : null;
  if (!source) return [];
  return (
    world.automation()?.rerollResources?.({
      actor: source,
      actorOf: (id) => world.source(id),
      locale: world.locale(),
      getSetting: (key) => world.setting(key),
    }) ?? []
  );
}

/** The request the message was made of. */
function requestOf(message: ChatMessageDocument): SheetRollRequest {
  const roll = cardOfMessage(message) as StructuredRollCard & Record<string, unknown>;
  const { source, modifiers, formula, ...card } = roll;
  return {
    ...card,
    ...((source ?? {}) as StructuredRollSource),
    label: message.flavor,
    formula: String(formula ?? '1d20'),
    modifiers: (modifiers ?? []) as unknown as readonly SheetModifierEntry[],
    // Results of the old roll
    degreeOfSuccess: undefined,
    flatChecks: undefined,
  };
}

/** Answers with the reason why it was not possible. */
export function rerollMessage(
  world: RerollWorld,
  messageId: string,
  choice: RerollChoice,
  rolled: (message: ChatMessageDocument) => void,
): Eventually<string | null> {
  const { checks } = world;
  const { keep = 'new' } = choice;
  const message = checks.message(messageId);
  if (!message || !isRerollable(message)) return null;
  const subject = speakerSubject(checks, message);
  const noPoints = (): string => world.say('noPoints', { name: message.speaker.alias ?? '' });
  const findResource = (): RerollResource | undefined =>
    rerollResources(checks, message).find(({ id }) => id === choice.resource);
  if (choice.resource && !findResource()) return noPoints();

  const request = requestOf(message);
  const target = request.targetTokenId ? checks.token(request.targetTokenId) : null;
  const known = prepareKnown(checks, request, subject, target, request.edits, { resource: choice.resource });
  return when(known, (prepared): string | null => {
    // Reading the rules takes time: somebody else may have rolled it again or spent the point
    const resource = findResource();
    if (choice.resource && !resource) return noPoints();
    if (!checks.message(messageId)) return null;

    const payer = resource && checks.source(resource.payerId);
    const payment =
      payer &&
      checks.automation()?.payReroll?.({
        resource: resource.id,
        payer,
        actor: subject.actor ?? payer,
        modifiers: request.modifiers ?? [],
        locale: checks.locale(),
        getSetting: (key) => checks.setting(key),
      });
    if (resource && !(payer && payment)) return noPoints();
    if (payer && payment) world.setActorSystem(payer.id, payment.system);

    const made = world.chat.rerollMessage(
      messageId,
      addToFormula(request.formula, payment?.bonus ?? 0),
      cardOfRequest({
        ...request,
        modifiers: payment?.modifiers ?? request.modifiers,
        settle: prepared?.check.settle,
      }),
      {
        keep,
        text: resource?.spent ?? world.say(keep),
        icon: resource?.icon ?? 'dices',
        ...(payment?.modifiers ? { changed: true } : {}),
      },
    );
    const reroll = made && (cardOfMessage(made)?.['reroll'] as RerollRecord | undefined);
    if (made && reroll?.kept === 'new') {
      world.takeBack(message);
      rolled(made);
    }
    return null;
  });
}
