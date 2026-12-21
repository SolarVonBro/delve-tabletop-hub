import type { ActorDocument, ItemDocument, TokenDocument } from '@delve/shared';
import type {
  TokenHudDrawerGroup,
  TokenHudDrawerItem,
  TokenHudDrawerSection,
  TokenHudDrawerVariantChip,
  TokenHudEffectBadge,
  TokenHudInfoBadge,
  TokenHudInteractionResult,
  TokenHudModel,
  TokenHudModelProvider,
  TokenHudResourceCounter,
  TokenHudStatPill,
  TokenHudToggle,
} from '@delve/sdk';
import {
  preparePf2eActor,
  type CharacterDerivedData,
  type FamiliarDerivedData,
  type HazardDerivedData,
  type NpcDerivedData,
  type VehicleDerivedData,
} from '../actors/index.js';
import {
  DAMAGE_TYPE_LABELS,
  SAVE_LABELS,
  SAVE_TYPES,
  SKILL_DEFINITIONS,
  SKILL_SLUGS,
  type DamageType,
  type SkillSlug,
} from '../constants/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { formatCheckFormula, formatSignedModifier } from '../rules/modifiers/index.js';
import {
  PF2E_EXTRA_ACTIONS,
  PF2E_SKILL_ACTION_GROUPS,
  foundryActionIcon,
  type Pf2eActionGlyph,
} from './skillActionsCatalog.js';

const RANK_LABELS_RU = ['Н', 'О', 'Э', 'М', 'Л'] as const;
const RANK_LABELS_EN = ['U', 'T', 'E', 'M', 'L'] as const;
const RANK_CODES = ['U', 'T', 'E', 'M', 'L'] as const;

const STAT_VISUALS = {
  fortitude: { icon: 'castle', color: '#6fd492' },
  reflex: { icon: 'zap', color: '#f0b85a' },
  will: { icon: 'sparkles', color: '#b88cff' },
  perception: { icon: 'eye', color: '#e6c87a' },
  stealth: { icon: 'eye-off', color: '#72b8e8' },
  athletics: { icon: 'hand', color: '#e8866e' },
} as const;

function parseActionGlyph(raw: unknown): Pf2eActionGlyph {
  if (raw === 1 || raw === '1' || raw === '1A') return '1';
  if (raw === 2 || raw === '2' || raw === '2A') return '2';
  if (raw === 3 || raw === '3' || raw === '3A') return '3';
  if (typeof raw === 'string') {
    const s = raw.trim().toLowerCase();
    if (s.startsWith('r') || s === 'reaction') return 'R';
    if (s.startsWith('f') || s === 'free') return 'F';
    if (s === '1' || s === '1 action' || s === '1a') return '1';
    if (s === '2' || s === '2 actions' || s === '2a') return '2';
    if (s === '3' || s === '3 actions' || s === '3a') return '3';
  }
  return 'P';
}

function resolveActionTypeBucket(item: ItemDocument): 'action' | 'reaction' | 'free' | 'passive' {
  const s = item.system as Record<string, unknown>;
  const at = typeof s.actionType === 'string' ? s.actionType.toLowerCase() : '';
  const actionsNum = Number(s.actions ?? 0);
  if (at === 'reaction') return 'reaction';
  if (at === 'free') return 'free';
  if (at === 'action' || actionsNum > 0) return 'action';
  return 'passive';
}

function dispositionToAlliance(
  disposition: TokenDocument['disposition'],
): 'party' | 'opposition' | 'neutral' {
  if (disposition === 'friendly') return 'party';
  if (disposition === 'hostile') return 'opposition';
  return 'neutral';
}

function formatInspectorTooltip(
  label: string,
  total: number,
  modifiers: readonly {
    labelRu?: string;
    labelEn?: string;
    label: string;
    modifier: number;
    enabled?: boolean;
  }[],
  locale: 'ru' | 'en',
): string {
  const parts = modifiers
    .filter((m) => m.enabled !== false && m.modifier !== 0)
    .map(
      (m) =>
        `${locale === 'ru' ? (m.labelRu ?? m.label) : (m.labelEn ?? m.label)} ${formatSignedModifier(m.modifier)}`,
    );
  return parts.length > 0 ? `${label} ${total} (${parts.join(', ')})` : `${label} ${total}`;
}

function buildSpeedsList(
  rawSpeeds: Record<string, unknown> | undefined,
  locale: 'ru' | 'en',
): Array<{ label: string; value: number }> {
  if (!rawSpeeds) return [];
  const isRu = locale === 'ru';
  const labels: Record<string, string> = {
    land: isRu ? 'Пешком' : 'Land',
    fly: isRu ? 'Полёт' : 'Fly',
    swim: isRu ? 'Плавание' : 'Swim',
    climb: isRu ? 'Лазание' : 'Climb',
    burrow: isRu ? 'Копание' : 'Burrow',
  };
  const out: Array<{ label: string; value: number }> = [];
  for (const key of ['land', 'fly', 'swim', 'climb', 'burrow']) {
    const val = Number(rawSpeeds[key] ?? 0);
    if (Number.isFinite(val) && val > 0) {
      out.push({ label: labels[key]!, value: val });
    }
  }
  return out;
}

function formatIwrList(
  iwr:
    | {
        immunities?: readonly unknown[];
        weaknesses?: readonly unknown[];
        resistances?: readonly unknown[];
      }
    | undefined,
): TokenHudModel['iwr'] {
  if (!iwr) return null;
  const immunities = (iwr.immunities ?? [])
    .map((x) => (typeof x === 'string' ? x : String((x as { type?: string }).type ?? '')))
    .filter(Boolean);
  const weaknesses = (iwr.weaknesses ?? [])
    .map((x) => {
      const o = x as { type?: string; value?: number };
      return o.type ? `${o.type} ${o.value ?? ''}`.trim() : '';
    })
    .filter(Boolean);
  const resistances = (iwr.resistances ?? [])
    .map((x) => {
      const o = x as { type?: string; value?: number };
      return o.type ? `${o.type} ${o.value ?? ''}`.trim() : '';
    })
    .filter(Boolean);
  if (immunities.length === 0 && weaknesses.length === 0 && resistances.length === 0) return null;
  return { immunities, weaknesses, resistances };
}

function buildInfoBadges(
  actor: ActorDocument,
  iwr: TokenHudModel['iwr'],
  sensesList: readonly string[],
  locale: 'ru' | 'en',
): TokenHudInfoBadge[] {
  const isRu = locale === 'ru';
  const sys = actor.system as Record<string, unknown>;
  const details = (sys.details as Record<string, unknown> | undefined) ?? {};
  const rawLangs = details.languages;
  const langs: string[] = Array.isArray(rawLangs)
    ? rawLangs.map(String)
    : Array.isArray((rawLangs as { value?: unknown[] } | undefined)?.value)
      ? ((rawLangs as { value: unknown[] }).value.map(String))
      : [];

  return [
    {
      id: 'languages',
      label: isRu ? 'Языки' : 'Languages',
      icon: 'message-square',
      active: langs.length > 0,
      tooltip: langs.length > 0 ? `${isRu ? 'Языки' : 'Languages'}: ${langs.join(', ')}` : isRu ? 'Языки: —' : 'Languages: —',
    },
    {
      id: 'senses',
      label: isRu ? 'Чувства' : 'Senses',
      icon: 'eye',
      active: sensesList.length > 0,
      tooltip: sensesList.length > 0 ? `${isRu ? 'Чувства' : 'Senses'}: ${sensesList.join(', ')}` : isRu ? 'Чувства: обычные' : 'Senses: normal',
    },
    {
      id: 'immunities',
      label: isRu ? 'Иммунитеты' : 'Immunities',
      icon: 'shield-check',
      active: Boolean(iwr?.immunities.length),
      tooltip: iwr?.immunities.length ? `${isRu ? 'Иммунитеты' : 'Immunities'}: ${iwr.immunities.join(', ')}` : isRu ? 'Иммунитеты: нет' : 'Immunities: none',
    },
    {
      id: 'resistances',
      label: isRu ? 'Сопротивления' : 'Resistances',
      icon: 'shield',
      active: Boolean(iwr?.resistances.length),
      tooltip: iwr?.resistances.length ? `${isRu ? 'Сопротивления' : 'Resistances'}: ${iwr.resistances.join(', ')}` : isRu ? 'Сопротивления: нет' : 'Resistances: none',
    },
    {
      id: 'weaknesses',
      label: isRu ? 'Слабости' : 'Weaknesses',
      icon: 'heart-pulse',
      active: Boolean(iwr?.weaknesses.length),
      tooltip: iwr?.weaknesses.length ? `${isRu ? 'Слабости' : 'Weaknesses'}: ${iwr.weaknesses.join(', ')}` : isRu ? 'Слабости: нет' : 'Weaknesses: none',
    },
  ];
}

function extractActiveEffects(actor: ActorDocument, locale: 'ru' | 'en'): TokenHudEffectBadge[] {
  const isRu = locale === 'ru';
  const out: TokenHudEffectBadge[] = [];
  for (const it of actor.items) {
    if (it.type !== 'effect' && it.type !== 'affliction') continue;
    const s = it.system as Record<string, unknown>;
    const dur = s.duration as { value?: number; unit?: string } | undefined;
    let duration: string | undefined;
    if (dur && typeof dur.value === 'number' && dur.value >= 0) {
      const u = String(dur.unit ?? 'rounds');
      if (u === 'unlimited') duration = '∞';
      else if (u === 'rounds') duration = `${dur.value}${isRu ? 'р' : 'r'}`;
      else if (u === 'minutes') duration = `${dur.value}${isRu ? 'м' : 'm'}`;
      else if (u === 'hours') duration = `${dur.value}${isRu ? 'ч' : 'h'}`;
    }
    const badgeVal =
      typeof s.badge === 'object' && s.badge && typeof (s.badge as { value?: number }).value === 'number'
        ? String((s.badge as { value: number }).value)
        : typeof s.stage === 'number' && s.stage > 0
          ? `S${s.stage}`
          : undefined;
    out.push({
      id: it.id,
      label: it.name,
      img: resolvePf2eIcon(it.img, it.type),
      badge: badgeVal,
      duration,
      isCondition: false,
      tooltip: duration ? `${it.name} (${duration})` : it.name,
      removeActionId: `remove-effect:${it.id}`,
    });
  }
  return out;
}

/**
 * Builds the full PF2e HUD `Skills` sidebar (Perception + all 16 Skills + ALL 52 official PF2e
 * Skill Actions with official Foundry icons + MAP/Sub-action variant chips + Follow the Expert + Lores).
 */
function buildSkillsDrawer(
  actor: ActorDocument,
  locale: 'ru' | 'en',
  getStatInfo: (slug: string) => { mod: number; rank: number | null; labelRu: string; labelEn: string },
  lores: readonly { slug: string; label: string; mod: number; rank: number | null }[],
): TokenHudDrawerGroup {
  const isRu = locale === 'ru';
  const rankTable = isRu ? RANK_LABELS_RU : RANK_LABELS_EN;
  const sections: TokenHudDrawerSection[] = [];

  // Top "Follow the Expert" card (just like pf2e-hud skills.hbs)
  sections.push({
    title: isRu ? 'Исследование' : 'Exploration',
    items: [
      {
        id: 'follow-the-expert',
        label: isRu ? 'Следовать за экспертом' : 'Follow the Expert',
        img: foundryActionIcon('P'),
        actionGlyph: 'P',
        kind: 'action',
        actionId: 'post-follow-expert',
        proficient: true,
      },
    ],
  });

  // All 17 PF2e statistics with EVERY official skill action nested right inside its Skill block!
  for (const grp of PF2E_SKILL_ACTION_GROUPS) {
    const info = getStatInfo(grp.statistic);
    const rankIdx = info.rank !== null ? Math.max(0, Math.min(4, info.rank)) : null;
    const statLabel = isRu ? info.labelRu : info.labelEn;

    const items: TokenHudDrawerItem[] = grp.actions.map((act) => {
      const isProf =
        !act.requireTrained || rankIdx === null || rankIdx >= 1;
      const variantChips: TokenHudDrawerVariantChip[] = [];

      if (act.mapAgile !== undefined && act.mapAgile !== null) {
        const step = act.mapAgile ? 4 : 5;
        variantChips.push(
          {
            id: `${act.key}-m0`,
            label: formatSignedModifier(info.mod),
            formula: formatCheckFormula(info.mod),
            tone: 'attack',
          },
          {
            id: `${act.key}-m1`,
            label: formatSignedModifier(info.mod - step),
            formula: formatCheckFormula(info.mod - step),
            tone: 'attack',
          },
          {
            id: `${act.key}-m2`,
            label: formatSignedModifier(info.mod - step * 2),
            formula: formatCheckFormula(info.mod - step * 2),
            tone: 'attack',
          },
        );
      } else if (act.subVariants && act.subVariants.length > 0) {
        for (const sv of act.subVariants) {
          variantChips.push({
            id: `${act.key}-${sv.slug}`,
            label: isRu ? sv.labelRu : sv.labelEn,
            formula: formatCheckFormula(info.mod),
            tone: 'default',
          });
        }
      }

      return {
        id: `skact-${grp.statistic}-${act.key}`,
        label: isRu ? act.labelRu : act.labelEn,
        img: act.img,
        actionGlyph: act.actionGlyph,
        kind: 'skill',
        actorId: actor.id,
        formula: formatCheckFormula(info.mod),
        variantChips: variantChips.length > 0 ? variantChips : undefined,
        proficient: isProf,
        requireTrained: Boolean(act.requireTrained),
      };
    });

    sections.push({
      title: statLabel,
      headerMod: formatSignedModifier(info.mod),
      headerFormula: formatCheckFormula(info.mod),
      headerRankCode: rankIdx !== null ? RANK_CODES[rankIdx] : undefined,
      headerRankLabel: rankIdx !== null ? rankTable[rankIdx] : undefined,
      items,
    });
  }

  // Lores block at bottom
  if (lores.length > 0) {
    sections.push({
      title: isRu ? 'Знания (Lore)' : 'Lore Skills',
      items: lores.map((lore) => {
        const rankIdx = lore.rank !== null ? Math.max(0, Math.min(4, lore.rank)) : null;
        return {
          id: `lore-${lore.slug}`,
          label: lore.label,
          subtitle: formatSignedModifier(lore.mod),
          img: './systems/pf2e/icons/default-icons/lore.svg',
          rankCode: rankIdx !== null ? RANK_CODES[rankIdx] : undefined,
          badges: rankIdx !== null ? [rankTable[rankIdx]!] : undefined,
          kind: 'skill',
          actorId: actor.id,
          formula: formatCheckFormula(lore.mod),
          proficient: true,
        };
      }),
    });
  }

  return {
    id: 'skills',
    label: isRu ? 'Навыки' : 'Skills',
    icon: 'hand',
    columns: 3,
    supportsHideUntrained: actor.type === 'character',
    sections,
  };
}

function buildItemsDrawer(
  actor: ActorDocument,
  locale: 'ru' | 'en',
  bulkInfo?: CharacterDerivedData['bulk'],
): TokenHudDrawerGroup {
  const isRu = locale === 'ru';
  const sys = actor.system as Record<string, unknown>;
  const coins = (sys.coins as { pp?: number; gp?: number; sp?: number; cp?: number } | undefined) ?? {};
  const coinsGpNum =
    Number(coins.pp ?? 0) * 10 +
    Number(coins.gp ?? 0) +
    Number(coins.sp ?? 0) * 0.1 +
    Number(coins.cp ?? 0) * 0.01;
  const itemsValGp = actor.items.reduce((acc, it) => {
    const s = it.system as Record<string, unknown>;
    const qty = Number(s.quantity ?? 1);
    const pr = (s.price as { value?: { pp?: number; gp?: number; sp?: number; cp?: number } } | undefined)?.value;
    if (!pr) return acc;
    return acc + qty * (Number(pr.pp ?? 0) * 10 + Number(pr.gp ?? 0) + Number(pr.sp ?? 0) * 0.1 + Number(pr.cp ?? 0) * 0.01);
  }, 0);

  const cats: ReadonlyArray<{ types: readonly string[]; titleRu: string; titleEn: string }> = [
    { types: ['weapon'], titleRu: 'Оружие', titleEn: 'Weapons' },
    { types: ['armor', 'shield'], titleRu: 'Броня и щиты', titleEn: 'Armor & Shields' },
    { types: ['consumable'], titleRu: 'Расходники', titleEn: 'Consumables' },
    { types: ['equipment', 'backpack'], titleRu: 'Снаряжение', titleEn: 'Equipment' },
    { types: ['treasure'], titleRu: 'Сокровища', titleEn: 'Treasure' },
  ];

  const sections: TokenHudDrawerSection[] = [];
  for (const cat of cats) {
    const matched = actor.items.filter((it) => cat.types.includes(it.type));
    if (matched.length === 0) continue;
    sections.push({
      title: isRu ? cat.titleRu : cat.titleEn,
      items: matched.map<TokenHudDrawerItem>((it) => {
        const s = it.system as Record<string, unknown>;
        const qty = Number(s.quantity ?? 1);
        const rawRarity = (s.traits as { rarity?: string } | undefined)?.rarity;
        const rarity =
          rawRarity === 'uncommon' || rawRarity === 'rare' || rawRarity === 'unique'
            ? rawRarity
            : 'common';
        const bulkRaw = s.bulk;
        const bulkText =
          typeof bulkRaw === 'string' || typeof bulkRaw === 'number' ? String(bulkRaw) : undefined;
        return {
          id: `item-${it.id}`,
          label: it.name,
          subtitle: qty > 1 ? `×${qty}` : s.equipped ? (isRu ? 'Надето' : 'Equipped') : undefined,
          img: resolvePf2eIcon(it.img, it.type),
          rarity,
          bulkText,
          kind: 'item',
          itemId: it.id,
          actorId: actor.id,
          uses: it.type === 'consumable' ? { value: qty, max: qty } : undefined,
          secondaryAction:
            it.type === 'consumable' && qty > 0
              ? { label: isRu ? 'Исп.' : 'Use', actionId: `use-consumable:${it.id}` }
              : undefined,
          description: typeof s.description === 'string' ? s.description : undefined,
        };
      }),
    });
  }

  return {
    id: 'items',
    label: isRu ? 'Предметы' : 'Items',
    icon: 'backpack',
    columns: 2,
    disabled: sections.length === 0,
    wealth: {
      coinsGp: `${Math.round(coinsGpNum * 10) / 10} ${isRu ? 'зм' : 'gp'}`,
      totalGp: `${Math.round((coinsGpNum + itemsValGp) * 10) / 10} ${isRu ? 'зм' : 'gp'}`,
    },
    bulkBar: bulkInfo
      ? {
          carried: isRu ? bulkInfo.formattedRu : bulkInfo.formattedEn,
          encumberedAfter: bulkInfo.encumberedAfter,
          max: bulkInfo.maxBulk,
          pct: Math.min(100, Math.round((bulkInfo.carriedBulk / Math.max(1, bulkInfo.maxBulk)) * 100)),
          isEncumbered: bulkInfo.isEncumbered,
          isOverMax: bulkInfo.isOverLimit,
        }
      : undefined,
    sections,
  };
}

function buildSpellsDrawer(
  actor: ActorDocument,
  locale: 'ru' | 'en',
  spellDC: number | null,
  spellAttack: number | null,
  focusObj: { value?: number; max?: number },
): TokenHudDrawerGroup {
  const isRu = locale === 'ru';
  const scItem = actor.items.find((it) => it.type === 'spellcastingEntry');
  const rawSlots =
    ((scItem?.system as Record<string, unknown> | undefined)?.slots as
      | Record<string, { value?: number; max?: number }>
      | undefined) ?? {};

  const spellSectionsMap = new Map<number, TokenHudDrawerItem[]>();
  const focusSpells: TokenHudDrawerItem[] = [];

  for (const it of actor.items) {
    if (it.type !== 'spell') continue;
    const s = it.system as Record<string, unknown>;
    const traits = Array.isArray((s.traits as { value?: unknown[] } | undefined)?.value)
      ? (s.traits as { value: string[] }).value
      : [];
    const isFocus = Boolean(s.isFocusSpell) || traits.includes('focus');
    const rank = s.isCantrip ? 0 : Math.max(1, Number(s.rank ?? 1));
    const entry: TokenHudDrawerItem = {
      id: `spell-${it.id}`,
      label: it.name,
      subtitle:
        spellDC !== null && spellAttack !== null
          ? `${isRu ? 'КС' : 'DC'} ${spellDC} · ${formatSignedModifier(spellAttack)}`
          : spellDC !== null
            ? `${isRu ? 'КС' : 'DC'} ${spellDC}`
            : undefined,
      img: resolvePf2eIcon(it.img, 'spell'),
      actionCost: typeof s.time === 'string' ? s.time : '2A',
      actionGlyph: parseActionGlyph(s.time ?? '2'),
      kind: 'spell',
      itemId: it.id,
      actorId: actor.id,
      formula:
        spellAttack !== null && traits.includes('attack')
          ? formatCheckFormula(spellAttack)
          : undefined,
      damageFormula:
        typeof s.damageFormula === 'string' && s.damageFormula ? s.damageFormula : undefined,
      damageType: typeof s.damageType === 'string' ? s.damageType : undefined,
      traits,
      secondaryAction: isFocus
        ? { label: isRu ? 'Каст' : 'Cast', actionId: `cast-focus:${it.id}` }
        : rank > 0
          ? { label: isRu ? 'Каст' : 'Cast', actionId: `cast-spell:${it.id}:${rank}` }
          : undefined,
      description: typeof s.description === 'string' ? s.description : undefined,
    };

    if (isFocus) {
      focusSpells.push(entry);
    } else {
      const list = spellSectionsMap.get(rank) ?? [];
      list.push(entry);
      spellSectionsMap.set(rank, list);
    }
  }

  const sections: TokenHudDrawerSection[] = [];
  if (focusSpells.length > 0 || Number(focusObj.max ?? 0) > 0) {
    sections.push({
      title: isRu ? 'Фокусные заклинания' : 'Focus Spells',
      headerCounter:
        Number(focusObj.max ?? 0) > 0
          ? {
              value: Number(focusObj.value ?? 0),
              max: Number(focusObj.max ?? 0),
              decActionId: 'dec-focus',
              incActionId: 'inc-focus',
            }
          : undefined,
      items: focusSpells,
    });
  }

  for (const [rank, items] of [...spellSectionsMap.entries()].sort(([a], [b]) => a - b)) {
    const sl = rawSlots[`slot${rank}`];
    const badge =
      rank > 0 && sl && typeof sl.max === 'number' && sl.max > 0
        ? `${Number(sl.value ?? sl.max)}/${sl.max}`
        : undefined;
    sections.push({
      title: rank === 0 ? (isRu ? 'Заговоры' : 'Cantrips') : `${isRu ? 'Круг' : 'Rank'} ${rank}`,
      badge,
      items,
    });
  }

  const headerParts: string[] = [];
  if (spellDC !== null) headerParts.push(`${isRu ? 'КС' : 'DC'} ${spellDC}`);
  if (spellAttack !== null)
    headerParts.push(`${isRu ? 'Атака' : 'Atk'} ${formatSignedModifier(spellAttack)}`);

  return {
    id: 'spells',
    label: isRu ? 'Заклинания' : 'Spells',
    icon: 'wand-sparkles',
    columns: 2,
    disabled: sections.length === 0,
    headerSummary: headerParts.join(' · ') || undefined,
    headerAction:
      Number(focusObj.max ?? 0) > 0
        ? { label: isRu ? 'Фокусировка' : 'Refocus', actionId: 'refocus', icon: 'zap' }
        : undefined,
    sections,
  };
}

function buildExtrasDrawer(
  actor: ActorDocument,
  locale: 'ru' | 'en',
  initiativeStat: string,
  escapeMod: number,
): TokenHudDrawerGroup {
  const isRu = locale === 'ru';
  const initOptions: Array<{ value: string; label: string }> = [
    { value: 'perception', label: isRu ? 'Внимание' : 'Perception' },
    ...SKILL_SLUGS.map((slug) => ({
      value: slug,
      label: isRu ? SKILL_DEFINITIONS[slug].ru : SKILL_DEFINITIONS[slug].en,
    })),
  ];

  const extraItems: TokenHudDrawerItem[] = PF2E_EXTRA_ACTIONS.map((ea) => {
    const variantChips: TokenHudDrawerVariantChip[] | undefined =
      ea.key === 'escape'
        ? [
            { id: 'esc-0', label: formatSignedModifier(escapeMod), formula: formatCheckFormula(escapeMod), tone: 'attack' },
            { id: 'esc-1', label: formatSignedModifier(escapeMod - 5), formula: formatCheckFormula(escapeMod - 5), tone: 'attack' },
            { id: 'esc-2', label: formatSignedModifier(escapeMod - 10), formula: formatCheckFormula(escapeMod - 10), tone: 'attack' },
          ]
        : undefined;
    return {
      id: `extra-${ea.key}`,
      label: isRu ? ea.labelRu : ea.labelEn,
      img: ea.img,
      actionGlyph: ea.actionGlyph,
      kind: 'action',
      actionId: ea.actionId,
      variantChips,
      proficient: true,
    };
  });

  const sections: TokenHudDrawerSection[] = [
    ...(actor.type === 'character'
      ? [
          {
            title: isRu ? 'Отдых и подготовка' : 'Rest & Recovery',
            items: [
              {
                id: 'extra-rest',
                label: isRu ? 'Отдых за ночь' : 'Rest for the Night',
                subtitle: isRu ? 'Восстановить ОЗ и ячейки' : 'Restore HP & slots',
                img: foundryActionIcon('P'),
                actionGlyph: 'P' as const,
                kind: 'action' as const,
                actionId: 'rest-for-night',
                proficient: true,
              },
              {
                id: 'extra-recovery',
                label: isRu ? 'Проверка восстановления (При смерти)' : 'Recovery Check (Dying)',
                img: foundryActionIcon('P'),
                actionGlyph: 'P' as const,
                kind: 'action' as const,
                actionId: 'dying-recovery',
                proficient: true,
              },
            ],
          },
        ]
      : []),
    {
      title: isRu ? 'Базовые действия PF2e' : 'Basic PF2e Actions',
      items: extraItems,
    },
  ];

  return {
    id: 'extras',
    label: isRu ? 'Дополнительно' : 'Extras',
    icon: 'box',
    columns: 1,
    initiativeBar: {
      selected: initiativeStat || 'perception',
      options: initOptions,
    },
    sections,
  };
}

function buildActionItemSections(
  actor: ActorDocument,
  locale: 'ru' | 'en',
  includeFeats: boolean,
): TokenHudDrawerSection[] {
  const isRu = locale === 'ru';
  const buckets: Record<'action' | 'reaction' | 'free' | 'passive', TokenHudDrawerItem[]> = {
    action: [],
    reaction: [],
    free: [],
    passive: [],
  };

  for (const it of actor.items) {
    if (it.type !== 'action' && !(includeFeats && it.type === 'feat')) continue;
    const s = it.system as Record<string, unknown>;
    const bucket = resolveActionTypeBucket(it);
    if (it.type === 'feat' && bucket === 'passive') continue;
    const glyph = parseActionGlyph(
      bucket === 'reaction' ? 'reaction' : bucket === 'free' ? 'free' : s.actions ?? s.actionType,
    );
    const traits = Array.isArray((s.traits as { value?: unknown[] } | undefined)?.value)
      ? (s.traits as { value: string[] }).value
      : [];
    const defaultImg = foundryActionIcon(glyph);
    const resolvedImg = it.img ? resolvePf2eIcon(it.img, it.type) : defaultImg;
    buckets[bucket].push({
      id: `act-item-${it.id}`,
      label: it.name,
      img: resolvedImg || defaultImg,
      actionGlyph: glyph,
      actionCost: bucket === 'action' && s.actions ? `${s.actions}A` : undefined,
      kind: 'action',
      itemId: it.id,
      actorId: actor.id,
      traits,
      description: typeof s.description === 'string' ? s.description : undefined,
      proficient: true,
    });
  }

  const out: TokenHudDrawerSection[] = [];
  if (buckets.action.length > 0) {
    out.push({ title: isRu ? 'Действия' : 'Actions', items: buckets.action });
  }
  if (buckets.reaction.length > 0) {
    out.push({ title: isRu ? 'Реакции' : 'Reactions', items: buckets.reaction });
  }
  if (buckets.free.length > 0) {
    out.push({ title: isRu ? 'Свободные действия' : 'Free Actions', items: buckets.free });
  }
  if (buckets.passive.length > 0 && !includeFeats) {
    out.push({ title: isRu ? 'Пассивные способности' : 'Passives', items: buckets.passive });
  }
  return out;
}

function buildCharacterHud(
  token: TokenDocument,
  actor: ActorDocument,
  locale: 'ru' | 'en',
): TokenHudModel {
  const isRu = locale === 'ru';
  const d = actor.system.derived as CharacterDerivedData;
  const sys = actor.system as Record<string, unknown>;
  const details = (sys.details as Record<string, unknown> | undefined) ?? {};
  const attrs = (sys.attributes as Record<string, unknown> | undefined) ?? {};
  const conds = (sys.conditions as Record<string, unknown> | undefined) ?? {};
  const togglesMap = (sys.rollOptionToggles as Record<string, boolean> | undefined) ?? {};
  const itemsById = new Map(actor.items.map((it) => [it.id, it]));

  const classItem = actor.items.find((it) => it.type === 'class');
  const level = Number(details.level ?? d.level ?? 1);
  const subtitle = classItem
    ? `${classItem.name} · ${isRu ? 'Ур.' : 'Lv.'} ${level}`
    : `${isRu ? 'Персонаж' : 'Character'} · ${isRu ? 'Ур.' : 'Lv.'} ${level}`;

  const perception: TokenHudStatPill = {
    id: 'perception',
    label: isRu ? 'Внимание' : 'Perception',
    shortLabel: isRu ? 'Вним' : 'Per',
    value: formatSignedModifier(d.perception.totalModifier),
    formula: formatCheckFormula(d.perception.totalModifier),
    kind: 'check',
    icon: STAT_VISUALS.perception.icon,
    color: STAT_VISUALS.perception.color,
    clickable: true,
    tooltip: formatInspectorTooltip(
      isRu ? 'Внимание' : 'Perception',
      d.perception.totalModifier,
      d.perception.appliedModifiers,
      locale,
    ),
  };

  const saves: TokenHudStatPill[] = SAVE_TYPES.map((st) => {
    const rep = d.saves[st];
    const lbl = isRu ? SAVE_LABELS[st].ru : SAVE_LABELS[st].en;
    const short =
      st === 'fortitude'
        ? isRu ? 'Стойк' : 'Fort'
        : st === 'reflex'
          ? isRu ? 'Реакц' : 'Ref'
          : isRu ? 'Воля' : 'Will';
    return {
      id: `save-${st}`,
      label: lbl,
      shortLabel: short,
      value: formatSignedModifier(rep.totalModifier),
      formula: formatCheckFormula(rep.totalModifier),
      kind: 'save',
      icon: STAT_VISUALS[st].icon,
      color: STAT_VISUALS[st].color,
      clickable: true,
      tooltip: formatInspectorTooltip(lbl, rep.totalModifier, rep.appliedModifiers, locale),
    };
  });

  const quickSkills: TokenHudStatPill[] = (['stealth', 'athletics'] as const).map((slug) => {
    const sk = d.skills[slug];
    const def = SKILL_DEFINITIONS[slug];
    const lbl = isRu ? def.ru : def.en;
    return {
      id: `skill-${slug}`,
      label: lbl,
      shortLabel: slug === 'stealth' ? (isRu ? 'Скрыт' : 'Stl') : isRu ? 'Атлет' : 'Ath',
      value: formatSignedModifier(sk.totalModifier),
      formula: formatCheckFormula(sk.totalModifier),
      kind: 'skill',
      icon: STAT_VISUALS[slug].icon,
      color: STAT_VISUALS[slug].color,
      clickable: true,
      tooltip: formatInspectorTooltip(lbl, sk.totalModifier, sk.inspector.appliedModifiers, locale),
    };
  });

  const hpObj = (attrs.heroPoints as { value?: number; max?: number } | undefined) ?? {
    value: 1,
    max: 3,
  };
  const focusObj = (attrs.focusPoints as { value?: number; max?: number } | undefined) ?? {
    value: 0,
    max: 0,
  };
  const resources: TokenHudResourceCounter[] = [
    {
      id: 'hero-points',
      label: isRu ? 'Очки Героя' : 'Hero Points',
      value: Number(hpObj.value ?? 1),
      max: Math.max(1, Number(hpObj.max ?? 3)),
      icon: 'sparkles',
      tone: 'accent',
      actionId: 'cycle-hero-point',
      tooltip: isRu ? 'Очки Героя' : 'Hero Points',
    },
  ];
  if (Number(focusObj.max ?? 0) > 0) {
    resources.push({
      id: 'focus-points',
      label: isRu ? 'Фокус' : 'Focus',
      value: Number(focusObj.value ?? 0),
      max: Number(focusObj.max ?? 0),
      icon: 'zap',
      tone: 'info',
      actionId: 'cycle-focus-point',
    });
  }

  const dyingVal = Number(conds.dying ?? 0);
  const woundedVal = Number(conds.wounded ?? 0);
  const doomedVal = Number(conds.doomed ?? 0);
  const dyingInfo = {
    value: dyingVal,
    max: Math.max(1, 4 - doomedVal),
    wounded: woundedVal,
    doomed: doomedVal,
  };

  const equippedShield = actor.items.find(
    (it) =>
      it.type === 'shield' &&
      ((it.system as Record<string, unknown>).equipped === true ||
        (it.system as Record<string, unknown>).carryType === 'held'),
  );
  const shieldInfo = d.shield
    ? {
        current: d.shield.hp,
        max: d.shield.maxHp,
        acBonus: d.shield.acBonus,
        hardness: d.shield.hardness,
        raised: d.shield.raised,
        broken: d.shield.broken,
      }
    : equippedShield
      ? (() => {
          const s = equippedShield.system as Record<string, unknown>;
          const shp = (s.hp as { value?: number; max?: number } | undefined) ?? {};
          const cur = Number(shp.value ?? 20);
          const max = Math.max(1, Number(shp.max ?? 20));
          return {
            current: cur,
            max,
            acBonus: Number(s.acBonus ?? 2),
            hardness: Number(s.hardness ?? 5),
            raised: Boolean(s.raised),
            broken: cur <= Math.floor(max / 2),
          };
        })()
      : null;

  const toggles: TokenHudToggle[] = [];
  if (equippedShield) {
    const sSys = equippedShield.system as Record<string, unknown>;
    toggles.push({
      id: 'toggle-raise-shield',
      label: isRu ? 'Поднять щит' : 'Raise Shield',
      active: Boolean(sSys.raised),
      icon: 'shield',
      tooltip: isRu
        ? `Поднять щит (+${shieldInfo?.acBonus ?? 2} КБ обст.)`
        : `Raise Shield (+${shieldInfo?.acBonus ?? 2} circumstance AC)`,
    });
  }
  toggles.push({
    id: 'toggle-take-cover',
    label: isRu ? 'Укрытие' : 'Take Cover',
    active: Boolean(togglesMap['take-cover']),
    icon: 'brick-wall',
    tooltip: isRu ? 'Укрытие (+2 КБ / Реакция)' : 'Take Cover (+2 AC / Reflex)',
  });

  // --- Drawer 1: Actions (Stances + Strikes + PC Actions/Reactions/Free — NO skill actions here!) ---
  const strikeItems: TokenHudDrawerItem[] = d.strikes.map((strike) => {
    const item = itemsById.get(strike.itemId);
    const dmg =
      strike.damage.formula ||
      `${strike.damage.dice}${strike.damage.die}${strike.damage.flatBonus !== 0 ? formatSignedModifier(strike.damage.flatBonus) : ''}`;
    const dmgLabel =
      DAMAGE_TYPE_LABELS[strike.damage.damageType as DamageType]?.[
        isRu ? 'ru' : 'en'
      ]?.toLowerCase() ?? strike.damage.damageType;
    const m0 = strike.attackModifier + strike.map[0];
    const m1 = strike.attackModifier + strike.map[1];
    const m2 = strike.attackModifier + strike.map[2];
    return {
      id: `strike-${strike.itemId}`,
      label: strike.name,
      subtitle: `${dmg} ${dmgLabel}`,
      img: resolvePf2eIcon(item?.img, 'weapon'),
      actionCost: '1A',
      actionGlyph: '1',
      kind: 'strike',
      itemId: strike.itemId,
      actorId: actor.id,
      formula: formatCheckFormula(m0),
      mapButtons: [
        { label: formatSignedModifier(m0), formula: formatCheckFormula(m0) },
        { label: formatSignedModifier(m1), formula: formatCheckFormula(m1) },
        { label: formatSignedModifier(m2), formula: formatCheckFormula(m2) },
      ],
      damageFormula: dmg,
      critDamageFormula: `(${dmg}) * 2`,
      damageType: strike.damage.damageType,
      traits: strike.traits,
      proficient: true,
    };
  });

  const stanceAndToggleItems: TokenHudDrawerItem[] = toggles.map((tog) => ({
    id: `hud-tog-${tog.id}`,
    label: tog.label,
    img: tog.id === 'toggle-raise-shield' ? './systems/pf2e/icons/actions/raise-a-shield.webp' : foundryActionIcon('1'),
    kind: 'toggle',
    actionId: tog.id,
    toggleActive: tog.active,
    actionGlyph: '1',
    proficient: true,
  }));

  const actionsDrawer: TokenHudDrawerGroup = {
    id: 'actions',
    label: isRu ? 'Действия' : 'Actions',
    icon: 'swords',
    columns: 2,
    sections: [
      ...(stanceAndToggleItems.length > 0
        ? [{ title: isRu ? 'Стойки и состояния боя' : 'Stances & Toggles', items: stanceAndToggleItems }]
        : []),
      ...(strikeItems.length > 0
        ? [{ title: isRu ? 'Атаки' : 'Strikes', items: strikeItems }]
        : []),
      ...buildActionItemSections(actor, locale, true),
    ],
  };

  // --- Drawer 2: Items ---
  const itemsDrawer = buildItemsDrawer(actor, locale, d.bulk);

  // --- Drawer 3: Spells ---
  const scEntry = d.spellcasting[0];
  const spellsDrawer = buildSpellsDrawer(
    actor,
    locale,
    scEntry ? scEntry.spellDC.totalModifier : null,
    scEntry ? scEntry.spellAttack.totalModifier : null,
    focusObj,
  );

  // --- Drawer 4: Skills (ALL 17 Statistics + ALL 52 official PF2e Skill Actions + Lores!) ---
  const rawSkillProfs =
    (sys.proficiencies as { skills?: Record<string, number> } | undefined)?.skills ?? {};
  const skillsDrawer = buildSkillsDrawer(
    actor,
    locale,
    (slug) => {
      if (slug === 'perception') {
        const pRank = Number((sys.proficiencies as { perception?: number } | undefined)?.perception ?? 1);
        return {
          mod: d.perception.totalModifier,
          rank: pRank,
          labelRu: 'Внимание',
          labelEn: 'Perception',
        };
      }
      const sk = d.skills[slug as SkillSlug];
      const def = SKILL_DEFINITIONS[slug as SkillSlug];
      return {
        mod: sk?.totalModifier ?? 0,
        rank: Number(rawSkillProfs[slug] ?? 0),
        labelRu: def?.ru ?? slug,
        labelEn: def?.en ?? slug,
      };
    },
    d.loreSkills.map((l) => ({
      slug: l.slug,
      label: isRu ? l.labelRu : l.labelEn,
      mod: l.totalModifier,
      rank: Number(l.rank ?? 1),
    })),
  );

  // --- Drawer 5: Feats (exact pf2e-hud 5th sidebar for PCs!) ---
  const featCats: ReadonlyArray<{ key: string; titleRu: string; titleEn: string }> = [
    { key: 'ancestry', titleRu: 'Черты родословной', titleEn: 'Ancestry Feats' },
    { key: 'class', titleRu: 'Классовые черты', titleEn: 'Class Feats' },
    { key: 'skill', titleRu: 'Черты навыков', titleEn: 'Skill Feats' },
    { key: 'general', titleRu: 'Общие черты', titleEn: 'General Feats' },
    { key: 'bonus', titleRu: 'Бонусные черты', titleEn: 'Bonus & Features' },
  ];
  const allFeats = actor.items.filter((it) => it.type === 'feat');
  const featSections: TokenHudDrawerSection[] = [];
  for (const fc of featCats) {
    const matched = allFeats.filter((it) => {
      const cat = String((it.system as { category?: string } | undefined)?.category ?? 'bonus').toLowerCase();
      return fc.key === 'bonus'
        ? !['ancestry', 'class', 'skill', 'general'].includes(cat)
        : cat === fc.key;
    });
    if (matched.length === 0) continue;
    featSections.push({
      title: isRu ? fc.titleRu : fc.titleEn,
      items: matched.map((it) => ({
        id: `feat-${it.id}`,
        label: it.name,
        img: resolvePf2eIcon(it.img, 'feat'),
        kind: 'feat',
        itemId: it.id,
        actorId: actor.id,
        description:
          typeof (it.system as { description?: string }).description === 'string'
            ? (it.system as { description: string }).description
            : undefined,
        proficient: true,
      })),
    });
  }
  const featsDrawer: TokenHudDrawerGroup = {
    id: 'feats',
    label: isRu ? 'Черты' : 'Feats',
    icon: 'crown',
    columns: 2,
    disabled: featSections.length === 0,
    sections: featSections,
  };

  // --- Drawer 6: Extras (Initiative selector + Rest + ALL 7 official PF2e Extra Actions) ---
  const bestEscape = Math.max(
    d.skills.acrobatics.totalModifier,
    d.skills.athletics.totalModifier,
    d.strikes.find((s) => s.slug === 'fist')?.attackModifier ?? 0,
  );
  const extrasDrawer = buildExtrasDrawer(
    actor,
    locale,
    d.initiativeStatistic || 'perception',
    bestEscape,
  );

  const iwrFormatted = formatIwrList(d.iwr);
  const sensesList = (d.senses ?? []).map((s) =>
    typeof s === 'string' ? s : s.range ? `${s.type} ${s.range} ${isRu ? 'фт' : 'ft'}` : s.type,
  );

  return {
    systemId: 'pf2e',
    actorType: 'character',
    subtitle,
    level,
    alliance: dispositionToAlliance(token.disposition),
    ac: {
      value: d.ac.totalModifier,
      tooltip: formatInspectorTooltip(
        isRu ? 'КБ' : 'AC',
        d.ac.totalModifier,
        d.ac.appliedModifiers,
        locale,
      ),
    },
    shield: shieldInfo,
    dying: dyingInfo,
    speeds: buildSpeedsList(d.speeds as unknown as Record<string, unknown>, locale),
    perception,
    saves,
    quickSkills,
    infoBadges: buildInfoBadges(actor, iwrFormatted, sensesList, locale),
    resources,
    activeEffects: extractActiveEffects(actor, locale),
    canRest: true,
    iwr: iwrFormatted,
    toggles,
    drawers: [actionsDrawer, itemsDrawer, spellsDrawer, skillsDrawer, featsDrawer, extrasDrawer],
  };
}

function buildNpcHud(
  token: TokenDocument,
  actor: ActorDocument,
  locale: 'ru' | 'en',
): TokenHudModel {
  const isRu = locale === 'ru';
  const d = actor.system.derived as NpcDerivedData;
  const sys = actor.system as Record<string, unknown>;
  const attrs = (sys.attributes as Record<string, unknown> | undefined) ?? {};
  const abilities = (sys.abilities as Record<string, number> | undefined) ?? {};
  const speeds = buildSpeedsList(attrs.speed as Record<string, unknown> | undefined, locale);

  const adjLabel =
    d.adjustment === 'elite'
      ? isRu ? 'Элитный' : 'Elite'
      : d.adjustment === 'weak'
        ? isRu ? 'Слабый' : 'Weak'
        : '';
  const subtitle = [
    isRu ? 'Существо' : 'Creature',
    adjLabel,
    `${isRu ? 'Ур.' : 'Lv.'} ${d.effectiveLevel}`,
  ]
    .filter(Boolean)
    .join(' · ');

  const perception: TokenHudStatPill = {
    id: 'perception',
    label: isRu ? 'Внимание' : 'Perception',
    shortLabel: isRu ? 'Вним' : 'Per',
    value: formatSignedModifier(d.perception.totalModifier),
    formula: formatCheckFormula(d.perception.totalModifier),
    kind: 'check',
    icon: STAT_VISUALS.perception.icon,
    color: STAT_VISUALS.perception.color,
    clickable: true,
    tooltip: formatInspectorTooltip(
      isRu ? 'Внимание' : 'Perception',
      d.perception.totalModifier,
      d.perception.appliedModifiers,
      locale,
    ),
  };

  const saves: TokenHudStatPill[] = SAVE_TYPES.map((st) => {
    const rep = d.saves[st];
    const lbl = isRu ? SAVE_LABELS[st].ru : SAVE_LABELS[st].en;
    const short =
      st === 'fortitude'
        ? isRu ? 'Стойк' : 'Fort'
        : st === 'reflex'
          ? isRu ? 'Реакц' : 'Ref'
          : isRu ? 'Воля' : 'Will';
    return {
      id: `save-${st}`,
      label: lbl,
      shortLabel: short,
      value: formatSignedModifier(rep.totalModifier),
      formula: formatCheckFormula(rep.totalModifier),
      kind: 'save',
      icon: STAT_VISUALS[st].icon,
      color: STAT_VISUALS[st].color,
      clickable: true,
      tooltip: formatInspectorTooltip(lbl, rep.totalModifier, rep.appliedModifiers, locale),
    };
  });

  // Compute every NPC skill (explicit trained bonus OR ability modifier fallback, just like Foundry!)
  const npcSkillMod = (slug: SkillSlug): number => {
    if (d.skills[slug]) return d.skills[slug]!.totalModifier;
    const attrKey = SKILL_DEFINITIONS[slug].attribute;
    return Number(abilities[attrKey] ?? 0);
  };

  const quickSkills: TokenHudStatPill[] = (['stealth', 'athletics'] as const).map((slug) => {
    const mod = npcSkillMod(slug);
    const def = SKILL_DEFINITIONS[slug];
    return {
      id: `npc-skill-${slug}`,
      label: isRu ? def.ru : def.en,
      shortLabel: slug === 'stealth' ? (isRu ? 'Скрыт' : 'Stl') : isRu ? 'Атлет' : 'Ath',
      value: formatSignedModifier(mod),
      formula: formatCheckFormula(mod),
      kind: 'skill',
      icon: STAT_VISUALS[slug].icon,
      color: STAT_VISUALS[slug].color,
      clickable: true,
    };
  });

  // --- NPC Actions Drawer: Strikes + ALL Actions / Reactions / Free Actions / Passives! ---
  const strikeItems: TokenHudDrawerItem[] = d.strikes.map((strike) => {
    const dmg = strike.damageRolls[0];
    const dmgLabel = dmg
      ? DAMAGE_TYPE_LABELS[dmg.damageType as DamageType]?.[isRu ? 'ru' : 'en']?.toLowerCase() ??
        dmg.damageType
      : '';
    const m0 = strike.attackModifier + strike.map[0];
    const m1 = strike.attackModifier + strike.map[1];
    const m2 = strike.attackModifier + strike.map[2];
    return {
      id: `npc-strike-${strike.itemId}`,
      label: strike.name,
      subtitle: dmg ? `${dmg.damage} ${dmgLabel}` : undefined,
      img: resolvePf2eIcon('', 'melee'),
      actionCost: '1A',
      actionGlyph: '1',
      kind: 'strike',
      itemId: strike.itemId,
      actorId: actor.id,
      formula: formatCheckFormula(m0),
      mapButtons: [
        { label: formatSignedModifier(m0), formula: formatCheckFormula(m0) },
        { label: formatSignedModifier(m1), formula: formatCheckFormula(m1) },
        { label: formatSignedModifier(m2), formula: formatCheckFormula(m2) },
      ],
      damageFormula: dmg?.damage,
      critDamageFormula: dmg ? `(${dmg.damage}) * 2` : undefined,
      damageType: dmg?.damageType,
      traits: [...strike.traits, ...strike.attackEffects],
      proficient: true,
    };
  });

  const npcActionSections = buildActionItemSections(actor, locale, false);
  const actionsDrawer: TokenHudDrawerGroup = {
    id: 'actions',
    label: isRu ? 'Действия' : 'Actions',
    icon: 'swords',
    columns: 2,
    disabled: strikeItems.length === 0 && npcActionSections.length === 0,
    sections: [
      ...(strikeItems.length > 0
        ? [{ title: isRu ? 'Атаки существа' : 'Strikes', items: strikeItems }]
        : []),
      ...npcActionSections,
    ],
  };

  // --- NPC Items Drawer ---
  const itemsDrawer = buildItemsDrawer(actor, locale);

  // --- NPC Spells Drawer ---
  const focusObj = (attrs.focusPoints as { value?: number; max?: number } | undefined) ?? {
    value: 0,
    max: 0,
  };
  const spellsDrawer = buildSpellsDrawer(actor, locale, d.spellDC, d.spellAttack, focusObj);

  // --- NPC Skills Drawer (ALL 17 Statistics + ALL 52 Skill Actions + NPC Lores!) ---
  const npcLores = Object.entries(d.skills)
    .filter(([slug]) => !(SKILL_SLUGS as readonly string[]).includes(slug))
    .map(([slug, rep]) => ({ slug, label: rep.label || slug, mod: rep.totalModifier, rank: null }));

  const skillsDrawer = buildSkillsDrawer(
    actor,
    locale,
    (slug) => {
      if (slug === 'perception') {
        return { mod: d.perception.totalModifier, rank: null, labelRu: 'Внимание', labelEn: 'Perception' };
      }
      const def = SKILL_DEFINITIONS[slug as SkillSlug];
      return {
        mod: npcSkillMod(slug as SkillSlug),
        rank: null,
        labelRu: def?.ru ?? slug,
        labelEn: def?.en ?? slug,
      };
    },
    npcLores,
  );

  // --- NPC Extras Drawer ---
  const bestEscape = Math.max(npcSkillMod('acrobatics'), npcSkillMod('athletics'));
  const extrasDrawer = buildExtrasDrawer(actor, locale, 'perception', bestEscape);

  const iwrFormatted = formatIwrList(d.iwr);
  const rawTraits = Array.isArray((sys.traits as { value?: unknown[] } | undefined)?.value)
    ? ((sys.traits as { value: string[] }).value)
    : [];
  const rawSenses = Array.isArray(attrs.senses) ? (attrs.senses as Array<string | { type?: string }>) : [];
  const sensesList = rawSenses.map((s) => (typeof s === 'string' ? s : String(s.type ?? ''))).filter(Boolean);

  return {
    systemId: 'pf2e',
    actorType: 'npc',
    subtitle,
    level: d.effectiveLevel,
    alliance: dispositionToAlliance(token.disposition),
    ac: {
      value: d.ac.totalModifier,
      tooltip: formatInspectorTooltip(
        isRu ? 'КБ' : 'AC',
        d.ac.totalModifier,
        d.ac.appliedModifiers,
        locale,
      ),
    },
    speeds,
    perception,
    saves,
    quickSkills,
    infoBadges: buildInfoBadges(actor, iwrFormatted, sensesList, locale),
    npcExtras: {
      recallKnowledgeDc: d.recallKnowledgeDC,
      recallKnowledgeTooltip: isRu
        ? `Вспомнить знания · КС ${d.recallKnowledgeDC} (клик — слепой бросок)`
        : `Recall Knowledge · DC ${d.recallKnowledgeDC} (click to roll blind)`,
      traitsTooltip: rawTraits.length > 0 ? rawTraits.join(', ') : isRu ? 'Трейты не указаны' : 'No traits',
      hasNotes: Boolean((sys.details as { publicNotes?: string } | undefined)?.publicNotes),
    },
    activeEffects: extractActiveEffects(actor, locale),
    iwr: iwrFormatted,
    toggles: [
      {
        id: 'toggle-take-cover',
        label: isRu ? 'Укрытие' : 'Take Cover',
        active: Boolean((sys.rollOptionToggles as Record<string, boolean> | undefined)?.['take-cover']),
        icon: 'brick-wall',
      },
    ],
    drawers: [actionsDrawer, itemsDrawer, spellsDrawer, skillsDrawer, extrasDrawer],
  };
}

/**
 * Full PF2e HUD Model Provider (1-to-1 with Foundry VTT's `reonZ/pf2e-hud`)
 * registered strictly through `@delve/sdk` (`ctx.registerTokenHudProvider`).
 */
export const PF2E_TOKEN_HUD_PROVIDER: TokenHudModelProvider = {
  id: 'pf2e-hud-provider',

  buildHudModel(
    token: TokenDocument,
    actor: ActorDocument | null,
    locale: 'ru' | 'en',
  ): TokenHudModel | null {
    if (!actor) return null;
    const prepared = actor.system.derived !== undefined ? actor : preparePf2eActor(actor);

    if (prepared.type === 'character') {
      return buildCharacterHud(token, prepared, locale);
    }
    if (prepared.type === 'npc') {
      return buildNpcHud(token, prepared, locale);
    }
    if (prepared.type === 'hazard') {
      const d = prepared.system.derived as HazardDerivedData;
      const isRu = locale === 'ru';
      return {
        systemId: 'pf2e',
        actorType: 'hazard',
        subtitle: `${isRu ? 'Опасность' : 'Hazard'} · ${isRu ? 'Ур.' : 'Lv.'} ${Number((prepared.system.details as { level?: number } | undefined)?.level ?? 1)}`,
        alliance: dispositionToAlliance(token.disposition),
        ac: { value: d.ac },
      };
    }
    if (prepared.type === 'familiar') {
      const d = prepared.system.derived as FamiliarDerivedData;
      const isRu = locale === 'ru';
      return {
        systemId: 'pf2e',
        actorType: 'familiar',
        subtitle: isRu ? 'Фамильяр' : 'Familiar',
        alliance: dispositionToAlliance(token.disposition),
        ac: { value: d.ac },
        perception: {
          id: 'perception',
          label: isRu ? 'Внимание' : 'Perception',
          shortLabel: isRu ? 'Вним' : 'Per',
          value: formatSignedModifier(d.perception),
          formula: formatCheckFormula(d.perception),
          kind: 'check',
          icon: STAT_VISUALS.perception.icon,
          color: STAT_VISUALS.perception.color,
          clickable: true,
        },
      };
    }
    if (prepared.type === 'vehicle') {
      const d = prepared.system.derived as VehicleDerivedData;
      const isRu = locale === 'ru';
      return {
        systemId: 'pf2e',
        actorType: 'vehicle',
        subtitle: isRu ? 'Транспорт' : 'Vehicle',
        alliance: dispositionToAlliance(token.disposition),
        ac: { value: d.ac },
      };
    }
    return null;
  },

  onHudAction(
    actor: ActorDocument,
    actionId: string,
    locale: 'ru' | 'en',
  ): TokenHudInteractionResult | null {
    const isRu = locale === 'ru';
    const sys = JSON.parse(JSON.stringify(actor.system ?? {})) as Record<string, unknown>;

    if (actionId === 'toggle-raise-shield') {
      const shield = actor.items.find(
        (it) =>
          it.type === 'shield' &&
          ((it.system as Record<string, unknown>).equipped === true ||
            (it.system as Record<string, unknown>).carryType === 'held'),
      );
      if (!shield) return null;
      const sSys = shield.system as Record<string, unknown>;
      const nextRaised = !sSys.raised;
      const nextItems = actor.items.map((it) =>
        it.id === shield.id ? { ...it, system: { ...sSys, raised: nextRaised } } : it,
      );
      return {
        actorItemsPatch: nextItems,
        message: nextRaised
          ? isRu ? 'Щит поднят' : 'Shield raised'
          : isRu ? 'Щит опущен' : 'Shield lowered',
      };
    }

    if (actionId === 'toggle-take-cover') {
      const prevToggles = (sys.rollOptionToggles as Record<string, boolean> | undefined) ?? {};
      const next = !prevToggles['take-cover'];
      sys.rollOptionToggles = { ...prevToggles, 'take-cover': next };
      delete sys.derived;
      return {
        actorSystemPatch: sys,
        message: next
          ? isRu ? 'В укрытии (+2 КБ)' : 'Taking Cover (+2 AC)'
          : isRu ? 'Выход из укрытия' : 'Left Cover',
      };
    }

    if (
      actionId === 'cycle-hero-point' ||
      actionId === 'inc-hero-point' ||
      actionId === 'dec-hero-point' ||
      actionId.startsWith('set-hero-point:')
    ) {
      const attrs = (sys.attributes as Record<string, unknown> | undefined) ?? {};
      const hp = (attrs.heroPoints as { value?: number; max?: number } | undefined) ?? {
        value: 1,
        max: 3,
      };
      const max = Math.max(1, Number(hp.max ?? 3));
      const cur = Number(hp.value ?? 1);
      const next = actionId.startsWith('set-hero-point:')
        ? Math.max(0, Math.min(max, Number(actionId.slice('set-hero-point:'.length))))
        : actionId === 'inc-hero-point'
          ? Math.min(max, cur + 1)
          : actionId === 'dec-hero-point'
            ? Math.max(0, cur - 1)
            : cur >= max
              ? 0
              : cur + 1;
      sys.attributes = { ...attrs, heroPoints: { value: next, max } };
      delete sys.derived;
      return { actorSystemPatch: sys };
    }

    if (actionId === 'inc-dying' || actionId === 'dec-dying' || actionId === 'inc-wounded' || actionId === 'dec-wounded') {
      const key = actionId.includes('dying') ? 'dying' : 'wounded';
      const delta = actionId.startsWith('inc-') ? 1 : -1;
      const conds = { ...((sys.conditions as Record<string, unknown> | undefined) ?? {}) };
      const cur = Number(conds[key] ?? 0);
      const next = Math.max(0, Math.min(4, cur + delta));
      if (next === 0) delete conds[key];
      else conds[key] = next;
      sys.conditions = conds;
      delete sys.derived;
      return { actorSystemPatch: sys };
    }

    if (actionId === 'cycle-focus-point' || actionId === 'inc-focus' || actionId === 'dec-focus' || actionId === 'refocus') {
      const attrs = (sys.attributes as Record<string, unknown> | undefined) ?? {};
      const fp = (attrs.focusPoints as { value?: number; max?: number } | undefined) ?? {
        value: 0,
        max: 0,
      };
      const max = Number(fp.max ?? 0);
      if (max <= 0) return null;
      const cur = Number(fp.value ?? 0);
      const next =
        actionId === 'inc-focus' || actionId === 'refocus'
          ? Math.min(max, cur + 1)
          : actionId === 'dec-focus'
            ? Math.max(0, cur - 1)
            : cur <= 0
              ? max
              : cur - 1;
      sys.attributes = { ...attrs, focusPoints: { value: next, max } };
      delete sys.derived;
      return {
        actorSystemPatch: sys,
        message:
          actionId === 'refocus'
            ? isRu ? `Фокусировка: ${next}/${max}` : `Refocused: ${next}/${max}`
            : undefined,
      };
    }

    if (actionId.startsWith('cycle-alliance:')) {
      const cur = actionId.slice('cycle-alliance:'.length);
      const next: TokenDocument['disposition'] =
        cur === 'party' ? 'neutral' : cur === 'neutral' ? 'hostile' : 'friendly';
      return {
        tokenDispositionPatch: next,
        message:
          next === 'friendly'
            ? isRu ? 'Альянс: Партия' : 'Alliance: Party'
            : next === 'hostile'
              ? isRu ? 'Альянс: Противники' : 'Alliance: Opposition'
              : isRu ? 'Альянс: Нейтрал' : 'Alliance: Neutral',
      };
    }

    if (actionId.startsWith('roll-initiative:')) {
      const stat = actionId.slice('roll-initiative:'.length) || 'perception';
      const prepared = actor.system.derived !== undefined ? actor : preparePf2eActor(actor);
      let mod = 0;
      let statLabel = isRu ? 'Внимание' : 'Perception';
      if (prepared.type === 'character') {
        const d = prepared.system.derived as CharacterDerivedData;
        if (stat === 'perception') {
          mod = d.perception.totalModifier;
        } else if (d.skills[stat as SkillSlug]) {
          mod = d.skills[stat as SkillSlug].totalModifier;
          statLabel = isRu ? SKILL_DEFINITIONS[stat as SkillSlug].ru : SKILL_DEFINITIONS[stat as SkillSlug].en;
        }
      } else if (prepared.type === 'npc') {
        const d = prepared.system.derived as NpcDerivedData;
        mod = stat === 'perception' ? d.perception.totalModifier : (d.skills[stat]?.totalModifier ?? d.perception.totalModifier);
      }
      return {
        rollRequest: {
          label: `${isRu ? 'Инициатива' : 'Initiative'} (${statLabel})`,
          formula: formatCheckFormula(mod),
          kind: 'check',
        },
      };
    }

    if (actionId === 'rest-for-night') {
      const prepared = actor.system.derived !== undefined ? actor : preparePf2eActor(actor);
      const derived = (prepared.system.derived as Record<string, unknown> | undefined) ?? {};
      const attrs = (sys.attributes as Record<string, unknown> | undefined) ?? {};
      const hpObj = (attrs.hp as { value?: number; max?: number; temp?: number } | undefined) ?? {};
      const maxHp = typeof derived.maxHp === 'number' ? derived.maxHp : Number(hpObj.max ?? 20);
      const conMod = Number((sys.abilities as { con?: number } | undefined)?.con ?? 0);
      const level = Number((sys.details as { level?: number } | undefined)?.level ?? 1);
      const heal = Math.max(1, conMod) * Math.max(1, level);
      const nextHp = Math.min(maxHp, Number(hpObj.value ?? maxHp) + heal);
      sys.attributes = {
        ...attrs,
        hp: { ...hpObj, value: nextHp, max: maxHp, temp: 0 },
      };
      const fp = attrs.focusPoints as { value?: number; max?: number } | undefined;
      if (fp && Number(fp.max ?? 0) > 0) {
        (sys.attributes as Record<string, unknown>).focusPoints = {
          value: Number(fp.max),
          max: Number(fp.max),
        };
      }
      const conds = { ...((sys.conditions as Record<string, unknown> | undefined) ?? {}) };
      delete conds.fatigued;
      delete conds.dying;
      sys.conditions = conds;
      delete sys.derived;
      const nextItems = actor.items.map((it) => {
        if (it.type !== 'spellcastingEntry') return it;
        const s = JSON.parse(JSON.stringify(it.system ?? {})) as Record<string, unknown>;
        const slots = s.slots as Record<string, { value?: number; max?: number }> | undefined;
        if (slots) {
          for (const sl of Object.values(slots)) {
            if (typeof sl.max === 'number') sl.value = sl.max;
          }
        }
        return { ...it, system: s };
      });
      return {
        actorSystemPatch: sys,
        actorItemsPatch: nextItems,
        message: isRu
          ? `Отдых за ночь: +${heal} ОЗ (${nextHp}/${maxHp}), ячейки восстановлены`
          : `Rest for the Night: +${heal} HP (${nextHp}/${maxHp}), slots restored`,
      };
    }

    if (actionId === 'dying-recovery') {
      const conds = (sys.conditions as Record<string, unknown> | undefined) ?? {};
      const dying = Math.max(1, Number(conds.dying ?? 1));
      const dc = 10 + dying;
      return {
        rollRequest: {
          label: isRu
            ? `Проверка восстановления (При смерти ${dying})`
            : `Recovery Check (Dying ${dying})`,
          formula: '1d20',
          kind: 'check',
          dc,
          skipDialog: true,
        },
      };
    }

    if (actionId === 'roll-aid') {
      return {
        rollRequest: {
          label: isRu ? 'Помощь (Aid)' : 'Aid',
          formula: '1d20',
          kind: 'check',
          dc: 15,
        },
      };
    }

    if (actionId === 'roll-recall-knowledge') {
      const prepared = actor.system.derived !== undefined ? actor : preparePf2eActor(actor);
      const dc =
        prepared.type === 'npc'
          ? (prepared.system.derived as NpcDerivedData).recallKnowledgeDC
          : undefined;
      return {
        rollRequest: {
          label: isRu ? 'Вспомнить знания' : 'Recall Knowledge',
          formula: '1d20',
          kind: 'skill',
          dc,
          rollMode: 'blindroll',
        },
      };
    }

    if (actionId === 'roll-arrest-fall' || actionId === 'roll-grab-edge') {
      const prepared = actor.system.derived !== undefined ? actor : preparePf2eActor(actor);
      const refMod =
        (prepared.system.derived as CharacterDerivedData | NpcDerivedData | undefined)?.saves?.reflex
          ?.totalModifier ?? 0;
      return {
        rollRequest: {
          label:
            actionId === 'roll-arrest-fall'
              ? isRu ? 'Мягкое приземление (Реакция)' : 'Arrest a Fall (Reflex)'
              : isRu ? 'Удержаться за край (Реакция)' : 'Grab an Edge (Reflex)',
          formula: formatCheckFormula(refMod),
          kind: 'save',
        },
      };
    }

    if (actionId === 'roll-escape') {
      const prepared = actor.system.derived !== undefined ? actor : preparePf2eActor(actor);
      const mod =
        prepared.type === 'character'
          ? Math.max(
              (prepared.system.derived as CharacterDerivedData).skills.acrobatics.totalModifier,
              (prepared.system.derived as CharacterDerivedData).skills.athletics.totalModifier,
            )
          : 0;
      return {
        rollRequest: {
          label: isRu ? 'Освобождение (Escape)' : 'Escape',
          formula: formatCheckFormula(mod),
          kind: 'check',
        },
      };
    }

    if (actionId === 'post-point-out' || actionId === 'post-earn-income' || actionId === 'post-follow-expert') {
      const titles: Record<string, { ru: string; en: string; descRu: string; descEn: string }> = {
        'post-point-out': {
          ru: 'Указать на цель (1А)',
          en: 'Point Out (1A)',
          descRu: 'Вы указываете союзникам на необнаруженное существо, делая его скрытым вместо необнаруженного.',
          descEn: 'You indicate a creature that you can see to allies, making it hidden instead of undetected.',
        },
        'post-earn-income': {
          ru: 'Заработать деньги (Досуг)',
          en: 'Earn Income (Downtime)',
          descRu: 'Используйте Ремесло, Выступление или Знание для заработка монет в свободное время.',
          descEn: 'Use Crafting, Performance, or Lore to earn coin during downtime.',
        },
        'post-follow-expert': {
          ru: 'Следовать за экспертом (Исследование)',
          en: 'Follow the Expert (Exploration)',
          descRu: 'Вы следуете за союзником-экспертом и добавляете свой уровень + бонус обстоятельства (+2/+3/+4) к проверкам навыка.',
          descEn: 'You match an ally’s tactics, adding your level plus a +2/+3/+4 circumstance bonus to the skill.',
        },
      };
      const info = titles[actionId]!;
      return {
        chatCard: {
          title: isRu ? info.ru : info.en,
          content: isRu ? info.descRu : info.descEn,
          img: foundryActionIcon(actionId === 'post-point-out' ? '1' : 'P'),
        },
      };
    }

    if (actionId.startsWith('use-consumable:')) {
      const itemId = actionId.slice('use-consumable:'.length);
      const item = actor.items.find((it) => it.id === itemId);
      if (!item) return null;
      const s = item.system as Record<string, unknown>;
      const qty = Math.max(0, Number(s.quantity ?? 1));
      if (qty <= 0) return null;
      const nextItems = actor.items.map((it) =>
        it.id === itemId ? { ...it, system: { ...s, quantity: qty - 1 } } : it,
      );
      return {
        actorItemsPatch: nextItems,
        chatCard: {
          title: item.name,
          subtitle: isRu ? `Использовано (осталось ${qty - 1})` : `Used (${qty - 1} left)`,
          content: typeof s.description === 'string' ? s.description : '',
          img: resolvePf2eIcon(item.img, 'consumable'),
        },
      };
    }

    if (actionId.startsWith('cast-focus:')) {
      const itemId = actionId.slice('cast-focus:'.length);
      const spell = actor.items.find((it) => it.id === itemId);
      if (!spell) return null;
      const attrs = (sys.attributes as Record<string, unknown> | undefined) ?? {};
      const fp = (attrs.focusPoints as { value?: number; max?: number } | undefined) ?? { value: 0, max: 0 };
      const cur = Number(fp.value ?? 0);
      if (cur > 0) {
        sys.attributes = { ...attrs, focusPoints: { value: cur - 1, max: Number(fp.max ?? cur) } };
        delete sys.derived;
      }
      const spSys = spell.system as Record<string, unknown>;
      return {
        actorSystemPatch: cur > 0 ? sys : undefined,
        chatCard: {
          title: spell.name,
          subtitle: isRu ? 'Фокусное заклинание' : 'Focus Spell',
          content: typeof spSys.description === 'string' ? spSys.description : '',
          damageFormula: typeof spSys.damageFormula === 'string' ? spSys.damageFormula : undefined,
          damageType: typeof spSys.damageType === 'string' ? spSys.damageType : undefined,
          img: resolvePf2eIcon(spell.img, 'spell'),
        },
      };
    }

    if (actionId.startsWith('cast-spell:')) {
      const [, itemId, rankRaw] = actionId.split(':');
      const spell = actor.items.find((it) => it.id === itemId);
      if (!spell) return null;
      const rank = Math.max(1, Number(rankRaw ?? 1));
      const scItem = actor.items.find((it) => it.type === 'spellcastingEntry');
      let nextItems = actor.items;
      if (scItem) {
        const s = JSON.parse(JSON.stringify(scItem.system ?? {})) as Record<string, unknown>;
        const slots = s.slots as Record<string, { value?: number; max?: number }> | undefined;
        const sl = slots?.[`slot${rank}`];
        if (sl && typeof sl.value === 'number' && sl.value > 0) {
          sl.value -= 1;
          nextItems = actor.items.map((it) => (it.id === scItem.id ? { ...it, system: s } : it));
        }
      }
      const spSys = spell.system as Record<string, unknown>;
      return {
        actorItemsPatch: nextItems,
        chatCard: {
          title: spell.name,
          subtitle: isRu ? `Заклинание · Круг ${rank}` : `Spell · Rank ${rank}`,
          content: typeof spSys.description === 'string' ? spSys.description : '',
          damageFormula: typeof spSys.damageFormula === 'string' ? spSys.damageFormula : undefined,
          damageType: typeof spSys.damageType === 'string' ? spSys.damageType : undefined,
          img: resolvePf2eIcon(spell.img, 'spell'),
        },
      };
    }

    if (actionId.startsWith('remove-effect:')) {
      const itemId = actionId.slice('remove-effect:'.length);
      const nextItems = actor.items.filter((it) => it.id !== itemId);
      if (nextItems.length === actor.items.length) return null;
      return {
        actorItemsPatch: nextItems,
        message: isRu ? 'Эффект снят' : 'Effect removed',
      };
    }

    return null;
  },
};
