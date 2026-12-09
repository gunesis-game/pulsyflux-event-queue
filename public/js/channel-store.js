/**
 * The channels this browser knows, kept in localStorage: those it created and those
 * it opened by link, each with its schema when known. The service stores nothing and
 * can't list channels, so this is the dashboard's channel list. The schema lets the
 * dashboard create the channel again after the service's 428 "schema required" and
 * lets the publisher make samples.
 */
export class ChannelStore {
  #storage;
  #key;
  #hashLength;

  /**
   * @param {Storage} storage
   * @param {string} key
   * @param {number} hashLength hex characters at the end of a channel id
   */
  constructor(storage, key, hashLength) {
    this.#storage = storage;
    this.#key = key;
    this.#hashLength = hashLength;
  }

  /** @returns {{ channel_id: string, name: string, schema_hash: string }[]} */
  channels() {
    return Object.keys(this.#all()).sort().map((id) => ({
      channel_id: id,
      name: id.slice(0, -this.#hashLength - 1),
      schema_hash: id.slice(-this.#hashLength),
    }));
  }

  /** The channel's schema, or undefined when this browser doesn't know it. */
  get(channelId) {
    return this.#all()[channelId] ?? undefined;
  }

  /** Whether this browser knows the channel's schema. */
  has(channelId) {
    return this.get(channelId) !== undefined;
  }

  set(channelId, schema) {
    this.#save({ ...this.#all(), [channelId]: schema });
  }

  /** Remembers a channel opened by its id, without its schema. Ignores what isn't a channel id. */
  add(channelId) {
    const all = this.#all();
    if (channelId in all || !new RegExp(`^[a-z0-9-]+-[a-f0-9]{${this.#hashLength}}$`).test(channelId)) return;
    this.#save({ ...all, [channelId]: null });
  }

  #save(all) {
    this.#storage.setItem(this.#key, JSON.stringify(all));
  }

  #all() {
    try {
      return JSON.parse(this.#storage.getItem(this.#key) ?? "{}");
    } catch {
      return {};
    }
  }
}
