# AGENTS.md

Rules for anyone, human or AI agent, changing this repository. For what the service
does, its API, limits, configuration and deployment, read [README.md](README.md) first.

## Cost and quota rules (these come first)

The service must cost nothing. These rules outrank convenience, speed and features.

- **Zero cost, always.** It runs on Workers Free and stays there. No change may cause a
  bill, need a paid plan, or add a product that can bill. Storing data is cost: nothing
  is stored beyond the queue messages themselves (see "Architecture rules").
- **Stay WAY below every free limit**, not just under it. Design for a small fraction
  of each quota (Worker requests, subrequests per request, Queue operations, Durable
  Object requests and duration) so normal use never comes near a limit. Being under a
  limit is not good enough.
- **Every change counts its cost.** Before making a change, work out which quotas it
  touches and how much it spends per request, per message, per channel and per day, and
  how far below the limit that keeps. Write the numbers into README.md, "Behaviour and
  limits". A change that can't be counted doesn't go in.
- **Choose the cheapest working design.** Fewer subrequests, fewer Queue operations,
  fewer Durable Object calls. Never spend quota on polling, retries, refreshes or
  anything cosmetic. Waiting and idling must cost nothing.

## Proposing options

- **Research before proposing.** Don't put an option, design, product or setting to the
  user until you have researched it thoroughly and exhausted the alternatives: read the
  current Cloudflare docs and API spec, check limits and pricing against the source
  (never quote numbers from memory), and try every zero-cost approach within the
  existing design first.
- **Only offer what passes the cost rules.** Don't offer storage, databases, paid plans
  or new products as alternatives. Present only options that keep the service free and
  far below its limits, say what you checked, and say plainly when no option passes
  rather than offering one that doesn't.

## Architecture rules

- **Cloudflare Queues is the only storage.** Nothing is stored except queue messages:
  no D1, no KV, no Durable Object storage, no Worker variables used as storage, no
  other products.
- **No polling.** Subscribers never pull on a timer. The one Durable Object class,
  `Notifier`, is a doorbell, one per channel: it holds only references to Worker runs,
  and a publish rings the subscribers so they pull. It never holds messages or schemas
  and writes nothing to its storage. Don't add other Durable Objects.
- **The Notifier must be able to hibernate while subscribers wait.** A Durable Object
  is billed for duration whenever it is in memory and can't hibernate, and an open RPC
  callback keeps it awake: one channel subscribed all day would use most of the free
  13,000 GB-s. So subscribers reach the Notifier only over WebSockets accepted with the
  Hibernation API (`ctx.acceptWebSocket`); never hold their callbacks, timers or open
  requests in it. WebSockets are used only between the Worker and the Notifier;
  clients always get SSE. The one callback the Notifier holds is the creator's schema
  reference, for 25 s.
  The one wait-and-retry is at channel creation: `POST /channels` answers only once
  the new queue accepts pulls (a new pull consumer takes a moment to go live).
- **Everything is dynamic.** Channels, their queues and their schemas are created at
  runtime through the public `POST /channels` endpoint. There is no build step and no
  build-time schema registration.
- **A queue and its schema never exist apart.** A channel is one queue bound to one
  JSON Schema, and every message in the queue complies with it: looking at a queue is
  looking at its schema. `channel_id` is `<name>-<schema hash>` and the queue is named
  `ch-<channel_id>`.
- **Schemas live in Worker memory and are shared by reference.** Each Worker copy's
  `SchemaRegistry` is its schema cache. A copy without the schema asks the channel's
  Notifier, which asks the creator's callback ("here I am") and then every
  subscriber's socket; each Worker copy answers from its own cache. The Notifier holds
  references only, never a schema. A schema from another copy or a publisher is accepted only if it
  hashes to the value in `channel_id`. The creator holds its reference for 25 s after
  answering, so create-then-publish works on any copy; `428` is the last resort when
  no holder is alive. See README.md, "How it works".
- **Validate at runtime with `@cfworker/json-schema`.** Ajv cannot run in Workers: it
  compiles schemas with `new Function()`, which Workers forbid.
- **Runtime-created queues are reached through the Queues REST API** (`QueueClient`), using
  the Worker's `QUEUES_API_TOKEN` (Queues Read + Write only).
- **Reachable only at `messagebus.gunesis.net`.** `wrangler.jsonc` keeps `workers_dev` and
  `preview_urls` false and the Custom Domain route; never re-enable a public
  `*.workers.dev` URL. Hosting settings live in `wrangler.jsonc` so the deploy workflow
  applies them; don't change them by hand in the dashboard.
- **The dashboard is Workers assets.** `public/` is served at `/` by the `assets` setting in
  `wrangler.jsonc`, before the Worker runs; asset requests are free and are not Worker
  requests. Assets are code, never data. The dashboard keeps its own state only in the
  visitor's browser (`localStorage`: schemas of channels, today's operation estimate).
  Every API path (`/channels`, `/limits`, `/publish`, `/subscribe`) must stay
  outside `public/`, or the asset would shadow the Worker.
- **Respect Cloudflare limits** (README.md, "Behaviour and limits"): 10,000 queues per
  account (`MAX_QUEUES`), 50 subrequests per request on Workers Free (`MAX_SUBREQUESTS`),
  10,000 Queue operations per day on Workers Free (an empty pull still costs one),
  128 KB per message, 63 characters per queue name.

## Coding rules

- **ES6 classes with methods.** All logic lives in class methods; there are no free
  functions, exported or not.
- **One class per file.** A file exports exactly one class or one interface, nothing
  else. The one exception is `src/index.ts`, which must also re-export the `Notifier`
  Durable Object class for the runtime. Files live in `src/` and are named after their class in kebab-case
  (`ChannelIdParser` → `src/channel-id-parser.ts`).
- **No `static`.** No static methods, fields or blocks. Constants and settings are
  constructor parameters or instance fields.
- **Dependency injection through constructors.** A class receives its collaborators and
  settings in its constructor and stores them in `#private` fields. It does not create
  its own collaborators. Exceptions: value objects (`Response`, `Error` subclasses,
  `ChannelId` from `ChannelIdParser`), factories whose job is creating per-request
  objects (`SubscriptionFactory`), platform APIs (`fetch`, `crypto`), and the
  `Notifier` Durable Object, which the runtime constructs (it creates its own
  `ListenerList` and a `SchemaQuestion` per question).
- **One composition root.** `src/container.ts` (`Container`) builds the object graph. The
  only module-level statement besides imports is `const container = new Container(...)`
  in `src/index.ts`; it holds the state that must outlive a request (schemas in memory,
  channel → queue ids). Per-request values (`Request`, `ExecutionContext`) are method
  parameters, not constructor arguments.
- **The Worker entry is a class:** `export default class … extends WorkerEntrypoint<Env>`.
- **Private state uses `#fields`**, not the TypeScript `private` keyword.
- **TypeScript without a compiler.** Don't add `typescript`, `tsconfig.json` or `tsc`
  steps: wrangler bundles the `.ts` files and Node 26 strips types natively. Use only
  erasable syntax: `import type` for types, explicit `.ts` import extensions, no `enum`,
  no `namespace`, no constructor parameter properties.

## Dashboard rules

- **The API is the product; the dashboard serves it.** The dashboard is a helper for
  understanding and trying the API: one client among many, using only the public API,
  exactly as any other client would. It never drives the API's design or behaviour.
  Don't add, change or relax an endpoint, field, status code or rule to suit the
  dashboard, and don't change the dashboard to hide how the API behaves. The API
  decides; the dashboard follows and shows it as it is.
- **Plain JavaScript ES modules in `public/js/`, no build step and no dependencies.**
  Browsers can't strip types, so the dashboard is `.js` with JSDoc types. No frameworks,
  CDNs, web fonts or other outside requests.
- **The same class rules as `src/`:** one exported class per file (kebab-case name), no
  free functions, no `static`, `#private` fields, collaborators through constructors.
- **One composition root:** `DashboardContainer` (`public/js/dashboard-container.js`)
  builds every object. `public/js/main.js` is the only file that exports nothing; its
  one statement is `new DashboardContainer(window).app().start()`.
- **Text goes into the page as text.** Build nodes with `Dom`; never assign
  `innerHTML`, since channel names and message data come from anyone.
- **Stay honest about cost.** Anything that pulls, publishes or subscribes costs Queue
  operations; the dashboard shows the estimate and never polls the service: it loads
  `GET /limits` at start and after creating a channel.
- **Match the Worker.** `public/js/schema-hasher.js` must hash exactly like
  `src/schema-hasher.ts`; a unit test compares them.

## Testing rules

- **Tests use `node:test` and `node:assert/strict`**, run directly by Node (no compiler,
  no test framework dependency).
- **Tests are classes too.** A test file holds one class extending `TestSuite`
  (`test/support/test-suite.ts`); each method is one test, named after the method. The
  file's only module-level statement is `new XTest().register()`. Helpers are `#private`
  methods; doubles are classes in `test/support/` (e.g. `FakeQueueClient`, `Fixtures`).
- **Unit tests** (`test/unit/`, `pnpm test`) cover every class in `src/` with fakes: no
  network, no Cloudflare. Add or update them with every change to `src/`. The
  dashboard's logic classes (schema builder, samples, hasher, API client, SSE reader,
  operation meter) are tested in `test/unit/dashboard/`; its views are checked by hand.
- **E2E integration tests** (`test/e2e/`, `pnpm test:e2e`) run against a Worker started
  with `wrangler dev` and the real Cloudflare Queues API. They create throwaway channels
  named `e2e-<run id>` and must delete every queue they create, even when a test fails.
  Keep them few: each queue uses one of the account's 10,000, and every message costs
  Queue operations.

## Secrets and tokens

- `CLOUDFLARE_MASTER_TOKEN` (GitHub Actions) is for provisioning and deploying only. It
  never goes into the Worker, not even as a fallback.
- The Worker's runtime token is `CLOUDFLARE_QUEUES_TOKEN` → `QUEUES_API_TOKEN`, an
  account token with Queues Read and Queues Write only.
- Never print, log or commit a token value.

## Tooling and checks

- Node 26.13.1 and pnpm 12.24.0 (pinned in `package.json`). Install with `pnpm install`.
- One GitHub workflow, `.github/workflows/deploy.yml`, runs on push to `main` as four
  jobs, each needing the previous: **build** (bundle, resolve account) → **unit-tests**
  → **e2e** → **deploy**. Nothing deploys unless every test passed. A push that changes
  only Markdown (`**/*.md`) doesn't run it: docs don't change the Worker, and a run
  spends Queue operations in the E2E tests. Keep it that way.
- Before finishing a change:
  - `pnpm build` (wrangler dry run) must bundle cleanly.
  - `pnpm test` must pass.
  - Run `pnpm wrangler dev --var ACCOUNT_ID:test --var QUEUES_API_TOKEN:invalid` and
    exercise the endpoints you touched; calls that reach the real Queues API return 500
    with those fake values, everything before them should behave.
  - If you touched `public/`, open `/` in that `wrangler dev` and use what you changed.
    With the fake values the limits strip and channel list show their error states;
    to see everything work, pass a real account and Queues token.
  - Check the rules above: `grep -n static src/*.ts public/js/*.js` finds nothing, and
    every file in `src/` and `public/js/` (but `main.js`) exports exactly one class or
    interface.
- Keep README.md in step with behaviour, limits and the code table.
