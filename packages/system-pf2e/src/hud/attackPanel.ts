import type { ActorDocument } from '@delve/shared';
import type { CharacterDerivedData } from '../actors/index.js';
import { strikeName } from './actions.js';
import { blastsOf } from './blasts.js';
import type { HudLocale } from './shared.js';

/** Title of the window of one attack; `null` when the character has no such attack. */
export function attackPanelTitle(
  prepared: ActorDocument,
  arg: string,
  locale: HudLocale,
): string | null {
  const cut = arg.indexOf(':');
  const id = arg.slice(cut + 1);
  if (arg.slice(0, cut) === 'blast') {
    return blastsOf(prepared, locale).find((blast) => blast.element === id)?.label ?? null;
  }
  const { attacks = [] } = (prepared.system.derived ?? {}) as Partial<CharacterDerivedData>;
  const attack = attacks.find((it) => it.itemId === id);
  if (!attack) return null;
  const item = prepared.items.find((it) => it.id === id);
  return strikeName(attack, item, locale);
}
