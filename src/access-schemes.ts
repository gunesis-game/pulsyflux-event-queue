import { AccessGate } from "./access-gate.ts";
import { AccessKeys } from "./access-keys.ts";
import type { Env } from "./env.ts";
import type { SecuritySchemes } from "./security-schemes.ts";

/**
 * The spec's security schemes, `accessCookie` and `accessToken`: both are a Cloudflare
 * Access token, which Access itself forwards to the Worker in `Cf-Access-Jwt-Assertion`
 * whichever way the client sent it, so both are checked by AccessGate. Access's keys
 * are kept for the life of this Worker copy, like the schema cache.
 */
export class AccessSchemes implements SecuritySchemes {
  readonly #names: readonly string[];
  readonly #fetcher: { fetch(url: string): Promise<Response> };
  readonly #refetchMs: number;
  #keys: AccessKeys | null = null;

  constructor(names: readonly string[], fetcher: { fetch(url: string): Promise<Response> }, refetchMs: number) {
    this.#names = names;
    this.#fetcher = fetcher;
    this.#refetchMs = refetchMs;
  }

  verify(schemes: readonly string[], request: Request, env: Env): Promise<Response | null> {
    const unknown = schemes.filter((name) => !this.#names.includes(name));
    if (unknown.length > 0) throw new Error(`no check for the security scheme ${unknown.join(", ")}`);
    return this.#gate(env).check(request);
  }

  #gate(env: Env): AccessGate {
    const team = env.ACCESS_TEAM_DOMAIN;
    const aud = env.ACCESS_AUD;
    if (!team || !aud) return new AccessGate(null, "", "");
    this.#keys ??= new AccessKeys(team, this.#fetcher, this.#refetchMs);
    return new AccessGate(this.#keys, team, aud);
  }
}
