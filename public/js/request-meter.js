/**
 * Estimates the Durable Object requests this browser causes, for the dashboard's
 * quota gauge. It can't see the account's real usage; it counts what it drives:
 * a publish is 1 request to the channel's hub and each subscriber stream opened is 1
 * more. Events arriving at subscribers and `: ping` heartbeats cost nothing. Today's
 * count is kept per UTC day in storage.
 *
 * Dispatches "change" after each record.
 */
export class RequestMeter extends EventTarget {
  #storage;
  #now;
  #prefix;
  #recent = []; // [time ms, requests]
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

  record(requests) {
    const key = this.#key();
    this.#storage.setItem(key, String(this.today() + requests));
    this.#recent.push([this.#now(), requests]);
    this.dispatchEvent(new Event("change"));
  }

  /** Requests recorded today (UTC). */
  today() {
    return Number(this.#storage.getItem(this.#key()) ?? 0);
  }

  /** Requests per day at the pace of the last minute. */
  pacePerDay() {
    const since = this.#now() - this.#windowMs;
    this.#recent = this.#recent.filter(([t]) => t > since);
    const requests = this.#recent.reduce((sum, [, n]) => sum + n, 0);
    return Math.round((requests * 86_400_000) / this.#windowMs);
  }

  #key() {
    return `${this.#prefix}${new Date(this.#now()).toISOString().slice(0, 10)}`;
  }
}
