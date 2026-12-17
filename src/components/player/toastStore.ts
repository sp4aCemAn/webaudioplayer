export type ToastKind = "info" | "error";

export interface Toast {
  id: number;
  text: string;
  kind: ToastKind;
}

const MAX_TOASTS = 5;
const TOAST_DURATION_MS = 4000;

const EMPTY: readonly Toast[] = [];

let toasts: readonly Toast[] = EMPTY;
let nextId = 1;
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function clearTimer(id: number): void {
  const timer = timers.get(id);
  if (timer !== undefined) {
    clearTimeout(timer);
    timers.delete(id);
  }
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Stable snapshot reference; changes only when the toast list changes. */
export function getToastsSnapshot(): readonly Toast[] {
  return toasts;
}

export function getToastsServerSnapshot(): readonly Toast[] {
  return EMPTY;
}

export function dismissToast(id: number): void {
  clearTimer(id);
  if (!toasts.some((toast) => toast.id === id)) return;
  toasts = toasts.filter((toast) => toast.id !== id);
  emit();
}

export function pushToast(text: string, kind: ToastKind = "info"): number {
  const message = text.trim();
  if (!message) return -1;

  const id = nextId++;
  const previous = toasts;
  let next = [...previous, { id, text: message, kind }];
  if (next.length > MAX_TOASTS) {
    const overflow = next.slice(0, next.length - MAX_TOASTS);
    for (const dropped of overflow) {
      clearTimer(dropped.id);
    }
    next = next.slice(-MAX_TOASTS);
  }
  toasts = next;
  emit();

  if (typeof window !== "undefined") {
    const timer = setTimeout(() => {
      timers.delete(id);
      dismissToast(id);
    }, TOAST_DURATION_MS);
    timers.set(id, timer);
  }

  return id;
}
