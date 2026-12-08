/** Stands in for ChannelNotifier: keeps listeners in memory and records calls. */
export class FakeChannelNotifier {
  readonly listeners = new Map<string, () => void>();
  readonly calls: { method: string; args: unknown[] }[] = [];
  failRing = false;
  /** What fetchSchema does: by default no other Worker copy holds the schema. */
  onFetchSchema: () => boolean = () => false;

  async listen(channelId: string, listenerId: string, callback: () => void): Promise<void> {
    this.#record("listen", channelId, listenerId);
    this.listeners.set(listenerId, callback);
  }

  async leave(channelId: string, listenerId: string): Promise<void> {
    this.#record("leave", channelId, listenerId);
    this.listeners.delete(listenerId);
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
    for (const callback of this.listeners.values()) callback();
    return this.listeners.size;
  }

  callsTo(method: string): unknown[][] {
    return this.calls.filter((c) => c.method === method).map((c) => c.args);
  }

  #record(method: string, ...args: unknown[]): void {
    this.calls.push({ method, args });
  }
}
