import type { TokenAura } from '@delve/shared';
import type { Pf2eAuraDefinition } from '../rules/elements/index.js';

/** `userColorForActor`: for a creature nobody plays and no user is known of. */
const FALLBACK_COLOR = '#43dfdf';

const HEX = /^#[0-9a-f]{6}$/i;

export interface AuraLookContext {
  /** Colour of the user whose character has the aura. */
  readonly userColor?: string;
  /** The creature is on the side of the party: players see the border and the squares of its auras. */
  readonly isAlly: boolean;
}

/** An aura of a rule as the canvas draws it (`AuraRuleElement#processAppearanceData`, `AuraRenderer`). */
export function pf2eAuraToTokenAura(aura: Pf2eAuraDefinition, look: AuraLookContext): TokenAura {
  const own = look.userColor && HEX.test(look.userColor) ? look.userColor : FALLBACK_COLOR;
  const colorOf = (color: string): string => (HEX.test(color) ? color : own);
  const { border, highlight, texture } = aura.appearance;
  const { translation = null, ...picture } = texture ?? {};
  return {
    id: `pf2e-aura-${aura.slug}`,
    name: aura.label,
    radius: aura.radius,
    color: colorOf(highlight.color),
    opacity: highlight.alpha,
    borderStyle: 'solid',
    visibility: look.isAlly ? 'all' : 'gm',
    wallsBlock: true,
    traits: [...aura.traits],
    systemSlug: aura.slug,
    look: {
      border: border && { color: colorOf(border.color), alpha: border.alpha },
      texture: texture && {
        ...(picture as Omit<typeof texture, 'translation'>),
        x: translation?.x ?? 0,
        y: translation?.y ?? 0,
      },
    },
  };
}
