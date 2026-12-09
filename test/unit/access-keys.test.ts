import assert from "node:assert/strict";
import { AccessKeys } from "../../src/access-keys.ts";
import { FakeAccess } from "../support/fake-access.ts";
import { TestSuite } from "../support/test-suite.ts";

class AccessKeysTest extends TestSuite {
  async fetchesTheCertsOnceAndKeepsThem(): Promise<void> {
    const access = new FakeAccess();
    const keys = new AccessKeys(access.team, access, 60_000);
    const [a, b] = await Promise.all([keys.get(access.kid), keys.get(access.kid)]);
    assert.ok(a);
    assert.equal(a, b);
    assert.ok(await keys.get(access.kid));
    assert.equal(access.fetches, 1);
  }

  async refetchesForAnUnknownKeyAtMostOncePerInterval(): Promise<void> {
    const access = new FakeAccess();
    const keys = new AccessKeys(access.team, access, 60_000);
    await keys.get(access.kid);
    assert.equal(await keys.get("rotated"), undefined);
    assert.equal(await keys.get("rotated-again"), undefined);
    assert.equal(access.fetches, 1);

    const eager = new AccessKeys(access.team, access, 0);
    await eager.get(access.kid);
    await eager.get("rotated");
    assert.equal(access.fetches, 3);
  }

  async failsWhenTheCertsCantBeRead(): Promise<void> {
    const access = new FakeAccess();
    const keys = new AccessKeys("https://wrong.cloudflareaccess.com", access, 0);
    await assert.rejects(keys.get(access.kid), /HTTP 404/);
  }
}

new AccessKeysTest().register();
