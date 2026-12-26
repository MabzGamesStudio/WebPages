/** Tiny typed event emitter for engine -> UI notifications (trigger log, animation ticks...). */
export type Listener<T> = (payload: T) => void;

export class Emitter<T> {
  private listeners = new Set<Listener<T>>();

  subscribe(listener: Listener<T>): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(payload: T): void {
    for (const listener of this.listeners) listener(payload);
  }

  clear(): void {
    this.listeners.clear();
  }
}
