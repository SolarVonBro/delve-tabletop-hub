import type { ActorDocument, ItemDocument } from '@delve/shared';
import { calculateLevelBasedDC } from '../actors/dcMath.js';
import { RARITIES, RARITY_DC_ADJUSTMENTS, type Rarity } from '../constants/index.js';
import { num, rec, sysOf, text, traitsOf, type HudLocale } from '../hud/shared.js';
import { coinsToCopper, isPhysicalItem, type Coins } from '../inventory/index.js';
import { documentOf } from './documents.js';

/** Formulas a character knows (`CharacterCrafting#getFormulas`): links to the items they make. */

export interface Formula {
  readonly uuid: string;
  readonly item: ItemDocument;
  readonly level: number;
  readonly dc: number;
  /** Pieces the price is given for. */
  readonly per: number;
  /** Pieces made with one check. */
  readonly batchSize: number;
}

export interface FormulaContext {
  readonly locale: HudLocale;
  readonly worldItems?: readonly ItemDocument[];
  readonly proficiencyWithoutLevel?: boolean;
}

/** References in the order of the player, each once. */
export function formulaRefs(actor: ActorDocument): string[] {
  const { formulas } = rec(actor.system.crafting);
  const refs = (Array.isArray(formulas) ? formulas : []).map((it) => text(rec(it).uuid));
  return [...new Set(refs.filter(Boolean))];
}

export const rarityOfItem = (item: ItemDocument): Rarity => {
  const s = sysOf(item);
  const own = text(rec(s.traits).rarity) || text(s.rarity);
  return RARITIES.find((it) => it === own) ?? 'common';
};

/** The item level DC with the adjustment for rarity (`calculateDC`). */
export const craftingDc = (item: ItemDocument, proficiencyWithoutLevel = false): number =>
  calculateLevelBasedDC(num(sysOf(item).level), { proficiencyWithoutLevel }) +
  RARITY_DC_ADJUSTMENTS[rarityOfItem(item)];

const isConsumable = (item: ItemDocument): boolean =>
  ['consumable', 'ammo'].includes(item.type) || traitsOf(item).includes('consumable');

export function formulaOf(uuid: string, item: ItemDocument, context: FormulaContext): Formula {
  const per = Math.max(1, num(rec(sysOf(item).price).per, 1));
  return {
    uuid,
    item,
    level: num(sysOf(item).level),
    dc: craftingDc(item, context.proficiencyWithoutLevel),
    per,
    batchSize: Math.max(per, isConsumable(item) ? 4 : 1),
  };
}

/** `null` when there is no such item, `undefined` while it is not loaded. */
export function findFormula(uuid: string, context: FormulaContext): Formula | null | undefined {
  const item = documentOf(uuid, context.locale, context.worldItems);
  if (!item) return item;
  return isPhysicalItem(item) ? formulaOf(uuid, item, context) : null;
}

/** Links to things that no longer exist are left out, as in Foundry. */
export const knownFormulas = (actor: ActorDocument, context: FormulaContext): Formula[] =>
  formulaRefs(actor).flatMap((uuid) => findFormula(uuid, context) ?? []);

/** Known formulas whose items are not loaded yet. */
export const missingFormulas = (actor: ActorDocument, context: FormulaContext): string[] =>
  formulaRefs(actor).filter((uuid) => findFormula(uuid, context) === undefined);

export interface FormulaLevel {
  readonly level: number;
  readonly formulas: readonly Formula[];
}

/** Sections of a list, the highest level first. */
export function byLevel(formulas: readonly Formula[]): FormulaLevel[] {
  const levels = [...new Set(formulas.map((it) => it.level))].sort((a, b) => b - a);
  return levels.map((level) => ({ level, formulas: formulas.filter((it) => it.level === level) }));
}

/** Price of so many pieces in copper; a price may be given for several. */
export function priceOf({ item, per }: Formula, quantity: number): number {
  const price = coinsToCopper(rec(rec(sysOf(item).price).value) as Partial<Coins>);
  return Math.floor((price * Math.max(0, quantity)) / per);
}
