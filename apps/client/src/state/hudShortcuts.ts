import { plainFormula, type ActorDocument, type HudShortcutSource } from '@delve/shared';
import type {
  TokenHudDrawerGroup,
  TokenHudDrawerItem,
  TokenHudDrawerVariantChip,
} from '@delve/sdk';
import { isHudShortcutSource, type DelveDragPayload } from './dragDrop';

export type { HudShortcutSource };

/**
 * Shortcuts of the Persistent HUD (`pf2e-hud` `persistent/shortcuts.ts`). A slot stores only a pointer to a
 * sidebar card; everything shown in it is read from the live HUD model, so it follows the actor.
 */
export const HUD_SHORTCUT_TABS = 3;
export const HUD_SHORTCUT_MIN = 10;
export const HUD_SHORTCUT_MAX = 36;

export type HudShortcutSlots = readonly (HudShortcutSource | null)[];
export type HudShortcutSets = Readonly<Record<string, HudShortcutSlots>>;

export interface HudShortcutMacro {
  readonly id: string;
  readonly name: string;
  readonly img?: string | null;
}

/** What one click does. `roll` is the payload of the sidebar's `trigger-item` event. */
export type HudShortcutRun =
  | { readonly type: 'action'; readonly actionId: string }
  | { readonly type: 'macro'; readonly macroId: string }
  | {
      readonly type: 'roll';
      readonly payload: {
        readonly item: TokenHudDrawerItem;
        readonly formulaOverride?: string;
        readonly rollDamage?: boolean;
        readonly rollCrit?: boolean;
        readonly variantLabel?: string;
      };
    };

export interface HudRadialOption {
  readonly id: string;
  readonly label: string;
  readonly selected?: boolean;
  readonly run: HudShortcutRun;
}

export interface HudRadialSection {
  readonly title: string;
  readonly options: readonly HudRadialOption[];
}

export type HudShortcutUse =
  HudShortcutRun | { readonly type: 'radial'; readonly sections: HudRadialSection[] };

export type HudShortcutReason = 'match' | 'macro' | 'uses' | 'expended' | 'available';
export type HudShortcutAlt = 'attack' | 'variants' | 'options' | 'edit';

export interface HudShortcutView {
  readonly slot: number;
  readonly source: HudShortcutSource;
  readonly item: TokenHudDrawerItem | null;
  readonly title: string;
  /** Replaces the subtitle of the card: the action a variant belongs to, chosen statistic and DC. */
  readonly subtitle?: string;
  readonly img: string | null;
  readonly corner: { readonly value: string; readonly kind: 'attack' | 'rank' } | null;
  readonly uses: { readonly value: number; readonly max?: number } | null;
  readonly checked: boolean | null;
  readonly inactive: boolean;
  readonly reason: HudShortcutReason | null;
  readonly use: HudShortcutUse | null;
  readonly altKind: HudShortcutAlt | null;
  readonly alt: HudShortcutUse | null;
}

const isAttack = (chip: TokenHudDrawerVariantChip): boolean => chip.tone === 'attack';

export interface HudShortcutLabels {
  readonly strike: string;
  readonly damage: string;
  readonly crit: string;
}

// --- Storage: actor flag, per user and per set, as in the module -------------------------------------

export function readHudShortcuts(actor: ActorDocument | null, userId: string): HudShortcutSets {
  const stored = actor?.flags.delve?.hudShortcuts as Record<string, unknown> | undefined;
  const own = stored?.[userId];
  if (typeof own !== 'object' || own === null) return {};
  return Object.fromEntries(
    Object.entries(own).flatMap(([tab, slots]) =>
      Array.isArray(slots)
        ? [[tab, slots.slice(0, HUD_SHORTCUT_MAX).map((s) => (isHudShortcutSource(s) ? s : null))]]
        : [],
    ),
  );
}

export function hudShortcutFlags(
  actor: ActorDocument,
  userId: string,
  sets: HudShortcutSets,
): ActorDocument['flags'] {
  const delve = (actor.flags.delve ?? {}) as Record<string, unknown>;
  const stored = (delve.hudShortcuts ?? {}) as Record<string, unknown>;
  return {
    ...actor.flags,
    delve: { ...delve, hudShortcuts: { ...stored, [userId]: sets } },
  };
}

// --- Slots -------------------------------------------------------------------------------------------

export function trimSlots(slots: HudShortcutSlots): HudShortcutSlots {
  let end = slots.length;
  while (end > 0 && !slots[end - 1]) end -= 1;
  return slots.slice(0, end);
}

export function putShortcut(
  slots: HudShortcutSlots,
  slot: number,
  source: HudShortcutSource | null,
): HudShortcutSlots {
  const next = Array.from({ length: Math.max(slots.length, slot + 1) }, (_, i) => slots[i] ?? null);
  next[slot] = source;
  return trimSlots(next);
}

export function swapShortcuts(slots: HudShortcutSlots, from: number, to: number): HudShortcutSlots {
  if (from === to || !slots[from]) return slots;
  return putShortcut(putShortcut(slots, to, slots[from]), from, slots[to] ?? null);
}

/** Slots in two rows. `setting` 0 = as many as fit, otherwise the number the user asked for if it fits. */
export function hudShortcutCount(
  setting: number,
  freeWidth: number,
  tile: number,
  reserve: number,
): number {
  const even = (n: number): number => Math.floor(n / 2) * 2;
  const fits = (width: number): number => Math.max(0, Math.floor(width / tile)) * 2;
  const wanted = setting > 0 ? setting : fits(freeWidth - reserve);
  const limit = Math.min(HUD_SHORTCUT_MAX, Math.max(HUD_SHORTCUT_MIN, fits(freeWidth)));
  return Math.max(HUD_SHORTCUT_MIN, Math.min(limit, even(wanted)));
}

export const drawerItemSource = (item: TokenHudDrawerItem): HudShortcutSource => ({
  type: 'item',
  ref: item.id,
  name: item.label,
  img: item.img ?? null,
});

/** One way to do an action, dragged by its own chip. Penalty steps are asked for on every use instead. */
export const drawerChipSource = (
  item: TokenHudDrawerItem,
  chip: TokenHudDrawerVariantChip,
): HudShortcutSource => ({
  ...drawerItemSource(item),
  variant: { id: chip.id, label: chip.label },
});

/** Chips that are actions of their own; the rest changes the weapon or repeats the attack. */
export const isDraggableChip = (
  item: TokenHudDrawerItem,
  chip: TokenHudDrawerVariantChip,
): boolean =>
  item.proficient !== false && Boolean(chip.actionId ?? chip.formula) && !isAttack(chip);

const allItems = (drawers: readonly TokenHudDrawerGroup[], id?: string): TokenHudDrawerItem[] =>
  drawers.filter((d) => !id || d.id === id).flatMap((d) => d.sections.flatMap((s) => [...s.items]));

/**
 * Card of an item that was dragged out of the sheet: the sheet knows only the item, and a slot has to do
 * the same as the card (penalty steps, ammunition, spell slots, target).
 */
export function cardOfItem(
  drawers: readonly TokenHudDrawerGroup[],
  itemId: string,
  strike: boolean,
): TokenHudDrawerItem | null {
  const cards = allItems(drawers).filter((it) => it.itemId === itemId);
  return cards.find((it) => (it.kind === 'strike') === strike) ?? null;
}

export function withHudCard<T extends DelveDragPayload | null>(
  payload: T,
  drawers: readonly TokenHudDrawerGroup[],
): T {
  if (!payload?.actorId || payload.hud) return payload;
  const itemId = payload.itemId ?? (payload.kind === 'Item' ? payload.id : '');
  // Toggles and blasts have no item that would tell their card
  const card =
    allItems(drawers).find((it) => it.id === payload.id) ??
    (itemId && cardOfItem(drawers, itemId, payload.actionKind === 'strike'));
  return card ? { ...payload, id: card.id, hud: drawerItemSource(card) } : payload;
}

const controlOf = (item: TokenHudDrawerItem, id: string) => item.controls?.find((c) => c.id === id);

/** NPC slots filled by the HUD: strikes, actions with a cost, consumables, spells (without rituals). */
export function generateFillShortcuts(
  drawers: readonly TokenHudDrawerGroup[],
  count: number,
): HudShortcutSource[] {
  const actions = allItems(drawers, 'actions');
  const picked = [
    ...actions.filter((it) => it.kind === 'strike'),
    ...actions.filter((it) => it.kind === 'action' && it.actionGlyph && it.actionGlyph !== 'P'),
    ...allItems(drawers, 'items').filter((it) => controlOf(it, 'use')),
    ...allItems(drawers, 'spells').filter((it) => it.kind === 'spell' && it.rank !== undefined),
  ];
  return picked.slice(0, count).map(drawerItemSource);
}

// --- Live view ---------------------------------------------------------------------------------------

const PREPARED_SLOT = /-s\d+$/;

/** The card itself; for a prepared spell any copy of it that is not spent yet. */
function findCard(
  items: readonly TokenHudDrawerItem[],
  ref: string,
): { item: TokenHudDrawerItem | null; copies: TokenHudDrawerItem[] } {
  const own = items.find((it) => it.id === ref) ?? null;
  if (!PREPARED_SLOT.test(ref)) return { item: own, copies: [] };
  const base = ref.replace(PREPARED_SLOT, '');
  const copies = items.filter(
    (it) => PREPARED_SLOT.test(it.id) && it.id.replace(PREPARED_SLOT, '') === base,
  );
  const ready = own && !own.inactive ? own : copies.find((it) => !it.inactive);
  return { item: ready ?? own ?? copies[0] ?? null, copies };
}

const action = (actionId: string): HudShortcutRun => ({ type: 'action', actionId });

function chipRun(item: TokenHudDrawerItem, chip: TokenHudDrawerVariantChip): HudShortcutRun {
  return chip.actionId
    ? action(chip.actionId)
    : { type: 'roll', payload: { item, formulaOverride: chip.formula, variantLabel: chip.label } };
}

const chipOption = (
  item: TokenHudDrawerItem,
  chip: TokenHudDrawerVariantChip,
): HudRadialOption => ({
  id: chip.id,
  label: chip.label,
  selected: chip.active,
  run: chipRun(item, chip),
});

const radial = (sections: HudRadialSection[]): HudShortcutUse | null => {
  const filled = sections.filter((s) => s.options.length > 0);
  return filled.length > 0 ? { type: 'radial', sections: filled } : null;
};

/** Left click on an attack: strikes with their multiple attack penalty, reload, or drawing the weapon. */
function attackUse(item: TokenHudDrawerItem, labels: HudShortcutLabels): HudShortcutUse | null {
  const rows = item.chipRows ?? [];
  const usage = rows.find((r) => r.id === 'usage')?.chips ?? [];
  const attacks: HudRadialOption[] = (item.mapButtons ?? []).map((b, i) => ({
    id: `map-${i}`,
    label: i === 0 ? `${labels.strike} ${b.label}` : b.label,
    run: b.actionId
      ? action(b.actionId)
      : { type: 'roll', payload: { item, formulaOverride: b.formula } },
  }));
  // A thrown spear, a rifle with a bayonet; for a blast these are all its attacks
  const others = rows
    .filter((r) => r.chips.some(isAttack))
    .map((r) => ({
      title: r.label ?? item.label,
      options: r.chips.filter(isAttack).map((c) => chipOption(item, c)),
    }));
  if (attacks.length > 0) {
    const reload = usage.filter((c) => c.id === 'reload' && !c.disabled);
    return radial([
      { title: item.label, options: [...attacks, ...reload.map((c) => chipOption(item, c))] },
      ...others,
    ]);
  }
  if (others.length > 0) return radial(others);
  const draw = usage.filter((c) => c.id.startsWith('carry-') && c.actionId);
  if (draw.length === 1) return chipRun(item, draw[0]!);
  return radial([{ title: item.label, options: draw.map((c) => chipOption(item, c)) }]);
}

/** Right click on an attack: damage, critical damage, damage type, grip and carrying. */
function attackAlt(item: TokenHudDrawerItem, labels: HudShortcutLabels): HudShortcutUse | null {
  const damage: HudRadialOption[] = item.damageFormula
    ? [
        {
          id: 'damage',
          label: `${labels.damage} ${plainFormula(item.damageFormula)}`,
          run: { type: 'roll', payload: { item, rollDamage: true } },
        },
        {
          id: 'crit',
          label: labels.crit,
          run: { type: 'roll', payload: { item, rollCrit: true } },
        },
      ]
    : [];
  return radial([
    { title: item.label, options: damage },
    ...(item.chipRows ?? []).map((row) => ({
      title: row.label ?? '',
      options: row.chips
        .filter((c) => !isAttack(c) && c.id !== 'reload' && !c.disabled)
        .map((c) => chipOption(item, c)),
    })),
  ]);
}

function cardUse(item: TokenHudDrawerItem, labels: HudShortcutLabels): HudShortcutUse | null {
  if (item.proficient === false) return null;
  if (item.kind === 'strike') return attackUse(item, labels);
  const chips = item.variantChips ?? [];
  if (chips.length > 0 && (item.chooseVariant || chips.some(isAttack))) {
    return radial([{ title: item.label, options: chips.map((c) => chipOption(item, c)) }]);
  }
  // Spells, consumables and actions act through their main button ("Cast", "Draw", "Use")
  const main = controlOf(item, 'cast') ?? controlOf(item, 'draw') ?? controlOf(item, 'use');
  if (main) return main.disabled ? null : action(main.actionId);
  return item.actionId ? action(item.actionId) : { type: 'roll', payload: { item } };
}

function cardAlt(
  item: TokenHudDrawerItem,
  labels: HudShortcutLabels,
): { kind: HudShortcutAlt; use: HudShortcutUse } | null {
  const made = (kind: HudShortcutAlt, use: HudShortcutUse | null) => (use ? { kind, use } : null);
  if (item.kind === 'strike') return made('attack', attackAlt(item, labels));
  const select = item.kind === 'toggle' ? item.selects?.[0] : undefined;
  if (select) {
    return made(
      'options',
      radial([
        {
          title: item.label,
          options: select.options.map((o) => ({
            id: o.value,
            label: o.label,
            selected: o.value === select.selected,
            run: action(select.actionPrefix + o.value),
          })),
        },
      ]),
    );
  }
  if (item.variantChips?.length && item.proficient !== false) {
    // "Action Variants": another statistic, DC or penalty
    if (item.alternateActionId) return made('variants', action(item.alternateActionId));
    return made(
      'variants',
      radial([{ title: item.label, options: item.variantChips.map((c) => chipOption(item, c)) }]),
    );
  }
  if (item.alternateActionId && item.proficient !== false) {
    return made('variants', action(item.alternateActionId));
  }
  const edit = controlOf(item, 'edit');
  return edit ? { kind: 'edit', use: action(edit.actionId) } : null;
}

const signed = (n: number): string => (n < 0 ? `\u2212${-n}` : `+${n}`);

/** Slot of a single variant, or of an action with chosen statistic and DC. */
function specialUse(
  item: TokenHudDrawerItem,
  { variant, override }: HudShortcutSource,
): { use: HudShortcutUse | null; alt: ReturnType<typeof cardAlt>; title?: string } | null {
  if (item.proficient === false) return { use: null, alt: null };
  if (override) {
    const { actionId, map } = override;
    const use = map
      ? radial([
          {
            title: item.label,
            options: map.map((penalty, i) => ({
              id: `map-${i}`,
              label: i === 0 ? item.label : signed(penalty),
              run: action(`${actionId}&map=${i}`),
            })),
          },
        ])
      : action(actionId);
    return { use, alt: null };
  }
  if (!variant) return null;
  const chip = [
    ...(item.variantChips ?? []),
    ...(item.chipRows ?? []).flatMap((r) => r.chips),
  ].find((c) => c.id === variant.id);
  if (!chip) return { use: null, alt: null };
  return {
    use: chip.disabled ? null : chipRun(item, chip),
    alt: chip.alternateActionId ? { kind: 'variants', use: action(chip.alternateActionId) } : null,
    title: chip.label,
  };
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

function usesOf(
  item: TokenHudDrawerItem,
  copies: readonly TokenHudDrawerItem[],
): HudShortcutView['uses'] {
  if (copies.length > 0) {
    return { value: copies.filter((it) => !it.inactive).length, max: copies.length };
  }
  const counter =
    item.counters?.find((c) => ['ammo', 'uses', 'slots', 'frequency', 'value'].includes(c.id)) ??
    item.counters?.find((c) => c.id === 'quantity' && c.value !== 1);
  if (counter) return { value: counter.value, max: counter.max };
  return item.uses ?? null;
}

export function resolveShortcut(
  slot: number,
  source: HudShortcutSource,
  drawers: readonly TokenHudDrawerGroup[],
  macros: readonly HudShortcutMacro[],
  labels: HudShortcutLabels,
): HudShortcutView {
  const customImg = source.custom?.img ?? null;
  const empty = {
    slot,
    source,
    item: null,
    corner: null,
    uses: null,
    checked: null,
    altKind: null,
    alt: null,
  } as const;

  if (source.type === 'macro') {
    const macro = macros.find((m) => m.id === source.ref);
    return {
      ...empty,
      title: source.custom?.name ?? macro?.name ?? source.name,
      img: customImg ?? macro?.img ?? source.img ?? null,
      inactive: !macro,
      reason: macro ? null : 'macro',
      use: macro ? { type: 'macro', macroId: macro.id } : null,
    };
  }

  const { item, copies } = findCard(allItems(drawers), source.ref);
  if (!item) {
    return {
      ...empty,
      title: source.custom?.name ?? source.name,
      img: customImg ?? source.img ?? null,
      inactive: true,
      reason: 'match',
      use: null,
    };
  }
  const uses = usesOf(item, copies);
  const special = specialUse(item, source);
  const use = special ? special.use : cardUse(item, labels);
  const alt = special ? special.alt : cardAlt(item, labels);
  const rank = item.kind === 'spell' && item.rank ? ROMAN[item.rank] : undefined;
  const attack =
    item.kind === 'strike'
      ? (item.mapButtons?.[0]?.label ??
        item.chipRows?.flatMap((r) => r.chips).find(isAttack)?.label)
      : undefined;
  let reason: HudShortcutReason | null = null;
  if (!use) reason = copies.length > 0 ? 'expended' : uses?.value === 0 ? 'uses' : 'available';
  return {
    slot,
    source,
    item,
    title: source.custom?.name ?? special?.title ?? (rank ? `${rank} - ${item.label}` : item.label),
    ...(special ? { subtitle: source.override?.note ?? item.label } : {}),
    img: customImg ?? item.img ?? null,
    corner: attack
      ? { value: attack, kind: 'attack' }
      : rank
        ? { value: rank, kind: 'rank' }
        : null,
    uses,
    checked: item.kind === 'toggle' ? item.toggleActive === true : null,
    inactive: false,
    reason,
    use,
    altKind: alt?.kind ?? null,
    alt: alt?.use ?? null,
  };
}
