import type { Hub } from "./hub.ts";

/** The Worker's bindings. */
export interface Env {
  /** One hub Durable Object per channel: passes every publish to every subscriber. */
  readonly HUB: DurableObjectNamespace<Hub>;
  /**
   * The Access team domain, e.g. `https://<team>.cloudflareaccess.com`: the tokens'
   * issuer, and where their public keys are. Set by the deploy workflow.
   */
  readonly ACCESS_TEAM_DOMAIN?: string;
  /** The Access application's audience (AUD) tag. Set by the deploy workflow. */
  readonly ACCESS_AUD?: string;
}
