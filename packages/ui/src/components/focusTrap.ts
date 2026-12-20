const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

export function focusableIn(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.closest('[inert]') && el.getClientRects().length > 0,
  );
}

/** Keeps Tab inside `root` (modal dialogs). Returns true when the event was handled. */
export function trapTab(ev: KeyboardEvent, root: HTMLElement): boolean {
  if (ev.key !== 'Tab') return false;
  const items = focusableIn(root);
  if (!items.length) {
    ev.preventDefault();
    root.focus();
    return true;
  }
  const first = items[0]!;
  const last = items[items.length - 1]!;
  const current = document.activeElement;
  if (ev.shiftKey && (current === first || current === root)) {
    ev.preventDefault();
    last.focus();
    return true;
  }
  if (!ev.shiftKey && current === last) {
    ev.preventDefault();
    first.focus();
    return true;
  }
  return false;
}
