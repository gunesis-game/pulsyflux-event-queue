import assert from "node:assert/strict";
import { AccessSchemes } from "../../src/access-schemes.ts";
import type { Env } from "../../src/env.ts";
import { FakeAccess } from "../support/fake-access.ts";
import { TestSuite } from "../support/test-suite.ts";

class AccessSchemesTest extends TestSuite {
  readonly #access = new FakeAccess();
  readonly #env = { ACCESS_TEAM_DOMAIN: this.#access.team, ACCESS_AUD: this.#access.aud } as unknown as Env;

  #schemes(): AccessSchemes {
    return new AccessSchemes(["accessCookie", "accessToken"], this.#access, 10_000);
  }

  async letsAValidAccessTokenThrough(): Promise<void> {
    const req = new Request("http://t/limits", { headers: { "Cf-Access-Jwt-Assertion": await this.#access.token() } });
    assert.equal(await this.#schemes().verify(["accessCookie", "accessToken"], req, this.#env), null);
  }

  async refusesARequestWithoutOne(): Promise<void> {
    const res = await this.#schemes().verify(["accessToken"], new Request("http://t/limits"), this.#env);
    assert.equal(res?.status, 401);
  }

  async refusesEverythingWithoutTheAccessSettings(): Promise<void> {
    const res = await this.#schemes().verify(["accessToken"], new Request("http://t/limits"), {} as Env);
    assert.equal(res?.status, 500);
  }

  /** A scheme added to the spec without a check here must not be served unchecked. */
  async throwsForASchemeItDoesNotKnow(): Promise<void> {
    await assert.rejects(async () => this.#schemes().verify(["apiKey"], new Request("http://t/limits"), this.#env), /apiKey/);
  }

  async keepsAccessKeysForTheLifeOfTheWorkerCopy(): Promise<void> {
    const schemes = this.#schemes();
    const before = this.#access.fetches;
    for (let i = 0; i < 3; i++) {
      const req = new Request("http://t/limits", { headers: { "Cf-Access-Jwt-Assertion": await this.#access.token() } });
      await schemes.verify(["accessToken"], req, this.#env);
    }
    assert.equal(this.#access.fetches - before, 1);
  }
}

new AccessSchemesTest().register();
