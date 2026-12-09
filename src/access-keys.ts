/**
 * The public keys Cloudflare Access signs its tokens with, read from the team's
 * `/cdn-cgi/access/certs` and kept in this Worker copy's memory. They are fetched
 * once, and again only when a token names a key this copy hasn't seen (Access rotates
 * keys every 6 weeks), at most once per `refetchMs`, so a stream of unknown key ids
 * can't turn into a stream of subrequests.
 */
export class AccessKeys {
  readonly #certsUrl: string;
  readonly #fetcher: { fetch(url: string): Promise<Response> };
  readonly #refetchMs: number;
  #keys = new Map<string, CryptoKey>();
  #fetchedAt = Number.NEGATIVE_INFINITY;
  #loading: Promise<void> | null = null;

  constructor(teamDomain: string, fetcher: { fetch(url: string): Promise<Response> }, refetchMs: number) {
    this.#certsUrl = `${teamDomain}/cdn-cgi/access/certs`;
    this.#fetcher = fetcher;
    this.#refetchMs = refetchMs;
  }

  /** The key with this id, or undefined if Access doesn't publish one. */
  async get(kid: string): Promise<CryptoKey | undefined> {
    if (!this.#keys.has(kid)) {
      if (!this.#loading && Date.now() - this.#fetchedAt >= this.#refetchMs) {
        this.#loading = this.#load().finally(() => (this.#loading = null));
      }
      await this.#loading;
    }
    return this.#keys.get(kid);
  }

  async #load(): Promise<void> {
    this.#fetchedAt = Date.now();
    const res = await this.#fetcher.fetch(this.#certsUrl);
    if (!res.ok) throw new Error(`Access certs: HTTP ${res.status}`);
    const { keys } = (await res.json()) as { keys: (JsonWebKey & { kid: string })[] };
    const loaded = new Map<string, CryptoKey>();
    for (const jwk of keys) {
      const key = await crypto.subtle.importKey(
        "jwk",
        jwk,
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      );
      loaded.set(jwk.kid, key);
    }
    this.#keys = loaded;
  }
}
