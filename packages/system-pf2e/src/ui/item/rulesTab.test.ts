// @vitest-environment happy-dom
import { flushPromises, type DOMWrapper, type VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDocument, type ItemDocument } from '@delve/shared';
import { pushToast } from '@delve/ui';
import { PF2E_RULE_KEYS } from '../../rules/elements/index.js';
import { isGenerated } from './rules/ruleForm.js';
import {
  add,
  drop,
  fromPack,
  open,
  openTab,
  options,
  pick,
  tabs,
  type Bench,
  type Raw,
} from './itemSheet.testkit.js';

vi.mock('@delve/ui', async (original) => ({
  ...(await original<object>()),
  pushToast: vi.fn(),
}));
// The editor itself needs a real browser; here it is a field that takes the same text
vi.mock('./rules/codeMirror.js', () => ({
  createCodeEditor: (given: {
    parent: HTMLElement;
    doc: string;
    onChange: (it: string) => void;
  }) => {
    const area = document.createElement('textarea');
    area.value = given.doc;
    area.addEventListener('input', () => given.onChange(area.value));
    given.parent.append(area);
    return { setText: (it: string) => (area.value = it), focus: () => {}, destroy: () => {} };
  },
}));

const effect = (rules: Raw[], system: Raw = {}): ItemDocument =>
  createDocument('Item', {
    name: 'Bless Effect',
    type: 'effect',
    system: { rules, ...system },
  }) as ItemDocument;
const rulesOf = (bench: Bench): Raw[] => bench.system().rules as Raw[];

async function openRules(rules: Raw[], more: Parameters<typeof open>[1] = {}): Promise<Bench> {
  const bench = open(effect(rules), more);
  await openTab(bench, more.locale === 'ru' ? 'Правила (Rule Elements)' : 'Rules');
  return bench;
}
const cards = ({ wrapper }: Bench): DOMWrapper<Element>[] =>
  wrapper.findAll('[data-testid="rule-card"]');
/** The field with this label, on the card at this place. */
function field(bench: Bench, label: string, at = 0): DOMWrapper<Element> {
  const found = cards(bench)
    [at]!.findAll('.main')
    .find((it) => it.get('.label').text() === label);
  if (!found) throw new Error(`no field "${label}"`);
  return found.get('input, textarea');
}
async function type(input: DOMWrapper<Element>, text: string): Promise<void> {
  await input.setValue(text);
  await input.trigger('blur');
  await input.trigger('change');
  await input.trigger('focusout');
  await flushPromises();
}
async function check(root: VueWrapper | DOMWrapper<Element>, label: string): Promise<void> {
  const box = root.findAll('label.dui-check').find((it) => it.text().includes(label));
  if (!box) throw new Error(`no checkbox "${label}"`);
  const input = box.get<HTMLInputElement>('input');
  await input.setValue(!input.element.checked);
  await flushPromises();
}
const failuresOf = (bench: Bench): string[] =>
  bench.wrapper.findAll('[data-testid="rule-failures"] li').map((it) => it.text());
const said = (): string[] => vi.mocked(pushToast).mock.calls.map(([it]) => it.title);

afterEach(() => {
  vi.mocked(pushToast).mockClear();
  document.body.innerHTML = '';
});

describe('who sees the rules of an item (`minimumRulesUI`)', () => {
  const sees = (role: 1 | 2 | 3 | 4, setting?: string): boolean =>
    tabs(
      open(effect([]), {
        isGm: role === 4,
        role,
        settings: setting ? { minimumRulesUI: setting } : {},
      }).wrapper,
    ).includes('Rules');

  it('is for assistants and the GM unless the table says otherwise', () => {
    expect([sees(1), sees(2), sees(3), sees(4)]).toEqual([false, false, true, true]);
    expect([sees(1, '1'), sees(1, '2'), sees(2, '2')]).toEqual([true, false, true]);
    expect([sees(3, '4'), sees(4, '4')]).toEqual([false, true]);
  });
});

describe('the open tab', () => {
  it('gives way to the description when the right to see it is taken', async () => {
    const settings: Record<string, unknown> = { minimumRulesUI: '1' };
    const bench = open(effect([]), { isGm: false, role: 1, settings });
    await openTab(bench, 'Rules');
    expect(bench.wrapper.find('[data-testid="rules-uuid"]').exists()).toBe(true);
    settings.minimumRulesUI = '3';
    bench.refresh();
    await flushPromises();
    expect(bench.wrapper.get('[role="tab"][aria-selected="true"]').text()).toBe('Description');
  });
});

describe('identifiers', () => {
  it('shows the UUID, the source and roll options, plain options first', async () => {
    const bench = open(fromPack(effect([]), 'Compendium.pf2e.spell-effects.Item.abc'));
    await openTab(bench, 'Rules');
    const value = (id: string): string =>
      bench.wrapper.get<HTMLInputElement>(`[data-testid="rules-${id}"] input`).element.value;
    expect(value('uuid')).toBe(`Item.${bench.doc().id}`);
    expect(value('source')).toBe('Compendium.pf2e.spell-effects.Item.abc');
    await bench.wrapper.get('[data-testid="rules-options"]').trigger('click');
    const list = bench.wrapper.findAll('.option-list li').map((it) => it.text());
    expect(list.length).toBeGreaterThan(1);
    const plain = list.map((it) => !it.replace(/^item:/, '').includes(':'));
    expect(plain).toEqual([...plain].sort((a, b) => Number(b) - Number(a)));
  });

  it('leaves the source out for an item made in the world', async () => {
    const bench = await openRules([]);
    expect(bench.wrapper.find('[data-testid="rules-source"]').exists()).toBe(false);
  });

  it('makes a slug of what is typed, or of the name', async () => {
    const bench = await openRules([]);
    const input = bench.wrapper.get('[data-testid="rules-slug"] input');
    await type(input, 'My Own Name');
    expect(bench.system().slug).toBe('my-own-name');
    await bench.wrapper.get('[data-testid="rules-new-slug"]').trigger('click');
    expect(bench.system().slug).toBe('bless-effect');
    await type(input, '');
    expect(bench.system().slug).toBe('');
  });
});

describe('the list of rules', () => {
  it('offers every kind by name and adds the chosen one', async () => {
    const bench = await openRules([]);
    const names = await options(bench, 'rules-kind');
    expect(names).toHaveLength(PF2E_RULE_KEYS.length);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')));
    await pick(bench, 'rules-kind', 'Flat Modifier');
    const button = bench.wrapper.get('[data-testid="rules-add"]');
    await button.trigger('click');
    await button.trigger('click');
    expect(rulesOf(bench)).toEqual([{ key: 'FlatModifier' }, { key: 'FlatModifier' }]);
    expect(failuresOf(bench).length).toBeGreaterThan(0);
  });

  it('draws a card for every kind there is', async () => {
    const bench = await openRules(PF2E_RULE_KEYS.map((key) => ({ key })));
    expect(cards(bench)).toHaveLength(PF2E_RULE_KEYS.length);
    const own = ['ActorTraits', 'Aura', 'FastHealing', 'FlatModifier', 'GrantItem'];
    for (const card of cards(bench)) {
      const key = card.attributes('data-key')!;
      const hasForm = own.includes(key) || /^Token(Image|Light)$/.test(key) || isGenerated(key);
      expect([key, card.find('[data-testid="rule-json"]').exists()]).toEqual([key, !hasForm]);
    }
  });

  it('moves a rule with the arrows and by dragging, and keeps its open tab', async () => {
    const bench = await openRules([
      { key: 'TokenName', value: 'A' },
      { key: 'Aura', radius: 10 },
    ]);
    const tab = cards(bench)[1]!
      .findAll('[role="tab"]')
      .find((it) => it.text() === 'Appearance')!;
    await tab.trigger('click');
    await cards(bench)[1]!.get('.handle').trigger('keydown', { key: 'ArrowUp' });
    await flushPromises();
    expect(rulesOf(bench).map((it) => it.key)).toEqual(['Aura', 'TokenName']);
    expect(cards(bench)[0]!.get('[role="tab"][aria-selected="true"]').text()).toBe('Appearance');

    await cards(bench)[0]!.get('.handle').trigger('dragstart');
    await cards(bench)[1]!.trigger('dragover', { clientY: 100 });
    await cards(bench)[1]!.trigger('drop');
    await flushPromises();
    expect(rulesOf(bench).map((it) => it.key)).toEqual(['TokenName', 'Aura']);
    expect(cards(bench)[1]!.get('[role="tab"][aria-selected="true"]').text()).toBe('Appearance');
  });

  it('sets a priority, and shows the usual one while there is none', async () => {
    const bench = await openRules([
      { key: 'ActiveEffectLike', mode: 'upgrade', path: 'x', value: 1 },
    ]);
    const input = bench.wrapper.get<HTMLInputElement>('[data-testid="rule-priority"] input');
    expect(input.element.placeholder).toBe('40');
    await input.setValue('7');
    await input.trigger('blur');
    expect(rulesOf(bench)[0]!.priority).toBe(7);
    await input.setValue('');
    await input.trigger('blur');
    expect(rulesOf(bench)[0]).not.toHaveProperty('priority');
  });

  it('removes a rule after a question, with Shift at once', async () => {
    const bench = await openRules([{ key: 'TokenName', value: 'A' }, { key: 'BaseSpeed' }]);
    await cards(bench)[0]!.get('[data-testid="rule-remove"]').trigger('click');
    expect(rulesOf(bench)).toHaveLength(2);
    await cards(bench)[0]!.get('[data-testid="rule-remove"]').trigger('click', { shiftKey: true });
    await flushPromises();
    expect(rulesOf(bench)).toEqual([{ key: 'BaseSpeed' }]);
  });

  it('says what is wrong with a rule, in the language of the viewer', async () => {
    const rules = [{ key: 'TokenMark' }, { key: 'Nonsense' }];
    const [en, ru] = [await openRules(rules), await openRules(rules, { locale: 'ru' })];
    expect(failuresOf(en).some((it) => it.startsWith('slug: '))).toBe(true);
    expect(failuresOf(ru)).toHaveLength(failuresOf(en).length);
    expect(failuresOf(ru)).not.toEqual(failuresOf(en));
    expect(cards(en)[1]!.get('h3').text()).toBe('Unrecognized Rule Element');
  });
});

describe('JSON', () => {
  const write = async (bench: Bench, text: string, done: 'apply' | 'close'): Promise<void> => {
    await bench.wrapper.get('[data-testid="rule-edit"]').trigger('click');
    await vi.waitFor(() => bench.wrapper.get('[data-testid="code-editor"] textarea'));
    await bench.wrapper.get('[data-testid="code-editor"] textarea').setValue(text);
    await bench.wrapper.get(`[data-testid="rule-editor-${done}"]`).trigger('click');
    await flushPromises();
  };

  it('is edited in place of the tab', async () => {
    const bench = await openRules([{ key: 'TokenName', value: 'A' }]);
    await write(bench, '{"key":"TokenName","value":"B"}', 'close');
    expect(rulesOf(bench)).toEqual([{ key: 'TokenName', value: 'A' }]);
    await write(bench, '{"key":"TokenName","value":"B"}', 'apply');
    expect(rulesOf(bench)).toEqual([{ key: 'TokenName', value: 'B' }]);
    expect(cards(bench)).toHaveLength(1);
  });

  it('is not taken over with a mistake in it', async () => {
    const bench = await openRules([{ key: 'TokenName', value: 'A' }]);
    await write(bench, '{"key":', 'apply');
    expect(rulesOf(bench)).toEqual([{ key: 'TokenName', value: 'A' }]);
    expect(said()[0]).toContain('Syntax error in rule element definition');
    expect(bench.wrapper.find('[data-testid="rule-editor"]').exists()).toBe(true);
  });

  it('stands on the card of a kind without a form', async () => {
    const bench = await openRules([{ key: 'Sense', selector: 'darkvision' }]);
    const area = bench.wrapper.get('[data-testid="rule-json"] textarea');
    await type(area, '{"key":"Sense","selector":"scent","acuity":"imprecise","range":30}');
    expect(rulesOf(bench)[0]).toMatchObject({ selector: 'scent', range: 30 });
  });
});

describe('forms', () => {
  it('Flat Modifier: type, attribute and damage belong together', async () => {
    const bench = await openRules([{ key: 'FlatModifier', selector: 'attack-roll', value: 1 }]);
    const rule = (): Raw => rulesOf(bench)[0]!;
    expect((await options(bench, 'rule-type')).slice(0, 2)).toEqual(['Untyped', 'Attribute']);
    await pick(bench, 'rule-type', 'Attribute');
    expect(rule()).toMatchObject({ type: 'ability', ability: 'str' });
    expect(rule()).not.toHaveProperty('value');
    await pick(bench, 'rule-type', 'Status');
    expect(rule()).toMatchObject({ type: 'status', value: 0 });
    expect(rule()).not.toHaveProperty('ability');

    expect(bench.wrapper.find('[data-testid="rule-damage"]').exists()).toBe(false);
    await add(bench, 'rule-selector', 'strike-damage');
    await pick(bench, 'rule-damage-category', 'Splash');
    await pick(bench, 'rule-critical', 'Critical Damage Only');
    await type(field(bench, 'Damage Type'), 'fire');
    expect(rule()).toMatchObject({ damageCategory: 'splash', critical: true, damageType: 'fire' });
    await bench.wrapper.get('[data-tag="strike-damage"] button').trigger('click');
    await flushPromises();
    expect(rule()).toEqual({
      key: 'FlatModifier',
      selector: ['attack-roll'],
      type: 'status',
      value: 0,
    });
  });

  it('Flat Modifier: potency only with automatic bonuses; formulas and predicates', async () => {
    const rules = [{ key: 'FlatModifier', selector: 'ac', value: 1 }];
    const settings = { automaticBonusProgression: true };
    expect(await options(await openRules(rules), 'rule-type')).not.toContain('Potency');
    const bench = await openRules(rules, { settings });
    expect(await options(bench, 'rule-type')).toContain('Potency');
    await type(field(bench, 'Value'), '@actor.level');
    await type(field(bench, 'Predicate'), '["target:trait:undead"]');
    expect(rulesOf(bench)[0]).toMatchObject({
      value: '@actor.level',
      predicate: ['target:trait:undead'],
    });
    await type(field(bench, 'Predicate'), '["target');
    expect(said()).toHaveLength(1);
    expect(rulesOf(bench)[0]!.predicate).toEqual(['target:trait:undead']);
    await type(field(bench, 'Predicate'), '');
    expect(rulesOf(bench)[0]).not.toHaveProperty('predicate');
  });

  it('Fast Healing: each type has its own field', async () => {
    const bench = await openRules([{ key: 'FastHealing', value: 5, details: 'in sunlight' }]);
    await pick(bench, 'rule-type', 'Regeneration');
    expect(rulesOf(bench)[0]).not.toHaveProperty('details');
    await add(bench, 'rule-deactivated-by', 'Fire');
    expect(rulesOf(bench)[0]).toEqual({
      key: 'FastHealing',
      type: 'regeneration',
      value: 5,
      deactivatedBy: ['fire'],
    });
  });

  it('Actor Traits: known traits and others', async () => {
    const bench = await openRules([{ key: 'ActorTraits' }]);
    await add(bench, 'rule-add', 'undead');
    expect(rulesOf(bench)[0]!.add).toEqual(['undead']);
  });

  it('Grant Item: names and opens the item', async () => {
    const sword = createDocument('Item', { name: 'Moon Blade', type: 'weapon' }) as ItemDocument;
    const uuid = `Item.${sword.id}`;
    const bench = await openRules([{ key: 'GrantItem', uuid }], { worldItems: [sword] });
    const link = bench.wrapper.get('[data-testid="rule-granted"]');
    expect(link.text()).toBe('Moon Blade');
    await link.trigger('click');
    expect(bench.views).toEqual([uuid]);
    await check(bench.wrapper, 'Allow Duplicates');
    expect(rulesOf(bench)[0]).toHaveProperty('allowDuplicate');
  });

  it('Token Image: size counts once it is switched on, the ring needs a picture', async () => {
    const bench = await openRules([{ key: 'TokenImage', value: 'a.webp' }]);
    await check(bench.wrapper, 'Change: Ratio');
    expect(rulesOf(bench)[0]!.scale).toBe(1);
    await type(field(bench, 'Ratio'), '1.5');
    expect(rulesOf(bench)[0]!.scale).toBe(1.5);
    await check(bench.wrapper, 'Change: Ratio');
    expect(rulesOf(bench)[0]).toEqual({ key: 'TokenImage', value: 'a.webp' });

    await openTab(bench, 'Dynamic Ring');
    await type(field(bench, 'Subject Texture'), 'ring.webp');
    expect(rulesOf(bench)[0]!.ring).toMatchObject({ subject: { texture: 'ring.webp' } });
    await type(field(bench, 'Subject Texture'), '');
    expect(rulesOf(bench)[0]).not.toHaveProperty('ring');
  });

  it('generated forms show the fields of their kind', async () => {
    const bench = await openRules([
      { key: 'BaseSpeed', selector: 'fly', value: 30 },
      { key: 'Note', selector: 'attack-roll', text: 'Hit' },
    ]);
    await check(cards(bench)[0]!, 'Force');
    expect(rulesOf(bench)[0]).toMatchObject({ force: true });
    await check(cards(bench)[1]!, 'Critical Success');
    await pick(bench, 'rule-visibility', 'Gamemaster Only');
    expect(rulesOf(bench)[1]).toMatchObject({ outcome: ['criticalSuccess'], visibility: 'gm' });
    const labels = cards(bench)[1]!
      .findAll('.label')
      .map((it) => it.text());
    expect(labels).not.toContain('Slug');
    expect(labels).toContain('Text');
  });
});

describe('the aura', () => {
  const blessing = fromPack(effect([]), 'Compendium.pf2e.spell-effects.Item.bless');
  const sword = createDocument('Item', { name: 'Sword', type: 'weapon' }) as ItemDocument;
  const aura = (bench: Bench): Raw => rulesOf(bench)[0]!;

  it('takes effects, and nothing else', async () => {
    const dropped = { bless: blessing, sword };
    const bench = await openRules([{ key: 'Aura', radius: 15 }], { dropped });
    await openTab(bench, 'Effects');
    await drop(bench, '[data-testid="rule-effect-drop"]', 'sword');
    expect(aura(bench)).not.toHaveProperty('effects');
    expect(said()).toEqual(['Only an effect can be added to an aura.']);
    await drop(bench, '[data-testid="rule-effect-drop"]', 'bless');
    const uuid = 'Compendium.pf2e.spell-effects.Item.bless';
    expect(aura(bench).effects).toMatchObject([{ uuid }]);
    await pick(bench, 'rule-affects', 'Allies');
    await check(bench.wrapper, 'Remove on Exit');
    expect(aura(bench).effects).toMatchObject([{ uuid, affects: 'allies', removeOnExit: false }]);
    await bench.wrapper.get('[aria-label="Remove Effect"]').trigger('click');
    expect(aura(bench)).toEqual({ key: 'Aura', radius: 15 });
  });

  it('has a picture with a size, a shift and, for a video, a speed', async () => {
    const bench = await openRules([{ key: 'Aura', radius: 15 }]);
    await openTab(bench, 'Appearance');
    await type(field(bench, 'File'), 'glow.webm');
    await type(field(bench, 'Playback Rate'), '2');
    await type(field(bench, 'Translation x'), '12');
    const texture = (): Raw | undefined =>
      (aura(bench).appearance as Raw | undefined)?.texture as Raw;
    expect(texture()).toMatchObject({
      src: 'glow.webm',
      playbackRate: 2,
      translation: { x: 12, y: 12 },
    });
    await type(field(bench, 'File'), 'glow.webp');
    expect(texture()).not.toHaveProperty('playbackRate');
    await type(field(bench, 'File'), '');
    expect(aura(bench)).toEqual({ key: 'Aura', radius: 15 });
  });

  it('takes the color of the user, or one of its own', async () => {
    const bench = await openRules([{ key: 'Aura', radius: 15, appearance: { border: null } }]);
    await openTab(bench, 'Appearance');
    const [border] = bench.wrapper.findAll('fieldset');
    expect(border!.text()).toContain('N/A');
    await check(border!, 'User');
    expect(aura(bench).appearance).toMatchObject({ border: { color: 'user-color' } });
    await check(bench.wrapper.findAll('fieldset')[0]!, 'User');
    // Black is the usual border, which needs no saying
    expect(aura(bench)).not.toHaveProperty('appearance');
  });
});
