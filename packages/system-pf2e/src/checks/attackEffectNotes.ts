import type { ActorDocument, ChatCardOutcomeNote } from '@delve/shared';
import { attackEffectItem, type NpcDerivedData } from '../actors/index.js';
import { pf2eEffectLibrary, slugRef } from '../effects/index.js';
import { slugifyPf2e } from '../constants/index.js';
import { descriptionOf, num } from '../hud/shared.js';

type Locale = 'ru' | 'en';

/**
 * What the GM reads under the damage of a monster (`NPCPF2e#getAttackEffects`): the description of the attack
 * and of everything it does besides damage. Texts the creature does not have itself come from the compendium.
 */
export function attackEffectNotes(
  actor: ActorDocument,
  itemId: string,
  locale: Locale,
): { readonly notes: readonly ChatCardOutcomeNote[] } | { readonly missing: readonly string[] } {
  const { strikes } = actor.system.derived as NpcDerivedData;
  const effects = strikes.find((strike) => strike.itemId === itemId)?.attackEffects ?? [];
  const attack = actor.items.find((item) => item.id === itemId);
  const description = attack ? descriptionOf(attack) : '';
  const missing: string[] = [];
  const notes: ChatCardOutcomeNote[] = description ? [{ text: description, visibility: 'gm' }] : [];
  for (const effect of effects) {
    const own = attackEffectItem(actor, effect);
    if (own) {
      const count = own.type === 'consumable' ? ` (${num(own.system.quantity, 1)})` : '';
      notes.push({ title: `${own.name}${count}`, text: descriptionOf(own), visibility: 'gm' });
      continue;
    }
    const ref = slugRef('action', slugifyPf2e(effect));
    const entry = pf2eEffectLibrary.lookup(ref);
    if (entry === undefined) missing.push(ref);
    if (!entry) continue;
    const ru = locale === 'ru';
    notes.push({
      title: ru ? entry.nameRu : entry.nameEn,
      text: (ru && entry.descRu) || entry.descEn,
      visibility: 'gm',
    });
  }
  return missing.length > 0 ? { missing } : { notes };
}
