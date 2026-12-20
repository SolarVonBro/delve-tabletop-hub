import type { IconNode } from './types';

/**
 * Game icons drawn for Delve in the Lucide grid (24x24, round joins, stroke only) so they sit next to
 * interface icons without looking foreign. Systems register their own (PF2e actions, conditions) in phase 19.
 */
export const GAME_ICONS: Record<string, IconNode> = {
  'dice-d4': [
    ['path', { d: 'M12 2.75 21.25 19.5H2.75z' }],
    ['path', { d: 'M12 2.75v11.5M12 14.25l9.25 5.25M12 14.25 2.75 19.5' }],
  ],
  'dice-d6': [
    ['path', { d: 'M12 2.5 20.5 7.25v9.5L12 21.5l-8.5-4.75v-9.5z' }],
    ['path', { d: 'M3.5 7.25 12 12l8.5-4.75M12 12v9.5' }],
  ],
  'dice-d8': [
    ['path', { d: 'M12 2.5 20.5 7.25v9.5L12 21.5l-8.5-4.75v-9.5z' }],
    ['path', { d: 'M12 2.5 20.5 16.75H3.5z' }],
  ],
  'dice-d10': [
    ['path', { d: 'M12 2.5 21.5 11 12 21.5 2.5 11z' }],
    ['path', { d: 'M12 2.5 7 12.5l5 3 5-3z' }],
    ['path', { d: 'M12 15.5v6M7 12.5 2.5 11M17 12.5l4.5-1.5' }],
  ],
  'dice-d12': [
    [
      'path',
      {
        d: 'M12 2.4l5.64 1.83 3.49 4.8v5.94l-3.49 4.8L12 21.6l-5.64-1.83-3.49-4.8V9.03l3.49-4.8z',
      },
    ],
    ['path', { d: 'M12 7.5l4.66 3.39-1.78 5.47H9.12l-1.78-5.47z' }],
    [
      'path',
      {
        d: 'M12 7.5V2.4M16.66 10.89l4.47-1.86M14.88 16.36l2.76 3.41M9.12 16.36l-2.76 3.41M7.34 10.89 2.87 9.03',
      },
    ],
  ],
  'dice-d20': [
    ['path', { d: 'M12 2.5 20.5 7.25v9.5L12 21.5l-8.5-4.75v-9.5z' }],
    ['path', { d: 'M12 7.5 16.5 15h-9z' }],
    [
      'path',
      {
        d: 'M12 2.5v5M3.5 7.25 12 7.5l8.5-.25M3.5 7.25 7.5 15M20.5 7.25 16.5 15M3.5 16.75 7.5 15M20.5 16.75 16.5 15M12 21.5 7.5 15M12 21.5l4.5-6.5',
      },
    ],
  ],
  /** A token on the map: a ring with a portrait silhouette. */
  token: [
    ['circle', { cx: '12', cy: '12', r: '9.5' }],
    ['circle', { cx: '12', cy: '10', r: '3' }],
    ['path', { d: 'M6.7 18.2a6 6 0 0 1 10.6 0' }],
  ],
  /** Measured template: a cone from a point. */
  'template-cone': [
    ['path', { d: 'M3 12 20 4.5M3 12l17 7.5' }],
    ['path', { d: 'M20 4.5a17 17 0 0 1 0 15' }],
    ['circle', { cx: '3', cy: '12', r: '1' }],
  ],
  /** Region: a dashed polygon area. */
  region: [['path', { d: 'M4 6.5 10 3l9 4-1.5 10L9 21l-6-5z', 'stroke-dasharray': '3 2.5' }]],
};
