import { FakeSocket } from "./fake-socket.ts";

/**
 * Stands in for the NOTIFIER Durable Object namespace. `get()` returns this object
 * as the stub, so the Notifier's RPC methods and socket requests are recorded here
 * with the id used.
 */
export class FakeNotifierNamespace {
  readonly calls: { id: string; method: string; args: unknown[] }[] = [];
  readonly sockets: FakeSocket[] = [];
  listeners = 2;
  /** What another Worker copy's schema cache answers. */
  schemaAnswer: unknown = null;
  /** Whether the Notifier accepts a socket. */
  acceptSockets = true;
  #id = "";

  idFromName(name: string): string {
    return `id:${name}`;
  }

  get(id: string): this {
    this.#id = id;
    return this;
  }

  async fetch(url: string, init: { headers: Record<string, string> }): Promise<{ status: number; webSocket: FakeSocket | null }> {
    this.#record("fetch", url, init.headers);
    if (!this.acceptSockets) return { status: 426, webSocket: null };
    const socket = new FakeSocket();
    this.sockets.push(socket);
    return { status: 101, webSocket: socket };
  }

  async thisIsWhereIAm(id: string, schemaSource: () => unknown): Promise<void> {
    this.#record("thisIsWhereIAm", id, schemaSource);
  }

  async askForSchema(): Promise<unknown> {
    this.#record("askForSchema");
    return this.schemaAnswer;
  }

  async iAmGone(id: string): Promise<void> {
    this.#record("iAmGone", id);
  }

  async notify(): Promise<number> {
    this.#record("notify");
    return this.listeners;
  }

  #record(method: string, ...args: unknown[]): void {
    this.calls.push({ id: this.#id, method, args });
  }
}
