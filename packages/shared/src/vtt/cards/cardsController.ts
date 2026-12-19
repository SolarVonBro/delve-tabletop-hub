import { CryptoRandomSource, type RandomSource } from '../../dice/index.js';
import { createDocument, type CardDocument, type CardsDocument } from '../../documents/index.js';
import { cloneDefault } from '../../schema/index.js';

export type CardDrawMode = 'top' | 'bottom' | 'random';

export interface DealOrDrawOptions {
  how?: CardDrawMode;
  faceDown?: boolean;
}

/**
 * Cards engine implementing full Foundry VTT parity for Decks, Hands, and Piles:
 * - Create stacks (`deck` / `hand` / `pile`), Fisher-Yates cryptographic shuffle.
 * - Deal from deck to multiple hands/piles, draw, pass/play cards, flip face-up/face-down.
 * - Recall dealt cards back to their origin deck & reset deck cleanly.
 * - Built-in tabletop presets (Hero Points, Critical Hit & Fumble, Fortune / Harrow Deck).
 */
export class CardsController {
  private readonly rng: RandomSource;
  private readonly stacks = new Map<string, CardsDocument>();

  constructor(options?: { rng?: RandomSource }) {
    this.rng = options?.rng ?? new CryptoRandomSource();
  }

  loadStack(doc: CardsDocument): void {
    this.stacks.set(doc.id, cloneDefault(doc));
  }

  createStack(input: {
    id?: string;
    name: string;
    type: CardsDocument['type'];
    description?: string;
    folder?: string | null;
    cards?: Array<Partial<CardDocument> & { name: string }>;
  }): CardsDocument {
    const stack = createDocument(
      'Cards',
      {
        name: input.name,
        type: input.type,
        description: input.description ?? '',
        folder: input.folder ?? null,
        cards: [],
      },
      input.id ? { id: input.id } : undefined,
    );

    stack.cards = (input.cards ?? []).map((c, idx) =>
      createDocument('Card', {
        name: c.name,
        description: c.description ?? '',
        suit: c.suit ?? '',
        value: c.value ?? null,
        faces:
          c.faces && c.faces.length > 0
            ? c.faces
            : [{ name: c.name, text: c.description ?? '', img: '' }],
        face: c.face !== undefined ? c.face : 0,
        back: c.back ?? { name: 'Рубашка', text: '', img: '' },
        origin: c.origin ?? (input.type === 'deck' ? stack.id : null),
        drawn: c.drawn ?? false,
        sort: idx * 10,
      }),
    );

    this.stacks.set(stack.id, stack);
    return cloneDefault(stack);
  }

  getStack(id: string): CardsDocument | null {
    const s = this.stacks.get(id);
    return s ? cloneDefault(s) : null;
  }

  listStacks(type?: CardsDocument['type']): CardsDocument[] {
    const out: CardsDocument[] = [];
    for (const s of this.stacks.values()) {
      if (type && s.type !== type) continue;
      out.push(cloneDefault(s));
    }
    return out.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ru'));
  }

  deleteStack(id: string): boolean {
    return this.stacks.delete(id);
  }

  /**
   * Cryptographic Fisher-Yates shuffle on all available (undrawn) cards in a stack.
   */
  shuffle(stackId: string): CardsDocument {
    const stack = this.requireStack(stackId);
    const cards = stack.cards;
    for (let i = cards.length - 1; i > 0; i--) {
      const j = this.rng.nextInt(0, i);
      const tmp = cards[i]!;
      cards[i] = cards[j]!;
      cards[j] = tmp;
    }
    cards.forEach((c, idx) => {
      c.sort = idx * 10;
    });
    stack.updatedAt = Date.now();
    return cloneDefault(stack);
  }

  /**
   * Deals `count` cards round-robin from `fromDeckId` into each destination hand/pile.
   * For decks (`type === 'deck'`), source cards remain tracked with `drawn = true` so `recall()` restores them cleanly.
   */
  deal(
    fromId: string,
    toIds: readonly string[],
    count = 1,
    options: DealOrDrawOptions = {},
  ): Map<string, CardDocument[]> {
    const source = this.requireStack(fromId);
    const targets = toIds.map((id) => this.requireStack(id));
    const dealtByTarget = new Map<string, CardDocument[]>();
    for (const t of targets) dealtByTarget.set(t.id, []);

    const how = options.how ?? 'top';
    const perTarget = Math.max(0, Math.floor(count));

    for (let round = 0; round < perTarget; round++) {
      for (const target of targets) {
        const picked = this.pickCardFromStack(source, how);
        if (!picked) break;

        const transferred: CardDocument = cloneDefault(picked);
        transferred.drawn = false;
        transferred.origin = transferred.origin ?? (source.type === 'deck' ? source.id : null);
        if (options.faceDown !== undefined) {
          transferred.face = options.faceDown ? null : 0;
        }
        transferred.sort = target.cards.length * 10;
        target.cards.push(transferred);
        target.updatedAt = Date.now();
        dealtByTarget.get(target.id)!.push(cloneDefault(transferred));
      }
    }

    source.updatedAt = Date.now();
    return dealtByTarget;
  }

  draw(fromId: string, toId: string, count = 1, options: DealOrDrawOptions = {}): CardDocument[] {
    const map = this.deal(fromId, [toId], count, options);
    return map.get(toId) ?? [];
  }

  /**
   * Passes specific card IDs from one stack (e.g., player's Hand) to another (e.g., Discard Pile or another Hand).
   */
  pass(
    fromId: string,
    toId: string,
    cardIds: readonly string[],
    options?: { faceDown?: boolean },
  ): CardDocument[] {
    const source = this.requireStack(fromId);
    const target = this.requireStack(toId);
    const idSet = new Set(cardIds);
    const moved: CardDocument[] = [];

    const remaining: CardDocument[] = [];
    for (const card of source.cards) {
      if (idSet.has(card.id)) {
        const copy = cloneDefault(card);
        if (options?.faceDown !== undefined) {
          copy.face = options.faceDown ? null : 0;
        }
        copy.sort = target.cards.length * 10;
        target.cards.push(copy);
        moved.push(cloneDefault(copy));
      } else {
        remaining.push(card);
      }
    }

    source.cards = remaining;
    source.updatedAt = Date.now();
    target.updatedAt = Date.now();
    return moved;
  }

  /**
   * Flips a card between face-up (`0`) and face-down (`null`).
   */
  flip(stackId: string, cardId: string, faceUp?: boolean): CardDocument {
    const stack = this.requireStack(stackId);
    const card = stack.cards.find((c) => c.id === cardId);
    if (!card) throw new Error(`Card ${cardId} not found in stack ${stackId}`);
    const nextUp = faceUp !== undefined ? faceUp : card.face === null;
    card.face = nextUp ? 0 : null;
    stack.updatedAt = Date.now();
    return cloneDefault(card);
  }

  /**
   * Recalls all cards originating from `deckId` out of all other hands/piles and resets `drawn = false`.
   */
  recall(deckId: string): CardsDocument {
    const deck = this.requireStack(deckId);
    for (const stack of this.stacks.values()) {
      if (stack.id === deckId) continue;
      const before = stack.cards.length;
      stack.cards = stack.cards.filter((c) => c.origin !== deckId);
      if (stack.cards.length !== before) {
        stack.updatedAt = Date.now();
      }
    }
    for (const card of deck.cards) {
      card.drawn = false;
      card.face = 0;
    }
    deck.updatedAt = Date.now();
    return cloneDefault(deck);
  }

  /**
   * Creates built-in tabletop decks ready out-of-the-box (Hero Points, Crit/Fumble, Fortune/Harrow).
   */
  createPresetDeck(preset: 'hero-points' | 'crit-fumble' | 'harrow'): CardsDocument {
    if (preset === 'hero-points') {
      return this.createStack({
        name: 'Колода очков героизма',
        type: 'deck',
        description: 'Особые героические манёвры за трату очка героизма.',
        cards: [
          {
            name: 'Второе дыхание',
            description: 'Восстановите 2d8 HP и снимите состояние Усталость.',
            suit: 'Героизм',
            value: 1,
          },
          {
            name: 'Невероятный бросок',
            description: 'Перебросьте d20 с бонусом обстоятельства +2.',
            suit: 'Героизм',
            value: 2,
          },
          {
            name: 'Стремительный рывок',
            description: 'Получите 1 дополнительное действие Перемещение.',
            suit: 'Героизм',
            value: 3,
          },
          {
            name: 'Несокрушимый щит',
            description: 'Уменьшите входящий урон вдвое реакцией.',
            suit: 'Героизм',
            value: 4,
          },
          {
            name: 'Вдохновляющий клич',
            description: 'Все союзники в 30 фт получают +1 к следующей проверке.',
            suit: 'Героизм',
            value: 5,
          },
          {
            name: 'Точный удар',
            description: 'Игнорируйте сопротивления цели при следующей атаке.',
            suit: 'Героизм',
            value: 6,
          },
        ],
      });
    }

    if (preset === 'crit-fumble') {
      return this.createStack({
        name: 'Колода критов и промахов',
        type: 'deck',
        description: 'Драматические эффекты критических успехов и провалов в бою.',
        cards: [
          {
            name: 'Рассечение доспеха',
            description: 'Крит: цель получает −2 к КБ до конца своего следующего хода.',
            suit: 'Крит',
            value: 1,
          },
          {
            name: 'Оглушающий удар',
            description: 'Крит: цель ошеломлена 1 (Stunned 1).',
            suit: 'Крит',
            value: 2,
          },
          {
            name: 'Кровоточащая рана',
            description: 'Крит: цель получает 1d6 длительного урона кровотечением.',
            suit: 'Крит',
            value: 3,
          },
          {
            name: 'Выскользнувшее оружие',
            description: 'Промах: уроните оружие в соседнюю клетку.',
            suit: 'Промах',
            value: 4,
          },
          {
            name: 'Потеря равновесия',
            description: 'Промах: вы становитесь застигнуты врасплох до начала хода.',
            suit: 'Промах',
            value: 5,
          },
          {
            name: 'Растяжение',
            description: 'Промах: ваша скорость снижается на 10 фт на 1 раунд.',
            suit: 'Промах',
            value: 6,
          },
        ],
      });
    }

    // 54-card Harrow / Fortune deck (6 suits x 9 alignments)
    const suits = ['Сила', 'Ловкость', 'Телосложение', 'Интеллект', 'Мудрость', 'Харизма'];
    const aspects = [
      'Паладин',
      'Хранитель',
      'Танцор',
      'Купец',
      'Странник',
      'Шут',
      'Тиран',
      'Ворон',
      'Вихрь',
    ];
    const cards: Array<Partial<CardDocument> & { name: string }> = [];
    let val = 1;
    for (const suit of suits) {
      for (const aspect of aspects) {
        cards.push({
          name: `${aspect} (${suit})`,
          description: `Карта судьбы масти «${suit}».`,
          suit,
          value: val++,
        });
      }
    }
    return this.createStack({
      name: 'Колода предсказаний (Harrow)',
      type: 'deck',
      description: 'Полная 54-карточная колода гаданий и знамений.',
      cards,
    });
  }

  private requireStack(id: string): CardsDocument {
    const s = this.stacks.get(id);
    if (!s) throw new Error(`Cards stack ${id} not found`);
    return s;
  }

  private pickCardFromStack(stack: CardsDocument, how: CardDrawMode): CardDocument | null {
    const availableIndices: number[] = [];
    for (let i = 0; i < stack.cards.length; i++) {
      if (stack.type !== 'deck' || !stack.cards[i]!.drawn) {
        availableIndices.push(i);
      }
    }
    if (availableIndices.length === 0) return null;

    let chosenIdx: number;
    if (how === 'bottom') {
      chosenIdx = availableIndices[availableIndices.length - 1]!;
    } else if (how === 'random') {
      chosenIdx = availableIndices[this.rng.nextInt(0, availableIndices.length - 1)]!;
    } else {
      chosenIdx = availableIndices[0]!;
    }

    const card = stack.cards[chosenIdx]!;
    if (stack.type === 'deck') {
      card.drawn = true;
      return card;
    }
    stack.cards.splice(chosenIdx, 1);
    return card;
  }
}
