import assert from "node:assert/strict";
import { SseReader } from "../../../public/js/sse-reader.js";
import { TestSuite } from "../../support/test-suite.ts";

class SseReaderTest extends TestSuite {
  async parsesEventsCommentsAndReconnects(): Promise<void> {
    let connects = 0;
    const fetchFn = async () => {
      connects++;
      const chunks = ["retry: 10\n\n: connected\n\n", "id: e1\ndata: {\"a\":\n", "data: 1}\n\n: ping\n\n"];
      return new Response(new ReadableStream({
        start(c) { for (const s of chunks) c.enqueue(new TextEncoder().encode(s)); c.close(); },
      }), { headers: { "Content-Type": "text/event-stream" } });
    };
    const reader = new SseReader(fetchFn, "http://t/subscribe", 10);
    const seen: string[] = [];
    reader.addEventListener("open", (e) => seen.push(`open ${(e as CustomEvent).detail.stream}`));
    reader.addEventListener("comment", (e) => seen.push(`: ${(e as CustomEvent).detail.text}`));
    reader.addEventListener("message", (e) => seen.push(`${(e as CustomEvent).detail.id} ${(e as CustomEvent).detail.data}`));
    reader.addEventListener("close", () => seen.push("close"));
    reader.start();
    await new Promise((r) => setTimeout(r, 60));
    reader.stop();
    assert.deepEqual(seen.slice(0, 5), ["open 1", ": connected", "e1 {\"a\":\n1}", ": ping", "close"]);
    assert.ok(connects >= 2, "reconnects after the stream ends");
  }

  async reportsAFailedConnection(): Promise<void> {
    const fetchFn = async () => Response.json({ error: "channel not found" }, { status: 404 });
    const reader = new SseReader(fetchFn, "http://t/subscribe", 1000);
    const failure = new Promise((resolve) => reader.addEventListener("failure", (e) => resolve((e as CustomEvent).detail)));
    reader.start();
    assert.deepEqual(await failure, { status: 404, error: "channel not found" });
    reader.stop();
  }
}

new SseReaderTest().register();
