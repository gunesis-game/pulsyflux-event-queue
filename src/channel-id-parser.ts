import { ChannelId } from "./channel-id.ts";

/** Creates and parses channel ids. */
export class ChannelIdParser {
  readonly #namePattern: RegExp;
  readonly #idPattern: RegExp;

  /**
   * @param hashLength    hex characters in a schema hash
   * @param maxNameLength longest channel name
   */
  constructor(hashLength: number, maxNameLength: number) {
    const name = `[a-z0-9](?:[a-z0-9-]{0,${maxNameLength - 2}}[a-z0-9])?`;
    this.#namePattern = new RegExp(`^${name}$`);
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

  isValidName(name: unknown): name is string {
    return typeof name === "string" && this.#namePattern.test(name);
  }
}
