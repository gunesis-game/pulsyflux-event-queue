import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AppSettings } from "../../src/app-settings.ts";
import { Container } from "../../src/container.ts";
import type { Env } from "../../src/env.ts";
import { FakeHubNamespace } from "../support/fake-hub-namespace.ts";
import { TestSuite } from "../support/test-suite.ts";

/**
 * The Container is the API library's ApiImplementation. Nothing compiles the types, so
 * this checks the generated contracts at run time: every method the generated
 * interfaces name is there.
 */
class ContainerTest extends TestSuite {
  readonly #env = { HUB: new FakeHubNamespace(), ACCESS_TEAM_DOMAIN: "https://t", ACCESS_AUD: "a" } as unknown as Env;

  implementsTheGeneratedApiImplementation(): void {
    const container = new Container() as unknown as Record<string, unknown>;
    const methods = this.#methods("api-implementation.ts", "ApiImplementation");
    assert.ok(methods.length >= 6, methods.join());
    for (const m of methods) assert.equal(typeof container[m], "function", `Container.${m}`);
  }

  implementsEveryGeneratedTagApi(): void {
    const container = new Container() as unknown as Record<string, (env: Env) => Record<string, unknown>>;
    for (const [tag, file] of [["channels", "channels-api.ts"], ["messages", "messages-api.ts"], ["service", "service-api.ts"]]) {
      const api = container[tag](this.#env);
      const iface = `${tag[0].toUpperCase()}${tag.slice(1)}Api`;
      for (const m of this.#methods(file, iface)) assert.equal(typeof api[m], "function", `${iface}.${m}`);
    }
  }

  async refusesEverythingWithoutAccessSettings(): Promise<void> {
    const env = { HUB: new FakeHubNamespace() } as unknown as Env;
    const res = await new Container().authorize(new Request("http://t/limits"), env);
    assert.equal(res?.status, 500);
  }

  async readsBodiesWithinTheLimit(): Promise<void> {
    const container = new Container();
    const max = new AppSettings().limits.max_body_bytes;
    const big = await container.readBody(new Request("http://t", { method: "POST", body: JSON.stringify({ x: "x".repeat(max) }) }));
    assert.equal((big as Response).status, 413);
    assert.deepEqual(await container.readBody(new Request("http://t", { method: "POST", body: '{"a":1}' })), { a: 1 });
  }

  answersTheSettingsCors(): void {
    assert.deepEqual(new Container().cors(), new AppSettings().cors);
  }

  /** The method names a generated interface declares. */
  #methods(file: string, iface: string): string[] {
    const text = readFileSync(new URL(`../../src/generated/${file}`, import.meta.url), "utf8");
    const body = text.slice(text.indexOf(`export interface ${iface}`));
    return [...body.matchAll(/^ {2}(\w+)\(/gm)].map((m) => m[1]);
  }
}

new ContainerTest().register();
