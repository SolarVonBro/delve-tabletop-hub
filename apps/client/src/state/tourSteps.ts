import type { MenuSectionId } from './appRouter';

/**
 * Interactive tours over the interface (UI_UX_SPEC §10): the main menu on first launch and the
 * game screen on first world entry. Targets are `data-tour` attributes; a step whose target is
 * missing (another role, collapsed panel) shows its card centred instead.
 */
export interface TourStep {
  id: string;
  icon: string;
  titleKey: string;
  bodyKey: string;
  /** CSS selector of the highlighted element. */
  target?: string;
  placement?: 'auto' | 'right' | 'left' | 'bottom' | 'top';
  /** Main menu section to open before the step. */
  section?: MenuSectionId;
  /** Shown to the GM only. */
  gmOnly?: boolean;
}

const step = (
  id: string,
  icon: string,
  target: string | undefined,
  extra: Partial<TourStep> = {},
): TourStep => ({
  id,
  icon,
  titleKey: `tour.steps.${id}.title`,
  bodyKey: `tour.steps.${id}.body`,
  ...(target ? { target } : {}),
  ...extra,
});

export const MENU_TOUR_STEPS: readonly TourStep[] = [
  step('menuWelcome', 'compass', undefined),
  step('menuWorlds', 'globe', '[data-tour="menu-nav-worlds"]', { section: 'worlds' }),
  step('menuCreateWorld', 'plus', '[data-tour="menu-create-world"]', { section: 'worlds' }),
  step('menuSystems', 'swords', '[data-tour="menu-nav-systems"]', { section: 'systems' }),
  step('menuJoin', 'log-in', '[data-tour="menu-join"]', { section: 'worlds' }),
  step('menuAccount', 'link', '[data-tour="menu-nav-account"]', { section: 'account' }),
  step('menuHelp', 'circle-help', '[data-tour="menu-nav-help"]', { section: 'help' }),
];

export const GAME_TOUR_STEPS: readonly TourStep[] = [
  step('gameWelcome', 'compass', undefined),
  step('gameScenes', 'map', '[data-tour="game-scenes"]', { placement: 'bottom' }),
  step('gameLayers', 'layers', '[data-tour="game-layers"]', { placement: 'right' }),
  step('gameCanvas', 'mouse-pointer-2', '[data-tour="game-canvas"]'),
  step('gameSidebar', 'panel-right', '[data-tour="game-sidebar"]', { placement: 'left' }),
  step('gameCombat', 'swords', '[data-tour="game-tab-combat"]', { placement: 'left' }),
  step('gameJournal', 'book-open', '[data-tour="game-tab-journals"]', { placement: 'left' }),
  step('gameFiles', 'folder-open', '[data-tour="game-files"]', {
    placement: 'bottom',
    gmOnly: true,
  }),
  step('gameMenu', 'menu', '[data-tour="game-menu"]', { placement: 'bottom' }),
];

export function tourStepsFor(steps: readonly TourStep[], isGm: boolean): TourStep[] {
  return steps.filter((s) => isGm || !s.gmOnly);
}
