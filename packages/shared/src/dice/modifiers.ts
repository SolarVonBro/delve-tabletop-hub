import type { RandomSource } from './rng.js';
import {
  DiceError,
  type ComparisonOp,
  type DieRollResult,
  type EvaluatedPoolEntry,
  type ModifierSpec,
} from './types.js';

export function matchesComparison(value: number, op: ComparisonOp, target: number): boolean {
  switch (op) {
    case '=':
      return value === target;
    case '!=':
      return value !== target;
    case '>':
      return value > target;
    case '>=':
      return value >= target;
    case '<':
      return value < target;
    case '<=':
      return value <= target;
  }
}

export function rollSingleDie(faces: number | 'F', rng: RandomSource): DieRollResult {
  if (faces === 'F') {
    const raw = rng.nextInt(-1, 1);
    return {
      value: raw,
      rawValue: raw,
      faces: 'F',
      active: true,
      criticalSuccess: raw === 1,
      criticalFailure: raw === -1,
    };
  }
  const raw = rng.nextInt(1, faces);
  return {
    value: raw,
    rawValue: raw,
    faces,
    active: true,
    criticalSuccess: faces > 1 && raw === faces,
    criticalFailure: faces > 1 && raw === 1,
  };
}

function defaultMaxFace(faces: number | 'F'): number {
  return faces === 'F' ? 1 : faces;
}

function defaultMinFace(faces: number | 'F'): number {
  return faces === 'F' ? -1 : 1;
}

function matchesAllPossibleFaces(faces: number | 'F', op: ComparisonOp, target: number): boolean {
  const min = defaultMinFace(faces);
  const max = defaultMaxFace(faces);
  if (max - min > 1000) return false;
  for (let v = min; v <= max; v++) {
    if (!matchesComparison(v, op, target)) {
      return false;
    }
  }
  return true;
}

export interface AppliedDieModifiersResult {
  results: DieRollResult[];
  total: number;
  isCountMode: boolean;
}

export function applyDieModifiers(
  initialResults: DieRollResult[],
  faces: number | 'F',
  modifiers: readonly ModifierSpec[],
  rng: RandomSource,
  maxIterations: number,
): AppliedDieModifiersResult {
  const results = initialResults.map((r) => ({ ...r }));
  let isCountMode = false;
  let marginMod: ModifierSpec | null = null;

  for (const mod of modifiers) {
    switch (mod.kind) {
      case 'r':
      case 'rr': {
        const op = mod.op ?? '=';
        const target = mod.target ?? defaultMinFace(faces);
        if (matchesAllPossibleFaces(faces, op, target)) {
          throw new DiceError(
            'MODIFIER_LIMIT_EXCEEDED',
            `Reroll modifier "${mod.raw}" matches every possible face of d${faces}`,
          );
        }
        let iterations = 0;
        let idx = 0;
        while (idx < results.length) {
          const die = results[idx]!;
          if (die.active && matchesComparison(die.value, op, target)) {
            iterations += 1;
            if (iterations > maxIterations) {
              throw new DiceError(
                'MODIFIER_LIMIT_EXCEEDED',
                `Reroll modifier "${mod.raw}" exceeded ${maxIterations} iterations`,
              );
            }
            die.active = false;
            die.rerolled = true;
            results.push(rollSingleDie(faces, rng));
          }
          idx += 1;
        }
        break;
      }

      case 'ro': {
        const op = mod.op ?? '=';
        const target = mod.target ?? defaultMinFace(faces);
        const snapshotLen = results.length;
        for (let idx = 0; idx < snapshotLen; idx++) {
          const die = results[idx]!;
          if (die.active && matchesComparison(die.value, op, target)) {
            die.active = false;
            die.rerolled = true;
            results.push(rollSingleDie(faces, rng));
          }
        }
        break;
      }

      case 'explode':
      case 'penetrate': {
        const op = mod.op ?? '=';
        const target = mod.target ?? defaultMaxFace(faces);
        if (matchesAllPossibleFaces(faces, op, target)) {
          throw new DiceError(
            'MODIFIER_LIMIT_EXCEEDED',
            `Explosion modifier "${mod.raw}" matches every possible face of d${faces}`,
          );
        }
        let iterations = 0;
        let idx = 0;
        while (idx < results.length) {
          const die = results[idx]!;
          const checkValue = mod.kind === 'penetrate' ? die.rawValue : die.value;
          if (die.active && !die.exploded && matchesComparison(checkValue, op, target)) {
            iterations += 1;
            if (iterations > maxIterations) {
              throw new DiceError(
                'MODIFIER_LIMIT_EXCEEDED',
                `Explosion modifier "${mod.raw}" exceeded ${maxIterations} iterations`,
              );
            }
            die.exploded = true;
            const extra = rollSingleDie(faces, rng);
            if (mod.kind === 'penetrate') {
              extra.penetrated = true;
              extra.value = extra.rawValue - 1;
            }
            results.push(extra);
          }
          idx += 1;
        }
        break;
      }

      case 'compound': {
        const op = mod.op ?? '=';
        const target = mod.target ?? defaultMaxFace(faces);
        if (matchesAllPossibleFaces(faces, op, target)) {
          throw new DiceError(
            'MODIFIER_LIMIT_EXCEEDED',
            `Compound explosion modifier "${mod.raw}" matches every possible face of d${faces}`,
          );
        }
        let iterations = 0;
        for (const die of results) {
          if (!die.active) continue;
          let lastRoll = die.rawValue;
          while (matchesComparison(lastRoll, op, target)) {
            iterations += 1;
            if (iterations > maxIterations) {
              throw new DiceError(
                'MODIFIER_LIMIT_EXCEEDED',
                `Compound explosion modifier "${mod.raw}" exceeded ${maxIterations} iterations`,
              );
            }
            die.exploded = true;
            die.compounded = true;
            const extra = rollSingleDie(faces, rng);
            die.value += extra.value;
            lastRoll = extra.rawValue;
          }
        }
        break;
      }

      case 'min': {
        const minVal = mod.target!;
        for (const die of results) {
          if (die.active && die.value < minVal) {
            die.value = minVal;
            die.minClamped = true;
          }
        }
        break;
      }

      case 'max': {
        const maxVal = mod.target!;
        for (const die of results) {
          if (die.active && die.value > maxVal) {
            die.value = maxVal;
            die.maxClamped = true;
          }
        }
        break;
      }

      case 'kh':
      case 'kl':
      case 'dh':
      case 'dl': {
        const activeIndices = results
          .map((d, idx) => ({ d, idx }))
          .filter((entry) => entry.d.active);
        const sorted = activeIndices.slice().sort((a, b) => a.d.value - b.d.value);
        const n = Math.max(0, mod.count ?? 1);
        let toDrop: typeof sorted = [];
        if (mod.kind === 'kh') {
          const dropCount = Math.max(0, sorted.length - n);
          toDrop = sorted.slice(0, dropCount);
        } else if (mod.kind === 'kl') {
          toDrop = sorted.slice(n);
        } else if (mod.kind === 'dh') {
          const keepCount = Math.max(0, sorted.length - n);
          toDrop = sorted.slice(keepCount);
        } else if (mod.kind === 'dl') {
          toDrop = sorted.slice(0, n);
        }
        for (const item of toDrop) {
          item.d.active = false;
          item.d.discarded = true;
        }
        break;
      }

      case 'cs': {
        isCountMode = true;
        const op = mod.op ?? '=';
        const target = mod.target ?? defaultMaxFace(faces);
        for (const die of results) {
          if (!die.active) continue;
          if (matchesComparison(die.value, op, target)) {
            die.success = true;
            die.count = 1;
          } else if (die.count === undefined) {
            die.count = 0;
          }
        }
        break;
      }

      case 'cf': {
        isCountMode = true;
        const op = mod.op ?? '=';
        const target = mod.target ?? defaultMinFace(faces);
        for (const die of results) {
          if (!die.active) continue;
          if (matchesComparison(die.value, op, target)) {
            die.failure = true;
            die.count = -1;
          } else if (die.count === undefined) {
            die.count = 0;
          }
        }
        break;
      }

      case 'even':
      case 'odd': {
        isCountMode = true;
        for (const die of results) {
          if (!die.active) continue;
          const isEven = Math.abs(die.value) % 2 === 0;
          const matched = mod.kind === 'even' ? isEven : !isEven;
          if (matched) {
            die.success = true;
            die.count = 1;
          } else if (die.count === undefined) {
            die.count = 0;
          }
        }
        break;
      }

      case 'ms': {
        marginMod = mod;
        break;
      }
    }
  }

  let total = 0;
  for (const die of results) {
    if (!die.active) continue;
    total += isCountMode ? (die.count ?? 0) : die.value;
  }

  if (marginMod && marginMod.target !== undefined) {
    const op = marginMod.op ?? '>=';
    total = op === '<' || op === '<=' ? marginMod.target - total : total - marginMod.target;
  }

  return { results, total, isCountMode };
}

export interface AppliedPoolModifiersResult {
  entries: EvaluatedPoolEntry[];
  total: number;
  isCountMode: boolean;
}

export function applyPoolModifiers(
  initialEntries: EvaluatedPoolEntry[],
  modifiers: readonly ModifierSpec[],
): AppliedPoolModifiersResult {
  const entries = initialEntries.map((e) => ({ ...e }));
  let isCountMode = false;
  let marginMod: ModifierSpec | null = null;

  for (const mod of modifiers) {
    switch (mod.kind) {
      case 'kh':
      case 'kl':
      case 'dh':
      case 'dl': {
        const active = entries.filter((e) => e.active);
        const sorted = active.slice().sort((a, b) => a.total - b.total);
        const n = Math.max(0, mod.count ?? 1);
        let toDrop: EvaluatedPoolEntry[] = [];
        if (mod.kind === 'kh') {
          toDrop = sorted.slice(0, Math.max(0, sorted.length - n));
        } else if (mod.kind === 'kl') {
          toDrop = sorted.slice(n);
        } else if (mod.kind === 'dh') {
          toDrop = sorted.slice(Math.max(0, sorted.length - n));
        } else if (mod.kind === 'dl') {
          toDrop = sorted.slice(0, n);
        }
        for (const item of toDrop) {
          item.active = false;
          item.discarded = true;
        }
        break;
      }

      case 'cs': {
        isCountMode = true;
        const op = mod.op ?? '>=';
        const target = mod.target ?? 1;
        for (const entry of entries) {
          if (!entry.active) continue;
          if (matchesComparison(entry.total, op, target)) {
            entry.success = true;
            entry.count = 1;
          } else if (entry.count === undefined) {
            entry.count = 0;
          }
        }
        break;
      }

      case 'cf': {
        isCountMode = true;
        const op = mod.op ?? '<=';
        const target = mod.target ?? 1;
        for (const entry of entries) {
          if (!entry.active) continue;
          if (matchesComparison(entry.total, op, target)) {
            entry.failure = true;
            entry.count = -1;
          } else if (entry.count === undefined) {
            entry.count = 0;
          }
        }
        break;
      }

      case 'even':
      case 'odd': {
        isCountMode = true;
        for (const entry of entries) {
          if (!entry.active) continue;
          const isEven = Math.abs(entry.total) % 2 === 0;
          const matched = mod.kind === 'even' ? isEven : !isEven;
          if (matched) {
            entry.success = true;
            entry.count = 1;
          } else if (entry.count === undefined) {
            entry.count = 0;
          }
        }
        break;
      }

      case 'ms': {
        marginMod = mod;
        break;
      }

      default:
        throw new DiceError(
          'UNKNOWN_MODIFIER',
          `Modifier "${mod.raw}" is not supported on dice pools`,
        );
    }
  }

  let total = 0;
  for (const entry of entries) {
    if (!entry.active) continue;
    total += isCountMode ? (entry.count ?? 0) : entry.total;
  }

  if (marginMod && marginMod.target !== undefined) {
    const op = marginMod.op ?? '>=';
    total = op === '<' || op === '<=' ? marginMod.target - total : total - marginMod.target;
  }

  return { entries, total, isCountMode };
}
