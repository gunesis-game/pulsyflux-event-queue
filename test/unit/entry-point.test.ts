import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { TestSuite } from "../support/test-suite.ts";

/**
 * AGENTS.md: Cloudflare's entry points reach the API only through the code generated
 * from public/docs/openapi.json, and nothing bypasses it.
 */
class EntryPointTest extends TestSuite {
  readonly #src = new URL("../../src/", import.meta.url);

  theWorkerEntryKnowsOnlyGeneratedCode(): void {
    const imports = this.#imports("index.ts").sort();
    assert.deepEqual(imports, ["./env.ts", "./generated/api-entry.ts", "./hub.ts", "cloudflare:workers"]);
  }

  onlyTheGeneratedEntryCreatesTheImplementation(): void {
    for (const file of this.#files()) {
      const creates = /new Container\(/.test(this.#read(file));
      assert.equal(creates, file === "generated/api-entry.ts", `${file} creates the Container`);
    }
  }

  onlyTheCompositionRootReachesTheHandlers(): void {
    const handlers = /^\.\/(create-channel|publish|subscribe|limits)-handler\.ts$|^\.\/messages-endpoints\.ts$|^\.\/container\.ts$/;
    const allowed = new Set(["container.ts", "messages-endpoints.ts", "generated/api-entry.ts"]);
    for (const file of this.#files().filter((f) => !f.startsWith("generated/"))) {
      for (const spec of this.#imports(file).filter((i) => handlers.test(i))) {
        const typeOnly = new RegExp(`import type [^;]+"${spec.replace(".", "\\.")}"`).test(this.#read(file));
        assert.ok(allowed.has(file) || typeOnly, `${file} imports ${spec}`);
      }
    }
  }

  nothingButTheGeneratedEntryUsesTheGateway(): void {
    for (const file of this.#files()) {
      const uses = this.#imports(file).some((i) => i.endsWith("api-gateway.ts"));
      assert.equal(uses, file === "generated/api-entry.ts", `${file} imports the ApiGateway`);
    }
  }

  #files(): string[] {
    const top = readdirSync(this.#src).filter((f) => f.endsWith(".ts"));
    const generated = readdirSync(new URL("generated/", this.#src)).filter((f) => f.endsWith(".ts")).map((f) => `generated/${f}`);
    return [...top, ...generated];
  }

  #read(file: string): string {
    return readFileSync(new URL(file, this.#src), "utf8");
  }

  #imports(file: string): string[] {
    return [...this.#read(file).matchAll(/^(?:import|export)[^;]*?from "([^"]+)"/gms)].map((m) => m[1]);
  }
}

new EntryPointTest().register();
