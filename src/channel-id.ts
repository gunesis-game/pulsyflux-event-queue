/**
 * Identifies a channel: `<name>-<schema hash>`. The id carries the channel's schema
 * hash, so a schema can always be checked against it. It also names the channel's
 * hub. Create instances with ChannelIdParser.
 */
export class ChannelId {
  readonly name: string;
  readonly schemaHash: string;

  constructor(name: string, schemaHash: string) {
    this.name = name;
    this.schemaHash = schemaHash;
  }

  toString(): string {
    return `${this.name}-${this.schemaHash}`;
  }
}
