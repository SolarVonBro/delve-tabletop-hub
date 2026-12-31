// @vitest-environment happy-dom
import { mount } from '@vue/test-utils';
import { nextTick, reactive } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EvaluatedAmbientSound } from '@delve/shared';
import type { CalendarRegistration } from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import WorldClockWindow, { type WorldClockHost } from '../components/windows/WorldClockWindow.vue';
import { canvasToolMessagesRu } from '../i18n/canvasToolMessages';
import { AmbientPreview } from './ambientPreview';
import { defaultDrawingStyle, loadDrawingStyle, saveDrawingStyle } from './drawingDefaults';
import {
  calendarOf,
  clockDate,
  describeDate,
  describeTime,
  EARTH_CALENDAR,
  parseWorldClock,
  secondsTo,
} from './worldClock';

const golarion: CalendarRegistration = {
  id: 'AR',
  label: { ru: 'Голарион', en: 'Golarion' },
  yearOffset: 2700,
  era: { ru: 'АР', en: 'AR' },
  months: {
    ru: Array.from({ length: 12 }, (_, i) => `месяца ${i + 1}`),
    en: Array.from({ length: 12 }, (_, i) => `Month${i + 1}`),
  },
  weekdays: {
    ru: ['Лунный день', 'вт', 'ср', 'чт', 'пт', 'сб', 'Солнечный день'],
    en: ['Moonday', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sunday'],
  },
};

describe('the clock of the world', () => {
  const settings = parseWorldClock({ startedOn: '2026-12-24' });

  it('reads its settings and falls back where they are broken', () => {
    expect(parseWorldClock(null)).toEqual({
      calendar: null,
      hours: 24,
      dawn: [4, 58],
      dusk: [18, 34],
      playersCanView: false,
      showButton: true,
      startedOn: null,
    });
    expect(
      parseWorldClock({ hours: 12, dawn: [25, 0], dusk: [20, 15], startedOn: 'x' }),
    ).toMatchObject({ hours: 12, dawn: [4, 58], dusk: [20, 15], startedOn: null });
    expect(calendarOf(settings, [golarion, EARTH_CALENDAR]).id).toBe('AR');
    expect(calendarOf({ ...settings, calendar: 'CE' }, [golarion, EARTH_CALENDAR]).id).toBe('CE');
    expect(calendarOf(settings, [])).toBe(EARTH_CALENDAR);
  });

  it('names the day in the calendar of the world', () => {
    // 24 December 2026 is a Thursday, so the 28th is a Monday
    const monday = clockDate(settings, 4 * 86_400 + 13 * 3600 + 5 * 60 + 7);
    expect(describeDate(monday, golarion, 'en')).toBe('Moonday, 28th of Month12, 4726 AR');
    expect(describeDate(monday, golarion, 'ru')).toBe('Лунный день, 28 месяца 12 4726 АР');
    expect(describeDate(monday, { ...golarion, months: undefined }, 'ru')).toContain('28 декабря');
    expect(describeDate(monday, EARTH_CALENDAR, 'en')).toBe('Monday, December 28, 2026');
    expect(describeTime(monday, 24, 'ru')).toBe('13:05:07');
    expect(describeTime(monday, 12, 'ru').replace(/\s/g, ' ')).toBe('1:05:07 PM');
    for (const [day, text] of [
      [-23, '1st'],
      [-22, '2nd'],
      [-13, '11th'],
      [-1, '23rd'],
    ] as const) {
      expect(describeDate(clockDate(settings, day * 86_400), golarion, 'en')).toContain(
        `${text} of`,
      );
    }
  });

  it('counts to the next and to the last time of day', () => {
    const noon = clockDate(settings, 12 * 3600);
    expect(secondsTo('noon', noon, settings, false)).toBe(86_400);
    expect(secondsTo('noon', noon, settings, true)).toBe(-86_400);
    expect(secondsTo('midnight', noon, settings, false)).toBe(12 * 3600);
    expect(secondsTo('dawn', noon, settings, true)).toBe(-(7 * 3600 + 2 * 60));
    expect(secondsTo('dusk', noon, settings, false)).toBe(6 * 3600 + 34 * 60);
  });

  it('runs back while Ctrl is held and is only read by players', async () => {
    const ui = createDelveUi();
    ui.i18n.registerMessages('ru', canvasToolMessagesRu);
    const advance = vi.fn();
    const advanceTo = vi.fn();
    const host = reactive({
      isGm: true,
      date: 'Лунный день',
      time: '13:05:07',
      advance,
      advanceTo,
      openSettings: vi.fn(),
    }) as WorldClockHost & { isGm: boolean };
    const wrapper = mount(WorldClockWindow, {
      props: { host, windowId: 'clock' },
      global: { plugins: [ui] },
    });
    await wrapper.find('[data-testid="world-clock-tenMinutes"]').trigger('click');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control' }));
    await nextTick();
    await wrapper.find('[data-testid="world-clock-day"]').trigger('click');
    await wrapper.find('[data-testid="world-clock-dusk"]').trigger('click');
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control' }));
    await nextTick();
    await wrapper.find('[data-testid="world-clock-dusk"]').trigger('click');
    expect(advance.mock.calls).toEqual([[600], [-86_400]]);
    expect(advanceTo.mock.calls).toEqual([
      ['dusk', true],
      ['dusk', false],
    ]);
    host.isGm = false;
    await nextTick();
    expect(wrapper.text()).toContain('13:05:07');
    expect(wrapper.findAll('button')).toHaveLength(0);
  });
});

describe('what a person keeps on their device', () => {
  afterEach(() => localStorage.clear());

  it('remembers the look of their next drawings', () => {
    const style = defaultDrawingStyle('#336699');
    expect(loadDrawingStyle('ann', '#336699')).toEqual(style);
    saveDrawingStyle('ann', { ...style, strokeWidth: 3, fillType: 'solid' });
    expect(loadDrawingStyle('ann', '#ffffff')).toMatchObject({
      strokeWidth: 3,
      fillType: 'solid',
      strokeColor: '#336699',
    });
    expect(loadDrawingStyle('bob', '#ffffff').strokeWidth).toBe(8);
    localStorage.setItem('delve.canvas.drawingStyle.bob', '{"strokeWidth":"wide","x":1}');
    expect(loadDrawingStyle('bob', '#ffffff')).toEqual(defaultDrawingStyle('#ffffff'));
    saveDrawingStyle('ann', null);
    expect(loadDrawingStyle('ann', '#336699')).toEqual(style);
  });
});

describe('listening to the scene', () => {
  it('starts, turns down and stops the sounds as the pointer moves', () => {
    const made: { src: string; volume: number; paused: boolean; loop: boolean }[] = [];
    class FakeAudio {
      volume = 1;
      paused = false;
      loop = false;
      constructor(readonly src: string) {
        made.push(this);
      }
      play = () => Promise.resolve();
      pause = () => {
        this.paused = true;
      };
    }
    vi.stubGlobal('Audio', FakeAudio);
    try {
      const preview = new AmbientPreview({
        resolveSrc: (path) => (path ? `url:${path}` : ''),
        volume: (volume) => volume / 2,
      });
      const heard = (soundId: string, effectiveVolume: number, path = soundId) =>
        ({ soundId, path, audible: effectiveVolume > 0, effectiveVolume }) as EvaluatedAmbientSound;
      preview.hear([heard('fire', 0.8), heard('rain', 0), heard('mute', 1, '')]);
      expect(made).toMatchObject([{ src: 'url:fire', volume: 0.4, loop: true }]);
      preview.hear([heard('fire', 0.2), heard('rain', 1)]);
      expect(made.map(({ src, volume }) => [src, volume])).toEqual([
        ['url:fire', 0.1],
        ['url:rain', 0.5],
      ]);
      preview.hear([heard('fire', 0), heard('rain', 1)]);
      expect(made.map(({ paused }) => paused)).toEqual([true, false]);
      preview.stop();
      expect(made[1]!.paused).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
