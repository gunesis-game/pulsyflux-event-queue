/**
 * Remembers in this browser (localStorage) the schema of each channel it created or
 * was given, so publishing can answer the service's 428 "schema required".
 */
export class SchemaStore {
  #storage;
  #key;

  /** @param {Storage} storage */
  constructor(storage, key) {
    this.#storage = storage;
    this.#key = key;
  }

  get(channelId) {
    return this.#all()[channelId];
  }

  has(channelId) {
    return channelId in this.#all();
  }

  set(channelId, schema) {
    this.#storage.setItem(this.#key, JSON.stringify({ ...this.#all(), [channelId]: schema }));
  }

  #all() {
    try {
      return JSON.parse(this.#storage.getItem(this.#key) ?? "{}");
    } catch {
      return {};
    }
  }
}
