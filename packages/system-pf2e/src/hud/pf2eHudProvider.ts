import type { ActorDocument, TokenDocument } from '@delve/shared';
import type {
  TokenHudDrawerGroup,
  TokenHudDrawerItem,
  TokenHudEffectBadge,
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
} from '../constants/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { formatCheckFormula, formatSignedModifier } from '../rules/modifiers/index.js';

const RANK_LABELS_RU = ['Н', 'О', 'Э', 'М', 'Л'] as const;
const RANK_LABELS_EN = ['U', 'T', 'E', 'M', 'L'] as const;
const RANK_CODES = ['U', 'T', 'E', 'M', 'L'] as const;

const CORE_SKILL_ACTIONS: ReadonlyArray<{
  id: string;
  skill: string;
  labelRu: string;
  labelEn: string;
  cost: string;
  glyph: '1' | '2' | '3' | 'R' | 'F' | 'P';
}> = [
  { id: 'demoralize', skill: 'intimidation', labelRu: 'Деморализовать', labelEn: 'Demoralize', cost: '1A', glyph: '1' },
  { id: 'trip', skill: 'athletics', labelRu: 'Сбить с ног', labelEn: 'Trip', cost: '1A', glyph: '1' },
  { id: 'grapple', skill: 'athletics', labelRu: 'Захват', labelEn: 'Grapple', cost: '1A', glyph: '1' },
  { id: 'shove', skill: 'athletics', labelRu: 'Толкнуть', labelEn: 'Shove', cost: '1A', glyph: '1' },
  { id: 'disarm', skill: 'athletics', labelRu: 'Обезоружить', labelEn: 'Disarm', cost: '1A', glyph: '1' },
  { id: 'tumble-through', skill: 'acrobatics', labelRu: 'Проскочить', labelEn: 'Tumble Through', cost: '1A', glyph: '1' },
  { id: 'feint', skill: 'deception', labelRu: 'Финт', labelEn: 'Feint', cost: '1A', glyph: '1' },
  { id: 'hide', skill: 'stealth', labelRu: 'Спрятаться', labelEn: 'Hide', cost: '1A', glyph: '1' },
  { id: 'sneak', skill: 'stealth', labelRu: 'Красться', labelEn: 'Sneak', cost: '1A', glyph: '1' },
  { id: 'seek', skill: 'perception', labelRu: 'Поиск', labelEn: 'Seek', cost: '1A', glyph: '1' },
  { id: 'treat-wounds', skill: 'medicine', labelRu: 'Лечить раны', labelEn: 'Treat Wounds', cost: '10m', glyph: 'P' },
];

const QUICK_DRAG_CONDITIONS: ReadonlyArray<{
  slug: string;
  labelRu: string;
  labelEn: string;
  value?: number;
}> = [
  { slug: 'off-guard', labelRu: 'Застигнут врасплох', labelEn: 'Off-Guard' },
  { slug: 'frightened', labelRu: 'Напуган 1', labelEn: 'Frightened 1', value: 1 },
  { slug: 'prone', labelRu: 'Ничком', labelEn: 'Prone' },
  { slug: 'concealed', labelRu: 'Скрыт (DC 5)', labelEn: 'Concealed (DC 5)' },
  { slug: 'hidden', labelRu: 'Спрятан (DC 11)', labelEn: 'Hidden (DC 11)' },
  { slug: 'encumbered', labelRu: 'Перегружен', labelEn: 'Encumbered' },
  { slug: 'slowed', labelRu: 'Замедлен 1', labelEn: 'Slowed 1', value: 1 },
  { slug: 'clumsy', labelRu: 'Неуклюжий 1', labelEn: 'Clumsy 1', value: 1 },
  { slug: 'enfeebled', labelRu: 'Ослаблен 1', labelEn: 'Enfeebled 1', value: 1 },
  { slug: 'stupefied', labelRu: 'Одурманен 1', labelEn: 'Stupefied 1', value: 1 },
];

function parseActionGlyph(raw: unknown): '1' | '2' | '3' | 'R' | 'F' | 'P' | undefined {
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
  return undefined;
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
      clickable: true,
      tooltip: formatInspectorTooltip(lbl, rep.totalModifier, rep.appliedModifiers, locale),
    };
  });

  // Iconic PF2e HUD quick skills: Stealth & Athletics right on the HUD face
  const quickSkills: TokenHudStatPill[] = (['stealth', 'athletics'] as const).map((slug) => {
    const sk = d.skills[slug];
    const def = SKILL_DEFINITIONS[slug];
    const lbl = isRu ? def.ru : def.en;
    const short = slug === 'stealth' ? (isRu ? 'Скрыт' : 'Stl') : isRu ? 'Атлет' : 'Ath';
    return {
      id: `skill-${slug}`,
      label: lbl,
      shortLabel: short,
      value: formatSignedModifier(sk.totalModifier),
      formula: formatCheckFormula(sk.totalModifier),
      kind: 'skill',
      clickable: true,
      tooltip: formatInspectorTooltip(lbl, sk.totalModifier, sk.inspector.appliedModifiers, locale),
    };
  });

  const resources: TokenHudResourceCounter[] = [];
  const hpObj = (attrs.heroPoints as { value?: number; max?: number } | undefined) ?? {
    value: 1,
    max: 3,
  };
  resources.push({
    id: 'hero-points',
    label: isRu ? 'Очки Героя' : 'Hero Points',
    value: Number(hpObj.value ?? 1),
    max: Math.max(1, Number(hpObj.max ?? 3)),
    icon: 'sparkles',
    tone: 'accent',
    actionId: 'cycle-hero-point',
    tooltip: isRu ? 'ЛКМ — изменить Очки Героя' : 'Click to adjust Hero Points',
  });

  const focusObj = (attrs.focusPoints as { value?: number; max?: number } | undefined) ?? {
    value: 0,
    max: 0,
  };
  if (Number(focusObj.max ?? 0) > 0) {
    resources.push({
      id: 'focus-points',
      label: isRu ? 'Фокус' : 'Focus',
      value: Number(focusObj.value ?? 0),
      max: Number(focusObj.max ?? 0),
      icon: 'zap',
      tone: 'info',
      actionId: 'cycle-focus-point',
      tooltip: isRu ? 'Клик — потратить / восстановить Фокус' : 'Click to spend / refocus',
    });
  }

  const dyingVal = Number(conds.dying ?? 0);
  const woundedVal = Number(conds.wounded ?? 0);
  const doomedVal = Number(conds.doomed ?? 0);
  const dyingInfo =
    dyingVal > 0 || woundedVal > 0 || doomedVal > 0 || d.currentHp <= 0
      ? {
          value: dyingVal,
          max: Math.max(1, 4 - doomedVal),
          wounded: woundedVal,
          doomed: doomedVal,
        }
      : null;

  const toggles: TokenHudToggle[] = [];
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
    icon: 'shield-check',
    tooltip: isRu ? 'Стандартное укрытие (+2 КБ / Реакция)' : 'Standard Cover (+2 AC / Reflex)',
  });

  // --- Drawer 1: Actions & Strikes ---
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
      damageType: strike.damage.damageType,
      traits: strike.traits,
    };
  });

  const toggleItems: TokenHudDrawerItem[] = toggles.map((tog) => ({
    id: `hud-tog-${tog.id}`,
    label: tog.label,
    kind: 'toggle',
    actionId: tog.id,
    toggleActive: tog.active,
    actionGlyph: '1',
  }));

  const skillActionItems: TokenHudDrawerItem[] = CORE_SKILL_ACTIONS.map((sa) => {
    const mod =
      sa.skill === 'perception'
        ? d.perception.totalModifier
        : (d.skills[sa.skill as keyof typeof d.skills]?.totalModifier ?? 0);
    return {
      id: `act-${sa.id}`,
      label: isRu ? sa.labelRu : sa.labelEn,
      subtitle: formatSignedModifier(mod),
      actionCost: sa.cost,
      actionGlyph: sa.glyph,
      kind: 'skill',
      actorId: actor.id,
      formula: formatCheckFormula(mod),
    };
  });

  const actionItems = actor.items
    .filter((it) => it.type === 'action' || it.type === 'feat')
    .filter((it) => {
      const s = it.system as Record<string, unknown>;
      return it.type === 'action' || (typeof s.actionType === 'string' && s.actionType !== 'passive');
    })
    .slice(0, 24)
    .map<TokenHudDrawerItem>((it) => {
      const s = it.system as Record<string, unknown>;
      const glyph = parseActionGlyph(s.actions ?? s.actionType);
      const traits = Array.isArray((s.traits as { value?: unknown[] } | undefined)?.value)
        ? (s.traits as { value: string[] }).value
        : [];
      return {
        id: `feat-act-${it.id}`,
        label: it.name,
        img: resolvePf2eIcon(it.img, it.type),
        actionCost: s.actions ? `${s.actions}A` : undefined,
        actionGlyph: glyph,
        kind: 'action',
        itemId: it.id,
        actorId: actor.id,
        traits,
        description: typeof s.description === 'string' ? s.description : undefined,
      };
    });

  // --- Drawer 2: Equipment, Consumables, Coins & Bulk ---
  const coins = (sys.coins as { pp?: number; gp?: number; sp?: number; cp?: number } | undefined) ?? {};
  const coinParts: string[] = [];
  if (coins.pp) coinParts.push(`${coins.pp}${isRu ? 'пм' : 'pp'}`);
  if (coins.gp) coinParts.push(`${coins.gp}${isRu ? 'зм' : 'gp'}`);
  if (coins.sp) coinParts.push(`${coins.sp}${isRu ? 'см' : 'sp'}`);
  if (coins.cp) coinParts.push(`${coins.cp}${isRu ? 'мм' : 'cp'}`);
  const bulkStr = isRu ? d.bulk.formattedRu : d.bulk.formattedEn;
  const bulkSummary = `${isRu ? 'Нагрузка' : 'Bulk'}: ${bulkStr} / ${d.bulk.encumberedAfter}`;
  const itemsHeaderSummary =
    coinParts.length > 0 ? `${bulkSummary} · ${coinParts.join(' ')}` : bulkSummary;

  const consumableItems = actor.items
    .filter((it) => it.type === 'consumable')
    .map<TokenHudDrawerItem>((it) => {
      const s = it.system as Record<string, unknown>;
      const qty = Number(s.quantity ?? 1);
      return {
        id: `item-${it.id}`,
        label: it.name,
        subtitle: `×${qty}`,
        img: resolvePf2eIcon(it.img, 'consumable'),
        actionGlyph: '1',
        kind: 'item',
        itemId: it.id,
        actorId: actor.id,
        uses: { value: qty, max: qty },
        secondaryAction:
          qty > 0
            ? { label: isRu ? 'Исп.' : 'Use', actionId: `use-consumable:${it.id}` }
            : undefined,
        description: typeof s.description === 'string' ? s.description : undefined,
      };
    });

  const gearItems = actor.items
    .filter((it) => ['weapon', 'armor', 'shield', 'equipment', 'backpack'].includes(it.type))
    .map<TokenHudDrawerItem>((it) => {
      const s = it.system as Record<string, unknown>;
      return {
        id: `gear-${it.id}`,
        label: it.name,
        subtitle: s.equipped ? (isRu ? 'Надето' : 'Equipped') : undefined,
        img: resolvePf2eIcon(it.img, it.type),
        kind: 'item',
        itemId: it.id,
        actorId: actor.id,
        description: typeof s.description === 'string' ? s.description : undefined,
      };
    });

  // --- Drawer 3: Spells (Slots, Cantrips, Focus, Cast) ---
  const scEntry = d.spellcasting[0];
  const scItem = actor.items.find((it) => it.type === 'spellcastingEntry');
  const rawSlots =
    ((scItem?.system as Record<string, unknown> | undefined)?.slots as
      | Record<string, { value?: number; max?: number }>
      | undefined) ?? {};
  const spellSectionsMap = new Map<number, TokenHudDrawerItem[]>();
  for (const it of actor.items) {
    if (it.type !== 'spell') continue;
    const s = it.system as Record<string, unknown>;
    const rank = s.isCantrip ? 0 : Math.max(1, Number(s.rank ?? 1));
    const list = spellSectionsMap.get(rank) ?? [];
    const traits = Array.isArray((s.traits as { value?: unknown[] } | undefined)?.value)
      ? (s.traits as { value: string[] }).value
      : [];
    list.push({
      id: `spell-${it.id}`,
      label: it.name,
      subtitle: scEntry
        ? `${isRu ? 'КС' : 'DC'} ${scEntry.spellDC.totalModifier} · ${formatSignedModifier(scEntry.spellAttack.totalModifier)}`
        : undefined,
      img: resolvePf2eIcon(it.img, 'spell'),
      actionCost: typeof s.time === 'string' ? s.time : '2A',
      actionGlyph: parseActionGlyph(s.time ?? '2') ?? '2',
      kind: 'spell',
      itemId: it.id,
      actorId: actor.id,
      formula:
        scEntry && traits.includes('attack')
          ? formatCheckFormula(scEntry.spellAttack.totalModifier)
          : undefined,
      damageFormula:
        typeof s.damageFormula === 'string' && s.damageFormula ? s.damageFormula : undefined,
      damageType: typeof s.damageType === 'string' ? s.damageType : undefined,
      traits,
      secondaryAction:
        rank > 0
          ? { label: isRu ? 'Каст' : 'Cast', actionId: `cast-spell:${it.id}:${rank}` }
          : undefined,
      description: typeof s.description === 'string' ? s.description : undefined,
    });
    spellSectionsMap.set(rank, list);
  }
  const spellSections = [...spellSectionsMap.entries()]
    .sort(([a], [b]) => a - b)
    .map(([rank, items]) => {
      const sl = rawSlots[`slot${rank}`];
      const badge =
        rank > 0 && sl && typeof sl.max === 'number' && sl.max > 0
          ? `${Number(sl.value ?? sl.max)}/${sl.max}`
          : undefined;
      return {
        title:
          rank === 0 ? (isRu ? 'Заговоры' : 'Cantrips') : `${isRu ? 'Круг' : 'Rank'} ${rank}`,
        badge,
        items,
      };
    });
  const spellHeaderParts: string[] = [];
  if (scEntry) {
    spellHeaderParts.push(
      `${isRu ? 'КС' : 'DC'} ${scEntry.spellDC.totalModifier} · ${isRu ? 'Атака' : 'Atk'} ${formatSignedModifier(scEntry.spellAttack.totalModifier)}`,
    );
  }
  if (Number(focusObj.max ?? 0) > 0) {
    spellHeaderParts.push(`${isRu ? 'Фокус' : 'Focus'} ${focusObj.value ?? 0}/${focusObj.max}`);
  }

  // --- Drawer 4: Skills & Lores (with TEML color badges) ---
  const rankTable = isRu ? RANK_LABELS_RU : RANK_LABELS_EN;
  const skillItems: TokenHudDrawerItem[] = SKILL_SLUGS.map((slug) => {
    const rep = d.skills[slug];
    const def = SKILL_DEFINITIONS[slug];
    const rawProfs =
      (sys.proficiencies as { skills?: Record<string, number> } | undefined)?.skills ?? {};
    const rankIdx = Math.max(0, Math.min(4, Number(rawProfs[slug] ?? 0)));
    return {
      id: `skill-${slug}`,
      label: isRu ? def.ru : def.en,
      subtitle: formatSignedModifier(rep.totalModifier),
      badges: [rankTable[rankIdx]!],
      rankCode: RANK_CODES[rankIdx],
      kind: 'skill',
      actorId: actor.id,
      formula: formatCheckFormula(rep.totalModifier),
    };
  });
  for (const lore of d.loreSkills) {
    const rankIdx = Math.max(0, Math.min(4, Number(lore.rank ?? 1)));
    skillItems.push({
      id: `lore-${lore.slug}`,
      label: isRu ? lore.labelRu : lore.labelEn,
      subtitle: formatSignedModifier(lore.totalModifier),
      badges: [rankTable[rankIdx]!],
      rankCode: RANK_CODES[rankIdx],
      kind: 'skill',
      actorId: actor.id,
      formula: formatCheckFormula(lore.totalModifier),
    });
  }

  // --- Drawer 5: Extras (PF2e Tactical Actions + Draggable Conditions) ---
  const extraTacticalItems: TokenHudDrawerItem[] = [
    {
      id: 'extra-aid',
      label: isRu ? 'Помощь (Aid · КС 15)' : 'Aid (DC 15)',
      subtitle: isRu ? 'Реакция' : 'Reaction',
      actionGlyph: 'R',
      kind: 'action',
      actionId: 'roll-aid',
    },
    {
      id: 'extra-grab-edge',
      label: isRu ? 'Удержаться за край' : 'Grab an Edge',
      subtitle: `${isRu ? 'Реакция' : 'Reflex'} ${formatSignedModifier(d.saves.reflex.totalModifier)}`,
      actionGlyph: 'R',
      kind: 'action',
      actionId: 'roll-grab-edge',
    },
    {
      id: 'extra-recovery',
      label: isRu ? 'Проверка восстановления' : 'Recovery Check',
      subtitle: `${isRu ? 'КС' : 'DC'} ${10 + Math.max(1, dyingVal)}`,
      kind: 'action',
      actionId: 'dying-recovery',
    },
    ...(Number(focusObj.max ?? 0) > 0
      ? [
          {
            id: 'extra-refocus',
            label: isRu ? 'Фокусировка (Refocus)' : 'Refocus',
            subtitle: isRu ? '10 мин · +1 Фокус' : '10m · +1 Focus',
            kind: 'action' as const,
            actionId: 'refocus',
          },
        ]
      : []),
    {
      id: 'extra-rest',
      label: isRu ? 'Отдых за ночь' : 'Rest for the Night',
      subtitle: isRu ? 'Восстановить ОЗ и ячейки' : 'Restore HP & slots',
      kind: 'action',
      actionId: 'rest-for-night',
    },
  ];

  const quickCondItems: TokenHudDrawerItem[] = QUICK_DRAG_CONDITIONS.map((c) => ({
    id: `cond-${c.slug}`,
    label: isRu ? c.labelRu : c.labelEn,
    img:
      resolvePf2eIcon('', `condition:${c.slug}`) ||
      `./systems/pf2e/icons/conditions/${c.slug}.webp`,
    kind: 'condition',
    conditionSlug: c.value ? `${c.slug}:${c.value}` : c.slug,
  }));

  const drawers: TokenHudDrawerGroup[] = [
    {
      id: 'actions',
      label: isRu ? 'Действия' : 'Actions',
      icon: 'swords',
      sections: [
        ...(strikeItems.length > 0
          ? [{ title: isRu ? 'Удары' : 'Strikes', items: strikeItems }]
          : []),
        ...(toggleItems.length > 0
          ? [{ title: isRu ? 'Стойки и состояния боя' : 'Toggles & Stances', items: toggleItems }]
          : []),
        ...(actionItems.length > 0
          ? [{ title: isRu ? 'Способности' : 'Activities', items: actionItems }]
          : []),
        { title: isRu ? 'Базовые действия навыков' : 'Skill Actions', items: skillActionItems },
      ],
    },
    {
      id: 'items',
      label: isRu ? 'Предметы' : 'Items',
      icon: 'backpack',
      headerSummary: itemsHeaderSummary,
      sections: [
        ...(consumableItems.length > 0
          ? [{ title: isRu ? 'Расходники' : 'Consumables', items: consumableItems }]
          : []),
        ...(gearItems.length > 0
          ? [{ title: isRu ? 'Снаряжение' : 'Equipment', items: gearItems }]
          : []),
      ],
    },
    ...(spellSections.length > 0
      ? [
          {
            id: 'spells' as const,
            label: isRu ? 'Заклинания' : 'Spells',
            icon: 'sparkles',
            headerSummary: spellHeaderParts.join(' · ') || undefined,
            headerAction:
              Number(focusObj.max ?? 0) > 0
                ? { label: isRu ? 'Фокусировка' : 'Refocus', actionId: 'refocus', icon: 'zap' }
                : undefined,
            sections: spellSections,
          },
        ]
      : []),
    {
      id: 'skills',
      label: isRu ? 'Навыки' : 'Skills',
      icon: 'compass',
      sections: [{ title: isRu ? 'Навыки и Знания' : 'Skills & Lores', items: skillItems }],
    },
    {
      id: 'extras',
      label: isRu ? 'Дополнительно' : 'Extras',
      icon: 'zap',
      sections: [
        { title: isRu ? 'Быстрые действия PF2e' : 'PF2e Tactical Actions', items: extraTacticalItems },
        { title: isRu ? 'Состояния (перетащите на токен)' : 'Conditions (drag onto token)', items: quickCondItems },
      ],
    },
  ];

  return {
    systemId: 'pf2e',
    subtitle,
    level,
    alliance: dispositionToAlliance(token.disposition),
    ac: {
      value: d.ac.totalModifier,
      tooltip: formatInspectorTooltip(isRu ? 'КБ' : 'AC', d.ac.totalModifier, d.ac.appliedModifiers, locale),
    },
    shield: shieldInfo,
    dying: dyingInfo,
    speeds: buildSpeedsList(d.speeds as unknown as Record<string, unknown>, locale),
    perception,
    saves,
    quickSkills,
    resources,
    activeEffects: extractActiveEffects(actor, locale),
    canRest: true,
    iwr: formatIwrList(d.iwr),
    toggles,
    drawers,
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
      clickable: true,
      tooltip: formatInspectorTooltip(lbl, rep.totalModifier, rep.appliedModifiers, locale),
    };
  });

  const quickSkills: TokenHudStatPill[] = (['stealth', 'athletics'] as const)
    .filter((slug) => Boolean(d.skills[slug]))
    .map((slug) => {
      const rep = d.skills[slug]!;
      const def = SKILL_DEFINITIONS[slug];
      return {
        id: `npc-skill-${slug}`,
        label: isRu ? def.ru : def.en,
        shortLabel: slug === 'stealth' ? (isRu ? 'Скрыт' : 'Stl') : isRu ? 'Атлет' : 'Ath',
        value: formatSignedModifier(rep.totalModifier),
        formula: formatCheckFormula(rep.totalModifier),
        kind: 'skill',
        clickable: true,
      };
    });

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
      damageType: dmg?.damageType,
      traits: strike.traits,
    };
  });

  const spellItems: TokenHudDrawerItem[] = actor.items
    .filter((it) => it.type === 'spell')
    .map((it) => {
      const s = it.system as Record<string, unknown>;
      return {
        id: `npc-spell-${it.id}`,
        label: it.name,
        subtitle: d.spellDC ? `${isRu ? 'КС' : 'DC'} ${d.spellDC}` : undefined,
        img: resolvePf2eIcon(it.img, 'spell'),
        actionCost: typeof s.time === 'string' ? s.time : '2A',
        actionGlyph: parseActionGlyph(s.time ?? '2') ?? '2',
        kind: 'spell',
        itemId: it.id,
        actorId: actor.id,
        formula: d.spellAttack !== null ? formatCheckFormula(d.spellAttack) : undefined,
        damageFormula: typeof s.damageFormula === 'string' ? s.damageFormula : undefined,
        damageType: typeof s.damageType === 'string' ? s.damageType : undefined,
        description: typeof s.description === 'string' ? s.description : undefined,
      };
    });

  const skillItems: TokenHudDrawerItem[] = Object.entries(d.skills).map(([slug, rep]) => ({
    id: `npc-skill-${slug}`,
    label:
      SKILL_DEFINITIONS[slug as keyof typeof SKILL_DEFINITIONS]?.[isRu ? 'ru' : 'en'] ?? slug,
    subtitle: formatSignedModifier(rep.totalModifier),
    kind: 'skill',
    actorId: actor.id,
    formula: formatCheckFormula(rep.totalModifier),
  }));

  const quickCondItems: TokenHudDrawerItem[] = QUICK_DRAG_CONDITIONS.map((c) => ({
    id: `cond-${c.slug}`,
    label: isRu ? c.labelRu : c.labelEn,
    img:
      resolvePf2eIcon('', `condition:${c.slug}`) ||
      `./systems/pf2e/icons/conditions/${c.slug}.webp`,
    kind: 'condition',
    conditionSlug: c.value ? `${c.slug}:${c.value}` : c.slug,
  }));

  const drawers: TokenHudDrawerGroup[] = [
    {
      id: 'actions',
      label: isRu ? 'Удары' : 'Strikes',
      icon: 'swords',
      sections: [{ title: isRu ? 'Атаки существа' : 'NPC Strikes', items: strikeItems }],
    },
    ...(spellItems.length > 0
      ? [
          {
            id: 'spells' as const,
            label: isRu ? 'Заклинания' : 'Spells',
            icon: 'sparkles',
            sections: [{ title: isRu ? 'Заклинания' : 'Spells', items: spellItems }],
          },
        ]
      : []),
    ...(skillItems.length > 0
      ? [
          {
            id: 'skills' as const,
            label: isRu ? 'Навыки' : 'Skills',
            icon: 'compass',
            sections: [{ title: isRu ? 'Навыки' : 'Skills', items: skillItems }],
          },
        ]
      : []),
    {
      id: 'extras',
      label: isRu ? 'Дополнительно' : 'Extras',
      icon: 'zap',
      sections: [
        { title: isRu ? 'Состояния (перетащите на токен)' : 'Conditions (drag onto token)', items: quickCondItems },
      ],
    },
  ];

  return {
    systemId: 'pf2e',
    subtitle,
    level: d.effectiveLevel,
    alliance: dispositionToAlliance(token.disposition),
    ac: {
      value: d.ac.totalModifier,
      tooltip: formatInspectorTooltip(isRu ? 'КБ' : 'AC', d.ac.totalModifier, d.ac.appliedModifiers, locale),
    },
    speeds,
    perception,
    saves,
    quickSkills,
    activeEffects: extractActiveEffects(actor, locale),
    iwr: formatIwrList(d.iwr),
    drawers,
  };
}

/**
 * Full PF2e HUD Model Provider (modeled on Foundry VTT's `pf2e-hud` by reonZ)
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
          clickable: true,
        },
      };
    }
    if (prepared.type === 'vehicle') {
      const d = prepared.system.derived as VehicleDerivedData;
      const isRu = locale === 'ru';
      return {
        systemId: 'pf2e',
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

    if (actionId === 'cycle-hero-point' || actionId.startsWith('set-hero-point:')) {
      const attrs = (sys.attributes as Record<string, unknown> | undefined) ?? {};
      const hp = (attrs.heroPoints as { value?: number; max?: number } | undefined) ?? {
        value: 1,
        max: 3,
      };
      const max = Math.max(1, Number(hp.max ?? 3));
      const cur = Number(hp.value ?? 1);
      const next = actionId.startsWith('set-hero-point:')
        ? Math.max(0, Math.min(max, Number(actionId.slice('set-hero-point:'.length))))
        : cur >= max
          ? 0
          : cur + 1;
      sys.attributes = { ...attrs, heroPoints: { value: next, max } };
      delete sys.derived;
      return { actorSystemPatch: sys };
    }

    if (actionId === 'cycle-focus-point') {
      const attrs = (sys.attributes as Record<string, unknown> | undefined) ?? {};
      const fp = (attrs.focusPoints as { value?: number; max?: number } | undefined) ?? {
        value: 0,
        max: 0,
      };
      const max = Number(fp.max ?? 0);
      if (max <= 0) return null;
      const cur = Number(fp.value ?? 0);
      const next = cur <= 0 ? max : cur - 1;
      sys.attributes = { ...attrs, focusPoints: { value: next, max } };
      delete sys.derived;
      return { actorSystemPatch: sys };
    }

    if (actionId === 'refocus') {
      const attrs = (sys.attributes as Record<string, unknown> | undefined) ?? {};
      const fp = (attrs.focusPoints as { value?: number; max?: number } | undefined) ?? {
        value: 0,
        max: 0,
      };
      const max = Number(fp.max ?? 0);
      if (max <= 0) return null;
      const cur = Number(fp.value ?? 0);
      const next = Math.min(max, cur + 1);
      sys.attributes = { ...attrs, focusPoints: { value: next, max } };
      delete sys.derived;
      return {
        actorSystemPatch: sys,
        message: isRu ? `Фокусировка: ${next}/${max}` : `Refocused: ${next}/${max}`,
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

    if (actionId === 'roll-grab-edge') {
      const prepared = actor.system.derived !== undefined ? actor : preparePf2eActor(actor);
      const refMod =
        (prepared.system.derived as CharacterDerivedData | undefined)?.saves?.reflex
          ?.totalModifier ?? 0;
      return {
        rollRequest: {
          label: isRu ? 'Удержаться за край (Реакция)' : 'Grab an Edge (Reflex)',
          formula: formatCheckFormula(refMod),
          kind: 'save',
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
