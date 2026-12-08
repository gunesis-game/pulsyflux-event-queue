/**
 * Gives a JSON Schema a stable identity: SHA-256 over its JSON with object keys
 * sorted at every level, so key order never changes the hash.
 */
export class SchemaHasher {
  readonly #length: number;

  /** @param length hex characters kept from the digest */
  constructor(length: number) {
    this.#length = length;
  }

  async hash(schema: unknown): Promise<string> {
    const bytes = new TextEncoder().encode(this.canonicalJson(schema));
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, this.#length);
  }

  canonicalJson(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map((v) => this.canonicalJson(v)).join(",")}]`;
    if (value && typeof value === "object") {
      const obj = value as Record<string, unknown>;
      const members = Object.keys(obj)
        .sort()
        .map((k) => `${JSON.stringify(k)}:${this.canonicalJson(obj[k])}`);
      return `{${members.join(",")}}`;
    }
    return JSON.stringify(value);
  }
}
