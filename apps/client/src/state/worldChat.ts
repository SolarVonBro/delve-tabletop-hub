import {
  USER_ROLES,
  type ActorDocument,
  type ChatMessageDocument,
  type RerollRecord,
  type UserDocument,
} from '@delve/shared';

/**
 * User ids behind the names of a whisper, as in Foundry: `gm` and `players` are groups, then come the
 * names of the users, then the names of their characters.
 */
export function resolveWhisperNames(
  names: readonly string[],
  users: readonly Pick<UserDocument, 'id' | 'name' | 'role' | 'characterId'>[],
  actors: readonly Pick<ActorDocument, 'id' | 'name'>[],
  gmNames: readonly string[] = [],
): string[] {
  const gmWords = new Set(['gm', 'dm', ...gmNames.map((name) => name.toLowerCase())]);
  const found = names.flatMap((raw) => {
    const name = raw.trim().toLowerCase();
    if (gmWords.has(name)) return users.filter((user) => user.role >= USER_ROLES.ASSISTANT);
    if (name === 'players') return users.filter((user) => user.role < USER_ROLES.ASSISTANT);
    const byName = users.filter((user) => user.name.toLowerCase() === name);
    if (byName.length > 0) return byName;
    const characters = new Set(
      actors.filter((actor) => actor.name.toLowerCase() === name).map((actor) => actor.id),
    );
    return users.filter((user) => user.characterId && characters.has(user.characterId));
  });
  return [...new Set(found.map((user) => user.id))];
}

const DICE = new Set([4, 6, 8, 10, 12, 20, 100]);
const MAX_DICE = 12;

/** Dice of a message with what they really came up with. */
export function diceOfMessage(
  msg: Pick<ChatMessageDocument, 'rolls'>,
): { readonly faces: number; readonly value: number }[] {
  return msg.rolls
    .map((roll) => {
      // Of a reroll only the new dice fall, even when the old result counts
      const reroll = roll['reroll'] as RerollRecord | undefined;
      return reroll?.kept === 'old' ? reroll.other : roll;
    })
    .flatMap((roll) => (Array.isArray(roll['terms']) ? (roll['terms'] as unknown[]) : []))
    .flatMap((raw) => {
      const term = raw as { faces?: number; results?: { value: number }[] };
      const faces = Number(term.faces);
      if (!DICE.has(faces) || !Array.isArray(term.results)) return [];
      return term.results.map((result) => ({ faces, value: Number(result.value) }));
    })
    .slice(0, MAX_DICE);
}
