import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import { PingSystem, buildNotePreview } from './index.js';

describe('Annotations (Journal Map Pins & Pings / GM Camera Pull)', () => {
  it('builds Map Note hover previews from bound JournalEntry pages', () => {
    const journal = createDocument('JournalEntry', {
      id: 'j-1',
      name: 'Башня мага',
      pages: [
        createDocument('JournalPage', {
          id: 'p-1',
          type: 'text',
          name: 'Библиотека',
          content: '<p>Пыльные фолианты и <strong>древние руны</strong> на стенах.</p>',
        }),
      ],
    });
    const note = createDocument('Note', {
      entryId: journal.id,
      pageId: 'p-1',
      x: 300,
      y: 400,
      text: 'Вход в библиотеку',
      delveMarkerId: 'mk-lib',
    });

    const preview = buildNotePreview(note, new Map([[journal.id, journal]]));
    expect(preview.title).toBe('Вход в библиотеку');
    expect(preview.excerpt).toBe('Пыльные фолианты и древние руны на стенах.');
    expect(preview.delveMarkerId).toBe('mk-lib');
  });

  it('triggers pulse, alert, and GM-only camera pull pings and expires cleanly to idle', () => {
    const pings = new PingSystem();
    const pulls: Array<{ x: number; y: number }> = [];
    pings.on('ping:cameraPull', (ev) => pulls.push({ x: ev.x, y: ev.y }));

    // Non-GM pull request is downgraded to normal pulse (cannot hijack cameras!)
    const playerPing = pings.triggerPing({
      x: 100,
      y: 200,
      style: 'pull',
      userId: 'u-alice',
      isGm: false,
      durationMs: 1000,
    });
    expect(playerPing.style).toBe('pulse');
    expect(pulls).toHaveLength(0);

    // GM pull broadcasts camera pull event!
    const gmPull = pings.triggerPing({
      x: 800,
      y: 600,
      style: 'pull',
      userId: 'u-gm',
      isGm: true,
      durationMs: 1200,
    });
    expect(gmPull.style).toBe('pull');
    expect(pulls).toEqual([{ x: 800, y: 600 }]);
    expect(pings.hasActivePings).toBe(true);

    // Advances to expiration -> returns cleanly to 0 active pings (0% idle GPU!)
    expect(pings.update(1000)).toBe(true); // gmPull still has 200ms left
    expect(pings.update(300)).toBe(false);
    expect(pings.hasActivePings).toBe(false);
  });
});
