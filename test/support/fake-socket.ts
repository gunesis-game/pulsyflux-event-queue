/** Stands in for the Worker's end of a WebSocket to the Notifier. */
export class FakeSocket {
  readonly sent: string[] = [];
  accepted = false;
  closed: { code: number; reason: string } | null = null;
  failSend = false;
  readonly #listeners = new Map<string, ((e: { data?: unknown }) => void)[]>();

  accept(): void {
    this.accepted = true;
  }

  send(text: string): void {
    if (this.failSend) throw new TypeError("socket closed");
    this.sent.push(text);
  }

  close(code: number, reason: string): void {
    this.closed = { code, reason };
  }

  addEventListener(type: string, listener: (e: { data?: unknown }) => void): void {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener]);
  }

  /** The Notifier sends `data` down the socket. */
  receive(data: unknown): void {
    for (const listener of this.#listeners.get("message") ?? []) listener({ data });
  }

  /** The Notifier's end closes. */
  drop(): void {
    for (const listener of this.#listeners.get("close") ?? []) listener({});
  }
}
