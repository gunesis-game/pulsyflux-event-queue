import type { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Downloader } from "./downloader.ts";
import type { PortableJava } from "./portable-java.ts";

/**
 * Finds a Java that can run Swagger Codegen: `$JAVA_HOME/bin/java`, then `java` on the
 * PATH, then a pinned portable Temurin JRE kept in `cacheDir` (downloaded once,
 * checksum-checked). The portable JRE is pinned for one platform only; elsewhere a Java
 * must be installed.
 */
export class JavaRuntime {
  readonly #env: Record<string, string | undefined>;
  readonly #platform: string;
  readonly #spawn: typeof spawnSync;
  readonly #downloader: Downloader;
  readonly #portable: PortableJava;
  readonly #cacheDir: string;
  readonly #minimumMajor: number;

  constructor(
    env: Record<string, string | undefined>,
    platform: string,
    spawn: typeof spawnSync,
    downloader: Downloader,
    portable: PortableJava,
    cacheDir: string,
    minimumMajor: number,
  ) {
    this.#env = env;
    this.#platform = platform;
    this.#spawn = spawn;
    this.#downloader = downloader;
    this.#portable = portable;
    this.#cacheDir = cacheDir;
    this.#minimumMajor = minimumMajor;
  }

  /** The path of a java executable of at least the minimum version. */
  async path(): Promise<string> {
    const exe = this.#platform === "win32" ? "java.exe" : "java";
    const home = this.#env.JAVA_HOME;
    const candidates = [...(home ? [join(home, "bin", exe)] : []), "java"];
    for (const java of candidates) if (this.major(java) >= this.#minimumMajor) return java;

    if (this.#platform !== this.#portable.platform) {
      throw new Error(`Swagger Codegen needs Java ${this.#minimumMajor} or newer: install it or set JAVA_HOME`);
    }
    const portable = join(this.#cacheDir, this.#portable.home, "bin", exe);
    if (!existsSync(portable)) await this.#install();
    return portable;
  }

  /** The major version `java -version` reports, or 0 if it doesn't run. */
  major(java: string): number {
    const run = this.#spawn(java, ["-version"], { encoding: "utf8" });
    const version = /version "([^"]+)"/.exec(`${run.stderr ?? ""}${run.stdout ?? ""}`)?.[1];
    if (run.error || run.status !== 0 || !version) return 0;
    const [first, second] = version.split(".").map(Number);
    return first === 1 ? second : first;
  }

  async #install(): Promise<void> {
    const zip = join(this.#cacheDir, "java.zip");
    console.log(`Downloading ${this.#portable.url}`);
    await this.#downloader.download(this.#portable.url, this.#portable.sha256, zip);
    const unzip = this.#spawn("tar", ["-xf", zip, "-C", this.#cacheDir], { encoding: "utf8" });
    rmSync(zip, { force: true });
    if (unzip.status !== 0) throw new Error(`could not unpack ${zip}: ${unzip.stderr}`);
  }
}
