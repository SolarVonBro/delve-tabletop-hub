/** What a row of the sheet carries to the hotbar. */
export interface SheetDragPayload {
  readonly id: string;
  readonly name: string;
  readonly img?: string;
  /** Kind of the item, for its icon. */
  readonly type: string;
  readonly itemId?: string;
  readonly actionKind?: 'strike' | 'action';
}
