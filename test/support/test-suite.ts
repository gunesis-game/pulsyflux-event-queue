import { test } from "node:test";

/**
 * Base class for a test file: every method of the subclass is one test, named after
 * the method. A test file declares one subclass and calls `register()` once.
 */
export class TestSuite {
  register(): void {
    const proto = Object.getPrototypeOf(this);
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (name === "constructor") continue;
      const method = (this as Record<string, unknown>)[name];
      if (typeof method === "function") test(`${proto.constructor.name} › ${name}`, () => method.call(this));
    }
  }
}
