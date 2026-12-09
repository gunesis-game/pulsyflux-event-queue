import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Downloader } from "./downloader.ts";

/**
 * Swagger Codegen's CLI jar (io.swagger.codegen.v3:swagger-codegen-cli), pinned by
 * version and SHA-256, downloaded once from Maven Central into `cacheDir` and checked
 * again before every use.
 */
export class CodegenJar {
  readonly #version: string;
  readonly #sha256: string;
  readonly #cacheDir: string;
  readonly #downloader: Downloader;

  constructor(version: string, sha256: string, cacheDir: string, downloader: Downloader) {
    this.#version = version;
    this.#sha256 = sha256;
    this.#cacheDir = cacheDir;
    this.#downloader = downloader;
  }

  async path(): Promise<string> {
    const jar = join(this.#cacheDir, `swagger-codegen-cli-${this.#version}.jar`);
    if (existsSync(jar) && this.#downloader.sha256(readFileSync(jar)) === this.#sha256) return jar;
    const url = `https://repo1.maven.org/maven2/io/swagger/codegen/v3/swagger-codegen-cli/${this.#version}/swagger-codegen-cli-${this.#version}.jar`;
    console.log(`Downloading ${url}`);
    await this.#downloader.download(url, this.#sha256, jar);
    return jar;
  }
}
