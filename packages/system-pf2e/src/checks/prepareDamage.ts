import type {
  ActorDocument,
  ChatCardOutcomeNote,
  RollDamageRef,
  RollInspectionPart,
} from '@delve/shared';
import type {
  DamageDiceRow,
  DamageModifierRow,
  DamagePrepareInput,
  PendingCheck,
  PreparedDamage,
} from '@delve/sdk';
import { formatTraitLabel } from '../compendium/index.js';
import { DAMAGE_TYPE_LABELS, type DamageCategory, type DamageType } from '../constants/index.js';
import {
  createDamageFormula,
  DAMAGE_MATERIALS,
  damageModifierOf,
  passes,
  stackDamageModifiers,
  strikeDamage,
  type DamageDie,
  type DamageParts,
} from '../damage/index.js';
import { pf2eEffectLibrary } from '../effects/index.js';
import { BLAST_OPTIONS, blastDamage, prepareBlast } from '../hud/blasts.js';
import { spellCast, spellDamage } from '../magic/spellDamage.js';
import type { DamageDieSize } from '../rules/elements/index.js';
import type { Pf2eModifierInput } from '../rules/modifiers/index.js';
import { attackEffectNotes } from './attackEffectNotes.js';
import { buildContext, derivedOf } from './context.js';
import { inspection } from './inspection.js';
import { modifierTypeOf } from './stacking.js';
import { findStrike, readyActor } from './strikes.js';
import { NO_CREATURE, textDamage } from './textDamage.js';

/**
 * One way for the damage of every attack and spell, as `WeaponDamagePF2e`, `SpellPF2e#getDamage` and
 * `ElementalBlast#damage` of `foundryvtt/pf2e`: the dice and modifiers against this very target, what the
 * player changed in the dialog, the formula and the notes of the card.
 */

type Locale = 'ru' | 'en';
type Outcome = NonNullable<RollDamageRef['outcome']>;

/** What deals the damage, as the creature has it now. */
interface DamageSource {
  readonly name: string;
  readonly domains: readonly string[];
  /** Options of the action, known before the target. */
  readonly options: readonly string[];
  readonly itemOptions: readonly string[];
  readonly traits: readonly string[];
  readonly itemTraits: readonly string[];
  readonly isMelee: boolean;
  /** The damage of an attack: it knows its target. */
  readonly isAttack: boolean;
  readonly outcome: Outcome | null;
  readonly range: { readonly feet: number; readonly increment: boolean } | null;
  readonly parts: (given: Iterable<string>, target: unknown) => DamageParts | null;
}

const MATERIALS: ReadonlySet<string> = new Set(DAMAGE_MATERIALS);
const slugOf = (outcome: string): string => outcome.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function sourceOf(
  actor: ActorDocument,
  ref: RollDamageRef,
  { link, item: held }: Pick<DamagePrepareInput, 'link' | 'item'>,
  locale: Locale,
): DamageSource | null {
  const { synthetics } = derivedOf(actor);
  switch (ref.source) {
    case 'strike': {
      const found = findStrike(actor, ref.item, ref.usage);
      if (!found) return null;
      const { source } = found.strike.damage;
      const feet = found.increment ?? found.maxRange;
      return {
        name: found.name,
        domains: source.domains,
        options: ['action:strike', 'self:action:slug:strike'],
        itemOptions: source.options.filter((option) => option.startsWith('item:')),
        traits: ['attack', ...found.actionTraits],
        // Materials have marks of their own
        itemTraits: source.traits.filter((trait) => !MATERIALS.has(trait)),
        isMelee: !found.isRanged,
        isAttack: true,
        outcome: ref.outcome ?? 'success',
        range: feet ? { feet, increment: found.increment !== null } : null,
        parts: (given, target) => strikeDamage(source, synthetics, given, { target, locale }),
      };
    }
    case 'spell': {
      const cast = spellCast(actor, ref, held);
      return (
        cast && {
          name: cast.spell.name,
          domains: cast.domains,
          options: ['action:cast-a-spell', 'self:action:slug:cast-a-spell'],
          itemOptions: cast.itemOptions,
          traits: cast.traits,
          itemTraits: [],
          isMelee: cast.isAttack && cast.isMelee,
          isAttack: cast.isAttack,
          // A critical hit with a spell doubles the damage when it is applied
          outcome: cast.isAttack ? 'success' : null,
          range: null,
          parts: (given, target) => spellDamage(actor, cast, given, { target, locale }),
        }
      );
    }
    case 'blast': {
      const isMelee = ref.usage !== 'ranged';
      const blast = prepareBlast(actor, ref.item, isMelee, ref, locale);
      return (
        blast && {
          name: blast.name,
          domains: blast.damageDomains,
          options: [...BLAST_OPTIONS, ...blast.options],
          itemOptions: blast.itemOptions,
          traits: blast.traits,
          itemTraits: [],
          isMelee,
          isAttack: true,
          outcome: ref.outcome ?? 'success',
          range: isMelee ? null : { feet: blast.data.range, increment: blast.data.hasIncrement },
          parts: (given, target) => blastDamage(actor, blast, given, { target, locale }),
        }
      );
    }
    case 'text': {
      const damage = link ? textDamage(link, actor === NO_CREATURE ? null : actor, locale) : null;
      return (
        damage && {
          ...damage,
          itemTraits: [],
          isMelee: false,
          // The text does not know whom it hits
          isAttack: false,
          outcome: damage.isAttack ? 'success' : null,
          range: null,
        }
      );
    }
  }
}

// --- What the dialog shows ------------------------------------------------------------------------------

const diceText = (number: number, locale: Locale): string =>
  locale === 'ru'
    ? `${number > 0 ? '+' : ''}${number} к числу костей`
    : `${number > 0 ? '+' : ''}${number} dice`;

const valueText = (die: DamageDie, locale: Locale): string =>
  die.diceNumber && die.dieSize
    ? `${die.diceNumber}${die.dieSize}`
    : die.diceNumber
      ? diceText(die.diceNumber, locale)
      : '';

function overrideText(die: DamageDie, locale: Locale): string {
  const { override } = die;
  if (!override) return '';
  const { diceNumber, dieSize } = override;
  const instead =
    diceNumber && dieSize
      ? `${diceNumber}${dieSize}`
      : diceNumber
        ? locale === 'ru'
          ? `число костей ${diceNumber}`
          : `${diceNumber} dice`
        : (dieSize ?? '');
  const parts = [
    override.upgrade ? (locale === 'ru' ? 'Увеличить кость' : 'Upgrade Die Size') : '',
    override.downgrade ? (locale === 'ru' ? 'Уменьшить кость' : 'Downgrade Die Size') : '',
    instead ? (locale === 'ru' ? `Замена: ${instead}` : `Override: ${instead}`) : '',
  ].filter(Boolean);
  // Only the type changes: its icon says the rest
  return parts.join(' + ') || (locale === 'ru' ? 'Замена' : 'Override');
}

/** Names repeat (two runes with one slug); the dialog needs to tell the rows apart. */
function uniqueNames(prefix = ''): (slug: string) => string {
  const seen = new Map<string, number>();
  return (slug) => {
    const count = (seen.get(slug) ?? 0) + 1;
    seen.set(slug, count);
    return `${prefix}${slug}${count === 1 ? '' : `-${count}`}`;
  };
}

type NamedDie = DamageDie & { readonly key: string };

const isType = (type: string | null | undefined): type is DamageType =>
  !!type && type in DAMAGE_TYPE_LABELS;
const typeOf = (type: string | null | undefined): DamageType | null => (isType(type) ? type : null);
const categoryOf = (category: string | null | undefined): DamageCategory | null =>
  category === 'persistent' || category === 'precision' || category === 'splash' ? category : null;

function editedDice(parts: DamageParts, input: DamagePrepareInput): NamedDie[] {
  const { off = [], on = [], dice = [] } = input.edits ?? {};
  const name = uniqueNames('die:');
  return [
    ...parts.dice,
    ...dice.map((die): DamageDie => ({
      slug: 'added',
      label: die.label,
      diceNumber: Math.max(1, Math.min(99, Math.trunc(die.number) || 1)),
      dieSize: ([4, 6, 8, 10, 12].includes(die.faces) ? `d${die.faces}` : 'd6') as DamageDieSize,
      damageType: typeOf(die.damageType),
      category: categoryOf(die.category),
    })),
  ].map((die) => {
    const key = name(die.slug);
    return {
      ...die,
      key,
      enabled: on.includes(key) || (!off.includes(key) && die.enabled !== false),
    };
  });
}

function editedModifiers(parts: DamageParts, input: DamagePrepareInput): Pf2eModifierInput[] {
  const { off = [], on = [], added = [] } = input.edits ?? {};
  const name = uniqueNames();
  return [
    ...parts.modifiers.map((mod): Pf2eModifierInput => ({
      ...mod,
      ability: mod.ability ?? undefined,
      predicate: undefined,
      enabled:
        mod.suppressionReason === 'disabled' || mod.suppressionReason === 'predicate-failed'
          ? false
          : undefined,
    })),
    ...added.map((mod, i): Pf2eModifierInput => ({
      slug: `added-${i + 1}`,
      label: mod.label,
      type: modifierTypeOf(mod.type),
      modifier: mod.value,
      damageType: typeOf(mod.damageType),
      damageCategory: categoryOf(mod.category),
    })),
  ].map((mod) => {
    const slug = name(mod.slug);
    return {
      ...mod,
      slug,
      enabled: on.includes(slug) ? undefined : off.includes(slug) ? false : mod.enabled,
    };
  });
}

// --- What the inspector shows ---------------------------------------------------------------------------

const criticalOf = (critical: boolean | null | undefined): { critical?: boolean } =>
  typeof critical === 'boolean' ? { critical } : {};

function dicePart(die: NamedDie, locale: Locale): RollInspectionPart {
  const value = valueText(die, locale);
  return {
    kind: 'dice',
    slug: die.slug,
    label: die.label,
    value: [die.dieSize && value ? `+${value}` : value, overrideText(die, locale)]
      .filter(Boolean)
      .join(' '),
    enabled: die.enabled !== false,
    ...(die.damageType ? { damageType: die.damageType } : {}),
    ...(die.category ? { category: die.category } : {}),
    ...criticalOf(die.critical),
  };
}

const modifierPart = (
  mod: ReturnType<typeof stackDamageModifiers>[number],
  locale: Locale,
): RollInspectionPart => ({
  kind: 'modifier',
  slug: mod.slug,
  label: damageModifierOf(mod, locale).label,
  value: mod.modifier < 0 ? String(mod.modifier) : `+${mod.modifier}`,
  type: mod.type,
  enabled: !mod.ignored,
  ...(mod.damageType ? { damageType: mod.damageType } : {}),
  ...(mod.damageCategory ? { category: mod.damageCategory } : {}),
  ...criticalOf(mod.critical),
});

/** Overrides of the number of dice first, then larger dice, then the rest. */
const overrideRank = ({ override }: DamageDie): number =>
  override?.diceNumber ? 0 : override?.upgrade || override?.downgrade || override?.dieSize ? 1 : 2;

// --- The damage -----------------------------------------------------------------------------------------

export function prepareDamage(input: DamagePrepareInput): PreparedDamage | PendingCheck | null {
  const { damage: ref, locale, edits = {} } = input;
  const owner = input.self.actor;
  if (!owner && ref.source !== 'text') return null;
  const roller = owner ? readyActor(owner) : NO_CREATURE;
  const before = sourceOf(roller, ref, input, locale);
  if (!before) return null;

  const { outcome } = before;
  const base = [
    ...(ref.options ?? []),
    ...before.options,
    ...before.traits,
    ...(outcome ? [`check:outcome:${slugOf(outcome)}`] : []),
    ...(ref.map ? [`map:increases:${ref.map}`] : []),
  ];
  const context = buildContext(
    input,
    roller,
    before.isAttack && input.target.actor ? readyActor(input.target.actor) : null,
    {
      role: 'origin',
      domains: before.domains,
      options: base,
      itemOptions: before.itemOptions,
      traits: before.traits,
      melee: before.isMelee ? before.itemTraits : null,
    },
  );
  if ('missing' in context) return { pending: pf2eEffectLibrary.load(context.missing) };

  const source = sourceOf(owner ? context.self : roller, ref, input, locale) ?? before;
  const besides =
    ref.source === 'strike' && context.self.type === 'npc'
      ? attackEffectNotes(context.self, ref.item, locale)
      : { notes: [] };
  if ('missing' in besides) return { pending: pf2eEffectLibrary.load(besides.missing) };
  const { synthetics, rollOptions = [] } = derivedOf(context.self);
  const parts = source.parts(
    [...rollOptions, ...base, ...context.options],
    targetData(context.opposer),
  );
  if (!parts) return null;

  const critical = outcome === 'criticalSuccess';
  const dice = editedDice(parts, input);
  const resolved = stackDamageModifiers(editedModifiers(parts, input), parts.options);
  const critRule = input.getSetting?.('critRule') === 'doubledice' ? 'doubledice' : 'doubledamage';
  const { kinds, maxIncreases } = parts;
  const options = { degree: outcome ?? 'success', critRule, locale } as const;
  const built = createDamageFormula(
    {
      base: parts.base,
      dice,
      modifiers: resolved.map((mod) => damageModifierOf(mod, locale)),
      maxIncreases,
      kinds,
    },
    options,
  );

  const seen = (part: { readonly critical?: boolean | null }): boolean =>
    critical || part.critical !== true;
  const rowOf = (die: NamedDie, override: boolean): DamageDiceRow => ({
    slug: die.key,
    label: die.label,
    value: override ? overrideText(die, locale) : valueText(die, locale),
    damageType: (override ? die.override?.damageType : null) ?? die.damageType ?? null,
    category: die.category ?? null,
    enabled: die.enabled !== false,
    ...(override ? { override } : {}),
    ...(die.enabled === false && die.hideIfDisabled && !edits.off?.includes(die.key)
      ? { hidden: true }
      : {}),
  });
  const visible = dice.filter(seen);

  const incorporeal = parts.options.has('target:trait:incorporeal');
  const touches = ['ghost-touch', 'astral', 'greater-astral'].some((rune) =>
    parts.options.has(`item:rune:property:${rune}`),
  );
  const { range } = source;
  const notes = [
    ...(input.notes ?? []),
    ...parts.notes
      .filter((note) => fits(note.outcomes, outcome) && passes(note.predicate, parts.options))
      .map((note): ChatCardOutcomeNote => ({ title: note.title[locale], text: note[locale] })),
    ...(synthetics?.rollNotes ?? [])
      .filter((note) => source.domains.includes(note.selector))
      .filter((note) => fits(note.outcome, outcome) && passes(note.predicate, parts.options))
      .map((note): ChatCardOutcomeNote => ({
        text: note.text[locale],
        ...(note.title ? { title: note.title[locale] } : {}),
        ...(note.visibility ? { visibility: note.visibility } : {}),
      })),
    ...besides.notes,
  ];
  const { ignoredResistances = [], redirect = [] } = parts.bypass;
  // Everything about the creatures themselves is read again when the damage is applied
  const known = new Set(rollOptions);
  const about = [...parts.options].filter(
    (option) => base.includes(option) || (!known.has(option) && !/^target(?::|$)/.test(option)),
  );

  return {
    name: source.name,
    critical,
    base: createDamageFormula({ base: parts.base, kinds }, { locale })?.formula ?? '0',
    formula: built?.formula ?? '',
    dice: [
      ...visible
        .filter((die) => die.override)
        .sort((a, b) => overrideRank(a) - overrideRank(b))
        .map((die) => rowOf(die, true)),
      // Fatal dice replace the dice of the weapon and add one more
      ...visible
        .filter((die) => !die.override || die.dieSize || die.diceNumber)
        .map((die) => rowOf(die, false)),
    ],
    modifiers: resolved.filter(seen).map((mod): DamageModifierRow => ({
      slug: mod.slug,
      label: damageModifierOf(mod, locale).label,
      type: mod.type,
      modifier: mod.modifier,
      enabled: !mod.ignored,
      ignored: mod.suppressionReason === 'disabled' || mod.suppressionReason === 'predicate-failed',
      damageType: mod.damageType ?? null,
      category: mod.damageCategory ?? null,
      ...(mod.ignored && mod.hideIfDisabled && !edits.off?.includes(mod.slug)
        ? { hidden: true }
        : {}),
    })),
    traits: source.traits,
    itemTraits: source.itemTraits,
    breakdown: built?.breakdown ?? [],
    tags: [
      ...(range
        ? [
            range.increment
              ? locale === 'ru'
                ? `Шаг дистанции ${range.feet} фт`
                : `Range Increment ${range.feet} ft.`
              : locale === 'ru'
                ? `Дальность ${range.feet} фт`
                : `Range ${range.feet} ft.`,
          ]
        : []),
      ...parts.materials.map((material) => formatTraitLabel(material, locale)),
      ...(touches && incorporeal ? [locale === 'ru' ? 'Призрачное касание' : 'Ghost Touch'] : []),
    ],
    notes,
    ...(ignoredResistances.length + redirect.length > 0 || (critical && critRule === 'doubledice')
      ? {
          bypass: {
            ...(ignoredResistances.length > 0 ? { ignoredResistances } : {}),
            ...(redirect.length > 0 ? { redirect } : {}),
            ...(critical && critRule === 'doubledice' ? { critRule } : {}),
          },
        }
      : {}),
    options: about,
    inspect: {
      ...inspection('damage-roll', source.domains, parts.options),
      parts: [
        ...dice.map((die) => dicePart(die, locale)),
        ...resolved.map((mod) => modifierPart(mod, locale)),
      ],
    },
    ...(outcome ? { outcome } : {}),
    aimed: source.isAttack,
    ...(built
      ? {}
      : { warning: locale === 'ru' ? 'Урона при таком исходе нет' : 'No damage for this outcome' }),
  };
}

const fits = (outcomes: readonly string[] | undefined, outcome: Outcome | null): boolean =>
  !outcomes?.length || (outcome !== null && outcomes.includes(outcome));

/** `@target` of the rules. */
function targetData(actor: ActorDocument | null): unknown {
  if (!actor) return null;
  const derived = (actor.system.derived ?? {}) as { level?: number; effectiveLevel?: number };
  const conditions = Object.entries(rec(actor.system.conditions)).map(([slug, value]) => [
    slug,
    { badge: { value: typeof value === 'number' ? value : null } },
  ]);
  return {
    ...actor,
    level: derived.level ?? derived.effectiveLevel ?? 0,
    conditions: Object.fromEntries(conditions) as unknown,
  };
}

const rec = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
