/**
 * The subscribers waiting on one channel, by listener id. Each entry is a callback
 * that rings one subscriber's doorbell. It lives in the Notifier's memory only.
 */
export class ListenerList {
  readonly #callbacks = new Map<string, () => unknown>();

  get size(): number {
    return this.#callbacks.size;
  }

  add(id: string, callback: () => unknown): void {
    this.remove(id);
    this.#callbacks.set(id, callback);
  }

  /** Forgets a listener and releases its callback. */
  remove(id: string): void {
    const callback = this.#callbacks.get(id);
    if (!callback) return;
    this.#callbacks.delete(id);
    try {
      (callback as Partial<Disposable>)[Symbol.dispose]?.();
    } catch {
      // already released
    }
  }

  /**
   * Calls every callback without waiting for it. A callback that fails belongs to a
   * subscriber that is gone, so it is removed. Returns how many were called.
   */
  notifyAll(): number {
    for (const [id, callback] of this.#callbacks) {
      Promise.resolve()
        .then(() => callback())
        .catch(() => {
          if (this.#callbacks.get(id) === callback) this.remove(id);
        });
    }
    return this.#callbacks.size;
  }
}
