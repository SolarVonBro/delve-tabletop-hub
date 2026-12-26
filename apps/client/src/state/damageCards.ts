import type { CombatDamageApplyResult, CreaturePatches, PendingCheck } from '@delve/sdk';
import {
  alterDamage,
  cardOfMessage,
  type ChatDamageReport,
  type ChatMessageDocument,
  type DamageRoll,
  type DegreeOfSuccess,
  type StructuredChatCardInput,
  type TokenDocument,
} from '@delve/shared';
import { prepared, sideOf, when, type Eventually } from './checkRolls';
import { speakerSubject, type CheckWorld } from './checkOutcomes';
import { dedupeTokenIdsByGroup } from './tokenGroups';

/**
 * Buttons of a damage roll in the chat (`applyDamageFromMessage` of `foundryvtt/pf2e`). Everything runs
 * where the GM's data is, for the GM's own clicks and for those of the players alike.
 */

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

export interface DamageRequest {
  readonly rollIndex: number;
  /** Below zero: healing. */
  readonly multiplier: number;
  readonly addend: number;
  readonly tokenIds: readonly string[];
  readonly shieldBlock?: string | true;
}

/** The workspace as the damage changes it. */
export interface DamageWorld extends CheckWorld {
  write(token: TokenDocument, patches: CreaturePatches): void;
  /** The last step: marks the dead, shows the number over the token, tells the players and redraws. */
  settle(
    token: TokenDocument,
    after: { readonly hpAfter: number; readonly instantDeath: boolean; readonly healing: boolean },
  ): void;
  hitPoints(token: TokenDocument): { readonly current: number; readonly max: number };
  /** Patches that set the hit points of a world without a system that knows damage. */
  setHitPoints(token: TokenDocument, value: number): CreaturePatches;
  /** `card.whisper`: the players do not see it. */
  report(token: TokenDocument, card: StructuredChatCardInput, userId: string): void;
  gmIds(): string[];
  markUndone(messageId: string): void;
  say(key: 'damage' | 'healing' | 'undone', values: Record<string, string | number>): string;
}

/** What a roll of the message comes to for one creature; `null` = the roll is no damage. */
export function damageOfRoll(
  roll: Record<string, unknown> | undefined,
  { multiplier, addend }: Pick<DamageRequest, 'multiplier' | 'addend'>,
): DamageRoll | number | null {
  const damage = roll?.['damage'] as DamageRoll | undefined;
  const total = damage?.total ?? roll?.['total'];
  if (typeof total !== 'number') return null;
  // Both the bonus and the healing carry the sign of the multiplier
  if (multiplier < 0) return Math.min(0, multiplier * total + addend);
  return damage ? alterDamage(damage, multiplier, addend) : Math.max(0, Math.floor(total * multiplier) + addend);
}

/** A world whose system knows nothing about damage: hit points go up and down. */
function plainDamage(world: DamageWorld, token: TokenDocument, damage: DamageRoll | number): CombatDamageApplyResult {
  const amount = typeof damage === 'number' ? damage : damage.total;
  const { current, max } = world.hitPoints(token);
  const hpAfter = Math.max(0, Math.min(max, current - amount));
  return {
    applied: amount,
    hpAfter,
    instantDeath: false,
    text: world.say(amount < 0 ? 'healing' : 'damage', { amount: Math.abs(amount) }),
    persistent: [],
    details: [],
    breakdown: [],
    notes: [],
    warnings: [],
    undo: hpAfter === current ? null : { hp: current - hpAfter },
    ...world.setHitPoints(token, hpAfter),
  };
}

/** Writes the result down and tells about it. */
function finish(
  world: DamageWorld,
  tokenId: string,
  result: CombatDamageApplyResult | null,
  userId: string,
): readonly string[] {
  const token = world.token(tokenId);
  const actor = token && world.actorOfToken(token);
  if (!result || !token || !actor) return [];
  const playerOwned = world.hasPlayerOwner(actor);
  const { applied, text, persistent, breakdown, details, notes, undo } = result;
  const report: ChatDamageReport = {
    tokenId,
    actorId: token.actorId,
    name: token.name,
    text,
    ...(applied < 0 ? { healing: true } : {}),
    ...(persistent.length > 0 ? { persistent } : {}),
    ...(breakdown.length > 0 ? { breakdown } : {}),
    ...(details.length > 0 ? { details } : {}),
    ...(playerOwned ? { detailsForAll: true } : {}),
  };
  const isSecret = world.setting('metagameSecretDamage') === true && !playerOwned;
  world.report(
    token,
    {
      title: '',
      content: '',
      damageReport: report,
      damageUndo: undo,
      notes,
      inspect: result.inspect,
      rollMode: 'public',
      ...(isSecret ? { whisper: world.gmIds() } : {}),
    },
    userId,
  );
  world.write(token, result);
  world.settle(token, { ...result, healing: applied < 0 });
  return result.warnings;
}

function applyToToken(
  world: DamageWorld,
  message: ChatMessageDocument,
  request: DamageRequest,
  tokenId: string,
  userId: string,
): Eventually<readonly string[]> {
  const damage = damageOfRoll(message.rolls[request.rollIndex], request);
  if (damage === null) return [];
  const card = cardOfMessage(message) ?? {};
  const { shieldBlock } = request;
  const run = (): CombatDamageApplyResult | PendingCheck | null => {
    const token = world.token(tokenId);
    const actor = token && world.actorOfToken(token);
    if (!token || !actor) return null;
    const automation = world.automation();
    if (!automation) return plainDamage(world, token, damage);
    const origin = speakerSubject(world, message);
    return automation.applyDamage({
      target: sideOf(world, { token, actor }),
      origin: origin.actor ? sideOf(world, origin) : null,
      damage,
      options: card['damageOptions'] as string[] | undefined,
      persistentNow: card['hitsSpeaker'] === true,
      outcome: card['degreeOfSuccess'] as DegreeOfSuccess | undefined,
      bypass: card['damageBypass'] as Record<string, unknown> | undefined,
      ...(shieldBlock ? { shieldBlock } : {}),
      locale: world.locale(),
      getSetting: (key) => world.setting(key),
    });
  };
  return when(prepared(run), (result) => finish(world, tokenId, result, userId));
}

/** Hit points typed over a token: exactly that much, whatever the creature is made of. */
export function applyTypedDamage(
  world: DamageWorld,
  tokenId: string,
  amount: number,
  userId: string,
): Eventually<readonly string[]> {
  const run = (): CombatDamageApplyResult | PendingCheck | null => {
    const token = world.token(tokenId);
    const actor = token && world.actorOfToken(token);
    if (!token || !actor) return null;
    return (
      world.automation()?.applyDamage({
        target: sideOf(world, { token, actor }),
        damage: amount,
        final: true,
        locale: world.locale(),
        getSetting: (key) => world.setting(key),
      }) ?? plainDamage(world, token, amount)
    );
  };
  return when(prepared(run), (result) => finish(world, tokenId, result, userId));
}

/** Applies a damage roll to creatures one after another; the answer are warnings for whoever pressed it. */
export function applyCardDamage(
  world: DamageWorld,
  message: ChatMessageDocument,
  request: DamageRequest,
  userId: string,
): Eventually<readonly string[]> {
  const uniqueIds = dedupeTokenIdsByGroup(request.tokenIds, (id) => world.token(id));
  return uniqueIds.reduce<Eventually<readonly string[]>>(
    (done, tokenId) =>
      when(done, (warnings) =>
        when(applyToToken(world, message, request, tokenId, userId), (more) => [...warnings, ...more]),
      ),
    [],
  );
}

/** Takes the damage of a report back; `null` = there is nothing to take back. */
export function undoCardDamage(world: DamageWorld, message: ChatMessageDocument): string | null {
  const card = cardOfMessage(message);
  const report = card?.['damageReport'] as ChatDamageReport | undefined;
  const undo = card?.['damageUndo'];
  if (!report || !undo || card['undone'] === true) return null;
  const token = world.token(report.tokenId);
  const actor = token && world.actorOfToken(token);
  if (!token || !actor) return null;
  const automation = world.automation();
  const result = automation
    ? automation.undoDamage({
        target: sideOf(world, { token, actor }),
        undo: record(undo),
        locale: world.locale(),
      })
    : (() => {
        const { current, max } = world.hitPoints(token);
        const hpAfter = Math.max(0, Math.min(max, current + Number(record(undo)['hp'])));
        return {
          hpAfter,
          message: world.say('undone', { name: token.name }),
          ...world.setHitPoints(token, hpAfter),
        };
      })();
  world.write(token, result);
  world.markUndone(message.id);
  world.settle(token, { hpAfter: result.hpAfter, instantDeath: false, healing: report.healing !== true });
  return result.message;
}
