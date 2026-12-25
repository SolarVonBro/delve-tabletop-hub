import type { ActorDocument, ItemDocument, RollDamageRef } from '@delve/shared';
import type { TokenHudInteractionResult, TokenHudViewerContext } from '@delve/sdk';
import type { CharacterDerivedData, NpcDerivedData } from '../actors/index.js';
import { DAMAGE_TYPE_LABELS, slugifyPf2e, type DamageType } from '../constants/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import type { RollOptionToggleEntry } from '../rules/elements/index.js';
import { createPf2eItem } from '../schemas/index.js';
import { foundryActionIcon, type Pf2eActionGlyph } from './skillActionsCatalog.js';

export type HudLocale = 'ru' | 'en';
export type Raw = Record<string, unknown>;

/** Reads an unknown value as a plain record (never null / array). */
export function rec(value: unknown): Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};
}

export function num(value: unknown, fallback = 0): number {
  const n =
    typeof value === 'number' ? value : typeof value === 'string' && value ? Number(value) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

export function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function sysOf(item: ItemDocument): Raw {
  return rec(item.system);
}

/** Item traits stored either as `{ value: string[] }` or as a flat array. */
export function traitsOf(item: ItemDocument): string[] {
  const raw = sysOf(item).traits;
  const list = Array.isArray(raw) ? raw : rec(raw).value;
  return Array.isArray(list) ? list.map(String) : [];
}

/**
 * Damage type of a spell or consumable. An item with the healing trait and no type of its own only heals:
 * its roll has the healing button alone. Heal keeps `vitality`, since it also harms the undead.
 */
export function damageTypeOf(item: ItemDocument): string | undefined {
  const damage = rec(sysOf(item).damage);
  const first = item.type === 'spell' ? rec(Object.values(damage)[0]) : damage;
  const type = text(first.type);
  if (damage.kind === 'healing') return 'healing';
  const heals = traitsOf(item).includes('healing');
  if (heals && (!type || type === 'untyped')) return 'healing';
  return type || undefined;
}

export function descriptionOf(item: ItemDocument): string {
  const raw = sysOf(item).description;
  return typeof raw === 'string' ? raw : text(rec(raw).value);
}

/** Deep clone of the actor system without prepared (derived) data: the base of every system patch. */
export function cloneActorSystem(actor: ActorDocument): Raw {
  const sys = JSON.parse(JSON.stringify(actor.system ?? {})) as Raw;
  delete sys.derived;
  return sys;
}

/**
 * Returns a copy of `item` with `patch` merged into its source system.
 * Prepared data is dropped, so that it is never written back into the document.
 */
export function withItemSystem(item: ItemDocument, patch: Raw): ItemDocument {
  const system = JSON.parse(JSON.stringify(item.system ?? {})) as Raw;
  delete system.derived;
  return { ...item, system: { ...system, ...patch } };
}

export function replaceItem(
  actor: ActorDocument,
  itemId: string,
  patch: Raw,
): ActorDocument['items'] {
  return actor.items.map((it) => (it.id === itemId ? withItemSystem(it, patch) : it));
}

/** What an action has changed, as a result of the HUD; `null` = nothing. */
export function patchOf(
  before: ActorDocument,
  after: ActorDocument,
): TokenHudInteractionResult | null {
  const items = after.items !== before.items && after.items.some((it, i) => it !== before.items[i]);
  const fewer = after.items.length !== before.items.length;
  const system = after.system !== before.system;
  return items || fewer || system
    ? {
        ...(items || fewer ? { actorItemsPatch: after.items } : {}),
        ...(system ? { actorSystemPatch: after.system } : {}),
      }
    : null;
}

export function parseActionGlyph(raw: unknown): Pf2eActionGlyph {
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

export { foundryActionIcon, type Pf2eActionGlyph };

export interface HudActionContext {
  /** Actor as it was given: its items are the base of every patch. */
  readonly actor: ActorDocument;
  /** The same actor with derived data. */
  readonly prepared: ActorDocument;
  readonly locale: HudLocale;
  readonly viewer: TokenHudViewerContext;
  readonly t: (ru: string, en: string) => string;
}

export function refuse(message: string): TokenHudInteractionResult {
  return { refused: true, message };
}

export function slugOf(item: ItemDocument): string {
  return text(sysOf(item).slug) || slugifyPf2e(item.name);
}

export function hasFeat(actor: ActorDocument, slugs: readonly string[]): boolean {
  return actor.items.some((it) => it.type === 'feat' && slugs.includes(slugOf(it)));
}

/** Physical items carry `identified`; the sheet toggles `unidentified`. Either one hides the item. */
export function isUnidentifiedItem(item: ItemDocument): boolean {
  const s = sysOf(item);
  return s.unidentified === true || s.identified === false;
}

/**
 * Name shown to everybody. As in Foundry, an unidentified item carries its generic name for the GM
 * too, so that a roll or a chat card made from the HUD never reveals it.
 */
export function publicNameOf(item: ItemDocument, locale: HudLocale): string {
  if (!isUnidentifiedItem(item)) return item.name;
  return locale === 'ru' ? 'Неопознанный предмет' : 'Unidentified item';
}

const UNIDENTIFIED_ICONS: Record<string, string> = {
  weapon: 'weapon.webp',
  armor: 'armor.webp',
  shield: 'shields.webp',
  consumable: 'other-consumables.webp',
};

export function publicImgOf(item: ItemDocument): string {
  return isUnidentifiedItem(item)
    ? resolvePf2eIcon(
        `unidentified_item_icons/${UNIDENTIFIED_ICONS[item.type] ?? 'adventuring_gear.webp'}`,
        item.type,
      )
    : resolvePf2eIcon(item.img, item.type);
}

/** Creates the marker effect used for stances and Follow the Expert. */
export function createMarkerEffect(input: {
  readonly name: string;
  readonly slug: string;
  readonly img: string;
  readonly description: string;
  readonly rollOption: string;
}): ItemDocument {
  return createPf2eItem(
    'effect',
    input.name,
    {
      slug: input.slug,
      description: input.description,
      rules: [{ key: 'RollOption', domain: 'all', option: input.rollOption }],
    },
    { img: input.img },
  );
}

export const damageTypeLabel = (type: string, locale: HudLocale): string =>
  DAMAGE_TYPE_LABELS[type as DamageType]?.[locale] ?? type;

export const PHYSICAL_TYPES: readonly DamageType[] = ['bludgeoning', 'piercing', 'slashing'];

export function togglesOf(prepared: ActorDocument): readonly RollOptionToggleEntry[] {
  const d = prepared.system.derived as Partial<CharacterDerivedData & NpcDerivedData> | undefined;
  const seen = new Set<string>();
  return (d?.synthetics?.rollOptionToggles ?? []).filter((entry) => {
    if (!entry.toggleable || !entry.option || seen.has(entry.option)) return false;
    seen.add(entry.option);
    return true;
  });
}

const DEFAULT_WEAPON_MODE = {
  versatile: null,
  modular: null,
} as const;
const weaponMode = (actor: ActorDocument, itemId: string): Raw => ({
  ...DEFAULT_WEAPON_MODE,
  ...rec(rec(actor.system.weaponModes)[itemId]),
});

export function patchWeaponMode(actor: ActorDocument, itemId: string, patch: Raw): Raw {
  const sys = cloneActorSystem(actor);
  sys.weaponModes = {
    ...rec(sys.weaponModes),
    [itemId]: { ...weaponMode(actor, itemId), ...patch },
  };
  return sys;
}

export const critRuleOf = (viewer: TokenHudViewerContext): 'doubledamage' | 'doubledice' =>
  viewer.getSetting?.('critRule') === 'doubledice' ? 'doubledice' : 'doubledamage';

/** Result a damage button stands for. */
export const outcomeOf = (detail: string | undefined): NonNullable<RollDamageRef['outcome']> =>
  detail === 'crit' ? 'criticalSuccess' : 'success';

/** "Damage Roll: Longsword". */
export const damageTitle = (name: string, locale: HudLocale): string =>
  `${locale === 'ru' ? 'Бросок урона' : 'Damage Roll'}: ${name}`;

/** A damage roll the system counts itself, against the target and with its dialog. */
export const damageRoll = (
  label: string,
  damageRef: RollDamageRef,
  extra: { readonly img?: string; readonly formula?: string } = {},
): NonNullable<TokenHudInteractionResult['rollRequest']> => ({
  label,
  // Rolled as it is when the system cannot find what deals the damage any more
  formula: extra.formula || '0',
  kind: 'damage',
  damageRef,
  img: extra.img,
});
