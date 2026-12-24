/** Open dialogs, the topmost last: a key that reaches the page belongs to that one only. */
const openDialogs: symbol[] = [];

export function pushDialog(id: symbol): void {
  removeDialog(id);
  openDialogs.push(id);
}

export function removeDialog(id: symbol): void {
  const at = openDialogs.indexOf(id);
  if (at >= 0) openDialogs.splice(at, 1);
}

export function isTopDialog(id: symbol): boolean {
  return openDialogs.at(-1) === id;
}
