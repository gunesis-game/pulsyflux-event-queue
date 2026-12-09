import assert from "node:assert/strict";
import type { spawnSync } from "node:child_process";
import { join } from "node:path";
import { Downloader } from "../../../tools/downloader.ts";
import { JavaRuntime } from "../../../tools/java-runtime.ts";
import { TestSuite } from "../../support/test-suite.ts";

/** Finds a Java new enough for Swagger Codegen. */
class JavaRuntimeTest extends TestSuite {
  readonly #portable = { platform: "win32", url: "https://x/jre.zip", sha256: "0".repeat(64), home: "jre" };

  /** A runtime whose `java -version` answers come from `versions` (by path); others don't run. */
  #runtime(versions: Record<string, string>, env: Record<string, string> = {}, platform = "linux"): JavaRuntime {
    const spawn = ((cmd: string) => {
      const v = versions[cmd];
      return v ? { status: 0, stdout: "", stderr: `openjdk version "${v}" 2026-11-17` } : { status: null, error: new Error("ENOENT"), stdout: "", stderr: "" };
    }) as unknown as typeof spawnSync;
    return new JavaRuntime(env, platform, spawn, new Downloader(fetch), this.#portable, "/cache", 11);
  }

  readsOldAndNewVersionFormats(): void {
    const runtime = this.#runtime({ a: "1.8.0_513", b: "21.0.13.1", c: "11" });
    assert.equal(runtime.major("a"), 8);
    assert.equal(runtime.major("b"), 21);
    assert.equal(runtime.major("c"), 11);
    assert.equal(runtime.major("missing"), 0);
  }

  async prefersJavaHomeThenThePath(): Promise<void> {
    const home = join("/jdk", "bin", "java");
    assert.equal(await this.#runtime({ [home]: "17", java: "21" }, { JAVA_HOME: "/jdk" }).path(), home);
    assert.equal(await this.#runtime({ [home]: "1.8.0", java: "21" }, { JAVA_HOME: "/jdk" }).path(), "java");
  }

  async asksForJavaWhereNoPortableOneIsPinned(): Promise<void> {
    await assert.rejects(this.#runtime({ java: "1.8.0" }).path(), /needs Java 11 or newer/);
  }
}

new JavaRuntimeTest().register();
