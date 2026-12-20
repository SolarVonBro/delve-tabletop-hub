import type { MessageDictionary } from '@delve/shared';

/** Strings of the design-system components (namespace `ui`). Keys must match in both languages. */
export const uiMessagesRu: MessageDictionary = {
  ui: {
    /** Language names are endonyms: the same in every interface language. */
    language: { ru: 'Русский', en: 'English' },
    close: 'Закрыть',
    cancel: 'Отмена',
    confirm: 'Подтвердить',
    clear: 'Очистить',
    search: 'Поиск',
    loading: 'Загрузка…',
    noResults: 'Ничего не найдено',
    select: { placeholder: 'Выберите…' },
    number: { increase: 'Увеличить', decrease: 'Уменьшить' },
    file: { browse: 'Обзор', placeholder: 'Путь или ссылка на файл' },
    color: { pick: 'Выбрать цвет', presets: 'Готовые цвета' },
    window: {
      collapse: 'Свернуть',
      expand: 'Развернуть',
      maximize: 'Во весь экран',
      restore: 'Обычный размер',
      close: 'Закрыть окно',
      suspended: 'Окно приостановлено, чтобы сберечь память',
      resume: 'Нажмите, чтобы продолжить',
    },
    toast: { region: 'Уведомления', dismiss: 'Скрыть уведомление' },
    tree: { expand: 'Раскрыть папку', collapse: 'Свернуть папку' },
    list: {
      more: {
        one: 'и ещё {count} — уточните поиск',
        few: 'и ещё {count} — уточните поиск',
        many: 'и ещё {count} — уточните поиск',
        other: 'и ещё {count} — уточните поиск',
      },
    },
  },
};

export const uiMessagesEn: MessageDictionary = {
  ui: {
    language: { ru: 'Русский', en: 'English' },
    close: 'Close',
    cancel: 'Cancel',
    confirm: 'Confirm',
    clear: 'Clear',
    search: 'Search',
    loading: 'Loading…',
    noResults: 'Nothing found',
    select: { placeholder: 'Choose…' },
    number: { increase: 'Increase', decrease: 'Decrease' },
    file: { browse: 'Browse', placeholder: 'File path or link' },
    color: { pick: 'Pick a colour', presets: 'Preset colours' },
    window: {
      collapse: 'Collapse',
      expand: 'Expand',
      maximize: 'Maximize',
      restore: 'Restore size',
      close: 'Close window',
      suspended: 'This window is paused to save memory',
      resume: 'Click to continue',
    },
    toast: { region: 'Notifications', dismiss: 'Dismiss notification' },
    tree: { expand: 'Expand folder', collapse: 'Collapse folder' },
    list: {
      more: {
        one: 'and {count} more — refine the search',
        other: 'and {count} more — refine the search',
      },
    },
  },
};
