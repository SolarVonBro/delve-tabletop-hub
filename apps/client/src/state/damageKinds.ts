import type { CombatAutomationProvider, DamageKindOption } from '@delve/sdk';

/** Damage types and categories of the game system, with their names, icons and colours. */
export interface DamageKinds {
  readonly types: readonly DamageKindOption[];
  readonly categories: readonly DamageKindOption[];
}

export const damageKindsOf = (
  automation: Pick<CombatAutomationProvider, 'damageTypes' | 'damageCategories'> | null | undefined,
  locale: 'ru' | 'en',
): DamageKinds => ({
  types: automation?.damageTypes?.(locale) ?? [],
  categories: automation?.damageCategories?.(locale) ?? [],
});

export interface DamageLook {
  /** "Persistent fire". */
  readonly title: string;
  readonly color: string;
  readonly icons: readonly string[];
}

/** How damage of a type and a category looks wherever it is written. */
export function damageLook(
  kinds: DamageKinds,
  type: string | null | undefined,
  category?: string | null,
): DamageLook {
  const kind = kinds.types.find((option) => option.value === type);
  const special = kinds.categories.find((option) => option.value === category);
  const names = [special?.label, kind && special ? kind.label.toLowerCase() : kind?.label];
  return {
    title: names.filter(Boolean).join(' '),
    color: kind?.color ? `var(--dui-dmg-${kind.color})` : 'inherit',
    icons: [kind?.icon, special?.icon].filter((icon) => icon !== undefined),
  };
}
