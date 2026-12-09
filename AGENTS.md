# AGENTS.md

Rules for anyone, human or AI agent, changing this repository. For what the service
does, its API, limits, configuration and deployment, read [README.md](README.md) first.

## Cost and quota rules (these come first)

The service must cost nothing. These rules outrank convenience, speed and features.

- **Zero cost, always.** It runs on Workers Free and stays there. No change may cause a
  bill, need a paid plan, or add a product that can bill. Storing data is cost: nothing
  is stored at all (see "Architecture rules").
- **Stay WAY below every free limit**, not just under it. Design for a small fraction
  of each quota (Worker requests, subrequests and CPU per request, Durable Object
  requests and duration) so normal use never comes near a limit. Being under a
  limit is not good enough.
- **Every change counts its cost.** Before making a change, work out which quotas it
  touches and how much it spends per request, per message, per channel and per day, and
  how far below the limit that keeps. Write the numbers into README.md, "Behaviour and
  limits". A change that can't be counted doesn't go in.
- **Choose the cheapest working design.** Fewer subrequests, fewer Durable Object
  calls. Never spend quota on polling, retries, refreshes or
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

- **Nothing is stored.** No queues, no D1, no KV, no Durable Object storage, no Worker
  variables used as storage, no other products. A message passes through and is gone;
  the only memory is each Worker copy's schema cache and the hub's references to
  Worker runs.
- **One Durable Object class, `Hub`, one per channel, named by its `channel_id`.** It is
  the meeting point between Worker copies, which can't reach each other directly: a
  publish calls `publish()`, which sends the event down every subscriber's socket and
  forgets it. Every subscriber connected at the time gets every message; there is no
  replay. It never keeps messages or schemas and writes nothing to its storage. Don't
  add other Durable Objects.
- **No polling.** Subscribers wait on their hub socket; nothing runs on a timer except
  the free `: ping` heartbeat written to an idle SSE stream.
- **The hub must be able to hibernate while subscribers wait.** A Durable Object is
  billed for duration whenever it is in memory and can't hibernate, and an open RPC
  callback keeps it awake: one channel subscribed all day would use most of the free
  13,000 GB-s. So subscribers reach the hub only over WebSockets accepted with the
  Hibernation API (`ctx.acceptWebSocket`); never hold their callbacks, timers or open
  requests in it. WebSockets are used only between the Worker and the hub; clients
  always get SSE. The one callback the hub holds is the creator's schema reference,
  for 25 s.
- **Everything is dynamic.** Channels and their schemas come into being at runtime
  through the public `POST /channels` endpoint; a channel's hub comes to life on first
  use. There is no build step and no build-time schema registration.
- **A channel and its schema never exist apart.** A channel is a name bound to one JSON
  Schema, and every message published to it complies with it. `channel_id` is
  `<name>-<schema hash>`, so the id carries the schema's identity.
- **Schemas live in Worker memory and are shared by reference.** Each Worker copy's
  `SchemaRegistry` is its schema cache. A copy without the schema asks the channel's
  hub, which asks the creator's callback ("here I am") and then every subscriber's
  socket; each Worker copy answers from its own cache. The hub holds references only,
  never a schema. A schema from another copy or a publisher is accepted only if it
  hashes to the value in `channel_id`. The creator holds its reference for 25 s after
  answering, so create-then-publish works on any copy; `428` is the last resort when
  no holder is alive. See README.md, "How it works".
- **Validate at runtime with `@cfworker/json-schema`.** Ajv cannot run in Workers: it
  compiles schemas with `new Function()`, which Workers forbid.
- **Cloudflare Access guards the hostname; the allow list lives in Cloudflare.** The
  deploy workflow keeps a self-hosted Access application on `messagebus.gunesis.net`
  whose one reusable policy allows the emails in the Zero Trust list "messagebus allow
  list". The workflow creates that list and policy only if missing and never edits
  them: who may sign in is managed in Cloudflare. Never add an allow list, email check
  against a list, or user store to this code.
- **The Worker verifies the Access token on every API request** (`AccessGate`): RS256
  signature against Access's public keys, issuer, audience, expiry, and an email
  address in it (401 / 403 otherwise). It fails closed: without `ACCESS_TEAM_DOMAIN`
  and `ACCESS_AUD` it refuses everything. Only CORS preflights pass without a token.
- **The Worker calls no API and has no secrets.** Its only binding is `HUB`; its only
  vars are the two non-secret Access settings, set by the deploy workflow. Its only
  outside fetch is Access's public keys (`AccessKeys`), once per Worker copy and at
  most every 10 s for an unknown key id.
- **Reachable only at `messagebus.gunesis.net`.** `wrangler.jsonc` keeps `workers_dev` and
  `preview_urls` false and the Custom Domain route; never re-enable a public
  `*.workers.dev` URL. Hosting settings live in `wrangler.jsonc` so the deploy workflow
  applies them; don't change them by hand in the dashboard.
- **The dashboard is Workers assets.** `public/` is served at `/` by the `assets` setting in
  `wrangler.jsonc`, before the Worker runs; asset requests are free and are not Worker
  requests. Assets are code, never data. The dashboard keeps its own state only in the
  visitor's browser (`localStorage`: its channels and their schemas, today's request
  estimate). Every API path (`/channels`, `/limits`, `/publish`, `/subscribe`) must stay
  outside `public/`, or the asset would shadow the Worker.
- **Respect Cloudflare limits** (README.md, "Behaviour and limits"): 100,000 Worker
  requests and 100,000 Durable Object requests per day, 13,000 GB-s of Durable Object
  duration per day, 50 subrequests and 10 ms CPU per request on Workers Free.

## Coding rules

- **ES6 classes with methods.** All logic lives in class methods; there are no free
  functions, exported or not.
- **One class per file.** A file exports exactly one class or one interface, nothing
  else. The one exception is `src/index.ts`, which must also re-export the `Hub`
  Durable Object class for the runtime. Files live in `src/` and are named after their class in kebab-case
  (`ChannelIdParser` → `src/channel-id-parser.ts`).
- **No `static`.** No static methods, fields or blocks. Constants and settings are
  constructor parameters or instance fields.
- **Dependency injection through constructors.** A class receives its collaborators and
  settings in its constructor and stores them in `#private` fields. It does not create
  its own collaborators. Exceptions: value objects (`Response`, `Error` subclasses,
  `ChannelId` from `ChannelIdParser`), factories whose job is creating per-request
  objects (`SubscriptionFactory`), platform APIs (`fetch`, `crypto`), and the
  `Hub` Durable Object, which the runtime constructs (it creates its own
  `SchemaHolders` and a `SchemaQuestion` per question).
- **One composition root.** `src/container.ts` (`Container`) builds the object graph. The
  only module-level statement besides imports is `const container = new Container(...)`
  in `src/index.ts`; it holds the state that must outlive a request (the schema cache). Per-request values (`Request`, `ExecutionContext`) are method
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
- **Stay honest about cost.** Publishing and opening a subscriber stream each cost a
  Durable Object request; the dashboard shows the estimate and never polls the service:
  it loads `GET /limits` once, at start.
- **Match the Worker.** `public/js/schema-hasher.js` must hash exactly like
  `src/schema-hasher.ts`; a unit test compares them.

## Testing rules

- **Tests use `node:test` and `node:assert/strict`**, run directly by Node (no compiler,
  no test framework dependency).
- **Tests are classes too.** A test file holds one class extending `TestSuite`
  (`test/support/test-suite.ts`); each method is one test, named after the method. The
  file's only module-level statement is `new XTest().register()`. Helpers are `#private`
  methods; doubles are classes in `test/support/` (e.g. `FakeHubClient`, `Fixtures`).
- **Unit tests** (`test/unit/`, `pnpm test`) cover every class in `src/` with fakes: no
  network, no Cloudflare. Add or update them with every change to `src/`. The
  dashboard's logic classes (schema builder, samples, hasher, API client, SSE reader,
  channel store, request meter) are tested in `test/unit/dashboard/`; its views are checked by hand.
- **E2E integration tests** (`test/e2e/`, `pnpm test:e2e`) run against a Worker started
  with `wrangler dev`, whose hubs are local Durable Objects: no Cloudflare account,
  token or quota is touched. They use channels named `e2e-<run id>`. `FakeAccess` plays
  Cloudflare Access (its key served on `127.0.0.1:8788`, which `.dev.vars` points the
  Worker at) and signs every request.

## Secrets and tokens

- `CLOUDFLARE_MASTER_TOKEN` (GitHub Actions) is for provisioning and deploying only. It
  never goes into the Worker, not even as a fallback.
- The Worker has no token or secret, and needs none: it calls no API. The Access token
  it reads belongs to the request; never log it.
- Never print, log or commit a token value.

## Tooling and checks

- Node 26.13.1 and pnpm 12.24.0 (pinned in `package.json`). Install with `pnpm install`.
- One GitHub workflow, `.github/workflows/deploy.yml`, runs on push to `main` as four
  jobs, each needing the previous: **build** (bundle, resolve account) → **unit-tests**
  → **e2e** → **deploy**. Nothing deploys unless every test passed. A push that changes
  only Markdown (`**/*.md`) doesn't run it: docs don't change the Worker, and a run
  redeploys it. Keep it that way.
- Before finishing a change:
  - `pnpm build` (wrangler dry run) must bundle cleanly.
  - `pnpm test` must pass.
  - Run `pnpm dev` (wrangler dev, everything local, with the `.dev.vars` from README.md,
    "Local development") and exercise the endpoints you touched; `pnpm test:e2e` with `E2E_BASE_URL=http://127.0.0.1:8787` must pass.
  - If you touched `public/`, open `/` in that `wrangler dev` and use what you changed.
    Its API calls get 401 locally (no Access), so check API-dependent views on
    `messagebus.gunesis.net` after the deploy.
  - Check the rules above: `grep -n static src/*.ts public/js/*.js` finds nothing, and
    every file in `src/` and `public/js/` (but `main.js`) exports exactly one class or
    interface.
- Keep README.md in step with behaviour, limits and the code table.
