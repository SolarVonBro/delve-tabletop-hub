import type { MenuEntry } from '@delve/ui';
import type { CombatRow } from '../../state/combatRows';
import type { SidebarCombatAction } from './combatActions';

/**
 * Right click on a combatant: the menu of Foundry's tracker for the GM, with "Delay" and "Join" of
 * `pf2e-hud`; a player has only those two, for the creatures they run.
 */
export function combatantMenu(
  row: CombatRow,
  index: number,
  rows: readonly CombatRow[],
  isGm: boolean,
  t: (key: string) => string,
  act: (action: SidebarCombatAction) => void,
): MenuEntry[] {
  const { id, initiative, delayed } = row;
  const entries: MenuEntry[] = [];
  if ((isGm || row.own) && initiative !== null) {
    entries.push(
      delayed
        ? {
            id: 'join',
            label: t('docs.combat.resume'),
            icon: 'play',
            onSelect: () => act({ type: 'act', id, act: 'join' }),
          }
        : {
            id: 'delay',
            label: t('docs.combat.delay'),
            icon: 'hourglass',
            onSelect: () => act({ type: 'act', id, act: 'delay' }),
          },
    );
  }
  if (!isGm) return entries;

  const move = (toIndex: number): (() => void) => () => act({ type: 'drop', id, toIndex });
  const rolled = rows.filter((other) => other.initiative !== null).length;
  if (initiative !== null) {
    entries.push(
      {
        id: 'up',
        label: t('docs.combat.moveUp'),
        icon: 'chevron-up',
        disabled: index === 0,
        onSelect: move(index - 1),
      },
      {
        id: 'down',
        label: t('docs.combat.moveDown'),
        icon: 'chevron-down',
        disabled: index >= rolled - 1,
        onSelect: move(index + 1),
      },
      { separator: true },
    );
  }
  entries.push({
    id: 'update',
    label: t('docs.combat.update'),
    icon: 'pencil',
    onSelect: () => act({ type: 'configure', id }),
  });
  if (initiative !== null) {
    entries.push(
      {
        id: 'clear',
        label: t('docs.combat.clearInitiative'),
        icon: 'undo-2',
        onSelect: () => act({ type: 'clear-initiative', id }),
      },
      {
        id: 'reroll',
        label: t('docs.combat.rerollInitiative'),
        icon: 'dices',
        onSelect: () => act({ type: 'roll', target: { id }, secret: false }),
      },
    );
  }
  entries.push({
    id: 'remove',
    label: t('docs.combat.remove'),
    icon: 'trash-2',
    danger: true,
    onSelect: () => act({ type: 'act', id, act: 'remove' }),
  });
  return entries;
}
