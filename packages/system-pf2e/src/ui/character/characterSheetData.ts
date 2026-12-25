import type { ItemDocument } from '@delve/shared';
import { featCategoryOf } from '../../feats/index.js';

/** Boons of the Pathfinder Society have a tab of their own (`CharacterPF2e#prepareFeats`). */
export const isSocietyBoon = (item: ItemDocument): boolean =>
  item.type === 'feat' && featCategoryOf(item) === 'pfsboon';
