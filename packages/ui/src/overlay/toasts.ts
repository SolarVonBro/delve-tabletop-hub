import { shallowReactive } from 'vue';

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

export interface ToastInput {
  tone?: Exclude<Tone, 'neutral' | 'accent'>;
  title: string;
  message?: string;
  /** ms; 0 keeps it until closed. Errors default to 8 s, the rest to 5 s. */
  timeout?: number;
  action?: { label: string; onSelect: () => void };
}

export interface Toast extends Required<Pick<ToastInput, 'title'>> {
  id: number;
  tone: NonNullable<ToastInput['tone']>;
  message: string;
  timeout: number;
  action?: ToastInput['action'];
}

export const MAX_TOASTS = 4;

export const toastState = shallowReactive<{ items: Toast[] }>({ items: [] });

let seq = 0;
const timers = new Map<number, ReturnType<typeof setTimeout>>();

export function pushToast(input: ToastInput): number {
  const tone = input.tone ?? 'info';
  const toast: Toast = {
    id: ++seq,
    tone,
    title: input.title,
    message: input.message ?? '',
    timeout: input.timeout ?? (tone === 'danger' ? 8000 : 5000),
    action: input.action,
  };
  const items = [...toastState.items, toast];
  while (items.length > MAX_TOASTS) {
    const dropped = items.shift()!;
    clearTimer(dropped.id);
  }
  toastState.items = items;
  armToast(toast.id);
  return toast.id;
}

export function dismissToast(id: number): void {
  clearTimer(id);
  toastState.items = toastState.items.filter((t) => t.id !== id);
}

/** Restarts the auto-close timer (after the pointer leaves the toast). */
export function armToast(id: number): void {
  const toast = toastState.items.find((t) => t.id === id);
  if (!toast || toast.timeout <= 0) return;
  clearTimer(id);
  timers.set(
    id,
    setTimeout(() => dismissToast(id), toast.timeout),
  );
}

/** Holds the toast while the pointer is over it. */
export function holdToast(id: number): void {
  clearTimer(id);
}

function clearTimer(id: number): void {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.delete(id);
}
