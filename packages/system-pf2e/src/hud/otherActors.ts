import type { ActorDocument, ItemDocument, TokenDocument } from '@delve/shared';
import type {
  TokenHudDrawerGroup,
  TokenHudDrawerItem,
  TokenHudDrawerSection,
  TokenHudModel,
  TokenHudStatPill,
  TokenHudViewerContext,
} from '@delve/sdk';
import type {
  FamiliarDerivedData,
  HazardDerivedData,
  VehicleDerivedData,
} from '../actors/index.js';
import {
  DAMAGE_TYPE_LABELS,
  SAVE_LABELS,
  SAVE_TYPES,
  SKILL_DEFINITIONS,
  type DamageType,
  type SkillSlug,
} from '../constants/index.js';
import { formatCheckFormula, formatSignedModifier } from '../rules/modifiers/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { buildActionItemSections } from './actions.js';
import { extractActiveEffects } from './effects.js';
import { FAMILIAR_ABILITY_LABELS } from './familiarAbilities.js';
import { buildExtrasDrawer } from './extras.js';
import { buildItemsDrawer } from './items.js';
import {
  descriptionOf,
  foundryActionIcon,
  num,
  rec,
  sysOf,
  text,
  traitsOf,
  type HudLocale,
} from './shared.js';
import { buildSkillsDrawer } from './skills.js';
import {
  buildInfoBadges,
  buildSpeedsList,
  dispositionToAlliance,
  flatStatPill,
  formatIwrList,
  statisticPill,
} from './statBlock.js';

/** HUD models of hazards, vehicles and familiars (`pf2e-hud` `src/hud/base/advanced.ts` and `statistics`). */

const levelText = (level: number, locale: HudLocale): string =>
  `${locale === 'ru' ? 'Ур.' : 'Lv.'} ${level}`;

const card = (
  id: string,
  label: string,
  description: string,
  extra: Partial<TokenHudDrawerItem> = {},
): TokenHudDrawerItem => ({
  id,
  label,
  description,
  img: foundryActionIcon('P'),
  kind: 'action',
  proficient: true,
  ...extra,
});

/** Attacks of actors whose preparation does not derive strikes: the `melee` items as they are. */
function flatStrikes(actor: ActorDocument, locale: HudLocale): TokenHudDrawerItem[] {
  return actor.items
    .filter((it) => it.type === 'melee')
    .map((it: ItemDocument): TokenHudDrawerItem => {
      const s = sysOf(it);
      const bonus = num(s.bonus);
      const step = traitsOf(it).includes('agile') ? 4 : 5;
      const rolls = (Array.isArray(s.damageRolls) ? s.damageRolls : []).map(rec);
      const damage = text(rolls[0]?.damage);
      return {
        id: `melee-${it.id}`,
        label: it.name,
        subtitle:
          rolls
            .map(
              (r) =>
                `${text(r.damage)} ${(DAMAGE_TYPE_LABELS[r.damageType as DamageType]?.[locale] ?? text(r.damageType)).toLowerCase()}`,
            )
            .join(' + ') || undefined,
        img: resolvePf2eIcon(it.img, 'melee'),
        actionGlyph: '1',
        kind: 'strike',
        itemId: it.id,
        actorId: actor.id,
        formula: formatCheckFormula(bonus),
        mapButtons: [0, 1, 2].map((i) => ({
          label: formatSignedModifier(bonus - step * i),
          formula: formatCheckFormula(bonus - step * i),
        })),
        damageFormula: damage || undefined,
        critDamageFormula: damage ? `(${damage}) * 2` : undefined,
        damageType: text(rolls[0]?.damageType) || undefined,
        traits: traitsOf(it),
        description: descriptionOf(it),
        proficient: true,
      };
    });
}

function actionsDrawer(sections: readonly TokenHudDrawerSection[], locale: HudLocale): TokenHudDrawerGroup {
  const filled = sections.filter((sec) => sec.items.length > 0);
  return {
    id: 'actions',
    label: locale === 'ru' ? 'Действия' : 'Actions',
    icon: 'swords',
    columns: 2,
    disabled: filled.length === 0,
    sections: filled,
  };
}

export function buildHazardHud(
  token: TokenDocument,
  actor: ActorDocument,
  locale: HudLocale,
  viewer: TokenHudViewerContext,
): TokenHudModel {
  const ru = locale === 'ru';
  const t = (r: string, e: string): string => (ru ? r : e);
  const d = actor.system.derived as HazardDerivedData;
  const details = rec(actor.system.details);
  const attrs = rec(actor.system.attributes);
  const rawSaves = rec(attrs.saves);
  const iwr = formatIwrList(rec(attrs.iwr));

  // How the hazard works and is disabled is known to the GM only
  const gmItems: TokenHudDrawerItem[] = [];
  if (viewer.isGm === true) {
    const checks = (Array.isArray(details.disableChecks) ? details.disableChecks : [])
      .map(rec)
      .map((c) => {
        const def = SKILL_DEFINITIONS[text(c.skill) as SkillSlug] as { ru: string; en: string } | undefined;
        return `${def ? def[locale] : text(c.skill)} ${t('КС', 'DC')} ${num(c.dc)}`;
      })
      .join(', ');
    if (text(details.disable) || checks) {
      gmItems.push(
        card('hazard-disable', t('Обезвреживание', 'Disable'), text(details.disable), {
          subtitle: checks || undefined,
        }),
      );
    }
    if (text(details.routine)) {
      gmItems.push(card('hazard-routine', t('Порядок действий', 'Routine'), text(details.routine)));
    }
    if (text(details.reset)) {
      gmItems.push(card('hazard-reset', t('Перезарядка', 'Reset'), text(details.reset)));
    }
  }

  return {
    systemId: 'pf2e',
    actorType: 'hazard',
    subtitle: `${d.isComplex ? t('Сложная опасность', 'Complex Hazard') : t('Опасность', 'Hazard')} · ${levelText(d.level, locale)}`,
    level: d.level,
    alliance: dispositionToAlliance(token.disposition),
    ac: { value: d.ac },
    hardness: d.hardness,
    saves: SAVE_TYPES.flatMap((st) =>
      typeof rawSaves[st] === 'number'
        ? [flatStatPill(st, rawSaves[st], SAVE_LABELS[st][locale], locale)]
        : [],
    ),
    quickSkills: [
      flatStatPill(
        'stealth',
        d.stealthBonus,
        t('Скрытность', 'Stealth'),
        locale,
        `${t('Скрытность', 'Stealth')} ${t('КС', 'DC')} ${d.stealthDC}`,
      ),
    ],
    activeEffects: extractActiveEffects(actor, locale, viewer.worldTime),
    iwr,
    drawers: [
      actionsDrawer(
        [
          { title: t('Атаки', 'Strikes'), items: flatStrikes(actor, locale) },
          ...buildActionItemSections(actor, locale, false),
          { title: t('Устройство опасности', 'Hazard Details'), items: gmItems },
        ],
        locale,
      ),
    ],
  };
}

export function buildVehicleHud(
  token: TokenDocument,
  actor: ActorDocument,
  locale: HudLocale,
  viewer: TokenHudViewerContext,
): TokenHudModel {
  const t = (r: string, e: string): string => (locale === 'ru' ? r : e);
  const d = actor.system.derived as VehicleDerivedData;
  const details = rec(actor.system.details);
  return {
    systemId: 'pf2e',
    actorType: 'vehicle',
    subtitle: `${t('Транспорт', 'Vehicle')} · ${levelText(d.level, locale)}`,
    level: d.level,
    alliance: dispositionToAlliance(token.disposition),
    ac: { value: d.ac },
    hardness: d.hardness,
    speeds: buildSpeedsList(rec(details.speeds), locale),
    saves: [flatStatPill('fortitude', d.fortitude, SAVE_LABELS.fortitude[locale], locale)],
    activeEffects: extractActiveEffects(actor, locale, viewer.worldTime),
    iwr: formatIwrList(rec(rec(actor.system.attributes).iwr)),
    drawers: [
      actionsDrawer(
        [
          {
            title: t('Управление', 'Piloting'),
            items: [
              card('vehicle-piloting', t('Проверка управления', 'Piloting Check'), text(details.crew), {
                subtitle: `${d.pilotingCheck} · ${t('КС', 'DC')} ${d.pilotingDC}`,
              }),
              card('vehicle-collision', t('Столкновение', 'Collision'), '', {
                subtitle: `${SAVE_LABELS.reflex[locale]} ${t('КС', 'DC')} ${d.collisionDC}`,
                chipRows: d.collisionDamage
                  ? [
                      {
                        id: 'damage',
                        chips: [
                          {
                            id: 'collision-damage',
                            label: d.collisionDamage,
                            actionId: 'roll-collision-damage',
                            tone: 'damage',
                          },
                        ],
                      },
                    ]
                  : undefined,
              }),
            ],
          },
          { title: t('Атаки', 'Strikes'), items: flatStrikes(actor, locale) },
          ...buildActionItemSections(actor, locale, false),
        ],
        locale,
      ),
      buildItemsDrawer(actor, locale, viewer.isGm === true),
    ],
  };
}

export function buildFamiliarHud(
  token: TokenDocument,
  actor: ActorDocument,
  locale: HudLocale,
  viewer: TokenHudViewerContext,
): TokenHudModel {
  const t = (r: string, e: string): string => (locale === 'ru' ? r : e);
  const d = actor.system.derived as FamiliarDerivedData;
  const attrs = rec(actor.system.attributes);
  const details = rec(actor.system.details);
  const iwr = formatIwrList(d.iwr);
  const senses = (Array.isArray(actor.system.senses) ? actor.system.senses : [])
    .map((s) => (typeof s === 'string' ? s : text(rec(s).type)))
    .filter(Boolean);
  const pills = (slugs: ReadonlyArray<Parameters<typeof statisticPill>[1]>): TokenHudStatPill[] =>
    slugs.flatMap((slug) => statisticPill(actor, slug, locale) ?? []);
  const abilities = (Array.isArray(details.abilities) ? details.abilities : []).map(String);
  return {
    systemId: 'pf2e',
    actorType: 'familiar',
    subtitle: [t('Фамильяр', 'Familiar'), d.masterName ?? '', levelText(d.level, locale)]
      .filter(Boolean)
      .join(' · '),
    level: d.level,
    alliance: dispositionToAlliance(token.disposition),
    ac: { value: d.ac },
    tempHp: num(rec(attrs.hp).temp),
    speeds: buildSpeedsList(d.speeds, locale),
    perception: statisticPill(actor, 'perception', locale),
    saves: pills(SAVE_TYPES),
    quickSkills: pills(['stealth', 'athletics']),
    infoBadges: buildInfoBadges(actor, iwr, senses, locale),
    activeEffects: extractActiveEffects(actor, locale, viewer.worldTime),
    iwr,
    drawers: [
      actionsDrawer(
        [
          ...buildActionItemSections(actor, locale, false),
          {
            title: t('Способности фамильяра', 'Familiar Abilities'),
            items: abilities.map((slug) =>
              card(`familiar-${slug}`, FAMILIAR_ABILITY_LABELS[slug]?.[locale] ?? slug, ''),
            ),
          },
        ],
        locale,
      ),
      buildItemsDrawer(actor, locale, viewer.isGm === true),
      buildSkillsDrawer(actor, locale, viewer),
      buildExtrasDrawer(actor, locale, viewer),
    ],
  };
}
