import type { FeatCategory } from '../../../constants/index.js';
import { useI18n } from '@delve/ui';
import { text } from '../../../hud/shared.js';
import type { GivenItem } from '../../../schemas/index.js';
import { FEAT_CATEGORY_LABELS } from '../../compendiumBrowserConfig.js';
import { refuseDrop, type AbstractFormProps } from './abstractForm.js';
import { useFormDrop } from './useFormDrop.js';

/**
 * An ancestry, a background and a class take feats dropped anywhere on their form; the list of what they give
 * takes only those of its category (`ABCSheetPF2e`, `data-valid-drops`).
 */
export function useGivenDrop(
  props: AbstractFormProps,
  takes: FeatCategory,
  change: (items: GivenItem[]) => void,
): ReturnType<typeof useFormDrop> {
  const { t } = useI18n();
  const nameOf = (slug: string): string =>
    FEAT_CATEGORY_LABELS[slug as FeatCategory]?.[props.locale] ?? slug;
  return useFormDrop(props.ctx, (item, uuid, place) => {
    if (item.type !== 'feat') return false;
    const category = text(item.system.category);
    if (category !== takes && place?.closest('[data-testid="pf2e-given-items"]')) {
      const names = { bad: nameOf(category), good: nameOf(takes) };
      refuseDrop(t('pf2e.itemSheet.invalidCategory', names));
      return true;
    }
    const level = Math.min(20, Math.max(0, Math.trunc(Number(item.system.level ?? 1)) || 0));
    const items = (props.sys.items as GivenItem[] | undefined) ?? [];
    change([...items, { uuid, name: item.name, level }]);
    return true;
  });
}
