import type { CompendiumUuidCandidate, CompendiumUuidResolution } from '@delve/sdk';
import type { CompendiumCategory, Pf2eCompendiumEntry } from './types.js';

/**
 * PF2e compendium UUID resolution over the compact segmented index (summaries).
 *
 * The resolver never opens segment files: it builds three small maps once from the summaries
 * already present in the compendium runtime (Foundry id -> entries, normalized exact name ->
 * entries, category + slug -> entries) and answers from them synchronously.
 */

const DOCUMENT_ID = /^[A-Za-z0-9]{16}$/;

const COMPENDIUM_CATEGORIES: ReadonlySet<string> = new Set([
  'weapon',
  'armor',
  'shield',
  'equipment',
  'consumable',
  'backpack',
  'treasure',
  'kit',
  'spell',
  'spellcastingEntry',
  'feat',
  'ancestry',
  'heritage',
  'background',
  'class',
  'deity',
  'action',
  'condition',
  'effect',
  'affliction',
  'lore',
  'melee',
  'campaignFeature',
  'npc',
  'hazard',
  'vehicle',
  'familiar',
  'rune',
]);

const DOCUMENT_TYPE_TOKENS: ReadonlySet<string> = new Set([
  'Item',
  'Actor',
  'JournalEntry',
  'JournalEntryPage',
  'Macro',
  'RollTable',
  'Token',
  'Scene',
  'Cards',
  'Playlist',
  'User',
  'Folder',
  'Combat',
  'Adventure',
  'TableResult',
]);

const WORLD_DOCUMENT_PREFIX =
  /^(?:Actor|Item|Token|JournalEntry|JournalEntryPage|Scene|Macro)\./;

const EMBEDDED_KEY = /^[A-Za-z0-9]{16}\.[A-Z][A-Za-z]+\..+/;

const ACTOR_CATEGORIES: readonly CompendiumCategory[] = ['npc', 'hazard', 'vehicle', 'familiar'];

/**
 * Known Foundry pack -> compendium categories. This map only narrows name lookups; it is never
 * treated as proof that an entry belongs to a pack (only an explicit `fvtt-<pack>-<id>` id is).
 */
const PACK_CATEGORIES: Readonly<Record<string, readonly CompendiumCategory[]>> = {
  conditionitems: ['condition'],
  'feats-srd': ['feat'],
  classfeatures: ['feat', 'equipment'],
  ancestryfeatures: ['feat'],
  ancestries: ['ancestry'],
  heritages: ['heritage'],
  backgrounds: ['background'],
  classes: ['class'],
  deities: ['deity'],
  'bestiary-ability-glossary-srd': ['action'],
  'bestiary-family-ability-glossary': ['action'],
  'familiar-abilities': ['action'],
  actionspf2e: ['action'],
  'adventure-specific-actions': ['action', 'feat'],
  'spells-srd': ['spell'],
  'kingmaker-features': ['campaignFeature', 'effect'],
  'campaign-effects': ['effect', 'feat'],
  'boons-and-curses': ['feat', 'effect'],
  'pathfinder-society-boons': ['feat'],
  'equipment-srd': [
    'weapon',
    'equipment',
    'armor',
    'shield',
    'consumable',
    'backpack',
    'treasure',
    'kit',
    'rune',
  ],
  'feat-effects': ['effect'],
  'spell-effects': ['effect'],
  'bestiary-effects': ['effect'],
  'equipment-effects': ['effect'],
  'other-effects': ['effect'],
  'abomination-vaults-bestiary': ACTOR_CATEGORIES,
  'agents-of-edgewatch-bestiary': ACTOR_CATEGORIES,
  'blog-bestiary': ACTOR_CATEGORIES,
  'book-of-the-dead-bestiary': ACTOR_CATEGORIES,
  'extinction-curse-bestiary': ACTOR_CATEGORIES,
  'feybound-bestiary': ACTOR_CATEGORIES,
  'gatewalkers-bestiary': ACTOR_CATEGORIES,
  hazards: ['hazard'],
  'hells-destiny-bestiary': ACTOR_CATEGORIES,
  'howl-of-the-wild-bestiary': ACTOR_CATEGORIES,
  'kingmaker-bestiary': ACTOR_CATEGORIES,
  'lost-omens-bestiary': ACTOR_CATEGORIES,
  'menace-under-otari-bestiary': ACTOR_CATEGORIES,
  'myth-speaker-bestiary': ACTOR_CATEGORIES,
  'pathfinder-bestiary': ACTOR_CATEGORIES,
  'pathfinder-bestiary-2': ACTOR_CATEGORIES,
  'pathfinder-bestiary-3': ACTOR_CATEGORIES,
  'pathfinder-dark-archive': ACTOR_CATEGORIES,
  'pathfinder-monster-core': ACTOR_CATEGORIES,
  'pathfinder-monster-core-2': ACTOR_CATEGORIES,
  'pathfinder-npc-core': ACTOR_CATEGORIES,
  'pfs-season-1-bestiary': ACTOR_CATEGORIES,
  'pfs-season-3-bestiary': ACTOR_CATEGORIES,
  'pfs-season-5-bestiary': ACTOR_CATEGORIES,
  'pfs-season-6-bestiary': ACTOR_CATEGORIES,
  'pfs-season-7-bestiary': ACTOR_CATEGORIES,
  'rage-of-elements-bestiary': ACTOR_CATEGORIES,
  'revenge-of-the-runelords-bestiary': ACTOR_CATEGORIES,
  'season-of-ghosts-bestiary': ACTOR_CATEGORIES,
  'shadows-at-sundown-bestiary': ACTOR_CATEGORIES,
  'spore-war-bestiary': ACTOR_CATEGORIES,
  'standalone-adventures': ACTOR_CATEGORIES,
  'the-dead-gods-hand-bestiary': ACTOR_CATEGORIES,
  'vaultlines-bestiary': ACTOR_CATEGORIES,
  vehicles: ['vehicle'],
};

export function normalizeCompendiumName(name: string): string {
  return name
    .normalize('NFC')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

type ParsedCompendiumUuid =
  | { readonly kind: 'invalid' }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'slug'; readonly category: CompendiumCategory; readonly slug: string }
  | { readonly kind: 'bare-id'; readonly id: string }
  | {
      readonly kind: 'document';
      readonly pack: string;
      readonly documentType: 'Item' | 'Actor' | null;
      readonly key: string;
      readonly idShaped: boolean;
    };

/**
 * Parses a PF2e compendium UUID (without `@UUID[...]` and label). Supports only the forms found
 * in real PF2e data/contracts: `Compendium.pf2e.<pack>.(Item|Actor).<key>`,
 * `Compendium.pf2e.<pack>.<key>`, bare 16-character ids and `slug:<category>:<slug>`.
 */
export function parsePf2eUuid(uuid: string): ParsedCompendiumUuid {
  if (typeof uuid !== 'string') return { kind: 'invalid' };
  const raw = uuid.trim();
  if (!raw) return { kind: 'invalid' };

  if (/^\{(?:item|actor)\|/.test(raw)) return { kind: 'unsupported' };
  if (WORLD_DOCUMENT_PREFIX.test(raw)) return { kind: 'unsupported' };

  const slugMatch = /^slug:([^:]+):(.+)$/.exec(raw);
  if (slugMatch) {
    const category = slugMatch[1]!.trim();
    const slug = slugMatch[2]!.trim();
    if (!category || !slug || !COMPENDIUM_CATEGORIES.has(category)) return { kind: 'invalid' };
    return { kind: 'slug', category: category as CompendiumCategory, slug };
  }

  if (DOCUMENT_ID.test(raw)) return { kind: 'bare-id', id: raw };

  if (!raw.startsWith('Compendium.')) return { kind: 'invalid' };
  let rest = raw.slice('Compendium.'.length);
  if (!rest) return { kind: 'invalid' };

  const pkgEnd = rest.indexOf('.');
  if (pkgEnd <= 0) return { kind: 'invalid' };
  const pkg = rest.slice(0, pkgEnd);
  rest = rest.slice(pkgEnd + 1);
  if (pkg !== 'pf2e') return { kind: 'unsupported' };

  const packEnd = rest.indexOf('.');
  if (packEnd <= 0) return { kind: 'invalid' };
  const pack = rest.slice(0, packEnd);
  rest = rest.slice(packEnd + 1);
  if (!pack || !rest || rest.startsWith('.')) return { kind: 'invalid' };

  const firstDot = rest.indexOf('.');
  const first = firstDot >= 0 ? rest.slice(0, firstDot) : rest;

  if (DOCUMENT_TYPE_TOKENS.has(first)) {
    if (firstDot < 0) return { kind: 'invalid' };
    if (first !== 'Item' && first !== 'Actor') return { kind: 'unsupported' };
    const key = rest.slice(firstDot + 1).trim();
    if (!key) return { kind: 'invalid' };
    if (EMBEDDED_KEY.test(key)) return { kind: 'unsupported' };
    if (key.startsWith('.')) return { kind: 'invalid' };
    return {
      kind: 'document',
      pack,
      documentType: first,
      key,
      idShaped: DOCUMENT_ID.test(key),
    };
  }

  if (EMBEDDED_KEY.test(rest)) return { kind: 'unsupported' };
  const key = rest.trim();
  if (!key || key.startsWith('.')) return { kind: 'invalid' };
  return {
    kind: 'document',
    pack,
    documentType: null,
    key,
    idShaped: DOCUMENT_ID.test(key),
  };
}

interface IndexedUuidEntry {
  readonly entry: Pf2eCompendiumEntry;
  /** Pack recovered from a collision-renamed id `fvtt-<pack>-<id16>`; `null` when unknown. */
  readonly confirmedPack: string | null;
  /** Original Foundry `_id` for `fvtt-...` entries. */
  readonly foundryId: string | null;
}

function indexFoundryId(entryId: string): { foundryId: string; pack: string | null } | null {
  if (!entryId.startsWith('fvtt-')) return null;
  const rest = entryId.slice('fvtt-'.length);
  if (!rest) return null;
  if (DOCUMENT_ID.test(rest)) return { foundryId: rest, pack: null };
  // The build script renames only collided ids to `fvtt-<pack>-<original 16-char id>`.
  const renamed = /^(.+)-([A-Za-z0-9]{16})$/.exec(rest);
  if (renamed) return { foundryId: renamed[2]!, pack: renamed[1]! };
  return { foundryId: rest, pack: null };
}

function toCandidate(indexed: IndexedUuidEntry): CompendiumUuidCandidate {
  const { entry } = indexed;
  const name = entry.nameRu || entry.nameEn;
  const altName =
    entry.nameEn && entry.nameEn !== name
      ? entry.nameEn
      : entry.nameRu && entry.nameRu !== name
        ? entry.nameRu
        : null;
  return {
    entryId: entry.id,
    documentType: entry.documentType,
    name,
    ...(altName ? { altName } : {}),
    category: entry.category,
    ...(entry.source ? { source: entry.source } : {}),
    ...(typeof entry.level === 'number' && Number.isFinite(entry.level)
      ? { level: entry.level }
      : {}),
    ...(entry.img ? { icon: entry.img } : {}),
  };
}

function ambiguous(indexed: readonly IndexedUuidEntry[]): CompendiumUuidResolution {
  return { status: 'ambiguous', candidates: indexed.map(toCandidate) };
}

function okEntry(
  indexed: IndexedUuidEntry,
  matchedBy: 'id' | 'pack-id' | 'name' | 'slug',
  packVerified: boolean,
): CompendiumUuidResolution {
  return {
    status: 'ok',
    entryId: indexed.entry.id,
    documentType: indexed.entry.documentType,
    matchedBy,
    packVerified,
  };
}

function matchesType(
  indexed: IndexedUuidEntry,
  documentType: 'Item' | 'Actor' | null,
): boolean {
  return documentType === null || indexed.entry.documentType === documentType;
}

/** Resolution index built lazily once per compendium data version from compact summaries. */
export class CompendiumUuidIndex {
  private readonly byFoundryId = new Map<string, IndexedUuidEntry[]>();
  private readonly byName = new Map<string, IndexedUuidEntry[]>();
  private readonly byCategorySlug = new Map<string, IndexedUuidEntry[]>();
  private built = false;

  constructor(private readonly entries: readonly Pf2eCompendiumEntry[]) {}

  get isBuilt(): boolean {
    return this.built;
  }

  private build(): void {
    if (this.built) return;
    for (const entry of this.entries) {
      const foundry = indexFoundryId(entry.id);
      const indexed: IndexedUuidEntry = {
        entry,
        confirmedPack: foundry?.pack ?? null,
        foundryId: foundry?.foundryId ?? null,
      };
      if (foundry) {
        const list = this.byFoundryId.get(foundry.foundryId);
        if (list) list.push(indexed);
        else this.byFoundryId.set(foundry.foundryId, [indexed]);
      }
      const nameKey = normalizeCompendiumName(entry.nameEn);
      if (nameKey) {
        const list = this.byName.get(nameKey);
        if (list) list.push(indexed);
        else this.byName.set(nameKey, [indexed]);
      }
      if (entry.slug) {
        const slugKey = `${entry.category}:${entry.slug}`;
        const list = this.byCategorySlug.get(slugKey);
        if (list) list.push(indexed);
        else this.byCategorySlug.set(slugKey, [indexed]);
      }
    }
    this.built = true;
  }

  resolve(uuid: string): CompendiumUuidResolution {
    const parsed = parsePf2eUuid(uuid);
    if (parsed.kind === 'invalid') return { status: 'invalid' };
    if (parsed.kind === 'unsupported') return { status: 'unsupported' };
    this.build();

    if (parsed.kind === 'slug') {
      const indexed = this.byCategorySlug.get(`${parsed.category}:${parsed.slug}`) ?? [];
      if (indexed.length === 0) return { status: 'missing' };
      if (indexed.length > 1) return ambiguous(indexed);
      return okEntry(indexed[0]!, 'slug', false);
    }

    if (parsed.kind === 'bare-id') {
      const indexed = this.byFoundryId.get(parsed.id) ?? [];
      return this.resolveId(indexed, null, null);
    }

    const { pack, documentType, key } = parsed;
    const idCandidates = this.byFoundryId.get(key);
    if (idCandidates && idCandidates.length > 0) {
      return this.resolveId(idCandidates, pack, documentType);
    }
    // A real document name can be a 16-character alphanumeric token (e.g. Prestidigitation).
    // When no entry carries that Foundry id, the token is matched as an exact document name.
    return this.resolveName(key, pack, documentType);
  }

  private resolveId(
    all: readonly IndexedUuidEntry[],
    pack: string | null,
    documentType: 'Item' | 'Actor' | null,
  ): CompendiumUuidResolution {
    const typed = all.filter((candidate) => matchesType(candidate, documentType));
    if (typed.length === 0) return { status: 'missing' };

    if (pack !== null) {
      const packMatched = typed.filter(
        (candidate) => candidate.confirmedPack !== null && candidate.confirmedPack === pack,
      );
      if (packMatched.length === 1) return okEntry(packMatched[0]!, 'pack-id', true);
      if (packMatched.length > 1) return ambiguous(packMatched);

      // Entries renamed with another pack definitely do not belong to the requested pack.
      const plausible = typed.filter((candidate) => candidate.confirmedPack === null);
      if (plausible.length === 0) return { status: 'missing' };
      // A collided id whose requested pack is not proven could be this base entry or a renamed
      // entry of yet another pack; never pick the base entry on a guess.
      if (typed.length > 1 || plausible.length > 1) return ambiguous(plausible);
      return okEntry(plausible[0]!, 'id', false);
    }

    if (typed.length === 1) return okEntry(typed[0]!, 'id', false);
    return ambiguous(typed);
  }

  private resolveName(
    key: string,
    pack: string | null,
    documentType: 'Item' | 'Actor' | null,
  ): CompendiumUuidResolution {
    const indexed = this.byName.get(normalizeCompendiumName(key)) ?? [];
    const typed = indexed.filter((candidate) => matchesType(candidate, documentType));
    if (typed.length === 0) return { status: 'missing' };

    if (pack !== null) {
      const packMatched = typed.filter(
        (candidate) => candidate.confirmedPack !== null && candidate.confirmedPack === pack,
      );
      if (packMatched.length === 1) return okEntry(packMatched[0]!, 'name', true);
      if (packMatched.length > 1) return ambiguous(packMatched);

      if (!Object.prototype.hasOwnProperty.call(PACK_CATEGORIES, pack)) {
        // Unknown pack: never resolve by a global name match alone; offer the candidates instead.
        return ambiguous(typed);
      }
      const allowed = new Set<string>(PACK_CATEGORIES[pack]!);
      const categoryMatched = typed.filter((candidate) => allowed.has(candidate.entry.category));
      if (categoryMatched.length === 0) return { status: 'missing' };
      if (categoryMatched.length === 1) return okEntry(categoryMatched[0]!, 'name', false);
      return ambiguous(categoryMatched);
    }

    if (typed.length === 1) return okEntry(typed[0]!, 'name', false);
    return ambiguous(typed);
  }
}
