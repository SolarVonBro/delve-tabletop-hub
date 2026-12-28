import type { BilingualLabel, SenseAcuity, SenseType } from './attributes.js';
import { SENSE_LABELS } from './attributes.js';

/** Languages of `foundryvtt/pf2e` (`LANGUAGES_BY_RARITY`, `PF2E.Actor.Creature.Language`). */
const label = (ru: string, en: string): BilingualLabel => ({ ru, en });

const COMMON = {
  common: label('Всеобщий', 'Common'),
  draconic: label('Драконий', 'Draconic'),
  dwarven: label('Дварфийский', 'Dwarven'),
  elven: label('Эльфийский', 'Elven'),
  fey: label('Фейский', 'Fey'),
  gnomish: label('Гномский', 'Gnomish'),
  goblin: label('Гоблинский', 'Goblin'),
  halfling: label('Полуросличий', 'Halfling'),
  jotun: label('Йотунский', 'Jotun'),
  orcish: label('Орочий', 'Orcish'),
  sakvroth: label('Саквротский', 'Sakvroth'),
  taldane: label('Талданский', 'Taldane'),
} as const;

const UNCOMMON = {
  adlet: label('Адлетский', 'Adlet'),
  aklo: label('Акло', 'Aklo'),
  alghollthu: label('Алголльтийский', 'Alghollthu'),
  amurrun: label('Амуррунский', 'Amurrun'),
  arboreal: label('Древесный', 'Arboreal'),
  boggard: label('Боггардский', 'Boggard'),
  calda: label('Кальдский', 'Calda'),
  caligni: label('Калигнийский', 'Caligni'),
  chthonian: label('Хтонический', 'Chthonian'),
  cyclops: label('Циклопический', 'Cyclops'),
  daemonic: label('Даймонический', 'Daemonic'),
  diabolic: label('Дьявольский', 'Diabolic'),
  ekujae: label('Письмо форм экуджае', 'Ekujae shape-script'),
  empyrean: label('Эмпирейский', 'Empyrean'),
  hallit: label('Халлитский', 'Hallit'),
  iruxi: label('Ируксийский', 'Iruxi'),
  kelish: label('Келишский', 'Kelish'),
  kholo: label('Холосский', 'Kholo'),
  kibwani: label('Кибвани', 'Kibwani'),
  kitsune: label('Кицунэ', 'Kitsune'),
  lirgeni: label('Лиргенийский', 'Lirgeni'),
  muan: label('Муанский', 'Muan'),
  mwangi: label('Мванги', 'Mwangi'),
  mzunu: label('Мзуну', 'Mzunu'),
  nagaji: label('Нагаджи', 'Nagaji'),
  necril: label('Некрил', 'Necril'),
  ocotan: label('Окотанский', 'Ocotan'),
  osiriani: label('Осирийский', 'Osiriani'),
  petran: label('Петранский', 'Petran'),
  protean: label('Протейский', 'Protean'),
  pyric: label('Пирический', 'Pyric'),
  requian: label('Реквианский', 'Requian'),
  shadowtongue: label('Язык теней', 'Shadowtongue'),
  shoanti: label('Шоантийский', 'Shoanti'),
  skald: label('Скальдский', 'Skald'),
  sphinx: label('Сфинкский', 'Sphinx'),
  sussuran: label('Суссуранский', 'Sussuran'),
  tang: label('Танский', 'Tang'),
  tengu: label('Тэнгу', 'Tengu'),
  thalassic: label('Талассический', 'Thalassic'),
  tien: label('Тяньский', 'Tien'),
  tripkee: label('Трипки', 'Tripkee'),
  utopian: label('Утопический', 'Utopian'),
  vanara: label('Ванарский', 'Vanara'),
  varisian: label('Варисийский', 'Varisian'),
  vudrani: label('Вудранский', 'Vudrani'),
  xanmba: label('Занмба', 'Xanmba'),
  wayang: label('Ваянг', 'Wayang'),
  ysoki: label('Исоки', 'Ysoki'),
} as const;

const RARE = {
  akitonian: label('Акитонский', 'Akitonian'),
  anadi: label('Анади', 'Anadi'),
  'ancient-osiriani': label('Древнеосирийский', 'Ancient Osiriani'),
  androffan: label('Андроффанский', 'Androffan'),
  anugobu: label('Анугобу', 'Anugobu'),
  arcadian: label('Аркадийский', 'Arcadian'),
  azlanti: label('Азлантийский', 'Azlanti'),
  destrachan: label('Дестрачанский', 'Destrachan'),
  drooni: label('Друни', 'Drooni'),
  dziriak: label("Д'зириакский", "D'ziriak"),
  'elder-thing': label('Язык старцев', 'Elder Thing'),
  erutaki: label('Эрутакский', 'Erutaki'),
  formian: label('Формианский', 'Formian'),
  garundi: label('Гарундийский', 'Garundi'),
  girtablilu: label('Гиртаблилу', 'Girtablilu'),
  goloma: label('Голома', 'Goloma'),
  grioth: label('Гриотский', 'Grioth'),
  hwan: label('Хванский', 'Hwan'),
  iblydan: label('Иблидосский', 'Iblydosi'),
  ikeshti: label('Икешти', 'Ikeshti'),
  immolis: label('Иммолис', 'Immolis'),
  jistkan: label('Джистканский', 'Jistkan'),
  jyoti: label('Джйоти', 'Jyoti'),
  kaava: label('Каава', 'Kaava'),
  kashrishi: label('Кашриши', 'Kashrishi'),
  kovintal: label('Ковинтал', 'Kovintal'),
  lashunta: label('Лашунта', 'Lashunta'),
  mahwek: label('Махвекский', 'Mahwek'),
  migo: label('Ми-го', 'Mi-Go'),
  minaten: label('Минатский', 'Minatan'),
  minkaian: label('Минкайский', 'Minkaian'),
  munavri: label('Мунаври', 'Munavri'),
  okaiyan: label('Окайский', 'Okaiyan'),
  orvian: label('Орвийский', 'Orvian'),
  rasu: label('Расу', 'Rasu'),
  ratajin: label('Ратаджинский', 'Ratajin'),
  razatlani: label('Разатланский', 'Razatlani'),
  russian: label('Русский', 'Russian'),
  samsaran: label('Самсаранский', 'Samsaran'),
  sasquatch: label('Сасквочий', 'Sasquatch'),
  senzar: label('Сензар', 'Senzar'),
  shae: label('Шэ', 'Shae'),
  shisk: label('Шиск', 'Shisk'),
  shobhad: label('Шобхадский', 'Shobhad'),
  shoony: label('Шуни', 'Shoony'),
  shory: label('Шорийский', 'Shory'),
  strix: label('Стриксский', 'Strix'),
  surki: label('Сурки', 'Surki'),
  talican: label('Таликанский', 'Talican'),
  tanuki: label('Тануки', 'Tanuki'),
  tekritanin: label('Текританинский', 'Tekritanin'),
  thassilonian: label('Тассилонский', 'Thassilonian'),
  varki: label('Варкийский', 'Varki'),
  vishkanyan: label('Вишканья', 'Vishkanya'),
  wyrwood: label('Вирвудский', 'Wyrwood'),
  yaksha: label('Якша', 'Yaksha'),
  yithian: label('Йитианский', 'Yithian'),
} as const;

const SECRET = { wildsong: label('Дикая песнь', 'Wildsong') } as const;

export const LANGUAGES_BY_RARITY = {
  common: Object.keys(COMMON),
  uncommon: Object.keys(UNCOMMON),
  rare: Object.keys(RARE),
  secret: Object.keys(SECRET),
} as const;

export const LANGUAGE_LABELS: Readonly<Record<string, BilingualLabel>> = {
  ...COMMON,
  ...UNCOMMON,
  ...RARE,
  ...SECRET,
};

const LANGUAGE_BY_NAME = new Map(
  Object.entries(LANGUAGE_LABELS).flatMap(([slug, { ru, en }]) =>
    [slug, ru.toLowerCase(), en.toLowerCase()].map((name) => [name, slug] as const),
  ),
);

/** Name of a language; one typed by hand stays as it was written. */
export function languageLabel(language: string, locale: 'ru' | 'en'): string {
  return LANGUAGE_LABELS[languageSlug(language)]?.[locale] ?? language;
}

/** Slug of a language written by its slug or by its name in either tongue; unknown ones stay as written. */
export function languageSlug(language: string): string {
  const clean = language.trim();
  return LANGUAGE_BY_NAME.get(clean.toLowerCase()) ?? clean;
}

interface SenseLike {
  readonly type: string;
  readonly acuity?: SenseAcuity | null;
  readonly range?: number | null;
}

const ACUITY_LABELS: Record<SenseAcuity, BilingualLabel> = {
  precise: label('точное', 'precise'),
  imprecise: label('неточное', 'imprecise'),
  vague: label('смутное', 'vague'),
};

/** Senses that are always precise, so their acuity is not told (`SENSES_WITH_MANDATORY_ACUITIES`). */
const ACUITY_IS_KNOWN: ReadonlySet<string> = new Set<SenseType>([
  'darkvision',
  'echolocation',
  'greater-darkvision',
  'infrared-vision',
  'low-light-vision',
  'see-invisibility',
  'truesight',
]);
const UNLIMITED: ReadonlySet<string> = new Set<SenseType>([
  'darkvision',
  'greater-darkvision',
  'low-light-vision',
  'see-invisibility',
]);

export const hasFixedAcuity = (type: string): boolean => ACUITY_IS_KNOWN.has(type);
export const hasRange = (type: string): boolean => !UNLIMITED.has(type);

export function senseName(type: string, locale: 'ru' | 'en'): string {
  return SENSE_LABELS[type as SenseType]?.[locale] ?? type;
}

/** "Scent (imprecise) 30 feet", as `Sense#label` of `foundryvtt/pf2e` says it. */
export function senseLabel(sense: SenseLike, locale: 'ru' | 'en'): string {
  const acuity =
    sense.acuity && !ACUITY_IS_KNOWN.has(sense.type)
      ? ` (${ACUITY_LABELS[sense.acuity][locale]})`
      : '';
  const range =
    sense.range && Number.isFinite(sense.range) && !UNLIMITED.has(sense.type)
      ? ` ${sense.range} ${locale === 'ru' ? 'фт' : 'feet'}`
      : '';
  return `${senseName(sense.type, locale)}${acuity}${range}`;
}

/** Leaves out the kinds of sight that a better one already includes (`condenseSenses`). */
export function condenseSenses<T extends { readonly type: string }>(senses: readonly T[]): T[] {
  const has = (type: SenseType): boolean => senses.some((sense) => sense.type === type);
  const hidden = new Set<string>();
  if (has('greater-darkvision')) hidden.add('darkvision');
  if (has('greater-darkvision') || has('darkvision')) hidden.add('low-light-vision');
  return senses.filter((sense) => !hidden.has(sense.type));
}
