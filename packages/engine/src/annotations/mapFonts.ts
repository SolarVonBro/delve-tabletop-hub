const DEFAULT_FONTS = ['Inter Variable', 'system-ui', 'sans-serif'];

/** The fonts for a text on the map: the chosen one, then that of the program. */
export const mapFontFamilies = (own: string): string[] => [...(own ? [own] : []), ...DEFAULT_FONTS];

/** The browser brings a font when the page asks for it; until then a text on the canvas has another one. */
export class MapFonts {
  private readonly asked = new Set<string>();

  /** `onLoaded`: what was drawn so far is to be drawn anew. */
  constructor(private readonly onLoaded: () => void) {}

  async want(own: string, text: string): Promise<void> {
    const family = mapFontFamilies(own)[0]!;
    if (this.asked.has(family) || typeof document === 'undefined' || !document.fonts) return;
    this.asked.add(family);
    const loaded = await document.fonts.load(`16px "${family}"`, text).catch(() => []);
    if (loaded.length > 0) this.onLoaded();
  }
}
