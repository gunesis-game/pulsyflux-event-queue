import type { AccessKeys } from "./access-keys.ts";

/**
 * Lets a request through only if it carries a valid Cloudflare Access token for this
 * application with an email address in it. Access, in front of the Worker, decides
 * who may sign in: the allow list lives in Cloudflare, not here. The Worker checks
 * only that the token is Access's (RS256 signature, issuer, audience, expiry) and
 * names a person. A service token has no email, so it is refused.
 */
export class AccessGate {
  readonly #keys: AccessKeys | null;
  readonly #issuer: string;
  readonly #audience: string;

  /** `keys` is null when the Worker has no Access settings: every request is refused. */
  constructor(keys: AccessKeys | null, issuer: string, audience: string) {
    this.#keys = keys;
    this.#issuer = issuer;
    this.#audience = audience;
  }

  /** Null if the request may pass; otherwise the response that refuses it. */
  async check(req: Request): Promise<Response | null> {
    if (!this.#keys) return Response.json({ error: "access is not configured" }, { status: 500 });
    const claims = await this.#verify(req.headers.get("Cf-Access-Jwt-Assertion"), this.#keys);
    if (!claims) return Response.json({ error: "a valid Cloudflare Access token is required" }, { status: 401 });
    const email = claims.email;
    if (typeof email !== "string" || !email.includes("@")) {
      return Response.json({ error: "the Access token has no email address" }, { status: 403 });
    }
    return null;
  }

  /** The token's claims if Access signed it for this application and it is current. */
  async #verify(token: string | null, keys: AccessKeys): Promise<Record<string, unknown> | null> {
    const parts = token?.split(".") ?? [];
    if (parts.length !== 3) return null;
    const [head, body, signature] = parts;
    const header = this.#json(head);
    const claims = this.#json(body);
    if (!header || !claims || header.alg !== "RS256" || typeof header.kid !== "string") return null;

    const key = await keys.get(header.kid);
    if (!key) return null;
    const signed = new TextEncoder().encode(`${head}.${body}`);
    const sig = this.#bytes(signature);
    if (!sig || !(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, sig, signed))) return null;

    const now = Date.now() / 1000;
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== this.#issuer || !aud.includes(this.#audience)) return null;
    if (typeof claims.exp !== "number" || claims.exp <= now) return null;
    if (typeof claims.nbf === "number" && claims.nbf > now) return null;
    return claims;
  }

  #json(part: string): Record<string, unknown> | null {
    const bytes = this.#bytes(part);
    if (!bytes) return null;
    try {
      const value = JSON.parse(new TextDecoder().decode(bytes));
      return value && typeof value === "object" ? value : null;
    } catch {
      return null;
    }
  }

  /** Base64url to bytes, or null if it isn't base64url. */
  #bytes(part: string): Uint8Array<ArrayBuffer> | null {
    if (!/^[A-Za-z0-9_-]+$/.test(part)) return null;
    try {
      const binary = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
      return Uint8Array.from(binary, (c) => c.charCodeAt(0));
    } catch {
      return null;
    }
  }
}
