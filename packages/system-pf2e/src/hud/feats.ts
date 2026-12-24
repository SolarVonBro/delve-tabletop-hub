import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { TokenHudDrawerGroup, TokenHudDrawerItem, TokenHudDrawerSection } from '@delve/sdk';
import { resolvePf2eIcon } from '../icons/index.js';
import {
  descriptionOf,
  num,
  parseActionGlyph,
  rec,
  sysOf,
  text,
  traitsOf,
  type HudLocale,
} from './shared.js';

/** Feats sidebar, matching `reonZ/pf2e-hud` `src/hud/sidebar/feats/application.ts`. */

const GROUPS: ReadonlyArray<{ key: string; ru: string; en: string }> = [
  { key: 'ancestryfeature', ru: 'Особенности родословной', en: 'Ancestry Features' },
  { key: 'classfeature', ru: 'Классовые особенности', en: 'Class Features' },
  { key: 'ancestry', ru: 'Черты родословной', en: 'Ancestry Feats' },
  { key: 'class', ru: 'Классовые черты', en: 'Class Feats' },
  { key: 'archetype', ru: 'Черты архетипов', en: 'Archetype Feats' },
  { key: 'skill', ru: 'Черты навыков', en: 'Skill Feats' },
  { key: 'general', ru: 'Общие черты', en: 'General Feats' },
  { key: 'mythic', ru: 'Мифические черты', en: 'Mythic Feats' },
  { key: 'bonus', ru: 'Бонусные черты', en: 'Bonus Feats' },
];

const groupOf = (feat: ItemDocument): string => {
  const category = text(sysOf(feat).category).toLowerCase();
  return GROUPS.some((g) => g.key === category) ? category : 'bonus';
};

const parentIdOf = (feat: ItemDocument): string =>
  text(rec(rec(rec(feat.flags).pf2e).grantedBy).id);

export function buildFeatsDrawer(actor: ActorDocument, locale: HudLocale): TokenHudDrawerGroup {
  const ru = locale === 'ru';
  const feats = actor.items.filter((it) => it.type === 'feat');
  const ids = new Set(feats.map((f) => f.id));
  const placed = new Set<string>();

  const branch = (feat: ItemDocument, depth: number): TokenHudDrawerItem[] => {
    if (placed.has(feat.id)) return [];
    placed.add(feat.id);
    const s = sysOf(feat);
    const glyph = parseActionGlyph(
      s.actionType === 'reaction' || s.actionType === 'free' ? s.actionType : s.actions,
    );
    const level = num(s.level);
    return [
      {
        id: `feat-${feat.id}`,
        label: feat.name,
        subtitle: level > 0 ? `${ru ? 'Ур.' : 'Lv.'} ${level}` : undefined,
        img: resolvePf2eIcon(feat.img, 'feat'),
        actionGlyph: glyph === 'P' ? undefined : glyph,
        kind: 'feat',
        itemId: feat.id,
        actorId: actor.id,
        chatActionId: `item-to-chat:${feat.id}`,
        depth: depth > 0 ? depth : undefined,
        traits: traitsOf(feat),
        description: descriptionOf(feat),
        proficient: true,
      },
      ...feats.filter((f) => parentIdOf(f) === feat.id).flatMap((f) => branch(f, depth + 1)),
    ];
  };

  const roots = feats.filter((f) => !ids.has(parentIdOf(f)));
  const sections = GROUPS.map((g): TokenHudDrawerSection => ({
    title: ru ? g.ru : g.en,
    items: roots.filter((f) => groupOf(f) === g.key).flatMap((f) => branch(f, 0)),
  }));
  // Feats that grant each other in a loop have no root, but they must not disappear
  const orphans = feats.filter((f) => !placed.has(f.id)).flatMap((f) => branch(f, 0));
  if (orphans.length > 0) {
    const bonus = sections.pop()!;
    sections.push({ ...bonus, items: [...bonus.items, ...orphans] });
  }

  const filled = sections.filter((sec) => sec.items.length > 0);
  return {
    id: 'feats',
    label: ru ? 'Черты' : 'Feats',
    icon: 'crown',
    columns: 2,
    disabled: filled.length === 0,
    sections: filled,
  };
}
