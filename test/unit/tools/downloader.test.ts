import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Downloader } from "../../../tools/downloader.ts";
import { TestSuite } from "../../support/test-suite.ts";

/** Build tools are kept only if they hash to the pinned SHA-256. */
class DownloaderTest extends TestSuite {
  readonly #bytes = new TextEncoder().encode("tool");

  async keepsAFileWithThePinnedHash(): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), "dl-"));
    try {
      const downloader = new Downloader(async () => new Response(this.#bytes));
      const to = join(dir, "sub", "tool.jar");
      await downloader.download("https://x/tool.jar", downloader.sha256(this.#bytes), to);
      assert.equal(readFileSync(to, "utf8"), "tool");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  async refusesAFileWithAnotherHash(): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), "dl-"));
    try {
      const to = join(dir, "tool.jar");
      const downloader = new Downloader(async () => new Response(this.#bytes));
      await assert.rejects(downloader.download("https://x/tool.jar", "0".repeat(64), to), /SHA-256/);
      assert.equal(existsSync(to), false);
      const missing = new Downloader(async () => new Response("", { status: 404 }));
      await assert.rejects(missing.download("https://x/tool.jar", "0".repeat(64), to), /HTTP 404/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

new DownloaderTest().register();
