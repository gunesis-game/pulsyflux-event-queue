import assert from "node:assert/strict";
import { Doorbell } from "../../src/doorbell.ts";
import { TestSuite } from "../support/test-suite.ts";

class DoorbellTest extends TestSuite {
  async wakesAWaiterWhenRung(): Promise<void> {
    const bell = new Doorbell();
    const waiting = bell.wait(10_000, new AbortController().signal);
    bell.ring();
    assert.equal(await waiting, true);
  }

  async keepsARingThatCameWhileNobodyWaited(): Promise<void> {
    const bell = new Doorbell();
    bell.ring();
    bell.ring();
    assert.equal(await bell.wait(10_000, new AbortController().signal), true);
    assert.equal(await bell.wait(1, new AbortController().signal), false); // both rings answered by one wait
  }

  async timesOutWithoutARing(): Promise<void> {
    assert.equal(await new Doorbell().wait(1, new AbortController().signal), false);
  }

  async stopsWaitingOnAbort(): Promise<void> {
    const bell = new Doorbell();
    const controller = new AbortController();
    const waiting = bell.wait(10_000, controller.signal);
    controller.abort();
    assert.equal(await waiting, false);
  }
}

new DoorbellTest().register();
