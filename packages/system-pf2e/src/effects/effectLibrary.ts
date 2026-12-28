import {
  entryUuid,
  type CompendiumItemHit,
  type CompendiumItemQuery,
} from '../compendium/itemQuery.js';
import type { CompendiumCategory, Pf2eCompendiumEntry } from '../compendium/index.js';

/**
 * Compendium items that rules refer to by UUID: self-applied effects, aura effects, granted conditions.
 *
 * The compendium lives in a Web Worker and is read asynchronously, while HUD actions and aura checks
 * are synchronous. The library keeps the entries they need on this thread: `lookup` answers at once,
 * `load` brings in what is missing.
 */
export interface EffectEntrySource {
  listCategory(category: CompendiumCategory): Promise<readonly Pf2eCompendiumEntry[]>;
  getEntries(ids: readonly string[]): Promise<readonly Pf2eCompendiumEntry[]>;
  queryItems?(query: CompendiumItemQuery): Promise<readonly CompendiumItemHit[]>;
}

export interface CompendiumRef {
  readonly pack: string;
  /** Name or 16-character id: Foundry packs use both. */
  readonly key: string;
}

const RETRY_MS = 60_000;
/** Effects that grant effects that grant effects: deeper chains do not exist in the packs. */
const MAX_DEPTH = 3;

const PACK_CATEGORIES: Readonly<Record<string, readonly CompendiumCategory[]>> = {
  conditionitems: ['condition'],
  'feats-srd': ['feat'],
  // The implements of a thaumaturge are gear
  classfeatures: ['feat', 'equipment'],
  ancestryfeatures: ['feat'],
  ancestries: ['ancestry'],
  heritages: ['heritage'],
  backgrounds: ['background'],
  classes: ['class'],
  deities: ['deity'],
  'bestiary-ability-glossary-srd': ['action'],
  actionspf2e: ['action'],
  'spells-srd': ['spell'],
  'kingmaker-features': ['campaignFeature'],
  'campaign-effects': ['effect', 'feat'],
  'equipment-srd': [
    'weapon',
    'equipment',
    'armor',
    'shield',
    'consumable',
    'ammo',
    'book',
    'backpack',
    'treasure',
    'kit',
    'rune',
  ],
};

export function parseCompendiumRef(uuid: string): CompendiumRef | null {
  const match = /^Compendium\.[^.]+\.([^.]+)\.(?:Item\.)?(.+)$/.exec(uuid.trim());
  return match ? { pack: match[1]!, key: match[2]! } : null;
}

export function packCategories(pack: string): readonly CompendiumCategory[] {
  return PACK_CATEGORIES[pack] ?? [/actions?$|abilit/.test(pack) ? 'action' : 'effect'];
}

/** Reference to an entry by category and slug, for items that carry no UUID. */
export const slugRef = (category: CompendiumCategory, slug: string): string =>
  `slug:${category}:${slug}`;

const fold = (name: string): string => name.trim().toLowerCase();

/** Reference to all entries of a category, for choices among them. */
const LIST_PREFIX = 'list:';

interface CategoryIndex {
  readonly byName: ReadonlyMap<string, readonly string[]>;
  readonly bySlug: ReadonlyMap<string, readonly string[]>;
  readonly byId: ReadonlyMap<string, Pf2eCompendiumEntry>;
}

const DOCUMENT_ID = /^[A-Za-z0-9]{16}$/;

/** UUIDs an entry needs to be applied: granted items and the effects of its auras. */
function linkedRefs(entry: Pf2eCompendiumEntry): string[] {
  return entry.rules.flatMap((rule) => {
    const listed =
      rule.key === 'ChoiceSet' && (rule.choices as { itemType?: unknown } | null)?.itemType;
    if (typeof listed === 'string') return [`${LIST_PREFIX}${listed}`];
    if (rule.key === 'GrantItem') return typeof rule.uuid === 'string' ? [rule.uuid] : [];
    if (rule.key !== 'Aura' || !Array.isArray(rule.effects)) return [];
    return (rule.effects as Array<{ uuid?: unknown } | null>).flatMap((e) =>
      typeof e?.uuid === 'string' ? [e.uuid] : [],
    );
  });
}

export class Pf2eEffectLibrary {
  private source: EffectEntrySource | null = null;
  private readonly entries = new Map<string, Pf2eCompendiumEntry | null>();
  private readonly failedAt = new Map<string, number>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly lists = new Map<string, readonly Pf2eCompendiumEntry[]>();
  private readonly summaries = new Map<string, Pf2eCompendiumEntry>();
  private readonly indexes = new Map<CompendiumCategory, Promise<CategoryIndex>>();

  /** `null` (no compendium): every lookup answers "not found" at once. */
  setSource(source: EffectEntrySource | null): void {
    this.source = source;
    this.entries.clear();
    this.failedAt.clear();
    this.pending.clear();
    this.lists.clear();
    this.summaries.clear();
    this.indexes.clear();
  }

  /** The entry, `null` when the compendium has none, `undefined` when it has not been loaded yet. */
  lookup(ref: string): Pf2eCompendiumEntry | null | undefined {
    if (!this.source) return null;
    const known = this.entries.get(ref);
    if (known !== undefined) return known;
    const failed = this.failedAt.get(ref);
    return failed !== undefined && Date.now() - failed < RETRY_MS ? null : undefined;
  }

  /** Entries of a category that a loaded entry offers as choices; each answers to its `slugRef`. */
  list(category: string): readonly Pf2eCompendiumEntry[] {
    return this.lists.get(category) ?? [];
  }

  /** Everything of a category to choose from; `data`: with the data of the entries, not only their summaries. */
  async catalog(
    category: CompendiumCategory,
    data = false,
  ): Promise<readonly Pf2eCompendiumEntry[]> {
    if (!data) return (await this.source?.listCategory(category)) ?? [];
    await this.load([`${LIST_PREFIX}${category}`]);
    return this.list(category);
  }

  /** Loads what a document that may not be in the compendium links to. Never rejects. */
  async loadLinked(entry: Pf2eCompendiumEntry): Promise<void> {
    await this.loadAll(linkedRefs(entry), 1);
  }

  /** Name and picture of an entry that `describe` or `load` has seen. */
  summary(ref: string): Pf2eCompendiumEntry | null {
    return this.entries.get(ref) ?? this.summaries.get(ref) ?? null;
  }

  /** Reads names and pictures for `summary`, without the full entries. Never rejects. */
  async describe(refs: readonly string[]): Promise<void> {
    const source = this.source;
    if (!source) return;
    await Promise.all(
      refs.map(async (ref) => {
        const parsed = this.summary(ref) ? null : parseCompendiumRef(ref);
        if (!parsed) return;
        try {
          for (const category of packCategories(parsed.pack)) {
            const index = await this.index(source, category);
            const id = DOCUMENT_ID.test(parsed.key) ? `fvtt-${parsed.key}` : '';
            const found =
              index.byId.get(id) ?? index.byId.get(index.byName.get(fold(parsed.key))?.[0] ?? '');
            if (!found) continue;
            if (this.source === source) this.summaries.set(ref, found);
            return;
          }
        } catch {
          // The choice keeps the English name from its reference
        }
      }),
    );
  }

  /** Items that pass the filter of a rule; empty without a compendium. */
  async query(query: CompendiumItemQuery): Promise<readonly CompendiumItemHit[]> {
    return (await this.source?.queryItems?.(query)) ?? [];
  }

  /** Loads the entries and everything they link to. Never rejects. */
  async load(refs: readonly string[]): Promise<void> {
    await this.loadAll(refs, 0);
  }

  private async loadAll(refs: readonly string[], depth: number): Promise<void> {
    await Promise.all([...new Set(refs)].map((ref) => this.loadOne(ref, depth)));
  }

  private loadOne(ref: string, depth: number): Promise<void> {
    if (this.lookup(ref) !== undefined) return Promise.resolve();
    // A chain that leads back to an entry being loaded must not wait for itself
    const running = this.pending.get(ref);
    if (running) return depth > 0 ? Promise.resolve() : running;
    const source = this.source;
    const job = (async () => {
      try {
        if (ref.startsWith(LIST_PREFIX)) {
          const category = ref.slice(LIST_PREFIX.length) as CompendiumCategory;
          // The filter and the granted item need the data of the entries, not their summaries
          const listed = await source!.listCategory(category);
          const entries = await source!.getEntries(listed.map((e) => e.id));
          if (this.source !== source) return;
          this.lists.set(category, entries);
          for (const e of entries) {
            this.entries.set(slugRef(category, e.slug), e);
            const uuid = entryUuid(e);
            if (uuid) this.entries.set(uuid, e);
          }
          this.entries.set(ref, null);
          return;
        }
        const entry = await this.find(source!, ref);
        if (this.source !== source) return;
        if (entry && depth < MAX_DEPTH) await this.loadAll(linkedRefs(entry), depth + 1);
        if (this.source === source) this.entries.set(ref, entry);
      } catch {
        if (this.source === source) this.failedAt.set(ref, Date.now());
      } finally {
        if (this.source === source) this.pending.delete(ref);
      }
    })();
    this.pending.set(ref, job);
    return job;
  }

  private async find(source: EffectEntrySource, ref: string): Promise<Pf2eCompendiumEntry | null> {
    const bySlug = /^slug:([^:]+):(.+)$/.exec(ref);
    if (bySlug) {
      const index = await this.index(source, bySlug[1] as CompendiumCategory);
      const [entry] = await source.getEntries((index.bySlug.get(bySlug[2]!) ?? []).slice(0, 1));
      return entry ?? null;
    }
    const parsed = parseCompendiumRef(ref);
    if (!parsed) return null;
    if (DOCUMENT_ID.test(parsed.key)) {
      const [entry] = await source.getEntries([`fvtt-${parsed.key}`]);
      if (entry) return entry;
    }
    let candidates: readonly Pf2eCompendiumEntry[] = [];
    for (const category of packCategories(parsed.pack)) {
      const index = await this.index(source, category);
      candidates = await source.getEntries(index.byName.get(fold(parsed.key)) ?? []);
      if (candidates.length > 0) break;
    }
    if (candidates.length < 2) return candidates[0] ?? null;
    if (packCategories(parsed.pack)[0] === 'feat') {
      // A feat and a class feature may share a name: the pack tells which one is meant
      const feature = parsed.pack !== 'feats-srd';
      const isFeature = (e: Pf2eCompendiumEntry): boolean =>
        /feature$/.test(String((e.system as { category?: unknown }).category));
      return candidates.find((e) => isFeature(e) === feature) ?? candidates[0]!;
    }
    // The same name in two packs (Divine Aegis...): only the feat effects say which feat grants them
    const ofFeats = parsed.pack === 'feat-effects';
    return (
      candidates.find((e) => /@UUID\[Compendium\.pf2e\.feats-srd\b/.test(e.descEn) === ofFeats) ??
      candidates[0]!
    );
  }

  private index(source: EffectEntrySource, category: CompendiumCategory): Promise<CategoryIndex> {
    const known = this.indexes.get(category);
    if (known) return known;
    const job = source.listCategory(category).then((entries): CategoryIndex => {
      const byName = new Map<string, string[]>();
      const bySlug = new Map<string, string[]>();
      const add = (map: Map<string, string[]>, key: string, id: string): void => {
        const list = map.get(key);
        if (list) list.push(id);
        else map.set(key, [id]);
      };
      const byId = new Map<string, Pf2eCompendiumEntry>();
      for (const e of entries) {
        add(byName, fold(e.nameEn), e.id);
        add(bySlug, e.slug, e.id);
        byId.set(e.id, e);
      }
      return { byName, bySlug, byId };
    });
    this.indexes.set(category, job);
    job.catch(() => {
      if (this.indexes.get(category) === job) this.indexes.delete(category);
    });
    return job;
  }
}

/** The library of the running system bundle. */
export const pf2eEffectLibrary = new Pf2eEffectLibrary();
