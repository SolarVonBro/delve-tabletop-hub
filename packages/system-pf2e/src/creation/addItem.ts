import type { ActorItemAnswer, ActorItemsChange } from '@delve/sdk';
import { generateId, type ActorDocument, type ItemDocument } from '@delve/shared';
import type { CharacterDerivedData } from '../actors/index.js';
import { Pf2eBilingualCompendium, type Pf2eCompendiumEntry } from '../compendium/index.js';
import {
  FEATURE_CATEGORIES,
  PHYSICAL_ITEM_TYPES,
  slugifyLoreSkill,
  slugifyPf2e,
} from '../constants/index.js';
import { readPersistentDamage } from '../combat/persistence.js';
import {
  PERSISTENT_PANEL,
  newPersistentDamage,
  type PersistentDamageEntry,
} from '../combat/persistentDamage.js';
import { CONDITION_CATALOG, normalizeConditionSlug } from '../conditions/index.js';
import { isItemOf, newResourceItem, specialResources } from '../crafting/resources.js';
import {
  CHOICE_PROMPT,
  NONE_LABEL,
  activeStageOf,
  statusOf,
  actorOptions,
  adjustedName,
  buildEffectItems,
  camel,
  choiceRefs,
  choicesFromHits,
  flagOf,
  freshAffliction,
  grantLinks,
  granterLink,
  inflateChoices,
  injectReferences,
  isItemRef,
  itemOptions,
  itemQueryOf,
  itemSlugOf,
  parentOptions,
  pf2eEffectLibrary,
  isOwnClassFeature,
  locationOf,
  planRemoval,
  ruleTextOf,
  sourceIdOf,
  type ChoiceContext,
  type EffectChoice,
  type EffectChoiceRequest,
  type GrantLink,
} from '../effects/index.js';
import {
  FEAT_GROUP_LABELS,
  NO_FEAT_SETTINGS,
  placeFeat,
  readFeatTarget,
  type FeatSettings,
  type FeatTarget,
} from '../feats/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { evaluatePredicate, type RawPredicate } from '../rules/modifiers/index.js';
import {
  addCoins,
  ammoKindsOf,
  bySort,
  carryPatch,
  coinsOfItem,
  findStack,
  isCoinItem,
  isPhysicalItem,
  itemQuantity,
  normalizeCoins,
  storedItem,
  stowsItems,
  type Coins,
} from '../inventory/index.js';
import { createPf2eItem } from '../schemas/index.js';
import { isCantripSpell, spellBaseRank } from '../magic/index.js';
import { entryKind, isRitualSpell, isStaff, patchSlot, slotOf } from '../spells/index.js';
import { prepareRefusal, spellPlacement } from '../hud/spellbook.js';
import {
  ITEM_TYPE_NAMES,
  SINGULAR_TYPES,
  alterItem,
  canHoldItem,
  entryFromItem,
  isRecord,
  pf2eFlags,
  rec,
  rulesOf,
  str,
  withPf2eFlags,
  withSystem,
  type Locale,
  type Raw,
} from './itemRules.js';
import {
  INVENTORY_TARGET,
  MYSTIFIED_TARGET,
  SPELL_ITEM_NAMES,
  blankOf,
  itemFromSpell,
  readSpellTarget,
  spellItemOptions,
  staffSpellLinks,
  type SpellItemKind,
  type SpellTarget,
} from './spellItems.js';

/**
 * Adds an item to an actor the way `foundryvtt/pf2e` creates it (`ItemPF2e.createDocuments`, the
 * `preCreate` of ChoiceSet and GrantItem): it asks for the choices of the item, adds what the item
 * grants, and puts a new class, ancestry, heritage, background or deity in place of the old one.
 *
 * All of it happens on a copy. Unlike Foundry, closing a question calls the whole addition off
 * (decision of the product owner), so the actor changes only when every answer is known.
 */

export interface CreationInput {
  /** Stored actor, without derived data. */
  readonly actor: ActorDocument;
  readonly locale: Locale;
  readonly worldItems?: readonly ItemDocument[];
  /** World settings that say how many classes and feat slots a character has. */
  readonly settings?: Partial<FeatSettings>;
  /** Fills in the derived data. */
  readonly prepare: (actor: ActorDocument) => ActorDocument;
}

type Choose = (request: EffectChoiceRequest) => Promise<ActorItemAnswer | null>;

export interface AddItemInput extends CreationInput {
  readonly source: ItemDocument;
  /** Where on the sheet it was dropped (`readFeatTarget`). */
  readonly targetSlot?: string | null;
  /** Container it was dropped into. */
  readonly containerId?: string | null;
  /** It comes from another creature with what lies in it and with its spells (`takeItem`). */
  readonly companions?: readonly ItemDocument[];
  readonly newStack?: boolean;
  /** `null` = the question was closed. */
  readonly choose: Choose;
}

const MAX_DEPTH = 8;
/** Answer in place of a spellcasting entry. */
const MAKE_ITEM = 'spell-item';

/** Turns entries into items the same way as the compendium browser. */
const maker = new Pf2eBilingualCompendium();

class Cancelled extends Error {}

const AMMO_GROUP_NAMES = {
  ownWeapons: { ru: 'Собственное оружие', en: 'Own Weapons' },
  general: { ru: 'Общие', en: 'General' },
  weaponSpecific: { ru: 'Для конкретного оружия', en: 'Weapon Specific' },
} as const;

/** Rules that work on creatures and vehicles: gear in a chest or a shop asks nothing and gives nothing. */
const RULE_ACTORS: ReadonlySet<string> = new Set(['character', 'npc', 'familiar', 'vehicle']);

const PURSE_ACTORS: ReadonlySet<string> = new Set(['character', 'npc', 'loot', 'party', 'vehicle']);

const stamped = (source: ItemDocument): ItemDocument => {
  const copy = structuredClone(storedItem(source));
  const system = rec(copy.system);
  const { grantedBy: __, itemGrants: ___, ...own } = pf2eFlags(copy);
  const now = Date.now();
  return {
    ...copy,
    id: generateId(),
    system,
    flags: { ...copy.flags, pf2e: own },
    createdAt: now,
    updatedAt: now,
  } as ItemDocument;
};

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The same item, named by id in one place and by name in the other. */
const sameRef = (a: unknown, b: unknown): boolean => {
  if (!isItemRef(a) || !isItemRef(b)) return false;
  const [x, y] = [pf2eEffectLibrary.summary(a), pf2eEffectLibrary.summary(b)];
  return x !== null && x.id === y?.id;
};

/** The item behind an answer, as the compendium browser knows it. */
const withEntryId = (choice: EffectChoice): EffectChoice => {
  const entry = choice.ref ? pf2eEffectLibrary.summary(choice.ref) : null;
  return entry ? { ...choice, ref: entry.id } : choice;
};

/** Items that give others by the level of the character (`ABCItemPF2e.createGrantedItems`). */
const isGiver = (item: ItemDocument): boolean =>
  item.type === 'ancestry' || item.type === 'background' || item.type === 'class';

/** Level up to which a class has given its features. */
const FEATURES_LEVEL = 'featuresLevel';

const levelOf = (actor: ActorDocument): number => {
  const level = Number(rec(actor.system.details).level);
  return Number.isFinite(level) ? Math.trunc(level) : 1;
};

class Creation {
  private items: ItemDocument[];
  private readonly created: string[] = [];
  private readonly updated = new Set<string>();
  private readonly removed = new Set<string>();
  /** Options of answered choices: gear that is not in use yet does not put them on the actor. */
  private readonly answered = new Set<string>();
  private readonly notices: ActorItemsChange['notices'][number][] = [];
  private cache: ActorDocument | null = null;
  /** Money after the addition, if there was any in it. */
  private purse: Coins | null = null;
  /** Conditions and persistent damage after the addition, if it was a condition. */
  private state: Raw | null = null;
  private panel: ActorItemsChange['panel'];
  private readonly settings: FeatSettings;

  constructor(
    private readonly input: CreationInput,
    private choose: Choose | null,
    /** A closed question leaves the choice open instead of calling everything off. */
    private readonly keepsGoing = false,
  ) {
    this.items = [...input.actor.items];
    this.settings = { ...NO_FEAT_SETTINGS, ...input.settings };
  }

  // -------------------------------------------------------------------------
  // Working copy
  // -------------------------------------------------------------------------
  private get actor(): ActorDocument {
    return (this.cache ??= this.input.prepare({ ...this.input.actor, items: this.items }));
  }

  private find(id: string | undefined): ItemDocument | undefined {
    return id ? this.items.find((it) => it.id === id) : undefined;
  }

  private put(item: ItemDocument): ItemDocument {
    const known = this.items.some((it) => it.id === item.id);
    this.items = known
      ? this.items.map((it) => (it.id === item.id ? item : it))
      : [...this.items, item];
    if (!known) this.created.push(item.id);
    else if (!this.created.includes(item.id)) this.updated.add(item.id);
    this.cache = null;
    return item;
  }

  drop(ids: readonly string[]): void {
    const plan = planRemoval(this.items, ids);
    for (const item of plan.update) this.put(item);
    this.items = this.items.filter((it) => !plan.remove.has(it.id));
    for (const id of plan.remove) this.removed.add(id);
    this.cache = null;
  }

  private say(level: 'info' | 'warning', ru: string, en: string): void {
    this.notices.push({ level, text: this.input.locale === 'ru' ? ru : en });
  }

  result(): ActorItemsChange {
    const now = new Map(this.items.map((it) => [it.id, it]));
    const kept = (ids: Iterable<string>): ItemDocument[] =>
      [...ids].flatMap((id) => now.get(id) ?? []);
    return {
      create: kept(this.created),
      update: kept(this.updated),
      remove: [...this.removed].filter((id) => !this.created.includes(id)),
      ...(this.purse || this.state
        ? { system: { ...(this.purse ? { coins: this.purse } : {}), ...this.state } }
        : {}),
      ...(this.panel ? { panel: this.panel } : {}),
      notices: this.notices,
    };
  }

  // -------------------------------------------------------------------------
  // The added item
  // -------------------------------------------------------------------------
  async add({
    source,
    targetSlot,
    containerId,
    companions,
    newStack,
  }: Omit<AddItemInput, keyof CreationInput | 'choose'>): Promise<void> {
    const { actor, locale } = this.input;
    if (
      source.type === 'spell' &&
      !isRitualSpell(source) &&
      canHoldItem(actor.type, 'consumable')
    ) {
      const intoGear = targetSlot === INVENTORY_TARGET || targetSlot === MYSTIFIED_TARGET;
      // Whoever holds things but casts nothing has only one place for a spell
      if (intoGear || !canHoldItem(actor.type, 'spell')) {
        await this.addSpellItem(stamped(source), targetSlot === MYSTIFIED_TARGET);
        return;
      }
    }
    if (!canHoldItem(actor.type, source.type)) {
      const type = ITEM_TYPE_NAMES[source.type]?.[locale] ?? source.type;
      this.say(
        'warning',
        `Предметы с типом «${type}» не могут быть добавлены этому персонажу.`,
        `${type} items cannot be added to this actor.`,
      );
      return;
    }
    if (this.isImmune(source)) {
      this.say(
        'info',
        `${actor.name}: иммунитет к «${source.name}».`,
        `${actor.name} is immune to ${source.name}.`,
      );
      return;
    }
    if (source.type === 'feat' && actor.type === 'character') {
      await this.addFeat(stamped(source), readFeatTarget(targetSlot));
      return;
    }
    if (source.type === 'spell' && !isRitualSpell(source)) {
      await this.addSpell(stamped(source), targetSlot);
      return;
    }
    if (this.intoPurse(source) || this.intoConditions(source)) return;
    const holder = this.find(containerId ?? undefined);
    const container = holder?.type === 'backpack' ? holder : null;
    if (companions) {
      await this.receive(source, companions, container, newStack === true);
      return;
    }
    if (source.type === 'kit') {
      await this.unpack(source, container, 0);
      const count = this.created.length;
      this.say(
        'info',
        `«${source.name}»: добавлено (${count}).`,
        `${source.name}: added (${count}).`,
      );
      return;
    }
    if (isPhysicalItem(source)) {
      const chosen = await this.ofKind(source);
      const item = this.putAway(this.fitted(stamped(chosen)), container);
      const hidden = targetSlot === MYSTIFIED_TARGET;
      if (chosen !== source && !hidden && this.joinStack(item, container)) return;
      const made = await this.create(
        hidden ? withSystem(item, { identified: false, unidentified: true }) : item,
        0,
      );
      if (isStaff(made) && actor.type === 'character') await this.fillStaff(made);
      return;
    }
    this.replaceOld(source);
    const item = stamped(source);
    if (item.type === 'affliction') await this.create(freshAffliction(item), 0);
    else await this.create(item.type === 'spellcastingEntry' ? this.last(item) : item, 0);
  }

  /**
   * Conditions are kept with the state of the creature, not among its items (`increaseCondition`): one
   * more of a kind adds to the value. One of the world's own making stays an item.
   */
  private intoConditions(item: ItemDocument): boolean {
    const slug = item.type === 'condition' ? normalizeConditionSlug(itemSlugOf(item)) : null;
    if (!slug) return false;
    const { actor } = this.input;
    const stored = rec(actor.system.conditions);
    const s = rec(item.system);
    if (slug === 'persistent-damage') {
      const damage = (Array.isArray(s.persistentDamage) ? s.persistentDamage : [s.persistent])
        .filter(isRecord)
        .filter((it) => str(it.formula));
      if (damage.length === 0) {
        this.panel = { id: PERSISTENT_PANEL, arg: '' };
        return true;
      }
      const added = damage.map((it) =>
        newPersistentDamage({
          ...it,
          formula: str(it.formula),
          damageType: (str(it.damageType) || 'bleed') as PersistentDamageEntry['damageType'],
        }),
      );
      this.state = {
        conditions: { ...stored, [slug]: true },
        persistentDamage: [...readPersistentDamage(actor), ...added],
      };
      return true;
    }
    const { valued, maxValue = Number.POSITIVE_INFINITY } = CONDITION_CATALOG[slug];
    const step = Math.max(1, Math.trunc(Number(rec(s.value).value) || 1));
    const value = valued ? Math.min(maxValue, (Number(stored[slug]) || 0) + step) : true;
    this.state = { conditions: { ...stored, [slug]: value } };
    return true;
  }

  // -------------------------------------------------------------------------
  // Gear
  // -------------------------------------------------------------------------
  /** Coins are money of the creature, not a thing among the others. */
  private intoPurse(item: ItemDocument): boolean {
    const { type, system } = this.input.actor;
    if (!isCoinItem(item) || !PURSE_ACTORS.has(type)) return false;
    const purse = this.purse ?? normalizeCoins(rec(system.coins) as Partial<Coins>);
    this.purse = addCoins(purse, coinsOfItem(item));
    return true;
  }

  /** Things are made for the size of the creature; a Small one uses those of a Medium one. */
  private fitted(item: ItemDocument): ItemDocument {
    if (!RULE_ACTORS.has(this.input.actor.type) || item.type === 'treasure') return item;
    const system = rec(this.actor.system);
    const own = str(rec(system.derived).effectiveSize) || str(rec(system.traits).size) || 'med';
    const size = own === 'sm' ? 'med' : own;
    return (str(rec(item.system).size) || 'med') === size ? item : withSystem(item, { size });
  }

  /** New things lie at hand but not in use, or in the container they were dropped into. */
  private putAway(item: ItemDocument, container: ItemDocument | null): ItemDocument {
    const patch = carryPatch(item, container && stowsItems(container) ? 'stowed' : 'worn', {
      containerId: container?.id ?? null,
    });
    const placed = withSystem(item, { ...patch, invested: false });
    const { id } = container ?? { id: null };
    const sorts = this.items
      .filter((it) => isPhysicalItem(it) && (rec(it.system).containerId ?? null) === id)
      .sort(bySort);
    const last = sorts[sorts.length - 1]?.sort ?? 0;
    // Only a list the player has put in an order has a last place
    return { ...placed, sort: last > 0 ? last + 100 : 0 };
  }

  /** `addToInventory`: joins an equal stack, or comes with everything that belongs to it. */
  private async receive(
    item: ItemDocument,
    companions: readonly ItemDocument[],
    container: ItemDocument | null,
    newStack: boolean,
  ): Promise<void> {
    const placed = this.putAway(item, container);
    if (!newStack && this.joinStack(placed, container)) return;
    await this.create(placed, 0);
    for (const it of companions) this.put(it);
  }

  private joinStack(item: ItemDocument, container: ItemDocument | null): boolean {
    const stack = findStack(this.items, item, { containerId: container?.id });
    if (!stack) return false;
    this.put(withSystem(stack, { quantity: itemQuantity(stack) + itemQuantity(item) }));
    return true;
  }

  /** Special ammunition is arrows for one and rounds for another (`AmmoPF2e#_preCreate`). */
  private async ofKind(item: ItemDocument): Promise<ItemDocument> {
    const kinds = this.choose ? ammoKindsOf(item, this.items) : null;
    if (!kinds || kinds.length === 0) return item;
    const { locale } = this.input;
    const answer = await this.ask({
      flag: 'ammoKind',
      effectName: item.name,
      prompt:
        locale === 'ru'
          ? 'Выберите тип боеприпасов для этого предмета'
          : 'Select an ammo type for this item',
      img: resolvePf2eIcon(item.img, 'ammo'),
      noneLabel: NONE_LABEL[locale],
      choices: kinds.map((kind) => ({
        value: kind.slug,
        label: kind[locale],
        group: AMMO_GROUP_NAMES[kind.group][locale],
      })),
    });
    return answer.kind === 'value' ? withSystem(item, { baseItem: String(answer.value) }) : item;
  }

  /** The things of a kit instead of the kit (`KitPF2e#createGrantedItems`). */
  private async unpack(
    kit: ItemDocument,
    container: ItemDocument | null,
    depth: number,
  ): Promise<void> {
    const { items } = rec(kit.system);
    const entries = (Array.isArray(items) ? items.filter(isRecord) : []).map((it) => ({
      uuid: str(it.uuid),
      name: str(it.name),
      quantity: Math.max(0, Math.trunc(Number(it.quantity ?? 1)) || 0),
      parent: typeof it.parent === 'number' ? it.parent : null,
    }));
    await pf2eEffectLibrary.load(entries.map((it) => it.uuid).filter(Boolean));
    const made = new Map<number, ItemDocument>();
    for (const [index, { uuid, name, quantity, parent }] of entries.entries()) {
      const source = uuid
        ? await this.resolve(uuid)
        : (this.input.worldItems?.find((it) => it.name === name && isPhysicalItem(it)) ??
          (createPf2eItem('equipment', name, {}) as ItemDocument));
      const holder = (parent === null ? undefined : made.get(parent)) ?? container;
      if (source?.type === 'kit' && depth < MAX_DEPTH) {
        await this.unpack(source, holder, depth + 1);
      } else if (source && isPhysicalItem(source)) {
        const item = withSystem(this.fitted(stamped(await this.ofKind(source))), { quantity });
        if (this.intoPurse(item)) continue;
        made.set(index, await this.create(this.putAway(item, holder), 0));
      } else {
        this.say(
          'warning',
          `«${name || uuid}» нет в компендиуме, не добавлено.`,
          `${name || uuid} is not in the compendium and was not added.`,
        );
      }
    }
  }

  /** A staff comes with the spells its text lists. */
  private async fillStaff(staff: ItemDocument): Promise<void> {
    for (const { uuid, rank } of staffSpellLinks(str(staff.system.description))) {
      const spell = await this.resolve(uuid);
      if (spell?.type !== 'spell') continue;
      const heightenedRank = !isCantripSpell(spell) && rank > spellBaseRank(spell) ? rank : null;
      this.put(withSystem(stamped(spell), { entryId: staff.id, heightenedRank }));
    }
  }

  /** After the items of the same kind the player has put in an order. */
  private last(item: ItemDocument): ItemDocument {
    const { entryId } = rec(item.system);
    const sorts = this.items
      .filter((it) => it.type === item.type && rec(it.system).entryId === entryId)
      .map((it) => it.sort ?? 0);
    const max = Math.max(0, ...sorts);
    return { ...item, sort: max > 0 ? max + 100 : 0 };
  }

  /** A spell goes into a spellcasting entry (`SpellCollection#addSpell`) or onto a scroll or a wand. */
  private async addSpell(spell: ItemDocument, targetSlot?: string | null): Promise<void> {
    const { entryId } = rec(spell.system);
    // A new blank spell already knows its entry
    const own = typeof entryId === 'string' && this.find(entryId)?.type === 'spellcastingEntry';
    if (own && !targetSlot) {
      await this.create(this.last(spell), 0);
      return;
    }
    const target = readSpellTarget(targetSlot) ?? (await this.askSpellTarget(spell));
    if (!target) {
      await this.addSpellItem(spell, false);
      return;
    }
    const entry = this.find(target.entryId);
    if (entry?.type !== 'spellcastingEntry') return;
    const { locale } = this.input;
    const t = (ru: string, en: string): string => (locale === 'ru' ? ru : en);
    const place = spellPlacement({ prepared: this.actor, t }, spell, entry, target.rank);
    if ('refusal' in place) {
      this.notices.push({ level: 'warning', text: place.refusal });
      return;
    }
    const added = await this.create(this.last(withSystem(spell, place)), 0);
    const slot = target.slot === null ? null : slotOf(entry, target.rank ?? 0);
    if (target.slot === null || !slot || target.slot >= slot.max) return;
    const refusal = prepareRefusal({ t }, added, target.rank ?? 0);
    if (refusal) {
      this.notices.push({ level: 'warning', text: refusal });
      return;
    }
    const preparedIds = slot.preparedIds.map((id, i) => (i === target.slot ? added.id : id));
    const items = patchSlot({ ...this.input.actor, items: this.items }, entry, slot, {
      preparedIds,
      expended: slot.expended,
    });
    this.put(items.find((it) => it.id === entry.id)!);
  }

  /** `null`: not among the spells, a scroll or a wand is made of it. */
  private async askSpellTarget(spell: ItemDocument): Promise<SpellTarget | null> {
    const { locale } = this.input;
    const t = (ru: string, en: string): string => (locale === 'ru' ? ru : en);
    const entries = this.items.filter(
      (it) =>
        it.type === 'spellcastingEntry' &&
        entryKind(it) !== 'free' &&
        !('refusal' in spellPlacement({ prepared: this.actor, t }, spell, it, null)),
    );
    if (entries.length === 0) return null;
    const answer = await this.ask({
      flag: 'spellTarget',
      effectName: spell.name,
      prompt: t('Куда добавить заклинание?', 'Where should the spell go?'),
      img: resolvePf2eIcon(spell.img, 'spell'),
      choices: [
        ...entries.map((it) => ({
          value: it.id,
          label: it.name,
          img: resolvePf2eIcon(it.img, 'spellcastingEntry'),
        })),
        {
          value: MAKE_ITEM,
          label: t('Создать магический предмет…', 'Create a spellcasting item…'),
        },
      ],
    });
    const value = answer.kind === 'value' ? String(answer.value) : MAKE_ITEM;
    return value === MAKE_ITEM ? null : { entryId: value, rank: null, slot: null };
  }

  /** The window that makes a scroll or a wand of a spell (`SpellcastingItemCreator`). */
  private async askSpellItem(
    spell: ItemDocument,
    mystified: boolean,
  ): Promise<{ readonly kind: SpellItemKind; readonly rank: number; readonly mystified: boolean }> {
    const { locale } = this.input;
    const t = (ru: string, en: string): string => (locale === 'ru' ? ru : en);
    const kinds = spellItemOptions(spell);
    const isCantrip = isCantripSpell(spell);
    const [first] = kinds;
    const answer = await this.ask({
      flag: 'spellItem',
      effectName: t('Создание магического предмета', 'Creating Spellcasting Item'),
      prompt: t(
        `Создать предмет из заклинания «${spell.name}»`,
        `Create an item from ${spell.name}`,
      ),
      img: resolvePf2eIcon(spell.img, 'spell'),
      choices: [],
      form: {
        submitLabel: t('Создать предмет', 'Create Item'),
        fields: [
          {
            name: 'kind',
            kind: 'select',
            label: t('Тип предмета', 'Item type'),
            options: kinds.map(({ kind }) => ({
              value: kind,
              label: SPELL_ITEM_NAMES[kind][locale],
              ...(isCantrip ? { ref: blankOf(kind, 1) } : {}),
            })),
          },
          ...(isCantrip
            ? []
            : [
                {
                  name: 'rank',
                  kind: 'select' as const,
                  label: t('Круг', 'Rank'),
                  options: kinds.flatMap(({ kind, ranks }) =>
                    ranks.map((rank) => ({
                      value: String(rank),
                      label: t(`${rank} круг`, `Rank ${rank}`),
                      ref: blankOf(kind, rank),
                      when: { kind },
                    })),
                  ),
                },
              ]),
          {
            name: 'mystified',
            kind: 'checkbox',
            label: t('Неопознанный', 'Mystify'),
            initial: mystified,
          },
        ],
      },
    });
    const given = answer.kind === 'value' ? rec(answer.value) : {};
    const chosen = kinds.find(({ kind }) => kind === given.kind) ?? first!;
    const rank = Number(given.rank);
    return {
      kind: chosen.kind,
      rank: chosen.ranks.includes(rank) ? rank : chosen.ranks[0]!,
      mystified: given.mystified === undefined ? mystified : given.mystified === true,
    };
  }

  private async addSpellItem(spell: ItemDocument, hidden: boolean): Promise<void> {
    const { locale } = this.input;
    const { kind, rank, mystified } = await this.askSpellItem(spell, hidden);
    const blank = await this.resolve(blankOf(kind, rank) ?? '');
    if (!blank) {
      this.say(
        'warning',
        `«${SPELL_ITEM_NAMES[kind].ru}» нет в компендиуме, предмет не создан.`,
        `${SPELL_ITEM_NAMES[kind].en} is not in the compendium: no item was made.`,
      );
      return;
    }
    const made = this.fitted(stamped(itemFromSpell(blank, spell, kind, rank, locale)));
    const item = this.putAway(
      mystified ? withSystem(made, { identified: false, unidentified: true }) : made,
      null,
    );
    const same = findStack(this.items, item, { anywhere: true });
    this.put(same ? withSystem(same, { quantity: itemQuantity(same) + 1 }) : item);
  }

  /** A feat goes into its slot and remembers the level it was taken at (`FeatGroup#insertFeat`). */
  private async addFeat(feat: ItemDocument, target: FeatTarget | null): Promise<void> {
    const { locale } = this.input;
    const move = placeFeat(this.actor, this.settings, feat, target);
    if (move.kind === 'none') return;
    const label = FEAT_GROUP_LABELS[move.groupId][locale];
    if (move.kind === 'refused') {
      this.say(
        'warning',
        `«${feat.name}» нельзя добавить в раздел «${label}»: тип черты не подходит.`,
        `Cannot add feat "${feat.name}" to ${label}: feat type is invalid.`,
      );
      return;
    }
    for (const id of move.displaced) {
      const old = this.find(id);
      if (old) this.put(withSystem(old, { location: null, levelTaken: null }));
    }
    const { location, levelTaken } = move;
    const added = await this.create(withSystem(feat, { location, levelTaken }), 0);
    this.say(
      'info',
      `«${added.name}» — добавлено в раздел «${label}».`,
      `${added.name} was added to ${label}.`,
    );
    this.warnOfLimits(added);
  }

  /** A feat taken despite its restrictions stays, but the player hears of it (`FeatPF2e#_onCreate`). */
  private warnOfLimits(feat: ItemDocument): void {
    const s = rec(feat.system);
    if (FEATURE_CATEGORIES.has(str(s.category))) return;
    const { name } = this.input.actor;
    const level = levelOf(this.input.actor);
    if (s.onlyLevel1 === true && level > 1) {
      this.say(
        'warning',
        `«${feat.name}» берут на 1 уровне, а у персонажа ${name} уровень ${level}.`,
        `${feat.name} must be taken at level 1, but ${name} is at level ${level}.`,
      );
    }
    const max = typeof s.maxTakable === 'number' ? s.maxTakable : Infinity;
    const slug = itemSlugOf(feat);
    const times = this.items.filter((it) => it.type === 'feat' && itemSlugOf(it) === slug).length;
    if (times <= max) return;
    if (max === 1) {
      this.say(
        'warning',
        `«${feat.name}» можно взять только один раз, а у персонажа ${name} эта черта уже есть.`,
        `${feat.name} may only be taken once, but ${name} has selected it an additional time.`,
      );
    } else {
      this.say(
        'warning',
        `Сколько раз можно взять «${feat.name}»: ${max}. Персонаж ${name} берёт её в ${times}-й раз.`,
        `${feat.name} may only be taken ${max} times, but ${name} has selected it ${times} times.`,
      );
    }
  }

  private replaceOld(source: ItemDocument): void {
    const slug = itemSlugOf(source);
    if (source.type === 'effect') {
      const isOld = (it: ItemDocument): boolean =>
        it.type === 'effect' && itemSlugOf(it) === slug && rec(it.system).expired === true;
      this.drop(this.items.filter(isOld).map((it) => it.id));
      return;
    }
    if (this.input.actor.type !== 'character' || !SINGULAR_TYPES.has(source.type)) return;
    let old = this.items.filter((it) => it.type === source.type);
    if (source.type === 'class' && this.settings.dualClass) {
      const twin = old.find((it) => itemSlugOf(it) === slug);
      old = twin ? [twin] : old.slice(1);
    }
    this.drop(old.map((it) => it.id));
  }

  private isImmune(item: ItemDocument): boolean {
    if (!['condition', 'effect', 'affliction'].includes(item.type)) return false;
    const derived = this.actor.system.derived as Partial<CharacterDerivedData> | undefined;
    const names = new Set([
      itemSlugOf(item),
      ...parentOptions(item).flatMap((o) => /^parent:trait:(.+)$/.exec(o)?.[1] ?? []),
    ]);
    return (derived?.iwr?.immunities ?? []).some(({ type }) =>
      names.has(type.replace(/-effects$/, '')),
    );
  }

  // -------------------------------------------------------------------------
  // Rules of a new item, in their order
  // -------------------------------------------------------------------------
  private async create(item: ItemDocument, depth: number): Promise<ItemDocument> {
    if (item.type === 'effect') return this.createEffect(item);
    const rules = rulesOf(item).map((rule) => ({ ...rule }));
    let current = this.put(withSystem(item, { rules: [] }));
    const active = RULE_ACTORS.has(this.input.actor.type);
    const labels: Record<string, string> = {};
    for (const rule of rules) {
      let done: Raw = rule;
      if (active && rule.ignored !== true) {
        if (rule.key === 'ChoiceSet') [current, done] = await this.answer(current, rule, labels);
        else if (rule.key === 'GrantItem') [current, done] = await this.grant(current, rule, depth);
      }
      // A granted item may have changed the links of this one
      current = this.put(withSystem(current, { rules: [...rulesOf(current), done] }));
    }
    if (active) await this.giveResourceItems(rules);
    if (this.input.actor.type === 'character' && isGiver(current)) {
      const level = levelOf(this.input.actor);
      if (current.type === 'class') {
        current = this.put(withPf2eFlags(current, { [FEATURES_LEVEL]: level }));
      }
      await this.give(current, -1, level);
      if (current.type === 'background') this.giveLore(current);
      current = this.find(current.id) ?? current;
    }
    return current;
  }

  /** A resource counted in items comes with them: versatile vials (`SpecialResource#preCreate`). */
  private async giveResourceItems(rules: readonly Raw[]): Promise<void> {
    const uuids = rules
      .filter((it) => it.key === 'SpecialResource' && it.ignored !== true)
      .map((it) => str(it.itemUUID))
      .filter(Boolean);
    if (uuids.length === 0) return;
    await pf2eEffectLibrary.load(uuids);
    const { locale } = this.input;
    for (const resource of specialResources(this.actor, locale)) {
      if (!resource.itemUUID || !uuids.includes(resource.itemUUID)) continue;
      const own = this.items.find((it) => isItemOf(it, resource.itemUUID!));
      if (own) {
        if (resource.level !== null) this.put(withSystem(own, { level: resource.level }));
        continue;
      }
      const made = newResourceItem(resource, resource.max, locale);
      if (made) this.put(this.putAway(this.fitted(made), null));
    }
  }

  // -------------------------------------------------------------------------
  // What an ancestry, a background and a class give
  // -------------------------------------------------------------------------
  /** Gives the items of the levels above `from`, up to `to`. */
  private async give(owner: ItemDocument, from: number, to: number): Promise<void> {
    const { items } = rec(owner.system);
    const due = (Array.isArray(items) ? items.filter(isRecord) : [])
      .map((it) => ({ uuid: str(it.uuid), name: str(it.name), level: Number(it.level) || 0 }))
      .filter((it) => it.uuid && it.level > from && it.level <= to)
      .sort((a, b) => a.level - b.level);
    if (due.length === 0) return;
    await pf2eEffectLibrary.load(due.map((it) => it.uuid));
    for (const { uuid, name, level } of due) {
      const source = await this.resolve(uuid);
      if (!source) {
        this.say(
          'warning',
          `«${name || uuid}» нет в компендиуме, не добавлено.`,
          `${name || uuid} is not in the compendium and was not added.`,
        );
        continue;
      }
      const mine = (it: ItemDocument): boolean =>
        !this.settings.dualClass || locationOf(it) === owner.id;
      if (from >= 0 && this.items.some((it) => isCopyOf(it, source) && mine(it))) continue;
      const isFeature = rec(source.system).category === 'classfeature';
      const item = withSystem(stamped(source), {
        location: owner.id,
        ...(source.type === 'feat' ? { levelTaken: Math.min(20, Math.max(1, level)) } : {}),
        ...(isFeature ? { level } : {}),
      });
      await this.create(item, 1);
    }
  }

  /** The lore skills of a background, unless the character has them already. */
  private giveLore(background: ItemDocument): void {
    const { trainedLore, trainedLoreRu } = rec(background.system);
    const names = Array.isArray(trainedLore) ? trainedLore.map(str) : [];
    const ru = Array.isArray(trainedLoreRu) ? trainedLoreRu.map(str) : [];
    names.forEach((nameEn, i) => {
      const slug = slugifyLoreSkill(nameEn);
      if (!nameEn || this.items.some((it) => it.type === 'lore' && itemSlugOf(it) === slug)) return;
      const name = this.input.locale === 'ru' ? ru[i] || nameEn : nameEn;
      const lore = createPf2eItem('lore', name, { slug, proficient: 1 }) as ItemDocument;
      this.put(withSystem(lore, { location: background.id }));
    });
  }

  /** Features come and go with the level of the character (`CharacterPF2e._preUpdate`). */
  private async followLevel(): Promise<void> {
    const level = levelOf(this.input.actor);
    for (const { id } of this.items.filter((it) => it.type === 'class')) {
      const owner = this.find(id);
      if (!owner) continue;
      const known = Number(pf2eFlags(owner)[FEATURES_LEVEL] ?? 0);
      if (known === level) continue;
      this.put(withPf2eFlags(owner, { [FEATURES_LEVEL]: level }));
      if (level > known) await this.give(owner, known, level);
      else {
        const above = (it: ItemDocument): boolean =>
          isOwnClassFeature(it) &&
          (Number(rec(it.system).level) || 0) > level &&
          (!this.settings.dualClass || locationOf(it) === id || !this.find(locationOf(it)));
        this.drop(this.items.filter(above).map((it) => it.id));
      }
    }
  }

  private async createEffect(item: ItemDocument): Promise<ItemDocument> {
    const uuid = sourceIdOf(item);
    const id = /\.([A-Za-z0-9]{16})$/.exec(uuid)?.[1];
    const entry = entryFromItem(item, id ? `fvtt-${id}` : `item-${item.id}`);
    await this.loadLinks(entry);
    const choices: Raw = {};
    for (const rule of entry.rules) {
      if (rule.key === 'ChoiceSet' && rule.selection !== undefined) {
        choices[flagOf(rule, entry.slug)] = rule.selection;
      }
    }
    for (;;) {
      const built = buildEffectItems({
        entry,
        ref: uuid || undefined,
        actor: this.actor,
        locale: this.input.locale,
        choices,
        autoChoose: this.choose === null,
      });
      if (built.items) {
        const [first, ...granted] = built.items;
        const link = pf2eFlags(item).grantedBy;
        const own = { ...first!, flags: { ...item.flags, ...first!.flags } };
        const main = this.put(link ? withPf2eFlags(own, { grantedBy: link }) : own);
        for (const it of granted) this.put(it);
        return main;
      }
      const answer = await this.ask(built.choice);
      if (answer.kind === 'none' && !built.choice.noneLabel) return item;
      choices[built.choice.flag] = answer.kind === 'value' ? answer.value : null;
    }
  }

  private async loadLinks(entry: Pf2eCompendiumEntry): Promise<void> {
    await pf2eEffectLibrary.loadLinked(entry);
    for (const rule of entry.rules) {
      if (rule.key === 'ChoiceSet')
        await pf2eEffectLibrary.describe(choiceRefs(rule.choices, this.actor));
    }
  }

  /** The effect in question belongs to the stage of an affliction: it cannot be put on by hand. */
  private comesWithStage = false;

  private async ask(request: EffectChoiceRequest): Promise<ActorItemAnswer> {
    const answer = this.choose ? await this.choose(request) : null;
    if (answer) return answer;
    if (!this.keepsGoing) throw new Cancelled();
    if (this.comesWithStage) {
      this.say(
        'warning',
        `«${request.effectName}»: выбор не сделан. Чтобы сделать его, смените стадию недуга и верните её.`,
        `${request.effectName}: no choice was made. To make it, change the stage of the affliction and set it back.`,
      );
      return { kind: 'none' };
    }
    this.say(
      'warning',
      `«${request.effectName}»: выбор не сделан. Чтобы сделать его позже, удалите «${request.effectName}» с листа и перетащите туда снова.`,
      `${request.effectName}: no choice was made. To make it later, delete ${request.effectName} from the sheet and drop it there again.`,
    );
    return { kind: 'none' };
  }

  /** What the rules of the item see: the actor as it will be, the item itself and its granter. */
  private contextOf(item: ItemDocument): ChoiceContext {
    const actor = this.actor;
    const granter = this.find(granterLink(item)?.id);
    const s = rec(item.system);
    const grants = Object.fromEntries(
      Object.entries(grantLinks(item)).map(([flag, link]) => [flag, { id: link.id }]),
    );
    const injection = {
      actor,
      item: {
        id: item.id,
        name: item.name,
        slug: itemSlugOf(item),
        level: Number(s.level) || 1,
        grants,
        badge: Number(rec(s.badge).value) || undefined,
      },
      selections: rec(pf2eFlags(item).rulesSelections),
    };
    return {
      actor,
      options: new Set([...actorOptions(actor), ...parentOptions(item, granter), ...this.answered]),
      locale: this.input.locale,
      inject: (value) => injectReferences(value, injection),
    };
  }

  private passes(rule: Raw, ctx: ChoiceContext): boolean {
    return evaluatePredicate(
      (ctx.inject?.(rule.predicate ?? []) ?? []) as RawPredicate,
      ctx.options,
    );
  }

  // -------------------------------------------------------------------------
  // ChoiceSet
  // -------------------------------------------------------------------------
  private async answer(
    item: ItemDocument,
    rule: Raw,
    labels: Record<string, string>,
  ): Promise<[ItemDocument, Raw]> {
    const { locale, worldItems = [] } = this.input;
    const ctx = this.contextOf(item);
    const flag = flagOf(rule, itemSlugOf(item));
    if (!this.passes(rule, ctx)) return [item, { ...rule, flag }];

    // The item that asks is not one of the answers, but it counts among the feats taken
    const actor = { ...ctx.actor, items: ctx.actor.items.filter((it) => it.id !== item.id) };
    const own: ChoiceContext = { ...ctx, actor, temp: item.type === 'feat' ? [item] : [] };
    const query = itemQueryOf(rule.choices, own);
    const found = query
      ? choicesFromHits(rule.choices, await pf2eEffectLibrary.query(query), worldItems, own)
      : undefined;
    if (!query) await pf2eEffectLibrary.describe(choiceRefs(rule.choices, actor));
    const chosen = rule.selection !== undefined && rule.selection !== null;
    const choices = inflateChoices(rule.choices, { ...own, found, unchecked: chosen });

    const drops = isRecord(rule.allowedDrops) ? rule.allowedDrops : null;
    const custom = rule.allowCustom === true;
    if (choices.length === 0 && !drops && !custom) return [item, { ...rule, flag, ignored: true }];

    const picked =
      (await this.preselected(rule, choices)) ??
      (choices.length === 1 && !drops && !custom ? choices[0]! : null) ??
      (await this.pick(item, rule, flag, choices, drops, ctx));
    if (!picked) return [item, { ...rule, flag, ignored: true }];

    const done: Raw = { ...rule, flag, selection: picked.value };
    if (custom) done.customLabel = picked.label;
    const option = str(rule.rollOption);
    if (option && isItemRef(picked.value)) {
      done.rollOption = `${option}:${this.slugOfRef(picked.value) || slugifyPf2e(picked.label)}`;
      this.answered.add(str(done.rollOption));
    } else if (option && (typeof picked.value === 'string' || typeof picked.value === 'number')) {
      this.answered.add(`${option}:${picked.value}`);
    }
    labels[flag] = picked.label;
    const named = { ...item, name: adjustedName(item.name, rule, flag, labels, locale) };
    const selections = { ...rec(pf2eFlags(item).rulesSelections), [flag]: picked.value };
    return [withPf2eFlags(named, { rulesSelections: selections }), done];
  }

  private slugOfRef(ref: string): string {
    if (!ref.startsWith('Item.')) return pf2eEffectLibrary.summary(ref)?.slug ?? '';
    const item = this.input.worldItems?.find((it) => it.id === ref.slice(5));
    return item ? itemSlugOf(item) : '';
  }

  private async preselected(
    rule: Raw,
    choices: readonly EffectChoice[],
  ): Promise<EffectChoice | null> {
    const { selection } = rule;
    if (selection === undefined || selection === null) return null;
    if (isItemRef(selection)) {
      await pf2eEffectLibrary.describe([
        selection,
        ...choices.map((c) => c.value).filter(isItemRef),
      ]);
    }
    const listed = choices.find((c) => same(c.value, selection) || sameRef(c.value, selection));
    if (listed) return listed;
    const label = str(rule.customLabel);
    return rule.allowCustom && label ? { value: selection, label } : null;
  }

  private async pick(
    item: ItemDocument,
    rule: Raw,
    flag: string,
    choices: readonly EffectChoice[],
    drops: Raw | null,
    ctx: ChoiceContext,
  ): Promise<EffectChoice | null> {
    const { locale } = this.input;
    if (!this.choose) return rule.allowNoSelection ? null : (choices[0] ?? null);
    const request: EffectChoiceRequest = {
      flag,
      effectName: item.name,
      prompt: ruleTextOf(rule, 'prompt', locale) || CHOICE_PROMPT[locale],
      img: resolvePf2eIcon(item.img, item.type),
      choices: [],
      ...(rule.allowNoSelection ? { noneLabel: NONE_LABEL[locale] } : {}),
      ...(rule.allowCustom ? { allowCustom: true } : {}),
      ...(drops
        ? {
            dropLabel:
              ruleTextOf(drops, 'label', locale) ||
              (locale === 'ru' ? 'подходящий предмет' : 'a fitting item'),
          }
        : {}),
    };
    let dropped: EffectChoice | null = null;
    for (let note = ''; ;) {
      // An item that fits becomes one more answer
      const listed = dropped ? [...choices, dropped] : choices;
      if (dropped?.ref) await pf2eEffectLibrary.describe([dropped.ref]);
      const answer = await this.ask({
        ...request,
        choices: listed.map(withEntryId),
        ...(note ? { note } : {}),
        ...(dropped ? { dropLabel: undefined } : {}),
      });
      note = '';
      if (answer.kind === 'none') return null;
      if (answer.kind === 'value') {
        const chosen = listed.find((c) => same(c.value, answer.value));
        if (chosen) return chosen;
        continue;
      }
      if (answer.kind === 'custom') {
        const typed = this.typed(rule, choices, answer.text);
        if (typed) return typed;
        note =
          locale === 'ru'
            ? `«${answer.text}» сейчас выбрать нельзя.`
            : `${answer.text} is not available as a choice.`;
        continue;
      }
      dropped = this.dropped(answer.item, choices, drops, ctx);
      if (dropped) continue;
      note =
        locale === 'ru'
          ? `«${answer.item.name}» не подходит. Сюда можно: ${request.dropLabel}.`
          : `${answer.item.name} cannot be dropped here (must be ${request.dropLabel}).`;
    }
  }

  /** A typed answer becomes a slug, or the listed answer with this name. */
  private typed(rule: Raw, choices: readonly EffectChoice[], text: string): EffectChoice | null {
    const label = text.trim();
    const slug = slugifyPf2e(label) || label.toLowerCase().replace(/\s+/g, '-');
    if (!slug) return null;
    const suffix = slugifyPf2e(str(rule.customSuffix));
    const value = !suffix || slug.split('-').includes(suffix) ? slug : `${slug}-${suffix}`;
    const matches = (c: EffectChoice): boolean =>
      c.value === value || c.label.localeCompare(label, undefined, { sensitivity: 'base' }) === 0;
    const listed = choices.find(matches);
    if (listed) return listed;
    // One that is on the list but does not fit now cannot be typed in either
    const { choices: raw } = rule;
    const all = inflateChoices(raw, {
      actor: this.actor,
      options: new Set(),
      locale: this.input.locale,
      unchecked: true,
    });
    return all.some(matches) ? null : { value, label };
  }

  private dropped(
    item: ItemDocument,
    choices: readonly EffectChoice[],
    drops: Raw | null,
    ctx: ChoiceContext,
  ): EffectChoice | null {
    if (!drops) return null;
    const predicate = (ctx.inject?.(drops.predicate ?? []) ?? []) as RawPredicate;
    if (!evaluatePredicate(predicate, new Set([...ctx.options, ...itemOptions(item)]))) return null;
    const world = this.input.worldItems?.some((it) => it.id === item.id);
    const ref = world ? `Item.${item.id}` : sourceIdOf(item);
    // The rule works with slugs when the listed answers are not references to items
    const isSlug = choices.length > 0 && !choices.some((c) => isItemRef(c.value));
    const value = isSlug ? itemSlugOf(item) : ref;
    const img = resolvePf2eIcon(item.img, item.type);
    return value ? { value, label: item.name, img, ...(ref ? { ref } : {}) } : null;
  }

  // -------------------------------------------------------------------------
  // GrantItem
  // -------------------------------------------------------------------------
  private async resolve(uuid: string): Promise<ItemDocument | null> {
    if (uuid.startsWith('Item.')) {
      return this.input.worldItems?.find((it) => it.id === uuid.slice(5)) ?? null;
    }
    await pf2eEffectLibrary.load([uuid]);
    const entry = pf2eEffectLibrary.lookup(uuid);
    return entry?.documentType === 'Item'
      ? (maker.instantiateDocument(entry, this.input.locale) as ItemDocument)
      : null;
  }

  private async grant(item: ItemDocument, rule: Raw, depth: number): Promise<[ItemDocument, Raw]> {
    if (rule.inMemoryOnly || depth >= MAX_DEPTH) return [item, rule];
    const ctx = this.contextOf(item);
    const uuid = ctx.inject?.(rule.uuid);
    if (!isItemRef(uuid) || !this.passes(rule, ctx)) return [item, rule];
    const source = await this.resolve(uuid);
    if (!source || !canHoldItem(this.input.actor.type, source.type)) return [item, rule];

    const flag = this.grantFlag(item, rule, source);
    const done: Raw = { ...rule, flag };
    const actions = rec(rule.onDeleteActions);
    const link: GrantLink = {
      id: '',
      onDelete: (str(actions.grantee) || 'detach') as GrantLink['onDelete'],
      ...(item.type === 'feat' && source.type === 'feat' && rule.nestUnderGranter === false
        ? { nested: false }
        : {}),
    };
    const grantedBy = {
      id: item.id,
      onDelete:
        str(actions.granter) || (PHYSICAL_ITEM_TYPES.has(source.type) ? 'detach' : 'cascade'),
    };
    const linked = (id: string): ItemDocument =>
      withPf2eFlags(item, {
        itemGrants: { ...rec(pf2eFlags(item).itemGrants), [flag]: { ...link, id } },
      });

    const existing =
      rule.allowDuplicate === false
        ? this.items.find((it) => it.id !== item.id && isCopyOf(it, source))
        : undefined;
    if (existing) {
      this.put(withPf2eFlags(existing, { grantedBy }));
      this.say(
        'info',
        `${this.input.actor.name}: «${source.name}» уже есть, повторно не добавлено.`,
        `${this.input.actor.name} already has ${source.name}, so it was not added again.`,
      );
      return [linked(existing.id), done];
    }

    let granted = withPf2eFlags(stamped(source), { grantedBy });
    // An item may grant a copy of itself, which grants nothing further
    if (isCopyOf(item, source)) {
      granted = withSystem(granted, {
        rules: rulesOf(granted).filter((r) => r.key !== 'GrantItem'),
      });
    }
    for (const change of (Array.isArray(rule.alterations) ? rule.alterations : []).filter(
      isRecord,
    )) {
      granted = alterItem(granted, {
        mode: str(change.mode) || 'override',
        property: str(change.property),
        value: ctx.inject?.(change.value),
      });
    }
    if (this.isImmune(granted)) return [item, { ...done, ignored: true }];

    const preselect = rec(rule.preselectChoices);
    const slug = itemSlugOf(granted);
    granted = withSystem(granted, {
      rules: rulesOf(granted).map((r) => {
        const own = r.key === 'ChoiceSet' ? preselect[flagOf(r, slug)] : undefined;
        return own === undefined ? r : { ...r, selection: ctx.inject?.(own) };
      }),
    });

    const parent = this.put(linked(granted.id));
    // An update of the actor asks nothing: as in Foundry, the choices of the granted item stay open
    if (this.choose || granted.type === 'effect') await this.create(granted, depth + 1);
    else this.put(granted);
    return [this.find(parent.id) ?? parent, done];
  }

  private grantFlag(item: ItemDocument, rule: Raw, source: ItemDocument): string {
    const own = str(rule.flag);
    if (own) return /[-\s]/.test(own) ? camel(slugifyPf2e(own)) : own;
    const base = camel(itemSlugOf(source));
    const taken = Object.keys(grantLinks(item)).filter((f) =>
      new RegExp(`^${base}\\d*$`).test(f),
    ).length;
    return taken > 0 ? `${base}${taken + 1}` : base;
  }

  // -------------------------------------------------------------------------
  // Changes of the actor
  // -------------------------------------------------------------------------
  async refresh(): Promise<void> {
    if (this.input.actor.type === 'character') await this.followLevel();
    const { choose } = this;
    // The rules that check themselves again ask nothing
    this.choose = null;
    await this.regrant();
    this.choose = choose;
    await this.followStages();
  }

  /** The effects of an affliction come and go with its stages; meanwhile nobody can take them off. */
  private async followStages(): Promise<void> {
    for (const { item, gone, due, isAnew } of strayStageEffects(this.items)) {
      if (isAnew) this.put(withPf2eFlags(item, { [DECLINED]: null }));
      if (gone.length > 0) {
        const left = Object.entries(grantLinks(item)).filter(
          ([, link]) => !gone.some((it) => it.id === link.id),
        );
        this.put(withPf2eFlags(this.find(item.id)!, { itemGrants: Object.fromEntries(left) }));
        this.drop(gone.map((it) => it.id));
      }
      for (const uuid of due) {
        const source = await this.resolve(uuid);
        if (source?.type !== 'effect' || this.isImmune(source)) continue;
        this.comesWithStage = true;
        const { id } = await this.create(
          withPf2eFlags(
            withSystem(stamped(source), {
              duration: { value: -1, unit: 'unlimited', expiry: null, sustained: false },
            }),
            { grantedBy: { id: item.id, onDelete: 'cascade' } },
          ),
          1,
        );
        this.comesWithStage = false;
        const holder = this.find(item.id)!;
        const made = this.find(id);
        if (!made) {
          // The question was closed: it is not asked again while the stage lasts
          const { stage } = statusOf(item);
          const uuids = [...declinedOf(holder).uuids, uuid];
          this.put(withPf2eFlags(holder, { [DECLINED]: { stage, uuids } }));
          continue;
        }
        this.put(withPf2eFlags(made, { [STAGE_EFFECT]: uuid }));
        const links = { ...grantLinks(holder), [`stage-${id}`]: { id, onDelete: 'restrict' } };
        this.put(withPf2eFlags(holder, { itemGrants: links }));
      }
    }
  }

  /** `reevaluateOnUpdate` */
  private async regrant(): Promise<void> {
    for (const { id } of [...this.items]) {
      const rules = this.find(id) ? rulesOf(this.find(id)!) : [];
      for (const [index, rule] of rules.entries()) {
        if (
          rule.key !== 'GrantItem' ||
          !rule.reevaluateOnUpdate ||
          rule.inMemoryOnly ||
          rule.ignored
        )
          continue;
        const item = this.find(id);
        if (!item) break;
        const granted = this.find(grantLinks(item)[str(rule.flag)]?.id);
        if (granted) {
          if (!this.passes(rule, this.contextOf(item))) this.drop([granted.id]);
          continue;
        }
        const [next, done] = await this.grant(item, rule, 0);
        if (next === item) continue;
        this.put(
          withSystem(next, { rules: rulesOf(next).map((r, i) => (i === index ? done : r)) }),
        );
      }
    }
  }
}

function isCopyOf(item: ItemDocument, source: ItemDocument): boolean {
  if (item.type !== source.type) return false;
  const [a, b] = [sourceIdOf(item), sourceIdOf(source)];
  const id = (uuid: string): string => uuid.slice(uuid.lastIndexOf('.') + 1);
  return a && b ? id(a) === id(b) : itemSlugOf(item) === itemSlugOf(source);
}

/** `null` = a question was closed: nothing is added. */
export async function addItem(input: AddItemInput): Promise<ActorItemsChange | null> {
  const creation = new Creation(input, input.choose);
  try {
    await creation.add(input);
  } catch (error) {
    if (error instanceof Cancelled) return null;
    throw error;
  }
  return creation.result();
}

/**
 * Gear that other creatures hand over (`ActorInventory#add` with `stack`): each bundle is a thing with
 * what goes along with it. Nothing is asked, and equal things make one stack.
 */
export async function receiveGear(
  input: CreationInput,
  bundles: readonly (readonly ItemDocument[])[],
  place: Pick<AddItemInput, 'containerId' | 'newStack'> = {},
): Promise<ActorItemsChange> {
  const creation = new Creation(input, null, true);
  for (const [source, ...companions] of bundles) {
    if (source) await creation.add({ ...place, source, companions });
  }
  return creation.result();
}

/** Effect of a stage: the reference it was made from. */
const STAGE_EFFECT = 'stageEffect';

/** Effects of a stage whose question the user has closed: they stay away while the stage lasts. */
const DECLINED = 'declinedStageEffects';
const declinedOf = (item: ItemDocument): { stage: number | null; uuids: readonly string[] } => {
  const { stage, uuids } = rec(pf2eFlags(item)[DECLINED]);
  return {
    stage: typeof stage === 'number' ? stage : null,
    uuids: Array.isArray(uuids) ? uuids.map(String) : [],
  };
};

/** Afflictions whose effects on the creature are not those of the current stage. */
const strayStageEffects = (
  items: readonly ItemDocument[],
): { item: ItemDocument; gone: ItemDocument[]; due: string[]; isAnew: boolean }[] =>
  items.flatMap((item) => {
    if (item.type !== 'affliction') return [];
    const declined = declinedOf(item);
    const isAnew = declined.stage !== null && declined.stage !== statusOf(item).stage;
    const wanted = (activeStageOf(item)?.effects ?? []).map(({ uuid }) => uuid);
    const own = items.filter(
      (it) => granterLink(it)?.id === item.id && str(pf2eFlags(it)[STAGE_EFFECT]),
    );
    const refOf = (it: ItemDocument): string => str(pf2eFlags(it)[STAGE_EFFECT]);
    const gone = own.filter((it) => !wanted.includes(refOf(it)));
    const due = wanted.filter(
      (uuid) => !own.some((it) => refOf(it) === uuid) && (isAnew || !declined.uuids.includes(uuid)),
    );
    return gone.length + due.length > 0 || isAnew ? [{ item, gone, due, isAnew }] : [];
  });

const reevaluates = (item: ItemDocument): boolean =>
  rulesOf(item).some((r) => r.key === 'GrantItem' && r.reevaluateOnUpdate && !r.inMemoryOnly);

/** A class whose features are not those of the level of the character. */
const isBehind = (actor: ActorDocument): boolean =>
  actor.type === 'character' &&
  actor.items.some((it) => it.type === 'class' && pf2eFlags(it)[FEATURES_LEVEL] !== levelOf(actor));

/**
 * Items that follow the state of the actor: features of the class by level, and grants that check
 * themselves again (creeds of a warpriest at level 5, 9…), effects of the stage of an affliction. Gives
 * those that have become due and takes back the others. `null` = nothing to change.
 */
export async function refreshGrants(
  input: CreationInput & { readonly choose?: Choose },
): Promise<ActorItemsChange | null> {
  const { actor } = input;
  const isDue =
    isBehind(actor) || actor.items.some(reevaluates) || strayStageEffects(actor.items).length > 0;
  if (!RULE_ACTORS.has(actor.type) || !isDue) return null;
  const creation = new Creation(input, input.choose ?? null, true);
  await creation.refresh();
  const change = creation.result();
  return change.create.length + change.update.length + change.remove.length > 0 ? change : null;
}

/** Items to remove together with `ids`; `prevented` when a rule holds one of them. */
export function removeItems(
  actor: ActorDocument,
  ids: readonly string[],
  locale: Locale,
): ActorItemsChange {
  const plan = planRemoval(actor.items, ids);
  return {
    create: [],
    update: plan.update,
    remove: [...plan.remove],
    notices: plan.prevented.map(({ item, by }) => ({
      level: 'warning',
      text:
        locale === 'ru'
          ? `Удаление «${item.name}» предотвращено: «${by.name}».`
          : `Removal of ${item.name} is prevented by ${by.name}.`,
    })),
  };
}
