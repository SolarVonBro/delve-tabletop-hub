import { describe, expect, it } from 'vitest';
import { flattenTree, type TreeNode } from './tree';
import { scrollIntoViewTop, virtualRange } from './virtual';

describe('virtualRange', () => {
  it('renders only the visible rows plus overscan', () => {
    const r = virtualRange(3200, 600, 32, 15000, 5);
    expect(r.start).toBe(95);
    expect(r.end).toBe(100 + Math.ceil(600 / 32) + 5);
    expect(r.offset).toBe(95 * 32);
    expect(r.total).toBe(15000 * 32);
    expect(r.end - r.start).toBeLessThan(40);
  });

  it('handles empty lists and scroll beyond the end', () => {
    expect(virtualRange(0, 500, 32, 0)).toEqual({ start: 0, end: 0, offset: 0, total: 0 });
    const r = virtualRange(1e9, 320, 32, 50, 2);
    expect(r.end).toBe(50);
    expect(r.start).toBe(50 - 10 - 2);
  });

  it('scrollIntoViewTop moves only when needed', () => {
    expect(scrollIntoViewTop(5, 0, 320, 32)).toBeNull();
    expect(scrollIntoViewTop(20, 0, 320, 32)).toBe(21 * 32 - 320);
    expect(scrollIntoViewTop(2, 200, 320, 32)).toBe(64);
  });
});

const TREE: TreeNode[] = [
  {
    id: 'heroes',
    label: 'Герои',
    children: [
      { id: 'a', label: 'Арина' },
      { id: 'b', label: 'Бранд' },
      { id: 'deep', label: 'Резерв', children: [{ id: 'c', label: 'Ёрш' }] },
    ],
  },
  { id: 'npc', label: 'NPC', children: [{ id: 'd', label: 'Трактирщик' }] },
  { id: 'loose', label: 'Без папки' },
];

describe('flattenTree', () => {
  it('shows children of open folders only', () => {
    expect(flattenTree(TREE, new Set()).map((r) => r.node.id)).toEqual(['heroes', 'npc', 'loose']);
    const rows = flattenTree(TREE, new Set(['heroes']));
    expect(rows.map((r) => r.node.id)).toEqual(['heroes', 'a', 'b', 'deep', 'npc', 'loose']);
    expect(rows[1]).toMatchObject({ depth: 1, parentId: 'heroes', hasChildren: false });
    expect(rows[3]).toMatchObject({ hasChildren: true, expanded: false });
  });

  it('filters through closed folders and treats ё as е', () => {
    const rows = flattenTree(TREE, new Set(), 'ерш');
    expect(rows.map((r) => r.node.id)).toEqual(['heroes', 'deep', 'c']);
    expect(rows.find((r) => r.node.id === 'c')!.match).toBe(true);
    expect(rows.find((r) => r.node.id === 'heroes')!.match).toBe(false);
  });

  it('flattens 15 000 entries quickly', () => {
    const big: TreeNode[] = Array.from({ length: 150 }, (_, f) => ({
      id: `f${f}`,
      label: `Папка ${f}`,
      children: Array.from({ length: 100 }, (_, i) => ({
        id: `f${f}-${i}`,
        label: `Запись ${f}-${i}`,
      })),
    }));
    const all = new Set(big.map((f) => f.id));
    const t0 = performance.now();
    const rows = flattenTree(big, all);
    const filtered = flattenTree(big, new Set(), '42-7');
    const ms = performance.now() - t0;
    expect(rows.length).toBe(15150);
    expect(filtered.some((r) => r.node.id === 'f42-7')).toBe(true);
    expect(ms).toBeLessThan(150 * (process.env.CI ? 4 : 1));
  });
});
