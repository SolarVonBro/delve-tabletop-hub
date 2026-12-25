import type { ActorDocument } from '@delve/shared';
import type { TokenHudDrawerGroup, TokenHudDrawerItem, TokenHudDrawerSection } from '@delve/sdk';
import {
  FEAT_GROUP_LABELS,
  NO_FEAT_SETTINGS,
  buildFeatGroups,
  type FeatNode,
  type FeatSettings,
} from '../feats/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { descriptionOf, num, parseActionGlyph, sysOf, traitsOf, type HudLocale } from './shared.js';

/** Feats sidebar, matching `reonZ/pf2e-hud` `src/hud/sidebar/feats/application.ts`: the groups of the sheet. */
export function buildFeatsDrawer(
  actor: ActorDocument,
  locale: HudLocale,
  settings: FeatSettings = NO_FEAT_SETTINGS,
): TokenHudDrawerGroup {
  const ru = locale === 'ru';

  const branch = ({ feat, children }: FeatNode, depth: number): TokenHudDrawerItem[] => {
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
        img: resolvePf2eIcon(feat.img, feat.type),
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
      ...children.flatMap((child) => branch(child, depth + 1)),
    ];
  };

  const sections = buildFeatGroups(actor, settings)
    .map((group): TokenHudDrawerSection => ({
      title: FEAT_GROUP_LABELS[group.id][locale],
      items: group.rows.flatMap((row) => (row.node ? branch(row.node, 0) : [])),
    }))
    .filter((section) => section.items.length > 0);
  return {
    id: 'feats',
    label: ru ? 'Черты' : 'Feats',
    icon: 'crown',
    columns: 2,
    disabled: sections.length === 0,
    sections,
  };
}
