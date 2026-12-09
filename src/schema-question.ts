/**
 * One schema question the Notifier sent to its subscribers' sockets. It settles
 * with the first schema a socket answers, or with null once every socket answered
 * without one or the time is up.
 */
export class SchemaQuestion {
  readonly #answer: Promise<unknown>;
  #resolve: (schema: unknown) => void = () => {};
  #waiting: number;
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** @param waiting how many sockets were asked */
  constructor(waiting: number, timeoutMs: number) {
    this.#waiting = waiting;
    this.#answer = new Promise((resolve) => {
      this.#resolve = resolve;
    });
    if (waiting <= 0) this.#settle(null);
    else this.#timer = setTimeout(() => this.#settle(null), timeoutMs);
  }

  answer(): Promise<unknown> {
    return this.#answer;
  }

  /** One socket's answer; null or undefined means it doesn't hold the schema. */
  hear(schema: unknown): void {
    if (schema !== null && schema !== undefined) return this.#settle(schema);
    if (--this.#waiting <= 0) this.#settle(null);
  }

  #settle(schema: unknown): void {
    clearTimeout(this.#timer);
    this.#resolve(schema);
  }
}
