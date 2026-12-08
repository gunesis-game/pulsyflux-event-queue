import { ChannelDirectory } from "../../src/channel-directory.ts";
import { ChannelIdParser } from "../../src/channel-id-parser.ts";
import { JsonBodyReader } from "../../src/json-body-reader.ts";
import { SchemaHasher } from "../../src/schema-hasher.ts";
import { SchemaRegistry } from "../../src/schema-registry.ts";
import { FakeChannelNotifier } from "./fake-channel-notifier.ts";
import { FakeQueueClient } from "./fake-queue-client.ts";

/** A fresh set of collaborators wired like the Container does, around a FakeQueueClient and FakeChannelNotifier. */
export class Fixtures {
  readonly schema = {
    type: "object",
    required: ["message"],
    properties: { message: { type: "string", maxLength: 5 } },
    additionalProperties: false,
  };
  readonly client = new FakeQueueClient();
  readonly notifier = new FakeChannelNotifier();
  readonly parser = new ChannelIdParser("ch-", 32, 25);
  readonly hasher = new SchemaHasher(32);
  readonly registry = new SchemaRegistry("2020-12");
  readonly directory = new ChannelDirectory(this.parser);
  readonly reader = new JsonBodyReader(120_000);

  post(path: string, body: unknown): Request {
    return new Request(`http://test${path}`, {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  }

  async schemaHash(): Promise<string> {
    return this.hasher.hash(this.schema);
  }
}
