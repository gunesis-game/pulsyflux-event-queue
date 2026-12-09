import assert from "node:assert/strict";
import type { spawnSync } from "node:child_process";
import type { rmSync } from "node:fs";
import { ApiGenerator } from "../../../tools/api-generator.ts";
import { TestSuite } from "../../support/test-suite.ts";

class ApiGeneratorTest extends TestSuite {
  readonly #owned = ["src/api/routes.ts", "src/api/index.ts", "src/api/handlers/index.ts"];

  removesWhatItOwnsThenRunsHonoTakibi(): void {
    const steps: string[] = [];
    const remove = ((path: string) => steps.push(`rm ${path}`)) as unknown as typeof rmSync;
    const spawn = ((cmd: string, args: string[], opts: { cwd: string }) => {
      steps.push(`run ${args.join(" ")} in ${opts.cwd}`);
      return { status: 0 };
    }) as unknown as typeof spawnSync;
    new ApiGenerator("/repo", "node_modules/hono-takibi/dist/cli.js", this.#owned, spawn, remove).generate();
    assert.deepEqual(steps, [
      "rm /repo/src/api/routes.ts",
      "rm /repo/src/api/index.ts",
      "rm /repo/src/api/handlers/index.ts",
      "run /repo/node_modules/hono-takibi/dist/cli.js in /repo",
    ]);
  }

  failsWhenHonoTakibiFails(): void {
    const spawn = (() => ({ status: 1 })) as unknown as typeof spawnSync;
    const generator = new ApiGenerator("/repo", "cli.js", this.#owned, spawn, (() => {}) as unknown as typeof rmSync);
    assert.throws(() => generator.generate(), /exited with 1/);
  }
}

new ApiGeneratorTest().register();
