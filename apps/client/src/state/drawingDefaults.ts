import type { DrawingStyle } from '@delve/engine';

/** How new drawings look: everybody has their own, kept on their device (Foundry "Default Drawing Config"). */
const storageKey = (userId: string): string => `delve.canvas.drawingStyle.${userId}`;

/** Foundry draws in the colour of the person, without a fill. */
export const defaultDrawingStyle = (userColor: string): DrawingStyle => ({
  strokeColor: userColor,
  strokeWidth: 8,
  strokeAlpha: 1,
  fillType: 'none',
  fillColor: userColor,
  fillAlpha: 0.5,
  fontFamily: '',
  fontSize: 48,
  textColor: '#ffffff',
  textAlpha: 1,
  bezierFactor: 1,
  texture: null,
});

export function loadDrawingStyle(userId: string, userColor: string): DrawingStyle {
  const style = defaultDrawingStyle(userColor);
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(userId)) ?? '{}') as Record<
      string,
      unknown
    >;
    const known = Object.entries(style).filter(([key, value]) =>
      key === 'texture' ? typeof saved[key] === 'string' : typeof saved[key] === typeof value,
    );
    return { ...style, ...Object.fromEntries(known.map(([key]) => [key, saved[key]])) };
  } catch {
    return style;
  }
}

export function saveDrawingStyle(userId: string, style: DrawingStyle | null): void {
  try {
    if (style) localStorage.setItem(storageKey(userId), JSON.stringify(style));
    else localStorage.removeItem(storageKey(userId));
  } catch {
    // Without storage the choice lasts until the page is closed
  }
}
