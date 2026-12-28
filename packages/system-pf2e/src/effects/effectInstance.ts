import type { ActorDocument, ItemDocument } from '@delve/shared';
import {
  entryUuid,
  itemQueryRow,
  matchItemRows,
  type CompendiumItemRow,
  type Pf2eCompendiumEntry,
} from '../compendium/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { evaluatePredicate, type RawPredicate } from '../rules/modifiers/index.js';
import { createPf2eItem } from '../schemas/index.js';
import {
  CHOICE_PROMPT,
  NONE_LABEL,
  actorOptions,
  camel,
  flagOf,
  choicesFromHits,
  humanizeKey,
  inflateChoices,
  isLocalizationKey,
  itemQueryOf,
  itemSlugOf,
  ruleTextOf,
  type EffectChoiceRequest,
} from './choices.js';
import { pf2eEffectLibrary, parseCompendiumRef } from './effectLibrary.js';
import { foldPredicate, injectReferences, type InjectionContext } from './ruleInjection.js';

/**
 * Turns a compendium effect into an item for an actor, as `foundryvtt/pf2e` does when an effect is
 * created (`rules/rule-element/choice-set`, `rules/rule-element/grant-item`): choices are answered,
 * references resolved and granted items created together with the effect.
 */

type Raw = Record<string, unknown>;
type Locale = 'ru' | 'en';

const isRecord = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const rec = (value: unknown): Raw => (isRecord(value) ? value : {});
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export interface EffectAuraContext {
  readonly slug: string;
  /** Key of the token group (actor or unlinked token) that emits the aura. */
  readonly origin: string;
  readonly removeOnExit: boolean;
  readonly level: number | null;
  readonly traits: readonly string[];
  readonly parentOptions: readonly string[];
  readonly otherTags: readonly string[];
  /** The effect lasts while the creature is in the aura. */
  readonly unlimited: boolean;
}

export interface EffectBuildInput {
  readonly entry: Pf2eCompendiumEntry;
  /** Reference the entry was found by; written as the source id of the item. */
  readonly ref?: string;
  /** The actor that gets the effect, with derived data. */
  readonly actor: ActorDocument;
  readonly origin?: ActorDocument | null;
  readonly originTokenId?: string | null;
  readonly locale: Locale;
  /** Answers of ChoiceSets by flag. */
  readonly choices?: Readonly<Record<string, unknown>>;
  /** Nobody can be asked: the first allowed choice is taken. */
  readonly autoChoose?: boolean;
  /** The action or feat that applies the effect to its user. */
  readonly sourceItem?: ItemDocument;
  readonly traits?: readonly string[];
  readonly aura?: EffectAuraContext;
}

export type EffectBuildResult =
  | { readonly items: readonly ItemDocument[]; readonly choice?: undefined }
  | { readonly choice: EffectChoiceRequest; readonly items?: undefined };

// ---------------------------------------------------------------------------
// Identity
// ---------------------------------------------------------------------------
const pf2eFlags = (item: ItemDocument): Raw => rec(rec(item.flags).pf2e);

export const sourceIdOf = (item: ItemDocument): string => str(rec(rec(item.flags).core).sourceId);

const idOfRef = (ref: string): string => parseCompendiumRef(ref)?.key ?? '';

/** The item was made from this entry. Items without a source id are matched by slug. */
export function isMadeFrom(item: ItemDocument, entry: Pf2eCompendiumEntry): boolean {
  if (item.type !== entry.category) return false;
  const source = sourceIdOf(item);
  if (source && entry.id.startsWith('fvtt-')) return idOfRef(source) === entry.id.slice(5);
  return itemSlugOf(item) === entry.slug;
}

function sourceIdFor(entry: Pf2eCompendiumEntry, ref: string | undefined): string {
  if (ref?.startsWith('Item.')) return ref;
  return entryUuid(entry, ref ? parseCompendiumRef(ref)?.pack : undefined);
}

// ---------------------------------------------------------------------------
// Choices
// ---------------------------------------------------------------------------
interface AnsweredChoices {
  readonly rules: Raw[];
  readonly selections: Record<string, unknown>;
  readonly nameSuffixes: readonly string[];
}

function answerChoices(
  input: EffectBuildInput,
  name: string,
  options: Set<string>,
): AnsweredChoices | EffectChoiceRequest {
  const { entry, actor, locale } = input;
  const selections: Record<string, unknown> = {};
  const nameSuffixes: string[] = [];
  const rules: Raw[] = [];
  const known = knownOptions(input);
  for (const rule of entry.rules as readonly Raw[]) {
    if (rule.key !== 'ChoiceSet') {
      rules.push({ ...rule });
      continue;
    }
    const folded = foldPredicate(rule.predicate ?? [], known) as RawPredicate;
    // As in Foundry: a choice that does not apply, or has no answers, takes no part
    if (!evaluatePredicate(folded, options)) continue;
    const flag = flagOf(rule, entry.slug);
    const raw = foldChoices(rule.choices, known);
    const context = { actor, options, locale };
    const query = itemQueryOf(raw, context);
    const choices = query
      ? choicesFromHits(raw, matchItemRows(rowsOf(query.category), query), [], context)
      : inflateChoices(raw, context);
    if (choices.length === 0) continue;
    const answer = input.choices?.[flag];
    const allowNone = rule.allowNoSelection === true;
    if (allowNone && (answer === null || (input.autoChoose && answer === undefined))) continue;
    const picked =
      choices.find((c) => same(c.value, answer)) ??
      (choices.length === 1 || input.autoChoose ? choices[0] : undefined);
    if (!picked) {
      return {
        flag,
        effectName: name,
        prompt: ruleTextOf(rule, 'prompt', locale) || CHOICE_PROMPT[locale],
        img: resolvePf2eIcon(entry.img, entry.category),
        choices,
        ...(allowNone ? { noneLabel: NONE_LABEL[locale] } : {}),
      };
    }
    selections[flag] = picked.value;
    if (rule.adjustName !== false) nameSuffixes.push(picked.label);
    const scalar = typeof picked.value === 'string' || typeof picked.value === 'number';
    if (scalar && str(rule.rollOption))
      options.add(`${str(rule.rollOption)}:${String(picked.value)}`);
    const answered: Raw = {
      ...rule,
      flag,
      choices: choices.map((c) => ({ ...c })),
      selection: picked.value,
    };
    delete answered.predicate;
    if (!scalar) delete answered.rollOption;
    rules.push(answered);
  }
  return { rules, selections, nameSuffixes };
}

/** Entries of a category that `pf2eEffectLibrary` loaded together with the effect. */
const rowsOf = (category: string): CompendiumItemRow[] =>
  pf2eEffectLibrary.list(category).map(itemQueryRow);

/** `parent:*` and the signature of the origin are fixed for the life of the effect. */
function knownOptions(input: EffectBuildInput): (option: string) => boolean | null {
  const parent = new Set(input.aura?.parentOptions ?? []);
  return (option) => {
    if (option.startsWith('parent:') && input.aura) return parent.has(option);
    const signature = /^self:signature:(.+)$/.exec(option)?.[1];
    return signature && !signature.includes('{') ? signature === input.actor.id : null;
  };
}

const foldChoices = (choices: unknown, known: (option: string) => boolean | null): unknown =>
  Array.isArray(choices)
    ? choices.map((c) =>
        isRecord(c) && c.predicate ? { ...c, predicate: foldPredicate(c.predicate, known) } : c,
      )
    : choices;

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------
export const stripPrefix = (name: string): string =>
  name.replace(
    /^(?:spell effect|effect|stance|aura|эффект заклинания|эффект|стойка|аура):\s*/i,
    '',
  );

const readsBadge = (rules: unknown): boolean =>
  /item[.|](?:system\.)?badge\.value/.test(JSON.stringify(rules));

function injectBadge(rules: readonly Raw[], value: number): Raw[] {
  const text = JSON.stringify(rules)
    .replace(/"@item\.(?:system\.)?badge\.value"/g, String(value))
    .replace(
      /@item\.(?:system\.)?badge\.value|\{item\|(?:system\.)?badge\.value\}/g,
      String(value),
    );
  return JSON.parse(text) as Raw[];
}

/** New rules of an effect whose counter changed, or `null` when they do not depend on it. */
export function rulesForBadge(item: ItemDocument, value: number): Raw[] | null {
  const template = pf2eFlags(item).badgeRules;
  return Array.isArray(template) ? injectBadge(template as Raw[], value) : null;
}

function prepareRules(
  input: EffectBuildInput,
  rules: readonly Raw[],
  ctx: InjectionContext,
): Raw[] {
  const known = knownOptions(input);
  const label = stripPrefix(ctx.item.name);
  return rules.map((rule) => {
    const out = injectReferences(rule, ctx) as Raw;
    if (Array.isArray(out.predicate)) out.predicate = foldPredicate(out.predicate, known);
    if (typeof out.label === 'string' && isLocalizationKey(out.label)) {
      out.label = ruleTextOf(out, 'label', input.locale) || humanizeKey(out.label);
    } else if (!out.label && ['FlatModifier', 'DamageDice', 'Aura'].includes(String(out.key))) {
      out.label = label;
    }
    if (out.key === 'Aura' && !out.slug) out.slug = ctx.item.slug;
    return out;
  });
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------
function createFromEntry(entry: Pf2eCompendiumEntry, name: string, locale: Locale): ItemDocument {
  const description = locale === 'ru' ? entry.descRu || entry.descEn : entry.descEn || entry.descRu;
  return createPf2eItem(
    entry.category as Parameters<typeof createPf2eItem>[0],
    name,
    {
      slug: entry.slug,
      description,
      descriptionEn: entry.descEn,
      traits: { value: [...entry.traits], rarity: entry.rarity },
      rules: [...entry.rules],
      source: entry.source,
      ...entry.system,
    } as Record<string, unknown>,
    { img: entry.img ?? '' },
  );
}

const withFlags = (item: ItemDocument, sourceId: string, flags: Raw): ItemDocument => ({
  ...item,
  flags: {
    ...item.flags,
    ...(sourceId ? { core: { ...rec(rec(item.flags).core), sourceId } } : {}),
    pf2e: { ...pf2eFlags(item), ...flags },
  } as ItemDocument['flags'],
});

/** Items granted by the rules of `parent`, linked to it. */
function grantItems(
  input: EffectBuildInput,
  parent: ItemDocument,
  options: ReadonlySet<string>,
  depth: number,
): { readonly items: ItemDocument[]; readonly links: Raw } {
  const items: ItemDocument[] = [];
  const links: Raw = {};
  const rules = rec(parent.system).rules;
  for (const rule of (Array.isArray(rules) ? rules : []).filter(isRecord)) {
    if (rule.key !== 'GrantItem' || typeof rule.uuid !== 'string' || depth >= 3) continue;
    if (!evaluatePredicate((rule.predicate ?? []) as RawPredicate, options)) continue;
    const entry = pf2eEffectLibrary.lookup(rule.uuid);
    if (!entry || entry.documentType !== 'Item') continue;
    if (rule.allowDuplicate === false && input.actor.items.some((it) => isMadeFrom(it, entry)))
      continue;

    const actions = rec(rule.onDeleteActions);
    const grantedBy = { id: parent.id, onDelete: str(actions.granter) || 'cascade' };
    let granted: ItemDocument[];
    if (entry.category === 'effect') {
      const built = buildEffectItems(
        {
          entry,
          ref: rule.uuid,
          actor: input.actor,
          origin: input.origin,
          originTokenId: input.originTokenId,
          locale: input.locale,
          choices: rec(rule.preselectChoices),
          autoChoose: true,
        },
        depth + 1,
      );
      granted = [...(built.items ?? [])];
    } else {
      const name = input.locale === 'ru' ? entry.nameRu || entry.nameEn : entry.nameEn;
      granted = [
        withFlags(createFromEntry(entry, name, input.locale), sourceIdFor(entry, rule.uuid), {}),
      ];
    }
    const [first, ...nested] = granted;
    if (!first) continue;
    let system = rec(first.system);
    for (const change of (Array.isArray(rule.alterations) ? rule.alterations : []).filter(
      isRecord,
    )) {
      if (change.property !== 'badge-value' || typeof change.value !== 'number') continue;
      system =
        first.type === 'condition'
          ? { ...system, value: { isValued: true, value: change.value } }
          : { ...system, badge: { ...rec(system.badge), value: change.value } };
    }
    const item = withFlags({ ...first, system } as ItemDocument, '', { grantedBy });
    items.push(item, ...nested);
    links[str(rule.flag) || camel(itemSlugOf(item))] = {
      id: item.id,
      onDelete: str(actions.grantee) || 'detach',
    };
  }
  return { items, links };
}

/** The effect and everything it grants, or the question that has to be answered first. */
export function buildEffectItems(input: EffectBuildInput, depth = 0): EffectBuildResult {
  const { entry, actor, locale, aura, sourceItem } = input;
  const baseName = locale === 'ru' ? entry.nameRu || entry.nameEn : entry.nameEn || entry.nameRu;
  const options = actorOptions(actor);
  const answered = answerChoices(input, baseName, options);
  if ('flag' in answered) return { choice: answered };

  const suffix = answered.nameSuffixes.join(', ');
  // A copy of an effect that is already named after its choice keeps the name
  const name = suffix && !baseName.endsWith(`(${suffix})`) ? `${baseName} (${suffix})` : baseName;
  const draft = createFromEntry(entry, name, locale);
  const system: Raw = { ...rec(draft.system) };
  if (aura && aura.level !== null) system.level = aura.level;

  const badge = rec(system.badge).value;
  const counts = readsBadge(answered.rules);
  const rules = prepareRules(input, answered.rules, {
    actor,
    origin: input.origin,
    item: {
      id: draft.id,
      name: baseName,
      slug: entry.slug,
      level: Number(system.level) || 1,
      description: str(system.description),
    },
    selections: answered.selections,
  });
  const badgeValue = typeof badge === 'number' ? badge : 1;
  system.rules = counts ? injectBadge(rules, badgeValue) : rules;

  const traits = { ...rec(system.traits) };
  const own = Array.isArray(traits.value) ? traits.value.map(String) : [];
  if (input.traits) traits.value = [...input.traits];
  else if (aura && own.length === 0) traits.value = [...aura.traits];
  if (aura && aura.otherTags.length > 0) {
    traits.otherTags = [
      ...new Set([...(Array.isArray(traits.otherTags) ? traits.otherTags : []), ...aura.otherTags]),
    ];
  }
  system.traits = traits;
  if (aura?.unlimited) {
    system.duration = { ...rec(system.duration), value: -1, unit: 'unlimited', sustained: false };
  }
  system.context = {
    origin: {
      actor: (input.origin ?? actor).id,
      token: input.originTokenId ?? null,
      item: sourceItem?.id ?? null,
    },
  };

  const effect = withFlags({ ...draft, system } as ItemDocument, sourceIdFor(entry, input.ref), {
    rulesSelections: answered.selections,
    ...(counts ? { badgeRules: rules } : {}),
    ...(sourceItem ? { selfEffectOf: sourceItem.id } : {}),
    ...(aura
      ? { aura: { slug: aura.slug, origin: aura.origin, removeOnExit: aura.removeOnExit } }
      : {}),
  });
  const grants = grantItems(input, effect, options, depth);
  if (grants.items.length === 0) return { items: [effect] };
  return { items: [withFlags(effect, '', { itemGrants: grants.links }), ...grants.items] };
}
