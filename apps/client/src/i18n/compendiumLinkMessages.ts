import type { MessageDictionary } from '@delve/shared';

/** UUID links to compendium entries: notices, manual search and the ambiguous entry picker. */
export const compendiumLinkMessagesRu: MessageDictionary = {
  game: {
    compendiumLink: {
      missing: 'Запись не найдена в компендиуме.',
      unsupported: 'Этот тип ссылки пока не поддерживается.',
      invalid: 'Некорректная ссылка на документ.',
      unavailable: 'Не удалось загрузить компендиум.',
      searchCompendium: 'Найти в компендиуме',
      retry: 'Повторить',
      ambiguousTitle: 'Выберите запись компендиума',
      ambiguousDescription: 'Найдено несколько подходящих записей.',
      ambiguousConfirm: 'Найден один подходящий кандидат. Подтвердите открытие.',
      ambiguousEmpty:
        'Не удалось однозначно определить документ. Найдите его вручную в компендиуме.',
      dropUnsupportedTarget: 'Этот документ нельзя перенести сюда.',
      previewCandidate: 'Предварительный просмотр: {name}',
      documentTypeItem: 'Предмет',
      documentTypeActor: 'Существо',
      level: 'Уровень {level}',
      identifier: 'ID: {id}',
    },
  },
};

export const compendiumLinkMessagesEn: MessageDictionary = {
  game: {
    compendiumLink: {
      missing: 'Compendium entry not found.',
      unsupported: 'This link type is not supported yet.',
      invalid: 'Invalid document link.',
      unavailable: 'Could not load the compendium.',
      searchCompendium: 'Search compendium',
      retry: 'Retry',
      ambiguousTitle: 'Choose a compendium entry',
      ambiguousDescription: 'Several matching entries were found.',
      ambiguousConfirm: 'One matching candidate was found. Confirm to open it.',
      ambiguousEmpty:
        'The document could not be determined unambiguously. Search for it manually in the compendium.',
      dropUnsupportedTarget: 'This document cannot be dropped here.',
      previewCandidate: 'Preview: {name}',
      documentTypeItem: 'Item',
      documentTypeActor: 'Creature',
      level: 'Level {level}',
      identifier: 'ID: {id}',
    },
  },
};
