import type { WallDocument } from '@delve/shared';

/** One leaf of a door as it is drawn right now. */
export interface DoorLeaf {
  /** Its centre. */
  x: number;
  y: number;
  rotation: number;
  /** Length along the wall. */
  width: number;
  scale: number;
  /** Which half of the picture it carries. */
  part: 'whole' | 'left' | 'right';
}

/** How much larger or smaller a door looks that went up into the ceiling or down into the floor. */
const LIFT = 0.1;

/** Whether the door has a picture that opens; a wall without a door never has one for the GM. */
export function hasDoorPicture({ animation }: WallDocument): boolean {
  return animation.type !== 'none' && Boolean(animation.texture);
}

/** Where the leaves of a door stand when it is open by `progress` (0 = closed, 1 = open). */
export function doorLeaves(wall: WallDocument, progress: number): DoorLeaf[] {
  const [x1, y1, x2, y2] = wall.c;
  const { type, double, direction, strength } = wall.animation;
  const length = Math.hypot(x2 - x1, y2 - y1);
  const heading = Math.atan2(y2 - y1, x2 - x1);
  const width = double ? length / 2 : length;
  const lift = type === 'ascend' ? LIFT : type === 'descend' ? -LIFT : 0;
  const parts = double ? (['left', 'right'] as const) : (['whole'] as const);

  return parts.map((part) => {
    // Two leaves open away from each other
    const side = part === 'right' ? -1 : 1;
    const turn =
      type === 'swing' || type === 'swivel'
        ? side * direction * strength * (Math.PI / 2) * progress
        : 0;
    const way = double ? -side : direction;
    const shift = type === 'slide' ? way * strength * width * progress : 0;
    // Along the wall, from its start
    const closedAt = part === 'right' ? length - width / 2 : width / 2;
    const hinge = type !== 'swing' ? closedAt : part === 'right' ? length : 0;
    const arm = closedAt - hinge;
    const along = hinge + arm * Math.cos(turn) + shift;
    const across = arm * Math.sin(turn);
    return {
      x: x1 + along * Math.cos(heading) - across * Math.sin(heading),
      y: y1 + along * Math.sin(heading) + across * Math.cos(heading),
      rotation: heading + turn,
      width,
      scale: 1 + lift * progress,
      part,
    };
  });
}
