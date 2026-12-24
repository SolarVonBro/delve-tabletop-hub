/** Labels of the familiar and master abilities; the sheet keeps the same list in `sheetDomainHelpers.ts`. */
export const FAMILIAR_ABILITY_LABELS: Readonly<
  Record<string, { readonly ru: string; readonly en: string }>
> = {
  amphibious: { ru: 'Амфибия', en: 'Amphibious' },
  burrower: { ru: 'Копатель', en: 'Burrower' },
  climber: { ru: 'Скалолаз', en: 'Climber' },
  darkvision: { ru: 'Тёмное зрение', en: 'Darkvision' },
  'fast-movement': { ru: 'Быстрое передвижение', en: 'Fast Movement' },
  flier: { ru: 'Летун', en: 'Flier' },
  independent: { ru: 'Независимый', en: 'Independent' },
  'manual-dexterity': { ru: 'Ловкие лапки', en: 'Manual Dexterity' },
  scent: { ru: 'Нюх', en: 'Scent' },
  skilled: { ru: 'Обученный', en: 'Skilled' },
  speech: { ru: 'Речь', en: 'Speech' },
  tough: { ru: 'Живучий (+2 ОЗ/ур.)', en: 'Tough (+2 HP/lv)' },
  valet: { ru: 'Камердинер', en: 'Valet' },
  'cantrip-connection': { ru: 'Связь заговоров', en: 'Cantrip Connection' },
  'familiar-focus': { ru: 'Фокус фамильяра', en: 'Familiar Focus' },
  'lab-assistant': { ru: 'Лабораторный помощник', en: 'Lab Assistant' },
  'restorative-familiar': { ru: 'Целительный фамильяр', en: 'Restorative Familiar' },
  'share-senses': { ru: 'Общие чувства', en: 'Share Senses' },
  'spell-battery': { ru: 'Накопитель заклинаний', en: 'Spell Battery' },
  'spell-delivery': { ru: 'Доставка заклинания', en: 'Spell Delivery' },
};
