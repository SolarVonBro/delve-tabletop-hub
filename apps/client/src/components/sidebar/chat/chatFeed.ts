import { computed, ref, shallowRef, type ComputedRef, type Ref } from 'vue';

export interface FeedWindow<T> {
  readonly items: readonly T[];
  readonly topSpacer: number;
  readonly bottomSpacer: number;
}

const GAP = 8;
const OVERSCAN_PX = 600;
/** Height of a card that has not been on screen yet. */
const ESTIMATE = 96;
/** Short logs are drawn whole. */
const DRAW_ALL = 60;

/**
 * Window of a long list whose items have different heights: every item that has been drawn is
 * measured, the others count with an estimate, and only the ones near the viewport are in the page.
 */
export function useMeasuredFeed<T extends { readonly id: string }>(
  items: () => readonly T[],
): {
  readonly window: ComputedRef<FeedWindow<T>>;
  readonly scrollTop: Ref<number>;
  readonly viewHeight: Ref<number>;
  measure(id: string, height: number): void;
} {
  const heights = new Map<string, number>();
  const version = ref(0);
  const scrollTop = ref(0);
  const viewHeight = ref(600);

  /** Top edge of every item, and the height of the whole list at the end. */
  const offsets = computed(() => {
    void version.value;
    const list = items();
    const out = new Array<number>(list.length + 1);
    out[0] = 0;
    list.forEach((item, i) => {
      out[i + 1] = out[i]! + (heights.get(item.id) ?? ESTIMATE) + GAP;
    });
    return out;
  });

  /** Last item that starts at or above `y`. */
  function indexAt(y: number): number {
    const tops = offsets.value;
    let low = 0;
    let high = Math.max(0, tops.length - 2);
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (tops[middle]! <= y) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  const range = computed(() => {
    const total = items().length;
    if (total <= DRAW_ALL) return `0:${total}`;
    const total_ = offsets.value[total]!;
    // A shrunken log can leave the old scroll position past its end
    const top = Math.min(scrollTop.value, Math.max(0, total_ - viewHeight.value));
    const start = indexAt(top - OVERSCAN_PX);
    const end = indexAt(top + viewHeight.value + OVERSCAN_PX) + 1;
    return `${start}:${end}`;
  });

  const window = computed<FeedWindow<T>>(() => {
    const [start = 0, end = 0] = range.value.split(':').map(Number);
    const tops = offsets.value;
    return {
      items: items().slice(start, end),
      topSpacer: tops[start]!,
      bottomSpacer: tops[tops.length - 1]! - tops[end]!,
    };
  });

  return {
    window,
    scrollTop,
    viewHeight,
    measure(id, height) {
      if (height <= 0 || heights.get(id) === height) return;
      heights.set(id, height);
      version.value += 1;
    },
  };
}

/** What was sent before, walked with the arrow keys as in Foundry. */
export function useSentHistory(limit = 50): {
  push(text: string): void;
  /** `null` when there is nothing in that direction. */
  step(direction: -1 | 1, current: string): string | null;
} {
  const sent = shallowRef<readonly string[]>([]);
  let at = -1;
  let draft = '';
  return {
    push(text) {
      sent.value = [text, ...sent.value.filter((old) => old !== text)].slice(0, limit);
      at = -1;
      draft = '';
    },
    step(direction, current) {
      const next = at - direction;
      if (next < -1 || next >= sent.value.length) return null;
      if (at === -1) draft = current;
      at = next;
      return at === -1 ? draft : sent.value[at]!;
    },
  };
}
