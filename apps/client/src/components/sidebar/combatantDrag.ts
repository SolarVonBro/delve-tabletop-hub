import { ref } from 'vue';
import type { CombatRow } from '../../state/combatRows';
import type { SidebarCombatAction } from './combatActions';

/** Dragging a combatant to another place: `dropAt` says between which rows it would come. */
export function useCombatantDrag(
  rows: () => readonly CombatRow[],
  allowed: () => boolean,
  act: (action: SidebarCombatAction) => void,
) {
  const draggedId = ref<string | null>(null);
  const dropAt = ref<number | null>(null);

  function onDragEnd(): void {
    draggedId.value = null;
    dropAt.value = null;
  }

  return {
    draggedId,
    dropAt,
    onDragEnd,
    onDragStart(ev: DragEvent, row: CombatRow): void {
      if (!allowed() || !ev.dataTransfer) return;
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('application/x-delve-combatant', row.id);
      draggedId.value = row.id;
    },
    onDragOver(ev: DragEvent, index: number): void {
      if (!draggedId.value) return;
      ev.preventDefault();
      const { top, height } = (ev.currentTarget as HTMLElement).getBoundingClientRect();
      dropAt.value = ev.clientY < top + height / 2 ? index : index + 1;
    },
    onDrop(): void {
      const id = draggedId.value;
      const to = dropAt.value;
      onDragEnd();
      if (!id || to === null) return;
      const from = rows().findIndex((row) => row.id === id);
      act({ type: 'drop', id, toIndex: to > from ? to - 1 : to });
    },
  };
}
