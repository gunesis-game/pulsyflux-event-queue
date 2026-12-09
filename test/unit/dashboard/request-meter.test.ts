import assert from "node:assert/strict";
import { RequestMeter } from "../../../public/js/request-meter.js";
import { TestSuite } from "../../support/test-suite.ts";

/** An in-memory Storage. */
class MemoryStorage {
  readonly #items = new Map<string, string>();
  getItem(key: string): string | null { return this.#items.get(key) ?? null; }
  setItem(key: string, value: string): void { this.#items.set(key, value); }
  keys(): string[] { return [...this.#items.keys()]; }
}

class RequestMeterTest extends TestSuite {
  countsPerUtcDayAndProjectsThePace(): void {
    const storage = new MemoryStorage();
    let now = Date.UTC(2026, 11, 8, 23, 59, 30);
    const meter = new RequestMeter(storage, () => now, "ops.");
    meter.record(1);
    meter.record(2);
    assert.equal(meter.today(), 3);
    assert.equal(meter.pacePerDay(), 3 * 1440); // 3 requests in the last minute
    now += 60_000; // next UTC day, and the minute has passed
    assert.equal(meter.today(), 0);
    assert.equal(meter.pacePerDay(), 0);
    assert.deepEqual(storage.keys(), ["ops.2026-12-08"]);
  }
}

new RequestMeterTest().register();
