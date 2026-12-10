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
  use. There is no build-time schema registration. The only build step generates the
  API layer from the OpenAPI document (see "API generation rules").
- **A channel and its schema never exist apart.** A channel is a name bound to one JSON
  Schema, and every message published to it complies with it. `channel_id` is
  `<name>-<schema hash>`, so the id carries the schema's identity.
- **Schemas live in Worker memory and are shared by reference.** Each Worker copy's
  `SchemaRegistry` is its schema cache. A copy without the schema asks the channel's
  hub, which asks the creator's callback ("here I am") and then every subscriber's
  socket; each Worker copy answers from its own cache. The hub holds references only,
  never a schema. A schema from another copy is accepted only if it hashes to the
  value in `channel_id`. A publish never carries a schema: its body is `channel_id`
  and `data` only, and the spec refuses anything else. The creator holds its
  reference for 25 s after answering, so create-then-publish works on any copy;
  `428` is the last resort when no holder is alive, and the client answers it by
  creating the channel again. See README.md, "How it works".
- **Validate at runtime with `@cfworker/json-schema`.** Ajv cannot run in Workers: it
  compiles schemas with `new Function()`, which Workers forbid.
- **Cloudflare Access guards the hostname; who may sign in is decided in Cloudflare.**
  The deploy workflow keeps a self-hosted Access application on `messagebus.gunesis.net`
  whose one reusable policy, "messagebus allow list", allows anyone who signs in with
  the account's Google identity provider (Login Method = Google). The identity provider
  is set up in Cloudflare; the workflow creates the policy only if missing and never
  edits it: who may sign in is managed in Cloudflare. Never add an allow list, email
  check against a list, or user store to this code.
- **The API reference at `/docs` is public; everything else needs a sign-in.** The
  workflow keeps a second Access application on `messagebus.gunesis.net/docs`, more
  specific than the host's so it takes precedence there, whose one reusable policy
  ("messagebus public docs") bypasses Access for everyone. So everything the reference
  page loads lives in `public/docs/` (its page, script, styles, `openapi.json`,
  Swagger UI), and nothing else goes there: whatever is under `/docs` is public.
  Never serve an API path under `/docs`.
- **The Worker verifies the Access token on every API request** (`AccessGate`): RS256
  signature against Access's public keys, issuer, audience, expiry, and an email
  address in it (401 / 403 otherwise). It fails closed: without `ACCESS_TEAM_DOMAIN`
  and `ACCESS_AUD` it refuses everything. The requirement is the spec's `security`
  (see "API generation rules"); there is no CORS and no `OPTIONS`, which the spec
  doesn't document.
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
  else. Files live in `src/` and are named after their class in kebab-case
  (`ChannelIdParser` → `src/channel-id-parser.ts`). The exceptions:
  - `src/index.ts` must also re-export the `Hub` Durable Object class for the runtime;
  - `src/services.ts` exports the one `Container` instance;
  - `src/operation-context.ts` exports a type (an operation's typed Hono context);
  - the API layer in `src/api/` is in hono-takibi's shape, not ours: the generated
    files as it writes them, and the handler files as described in "API generation
    rules" (one exported const each).
- **No `static`.** No static methods, fields or blocks. Constants and settings are
  constructor parameters or instance fields.
- **Dependency injection through constructors.** A class receives its collaborators and
  settings in its constructor and stores them in `#private` fields. It does not create
  its own collaborators. Exceptions: value objects (`Response`, `Error` subclasses,
  `ChannelId` from `ChannelIdParser`), factories whose job is creating per-request
  objects (`SubscriptionFactory`), platform APIs (`fetch`, `crypto`), the
  `Hub` Durable Object, which the runtime constructs (it creates its own
  `SchemaHolders` and a `SchemaQuestion` per question), the routers `OperationRouter`
  builds (Hono apps are per route), and `src/services.ts`, which creates the one
  `Container`.
- **One composition root.** `src/container.ts` (`Container`) builds the object graph
  behind the generated API layer. Its settings are `AppSettings`
  (`src/app-settings.ts`). The only module-level statement in `src/` outside the API
  layer is `export const services = new Container()` in `src/services.ts`; that one
  `Container` holds the state that must outlive a request (the schema cache, Access's
  keys). Per-request values (`Request`, the Hono context, `ExecutionContext`, `Env`)
  are method parameters, not constructor arguments.
- **The Worker entry is a class:** `export default class … extends WorkerEntrypoint<Env>`.
- **Private state uses `#fields`**, not the TypeScript `private` keyword.
- **TypeScript is type-checked, never compiled.** Wrangler bundles the `.ts` files
  and Node 26 strips types natively; `tsc` (`pnpm typecheck`, part of `pnpm build`)
  only checks `src/` against the Workers runtime types (`wrangler types`, git-ignored
  `worker-configuration.d.ts`) and emits nothing. The check is what binds each
  handler to its generated route's documented statuses and bodies: it must pass. Use
  only erasable syntax (`erasableSyntaxOnly`): `import type` for types, explicit
  `.ts` import extensions, no `enum`, no `namespace`, no constructor parameter
  properties.

## Dashboard rules

- **The API is the product; the dashboard serves it.** The dashboard is a helper for
  understanding and trying the API: one client among many, using only the public API,
  exactly as any other client would. It never drives the API's design or behaviour.
  Don't add, change or relax an endpoint, field, status code or rule to suit the
  dashboard, and don't change the dashboard to hide how the API behaves. The API
  decides; the dashboard follows and shows it as it is.
- **Plain JavaScript ES modules in `public/js/`** (the API reference's own in
  `public/docs/`, so they stay public with it), **no build step and no dependencies.**
  Browsers can't strip types, so the dashboard is `.js` with JSDoc types. No frameworks,
  CDNs, web fonts or other outside requests.
- **The one exception is Swagger UI, for the API reference at `/docs`.**
  `public/docs/swagger-ui/` is a byte-for-byte copy of the `swagger-ui-dist` files
  it uses, pinned as a devDependency; a unit test compares them. To upgrade, bump the
  devDependency and copy the files again. It is served from this host, never a CDN, with
  its validator off (`validatorUrl: null`), so it makes no outside request. Its
  install-time analytics (`@scarf/scarf`) stays denied in `pnpm-workspace.yaml`. Use
  it only on `/docs`, never in the dashboard.
- **The same class rules as `src/`:** one exported class per file (kebab-case name), no
  free functions, no `static`, `#private` fields, collaborators through constructors.
- **One composition root:** `DashboardContainer` (`public/js/dashboard-container.js`)
  builds every object. `public/js/main.js` is the only dashboard file that exports
  nothing; its one statement is `new DashboardContainer(window).app().start()`. The API
  reference's `public/docs/docs-main.js` is the other; its one statement starts
  `ApiDocsPage`.
- **Text goes into the page as text.** Build nodes with `Dom`; never assign
  `innerHTML`, since channel names and message data come from anyone.
- **Stay honest about cost.** Publishing and opening a subscriber stream each cost a
  Durable Object request; the dashboard shows the estimate and never polls the service:
  it loads `GET /limits` once, at start.
- **Match the Worker.** `public/js/schema-hasher.js` must hash exactly like
  `src/schema-hasher.ts`; a unit test compares them.

## API generation rules

API first: the OpenAPI document decides, code generated from it enforces it, and the
API library only fills in what each operation does.

- **`public/docs/openapi.json` is the API's single definition.** OpenAPI 3.0.3, shown
  by Swagger UI at `/docs`. Operations, parameters, bodies and their schemas,
  documented statuses and their bodies, and security come from it, and so do the
  validation messages (`x-pattern-message` and the other `x-…-message` extensions).
  Change the API by changing the document first, in the same change as the code.
- **The API layer is generated at build time by hono-takibi** (pinned in
  `package.json`; config `hono-takibi.config.ts`), TypeScript only, for
  `@hono/zod-openapi` on Hono. `pnpm generate` (`tools/generate-api.ts`) writes
  `src/api/routes.ts` (a Zod schema per component and a route per operation with
  its request schemas and every documented response), `src/api/index.ts` (the app,
  which mounts one router per handler file) and `src/api/handlers/index.ts`. These
  three are git-ignored and rewritten every time: never commit or edit them.
  `pnpm dev`, `build`, `test` and `deploy` generate first.
- **The handler files (`src/api/handlers/*.ts`) are ours, in hono-takibi's shape.**
  hono-takibi writes a stub for a new operation and keeps an existing one (it only
  reformats it). Each serves exactly one generated route on the router the
  `Container` builds for it, and hands the request to the operation's handler class:

  ```ts
  const app: OpenAPIHono<ApiEnv> = services.router(postPublishRoute)

  export const publishHandler = app.openapi(postPublishRoute, (c) =>
    services.publish(c.env).handle(c),
  )
  ```

  Keep that shape (`const app = …` then `app.openapi(route, …)`): hono-takibi
  rewrites a handler it doesn't recognise as a stub. Nothing else goes in these files.
- **Every Cloudflare entry point and hook reaches the API only through the generated
  layer. Nothing may bypass it.**
  - `src/index.ts` knows only the generated app: it imports `src/api/index.ts`
    (besides `cloudflare:workers`, the `Env` type and the `Hub` re-export) and hands
    every request to it. It never imports the `Container` or any class of the API library.
  - Only the handler files reach the `Container` (`src/services.ts`), and only the
    `Container` creates handler classes. No hand-written code routes requests, matches
    paths, reads parameters or bodies, or applies security outside
    `OperationRouter`, which reads all of it from the route and the document.
  - `EntryPointTest` enforces this.
- **What enforces the spec, and where:**
  - **Requests:** `@hono/zod-openapi` validates the body, query and other parameters
    against the generated route before the handler runs: a mismatch is `400`, a
    malformed JSON body `400`, a body not sent as `application/json` `415`.
    Handlers read input only through `c.req.valid(...)` and never re-check what the
    spec says.
  - **Responses:** handlers answer only with `c.json(body, status)` on their route's
    typed context (`OperationContext<typeof route>`), so `tsc` refuses a status or
    body the route doesn't document. At run time `ResponseContract` checks every
    answer's status, media type and JSON body against the route; a mismatch is logged
    and becomes a `500`. Event streams are checked by status and media type only.
  - **Security:** `OperationRouter` applies the operation's security requirement from
    the document (its own `security`, or the document's) before anything reads the
    request; `AccessSchemes` checks the schemes it knows (`accessCookie`,
    `accessToken`: both an Access token) and throws for any other, so an operation is
    never served with an unchecked scheme. Keep `security` at document level unless an
    operation differs: hono-takibi copies an operation's own `security` into its route,
    and a list of alternatives there stops TypeScript inferring the route's types.
  - **Limits:** a body over `max_body_bytes` is `413` before it is read.
- **A new endpoint:** add it to the spec (operation, schemas, every response it can
  give), run `pnpm generate`, fill in the stub hono-takibi writes in
  `src/api/handlers/` in the shape above, add the handler class and its `Container`
  method, and add the documented requests to `OpenApiSpecTest`.
- **The `Hub` Durable Object is not part of the public API.** Its hooks (`fetch` for
  the WebSocket upgrade, `webSocketMessage`, `webSocketClose`, and its RPC methods)
  are the internal link between Worker copies, which OpenAPI can't describe, so they
  stay hand-written. Nothing in the API layer may expose them as HTTP.
- **`OpenApiSpecTest` (`test/unit/docs/`) must cover the spec.** It sends requests
  through the generated app into the real `Container`, `AccessGate` and handlers, and
  checks each answer against the document. When you add a status or an endpoint, add
  a request that produces it.
- **No Java, no downloads.** Generation is TypeScript only and runs from
  `node_modules`. The tooling in `tools/` follows the same class rules as `src/`;
  `tools/generate-api.ts` is its entry and its only module-level statement.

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
  The API reference is tested in `test/unit/docs/`, the build tooling in
  `test/unit/tools/`. Handlers are tested behind their generated route on a real
  `OperationRouter` (`Fixtures.serve`). Tests import `src/api/`, which `pnpm test`
  generates first; `test/support/register-imports.ts` lets Node load its
  extensionless imports.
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
  jobs, each needing the previous: **build** (generate, type-check, bundle, resolve
  account) → **unit-tests** → **e2e** → **deploy**. Each job generates the API layer
  before using it. Nothing deploys unless every test passed. A push that changes
  only Markdown (`**/*.md`) doesn't run it: docs don't change the Worker, and a run
  redeploys it. Keep it that way.
- Before finishing a change:
  - `pnpm build` (generate, `tsc`, wrangler dry run) must type-check and bundle cleanly.
  - `pnpm test` must pass.
  - Run `pnpm dev` (wrangler dev, everything local, with the `.dev.vars` from README.md,
    "Local development") and exercise the endpoints you touched; `pnpm test:e2e` with `E2E_BASE_URL=http://127.0.0.1:8787` must pass.
  - If you touched `public/`, open `/` in that `wrangler dev` and use what you changed.
    Its API calls get 401 locally (no Access), so check API-dependent views on
    `messagebus.gunesis.net` after the deploy.
  - Check the rules above: `grep -n static src/*.ts tools/*.ts public/js/*.js public/docs/*.js`
    finds nothing, and every file in `src/`, `tools/`, `public/js/` and `public/docs/*.js` (but `main.js`,
    `docs-main.js`, `tools/generate-api.ts` and the exceptions under "One class per
    file") exports exactly one class or interface.
- Keep README.md in step with behaviour, limits and the code table, and
  `public/docs/openapi.json` in step with the API.
