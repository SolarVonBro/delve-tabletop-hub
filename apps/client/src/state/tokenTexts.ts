import type { ActorDocument, TokenDocument } from '@delve/shared';
import type { FloatyTextOptions } from '@delve/engine';
import type { TokenTextEntry } from '@delve/networking';
import { statusEffectsToConditionRecord } from './tokenActorSync';
import type { TokenHpSnapshot } from './tokenResourceSync';

/**
 * Text that rises over a token when it loses Hit Points or gains an effect: `TokenPF2e#showFloatyText`
 * with the rules of `ActorPF2e#_onUpdate` and `AbstractEffectPF2e#handleChange`. The GM's client compares
 * every token with its previous state, whoever changed it, and tells the players.
 */

interface ShownEffect {
  readonly name: string;
  /** Conditions are named in the language of each viewer. */
  readonly slug?: string;
  readonly value?: number;
  readonly unidentified: boolean;
  readonly fromAura: boolean;
}

export interface TokenTextState {
  readonly hp: number;
  readonly temp: number;
  readonly max: number;
  readonly level: unknown;
  readonly effects: ReadonlyMap<string, ShownEffect>;
}

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};

export function readTokenTextState(
  token: TokenDocument,
  actor: ActorDocument | null,
  hp: TokenHpSnapshot,
  options: {
    /** A real condition; markers such as "dead" are drawn over the token without a text. */
    readonly isCondition: (slug: string) => boolean;
    readonly isAuraCondition: (slug: string) => boolean;
  },
): TokenTextState {
  const effects = new Map<string, ShownEffect>();
  for (const [slug, value] of Object.entries(statusEffectsToConditionRecord(token.statusEffects))) {
    if (!options.isCondition(slug)) continue;
    effects.set(`condition:${slug}`, {
      name: slug,
      slug,
      value: typeof value === 'number' ? value : undefined,
      unidentified: false,
      fromAura: options.isAuraCondition(slug),
    });
  }
  for (const item of actor?.items ?? []) {
    if (item.type !== 'effect' && item.type !== 'affliction') continue;
    const badge = record(item.system.badge);
    effects.set(`item:${item.id}`, {
      name: item.name,
      value: badge.type === 'counter' && typeof badge.value === 'number' ? badge.value : undefined,
      unidentified: item.system.unidentified === true,
      fromAura: Object.values(record(item.flags)).some((scope) => Boolean(record(scope).aura)),
    });
  }
  const details = record(actor?.system.details);
  return {
    hp: hp.current,
    temp: hp.temp,
    max: hp.max,
    level: record(details.level).value ?? details.level ?? actor?.system.level,
    effects,
  };
}

export interface TokenTextRules {
  /** The change is applied damage or healing, or its undo. */
  readonly damaged: boolean;
  readonly playerOwned: boolean;
  readonly inCombat: boolean;
  /** Several linked tokens of one actor: only the first one shows effects. */
  readonly showEffects: boolean;
}

export interface TokenTextChange {
  readonly entry: TokenTextEntry;
  readonly unidentified?: boolean;
}

export function tokenTextChanges(
  before: TokenTextState,
  after: TokenTextState,
  rules: TokenTextRules,
): TokenTextChange[] {
  const out: TokenTextChange[] = [];
  // Damage counts what temporary Hit Points took; other changes are told for the characters of players only
  const amount = after.hp - before.hp + (rules.damaged ? after.temp - before.temp : 0);
  const announced = rules.damaged || (rules.playerOwned && before.level === after.level);
  if (amount !== 0 && announced) {
    out.push({
      entry: { kind: 'hp', amount, share: Math.min(1, Math.abs(amount) / Math.max(1, after.max)) },
    });
  }
  if (!rules.showEffects) return out;

  const tell = (effect: ShownEffect, added: boolean, value?: number): void => {
    if (effect.fromAura && !rules.inCombat) return;
    out.push({
      entry: { kind: 'effect', added, name: effect.name, slug: effect.slug, value },
      unidentified: effect.unidentified,
    });
  };
  for (const [key, effect] of before.effects) if (!after.effects.has(key)) tell(effect, false);
  for (const [key, effect] of after.effects) {
    const old = before.effects.get(key);
    if (!old) tell(effect, true, effect.value);
    else if (effect.slug && old.value && effect.value && old.value !== effect.value) {
      tell(effect, effect.value > old.value, effect.value);
    }
  }
  return out;
}

/** How an entry looks: size and direction as in the reference, colors of Delve. */
export function describeTokenText(
  entry: TokenTextEntry,
  conditionName: (slug: string) => string,
): { text: string; style: FloatyTextOptions } {
  if (entry.kind === 'hp') {
    return {
      text: entry.amount > 0 ? `+${entry.amount}` : `−${-entry.amount}`,
      style: {
        color: entry.amount > 0 ? 0x52e078 : 0xff4444,
        fontSize: Math.round(16 + 32 * entry.share),
        direction: 'up',
      },
    };
  }
  if (entry.kind === 'text') {
    return {
      text: entry.text,
      style: { color: Number.parseInt(entry.color.slice(1, 7), 16), fontSize: 28, direction: 'up' },
    };
  }
  const name = entry.slug ? conditionName(entry.slug) : entry.name;
  const value = entry.value && !/ \d+$/.test(name) ? ` ${entry.value}` : '';
  return {
    text: `${entry.added ? '+' : '−'} ${name}${value}`,
    style: {
      color: entry.added ? 0xf4dca0 : 0xb4b4c0,
      fontSize: 18,
      direction: entry.added ? 'up' : 'down',
    },
  };
}
