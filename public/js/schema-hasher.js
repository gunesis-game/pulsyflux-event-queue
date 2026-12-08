/**
 * The service's schema hash, in the browser: SHA-256 over the schema's JSON with
 * object keys sorted at every level. Must match src/schema-hasher.ts exactly; a unit
 * test checks that both give the same hash.
 */
export class SchemaHasher {
  #length;
  #subtle;

  /**
   * @param {number} length hex characters kept from the digest
   * @param {SubtleCrypto} subtle
   */
  constructor(length, subtle) {
    this.#length = length;
    this.#subtle = subtle;
  }

  async hash(schema) {
    const bytes = new TextEncoder().encode(this.canonicalJson(schema));
    const digest = new Uint8Array(await this.#subtle.digest("SHA-256", bytes));
    return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, this.#length);
  }

  canonicalJson(value) {
    if (Array.isArray(value)) return `[${value.map((v) => this.canonicalJson(v)).join(",")}]`;
    if (value && typeof value === "object") {
      const members = Object.keys(value)
        .sort()
        .map((k) => `${JSON.stringify(k)}:${this.canonicalJson(value[k])}`);
      return `{${members.join(",")}}`;
    }
    return JSON.stringify(value);
  }
}
