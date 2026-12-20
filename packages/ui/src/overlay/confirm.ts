import { shallowReactive } from 'vue';

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Destructive confirmation (delete a world): red button, focus starts on "Cancel". */
  danger?: boolean;
}

export const confirmState = shallowReactive<{
  open: boolean;
  options: ConfirmOptions;
  resolve: ((ok: boolean) => void) | null;
}>({ open: false, options: { title: '' }, resolve: null });

/** Promise-based confirmation dialog: `if (await confirmDialog({...})) remove()`. */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  confirmState.resolve?.(false);
  return new Promise((resolve) => {
    confirmState.options = options;
    confirmState.resolve = resolve;
    confirmState.open = true;
  });
}

export function settleConfirm(ok: boolean): void {
  const resolve = confirmState.resolve;
  confirmState.resolve = null;
  confirmState.open = false;
  resolve?.(ok);
}
