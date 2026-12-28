import type { FolderDocument, OwnershipConfig, UserDocument } from '@delve/shared';
import type { DragDocumentKind } from '../../state/dragDrop';

export interface DirectoryItem {
  id: string;
  name: string;
  folder: string | null;
  sort: number;
  updatedAt: number;
  img?: string | null;
  subtitle?: string;
  badge?: string;
  badgeTone?: 'neutral' | 'accent' | 'success' | 'warning';
  delveSynced?: boolean;
  active?: boolean;
  ownership?: OwnershipConfig;
  /** With limited access there is nothing but the name and the picture: no copy can be made of it. */
  nameOnly?: boolean;
  rawDocument?: Record<string, unknown>;
}

export interface OwnershipWindowProps {
  documentType: DragDocumentKind;
  documentId: string;
  documentName: string;
  ownership: OwnershipConfig;
  users: readonly UserDocument[];
  onSave: (next: OwnershipConfig) => void;
}

export interface FlattenedDirectoryRow {
  kind: 'folder' | 'item';
  key: string;
  depth: number;
  folder?: FolderDocument;
  item?: DirectoryItem;
  childCount?: number;
}
