import { ChannelId } from "./channel-id.ts";

/**
 * Creates and parses channel ids. Ids and names arriving in requests have been checked
 * against the spec's patterns already; parsing splits an id into its name and hash.
 */
export class ChannelIdParser {
  readonly #idPattern: RegExp;

  /**
   * @param hashLength    hex characters in a schema hash
   * @param maxNameLength longest channel name
   */
  constructor(hashLength: number, maxNameLength: number) {
    const name = `[a-z0-9](?:[a-z0-9-]{0,${maxNameLength - 2}}[a-z0-9])?`;
    this.#idPattern = new RegExp(`^(${name})-([a-f0-9]{${hashLength}})$`);
  }

  create(name: string, schemaHash: string): ChannelId {
    return new ChannelId(name, schemaHash);
  }

  /** Parses `<name>-<hash>`; null if it isn't one. */
  parse(value: unknown): ChannelId | null {
    const m = typeof value === "string" ? this.#idPattern.exec(value) : null;
    return m ? this.create(m[1], m[2]) : null;
  }
}
