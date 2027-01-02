import type {
  BilingualText,
  PlaceView,
  RegionBehaviorHandler,
  SceneFeatureField,
  SceneRulesView,
} from '@delve/sdk';

/** `CONFIG.PF2E.environmentTypes`. */
const ENVIRONMENT_TYPES: Readonly<Record<string, BilingualText>> = {
  aquatic: { ru: 'Водоём', en: 'Aquatic' },
  arctic: { ru: 'Арктика', en: 'Arctic' },
  desert: { ru: 'Пустыня', en: 'Desert' },
  forest: { ru: 'Лес', en: 'Forest' },
  mountain: { ru: 'Горы', en: 'Mountain' },
  plains: { ru: 'Равнина', en: 'Plains' },
  swamp: { ru: 'Болото', en: 'Swamp' },
  underground: { ru: 'Подземелье', en: 'Underground' },
  urban: { ru: 'Город', en: 'Urban' },
};
const TYPE_OPTIONS = Object.entries(ENVIRONMENT_TYPES).map(([value, label]) => ({ value, label }));
const ENVIRONMENT: BilingualText = { ru: 'Среда', en: 'Environment' };

/** Kept in the flags of the scene. */
export const PF2E_SCENE_FIELDS: readonly SceneFeatureField[] = [
  {
    key: 'rulesBasedVision',
    label: { ru: 'Зрение по правилам', en: 'Rules-Based Vision' },
    hint: {
      ru: 'Чувства существ и общее освещение сцены считаются по правилам. Без зрения токенов не работает.',
      en: 'The senses of creatures and the global illumination follow the rules. It needs token vision.',
    },
    type: 'choice',
    options: [
      { value: null, label: { ru: 'Как в настройках мира', en: 'World Default' } },
      { value: true, label: { ru: 'Включено', en: 'Enabled' } },
      { value: false, label: { ru: 'Выключено', en: 'Disabled' } },
    ],
    default: null,
    overridesSetting: true,
  },
  {
    key: 'hearingRange',
    label: { ru: 'Дальность слуха (фт)', en: 'Hearing Range (ft.)' },
    hint: {
      ru: 'Как далеко слышат существа на этой сцене, например в шумном зале. Нужно зрение по правилам. Расстояние меряется по прямой, а не по клеткам.',
      en: 'How far creatures hear in this scene, for example in a noisy room. It needs rules-based vision. The distance is measured in a straight line, not by squares.',
    },
    type: 'number',
    min: 5,
    max: 3000,
    step: 5,
    whenEmpty: { ru: 'Без ограничений', en: 'Unlimited' },
    default: null,
  },
  {
    key: 'environmentTypes',
    label: ENVIRONMENT,
    hint: {
      ru: 'Какая среда на всей сцене. От неё зависят способности вроде «в лесу».',
      en: 'Specify one or more environment types for the entire scene.',
    },
    type: 'choices',
    options: TYPE_OPTIONS,
    default: [],
    withRegions: true,
  },
];

/** Region behaviors of `foundryvtt/pf2e`; what they mean is read in `placeRollOptions`. */
export const PF2E_REGION_BEHAVIORS: readonly RegionBehaviorHandler[] = [
  {
    type: 'environment',
    label: ENVIRONMENT,
    icon: 'mountain',
    isPublic: true,
    fields: [
      {
        key: 'environmentTypes',
        label: ENVIRONMENT,
        hint: {
          ru: 'Одна или несколько сред этого региона.',
          en: 'One or more environment types for this scene region.',
        },
        type: 'choices',
        options: TYPE_OPTIONS,
        default: [],
      },
      {
        key: 'mode',
        label: { ru: 'Режим', en: 'Mode' },
        hint: {
          ru: 'Среды региона добавляются к средам сцены, убираются из них или заменяют их.',
          en: 'Either adds the selected types to the existing environment types, removes the selected types from the existing types or overrides the existing types with the selected types.',
        },
        type: 'choice',
        options: [
          { value: 'add', label: { ru: 'Добавить', en: 'Add' } },
          { value: 'override', label: { ru: 'Заменить', en: 'Override' } },
          { value: 'remove', label: { ru: 'Убрать', en: 'Remove' } },
        ],
        default: 'add',
      },
    ],
  },
  {
    type: 'environmentFeature',
    label: { ru: 'Особенность среды', en: 'Environment Feature' },
    icon: 'wind',
    isPublic: true,
    fields: [
      {
        key: 'terrain.difficult',
        label: { ru: 'Труднопроходимая местность', en: 'Difficult Terrain' },
        hint: {
          ru: 'Только для правил: «существо стоит на труднопроходимой местности». Цену хода задаёт поведение «Стоимость движения».',
          en: 'For rules only: the creature stands in difficult terrain. What a step costs is up to the Movement Cost behavior.',
        },
        type: 'choice',
        options: [
          { value: 0, label: { ru: 'Нет', en: 'None' } },
          { value: 1, label: { ru: 'Труднопроходимая', en: 'Difficult' } },
          { value: 2, label: { ru: 'Очень труднопроходимая', en: 'Greater Difficult' } },
        ],
        default: 0,
      },
    ],
  },
];

/** `ScenePF2e#rulesBasedVision`; `world`: what the setting of the world says. */
export const followsVisionRules = (scene: SceneRulesView | undefined, world: boolean): boolean => {
  if (!scene) return world;
  const { rulesBasedVision: own } = scene.flags;
  return scene.tokenVision && (typeof own === 'boolean' ? own : world);
};

/** `ScenePF2e#hearingRange`; `null` without limit. */
export const hearingRangeOf = (scene: SceneRulesView | undefined): number | null => {
  const range = scene?.flags.hearingRange;
  return typeof range === 'number' && range > 0 ? range : null;
};

const typesIn = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((it): it is string => typeof it === 'string' && it !== '')
    : [];

/** `createEnvironmentRollOptions` (a later override clears what regions before it have said) and the terrain part of `TokenDocumentPF2e#prepareDerivedData`. */
export function placeRollOptions(place: PlaceView | null | undefined): string[] {
  if (!place) return [];
  const found = new Set(typesIn(place.scene.environmentTypes));
  const removed = new Set<string>();
  let grade = 0;
  for (const { type, config } of place.behaviors) {
    if (type === 'environmentFeature') {
      const { difficult } = (config.terrain ?? {}) as { difficult?: unknown };
      grade = Math.max(grade, Number(difficult) || 0);
    }
    if (type !== 'environment') continue;
    const types = typesIn(config.environmentTypes);
    if (config.mode === 'override') {
      found.clear();
      removed.clear();
    }
    for (const it of types) (config.mode === 'remove' ? removed : found).add(it);
  }
  const position = 'self:position:difficult-terrain';
  return [
    ...[...found].filter((it) => !removed.has(it)).map((it) => `terrain:${it}`),
    ...(grade > 0 ? [position] : []),
    ...(grade > 1 ? [`${position}:greater`] : []),
  ];
}
