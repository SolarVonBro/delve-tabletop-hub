/**
 * Bundled fonts (SIL Open Font License 1.1), latin + cyrillic subsets only:
 * - Inter (variable) for the interface;
 * - Cormorant Garamond 600/700 for headings of game documents (from 20 px);
 * - Literata (variable) for long reading text of journals and descriptions.
 *
 * Faces are registered through the CSS Font Loading API instead of @font-face rules so Vite resolves the
 * files from the packages and only these two subsets end up in the build. A registered face is
 * downloaded the first time text needs it, like an @font-face rule.
 */
import interCyrillic from '@fontsource-variable/inter/files/inter-cyrillic-wght-normal.woff2?url';
import interLatin from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url';
import literataCyrillic from '@fontsource-variable/literata/files/literata-cyrillic-wght-normal.woff2?url';
import literataCyrillicItalic from '@fontsource-variable/literata/files/literata-cyrillic-wght-italic.woff2?url';
import literataLatin from '@fontsource-variable/literata/files/literata-latin-wght-normal.woff2?url';
import literataLatinItalic from '@fontsource-variable/literata/files/literata-latin-wght-italic.woff2?url';
import cormorantCyrillic600 from '@fontsource/cormorant-garamond/files/cormorant-garamond-cyrillic-600-normal.woff2?url';
import cormorantCyrillic700 from '@fontsource/cormorant-garamond/files/cormorant-garamond-cyrillic-700-normal.woff2?url';
import cormorantLatin600 from '@fontsource/cormorant-garamond/files/cormorant-garamond-latin-600-normal.woff2?url';
import cormorantLatin700 from '@fontsource/cormorant-garamond/files/cormorant-garamond-latin-700-normal.woff2?url';

/** Unicode ranges of the fontsource "latin" and "cyrillic" subsets. */
export const LATIN_RANGE =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
export const CYRILLIC_RANGE = 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116';

export interface FontFaceSpec {
  family: string;
  url: string;
  weight: string;
  style: 'normal' | 'italic';
  unicodeRange: string;
}

export const DELVE_FONT_FACES: readonly FontFaceSpec[] = [
  {
    family: 'Inter Variable',
    url: interLatin,
    weight: '100 900',
    style: 'normal',
    unicodeRange: LATIN_RANGE,
  },
  {
    family: 'Inter Variable',
    url: interCyrillic,
    weight: '100 900',
    style: 'normal',
    unicodeRange: CYRILLIC_RANGE,
  },
  {
    family: 'Literata Variable',
    url: literataLatin,
    weight: '200 900',
    style: 'normal',
    unicodeRange: LATIN_RANGE,
  },
  {
    family: 'Literata Variable',
    url: literataCyrillic,
    weight: '200 900',
    style: 'normal',
    unicodeRange: CYRILLIC_RANGE,
  },
  {
    family: 'Literata Variable',
    url: literataLatinItalic,
    weight: '200 900',
    style: 'italic',
    unicodeRange: LATIN_RANGE,
  },
  {
    family: 'Literata Variable',
    url: literataCyrillicItalic,
    weight: '200 900',
    style: 'italic',
    unicodeRange: CYRILLIC_RANGE,
  },
  {
    family: 'Cormorant Garamond',
    url: cormorantLatin600,
    weight: '600',
    style: 'normal',
    unicodeRange: LATIN_RANGE,
  },
  {
    family: 'Cormorant Garamond',
    url: cormorantCyrillic600,
    weight: '600',
    style: 'normal',
    unicodeRange: CYRILLIC_RANGE,
  },
  {
    family: 'Cormorant Garamond',
    url: cormorantLatin700,
    weight: '700',
    style: 'normal',
    unicodeRange: LATIN_RANGE,
  },
  {
    family: 'Cormorant Garamond',
    url: cormorantCyrillic700,
    weight: '700',
    style: 'normal',
    unicodeRange: CYRILLIC_RANGE,
  },
];

let registered = false;

/** Registers the bundled faces once. Safe to call where the Font Loading API is missing (tests, old engines). */
export function registerDelveFonts(
  target: FontFaceSet | undefined = globalThis.document?.fonts,
): number {
  if (registered || !target || typeof FontFace === 'undefined') return 0;
  registered = true;
  for (const spec of DELVE_FONT_FACES) {
    const face = new FontFace(spec.family, `url(${spec.url}) format('woff2')`, {
      weight: spec.weight,
      style: spec.style,
      unicodeRange: spec.unicodeRange,
      display: 'swap',
    });
    target.add(face);
  }
  return DELVE_FONT_FACES.length;
}
