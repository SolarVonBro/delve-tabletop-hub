import type { ActorDocument } from '@delve/shared';
import type { TokenHudEffectBadge, TokenHudInteractionResult } from '@delve/sdk';
import { readPersistentDamage } from '../combat/persistence.js';
import {
  PERSISTENT_PANEL,
  RECOVERY_DC,
  persistentDamageName,
  persistentDamageRoll,
  persistentImageOf,
  persistentRecoveryRoll,
  worstOfEachType,
} from '../combat/persistentDamage.js';
import { sufferedPersistentDamage } from '../combat/persistentRecovery.js';
import { PF2E_CONDITION_VISUALS } from '../icons/index.js';
import { cloneActorSystem, refuse, type HudActionContext, type HudLocale } from './shared.js';

const PERSISTENT = 'persistent-damage';

const conditionText = (locale: HudLocale): string => {
  const visual = PF2E_CONDITION_VISUALS.find(({ slug }) => slug === PERSISTENT);
  return (locale === 'ru' ? visual?.descriptionRu : visual?.descriptionEn) ?? '';
};

/** Every persistent damage is a condition of its own with its own picture and name. */
export function persistentBadges(
  actor: ActorDocument,
  locale: HudLocale,
  isGm: boolean,
): TokenHudEffectBadge[] {
  const ru = locale === 'ru';
  return worstOfEachType(sufferedPersistentDamage(actor)).map((entry): TokenHudEffectBadge => {
    const label = persistentDamageName(entry, { locale, isGm });
    const dc = `${ru ? 'КС' : 'DC'} ${entry.dc ?? RECOVERY_DC}`;
    return {
      id: entry.id,
      slug: PERSISTENT,
      label,
      tooltip: label,
      img: persistentImageOf(entry.damageType),
      group: 'condition',
      description: conditionText(locale),
      rollActionId: `persistent-damage:${entry.id}`,
      decreaseActionId: `remove-persistent:${entry.damageType}`,
      chatActionId: `persistent-to-chat:${entry.id}`,
      editActionId: `edit-persistent:${entry.id}`,
      extraAction: {
        label: `${ru ? 'Проверка восстановления' : 'Roll Assisted Recovery'} (${dc})`,
        actionId: `persistent-recovery:${entry.id}`,
      },
    };
  });
}

const ACTION =
  /^(?:card:)?(edit-persistent|remove-persistent|persistent-damage|persistent-to-chat|persistent-recovery)(?::(.+))?$/;

/**
 * Buttons of persistent damage: `edit-persistent[:<id>]`, `remove-persistent:<damage type>`, and with the
 * id of the damage `persistent-damage`, `persistent-to-chat` and `persistent-recovery`, which is also the
 * button under the damage.
 */
export function handlePersistentDamage(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  const [, verb, arg = ''] = ACTION.exec(actionId) ?? [];
  if (!verb) return undefined;
  if (verb === 'edit-persistent') return { panel: { id: PERSISTENT_PANEL, arg } };
  if (verb === 'remove-persistent') {
    const stored = readPersistentDamage(ctx.prepared);
    const left = stored.filter((entry) => entry.damageType !== arg);
    if (left.length === stored.length) return null;
    return { actorSystemPatch: { ...cloneActorSystem(ctx.actor), persistentDamage: left } };
  }
  const entries = sufferedPersistentDamage(ctx.prepared);
  const entry = entries.find(({ id }) => id === arg);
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
  if (verb === 'persistent-to-chat') {
    return {
      chatCard: {
        title: persistentDamageName(entry, { locale: ctx.locale }),
        content: conditionText(ctx.locale),
        img: persistentImageOf(entry.damageType),
      },
    };
  }
  if (verb === 'persistent-recovery')
    return { rollRequest: persistentRecoveryRoll(entry, context) };
  // A worse one of the same type covers it
  if (!worstOfEachType(entries).includes(entry)) return null;
  return { rollRequest: persistentDamageRoll(entry, context) };
}
