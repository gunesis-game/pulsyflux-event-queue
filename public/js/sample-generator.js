/**
 * Makes example data from a JSON Schema: `valid()` data that should pass it, and
 * `invalid()` data that breaks it in one named way, for showing the service's 422.
 * Handles the keywords the schema maker writes; anything else gets a best effort.
 */
export class SampleGenerator {
  #random;
  #uuid;
  #words = ["amber", "beacon", "cobalt", "delta", "ember", "fjord", "garnet", "harbor", "indigo", "juniper", "kestrel", "lumen", "meridian", "nova", "orbit", "pulsar", "quartz", "relay", "signal", "tundra"];

  /**
   * @param {() => number} random   like Math.random
   * @param {() => string} uuid     like crypto.randomUUID
   */
  constructor(random, uuid) {
    this.#random = random;
    this.#uuid = uuid;
  }

  valid(schema) {
    return this.#value(schema ?? {}, 0);
  }

  /** @returns {{ data: unknown, reason: string }} */
  invalid(schema) {
    const data = this.valid(schema);
    if (schema?.type === "object" && data && typeof data === "object") {
      const required = schema.required ?? [];
      if (required.length) {
        const name = this.#pick(required);
        delete data[name];
        return { data, reason: `missing required "${name}"` };
      }
      const names = Object.keys(schema.properties ?? {});
      if (names.length) {
        const name = this.#pick(names);
        data[name] = this.#wrongType(schema.properties[name]);
        return { data, reason: `"${name}" has the wrong type` };
      }
      if (schema.additionalProperties === false) {
        data.unexpected = true;
        return { data, reason: `extra property "unexpected"` };
      }
    }
    return { data: this.#wrongType(schema ?? {}), reason: "wrong type" };
  }

  #value(s, depth) {
    if ("const" in s) return s.const;
    if (Array.isArray(s.enum)) return this.#pick(s.enum);
    const type = Array.isArray(s.type) ? s.type[0] : s.type;
    switch (type) {
      case "object":
        return this.#object(s, depth);
      case "array":
        return this.#array(s, depth);
      case "string":
        return this.#string(s);
      case "integer":
        return Math.floor(this.#number(s, true));
      case "number":
        return this.#number(s, false);
      case "boolean":
        return this.#random() < 0.5;
      case "null":
        return null;
      default:
        return s.properties ? this.#object(s, depth) : this.#pick(this.#words);
    }
  }

  #object(s, depth) {
    const required = new Set(s.required ?? []);
    const out = {};
    for (const [name, sub] of Object.entries(s.properties ?? {})) {
      if (required.has(name) || (depth < 3 && this.#random() < 0.75)) out[name] = this.#value(sub, depth + 1);
    }
    return out;
  }

  #array(s, depth) {
    const min = s.minItems ?? 1;
    const max = Math.max(min, Math.min(s.maxItems ?? min + 2, min + 3));
    const count = min + Math.floor(this.#random() * (max - min + 1));
    return Array.from({ length: depth > 3 ? min : count }, () => this.#value(s.items ?? {}, depth + 1));
  }

  #string(s) {
    switch (s.format) {
      case "email":
        return `${this.#pick(this.#words)}${this.#int(1, 99)}@example.com`;
      case "uri":
      case "url":
        return `https://example.com/${this.#pick(this.#words)}`;
      case "date-time":
        return new Date(Date.UTC(2026, this.#int(0, 11), this.#int(1, 28), this.#int(0, 23), this.#int(0, 59))).toISOString();
      case "date":
        return `2026-${String(this.#int(1, 12)).padStart(2, "0")}-${String(this.#int(1, 28)).padStart(2, "0")}`;
      case "uuid":
        return this.#uuid();
    }
    if (s.pattern) return this.#matching(s);
    return this.#fit(this.#phrase(), s.minLength ?? 0, s.maxLength ?? 40);
  }

  /** A string for a pattern: tries likely shapes, then gives up with a readable placeholder. */
  #matching(s) {
    const re = new RegExp(s.pattern);
    const candidates = [
      `A-${this.#int(1000, 9999)}`,
      String(this.#int(1000, 9999)),
      this.#pick(this.#words),
      this.#pick(this.#words).toUpperCase(),
      `${this.#pick(this.#words)}-${this.#int(1, 99)}`,
      this.#uuid(),
    ];
    return candidates.find((c) => re.test(c)) ?? `matches ${s.pattern}`;
  }

  #phrase() {
    return `${this.#pick(this.#words)} ${this.#pick(this.#words)}`;
  }

  #fit(text, min, max) {
    let out = text;
    while (out.length < min) out += ` ${this.#pick(this.#words)}`;
    return out.slice(0, Math.max(min, Math.min(max, out.length)));
  }

  #number(s, integer) {
    const min = s.minimum ?? (s.maximum !== undefined ? s.maximum - 100 : 0);
    const max = s.maximum ?? min + 1000;
    if (integer) return this.#int(Math.ceil(min), Math.floor(max));
    return Math.round((min + this.#random() * (max - min)) * 100) / 100;
  }

  #wrongType(s) {
    const type = Array.isArray(s?.type) ? s.type[0] : s?.type;
    return type === "string" || Array.isArray(s?.enum) ? 12345 : "not-a-" + (type ?? "value");
  }

  #int(min, max) {
    return min + Math.floor(this.#random() * (max - min + 1));
  }

  #pick(list) {
    return list[Math.floor(this.#random() * list.length)];
  }
}
