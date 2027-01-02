export interface HelpArticleMeta {
  id: string;
  icon: string;
  titleKey: string;
  tagsKey: string;
  bodyKey: string;
}

export const HELP_ARTICLES: readonly HelpArticleMeta[] = [
  {
    id: 'gettingStarted',
    icon: 'compass',
    titleKey: 'app.help.articles.gettingStarted.title',
    tagsKey: 'app.help.articles.gettingStarted.tags',
    bodyKey: 'app.help.articles.gettingStarted.body',
  },
  {
    id: 'connectingPlayers',
    icon: 'wifi',
    titleKey: 'app.help.articles.connectingPlayers.title',
    tagsKey: 'app.help.articles.connectingPlayers.tags',
    bodyKey: 'app.help.articles.connectingPlayers.body',
  },
  {
    id: 'internetTrouble',
    icon: 'globe',
    titleKey: 'app.help.articles.internetTrouble.title',
    tagsKey: 'app.help.articles.internetTrouble.tags',
    bodyKey: 'app.help.articles.internetTrouble.body',
  },
  {
    id: 'delveSync',
    icon: 'link',
    titleKey: 'app.help.articles.delveSync.title',
    tagsKey: 'app.help.articles.delveSync.tags',
    bodyKey: 'app.help.articles.delveSync.body',
  },
  {
    id: 'systemsAndModules',
    icon: 'puzzle',
    titleKey: 'app.help.articles.systemsAndModules.title',
    tagsKey: 'app.help.articles.systemsAndModules.tags',
    bodyKey: 'app.help.articles.systemsAndModules.body',
  },
  {
    id: 'performance',
    icon: 'zap',
    titleKey: 'app.help.articles.performance.title',
    tagsKey: 'app.help.articles.performance.tags',
    bodyKey: 'app.help.articles.performance.body',
  },
  {
    id: 'hotkeys',
    icon: 'keyboard',
    titleKey: 'app.help.articles.hotkeys.title',
    tagsKey: 'app.help.articles.hotkeys.tags',
    bodyKey: 'app.help.articles.hotkeys.body',
  },
  ...(
    [
      ['firstFight', 'swords'],
      ['tokensAndVision', 'eye'],
      ['diceAndChat', 'dices'],
      ['filesAndScenes', 'folder-open'],
      ['sceneWindow', 'map'],
      ['regions', 'hexagon'],
      ['compendium', 'library'],
      ['gmSecrets', 'eye-off'],
      ['starterWorld', 'castle'],
    ] as const
  ).map(([id, icon]) => ({
    id,
    icon,
    titleKey: `app.help.articles.${id}.title`,
    tagsKey: `app.help.articles.${id}.tags`,
    bodyKey: `app.help.articles.${id}.body`,
  })),
];

/** Lower-case, `ё` → `е`, punctuation to spaces: the same folding for queries and articles. */
export function foldHelpText(text: string): string {
  return text
    .toLocaleLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}+]+/gu, ' ')
    .trim();
}

/**
 * Offline help search: every query word must start a word of the article (title, tags or text);
 * title hits rank above tag hits, tag hits above body hits.
 */
export function searchHelpArticles<T extends HelpArticleMeta>(
  articles: readonly T[],
  query: string,
  translate: (key: string) => string,
): T[] {
  const words = foldHelpText(query).split(' ').filter(Boolean);
  if (words.length === 0) return [...articles];
  const scored: Array<{ article: T; score: number; order: number }> = [];
  articles.forEach((article, order) => {
    const fields = [
      { words: foldHelpText(translate(article.titleKey)).split(' '), weight: 6 },
      { words: foldHelpText(translate(article.tagsKey)).split(' '), weight: 3 },
      { words: foldHelpText(translate(article.bodyKey)).split(' '), weight: 1 },
    ];
    let score = 0;
    for (const w of words) {
      let best = 0;
      for (const f of fields) {
        if (f.words.some((fw) => fw.startsWith(w))) best = Math.max(best, f.weight);
      }
      if (best === 0) return;
      score += best;
    }
    scored.push({ article, score, order });
  });
  return scored.sort((a, b) => b.score - a.score || a.order - b.order).map((x) => x.article);
}

export interface OpenSourceLicenseEntry {
  name: string;
  license: string;
  note: string;
}

export const OPEN_SOURCE_LICENSES: readonly OpenSourceLicenseEntry[] = [
  { name: 'Vue 3', license: 'MIT', note: 'Reactive UI framework' },
  { name: 'PixiJS v8', license: 'MIT', note: '2D WebGPU / WebGL2 canvas renderer' },
  { name: 'Tauri v2', license: 'MIT / Apache-2.0', note: 'Native desktop shell' },
  { name: 'Lucide Icons', license: 'ISC', note: 'Interface vector icon set' },
  { name: 'game-icons.net', license: 'CC BY 3.0', note: 'Map pins by Lorc and Delapouite' },
  { name: 'Inter / Cormorant Garamond / Literata', license: 'SIL OFL 1.1', note: 'Typography' },
  { name: 'SQLite (rusqlite)', license: 'Public Domain / MIT', note: 'Local WAL + FTS5 database' },
  { name: 'Pathfinder 2e Remaster Rules', license: 'ORC License', note: 'Paizo Inc.' },
  {
    name: 'foundryvtt/pf2e compendium data',
    license: 'ORC License / OGL 1.0a',
    note: 'Open game content only; Pathfinder is a trademark of Paizo Inc.',
  },
  { name: 'Delve Wiki PF2e (RU)', license: 'ORC License', note: 'Russian names and texts' },
];
