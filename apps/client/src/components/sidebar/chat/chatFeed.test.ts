import { shallowRef } from 'vue';
import { describe, expect, it } from 'vitest';
import { useMeasuredFeed, useSentHistory } from './chatFeed';

const log = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `m${i}` }));

describe('chat feed', () => {
  it('draws a short log whole and only the part on screen of a long one', () => {
    const items = shallowRef(log(20));
    const feed = useMeasuredFeed(() => items.value);
    expect(feed.window.value).toMatchObject({ topSpacer: 0, bottomSpacer: 0 });
    expect(feed.window.value.items).toHaveLength(20);

    items.value = log(2000);
    feed.scrollTop.value = Number.MAX_SAFE_INTEGER;
    const { items: drawn, bottomSpacer, topSpacer } = feed.window.value;
    expect(drawn.at(-1)!.id).toBe('m1999');
    expect(drawn.length).toBeLessThan(40);
    expect(bottomSpacer).toBe(0);
    expect(topSpacer).toBeGreaterThan(100_000);
  });

  it('uses the measured heights: the spacers and the drawn cards add up to the whole log', () => {
    const items = log(500);
    const feed = useMeasuredFeed(() => items);
    const height = (i: number) => 40 + (i % 7) * 60;
    items.forEach((item, i) => feed.measure(item.id, height(i)));
    const whole = items.reduce((sum, _item, i) => sum + height(i) + 8, 0);
    for (const at of [0, 12_345, 60_000, whole]) {
      feed.scrollTop.value = at;
      const { items: drawn, topSpacer, bottomSpacer } = feed.window.value;
      const first = Number(drawn[0]!.id.slice(1));
      const shown = drawn.reduce((sum, _item, i) => sum + height(first + i) + 8, 0);
      expect(topSpacer + shown + bottomSpacer).toBe(whole);
      // What is on screen is inside the drawn part
      const top = Math.min(at, whole - feed.viewHeight.value);
      expect(topSpacer).toBeLessThanOrEqual(top);
      expect(topSpacer + shown).toBeGreaterThanOrEqual(top + feed.viewHeight.value);
    }
  });

  it('walks through what was sent and gives the draft back', () => {
    const history = useSentHistory();
    expect(history.step(-1, '')).toBeNull();
    history.push('one');
    history.push('two');
    expect(history.step(-1, 'draft')).toBe('two');
    expect(history.step(-1, 'two')).toBe('one');
    expect(history.step(-1, 'one')).toBeNull();
    expect(history.step(1, 'one')).toBe('two');
    expect(history.step(1, 'two')).toBe('draft');
    expect(history.step(1, 'draft')).toBeNull();
  });
});
