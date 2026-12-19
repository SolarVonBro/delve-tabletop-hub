import { describe, expect, it } from 'vitest';
import {
  buildDocumentUuid,
  createMonotonicUlidGenerator,
  decodeUlidTime,
  generateId,
  generateUlid,
  generateUuid,
  isValidUlid,
  isValidUuid,
  parseDocumentUuid,
} from './index.js';

describe('IDs (ULID, UUID, DocumentUuid)', () => {
  it('generates valid ULIDs and round-trips embedded timestamps', () => {
    const fixedTime = Date.UTC(2026, 11, 19, 12, 0, 0);
    const id = generateUlid(fixedTime);
    expect(id).toHaveLength(26);
    expect(isValidUlid(id)).toBe(true);
    expect(decodeUlidTime(id)).toBe(fixedTime);
  });

  it('guarantees strict monotonic lexicographical order within the same millisecond', () => {
    const nextUlid = createMonotonicUlidGenerator();
    const ts = 1766145600000;
    const ids: string[] = [];
    for (let i = 0; i < 500; i++) {
      ids.push(nextUlid(ts));
    }
    for (let i = 1; i < ids.length; i++) {
      expect(ids[i]! > ids[i - 1]!).toBe(true);
      expect(isValidUlid(ids[i]!)).toBe(true);
    }
  });

  it('handles 80-bit random overflow within the same millisecond by bumping time', () => {
    const allMaxBytes = {
      nextBytes: (len: number) => new Uint8Array(len).fill(0xff),
    };
    const nextUlid = createMonotonicUlidGenerator(allMaxBytes);
    const ts = 1700000000000;
    const first = nextUlid(ts);
    const second = nextUlid(ts);
    expect(second > first).toBe(true);
    expect(decodeUlidTime(first)).toBe(ts);
    expect(decodeUlidTime(second)).toBe(ts + 1);
  });

  it('rejects invalid ULIDs and out-of-range timestamps', () => {
    expect(isValidUlid('invalid')).toBe(false);
    expect(isValidUlid('01J0000000000000000000000I')).toBe(false); // I excluded in Crockford
    expect(() => decodeUlidTime('not-a-ulid')).toThrow();
    expect(() => generateUlid(-1)).toThrow(RangeError);
  });

  it('generates valid RFC 4122 v4 UUIDs and default IDs', () => {
    const u1 = generateUuid();
    const u2 = generateUuid();
    expect(isValidUuid(u1)).toBe(true);
    expect(isValidUuid(u2)).toBe(true);
    expect(u1).not.toBe(u2);
    expect(isValidUlid(generateId())).toBe(true);
  });

  it('parses and builds world, embedded, and compendium document UUIDs', () => {
    const actorUuid = buildDocumentUuid([{ type: 'Actor', id: '01JACT00000000000000000001' }]);
    expect(actorUuid).toBe('Actor.01JACT00000000000000000001');
    expect(parseDocumentUuid(actorUuid)).toEqual({
      source: 'world',
      segments: [{ type: 'Actor', id: '01JACT00000000000000000001' }],
    });

    const tokenUuid = 'Scene.01JSCN00000000000000000001.Token.01JTOK00000000000000000002';
    const parsedToken = parseDocumentUuid(tokenUuid);
    expect(parsedToken).toEqual({
      source: 'world',
      segments: [
        { type: 'Scene', id: '01JSCN00000000000000000001' },
        { type: 'Token', id: '01JTOK00000000000000000002' },
      ],
    });
    expect(buildDocumentUuid(parsedToken.segments)).toBe(tokenUuid);

    const compUuid = 'Compendium.pf2e.spells.fireball001';
    const parsedComp = parseDocumentUuid(compUuid);
    expect(parsedComp).toEqual({
      source: 'compendium',
      packId: 'pf2e.spells',
      segments: [{ type: 'Entry', id: 'fireball001' }],
    });
    expect(buildDocumentUuid(parsedComp.segments, parsedComp.packId)).toBe(compUuid);

    expect(() => parseDocumentUuid('SingleSegment')).toThrow();
    expect(() => parseDocumentUuid('Actor.123.Odd')).toThrow();
    expect(() => parseDocumentUuid('Compendium.onlytwo')).toThrow();
  });
});
