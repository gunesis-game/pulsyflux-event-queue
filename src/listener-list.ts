/**
 * Callbacks into Worker runs, by listener id, held in the Notifier's memory only.
 * The Notifier keeps two of these lists: doorbells that wake subscribers, and
 * references to Worker copies' schema caches. A callback works only while the
 * Worker run that left it is alive; one that fails belongs to a run that is gone,
 * so it is removed.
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

  /** Calls every callback without waiting for it. Returns how many were called. */
  notifyAll(): number {
    for (const [id, callback] of this.#callbacks) {
      Promise.resolve()
        .then(() => callback())
        .catch(() => this.#drop(id, callback));
    }
    return this.#callbacks.size;
  }

  /** Calls the callbacks one at a time until one answers; returns that answer, or null. */
  async firstAnswer(): Promise<unknown> {
    for (const [id, callback] of [...this.#callbacks]) {
      try {
        const answer = await callback();
        if (answer !== null && answer !== undefined) return answer;
      } catch {
        this.#drop(id, callback);
      }
    }
    return null;
  }

  #drop(id: string, callback: () => unknown): void {
    if (this.#callbacks.get(id) === callback) this.remove(id);
  }
}
