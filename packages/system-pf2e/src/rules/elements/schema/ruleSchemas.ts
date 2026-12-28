import {
  ARMOR_CATEGORIES,
  ATTRIBUTE_ABBREVIATIONS,
  CREATURE_SIZES,
  DAMAGE_CATEGORIES,
  DAMAGE_TYPES,
  MAGIC_TRADITIONS,
  SENSE_ACUITIES,
  SENSE_TYPES,
  WEAPON_CATEGORIES,
} from '../../../constants/index.js';
import { PF2E_ITEM_TYPES } from '../../../schemas/items.js';
import { MODIFIER_TYPES } from '../../modifiers/modifier.js';
import {
  alpha,
  bool,
  choice,
  color,
  isObject,
  json,
  list,
  num,
  obj,
  oneOf,
  predicate,
  record,
  slug,
  str,
  text,
  union,
  value,
  type Bilingual,
  type FieldChoices,
  type RawRule,
  type RuleField,
  type RuleFields,
} from './fields.js';

/** Schemas of the 40 rule elements of `foundryvtt/pf2e` (`module/rules/rule-element`). */

export interface RuleSchema {
  /** Name of the kind of rule (`PF2E.RuleElement`). */
  readonly name: Bilingual;
  readonly fields: RuleFields;
  /** Checks of several fields against each other (`validateJoint`). */
  readonly joint?: (rule: RawRule) => Bilingual | null;
}

const say = (ru: string, en: string): Bilingual => ({ ru, en });

/** `AELikeRuleElement.CHANGE_MODE_DEFAULT_PRIORITIES`. */
export const MODE_PRIORITIES: Readonly<Record<string, number>> = {
  multiply: 10,
  add: 20,
  subtract: 20,
  remove: 20,
  downgrade: 30,
  upgrade: 40,
  override: 50,
};
const MODES = Object.keys(MODE_PRIORITIES);
const PHASES = ['applyAEs', 'beforeDerived', 'afterDerived', 'beforeRoll'];
const DEGREES = ['criticalFailure', 'failure', 'success', 'criticalSuccess'];
const SAVES = ['fortitude', 'reflex', 'will'];
const TYPES_OF_MODIFIERS = [...MODIFIER_TYPES, 'potency'];

const priority = (initial: number | ((rule: RawRule) => number)): RuleField =>
  num({ required: true, nullable: false, integer: true, initial });
const priorityByMode = (more = 0): RuleField =>
  priority((rule) => (MODE_PRIORITIES[String(rule.mode)] ?? 50) + more);

/** Fields every rule has (`RuleElement.defineSchema`). */
const base = (order: RuleField = priority(100)): RuleFields => ({
  key: text(),
  slug: slug({ required: true }),
  label: str({ blank: false }),
  priority: order,
  ignored: bool(),
  predicate: predicate(),
  requiresEquipped: bool({ required: false, nullable: true, initial: null }),
  requiresInvestment: bool({ required: false, nullable: true, initial: null }),
  spinoff: slug({ nullable: false, initial: undefined }),
});

const strings = (options: Parameters<typeof list>[1] = {}): RuleField => list(text(), options);
const flag = (): RuleField => bool({ required: false, initial: undefined });
const off = (): RuleField => bool({ required: false, initial: false });
const optional = (options: Parameters<typeof value>[0] = {}): RuleField =>
  value({ required: false, nullable: true, initial: null, ...options });

const ALTERED_PROPERTIES: FieldChoices = [
  'ac-bonus',
  'area',
  'area-size',
  'badge-max',
  'badge-value',
  'bulk',
  'capacity',
  'category',
  'check-penalty',
  'damage-dice-faces',
  'damage-dice-number',
  'damage-type',
  'defense-passive',
  'description',
  'dex-cap',
  'focus-point-cost',
  'grade',
  'group',
  'hardness',
  'hp-max',
  'material-type',
  'pd-recovery-dc',
  'persistent-damage',
  'rarity',
  'range-increment',
  'range-max',
  'frequency-max',
  'frequency-per',
  'other-tags',
  'name',
  'runes-potency',
  'runes-resilient',
  'runes-striking',
  'speed-penalty',
  'strength',
  'traits',
];
const alteration: RuleFields = {
  mode: oneOf(MODES),
  property: oneOf(ALTERED_PROPERTIES),
  fromEquipment: bool({ initial: true }),
  value: value({ required: false, nullable: true }),
};
const alterations = (): RuleField => list(obj(alteration), { strict: true });

const preselectChoices = (): RuleField =>
  record(
    union([text({ strict: true }), num({ required: true, nullable: false, strict: true })]),
    undefined,
    {
      nullable: true,
      initial: null,
    },
  );

const removeAfterRoll = (): RuleField =>
  union(
    [
      str({ choices: ['if-enabled'], strict: true }),
      bool({ required: false, initial: undefined, strict: true }),
      predicate({ required: false }),
    ],
    { required: false, initial: false },
  );

const exceptions = (): RuleField =>
  list(
    union([
      text({ strict: true }),
      obj({ definition: predicate(), label: text({ strict: true }) }),
    ]),
    { strict: true },
  );
const iwr = (more: RuleFields = {}): RuleFields => ({
  ...base(),
  mode: oneOf(['add', 'remove'], { initial: 'add' }),
  type: strings({ min: 1 }),
  definition: predicate({ required: false }),
  exceptions: exceptions(),
  override: bool(),
  ...more,
});
const typesOf = (rule: RawRule): unknown[] => [rule.type ?? []].flat();
function iwrJoint(rule: RawRule): Bilingual | null {
  const types = typesOf(rule);
  if (types.includes('custom')) {
    if (types.length > 1) {
      return say(
        'type: «custom» нельзя сочетать с другими видами',
        'type: "custom" may not be included among other types',
      );
    }
    if (!rule.definition) {
      return say(
        'definition: обязательно для своего вида',
        'definition: must be present if defining a custom type',
      );
    }
  } else if (rule.definition) {
    return say(
      'definition: допустимо только для своего вида',
      'definition: may only be present if defining a custom type',
    );
  }
  const except = rule.exceptions;
  return rule.mode === 'remove' && Array.isArray(except) && except.length > 0
    ? say(
        'exceptions: нельзя указывать в режиме «remove»',
        'exceptions: may not be included with a mode of "remove"',
      )
    : null;
}

const colorOrUser = (initial: string): RuleField =>
  union([str({ choices: ['user-color'] }), color({ nullable: false, initial: undefined })], {
    initial,
  });
/** `includesSelf` is on when no effect of the aura is aimed at enemies only. */
export const auraIncludesSelf = (effect: RawRule): boolean => effect.affects !== 'enemies';

const auraEffect: RuleFields = {
  uuid: text(),
  affects: oneOf(['allies', 'enemies', 'all'], { initial: 'all' }),
  events: list(oneOf(['enter', 'turn-start', 'turn-end']), { strict: true, initial: ['enter'] }),
  save: obj({ type: oneOf(SAVES), dc: value() }, { nullable: true, initial: null }),
  predicate: predicate(),
  removeOnExit: bool({ initial: true }),
  includesSelf: bool({ initial: auraIncludesSelf, keep: true }),
  alterations: alterations(),
  preselectChoices: preselectChoices(),
};
export const AURA_APPEARANCE: RuleFields = {
  border: obj(
    { color: colorOrUser('#000000'), alpha: alpha({ initial: 0.75 }) },
    { required: false, nullable: true, initial: { color: '#000000', alpha: 0.75 } },
  ),
  highlight: obj(
    { color: colorOrUser('user-color'), alpha: alpha({ required: false, initial: 0.25 }) },
    { required: false, initial: { color: 'user-color', alpha: 0.25 } },
  ),
  texture: obj(
    {
      src: text(),
      alpha: alpha(),
      scale: num({ required: true, nullable: false, positive: true, initial: 1 }),
      translation: obj(
        {
          x: num({ required: true, nullable: false, integer: true }),
          y: num({ required: true, nullable: false, integer: true }),
        },
        { required: false, nullable: true, initial: null },
      ),
      loop: bool({ initial: true }),
      playbackRate: num({ nullable: false, positive: true, max: 4, initial: 1 }),
    },
    { required: false, nullable: true, initial: null },
  ),
};

/** `foundry.data.LightData`, with formulas for the radii. */
export const TOKEN_LIGHT: RuleFields = {
  negative: bool(),
  priority: num({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
  alpha: alpha({ initial: 0.5 }),
  angle: num({ required: true, nullable: false, min: 0, max: 360, initial: 360 }),
  bright: value({ required: false }),
  color: str({ blank: false, nullable: true, initial: null }),
  coloration: num({ required: true, integer: true, initial: 1 }),
  dim: value({ required: false }),
  attenuation: alpha({ initial: 0.5 }),
  luminosity: num({ required: true, nullable: false, initial: 0.5, min: -1, max: 1 }),
  saturation: num({ required: true, nullable: false, initial: 0, min: -1, max: 1 }),
  contrast: num({ required: true, nullable: false, initial: 0, min: -1, max: 1 }),
  shadows: num({ required: true, nullable: false, initial: 0, min: 0, max: 1 }),
  animation: obj({
    type: str({ nullable: true, blank: false, initial: null }),
    speed: num({ required: true, nullable: false, integer: true, initial: 5, min: 0, max: 10 }),
    intensity: num({ required: true, nullable: false, integer: true, initial: 5, min: 1, max: 10 }),
    reverse: bool(),
  }),
  darkness: obj({ min: alpha({ initial: 0 }), max: alpha({ initial: 1 }) }),
};

/** What the new value of a damage alteration has to be (`value.validate`). */
function alteredDamage(raw: unknown, rule: RawRule): Bilingual | null {
  if (typeof raw === 'string' && /^\{\w+\|.+\}$/.test(raw)) return null;
  if (rule.property === 'damage-type') {
    return DAMAGE_TYPES.includes(raw as (typeof DAMAGE_TYPES)[number])
      ? null
      : say(
          'нужен вид урона или то, что в него превратится',
          'must be a damage type or resolvable to one',
        );
  }
  if (rule.property !== 'dice-faces' && rule.property !== 'dice-number') return null;
  if (typeof raw === 'string' && /@.+\..+/.test(raw)) return null;
  const amount = Number(raw);
  if (!Number.isInteger(amount)) {
    return say(
      'нужно целое число или то, что в него превратится',
      'must be an integer or resolvable to one',
    );
  }
  return rule.property === 'dice-faces' &&
    rule.mode === 'override' &&
    ![4, 6, 8, 10, 12].includes(amount)
    ? say('граней может быть 4, 6, 8, 10 или 12', 'must override dice faces to 4, 6, 8, 10, or 12')
    : null;
}

const isFilled = (it: unknown): boolean =>
  it !== undefined && it !== null && it !== false && it !== '';
const isEmptyList = (it: unknown): boolean =>
  it === undefined || (Array.isArray(it) && it.length === 0);

export const PF2E_RULE_SCHEMAS: Readonly<Record<string, RuleSchema>> = {
  ActiveEffectLike: {
    name: say('Подобное активному эффекту', 'ActiveEffect-Like'),
    fields: {
      ...base(priorityByMode()),
      testDomains: strings({ required: false }),
      mode: oneOf(MODES),
      path: text(),
      phase: oneOf(PHASES, { required: false, initial: 'applyAEs' }),
      value: value({ nullable: true }),
      merge: flag(),
    },
    joint: (rule) => {
      if (!rule.merge) return null;
      if (rule.mode !== 'override') {
        return say(
          'mode: при merge нужен режим «override»',
          'mode must be "override" if merge is true',
        );
      }
      return isObject(rule.value)
        ? null
        : say('value: при merge нужен объект', 'value must be an object if merge is true');
    },
  },
  ActorTraits: {
    name: say('Черты персонажа', 'Actor Traits'),
    fields: { ...base(priority(51)), add: strings(), remove: strings() },
  },
  AdjustDegreeOfSuccess: {
    name: say('Изменение степени успеха', 'Adjust Degree of Success'),
    fields: {
      ...base(),
      selector: union([text({ strict: true }), strings({ strict: true })]),
      affects: oneOf(['self', 'origin', 'target'], { initial: 'self' }),
      adjustment: record(
        oneOf([
          'one-degree-better',
          'one-degree-worse',
          'two-degrees-better',
          'two-degrees-worse',
          'to-critical-failure',
          'to-failure',
          'to-success',
          'to-critical-success',
        ]),
        ['all', ...DEGREES],
      ),
    },
  },
  AdjustModifier: {
    name: say('Изменение модификатора', 'Adjust Modifier'),
    fields: {
      ...base(priorityByMode()),
      // `suppress` stands for a mode, too
      mode: oneOf(MODES, {
        initial: (rule: RawRule) => (rule.suppress ? 'override' : undefined),
      }),
      selector: str({ blank: false }),
      selectors: strings({ strict: true }),
      relabel: str({ nullable: true, blank: false, initial: null }),
      damageType: str({ nullable: true, blank: false, initial: null }),
      suppress: off(),
      maxApplications: num({ initial: null }),
      value: optional(),
    },
    joint: (rule) => {
      if (rule.suppress === true) {
        return typeof rule.maxApplications === 'number'
          ? say(
              'maxApplications нельзя сочетать с suppress',
              'use of `maxApplications` in combination with `suppress` is not currently supported',
            )
          : null;
      }
      return (rule.value === undefined || rule.value === null) && !rule.damageType
        ? say(
            'value: нужно, если не указан damageType и не включён suppress',
            'value: must be provided unless damageType is provided or suppress is true',
          )
        : null;
    },
  },
  AdjustStrike: {
    name: say('Изменение удара', 'Adjust Strike'),
    fields: {
      ...base(priority(110)),
      mode: oneOf(MODES),
      property: oneOf([
        'materials',
        'property-runes',
        'range-increment',
        'traits',
        'weapon-traits',
      ]),
      definition: predicate(),
      value: value(),
    },
  },
  Aura: {
    name: say('Аура', 'Aura'),
    fields: {
      ...base(),
      radius: value({ initial: 5 }),
      level: optional(),
      traits: strings(),
      effects: list(obj(auraEffect), { strict: true }),
      appearance: obj(AURA_APPEARANCE),
      mergeExisting: bool({ initial: true }),
    },
  },
  BaseSpeed: {
    name: say('Базовая скорость', 'Base Speed'),
    fields: { ...base(), selector: text(), value: value(), force: off() },
  },
  BattleForm: {
    name: say('Боевой облик', 'Battle Form'),
    fields: {
      ...base(),
      overrides: obj({
        traits: list(str()),
        armorClass: obj({
          modifier: value({ required: false, initial: 0 }),
          ignoreCheckPenalty: bool({ initial: true }),
          ignoreSpeedPenalty: bool({ initial: true }),
          ownIfHigher: bool(),
        }),
        tempHP: optional(),
        senses: record(
          obj({
            acuity: oneOf(SENSE_ACUITIES, { required: false }),
            range: num({ positive: true, integer: true }),
          }),
          SENSE_TYPES.flatMap((sense) => [
            sense,
            sense.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase()),
          ]),
          { required: false },
        ),
        size: str({ blank: false }),
        speeds: json({ required: false }),
        skills: json({ required: false }),
        strikes: json({ required: false }),
        immunities: list(json()),
        weaknesses: list(json()),
        resistances: list(json()),
      }),
      brackets: list(
        obj({
          start: num({
            required: true,
            nullable: false,
            integer: true,
            min: 0,
            max: 30,
            initial: 0,
          }),
          value: json(),
        }),
      ),
      ownUnarmed: off(),
      canCast: off(),
      canSpeak: off(),
      hasHands: off(),
    },
  },
  ChoiceSet: {
    name: say('Выбор', 'Choice Set'),
    fields: {
      ...base(),
      choices: union([
        list(json(), { strict: true }),
        json(),
        str({ required: true, strict: true }),
      ]),
      selection: union(
        [
          str({ required: true, strict: true }),
          num({ required: true, nullable: false, strict: true }),
          bool({ strict: true }),
          json(),
        ],
        { required: false, nullable: true },
      ),
      prompt: str({ blank: false, initial: 'PF2E.UI.RuleElements.ChoiceSet.Prompt' }),
      adjustName: union([bool({ strict: true }), str({ required: true, strict: true })], {
        initial: true,
      }),
      allowedDrops: obj(
        {
          label: text({ nullable: true, initial: null }),
          predicate: predicate(),
        },
        { required: false, nullable: true },
      ),
      flag: str({ blank: false }),
      actorFlag: off(),
      rollOption: str({ blank: false, nullable: true, initial: null }),
      allowNoSelection: bool({ required: false, initial: undefined, strict: true }),
      allowCustom: bool({ required: false, initial: undefined, strict: true }),
      customSuffix: str({ blank: false }),
      customLabel: str({ blank: false }),
    },
  },
  CraftingAbility: {
    name: say('Способность к созданию предметов', 'Crafting Ability'),
    fields: {
      ...base(priority(19)),
      resource: str({ nullable: true, blank: false, initial: null }),
      isAlchemical: bool(),
      isDailyPrep: bool(),
      isPrepared: bool(),
      batchSizes: obj(
        {
          default: num({ min: 1, max: 99 }),
          other: list(
            obj({
              quantity: num({
                required: true,
                nullable: false,
                integer: true,
                initial: 2,
                min: 1,
                max: 99,
              }),
              definition: predicate(),
            }),
          ),
        },
        { initial: (rule: RawRule) => ({ default: rule.isAlchemical ? 2 : 1, other: [] }) },
      ),
      maxItemLevel: value({ required: false }),
      maxSlots: value({ required: false }),
      craftableItems: predicate(),
      prepared: list(
        obj({
          uuid: text(),
          quantity: num({ nullable: false }),
          expended: flag(),
          isSignatureItem: flag(),
        }),
      ),
    },
  },
  CreatureSize: {
    name: say('Размер существа', 'Creature Size'),
    fields: {
      ...base(),
      value: value({
        check: (raw) =>
          ['number', 'string'].includes(typeof raw)
            ? null
            : say('нужны число или строка', 'must be a number or a string'),
      }),
      reach: record(value(), ['add', 'upgrade', 'override'], {
        required: false,
        nullable: true,
        initial: null,
      }),
      resizeEquipment: flag(),
      minimumSize: oneOf(CREATURE_SIZES, { required: false }),
      maximumSize: oneOf(CREATURE_SIZES, { required: false }),
    },
  },
  CriticalSpecialization: {
    name: say('Критическая специализация', 'Critical Specialization'),
    fields: {
      ...base(),
      alternate: bool(),
      text: str({ blank: false, nullable: true, initial: null }),
      damageDice: obj(
        {
          number: value(),
          faces: num({ required: true, nullable: false, choices: [4, 6, 8, 10, 12] }),
          damageType: oneOf(DAMAGE_TYPES, { required: false, nullable: true, initial: null }),
          category: oneOf(DAMAGE_CATEGORIES, { required: false, nullable: true, initial: null }),
        },
        { required: false, nullable: true, initial: null },
      ),
      modifier: obj(
        {
          type: oneOf(TYPES_OF_MODIFIERS, { initial: 'untyped' }),
          damageType: oneOf(DAMAGE_TYPES, { required: false, nullable: true, initial: null }),
          category: oneOf(DAMAGE_CATEGORIES, { required: false, nullable: true, initial: null }),
          value: value(),
        },
        { required: false, nullable: true, initial: null },
      ),
    },
    joint: (rule) => {
      const given = ['text', 'damageDice', 'modifier'].find((key) => isFilled(rule[key]));
      if (rule.alternate && !given) {
        return say(
          'alternate: нужно указать text, damageDice или modifier',
          'alternate: must also include at least one of text, damage dice, or modifier',
        );
      }
      return !rule.alternate && given
        ? say(
            `${given}: допустимо только при включённом alternate`,
            `${given}: may only be used if alternate is true`,
          )
        : null;
    },
  },
  DamageAlteration: {
    name: say('Изменение урона', 'Damage Alteration'),
    fields: {
      ...base(),
      selectors: strings({ min: 1 }),
      mode: oneOf(MODES, { initial: 'add' }),
      property: oneOf(['damage-type', 'dice-faces', 'dice-number', 'tags']),
      value: value({ nullable: true, initial: null, check: alteredDamage }),
      relabel: str({ blank: false, nullable: true, initial: null }),
    },
  },
  DamageDice: {
    name: say('Кости урона', 'Damage Dice'),
    fields: {
      ...base(),
      selector: strings(),
      diceNumber: value({ nullable: true, initial: null }),
      dieSize: text({ nullable: true, initial: null }),
      damageType: text({ nullable: true, initial: null }),
      critical: bool({ nullable: true, initial: null }),
      category: oneOf(DAMAGE_CATEGORIES, { nullable: true, initial: null }),
      tags: list(slug({ required: true })),
      override: json({ required: false, nullable: true }),
      hideIfDisabled: bool(),
      battleForm: bool(),
    },
  },
  DexterityModifierCap: {
    name: say('Предел модификатора Ловкости', 'Dexterity Modifier Cap'),
    fields: { ...base(), value: value() },
  },
  EphemeralEffect: {
    name: say('Мимолётный эффект', 'Ephemeral Effect'),
    fields: {
      ...base(),
      affects: oneOf(['target', 'origin'], { initial: 'target' }),
      selectors: strings(),
      uuid: text(),
      adjustName: bool({ initial: true }),
      alterations: list(obj(alteration), { required: false }),
    },
    joint: (rule) =>
      isEmptyList(rule.selectors)
        ? say('нужен хотя бы один селектор', 'must have at least one selector')
        : null,
  },
  FastHealing: {
    name: say('Быстрое исцеление или регенерация', 'Fast Healing/Regeneration'),
    fields: {
      ...base(),
      value: value(),
      type: oneOf(['fast-healing', 'regeneration'], { required: false, initial: 'fast-healing' }),
      details: str({ nullable: true, blank: false, initial: null }),
      deactivatedBy: strings({ required: false }),
    },
    joint: (rule) => {
      if (rule.type === 'regeneration') {
        return rule.details
          ? say(
              'details: только для быстрого исцеления',
              'details is only valid for type fast-healing',
            )
          : null;
      }
      return rule.deactivatedBy
        ? say(
            'deactivatedBy: только для регенерации',
            'deactivatedBy is only valid for type regeneration',
          )
        : null;
    },
  },
  FlatModifier: {
    name: say('Постоянный модификатор', 'Flat Modifier'),
    fields: {
      ...base(),
      selector: strings(),
      type: oneOf(TYPES_OF_MODIFIERS, { initial: 'untyped' }),
      ability: oneOf(ATTRIBUTE_ABBREVIATIONS, { required: false }),
      min: num({ nullable: false }),
      max: num({ nullable: false }),
      force: bool(),
      hideIfDisabled: bool(),
      fromEquipment: bool({ initial: true }),
      damageType: str({ nullable: true, blank: false }),
      damageCategory: oneOf(DAMAGE_CATEGORIES, { required: false }),
      critical: bool({ required: false, nullable: true, initial: null }),
      value: value({ required: false }),
      tags: list(slug({ required: true, nullable: false, initial: undefined }), {
        required: false,
      }),
      removeAfterRoll: removeAfterRoll(),
      battleForm: bool(),
    },
    joint: (rule) => {
      if (isEmptyList(rule.selector)) {
        return say('selector: нужен хотя бы один', 'selector: must have at least 1');
      }
      if (rule.type === 'ability') {
        return rule.ability
          ? null
          : say('ability: нужно указать характеристику', 'ability: must be defined');
      }
      return rule.value === undefined
        ? say('value: не задано', 'value: may not be undefined')
        : null;
    },
  },
  GrantItem: {
    name: say('Выдача предмета', 'Grant Item'),
    fields: {
      // A grant that is never stored comes a little earlier than the other rules
      ...base(priority((rule) => (rule.inMemoryOnly ? 99 : 100))),
      uuid: text(),
      flag: slug({ required: true, camel: true }),
      reevaluateOnUpdate: bool(),
      inMemoryOnly: bool(),
      allowDuplicate: bool({ initial: true }),
      onDeleteActions: obj({
        granter: oneOf(['cascade', 'detach', 'restrict'], { nullable: true, initial: null }),
        grantee: oneOf(['cascade', 'detach', 'restrict'], { nullable: true, initial: null }),
      }),
      preselectChoices: preselectChoices(),
      nestUnderGranter: flag(),
      alterations: alterations(),
      track: bool(),
    },
    joint: (rule) => {
      if (rule.track && !rule.flag) {
        return say(
          'flag: обязателен, если за выданным предметом следят (track)',
          'must have explicit flag set if granted item is tracked',
        );
      }
      return rule.reevaluateOnUpdate && isEmptyList(rule.predicate)
        ? say(
            'reevaluateOnUpdate: нужно непустое условие',
            'reevaluateOnUpdate: must have non-empty predicate',
          )
        : null;
    },
  },
  Immunity: { name: say('Невосприимчивость', 'Immunity'), fields: iwr(), joint: iwrJoint },
  ItemAlteration: {
    name: say('Изменение предмета', 'Item Alteration'),
    fields: {
      ...base(priorityByMode(100)),
      itemId: str({ blank: false }),
      itemType: oneOf(PF2E_ITEM_TYPES, { required: false }),
      battleForm: bool(),
      ...alteration,
    },
    joint: (rule) =>
      rule.itemId || rule.itemType
        ? null
        : say('нужно указать itemId или itemType', 'one of itemId and itemType must be defined'),
  },
  LoseHitPoints: {
    name: say('Потеря Очков здоровья', 'Lose Hit Points'),
    fields: {
      ...base(),
      value: value(),
      reevaluateOnUpdate: off(),
      recoverable: bool({ required: false, initial: true }),
    },
  },
  MartialProficiency: {
    name: say('Владение оружием или защитой', 'Martial Proficiency'),
    fields: {
      ...base(priority(9)),
      kind: oneOf(['attack', 'defense'], { initial: 'attack' }),
      definition: predicate(),
      sameAs: oneOf([...WEAPON_CATEGORIES, ...ARMOR_CATEGORIES], { required: false }),
      maxRank: oneOf(['trained', 'expert', 'master', 'legendary'], { required: false }),
      value: value({ required: false }),
      visible: bool({ required: false, initial: true }),
    },
  },
  MultipleAttackPenalty: {
    name: say('Штраф за множественные атаки', 'Multiple Attack Penalty'),
    fields: { ...base(), selector: text(), value: value() },
  },
  Note: {
    name: say('Примечание', 'Note'),
    fields: {
      ...base(),
      selector: strings({ min: 1 }),
      title: str({ nullable: true, blank: false, initial: null }),
      visibility: oneOf(['gm', 'owner'], { nullable: true, initial: null }),
      outcome: list(oneOf(DEGREES)),
      text: text({ html: true }),
      battleForm: off(),
    },
  },
  Resistance: {
    name: say('Сопротивление', 'Resistance'),
    fields: iwr({ value: value(), doubleVs: exceptions() }),
    joint: iwrJoint,
  },
  RollOption: {
    name: say('Опция броска', 'Roll Option'),
    fields: {
      ...base(priority(50)),
      domain: text({ initial: 'all' }),
      option: text(),
      phase: oneOf(PHASES, { required: false, initial: 'applyAEs' }),
      suboptions: union(
        [
          list(obj({ label: text(), value: text({ strict: true }), predicate: predicate() }), {
            strict: true,
          }),
          obj({ config: text(), predicate: predicate() }),
        ],
        { required: false, initial: [] },
      ),
      mergeable: off(),
      value: value({
        required: false,
        initial: (rule: RawRule) => !rule.toggleable,
        check: (raw) =>
          ['boolean', 'string'].includes(typeof raw)
            ? null
            : say(
                'нужно true, false или строка',
                'must be a boolean, string, or otherwise omitted',
              ),
      }),
      selection: str({ blank: false }),
      toggleable: union(
        [str({ choices: ['totm'] }), bool({ required: false, strict: true, initial: false })],
        { required: false },
      ),
      placement: str(),
      disabledIf: predicate({ required: false }),
      disabledValue: flag(),
      alwaysActive: flag(),
      count: flag(),
      removeAfterRoll: flag(),
    },
    joint: (rule) => {
      const plain = isEmptyList(rule.suboptions);
      const { toggleable } = rule;
      if (!plain && !toggleable) {
        return say(
          'suboptions: только для переключаемой опции',
          'suboptions: must be omitted if not toggleable',
        );
      }
      if (rule.disabledIf && !toggleable) {
        return say(
          'disabledIf: только для переключаемой опции',
          'disabledIf: must be false if not toggleable',
        );
      }
      if (rule.count && toggleable) {
        return say('count: нельзя для переключаемой опции', 'count: must be false if toggleable');
      }
      if (typeof rule.disabledValue === 'boolean' && (!toggleable || !rule.disabledIf)) {
        return say(
          'disabledValue: только для переключаемой опции с условием disabledIf',
          'disabledValue: may only be included if toggleable and there is a disabledIf predicate.',
        );
      }
      if (rule.alwaysActive && (!toggleable || plain)) {
        return say(
          'alwaysActive: только для переключаемой опции с вариантами',
          'alwaysActive: must be false unless toggleable and containing suboptions',
        );
      }
      return rule.placement && !toggleable
        ? say(
            'placement: только для переключаемой опции',
            'placement: may only be present if toggleable',
          )
        : null;
    },
  },
  RollTwice: {
    name: say('Двойной бросок', 'Roll Twice'),
    fields: {
      ...base(),
      selector: strings({ min: 1 }),
      keep: oneOf(['lower', 'higher']),
      removeAfterRoll: flag(),
    },
  },
  Sense: {
    name: say('Чувство', 'Sense'),
    fields: {
      ...base(),
      selector: oneOf(SENSE_TYPES),
      force: off(),
      acuity: oneOf(SENSE_ACUITIES, { required: false }),
      range: value({ required: false }),
    },
  },
  SpecialResource: {
    name: say('Особый запас', 'Special Resource'),
    fields: {
      ...base(priority(18)),
      value: num({ required: true, initial: null }),
      max: value(),
      itemUUID: str({ blank: false }),
      level: optional(),
      renew: choice(['daily', false], { initial: 'daily' }),
    },
  },
  SpecialStatistic: {
    name: say('Особая статистика', 'Special Statistic'),
    fields: {
      ...base(),
      slug: slug({ required: true, nullable: false, initial: undefined }),
      type: oneOf(['simple', 'check', 'attack-roll'], {
        initial: (rule: RawRule) => (rule.itemCasting ? 'attack-roll' : 'check'),
      }),
      extends: str({ required: true, nullable: true, initial: null }),
      attribute: oneOf(ATTRIBUTE_ABBREVIATIONS, { required: false, nullable: true, initial: null }),
      baseModifier: obj(
        {
          mod: num({ integer: true, initial: null }),
          check: num({ integer: true, initial: null }),
          dc: num({ integer: true, initial: null }),
        },
        { required: false, nullable: true, initial: null },
      ),
      itemCasting: obj(
        {
          predicate: predicate(),
          tradition: oneOf(MAGIC_TRADITIONS, { required: false, nullable: true, initial: null }),
        },
        { required: false, nullable: true, initial: null },
      ),
    },
  },
  Strike: {
    name: say('Удар', 'Strike'),
    fields: {
      ...base(),
      category: oneOf(WEAPON_CATEGORIES, { initial: 'unarmed' }),
      group: text({ nullable: true, initial: null }),
      baseType: text({ nullable: true, initial: null }),
      traits: strings(),
      traitToggles: obj({
        modular: num({ required: true, initial: null }),
        versatile: oneOf(DAMAGE_TYPES, { nullable: true, initial: null }),
      }),
      handsHeld: num({ nullable: false, choices: [1, 2], initial: 1 }),
      otherTags: strings({ required: false, initial: [] }),
      range: obj(
        {
          increment: num({ integer: true, min: 5, initial: 5 }),
          max: num({ integer: true, min: 5, initial: null }),
        },
        { required: false, nullable: true, initial: null },
      ),
      damage: obj({
        base: obj({
          damageType: text({ initial: 'bludgeoning' }),
          dice: value({ initial: 1 }),
          die: oneOf(['d4', 'd6', 'd8', 'd10', 'd12'], { initial: 'd4' }),
          modifier: num({ nullable: false, integer: true, initial: 0 }),
        }),
      }),
      img: str(),
      attackModifier: num({ integer: true, positive: true, initial: null }),
      ownIfHigher: bool({ initial: true }),
      replaceAll: flag(),
      replaceBasicUnarmed: flag(),
      battleForm: flag(),
      ability: str({ blank: false, nullable: true, initial: null }),
      options: list(str(), { required: false }),
      fist: off(),
      graspingAppendage: flag(),
    },
  },
  SubstituteRoll: {
    name: say('Замена броска', 'Substitute Roll'),
    fields: {
      ...base(),
      selector: text({ initial: 'check' }),
      value: value(),
      required: off(),
      effectType: oneOf(['fortune', 'misfortune'], { initial: 'fortune' }),
      removeAfterRoll: removeAfterRoll(),
    },
  },
  TempHP: {
    name: say('Временные Очки здоровья', 'Temporary Hit Points'),
    fields: {
      ...base(),
      value: value(),
      events: obj(
        { onCreate: bool(), onTurnStart: bool() },
        { initial: { onCreate: true, onTurnStart: false } },
      ),
    },
  },
  TokenEffectIcon: {
    name: say('Значок эффекта на токене', 'Token Effect Icon'),
    fields: { ...base(), value: str({ blank: false }) },
  },
  TokenImage: {
    name: say('Изображение токена', 'Token Image'),
    fields: {
      ...base(),
      value: str({ required: true, nullable: true, initial: null }),
      tint: color(),
      alpha: alpha({ required: false, nullable: true, initial: null }),
      scale: num({ positive: true, initial: null }),
      ring: obj(
        {
          subject: obj({
            texture: text(),
            scale: num({ required: true, nullable: false, min: 0.8, initial: 1 }),
          }),
          colors: obj({ background: color(), ring: color() }),
          effects: num({ nullable: false, integer: true, initial: 1, min: 0, max: 8388607 }),
        },
        { nullable: true, initial: null },
      ),
      animation: obj(
        {
          duration: num({ nullable: false, integer: true, positive: true }),
          transition: oneOf(
            [
              'fade',
              'swirl',
              'waterDrop',
              'morph',
              'crosshatch',
              'wind',
              'waves',
              'whiteNoise',
              'hologram',
              'hole',
              'holeSwirl',
              'glitch',
              'dots',
            ],
            { required: false },
          ),
          easing: oneOf(['easeInOutCosine', 'easeOutCircle', 'easeInCircle'], { required: false }),
          name: str({ blank: false }),
        },
        { required: false, nullable: true, initial: null },
      ),
    },
  },
  TokenLight: {
    name: say('Свет токена', 'Token Light'),
    fields: { ...base(), value: obj(TOKEN_LIGHT) },
  },
  TokenMark: {
    name: say('Метка на токене', 'Token Mark'),
    fields: {
      ...base(),
      slug: slug({ required: true, nullable: false, initial: undefined }),
      uuid: str({ nullable: true, initial: null }),
    },
  },
  TokenName: { name: say('Имя токена', 'Token Name'), fields: { ...base(), value: text() } },
  Weakness: {
    name: say('Уязвимость', 'Weakness'),
    fields: iwr({ value: value(), applyOnce: flag() }),
    joint: (rule) =>
      iwrJoint(rule) ??
      (typeof rule.applyOnce === 'boolean' && !typesOf(rule).every((type) => type === 'custom')
        ? say(
            'applyOnce: только для своего вида уязвимости',
            'applyOnce can only be specified for custom weakness types',
          )
        : null),
  },
};

export const PF2E_RULE_KEYS: readonly string[] = Object.keys(PF2E_RULE_SCHEMAS);
