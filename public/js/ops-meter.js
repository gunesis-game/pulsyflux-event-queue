/**
 * Estimates the Queue operations this browser causes, for the dashboard's quota
 * gauge. It can't see the account's real usage; it counts what it drives:
 * a publish is 1 write, a delivered event 1 read + 1 delete (the ack), and an
 * empty pull (each `: empty`) 1 read. A `: ping` heartbeat costs nothing. Today's count is kept per UTC day in storage.
 *
 * Dispatches "change" after each record.
 */
export class OpsMeter extends EventTarget {
  #storage;
  #now;
  #prefix;
  #recent = []; // [time ms, ops]
  #windowMs = 60_000;

  /**
   * @param {Storage} storage
   * @param {() => number} now like Date.now
   */
  constructor(storage, now, prefix) {
    super();
    this.#storage = storage;
    this.#now = now;
    this.#prefix = prefix;
  }

  record(ops) {
    const key = this.#key();
    this.#storage.setItem(key, String(this.today() + ops));
    this.#recent.push([this.#now(), ops]);
    this.dispatchEvent(new Event("change"));
  }

  /** Operations recorded today (UTC). */
  today() {
    return Number(this.#storage.getItem(this.#key()) ?? 0);
  }

  /** Operations per day at the pace of the last minute. */
  pacePerDay() {
    const since = this.#now() - this.#windowMs;
    this.#recent = this.#recent.filter(([t]) => t > since);
    const ops = this.#recent.reduce((sum, [, n]) => sum + n, 0);
    return Math.round((ops * 86_400_000) / this.#windowMs);
  }

  #key() {
    return `${this.#prefix}${new Date(this.#now()).toISOString().slice(0, 10)}`;
  }
}
