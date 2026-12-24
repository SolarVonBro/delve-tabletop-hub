import { parseFormula, type AstNode } from './parser.js';
import type { EvaluatedTerm } from './types.js';

/**
 * Words of a game system that make a formula a damage roll. The engine itself knows no damage types:
 * without a vocabulary every formula is a plain sum.
 */
export interface DamageVocabulary {
  /** Damage types: `fire`, `slashing`. */
  readonly types: readonly string[];
  /** Tags that only matter to weaknesses and resistances: `silver`. */
  readonly materials: readonly string[];
  /** Types that are always persistent: `bleed`. */
  readonly persistentTypes: readonly string[];
  /** Types that may heal as well: `vitality`, `void`, `untyped`. */
  readonly healingTypes: readonly string[];
}

export const UNTYPED_DAMAGE = 'untyped';

export type DamageComponent = 'precision' | 'splash';

export interface DamageDie {
  readonly faces: number;
  readonly component?: DamageComponent;
  readonly results: readonly { readonly value: number; readonly discarded?: boolean }[];
}

/** Damage of one type within a roll: weaknesses and resistances apply to each part on its own. */
export interface DamagePart {
  readonly type: string;
  /** Dealt at the end of the turn: not a part of the total. */
  readonly persistent: boolean;
  readonly materials: readonly string[];
  readonly kinds: readonly ('damage' | 'healing')[];
  /** Formula without the type; precision and splash damage keep their tags. */
  readonly formula: string;
  readonly total: number;
  /** Total without what a critical hit doubled. */
  readonly undoubled: number;
  readonly precision: number;
  readonly splash: number;
  readonly dice: readonly DamageDie[];
}

export interface DamageRoll {
  readonly parts: readonly DamagePart[];
  readonly total: number;
  /** The dice came up with less than 1: the least damage is 1. */
  readonly increasedFrom?: number;
}

const COMPONENTS: readonly DamageComponent[] = ['precision', 'splash'];
const DAMAGE_FACES = new Set<number | 'F'>([4, 6, 8, 10, 12]);

export interface EvaluatedNode {
  readonly value: number;
  readonly terms: EvaluatedTerm[];
}

interface Measure {
  readonly value: number;
  readonly undoubled: number;
  readonly precision: number;
  readonly splash: number;
}

function diceOf(node: AstNode): Extract<AstNode, { type: 'Dice' }>[] {
  switch (node.type) {
    case 'Dice':
      return [node];
    case 'Group':
      return diceOf(node.expr);
    case 'Unary':
      return diceOf(node.arg);
    case 'Binary':
      return [...diceOf(node.left), ...diceOf(node.right)];
    case 'Pool':
      return node.items.flatMap(diceOf);
    case 'Call':
      return node.args.flatMap(diceOf);
    default:
      return [];
  }
}

function hasComparison(node: AstNode): boolean {
  if (node.type === 'Ternary') return true;
  if (node.type === 'Binary') {
    return !['+', '-', '*', '/'].includes(node.op) || hasComparison(node.left) || hasComparison(node.right);
  }
  return node.type === 'Group' && hasComparison(node.expr);
}

export function hasD20(ast: AstNode): boolean {
  return diceOf(ast).some((die) => die.faces === 20 || die.faces === 2);
}

/** Damage is rolled with d4 to d12; a formula with a d20 is a check. */
export function looksLikeDamage(ast: AstNode): boolean {
  if (hasComparison(ast) || (ast.type === 'Pool' && ast.modifiers.length > 0)) return false;
  const faces = diceOf(ast).map((die) => die.faces);
  return faces.length > 0 && faces.every((face) => DAMAGE_FACES.has(face));
}

/** Whether any part of the formula names a damage type of the system. */
export function namesDamage(ast: AstNode, vocabulary: DamageVocabulary): boolean {
  if (tagsOf(ast).some((tag) => isTypeTag(tag, vocabulary))) return true;
  if (ast.type === 'Pool') return ast.items.some((item) => namesDamage(item, vocabulary));
  if (ast.type === 'Binary') {
    return namesDamage(ast.left, vocabulary) || namesDamage(ast.right, vocabulary);
  }
  return ast.type === 'Group' && namesDamage(ast.expr, vocabulary);
}

function tagsOf(node: AstNode): readonly string[] {
  return node.flavors;
}

const isTypeTag = (tag: string, vocabulary: DamageVocabulary): boolean =>
  tag === 'persistent' ||
  tag === 'healing' ||
  tag === 'damage' ||
  vocabulary.types.includes(tag) ||
  vocabulary.materials.includes(tag);

interface Slice {
  readonly tags: readonly string[];
  readonly addends: readonly { readonly node: AstNode; readonly negative: boolean }[];
}

function addendsOf(node: AstNode, negative = false): { node: AstNode; negative: boolean }[] {
  if (node.type === 'Binary' && (node.op === '+' || node.op === '-') && node.flavors.length === 0) {
    return [
      ...addendsOf(node.left, negative),
      ...addendsOf(node.right, node.op === '-' ? !negative : negative),
    ];
  }
  return [{ node, negative }];
}

/**
 * One slice per damage type: `{2d6[fire],1d6[cold]}` has two, and so has `2d6[fire] + 1d6[cold]`. An
 * addend without a type belongs to the one before it: `1d8[slashing] + 4`.
 */
function slicesOf(ast: AstNode, vocabulary: DamageVocabulary): Slice[] {
  const items = ast.type === 'Pool' && ast.modifiers.length === 0 ? ast.items : [ast];
  return items.flatMap((item): Slice[] => {
    const own = tagsOf(item).filter((tag) => isTypeTag(tag, vocabulary));
    if (own.length > 0) return [{ tags: own, addends: [{ node: item, negative: false }] }];
    const slices: { tags: string[]; addends: { node: AstNode; negative: boolean }[] }[] = [];
    for (const addend of addendsOf(item)) {
      const tags = tagsOf(addend.node).filter((tag) => isTypeTag(tag, vocabulary));
      const key = [...tags].sort().join();
      const known =
        tags.length === 0
          ? slices.at(-1)
          : (slices.find((slice) => [...slice.tags].sort().join() === key) ??
            slices.find((slice) => slice.tags.length === 0));
      if (known) {
        if (known.tags.length === 0) known.tags.push(...tags);
        known.addends.push(addend);
      } else slices.push({ tags: [...tags], addends: [addend] });
    }
    return slices;
  });
}

function componentTags(node: AstNode): string {
  const tags = COMPONENTS.filter((tag) => node.flavors.includes(tag));
  return tags.length > 0 ? `[${tags.join(',')}]` : '';
}

/** The formula as the reader sees it: types are told by colour and icon, not by tags. */
function describe(node: AstNode, plain = false): string {
  const tag = plain ? '' : componentTags(node);
  switch (node.type) {
    case 'Number':
      return `${node.value}${tag}`;
    case 'Variable':
      return `@${node.path}${tag}`;
    case 'Dice':
      return `${describe(node.count, plain)}d${node.faces}${node.modifiers.map((m) => m.raw).join('')}${tag}`;
    case 'Group':
      return `(${describe(node.expr, plain)})${tag}`;
    case 'Unary':
      return `${node.op}${describe(node.arg, plain)}`;
    case 'Binary':
      return `${describe(node.left, plain)} ${node.op} ${describe(node.right, plain)}`;
    case 'Call':
      return `${node.name}(${node.args.map((arg) => describe(arg, plain)).join(', ')})${tag}`;
    case 'Pool':
      return `{${node.items.map((item) => describe(item, plain)).join(', ')}}`;
    case 'Ternary':
      return `${describe(node.condition, plain)} ? ${describe(node.consequent, plain)} : ${describe(node.alternate, plain)}`;
  }
}

/** A damage formula in one line without types: `{(1d8 + 4)[slashing],1d6[fire]}` is `1d8 + 4 + 1d6`. */
export function plainFormula(formula: string): string {
  if (!/[{[]/.test(formula)) return formula;
  try {
    const ast = parseFormula(formula);
    const items = ast.type === 'Pool' && ast.modifiers.length === 0 ? ast.items : [ast];
    return items.map((item) => describe(item.type === 'Group' ? item.expr : item, true)).join(' + ');
  } catch {
    return formula;
  }
}

function describeSlice(slice: Slice): string {
  const [only] = slice.addends;
  // The brackets around a whole part only carried its type
  if (slice.addends.length === 1 && only!.node.type === 'Group' && !componentTags(only!.node)) {
    return describe(only!.node.expr);
  }
  return slice.addends
    .map(({ node, negative }, i) => {
      const text = describe(node);
      if (i === 0) return negative ? `-${text}` : text;
      return `${negative ? '-' : '+'} ${text}`;
    })
    .join(' ');
}

export interface DamageFormulaPart {
  readonly type: string;
  readonly persistent: boolean;
  readonly materials: readonly string[];
  readonly formula: string;
}

/** What a damage formula deals, by types, without rolling it. */
export function damageFormulaParts(formula: string, vocabulary: DamageVocabulary): DamageFormulaPart[] {
  try {
    return slicesOf(parseFormula(formula), vocabulary).map((slice) => {
      const type = slice.tags.find((tag) => vocabulary.types.includes(tag)) ?? UNTYPED_DAMAGE;
      return {
        type,
        persistent: slice.tags.includes('persistent') || vocabulary.persistentTypes.includes(type),
        materials: slice.tags.filter((tag) => vocabulary.materials.includes(tag)),
        formula: describeSlice(slice),
      };
    });
  } catch {
    return [];
  }
}

/**
 * Rolls a damage formula part by part. `evaluate` rolls a node that needs no closer look; every die that
 * counts now is rolled exactly once.
 */
export function rollDamageParts(
  ast: AstNode,
  vocabulary: DamageVocabulary,
  evaluate: (node: AstNode) => EvaluatedNode,
  options: { readonly evaluatePersistent?: boolean } = {},
): { readonly damage: DamageRoll; readonly terms: EvaluatedTerm[] } {
  const terms: EvaluatedTerm[] = [];

  const measure = (node: AstNode, dice: DamageDie[], inside?: DamageComponent): Measure => {
    const component = inside ?? COMPONENTS.find((tag) => node.flavors.includes(tag));
    const withComponent = (value: number, rest: Omit<Measure, 'value'>): Measure =>
      component && !inside ? { ...rest, value, [component]: value } : { ...rest, value };

    if (node.type === 'Group') {
      const { value, ...rest } = measure(node.expr, dice, component);
      return withComponent(value, rest);
    }
    if (node.type === 'Binary' && ['+', '-', '*'].includes(node.op)) {
      const left = measure(node.left, dice, component);
      const right = measure(node.right, dice, component);
      if (node.op === '*') {
        // A critical hit is written as `2 * (…)`
        const factor = left.value;
        const crit = node.left.type === 'Number' && (factor === 2 || factor === 3);
        return withComponent(factor * right.value, {
          undoubled: crit ? right.undoubled : left.undoubled * right.undoubled,
          precision: factor * right.precision + left.precision * right.value,
          splash: factor * right.splash + left.splash * right.value,
        });
      }
      const sign = node.op === '-' ? -1 : 1;
      return withComponent(left.value + sign * right.value, {
        undoubled: left.undoubled + sign * right.undoubled,
        precision: left.precision + sign * right.precision,
        splash: left.splash + sign * right.splash,
      });
    }

    const rolled = evaluate(node);
    terms.push(...rolled.terms);
    let secondHalf = 0;
    for (const term of rolled.terms) {
      if (term.kind !== 'die' || typeof term.faces !== 'number') continue;
      dice.push({
        faces: term.faces,
        ...(component ? { component } : {}),
        results: term.results.map((r) => ({
          value: r.value,
          ...(r.active ? {} : { discarded: true }),
        })),
      });
      if (term.flavors.includes('doubled')) {
        const extra = term.results.slice(Math.ceil(term.results.length / 2));
        secondHalf += extra.reduce((sum, r) => sum + (r.active ? r.value : 0), 0);
      }
    }
    return withComponent(rolled.value, {
      undoubled: rolled.value - secondHalf,
      precision: 0,
      splash: 0,
    });
  };

  const whole = (value: number): number => Math.max(0, Math.floor(value));
  const parts = slicesOf(ast, vocabulary).map((slice): DamagePart => {
    const type = slice.tags.find((tag) => vocabulary.types.includes(tag)) ?? UNTYPED_DAMAGE;
    const persistent = slice.tags.includes('persistent') || vocabulary.persistentTypes.includes(type);
    // Dice of persistent damage wait for the end of the turn
    const counts = !persistent || options.evaluatePersistent === true;
    const dice: DamageDie[] = [];
    const sum = (counts ? slice.addends : [])
      .map(({ node, negative }) => ({ sign: negative ? -1 : 1, m: measure(node, dice) }))
      .reduce(
        (all, { sign, m }) => ({
          value: all.value + sign * m.value,
          undoubled: all.undoubled + sign * m.undoubled,
          precision: all.precision + sign * m.precision,
          splash: all.splash + sign * m.splash,
        }),
        { value: 0, undoubled: 0, precision: 0, splash: 0 },
      );
    const materials = slice.tags.filter((tag) => vocabulary.materials.includes(tag));
    const canHeal =
      !persistent && materials.length === 0 && vocabulary.healingTypes.includes(type);
    const kinds: DamagePart['kinds'] =
      canHeal && slice.tags.includes('healing')
        ? slice.tags.includes('damage')
          ? ['damage', 'healing']
          : ['healing']
        : slice.tags.length === 0
          ? ['damage', 'healing']
          : ['damage'];
    return {
      type,
      persistent,
      materials,
      kinds,
      formula: describeSlice(slice),
      total: whole(sum.value),
      undoubled: whole(sum.undoubled),
      precision: whole(sum.precision),
      splash: whole(sum.splash),
      dice,
    };
  });

  const total = parts.reduce((sum, part) => sum + part.total, 0);
  const dealsNow = parts.some((part) => !part.persistent || options.evaluatePersistent === true);
  if (!dealsNow || total > 0) return { damage: { parts, total }, terms };
  const [first, ...rest] = parts;
  const least = { ...first!, total: 1, undoubled: Math.max(1, first!.undoubled) };
  return { damage: { parts: [least, ...rest], total: 1, increasedFrom: total }, terms };
}

/**
 * Changes a finished damage roll: half damage, double damage, or a bonus of the one who applies it.
 * What a critical hit doubled is still known afterwards.
 */
export function alterDamage(roll: DamageRoll, multiplier: number, addend = 0): DamageRoll {
  const crit = multiplier === 2 || multiplier === 3;
  const parts = roll.parts.map((part, i): DamagePart => {
    const extra = i === 0 ? addend : 0;
    const total = Math.max(0, Math.floor(part.total * multiplier) + extra);
    return {
      ...part,
      total,
      undoubled: Math.max(0, crit ? part.total + extra : Math.floor(part.undoubled * multiplier) + extra),
      precision: Math.floor(part.precision * multiplier),
      splash: Math.floor(part.splash * multiplier),
    };
  });
  return { parts, total: parts.reduce((sum, part) => sum + part.total, 0) };
}
