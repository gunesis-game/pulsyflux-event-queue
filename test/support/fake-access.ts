import { createServer, type Server } from "node:http";

/**
 * Stands in for a Cloudflare Access team: holds an RS256 key pair, publishes the
 * public key at `/cdn-cgi/access/certs` (through `fetch`, or over HTTP with `listen`),
 * and signs tokens shaped like Access's.
 */
export class FakeAccess {
  readonly team: string;
  readonly aud: string;
  readonly kid: string;
  fetches = 0;
  #pair: Promise<CryptoKeyPair>;

  constructor(team = "https://team.cloudflareaccess.com", kid = "key-1", aud = "test-aud") {
    this.team = team;
    this.aud = aud;
    this.kid = kid;
    this.#pair = crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    ) as Promise<CryptoKeyPair>;
  }

  /** The certs endpoint, as `AccessKeys` calls it. */
  async fetch(url: string): Promise<Response> {
    this.fetches++;
    if (url !== `${this.team}/cdn-cgi/access/certs`) return new Response("not found", { status: 404 });
    return Response.json(await this.#certs());
  }

  /** A signed token: a user login for this app unless `claims` override it. */
  async token(claims: Record<string, unknown> = {}, kid = this.kid): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const header = this.#encode({ alg: "RS256", kid, typ: "JWT" });
    const body = this.#encode({
      aud: [this.aud],
      email: "user@example.com",
      exp: now + 600,
      iat: now,
      nbf: now,
      iss: this.team,
      type: "app",
      sub: "user-id",
      ...claims,
    });
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", (await this.#pair).privateKey, new TextEncoder().encode(`${header}.${body}`));
    return `${header}.${body}.${Buffer.from(sig).toString("base64url")}`;
  }

  /**
   * Serves the certs endpoint on 127.0.0.1:`port` for a Worker run by wrangler dev.
   * The server doesn't keep the test process alive.
   */
  async listen(port: number): Promise<Server> {
    const certs = JSON.stringify(await this.#certs());
    const server = createServer((req, res) => {
      this.fetches++;
      res.writeHead(req.url === "/cdn-cgi/access/certs" ? 200 : 404, { "Content-Type": "application/json" });
      res.end(certs);
    });
    await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
    return server.unref();
  }

  async #certs(): Promise<{ keys: JsonWebKey[] }> {
    const jwk = await crypto.subtle.exportKey("jwk", (await this.#pair).publicKey);
    return { keys: [{ ...jwk, kid: this.kid, alg: "RS256", use: "sig" } as JsonWebKey] };
  }

  #encode(value: unknown): string {
    return Buffer.from(JSON.stringify(value)).toString("base64url");
  }
}
