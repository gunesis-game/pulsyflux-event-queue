import assert from "node:assert/strict";
import { AccessGate } from "../../src/access-gate.ts";
import { AccessKeys } from "../../src/access-keys.ts";
import { FakeAccess } from "../support/fake-access.ts";
import { TestSuite } from "../support/test-suite.ts";

class AccessGateTest extends TestSuite {
  readonly #access = new FakeAccess();
  readonly #gate = new AccessGate(new AccessKeys(this.#access.team, this.#access, 0), this.#access.team, this.#access.aud);

  async letsAUserWithAnEmailThrough(): Promise<void> {
    assert.equal(await this.#gate.check(await this.#request()), null);
  }

  async refusesARequestWithoutAToken(): Promise<void> {
    await this.#refused(new Request("http://t/limits"), 401);
  }

  async refusesGarbage(): Promise<void> {
    for (const token of ["x", "a.b.c", "a.b", "!!.??.**", "e30.e30.e30"]) {
      await this.#refused(new Request("http://t/limits", { headers: { "Cf-Access-Jwt-Assertion": token } }), 401);
    }
  }

  async refusesATamperedToken(): Promise<void> {
    const [head, , sig] = (await this.#access.token()).split(".");
    const body = Buffer.from(JSON.stringify({ email: "x@y.z", aud: [this.#access.aud], iss: this.#access.team, exp: 9e9 })).toString("base64url");
    await this.#refused(this.#withToken(`${head}.${body}.${sig}`), 401);
  }

  async refusesATokenSignedByAnotherKey(): Promise<void> {
    const other = new FakeAccess(this.#access.team, this.#access.kid);
    await this.#refused(this.#withToken(await other.token()), 401);
  }

  async refusesAnUnknownKeyId(): Promise<void> {
    await this.#refused(this.#withToken(await this.#access.token({}, "key-2")), 401);
  }

  async refusesAnotherApplicationOrIssuer(): Promise<void> {
    await this.#refused(await this.#request({ aud: ["other-app"] }), 401);
    await this.#refused(await this.#request({ iss: "https://other.cloudflareaccess.com" }), 401);
  }

  async acceptsAudienceAsAString(): Promise<void> {
    assert.equal(await this.#gate.check(await this.#request({ aud: this.#access.aud })), null);
  }

  async refusesAnExpiredOrNotYetValidToken(): Promise<void> {
    const now = Math.floor(Date.now() / 1000);
    await this.#refused(await this.#request({ exp: now - 1 }), 401);
    await this.#refused(await this.#request({ exp: undefined }), 401);
    await this.#refused(await this.#request({ nbf: now + 600 }), 401);
  }

  /** A service token is Access's too, but names no person. */
  async refusesATokenWithoutAnEmail(): Promise<void> {
    await this.#refused(await this.#request({ email: undefined, common_name: "client.access", sub: "" }), 403);
    await this.#refused(await this.#request({ email: "" }), 403);
    await this.#refused(await this.#request({ email: "not-an-address" }), 403);
  }

  async refusesEverythingWhenNotConfigured(): Promise<void> {
    await this.#refused(await this.#request(), 500, new AccessGate(null, "", ""));
  }

  async #request(claims: Record<string, unknown> = {}): Promise<Request> {
    return this.#withToken(await this.#access.token(claims));
  }

  #withToken(token: string): Request {
    return new Request("http://t/limits", { headers: { "Cf-Access-Jwt-Assertion": token } });
  }

  async #refused(req: Request, status: number, gate = this.#gate): Promise<void> {
    const res = await gate.check(req);
    assert.ok(res, "expected a refusal");
    assert.equal(res.status, status);
    assert.equal(typeof (await res.json()).error, "string");
  }
}

new AccessGateTest().register();
