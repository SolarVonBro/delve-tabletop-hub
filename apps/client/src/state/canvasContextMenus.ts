import type { CanvasContextMenuEvent, SceneObjectRef, VttCanvasEngine } from '@delve/engine';
import type { DelveI18n, MenuEntry } from '@delve/ui';

export interface CanvasContextMenuHandlers {
  engine: VttCanvasEngine;
  isGm: boolean;
  canUndo: boolean;
  canRedo: boolean;
  i18n: Pick<DelveI18n, 't'>;
  onConfigureScene: () => void;
  onConfigureObject: (ref: SceneObjectRef) => void;
  onOpenActorSheet?: (actorId: string) => void;
  onOpenTokenSheet?: (tokenId: string) => void;
  onDuplicateObject: (ref: SceneObjectRef) => void;
  onDeleteObject: (ref: SceneObjectRef) => void;
  onPreviewSound: (soundId: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onMutated: (label: string) => void;
}

/**
 * Builds the `@delve/ui` context menu items for any of the 8 scene object kinds
 * or for an empty spot on the canvas.
 */
export function buildCanvasContextMenu(
  event: CanvasContextMenuEvent,
  h: CanvasContextMenuHandlers,
): MenuEntry[] {
  const { t } = h.i18n;
  const ref = event.ref;

  if (!ref) {
    const entries: MenuEntry[] = [];
    if (h.isGm) {
      entries.push(
        {
          id: 'ctx-cfg-scene',
          label: t('game.context.configureScene'),
          icon: 'settings',
          onSelect: () => h.onConfigureScene(),
        },
        { separator: true },
        {
          id: 'ctx-add-token',
          label: t('game.context.addTokenHere'),
          icon: 'user-plus',
          onSelect: () => {
            const created = h.engine.addToken({
              name: `Token ${h.engine.tokens.tokenCount + 1}`,
              x: Math.round(event.worldPoint.x),
              y: Math.round(event.worldPoint.y),
            });
            h.engine.selectObject({ kind: 'token', id: created.id });
            h.onMutated('add:token');
          },
        },
        {
          id: 'ctx-add-light',
          label: t('game.context.addLightHere'),
          icon: 'sun',
          onSelect: () => {
            const created = h.engine.addLight({
              x: Math.round(event.worldPoint.x),
              y: Math.round(event.worldPoint.y),
            });
            h.engine.selectObject({ kind: 'light', id: created.id });
            h.onMutated('add:light');
          },
        },
        {
          id: 'ctx-add-darkness',
          label: t('game.context.addDarknessHere'),
          icon: 'moon',
          onSelect: () => {
            const created = h.engine.addLight({
              x: Math.round(event.worldPoint.x),
              y: Math.round(event.worldPoint.y),
              config: { negative: true, color: '#110a24', alpha: 0.85, darknessRank: 2 },
            });
            h.engine.selectObject({ kind: 'light', id: created.id });
            h.onMutated('add:darkness');
          },
        },
        {
          id: 'ctx-add-sound',
          label: t('game.context.addSoundHere'),
          icon: 'volume-2',
          onSelect: () => {
            const created = h.engine.addSound({
              x: Math.round(event.worldPoint.x),
              y: Math.round(event.worldPoint.y),
            });
            h.engine.selectObject({ kind: 'sound', id: created.id });
            h.onMutated('add:sound');
          },
        },
        {
          id: 'ctx-add-note',
          label: t('game.context.addNoteHere'),
          icon: 'map-pin',
          onSelect: () => {
            const created = h.engine.addNote({
              x: Math.round(event.worldPoint.x),
              y: Math.round(event.worldPoint.y),
              text: `Note ${h.engine.getNotes().length + 1}`,
            });
            h.engine.selectObject({ kind: 'note', id: created.id });
            h.onMutated('add:note');
          },
        },
        { separator: true },
      );
    }

    entries.push(
      {
        id: 'ctx-ping',
        label: t('game.context.pingHere'),
        icon: 'radio',
        onSelect: () => h.engine.triggerPing(event.worldPoint.x, event.worldPoint.y, 'pulse'),
      },
      {
        id: 'ctx-fit',
        label: t('game.context.fitScene'),
        icon: 'maximize-2',
        onSelect: () => h.engine.fitToScene(),
      },
    );

    if (h.isGm) {
      entries.push(
        { separator: true },
        {
          id: 'ctx-undo',
          label: t('game.context.undo'),
          icon: 'undo-2',
          kbd: 'Ctrl+Z',
          disabled: !h.canUndo,
          onSelect: () => h.onUndo(),
        },
        {
          id: 'ctx-redo',
          label: t('game.context.redo'),
          icon: 'redo-2',
          kbd: 'Ctrl+Y',
          disabled: !h.canRedo,
          onSelect: () => h.onRedo(),
        },
      );
    }

    return entries;
  }

  const entries: MenuEntry[] = [];

  if (h.isGm || ref.kind === 'drawing') {
    entries.push({
      id: 'ctx-configure',
      label: t('game.context.configure'),
      icon: 'settings',
      onSelect: () => h.onConfigureObject(ref),
    });
  }

  if (ref.kind === 'token') {
    const tokDoc = h.engine.tokens.getToken(ref.id);
    if (tokDoc?.actorId && (h.onOpenTokenSheet || h.onOpenActorSheet)) {
      const linkedActorId = tokDoc.actorId;
      entries.unshift({
        id: 'ctx-open-sheet',
        label: t('sheets.openSheet'),
        icon: 'user',
        onSelect: () => {
          if (h.onOpenTokenSheet) h.onOpenTokenSheet(ref.id);
          else h.onOpenActorSheet?.(linkedActorId);
        },
      });
    }
    entries.push(
      {
        id: 'ctx-focus',
        label: t('game.context.focus'),
        icon: 'locate',
        onSelect: () => h.engine.flyToToken(ref.id),
      },
      {
        id: 'ctx-target',
        label: t('game.context.toggleTarget'),
        icon: 'target',
        onSelect: () => {
          h.engine.selectObject(ref);
          h.engine.toggleTargetSelected();
        },
      },
    );
    if (h.isGm) {
      entries.push({
        id: 'ctx-hidden',
        label: t('game.context.toggleHidden'),
        icon: 'eye-off',
        onSelect: () => {
          h.engine.toggleTokenHidden(ref.id);
          h.onMutated('toggle:tokenHidden');
        },
      });
    }
  } else if (ref.kind === 'wall' && h.isGm) {
    const wall = h.engine.getWalls().find((w) => w.id === ref.id);
    if (wall && wall.door !== 'none') {
      entries.push(
        {
          id: 'ctx-door-toggle',
          label: t('game.context.toggleDoor'),
          icon: 'door-open',
          onSelect: () => {
            void h.engine.toggleDoor(ref.id, false).then((changed) => {
              if (changed) h.onMutated('door:toggle');
            });
          },
        },
        {
          id: 'ctx-door-lock',
          label: t('game.context.toggleLock'),
          icon: 'lock',
          onSelect: () => {
            void h.engine.toggleDoor(ref.id, true).then((changed) => {
              if (changed) h.onMutated('door:lock');
            });
          },
        },
      );
    }
    entries.push({
      id: 'ctx-wall-split',
      label: t('game.context.splitWall'),
      icon: 'scissors',
      onSelect: () => {
        if (h.engine.splitWallAt(ref.id, event.worldPoint)) {
          h.onMutated('split:wall');
        }
      },
    });
  } else if (ref.kind === 'light' && h.isGm) {
    const lt = h.engine.getLights().find((l) => l.id === ref.id);
    entries.push({
      id: 'ctx-light-hide',
      label: t('game.context.toggleHidden'),
      icon: 'eye-off',
      onSelect: () => {
        if (lt) {
          h.engine.updateLight(ref.id, { hidden: !lt.hidden });
          h.onMutated('toggle:lightHidden');
        }
      },
    });
  } else if (ref.kind === 'sound' && h.isGm) {
    const snd = h.engine.getSounds().find((s) => s.id === ref.id);
    entries.push(
      {
        id: 'ctx-snd-preview',
        label: t('game.context.previewSound'),
        icon: 'play',
        onSelect: () => h.onPreviewSound(ref.id),
      },
      {
        id: 'ctx-snd-hide',
        label: t('game.context.toggleHidden'),
        icon: 'volume-x',
        onSelect: () => {
          if (snd) {
            h.engine.updateSound(ref.id, { hidden: !snd.hidden });
            h.onMutated('toggle:soundHidden');
          }
        },
      },
    );
  } else if (ref.kind === 'tile' && h.isGm) {
    const tl = h.engine.getTiles().find((item) => item.id === ref.id);
    entries.push({
      id: 'ctx-tile-hide',
      label: t('game.context.toggleHidden'),
      icon: 'eye-off',
      onSelect: () => {
        if (tl) {
          h.engine.updateTile(ref.id, { hidden: !tl.hidden });
          h.onMutated('toggle:tileHidden');
        }
      },
    });
  } else if (ref.kind === 'note' && h.isGm) {
    const nt = h.engine.getNotes().find((item) => item.id === ref.id);
    entries.push({
      id: 'ctx-note-hide',
      label: t('game.context.toggleHidden'),
      icon: 'eye-off',
      onSelect: () => {
        if (nt) {
          h.engine.updateNote(ref.id, { hidden: !nt.hidden });
          h.onMutated('toggle:noteHidden');
        }
      },
    });
  } else if (ref.kind === 'drawing' && h.isGm) {
    const drw = h.engine.getDrawings().find((item) => item.id === ref.id);
    entries.push({
      id: 'ctx-drw-hide',
      label: t('game.context.toggleHidden'),
      icon: 'eye-off',
      onSelect: () => {
        if (drw) {
          h.engine.updateDrawing(ref.id, { hidden: !drw.hidden });
          h.onMutated('toggle:drawingHidden');
        }
      },
    });
  }

  if (h.isGm || ref.kind === 'drawing') {
    entries.push(
      { separator: true },
      {
        id: 'ctx-duplicate',
        label: t('game.context.duplicate'),
        icon: 'copy',
        onSelect: () => h.onDuplicateObject(ref),
      },
      {
        id: 'ctx-delete',
        label: t('game.context.delete'),
        icon: 'trash-2',
        danger: true,
        onSelect: () => h.onDeleteObject(ref),
      },
    );
  }

  return entries;
}
