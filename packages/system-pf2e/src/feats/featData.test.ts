import { describe, expect, it } from 'vitest';
import { preparePf2eItem } from '../actors/index.js';
import { createPf2eItem } from '../schemas/index.js';
import { adjustedFeat, isSubclassFeature, withOwnAncestry } from './featData.js';

type Raw = Record<string, unknown>;
const feat = (system: Raw) => createPf2eItem('feat', 'Feat', system as never);
const traits = (...value: string[]) => ({ value, rarity: 'common' });

describe('category and traits of a feat', () => {
  it('go together', () => {
    expect(adjustedFeat('general', []).traits).toEqual(['general']);
    expect(adjustedFeat('skill', []).traits).toEqual(['skill', 'general']);
    expect(adjustedFeat('skill', ['archetype']).traits).toEqual(['archetype', 'skill']);
    expect(adjustedFeat('general', ['dedication'])).toMatchObject({ category: 'class' });
    expect(adjustedFeat('class', ['dedication']).traits).toContain('archetype');
  });

  it('are derived, and the document keeps its own', () => {
    const item = preparePf2eItem(
      feat({ category: 'ancestry', maxTakable: 3, traits: traits('lineage') }),
    );
    expect(item.system).toMatchObject({ onlyLevel1: true, maxTakable: 1 });
    expect((item.system.derived as { source: Raw }).source).toMatchObject({
      onlyLevel1: false,
      maxTakable: 3,
    });
  });

  it('names the ancestry of whoever has the feat', () => {
    const item = feat({ category: 'ancestry', traits: traits('ancestry', 'magical') });
    const own = (slug: string | null) =>
      (withOwnAncestry(item, slug).system.traits as { value: string[] }).value;
    expect(own('elf')).toEqual(['elf', 'magical']);
    expect(own(null)).toEqual(['magical']);
  });

  it('lets only a feature of the first level be a subclass', () => {
    const feature = { category: 'classfeature', level: 1, traits: traits('wizard') };
    expect(isSubclassFeature(feat(feature))).toBe(true);
    expect(isSubclassFeature(feat({ ...feature, level: 3 }))).toBe(false);
    expect(isSubclassFeature(feat({ ...feature, category: 'class' }))).toBe(false);
    expect(isSubclassFeature(feat(feature), createPf2eItem('class', 'Wizard'))).toBe(false);
  });
});
