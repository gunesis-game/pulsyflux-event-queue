import assert from "node:assert/strict";
import { SchemaQuestion } from "../../src/schema-question.ts";
import { TestSuite } from "../support/test-suite.ts";

class SchemaQuestionTest extends TestSuite {
  async settlesWithTheFirstSchema(): Promise<void> {
    const question = new SchemaQuestion(3, 10_000);
    question.hear(null);
    question.hear({ type: "object" });
    question.hear({ type: "string" });
    assert.deepEqual(await question.answer(), { type: "object" });
  }

  async isNullOnceEverySocketAnsweredWithout(): Promise<void> {
    const question = new SchemaQuestion(2, 10_000);
    question.hear(null);
    question.hear(undefined);
    assert.equal(await question.answer(), null);
  }

  async isNullWhenTheTimeIsUp(): Promise<void> {
    const question = new SchemaQuestion(2, 1);
    question.hear(null);
    assert.equal(await question.answer(), null);
  }

  async isNullAtOnceWithNoSockets(): Promise<void> {
    assert.equal(await new SchemaQuestion(0, 10_000).answer(), null);
  }
}

new SchemaQuestionTest().register();
