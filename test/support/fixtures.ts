import { ChannelIdParser } from "../../src/channel-id-parser.ts";
import { JsonBodyReader } from "../../src/json-body-reader.ts";
import { SchemaHasher } from "../../src/schema-hasher.ts";
import { SchemaRegistry } from "../../src/schema-registry.ts";
import { FakeHubClient } from "./fake-hub-client.ts";

/** A fresh set of collaborators wired like the Container does, around a FakeHubClient. */
export class Fixtures {
  readonly schema = {
    type: "object",
    required: ["message"],
    properties: { message: { type: "string", maxLength: 5 } },
    additionalProperties: false,
  };
  readonly hub = new FakeHubClient();
  readonly parser = new ChannelIdParser(32, 25);
  readonly hasher = new SchemaHasher(32);
  readonly registry = new SchemaRegistry("2020-12");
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
