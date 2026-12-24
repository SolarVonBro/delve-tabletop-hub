import type { ActorDocument, ItemDocument } from '@delve/shared';
import type {
  TokenHudDrawerGroup,
  TokenHudDrawerItem,
  TokenHudDrawerSection,
  TokenHudInteractionResult,
  TokenHudItemControl,
  TokenHudItemCounter,
} from '@delve/sdk';
import type { CharacterDerivedData, NpcDerivedData } from '../actors/index.js';
import { SAVE_LABELS, type DamageType, type SaveType } from '../constants/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import {
  calculateAutoHeightenedRank,
  heightenSpell,
  type SpellHeighteningConfig,
} from '../magic/index.js';
import {
  formatCheckFormula,
  formatSignedModifier,
  type RollInspectionReport,
} from '../rules/modifiers/index.js';
import { isSpellConsumable, spendConsumable, usesOf } from './items.js';
import {
  cloneActorSystem,
  damageTypeOf,
  descriptionOf,
  isUnidentifiedItem,
  num,
  parseActionGlyph,
  publicImgOf,
  publicNameOf,
  rec,
  refuse,
  replaceItem,
  sysOf,
  text,
  traitsOf,
  type HudActionContext,
  type HudLocale,
  type Raw,
} from './shared.js';
import {
  NO_ENTRY,
  rollCardSave,
  rollSpellAttack,
  spellCardActions,
  type CastStatistic,
} from './spellCards.js';

/** Spells sidebar, matching `reonZ/pf2e-hud` `src/hud/sidebar/spells/**` and `templates/sidebar/spells.hbs`. */

type EntryKind = 'prepared' | 'spontaneous' | 'focus' | 'innate' | 'ritual' | 'free';

interface EntryView {
  /** `null` for spells of an actor that has no spellcasting entry at all. */
  readonly item: ItemDocument | null;
  readonly id: string;
  readonly name: string;
  readonly kind: EntryKind;
  readonly flexible: boolean;
  readonly dc: number | null;
  readonly attack: number | null;
  readonly attackReport?: RollInspectionReport;
  readonly spells: readonly ItemDocument[];
}

/** Scrolls, wands and staves are used with the best spellcasting of the creature. */
const bestEntry = (entries: readonly EntryView[]): EntryView | null =>
  entries.reduce<EntryView | null>(
    (acc, e) => (e.dc !== null && (acc === null || (acc.dc ?? 0) < e.dc) ? e : acc),
    null,
  );

const castStatistic = (entry: EntryView | null): CastStatistic => ({
  entryId: entry?.id ?? '',
  dc: entry?.dc ?? null,
  attack: entry?.attack ?? null,
  attackReport: entry?.attackReport,
});

interface SlotState {
  readonly key: string;
  readonly value: number;
  readonly max: number;
  readonly preparedIds: readonly string[];
  readonly expended: readonly boolean[];
}


const isStaff = (item: ItemDocument): boolean =>
  (item.type === 'weapon' || item.type === 'equipment') && traitsOf(item).includes('staff');

const isFocusSpell = (spell: ItemDocument): boolean => {
  const s = sysOf(spell);
  return s.isFocus === true || s.isFocusSpell === true || traitsOf(spell).includes('focus');
};
const isCantrip = (spell: ItemDocument): boolean =>
  sysOf(spell).isCantrip === true || traitsOf(spell).includes('cantrip');
const isRitual = (spell: ItemDocument): boolean => sysOf(spell).isRitual === true;
const isSignature = (spell: ItemDocument): boolean => sysOf(spell).signature === true;
const baseRankOf = (spell: ItemDocument): number =>
  Math.max(1, Math.min(10, Math.trunc(num(sysOf(spell).rank, 1))));

function levelOf(prepared: ActorDocument): number {
  const d = rec(prepared.system.derived);
  return num(d.level, num(d.effectiveLevel, num(rec(prepared.system.details).level, 1)));
}

/** Slots are keyed `"3"` by the sheet and the importer, and `"slot3"` by the Delve mapper. */
function slotOf(entry: ItemDocument, rank: number): SlotState | null {
  const slots = rec(sysOf(entry).slots);
  const key = [String(rank), `slot${rank}`].find((k) => slots[k] !== undefined);
  if (!key) return null;
  const raw = rec(slots[key]);
  const max = Math.max(0, num(raw.max));
  const value = Math.max(0, Math.min(max, num(raw.value, max)));
  const ids = Array.isArray(raw.preparedIds) ? raw.preparedIds.map(String) : [];
  const stored = Array.isArray(raw.expended) ? raw.expended : null;
  return {
    key,
    value,
    max,
    preparedIds: Array.from({ length: max }, (_, i) => ids[i] ?? ''),
    // Without per-slot marks only the number of spent slots is known: the first ones count as spent
    expended: Array.from({ length: max }, (_, i) => (stored ? stored[i] === true : i < max - value)),
  };
}

function entryKind(entry: ItemDocument): EntryKind {
  switch (sysOf(entry).preparedType) {
    case 'spontaneous':
      return 'spontaneous';
    case 'focus':
      return 'focus';
    case 'innate':
      return 'innate';
    case 'ritual':
      return 'ritual';
    case 'items':
      return 'free';
    default:
      return 'prepared';
  }
}

function entriesOf(prepared: ActorDocument, locale: HudLocale): EntryView[] {
  const entries = prepared.items.filter((it) => it.type === 'spellcastingEntry');
  const ids = new Set(prepared.items.filter((it) => it.type !== 'spell').map((it) => it.id));
  const spells = prepared.items.filter((it) => it.type === 'spell');
  const derived = prepared.system.derived as Partial<CharacterDerivedData & NpcDerivedData>;
  const stats = Array.isArray(derived.spellcasting) ? derived.spellcasting : [];
  const npcDc = typeof derived.spellDC === 'number' ? derived.spellDC : null;
  const npcAttack = typeof derived.spellAttack === 'number' ? derived.spellAttack : null;
  // A spell without a (living) entry belongs to the first one
  const ownerOf = (spell: ItemDocument): string => {
    const id = text(sysOf(spell).entryId);
    return id && ids.has(id) ? id : (entries[0]?.id ?? NO_ENTRY);
  };

  if (entries.length === 0) {
    const own = spells.filter((sp) => ownerOf(sp) === NO_ENTRY);
    return own.length === 0
      ? []
      : [
          {
            item: null,
            id: NO_ENTRY,
            name: locale === 'ru' ? 'Заклинания' : 'Spells',
            kind: 'free',
            flexible: false,
            dc: npcDc,
            attack: npcAttack,
            spells: own,
          },
        ];
  }
  return entries.map((entry) => {
    const s = sysOf(entry);
    const stat = stats.find((x) => x.entryId === entry.id);
    return {
      item: entry,
      id: entry.id,
      name: entry.name,
      kind: entryKind(entry),
      flexible: s.flexible === true || s.preparedType === 'flexible',
      dc: stat?.spellDC.totalModifier ?? npcDc,
      attack: stat?.spellAttack.totalModifier ?? npcAttack,
      attackReport: stat?.spellAttack,
      spells: spells.filter((sp) => ownerOf(sp) === entry.id),
    };
  });
}

function heighten(spell: ItemDocument, rank: number, level: number): ReturnType<typeof heightenSpell> {
  const s = sysOf(spell);
  const h = rec(s.heightening);
  let heightening: SpellHeighteningConfig | null = null;
  if (h.type === 'interval') {
    heightening = {
      type: 'interval',
      interval: num(h.interval, 1),
      damageDelta: text(h.damageDelta) || text(h.damage) || undefined,
      healingDelta: text(h.healingDelta) || undefined,
    };
  } else if (h.type === 'fixed' && Object.keys(rec(h.levels)).length > 0) {
    heightening = { type: 'fixed', levels: rec(h.levels) as Record<number, Raw> };
  }
  const area = rec(s.area);
  return heightenSpell(
    {
      id: spell.id,
      slug: text(s.slug),
      name: spell.name,
      baseRank: baseRankOf(spell),
      traditions: [],
      isCantrip: isCantrip(spell),
      isFocus: isFocusSpell(spell),
      damageFormula: text(s.damageFormula),
      damageType: (s.damageType as DamageType | null | undefined) ?? null,
      area: num(area.value) > 0 ? (area as { type: 'burst'; value: number }) : null,
      heightening,
    },
    rank,
    level,
  );
}

function templateOf(area: ReturnType<typeof heightenSpell>['area']): TokenHudDrawerItem['template'] {
  if (!area) return undefined;
  switch (area.type) {
    case 'cone':
      return { t: 'cone', distance: area.value, angle: 90 };
    case 'line':
      return { t: 'ray', distance: area.value, width: 5 };
    case 'square':
      return { t: 'rect', distance: area.value };
    default:
      return { t: 'circle', distance: area.value };
  }
}

const castTimeOf = (spell: ItemDocument): string => text(sysOf(spell).time) || '2';

function defenseText(spell: ItemDocument, dc: number | null, locale: HudLocale): string {
  if (dc === null) return '';
  const save = sysOf(spell).defenseSave as SaveType | null | undefined;
  const label = save && SAVE_LABELS[save] ? ` ${SAVE_LABELS[save][locale]}` : '';
  return `${locale === 'ru' ? 'КС' : 'DC'} ${dc}${label}`;
}

const innateUsesOf = (spell: ItemDocument): { value: number; max: number } | null => {
  const s = sysOf(spell);
  const u = rec(s.uses ?? rec(s.location).uses);
  const max = num(u.max);
  return max > 0 ? { value: Math.max(0, Math.min(max, num(u.value, max))), max } : null;
};

export const staffChargesOf = (item: ItemDocument): { value: number; max: number } => {
  const c = rec(sysOf(item).charges);
  const max = Math.max(0, num(c.max));
  return { value: Math.max(0, Math.min(max, num(c.value))), max };
};

const focusOf = (actor: ActorDocument): { value: number; max: number } => {
  const f = rec(rec(actor.system.attributes).focusPoints);
  return { value: num(f.value), max: num(f.max) };
};

/** Rank of the spell in a scroll (level 1, 3, 5...) or in a wand (level 3, 5, 7...). */
function consumableRank(item: ItemDocument): number {
  const s = sysOf(item);
  const explicit = num(rec(s.spell).rank, num(s.spellRank));
  if (explicit > 0) return Math.min(10, explicit);
  const level = num(s.level, 1);
  return Math.max(1, Math.min(10, s.category === 'wand' ? Math.floor((level - 1) / 2) : Math.ceil(level / 2)));
}

const consumableSpell = (actor: ActorDocument, item: ItemDocument): ItemDocument | null =>
  actor.items.find(
    (it) => it.type === 'spell' && (it.id === sysOf(item).spellId || sysOf(it).entryId === item.id),
  ) ?? null;

function highestSlotRank(actor: ActorDocument): number {
  let best = 0;
  for (const entry of actor.items) {
    if (entry.type !== 'spellcastingEntry') continue;
    for (let rank = 1; rank <= 10; rank++) {
      if ((slotOf(entry, rank)?.max ?? 0) > 0) best = Math.max(best, rank);
    }
  }
  return best;
}

export function buildSpellsDrawer(prepared: ActorDocument, locale: HudLocale): TokenHudDrawerGroup {
  const ru = locale === 'ru';
  const t = (r: string, e: string): string => (ru ? r : e);
  const level = levelOf(prepared);
  const autoRank = calculateAutoHeightenedRank(level);
  const focus = focusOf(prepared);
  const entries = entriesOf(prepared, locale);
  const FOCUS_GROUP = 11;
  const RITUAL_GROUP = 12;
  const groups = new Map<number, TokenHudDrawerItem[]>();
  const badges = new Map<number, string[]>();
  const add = (group: number, item: TokenHudDrawerItem): void => {
    const list = groups.get(group) ?? [];
    list.push(item);
    groups.set(group, list);
  };

  const card = (input: {
    spell: ItemDocument;
    entryId: string;
    entryName: string;
    dc: number | null;
    attack: number | null;
    rank: number;
    suffix?: string;
    castId: string | null;
    spent?: boolean;
    controls?: TokenHudItemControl[];
    counters?: TokenHudItemCounter[];
    showEntry?: boolean;
  }): TokenHudDrawerItem => {
    const { spell, rank, dc, attack } = input;
    const traits = traitsOf(spell);
    const h = heighten(spell, rank, level);
    const spent = input.spent === true;
    return {
      id: `spell-${spell.id}-${input.entryId}-${rank}${input.suffix ?? ''}`,
      label: spell.name,
      subtitle:
        [
          input.showEntry ? input.entryName : '',
          defenseText(spell, dc, locale),
          attack !== null && traits.includes('attack') ? formatSignedModifier(attack) : '',
        ]
          .filter(Boolean)
          .join(' · ') || undefined,
      img: resolvePf2eIcon(spell.img, 'spell'),
      actionCost: castTimeOf(spell),
      actionGlyph: parseActionGlyph(castTimeOf(spell)),
      kind: 'spell',
      rank: isRitual(spell) ? undefined : rank,
      itemId: spell.id,
      actorId: prepared.id,
      formula: attack !== null && traits.includes('attack') ? formatCheckFormula(attack) : undefined,
      damageFormula: h.damageFormula || undefined,
      damageType: damageTypeOf(spell),
      traits,
      description: descriptionOf(spell),
      template: templateOf(h.area),
      inactive: spent || undefined,
      controls: [
        ...(input.controls ?? []),
        ...(input.castId
          ? [
              {
                id: 'cast',
                label: spent ? t('Нет ячейки', 'No slot left') : t('Сотворить', 'Cast'),
                icon: 'play',
                actionId: input.castId,
                disabled: spent,
              },
            ]
          : []),
      ],
      counters: input.counters,
    };
  };

  for (const entry of entries) {
    const showEntry = entries.length > 1;
    const base = {
      entryId: entry.id,
      entryName: entry.name,
      dc: entry.dc,
      attack: entry.attack,
      showEntry,
    };
    const cast = (spell: ItemDocument, rank: number, slot?: number): string =>
      `cast:${entry.id}:${spell.id}:${rank}${slot === undefined ? '' : `:${slot}`}`;
    const slotted: ItemDocument[] = [];

    for (const spell of entry.spells) {
      if (entry.kind === 'ritual' || isRitual(spell)) {
        add(RITUAL_GROUP, card({ ...base, spell, rank: baseRankOf(spell), castId: cast(spell, baseRankOf(spell)) }));
      } else if (isCantrip(spell)) {
        const rank = Math.max(baseRankOf(spell), autoRank);
        add(0, card({ ...base, spell, rank, castId: cast(spell, rank) }));
      } else if (entry.kind === 'focus' || isFocusSpell(spell)) {
        const rank = Math.max(baseRankOf(spell), autoRank);
        add(FOCUS_GROUP, card({ ...base, spell, rank, castId: cast(spell, rank), spent: focus.value <= 0 }));
      } else if (entry.kind === 'innate' || entry.kind === 'free') {
        const rank = baseRankOf(spell);
        const uses = innateUsesOf(spell);
        add(
          rank,
          card({
            ...base,
            spell,
            rank,
            castId: cast(spell, rank),
            spent: uses?.value === 0,
            counters: uses
              ? [
                  {
                    id: 'uses',
                    label: t('Использования', 'Uses'),
                    ...uses,
                    decActionId: `adjust-innate:${spell.id}:-1`,
                    incActionId: `adjust-innate:${spell.id}:1`,
                  },
                ]
              : undefined,
          }),
        );
      } else {
        slotted.push(spell);
      }
    }

    if (!entry.item || (entry.kind !== 'prepared' && entry.kind !== 'spontaneous')) continue;
    const slots = Array.from({ length: 10 }, (_, i) => slotOf(entry.item!, i + 1));
    slots.forEach((slot, i) => {
      if (!slot || slot.max === 0) return;
      const list = badges.get(i + 1) ?? [];
      list.push(`${slot.value}/${slot.max}`);
      badges.set(i + 1, list);
    });

    const hasPrepared = slots.some((slot) => slot?.preparedIds.some(Boolean));
    if (entry.kind === 'prepared' && !entry.flexible && hasPrepared) {
      slots.forEach((slot, i) => {
        const rank = i + 1;
        slot?.preparedIds.forEach((spellId, slotIndex) => {
          const spell = slotted.find((sp) => sp.id === spellId);
          if (!spell) return;
          const spent = slot.expended[slotIndex] === true;
          add(
            rank,
            card({
              ...base,
              spell,
              rank: Math.max(rank, baseRankOf(spell)),
              suffix: `-s${slotIndex}`,
              castId: cast(spell, rank, slotIndex),
              spent,
              controls: [
                {
                  id: 'expend',
                  label: spent ? t('Восстановить', 'Restore') : t('Потратить', 'Expend'),
                  icon: spent ? 'plus' : 'minus',
                  actionId: `toggle-slot:${entry.id}:${rank}:${slotIndex}`,
                },
              ],
            }),
          );
        });
      });
      continue;
    }

    // Spontaneous, flexible, and prepared casters who track only the number of slots
    for (const spell of slotted) {
      const own = baseRankOf(spell);
      const anyRank = entry.flexible || (entry.kind === 'spontaneous' && isSignature(spell));
      for (let rank = own; rank <= 10; rank++) {
        const slot = slots[rank - 1];
        if (rank > own && (!anyRank || !slot || slot.max === 0)) continue;
        add(
          rank,
          card({
            ...base,
            spell,
            rank,
            castId: cast(spell, rank),
            spent: !slot || slot.value <= 0,
            controls:
              entry.kind === 'spontaneous'
                ? [
                    {
                      id: 'signature',
                      label: t('Коронное заклинание', 'Signature spell'),
                      icon: 'sparkles',
                      actionId: `toggle-signature:${spell.id}`,
                      active: isSignature(spell),
                    },
                  ]
                : undefined,
            counters: slot && slot.max > 0
              ? [
                  {
                    id: 'slots',
                    label: t('Ячейки', 'Slots'),
                    value: slot.value,
                    max: slot.max,
                    decActionId: `adjust-slot:${entry.id}:${rank}:-1`,
                    incActionId: `adjust-slot:${entry.id}:${rank}:1`,
                  },
                ]
              : undefined,
          }),
        );
      }
    }
  }

  // Staves, scrolls and wands use the statistics of the best spellcasting entry
  const best = bestEntry(entries);
  const drawControl = (item: ItemDocument): TokenHudItemControl => ({
    id: 'draw',
    label: t('Взять в руки', 'Draw'),
    icon: 'hand',
    actionId: `set-carry:${item.id}:held`,
  });
  const needsHand = (item: ItemDocument): boolean =>
    prepared.type === 'character' && sysOf(item).carryType !== 'held';

  for (const staff of prepared.items.filter(isStaff)) {
    const spells = prepared.items.filter(
      (it) => it.type === 'spell' && sysOf(it).entryId === staff.id,
    );
    if (spells.length === 0 || isUnidentifiedItem(staff)) continue;
    const charges = staffChargesOf(staff);
    for (const spell of spells) {
      const cantrip = isCantrip(spell);
      const rank = cantrip ? Math.max(baseRankOf(spell), autoRank) : baseRankOf(spell);
      const mustDraw = needsHand(staff);
      add(
        cantrip ? 0 : rank,
        card({
          spell,
          entryId: staff.id,
          entryName: staff.name,
          showEntry: true,
          dc: best?.dc ?? null,
          attack: best?.attack ?? null,
          rank,
          castId: mustDraw ? null : `cast-staff:${staff.id}:${spell.id}`,
          spent: !cantrip && charges.value < rank,
          controls: mustDraw ? [drawControl(staff)] : undefined,
          counters: cantrip
            ? undefined
            : [
                {
                  id: 'charges',
                  label: t('Заряды посоха', 'Staff charges'),
                  ...charges,
                  decActionId: `adjust-staff:${staff.id}:-1`,
                  incActionId: `adjust-staff:${staff.id}:1`,
                },
              ],
        }),
      );
    }
  }

  for (const item of prepared.items.filter(isSpellConsumable)) {
    if (num(sysOf(item).quantity, 1) < 1) continue;
    const rank = consumableRank(item);
    const spell = isUnidentifiedItem(item) ? null : consumableSpell(prepared, item);
    const mustDraw = needsHand(item);
    const spent = usesOf(item).value < 1;
    const h = spell ? heighten(spell, Math.max(rank, baseRankOf(spell)), level) : null;
    add(rank, {
      id: `spell-item-${item.id}`,
      label: publicNameOf(item, locale),
      subtitle: spell ? defenseText(spell, best?.dc ?? null, locale) || undefined : undefined,
      img: publicImgOf(item),
      actionGlyph: spell ? parseActionGlyph(castTimeOf(spell)) : '2',
      kind: 'spell',
      rank: rank > 0 ? rank : undefined,
      itemId: item.id,
      actorId: prepared.id,
      damageFormula: h?.damageFormula || undefined,
      damageType: spell ? damageTypeOf(spell) : undefined,
      traits: isUnidentifiedItem(item) ? undefined : traitsOf(spell ?? item),
      description: isUnidentifiedItem(item) ? undefined : descriptionOf(spell ?? item),
      template: h ? templateOf(h.area) : undefined,
      inactive: spent || undefined,
      badges: num(sysOf(item).quantity, 1) > 1 ? [`x${num(sysOf(item).quantity, 1)}`] : undefined,
      controls: [
        mustDraw
          ? drawControl(item)
          : {
              id: 'cast',
              label: t('Сотворить', 'Cast'),
              icon: 'play',
              actionId: `cast-item:${item.id}`,
              disabled: spent,
            },
      ],
    });
  }

  const sections: TokenHudDrawerSection[] = [];
  for (let rank = 0; rank <= 10; rank++) {
    const items = groups.get(rank);
    if (!items) continue;
    sections.push({
      title: rank === 0 ? t('Заговоры', 'Cantrips') : `${t('Круг', 'Rank')} ${rank}`,
      badge: badges.get(rank)?.join(' · '),
      items: [...items].sort((a, b) => a.label.localeCompare(b.label, locale)),
    });
  }
  const focusItems = groups.get(FOCUS_GROUP) ?? [];
  if (focusItems.length > 0 || focus.max > 0) {
    sections.push({
      title: t('Фокусные заклинания', 'Focus Spells'),
      headerCounter:
        focus.max > 0 ? { ...focus, decActionId: 'dec-focus', incActionId: 'inc-focus' } : undefined,
      items: focusItems,
    });
  }
  const rituals = groups.get(RITUAL_GROUP);
  if (rituals) sections.push({ title: t('Ритуалы', 'Rituals'), items: rituals });

  const summary = entries
    .filter((e) => e.dc !== null)
    .map((e) =>
      [
        entries.length > 1 ? e.name : '',
        `${t('КС', 'DC')} ${e.dc}`,
        e.attack !== null ? `${t('Атака', 'Atk')} ${formatSignedModifier(e.attack)}` : '',
      ]
        .filter(Boolean)
        .join(' '),
    );

  return {
    id: 'spells',
    label: t('Заклинания', 'Spells'),
    icon: 'wand-sparkles',
    columns: 2,
    disabled: sections.length === 0,
    headerSummary: summary.join(' · ') || undefined,
    headerAction:
      focus.max > 0
        ? { label: t('Фокусировка', 'Refocus'), actionId: 'refocus', icon: 'zap' }
        : undefined,
    sections,
  };
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------
function spellCard(
  ctx: HudActionContext,
  spell: ItemDocument,
  rank: number,
  stats: CastStatistic,
  source: string,
): NonNullable<TokenHudInteractionResult['chatCard']> {
  const traits = traitsOf(spell);
  const h = heighten(spell, rank, levelOf(ctx.prepared));
  const kind = isRitual(spell)
    ? ctx.t('Ритуал', 'Ritual')
    : isCantrip(spell)
      ? ctx.t('Заговор', 'Cantrip')
      : isFocusSpell(spell)
        ? ctx.t('Фокусное заклинание', 'Focus Spell')
        : ctx.t('Заклинание', 'Spell');
  return {
    title: spell.name,
    subtitle: [
      kind,
      `${ctx.t('Круг', 'Rank')} ${h.castRank}`,
      source,
    ]
      .filter(Boolean)
      .join(' · '),
    traits,
    content: descriptionOf(spell),
    actions: spellCardActions(spell, stats, ctx.locale),
    damageFormula: h.damageFormula || undefined,
    damageType: damageTypeOf(spell),
    img: resolvePf2eIcon(spell.img, 'spell'),
    actionCost: castTimeOf(spell),
    template: templateOf(h.area) ?? null,
  };
}

function patchSlot(
  actor: ActorDocument,
  entry: ItemDocument,
  slot: SlotState,
  patch: Raw,
): ActorDocument['items'] {
  const slots = rec(sysOf(entry).slots);
  return replaceItem(actor, entry.id, {
    slots: { ...slots, [slot.key]: { ...rec(slots[slot.key]), ...patch } },
  });
}

function setSlotExpended(
  actor: ActorDocument,
  entry: ItemDocument,
  slot: SlotState,
  index: number,
  spent: boolean,
): ActorDocument['items'] {
  const expended = slot.expended.map((e, i) => (i === index ? spent : e));
  return patchSlot(actor, entry, slot, {
    expended,
    value: expended.filter((e) => !e).length,
  });
}

function castSpell(
  ctx: HudActionContext,
  entry: EntryView,
  spell: ItemDocument,
  requestedRank: number,
  slotIndex: number | null,
): TokenHudInteractionResult {
  const { actor, t } = ctx;
  const own = baseRankOf(spell);
  const autoRank = calculateAutoHeightenedRank(levelOf(ctx.prepared));
  const source = entry.item ? entry.name : '';
  const done = (rank: number, patch: Partial<TokenHudInteractionResult> = {}): TokenHudInteractionResult => ({
    ...patch,
    chatCard: spellCard(ctx, spell, rank, castStatistic(entry), source),
  });

  if (entry.kind === 'ritual' || isRitual(spell)) return done(own);
  if (isCantrip(spell)) return done(Math.max(own, autoRank));

  if (entry.kind === 'focus' || isFocusSpell(spell)) {
    const pool = focusOf(actor);
    if (pool.value < 1) {
      return refuse(
        t(`Нет очков фокуса: ${spell.name} не сотворено`, `No Focus Points left: ${spell.name} was not cast`),
      );
    }
    const sys = cloneActorSystem(actor);
    const attrs = rec(sys.attributes);
    sys.attributes = {
      ...attrs,
      focusPoints: { ...rec(attrs.focusPoints), value: pool.value - 1, max: pool.max },
    };
    return done(Math.max(own, autoRank), { actorSystemPatch: sys });
  }

  if (entry.kind === 'innate' || entry.kind === 'free') {
    const uses = innateUsesOf(spell);
    if (!uses) return done(own);
    if (uses.value < 1) {
      return refuse(
        t(`Использования исчерпаны: ${spell.name}`, `No uses left: ${spell.name}`),
      );
    }
    return done(own, {
      actorItemsPatch: replaceItem(actor, spell.id, { uses: { ...uses, value: uses.value - 1 } }),
    });
  }

  const rank = Math.max(1, Math.min(10, requestedRank));
  const noSlot = refuse(
    t(
      `Нет свободной ячейки ${rank} круга: ${spell.name} не сотворено`,
      `No rank ${rank} slot left: ${spell.name} was not cast`,
    ),
  );
  if (rank < own) return noSlot;
  const entryItem = actor.items.find((it) => it.id === entry.id);
  const slot = entryItem ? slotOf(entryItem, rank) : null;
  if (!entryItem || !slot || slot.value < 1) return noSlot;

  const tracksSpells =
    entry.kind === 'prepared' &&
    !entry.flexible &&
    Array.from({ length: 10 }, (_, i) => slotOf(entryItem, i + 1)).some((x) =>
      x?.preparedIds.some(Boolean),
    );
  if (tracksSpells) {
    const index =
      slotIndex ?? slot.preparedIds.findIndex((id, i) => id === spell.id && !slot.expended[i]);
    if (index < 0 || slot.preparedIds[index] !== spell.id || slot.expended[index]) return noSlot;
    return done(rank, { actorItemsPatch: setSlotExpended(actor, entryItem, slot, index, true) });
  }
  if (rank > own && entry.kind === 'spontaneous' && !entry.flexible && !isSignature(spell)) {
    return refuse(
      t(
        `${spell.name} не коронное: усилить его до ${rank} круга нельзя`,
        `${spell.name} is not a signature spell and cannot be heightened to rank ${rank}`,
      ),
    );
  }
  return done(rank, { actorItemsPatch: patchSlot(actor, entryItem, slot, { value: slot.value - 1 }) });
}

function castItem(ctx: HudActionContext, itemId: string): TokenHudInteractionResult | null {
  const { actor, prepared, locale, t } = ctx;
  const item = actor.items.find((it) => it.id === itemId && isSpellConsumable(it));
  if (!item) return null;
  const name = publicNameOf(item, locale);
  if (actor.type === 'character' && sysOf(item).carryType !== 'held') {
    return refuse(t(`Сначала возьмите в руки: ${name}`, `Draw it first: ${name}`));
  }
  const isWand = sysOf(item).category === 'wand';
  let patch: ActorDocument['items'] | null;
  if (isWand) {
    // A wand is never used up: one cast per day
    const uses = usesOf(item);
    patch =
      uses.value > 0
        ? replaceItem(actor, itemId, { uses: { ...rec(sysOf(item).uses), value: uses.value - 1 } })
        : null;
  } else {
    patch = spendConsumable(actor, item);
  }
  if (!patch) {
    return refuse(
      isWand
        ? t(`Жезл уже использован сегодня: ${name}`, `The wand was already used today: ${name}`)
        : t(`Нечего использовать: ${name}`, `Nothing left to use: ${name}`),
    );
  }
  const spell = isUnidentifiedItem(item) ? null : consumableSpell(actor, item);
  if (spell) {
    const best = bestEntry(entriesOf(prepared, locale));
    return {
      actorItemsPatch: patch,
      chatCard: spellCard(
        ctx,
        spell,
        Math.max(consumableRank(item), baseRankOf(spell)),
        castStatistic(best),
        name,
      ),
    };
  }
  return {
    actorItemsPatch: patch,
    chatCard: {
      title: name,
      subtitle: `${t('Круг', 'Rank')} ${consumableRank(item)}`,
      content: isUnidentifiedItem(item) ? '' : descriptionOf(item),
      img: publicImgOf(item),
      actionCost: '2',
    },
  };
}

function castFromStaffItem(
  ctx: HudActionContext,
  staffId: string,
  spellId: string,
): TokenHudInteractionResult | null {
  const { actor, prepared, locale, t } = ctx;
  const staff = actor.items.find((it) => it.id === staffId && isStaff(it));
  const spell = actor.items.find(
    (it) => it.id === spellId && it.type === 'spell' && sysOf(it).entryId === staffId,
  );
  if (!staff || !spell) return null;
  const name = publicNameOf(staff, locale);
  if (actor.type === 'character' && sysOf(staff).carryType !== 'held') {
    return refuse(t(`Сначала возьмите в руки: ${name}`, `Draw it first: ${name}`));
  }
  const cantrip = isCantrip(spell);
  const rank = cantrip
    ? Math.max(baseRankOf(spell), calculateAutoHeightenedRank(levelOf(prepared)))
    : baseRankOf(spell);
  const charges = staffChargesOf(staff);
  if (!cantrip && charges.value < rank) {
    return refuse(
      t(
        `Не хватает зарядов посоха: нужно ${rank}, есть ${charges.value}`,
        `Not enough staff charges: ${rank} needed, ${charges.value} left`,
      ),
    );
  }
  const best = bestEntry(entriesOf(prepared, locale));
  return {
    actorItemsPatch: cantrip
      ? undefined
      : replaceItem(actor, staffId, { charges: { value: charges.value - rank, max: charges.max } }),
    chatCard: spellCard(ctx, spell, rank, castStatistic(best), name),
  };
}

/** Handles the Spells sidebar. Returns `undefined` when `actionId` belongs to another module. */
export function handleSpellAction(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  const { actor, prepared, locale, t } = ctx;
  const [verb, a = '', b = '', c = '', d] = actionId.split(':') as [string, ...string[]];
  const findSpell = (id: string): ItemDocument | undefined =>
    actor.items.find((it) => it.id === id && it.type === 'spell');

  switch (verb) {
    case 'card': {
      if (a === 'save') return rollCardSave(ctx, b);
      if (a !== 'spell-attack') return undefined;
      const entry = entriesOf(prepared, locale).find((e) => e.id === c);
      return entry ? rollSpellAttack(ctx, castStatistic(entry), num(b)) : null;
    }
    case 'cast': {
      const entry = entriesOf(prepared, locale).find((e) => e.id === a);
      const spell = findSpell(b);
      if (!entry || !spell || !entry.spells.some((sp) => sp.id === b)) return null;
      return castSpell(ctx, entry, spell, num(c, baseRankOf(spell)), d === undefined ? null : num(d));
    }
    // Ids stored in shortcuts before the sidebar knew spellcasting entries
    case 'cast-focus':
    case 'cast-spell': {
      const spell = findSpell(a);
      const entry = entriesOf(prepared, locale).find((e) => e.spells.some((sp) => sp.id === a));
      if (!spell || !entry) return null;
      return castSpell(ctx, entry, spell, num(b, baseRankOf(spell)), null);
    }
    case 'cast-item':
      return castItem(ctx, a);
    case 'cast-staff':
      return castFromStaffItem(ctx, a, b);
    case 'toggle-slot': {
      const entry = actor.items.find((it) => it.id === a && it.type === 'spellcastingEntry');
      const slot = entry ? slotOf(entry, num(b)) : null;
      const index = num(c, -1);
      if (!entry || !slot || index < 0 || index >= slot.max) return null;
      return { actorItemsPatch: setSlotExpended(actor, entry, slot, index, !slot.expended[index]) };
    }
    case 'adjust-slot': {
      const entry = actor.items.find((it) => it.id === a && it.type === 'spellcastingEntry');
      const slot = entry ? slotOf(entry, num(b)) : null;
      if (!entry || !slot) return null;
      const value = Math.max(0, Math.min(slot.max, slot.value + num(c)));
      return value === slot.value ? null : { actorItemsPatch: patchSlot(actor, entry, slot, { value }) };
    }
    case 'toggle-signature': {
      const spell = findSpell(a);
      if (!spell) return null;
      return { actorItemsPatch: replaceItem(actor, a, { signature: !isSignature(spell) }) };
    }
    case 'adjust-innate': {
      const spell = findSpell(a);
      const uses = spell ? innateUsesOf(spell) : null;
      if (!uses) return null;
      const value = Math.max(0, Math.min(uses.max, uses.value + num(b)));
      return value === uses.value
        ? null
        : { actorItemsPatch: replaceItem(actor, a, { uses: { value, max: uses.max } }) };
    }
    case 'adjust-staff':
    case 'prepare-staff': {
      const staff = actor.items.find((it) => it.id === a && isStaff(it));
      if (!staff) return null;
      const charges = staffChargesOf(staff);
      if (verb === 'prepare-staff' || charges.max === 0) {
        const max = highestSlotRank(actor);
        if (max < 1) {
          return refuse(t('Нет ячеек заклинаний, чтобы зарядить посох', 'No spell slots to charge the staff'));
        }
        return { actorItemsPatch: replaceItem(actor, a, { charges: { value: max, max } }) };
      }
      const value = Math.max(0, Math.min(charges.max, charges.value + num(b)));
      return value === charges.value
        ? null
        : { actorItemsPatch: replaceItem(actor, a, { charges: { value, max: charges.max } }) };
    }
    default:
      return undefined;
  }
}

/** Daily preparations: slots, innate uses, wands and staves are full again. */
export function restoreDailySpells(actor: ActorDocument): ActorDocument['items'] {
  const staffMax = highestSlotRank(actor);
  return actor.items.map((it) => {
    const s = sysOf(it);
    if (it.type === 'spellcastingEntry') {
      const slots = Object.fromEntries(
        Object.entries(rec(s.slots)).map(([key, raw]) => {
          const slot = rec(raw);
          const max = num(slot.max);
          return [key, { ...slot, value: max, expended: Array.from({ length: max }, () => false) }];
        }),
      );
      return replaceItem({ ...actor, items: [it] }, it.id, { slots })[0]!;
    }
    let patch: Raw | null = null;
    if (it.type === 'spell') {
      const uses = innateUsesOf(it);
      if (uses) patch = { uses: { value: uses.max, max: uses.max } };
    } else if (it.type === 'consumable' && s.category === 'wand') {
      patch = { uses: { ...rec(s.uses), value: usesOf(it).max } };
    } else if (isStaff(it) && staffMax > 0) {
      patch = { charges: { value: staffMax, max: staffMax } };
    }
    return patch ? replaceItem({ ...actor, items: [it] }, it.id, patch)[0]! : it;
  });
}
