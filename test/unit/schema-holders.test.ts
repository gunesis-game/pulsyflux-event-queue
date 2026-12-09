import assert from "node:assert/strict";
import { SchemaHolders } from "../../src/schema-holders.ts";
import { TestSuite } from "../support/test-suite.ts";

class SchemaHoldersTest extends TestSuite {
  async removesAHolderThatLeft(): Promise<void> {
    const holders = new SchemaHolders();
    let disposed = false;
    const callback = Object.assign(() => {}, { [Symbol.dispose]: () => { disposed = true; } });
    holders.add("a", callback);
    holders.remove("a");
    assert.equal(holders.size, 0);
    assert.equal(disposed, true);
    holders.remove("a"); // leaving twice is harmless
  }

  async replacesACallbackForTheSameId(): Promise<void> {
    const holders = new SchemaHolders();
    const rung: string[] = [];
    holders.add("a", () => { rung.push("old"); return null; });
    holders.add("a", () => { rung.push("new"); return null; });
    await holders.firstAnswer();
    assert.deepEqual(rung, ["new"]);
  }

  async firstAnswerAsksInTurnUntilOneAnswers(): Promise<void> {
    const holders = new SchemaHolders();
    const asked: string[] = [];
    holders.add("empty", () => { asked.push("empty"); return null; });
    holders.add("gone", () => { asked.push("gone"); throw new Error("stub disposed"); });
    holders.add("holder", async () => { asked.push("holder"); return { type: "object" }; });
    holders.add("later", () => { asked.push("later"); return { type: "string" }; });
    assert.deepEqual(await holders.firstAnswer(), { type: "object" });
    assert.deepEqual(asked, ["empty", "gone", "holder"]);
    assert.equal(holders.size, 3); // the failed one was dropped
  }

  async firstAnswerIsNullWhenNobodyAnswers(): Promise<void> {
    const holders = new SchemaHolders();
    assert.equal(await holders.firstAnswer(), null);
    holders.add("empty", () => undefined);
    assert.equal(await holders.firstAnswer(), null);
  }
}

new SchemaHoldersTest().register();
