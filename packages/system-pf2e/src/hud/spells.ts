import type { ActorDocument, ItemDocument } from '@delve/shared';
import type {
  TokenHudDrawerGroup,
  TokenHudDrawerItem,
  TokenHudDrawerSection,
  TokenHudInteractionResult,
  TokenHudItemControl,
  TokenHudItemCounter,
} from '@delve/sdk';
import { SAVE_LABELS, type SaveType } from '../constants/index.js';
import { describeDamage } from '../damage/describe.js';
import { resolvePf2eIcon } from '../icons/index.js';
import {
  calculateAutoHeightenedRank,
  isCantripSpell as isCantrip,
  isFocusSpell,
  loadSpell,
  spellBaseRank as baseRankOf,
  type LoadedSpell,
} from '../magic/index.js';
import { formatCheckFormula, formatSignedModifier } from '../rules/modifiers/index.js';
import {
  autoRankOf,
  collectionOf,
  consumableRank,
  consumableSpell,
  focusPoolOf,
  highestSlotRank,
  countsUses,
  innateUsesOf,
  isRitualSpell as isRitual,
  isSignatureSpell as isSignature,
  isSpellConsumable,
  isStaff,
  knownRankOf,
  levelOf,
  patchSlot,
  RITUALS_ID,
  setSlotExpended,
  slotOf,
  spellEntriesOf,
  staffChargesOf,
  statisticForItem,
  type ActiveSpell,
  type SpellEntryView,
  type SpellGroup,
} from '../spells/index.js';
import { spendConsumable, usesOf } from './items.js';
import {
  cloneActorSystem,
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
  changeSpellVariant,
  rollCardSave,
  rollCounteract,
  rollSpellAttack,
  spellCard,
  spellDamageButton,
  spellTemplate,
  type CastStatistic,
} from './spellCards.js';

/** Spells sidebar, matching `reonZ/pf2e-hud` `src/hud/sidebar/spells/**` and `templates/sidebar/spells.hbs`. */

const castStatistic = (entry: SpellEntryView | null): CastStatistic => ({
  entryId: entry?.id ?? '',
  dc: entry?.dc ?? null,
  attack: entry?.attack ?? null,
  attackReport: entry?.attackReport,
  counteract: entry?.counteract,
});

/** The damage button of a spell in the sidebar. */
function damageOf(
  spell: ItemDocument,
  loaded: LoadedSpell,
  entryId: string,
  locale: HudLocale,
): Pick<TokenHudDrawerItem, 'damageFormula' | 'damageType' | 'damageRef' | 'damageText'> {
  const { damageKinds: _, ...button } = spellDamageButton(spell, loaded, entryId);
  return button.damageFormula
    ? { ...button, damageText: describeDamage(button.damageFormula, locale) }
    : {};
}

const castTimeOf = (spell: ItemDocument): string => text(sysOf(spell).time) || '2';

function defenseText(spell: ItemDocument, dc: number | null, locale: HudLocale): string {
  if (dc === null) return '';
  const save = sysOf(spell).defenseSave as SaveType | null | undefined;
  const label = save && SAVE_LABELS[save] ? ` ${SAVE_LABELS[save][locale]}` : '';
  return `${locale === 'ru' ? 'КС' : 'DC'} ${dc}${label}`;
}

export { staffChargesOf };

export function buildSpellsDrawer(prepared: ActorDocument, locale: HudLocale): TokenHudDrawerGroup {
  const ru = locale === 'ru';
  const t = (r: string, e: string): string => (ru ? r : e);
  const level = levelOf(prepared);
  const autoRank = calculateAutoHeightenedRank(level);
  const focus = focusPoolOf(prepared);
  const entries = spellEntriesOf(prepared, locale);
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
    const h = loadSpell(spell, { rank, actorLevel: level });
    const spent = input.spent === true;
    return {
      id: `spell-${spell.id}-${input.entryId}-${rank}${input.suffix ?? ''}`,
      label: spell.name,
      subtitle:
        [
          defenseText(spell, dc, locale),
          attack !== null && traits.includes('attack') ? formatSignedModifier(attack) : '',
          input.showEntry ? input.entryName : '',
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
      chatActionId: `item-to-chat:${spell.id}:${rank}`,
      formula:
        attack !== null && traits.includes('attack') ? formatCheckFormula(attack) : undefined,
      ...damageOf(spell, h, input.entryId, locale),
      traits,
      description: descriptionOf(spell),
      template: spellTemplate(h, locale),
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
    const cast = (rank: number, { spell }: ActiveSpell, slot?: number): string =>
      `cast:${entry.id}:${spell.id}:${rank}${slot === undefined ? '' : `:${slot}`}`;
    const collection = collectionOf(prepared, entry);
    const slotted = entry.kind === 'prepared' && !entry.flexible;

    const controlsOf = (
      group: SpellGroup,
      it: ActiveSpell,
      index: number,
    ): TokenHudItemControl[] => {
      if (group.id === 'cantrips') return [];
      if (slotted && group.uses?.value === null) {
        return [
          {
            id: 'expend',
            label: it.expended ? t('Восстановить', 'Restore') : t('Потратить', 'Expend'),
            icon: it.expended ? 'plus' : 'minus',
            actionId: `toggle-slot:${entry.id}:${group.rank}:${index}`,
          },
        ];
      }
      return entry.kind === 'spontaneous'
        ? [
            {
              id: 'signature',
              label: t('Коронное заклинание', 'Signature spell'),
              icon: 'sparkles',
              actionId: `toggle-signature:${it.spell.id}`,
              active: it.signature,
            },
          ]
        : [];
    };
    const countersOf = (group: SpellGroup, { spell, uses }: ActiveSpell): TokenHudItemCounter[] => {
      if (uses) {
        return [
          {
            id: 'uses',
            label: t('Использования', 'Uses'),
            ...uses,
            decActionId: `adjust-innate:${spell.id}:-1`,
            incActionId: `adjust-innate:${spell.id}:1`,
          },
        ];
      }
      const { value = null, max = 0 } = group.uses ?? {};
      return value !== null && max > 0 && group.id !== 'focus'
        ? [
            {
              id: 'slots',
              label: t('Ячейки', 'Slots'),
              value,
              max,
              decActionId: `adjust-slot:${entry.id}:${group.rank}:-1`,
              incActionId: `adjust-slot:${entry.id}:${group.rank}:1`,
            },
          ]
        : [];
    };

    for (const group of collection.groups) {
      const { id, rank, uses, active } = group;
      const section = id === 'focus' ? FOCUS_GROUP : entry.kind === 'ritual' ? RITUAL_GROUP : rank;
      if (uses && uses.max > 0 && typeof id === 'number') {
        const left =
          uses.value ?? active.length - active.filter((it) => it?.expended === true).length;
        badges.set(rank, [...(badges.get(rank) ?? []), `${left}/${uses.max}`]);
      }
      active.forEach((it, index) => {
        if (!it) return;
        const inSlot = slotted && uses?.value === null && id !== 'cantrips';
        const counters = countersOf(group, it);
        add(
          isRitual(it.spell) ? RITUAL_GROUP : section,
          card({
            ...base,
            spell: it.spell,
            rank: it.castRank,
            suffix: inSlot ? `-s${index}` : undefined,
            castId: cast(
              id === 'cantrips' || id === 'focus' ? it.castRank : rank,
              it,
              inSlot ? index : undefined,
            ),
            spent: it.expended,
            controls: controlsOf(group, it, index),
            counters: counters.length > 0 ? counters : undefined,
          }),
        );
      });
    }
  }

  // Staves, scrolls and wands use the statistics of the best spellcasting entry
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
      const best = statisticForItem(entries, spell, staff);
      const cantrip = isCantrip(spell);
      const rank = knownRankOf(spell, autoRank);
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
    const best = statisticForItem(entries, spell, item);
    const mustDraw = needsHand(item);
    const spent = usesOf(item).value < 1;
    const h = spell ? loadSpell(spell, { rank, actorLevel: level }) : null;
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
      chatActionId: `item-to-chat:${item.id}`,
      ...(spell && h ? damageOf(spell, h, best?.id ?? '', locale) : {}),
      traits: isUnidentifiedItem(item) ? undefined : traitsOf(spell ?? item),
      description: isUnidentifiedItem(item) ? undefined : descriptionOf(spell ?? item),
      template: h ? spellTemplate(h, locale) : undefined,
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
        focus.max > 0
          ? { ...focus, decActionId: 'dec-focus', incActionId: 'inc-focus' }
          : undefined,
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
/** Rank a spell is ready at: the lowest one it is prepared at and not yet cast from. */
function readyRank(entry: SpellEntryView, spell: ItemDocument, level: number): number {
  const own = knownRankOf(spell, autoRankOf(entry.item, level));
  if (!entry.item || entry.kind !== 'prepared') return own;
  for (let rank = own; rank <= 10; rank++) {
    const slot = slotOf(entry.item, rank);
    if (slot?.preparedIds.some((id, i) => id === spell.id && !slot.expended[i])) return rank;
  }
  return own;
}

function castSpell(
  ctx: HudActionContext,
  entry: SpellEntryView,
  spell: ItemDocument,
  requestedRank: number,
  slotIndex: number | null,
): TokenHudInteractionResult {
  const { actor, t } = ctx;
  const own = baseRankOf(spell);
  const known = knownRankOf(spell, autoRankOf(entry.item, levelOf(ctx.prepared)));
  const source = entry.item ? entry.name : '';
  const done = (
    rank: number,
    patch: Partial<TokenHudInteractionResult> = {},
  ): TokenHudInteractionResult => ({
    ...patch,
    chatCard: spellCard(ctx, { spell, rank, stats: castStatistic(entry), source }),
  });

  if (entry.kind === 'ritual' || isRitual(spell)) return done(own);
  if (isCantrip(spell)) return done(known);

  if (entry.kind === 'focus' || isFocusSpell(spell)) {
    const pool = focusPoolOf(ctx.prepared);
    if (pool.value < 1) {
      return refuse(
        t(
          `Нет очков фокуса: ${spell.name} не сотворено`,
          `No Focus Points left: ${spell.name} was not cast`,
        ),
      );
    }
    const sys = cloneActorSystem(actor);
    const attrs = rec(sys.attributes);
    sys.attributes = {
      ...attrs,
      focusPoints: { ...rec(attrs.focusPoints), value: pool.value - 1 },
    };
    return done(known, { actorSystemPatch: sys });
  }

  if (entry.kind === 'innate' || entry.kind === 'free') {
    const uses = countsUses(entry) ? innateUsesOf(spell) : null;
    if (!uses) return done(known);
    if (uses.value < 1) {
      return refuse(t(`Использования исчерпаны: ${spell.name}`, `No uses left: ${spell.name}`));
    }
    return done(known, {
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
  if (!entryItem || !slot) return noSlot;

  // A creature may have only the number of its slots: nobody prepared its spells
  const tracksSpells =
    entry.kind === 'prepared' &&
    !entry.flexible &&
    (actor.type === 'character' ||
      Array.from({ length: 10 }, (_, i) => slotOf(entryItem, i + 1)).some((x) =>
        x?.preparedIds.some(Boolean),
      ));
  if (tracksSpells) {
    const holds = (i: number): boolean => slot.preparedIds[i] === spell.id;
    const index =
      slotIndex !== null && holds(slotIndex)
        ? slotIndex
        : slot.preparedIds.findIndex((_, i) => holds(i) && !slot.expended[i]);
    if (index < 0 && !slot.preparedIds.includes(spell.id)) {
      return refuse(
        t(
          `${spell.name} не подготовлено в ячейке ${rank} круга`,
          `${spell.name} is not prepared in a rank ${rank} slot`,
        ),
      );
    }
    if (index < 0 || slot.expended[index]) {
      return refuse(
        t(
          `Ячейка с заклинанием «${spell.name}» уже потрачена`,
          `The slot with ${spell.name} is already expended`,
        ),
      );
    }
    return done(rank, { actorItemsPatch: setSlotExpended(actor, entryItem, slot, index, true) });
  }
  if (slot.value < 1) return noSlot;
  if (rank !== known && entry.kind === 'spontaneous' && !isSignature(spell)) {
    return refuse(
      t(
        `${spell.name} не коронное: усилить его до ${rank} круга нельзя`,
        `${spell.name} is not a signature spell and cannot be heightened to rank ${rank}`,
      ),
    );
  }
  return done(rank, {
    actorItemsPatch: patchSlot(actor, entryItem, slot, { value: slot.value - 1 }),
  });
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
    const best = statisticForItem(spellEntriesOf(prepared, locale), spell, item);
    const isGone = !patch.some((it) => it.id === itemId);
    return {
      // The spell written on a scroll goes away with it
      actorItemsPatch: isGone ? patch.filter((it) => sysOf(it).entryId !== itemId) : patch,
      chatCard: spellCard(ctx, {
        spell,
        rank: Math.max(consumableRank(item), baseRankOf(spell)),
        stats: castStatistic(best),
        source: name,
      }),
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
  const rank = knownRankOf(spell, autoRankOf(null, levelOf(prepared)));
  const charges = staffChargesOf(staff);
  if (!cantrip && charges.value < rank) {
    return refuse(
      t(
        `Не хватает зарядов посоха: нужно ${rank}, есть ${charges.value}`,
        `Not enough staff charges: ${rank} needed, ${charges.value} left`,
      ),
    );
  }
  const best = statisticForItem(spellEntriesOf(prepared, locale), spell, staff);
  return {
    actorItemsPatch: cantrip
      ? undefined
      : replaceItem(actor, staffId, { charges: { value: charges.value - rank, max: charges.max } }),
    chatCard: spellCard(ctx, { spell, rank, stats: castStatistic(best), source: name }),
  };
}

/** The card of a spell without casting it. A spell of a scroll, wand or staff uses the best spellcasting. */
export function showSpell(
  ctx: HudActionContext,
  spell: ItemDocument,
  rank?: number,
): TokenHudInteractionResult {
  const entries = spellEntriesOf(ctx.prepared, ctx.locale);
  const own = entries.find((e) => e.spells.some((sp) => sp.id === spell.id));
  const holder = own ? null : ctx.prepared.items.find((it) => it.id === text(sysOf(spell).entryId));
  return {
    chatCard: spellCard(ctx, {
      spell,
      rank: rank ?? knownRankOf(spell, autoRankOf(own?.item ?? null, levelOf(ctx.prepared))),
      stats: castStatistic(own ?? statisticForItem(entries, spell, holder ?? undefined)),
      source: own ? (own.item?.name ?? '') : holder ? publicNameOf(holder, ctx.locale) : '',
    }),
  };
}

/** Handles the Spells sidebar. Returns `undefined` when `actionId` belongs to another module. */
export function handleSpellAction(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  const { actor, prepared, locale, t } = ctx;
  const [verb, a = '', b = '', c = '', d, e = ''] = actionId.split(':') as [string, ...string[]];
  const findSpell = (id: string): ItemDocument | undefined =>
    actor.items.find((it) => it.id === id && it.type === 'spell');

  switch (verb) {
    case 'card': {
      if (a === 'save') return rollCardSave(ctx, b);
      const statOf = (id: string | undefined): CastStatistic =>
        castStatistic(spellEntriesOf(prepared, locale).find((entry) => entry.id === id) ?? null);
      if (a === 'spell-attack') return rollSpellAttack(ctx, statOf(c), num(b), num(d, 1));
      if (a === 'counteract') return rollCounteract(ctx, statOf(b), num(c, 1));
      if (a !== 'spell-variant') return undefined;
      return changeSpellVariant(ctx, {
        spellId: b,
        rank: num(c, 1),
        stats: statOf(d),
        variantId: e || null,
      });
    }
    case 'cast': {
      const spell = findSpell(b);
      const id = spell && isRitual(spell) ? RITUALS_ID : a;
      const entry = spellEntriesOf(prepared, locale).find((e) => e.id === id);
      if (!entry || !spell || !entry.spells.some((sp) => sp.id === b)) return null;
      const rank = num(c, readyRank(entry, spell, levelOf(prepared)));
      return castSpell(ctx, entry, spell, rank, d === undefined ? null : num(d));
    }
    // Ids stored in shortcuts before the sidebar knew spellcasting entries
    case 'cast-focus':
    case 'cast-spell': {
      const spell = findSpell(a);
      const entry = spellEntriesOf(prepared, locale).find((e) =>
        e.spells.some((sp) => sp.id === a),
      );
      if (!spell || !entry) return null;
      return castSpell(ctx, entry, spell, num(b, readyRank(entry, spell, levelOf(prepared))), null);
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
      return value === slot.value
        ? null
        : { actorItemsPatch: patchSlot(actor, entry, slot, { value }) };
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
          return refuse(
            t('Нет ячеек заклинаний, чтобы зарядить посох', 'No spell slots to charge the staff'),
          );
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
  const innateEntries = new Set(
    actor.items
      .filter((it) => it.type === 'spellcastingEntry' && sysOf(it).preparedType === 'innate')
      .map((it) => it.id),
  );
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
      const uses = innateEntries.has(text(s.entryId)) ? innateUsesOf(it) : null;
      if (uses) patch = { uses: { value: uses.max, max: uses.max } };
    } else if (it.type === 'consumable' && s.category === 'wand') {
      patch = { uses: { ...rec(s.uses), value: usesOf(it).max } };
    } else if (isStaff(it) && staffMax > 0) {
      patch = { charges: { value: staffMax, max: staffMax } };
    }
    return patch ? replaceItem({ ...actor, items: [it] }, it.id, patch)[0]! : it;
  });
}
