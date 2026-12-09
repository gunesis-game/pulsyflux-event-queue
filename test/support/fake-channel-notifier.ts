import { FakeSocket } from "./fake-socket.ts";

/** Stands in for ChannelNotifier: keeps listeners in memory and records calls. */
export class FakeChannelNotifier {
  /** Open listeners: socket → [doorbell, onClosed]. */
  readonly listeners = new Map<FakeSocket, [() => void, () => void]>();
  readonly calls: { method: string; args: unknown[] }[] = [];
  failRing = false;
  /** What fetchSchema does: by default no other Worker copy holds the schema. */
  onFetchSchema: () => boolean = () => false;

  async listen(channelId: string, doorbell: () => void, onClosed: () => void): Promise<FakeSocket> {
    const socket = new FakeSocket();
    this.#record("listen", channelId, socket);
    this.listeners.set(socket, [doorbell, onClosed]);
    return socket;
  }

  leave(socket: FakeSocket): void {
    this.#record("leave", socket);
    this.listeners.delete(socket);
  }

  /** Every listener's Notifier socket closes. */
  dropAll(): void {
    for (const [, onClosed] of [...this.listeners.values()]) onClosed();
  }

  async fetchSchema(channelId: string): Promise<boolean> {
    this.#record("fetchSchema", channelId);
    return this.onFetchSchema();
  }

  async offerSchema(channelId: string, holdMs: number): Promise<void> {
    this.#record("offerSchema", channelId, holdMs);
  }

  async ring(channelId: string): Promise<number> {
    this.#record("ring", channelId);
    if (this.failRing) throw new Error("notifier unavailable");
    for (const [doorbell] of this.listeners.values()) doorbell();
    return this.listeners.size;
  }

  callsTo(method: string): unknown[][] {
    return this.calls.filter((c) => c.method === method).map((c) => c.args);
  }

  #record(method: string, ...args: unknown[]): void {
    this.calls.push({ method, args });
  }
}
