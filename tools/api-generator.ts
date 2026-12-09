import type { spawnSync } from "node:child_process";
import type { rmSync } from "node:fs";

/**
 * Generates the API layer from the OpenAPI document with hono-takibi
 * (hono-takibi.config.ts). It first removes the files it owns outright (the routes,
 * the app entry and the handler index), so they always match the spec; the handler
 * files beside them are ours, and hono-takibi only adds a stub for an operation that
 * has none yet.
 */
export class ApiGenerator {
  readonly #root: string;
  readonly #cli: string;
  readonly #owned: readonly string[];
  readonly #spawn: typeof spawnSync;
  readonly #remove: typeof rmSync;

  constructor(root: string, cli: string, owned: readonly string[], spawn: typeof spawnSync, remove: typeof rmSync) {
    this.#root = root;
    this.#cli = cli;
    this.#owned = owned;
    this.#spawn = spawn;
    this.#remove = remove;
  }

  generate(): void {
    for (const file of this.#owned) this.#remove(`${this.#root}/${file}`, { force: true });
    const run = this.#spawn(process.execPath, [`${this.#root}/${this.#cli}`], { cwd: this.#root, stdio: "inherit" });
    if (run.error) throw run.error;
    if (run.status !== 0) throw new Error(`hono-takibi exited with ${run.status}`);
  }
}
