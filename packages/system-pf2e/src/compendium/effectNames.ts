/**
 * Effects are named after what gives them ("Spell Effect: Bless", "Stance: Crane Stance"), and the
 * translations cover the spells, feats and items but hardly any effect: the Russian name is put together
 * from the name of the source.
 */

interface NamedEntry {
  readonly category: string;
  readonly nameEn: string;
  nameRu?: string;
}

const PREFIXES: Readonly<Record<string, { ru: string; from: readonly string[] }>> = {
  'Spell Effect': { ru: 'Эффект заклинания', from: ['spell'] },
  Stance: { ru: 'Стойка', from: ['feat', 'action'] },
  Aura: { ru: 'Аура', from: ['spell', 'feat', 'action'] },
  Effect: { ru: 'Эффект', from: ['feat', 'action', 'equipment', 'consumable', 'ammo'] },
};

/** Endings the names of the sources do not have: which of several results the effect is for. */
const ENDINGS: Readonly<Record<string, string>> = {
  'critical success': 'критический успех',
  success: 'успех',
  failure: 'провал',
  'critical failure': 'критический провал',
  'failure or critical failure': 'провал или критический провал',
  minor: 'малый',
  lesser: 'слабый',
  moderate: 'средний',
  greater: 'сильный',
  major: 'великий',
  true: 'истинный',
  ally: 'союзник',
  allies: 'союзники',
  enemy: 'враг',
  self: 'на себя',
  critical: 'критический эффект',
  damage: 'урон',
  bonus: 'бонус',
  penalty: 'штраф',
  resistance: 'сопротивление',
  healing: 'исцеление',
  reaction: 'реакция',
  armor: 'броня',
  weapon: 'оружие',
  'ac bonus': 'бонус КБ',
  'speed penalty': 'штраф скорости',
  'circumstance bonus': 'бонус обстоятельства',
  'temporary hit points': 'временные ОЗ',
  'stage 1': 'стадия 1',
  'stage 2': 'стадия 2',
  'stage 3': 'стадия 3',
};

/** Gives untranslated effects a Russian name. Returns the entries it renamed. */
export function translateEffectNames<T extends NamedEntry>(entries: readonly T[]): T[] {
  const names = new Map<string, Map<string, string>>();
  for (const { category, nameEn, nameRu } of entries) {
    if (category === 'effect' || !nameRu || nameRu === nameEn) continue;
    const key = nameEn.toLowerCase();
    const byCategory = names.get(key) ?? new Map<string, string>();
    names.set(key, byCategory.set(category, byCategory.get(category) ?? nameRu));
  }
  const nameOf = (source: string, from: readonly string[]): string | undefined => {
    const found = names.get(source.toLowerCase());
    const preferred = from.find((category) => found?.has(category));
    return preferred ? found!.get(preferred) : found?.values().next().value;
  };

  const renamed: T[] = [];
  for (const entry of entries) {
    if (entry.category !== 'effect' || (entry.nameRu && entry.nameRu !== entry.nameEn)) continue;
    const parts = /^([A-Z][A-Za-z ]*): (.+)$/.exec(entry.nameEn);
    const prefix = parts ? PREFIXES[parts[1]!] : undefined;
    if (!parts || !prefix) continue;
    const source = parts[2]!;
    let name = nameOf(source, prefix.from);
    const ending = / \(([^()]+)\)$/.exec(source);
    if (!name && ending) {
      const base = nameOf(source.slice(0, ending.index), prefix.from);
      if (base) name = `${base} (${ENDINGS[ending[1]!.toLowerCase()] ?? ending[1]!})`;
    }
    if (!name && source.endsWith(' Immunity')) {
      const base = nameOf(source.slice(0, -' Immunity'.length), prefix.from);
      if (base) name = `Невосприимчивость (${base})`;
    }
    if (!name) continue;
    // "Стойка: Стойка журавля" says it twice
    entry.nameRu = name.toLowerCase().startsWith(prefix.ru.toLowerCase())
      ? name
      : `${prefix.ru}: ${name}`;
    renamed.push(entry);
  }
  return renamed;
}
