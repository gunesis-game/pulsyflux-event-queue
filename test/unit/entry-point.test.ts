import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { TestSuite } from "../support/test-suite.ts";

/**
 * AGENTS.md: Cloudflare's entry points reach the API only through the code generated
 * from public/docs/openapi.json (src/api/), and nothing bypasses it.
 */
class EntryPointTest extends TestSuite {
  readonly #src = new URL("../../src/", import.meta.url);
  readonly #handlers = ["channels.ts", "limits.ts", "publish.ts", "subscribe.ts"];

  theWorkerEntryKnowsOnlyTheGeneratedApp(): void {
    assert.deepEqual(this.#imports("index.ts").sort(), ["./api/index.ts", "./env.ts", "./hub.ts", "cloudflare:workers"]);
  }

  /** The generated app mounts the handler files and nothing else. */
  theGeneratedAppMountsOnlyTheHandlerFiles(): void {
    assert.deepEqual(this.#imports("api/index.ts").sort(), ["./handlers", "@hono/zod-openapi"]);
    const index = this.#read("api/handlers/index.ts");
    assert.deepEqual([...index.matchAll(/from '\.\/([a-z-]+)'/g)].map((m) => `${m[1]}.ts`).sort(), this.#handlers);
  }

  /** Each handler file serves its generated route on the router the Container builds, and hands it to a handler. */
  everyHandlerFileServesItsRouteThroughTheContainer(): void {
    assert.deepEqual(readdirSync(new URL("api/handlers/", this.#src)).sort(), ["index.ts", ...this.#handlers].sort());
    for (const file of this.#handlers) {
      const text = this.#read(`api/handlers/${file}`);
      const routed = /services\.router\((\w+Route)\)/.exec(text)?.[1];
      const served = /app\.openapi\((\w+Route),/.exec(text)?.[1];
      assert.ok(routed && routed === served, `${file} serves ${served} on the router for ${routed}`);
      assert.equal(text.match(/\.openapi\(/g)?.length, 1, `${file} serves more than its route`);
      assert.match(text, /services\.\w+\([^)]*\)\.handle\(c\)/, `${file} doesn't hand the request to a handler`);
      assert.deepEqual(
        this.#imports(`api/handlers/${file}`).sort(),
        ["../../api-env.ts", "../../services.ts", "../routes.ts", "@hono/zod-openapi"],
        `${file} imports something else`,
      );
    }
  }

  /** Only src/services.ts creates the Container, and only the handler files use it. */
  onlyTheHandlerFilesReachTheContainer(): void {
    for (const file of this.#files()) {
      const text = this.#read(file);
      assert.equal(/new Container\(/.test(text), file === "services.ts", `${file} creates a Container`);
      const uses = this.#imports(file).some((i) => i.endsWith("/services.ts") || i === "./services.ts");
      assert.equal(uses, file.startsWith("api/handlers/") && file !== "api/handlers/index.ts", `${file} imports services.ts`);
    }
  }

  /** Requests are routed only by the generated app on the routers OperationRouter builds. */
  nothingElseRoutesRequests(): void {
    for (const file of this.#files().filter((f) => !f.startsWith("api/"))) {
      const text = this.#read(file);
      const routes = /new (OpenAPIHono|Hono)\b|\.openapi\(|\.route\(|new URL\([^)]*\)\.pathname/.test(text);
      assert.equal(routes, file === "operation-router.ts", `${file} routes requests`);
    }
  }

  /** Handlers are created only by the Container. */
  onlyTheContainerCreatesHandlers(): void {
    for (const file of this.#files()) {
      const creates = /new (CreateChannel|Publish|Subscribe|Limits)Handler\(/.test(this.#read(file));
      assert.equal(creates, file === "container.ts", `${file} creates a handler`);
    }
  }

  /** The Hub is internal: nothing in the API layer reaches it directly. */
  theApiLayerDoesNotExposeTheHub(): void {
    for (const file of this.#files().filter((f) => f.startsWith("api/"))) {
      assert.ok(!this.#imports(file).some((i) => i.endsWith("hub.ts")), `${file} imports the Hub`);
    }
  }

  #files(): string[] {
    const list = (dir: string): string[] =>
      readdirSync(new URL(dir, this.#src), { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? list(`${dir}${e.name}/`) : e.name.endsWith(".ts") ? [`${dir}${e.name}`] : [],
      );
    return list("");
  }

  #read(file: string): string {
    return readFileSync(new URL(file, this.#src), "utf8");
  }

  #imports(file: string): string[] {
    return [...this.#read(file).matchAll(/^(?:import|export)[^;]*?from ["']([^"']+)["']/gms)].map((m) => m[1]);
  }
}

new EntryPointTest().register();
