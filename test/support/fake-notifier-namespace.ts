/**
 * Stands in for the NOTIFIER Durable Object namespace. `get()` returns this object
 * as the stub, so the Notifier's RPC methods are recorded here with the id used.
 */
export class FakeNotifierNamespace {
  readonly calls: { id: string; method: string; args: unknown[] }[] = [];
  listeners = 2;
  /** What another Worker copy's schema reference answers. */
  schemaAnswer: unknown = null;
  #id = "";

  idFromName(name: string): string {
    return `id:${name}`;
  }

  get(id: string): this {
    this.#id = id;
    return this;
  }

  async thisIsWhereIAm(
    listenerId: string, doorbell: (() => void) | null, schemaSource: () => unknown, needSchema: boolean,
  ): Promise<unknown> {
    this.#record("thisIsWhereIAm", listenerId, doorbell, schemaSource, needSchema);
    return needSchema ? this.schemaAnswer : null;
  }

  async askForSchema(): Promise<unknown> {
    this.#record("askForSchema");
    return this.schemaAnswer;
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
