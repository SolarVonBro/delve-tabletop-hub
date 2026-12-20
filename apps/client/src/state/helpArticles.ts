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
];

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
  { name: 'Inter / Cormorant Garamond / Literata', license: 'SIL OFL 1.1', note: 'Typography' },
  { name: 'SQLite (rusqlite)', license: 'Public Domain / MIT', note: 'Local WAL + FTS5 database' },
  { name: 'Pathfinder 2e Remaster Rules', license: 'ORC License', note: 'Paizo Inc.' },
];
