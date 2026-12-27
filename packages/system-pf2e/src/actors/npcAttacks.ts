import type { ActorDocument, ItemDocument } from '@delve/shared';
import { MAGIC_TRADITIONS } from '../constants/index.js';
import { CREATURE_TRAITS } from '../constants/choiceLists.js';
import { createPf2eItem, type MeleeSystemData, type WeaponSystemData } from '../schemas/index.js';
import {
  LONG_REACH_OF_SIZE,
  npcAttackBonus,
  npcAttackDice,
  REACH_OF_SIZE,
  type NpcAttacker,
} from './npcStrikes.js';
import { meleeUsageOf } from './weaponUsages.js';

/** Attacks of an NPC made from a weapon it carries (`WeaponPF2e#toNPCAttacks` of `foundryvtt/pf2e`). */

const CREATURE_ONLY: ReadonlySet<string> = new Set(
  CREATURE_TRAITS.filter((trait) => !['holy', 'unholy', 'tech'].includes(trait)),
);
const RELOADS: ReadonlySet<string> = new Set(['0', '1', '2', '1-min']);

interface Usage {
  readonly weapon: ItemDocument;
  readonly traits: readonly string[];
  readonly range: number | null;
  readonly isThrown: boolean;
}

/** The weapon as it is, thrown, and in melee for a combination weapon. */
function usagesOf(weapon: ItemDocument): Usage[] {
  const { traits, range } = weapon.system as unknown as WeaponSystemData;
  const slugs = traits.value.map((trait) => trait.toLowerCase());
  const own: Usage = {
    weapon,
    traits: slugs,
    range: range || null,
    isThrown: Boolean(range) && slugs.includes('thrown'),
  };
  const thrown = range ? undefined : slugs.map((t) => /^thrown-(\d+)$/.exec(t)?.[1]).find(Boolean);
  const melee = meleeUsageOf(weapon);
  return [
    own,
    ...(thrown
      ? [
          {
            weapon,
            traits: slugs.map((t) => (t === `thrown-${thrown}` ? 'thrown' : t)),
            range: Number(thrown),
            isThrown: true,
          },
        ]
      : []),
    ...(melee ? usagesOf(melee) : []),
  ];
}

function attackTraits(usage: Usage, npc: NpcAttacker): string[] {
  const { size, reload } = usage.weapon.system as unknown as WeaponSystemData;
  const { range, isThrown } = usage;
  const isMelee = range === null;
  const out = usage.traits
    .flatMap((trait) => {
      if (trait === 'thrown' && range) return [`thrown-${range}`];
      if (trait !== 'reach') return [trait];
      const reach = LONG_REACH_OF_SIZE[size ?? 'med'];
      return reach ? [`reach-${reach}`] : [];
    })
    .filter(
      (trait) =>
        !CREATURE_ONLY.has(trait) &&
        !(trait.startsWith('thrown') && !isThrown) &&
        !(['grapple', 'finesse', 'shove', 'trip'].includes(trait) && !isMelee) &&
        !(trait === 'brutal' && isMelee) &&
        !(trait === 'combination' && (isMelee || isThrown)) &&
        !(trait === 'critical-fusion' && isThrown) &&
        !['artifact', 'cursed'].includes(trait),
    );
  if (usage.traits.some((t) => (MAGIC_TRADITIONS as readonly string[]).includes(t))) {
    out.push('magical');
  }
  const reach = REACH_OF_SIZE[npc.size];
  if (isMelee && reach !== 5 && !out.some((t) => t.startsWith('reach'))) out.push(`reach-${reach}`);
  if (RELOADS.has(reload)) out.push(`reload-${reload}`);
  return [...new Set(out)].sort();
}

function attackOf(
  usage: Usage,
  name: string,
  linkedWeapon: string,
  npc: NpcAttacker,
): ItemDocument {
  const { weapon, range, isThrown } = usage;
  const { damage, slug, rules, reload, splashDamage } =
    weapon.system as unknown as WeaponSystemData;
  const { die, damageType, persistent } = damage;
  const splash = splashDamage.value;
  const dice = npcAttackDice(npc.baseLevel);
  const flat =
    (npc.abilities[range && !isThrown ? 'dex' : 'str'] ?? 0) + (npc.level > 1 ? dice : 0);
  const sign = flat < 0 ? '-' : '+';
  const damageRolls: MeleeSystemData['damageRolls'] = [
    {
      damage: die ? `${dice}${die}${flat === 0 ? '' : `${sign}${Math.abs(flat)}`}` : String(dice),
      damageType,
      category: null,
    },
    ...(splash ? [{ damage: String(splash), damageType, category: 'splash' as const }] : []),
    ...(persistent
      ? [
          {
            damage: `${persistent.number}${persistent.faces ? `d${persistent.faces}` : ''}`,
            damageType: persistent.type,
            category: 'persistent' as const,
          },
        ]
      : []),
  ];
  return createPf2eItem('melee', name, {
    slug,
    weaponType: range && !isThrown ? 'ranged' : 'melee',
    bonus: npcAttackBonus(npc.level),
    damageRolls,
    traits: { value: attackTraits(usage, npc), rarity: 'common' },
    rules: structuredClone(rules),
    rangeIncrement: isThrown ? null : range,
    reload: RELOADS.has(reload) ? reload : '-',
    linkedWeapon,
  });
}

export const attacksOfWeapon = (weapon: ItemDocument, npc: NpcAttacker): ItemDocument[] =>
  usagesOf(weapon).map((usage) => attackOf(usage, weapon.name, weapon.id, npc));

const meleeOf = (item: ItemDocument): Partial<MeleeSystemData> =>
  item.system as unknown as Partial<MeleeSystemData>;

/** Attacks of the creature that were made from the weapon. */
export const attacksMadeFrom = (actor: ActorDocument, weaponId: string): ItemDocument[] =>
  actor.items.filter((it) => it.type === 'melee' && meleeOf(it).linkedWeapon === weaponId);

/** Attacks with one name and one range are the same attack. */
const sameAttack = (a: ItemDocument, b: ItemDocument): boolean => {
  const key = (item: ItemDocument): string => {
    const { rangeIncrement, rangeMax, traits } = meleeOf(item);
    const thrown = traits?.value?.find((trait) => trait.startsWith('thrown-')) ?? '';
    return [item.name, rangeIncrement || '', rangeMax || '', thrown].join('|');
  };
  return key(a) === key(b);
};

/**
 * Items of the creature with fresh attacks of its weapon instead of the ones made before. An attack of the
 * stat block that looks the same is bound to the weapon and stays as it is.
 */
export function withAttacksOf(
  actor: ActorDocument,
  weapon: ItemDocument,
  npc: NpcAttacker,
): { readonly items: ItemDocument[]; readonly created: number } {
  const old = new Set(attacksMadeFrom(actor, weapon.id).map((it) => it.id));
  const kept = actor.items.filter((it) => !old.has(it.id));
  const weapons = new Set(kept.filter((it) => it.type === 'weapon').map((it) => it.id));
  const bound = new Map<string, ItemDocument>();
  const created: ItemDocument[] = [];
  for (const attack of attacksOfWeapon(weapon, npc)) {
    const same = kept.find(
      (it) =>
        it.type === 'melee' &&
        !weapons.has(meleeOf(it).linkedWeapon ?? '') &&
        !bound.has(it.id) &&
        sameAttack(it, attack),
    );
    if (!same) {
      created.push(attack);
      continue;
    }
    const { damageRolls = [], rules = [] } = meleeOf(same);
    const { syncWeaponFeatures: _old, ...system } = same.system;
    bound.set(same.id, {
      ...same,
      system: {
        ...system,
        linkedWeapon: weapon.id,
        // Its numbers may already have what the runes give
        ...(damageRolls.length > 1 || rules.length > 0 ? { syncWeaponFeatures: false } : {}),
      },
    });
  }
  return {
    items: [...kept.map((it) => bound.get(it.id) ?? it), ...created],
    created: created.length,
  };
}
