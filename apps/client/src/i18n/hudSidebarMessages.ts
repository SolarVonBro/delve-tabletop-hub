import type { MessageDictionary } from '@delve/shared';

/** Token HUD sidebars: counters, controls and drop-downs of the cards (`TokenHudSidebar.vue`). */
export const hudSidebarMessagesRu: MessageDictionary = {
  game: {
    hud: {
      sidebar: {
        decrease: 'Уменьшить: {label}',
        increase: 'Увеличить: {label}',
        confirm: 'Нажмите ещё раз, чтобы подтвердить: {label}',
        roll: 'Бросить',
        use: 'Выполнить',
        dragVariant: 'Перетащите в слот, чтобы сохранить этот вариант',
        rollNamed: 'Бросить: {label}',
      },
    },
  },
};

export const hudSidebarMessagesEn: MessageDictionary = {
  game: {
    hud: {
      sidebar: {
        decrease: 'Decrease: {label}',
        increase: 'Increase: {label}',
        confirm: 'Click again to confirm: {label}',
        roll: 'Roll',
        use: 'Use',
        dragVariant: 'Drag to a slot to keep this variant',
        rollNamed: 'Roll: {label}',
      },
    },
  },
};
