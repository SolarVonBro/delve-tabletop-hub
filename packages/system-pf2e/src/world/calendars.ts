import type { CalendarRegistration } from '@delve/sdk';

const GOLARION_MONTHS = {
  ru: [
    'абадия',
    'калистрила',
    'фараста',
    'гозрана',
    'деснуса',
    'саренита',
    'эраста',
    'ародуса',
    'ровы',
    'ламашана',
    'нефа',
    'кутоны',
  ],
  en: [
    'Abadius',
    'Calistril',
    'Pharast',
    'Gozran',
    'Desnus',
    'Sarenith',
    'Erastus',
    'Arodus',
    'Rova',
    'Lamashan',
    'Neth',
    'Kuthona',
  ],
};

const GOLARION_WEEKDAYS = {
  ru: [
    'Лунный день',
    'День труда',
    'День блага',
    'День клятв',
    'День огня',
    'Звёздный день',
    'Солнечный день',
  ],
  en: ['Moonday', 'Toilday', 'Wealday', 'Oathday', 'Fireday', 'Starday', 'Sunday'],
};

/** `CONFIG.PF2E.worldClock`: the date themes of the World Clock, the first one is the default. */
export const PF2E_CALENDARS: readonly CalendarRegistration[] = [
  {
    id: 'AR',
    label: { ru: 'Голарион (летоисчисление Абсалома)', en: 'Golarion (Absalom Reckoning)' },
    yearOffset: 2700,
    era: { ru: 'АР', en: 'AR' },
    months: GOLARION_MONTHS,
    weekdays: GOLARION_WEEKDAYS,
  },
  {
    id: 'IC',
    label: { ru: 'Голарион (имперский календарь)', en: 'Golarion (Imperial Calendar)' },
    yearOffset: 5200,
    era: { ru: 'ИК', en: 'IC' },
    months: GOLARION_MONTHS,
    weekdays: GOLARION_WEEKDAYS,
  },
  {
    id: 'AG',
    label: { ru: 'Стандарт Пакта (после Разрыва)', en: 'Pact Standard (After Gap)' },
    yearOffset: -1700,
    era: { ru: 'ПР', en: 'AG' },
    months: GOLARION_MONTHS,
    weekdays: {
      ru: [
        'Первый день',
        'Второй день',
        'Третий день',
        'Четвёртый день',
        'Пятый день',
        'Шестой день',
        'Седьмой день',
      ],
      en: ['Firstday', 'Seconday', 'Thirday', 'Fourthday', 'Fifthday', 'Sixthday', 'Seventhday'],
    },
  },
  {
    id: 'AD',
    label: { ru: 'Земля (григорианский календарь)', en: 'Earth (Gregorian Calendar)' },
    yearOffset: -95,
    era: { ru: 'н. э.', en: 'AD' },
  },
  {
    id: 'CE',
    label: { ru: 'Без темы (григорианский календарь)', en: 'Unthemed (Gregorian Calendar)' },
    yearOffset: 0,
  },
];
