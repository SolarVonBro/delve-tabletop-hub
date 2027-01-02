import { DAMAGE_TYPES, type DamageCategory, type DamageType } from '../constants/index.js';
import { combineTerms, type BaseDamage, type DamageTerm } from './formula.js';
import { DAMAGE_MATERIALS, type DamageKind, type DamageMaterial } from './values.js';

/**
 * Damage as rules texts write it: `(floor(5/2)+1)d6[fire],(2[splash])[fire]`, `(2d8+7)[void,healing]`. The
 * paths of the creature (`@actor.level`) are filled in before.
 */
export interface TextFormula {
  readonly base: readonly BaseDamage[];
  readonly kinds: readonly DamageKind[];
}

interface Piece extends DamageTerm {
  readonly words: readonly string[];
}

const FUNCTIONS: Readonly<Record<string, (...args: number[]) => number>> = {
  abs: Math.abs,
  ceil: Math.ceil,
  floor: Math.floor,
  round: Math.round,
  sign: Math.sign,
  trunc: Math.trunc,
  max: Math.max,
  min: Math.min,
  gt: (a = 0, b = 0) => Number(a > b),
  gte: (a = 0, b = 0) => Number(a >= b),
  lt: (a = 0, b = 0) => Number(a < b),
  lte: (a = 0, b = 0) => Number(a <= b),
  eq: (a = 0, b = 0) => Number(a === b),
  ne: (a = 0, b = 0) => Number(a !== b),
  and: (...args) => Number(args.every(Boolean)),
  or: (...args) => Number(args.some(Boolean)),
  ternary: (test = 0, yes = 0, no = 0) => (test ? yes : no),
};

/** Reads the formula from left to right; throws at whatever it does not know. */
class FormulaReader {
  private at = 0;

  constructor(private readonly text: string) {}

  instances(): Piece[][] {
    const braced = this.take('{');
    const list = [this.sum()];
    while (this.take(',')) list.push(this.sum());
    if (braced) this.expect('}');
    this.spaces();
    if (this.at < this.text.length) this.fail();
    return list;
  }

  private fail(): never {
    throw new Error(`Unexpected "${this.text.slice(this.at, this.at + 12)}" in ${this.text}`);
  }

  private spaces(): void {
    while (this.text[this.at] === ' ') this.at += 1;
  }

  private take(sign: string): boolean {
    this.spaces();
    if (this.text[this.at] !== sign) return false;
    this.at += 1;
    return true;
  }

  private expect(sign: string): void {
    if (!this.take(sign)) this.fail();
  }

  private match(pattern: RegExp): string | null {
    this.spaces();
    const found = pattern.exec(this.text.slice(this.at))?.[0];
    if (found === undefined) return null;
    this.at += found.length;
    return found;
  }

  private sum(): Piece[] {
    let pieces = this.product();
    for (;;) {
      if (this.take('+')) pieces = [...pieces, ...this.product()];
      else if (this.take('-')) pieces = [...pieces, ...scale(this.product(), -1)];
      else return pieces;
    }
  }

  private product(): Piece[] {
    let pieces = this.factor();
    for (;;) {
      if (this.take('*')) {
        const other = this.factor();
        // `2*3[fire]` and `(1*1[splash])[acid]`: a tag on either factor belongs to the result.
        const words = [...new Set([...pieces, ...other].flatMap((piece) => piece.words))];
        if (isConstant(other)) pieces = scale(pieces, valueOf(other), words);
        else if (isConstant(pieces)) pieces = scale(other, valueOf(pieces), words);
        else throw new Error('Dice cannot be multiplied by dice');
      } else if (this.take('/')) {
        const divisor = this.factor();
        const value = valueOf(divisor);
        if (!Number.isFinite(value) || value === 0) throw new Error('Division by zero');
        const words = [...new Set([...pieces, ...divisor].flatMap((piece) => piece.words))];
        pieces = scale(pieces, 1 / value, words);
      } else return pieces;
    }
  }

  private factor(): Piece[] {
    if (this.take('-')) return scale(this.factor(), -1);
    if (this.take('+')) return this.factor();
    let pieces = this.primary();
    if (this.match(/^d(?=[\d(])/i)) {
      const faces = this.take('(')
        ? this.closed(this.sum())
        : [constant(Number(this.match(/^\d+/)))];
      pieces = [
        {
          modifier: 0,
          dice: { number: Math.trunc(valueOf(pieces)), faces: valueOf(faces) },
          words: [],
        },
      ];
    }
    while (this.take('[')) {
      const words = this.match(/^[^\]]*/) ?? '';
      this.expect(']');
      const named = words.split(',').flatMap((word) => word.trim().toLowerCase() || []);
      pieces = pieces.map((piece) => ({ ...piece, words: [...piece.words, ...named] }));
    }
    return pieces;
  }

  private closed(pieces: Piece[]): Piece[] {
    this.expect(')');
    return pieces;
  }

  private primary(): Piece[] {
    if (this.take('(')) return this.closed(this.sum());
    // `{1d6}`: braces of a single roll mean nothing
    if (this.take('{')) {
      const pieces = this.sum();
      this.expect('}');
      return pieces;
    }
    const number = this.match(/^\d+(?:\.\d+)?/);
    if (number !== null) return [constant(Number(number))];
    const name = this.match(/^[a-z]+(?=\s*\()/i);
    const call = name === null ? undefined : FUNCTIONS[name.toLowerCase()];
    if (!call) return this.fail();
    this.expect('(');
    const args = [valueOf(this.sum())];
    while (this.take(',')) args.push(valueOf(this.sum()));
    this.expect(')');
    return [constant(call(...args))];
  }
}

const constant = (modifier: number): Piece => ({ modifier, dice: null, words: [] });
const isConstant = (pieces: readonly Piece[]): boolean =>
  pieces.every((piece) => piece.dice === null);

function valueOf(pieces: readonly Piece[]): number {
  if (!isConstant(pieces)) throw new Error('Dice where a number is expected');
  return pieces.reduce((sum, piece) => sum + piece.modifier, 0);
}

const scale = (pieces: readonly Piece[], by: number, words?: readonly string[]): Piece[] =>
  pieces.map((piece) => ({
    ...piece,
    modifier: piece.modifier * by,
    dice: piece.dice && { ...piece.dice, number: Math.trunc(piece.dice.number * by) },
    ...(words && words.length > 0 ? { words: [...new Set([...piece.words, ...words])] } : {}),
  }));

const find = <T extends string>(list: readonly T[], words: readonly string[]): T | undefined =>
  list.find((entry) => words.includes(entry));

const CATEGORIES: readonly DamageCategory[] = ['persistent', 'splash', 'precision'];

/** Null for a text that is not a damage formula. */
export function parseTextDamage(formula: string): TextFormula | null {
  let instances: Piece[][];
  try {
    instances = new FormulaReader(formula.trim()).instances();
  } catch {
    return null;
  }
  const base = instances.flatMap((pieces) => {
    const parts = new Map<string, BaseDamage & { terms: DamageTerm[] }>();
    for (const { words, dice, modifier } of pieces) {
      const damageType: DamageType = find(DAMAGE_TYPES, words) ?? 'untyped';
      const category = find(CATEGORIES, words) ?? (damageType === 'bleed' ? 'persistent' : null);
      const materials: DamageMaterial[] = DAMAGE_MATERIALS.filter((material) =>
        words.includes(material),
      );
      const key = [damageType, category, ...materials].join();
      const part = parts.get(key) ?? { damageType, category, materials, terms: [] };
      parts.set(key, part);
      part.terms.push({ dice, modifier: Math.trunc(modifier) });
    }
    return [...parts.values()].map((part) => ({ ...part, terms: combineTerms(part.terms) }));
  });
  const words = instances.map((pieces) => new Set(pieces.flatMap((piece) => piece.words)));
  const heals = words.some((own) => own.has('healing'));
  const hurts = words.some((own) => !own.has('healing') || own.has('damage'));
  return {
    base,
    kinds: [...(hurts ? (['damage'] as const) : []), ...(heals ? (['healing'] as const) : [])],
  };
}
