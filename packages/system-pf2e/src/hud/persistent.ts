import type { TokenHudInteractionResult } from '@delve/sdk';
import { readPersistentDamage } from '../combat/persistence.js';
import {
  persistentDamageRoll,
  persistentRecoveryRoll,
  worstOfEachType,
} from '../combat/persistentDamage.js';
import { refuse, type HudActionContext } from './shared.js';

/** `persistent-damage:<id>` and `persistent-recovery:<id>`; the latter is also the button under the damage. */
export function handlePersistentDamage(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  const found = /^(?:persistent-damage|(?:card:)?persistent-recovery):(.+)$/.exec(actionId);
  if (!found) return undefined;
  const entries = readPersistentDamage(ctx.prepared);
  const entry = entries.find(({ id }) => id === found[1]);
  if (!entry) {
    return refuse(
      ctx.t(
        'Этого продолжительного урона у существа уже нет',
        'The creature no longer takes this persistent damage',
      ),
    );
  }
  const context = {
    locale: ctx.locale,
    isGm: ctx.viewer.isGm,
    getSetting: ctx.viewer.getSetting,
  };
  if (!actionId.startsWith('persistent-damage:')) {
    return { rollRequest: persistentRecoveryRoll(entry, context) };
  }
  // A worse one of the same type covers it
  if (!worstOfEachType(entries).includes(entry)) return null;
  return { rollRequest: persistentDamageRoll(entry, context) };
}
