import assert from "node:assert/strict";
import { JsonBodyReader } from "../../src/json-body-reader.ts";
import { TestSuite } from "../support/test-suite.ts";

class JsonBodyReaderTest extends TestSuite {
  readonly #reader = new JsonBodyReader(20);

  #request(body: string): Request {
    return new Request("http://test", { method: "POST", body });
  }

  async readsAJsonObject(): Promise<void> {
    assert.deepEqual(await this.#reader.read(this.#request('{"a":1}')), { a: 1 });
  }

  async rejectsBodiesOverTheLimit(): Promise<void> {
    const res = await this.#reader.read(this.#request(`{"a":"${"x".repeat(30)}"}`));
    assert.ok(res instanceof Response);
    assert.equal(res.status, 413);
  }

  async rejectsNonObjects(): Promise<void> {
    for (const body of ["nope", "[1]", "null", "5"]) {
      const res = await this.#reader.read(this.#request(body));
      assert.ok(res instanceof Response, body);
      assert.equal(res.status, 400, body);
    }
  }
}

new JsonBodyReaderTest().register();
