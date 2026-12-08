/**
 * Stands in for the NOTIFIER Durable Object namespace. `get()` returns this object
 * as the stub, so the Notifier's RPC methods are recorded here with the id used.
 */
export class FakeNotifierNamespace {
  readonly calls: { id: string; method: string; args: unknown[] }[] = [];
  listeners = 2;
  #id = "";

  idFromName(name: string): string {
    return `id:${name}`;
  }

  get(id: string): this {
    this.#id = id;
    return this;
  }

  async thisIsWhereIAm(listenerId: string, callback: () => void): Promise<void> {
    this.#record("thisIsWhereIAm", listenerId, callback);
  }

  async iAmGone(listenerId: string): Promise<void> {
    this.#record("iAmGone", listenerId);
  }

  async notify(): Promise<number> {
    this.#record("notify");
    return this.listeners;
  }

  #record(method: string, ...args: unknown[]): void {
    this.calls.push({ id: this.#id, method, args });
  }
}
