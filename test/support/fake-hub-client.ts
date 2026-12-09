import { FakeSocket } from "./fake-socket.ts";

/** Stands in for HubClient: keeps subscribers in memory, passes publishes to them and records calls. */
export class FakeHubClient {
  /** Joined subscribers: socket → [onEvent, onClosed]. */
  readonly subscribers = new Map<FakeSocket, [(id: string, event: string) => void, () => void]>();
  readonly calls: { method: string; args: unknown[] }[] = [];
  failPublish = false;
  /** What fetchSchema does: by default no other Worker copy holds the schema. */
  onFetchSchema: () => boolean = () => false;

  async join(channelId: string, onEvent: (id: string, event: string) => void, onClosed: () => void): Promise<FakeSocket> {
    const socket = new FakeSocket();
    this.#record("join", channelId, socket);
    this.subscribers.set(socket, [onEvent, onClosed]);
    return socket;
  }

  leave(socket: FakeSocket): void {
    this.#record("leave", socket);
    this.subscribers.delete(socket);
  }

  /** Every subscriber's hub socket closes. */
  dropAll(): void {
    for (const [, onClosed] of [...this.subscribers.values()]) onClosed();
  }

  async publish(channelId: string, id: string, event: string): Promise<number> {
    this.#record("publish", channelId, id, event);
    if (this.failPublish) throw new Error("hub unavailable");
    for (const [onEvent] of this.subscribers.values()) onEvent(id, event);
    return this.subscribers.size;
  }

  async fetchSchema(channelId: string): Promise<boolean> {
    this.#record("fetchSchema", channelId);
    return this.onFetchSchema();
  }

  async offerSchema(channelId: string, holdMs: number): Promise<void> {
    this.#record("offerSchema", channelId, holdMs);
  }

  callsTo(method: string): unknown[][] {
    return this.calls.filter((c) => c.method === method).map((c) => c.args);
  }

  #record(method: string, ...args: unknown[]): void {
    this.calls.push({ method, args });
  }
}
