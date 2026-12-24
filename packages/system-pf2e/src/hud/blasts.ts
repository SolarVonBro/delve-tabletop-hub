import type { ActorDocument } from '@delve/shared';
import type {
  TokenHudDrawerChipRow,
  TokenHudDrawerItem,
  TokenHudDrawerSection,
  TokenHudDrawerVariantChip,
  TokenHudInteractionResult,
} from '@delve/sdk';
import type { CharacterDerivedData } from '../actors/index.js';
import {
  computeElementalBlast,
  KINETIC_ELEMENTS,
  type KineticBlastResult,
  type KineticElement,
} from '../classes/index.js';
import { formatTraitLabel } from '../compendium/traitLabels.js';
import { ATTRIBUTE_LABELS, type DamageType, type ProficiencyRank } from '../constants/index.js';
import {
  adjustDamage,
  alterBase,
  applyDamageRules,
  damageTypeGroup,
  summarizeDamage,
  type DamageParts,
  type DamageRules,
  type DamageSummary,
} from '../damage/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { resolveDeferredValues } from '../rules/elements/index.js';
import {
  formatCheckFormula,
  formatSignedModifier,
  type Pf2eModifierInput,
} from '../rules/modifiers/index.js';
import {
  cloneActorSystem,
  damageRoll,
  damageTitle,
  damageTypeLabel,
  foundryActionIcon,
  num,
  outcomeOf,
  patchWeaponMode,
  PHYSICAL_TYPES,
  rec,
  refuse,
  slugOf,
  sysOf,
  text,
  togglesOf,
  traitsOf,
  type HudActionContext,
  type HudLocale,
} from './shared.js';

/** Elemental Blasts of a kineticist (`actor/character/elemental-blast.ts`). */

const TWO_ACTION_BLAST = 'elemental-blast:two-actions';
export const ELEMENTAL_BLAST = 'elemental-blast';
const BLAST_SPECS: Record<KineticElement, { readonly range: number; readonly types: readonly DamageType[] }> = {
  air: { range: 60, types: ['electricity', 'slashing'] },
  earth: { range: 30, types: ['bludgeoning', 'piercing'] },
  fire: { range: 60, types: ['fire'] },
  metal: { range: 30, types: ['piercing', 'slashing'] },
  water: { range: 30, types: ['bludgeoning', 'cold'] },
  wood: { range: 30, types: ['bludgeoning', 'vitality'] },
};
const ELEMENT_LABELS: Record<KineticElement, { readonly ru: string; readonly en: string }> = {
  air: { ru: 'Воздух', en: 'Air' },
  earth: { ru: 'Земля', en: 'Earth' },
  fire: { ru: 'Огонь', en: 'Fire' },
  metal: { ru: 'Металл', en: 'Metal' },
  water: { ru: 'Вода', en: 'Water' },
  wood: { ru: 'Дерево', en: 'Wood' },
};
const BLAST_ICONS: readonly KineticElement[] = ['earth', 'fire', 'metal', 'water'];

function kineticElementsOf(prepared: ActorDocument): KineticElement[] {
  const isKineticist = prepared.items.some(
    (it) => it.type === 'class' && slugOf(it) === 'kineticist',
  );
  if (!isKineticist) return [];
  const found = new Set<string>();
  for (const it of prepared.items) {
    if (it.type !== 'feat' && it.type !== 'action') continue;
    const traits = traitsOf(it);
    const slug = slugOf(it);
    for (const el of KINETIC_ELEMENTS) {
      if (traits.includes('impulse') && traits.includes(el)) found.add(el);
      if (new RegExp(`^${el}-(?:gate|element)$|^(?:gate|element)-${el}$`).test(slug)) found.add(el);
    }
  }
  return KINETIC_ELEMENTS.filter((el) => found.has(el));
}

const hasEffect = (actor: ActorDocument, slug: string): boolean =>
  actor.items.some(
    (it) =>
      it.type === 'effect' &&
      sysOf(it).expired !== true &&
      slugOf(it).replace(/^effect-/, '') === slug,
  );

/** Choices of the Weapon Infusion effect (`feat-effects/effect-weapon-infusion.json`). */
const INFUSION_RANGES: Record<string, number> = { 'volley-30': 100, propulsive: 50, thrown: 20 };

interface BlastInfusion {
  readonly melee: string;
  readonly ranged: string;
}

/** The infusion of the next blast: the effect turns it on, the feat's toggles hold the choices. */
function blastInfusionOf(prepared: ActorDocument): BlastInfusion | null {
  if (!hasEffect(prepared, 'weapon-infusion')) return null;
  const choice = (option: string, fallback: string): string =>
    togglesOf(prepared).find((e) => e.option === option)?.selectedSuboption ?? fallback;
  return {
    melee: choice('weapon-infusion:melee', 'agile'),
    ranged: choice('weapon-infusion:ranged', 'volley-30'),
  };
}

interface BlastData {
  readonly result: KineticBlastResult;
  readonly damageType: DamageType;
  readonly types: readonly DamageType[];
  /** Trait added by a weapon infusion. */
  readonly infused: string | null;
  readonly map: readonly [number, number, number];
  /** Maximum range, or the range increment with an infusion. */
  readonly range: number;
  readonly hasIncrement: boolean;
  readonly cost: 1 | 2;
  /** Item bonus of a gate attenuator. */
  readonly attenuator: number;
}

/** What the player has chosen for one blast; by default what is chosen on the sheet. */
export interface BlastChoice {
  readonly damageType?: string;
  readonly cost?: 1 | 2;
}

export function computeBlast(
  prepared: ActorDocument,
  element: KineticElement,
  isMelee: boolean,
  choice: BlastChoice = {},
): BlastData {
  const d = prepared.system.derived as CharacterDerivedData;
  const sys = rec(prepared.system);
  const classItem = prepared.items.find((it) => it.type === 'class');
  const rank = Math.max(
    num(rec(sys.proficiencies).classDC, 1),
    classItem ? num(sysOf(classItem).classDC, 1) : 0,
  ) as ProficiencyRank;
  const attenuator = prepared.items
    .filter((it) => sysOf(it).carryType === 'held' || sysOf(it).equipped === true)
    .map(slugOf)
    .reduce((best, slug) => {
      if (!/gate-attenuator/.test(slug)) return best;
      return Math.max(best, /major/.test(slug) ? 3 : /greater/.test(slug) ? 2 : 1);
    }, 0);
  const infusion = blastInfusionOf(prepared);
  const infused = infusion ? (isMelee ? infusion.melee : infusion.ranged) : null;
  const increment = infused && !isMelee ? INFUSION_RANGES[infused] : undefined;
  const cost = choice.cost ?? (rec(sys.rollOptionToggles)[TWO_ACTION_BLAST] === true ? 2 : 1);
  const result = computeElementalBlast(
    {
      level: d.level,
      conMod: d.abilities.con,
      strMod: d.abilities.str,
      impulseProficiency: rank,
      gateAttenuatorBonus: attenuator,
      elements: [element],
      auraActive: true,
    },
    element,
    { actions: cost, isMelee, traits: infused ? [infused] : [] },
  );
  const types = [
    ...new Set([...BLAST_SPECS[element].types, ...(infusion ? PHYSICAL_TYPES : [])]),
  ];
  const chosen = (choice.damageType ??
    text(rec(rec(sys.weaponModes)[`blast-${element}`]).versatile)) as DamageType;
  const fallback = types.includes(result.damageType) ? result.damageType : types[0]!;
  return {
    result,
    types,
    damageType: types.includes(chosen) ? chosen : fallback,
    infused,
    map: infused === 'agile' ? [0, -4, -8] : [0, -5, -10],
    range: increment ?? BLAST_SPECS[element].range,
    hasIncrement: increment !== undefined,
    cost,
    attenuator,
  };
}

/** Traits of the blast; a damage type that is not physical adds its trait. */
const blastTraits = (element: KineticElement, { damageType, infused }: BlastData): string[] => [
  ...new Set([
    'attack',
    'impulse',
    'kineticist',
    'primal',
    element,
    ...(PHYSICAL_TYPES.includes(damageType) ? [] : [damageType]),
    ...(infused ? [infused] : []),
  ]),
];

const named = (slug: string, label: { readonly ru: string; readonly en: string }) => ({
  slug,
  label: label.ru,
  labelRu: label.ru,
  labelEn: label.en,
});

/** One blast as the rolls see it. */
export interface PreparedBlast {
  readonly name: string;
  readonly data: BlastData;
  readonly isMelee: boolean;
  readonly traits: readonly string[];
  /** Options of the roll and of the blast itself. */
  readonly options: readonly string[];
  readonly itemOptions: readonly string[];
  readonly attackDomains: readonly string[];
  readonly damageDomains: readonly string[];
  /** Modifiers of the attack roll with those of the rules of the creature. */
  readonly attackModifiers: readonly Pf2eModifierInput[];
}

/** Null for a creature that cannot blast with this element. */
export function prepareBlast(
  actor: ActorDocument,
  item: string,
  isMelee: boolean,
  choice: BlastChoice,
  locale: HudLocale,
): PreparedBlast | null {
  const element = item as KineticElement;
  if (actor.type !== 'character' || !kineticElementsOf(actor).includes(element)) return null;
  const { domainModifiers, abilities } = actor.system.derived as CharacterDerivedData;
  const data = computeBlast(actor, element, isMelee, choice);
  const { damageType, cost, attenuator, result } = data;
  const group = damageTypeGroup(damageType);
  const traits = blastTraits(element, data);
  const usage = isMelee ? 'melee' : 'ranged';
  const attackDomains = [
    'all',
    'attack',
    'attack-roll',
    'impulse-attack-roll',
    `${ELEMENTAL_BLAST}-attack-roll`,
    'con-based',
    'con-attack-roll',
  ];
  return {
    name: `${locale === 'ru' ? 'Стихийный взрыв' : 'Elemental Blast'}: ${ELEMENT_LABELS[element][locale]}`,
    data,
    isMelee,
    traits,
    options: [`action:cost:${cost}`, `self:action:cost:${cost}`, `self:action:${usage}`, usage],
    itemOptions: [
      `item:${usage}`,
      `item:slug:${ELEMENTAL_BLAST}`,
      `item:damage:type:${damageType}`,
      ...(group ? [`item:damage:category:${group}`] : []),
      ...traits.map((trait) => `item:trait:${trait}`),
    ],
    attackDomains,
    damageDomains: [
      'damage',
      'attack-damage',
      'impulse-damage',
      `${ELEMENTAL_BLAST}-damage`,
      ...(isMelee ? ['melee-damage'] : []),
    ],
    attackModifiers: [
      {
        ...named('con', ATTRIBUTE_LABELS.con),
        type: 'ability',
        ability: 'con',
        modifier: abilities.con,
      },
      {
        ...named('proficiency', { ru: 'Мастерство', en: 'Proficiency' }),
        type: 'proficiency',
        modifier: result.attackModifier - abilities.con - attenuator,
      },
      ...(attenuator > 0
        ? [
            {
              ...named('gate-attenuator', { ru: 'Аттенюатор врат', en: 'Gate Attenuator' }),
              type: 'item' as const,
              modifier: attenuator,
            },
          ]
        : []),
      ...attackDomains.flatMap((domain) => domainModifiers.get(domain) ?? []),
    ],
  };
}

/** Dice and modifiers of a blast (`ElementalBlast#damage`). */
export function blastDamage(
  actor: ActorDocument,
  blast: PreparedBlast,
  given: Iterable<string>,
  roll: { readonly target?: unknown; readonly locale?: HudLocale } = {},
): DamageParts {
  const { abilities, synthetics, domainModifiers } = actor.system.derived as CharacterDerivedData;
  const { data, isMelee, damageDomains: domains, traits } = blast;
  const { result, damageType, cost, infused, attenuator } = data;
  const options = new Set([...given, ...blast.options, ...blast.itemOptions, ...traits]);
  const rules: DamageRules = {
    synthetics,
    domains,
    options,
    roll: { blast: { flags: { system: { attackItemBonus: attenuator } } }, target: roll.target },
    locale: roll.locale ?? 'ru',
  };
  const base = alterBase(
    [
      {
        damageType,
        category: null,
        terms: [{ modifier: 0, dice: { number: result.diceCount, faces: Number(result.die.slice(1)) } }],
      },
    ],
    rules,
  );
  const dice = base[0]?.terms[0]?.dice?.number ?? result.diceCount;

  // The first two have the slugs of the rules of the action, which many creatures carry as an item
  const own: Pf2eModifierInput[] = [];
  if (cost === 2) {
    own.push({
      ...named('two-action-elemental-blast', { ru: 'Два действия', en: 'Two Actions' }),
      type: 'status',
      modifier: abilities.con,
    });
  }
  const strength = (slug: string, modifier: number): Pf2eModifierInput => ({
    ...named(slug, ATTRIBUTE_LABELS.str),
    type: 'ability',
    ability: 'str',
    modifier,
  });
  if (isMelee) own.push(strength('melee-elemental-blast', abilities.str));
  else if (infused === 'thrown') own.push(strength('str', abilities.str));
  else if (infused === 'propulsive') {
    own.push(strength('str', abilities.str < 0 ? abilities.str : Math.floor(abilities.str / 2)));
  }
  if (infused === 'forceful') {
    const later = (slug: string, label: { ru: string; en: string }, modifier: number): Pf2eModifierInput => ({
      ...named(slug, label),
      type: 'circumstance',
      modifier,
      enabled: false,
    });
    own.push(
      later('forceful-second', { ru: 'Напористое, 2-я атака', en: 'Forceful 2nd Attack' }, dice),
      later('forceful-third', { ru: 'Напористое, 3-я и далее', en: 'Forceful 3rd+ Attack' }, 2 * dice),
    );
  }
  const bonuses = resolveDeferredValues(
    domains.flatMap((domain) => domainModifiers.get(domain) ?? []),
    rules.roll,
  );
  return {
    base,
    ...applyDamageRules(
      {
        base,
        dice: [],
        modifiers: adjustDamage(rules, own),
        bonuses: adjustDamage(rules, bonuses),
      },
      rules,
    ),
    materials: [],
    notes: [],
    bypass: {},
    options,
  };
}

/** Options of every roll with a blast. */
export const BLAST_OPTIONS = [`action:${ELEMENTAL_BLAST}`, `self:action:slug:${ELEMENTAL_BLAST}`];

/** Damage without a target, for buttons and plain rolls. */
const plainDamage = (prepared: ActorDocument, blast: PreparedBlast): DamageSummary =>
  summarizeDamage(
    blastDamage(prepared, blast, [
      ...(prepared.system.derived as CharacterDerivedData).rollOptions,
      ...BLAST_OPTIONS,
    ]),
  );

export function buildBlastSection(
  prepared: ActorDocument,
  locale: HudLocale,
): TokenHudDrawerSection | null {
  const ru = locale === 'ru';
  // Without the kinetic aura there is nothing to blast with
  const elements = hasEffect(prepared, 'kinetic-aura') ? kineticElementsOf(prepared) : [];
  if (elements.length === 0) return null;
  const twoActions = rec(prepared.system.rollOptionToggles)[TWO_ACTION_BLAST] === true;
  const costItem: TokenHudDrawerItem = {
    id: 'blast-cost',
    label: ru ? 'Взрыв за два действия' : 'Two-action blast',
    subtitle: ru ? '+ Телосложение к урону' : '+ Constitution to damage',
    img: foundryActionIcon(twoActions ? '2' : '1'),
    actionGlyph: twoActions ? '2' : '1',
    kind: 'toggle',
    actionId: 'toggle-blast-cost',
    toggleActive: twoActions,
    proficient: true,
  };
  return {
    title: ru ? 'Стихийные взрывы' : 'Elemental Blasts',
    items: [
      costItem,
      ...elements.map((el): TokenHudDrawerItem => {
        const row = (isMelee: boolean): TokenHudDrawerChipRow => {
          const blast = prepareBlast(prepared, el, isMelee, {}, locale)!;
          const { result, infused, map, range, hasIncrement } = blast.data;
          const { formula } = plainDamage(prepared, blast);
          const feet = ru ? 'фт' : 'ft';
          const increment = ru ? 'шаг ' : 'increment ';
          const mode = isMelee ? 'melee' : 'ranged';
          return {
            id: mode,
            label: [
              isMelee ? (ru ? 'Ближний' : 'Melee') : `${hasIncrement ? increment : ''}${range} ${feet}`,
              infused ? formatTraitLabel(infused, locale) : '',
            ]
              .filter(Boolean)
              .join(', '),
            chips: [
              ...[0, 1, 2].map((i): TokenHudDrawerVariantChip => ({
                id: `${mode}-m${i}`,
                label: formatSignedModifier(result.attackModifier + map[i]!),
                actionId: `blast-attack:${el}:${mode}:${i}`,
                tone: 'attack',
              })),
              {
                id: `${mode}-damage`,
                label: formula,
                actionId: `blast-damage:${el}:${mode}:normal`,
                tone: 'damage',
              },
              {
                id: `${mode}-crit`,
                label: ru ? 'Крит' : 'Crit',
                actionId: `blast-damage:${el}:${mode}:crit`,
                tone: 'crit',
              },
            ],
          };
        };
        const { types, damageType } = computeBlast(prepared, el, true);
        return {
          id: `blast-${el}`,
          label: ELEMENT_LABELS[el][locale],
          subtitle: damageTypeLabel(damageType, locale),
          img: resolvePf2eIcon(
            `actions/elemental-blast/${BLAST_ICONS.includes(el) ? el : 'weapon-infusion'}.webp`,
            'action',
          ),
          actionGlyph: twoActions ? '2' : '1',
          kind: 'strike',
          actorId: prepared.id,
          damageType,
          proficient: true,
          chipRows: [
            row(true),
            row(false),
            ...(types.length > 1
              ? [
                  {
                    id: 'types',
                    chips: types.map((type) => ({
                      id: `type-${type}`,
                      label: damageTypeLabel(type, locale),
                      actionId: `set-blast-type:${el}:${type}`,
                      active: type === damageType,
                    })),
                  },
                ]
              : []),
          ],
        };
      }),
    ],
  };
}

function rollBlast(ctx: HudActionContext, actionId: string): TokenHudInteractionResult | null {
  const [verb, element, mode, detail] = actionId.split(':') as [string, KineticElement, string, string];
  const isMelee = mode === 'melee';
  const blast = prepareBlast(ctx.prepared, element, isMelee, {}, ctx.locale);
  if (!blast) return null;
  if (!hasEffect(ctx.prepared, 'kinetic-aura')) {
    return refuse(ctx.t('Кинетическая аура не активна', 'Your kinetic aura is not active'));
  }
  const { data, name, traits } = blast;
  const { typed } = plainDamage(ctx.prepared, blast);
  const damageRef = {
    source: 'blast',
    item: element,
    usage: isMelee ? 'melee' : 'ranged',
    damageType: data.damageType,
    cost: data.cost,
  } as const;
  if (verb === 'blast-attack') {
    const step = Math.max(0, Math.min(2, num(detail)));
    return {
      rollRequest: {
        label: name,
        formula: formatCheckFormula(data.result.attackModifier + data.map[step]!),
        kind: 'attack',
        traits,
        damageRef,
        damageFormula: typed,
        actionCost: String(data.cost),
        check: {
          action: ELEMENTAL_BLAST,
          item: element,
          variant: isMelee ? 'melee' : 'ranged',
          ...(step === 1 || step === 2 ? { map: step } : {}),
          options: [`action:cost:${data.cost}`],
        },
      },
    };
  }
  return {
    rollRequest: damageRoll(
      damageTitle(name, ctx.locale),
      { ...damageRef, outcome: outcomeOf(detail) },
      { formula: typed },
    ),
  };
}

/** Handles the actions of the blast section. */
export function handleBlastAction(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null {
  const { actor, prepared } = ctx;
  const [verb, element, type] = actionId.split(':') as [string, KineticElement, DamageType];
  if (verb === 'toggle-blast-cost') {
    const sys = cloneActorSystem(actor);
    const toggles = rec(sys.rollOptionToggles);
    sys.rollOptionToggles = { ...toggles, [TWO_ACTION_BLAST]: toggles[TWO_ACTION_BLAST] !== true };
    return { actorSystemPatch: sys };
  }
  if (verb === 'set-blast-type') {
    if (!BLAST_SPECS[element] || !computeBlast(prepared, element, true).types.includes(type)) return null;
    return { actorSystemPatch: patchWeaponMode(actor, `blast-${element}`, { versatile: type }) };
  }
  return rollBlast(ctx, actionId);
}
