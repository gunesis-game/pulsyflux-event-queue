import { Validator, type OutputUnit, type Schema, type SchemaDraft } from "@cfworker/json-schema";

/**
 * JSON Schema validators kept in memory, keyed by schema hash. Memory belongs to
 * one short-lived Worker copy, so a schema may be missing and must be registered
 * again from the publisher.
 */
export class SchemaRegistry {
  readonly #validators = new Map<string, Validator>();
  readonly #draft: SchemaDraft;

  constructor(draft: SchemaDraft) {
    this.#draft = draft;
  }

  has(hash: string): boolean {
    return this.#validators.has(hash);
  }

  /** Loads a schema; returns why it can't be used, or null when it is registered. */
  register(hash: string, schema: unknown): string | null {
    if (this.#validators.has(hash)) return null;
    if (!schema || typeof schema !== "object" || Array.isArray(schema)) return "schema must be a JSON object";
    try {
      const validator = new Validator(schema as Schema, this.#draft, false);
      validator.validate(null); // surfaces schemas the validator cannot load
      this.#validators.set(hash, validator);
      return null;
    } catch (err) {
      return `schema could not be loaded: ${(err as Error).message}`;
    }
  }

  /** Validation errors for `data`; empty when valid. The schema must be registered. */
  validate(hash: string, data: unknown): OutputUnit[] {
    const validator = this.#validators.get(hash);
    if (!validator) throw new Error(`schema ${hash} is not registered`);
    const result = validator.validate(data);
    return result.valid ? [] : result.errors;
  }
}
