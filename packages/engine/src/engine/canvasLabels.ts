import type { TokenDocument } from '@delve/shared';
import type { Dice3dThemeId } from '../dice3d/index.js';
import type { RingStylePreset } from '../rings/index.js';

/**
 * Texts of the engine: drawn on the canvas, or naming its built-in presets for the app's lists. The app may
 * replace them with its own translations (`VttCanvasEngine#setCanvasLabels`).
 */
export interface CanvasLabels {
  flanking: string;
  /** Ruler suffix when the path crosses difficult terrain. */
  difficultTerrain: string;
  /** Ruler suffix while the ruler is hidden from the other users. */
  rulerHidden: string;
  movementActions: Record<TokenDocument['movementAction'], string>;
  /** Distance unit of a scene whose grid names none. */
  distanceUnit: string;
  /** Title of a map note without a text and a readable journal entry. */
  untitledNote: string;
  /** What a new text drawing says until it is edited. */
  newText: string;
  /** Names of new regions and of new areas, before their number. */
  newRegion: string;
  newArea: string;
  diceThemes: Record<Dice3dThemeId, string>;
  ringStyles: Record<RingStylePreset, string>;
  /** Names of `TOKEN_LIGHT_PRESETS`, by preset id. */
  lightPresets: Record<string, string>;
}

export const DEFAULT_CANVAS_LABELS: Record<'ru' | 'en', CanvasLabels> = {
  ru: {
    flanking: 'Фланкирование',
    difficultTerrain: 'Трудн.',
    rulerHidden: 'скрыто',
    movementActions: {
      walk: 'Шаг',
      crawl: 'Ползком',
      climb: 'Лазание',
      swim: 'Плавание',
      fly: 'Полёт',
      burrow: 'Копание',
      blink: 'Телепорт',
      displace: 'Смещение',
      jump: 'Прыжок',
      travel: 'Путь',
      deploy: 'Размещение',
      drive: 'Вождение',
    },
    distanceUnit: 'фт',
    untitledNote: 'Заметка',
    newText: 'Текст',
    newRegion: 'Регион',
    newArea: 'Область',
    diceThemes: {
      'delve-brass': 'Delve Латунь',
      obsidian: 'Обсидиан',
      bone: 'Кость',
      crystal: 'Кристалл',
      fire: 'Огонь',
      ice: 'Лёд',
    },
    ringStyles: {
      brass: 'Delve Латунь',
      obsidian: 'Обсидиан',
      runic: 'Рунный круг',
      double: 'Двойная рамка',
      ornate: 'Орнамент героя',
    },
    lightPresets: {
      none: 'Нет света',
      torch: 'Факел (20/40 фт)',
      spellLight: 'Заклинание «Свет» (20/40 фт)',
      lanternBullseye: 'Направленный фонарь (60/120 фт, 60°)',
      darknessRank2: 'Тьма (2 ранг, 20 фт)',
      darknessRank4: 'Тьма (4 ранг, 20 фт)',
    },
  },
  en: {
    flanking: 'Flanking',
    difficultTerrain: 'Difficult',
    rulerHidden: 'hidden',
    movementActions: {
      walk: 'Walk',
      crawl: 'Crawl',
      climb: 'Climb',
      swim: 'Swim',
      fly: 'Fly',
      burrow: 'Burrow',
      blink: 'Blink',
      displace: 'Displace',
      jump: 'Jump',
      travel: 'Travel',
      deploy: 'Deploy',
      drive: 'Drive',
    },
    distanceUnit: 'ft',
    untitledNote: 'Note',
    newText: 'Text',
    newRegion: 'Region',
    newArea: 'Area',
    diceThemes: {
      'delve-brass': 'Delve Brass',
      obsidian: 'Obsidian',
      bone: 'Bone',
      crystal: 'Crystal',
      fire: 'Fire',
      ice: 'Ice',
    },
    ringStyles: {
      brass: 'Delve Brass',
      obsidian: 'Obsidian',
      runic: 'Runic Circle',
      double: 'Double Frame',
      ornate: 'Heroic Ornament',
    },
    lightPresets: {
      none: 'No Light',
      torch: 'Torch (20/40 ft)',
      spellLight: 'Light Spell (20/40 ft)',
      lanternBullseye: 'Bullseye Lantern (60/120 ft, 60°)',
      darknessRank2: 'Darkness (rank 2, 20 ft)',
      darknessRank4: 'Darkness (rank 4, 20 ft)',
    },
  },
};
