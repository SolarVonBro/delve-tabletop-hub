import {
  MAGIC_TRADITION_LABELS,
  SAVE_LABELS,
  SKILL_DEFINITIONS,
  type SaveType,
} from '../constants/index.js';
import { isCastInActions, type LoadedSpell, type SpellArea } from './spellData.js';

/**
 * What stands before the text of a spell: traditions, cost, checks of a ritual, range, area, targets, defense
 * and duration (`createDescriptionPrepend` of `foundryvtt/pf2e`).
 */

type Locale = 'ru' | 'en';

const AREA_SHAPES: Readonly<Record<SpellArea['type'], readonly [ru: string, en: string]>> = {
  burst: ['взрыв', 'burst'],
  cone: ['конус', 'cone'],
  emanation: ['эманация', 'emanation'],
  line: ['линия', 'line'],
  square: ['квадрат', 'square'],
};
const MILES: Readonly<Record<number, readonly [ru: string, en: string]>> = {
  1320: ['четверть мили', 'quarter-mile'],
  2640: ['полмили', 'half-mile'],
  5280: ['1 миля', '1-mile'],
};

/** `20-foot burst` (`createEffectAreaLabel`). */
export function areaLabel({ type, value }: SpellArea, locale: Locale): string {
  const [ru, en] = AREA_SHAPES[type];
  const miles = MILES[value];
  return locale === 'ru'
    ? `${ru}, ${miles?.[0] ?? `${value} фт.`}`
    : `${miles?.[1] ?? `${value}-foot`} ${en}`;
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** One, a few, many: the last one is also what stands after «до». */
const UNITS: Readonly<Record<string, readonly [string, string, string]>> = {
  round: ['раунд', 'раунда', 'раундов'],
  minute: ['минута', 'минуты', 'минут'],
  hour: ['час', 'часа', 'часов'],
  day: ['день', 'дня', 'дней'],
  week: ['неделя', 'недели', 'недель'],
  month: ['месяц', 'месяца', 'месяцев'],
  year: ['год', 'года', 'лет'],
  creature: ['существо', 'существа', 'существ'],
  'willing creature': ['согласное существо', 'согласных существа', 'согласных существ'],
  'living creature': ['живое существо', 'живых существа', 'живых существ'],
  'willing living creature': [
    'согласное живое существо',
    'согласных живых существа',
    'согласных живых существ',
  ],
  object: ['предмет', 'предмета', 'предметов'],
  ally: ['союзник', 'союзника', 'союзников'],
  enemy: ['враг', 'врага', 'врагов'],
  corpse: ['труп', 'трупа', 'трупов'],
  undead: ['нежить', 'нежити', 'нежитей'],
  'undead creature': ['нежить', 'нежити', 'нежитей'],
  animal: ['животное', 'животных', 'животных'],
  'dead creature': ['мёртвое существо', 'мёртвых существа', 'мёртвых существ'],
  'dying creature': ['умирающее существо', 'умирающих существа', 'умирающих существ'],
  'corporeal creature': ['телесное существо', 'телесных существа', 'телесных существ'],
  'held object': ['предмет в руках', 'предмета в руках', 'предметов в руках'],
  mile: ['миля', 'мили', 'миль'],
};
const PLURALS: Readonly<Record<string, string>> = { allies: 'ally', enemies: 'enemy' };

/** `upTo`: «до 1 минуты», «до 10 минут», «до 3 раундов». */
function counted(count: string, unit: string, upTo: boolean): string {
  const key = PLURALS[unit] ?? (UNITS[unit] ? unit : unit.replace(/s$/, ''));
  const forms = UNITS[key];
  if (!forms) return `${count} ${unit}`;
  const [one, few, many] = forms;
  const n = Number(count.replace(/,/g, ''));
  const [last, isTeen] = [n % 10, n % 100 > 10 && n % 100 < 20];
  const isOne = last === 1 && !isTeen;
  if (upTo) return `до ${count} ${isOne ? few.replace(/ых(?= )/g, 'ого') : many}`;
  if (isOne) return `${count} ${one}`;
  return `${count} ${last >= 2 && last <= 4 && !isTeen ? few : many}`;
}

const UNIT = Object.keys({ ...UNITS, ...PLURALS })
  .sort((a, b) => b.length - a.length)
  .join('|');
const COUNTED = new RegExp(`\\b(up to )?(\\d+d\\d+|\\d[\\d,]*) (${UNIT})s?\\b`, 'gi');

const PHRASES: readonly (readonly [RegExp, string])[] = [
  [/^1 of your thralls$/i, 'один из ваших трэллов'],
  [/^1 or more creatures$/i, 'одно или несколько существ'],
  [/^any number of creatures$/i, 'любое число существ'],
  [/^(?:self|yourself|you)$/i, 'вы'],
  [/^(?:you|yourself) and allies in the area$/i, 'вы и союзники в области'],
  [/^(?:you|yourself) and (?:all|the) secondary casters$/i, 'вы и все вторичные заклинатели'],
  [/^primary and secondary casters$/i, 'основной и вторичные заклинатели'],
  [/^(?:you|yourself) and (?=\d|до )/i, 'вы и '],
  [/^the triggering ally$/i, 'вызвавший реакцию союзник'],
  [/^the triggering spell$/i, 'вызвавшее реакцию заклинание'],
  [/^the creature you hit$/i, 'существо, в которое вы попали'],
  [/^your hunted prey$/i, 'ваша добыча'],
  [/^each foe in the area$/i, 'каждый враг в области'],
  [/^centered on you$/i, 'с центром на вас'],
  [/^interplanar$/i, 'между планами'],
  [/^half your speed$/i, 'половина вашей Скорости'],
  [/^your speed$/i, 'ваша Скорость'],
  [/^a year and a day$/i, 'год и день'],
  [/^instantaneous$/i, 'мгновенно'],
  [/^until you leave the stance$/i, 'пока вы в стойке'],
  [/\buntil (?:dismissed)\b/gi, 'пока вы не прекратите'],
  [/\buntil (?:expended|used|discharged)\b/gi, 'до использования'],
  [/\bsee below\b/gi, 'см. ниже'],
  [/\buntil the end of your next turn\b/gi, 'до конца вашего следующего хода'],
  [/\buntil the (?:start|beginning) of your next turn\b/gi, 'до начала вашего следующего хода'],
  [/\buntil the end of (?:the|your) target's next turn\b/gi, 'до конца следующего хода цели'],
  [/\buntil the end of (?:your|the current) turn\b/gi, 'до конца текущего хода'],
  [
    /\buntil (?:the next time you make your|your next|you next (?:make|perform) your) daily preparations\b/gi,
    'до вашей следующей ежедневной подготовки',
  ],
  [/\bsee text\b/gi, 'см. текст'],
  [/\bthe triggering creature\b/gi, 'вызвавшее реакцию существо'],
  [/\benemies in the area\b/gi, 'враги в области'],
  [/\bcreatures in the area\b/gi, 'существа в области'],
  [/\byour animal companion\b/gi, 'ваш зверь-спутник'],
  [/\byour companion\b/gi, 'ваш спутник'],
  [/\byour familiar\b/gi, 'ваш фамильяр'],
  [/\byour eidolon\b/gi, 'ваш эйдолон'],
  [/\bor eidolon\b/gi, 'или эйдолон'],
  [/\bor object\b/gi, 'или предмет'],
  [/\byou or\b/gi, 'вы или'],
  [/\btouch\b/gi, 'касание'],
  [/\b(?:feet|foot|ft)\b\.?/gi, 'фт'],
  [/\bplanetary\b/gi, 'планета'],
  [/\bunlimited\b/gi, 'без предела'],
  [/\bvaries\b/gi, 'разная'],
];

/** Half a phrase in each language is worse than one in English. */
const whole = (told: string, text: string): string => (/[a-z]{2}/i.test(told) ? text : told);
const joined = (text: string): string =>
  text
    .replace(/([а-яё\d)] )or(?= [а-яё\d])/gi, '$1или')
    .replace(/([а-яё\d)] )and(?= [а-яё\d])/gi, '$1и');

/**
 * Range, duration, casting time and targets of the compendium are written in English: the usual ones are
 * told in the language of the sheet, the rest stays as it is.
 */
export function spellTerms(text: string, locale: Locale): string {
  if (locale === 'en' || !/[a-z]/i.test(text)) return text;
  if (/^2 to 2 rounds$/i.test(text)) return 'от 2 действий до 2 раундов';
  const numbers = text
    .replace(/^one (?=[a-z])/i, '1 ')
    .replace(COUNTED, (_all, upTo: string | undefined, count: string, unit: string) =>
      counted(count, unit.toLowerCase(), upTo !== undefined),
    );
  return whole(joined(PHRASES.reduce((done, [from, to]) => done.replace(from, to), numbers)), text);
}

const SKILL = new RegExp(
  `\\b(${Object.values(SKILL_DEFINITIONS)
    .map((it) => it.en)
    .join('|')})\\b`,
  'g',
);
const SKILL_NAMES = new Map<string, string>(
  Object.values(SKILL_DEFINITIONS).map((it) => [it.en, it.ru]),
);
const RANKS: Readonly<Record<string, string>> = {
  trained: 'тренирован',
  expert: 'эксперт',
  master: 'мастер',
  legendary: 'легенда',
  mythic: 'мифическая',
};

/** `Arcana or Occultism (expert)`: the skills a ritual is performed with. */
export function ritualChecks(text: string, locale: Locale): string {
  if (locale === 'en') return text;
  const told = text
    .replace(SKILL, (name) => SKILL_NAMES.get(name)!)
    .replace(
      /\((trained|expert|master|legendary|mythic)\)/gi,
      (_all, rank: string) => `(${RANKS[rank.toLowerCase()]})`,
    )
    .replace(
      /\(whichever isn['’]t used for the primary check\)/gi,
      '(кроме навыка основной проверки)',
    )
    .replace(/\(whichever is used for the primary check\)/gi, '(навык основной проверки)')
    .replace(/, (?:or|and) /gi, (it) => (/or/i.test(it) ? ' или ' : ' и '));
  return whole(joined(told), text);
}

/** Name of the defense a check is made against: `AC`, `Fortitude DC`. */
function passiveLabel(defense: string, locale: Locale): string {
  if (defense === 'ac') return locale === 'ru' ? 'КБ' : 'AC';
  const save = SAVE_LABELS[defense.replace(/-dc$/, '') as SaveType][locale];
  return locale === 'ru' ? `КС: ${save}` : `${save} DC`;
}

const saveLabel = (save: SaveType, isBasic: boolean, locale: Locale): string => {
  const name = SAVE_LABELS[save][locale];
  if (!isBasic) return name;
  return locale === 'ru' ? `${name} (базовый)` : `Basic ${name}`;
};

/** Save or defense the spell is checked against (`SpellPF2e#defense`). */
export function spellDefense(
  {
    defensePassive,
    defenseSave,
    basicSave,
  }: Pick<LoadedSpell, 'defensePassive' | 'defenseSave' | 'basicSave'>,
  locale: Locale,
): string {
  if (defensePassive) return passiveLabel(defensePassive, locale);
  return defenseSave ? saveLabel(defenseSave, basicSave, locale) : '';
}

/** What is written in the duration of a spell, with the sustained note. */
export function spellDuration(
  spell: Pick<LoadedSpell, 'duration' | 'sustained'>,
  locale: Locale,
): string {
  return durationLabel(spell, locale);
}

function durationLabel(
  { duration, sustained }: Pick<LoadedSpell, 'duration' | 'sustained'>,
  locale: Locale,
): string {
  const ru = locale === 'ru';
  const own = duration.trim();
  if (!sustained) return spellTerms(own, locale);
  if (!own) return ru ? 'поддерживаемое' : 'sustained';
  const upTo = /^up to\b/i.test(own) ? own : `up to ${own}`;
  if (!ru) return `sustained for ${upTo}`;
  const longest = spellTerms(upTo, 'ru');
  return `поддерживаемое, ${/^up to\b/i.test(longest) ? spellTerms(own, 'ru') : longest}`;
}

const safe = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

type Fact = readonly [label: string, value: string | null | undefined, hint?: string];

/** HTML that goes before the description; empty when there is nothing to say. */
export function spellPreamble(
  spell: LoadedSpell,
  locale: Locale,
  options: { readonly traditions?: boolean } = {},
): string {
  const t = (ru: string, en: string): string => (locale === 'ru' ? ru : en);
  const terms = (text: string): string => spellTerms(text.trim(), locale);
  const { area, baseArea, ritual, defensePassive, defenseSave } = spell;
  const areaNow = area && areaLabel(area, locale);
  const areaBefore = baseArea && areaLabel(baseArea, locale);
  const traditions = spell.traditions.map((it) => MAGIC_TRADITION_LABELS[it][locale]);
  const defenses = [
    defensePassive && passiveLabel(defensePassive, locale),
    defenseSave && saveLabel(defenseSave, spell.basicSave, locale),
  ].filter(Boolean);
  const lines: readonly (readonly Fact[])[] = [
    [
      [
        t('Традиции', 'Traditions'),
        options.traditions
          ? traditions
              .map((it) => it.toLocaleLowerCase(locale))
              .sort((a, b) => a.localeCompare(b, locale))
              .join(', ')
          : null,
      ],
    ],
    [
      [t('Сотворение', 'Cast'), ritual || !isCastInActions(spell.time) ? terms(spell.time) : null],
      [t('Стоимость', 'Cost'), spell.cost.trim()],
      [
        t('Вторичные заклинатели', 'Secondary Casters'),
        ritual?.casters ? String(ritual.casters) : null,
      ],
    ],
    [
      [
        t('Основная проверка', 'Primary Check'),
        ritual && ritualChecks(ritual.primary.trim(), locale),
      ],
      [
        t('Вторичные проверки', 'Secondary Checks'),
        ritual && ritualChecks(ritual.secondary.trim(), locale),
      ],
    ],
    [
      [t('Дистанция', 'Range'), terms(spell.range)],
      [
        t('Область', 'Area'),
        areaNow && capital(areaNow),
        areaNow !== areaBefore && areaBefore ? `${t('Обычно', 'Base')}: ${areaBefore}` : undefined,
      ],
      [t('Цели', 'Targets'), terms(spell.target)],
    ],
    [
      [t('Защита', 'Defense'), defenses.join(t(' и ', ' and '))],
      [t('Длительность', 'Duration'), durationLabel(spell, locale)],
    ],
  ];
  const html = lines
    .map((line) =>
      line
        .filter(([, value]) => value)
        .map(([label, value, hint]) => {
          const shown = safe(value!);
          const marked = hint ? `<em title="${safe(hint)}">${shown}</em>` : shown;
          return `<strong>${label}</strong> ${marked}`;
        })
        .join('; '),
    )
    .filter(Boolean)
    .map((line) => `<p>${line}</p>`)
    .join('');
  return html && `${html}<hr />`;
}
