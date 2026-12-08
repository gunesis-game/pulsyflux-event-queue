import assert from "node:assert/strict";
import { SseStream } from "../../src/sse-stream.ts";
import { TestSuite } from "../support/test-suite.ts";

class SseStreamTest extends TestSuite {
  async writesEventsCommentsAndRetry(): Promise<void> {
    const stream = new SseStream();
    const response = stream.response();
    const done = (async () => {
      await stream.retry(1000);
      await stream.comment("ping");
      await stream.event("e1", "line one\nline two");
      await stream.close();
    })();
    const text = await response.text();
    await done;
    assert.equal(text, "retry: 1000\n\n: ping\n\nid: e1\ndata: line one\ndata: line two\n\n");
  }

  responseIsAnEventStream(): void {
    const response = new SseStream().response();
    assert.equal(response.headers.get("Content-Type"), "text/event-stream");
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");
  }
}

new SseStreamTest().register();
