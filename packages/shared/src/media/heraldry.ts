/**
 * Procedural heraldic portraits for actors and tokens without an image: a roundel with a divided
 * field, a charge silhouette and the bearer's initials. Deterministic per seed (actor id), pure SVG
 * markup — no external images or fonts.
 */

export interface HeraldryOptions {
  /** Stable seed, usually the actor or token id. */
  seed: string;
  /** Name for the initials. */
  name: string;
  /** Optional main tincture (`#rrggbb`), e.g. the owning player's colour. */
  tint?: string | null;
  /** Rendered size in pixels (the SVG scales; this sets intrinsic size). */
  size?: number;
}

export interface HeraldryDesign {
  field: string;
  division: string;
  charge: HeraldryCharge;
  partition: HeraldryPartition;
  metal: string;
  initials: string;
}

export const HERALDRY_CHARGES = [
  'sword',
  'tower',
  'star',
  'crescent',
  'crown',
  'key',
  'flame',
  'leaf',
  'axe',
  'eye',
  'wolf',
  'raven',
] as const;
export type HeraldryCharge = (typeof HERALDRY_CHARGES)[number];

export const HERALDRY_PARTITIONS = [
  'plain',
  'pale',
  'fess',
  'bend',
  'quarterly',
  'chevron',
] as const;
export type HeraldryPartition = (typeof HERALDRY_PARTITIONS)[number];

/** Matte tinctures that sit well on the Delve graphite palette. */
const TINCTURES = [
  '#7a2e2a', // gules
  '#2f4f7a', // azure
  '#2f5e3e', // vert
  '#5a3a6e', // purpure
  '#2b2b30', // sable
  '#7a5230', // tenné
  '#36606a', // teal
  '#6b2f4a', // sanguine
];
const METALS = ['#c9b07a', '#d8d4cc'];

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pick<T>(list: readonly T[], n: number): T {
  return list[n % list.length]!;
}

function darken(hex: string, k: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const v = parseInt(m[1]!, 16);
  const c = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((x) => Math.round(x * k));
  return `#${c.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

/** Up to two initials: first letters of the first and last words (`Мира Вечерняя` -> `МВ`). */
export function heraldryInitials(name: string): string {
  const words = name
    .replace(/[«»"()[\]{}]/g, ' ')
    .split(/[\s\-–—_]+/)
    .filter((w) => /\p{L}/u.test(w));
  if (words.length === 0) return '?';
  const first = [...words[0]!].find((ch) => /\p{L}/u.test(ch)) ?? '';
  const last =
    words.length > 1 ? ([...words[words.length - 1]!].find((ch) => /\p{L}/u.test(ch)) ?? '') : '';
  return (first + last).toLocaleUpperCase();
}

export function heraldryDesign(options: HeraldryOptions): HeraldryDesign {
  const h = hashString(options.seed || options.name);
  const tint = options.tint && /^#[0-9a-f]{6}$/i.test(options.tint) ? options.tint : null;
  const field = tint ?? pick(TINCTURES, h);
  let division = pick(TINCTURES, (h >>> 5) + 3);
  if (division === field) division = pick(TINCTURES, (h >>> 5) + 4);
  return {
    field,
    division: darken(division, 0.9),
    charge: pick(HERALDRY_CHARGES, h >>> 9),
    partition: pick(HERALDRY_PARTITIONS, h >>> 14),
    metal: pick(METALS, h >>> 19),
    initials: heraldryInitials(options.name),
  };
}

/** Charge silhouettes on a 100×100 box centred at (50, 46). */
const CHARGE_PATHS: Record<HeraldryCharge, string> = {
  sword: 'M48 14h4v46h8v5H52v9a4 4 0 1 1-4 0v-9H40v-5h8z',
  tower: 'M33 30h6v-6h6v6h10v-6h6v6h6v8h-4v32H37V38h-4zM46 56h8v14h-8z',
  star: 'M50 16l8.8 20.4 22.2 2-16.8 14.6 5 21.6L50 63.4 30.8 74.6l5-21.6L19 38.4l22.2-2z',
  crescent: 'M58 18a30 30 0 1 0 0 56 24 24 0 1 1 0-56z',
  crown: 'M24 64l-4-30 15 14 15-22 15 22 15-14-4 30zM24 68h52v7H24z',
  key: 'M44 18a14 14 0 1 1 0 28 14 14 0 0 1 0-28zm0 8a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM41 44h6v34h-6zM47 64h10v6H47zM47 72h7v6h-7z',
  flame: 'M50 14c4 14 20 20 20 38a20 20 0 0 1-40 0c0-10 6-14 8-22 3 6 6 8 8 8-2-8 0-16 4-24z',
  leaf: 'M50 14c20 10 26 32 14 50-4 6-9 9-14 10-5-1-10-4-14-10-12-18-6-40 14-50zM49 40h2v38h-2z',
  axe: 'M47 14h6v66h-6zM53 20c16 0 24 8 24 20s-8 20-24 20z',
  eye: 'M16 46c12-16 24-22 34-22s22 6 34 22c-12 16-24 22-34 22S28 62 16 46zm34-12a12 12 0 1 0 0 24 12 12 0 0 0 0-24z',
  wolf: 'M28 22l12 14h20l12-14v22l-6 12-16 16-16-16-6-12zM42 46h4v4h-4zM54 46h4v4h-4z',
  raven: 'M22 50c8-14 22-22 36-20l10-8 4 6-6 6c6 6 8 14 6 22l8 12H64l-6 8-4-8c-14 2-26-4-32-18z',
};

function partitionPath(p: HeraldryPartition): string {
  switch (p) {
    case 'plain':
      return '';
    case 'pale':
      return 'M50 0H100V100H50z';
    case 'fess':
      return 'M0 50H100V100H0z';
    case 'bend':
      return 'M0 0L100 100H0z';
    case 'quarterly':
      return 'M50 0H100V50H50zM0 50H50V100H0z';
    case 'chevron':
      return 'M0 100L50 52L100 100z';
  }
}

function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

/** SVG markup of the portrait (square, transparent outside the roundel). */
export function heraldicPortraitSvg(options: HeraldryOptions): string {
  const d = heraldryDesign(options);
  const size = Math.max(16, Math.round(options.size ?? 256));
  const part = partitionPath(d.partition);
  const initials = escapeXml(d.initials);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">`,
    '<defs><clipPath id="r"><circle cx="50" cy="50" r="47"/></clipPath>',
    '<radialGradient id="s" cx="38%" cy="32%" r="75%"><stop offset="0" stop-color="#fff" stop-opacity=".16"/>',
    '<stop offset="1" stop-color="#000" stop-opacity=".28"/></radialGradient></defs>',
    `<g clip-path="url(#r)"><rect width="100" height="100" fill="${d.field}"/>`,
    part ? `<path d="${part}" fill="${d.division}"/>` : '',
    `<path d="${CHARGE_PATHS[d.charge]}" fill="${d.metal}" fill-opacity=".92" transform="translate(50 42) scale(.62) translate(-50 -46)"/>`,
    `<rect y="68" width="100" height="32" fill="#1c1c1e" fill-opacity=".72"/>`,
    `<text x="50" y="88" text-anchor="middle" font-family="Cormorant Garamond, Georgia, serif" font-weight="700" font-size="${d.initials.length > 1 ? 19 : 22}" letter-spacing="1" fill="${d.metal}">${initials}</text>`,
    '<rect width="100" height="100" fill="url(#s)"/></g>',
    `<circle cx="50" cy="50" r="47" fill="none" stroke="${d.metal}" stroke-width="3"/>`,
    '</svg>',
  ].join('');
}

/** `data:` URL of the portrait, usable as an `<img>` source or token texture. */
export function heraldicPortraitDataUrl(options: HeraldryOptions): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(heraldicPortraitSvg(options))}`;
}
