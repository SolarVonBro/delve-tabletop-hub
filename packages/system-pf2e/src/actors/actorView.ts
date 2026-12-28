import {
  stripSecretHtml,
  type ActorDocument,
  type ActorView,
  type ActorViewOptions,
  type ItemDocument,
} from '@delve/shared';
import {
  BIOGRAPHY_SECTIONS,
  CharacterSystemSchema,
  type BiographySection,
  type CharacterBiography,
} from '../schemas/actors.js';
import { isUnidentifiedItem, publicImgOf, publicNameOf } from '../hud/shared.js';
import { readIdentification } from '../inventory/identification.js';
import type { LinkedCondition } from './conditionState.js';
import { preparePf2eActor } from './index.js';
import { livePreparation } from './livePreparation.js';

const SECTION_FIELDS: Record<BiographySection, readonly (keyof CharacterBiography)[]> = {
  appearance: ['appearance'],
  backstory: ['backstory', 'birthPlace'],
  personality: ['attitude', 'beliefs', 'edicts', 'anathema', 'likes', 'dislikes', 'catchphrases'],
  campaign: ['campaignNotes', 'allies', 'enemies', 'organizations'],
};

/** Height and weight are told together with the appearance. */
const APPEARANCE_DETAILS = ['height', 'weight'] as const;

/** Shown on the effects tab; the rest of the items stays with the owner. */
const VISIBLE_EFFECTS = new Set(['effect', 'condition', 'affliction']);
const NAMED_ONLY = new Set(['ancestry', 'class']);

const isUnidentified = (item: ItemDocument): boolean => item.system.unidentified === true;

function withoutRules(item: ItemDocument): ItemDocument {
  const system = { ...item.system };
  delete system.rules;
  delete system.customModifiers;
  return { ...item, system };
}

/** Effects a creature shows to everybody. */
const effectsOf = (actor: ActorDocument): ItemDocument[] =>
  actor.items
    .filter((item) => VISIBLE_EFFECTS.has(item.type) && !isUnidentified(item))
    .map(withoutRules);

/**
 * What keeps a condition on the creature may stay with the host, its gear for one, so the host tells which
 * conditions these are. `system.linkedConditions` is read by the sheets with limited access only and is
 * never stored.
 */
function linkedMark(
  actor: ActorDocument,
  { hidesConditions, isDelta, systemSetting }: ActorViewOptions,
): { linkedConditions?: readonly Pick<LinkedCondition, 'slug' | 'value'>[] } {
  if (hidesConditions || isDelta) return {};
  const encumbrance = systemSetting?.('encumbrance') === true;
  const { derived } = preparePf2eActor(actor, { ...livePreparation(), encumbrance }).system;
  const { linkedConditions = [] } = (derived ?? {}) as {
    linkedConditions?: readonly LinkedCondition[];
  };
  if (linkedConditions.length === 0) return {};
  return { linkedConditions: linkedConditions.map(({ slug, value }) => ({ slug, value })) };
}

const NPC_LIMITED_DETAILS = ['blurb', 'publicNotes', 'alliance'] as const;

/**
 * An NPC: with limited access its sheet shows the portrait, the line about it, the public notes and the
 * effects (`limited/npc-sheet.hbs`). Secret parts of the notes never leave the host.
 */
function npcView(
  actor: ActorDocument,
  access: 'limited' | 'observer',
  options: ActorViewOptions,
): ActorView | null {
  const { hidesConditions, isDelta } = options;
  const details = { ...(actor.system.details as Record<string, unknown> | undefined) };
  if (typeof details.publicNotes === 'string') {
    details.publicNotes = stripSecretHtml(details.publicNotes);
  }
  if (access === 'observer') {
    const { system } = actor;
    // An effect that nobody has recognized yet is not even named
    const items = actor.items.filter((it) => !VISIBLE_EFFECTS.has(it.type) || !isUnidentified(it));
    return { system: system.details === undefined ? system : { ...system, details }, items };
  }
  // Players may trade with those who are not their enemies; a secret side stays a secret
  if (actor.prototypeToken.disposition === 'secret') delete details.alliance;
  const known = Object.fromEntries(
    NPC_LIMITED_DETAILS.filter((key) => details[key] !== undefined).map((key) => [
      key,
      details[key],
    ]),
  );
  const { conditions } = actor.system;
  return {
    system: {
      ...(isDelta && Object.keys(known).length === 0 ? {} : { details: known }),
      ...(conditions === undefined || hidesConditions ? {} : { conditions }),
      ...linkedMark(actor, options),
    },
    items: hidesConditions ? [] : effectsOf(actor),
  };
}

/** What everybody sees of a thing that nobody has identified: how many there are and how heavy it is. */
const UNKNOWN_ITEM_KEYS = [
  'bulk',
  'carryType',
  'category',
  'containerId',
  'handsHeld',
  'identified',
  'quantity',
  'size',
  'stackGroup',
  'stowing',
  'unidentified',
] as const;

/** Things of a chest, a shop or a dead creature for those who do not own them. */
export function openItem(item: ItemDocument): ItemDocument {
  if (!isUnidentifiedItem(item)) return item;
  const known = UNKNOWN_ITEM_KEYS.filter((key) => item.system[key] !== undefined);
  const ident = readIdentification(item);
  return {
    ...item,
    name: publicNameOf(item, 'en'),
    img: publicImgOf(item),
    system: {
      ...Object.fromEntries(known.map((key) => [key, item.system[key]])),
      identification: {
        status: 'unidentified',
        unidentified: ident.unidentified,
      },
    },
    effects: [],
    flags: {},
  };
}

/**
 * A chest or a shop: whoever may look at it sees the goods and the terms (`LootPF2e#canUserModify`). How
 * much money the merchant has is nobody's business.
 */
function lootView(actor: ActorDocument, { base = actor }: ActorViewOptions): ActorView {
  const { coins, description, ...system } = actor.system;
  const type = actor.system.lootSheetType ?? base.system.lootSheetType;
  return {
    system: {
      ...system,
      ...(typeof description === 'string' ? { description: stripSecretHtml(description) } : {}),
      ...(coins === undefined || type === 'Merchant' ? {} : { coins }),
    },
    items: actor.items.map(openItem),
  };
}

/**
 * A familiar: with limited access its sheet shows the portrait, header (name, traits, size, master),
 * active conditions and visible effects (`familiar/sheet.hbs`).
 */
function familiarView(
  actor: ActorDocument,
  access: 'limited' | 'observer',
  options: ActorViewOptions,
): ActorView {
  const { hidesConditions, isDelta } = options;
  if (access === 'observer') {
    const items = actor.items.filter((it) => !VISIBLE_EFFECTS.has(it.type) || !isUnidentified(it));
    return { system: actor.system, items };
  }
  const master = actor.system.master as { id?: string | null } | undefined;
  const { traits, conditions } = actor.system;
  return {
    system: {
      ...(isDelta || !master?.id ? {} : { master: { id: master.id, ability: null } }),
      ...(traits === undefined ? {} : { traits }),
      ...(conditions === undefined || hidesConditions ? {} : { conditions }),
    },
    items: hidesConditions ? [] : effectsOf(actor),
  };
}

/**
 * A party: members and observers see the party roster, exploration and stash (`PartyPF2e#canUserModify`).
 * Unidentified stash items keep only their public appearance, and secret HTML in description is stripped.
 */
function partyView(actor: ActorDocument): ActorView {
  const details = { ...(actor.system.details as Record<string, unknown> | undefined) };
  if (typeof details.description === 'string') {
    details.description = stripSecretHtml(details.description);
  }
  return {
    system: {
      ...actor.system,
      ...(actor.system.details !== undefined ? { details } : {}),
    },
    items: actor.items.map(openItem),
  };
}

/**
 * A vehicle: observer sees everything (with secret HTML stripped and unidentified effects hidden);
 * limited sees portrait, name, traits, space, public description and active conditions/effects.
 */
function vehicleView(
  actor: ActorDocument,
  access: 'limited' | 'observer',
  options: ActorViewOptions,
): ActorView {
  const { hidesConditions, isDelta } = options;
  const details = { ...(actor.system.details as Record<string, unknown> | undefined) };
  if (typeof details.description === 'string') {
    details.description = stripSecretHtml(details.description);
  }
  if (access === 'observer') {
    const items = actor.items
      .filter((it) => !VISIBLE_EFFECTS.has(it.type) || !isUnidentified(it))
      .map(openItem);
    return {
      system: actor.system.details === undefined ? actor.system : { ...actor.system, details },
      items,
    };
  }
  const limitedDetails: Record<string, unknown> = {};
  if (details.space !== undefined) limitedDetails.space = details.space;
  if (typeof details.description === 'string') limitedDetails.description = details.description;
  const { traits, conditions } = actor.system;
  return {
    system: {
      ...(isDelta && Object.keys(limitedDetails).length === 0 ? {} : { details: limitedDetails }),
      ...(traits === undefined ? {} : { traits }),
      ...(conditions === undefined || hidesConditions ? {} : { conditions }),
    },
    items: hidesConditions ? [] : effectsOf(actor),
  };
}

/**
 * What a player who does not own the character receives. The sheet of `foundryvtt/pf2e` hides the
 * closed sections of a biography on the screen only; here the host does not send them at all.
 */
export function pf2eActorView(
  actor: ActorDocument,
  access: 'limited' | 'observer',
  options: ActorViewOptions = {},
): ActorView | null {
  if (actor.type === 'npc') return npcView(actor, access, options);
  if (actor.type === 'loot') return lootView(actor, options);
  if (actor.type === 'familiar') return familiarView(actor, access, options);
  if (actor.type === 'party') return partyView(actor);
  if (actor.type === 'vehicle') return vehicleView(actor, access, options);
  // The sheet fills what is missing with defaults: changes of a token are not a whole character
  if (actor.type !== 'character' || options.isDelta) return null;
  const parsed = CharacterSystemSchema.safeParse(actor.system ?? {});
  if (!parsed.success) return access === 'limited' ? null : { system: {}, items: [] };
  const { details, conditions } = parsed.data;

  const { visibility } = details.biography;
  const open = BIOGRAPHY_SECTIONS.filter((section) => visibility[section]);
  const biography: Record<string, unknown> = { visibility };
  for (const field of open.flatMap((section) => SECTION_FIELDS[section])) {
    biography[field] = details.biography[field];
  }
  const looks = Object.fromEntries(
    APPEARANCE_DETAILS.map((key) => [key, visibility.appearance ? details[key] : '']),
  );

  if (access === 'observer') {
    return {
      system: { ...actor.system, details: { ...details, ...looks, biography } },
      items: actor.items
        .filter((it) => !VISIBLE_EFFECTS.has(it.type) || !isUnidentified(it))
        .map(openItem),
    };
  }
  return {
    system: {
      details: {
        level: details.level,
        gender: details.gender,
        alliance: details.alliance,
        ...looks,
        biography,
      },
      ...(options.hidesConditions ? {} : { conditions }),
      ...linkedMark(actor, options),
    },
    items: [
      ...actor.items
        .filter((item) => NAMED_ONLY.has(item.type))
        .map((item) => ({ ...item, system: {}, effects: [] })),
      ...(options.hidesConditions ? [] : effectsOf(actor)),
    ],
  };
}
