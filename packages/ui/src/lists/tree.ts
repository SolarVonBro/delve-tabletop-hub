import { searchKey } from '../components/options';

export interface TreeNode {
  id: string;
  label: string;
  icon?: string;
  /** Folder colour stripe. */
  color?: string;
  children?: TreeNode[];
  /** Anything the screen needs back (document id, type). */
  data?: unknown;
}

export interface FlatRow {
  node: TreeNode;
  depth: number;
  parentId: string | null;
  hasChildren: boolean;
  expanded: boolean;
  /** Matches the current filter (highlighted). */
  match: boolean;
}

/**
 * Visible rows of a tree: children of collapsed folders are skipped. With a filter, a node shows when it
 * or a descendant matches, and folders on the way to a match open by themselves.
 */
export function flattenTree(
  nodes: readonly TreeNode[],
  expanded: ReadonlySet<string>,
  filter = '',
): FlatRow[] {
  const q = searchKey(filter);
  const rows: FlatRow[] = [];

  const matches = new Map<string, boolean>();
  const subtreeMatches = (node: TreeNode): boolean => {
    let hit = matches.get(node.id);
    if (hit !== undefined) return hit;
    hit = searchKey(node.label).includes(q) || (node.children ?? []).some(subtreeMatches);
    matches.set(node.id, hit);
    return hit;
  };

  const walk = (list: readonly TreeNode[], depth: number, parentId: string | null): void => {
    for (const node of list) {
      if (q && !subtreeMatches(node)) continue;
      const hasChildren = !!node.children?.length;
      const open = hasChildren && (q ? true : expanded.has(node.id));
      rows.push({
        node,
        depth,
        parentId,
        hasChildren,
        expanded: open,
        match: !!q && searchKey(node.label).includes(q),
      });
      if (open) walk(node.children!, depth + 1, node.id);
    }
  };
  walk(nodes, 0, null);
  return rows;
}
