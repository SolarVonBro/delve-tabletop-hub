import type { MessageDictionary } from '@delve/shared';

/** Adding items to an actor: the window with the question of an item (`ItemChoiceDialog.vue`). */
export const itemMessagesRu: MessageDictionary = {
  game: {
    itemChoice: {
      search: 'Найти вариант',
      searchCustom: 'Найти вариант или вписать свой',
      nothingFound: 'Ничего не найдено',
      addCustom: 'Добавить «{value}»',
      save: 'Сохранить выбор',
      cancelHint: 'Закрыть окно — не добавлять предмет',
      viewItem: 'Открыть описание: {name}',
      drop: 'Перетащите сюда другой предмет: {label}',
      onlyItem: 'Сюда можно перетащить только предмет.',
      cancelled: '«{name}»: выбор не сделан, предмет не добавлен.',
    },
    compendiumPreview: {
      unavailable: 'Не удалось открыть документ компендиума',
      missing: 'Документ не найден в компендиуме',
      loadError: 'Ошибка загрузки документа компендиума',
    },
  },
};

export const itemMessagesEn: MessageDictionary = {
  game: {
    itemChoice: {
      search: 'Find an option',
      searchCustom: 'Find an option or type your own',
      nothingFound: 'Nothing found',
      addCustom: 'Add “{value}”',
      save: 'Save selection',
      cancelHint: 'Closing the window leaves the item out',
      viewItem: 'Open the description: {name}',
      drop: 'Drop another item here: {label}',
      onlyItem: 'Only an item can be dropped here.',
      cancelled: '{name}: no choice was made, the item was not added.',
    },
    compendiumPreview: {
      unavailable: 'Could not open the compendium document',
      missing: 'Document not found in the compendium',
      loadError: 'Failed to load the compendium document',
    },
  },
};
