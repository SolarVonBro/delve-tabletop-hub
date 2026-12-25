import type { ActorDocument, ItemDocument } from '@delve/shared';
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
import { ATTRIBUTE_LABELS, type DamageType } from '../constants/index.js';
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
import { setSuboption } from './toggles.js';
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
/** Option of the Elemental Blast action that holds the number of actions. */
const ACTION_COST = 'action-cost';
export const ELEMENTAL_BLAST = 'elemental-blast';
export const CHANNEL_ELEMENTS = 'channel-elements';
/** Window of one attack (`AttackPopout`); its argument is `strike:<item>` or `blast:<element>`. */
export const ATTACK_PANEL = 'pf2e-attack';
const BLAST_SPECS: Record<
  KineticElement,
  { readonly range: number; readonly types: readonly DamageType[] }
> = {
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
  // The impulses go by the DC of the kineticist, whatever the class is
  const rank = (d.classDCs.find((dc) => dc.slug === 'kineticist') ?? d.classDCs[0])?.rank ?? 1;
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
  const cost = choice.cost ?? blastCostOf(prepared);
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
  const types = [...new Set([...BLAST_SPECS[element].types, ...(infusion ? PHYSICAL_TYPES : [])])];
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
    name: `${locale === 'ru' ? 'Стихийный удар' : 'Elemental Blast'}: ${ELEMENT_LABELS[element][locale]}`,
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
        terms: [
          { modifier: 0, dice: { number: result.diceCount, faces: Number(result.die.slice(1)) } },
        ],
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
    const later = (
      slug: string,
      label: { ru: string; en: string },
      modifier: number,
    ): Pf2eModifierInput => ({
      ...named(slug, label),
      type: 'circumstance',
      modifier,
      enabled: false,
    });
    own.push(
      later('forceful-second', { ru: 'Напористое, 2-я атака', en: 'Forceful 2nd Attack' }, dice),
      later(
        'forceful-third',
        { ru: 'Напористое, 3-я и далее', en: 'Forceful 3rd+ Attack' },
        2 * dice,
      ),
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

/** The number of actions is chosen by the toggle of the action itself, when the character has it. */
const costToggleOf = (prepared: ActorDocument) =>
  togglesOf(prepared).find((e) => e.domain === ELEMENTAL_BLAST && e.option === ACTION_COST);

export function blastCostOf(prepared: ActorDocument): 1 | 2 {
  const toggle = costToggleOf(prepared);
  const isTwo = toggle
    ? toggle.selectedSuboption === '2'
    : rec(prepared.system.rollOptionToggles)[TWO_ACTION_BLAST] === true;
  return isTwo ? 2 : 1;
}

/** Damage without a target, for buttons and plain rolls. */
const plainDamage = (prepared: ActorDocument, blast: PreparedBlast): DamageSummary =>
  summarizeDamage(
    blastDamage(prepared, blast, [
      ...(prepared.system.derived as CharacterDerivedData).rollOptions,
      ...BLAST_OPTIONS,
    ]),
  );

export interface BlastUsageView {
  readonly isMelee: boolean;
  readonly attacks: readonly string[];
  readonly damage: string;
  readonly critical: string;
  readonly rangeLabel: string;
  readonly infused: string | null;
}

/** An element on the sheet and in the window of a blast (`ElementalBlast#prepareData`). */
export interface BlastView {
  readonly element: string;
  readonly label: string;
  readonly img: string;
  /** Without the kinetic aura there is only Channel Elements. */
  readonly ready: boolean;
  readonly cost: 1 | 2;
  readonly types: readonly DamageType[];
  readonly damageType: DamageType;
  readonly usages: readonly BlastUsageView[];
  /** The Elemental Blast action of the character. */
  readonly itemId: string | null;
}

const blastImg = (element: KineticElement): string =>
  resolvePf2eIcon(
    `actions/elemental-blast/${BLAST_ICONS.includes(element) ? element : 'weapon-infusion'}.webp`,
    'action',
  );

export const elementalBlastItemOf = (actor: ActorDocument): ItemDocument | undefined =>
  actor.items.find((it) => it.type === 'action' && slugOf(it) === ELEMENTAL_BLAST);

export function blastsOf(prepared: ActorDocument, locale: HudLocale): BlastView[] {
  const ru = locale === 'ru';
  const ready = hasEffect(prepared, 'kinetic-aura');
  const itemId = elementalBlastItemOf(prepared)?.id ?? null;
  return kineticElementsOf(prepared).map((element): BlastView => {
    const { types, damageType, cost } = computeBlast(prepared, element, true);
    return {
      element,
      label: `${ru ? 'Стихийный удар' : 'Elemental Blast'} (${ELEMENT_LABELS[element][locale]})`,
      img: blastImg(element),
      ready,
      cost,
      types,
      damageType,
      itemId,
      usages: ready
        ? [true, false].map((isMelee) => {
            const blast = prepareBlast(prepared, element, isMelee, {}, locale)!;
            const { result, map, range, hasIncrement, infused } = blast.data;
            const { formula } = plainDamage(prepared, blast);
            const feet = `${range} ${ru ? 'фт' : 'ft'}`;
            return {
              isMelee,
              attacks: map.map((penalty) => formatSignedModifier(result.attackModifier + penalty)),
              damage: formula,
              critical: `2 * (${formula})`,
              rangeLabel: isMelee
                ? ru
                  ? 'Ближний бой'
                  : 'Melee'
                : hasIncrement
                  ? ru
                    ? `Шаг дистанции ${feet}`
                    : `Range increment ${feet}`
                  : ru
                    ? `Дистанция ${feet}`
                    : `Range ${feet}`,
              infused: infused ? formatTraitLabel(infused, locale) : null,
            };
          })
        : [],
    };
  });
}

/** Without the aura the first step is to channel the elements. */
function channelCard(prepared: ActorDocument, locale: HudLocale): TokenHudDrawerItem | null {
  const channel = prepared.items.find((it) => slugOf(it) === CHANNEL_ELEMENTS);
  if (!channel) return null;
  return {
    id: `blast-${CHANNEL_ELEMENTS}`,
    label: locale === 'ru' ? 'Направить стихии' : 'Channel Elements',
    img: resolvePf2eIcon(channel.img, channel.type),
    actionGlyph: '1',
    kind: 'action',
    actionId: CHANNEL_ELEMENTS,
    noRoll: true,
    itemId: channel.id,
    actorId: prepared.id,
    proficient: true,
  };
}

export function buildBlastSection(
  prepared: ActorDocument,
  locale: HudLocale,
): TokenHudDrawerSection | null {
  const ru = locale === 'ru';
  const title = ru ? 'Стихийные удары' : 'Elemental Blasts';
  const elements = kineticElementsOf(prepared);
  if (elements.length === 0) return null;
  if (!hasEffect(prepared, 'kinetic-aura')) {
    const channel = channelCard(prepared, locale);
    return channel && { title, items: [channel] };
  }
  const twoActions = blastCostOf(prepared) === 2;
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
    title,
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
              isMelee
                ? ru
                  ? 'Ближний'
                  : 'Melee'
                : `${hasIncrement ? increment : ''}${range} ${feet}`,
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
          img: blastImg(el),
          panel: { id: ATTACK_PANEL, arg: `blast:${el}` },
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
  const [verb, element, mode, detail] = actionId.split(':') as [
    string,
    KineticElement,
    string,
    string,
  ];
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
    if (costToggleOf(prepared)) {
      const next = blastCostOf(prepared) === 2 ? 1 : 2;
      return setSuboption(ctx, `${ACTION_COST}=${next}`);
    }
    const sys = cloneActorSystem(actor);
    const toggles = rec(sys.rollOptionToggles);
    sys.rollOptionToggles = { ...toggles, [TWO_ACTION_BLAST]: toggles[TWO_ACTION_BLAST] !== true };
    return { actorSystemPatch: sys };
  }
  if (verb === 'set-blast-type') {
    if (!BLAST_SPECS[element] || !computeBlast(prepared, element, true).types.includes(type))
      return null;
    return { actorSystemPatch: patchWeaponMode(actor, `blast-${element}`, { versatile: type }) };
  }
  return rollBlast(ctx, actionId);
}
