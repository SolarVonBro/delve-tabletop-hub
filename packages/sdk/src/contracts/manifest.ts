import { s, type Infer } from '@delve/shared';
import { parseSemVer } from './semver.js';

export const PLUGIN_KINDS = ['system', 'module', 'theme', 'asset-pack'] as const;
export type DelvePluginKind = (typeof PLUGIN_KINDS)[number];

export const PLUGIN_PERMISSIONS = [
  'canvas',
  'documents',
  'chat',
  'network',
  'ui',
  'storage',
  'audio',
] as const;
export type DelvePluginPermission = (typeof PLUGIN_PERMISSIONS)[number];

const SemVerStringSchema = s
  .string({ nonEmpty: true })
  .refine((v) => parseSemVer(v) !== null, 'Must be a valid SemVer version (e.g. 1.0.0)');

const PluginIdSchema = s
  .string({ nonEmpty: true, maxLength: 96 })
  .refine(
    (v) => /^[a-z0-9][a-z0-9._-]{1,95}$/.test(v),
    'Plugin id must be lowercase slug (a-z, 0-9, ., _, -)',
  );

export const PluginLanguageEntrySchema = s.object({
  lang: s.string({ nonEmpty: true, maxLength: 16 }),
  path: s.string({ nonEmpty: true }),
});

/**
 * Canonical `plugin.json` manifest schema for modules, game systems, themes, and asset packs.
 */
export const DelvePluginManifestSchema = s.object({
  id: PluginIdSchema,
  name: s.string({ nonEmpty: true, maxLength: 120 }),
  version: SemVerStringSchema,
  kind: s.enum(PLUGIN_KINDS),
  minCoreVersion: SemVerStringSchema.default('0.1.0'),
  description: s.string().default(''),
  author: s.string().default(''),
  homepage: s.string().optional(),
  dependencies: s.record(s.string({ nonEmpty: true })).default(() => ({})),
  conflicts: s.array(PluginIdSchema).default(() => []),
  permissions: s.array(s.enum(PLUGIN_PERMISSIONS)).default(() => []),
  entry: s.string({ nonEmpty: true }).default('./index.js'),
  languages: s.array(PluginLanguageEntrySchema).default(() => []),
});

export type DelvePluginManifest = Infer<typeof DelvePluginManifestSchema>;

export function validatePluginManifest(raw: unknown): DelvePluginManifest {
  return DelvePluginManifestSchema.parse(raw, 'plugin.json');
}

export function safeValidatePluginManifest(raw: unknown) {
  return DelvePluginManifestSchema.safeParse(raw);
}
