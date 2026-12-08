/**
 * Identifies a channel: `<name>-<schema hash>`. The channel's queue is named
 * `<queue prefix><channel id>`, so the queue itself records the channel and its
 * schema hash. Create instances with ChannelIdParser.
 */
export class ChannelId {
  readonly name: string;
  readonly schemaHash: string;
  readonly #queuePrefix: string;

  constructor(name: string, schemaHash: string, queuePrefix: string) {
    this.name = name;
    this.schemaHash = schemaHash;
    this.#queuePrefix = queuePrefix;
  }

  get queueName(): string {
    return `${this.#queuePrefix}${this}`;
  }

  toString(): string {
    return `${this.name}-${this.schemaHash}`;
  }
}
