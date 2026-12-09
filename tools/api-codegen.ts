import type { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { CodegenJar } from "./codegen-jar.ts";
import type { CodegenSettings } from "./codegen-settings.ts";
import type { JavaRuntime } from "./java-runtime.ts";

/**
 * Generates the API layer (`src/generated/`) from the OpenAPI document with Swagger
 * Codegen at build time. Swagger Codegen's `typescript-angular` generator lays out the
 * files (one per tag, one per schema, and its supporting files); our templates decide
 * what goes in them. It writes to a staging folder; only the files listed here are
 * copied, under our names, so nothing else the generator writes reaches the Worker.
 */
export class ApiCodegen {
  readonly #root: string;
  readonly #java: JavaRuntime;
  readonly #jar: CodegenJar;
  readonly #spawn: typeof spawnSync;
  readonly #settings: CodegenSettings;

  constructor(root: string, java: JavaRuntime, jar: CodegenJar, spawn: typeof spawnSync, settings: CodegenSettings) {
    this.#root = root;
    this.#java = java;
    this.#jar = jar;
    this.#spawn = spawn;
    this.#settings = settings;
  }

  async generate(): Promise<void> {
    const s = this.#settings;
    const staging = join(this.#root, s.staging);
    const output = join(this.#root, s.output);
    const [java, jar] = [await this.#java.path(), await this.#jar.path()];

    rmSync(staging, { recursive: true, force: true });
    const run = this.#spawn(java, [
      "-jar", jar, "generate",
      "-l", "typescript-angular",
      "-i", join(this.#root, s.spec),
      "-t", join(this.#root, s.templates),
      "-o", staging,
      "--type-mappings", "DateTime=string,Date=string",
      "--additional-properties", `implementationClass=${s.implementationClass},implementationModule=${s.implementationModule}`,
    ], { encoding: "utf8" });
    if (run.status !== 0) throw new Error(`Swagger Codegen failed:\n${run.stdout}\n${run.stderr}`);

    rmSync(output, { recursive: true, force: true });
    mkdirSync(join(output, "model"), { recursive: true });
    const copied = [
      ...Object.entries(s.supportingFiles).map(([from, to]) => this.#copy(join(staging, from), join(output, to))),
      ...this.#files(join(staging, "api"), ".service.ts").map((f) =>
        this.#copy(join(staging, "api", f), join(output, f.replace(".service.ts", "-api.ts"))),
      ),
      ...this.#files(join(staging, "model"), ".ts")
        .filter((f) => f !== "models.ts") // the generator's barrel file; nothing imports it
        .map((f) => this.#copy(join(staging, "model", f), join(output, "model", f))),
    ];
    console.log(`Generated ${copied.length} files in ${s.output} from ${s.spec}`);
  }

  #files(dir: string, suffix: string): string[] {
    return readdirSync(dir).filter((f) => f.endsWith(suffix));
  }

  #copy(from: string, to: string): string {
    copyFileSync(from, to);
    return to;
  }
}
