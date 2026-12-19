import { DiceEngine, type RollResult } from '../../dice/index.js';
import {
  createDocument,
  type RollTableDocument,
  type TableResultDocument,
} from '../../documents/index.js';
import { cloneDefault } from '../../schema/index.js';

export interface TableDrawItem {
  tableId: string;
  tableName: string;
  result: TableResultDocument;
  rollTotal: number;
  depth: number;
}

export interface TableDrawOutcome {
  tableId: string;
  tableName: string;
  roll: RollResult;
  items: TableDrawItem[];
  grantedItems: Array<{
    targetActorId: string;
    documentCollection: string;
    documentId: string;
    label: string;
  }>;
  exhausted: boolean;
}

export interface DrawTableOptions {
  /** Override roll total (deterministic tests or manual roll). */
  forcedTotal?: number;
  /** Roll without replacement even if table defaults to replacement=true. */
  replacement?: boolean;
  /** Resolve nested RollTable references recursively (default `true`). */
  recursive?: boolean;
  maxDepth?: number;
  /** Optional actor ID (PC or loot actor) to grant drawn Item / Compendium results to. */
  grantToActorId?: string | null;
}

/**
 * Roll Tables engine supporting:
 * - Weighted ranges & automatic range normalization (`1..sum(weights)`).
 * - Formula rolls via `DiceEngine`.
 * - Draw with replacement / without replacement + `resetResults()`.
 * - Recursive nested RollTables with cycle/depth protection.
 * - Direct loot/inventory item grant descriptors.
 */
export class RollTableController {
  private readonly diceEngine: DiceEngine;
  private readonly tables = new Map<string, RollTableDocument>();

  constructor(options?: { diceEngine?: DiceEngine }) {
    this.diceEngine = options?.diceEngine ?? new DiceEngine();
  }

  loadTable(doc: RollTableDocument): void {
    this.tables.set(doc.id, cloneDefault(doc));
  }

  createTable(input: {
    id?: string;
    name: string;
    description?: string;
    formula?: string;
    replacement?: boolean;
    folder?: string | null;
    results?: Array<Partial<TableResultDocument> & { text: string }>;
  }): RollTableDocument {
    const builtResults: TableResultDocument[] = [];
    let cursor = 1;
    for (const r of input.results ?? []) {
      const weight = Math.max(1, r.weight ?? 1);
      const range: [number, number] = r.range ?? [cursor, cursor + weight - 1];
      cursor = range[1] + 1;
      builtResults.push(
        createDocument('TableResult', {
          type: r.type ?? 'text',
          text: r.text,
          img: r.img ?? '',
          documentCollection: r.documentCollection ?? null,
          documentId: r.documentId ?? null,
          weight,
          range,
          drawn: r.drawn ?? false,
        }),
      );
    }

    const totalWeight = Math.max(1, cursor - 1);
    const doc = createDocument(
      'RollTable',
      {
        name: input.name,
        description: input.description ?? '',
        formula: input.formula ?? `1d${totalWeight}`,
        replacement: input.replacement ?? true,
        folder: input.folder ?? null,
        results: builtResults,
      },
      input.id ? { id: input.id } : undefined,
    );
    this.tables.set(doc.id, doc);
    return cloneDefault(doc);
  }

  getTable(id: string): RollTableDocument | null {
    const t = this.tables.get(id);
    return t ? cloneDefault(t) : null;
  }

  listTables(): RollTableDocument[] {
    return Array.from(this.tables.values())
      .map((t) => cloneDefault(t))
      .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ru'));
  }

  deleteTable(id: string): boolean {
    return this.tables.delete(id);
  }

  /**
   * Recomputes contiguous `[min, max]` ranges from each result's `weight`
   * and optionally updates the table's dice formula to `1d{totalWeight}`.
   */
  normalizeRanges(tableId: string, updateFormula = true): RollTableDocument {
    const table = this.tables.get(tableId);
    if (!table) throw new Error(`RollTable ${tableId} not found`);

    let cursor = 1;
    for (const r of table.results) {
      const w = Math.max(1, Math.floor(r.weight));
      r.weight = w;
      r.range = [cursor, cursor + w - 1];
      cursor += w;
    }
    if (updateFormula && cursor > 1) {
      table.formula = `1d${cursor - 1}`;
    }
    table.updatedAt = Date.now();
    return cloneDefault(table);
  }

  resetResults(tableId: string): RollTableDocument {
    const table = this.tables.get(tableId);
    if (!table) throw new Error(`RollTable ${tableId} not found`);
    for (const r of table.results) {
      r.drawn = false;
    }
    table.updatedAt = Date.now();
    return cloneDefault(table);
  }

  draw(tableId: string, options: DrawTableOptions = {}): TableDrawOutcome {
    const maxDepth = options.maxDepth ?? 8;
    const recursive = options.recursive ?? true;
    const items: TableDrawItem[] = [];
    const grantedItems: TableDrawOutcome['grantedItems'] = [];
    const visitedTables = new Set<string>();

    const firstResult = this.drawInternal(
      tableId,
      0,
      maxDepth,
      recursive,
      options,
      items,
      grantedItems,
      visitedTables,
    );

    return {
      tableId,
      tableName: firstResult.tableName,
      roll: firstResult.roll,
      items,
      grantedItems,
      exhausted: firstResult.exhausted,
    };
  }

  private drawInternal(
    tableId: string,
    depth: number,
    maxDepth: number,
    recursive: boolean,
    options: DrawTableOptions,
    items: TableDrawItem[],
    grantedItems: TableDrawOutcome['grantedItems'],
    visitedTables: Set<string>,
  ): { tableName: string; roll: RollResult; exhausted: boolean } {
    const table = this.tables.get(tableId);
    if (!table) throw new Error(`RollTable ${tableId} not found`);

    const useReplacement = options.replacement ?? table.replacement;
    const available = useReplacement ? table.results : table.results.filter((r) => !r.drawn);

    if (available.length === 0) {
      return {
        tableName: table.name,
        roll: this.diceEngine.roll('0'),
        exhausted: true,
      };
    }

    let roll: RollResult;
    let matched: TableResultDocument[] = [];

    if (depth === 0 && options.forcedTotal !== undefined) {
      roll = this.diceEngine.roll(`${options.forcedTotal}`);
      matched = available.filter(
        (r) => options.forcedTotal! >= r.range[0] && options.forcedTotal! <= r.range[1],
      );
    } else if (!useReplacement) {
      // Weighted draw strictly over remaining undrawn entries so no-replacement never hangs or misses
      const totalRemainingWeight = available.reduce((sum, r) => sum + Math.max(1, r.weight), 0);
      roll = this.diceEngine.roll(`1d${totalRemainingWeight}`);
      let acc = 0;
      for (const r of available) {
        acc += Math.max(1, r.weight);
        if (roll.total <= acc) {
          matched = [r];
          break;
        }
      }
    } else {
      roll = this.diceEngine.roll(table.formula);
      matched = available.filter((r) => roll.total >= r.range[0] && roll.total <= r.range[1]);
    }

    for (const res of matched) {
      if (!useReplacement) {
        res.drawn = true;
      }

      const isNestedTable =
        recursive &&
        res.type === 'document' &&
        res.documentCollection === 'RollTable' &&
        res.documentId !== null &&
        this.tables.has(res.documentId) &&
        depth < maxDepth &&
        !visitedTables.has(res.documentId);

      if (isNestedTable && res.documentId) {
        visitedTables.add(tableId);
        this.drawInternal(
          res.documentId,
          depth + 1,
          maxDepth,
          recursive,
          { ...options, forcedTotal: undefined },
          items,
          grantedItems,
          visitedTables,
        );
        visitedTables.delete(tableId);
      } else {
        items.push({
          tableId: table.id,
          tableName: table.name,
          result: cloneDefault(res),
          rollTotal: roll.total,
          depth,
        });

        if (
          options.grantToActorId &&
          (res.type === 'document' || res.type === 'compendium') &&
          res.documentCollection &&
          res.documentId
        ) {
          grantedItems.push({
            targetActorId: options.grantToActorId,
            documentCollection: res.documentCollection,
            documentId: res.documentId,
            label: res.text,
          });
        }
      }
    }

    table.updatedAt = Date.now();
    return { tableName: table.name, roll, exhausted: false };
  }
}
