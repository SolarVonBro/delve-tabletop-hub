import { describe, expect, it } from 'vitest';
import {
  addFogCells,
  encodeFogRleBase64,
  decodeFogRleBase64,
  fitFogCells,
  fogDocumentId,
  fogGridSize,
  readFogCells,
  removeFogCells,
} from './index.js';

describe('explored fog cells', () => {
  it('round-trips runs longer than one byte holds and ignores what does not fit', () => {
    const cells = new Uint8Array(1000).fill(1, 100, 700);
    expect(decodeFogRleBase64(encodeFogRleBase64(cells), 1000)).toEqual(cells);
    expect(decodeFogRleBase64(encodeFogRleBase64(cells), 300)).toEqual(cells.slice(0, 300));
    expect(decodeFogRleBase64('', 4)).toEqual(new Uint8Array(4));
  });

  it('adds and removes cells in place and says whether anything changed', () => {
    const cells = new Uint8Array([1, 0, 0, 1]);
    expect(addFogCells(cells, new Uint8Array([1, 0, 0, 0]))).toBe(false);
    expect(addFogCells(cells, new Uint8Array([0, 1, 0, 0]))).toBe(true);
    expect([...cells]).toEqual([1, 1, 0, 1]);
    expect(removeFogCells(cells, new Uint8Array([0, 0, 1, 0]))).toBe(false);
    expect(removeFogCells(cells, new Uint8Array([1, 0, 1, 1]))).toBe(true);
    expect([...cells]).toEqual([0, 1, 0, 0]);
  });

  it('keeps the explored part in place when the scene gets another size', () => {
    // 3 x 2: the top right cell and the bottom left one
    const cells = new Uint8Array([0, 0, 1, 1, 0, 0]);
    const size = { cols: 3, rows: 2 };
    expect([...fitFogCells(cells, size, { cols: 4, rows: 3 })]).toEqual([
      0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0,
    ]);
    const doc = { explored: encodeFogRleBase64(cells), ...size };
    expect([...readFogCells(doc, { cols: 2, rows: 2 })]).toEqual([0, 0, 1, 0]);
    expect([...readFogCells(doc, size)]).toEqual([...cells]);
  });

  it('has one document per user and scene, and one for the party', () => {
    expect(fogDocumentId('s1', 'u1')).not.toBe(fogDocumentId('s1', 'u2'));
    expect(fogDocumentId('s1', null)).not.toBe(fogDocumentId('s2', null));
    expect(fogGridSize(4000, 50)).toEqual({ cols: 125, rows: 4 });
  });
});
