import { createHash } from "node:crypto";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Downloads a build tool and keeps it only if its SHA-256 is the pinned one. */
export class Downloader {
  readonly #fetch: typeof fetch;

  constructor(fetcher: typeof fetch) {
    this.#fetch = fetcher;
  }

  /** Writes `url` to `to` if its bytes hash to `sha256`; throws otherwise and writes nothing. */
  async download(url: string, sha256: string, to: string): Promise<void> {
    const res = await this.#fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    const actual = this.sha256(bytes);
    if (actual !== sha256) throw new Error(`${url}: SHA-256 is ${actual}, expected ${sha256}`);
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(`${to}.part`, bytes);
    renameSync(`${to}.part`, to);
  }

  sha256(bytes: Uint8Array): string {
    return createHash("sha256").update(bytes).digest("hex");
  }
}
