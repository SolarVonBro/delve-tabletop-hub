import type { TokenHudInteractionResult } from '@delve/sdk';
import type { NpcDerivedData } from '../actors/index.js';
import { withAttacksOf } from '../actors/npcAttacks.js';
import type { NpcSystemData } from '../schemas/index.js';
import type { HudActionContext } from './shared.js';

/** `generate-attack:<weapon>`: attacks of a creature out of its weapon. */
export function handleNpcAttackAction(
  { actor, prepared, t }: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  if (!actionId.startsWith('generate-attack:')) return undefined;
  const id = actionId.slice('generate-attack:'.length);
  const weapon = prepared.items.find((it) => it.id === id && it.type === 'weapon');
  if (actor.type !== 'npc' || !weapon) return null;
  const { abilities } = prepared.system as unknown as NpcSystemData;
  const { effectiveLevel, baseLevel, effectiveSize } = prepared.system
    .derived as unknown as NpcDerivedData;
  const { items, created } = withAttacksOf(actor, weapon, {
    abilities,
    level: effectiveLevel,
    baseLevel,
    size: effectiveSize,
  });
  return {
    actorItemsPatch: items,
    message:
      created > 0
        ? t(`Создана атака НИП: ${weapon.name}`, `Generated NPC attack: ${weapon.name}`)
        : t(`Атака НИП привязана к оружию: ${weapon.name}`, `Relinked NPC attack: ${weapon.name}`),
  };
}
