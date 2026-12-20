import { s, type Infer } from '@delve/shared';
import { PLUGIN_KINDS, parseSemVer } from '../contracts/index.js';

const SemVerSchema = s
  .string({ nonEmpty: true })
  .refine((v) => parseSemVer(v) !== null, 'Must be a valid SemVer version (e.g. 1.2.0)');

const PackageIdSchema = s
  .string({ nonEmpty: true, maxLength: 96 })
  .refine(
    (v) => /^[a-z0-9][a-z0-9._-]{1,95}$/.test(v),
    'Package id must be lowercase slug (a-z, 0-9, ., _, -)',
  );

const Sha256HexSchema = s
  .string()
  .refine(
    (v) => v === '' || /^[0-9a-f]{64}$/i.test(v),
    'SHA-256 digest must be 64 hexadecimal characters',
  );

export const CatalogLocalizedTextSchema = s.object({
  name: s.string().optional(),
  description: s.string().optional(),
});

export const CatalogPackageEntrySchema = s.object({
  id: PackageIdSchema,
  kind: s.enum(PLUGIN_KINDS),
  name: s.string({ nonEmpty: true, maxLength: 120 }),
  description: s.string().default(''),
  author: s.string().default(''),
  version: SemVerSchema,
  minCoreVersion: SemVerSchema.default('1.0.0'),
  maxCoreVersion: SemVerSchema.optional(),
  homepage: s.string().optional(),
  manifestUrl: s.string().default(''),
  entryUrl: s.string().optional(),
  compendiumUrl: s.string().optional(),
  downloadUrl: s.string().default(''),
  sha256: Sha256HexSchema.default(''),
  signature: s.string().optional(),
  dependencies: s.record(s.string({ nonEmpty: true })).default(() => ({})),
  conflicts: s.array(PackageIdSchema).default(() => []),
  tags: s.array(s.string({ nonEmpty: true })).default(() => []),
  languages: s.array(s.string({ nonEmpty: true })).default(() => ['ru', 'en']),
  bundled: s.boolean().default(false),
  official: s.boolean().default(false),
  i18n: s.record(CatalogLocalizedTextSchema).default(() => ({})),
});

export type CatalogPackageEntry = Infer<typeof CatalogPackageEntrySchema>;

export const CatalogRegistrySchema = s.object({
  format: s.literal('delve-package-registry'),
  schemaVersion: s.literal(1),
  updatedAt: s.string({ nonEmpty: true }),
  publicKey: s.string().optional(),
  packages: s.array(CatalogPackageEntrySchema),
});

export type CatalogRegistry = Infer<typeof CatalogRegistrySchema>;

export function validateCatalogRegistry(raw: unknown): CatalogRegistry {
  return CatalogRegistrySchema.parse(raw, 'catalog.json');
}

export function safeValidateCatalogRegistry(raw: unknown) {
  return CatalogRegistrySchema.safeParse(raw);
}

export function localizeCatalogEntry(
  entry: CatalogPackageEntry,
  locale: string,
): { name: string; description: string } {
  const short = locale.split('-')[0]?.toLowerCase() ?? 'en';
  const loc = entry.i18n[locale] ?? entry.i18n[short];
  return {
    name: loc?.name || entry.name,
    description: loc?.description || entry.description,
  };
}
