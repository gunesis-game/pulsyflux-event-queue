import { ChannelId } from "./channel-id.ts";

/** Creates, parses and recognises channel ids and their queue names. */
export class ChannelIdParser {
  readonly #namePattern: RegExp;
  readonly #idPattern: RegExp;
  readonly #queuePrefix: string;

  /**
   * @param queuePrefix  prefix of every channel queue's name
   * @param hashLength   hex characters in a schema hash
   * @param maxNameLength longest channel name; keep `prefix + name + 1 + hashLength` ≤ 63 (queue name limit)
   */
  constructor(queuePrefix: string, hashLength: number, maxNameLength: number) {
    const name = `[a-z0-9](?:[a-z0-9-]{0,${maxNameLength - 2}}[a-z0-9])?`;
    this.#namePattern = new RegExp(`^${name}$`);
    this.#idPattern = new RegExp(`^(${name})-([a-f0-9]{${hashLength}})$`);
    this.#queuePrefix = queuePrefix;
  }

  create(name: string, schemaHash: string): ChannelId {
    return new ChannelId(name, schemaHash, this.#queuePrefix);
  }

  /** Parses `<name>-<hash>`; null if it isn't one. */
  parse(value: unknown): ChannelId | null {
    const m = typeof value === "string" ? this.#idPattern.exec(value) : null;
    return m ? this.create(m[1], m[2]) : null;
  }

  /** The channel a queue belongs to; null for queues that aren't channels. */
  fromQueueName(queueName: string): ChannelId | null {
    return queueName.startsWith(this.#queuePrefix) ? this.parse(queueName.slice(this.#queuePrefix.length)) : null;
  }

  isValidName(name: unknown): name is string {
    return typeof name === "string" && this.#namePattern.test(name);
  }
}
